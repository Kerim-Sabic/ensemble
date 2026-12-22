/** Old work copies (git worktrees the app made for tasks): what the window is told about them. */

export type CopyVerdict = 'safe' | 'keep' | 'ask'

/** Why a copy is kept or left to the person. The words shown are `why`; the code is for tests and grouping. */
export type CopyCode =
  | 'ready' | 'main' | 'not-ours' | 'missing' | 'locked' | 'in-use' | 'busy-task' | 'review' | 'set-aside' | 'recent'
  | 'uncommitted' | 'operation' | 'detached' | 'no-branch' | 'other-branch' | 'submodule' | 'ignored-files' | 'hidden-edits'
  | 'lost-commits' | 'own-settings' | 'nested' | 'odd-link' | 'broken' | 'unreadable'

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
  /** Made by Ensemble for a task. */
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
  /** Cleaned up by itself, not by the button. */
  auto: boolean
  title?: string
  chatId?: string
  taskId?: string
  /** When it was brought back, and where. */
  backAt?: number
  backPath?: string
}

export interface CopiesView {
  copies: WorkCopy[]
  history: RemovedCopy[]
  freeGb: number | null
  /** Looking at the copies now. `done` of `total` have been looked at. */
  scanning: { done: number; total: number } | null
  cleaning: boolean
  scannedAt: number | null
  /** What the last clean-up could not do. */
  trouble?: string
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
export const CLEAN_DAYS_DEFAULT = 7

/** How long after its last use a copy is cleaned up, or null when it never is. Anything unexpected in the file means the longest wait. */
export function cleanDays(v: unknown): number | null {
  if (v === null) return null
  if (v === undefined) return CLEAN_DAYS_DEFAULT
  return (CLEAN_DAYS as readonly unknown[]).includes(v) ? (v as number) : 30
}

export function sizeWords(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return bytes > 0 ? 'under 1 MB' : '0 MB'
}
