// The commands the app runs for the agents (10.0): which are heavy, who goes next, and the words an agent gets.
// Pure, so that every rule can be checked without starting anything.
import { keyOf, roughTime } from './command-times'
import type { Run } from './job'
import { untagged } from './tags'

/** From here a command counts among the few heavy ones that run at the same time. */
export const HEAVY_MS = 20_000
/** What is surely heavy when nobody has measured it yet. What never ends by itself (a dev server) is not: it mostly idles. */
const HEAVY = /\b(build|bundle|compile|render|webpack|rollup|rolldown|vite build|tsc|gradlew?|mvn|msbuild|cargo|cmake|make|ninja|ffmpeg|docker (?:compose )?build|install|playwright|cypress|electron-builder|pytest|jest|vitest)\b/i

export function sizeOf(command: string, usualMs?: number): Run['size'] {
  if (usualMs !== undefined) return usualMs > HEAVY_MS ? 'heavy' : 'light'
  const known = keyOf(command)
  return known?.check || (known && HEAVY.test(command)) || /\b(ffmpeg|docker (?:compose )?build)\b/i.test(command) ? 'heavy' : 'light'
}

/** One command in the line. */
export interface InLine {
  id: string
  queuedAt: number
  /** 2: the person pressed "first" or looks at it. 1: it is for an answer the person waits for. */
  person?: number
  /** How many tasks wait for the one it belongs to. */
  behind: number
}
/** Waiting this long moves a command up one place. */
export const UP_EVERY_MS = 5 * 60_000

/** Who goes first: what the person looks at, then what most tasks wait for, then the oldest. Waiting moves up, so none starves. */
export function lineUp<T extends InLine>(list: T[], now: number): T[] {
  const old = (a: T, b: T): number => a.queuedAt - b.queuedAt || (a.id < b.id ? -1 : 1)
  const first = list.filter((x) => x.person).sort((a, b) => b.person! - a.person! || old(a, b))
  const rest = list.filter((x) => !x.person).sort((a, b) => b.behind - a.behind || old(a, b))
  const place = new Map(rest.map((x, i) => [x, i - Math.floor(Math.max(0, now - x.queuedAt) / UP_EVERY_MS)]))
  return [...first, ...rest.sort((a, b) => place.get(a)! - place.get(b)! || old(a, b))]
}

/** The last lines of an output, clean of colours and of lines that were written over. */
export function lastLines(text: string, lines: number, chars = 8000): string {
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/\u001b\][^\u0007]*\u0007|\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n/g, '\n').replace(/[^\n]*\r(?!\n)/g, '').trimEnd()
  const all = plain.split('\n')
  const some = all.slice(-lines).join('\n')
  const cut = some.length > chars ? some.slice(-chars) : some
  return cut.length < plain.length ? `…\n${cut}` : cut
}

const took = (r: Run): string => (r.startedAt && r.endedAt ? ` after ${roughTime(r.endedAt - r.startedAt)}` : '')

/** Where a command stands, in one sentence for the agent. */
export function standing(r: Run, now = Date.now(), why?: string): string {
  const because = why ? ` (${why})` : ''
  switch (r.state) {
    case 'queued': return `waits for its turn${because}`
    case 'running': return `running for ${roughTime(now - (r.startedAt ?? now))}`
    case 'ended': return r.code === 0 ? `ended well (code 0)${took(r)}` : `failed with code ${r.code}${took(r)}`
    case 'stopped': return `was stopped${took(r)}${because}`
    case 'lost': return `was cut off${because}. Part of it may have happened: look before you repeat it`
  }
}

/** Ends the words about a check that failed among others and passes alone (src/main/tests). */
export const NOW_AND_THEN = 'It fails now and then; nothing in this work has to be repaired for it.'
export interface Said { run: Run; tail: string; file?: string; why?: string; /** What the app adds (src/main/after-step.ts). */ words?: string }

/** One command and what it said, as an agent reads it. */
export function report({ run, tail, file, why, words }: Said): string {
  return `<command id="${run.id}" state="${run.state}">\n${untagged(run.what)}: ${standing(run, Date.now(), why)}\n$ ${untagged(run.command.length > 400 ? `${run.command.slice(0, 400)}…` : run.command)}\n${tail ? `\n${untagged(tail)}\n` : run.state === 'queued' ? '' : '(It printed nothing.)\n'}${tail.startsWith('…') && file ? `\nMore of its output: ${file}\n` : ''}</command>${words ? `\n${words}` : ''}`
}

/** What wakes an agent when its commands are over. */
export function calledWith(list: Said[], owed: boolean): string {
  const one = list.length === 1
  return `${list.map((x) => report(x)).join('\n\n')}\n\n${one ? 'The command you started is over.' : `${list.length} commands you started are over.`} Go on from here.${owed ? ' When nothing is left to do, your next message is the report that goes back to whoever gave you this task.' : ''}`
}

/** One that runs and runs: asked about, never ended by the app. */
export function stillGoing(x: Said, owed: boolean): string {
  return `${report(x)}\n\nIt is still running. If it is meant to stay on (a server), go on without waiting for it${owed ? ', and begin your report with "Outcome:"' : ''}. If it hangs, end it with runs {"id": "${x.run.id}", "stop": true}. Otherwise end your reply: you are called when it ends.`
}
