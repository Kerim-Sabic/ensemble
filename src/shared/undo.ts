// Taking back what one request changed in the chat's folder, whoever changed it. The app keeps its own copy of
// the folder's files from before and after each request (src/main/undo/), so it covers every agent on every model,
// commands, new files and deleted ones.

/** A request named inside a sentence of the app's: that sentence ends it, so its own last full stop or question mark goes. */
export const unended = (title: string): string => title.trim().replace(/[\s.,;:!?]+$/, '')

/** What a request is called once the words that asked for it are gone from the chat. */
export const GONE = 'An earlier request'

/** Why a file cannot simply be put back. `ready` can. */
export type UndoState =
  | 'ready'
  /** Its bytes are no longer what the request left. Left alone. */
  | 'changed-since'
  /** It changed before a copy of how it was could be made. */
  | 'unsure'
  /** Too large to keep, or it could not be read. */
  | 'not-kept'
  /** It is already as it was before. */
  | 'back'

/**
 * Why a file is not surely the team's alone. `command`: it changed while a command ran that does not name it.
 * `mixed`: the team wrote to it, and so did something else. `between`: it changed while nobody was at work.
 * `other`: nothing the team did is known to have touched it.
 */
export type UndoDoubt = 'command' | 'mixed' | 'between' | 'other'

export interface UndoFile {
  /** Relative to the chat's folder, with forward slashes. */
  path: string
  kind: 'new' | 'changed' | 'deleted'
  /** Lines; null for a file that is not text, or not kept. */
  added: number | null
  removed: number | null
  /** Who the record says changed it. Empty: a command, or you. */
  by: string[]
  via: 'edit' | 'command' | null
  state: UndoState
  /** Listed apart, under "May be yours", and never ticked by itself. */
  doubt?: UndoDoubt
  /** For `not-kept`: whether another program had it open rather than it being too large. */
  locked?: boolean
  /** Ticked when the list opens. */
  ticked: boolean
}

export interface UndoRequest {
  id: string
  chatId: string
  title: string
  startedAt: number
  endedAt: number
  /** The closing row the one quiet button sits under. */
  turnId?: string
  /** Every closing row this request covers: their own per-reply undo gives way to this one. */
  turnIds: string[]
  files: number
  /** Their names, for looking a request up. */
  names: string[]
  /** `undone`: the files were taken back (some or all); they can be brought back. */
  state: 'done' | 'undone'
  /** Why there is no way back for it, when there is none. */
  why?: string
  /** How many files are taken back now. */
  undone?: number
  /** How many can still be taken back. */
  rest: number
}

export interface UndoPreview {
  ok: boolean
  error?: string
  request?: UndoRequest
  files: UndoFile[]
}

export interface UndoResult {
  ok: boolean
  error?: string
  /** Files put back (or brought back). */
  done: string[]
  /** Those left as they are, each with why. */
  left: { path: string; why: string }[]
}

export interface UndoDiff {
  ok: boolean
  error?: string
  before: string
  after: string
  /** One of them is not text, or is too long to show. */
  binary?: boolean
}

/** The words the next message to an agent starts with, so its picture of the files is not stale. */
export function undoneNote(title: string, files: string[], back: boolean): string {
  const list = files.slice(0, 40).join(', ') + (files.length > 40 ? ` and ${files.length - 40} more` : '')
  const said = title ? `"${title.length > 120 ? `${title.slice(0, 119).trimEnd()}…` : title}"` : 'an earlier request'
  return back
    ? `(From Ensemble, not from the person.) The person brought back the file changes of ${said}: ${list}. They are as that request left them. Read a file again before you edit it.`
    : `(From Ensemble, not from the person.) The person took back the file changes of ${said}: ${list}. They are as they were before it. Read a file again before you edit it.`
}

/** Why a request has no way back, in half a line under what it made. The full reason (src/main/undo/take.ts) is its tooltip. */
const SHORT: [RegExp, string][] = [
  [/still being read/, 'the project was still being read'],
  [/drive was full/, 'the drive was full'],
  [/too large|too many/, 'the folder is too large to keep copies of'],
  [/whole drive/, 'the chat works in a whole drive'],
  [/home folder/, 'the chat works in your home folder'],
  [/own data/, 'the folder belongs to the app'],
  [/too busy/, 'the computer was too busy to make copies'],
  [/not there|not be read/, 'the folder could not be read'],
  [/Git would not/, 'Git did not list the files'],
]
export const noWayBack = (why: string): string => {
  const short = SHORT.find(([re]) => re.test(why))?.[1]
  return short ? `No way back: ${short}` : 'No way back for this request'
}
