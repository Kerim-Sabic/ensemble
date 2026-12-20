"""What is the best *possible* gain from seeing more archived patches?

Only read public evaluation flags, cost/call counts and submission metadata.
No submitted code, tool command, task description or patch is downloaded.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from itertools import combinations
import json
from math import comb, isclose, prod, isfinite
from pathlib import Path
from statistics import mean
import numpy as np
import yaml

from assets import digest, fetch, lab
from cases import canonical, hash_string
from statistics8 import bootstrap, compare

HERE = Path(__file__).resolve().parent
REV = "40f164d5b8f1d249bf95a6df8b74b577fd8e519d"
BASE = f"https://raw.githubusercontent.com/SWE-bench/experiments/{REV}/evaluation/verified/"
SALT = "ensemble-v8/software/1|"
PLAN = HERE / "sw-order.json"


def data():
    root = lab()/"public"/"software"
    pins = json.loads((HERE/"sw-pins.json").read_text("utf8"))
    info = json.loads((HERE/"sw-info.json").read_text("utf8"))
    assert pins.keys()==info.keys() and len(pins)==11
    by_model, meta = {}, {}
    for folder in sorted(pins):
        name = folder.split("mini-v2.0.0_")[1]
        p = root/(folder+".json")
        q = root/(folder+".yaml")
        fetch(BASE+folder+"/per_instance_details.json",p,*pins[folder])
        fetch(BASE+folder+"/metadata.yaml",q,*info[folder])
        by_model[name] = json.loads(p.read_bytes())
        meta[name] = yaml.safe_load(q.read_bytes())["info"]
    ids = sorted(set().union(*(set(r) for r in by_model.values())))
    if len(ids) != 500:
        raise ValueError("Unexpected cohort size")
    for rows in by_model.values():
        if not set(rows).issubset(ids) or any(type(r["resolved"]) is not bool for r in rows.values()):
            raise ValueError("Invalid outcomes")
    buckets = defaultdict(list)
    for t in ids:
        buckets[project(t)].append(t)
    dev = sorted(t for group in buckets.values() for t in sorted(group,key=lambda k:hash_string(SALT+k))[::5])
    test = sorted(set(ids)-set(dev))
    return by_model,meta,dev,test


def project(task):
    return task.rsplit("-",1)[0]


def hit(database, model, task):
    return int(database[model].get(task,{}).get("resolved",False))


def amount(database, model, task):
    v = database[model].get(task,{}).get("cost")
    return v if type(v) in (float,int) and isfinite(v) and v>0 else None


def fit(db,dev):
    solved = {m:{t for t in dev if hit(db,m,t)} for m in db}
    rank = sorted(db, key=lambda m:(-len(solved[m]),m))
    order = []
    seen = set()
    while len(order)<len(db):
        k = min((m for m in db if m not in order), key=lambda m: (-len(solved[m]-seen),m))
        order.append(k)
        seen |= solved[k]
    choice = {}
    for name in sorted(set(map(project,dev))):
        scores = {}
        sample = [t for t in dev if project(t)==name]
        for m in db:
            correct = [hit(db,m,t) for t in sample]
            p = (sum(correct)+10*len(solved[m])/len(dev))/(10+len(correct))
            values = [amount(db,m,t) for t in dev]
            price = (sum(amount(db,m,t) for t in sample)+10*mean(values))/(10+len(sample)) if all(values) else None
            scores[m] = p,price
        top = max(p for p,c in scores.values())
        eligible = [(c,m) for m,(p,c) in scores.items() if c is not None and p>=top-.02]
        choice[name] = min(eligible)[1] if eligible else min(db,key=lambda m:(-scores[m][0],m))
    return {"by_score":rank, "by_novelty":order, "by_project":choice,
            "dev":len(dev),"development_hash":hash_string(canonical(dev)),
            "files":{f:digest(HERE/f) for f in ("sw-info.json","sw-pins.json","software.py","statistics8.py")}}


def check(db, meta, ids):
    out = {}
    for m, rows in db.items():
        n = len(rows)
        passes = sum(hit(db,m,t) for t in ids)
        avg = mean(r["api_calls"] for r in rows.values())
        spend = sum(r["cost"] for r in rows.values())
        ref = meta[m]
        if not isclose(100*passes/len(ids),float(ref['resolved']),abs_tol=.051):
            raise ValueError("Score mismatch in archive: "+m)
        if not isclose(spend,float(ref["cost"]),abs_tol=.011):
            raise ValueError("Cost mismatch in archive: "+m)
        if "instance_calls" in ref and not isclose(avg,float(ref["instance_calls"]),abs_tol=.011):
            raise ValueError("Call count mismatch in archive: "+m)
        out[m] = dict(n=n,solved=passes,missing=len(ids)-n,
                      spend=spend,missing_or_nonpositive=sum(amount(db,m,t) is None for t in ids))
    return out


def curve(db, test, order):
    def array(m):
        return np.array([hit(db,m,t) for t in test],dtype=int)
    first = array(order[0])
    indices = bootstrap(tuple(map(project,test)))
    accepted = np.zeros(len(test),dtype=int)
    cost = 0.
    early = 0.
    has_price = True
    out = []
    misses = 1.
    for n,m in enumerate(order,1):
        values = [amount(db,m,t) for t in test]
        if all(values):
            cost += sum(values)
            early += sum(v for i,v in enumerate(values) if not accepted[i])
        else:
            has_price = False
        yes = array(m)
        misses *= 1-yes.mean()
        old = accepted
        accepted = np.maximum(accepted, yes)
        unique = sum(all(hit(db,q,t)==0 for q in db if q!=m) and hit(db,m,t) for t in test)
        effect = (accepted-first)[indices].mean(axis=1)
        out.append(dict(n=n,added=m,individual=int(yes.sum()),unique=unique,
                        gained=int(accepted.sum()-old.sum()),solved=int(accepted.sum()),
                        already_solved=int((yes*old).sum()),
                        independence=1-misses,
                        lift=(accepted-first).mean(),interval=np.quantile(effect,[.025,.975]).tolist(),
                        cost=cost if has_price else None,early_cost=early if has_price else None))
    return out


def average_pools(db, ids):
    n = len(db)
    winners = [sum(hit(db,m,t) for m in db) for t in ids]
    return [mean(1-comb(n-w,k)/comb(n,k) for w in winners) for k in range(1,n+1)]


def joint_failure(db, group):
    fail = {m:np.array([1-hit(db,m,t) for t in group]) for m in db}
    pairs = list(combinations(fail,2))
    return dict(n=len(group),observed=mean((fail[m]*fail[q]).mean() for m,q in pairs),
                independent=mean(fail[m].mean()*fail[q].mean() for m,q in pairs))


def judge(db, test, spec):
    solo = spec["by_score"][0]
    strongest = min(db,key=lambda m:(-sum(hit(db,m,t) for t in test),m))
    def rows(choose):
        return [dict(id=t,family=project(t),cost=amount(db,choose(t),t),ok=hit(db,choose(t),t)) for t in test]
    routed = rows(lambda t:spec["by_project"].get(project(t),solo))
    results = {}
    for model in dict.fromkeys([solo,strongest]):
        ref = rows(lambda t:model)
        if all(r["cost"] for r in ref+routed):
            results[model]=compare(routed,ref)
    return dict(n=len(test),hindsight=strongest,solo=solo,
                routed_ok=sum(r["ok"] for r in routed),
                routed_cost=sum(r["cost"] for r in routed) if all(r["cost"] for r in routed) else None,
                paired=results,
                novel=curve(db,test,spec["by_novelty"]),rank=curve(db,test,spec["by_score"]),
                random=average_pools(db,test),
                joint={k:joint_failure(db,[t for t in test if project(t)==k]) for k in sorted(set(map(project,test)))},
                all_pairs=joint_failure(db,test))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode",choices=["fit","report"])
    args = parser.parse_args()
    db,meta,dev,test = data()
    spec=fit(db,dev)
    if args.mode=="fit":
        with PLAN.open("x",encoding="utf8",newline="\n") as f:
            f.write(json.dumps(spec,indent=2)+"\n")
        print("Frozen on",len(dev),"strongest",spec["by_score"][0], "projects",len(spec["by_project"]))
    else:
        if spec!=json.loads(PLAN.read_text("utf8")):
            raise ValueError("Frozen plan mismatch")
        audit = check(db,meta,dev+test)
        print("Missing or unpriced",sum(v["missing_or_nonpositive"] for v in audit.values()))
        report=judge(db,test,spec)
        report["submissions"]=audit
        target = lab()/"public"/"results"/"software.json"
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_text(json.dumps(report,indent=1,allow_nan=False)+"\n",encoding="utf8",newline="\n")
        print("n",report["n"],"routed",report["routed_ok"],"solo",report["solo"],"hindsight",report["hindsight"])
        print("oracle", [r["solved"] for r in report["novel"]], "by score", [r["solved"] for r in report["rank"]])
        print("joint misses",report["all_pairs"])
        for m,q in report["paired"].items():
            print(m, q["wins"],q["losses"],q["ci"],q["ratio"],q["ratio_ci"])
