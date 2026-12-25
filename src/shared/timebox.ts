// "Ready in about 20 minutes": what the team is told about the time, when, and in which words. Decisions only, from plain
// facts, so they can be checked without a team. src/main/timebox.ts carries them out.
import type { TimeBox } from './types'

const MIN = 60_000

/** What the lead is told while the time runs: at half of it, at four fifths, and when it is over. */
export type Mark = 'half' | 'most' | 'over'
/** What a teammate is told about its own share: that it is nearly over, and that it is over. */
export type ShareMark = 'near' | 'done'

export interface Share {
  from: number
  at: number
}

const span = (b: { from: number; at: number }): number => Math.max(0, b.at - b.from)

/** When each of the lead's marks falls. A short time has fewer: under ten minutes no half time, under five only the end. */
export function marksOf(box: TimeBox): { mark: Mark; at: number }[] {
  const all: { mark: Mark; at: number }[] = [{ mark: 'over', at: box.at }]
  if (span(box) >= 5 * MIN) all.unshift({ mark: 'most', at: box.from + span(box) * 0.8 })
  if (span(box) >= 10 * MIN) all.unshift({ mark: 'half', at: box.from + span(box) * 0.5 })
  return all
}

/**
 * The share of the time a teammate gets for a task that starts at `start`. Whoever put it out needs time after it to
 * bring things together: 15 % of the whole for each step down the team (1 to 10 minutes), and never more than two fifths
 * of what is left.
 */
export function shareOf(box: TimeBox, start: number, depth = 1): Share {
  const reserve = Math.min(10 * MIN, Math.max(MIN, span(box) * 0.15)) * Math.max(1, depth)
  const from = Math.max(start, box.from)
  return { from, at: Math.round(Math.max(box.at - reserve, from + Math.max(0, box.at - from) * 0.6)) }
}

export function shareMarks(s: Share): { mark: ShareMark; at: number }[] {
  return span(s) >= 5 * MIN ? [{ mark: 'near', at: s.from + span(s) * 0.8 }, { mark: 'done', at: s.at }] : [{ mark: 'done', at: s.at }]
}

/** The one mark to tell now: the latest that has come, when it was not told. Earlier ones that were missed are not made up for. */
export function dueMark<M>(marks: { mark: M; at: number }[], told: ReadonlySet<M>, now: number): M | null {
  const last = marks.filter((m) => m.at <= now).at(-1)
  return last && !told.has(last.mark) ? last.mark : null
}

/** When to look again. */
export const nextMark = (marks: { at: number }[], now: number): number | null => marks.find((m) => m.at > now)?.at ?? null

export interface Left {
  /** "12 min left", "Time is up", "3 min over". */
  text: string
  tone: 'plenty' | 'near' | 'over'
}

/** What is left of the time, in the fewest words. The last fifth counts as near. */
export function leftOf(box: TimeBox, now: number): Left {
  const left = box.at - now
  const min = Math.abs(left) / MIN
  const say = (n: number): string => (n < 90 ? `${n} min` : `${Math.round(n / 6) / 10} h`)
  if (left > 0) return { text: `${say(Math.ceil(min))} left`, tone: left <= span(box) * 0.2 ? 'near' : 'plenty' }
  return { text: min < 1 ? 'Time is up' : `${say(Math.floor(min))} over`, tone: 'over' }
}

/** Delivered in time? "About": a twentieth of the time, and a minute at most, is not late. */
export const metIn = (box: TimeBox, when: number): boolean => when <= box.at + Math.min(MIN, span(box) * 0.05)

export interface BoxState {
  /** The lead ended its reply well and nothing of its own still runs. */
  delivered: boolean
  /** Anything waits to be read or worked on: tasks, other agents at work, messages in the line, a goal in play. */
  out: boolean
}

/** Whether the time ends here, and how. */
export function boxEnd(box: TimeBox, s: BoxState, now: number): 'met' | 'late' | null {
  return box.ended || !s.delivered || s.out ? null : metIn(box, now) ? 'met' : 'late'
}

export const clockTime = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function minutes(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN))
  if (m < 1) return 'less than a minute'
  if (m === 1) return '1 minute'
  if (m < 90) return `${m} minutes`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return `${h} ${h === 1 ? 'hour' : 'hours'}${rest ? ` ${rest} minutes` : ''}`
}

const wrap = (text: string): string => `<time-limit>\n${text}\n</time-limit>`

/** With the person's message, or for a lead that has not heard of it yet. */
export function boxLine(box: TimeBox, now: number): string {
  const left = box.at - now
  return wrap(left > 0
    ? `It is ${clockTime(now)}. The person wants this ready by ${clockTime(box.at)}, in ${minutes(left)}. Choose a plan that fits: hand out what can go side by side at once, and do what matters most first. Ensemble tells you how the time goes, so do not watch the clock yourself.`
    : `The person wanted this ready by ${clockTime(box.at)}, and it is ${clockTime(now)}. Deliver what works now, and say plainly what is left.`)
}

/** `out`: who is still working on what. */
export function leadNote(mark: Mark, box: TimeBox, now: number, out: string[]): string {
  const still = out.length ? ` Still out: ${out.join('; ')}.` : ''
  const left = minutes(box.at - now)
  if (mark === 'half') return wrap(`It is ${clockTime(now)}: ${left} left until ${clockTime(box.at)}.${still} Look at what is not done yet, and leave out now what will not fit.`)
  if (mark === 'most') return wrap(`It is ${clockTime(now)}: ${left} left until ${clockTime(box.at)}.${still} Start nothing new. Bring together what is there, check it, and write your answer.`)
  return wrap(`It is ${clockTime(now)}: the time the person gave (until ${clockTime(box.at)}) is over.${still} Deliver what works now, and say plainly what is left and about how long it would take. Nothing was stopped.`)
}

/** The person changed the time while the work was going on. `box` null: no limit any more. */
export const changedNote = (box: TimeBox | null, now: number): string =>
  wrap(box
    ? `The person changed the time: this should now be ready by ${clockTime(box.at)}, in ${minutes(box.at - now)}. It is ${clockTime(now)}.`
    : 'The person took the time limit off. Take the time the work needs.')

/** With a task handed out while the time runs. */
export function taskLine(s: Share, now: number): string {
  const left = s.at - now
  return left >= MIN
    ? `the person is waiting for this work. Report by ${clockTime(s.at)}, in ${minutes(left)} (it is ${clockTime(now)}). If it does not all fit, do what matters most and say what is left.`
    : `the time for this work is as good as over (it is ${clockTime(now)}). Do only what a few minutes allow, and report.`
}

export function shareNote(mark: ShareMark, s: Share, now: number): string {
  return wrap(mark === 'near'
    ? `It is ${clockTime(now)}: your part should be reported by ${clockTime(s.at)}, in ${minutes(s.at - now)}. Finish what you are on, check it, and write the report.`
    : `It is ${clockTime(now)}: the time for your part is over. Report what works now, and say plainly what is left. Nothing was stopped.`)
}

export const shareChanged = (s: Share | null, now: number): string =>
  wrap(s ? `The time changed: report your part by ${clockTime(s.at)}, in ${minutes(s.at - now)}. It is ${clockTime(now)}.` : 'There is no time limit on this any more. Take the time the work needs.')
