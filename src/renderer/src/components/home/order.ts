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

/** The first-time page: nothing has happened yet, so the ways to start take the place of all four parts. */
export const firstTime = (chats: number, drafts: number): boolean => chats === 0 && drafts === 0
