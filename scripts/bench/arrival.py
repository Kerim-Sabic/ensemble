# Could the app say when a long job will be done? Replayed on recorded jobs, each guessed only from jobs that had ended
# before that moment: python scripts/bench/arrival.py jobs.json   (needs numpy; a few seconds)
#
# jobs.json holds times and counts and nothing anyone wrote: [{ chat, at, dur, act: [[from, to]], tasks: [[made, began or
# null, ended or null, well]], more: [when the person added something] }]. All in milliseconds, those inside a job
# counted from its own start; `act` is when somebody was really at work, so waiting is not in it.
#
# A job is looked at after 30 minutes of work and every 10 after that. The guess is a range from the jobs most like it at
# that point (minutes worked, tasks made, running, waiting and done, how old they are, messages added). To be worth
# showing it has to hold in 3 of 4 looks AND be narrow enough to plan by.
import json, math, statistics as st, sys
import numpy as np

M = 60_000
jobs = json.load(open(sys.argv[1], encoding='utf-8'))


class Work:
    """Moments on the clock and minutes of work, one into the other."""
    def __init__(s, act):
        s.act, s.cum = act, [0]
        for a, b in act:
            s.cum.append(s.cum[-1] + b - a)
        s.total = s.cum[-1]

    def clock(s, worked):
        for i, (a, _) in enumerate(s.act):
            if s.cum[i + 1] >= worked:
                return a + worked - s.cum[i]
        return s.act[-1][1]


def seen(j, t, worked):
    made = [x for x in j['tasks'] if x[0] <= t]
    done = [x for x in made if x[2] is not None and x[2] <= t]
    run = [x for x in made if x[1] is not None and x[1] <= t and (x[2] is None or x[2] > t)]
    ages = [t - x[1] for x in run]
    took = [x[2] - (x[1] or x[0]) for x in done]
    l = lambda ms: math.log1p(ms / M)
    n, waiting = len(made), len(made) - len(done) - len(run)
    v = [l(worked), .7 * math.log1p(n), .8 * math.log1p(len(run)), .8 * math.log1p(waiting), .3 * l(st.mean(took) if took else 0),
         .4 * l(t - max(x[0] for x in made) if made else 0), .5 * l(min(ages, default=0)), .3 * len(done) / max(1, n),
         .2 * math.log1p(sum(m <= t for m in j['more']))]
    return v, dict(done=len(done), run=len(run), waiting=waiting)


looks = []
long = 0
for i, j in enumerate(jobs):
    w = Work(j['act'])
    long += w.total > 30 * M
    for k in range(36):  # up to six hours of work
        worked = (30 + 10 * k) * M
        if worked >= w.total:
            break
        t = w.clock(worked)
        v, f = seen(j, t, worked)
        looks.append(dict(job=i, first=not k, when=j['at'] + t, end=j['at'] + j['dur'], left=max(1, (w.total - worked) / M), v=v, more=any(m > t for m in j['more']), **f))
print(f'{len(jobs)} jobs, {long} of them with more than 30 minutes of work, {len(looks)} looks')

V = np.array([a['v'] for a in looks])
owner = np.array([a['job'] for a in looks])
left = np.log([a['left'] for a in looks])
starts = np.flatnonzero(np.r_[True, owner[1:] != owner[:-1]])
stops = np.r_[starts[1:], len(looks)]
ended = np.array([looks[s]['end'] for s in starts])
near = []
for i, a in enumerate(looks):
    d = ((V - V[i]) ** 2).sum(1)
    ok = np.flatnonzero((ended < a['when']) & (owner[starts] != a['job']))
    # From each earlier job the one moment most like this one.
    best = np.array([starts[k] + int(np.argmin(d[starts[k]:stops[k]])) for k in ok], int)
    best = best[np.argsort(d[best])]
    near.append((d[best], left[best]))


def quantile(x, w, p):
    o = np.argsort(x)
    c = np.cumsum(w[o]) / w.sum()
    return x[o][min(len(x) - 1, np.searchsorted(c, p))]


def show(name, k=30, lo=.1, hi=.9, cap=None, only=None):
    asked, held, wide = 0, [], []
    for a, (d, x) in zip(looks, near):
        if only and not only(a):
            continue
        asked += 1
        if len(d) < 12:
            continue
        w = 1 / (0.15 + d[:k])
        l, h = (math.exp(quantile(x[:k], w, p)) for p in (lo, hi))
        if cap and h / l > cap:
            continue
        held.append(l <= a['left'] <= h)
        wide.append(h / l)
    print(f'{name:48s}', f'said {len(held):4d} of {asked:4d}, held {np.mean(held):4.0%}, upper end {st.median(wide):.0f} times the lower' if held else f'said 0 of {asked}')


show('range of 8 in 10 similar jobs')
show('  15 most alike', k=15)
show('  60 most alike', k=60)
show('  the first look only', only=lambda a: a['first'])
show('range of 6 in 10', lo=.2, hi=.8)
for cap in (3, 4, 6, 8, 12):
    show(f'only when the upper end is under {cap} times the lower', cap=cap)
show('one task left, the others done', only=lambda a: a['done'] and a['run'] + a['waiting'] == 1)
show('all tasks done', only=lambda a: a['done'] and not a['run'] + a['waiting'])
show('the person adds nothing any more (not knowable)', only=lambda a: not a['more'])
