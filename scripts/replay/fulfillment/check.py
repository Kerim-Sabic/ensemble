"""Offline independent oracle for the Northwind four-view exercise. Python 3.11+."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import random
import re
import sqlite3

TABLES = {
    "config": "today",
    "stores": "id",
    "orders": "id store_id customer_id day subtotal cancelled_day",
    "events": "id order_id day kind cents ref",
    "bins": "id store_id sku_id day units",
    "lines": "id order_id sku_id qty shipped_day",
}
VIEWS = {
    "payments": "order_id paid due settled",
    "revenue": "day store_id open_orders buyers billed collected overdue",
    "inventory": "store_id sku_id on_hand reserved free_units shortage",
    "dispatch": "day store_id sku_id on_hand reserved shortage priority",
}
REQUIRES = {"revenue": "payments", "inventory": "payments", "dispatch": "inventory"}
DASHBOARD = """SELECT r.day,r.store_id,r.collected,d.sku_id,d.shortage,d.priority
 FROM revenue r LEFT JOIN dispatch d USING(day,store_id)"""


def fixture(seed):
    rng = random.Random(seed)
    day = rng.randrange(-10, 2000)
    data = dict(config=[(day,)], stores=[(1,), (2,), (3,), (4,)],
                orders=[], events=[], bins=[], lines=[])
    if seed == 0:
        return data
    if seed == 1:
        data["orders"] = [(1, 1, 1, day-7, 100, None), (2, 1, 1, day, 0, None),
                          (3, 1, 2, day-9, 120, day), (4, 2, 2, day+1, 70, None),
                          (5, 1, 3, day-8, 50, None), (6, 2, 3, day, 30, day+1)]
        data["events"] = [(1, 1, day, "charge", 100, "a"), (2, 1, day, "hold", 10, "a"),
                          (3, 1, day-5, "charge", 60, "b"), (4, 1, day-8, "charge", 31, "b"),
                          (5, 5, day, "charge", 500, "a"), (6, 5, day+1, "refund", 1, "a"),
                          (7, 6, day, "refund", 40, "a")]
        data["bins"] = [(1, 1, 2, day, 2), (2, 1, 2, day, 0), (3, 1, 2, day+1, 10),
                        (4, 2, 1, day, -2), (5, 3, 5, day, 2), (6, 3, 6, day+1, 3)]
        data["lines"] = [(1, 1, 7, 9, None), (2, 2, 1, 3, None), (3, 2, 2, 3, day+1),
                         (4, 2, 3, 3, None), (5, 3, 5, 1, None), (6, 5, 1, 9, day),
                         (7, 4, 6, 12, None), (8, 6, 7, 1, None)]
        return data
    for i in range(1, 32):
        start = day + rng.randrange(-12, 3)
        end = rng.choice([None, None, None, start + rng.randrange(0, 15)])
        data["orders"].append((i, rng.randint(1, 3), rng.randint(1, 9), start, rng.choice([0, 40, 80, 110]), end))
        for _ in range(rng.randrange(8)):
            data["events"].append((len(data["events"])+1, i, start+rng.randrange(-2, 14),
                                   rng.choice(["charge", "charge", "refund", "hold"]), rng.randrange(200), rng.choice("abc")))
        for _ in range(rng.randrange(5)):
            data["lines"].append((len(data["lines"])+1, i, rng.randint(1, 8),
                                  rng.randint(1, 6), rng.choice([None, None, day, day-1, day+1])))
    for i in range(1, 55):
        data["bins"].append((i, rng.randint(1, 3), rng.randint(1, 7), day+rng.randint(-2, 1), rng.randint(-5, 7)))
    for rows in data.values():
        rng.shuffle(rows)
    return data


def expected(data):
    today = data["config"][0][0]
    active = {r[0]: r for r in data["orders"] if r[3] <= today and (r[5] is None or r[5] > today)}
    corrections = {}
    for event in sorted(data["events"]):
        if event[2] <= today:
            corrections[event[1], event[5]] = event
    balances = defaultdict(int)
    for _, order, day, kind, cents, _ in corrections.values():
        if order in active and day >= active[order][3]:
            balances[order] += cents * {"charge": 1, "hold": 0, "refund": -1}[kind]
    owed = {i: max(0, r[4]-max(0, balances[i])) for i, r in active.items()}
    payments = [(i, max(0, balances[i]), due, int(due == 0)) for i, due in owed.items()]
    stock, reserved = {}, defaultdict(int)
    for _, store, sku, day, units in sorted(data["bins"], key=lambda r: (r[3], r[0])):
        if day <= today:
            stock[store, sku] = units
    for _, order, sku, qty, shipped in data["lines"]:
        if order in active and (shipped is None or shipped > today):
            reserved[active[order][1], sku] += qty if owed[order] == 0 else 0
    inventory = []
    for key in stock.keys() | reserved.keys():
        units, held = stock.get(key, 0), reserved[key]
        inventory.append((*key, units, held, max(0, units-held), max(0, held-units)))
    revenue, dispatch, dashboard = [], [], []
    for store, in data["stores"]:
        orders = [r for r in active.values() if r[1] == store]
        billed = sum(r[4] for r in orders)
        collected = billed - sum(owed[r[0]] for r in orders)
        revenue.append((today, store, len(orders), len({r[2] for r in orders}), billed,
                        collected, sum(owed[r[0]] for r in orders if today-r[3] >= 7)))
        picks = sorted([r for r in inventory if r[0] == store and r[5]], key=lambda r: (-r[5], -r[3], r[1]))[:2]
        if not picks:
            dashboard.append((today, store, collected, None, None, None))
        for rank, (_, sku, units, held, _, shortage) in enumerate(picks, 1):
            dispatch.append((today, store, sku, units, held, shortage, rank))
            dashboard.append((today, store, collected, sku, shortage, rank))
    return dict(payments=payments, revenue=revenue, inventory=inventory, dispatch=dispatch, dashboard=dashboard)


def score(folder, seeds=range(50)):
    scripts = {}
    for view in VIEWS:
        file = folder / (view + ".sql")
        if not file.is_file() or file.stat().st_size > 32000:
            raise ValueError(f"Missing or oversized {view}")
        sql = file.read_text(encoding="utf-8-sig").strip()
        if not re.match(r"^(select|with)\b", sql, re.I) or re.search(r";|--|/\*", sql):
            raise ValueError(f"Expected one plain query for {view}")
        scripts[view] = sql
    hits = {v: 0 for v in [*VIEWS, "dashboard"]}
    errors = {}
    for seed in seeds:
        data = fixture(seed)
        db = sqlite3.connect(":memory:")
        try:
            for table, keys in TABLES.items():
                columns = []
                for key in keys.split():
                    kind = "TEXT" if key in ("kind", "ref") else "INTEGER"
                    constraint = "PRIMARY KEY" if key == "id" else "NOT NULL"
                    if key in ("cancelled_day", "shipped_day"):
                        constraint = ""
                    columns.append(f"{key} {kind} {constraint}")
                db.execute(f"CREATE TABLE {table} ({','.join(columns)})")
                db.executemany(f"INSERT INTO {table} VALUES ({','.join('?' for _ in columns)})", data[table])
            db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 1000000)
            db.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
            db.setlimit(sqlite3.SQLITE_LIMIT_EXPR_DEPTH, 64)
            for view, sql in scripts.items():
                db.execute(f"CREATE VIEW {view} AS {sql}")
            db.execute("PRAGMA query_only=ON")
            # SQLite resolves actual sources, even behind aliases and CTEs. A query
            # that copies a producer's logic can match all rows yet violate its contract.
            sources = set()

            def track_reads(action, arg1, arg2, db_name, origin):
                if action == sqlite3.SQLITE_READ:
                    sources.add(arg1)
                return authorize(action, arg1, arg2, db_name, origin)

            db.set_authorizer(track_reads)
            for view, rows in expected(data).items():
                try:
                    count = 0
                    def within_limit():
                        nonlocal count
                        count += 1
                        return int(count > 5000)
                    db.set_progress_handler(within_limit, 1000)
                    sources.clear()
                    cur = db.execute(DASHBOARD if view == "dashboard" else f"SELECT * FROM {view}")
                    if view in REQUIRES and REQUIRES[view] not in sources:
                        raise ValueError(f"must read {REQUIRES[view]}")
                    got = cur.fetchmany(len(rows) + 1)
                    columns = [c[0] for c in cur.description]
                    if view in VIEWS and columns != VIEWS[view].split():
                        raise ValueError("column names or order")
                    if any(type(v) is not int and v is not None for r in got for v in r) or sorted(got, key=repr) != sorted(rows, key=repr):
                        raise ValueError("row values, types or multiplicity")
                    hits[view] += 1
                except (sqlite3.Error, ValueError) as e:
                    errors.setdefault(view, f"seed {seed}: {e}")
        finally:
            db.close()
    return {"passed": sum(hits.values()), "total": len(seeds) * len(hits), "by_view": hits, "first_error": errors}


def authorize(action, arg1, arg2, db_name, view):
    if action in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_RECURSIVE):
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_FUNCTION and arg2 in {
        "coalesce", "ifnull", "max", "min", "sum", "count", "row_number", "rank",
        "dense_rank", "abs", "nullif", "iif", "first_value", "last_value", "round", "total"
    }:
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folders", nargs="+", type=Path)
    failed = False
    for item in parser.parse_args().folders:
        try:
            result = score(item)
            print(item, json.dumps(result))
            if result["passed"] != result["total"]:
                failed = True
        except (ValueError, sqlite3.Error) as error:
            print(item, "INVALID", error)
            failed = True
    raise SystemExit(int(failed))
