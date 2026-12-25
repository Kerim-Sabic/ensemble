// The quick ask bar: the small window that opens over whatever the person is doing. Its rules live here, apart from
// the window (src/main/quick.ts) and the page (src/renderer/src/quick), so they can be checked by themselves.
import { localSourcesOnly } from './astra'
import { readsAsWork } from './pace'
import { taskProfile } from './taskfit'
import type { Attachment, Chat, HubEvent, Item, Task } from './types'

export const BAR_WIDTH = 680
/** An answer that starts before this long after the bar was put away is shown again when it comes back. */
export const RESUME_MS = 2 * 60_000
export const IDLE_MS = 10 * 60_000
export const RECENT_MAX = 5

/** What the bar asks the app for, and what the app tells the bar when it opens. */
export interface QuickShow {
  /** Counts openings: the page answers with it once it has drawn, so the time to open can be measured. */
  seq: number
  /** How long the bar was away, in ms. -1: it has never been open. */
  away: number
  /** The most the bar may grow to on the screen it opened on. */
  max: number
}

export interface Rect { x: number; y: number; width: number; height: number }

/** Upper third of the screen the mouse is on, centred. */
export function placement(work: Rect, height: number): Rect {
  const width = Math.min(BAR_WIDTH, work.width - 24)
  const h = barHeight(height, work.height)
  return { x: Math.round(work.x + (work.width - width) / 2), y: Math.round(work.y + work.height * 0.18), width, height: h }
}

export const maxHeight = (workHeight: number): number => Math.round(workHeight * 0.62)

/** As tall as what is in it, never more than about 60% of the screen (the page scrolls from there on). */
export function barHeight(content: number, workHeight: number): number {
  return Math.round(Math.min(Math.max(content, 64), maxHeight(workHeight)))
}

/** Events about the whole app that the bar needs to draw a chat. */
const GLOBAL = new Set<HubEvent['type']>(['settings', 'accounts', 'account-status', 'account-usage', 'capacity', 'folders', 'theme', 'toast'])

/**
 * Whether the bar's window is told of an event: what is about the whole app, and what is about the one chat it
 * shows. Never the calls that move the main window (summon, focus-chat), and never another chat's work.
 */
export function concerns(ev: HubEvent, chatId: string | null): boolean {
  if (GLOBAL.has(ev.type)) return true
  if (!chatId) return false
  switch (ev.type) {
    case 'chat':
      return ev.chat.id === chatId
    case 'task':
      return ev.task.chatId === chatId
    case 'agent':
      return ev.state.chatId === chatId
    case 'item':
    case 'item-patch':
    case 'item-delta':
    case 'chat-removed':
      return ev.chatId === chatId
    default:
      return false
  }
}

/** A picture of the screen is never taken for a chat that was asked to work offline, or words that ask for it. */
export function screenAllowed(chat: Pick<Chat, 'videoOffline'> | null | undefined, text: string): boolean {
  return !chat?.videoOffline && !localSourcesOnly(text)
}

/** Copied words short enough to go straight into the box, where they are read and changed like typed ones. */
export const CLIP_INLINE = 280
export const clipInline = (clip: string): boolean => clip.trim().length <= CLIP_INLINE && clip.trim().split('\n').length <= 4

/** What a longer copied text is called in the bar. Never its words: someone may be looking over the shoulder. */
export function clipName(clip: string): string {
  const words = (clip.match(/\S+/g) || []).length
  return `What you copied, ${words.toLocaleString('en-US')} ${words === 1 ? 'word' : 'words'}`
}

/**
 * The bar is for quick answers: a question goes the Quick way, and only words that ask for a piece of work go the
 * usual one. Files, a screen picture or a command decide for themselves.
 */
export function quickWay(text: string, files: number): 'quick' | undefined {
  const words = text.trim()
  if (!words || files || words.startsWith('/') || words.startsWith('@')) return undefined
  return readsAsWork(taskProfile(words.slice(0, 20_000)).kind, words) ? undefined : 'quick'
}

/** The message sent when the person asked for the copied words to go along. */
export function withClip(text: string, clip: string): string {
  const quoted = clip.trim().slice(0, 20_000)
  if (!quoted) return text
  const fence = '`'.repeat(Math.max(3, ...(quoted.match(/`+/g) || []).map((t) => t.length + 1)))
  return `${text.trim() || 'Look at what I copied.'}\n\nWhat I copied:\n${fence}text\n${quoted}\n${fence}`
}

// ---- what was written and not sent ----

/** What stands in the bar's box. */
export interface Box { text: string; files: Attachment[]; /** A longer copied text that is to go along. */ clip: string }

/** The same, kept outside the bar's page with the chat it is for: the page is let go after a while, the words are not. */
export interface Unsent extends Box {
  /** null: a chat that is not there yet, to be started in `cwd` with `lead`. */
  chatId: string | null
  cwd: string | null
  lead: string | null
  /** Which of the files are pictures of the screen. */
  screens: string[]
}

export const UNSENT_KEY = 'ensemble.quick.unsent'

export const holds = (b: Box): boolean => !!b.text.trim() || !!b.clip || b.files.length > 0

/** For the storage; null when nothing is left to keep. */
export const writeUnsent = (u: Unsent): string | null => (holds(u) ? JSON.stringify(u) : null)

export function readUnsent(raw: string | null): Unsent | null {
  try {
    const u = JSON.parse(raw || 'null') as Partial<Unsent> | null
    if (!u || typeof u !== 'object') return null
    const words = (v: unknown): string => (typeof v === 'string' ? v : '')
    const files = (Array.isArray(u.files) ? u.files : []).filter((f) => !!f && typeof f.path === 'string' && typeof f.name === 'string')
    const got: Unsent = {
      chatId: words(u.chatId) || null, cwd: words(u.cwd) || null, lead: words(u.lead) || null,
      text: words(u.text), clip: words(u.clip), files,
      screens: (Array.isArray(u.screens) ? u.screens : []).filter((p) => files.some((f) => f.path === p)),
    }
    return holds(got) ? got : null
  } catch {
    return null
  }
}

/** A message that did not go comes back in front of what was written since. */
export function giveBack(now: Box, sent: Box): Box {
  const both = (a: string, b: string, between: string): string => (a.trim() && b.trim() ? a.trimEnd() + between + b : a.trim() ? a : b)
  return {
    text: both(sent.text, now.text, '\n'),
    clip: both(sent.clip, now.clip, '\n\n'),
    files: [...sent.files, ...now.files.filter((f) => !sent.files.some((s) => s.path === f.path))],
  }
}

/**
 * Whether the bar opens on a new question. Time alone does that, and only to an empty box: words that were not
 * sent stay with the chat they were written for, however long the bar was away.
 */
export function startsAnew(at: { away: number; chatId: string | null; atWork: boolean; unsent: boolean }): boolean {
  if (at.unsent) return false
  return at.away < 0 || !at.chatId || (at.away > RESUME_MS && !at.atWork)
}

// ---- "Tell me when it is done" ----

export type Ending = 'done' | 'stopped' | 'error' | 'unknown'

/** How the last reply of whoever answers ended, from the row that closes it. */
export function endingOf(rows: Item[] | null | undefined): Ending {
  const last = rows?.findLast((i) => i.kind === 'turn')
  if (last?.kind !== 'turn') return 'unknown'
  return last.status === 'interrupted' ? 'stopped' : last.status
}

export const ENDING: Record<Ending, string> = {
  done: 'Done. Click to see it.',
  stopped: 'Stopped before it was done. Click to see how far it came.',
  error: 'Stopped with a problem. Click to see what happened.',
  unknown: 'No longer at work. Click to see how it ended.',
}

export interface Recent { chatId: string; question: string; at: number }

/** The newest first, one entry for a chat (its first question stays), five at most. */
export function addRecent(list: Recent[], next: Recent): Recent[] {
  const was = list.find((r) => r.chatId === next.chatId)
  return [{ ...next, question: was?.question || next.question }, ...list.filter((r) => r.chatId !== next.chatId)].slice(0, RECENT_MAX)
}

export function readRecent(raw: string | null): Recent[] {
  try {
    const list: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(list)) return []
    return list.filter((r): r is Recent => !!r && typeof r.chatId === 'string' && typeof r.question === 'string' && typeof r.at === 'number').slice(0, RECENT_MAX)
  } catch {
    return []
  }
}

/** Arrow down goes further back, arrow up comes forward again; -1 is the empty box. */
export function walk(at: number, step: 1 | -1, length: number): number {
  return Math.max(-1, Math.min(length - 1, at + step))
}

/**
 * The one line that says a bigger job is moving: the lead's own list of steps, or else the pieces handed out.
 * Nothing for a plain answer.
 */
export function progressLine(plan: { status: string }[], tasks: Pick<Task, 'status'>[], working: boolean): string {
  const [done, total] = plan.length
    ? [plan.filter((s) => s.status === 'completed').length, plan.length]
    : [tasks.filter((t) => t.status === 'done').length, tasks.filter((t) => t.status !== 'cancelled').length]
  if (!total) return ''
  const count = `${done} of ${total} ${total === 1 ? 'step' : 'steps'}`
  return working ? `Working on it: ${count}` : done === total ? `Done: ${count}` : `Stopped at ${count}`
}
