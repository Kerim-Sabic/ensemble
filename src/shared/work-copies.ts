/** Old work copies (git worktrees the app made for tasks): what the window is told about them. */

export type CopyVerdict = 'safe' | 'keep' | 'ask'

/** Why a copy is kept or left to the person. The words shown are `why`; the code is for tests and grouping. */
export type CopyCode =
  | 'ready' | 'main' | 'not-ours' | 'missing' | 'locked' | 'in-use' | 'busy-task' | 'review' | 'set-aside' | 'recent'
  | 'uncommitted' | 'operation' | 'detached' | 'no-branch' | 'other-branch' | 'submodule' | 'ignored-files' | 'hidden-edits'
  | 'lost-commits' | 'own-settings' | 'nested' | 'odd-link' | 'broken' | 'unreadable' | 'needed' | 'unclaimed' | 'two-records'

export interface WorkCopy {
  path: string
  /** The project it belongs to (the main checkout). */
  repo: string
  branch: string | null
  head: string
  verdict: CopyVerdict
  code: CopyCode
  /** In plain words. */
  why: string
  /** Has a record here, or follows the app's own way of naming. */
  ours: boolean
  /** The task's title, when its record is still there. */
  title?: string
  /** What it takes on the drive, links not followed and files shared with other folders not counted. Null: not measured yet. */
  bytes: number | null
  lastActive: number | null
}

export interface RemovedCopy {
  id: string
  at: number
  path: string
  repo: string
  branch: string
  sha: string
  bytes: number
  /** Cleaned up by itself, not by the person. */
  auto: boolean
  /** Removed right after the person merged its task. */
  merged?: boolean
  title?: string
  chatId?: string
  taskId?: string
  /** When it was brought back, and where. */
  backAt?: number
  backPath?: string
  /** The branch it is on now, when its own had moved on. */
  backBranch?: string
}

/** What the one-time notice offers. */
export interface CopiesOffer {
  /** Copies that would go by themselves, and what they take. */
  count: number
  bytes: number
  /** Copies that only look like Ensemble's: the person removes those, or nobody. */
  loose: number
  looseBytes: number
}

export interface CopiesView {
  copies: WorkCopy[]
  history: RemovedCopy[]
  freeGb: number | null
  /** Looking at the copies now. `done` of `total` have been looked at. */
  scanning: { done: number; total: number } | null
  cleaning: boolean
  scannedAt: number | null
  /** What the last clean-up could not do, and folders it had to leave under another name. */
  trouble?: string
  /** Nobody has agreed to cleaning up by itself yet, or it was turned off. */
  automatic: boolean
}

/** What discarding a task's work would delete for good. */
export interface Loss {
  /** Folder still there. */
  exists: boolean
  uncommitted: string[]
  /** Not in git, and nothing makes it again. */
  files: string[]
  /** Commits on no other branch, tag or remote. */
  commits: number
  /** Why it cannot be discarded at all now. */
  blocked?: string
  /** Changes whenever any of the above, or any file in the folder, does. */
  stamp: string
}

export interface CopiesResult {
  removed: number
  bytes: number
  /** Copies that were safe a moment ago and are not any more, or are held open. Left as they were. */
  skipped: { path: string; why: string }[]
  /** An unexpected problem that ended the run. */
  error?: string
}

export const CLEAN_DAYS = [7, 14, 30] as const
/** What is offered, and what the list in Settings goes by until something is chosen. */
export const CLEAN_DAYS_DEFAULT = 7

/** Days without use after which copies are cleaned up by themselves. Null: never, which it is until the person has agreed once. */
export function cleanDays(v: unknown): number | null {
  if (v === null || v === undefined) return null
  // Anything unexpected in the file means the longest wait.
  return (CLEAN_DAYS as readonly unknown[]).includes(v) ? (v as number) : 30
}

export function sizeWords(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return bytes > 0 ? 'under 1 MB' : '0 MB'
}

const few = (files: string[], max = 4): string => files.slice(0, max).join(', ') + (files.length > max ? ` and ${files.length - max} more` : '')

/** What Discard deletes, by name, for the person to read before confirming. */
export function lossWords(l: Loss): string {
  if (l.blocked) return `${l.blocked} It cannot be discarded now.`
  const gone = [
    l.commits ? `${l.commits === 1 ? '1 commit that is' : `${l.commits} commits that are`} on no other branch` : '',
    l.uncommitted.length ? `changes that are not committed: ${few(l.uncommitted)}` : '',
    l.files.length ? `files that are not in git: ${few(l.files)}` : '',
  ].filter(Boolean)
  return gone.length ? `This deletes for good ${gone.join('; ')}. The folder and its branch go too.` : 'Nothing in it is only there. The folder and its branch go.'
}
