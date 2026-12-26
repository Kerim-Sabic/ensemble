// The tour's chapters in words, and what the button of each one does. Plain rules, checked in scripts/checks/tour90.ts.
import type { Item } from '@shared/types'
import type { Shown } from '@shared/preview'

export type ChapterId = 'watch' | 'point' | 'card' | 'side' | 'undo' | 'quick' | 'less'

export interface Chapter {
  id: ChapterId
  title: string
  text: string
  /** The scene in words, for somebody who does not see it. */
  scene: string
}

export const CHAPTERS: Chapter[] = [
  { id: 'watch', title: 'Watch it work', text: 'Code appears beside your chat as it is written. Drag the line back to any earlier moment.', scene: 'A page is written line by line beside the chat. Then the line is dragged back, and the page is as it was at that moment.' },
  { id: 'point', title: 'Point at what to change', text: 'Click it on the page and say how. Try a colour or a size first, right there.', scene: 'A button on a page is clicked, a small box takes the words, and the button turns green at once.' },
  { id: 'card', title: 'One card when it is done', text: 'What was made, what was tested, and what nobody has verified yet, with the next step beside it.', scene: 'Under the answer a card shows the page that was made, that the tests passed, and one thing not verified with a button to fix it.' },
  { id: 'side', title: 'Ask on the side', text: 'Alt+Enter asks a question while the team goes on with its work.', scene: 'A question is asked and answered in a small sheet, while code goes on being written behind it.' },
  { id: 'undo', title: 'Go back to when it was good', text: 'The line under the result holds every moment. Go to one, look, and bring everything back to it.', scene: 'A page was made dark. On the line under it the moment before is picked, and with Go back the page is light again.' },
  { id: 'quick', title: 'Ask from any program', text: 'Alt+Shift+Space opens a small bar over whatever you are doing.', scene: 'Over a letter in another program a small bar opens, takes a question and answers it.' },
  { id: 'less', title: 'Less waiting', text: 'Agents start with the files your request is most likely about, and a finished report is read at once.', scene: 'An agent starts with three files. Its report is read as soon as it is finished. A message reaches a ChatGPT agent in 0.05 seconds instead of 0.57 in a local test.' },
]

/** The sentence under the heading, with the keys of this computer and whether the bar's key is on. */
export function textOf(c: Chapter, on: { mac: boolean; quickKey: boolean }): string {
  const text = c.id === 'quick' && !on.quickKey ? 'A small bar opens over whatever you are doing. Its key is off: turn on Ask from anywhere in Settings.' : c.text
  return on.mac ? text.replace(/\bAlt\b/g, 'Option') : text
}

export interface Place { chatId: string; accountId: string; itemId: string }

/** What there is to try things on. */
export interface Facts {
  /** Still being looked up. */
  looking: boolean
  /** The chat a question on the side would be about: the open one, or else the newest. */
  chat?: string
  /** The newest chat somebody worked in. */
  work?: string
  page?: { chatId: string; shownId: string; title: string }
  /** The newest finished answer. */
  done?: Place
  /** Keeping a way back is turned off. */
  noUndo?: boolean
  /** The newest answer whose changes can be taken back. */
  undo?: Place
}

export type Act =
  | { kind: 'live'; chatId: string }
  | { kind: 'point'; chatId: string; shownId: string }
  | { kind: 'reveal'; at: Place }
  | { kind: 'side'; chatId: string }
  | { kind: 'quick' }

/** A button and what it does, or plain words on what will make it appear, or nothing. */
export type Try = { label: string; act: Act } | { hint: string } | null

export function tryOf(id: ChapterId, f: Facts): Try {
  const or = (hint: string): Try => (f.looking ? null : { hint })
  switch (id) {
    case 'watch':
      return f.work ? { label: 'Watch your newest work', act: { kind: 'live', chatId: f.work } } : or('You can try this once an agent has worked on something.')
    case 'point':
      return f.page ? { label: 'Point at your newest page', act: { kind: 'point', chatId: f.page.chatId, shownId: f.page.shownId } } : or('You can try this once your team has made a page.')
    case 'card':
      return f.done ? { label: 'Show my newest answer', act: { kind: 'reveal', at: f.done } } : or('You will see it under the first piece of work.')
    case 'side':
      return f.chat ? { label: 'Ask on the side', act: { kind: 'side', chatId: f.chat } } : or('You can try this once you have a chat.')
    case 'undo':
      return f.undo ? { label: 'Show me where', act: { kind: 'reveal', at: f.undo } } : or(f.noUndo ? 'It is off. Turn on Keep a way back in Settings.' : 'It appears under an answer that changed files in the chat’s folder.')
    case 'quick':
      return { label: 'Open the bar', act: { kind: 'quick' } }
    case 'less':
      return null
  }
}

/** One request that can be taken back, as src/shared/undo.ts tells it. */
export interface Undoable { turnId?: string; /** Every closing row it covers: their own undo gives way to it. */ turnIds?: string[]; files: number; state: string }
export interface ChatFacts { id: string; lead?: string; rows: Record<string, Item[]>; shown?: Shown[]; undos?: Undoable[] }

/** What one chat adds. Asked from the newest chat to the oldest, so what is already known stays. */
export function addChat(f: Facts, c: ChatFacts): Facts {
  const out = { ...f }
  if (!out.work && Object.values(c.rows).some((rows) => rows.some((r) => r.kind === 'tool'))) out.work = c.id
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

export const complete = (f: Facts): boolean => !!(f.work && f.page && f.done && f.undo)
/** The chapter after a key or a button; it stops at both ends. */
export const stepTo = (at: number, by: 1 | -1): number => Math.max(0, Math.min(CHAPTERS.length - 1, at + by))
