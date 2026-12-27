// The tour's chapters in words, and what the button of each one does. Plain rules, checked in scripts/checks/tour90.ts.
// (The files keep their 9.0 names; the chapters are those of the version in shared/changelog.ts, TOUR.)
import type { Item } from '@shared/types'
import type { Shown } from '@shared/preview'

export type ChapterId = 'grow' | 'proven' | 'undo' | 'out' | 'room'

export interface Chapter {
  id: ChapterId
  title: string
  text: string
  /** The scene in words, for somebody who does not see it. */
  scene: string
}

// Still open, a chapter each if one is stronger than what is here: handing a job over for the night, point and talk,
// two people on one project, keeping a job as a button.
export const CHAPTERS: Chapter[] = [
  { id: 'grow', title: 'Watch it take shape', text: 'The page opens beside your chat as soon as there is a first version, and gets better in place.', scene: 'Beside a chat an order page appears part by part: its heading, its breads, then the total and the button.' },
  { id: 'proven', title: 'Repaired before it is done', text: 'A failed test sends the team back by itself. If it cannot be put right, you hear what is missing.', scene: 'A test fails. The team goes back to it without being asked, all tests pass, and only then the work is called done.' },
  { id: 'undo', title: 'One line takes you back', text: 'The line under the result holds every moment. Go to one, look, and bring everything back to it.', scene: 'A page was made dark. On the line under it the moment before is picked, and with Go back the page is light again.' },
  { id: 'out', title: 'Sent when you press', text: 'A mail or a message from a connected service waits in Going out, exactly as it will leave.', scene: 'A mail the team wrote waits in a tray with its receiver and its words. It leaves when Let it send this is pressed.' },
  { id: 'room', title: 'Room on a full drive', text: 'Ensemble clears its own leftovers so the work goes on. Your own files stay until you say so.', scene: 'A drive is nearly full. Ensemble removes its own finished copies, the bar shrinks, and the work goes on.' },
]

export interface Place { chatId: string; accountId: string; itemId: string }

/** What there is to try things on. */
export interface Facts {
  /** Still being looked up. */
  looking: boolean
  page?: { chatId: string; shownId: string; title: string }
  /** The newest finished answer. */
  done?: Place
  /** Keeping a way back is turned off. */
  noUndo?: boolean
  /** The newest answer whose changes can be taken back. */
  undo?: Place
}

export type Act =
  | { kind: 'page'; chatId: string; shownId: string }
  | { kind: 'reveal'; at: Place }
  | { kind: 'out' }
  | { kind: 'room' }

/** A button and what it does, or plain words on what will make it appear, or nothing. */
export type Try = { label: string; act: Act } | { hint: string } | null

export function tryOf(id: ChapterId, f: Facts): Try {
  const or = (hint: string): Try => (f.looking ? null : { hint })
  switch (id) {
    case 'grow':
      return f.page ? { label: 'Show my newest page', act: { kind: 'page', chatId: f.page.chatId, shownId: f.page.shownId } } : or('You can try this once your team has made a page.')
    case 'proven':
      return f.done ? { label: 'Show my newest answer', act: { kind: 'reveal', at: f.done } } : or('You will see it under the first piece of work.')
    case 'undo':
      return f.undo ? { label: 'Show me where', act: { kind: 'reveal', at: f.undo } } : or(f.noUndo ? 'It is off. Turn on Keep a way back in Settings.' : 'It appears under a result once files in the chat’s folder changed.')
    case 'out':
      return { label: 'Open Going out', act: { kind: 'out' } }
    case 'room':
      return { label: 'Open On this computer', act: { kind: 'room' } }
  }
}

/** One request that can be taken back, as src/shared/undo.ts tells it. */
export interface Undoable { turnId?: string; /** Every closing row it covers: their own undo gives way to it. */ turnIds?: string[]; files: number; state: string }
export interface ChatFacts { id: string; lead?: string; rows: Record<string, Item[]>; shown?: Shown[]; undos?: Undoable[] }

/** What one chat adds. Asked from the newest chat to the oldest, so what is already known stays. */
export function addChat(f: Facts, c: ChatFacts): Facts {
  const out = { ...f }
  // Something an agent showed on purpose before something the app only found.
  const pages = (c.shown || []).filter((s) => s.kind === 'page' || s.kind === 'app')
  const page = pages.find((s) => s.from === 'shown') || pages[0]
  if (!out.page && page) out.page = { chatId: c.id, shownId: page.id, title: page.title }
  if (!c.lead) return out
  const rows = c.rows[c.lead] || []
  const at = (itemId: string): Place => ({ chatId: c.id, accountId: c.lead!, itemId })
  if (!out.done) {
    const done = rows.findLast((r) => r.kind === 'turn' && r.status === 'done' && !!r.steps)
    if (done) out.done = at(done.id)
  }
  if (!out.undo) {
    const asked = c.undos?.find((u) => u.state === 'done' && u.files > 0 && u.turnId && rows.some((r) => r.id === u.turnId))?.turnId
    const own = asked || rows.findLast((r) => r.kind === 'turn' && !!r.checkpoint && !r.undone && !c.undos?.some((u) => u.files > 0 && u.turnIds?.includes(r.id)))?.id
    if (own) out.undo = at(own)
  }
  return out
}

export const complete = (f: Facts): boolean => !!(f.page && f.done && f.undo)
/** The chapter after a key or a button; it stops at both ends. */
export const stepTo = (at: number, by: 1 | -1): number => Math.max(0, Math.min(CHAPTERS.length - 1, at + by))
