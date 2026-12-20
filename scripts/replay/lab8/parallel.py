"""Time independent local requests on a held-out, paired, randomized crossover.

No training, reference answers or account calls in this process. See parallel-design.md.
"""
from __future__ import annotations

from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import time

from assets import FAMILIES, lab, digest
from cases import canonical, cases, manifest, hash_string, request, LANES, CAP, WINDOW
from policy import Policy, enough, proposal, select
from runtime import server

N = 32
LIMIT = 4*WINDOW
ARMS = {
    "one": Policy("samples", 1),
    "solo": Policy("samples", 2, "schema"),
    "adaptive": Policy("roles", 5, "schema"),
    "two": Policy("roles", 2),
    "three": Policy("roles", 3),
    "four": Policy("roles", 4),
    "samples": Policy("samples", 4),
    "serial": Policy("samples", 4)
}
TOGETHER = {"two", "three", "four", "samples"}


def panel():
    count, tasks = Counter(), []
    for case in cases("replication"):
        if count[case["family"]] < N:
            count[case["family"]] += 1
            tasks.append(case)
    assert count == Counter({f: N for f in FAMILIES})
    return tasks


def order(task):
    return sorted(ARMS, key=lambda a: hash_string("timing/8.1/" + task + "/" + a))


def locked():
    here = Path(__file__).resolve().parent
    frozen = json.loads((here / "frozen.json").read_text("utf8"))
    assert frozen["model"] == "8b"
    for arm in ("solo", "adaptive"):
        assert frozen[arm] == ARMS[arm].name
    for file, stamp in frozen["sha256"].items():
        if digest(here / file) != stamp:
            raise ValueError("Frozen dependencies changed")
    return canonical(dict(generator=manifest("8b", "replication"), protocol="timing-1",
                          panel=[r["task"] for r in panel()], script=digest(Path(__file__)),
                          arms={k: v.name for k, v in ARMS.items()}, slots=4, budget=LIMIT))


def ledger(file, identity):
    db = sqlite3.connect(file)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA synchronous=FULL")
    db.execute("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, value TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS trial (task TEXT NOT NULL, arm TEXT NOT NULL, payload TEXT, PRIMARY KEY(task,arm))")
    db.execute("INSERT OR IGNORE INTO settings VALUES (1,?)", (identity,))
    db.commit()
    if db.execute("SELECT value FROM settings WHERE id=1").fetchone() != (identity,):
        raise ValueError("Protocol changed, keep the original ledger")
    if db.execute("SELECT count(*) FROM trial WHERE payload IS NULL").fetchone()[0]:
        raise RuntimeError("Interrupted attempt. No automatic retry with unknown work or latency.")
    return db


def once(db, task, arm, effect):
    with db:
        win = db.execute("INSERT OR IGNORE INTO trial VALUES(?,?,NULL)", (task, arm))
    if win.rowcount != 1:
        row = db.execute("SELECT payload FROM trial WHERE task=? AND arm=?", (task, arm)).fetchone()
        if not row or not row[0]:
            raise RuntimeError("Occupied or interrupted trial")
        return False
    value = effect()
    with db:
        done = db.execute("UPDATE trial SET payload=? WHERE task=? AND arm=? AND payload IS NULL",
                          (canonical(value), task, arm))
        assert done.rowcount == 1
    return True


def trial(case, arm, call, pool):
    start = time.perf_counter()
    policy = ARMS[arm]
    lanes = LANES[policy.pool][:policy.size]
    workers, seen = {}, {}
    remaining = LIMIT

    def run(lane):
        messages, seed = request(case, lane)
        raw = call(messages, CAP, seed)
        public = proposal(case["tools"], raw)
        if type(public.cost) is not int or not 0 < public.cost <= WINDOW:
            raise ValueError("Request outside window")
        return {**raw, "seed": seed, "returned": time.perf_counter()-start}, public

    if arm in TOGETHER:
        assert len(lanes)*WINDOW <= remaining
        outstanding = {pool.submit(run, lane): lane for lane in lanes}
        for future in as_completed(outstanding):
            lane = outstanding[future]
            workers[lane], seen[lane] = future.result()
            remaining -= seen[lane].cost
    else:
        for lane in lanes:
            if remaining < WINDOW or enough(policy, list(seen.values()), case["tools"]):
                break
            workers[lane], seen[lane] = run(lane)
            remaining -= seen[lane].cost
    used = list(lanes[:len(workers)])
    assert set(used) == seen.keys() and remaining >= 0
    choice = used[select(policy, [seen[x] for x in used])]
    elapsed = time.perf_counter()-start
    return dict(workers=workers, choice=choice, order=used, spent=LIMIT-remaining, elapsed=elapsed)


def ready_now(ready):
    if not ready() or (lab() / "STOP").exists():
        raise RuntimeError("Stopped at checkpoint")
    gpu = os.environ.get("ENS_LAB_NVIDIA")
    if gpu and int(subprocess.check_output(["nvidia-smi", "-i", gpu, "--query-gpu=temperature.gpu",
                                           "--format=csv,noheader,nounits"], text=True, timeout=6).strip()) >= 80:
        raise RuntimeError("Thermal reserve lost")


def main():
    tasks = panel()
    db = ledger(lab() / "parallel-public.sqlite", locked())
    total = len(tasks)*len(ARMS)
    seen = set(db.execute("SELECT task,arm FROM trial WHERE task<>'warm'"))
    if len(seen) == total:
        print("complete", total)
        return
    print("Local timing", total, "remaining", total-len(seen), flush=True)
    start = time.monotonic()
    with server("8b", slots=4) as (call, ready), ThreadPoolExecutor(max_workers=4) as pool:
        ready_now(ready)
        warm = db.execute("SELECT count(*) FROM trial WHERE task='warm'").fetchone()[0]
        once(db, "warm", str(warm), lambda: call([{"role":"user","content":"Return only an empty JSON array."}],128,992))
        done = len(seen)
        for i, case in enumerate(tasks):
            task = case["task"]
            for arm in order(task):
                if (task,arm) in seen:
                    continue
                ready_now(ready)
                if once(db, task, arm, lambda: trial(case, arm, call, pool)):
                    done += 1
            print("timed", i+1, "of", len(tasks), "cases", done, "trials in", round(time.monotonic()-start,1), "s", flush=True)
    assert done == total
    print("complete", done)
    db.close()


if __name__ == "__main__":
    main()
