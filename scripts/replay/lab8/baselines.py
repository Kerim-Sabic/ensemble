"""Recompute the dual-baseline analysis from PACE's public long-form ledger.

Uses Python grouping of component probabilities plus independent SQLite
self-joins on the authors' effect column. No study text or private accounts.
"""
from __future__ import annotations

from collections import Counter, defaultdict
import csv
import json
import math
import sqlite3
from statistics import mean
from assets import fetch, lab

REV = "7b9fb65168a3073dc701e9ecde7b95917eb387ba"
CSV = "baseline_tier_contrasts.csv"
URL = f"https://raw.githubusercontent.com/mahmoudsajjadi/pace/{REV}/data/{CSV}"
SHA = "b4c37ac7e823ef45bafd44012bcd446ca13b4959ce47c3c82778be52c0aebf25"
EPS = 1e-12


def same(a, b):
    return math.isclose(float(a), float(b), abs_tol=EPS, rel_tol=0)


def pairs(rows):
    keyed = {}
    for r in rows:
        k = r["key"], r["category"]
        assert r["key"].split("|")[0] == r["study"] and len(k[0].split("|")) == 4
        for name in ("p_base", "p_mas"):
            assert 0 <= float(r[name]) <= 1
        assert same(float(r["p_mas"]) - float(r["p_base"]), r["d"])
        if k[1] not in ("A", "B"):
            continue
        if k in keyed:
            raise ValueError("Ambiguous dual-baseline key")
        keyed[k] = r
    groups = {}
    wins = reversals = counter_reversals = n = 0
    for (key, kind), a in keyed.items():
        b = keyed.get((key, "B"))
        if kind != "A" or not b:
            continue
        assert a["study"] == b["study"] and same(a["p_mas"], b["p_mas"]) and same(a["n"], b["n"])
        cell = tuple(key.split("|")[:3])
        greedy = float(a["p_base"])
        sampled = float(b["p_base"])
        team = float(a["p_mas"])
        wins += team - greedy > EPS
        reversals += team - greedy > EPS and team - sampled <= EPS
        counter_reversals += team - greedy <= EPS and team - sampled > EPS
        n += 1
        prev = groups.setdefault(cell, (greedy, sampled))
        if not (same(prev[0], greedy) and same(prev[1], sampled)):
            raise ValueError("Different baseline strengths share a cell")
    studies = defaultdict(list)
    for (s, _, _), (a, b) in groups.items():
        studies[s].append(a-b)
    changes = {k: mean(v) for k, v in sorted(studies.items())}
    without = {s: mean(v for k, v in changes.items() if k != s) for s in changes}
    return dict(contrasts=n, positives=wins, flips=reversals, opposite_flips=counter_reversals,
                cells=len(groups), negative=sum(a-b < -EPS for a,b in groups.values()),
                cell_weighted=mean(a-b for a,b in groups.values()),
                by_study=changes, study_weighted=mean(changes.values()), omitted=without)


def sql_check(rows, report):
    # Do the join using the original full key, derive cell using a different
    # direction of split and compute on the source effect column directly.
    sql = sqlite3.connect(":memory:")
    try:
        sql.execute("CREATE TABLE scores(s TEXT, k TEXT, cell TEXT, g TEXT, d REAL)")
        sql.executemany("INSERT INTO scores VALUES(?,?,?,?,?)",
                        [(r["study"], r["key"], r["key"].rsplit("|", 1)[0], r["category"], float(r["d"])) for r in rows])
        sql.execute("""CREATE VIEW paired AS SELECT x.s,x.cell,x.d AS a,y.d AS b
            FROM scores x JOIN scores y ON x.k=y.k AND x.s=y.s
            WHERE x.g='A' AND y.g='B' """)
        n,p,f,c = sql.execute("""SELECT count(*),sum(a>1e-12),
            sum(a>1e-12 AND b<=1e-12),sum(a<=1e-12 AND b>1e-12) FROM paired""").fetchone()
        assert [n,p,f,c] == [report[k] for k in ["contrasts", "positives", "flips", "opposite_flips"]]
        sql.execute("CREATE VIEW cells AS SELECT s,cell,avg(b-a) AS delta FROM paired GROUP BY s,cell")
        n,neg,m = sql.execute("SELECT count(*),sum(delta < -1e-12),avg(delta) FROM cells").fetchone()
        assert (n,neg) == (report["cells"],report["negative"]) and same(m,report["cell_weighted"])
        s = dict(sql.execute("SELECT s,avg(delta) FROM cells GROUP BY s"))
        assert set(s) == set(report["by_study"])
        assert all(same(v,report["by_study"][k]) for k,v in s.items())
        assert same(sum(s.values())/len(s),report["study_weighted"])
    finally:
        sql.close()


def run():
    source = lab() / "public" / "replications" / CSV
    fetch(URL, source, 93253, SHA)
    with source.open(encoding="utf8",newline="") as f:
        data = list(csv.DictReader(f))
    r = pairs(data)
    sql_check(data, r)
    r.update(source=REV, rows=len(data), studies=len({row["study"] for row in data}),
             total=dict(Counter(row["category"] for row in data)),
             missing_cost=dict(Counter(row["category"] for row in data if not row["cost_ratio"])))
    r["matches_publication"] = (r["contrasts"],r["positives"],r["flips"],len(r["by_study"]),
                                r["cells"],r["negative"],round(r["study_weighted"],3)) == (318,123,53,5,72,64,-.036)
    print(json.dumps(r,indent=2))
    out=lab() / "public" / "results" / "baselines.json"
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(r,indent=2)+"\n",encoding="utf8",newline="\n")
    if not r["matches_publication"]:
        raise ValueError("Ledger and paper disagree. Check the cell definition.")


if __name__ == "__main__":
    run()
