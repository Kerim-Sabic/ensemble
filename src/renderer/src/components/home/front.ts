// Which thing opens the start page, and which stand smaller beside it (10.0). Sums only, checked in thing10.
import type { Thing } from '@shared/thing'

const HOUR = 3600_000

export interface FrontFacts {
  /** Chats with a reply nobody has read. */
  unread: ReadonlySet<string>
  /** Chats where an agent waits for the person's OK or answer: their thing stands with the question instead. */
  asks: ReadonlySet<string>
  /** Chats at work: they have a live window of their own. */
  busy: ReadonlySet<string>
}

/** How many stand beside the first. */
export const ALSO = 3

/** Stopped before there was anything: words about work that did not go on. It was not made, and is not shown as if it were. */
export const nothingMade = (t: Pick<Thing, 'state' | 'kind'>): boolean => t.state === 'stopped' && t.kind === 'answer'

/**
 * The first is what the person most likely wants to see now: the newest, one they have not seen before one they have, a
 * thing to look at before words. Of the others only what is something to look at, or has not been read.
 */
export function frontOf(things: Thing[], f: FrontFacts): { lead: Thing | null; also: Thing[] } {
  const at = (t: Thing): number => t.at + (f.unread.has(t.chatId) ? 24 * HOUR : 0) - (nothingMade(t) ? 72 * HOUR : t.kind === 'answer' ? 12 * HOUR : t.kind === 'change' ? 2 * HOUR : 0)
  const list = things.filter((t) => t.state !== 'growing' && !f.asks.has(t.chatId) && !f.busy.has(t.chatId)).sort((a, b) => at(b) - at(a))
  const [lead = null, ...rest] = list
  return { lead, also: rest.filter((t) => !nothingMade(t) && (t.kind !== 'answer' || f.unread.has(t.chatId))).slice(0, ALSO) }
}
