"""Score completed timing trials offline. Run only once generation is over.

Everything in this report is public benchmark data. It never reads Ensemble
usage, account information, chats, private tasks, or application settings.
"""
from __future__ import annotations

from collections import Counter
from contextlib import closing
from dataclasses import dataclass
import argparse
import hashlib
import json
import math
import os
import sqlite3

import numpy as np

from assets import lab, FAMILIES
from cases import LANES, CAP, WINDOW, canonical, request, hash_string
from parallel import ARMS, LIMIT, TOGETHER, locked, panel, order
from policy import proposal, run, distinct
from score import results_for, correct
from statistics8 import compare, bootstrap, wilson

DEADLINE = 120
WALLETS = [1280, 2560, 5120]
PAIRS = [("four", "three"), ("four", "solo"), ("four", "samples"),
         ("adaptive", "solo"), ("samples", "serial")] + [
             (arm, "one") for arm in ARMS if arm != "one"]


def require(ok, why):
    if not ok:
        raise ValueError(why)


def seconds(x):
    return type(x) in (float, int) and math.isfinite(x) and 0 < x < 10000


def wall_slack(wall):
    # runtime.py rounds a monotonic() difference to five decimal places.
    # On CPython 3.12 Windows it uses coarse integer milliseconds. Only that
    # additional sanity check can allow one tick. All endpoints use perf_counter.
    if os.getenv("ENS_LAB_TICKCOUNT64") == "1":
        require(round(wall,3)==wall, "Clock declaration requires integer milliseconds")
        return .016006
    return .000006


def valid_call(raw, cap, seed=None):
    fields = {"prompt", "decode", "text", "think", "finish", "wall", "prefill_ms", "decode_ms"}
    if seed is not None:
        fields |= {"seed", "returned"}
    require(type(raw) is dict and raw.keys() == fields, "Wrong call fields")
    require(type(raw["prompt"]) is int and 0 < raw["prompt"] <= WINDOW and
            type(raw["decode"]) is int and 0 <= raw["decode"] <= cap and
            raw["prompt"] + raw["decode"] <= WINDOW, "Invalid budget")
    require(type(raw["text"]) is str and type(raw["think"]) is bool and
            raw["finish"] in ("stop", "length") and seconds(raw["wall"]), "Invalid response")
    if seed is not None:
        require(type(raw["seed"]) is int and raw["seed"] == seed, "Wrong seed")
        require(seconds(raw["returned"]) and raw["wall"] <= raw["returned"]+wall_slack(raw["wall"]),
                "Inconsistent call times")
    for key in ("prefill_ms", "decode_ms"):
        x = raw[key]
        require(x is None or (type(x) in (float, int) and 0 <= x < 10_000_000), "Invalid server timing")


def read_rows(db, cases, identity, restarts=()):
    require(db.execute("PRAGMA quick_check").fetchall() == [("ok",)], "Corrupt database")
    require(db.execute("SELECT * FROM settings").fetchall() == [(1, identity)], "Unexpected manifest")
    expected = [(c["task"], name) for c in cases for name in order(c["task"])]
    require(all(type(n) is int and 0<n<len(expected) for n in restarts)
            and list(restarts)==sorted(set(restarts)), "Invalid warm-up boundaries")
    for i, n in enumerate([0, *restarts]):
        expected.insert(n+i, ("warm", str(i)))
    rows = db.execute("SELECT task,arm,payload FROM trial ORDER BY rowid").fetchall()
    require([(t,a) for t,a,_ in rows] == expected, "Unexpected, missing or misordered observations")
    require(all(p for _,_,p in rows), "Interrupted attempt")
    raw = {(t,a): json.loads(p, object_pairs_hook=distinct) for t,a,p in rows}
    require(len(raw) == len(expected) and all(canonical(raw[t,a]) == p for t,a,p in rows),
            "Duplicate or non-canonical observation")
    warmups = []
    for i,n in enumerate([0, *restarts]):
        warm = raw.pop(("warm", str(i)))
        valid_call(warm, 128)
        warmups.append(dict(after=n,cost=warm["prompt"]+warm["decode"], seconds=warm["wall"]))
    return raw, dict(cost=sum(w["cost"] for w in warmups),seconds=sum(w["seconds"] for w in warmups),
                     runs=warmups)


@dataclass
class Observation:
    case: dict
    arm: str
    raw: dict
    blind: dict
    labels: dict | None = None

    def validate(self):
        row = self.raw
        require(type(row) is dict and row.keys() == {"workers", "choice", "order", "spent", "elapsed"}
                and type(row["workers"]) is dict and type(row["order"]) is list
                and type(row["spent"]) is int and seconds(row["elapsed"]), "Bad trial structure")
        model = ARMS[self.arm]
        names = row["order"]
        require(names and names == list(LANES[model.pool][:len(names)]) and len(names) <= model.size
                and set(names) == row["workers"].keys(), "Non-prefix, duplicate or missing worker")
        last = 0.
        for key in names:
            raw = row["workers"][key]
            valid_call(raw, CAP, request(self.case, key)[1])
            require(raw["returned"] <= row["elapsed"], "Timing exceeds trial")
            if self.arm not in TOGETHER:
                require(last+raw["wall"] <= raw["returned"]+wall_slack(raw["wall"]), "Sequential trial overlaps")
            last = raw["returned"]
            self.blind[key] = proposal(self.case["tools"], raw)
        require(sum(p.cost for p in self.blind.values()) == row["spent"] <= LIMIT, "Misreported cost")
        try:
            selected, asked = run(model, self.case["tools"], self.blind.__getitem__, LIMIT)
        except KeyError as exc:
            raise ValueError("Early stop disagrees with policy") from exc
        require(selected == row["choice"] and asked == names, "Selection disagrees with frozen policy")
        return self

    def label(self, answer):
        self.labels = {key: correct(self.case, raw, answer) for key, raw in self.raw["workers"].items()}
        return self

    def prefix(self, money):
        names = self.raw["order"]
        if money < WINDOW * (len(names) if self.arm in TOGETHER else 1):
            return None
        selected, used = run(ARMS[self.arm], self.case["tools"], self.blind.__getitem__, min(money, LIMIT))
        require(self.arm not in TOGETHER or used == names, "Under-reserved concurrent arm")
        cost = sum(self.blind[key].cost for key in used)
        # A prefix cutoff in serial replay uses elapsed time to the last return.
        # This is a budget sensitivity calculation, not a measured speed claim.
        duration = (self.raw["elapsed"] if names == used else
                    self.raw["workers"][used[-1]]["returned"])
        return dict(ok=int(self.labels[selected] and duration <= DEADLINE),
                    cost=cost, partial=int(used != names), attempts=len(used))

    def metrics(self):
        names = self.raw["order"]
        raw = self.raw["workers"]
        elapsed = self.raw["elapsed"]
        valid = [raw[key]["returned"] for key in names if self.blind[key].schema]
        seen = set()
        repeats = []
        for lane in names:
            key = self.blind[lane].key
            if key and key in seen:
                repeats.append(lane)
            seen.add(key)
        hit = self.labels[self.raw["choice"]]
        any_hit = any(self.labels.values())
        ok = hit and elapsed <= DEADLINE
        return dict(id=self.case["task"], family=self.case["family"], ok=int(ok),
                    cost=self.raw["spent"], elapsed=elapsed, penalty=elapsed if ok else DEADLINE,
                    conform=min(valid) if valid else None,
                    oracle=int(any_hit), missed=int(any_hit and not hit), no_hit=int(not any_hit),
                    timeout=int(elapsed > DEADLINE), discarded=sum(self.labels.values())-int(hit),
                    attempts=len(names), prompt=sum(r["prompt"] for r in raw.values()),
                    decode=sum(r["decode"] for r in raw.values()),
                    capped=sum(r["finish"]=="length" for r in raw.values()),
                    repeats=len(repeats), repeat_tokens=sum(self.blind[k].cost for k in repeats),
                    invalid=sum(not p.key for p in self.blind.values()))

    def certificate(self):
        # Compact surrogate for a second implementation. No model prose,
        # reference answers, prompts, reasoning or executable proposals.
        return dict(arm=self.arm, selected=self.raw["choice"], cost=self.raw["spent"],
                    elapsed=self.raw["elapsed"], workers=[
                        dict(name=k, key=hash_string(self.blind[k].key) if self.blind[k].key else "",
                             schema=self.blind[k].schema, correct=self.labels[k],
                             returned=self.raw["workers"][k]["returned"],
                             prompt=self.raw["workers"][k]["prompt"], decode=self.raw["workers"][k]["decode"],
                             capped=self.raw["workers"][k]["finish"]=="length")
                        for k in self.raw["order"]])


def distribution(xs):
    if not xs:
        return None
    return dict(n=len(xs), mean=math.fsum(xs)/len(xs), median=float(np.median(xs)),
                p95=float(np.quantile(xs, .95)), maximum=max(xs))


def aggregate(rows):
    total = {key: sum(x[key] for x in rows) for key in (
        "ok", "cost", "oracle", "missed", "no_hit", "timeout", "discarded", "attempts",
        "prompt", "decode", "capped", "repeats", "repeat_tokens", "invalid")}
    require(total["cost"] == total["prompt"]+total["decode"], "Token ledger disagrees")
    return {**total, "n":len(rows), "interval":wilson(total["ok"], len(rows)),
            "family":{f:sum(r["ok"] for r in rows if r["family"] == f) for f in FAMILIES},
            "width":dict(Counter(str(r["attempts"]) for r in rows)),
            "timing":{col:distribution([r[col] for r in rows if r[col] is not None])
                      for col in ("elapsed", "penalty", "conform")}}


def contrast(left, right):
    report = compare(left, right)
    draws = bootstrap(tuple(r["family"] for r in left))
    for kind in ("elapsed", "penalty"):
        saved = np.array([b[kind]-a[kind] for a,b in zip(left,right)])
        lo, hi = np.quantile(saved[draws].mean(axis=1), [.025, .975]).tolist()
        report[kind+"_saved"] = dict(seconds=float(saved.mean()), ci=[lo, hi], positive=lo > 0)
    return report


def wallet(entries, per_task):
    initial = per_task*len(entries)
    money = initial
    count = Counter(ok=0, partial=0, attempts=0, cost=0, served=0)
    for entry in entries:
        current = entry.prefix(money)
        if current is not None:
            require(0 < current["cost"] <= min(money, LIMIT), "Overdrawn wallet")
            count.update(current)
            count["served"] += 1
            money -= current["cost"]
    require(money == initial-count["cost"], "Unbalanced wallet")
    return dict(count, available=initial, left=money, unserved=len(entries)-count["served"])


def same_workers(left, right):
    equal_counts = Counter(rows=0, all_equal=0, exact=0, same_choice=0, candidates=0, same_label=0)
    for a,b in zip(left, right, strict=True):
        keys = a.raw["order"]
        require(keys == b.raw["order"], "Paired serial/parallel identities differ")
        require(a.case["task"] == b.case["task"], "Paired tasks differ")
        equal_counts["rows"] += 1
        equal_counts["candidates"] += len(keys)
        exact = 0
        for k in keys:
            w, v = a.raw["workers"][k], b.raw["workers"][k]
            require(w["seed"] == v["seed"] and w["prompt"] == v["prompt"],
                    "Paired execution changed the seed or prompt length")
            if w["text"] == v["text"] and w["finish"] == v["finish"]:
                exact += 1
        def chosen(entry):
            return entry.blind[entry.raw["choice"]].key
        equal_counts["exact"] += exact
        equal_counts["all_equal"] += int(exact == len(keys))
        equal_counts["same_choice"] += int(bool(chosen(a)) and chosen(a) == chosen(b))
        equal_counts["same_label"] += int(a.labels[a.raw["choice"]] == b.labels[b.raw["choice"]])
    return dict(equal_counts)


def report(data):
    summary = {arm: [v.metrics() for v in vs] for arm,vs in data.items()}
    return dict(arms={name:aggregate(rows) for name,rows in summary.items()},
                comparisons={a+"-vs-"+b:contrast(summary[a],summary[b]) for a,b in PAIRS},
                wallets={str(k):{arm:wallet(rows,k) for arm,rows in data.items()} for k in WALLETS},
                agreement=same_workers(data["samples"], data["serial"]))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--restarts-after",type=int,nargs="+",default=[])
    starts=parser.parse_args().restarts_after
    if not __debug__:
        raise ValueError("Run with Python checks enabled")
    tasks = panel()
    identity = locked()
    path = lab() / "parallel-public.sqlite"
    with closing(sqlite3.connect(path.as_uri()+"?mode=ro", uri=True)) as db:
        db.execute("BEGIN")
        raw, warm = read_rows(db, tasks, identity, starts)
    data = {arm:[Observation(c, arm, raw[c["task"],arm], {}).validate() for c in tasks] for arm in ARMS}
    # Nothing calls the answer loader until all blind validation has finished.
    gold = results_for(tasks)
    for trials in data.values():
        for obs in trials:
            obs.label(gold[obs.case["task"]])
    out = report(data)
    if starts:
        drop = {n//len(ARMS) for n in [0, *starts]}
        sensitivity={arm:[r for i,r in enumerate(rows) if i not in drop] for arm,rows in data.items()}
        out["omitting_start_cases"] = dict(removed=sorted(drop), **report(sensitivity))
    out["warm"] = warm
    out["tickcount64"] = os.getenv("ENS_LAB_TICKCOUNT64") == "1"
    out["protocol"] = hash_string(identity)
    certificate = "".join(canonical(dict(family=c["family"], id=c["task"],
        observations=[data[a][i].certificate() for a in order(c["task"])]))+"\n"
        for i,c in enumerate(tasks)).encode("utf8")
    out["digest"] = hashlib.sha256(certificate).hexdigest()
    folder = lab() / "public" / "results"
    folder.mkdir(parents=True, exist_ok=True)
    (folder/"parallel-local.jsonl").write_bytes(certificate)
    (folder/"parallel-aggregate.json").write_bytes((canonical(out)+"\n").encode())
    print("Verified", len(raw), "timed trials.", "Warm-up", warm)
    for arm, stats in out["arms"].items():
        print(arm, stats["ok"], "/", stats["n"], stats["cost"], "tokens,",
              round(stats["timing"]["elapsed"]["mean"],3), "s mean,",
              stats["missed"], "lost correct minorities")
    print("Independent input digest", out["digest"])


if __name__ == "__main__":
    main()
