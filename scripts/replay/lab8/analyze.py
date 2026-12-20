"""Freeze on development once. Score public, paired prefixes. Export aggregate and replay audits."""
from __future__ import annotations

import argparse
from collections import Counter
from itertools import combinations
import json
import math
from pathlib import Path

from assets import lab, MODELS
from cases import BUDGET, WINDOW, IDS, LANES, canonical, hash_string, cases
from policy import OPTIONS, SINGLE, SMALL, SOLOS, ADAPTIVE, Policy, run
from score import FROZEN, observations, frozen_hashes, read_freeze
from statistics8 import compare, wilson

NO_CEILING = 5*WINDOW
BUDGETS = (BUDGET, 2*BUDGET, NO_CEILING)


def decide(data, policy, cap=BUDGET):
    result = []
    for c, raw, blind, labels in data:
        selected, lanes = run(policy, c["tools"], blind.__getitem__, cap)
        choices = [blind[j] for j in lanes]
        keys = set()
        repeats = []
        for key in lanes:
            proposed = blind[key].key
            if proposed and proposed in keys:
                repeats.append(key)
            if proposed:
                keys.add(proposed)
        ok = labels[selected]
        first = next((i for i,lane in enumerate(lanes) if labels[lane]), None)
        result.append(dict(
            id=c["task"], family=c["family"], ok=ok,
            selected=selected, used=lanes, width=len(lanes),
            schema=blind[selected].schema,
            oracle=first is not None, lost=not ok and first is not None,
            first_right=None if first is None else first+1,
            repeats=len(repeats), repeat_tokens=sum(blind[k].cost for k in repeats),
            invalid=sum(not item.schema for item in choices),
            cost=sum(item.cost for item in choices),
            prompt=sum(raw[k]["prompt"] for k in lanes),
            decode=sum(raw[k]["decode"] for k in lanes)))
    return result


def summarize(rows):
    n = len(rows)
    columns = ("ok", "width", "oracle", "lost", "repeats", "repeat_tokens", "invalid", "cost", "prompt", "decode")
    total = {key:sum(row[key] for row in rows) for key in columns}
    return {**total, "n":n, "interval":wilson(total["ok"],n),
            "distribution": dict(sorted(Counter(r["width"] for r in rows).items())),
            "schema_only":sum(r["schema"] and not r["ok"] for r in rows),
            "reference_only":sum(r["ok"] and not r["schema"] for r in rows)}


def best(data, options):
    scores = {}
    for p in options:
        rows = decide(data, p)
        scores[p] = (-sum(r["ok"] for r in rows), sum(r["cost"] for r in rows), p.name)
    key = min(options, key=scores.get)
    return (*scores[key], key)


def fit():
    rows = {m:list(observations(m,"dev")) for m in MODELS}
    leaders = {m:best(data,SOLOS) for m,data in rows.items()}
    model = min(leaders, key=lambda k: leaders[k][:3])
    spec = {"model":model, "solo":leaders[model][-1].name,
            "adaptive":best(rows[model], ADAPTIVE)[-1].name,
            "models":{m:{"solo":leaders[m][-1].name,
                          "adaptive":best(data, ADAPTIVE)[-1].name} for m,data in rows.items()},
            "sha256":frozen_hashes()}
    for m, data in rows.items():
        for p in OPTIONS:
            summary = summarize(decide(data, p))
            print(m, p.name, summary["ok"], "/", summary["n"], summary["cost"], "tokens")
    return spec


def errors(data, pool):
    """Pearson correlation of correctness indicators. Shared task difficulty is a confounder."""
    out = []
    for a,b in combinations(LANES[pool],2):
        counts = Counter((x[a],x[b]) for c,r,p,x in data)
        den = math.sqrt(math.prod(sum(v for pair,v in counts.items() if pair[k]==j)
                                  for k in range(2) for j in (True,False)))
        phi = (counts[0,0]*counts[1,1] - counts[1,0]*counts[0,1])/den if den else None
        out.append(dict(pair=[a,b], phi=phi, both_fail=counts[0,0]))
    return out


def ledger(data):
    """Only public labels, equivalence classes, accounting and timing. No generated text."""
    out = []
    for c, raw, blind, labels in data:
        classes = {}
        attempts = []
        for k in IDS:
            b, r = blind[k], raw[k]
            key = classes.setdefault(b.key,len(classes)+1) if b.key else 0
            attempts.append([int(labels[k]), int(b.schema), key, r["prompt"],r["decode"],
                             r["seed"],int(r["finish"]=="stop"),int(r["think"]),round(r["wall"]*1000)])
        out.append([c["task"], c["family"], len(c["tools"]),attempts])
    return "".join(canonical(row)+"\n" for row in out)


def summary(model, split, spec):
    data = list(observations(model, split))
    name = lambda p: next(x for x in OPTIONS if x.name == p)
    solo = name(spec["models"][model]["solo"])
    adaptive = name(spec["models"][model]["adaptive"])
    hindsight = best(data,SOLOS)[3]
    options = [SINGLE, SMALL, solo, adaptive, hindsight,
               Policy("samples",adaptive.size,adaptive.stop),
               *(p for p in OPTIONS if p.stop == "fixed")]
    rows = {p:decide(data,p) for p in options}
    proposals = [row for c,raw,b,g in data for row in raw.values()]
    text = ledger(data)
    sig = lambda c: hash_string(canonical([c["question"], c["tools"]]))
    known = {sig(c) for c in cases("dev")} if split != "dev" else set()
    result = dict(
        model=model, split=split, spec=spec["models"][model], hindsight=hindsight.name,
        n=len(data), collection=dict(
            attempts=len(proposals), finishes=dict(Counter(r["finish"] for r in proposals)),
            prompt=sum(r["prompt"] for r in proposals), decode=sum(r["decode"] for r in proposals),
            thinking=sum(r["think"] for r in proposals),
            service_seconds=round(sum(r["wall"] for r in proposals),2)),
        overlap_dev=sum(sig(c) in known for c,r,b,g in data),
        duplicates=len(data)-len({sig(c) for c,r,b,g in data}),
        ledger=hash_string(text),
        correlations={k:errors(data,k) for k in ["roles","samples"]},
        profiles={str(cap): {p.name:summarize(decide(data,p,cap)) for p in rows} for cap in BUDGETS},
        paired={p.name:compare(rows[adaptive],rows[p]) for p in dict.fromkeys(options[:6])})
    root = lab() / "public" / "results"
    root.mkdir(parents=True, exist_ok=True)
    (root/f"{model}-{split}.jsonl").write_text(text,encoding="utf8",newline="\n")
    (root/f"{model}-{split}.json").write_text(json.dumps(result,allow_nan=False,indent=1)+"\n",encoding="utf8",newline="\n")
    print(model, split, result["collection"])
    for p in dict.fromkeys(options[:6]):
        s = summarize(rows[p])
        print(p.name, s["ok"],"/",s["n"],s["lost"],"lost",s["cost"], "tokens")
    print("Adaptive vs dev solo", canonical(result["paired"][solo.name]))


def main():
    cmd = argparse.ArgumentParser()
    cmd.add_argument("action",choices=["fit","dev","test","replication"])
    cmd.add_argument("--freeze",action="store_true")
    a = cmd.parse_args()
    if a.action == "fit":
        spec = fit()
        if a.freeze:
            with FROZEN.open("x",encoding="utf8",newline="\n") as f:
                json.dump(spec,f,indent=2)
                f.write("\n")
        print(canonical(spec["models"]), spec["model"])
    else:
        spec = read_freeze()
        for model in MODELS:
            summary(model,a.action,spec)


if __name__ == "__main__":
    main()
