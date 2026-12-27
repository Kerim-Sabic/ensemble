// What the start page shows under the message box, in which order, and how much of each (9.0). Sums only, so the
// order can be checked without a window (scripts/checks/home90.ts).

export type Part = 'needs' | 'work' | 'next' | 'done'

/** Always this order: what waits for the person, what is being worked on, what could be done next, what was finished. */
export const ORDER: readonly Part[] = ['needs', 'work', 'next', 'done']

/** About eight things at most: a start page is read at a glance, the rest is one click away. */
export const ROOM = 8

/** The most each part takes, however much room is left. */
export const MOST: Record<Part, number> = { needs: 3, work: 2, next: 3, done: 3 }

export interface Slot {
  part: Part
  /** How many of its things are shown. */
  show: number
  /** How many more there are, behind "Show all". */
  more: number
}

/**
 * The page for what there is: a part with nothing is absent, an earlier part is served first, and every part
 * that has something keeps at least one place.
 */
export function pageOf(have: Record<Part, number>, room = ROOM): Slot[] {
  const parts = ORDER.filter((p) => have[p] > 0)
  let left = Math.max(room, parts.length)
  return parts.map((part, i) => {
    const later = parts.length - i - 1
    const show = Math.max(1, Math.min(have[part], MOST[part], left - later))
    left -= show
    return { part, show, more: have[part] - show }
  })
}

/** The least of a place the person is wanted that this file has to know (lib/travel.ts has the whole of it). */
type Wanted = { kind: 'chat'; chatId: string; why: string } | { kind: 'inbox' }

/**
 * Replies nobody has read, from chats at rest. A chat that is still at work is shown as at work, and will write more
 * before it is done. So no chat is said twice. What the person stopped is no reply either: its last words were about
 * work that does not go on.
 */
export function readyToRead<W extends Wanted>(wants: W[], atWork: ReadonlySet<string>, stopped: ReadonlySet<string> = new Set()): Extract<W, { kind: 'chat' }>[] {
  return wants.filter((w): w is Extract<W, { kind: 'chat' }> => w.kind === 'chat' && w.why === 'reply' && !atWork.has(w.chatId) && !stopped.has(w.chatId))
}

/** The first-time page: nothing has happened yet, so the ways to start take the place of all four parts. */
export const firstTime = (chats: number, drafts: number): boolean => chats === 0 && drafts === 0

/**
 * What the first-time page shows of the next steps: what was begun in another app, for someone who comes from there
 * begins with that. The rest waits until there is a chat.
 */
export const firstSteps = <S extends { kind: string }>(steps: S[]): S[] => steps.filter((s) => s.kind === 'elsewhere')
