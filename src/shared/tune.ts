// It tunes itself to this person's work (10.0, G14): for each kind of work, whether several hands pay and whether a
// checker pays. Learned from inside each job, not from comparing jobs: how long work takes differs so much from one job
// to the next that three tries in thirty prove nothing by the clock.
// - Several hands: what everybody was busy with together is what one agent would have needed, and what the others had to
//   read first is what they cost more. On nine real jobs of 27 December 2026 (scripts/checks/tune10.ts) that was right in
//   eight; it does not see what several write twice, so three booklets with new helpers looked even and had lost 18 %.
// - A checker: something was changed after its report, or nothing was.
// - A checker that was taken away comes back when the work falls short again (a failed check, a repair, sent back).
// Not in here, because the proof failed (scripts/bench/tune.ts): effort, which leaves nothing to measure inside a job, and
// adding a checker where nobody checks, which takes longer than thirty jobs to know.
// Pure, and only kinds and numbers.

export type Way = 'alone' | 'split' | 'checked'
export interface TuneRow {
  at: number
  /** As learning.ts tells kinds of work apart. */
  kind: string
  /** The lead's model: another one starts anew. */
  model: string
  /** What the words alone proposed, and what was done. */
  usual: Way
  way: Way
  trial?: true
  /** Not looked at when a move is proposed, only when it is borne out. Settled before the job begins. */
  held?: true
  /** Time and allowance of several hands against one for this job, as a logarithm: below zero they paid. */
  gain?: number
  /** Something was changed after the checker's report. */
  found?: boolean
  /** The checker's share of the whole job. */
  share?: number
  /** Proven to have fallen short, or proven right. Absent: nothing proved it either way. */
  bad?: boolean
}
export interface Tuned { way: Way; trial?: true; held?: true; /** Differs from what the words propose, by what was learned. */ learned?: true }
/** What holds now, by `keyOf`. Kept, so that it does not go to and fro as evidence ages. */
export type TuneState = Record<string, Way>

/** Work that falls short is done again, and costs this many times itself more. */
export const REDO = 1.5
/** One harmless job in this many tries several hands again where they had not paid. */
export const TRY = 10
/** How sure the fitted rows have to be: of several hands, and of a checker, where a wrong move costs little either way. */
const SURE_HANDS = 1.28
const SURE_CHECK = 0.8
/** Evidence loses half its weight in this time. */
const HALF_LIFE = 45 * 86_400_000
/** A checker sees about this share of what is wrong. Until it was measured, it adds about this much to a job. */
const SEES = 0.7
const ADDS = 0.2
/** What is not known yet counts as this many results exactly at the line. */
const PRIOR = 2
/** From here on a change of the work is taken as one (a logarithm of likelihood). */
const CHANGED = 3.5

export const keyOf = (r: Pick<TuneRow, 'kind' | 'model' | 'usual'>): string => `${r.kind}|${r.model}|${r.usual}`
interface Seen { x: number; w: number; held: boolean }
const sum = (l: readonly Seen[], f: (s: Seen) => number = (s) => s.w): number => l.reduce((a, s) => a + f(s), 0)
const mean = (l: readonly Seen[]): number => sum(l, (s) => s.w * s.x) / (sum(l) || 1)

/** How likely a share is above a line, after `yes` and `no` weighted results. */
function above(yes: number, no: number, line: number): number {
  const a = yes + PRIOR * line, b = no + PRIOR * (1 - line)
  const at = (p: number): number => (a - 1) * Math.log(p) + (b - 1) * Math.log1p(-p), top = at(Math.min(0.995, Math.max(0.005, (a - 1) / Math.max(0.01, a + b - 2))))
  let all = 0, over = 0
  for (let p = 0.005; p < 1; p += 0.01) { const m = Math.exp(at(p) - top); all += m; if (p > line) over += m }
  return over / all
}
/** How many standard errors a mean is from nothing. A few rows never look surer than rows of their kind usually are. */
const steps = (l: readonly Seen[]): number => { const n = sum(l), m = mean(l); return m / Math.sqrt((0.12 + sum(l, (s) => s.w * (s.x - m) ** 2)) / (3 + n) / Math.max(n, 0.01)) }

/** How well one mean, or one share, describes n results with this sum and sum of squares: the logarithm of its likelihood. */
function fits(n: number, y: number, yy: number, share: boolean): number {
  if (!share) return -(yy - (y * y) / n) / 2 / 0.04
  return (y > 0 ? y * Math.log(y / n) : 0) + (n - y > 0 ? (n - y) * Math.log((n - y) / n) : 0)
}
/** Newest first. Where the work has changed, only what came after counts: averaging over a change learns neither side. */
function since(l: Seen[], share: boolean): Seen[] {
  const n = l.length, y = l.reduce((a, s) => a + s.x, 0), yy = l.reduce((a, s) => a + s.x * s.x, 0)
  let best = CHANGED + (n ? fits(n, y, yy, share) : 0), cut = n, a = 0, aa = 0
  for (let i = 1; i < n - 2; i++) {
    a += l[i - 1].x; aa += l[i - 1].x ** 2
    if (share && i < 5) continue
    const both = fits(i, a, aa, share) + fits(n - i, y - a, yy - aa, share)
    if (both > best) { best = both; cut = i }
  }
  return l.slice(0, cut)
}

/** What the rows say of one kind of work: the way that pays, starting from the one that holds now. */
export function settle(rows: readonly TuneRow[], key: string, was: Way, now: number): Way {
  const mine = rows.filter((r) => keyOf(r) === key).sort((a, b) => b.at - a.at).slice(0, 80)
  const usual = key.split('|').at(-1) as Way
  const pick = (f: (r: TuneRow) => number | undefined): Seen[] => mine.flatMap((r) => {
    const x = f(r)
    return x === undefined ? [] : [{ x, w: 2 ** (-Math.max(0, now - r.at) / HALF_LIFE), held: !!r.held }]
  })
  const two = (l: Seen[]): [Seen[], Seen[]] => [l.filter((s) => !s.held), l.filter((s) => s.held)]
  if (usual === 'split') {
    const [fit, held] = two(since(pick((r) => r.gain), false))
    // A try comes once in ten jobs: there two that agree have to do.
    if (fit.length < (was === 'split' ? 3 : 1) || !held.length) return was
    const z = steps(fit), h = mean(held)
    return was === 'split' ? (z > SURE_HANDS && h > 0 ? 'alone' : was) : z < -SURE_HANDS && h < 0 ? 'split' : was
  }
  if (usual !== 'checked') return usual
  const cost = pick((r) => r.share), line = (cost.length ? mean(cost) : ADDS) / REDO
  // How often a checker finds something: seen where one was, and where none was, what it would have seen of what fell short.
  const [fit, held] = two(since(pick((r) => (r.way === 'checked' ? r.found === undefined ? undefined : +r.found : r.bad === undefined ? undefined : +r.bad * SEES)), true))
  if (fit.length < 5 || held.length < 2) return was
  if (mean(held) < line !== (was === 'checked')) return was
  const over = above(sum(fit, (s) => s.w * s.x), sum(fit, (s) => s.w * (1 - s.x)), line)
  return was === 'checked' ? (over <= 1 - SURE_CHECK ? 'alone' : was) : over >= SURE_CHECK ? 'checked' : was
}

/**
 * The way for a job that begins. `stakes`: a mistake costs money, data or access, or cannot be taken back: nothing is
 * tried there, and nothing learned elsewhere takes its checker away. The state is moved on here.
 */
export function wayFor(rows: readonly TuneRow[], state: TuneState, ask: { kind: string; model: string; usual: Way; stakes: boolean }, now: number): Tuned {
  const key = keyOf(ask), mine = rows.filter((r) => keyOf(r) === key)
  const held = (n: number): { held?: true } => (n % 3 === 1 ? { held: true } : {})
  const way = settle(rows, key, state[key] || ask.usual, now)
  if (way === ask.usual) delete state[key]
  else state[key] = way
  if (ask.stakes && way !== 'checked') return { way: ask.usual, ...held(mine.length) }
  if (ask.usual === 'split' && way === 'alone' && !ask.stakes) {
    // Counted from the last job with several hands, so that a try is never sooner than one in ten.
    const ago = mine.length - 1 - mine.findLastIndex((r) => r.way === 'split')
    if (ago >= TRY - 1) return { way: 'split', trial: true, ...held(mine.filter((r) => r.trial).length) }
  }
  return { way, ...held(mine.length), ...(way !== ask.usual ? { learned: true as const } : {}) }
}

/** What an agent did in one job, from the app's own book of turns. */
export interface Hand { lead: boolean; ms: number; /** Of `usd`, what it read. */ read: number; usd: number }
/** What several hands made of a job, against one: below zero they paid. `wall`: from its beginning to its end. */
export function gainOf(hands: readonly Hand[], wall: number): number | undefined {
  const busy = hands.reduce((a, h) => a + h.ms, 0), usd = hands.reduce((a, h) => a + h.usd, 0), extra = hands.reduce((a, h) => a + (h.lead ? 0 : h.read), 0)
  if (!hands.some((h) => !h.lead) || busy <= 0 || wall <= 0 || usd <= 0 || extra >= usd) return undefined
  return (Math.log(wall / busy) + Math.log(usd / (usd - extra))) / 2
}
