// How long work like this usually took, to tell a person who gives much less time than that. How much is left, or when it
// will be done, is not said anywhere: it cannot be known (src/shared/standing.ts). Worked out from what earlier work took
// (src/main/pace-log.ts): numbers and a few fixed words, never anything a person wrote. Pure, and imports nothing that
// runs, so scripts/checks/pace90.ts and scripts/bench/pace.mjs can put it to the test.
//
// It would rather say nothing than something wrong: under five comparable finished jobs, or when they differ too much,
// there is no answer.

import type { TaskKind, TaskSize } from './taskfit'
import type { Provider, WorkMode } from './types'

const MIN = 60_000

// ───────────── one line of the log ─────────────

export const PACE_KINDS: TaskKind[] = ['talk', 'question', 'resume', 'analysis', 'bug', 'build', 'design', 'research', 'technical', 'writing', 'review', 'other']
export const PACE_SIZES: TaskSize[] = ['small', 'medium', 'large']
export const PACE_WAYS: WorkMode[] = ['chat', 'quick', 'direct', 'plan', 'thorough', 'council', 'research', 'ultra', 'gocrazy']
export const PACE_PROVIDERS: Provider[] = ['claude', 'chatgpt', 'gemini', 'grok', 'operator']
export const PACE_FAMILIES = ['Fable', 'Mythos', 'Astra', 'Opus', 'Sol', 'Gemini Pro', 'Sonnet', 'Terra', 'Haiku', 'Luna', 'Gemini Flash', 'other'] as const
export const PACE_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'persistent', 'usual'] as const

/** What is known of a piece of work when it begins. */
export interface PaceFeatures {
  kind: TaskKind
  size: TaskSize
  /** Parts the request lists, 1 to 9. */
  parts: number
  way: WorkMode
  /** Length of the message, in rough steps (wordStep). */
  words: number
  /** Files and pictures that came with it, 3 standing for "3 or more". */
  files: number
  pictures: number
  provider: Provider
  family: (typeof PACE_FAMILIES)[number]
  effort: (typeof PACE_EFFORTS)[number]
  /** How many could take part, the lead included, up to 9. */
  team: number
  /** Work in this folder was done before. */
  known: boolean
  /** It follows earlier work in the same chat. */
  later: boolean
  /** 0 standard, 1 fast, 2 fastest. */
  speed: number
  /** The person gave a time for it. */
  box: boolean
  /** The folder, as a keyed hash. '' when there is none. */
  place: string
}

/** A message that is being written, as the window reads it. */
export interface PaceAsk extends Pick<PaceFeatures, 'kind' | 'size' | 'parts' | 'way' | 'words' | 'files' | 'pictures' | 'box'> {
  chatId?: string | null
  /** Who it goes to. */
  to?: string | null
  /** The folder of a chat that does not exist yet. */
  cwd?: string | null
}

export interface PaceLine extends PaceFeatures {
  of: 'request' | 'task'
  /** When it ended. */
  at: number
  /** From its beginning to its end, and how much of that was spent waiting for the person or with the computer asleep. */
  ms: number
  waited: number
  /** Tasks handed out on the way, and messages the person added to it. */
  out: number
  more: number
  /** Stopped, or failed: it would have taken at least this long. */
  cut: boolean
}

const STEPS = [12, 40, 120, 400, 1200]
/** 0 for a line or less, 5 for pages. */
export const wordStep = (text: string): number => {
  const n = (text.match(/\S+/g) || []).length
  const at = STEPS.findIndex((s) => n <= s)
  return at < 0 ? STEPS.length : at
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v)
const whole = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null)

/** Only what belongs in the features, each checked against what it may be. Anything else, words above all, does not get through. */
export function cleanFeatures(raw: unknown): PaceFeatures | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!oneOf(PACE_KINDS, r.kind) || !oneOf(PACE_SIZES, r.size)) return null
  return {
    kind: r.kind,
    size: r.size,
    parts: whole(r.parts, 1, 9) ?? 1,
    way: oneOf(PACE_WAYS, r.way) ? r.way : 'chat',
    words: whole(r.words, 0, 5) ?? 0,
    files: whole(r.files, 0, 3) ?? 0,
    pictures: whole(r.pictures, 0, 3) ?? 0,
    provider: oneOf(PACE_PROVIDERS, r.provider) ? r.provider : 'claude',
    family: oneOf(PACE_FAMILIES, r.family) ? r.family : 'other',
    effort: oneOf(PACE_EFFORTS, r.effort) ? r.effort : 'usual',
    team: whole(r.team, 1, 9) ?? 1,
    known: r.known === true,
    later: r.later === true,
    speed: whole(r.speed, 0, 2) ?? 0,
    box: r.box === true,
    place: typeof r.place === 'string' && /^[0-9a-f]{16}$/.test(r.place) ? r.place : '',
  }
}

const MONTH = 31 * 86_400_000

export function cleanLine(raw: unknown): PaceLine | null {
  const f = cleanFeatures(raw)
  if (!f) return null
  const r = raw as Record<string, unknown>
  if (r.of !== 'request' && r.of !== 'task') return null
  if (typeof r.at !== 'number' || !Number.isFinite(r.at) || r.at <= 0) return null
  if (typeof r.ms !== 'number' || !Number.isFinite(r.ms) || r.ms <= 0 || r.ms > MONTH) return null
  const ms = Math.round(r.ms)
  return { ...f, of: r.of, at: Math.round(r.at), ms, waited: whole(r.waited, 0, ms) ?? 0, out: whole(r.out, 0, 99) ?? 0, more: whole(r.more, 0, 99) ?? 0, cut: r.cut === true }
}

/** How long the team itself was at it. */
const worked = (l: PaceLine): number => Math.max(1000, l.ms - l.waited)

// ───────────── how alike two jobs are ─────────────

const WAY_GROUP: Record<WorkMode, number> = { chat: 0, direct: 0, quick: 1, plan: 2, thorough: 3, council: 3, research: 3, ultra: 4, gocrazy: 4 }
const apart = (a: number, b: number, each: number): number => each ** Math.abs(a - b)

/** 1 for a job just like this one, towards 0 the less it has in common. The kind is the same already. */
function alike(q: PaceFeatures, l: PaceLine): number {
  const size = Math.abs(PACE_SIZES.indexOf(q.size) - PACE_SIZES.indexOf(l.size))
  return [1, 0.25, 0.05][size] *
    (q.way === l.way ? 1 : WAY_GROUP[q.way] === WAY_GROUP[l.way] ? 0.8 : 0.2) *
    apart(q.words, l.words, 0.82) *
    apart(q.files, l.files, 0.88) *
    apart(q.pictures, l.pictures, 0.88) *
    apart(Math.min(q.parts, 5), Math.min(l.parts, 5), 0.88) *
    (q.family === l.family ? 1 : q.provider === l.provider ? 0.3 : 0.22) *
    (q.effort === l.effort ? 1 : 0.75) *
    ((q.team > 1) === (l.team > 1) ? 1 : 0.7) *
    (q.later === l.later ? 1 : 0.8) *
    (q.known === l.known ? 1 : 0.9) *
    apart(q.speed, l.speed, 0.7) *
    (q.box === l.box ? 1 : 0.6) *
    (l.more ? 0.5 : 1)
}

// ───────────── what they took ─────────────

interface Sample {
  ms: number
  w: number
  cut: boolean
}

/** What a set of jobs took: its quarter, its middle and its three quarters, and the longest that finished. */
export interface Spread {
  n: number
  lo: number
  mid: number
  hi: number
  top: number
}

/** The middle half, a touch wider: no two jobs are quite alike, and scripts/bench/pace.mjs shows what that costs. */
const EDGE = 0.225
/** Jobs the answer rests on at the most, and at the least. */
const MOST = 40
export const LEAST = 5
/** A range wider than this says nothing worth reading. */
export const WIDEST = 6

/**
 * Weighted quantiles that take a stopped job for what it is, "at least this long" (Kaplan and Meier), drawn a little
 * apart for a small number of jobs, where the next one is likelier to fall outside of what was seen.
 */
export function spreadOf(samples: Sample[]): Spread | null {
  const list = samples.filter((s) => s.w > 0).sort((a, b) => a.ms - b.ms || Number(a.cut) - Number(b.cut))
  const n = list.filter((s) => !s.cut).length
  if (!n) return null
  const sum = list.reduce((t, s) => t + s.w, 0)
  const eff = sum ** 2 / list.reduce((t, s) => t + s.w ** 2, 0)
  let risk = sum
  let alive = 1
  const at: { p: number; x: number }[] = []
  for (const s of list) {
    if (!s.cut) {
      const next = alive * (1 - s.w / risk)
      at.push({ p: 1 - (alive + next) / 2, x: Math.log(s.ms) })
      alive = next
    }
    risk = Math.max(1e-9, risk - s.w)
  }
  const place = (p: number): number => (p * eff + 0.5) / (eff + 1)
  const quantile = (p: number): number | null => {
    const i = at.findIndex((a) => place(a.p) >= p)
    if (i < 0) return alive > 1 - p ? null : Math.exp(at[at.length - 1].x)
    if (!i) return Math.exp(at[0].x)
    const a = at[i - 1]
    const b = at[i]
    const t = (p - place(a.p)) / Math.max(1e-9, place(b.p) - place(a.p))
    return Math.exp(a.x + (b.x - a.x) * t)
  }
  const lo = quantile(EDGE)
  const mid = quantile(0.5)
  const hi = quantile(1 - EDGE)
  return lo && mid && hi ? { n, lo, mid, hi, top: Math.exp(at[at.length - 1].x) } : null
}

/** How long a request like this one usually takes here. Everything in milliseconds of work: waiting for the person is not in it. */
export interface Guess extends Spread {
  /** Whether it rests on work like this in the same project, or on this kind of work anywhere. */
  from: 'project' | 'kind'
}

const sound = (s: Spread | null): s is Spread => !!s && s.n >= LEAST && s.hi / s.lo <= WIDEST

/** The jobs most like this one, newest counting most: models change, and with them how long things take. */
function nearest(q: PaceFeatures, lines: PaceLine[], now: number): Sample[] {
  return lines
    .map((l, i) => ({ ms: worked(l), cut: l.cut, w: alike(q, l) * 0.5 ** ((lines.length - 1 - i) / 25) * 0.5 ** (Math.max(0, now - l.at) / (60 * 86_400_000)) }))
    .sort((a, b) => b.w - a.w)
    .slice(0, MOST)
    .filter((s, _, all) => s.w >= all[0].w * 0.04)
}

/** Null: too little is known to say anything. `lines`: oldest first. */
export function guessFor(q: PaceFeatures, lines: PaceLine[], now: number): Guess | null {
  const kind = lines.filter((l) => l.of === 'request' && l.kind === q.kind)
  const here = q.place ? kind.filter((l) => l.place === q.place) : []
  // What the model at hand took comes before what another one took: a newer one can be twice as fast.
  const same = (list: PaceLine[]): PaceLine[] => list.filter((l) => l.family === q.family)
  for (const [from, list] of [['project', same(here)], ['kind', same(kind)], ['project', here], ['kind', kind]] as const) {
    if (list.length < LEAST) continue
    const near = nearest(q, list, now)
    const s = spreadOf(near)
    if (!s || s.n < LEAST) continue
    // These jobs are alike and still took anything from minutes to hours: other ones would not make that any clearer.
    if (!sound(s)) return null
    return { from, ...s }
  }
  return null
}

/** A request under way (Chat.expect), kept until it ends. */
export interface Expect {
  /** The message it began with. */
  itemId: string
  from: number
  /** Time so far that was not work: waiting for the person, or the computer asleep. */
  waited: number
  /** Since when everyone waits for the person. */
  hold?: number
  like: PaceFeatures
  guess?: Guess
}

// ───────────── in words ─────────────

/** An amount as a person would round it: single minutes to 14, fives to an hour, then quarters and halves. */
const tidy = (ms: number): number => {
  const m = ms / MIN
  if (m < 14.5) return Math.max(1, Math.round(m))
  if (m < 57.5) return Math.round(m / 5) * 5
  if (m < 85) return 60
  return Math.round(m / 30) * 30
}
const hours = (m: number): string => `${Math.round((m / 60) * 10) / 10}`

/** The range as it is shown, in minutes. */
export const tidyRange = (lo: number, hi: number): [number, number] => [tidy(lo), Math.max(tidy(lo), tidy(hi))]

/** "6 to 12 min", "45 min to 1.5 h". `long`: the words in full, for a model. */
export function rangeWords(lo: number, hi: number, long = false): string {
  const [a, b] = tidyRange(lo, hi)
  const min = long ? ' minutes' : ' min'
  const hour = (m: number): string => (long ? (m === 60 ? ' hour' : ' hours') : ' h')
  const one = (m: number): string => (m < 60 ? `${m}${min}` : `${hours(m)}${hour(m)}`)
  if (a === b) return `about ${a === 1 ? (long ? 'a minute' : '1 min') : one(a)}`
  if (b < 60) return `${a} to ${b}${min}`
  if (a >= 60) return `${hours(a)} to ${hours(b)}${hour(b)}`
  return `${one(a)} to ${one(b)}`
}

/** Words that ask for something to be done, not a greeting or a quick question. */
export const readsAsWork = (kind: TaskKind, text: string): boolean =>
  !['talk', 'question', 'resume'].includes(kind) && (kind !== 'other' || (text.match(/\S+/g) || []).length >= 6)

/** What takes no time worth naming is not named. */
export const worthSaying = (g: Guess): boolean => g.hi >= 2 * MIN

export const usualTip = (g: Guess): string =>
  `Half of ${g.n} similar jobs ${g.from === 'project' ? 'in this project' : 'in your projects'} took this long. The others were quicker or slower. Time spent waiting for you is not counted.`

/** The time asked for is much shorter than this usually takes. */
export const isTight = (g: Guess, readyIn: number | null | undefined): boolean => !!readyIn && readyIn * MIN < Math.max(g.lo * 0.75, g.mid * 0.55)

export const tightWords = (g: Guess): string => `Usually takes ${rangeWords(g.lo, g.hi)}: the team will do the most important part first`

/**
 * For the lead, with the time the person gave, when that is much shorter than this usually takes. Only then: told how
 * long such work took before, an agent takes about as long again, and earlier versions of the app were slower.
 */
export const tightLead = (g: Guess): string =>
  `Work like this usually takes ${rangeWords(g.lo, g.hi, true)} here, more than the time given: get the part that matters most working first, and say what is left.`
