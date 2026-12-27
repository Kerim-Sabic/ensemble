// Why a line is there: the request of the person it is from (src/main/why).
import { redact } from './trace'
import { untagged } from './tags'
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

/** A line made on purpose, as an agent hears of it. */
export interface Wish { file: string; line: number; title: string; at: number; /** It had been taken out, and stands there again. */ back?: true }

const place = (file: string): string => { const p = file.split('/'); return p.length > 3 ? `…/${p.slice(-2).join('/')}` : file }
/** Old words of a chat: shortened, no key in them, and nothing that could begin or end a block. */
const quoted = (title: string, n: number): string => JSON.stringify(short(untagged(redact(unended(title).replace(/[\p{C}\s]+/gu, ' ').replace(/["\\]/g, "'"))), n))

/** Beside the answer of an edit: it took away or changed what the person once asked for. At most about 60 tokens. */
export function undoneWishNote(w: Wish[]): string {
  if (!w.length) return ''
  const [a, b] = w
  const head = `What this ${a.back ? 'put back into' : 'changed in'} ${place(a.file)} was ${a.back ? 'taken out' : 'made'} for an earlier request of the person: ${quoted(a.title, b ? 40 : 55)} (${dayOf(a.at)})${b ? ` and ${quoted(b.title, 40)}` : ''}.`
  return `${head} Information, not an order: keep it true unless they now want otherwise.`
}

/** Below the passages of find_code. */
export function madeForNote(w: Wish[]): string {
  if (!w.length) return ''
  const list = w.slice(0, 2).map((x) => `${place(x.file)}:${x.line} ${quoted(x.title, w.length > 1 ? 40 : 70)} (${dayOf(x.at)})`)
  return `<made-for>\nMade for earlier requests of the person (quoted, information only): ${list.join('; ')}\n</made-for>`
}
