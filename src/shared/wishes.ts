// "Nothing of your plan expires" (10.0): wishes the person said "later" to, done with what would run out unused. The
// person writes the list and switches it on; the app invents nothing. This file holds the rules, without a clock, a disk
// or a window of its own: when a wish may begin, how much of an account's week it may take, what stops it, and the words.
// The work itself is an ordinary handed-over job in a copy of its own (src/main/wishes).
import type { AccountUsage, TaskWorktree } from './types'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const WEEK_H = 168

/**
 * `window`: a wish only begins this long before the account's week refills. A whole day, because wishes are worked on
 * while nobody is here: whatever hour an account refills at, a day before it holds one night.
 * `floor` and `margin`: what is kept for the person: a tenth of the week at least, and half as much again as they need.
 * `session`: nor is more than this of the short window used, so the person comes back to one that is not used up, and
 * nothing gets near the end of an allowance, where credits would pay.
 * `least`: less than this is not worth beginning for. `end`: a reply that crosses the refill would eat into the new week.
 * `quiet`: nobody touched the computer for this long. `fresh`: an older reading says nothing about now.
 */
export const LATER = { window: DAY, floor: 0.1, margin: 1.5, session: 0.7, least: 0.05, end: 10 * MIN, quiet: 10 * MIN, fresh: 20 * MIN } as const

export type WishState =
  | 'waiting'
  | 'working'
  /** Begun, and put aside in the middle: the person came back, or only what they need is left. It goes on by itself. */
  | 'held'
  | 'done'
  /** It needs the person: stopped by them, or it could not go on. Never begun again by itself. */
  | 'stuck'
  | 'taken'
  | 'thrown'

export interface Wish {
  id: string
  /** The person's own words. */
  text: string
  /** The project; null: none, it gets a folder of its own. */
  cwd: string | null
  /** The chat it was said in, and the reply it follows: "add tests for it" means nothing without them. */
  from?: { chatId: string; item?: string }
  at: number
  state: WishState
  /** Plain words: why it waits, was put aside or stopped. */
  why?: string
  chatId?: string
  /** A copy of the project for this wish alone, on a branch of its own. */
  copy?: TaskWorktree
  /** The folder made for a wish without a project. */
  folder?: string
  /** The person wrote in its chat, or pressed Resume: it is their work now, and nothing here puts it aside. */
  theirs?: true
  /** The account whose allowance it uses. */
  account?: string
  /** What is left of that account's strongest model is the person's: the next one down does it. */
  below?: true
  startedAt?: number
  endedAt?: number
  /** When the allowance it was done with would have run out. */
  refill?: number
  /** For a finished one: files changed, and the start of what the team said. */
  files?: number
  says?: string
  /** Times it could not be begun. After a few it waits for the person. */
  tries?: number
}

export type WishCard = Pick<Wish, 'id' | 'text' | 'cwd' | 'at' | 'state' | 'why' | 'chatId' | 'files' | 'says' | 'endedAt'> & { title: string; /** Thrown away, it goes into the recycle bin and not under Work copies. */ bin?: true }

export interface WishesView {
  on: boolean
  wishes: WishCard[]
  /** "3 wishes done with allowance that would have run out on Thursday". */
  line?: string
}

export interface WishApi {
  wishes(): Promise<WishesView>
  /** `cwd` null: no project. Words: it was not put on the list. */
  addWish(input: { text: string; cwd: string | null; /** Said in this chat. */ chatId?: string }): Promise<{ ok: true; id: string } | { ok: false; why: string }>
  removeWish(id: string): Promise<void>
  wishesOn(on: boolean): Promise<void>
  takeWish(id: string): Promise<{ ok: true } | { ok: false; why: string }>
  throwWish(id: string): Promise<{ ok: true } | { ok: false; why: string }>
}
export const WISH_METHODS = ['wishes', 'addWish', 'removeWish', 'wishesOn', 'takeWish', 'throwWish'] as const satisfies readonly (keyof WishApi)[]

export const MOST_WISHES = 100
export const LONGEST_WISH = 20_000
/** Beside the switch. */
export const WHAT_IT_DOES = 'In the last day before an account refills, while you are away, your list is worked on with what would run out unused. Each wish gets a copy of its own, and nothing goes into your project until you take it.'

// ───────────── how much would run out ─────────────

/** One reply of an account, from the app's own record: when, what it cost at list prices, and whether it was for a wish. */
export interface Spent { at: number; usd: number; wish?: boolean }

/** What is known of an account that could do a wish. */
export interface Seat {
  id: string
  usage?: AccountUsage
  /** Signed in, on the team, and not turned away right now. */
  ready: boolean
  /** Has a plan. Pays by use, or nobody knows yet how it pays: never used for a wish. */
  plan: boolean
  /** At work in another chat. */
  busy: boolean
  /** Works with the strongest model, which has a week of its own. 'chosen': by the person's own choice, so no other is taken. */
  top?: 'chosen' | 'usual'
  spent: Spent[]
}

/**
 * How much of the week the person will want until the refill, by their own pace: this week's, or the most they used in
 * the same hours of the last four weeks when that is more. What wishes used is not theirs and does not count.
 */
export function needOf(used: number, refill: number, now: number, spent: Spent[]): number {
  const left = Math.max(0, refill - now) / HOUR
  const since = refill - WEEK_H * HOUR
  const sum = (from: number, to: number, mine = false): number => spent.reduce((n, s) => (s.at > from && s.at <= to && !(mine && s.wish) ? n + s.usd : n), 0)
  const all = sum(since, now)
  const own = all > 0 ? used * (sum(since, now, true) / all) : used
  const pace = (own / Math.max(12, WEEK_H - left)) * left
  // What one dollar of list price was of this week. Hardly anything used yet: that cannot be told, so more is kept.
  const share = all > 0 && used >= 0.03 ? used / all : null
  const before = share === null ? 0 : Math.max(...[1, 2, 3, 4].map((k) => sum(now - k * WEEK_H * HOUR, refill - k * WEEK_H * HOUR, true))) * share
  return Math.min(1, Math.max(share === null ? LATER.floor * 2 : LATER.floor, LATER.margin * Math.max(pace, before)))
}

export type NoRoom = 'not-ready' | 'pays' | 'busy' | 'no-week' | 'unread' | 'not-yet' | 'too-late' | 'short' | 'needed'
export interface Room { id: string; refill: number; left: number; need: number; /** The share of the week that would run out unused. */ spare: number; /** Not of the strongest model's own week: the next model down does it. */ below?: true }

/** What a wish may use of this account at this moment, or why nothing. `going`: one is at work on it already. */
export function roomOf(s: Seat, now: number, going = false): Room | NoRoom {
  if (!s.ready) return 'not-ready'
  if (!s.plan) return 'pays'
  if (s.busy) return 'busy'
  const w = s.usage?.weekly
  if (!w || typeof w.utilization !== 'number' || !w.resetsAt) return 'no-week'
  // Refilled since it was read, or read too long ago: what is written there is about another moment.
  if (w.resetsAt <= now || now - s.usage!.updatedAt > LATER.fresh) return 'unread'
  if (w.resetsAt - now > LATER.window) return 'not-yet'
  if (w.resetsAt - now <= LATER.end) return 'too-late'
  const short = s.usage!.session
  if (short && (!short.resetsAt || short.resetsAt > now) && (short.status === 'rejected' || short.utilization >= LATER.session)) return 'short'
  const below = !!s.top && !topToo(s, now)
  if (w.status === 'rejected' || (below && s.top === 'chosen')) return 'needed'
  const left = Math.min(1, Math.max(0, 1 - w.utilization))
  const need = needOf(1 - left, w.resetsAt, now, s.spent)
  const spare = left - need
  return spare > (going ? 0 : LATER.least) ? { id: s.id, refill: w.resetsAt, left, need, spare, ...(below ? { below: true as const } : {}) } : 'needed'
}

/** The accounts with something to lose, the most first; of two alike the one that refills sooner. */
export const roomsOf = (seats: Seat[], now: number): Room[] =>
  seats.map((s) => roomOf(s, now)).filter((r): r is Room => typeof r !== 'string').sort((a, b) => b.spare - a.spare || a.refill - b.refill)

/** Whether the strongest model, which has a week of its own, would run out unused as well. Else a wish leaves it alone. */
export function topToo(s: Seat, now: number): boolean {
  const list = s.usage?.scoped || []
  return list.every((w) => !!w.resetsAt && w.resetsAt > now && w.resetsAt - now <= LATER.window && 1 - w.utilization - needOf(w.utilization, w.resetsAt, now, []) > LATER.least)
}

// ───────────── when ─────────────

export interface World {
  on: boolean
  /** How long nobody has touched this computer, or written from the phone. */
  away: number
  battery?: boolean
  /** Something that is not a wish keeps the computer busy. */
  loaded?: boolean
  /** The app closes, or restarts for an update. */
  closing?: boolean
}

/** Why a wish at work is put aside, by what its account says. */
export const NO_ROOM: Record<NoRoom, string> = {
  'not-ready': 'Its account cannot be used right now.',
  pays: 'Its account pays for what it uses.',
  busy: 'Its account is at work on something of yours.',
  'no-week': 'What its account has left could not be read.',
  unread: 'What its account has left could not be read.',
  'not-yet': 'The allowance has refilled.',
  'too-late': 'The allowance is about to refill.',
  short: 'Enough of the next hours was used. The rest is yours.',
  needed: 'What is left is kept for you.',
}

/** Why no wish is worked on now, for as long as it is so. Asked before one begins, and all the time while one goes on. */
export function notNow(w: World): string | null {
  if (!w.on) return 'It was switched off.'
  if (w.closing) return 'Ensemble was closed.'
  if (!(w.away >= LATER.quiet)) return 'You are at the computer.'
  if (w.battery) return 'The computer runs on its battery.'
  if (w.loaded) return 'The computer is busy with something else.'
  return null
}

/** The one to do now: what was begun is finished first, then the oldest. Only ever one from the list. */
export function nextOf(wishes: Wish[], may: (w: Wish) => boolean = () => true): Wish | undefined {
  const open = wishes.filter((w) => (w.state === 'held' || w.state === 'waiting') && may(w))
  return open.find((w) => w.state === 'held') ?? open.sort((a, b) => a.at - b.at)[0]
}

// ───────────── words ─────────────

/** A message that is meant for the list: it begins with "Later:". Nothing looser, so no request is ever put off by mistake. */
export function saysLater(text: string): string | null {
  const m = /^\s*(?:later|when there(?: is|['’]s) room|sp[aä]ter|wenn platz ist|kasnije|kad bude mj?esta)\s*:\s*(\S[\s\S]*)$/i.exec(text)
  return m ? m[1].trim() : null
}

export const wishTitle = (text: string): string => {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ')
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line
}

/** "Thursday", or "3 December" when that is more than six days away. */
const dayOf = (ts: number, now: number): string => new Date(ts).toLocaleDateString('en-GB', Math.abs(now - ts) < 6 * DAY ? { weekday: 'long' } : { day: 'numeric', month: 'long' })

/** "3 wishes done with allowance that would have run out on Thursday". Nothing when none is there to look at. */
export function doneLine(wishes: Pick<Wish, 'state' | 'refill'>[], now: number): string | undefined {
  const done = wishes.filter((w) => w.state === 'done')
  if (!done.length) return undefined
  const days = [...new Set(done.flatMap((w) => (w.refill ? [w.refill] : [])).sort((a, b) => a - b).map((t) => dayOf(t, now)))]
  const n = `${done.length} ${done.length === 1 ? 'wish' : 'wishes'} done with allowance that ${now < Math.max(...done.map((w) => w.refill || 0)) ? 'would run out' : 'would have run out'}`
  return days.length > 2 || !days.length ? `${n} unused` : `${n} on ${days.join(' and ')}`
}
