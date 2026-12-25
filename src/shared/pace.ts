// How long work like this usually takes, and about how much of it is left. Worked out from what earlier work took
// (src/main/pace-log.ts): numbers and a few fixed words, never anything a person wrote. Pure, and imports nothing that
// runs, so scripts/checks/pace90.ts and scripts/bench/pace.mjs can put it to the test.
//
// It would rather say nothing than something wrong: under five comparable finished jobs, or when they differ too much,
// there is no answer, and work that has outlived everything known gets words instead of a number.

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
  /** Those of them in which tasks were handed out: they take longer, and once a task is out it is known to be one. */
  shared?: Spread
  /** What one handed-out task usually takes. */
  task?: number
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
    const out = spreadOf(nearest(q, list.filter((l) => l.out > 0), now))
    const tasks = lines.filter((l) => l.of === 'task').slice(-120)
    const near1 = tasks.filter((l) => l.place === q.place)
    const task = spreadOf((near1.filter((l) => !l.cut).length >= LEAST ? near1 : tasks).map((l) => ({ ms: worked(l), cut: l.cut, w: l.place === q.place ? 1 : 0.5 })))
    return { from, ...s, ...(sound(out) ? { shared: out } : {}), ...(task && task.n >= LEAST ? { task: task.mid } : {}) }
  }
  return null
}

// ───────────── about how much is left ─────────────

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

export interface Progress {
  /** The lead's plan. */
  steps?: { done: number; total: number }
  /** Tasks handed out since it began: what the finished ones took, how long the running ones are at it, how many have not begun. */
  tasks?: { done: number[]; running: number[]; queued: number }
}

/** The normal distribution, both ways round. */
const phi = (x: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989422804 * Math.exp((-x * x) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x > 0 ? 1 - d : d
}
const phiInv = (p: number): number => {
  let lo = -6
  let hi = 6
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2
    if (phi(m) < p) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}

/**
 * How much is left once a job has taken `at` so far: what jobs like it that lasted longer than this went on to need,
 * moved by how far its plan and its tasks have come. 'long': it has outlived everything known.
 */
export function remaining(g: Guess, at: number, p: Progress = {}): number | 'long' {
  const t = p.tasks
  const handed = t ? t.done.length + t.running.length + t.queued : 0
  const known: Spread = handed && g.shared ? g.shared : g
  // Tasks are out and no earlier job like it had any: how long those took does not bound this one.
  if (at > Math.max(known.top, g.top, g.shared?.top || 0)) return 'long'
  const seen: { mu: number; s: number }[] = [{ mu: Math.log(known.mid), s: Math.max(0.35, Math.log(known.hi / known.lo) / 1.51) }]
  const steps = p.steps && p.steps.total >= 3 ? p.steps : undefined
  const open = t ? t.running.length + t.queued : 0
  if (steps && steps.done > 0 && at > 0) {
    // The step under way counts as half done.
    const f = Math.min(0.95, (steps.done + (steps.done < steps.total ? 0.5 : 0)) / steps.total)
    seen.push({ mu: Math.log(at / f), s: 0.3 + 0.9 * (1 - f) })
  }
  if (t && open) {
    const own = t.done.length ? t.done.reduce((a, b) => a + b, 0) / t.done.length : 0
    const each = own && g.task ? Math.sqrt(own * g.task) : own || g.task || 0
    if (each) {
      const running = Math.max(0, ...t.running.map((ms) => (ms < each * 0.7 ? each - ms : each * 0.3)))
      const later = t.queued ? each * Math.ceil(t.queued / Math.max(1, t.running.length)) : 0
      // Someone still has to bring it together.
      seen.push({ mu: Math.log(at + running + later + Math.max(MIN, at * 0.08)), s: t.done.length ? 0.45 : 0.7 })
    }
  }
  const sure = seen.reduce((a, e) => a + 1 / e.s ** 2, 0)
  const mu = seen.reduce((a, e) => a + e.mu / e.s ** 2, 0) / sure
  const s = Math.max(0.18, Math.sqrt(1 / sure))
  const past = at > 0 ? Math.min(0.998, phi((Math.log(at) - mu) / s)) : 0
  let left = Math.max(0, Math.exp(mu + s * phiInv(past + (1 - past) * 0.5)) - at)
  // The last step is running and nobody else is out: no more than such a step takes.
  if (steps && !open && steps.done >= steps.total - 1) left = Math.min(left, Math.max(MIN, (at / steps.total) * (steps.done >= steps.total ? 0.5 : 1)))
  return left
}

/** The amounts it is said in, in minutes. */
const NOTCH = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720, 960, 1440]
/** The amount a notch stands for, in milliseconds. */
export const NOTCH_MS = (notch: number): number => (NOTCH[notch] || 0) * MIN
const notchOf = (ms: number): number => {
  const m = ms / MIN
  let best = 0
  for (let i = 1; i < NOTCH.length; i++) if (Math.abs(Math.log(NOTCH[i] / Math.max(0.5, m))) < Math.abs(Math.log(NOTCH[best] / Math.max(0.5, m)))) best = i
  return best
}

/** What is on show for one request, so that it moves in small steps however the numbers behind it jump. */
export interface Shown {
  itemId: string
  /** Index in NOTCH, or -1 for "longer than usual". */
  notch: number
  /** When it last moved, on a clock nobody can set. */
  moved: number
  mono: number
  wall: number
  skew: number
  waited: number
  /** What was left at the last look, and how many plan steps and tasks were finished then. */
  left?: number
  done?: number
}

/** No time left is named before something of the work is finished: a step of the plan, or a task where there is no plan. */
export const mayShowLeft = (p: Progress): boolean => (p.steps ? p.steps.done > 0 : !!p.tasks?.done.length)

/** "Estimated 10 min, took 6 min": what was said beside what it came to, once the work has ended. */
export function estimateLine(estimate: number, took: number): string {
  const say = (ms: number): string => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 100 * MIN ? `${Math.round(ms / MIN)} min` : `${hours(ms / MIN)} h`)
  return `Estimated ${say(estimate)}, took ${say(took)}`
}

const DOWN_MS = 4000
const UP_MS = 20_000
const JUMP_MS = 30_000

/** The next thing to show. `now` is the clock on the wall, `mono` one that only runs forward. */
export function look(was: Shown | undefined, e: Expect, p: Progress, now: number, mono: number): Shown | null {
  if (!e.guess) return null
  const old = was?.itemId === e.itemId ? was : undefined
  let skew = old?.skew ?? 0
  if (old) {
    // The computer's clock was set, or it slept: that is not time spent working.
    const jump = now - old.wall - (mono - old.mono)
    if (Math.abs(jump) > JUMP_MS) skew += jump
    // The app has taken the same sleep off by itself.
    if (skew > 0 && e.waited > old.waited) skew = Math.max(0, skew - (e.waited - old.waited))
  }
  const held = e.hold ? Math.max(0, now - e.hold - Math.max(0, skew)) : 0
  const at = Math.max(0, now - e.from - e.waited - skew - held)
  const done = (p.steps?.done || 0) + (p.tasks?.done.length || 0)
  let left = remaining(e.guess, at, p)
  // It falls no faster than time passes, unless something was finished since: that is what explains a jump down.
  if (left !== 'long' && old?.left !== undefined && done <= (old.done || 0)) left = Math.max(left, old.left - Math.max(0, mono - old.mono))
  const base = { itemId: e.itemId, mono, wall: now, skew, waited: e.waited, left: left === 'long' ? undefined : left, done }
  const want = left === 'long' ? -1 : notchOf(left)
  if (!old) return { ...base, notch: want, moved: mono }
  const stay = { ...base, notch: old.notch, moved: old.moved }
  if (want === old.notch) return stay
  if (want < 0) return { ...base, notch: -1, moved: mono }
  // Once it takes longer than anything known, a number would be made up.
  if (old.notch < 0) return stay
  const next = old.notch + Math.sign(want - old.notch)
  if (mono - old.moved < (next < old.notch ? DOWN_MS : UP_MS)) return stay
  // Between two amounts it stays with the one it has: only what is clearly nearer to the next one moves it up.
  if (next > old.notch && (left as number) < NOTCH[next] * MIN * 0.97) return stay
  return { ...base, notch: next, moved: mono }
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

export const usualWords = (g: Guess): string => `Usually ${rangeWords(g.lo, g.hi)}`

export const usualTip = (g: Guess): string =>
  `Half of ${g.n} similar jobs ${g.from === 'project' ? 'in this project' : 'in your projects'} took this long. The others were quicker or slower. Time spent waiting for you is not counted.`

/** The time asked for is much shorter than this usually takes. */
export const isTight = (g: Guess, readyIn: number | null | undefined): boolean => !!readyIn && readyIn * MIN < Math.max(g.lo * 0.75, g.mid * 0.55)

export const tightWords = (g: Guess): string => `Usually takes ${rangeWords(g.lo, g.hi)}: the team will do the most important part first`

export function leftWords(s: Shown): string {
  if (s.notch < 0) return 'longer than usual'
  const m = NOTCH[s.notch]
  return m <= 2 ? 'a minute or two left' : m < 60 ? `about ${m} min left` : `about ${hours(m)} h left`
}

export const leftTip = (g: Guess, s: Shown): string =>
  s.notch < 0
    ? `This has taken longer than all ${g.n} similar jobs so far. It is still at work.`
    : `An estimate, from ${g.n} similar jobs and how far this one is. Those usually took ${rangeWords(g.lo, g.hi)}.`

/**
 * For the lead, with the time the person gave, when that is much shorter than this usually takes. Only then: told how
 * long such work took before, an agent takes about as long again, and earlier versions of the app were slower.
 */
export const tightLead = (g: Guess): string =>
  `Work like this usually takes ${rangeWords(g.lo, g.hi, true)} here, more than the time given: get the part that matters most working first, and say what is left.`
