"""Cross-check the schedules and paired timing ratios without importing the planner.

The second algorithm uses a serial placement order and explicit feasible start
times. It neither pulls work from a ready queue nor advances by completion events.
"""
from collections import Counter
from hashlib import sha256
import json
import statistics
import subprocess
import sys

import numpy as np

from assets import lab
from statistics8 import bootstrap


FAMILIES = ["independent", "chain", "joins", "hot", "mixed"]
WIDTHS = (1,2,3,4,8,16,32)
PAIR = ["w1","ordinary","w3","w32","uniform"]


def jobs(phase, f, index):
    dag, locks, weights, actual = [], [], [], []
    for i in range(32):
        b = sha256(f"waves/8/v1/{phase}/{index}/{f}/{i}".encode()).digest()
        edges = set()
        w = set()
        r = set()
        if f == 'chain' and i:
            edges.add(i-1)
        if f == 'joins' and i >= 16:
            edges.update({30} if i == 31 else {2*i-32,2*i-31})
        if f == 'hot':
            if i < 20:
                w.add(0)
            elif i < 28:
                r.add(0)
        if f == 'mixed':
            if i and b[2] < 152:
                edges.add(b[3]%i)
            if i>2 and b[4] < 77:
                edges.add(b[5]%i)
            if b[6] < 137:
                w.add(b[7]%6)
            if b[8] < 166:
                r.add(b[9]%6)
        dag.append(edges)
        locks.append((w,r))
        weights.append(1 + int.from_bytes(b[10:14],'little')%10)
        actual.append(weights[-1]*(500 + int.from_bytes(b[14:18],'little')%1001))
    conflict = [{j for j,(a,b) in enumerate(locks) if i!=j and (w & (a|b) or r & a)}
                for i,(w,r) in enumerate(locks)]
    return dag,conflict,weights,actual


def levels(dag, weights):
    lengths = weights.copy()
    for i in range(len(dag)-1,-1,-1):
        for p in dag[i]:
            lengths[p] = max(lengths[p],weights[p]+lengths[i])
    return lengths


def place(dag, conflict, priority, times, width):
    free = [0]*width
    finish = {}
    peak = last = 0
    left = list(range(len(times)))
    while left:
        earliest = min(free)
        def start(i):
            return max(last,earliest,max((finish.get(k,0) for k in dag[i]|conflict[i]),default=0))
        time,_,i = min((start(k),-priority[k],k) for k in left if dag[k] <= finish.keys())
        left.remove(i)
        finish[i] = time+times[i]
        free[free.index(earliest)] = finish[i]
        peak = max(peak,sum(t>time for t in free))
        last=time
    return max(finish.values()), peak


def verify(row,phase):
    dag, conflict, weights, dur = jobs(phase, row['family'],row['index'])
    path = levels(dag,weights)
    assert max(path)==row['critical'] and sum(weights)==row['serial']
    assert sorted(dur)[16]==row['median']
    # Check every actual arm and all forecast widths.
    curve=row["expected"]
    assert len(curve)==32
    for w in range(1,33):
        assert place(dag,conflict,path,weights,w)[0]==curve[w-1]
    assert row['ceiling']==next(i+1 for i,t in enumerate(curve) if t*100<=105*min(curve))
    arms = row["fixed"]
    assert set(arms)=={"w"+str(w) for w in WIDTHS}|{"chosen","uniform","ordinary"}
    same_width = 'w'+str(row['ceiling'])
    if same_width in arms:
        assert arms["chosen"]==arms[same_width]
    for method,result in arms.items():
        priority=path
        if method=="ordinary":
            priority=[1]*32
            width=3
        elif method=="chosen":
            width=row['ceiling']
        elif method=="uniform":
            priority=levels(dag,[1]*32)
            times=[place(dag,conflict,priority,[1]*32,w)[0] for w in range(1,33)]
            width=next(i+1 for i,t in enumerate(times) if t*100<=105*min(times))
        else:
            width=int(method[1:])
        expected=place(dag,conflict,priority,dur,width)
        assert expected==(result["elapsed"],result["peak"]), (row['family'],row['index'],method,expected,result)
        assert sum(dur)==result['cost'] and result['verified']==result['starts']==32
        assert result["failures"]==result["collisions"]==result["duplicates"]==result["falsePass"]==0
    for k,r in row["errors"].items():
        assert r['starts']<=64 and r['verified']<=32 and 0<r['peak']<=32
        assert r["collisions"]==r["duplicates"]==r["falsePass"]==0
        assert r["verified"]+r["failures"]+r["unknown"]+r["cancelled"]==r["starts"]
        if k.startswith('lost'):
            assert r["unknown"]==1 and r["verified"]<32
        if k.startswith('pressure'):
            assert r["peak"]<=4 and r["verified"]==32
    for k in ['independent','correlated']:
        assert row['errors'][k+'chosen']['verified']==row['errors'][k+'3']['verified']==row['errors'][k+'1']['verified']


def history(archive):
    def git(*args):
        return subprocess.check_output(['git',*args])
    base = "0af96f853f470f446173451d7d977b19efddcddc"
    commits=git("rev-list","--max-count=88","--min-parents=1","--max-parents=1","--topo-order",base).decode().splitlines()[::-1]
    assert len(archive)==11 and len(commits)==88
    for number,row in enumerate(archive):
        touched = []
        dag=[]
        for c in commits[number*8:number*8+8]:
            import unicodedata
            files={unicodedata.normalize("NFKC",p).lower() for p in git("diff","--no-ext-diff","--name-only","--no-renames","-z",c+"^",c).decode().split('\0') if p}
            assert files
            edges=set()
            unclaimed=files.copy()
            for prior in reversed(range(len(touched))):
                if unclaimed & touched[prior]:
                    edges.add(prior)
                    unclaimed-=touched[prior]
            dag.append(edges)
            touched.append(files)
        assert sum(map(len,dag))==row['edges']
        for mode,sizes in [('equal',[1]*8),('sized',[min(len(f),10) for f in touched])]:
            rank=levels(dag,sizes)
            assert max(rank)==row[mode]['critical'] and sum(sizes)==row[mode]['cost']
            assert row[mode]['curve']==[place(dag,[set()]*8,rank,sizes,w)[0] for w in range(1,9)]
            assert row[mode]['chosen']==next(i+1 for i,t in enumerate(row[mode]['curve']) if t*100<=105*min(row[mode]['curve']))
    return {m:dict(edges=sum(x['edges'] for x in archive),
                   chosen=sorted(x[m]['chosen'] for x in archive),
                   total=sum(x[m]['cost'] for x in archive),
                   atWidth=[sum(x[m]['curve'][i] for x in archive) for i in range(8)])
            for m in ['equal','sized']}


def summarize(rows, pooled):
    families=tuple(r['family'] for r in rows)
    samples=bootstrap(families)
    def vector(policy,setup):
        return np.array([r['fixed'][policy]['elapsed']+(r['fixed'][policy]['peak']-1)*r['median']*setup for r in rows])
    def ratio(p,q,setup):
        a=vector(p,setup)
        b=vector(q,setup)
        saving=1-a.sum()/b.sum()
        draws=1-a[samples].sum(axis=1)/b[samples].sum(axis=1)
        lo,hi=np.quantile(draws,[.025,.975])
        return [round(float(x*100),3) for x in (saving,lo,hi)]
    time={name:round(float(vector(name,0).mean()/1000),4) for name in rows[0]['fixed']}
    errors={}
    for name in rows[0]['errors']:
        errors[name]={k:sum(r['errors'][name][k] for r in rows) for k in rows[0]['errors'][name] if k not in ['peak','elapsed','cost']}
    ratios={str(s):{name:ratio('chosen',name,s) for name in PAIR} for s in ([0,0.1,1] if pooled else [0])}
    return dict(n=len(rows),mean=time, savingPct=ratios,
        extraVersusSmall=sum(r['fixed']['chosen']['elapsed']>r['fixed']['w3']['elapsed'] for r in rows),
        windows=dict(sorted(Counter(r['ceiling'] for r in rows).items())),
        workerCost=sum(r['fixed']['chosen']['cost'] for r in rows),
        peakMean=round(statistics.mean(r['fixed']['chosen']['peak'] for r in rows),3),faults=errors)


def main(phase):
    if phase not in ('dev','test') or not __debug__:
        raise ValueError('Use a normal Python interpreter with dev or test')
    report=json.loads((lab()/('waves-'+phase+'.json')).read_text(encoding='utf8'))
    rows=report["rows"]
    n=128 if phase=='test' else 16
    assert report['phase']==phase and len(rows)==n*len(FAMILIES)
    assert {(r["family"],r["index"]) for r in rows}=={(f,i) for f in FAMILIES for i in range(n)}
    for r in rows:
        verify(r,phase)
    past=history(report['past']) if phase=='test' else {}
    controls={k:sum(row['control'][k] for row in rows) for k in ['collisions','falsePass']}
    assert min(controls.values())>0
    agg=dict(phase=phase,pooled=summarize(rows,True),controls=controls,
        perFamily={f:summarize([r for r in rows if r["family"]==f],False) for f in FAMILIES}, history=past)
    agg['timingBar']=all(agg['pooled']['savingPct']['0'][key][1]>10 for key in ('ordinary','w3')) and agg['pooled']['savingPct']['0']['w32'][0]>-5
    out=lab()/('waves-'+phase+'-summary.json')
    out.write_text(json.dumps(agg,indent=2)+'\n',encoding='utf8')
    print('Schedules checked',len(rows), 'controls',controls,'timing bar',agg['timingBar'])
    print('Mean time',agg['pooled']['mean'])
    print('Percent saved and paired bounds',agg['pooled']['savingPct']['0'])
    print('Git',past)


if __name__=='__main__':
    main(sys.argv[1])
