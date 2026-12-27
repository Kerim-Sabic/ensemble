// One agent or account hands its work to another: the shape of that row and its words. One calm line says who has it now,
// until when the other is out, and that something went along; a press shows what. Used by the hub (which writes the row)
// and the window (which draws it), so both say the same.

/** Why it went on: the allowance is used up or nearly, the agent did not take it on, a wish goes on where there is room, or the person chose someone else. */
export type HandWhy = 'out' | 'low' | 'refused' | 'room' | 'chosen'

/** What went along. `text` is a title or the first words of it, never more. */
export interface Passed { what: 'message' | 'report' | 'note' | 'task' | 'goal' | 'loop' | 'past'; text: string }

export interface HandOver {
  from: string
  to: string
  why: HandWhy
  /** When the old one has allowance again, when known. */
  until: number | null
  /** What changed hands: the lead of the chat (absent on rows from before 10.0), one task, or the account an agent works on. */
  of?: 'lead' | 'task' | 'agent'
  /** The task's title, or the agent's name. Several agents that lost their account at the same moment share a row. */
  names?: string[]
  /** Other accounts agents of this row went to, when they did not all go to the same. */
  also?: string[]
  passed?: Passed[]
}

const some = (names: string[]): string => {
  const [first, ...rest] = names
  if (!rest.length) return first
  if (rest.length === 1) return `${first} and ${rest[0]}`
  return `${first} and ${rest.length} more`
}

/** The line itself. `clock` words a time of day. */
export function handLine(h: Pick<HandOver, 'why' | 'until' | 'of' | 'names' | 'also'>, to: string, from: string, clock: (ts: number) => string): string {
  const back = h.until ? ` until ${clock(h.until)}` : ''
  const why = h.why === 'out' ? `, which is out of allowance${back}` : h.why === 'low' ? `, which has little allowance left${back}` : h.why === 'refused' ? ', which did not take it on' : h.why === 'room' ? ', which has nothing to spare right now' : back ? `, which is out of allowance${back}` : ''
  if (h.of === 'task') return `${to} took over “${h.names?.[0] || 'a task'}” from ${from}${why}`
  if (h.of === 'agent') return `${some(h.names?.length ? h.names : ['An agent'])} moved from ${from}’s account to ${h.also?.length ? `${h.also.length + 1} others` : `${to}’s`}${why && `: ${from}${why.slice(', which'.length)}`}`
  return `${to} took over as lead from ${from}${why}`
}

const KINDS: [Passed['what'], string, string][] = [['message', 'message', 'messages'], ['report', 'report', 'reports'], ['note', 'note', 'notes'], ['task', 'open task', 'open tasks'], ['goal', 'the goal', 'the goals'], ['loop', 'loop', 'loops']]

/** What went along, in a few words: "2 messages and 1 open task". Empty when only what was said so far did. */
export function passedWords(passed: Passed[] | undefined): string {
  const parts = KINDS.flatMap(([what, one, many]) => {
    const n = (passed || []).filter((p) => p.what === what).length
    return !n ? [] : [what === 'goal' ? one : `${n} ${n === 1 ? one : many}`]
  })
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

/** Everything in one text, for a phone, a copy and older readers: the line and what went along. */
export function handText(h: HandOver, to: string, from: string, clock: (ts: number) => string): string {
  const along = passedWords(h.passed)
  return `${handLine(h, to, from, clock)}.${along ? ` Passed on: ${along}.` : ''}`
}

/** The first words of a text for the list, on one line. */
export const firstWords = (text: string, most = 90): string => {
  const t = text.replace(/<[^>]{0,200}>/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > most ? `${t.slice(0, most - 1).trimEnd()}…` : t
}
