"""Precommitted, paired uncertainty calculations. Units are tasks, never individual attempts."""
from __future__ import annotations
import math
from functools import lru_cache

import numpy as np
from scipy.stats import beta, binomtest, norm

SEED = 81220
DRAWS = 10000


def wilson(success, n):
    if not n:
        return [None, None]
    z = norm.ppf(0.975)
    p = success/n
    radius = z*math.sqrt((p*(1-p)+z*z/(4*n))/n)
    return [max(0, (p+z*z/(2*n)-radius)/(1+z*z/n)),
            min(1, (p+z*z/(2*n)+radius)/(1+z*z/n))]


def exact_lower(wins, losses, n, tests=1):
    """One-sided simultaneous lower bound by bounding each multinomial margin.
    Valid even if both observed discordant counts are zero. Deliberately conservative.
    """
    tail = .05/(2*tests)
    win = beta.ppf(tail, wins, n-wins+1) if wins else 0.
    loss = beta.ppf(1-tail, losses+1, n-losses) if losses < n else 1.
    return win-loss


@lru_cache(4)
def bootstrap(groups):
    rng = np.random.default_rng(SEED)
    return np.concatenate([rng.choice(ix, size=(DRAWS, len(ix)), replace=True)
                           for label in sorted(set(groups))
                           if (ix := [i for i, g in enumerate(groups) if g == label])], axis=1)


def compare(left, right):
    if len(left) != len(right) or not left or any(
            a["id"] != b["id"] or a["family"] != b["family"] for a,b in zip(left, right)):
        raise ValueError("Unpaired rows")
    fam = tuple(r["family"] for r in left)
    tests = len(set(fam))
    delta = np.array([int(a["ok"])-int(b["ok"]) for a,b in zip(left, right)])
    cost = np.array([[a["cost"], b["cost"]] for a,b in zip(left, right)])
    if not (cost > 0).all():
        raise ValueError("Unmeasured costs cannot certify an advantage")
    wins = int((delta > 0).sum())
    losses = int((delta < 0).sum())
    p = binomtest(wins, wins+losses).pvalue if wins+losses else 1.
    index = bootstrap(fam)
    draws = delta[index].mean(axis=1)
    ratio = cost[index,0].sum(axis=1)/cost[index,1].sum(axis=1)
    bounds = np.quantile(draws,[.025,.975]).tolist()
    cost_bounds = np.quantile(ratio,[.025,.975]).tolist()
    families = {}
    for key in sorted(set(fam)):
        d = delta[np.array(fam)==key]
        w, l = int((d>0).sum()), int((d<0).sum())
        families[key] = dict(n=len(d), wins=w, losses=l, delta=d.mean(),
                             simultaneous_lower=exact_lower(w,l,len(d),tests))
    no_harm = all(f["simultaneous_lower"] > -.05 for f in families.values())
    # A percentile interval can degenerate when discordances are rare.
    lower = exact_lower(wins, losses, len(left))
    decision_lower = min(lower, bounds[0]) if min(wins, losses)<5 else bounds[0]
    return dict(n=len(left), wins=wins, losses=losses, ties=len(left)-wins-losses,
                delta=delta.mean(), ci=bounds, exact_lower=lower, p=p,
                ratio=cost[:,0].sum()/cost[:,1].sum(), ratio_ci=cost_bounds, families=families,
                primary_accuracy=bool(decision_lower > 0 and delta.mean() >= .03 and p < .05),
                cheaper_proxy=bool(decision_lower > -.02 and cost_bounds[1] < .9),
                no_material_harm=bool(no_harm))
