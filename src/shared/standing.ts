// How a piece of work stands, in words that are true: what is done and what is left as its plan says it, and while it
// waits, for what and what ends that. Worked out in one place (src/main/standing.ts) and kept on the chat; the window,
// the phone and the page of what happened while you were away only show it.
//
// There is no time of arrival here, on purpose. Replayed on 293 recorded jobs, each guessed from earlier ones only and
// looked at after 30 minutes of work and every ten after that, a range held the truth 3 times in 4 only when its upper
// end was about 40 times its lower one, and one narrow enough to be of use hardly ever came up and was wrong more often
// than right (scripts/bench/arrival.py). A time the person gave themselves is another thing: src/shared/timebox.ts.

import { budgetOf } from './budget'
import { monthOf, supplyNow } from './failover'
import type { Waits } from './job'
import type { PlanStep } from './plan'
import type { AccountUsage, Task } from './types'

export interface Far {
  done: number
  total: number
  /** The plan's steps, or where there is no plan the parts that were handed out. */
  of: 'steps' | 'parts'
  now?: string
  /** Others under way beside it. */
  also?: number
  /** What has not begun, the next first: three at most, and how many more there are. */
  next?: string[]
  more?: number
}

export interface Standing {
  far?: Far
  /** Nobody can go on until this ends. */
  wait?: { on: Waits['on'] | 'agent'; says: string; until?: number }
}

// ───────────── what is done and what is left ─────────────

const NEXT = 3
const short = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim().replace(/[.:;,]+$/, '')
  return t.length > 80 ? `${t.slice(0, 79).trimEnd()}…` : t
}

export function farOf(plan: PlanStep[], tasks: Pick<Task, 'title' | 'status'>[]): Far | undefined {
  const parts = tasks.filter((t) => t.status !== 'cancelled')
  const rows = plan.length > 1
    ? plan.map((p) => ({ text: p.text, now: p.active || p.text, at: p.status === 'completed' ? 2 : p.status === 'in_progress' ? 1 : 0 }))
    : parts.length > 1 ? parts.map((t) => ({ text: t.title, now: t.title, at: t.status === 'done' ? 2 : t.status === 'running' ? 1 : 0 })) : []
  if (!rows.length) return undefined
  const left = rows.filter((r) => !r.at)
  const [now, ...also] = rows.filter((r) => r.at === 1)
  return {
    done: rows.filter((r) => r.at === 2).length, total: rows.length, of: plan.length > 1 ? 'steps' : 'parts',
    ...(now ? { now: short(now.now) } : {}),
    ...(also.length ? { also: also.length } : {}),
    ...(left.length ? { next: left.slice(0, NEXT).map((r) => short(r.text)) } : {}),
    ...(left.length > NEXT ? { more: left.length - NEXT } : {}),
  }
}

/** "3 of 7 steps". */
export const farShort = (f: Far): string => `${f.done} of ${f.total} ${f.of}`

/** "3 of 7 steps done. Now: Writing the footer. Still to come: Opening hours, Check it on the phone and 1 more." */
export const farWords = (f: Far): string =>
  [`${farShort(f)} done.`, f.now ? `Now: ${f.now}${f.also ? ` and ${f.also} more` : ''}.` : '', f.next?.length ? `Still to come: ${f.more ? `${f.next.join(', ')} and ${f.more} more` : list(f.next)}.` : ''].filter(Boolean).join(' ')

// ───────────── what it waits for ─────────────

const list = (names: string[]): string => (names.length < 2 ? names[0] || '' : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** "14:20", or with its day when that is not within the next 20 hours. */
export const whenWords = (at: number, now: number): string =>
  new Date(at).toLocaleString([], at - now > 20 * 3_600_000 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })

export interface WaitFacts {
  on: Waits['on'] | 'agent'
  /** For 'person': what they are asked. */
  ask?: 'question' | 'ok' | 'signin'
  /** Whose allowance is gone, who does not answer, or whose answer is awaited. */
  who?: string
  /** What runs, or a sentence the engine already has. */
  what?: string
  until?: number
}

/** The reason, and what ends it, in one line. */
export function waitWords(w: WaitFacts, now: number): string {
  const at = w.until && w.until > now ? whenWords(w.until, now) : ''
  const what = (w.what || '').trim()
  switch (w.on) {
    case 'person':
      if (w.ask === 'question') return 'Waits for your answer, then goes on.'
      if (w.ask === 'ok') return 'Waits for your OK, then goes on.'
      if (w.ask === 'signin') return 'Waits for you to sign in, then goes on.'
      return what || 'Waits for you.'
    case 'refill':
      return `${w.who ? `${w.who} is out` : 'Out'} of allowance. ${at ? `Goes on by itself at ${at}.` : 'When it refills is not known; it is tried again by itself.'}`
    case 'outage':
      return `${w.who ? `${w.who} does not answer` : what.replace(/\.? It is tried again by itself\.$/, '').replace(/\.$/, '') || 'No answer from the provider'}. Tried again by itself${at ? ` at ${at}` : ''}.`
    case 'command':
      return `Waits for ${what || 'a command'}, and goes on when that ends.`
    case 'room':
      return 'Waits for room on this computer, and goes on when other work ends.'
    case 'agent':
      return `Waits for ${w.who ? `an answer from ${w.who}` : 'another agent'}, then goes on.`
    // The engine says what it is in its own words, and that it goes on by itself.
    default:
      return `${what ? `${what.replace(/\.$/, '')}. ` : ''}Goes on by itself in a moment.`
  }
}

/** For a row in a list: "Waits until 14:20", or "Waiting". */
export const waitShort = (w: NonNullable<Standing['wait']>, now: number): string => (w.until && w.until > now ? `Waits until ${whenWords(w.until, now)}` : 'Waiting')

// ───────────── before a big job starts ─────────────

export interface Seat {
  name: string
  usage?: AccountUsage
  /** Its sign-in works and it may lead this chat, so the work can move to it. */
  can: boolean
  lead?: boolean
}

/** A reading older than this says nothing about now. */
const OLD_MS = 6 * 3_600_000

type Level = 'plenty' | 'some' | 'little' | 'out' | 'unknown'

function level(s: Seat, now: number): { is: Level; refill?: number } {
  const u = s.usage
  const supply = supplyNow(u, now)
  if (supply.state === 'out') return { is: 'out', refill: supply.until || undefined }
  if (!u || now - u.updatedAt > OLD_MS) return { is: 'unknown' }
  const b = budgetOf(u, now)
  const month = u.weekly ? undefined : monthOf(u)
  const long = b.weekly ?? (month ? { left: 1 - month.utilization, resetsAt: month.resetsAt } : undefined)
  if (!b.session && !long) return { is: 'unknown' }
  const day = b.session?.left ?? 1
  const week = long?.left ?? 1
  // What will run out first decides which refill counts.
  const refill = (week < 0.1 || !b.session ? long?.resetsAt : b.session.resetsAt) || undefined
  const is: Level = supply.state === 'low' || day < 0.2 || week < 0.1 ? 'little' : day >= 0.5 && week >= 0.25 ? 'plenty' : 'some'
  return { is, ...(refill && refill > now ? { refill } : {}) }
}

const named = (n: string[]): string => (n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : list(n))

/** Who has room, and what happens when it runs out. Null when there is nobody to speak of. */
export function roomLine(all: Seat[], handover: boolean, now: number): string | null {
  const seats = all.filter((s) => s.can || s.lead).map((s) => ({ ...s, ...level(s, now) }))
  // Without a takeover it is the lead's allowance alone that counts.
  const on = handover ? seats : seats.filter((s) => s.lead)
  if (!on.length) return null
  const able = on.filter((s) => s.is !== 'out')
  const refills = on.flatMap((s) => (s.refill ? [s.refill] : []))
  const next = refills.length ? whenWords(Math.min(...refills), now) : ''
  if (!able.length) return `${on.length > 1 ? 'Everyone' : on[0].name} is out of allowance. ${next ? `It waits until ${next} and goes on by itself.` : 'When that ends is not known. It waits, and goes on by itself.'}`
  const best = (['plenty', 'some', 'little'] as const).find((l) => able.some((s) => s.is === l))
  const who = able.filter((s) => s.is === (best || 'unknown')).map((s) => s.name)
  const has = who.length > 1 ? 'have' : 'has'
  const first = !best ? `How much ${named(who)} ${has} left is not known.` : `${named(who)} ${has} ${best === 'plenty' ? 'plenty' : best === 'some' ? 'some allowance left' : 'little allowance left'}.`
  if (able.length === 1) return `${first} If ${able[0].name} runs out, it waits ${next ? `until ${next}` : 'for the refill'} and goes on by itself.`
  return `${first} If one runs out, another goes on; if all do, it waits ${next ? `until ${next}` : 'for the next refill'} and goes on by itself.`
}
