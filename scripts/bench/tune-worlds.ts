// The proof of G14, fixed on 27 December 2026 before the learner was written: made-up histories with a known best way.
//
// Bars. Reach: what it does at job 31 is the best way in at least 4 of 5 histories (steady and noisy; after a change
// half-way at job 60: 30 jobs later). Harm: the mean of all that was used so far is at no job more than 3 % above the
// standard. Calm: where the standard is best already, it has left it in at most 5 % of histories at job 31 and at the end.
//
// What was used by a job is told against what the standard way would have used for the SAME job: a job that falls short
// is done again and costs REDO times itself more. Between two jobs the size differs by a factor of e (one sigma), as the
// app's own log of durations does at the least, so no learner can go by comparing one job's clock with another's.
export const REDO = 1.5
export interface World {
  name: string
  /** What the words alone propose. */
  standard: 'alone' | 'split' | 'checked'
  /** Log of time and allowance together of several hands against one, for the same job. */
  split?: number
  /** How often the work of one agent falls short, and how often of these a checker sees it. */
  bad: number
  catches: number
  /** What a checker adds to a job, as a share of it. */
  share: number
  best: 'alone' | 'split' | 'checked'
  /** What it turns into in the histories that change. */
  then: string
}
export const WORLDS: World[] = [
  { name: 'several pay', standard: 'split', split: -0.35, bad: 0.05, catches: 0.7, share: 0.25, best: 'split', then: 'several do not pay' },
  { name: 'several do not pay', standard: 'split', split: 0.2, bad: 0.05, catches: 0.7, share: 0.25, best: 'alone', then: 'several pay' },
  { name: 'often falls short, nobody checks', standard: 'alone', bad: 0.35, catches: 0.7, share: 0.2, best: 'checked', then: 'fine as it is' },
  { name: 'fine as it is', standard: 'alone', bad: 0.05, catches: 0.7, share: 0.2, best: 'alone', then: 'often falls short, nobody checks' },
  { name: 'a checker finds nothing', standard: 'checked', bad: 0.05, catches: 0.7, share: 0.25, best: 'alone', then: 'a checker finds much' },
  { name: 'a checker finds much', standard: 'checked', bad: 0.5, catches: 0.8, share: 0.25, best: 'checked', then: 'a checker finds nothing' },
]
/** `off`: how far what is measured inside a job is from the truth (one sigma). `blind`: jobs whose result nothing proved. */
export const KINDS = [
  { name: 'steady', off: 0.1, blind: 0.1, jobs: 120 },
  { name: 'noisy', off: 0.3, blind: 0.4, jobs: 120 },
  { name: 'changing half-way', off: 0.1, blind: 0.1, jobs: 120, turn: 60 },
  { name: 'very few jobs', off: 0.1, blind: 0.1, jobs: 8 },
] as const
/**
 * Worlds drawn at random, close calls among them, so that nothing is fitted to the six above. Fixed before the learner was
 * changed for the first time. Bars: at no job more than 3 % above the standard on average, and below it at the end.
 */
export function drawn(r: () => number, standard: World['standard']): World {
  const split = r() - 0.5, bad = r() * 0.6, catches = 0.4 + r() * 0.5, share = 0.1 + r() * 0.3
  const checked = share < REDO * bad * catches / (1 + REDO * bad)
  return { name: `drawn, ${standard}`, standard, split, bad, catches, share, best: standard === 'split' ? (split < 0 ? 'split' : 'alone') : checked ? 'checked' : 'alone', then: '' }
}
/** Effort, which leaves nothing to measure inside a job: only results, and the clock and the allowance of unlike jobs. */
export const EFFORT = [
  { name: 'less effort is enough', usual: { cost: 1, bad: 0.05 }, other: { cost: 0.65, bad: 0.05 }, best: 'other' },
  { name: 'more effort pays', usual: { cost: 1, bad: 0.4 }, other: { cost: 1.35, bad: 0.1 }, best: 'other' },
  { name: 'the usual effort is right', usual: { cost: 1, bad: 0.05 }, other: { cost: 0.8, bad: 0.3 }, best: 'usual' },
] as const
export const BETWEEN = 1
export const HISTORIES = 400
export const rng = (seed: number): (() => number) => { let x = seed | 0; return () => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
export const normal = (r: () => number): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())
