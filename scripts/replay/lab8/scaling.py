"""Recompute published architecture means and the released leave-choice-set-out audit.

This does not refit the paper's regressions, simulate any new model responses
or assume the six benchmarks are random draws from future work.
"""
from __future__ import annotations

from collections import defaultdict
import csv
import json
from statistics import mean
from scipy.stats import binomtest
from assets import fetch, lab

REV = "a7d389045256e5904a502b6660f9018a22309680"
BASE = f"https://raw.githubusercontent.com/ybkim95/agent-scaling/{REV}/data/"
FILES = {
    "Source_Data_Fig1_Fig2.csv": (18076, "402a9fea7430bf4dbf1645c8bafd7850811ffb5bb331568e8088d85c4dc9ffd9"),
    "architecture_selection_decisions.csv": (10196, "3582b51e81cb2a993452050bacb3db169340aa6fe54d10cc9b43c5658bd52fb0"),
    "architecture_selection_decisions_option_scores.csv": (38046, "fc9d7be99eb59fd73196f162c5176152173c0e472f2899e370e8d598869ed231"),
}
SINGLE = "single-agent"
EQ = ["eq1_measured_sa", "eq1_all_predicted", "eq1_benchmark_mean_baseline"]
MEAN = "benchmark_mean_rule"
SOLO = "always_single_agent"


def read(name):
    target = lab() / "public" / "scaling" / name
    fetch(BASE + name, target, *FILES[name])
    with target.open("r",encoding="utf8",newline="") as source:
        return list(csv.DictReader(source))


def analyze():
    a,b,c = [read(x) for x in FILES]
    observed, options = defaultdict(dict), defaultdict(dict)
    decisions = {(r["benchmark"],r["model"]):r for r in b}
    for r in a:
        aliases = {"terminal-bench":"terminalbench","swe-bench-verified":"swebench-verified"}
        key = (aliases.get(r["dataset"], r["dataset"]),r["model"])
        observed[key][r["architecture"]] = float(r["performance"])
    for r in c:
        key = tuple(r["choice_set"].split("|"))
        assert key[1] == r["model"]
        assert abs(observed[key][r["architecture"]]-float(r["performance"])) <= 1e-9
        options[key][r["architecture"]] = r
    assert len(a) == len(c) == 260 and len(observed) == len(options) == len(decisions) == len(b) == 52
    assert all(len(d)==5 for d in observed.values())
    assert all(len(d)==5 for d in options.values())
    datasets = sorted({d for d,m in observed})
    architectures = sorted({t for group in observed.values() for t in group})
    assert len(architectures) == 5
    means = {d:{k:mean(v[k] for (t,m),v in observed.items() if t==d)
                for k in architectures} for d in datasets}
    estimates = {d:{k:(means[d][k]/means[d][SINGLE]-1) for k in architectures if k!=SINGLE} for d in datasets}
    picks = []
    for key, group in observed.items():
        d,model = key
        held = options[key]
        rec = decisions[(held[SINGLE]["benchmark"],model)]
        opt = max(group.values())
        assert abs(opt-float(rec["observed_optimum"])) <= 5.1e-7
        # Independent rule using all other models in the same benchmark.
        other = {k:mean(v[k] for (t,m),v in observed.items() if t==d and m!=model) for k in architectures}
        top = [k for k in architectures if other[k]>=max(other.values())-1e-12]
        chosen = {MEAN:top[0],SOLO:SINGLE}
        for rule in EQ:
            chosen[rule] = max(held, key=lambda k:float(held[k]["score_"+rule]))
        attained = {}
        for rule,k in chosen.items():
            attained[rule] = group[k]>=opt-1e-12
            assert k == rec[rule+"_selected"], (key,rule,k)
            assert int(attained[rule]) == int(rec[rule+"_attained"])
            assert abs(opt-group[k]-float(rec[rule+"_regret"])) <= 5.1e-7
        picks.append((opt, attained, {rule:group[k] for rule,k in chosen.items()}, d))
    result = {}
    for rule in EQ+[MEAN,SOLO]:
        by_d = {d:sum(ok[rule] for best,ok,picked,t in picks if t==d) for d in datasets}
        wins = sum(ok[rule] and not ok[MEAN] for best,ok,picked,d in picks)
        losses = sum(not ok[rule] and ok[MEAN] for best,ok,picked,d in picks)
        result[rule] = dict(attained=sum(by_d.values()), by_dataset=by_d,
                            regret=mean(best-picked[rule] for best,ok,picked,d in picks),
                            chosen_score=mean(picked[rule] for best,ok,picked,d in picks),
                            wins_over_mean=wins, losses_to_mean=losses,
                            descriptive_pair_p=binomtest(wins,wins+losses).pvalue if wins+losses else None)
    return dict(n=len(a), decisions=len(picks), means=means, rel=estimates, rules=result,
                best_score=mean(best for best,ok,picked,d in picks),
                tie_count=sum(int(r["n_architectures_at_optimum"])>1 for r in b))


if __name__ == "__main__":
    data=analyze()
    root = lab() / "public" / "results"
    root.mkdir(parents=True,exist_ok=True)
    (root / "scaling.json").write_text(json.dumps(data,indent=1)+"\n",encoding="utf8",newline="\n")
    print("Public choices",data["decisions"],"ties",data["tie_count"])
    for name,r in data["rules"].items():
        print(name, r["attained"], "mean regret",round(r["regret"],4),
              "vs rule",r["wins_over_mean"],r["losses_to_mean"])
    for d in data["means"]:
        print(d, "solo",round(100*data["means"][d][SINGLE],2),
              "relative change", {k.split("-")[-1]:round(x*100,1) for k,x in data["rel"][d].items()})
