"""Collect independent proposals and a sequential repair on public BFCL inputs only.

Each completed request is a single, durable SQLite row. Reruns use the original
manifest or stop. Never persist a reasoning trace. Never execute a proposal.
"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import sqlite3
import time
from assets import lab
from cases import cases, canonical, request, CAP, IDS, manifest
from runtime import server


def database(which, split):
    return lab() / f"{which}-{split}-public.sqlite"


def open_db(which, split):
    db = sqlite3.connect(database(which, split))
    db.execute("PRAGMA busy_timeout = 5000")
    db.execute("PRAGMA journal_mode = WAL")
    db.execute("PRAGMA synchronous = FULL")
    db.execute("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, manifest TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS response (task TEXT NOT NULL, lane TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY(task,lane))")
    meta = canonical(manifest(which, split))
    db.execute("INSERT OR IGNORE INTO settings VALUES (1, ?)", (meta,))
    db.commit()
    if db.execute("SELECT manifest FROM settings WHERE id=1").fetchone()[0] != meta:
        raise RuntimeError("Run manifest changed. Retain the original records and use a fresh directory.")
    return db


def run(which, split, slots):
    if split == 'test' and not (Path(__file__).with_name('frozen.json')).is_file():
        raise RuntimeError("Freeze challenger policies before running confirmation")
    rows = cases(split)
    db = open_db(which, split)
    have = {(t, w): json.loads(r) for t,w,r in db.execute("SELECT task,lane,row FROM response")}
    total = len(rows) * len(IDS)
    if len(have) == total:
        print("complete", total)
        return
    started = time.monotonic()
    print("public benchmark", which, split, "slots", slots, "remaining", total - len(have), flush=True)
    with server(which, slots=slots) as (call, ready), ThreadPoolExecutor(max_workers=slots) as pool:

        def one(case, worker, previous):
            messages, seed = request(case, worker, previous)
            response = call(messages, CAP, seed)
            # Infrastructure failures raise and halt. Completed timeouts and truncated
            # generations are scored as failures, never silently replaced.
            return {**response, "seed": seed}

        # Random task order shared across variants. Rotate which proposals are
        # generated first within a block. No worker sees another except revision.
        for start in range(0, len(rows), 16):
            batch = rows[start:start+16]
            block = start // 16
            order = list(IDS[1:])
            i = block % len(order)
            for lane in ["initial"] + order[i:] + order[:i]:
                todo = [r for r in batch if (r['task'],lane) not in have]
                if not todo:
                    continue
                if not ready() or (lab() / "STOP").exists():
                    raise RuntimeError("Stopped cleanly at a checkpoint")
                futures = {}
                for c in todo:
                    first = have.get((c["task"],"initial"), {})
                    f = pool.submit(one,c,lane,first.get('text','') if lane=="revision" else '')
                    futures[f] = c['task']
                for f in as_completed(futures):
                    row = f.result()
                    key = (futures[f],lane)
                    with db:
                        db.execute("INSERT INTO response VALUES(?,?,?)", (*key, canonical(row)))
                    have[key] = row
                print("collected", len(have), "of", total, "after", round(time.monotonic()-started), "s", flush=True)
    n = db.execute("SELECT count(*) FROM response").fetchone()[0]
    if n != total:
        raise RuntimeError("Incomplete run")
    db.close()
    print("complete", n, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model", choices=["4b","8b"])
    parser.add_argument("split", choices=["dev", "test", "replication"])
    parser.add_argument("--slots", type=int, default=4)
    args = parser.parse_args()
    run(args.model, args.split, args.slots)
