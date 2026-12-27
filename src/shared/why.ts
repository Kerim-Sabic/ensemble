// Why a line is there: the request of the person it is from (src/main/why).
import { unended } from './undo'

export interface Reason {
  chatId: string
  /** The row of the chat that asked for it. */
  row?: string
  /** Work of this task that came in by itself. */
  task?: string
  title: string
  at: number
  /** Who made it. */
  by: string[]
}

export interface WhyAnswer extends Reason {
  /** How often it was changed since, by hand or by a renaming. */
  changed: number
  /** A command ran that names no file, and it changed meanwhile. */
  soft?: true
  /** The request before that, whose words are partly still in the line. */
  before?: { title: string; at: number }
}
/** Where somebody points: a line (`col`: where in it), or words that stand there, as a page shows them. */
export type WhyPlace = { line: number; col?: number } | { text: string }
/** From the project's own history, where no request is known. */
export interface WhyCommit { subject: string; author: string; at: number; sha: string }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** "12 December", with the year when it is another one. */
export function dayOf(at: number, now = Date.now()): string {
  const d = new Date(at)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`}`
}
const short = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const named = (title: string, n = 90): string => `“${short(unended(title), n)}”`
const who = (by: string[]): string => (by.length > 2 ? `${by[0]} and ${by.length - 1} others` : by.join(' and '))
const often = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

/** The one quiet line for the person. Null: nothing is known, and nothing is guessed. */
export function whyWords(a: WhyAnswer | WhyCommit | null, now = Date.now()): string {
  if (!a) return 'Not from a request that Ensemble knows of.'
  if ('subject' in a) return `From the commit ${named(a.subject)}, ${dayOf(a.at, now)}${a.author ? `, by ${a.author}` : ''}.`
  const from = a.task && !a.row ? `From the task ${named(a.title)}, ${dayOf(a.at, now)}.` : a.soft ? `Written by a command during your request ${named(a.title)}, ${dayOf(a.at, now)}.` : `From your request ${named(a.title)}, ${dayOf(a.at, now)}${a.by.length ? `, by ${who(a.by)}` : ''}.`
  return `${from}${a.changed ? ` Changed ${often(a.changed)} since.` : ''}${a.before && !a.changed ? ` Before that: ${named(a.before.title, 60)}.` : ''}`
}
