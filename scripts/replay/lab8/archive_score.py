"""Open a completed first-party regression ledger and repeat every verdict."""
from __future__ import annotations
import argparse
from collections import Counter
from contextlib import closing
import json
import math
import sqlite3

import numpy as np
from scipy.stats import binomtest

from archive import (ARMS, CUTOFF, LIMIT, MANIFEST, SELECTION, SOLO, checker, identity,
                     lock, order, panel, parse_answer, path_for, prompt)
from assets import lab
from cases import canonical, hash_string, WINDOW, CAP
from parallel_score import require, valid_call, seconds, wall_slack
from statistics8 import DRAWS, SEED, wilson

BUDGETS = (1280,2560,5120)


def read_db(cases,split):
    with closing(sqlite3.connect(path_for(split).as_uri()+"?mode=ro",uri=True)) as db:
        db.execute("BEGIN")
        require(db.execute("PRAGMA quick_check").fetchall()==[("ok",)],"Bad ledger")
        require(db.execute("SELECT id,value FROM settings").fetchall()==[(1,identity(split))],"Unexpected protocol")
        rows = db.execute("SELECT task,arm,payload FROM trial ORDER BY rowid").fetchall()
    expected=[("warm","0")]+[(case["id"],a) for case in cases for a in order(case)]
    require([(x,y) for x,y,_ in rows]==expected and all(z for x,y,z in rows),"Trial missing, interrupted or reordered")
    raw={(x,y):json.loads(z) for x,y,z in rows}
    require(all(canonical(raw[x,y])==z for x,y,z in rows),"Damaged record")
    require(len(raw)==len(expected),"Duplicated observation")
    warm=raw.pop(("warm","0"))
    valid_call(warm,128)
    return raw,dict(seconds=warm["wall"],cost=warm["prompt"]+warm["decode"])


def check(case,arm,run,grade):
    def stamp(x):
        return type(x) in (int,float) and math.isfinite(x) and 0<=x<=run["elapsed"]
    require(run.keys()=={"loaded","records","choice","elapsed"} and seconds(run["elapsed"]), "Run structure")
    obs=[]
    cost=0
    waves=[]
    boundary=0
    for k in ARMS[arm]:
        require(cost+WINDOW*k<=LIMIT,"Unreserved attempt")
        wave=run["records"][len(obs):len(obs)+k]
        require(len(wave)==k,"Incomplete wave")
        for w in wave:
            require(w.keys()=={"raw","seed","index","request","result","start","arrival","checked","checking"},
                    "Worker structure")
            require(type(w["index"]) is int and w["index"]==len(obs),"Worker out of order")
            messages,seed=prompt(case,arm,len(obs),obs)
            require(w["seed"]==seed and w["request"]==hash_string(canonical(messages)),"Worker context mismatch")
            raw=w["raw"]
            valid_call(raw,CAP)
            require(all(stamp(w[x]) for x in ("start","arrival","checked","checking"))
                    and boundary<=w["start"]<w["arrival"]<=w["checked"]-w["checking"]+1e-7
                    and raw["wall"]<=w["arrival"]-w["start"]+wall_slack(raw["wall"]), "Timing inconsistency")
            answer=parse_answer(raw)
            require(w["result"]==grade(case,answer),"Verdict mismatch")
            cost+=raw["prompt"]+raw["decode"]
            obs.append(w)
        waves.append(wave)
        boundary=max(w["checked"] for w in wave)
        if any(w["result"]=="pass" for w in wave):
            break
    passed=[w for w in obs if w["result"]=="pass"]
    winner=min(passed,key=lambda w:w["checked"],default=None)
    require(len(obs)==len(run["records"]) and type(run["loaded"]) is int and cost==run["loaded"]<=LIMIT,
            "Overrun or incorrect cost")
    require(run["choice"]==(winner and winner["index"]),"Lost first passing case")
    inputs=set()
    redundant=0
    tokens=0
    for w in obs:
        v=parse_answer(w["raw"])
        if v and v["input"] in inputs:
            redundant+=1
            tokens+=w["raw"]["prompt"]+w["raw"]["decode"]
        if v:
            inputs.add(v["input"])
    ok=int(bool(passed) and run["elapsed"]<=CUTOFF)
    return dict(id=case["id"],group=case["group"],ok=ok,attempts=len(obs),cost=cost,
                prompt=sum(w["raw"]["prompt"] for w in obs),decode=sum(w["raw"]["decode"] for w in obs),
                seconds=run["elapsed"],penalty=run["elapsed"] if ok else CUTOFF,
                first=winner["checked"] if winner else None, checking=sum(w["checking"] for w in obs),
                redundant=redundant,repeated_cost=tokens,timeout=int(run["elapsed"]>CUTOFF),
                surplus=max(0,len(passed)-1),waves=waves)


def totals(rows):
    n=len(rows)
    s={key:sum(r[key] for r in rows) for key in ("ok","attempts","cost","prompt","decode",
        "seconds","penalty","checking","redundant","repeated_cost","timeout","surplus")}
    time=[r["first"] for r in rows if r["first"] is not None]
    errors=Counter(w["result"] for r in rows for wave in r["waves"] for w in wave)
    require(s["cost"]==s["prompt"]+s["decode"],"Token mismatch")
    return dict(s,n=n,first_n=len(time),first_seconds=sum(time),interval=wilson(s["ok"],n),
                sizes=dict(Counter(str(r["attempts"]) for r in rows)),verdicts=dict(errors),
                group={key:sum(r["ok"] for r in rows if r["group"]==key) for key in sorted(set(r["group"] for r in rows))})


def wallet(rows,amount):
    count=len(rows)*amount
    served=cost=ok=attempts=0
    for row in rows:
        if count-cost<WINDOW*len(row["waves"][0]):
            continue
        served+=1
        for wave in row["waves"]:
            if count-cost<WINDOW*len(wave):
                break
            cost+=sum(w["raw"]["prompt"]+w["raw"]["decode"] for w in wave)
            attempts+=len(wave)
            if any(w["result"]=="pass" for w in wave):
                ok+=row["ok"]
                break
    require(cost<=count,"Exceeded shared cap")
    return dict(ok=ok,served=served,unserved=len(rows)-served,cost=cost,attempts=attempts,left=count-cost)


def paired(x,y):
    require([r["id"] for r in x]==[r["id"] for r in y],"Unpaired tasks")
    groups=sorted(set(r["group"] for r in x))
    delta=[]
    wins=losses=0
    for g in groups:
        group=[(l,r) for l,r in zip(x,y) if l["group"]==g]
        change=[l["ok"]-r["ok"] for l,r in group]
        wins+=change.count(1)
        losses+=change.count(-1)
        delta.append([sum(change),len(group),sum(l["cost"] for l,r in group),
            sum(r["cost"] for l,r in group),sum(r["penalty"]-l["penalty"] for l,r in group),
            sum(r["seconds"]-l["seconds"] for l,r in group)])
    v=np.array(delta)
    def metrics(vectors):
        ok,n,ca,cb,p,t=vectors.T
        return np.stack([ok/n,ca/cb,p/n,t/n],axis=1)
    draws=np.random.default_rng(SEED).choice(len(groups),(DRAWS,len(groups)),replace=True)
    bounds=np.quantile(metrics(v[draws].sum(axis=1)),[.025,.975],axis=0)
    drop=metrics(v.sum(axis=0)-v)
    center=metrics(v.sum(axis=0,keepdims=True))[0]
    report={}
    for j,key in enumerate(("delta","ratio","penalty_saved","seconds_saved")):
        report[key]=dict(mean=float(center[j]),ci=bounds[:,j].tolist(),
                         drop_one=[float(drop[:,j].min()),float(drop[:,j].max())])
    up=int((v[:,0]>0).sum())
    down=int((v[:,0]<0).sum())
    return dict(report,n=len(x),wins=wins,losses=losses,ties=len(x)-wins-losses,group_wins=up,
                group_losses=down,group_ties=len(groups)-up-down,
                p=binomtest(up,up+down).pvalue if up+down else 1.)


def results(split):
    with checker() as (cards,grade):
        cases=panel(cards,split)
        raw,warm=read_db(cases,split)
        stats={a:[check(c,a,raw[c["id"],a],grade) for c in cases] for a in ARMS}
    report={a:totals(rows) for a,rows in stats.items()}
    solo=min(SOLO,key=lambda a:(-report[a]["ok"],report[a]["cost"],report[a]["seconds"],a))
    digest=hash_string(canonical([[x,k,raw[x,k]] for x,k in sorted(raw)]))
    if split=="dev":
        spec=dict(solo=solo,files=lock(),manifest=MANIFEST,observations=digest)
        if SELECTION.exists():
            require(json.loads(SELECTION.read_text("utf8"))==spec,"Existing freeze is different")
        else:
            with SELECTION.open("x",encoding="utf8",newline="\n") as f:
                f.write(json.dumps(spec,indent=2,sort_keys=True)+"\n")
    control=json.loads(SELECTION.read_text("utf8"))["solo"]
    pairs=[(a,control) for a in ARMS if a!=control]+[("adaptive","focused"),("roles","copies"),
                                                    ("roles","pair"),("copies","repeat"),("adaptive","pair")]
    out=dict(control=control,hindsight=solo,warm=warm,protocol=MANIFEST,observations=digest,arms=report,
             wallets={str(b):{a:wallet(s,b) for a,s in stats.items()} for b in BUDGETS},
             comparisons={a+"-vs-"+b:paired(stats[a],stats[b]) for a,b in pairs})
    folder=lab()/"public"/"results"
    folder.mkdir(parents=True,exist_ok=True)
    (folder/("archive-"+split+".json")).write_bytes((canonical(out)+"\n").encode())
    print("Verified",len(raw),"trials",split,"control",control,"best observed",solo)
    for a,s in report.items():
        print(a,s["ok"],"/",s["n"],s["attempts"],"attempts",s["cost"],"tokens",round(s["seconds"],2),"s")
    print("Primary contrast",canonical(out["comparisons"]["adaptive-vs-"+control]))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("split",choices=["dev","test"])
    results(parser.parse_args().split)
