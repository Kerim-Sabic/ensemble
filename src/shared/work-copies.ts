/** Old work copies (git worktrees the app made for tasks): what the window is told about them. */

import type { Chat, Task } from './types'

/** One part of a job's joined result (src/main/engine/join.ts): it goes in by itself, and the person takes the whole. */
export const joinsItself = (t: Task | undefined): boolean => /^ensemble\/(?:j[0-9a-f]+|folder)$/.test(t?.worktree?.base || '')

const finished = (t: Task): boolean => t.status === 'done' && t.worktree?.state === 'active'

/** A task that waits for the person: finished in its own copy, not merged or thrown away yet. */
export const awaitsReview = (t: Task | undefined): boolean => !!t && finished(t) && !joinsItself(t)

/** What a chat's tasks leave for the person to review, or nothing. */
export function reviewsIn(tasks: Task[]): Chat['toReview'] {
  // In a folder without git each part goes in as soon as it fits: there is nothing to take.
  const parts = tasks.filter((t) => joinsItself(t) && !t.worktree?.plain)
  // Parts that join are one thing to take, once nobody is at work on any of them.
  const whole = parts.some((t) => t.status === 'running' || t.status === 'queued') ? [] : parts.filter(finished)
  const waiting = [...tasks.filter(awaitsReview), ...whole]
  return waiting.length ? { n: waiting.length - Math.max(0, whole.length - 1), at: Math.max(...waiting.map((t) => t.finishedAt || t.createdAt)) } : undefined
}

/** Work nobody looked at for a week is left alone by the person: it stays in its chat, and is no longer called for elsewhere. */
const CALLED_FOR = 7 * 24 * 3600_000

/** How many finished changes a chat still calls the person for. */
export const reviewsDue = (chat: Pick<Chat, 'toReview'>, now = Date.now()): number => (chat.toReview && now - chat.toReview.at < CALLED_FOR ? chat.toReview.n : 0)

/** "3 changes to review". */
export const reviewWords = (n: number): string => `${n} ${n === 1 ? 'change' : 'changes'} to review`

export type CopyVerdict = 'safe' | 'keep' | 'ask'

/** Why a copy is kept or left to the person. The words shown are `why`; the code is for tests and grouping. */
export type CopyCode =
  | 'ready' | 'main' | 'not-ours' | 'missing' | 'locked' | 'in-use' | 'busy-task' | 'review' | 'set-aside' | 'recent'
  | 'uncommitted' | 'operation' | 'detached' | 'no-branch' | 'other-branch' | 'submodule' | 'other-copy' | 'hidden-edits'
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
  /** The part of it that is not in git: set aside for 30 days when the copy goes. Null: not known yet. */
  later: number | null
  lastActive: number | null
}

/** What a removed copy held that git does not have, untouched in a folder of its own on the same drive. */
export interface HeldFiles {
  /** The folder it is all in, as it was in the copy. */
  dir: string
  bytes: number
  files: number
  /** The largest pieces, files with names of their own before what is installed or built, and how many more there are. */
  items: { name: string; bytes: number }[]
  more: number
  /** Changes when anything in it does. */
  mark?: string
  /** Deleted for good, and by whom. */
  goneAt?: number
  goneBy?: 'time' | 'person'
}

export interface RemovedCopy {
  id: string
  at: number
  path: string
  repo: string
  branch: string
  sha: string
  /** Freed at once: files git has. */
  bytes: number
  /** Names this removal: its place among the files set aside, and git's mark on its commit. */
  key?: string
  held?: HeldFiles
  /** Time that has surely passed since, in milliseconds. Never ahead of the real time, whatever the clock says. */
  aged?: number
  /** The longest stretch in `aged` that rests on the clock alone. */
  trusted?: number
  /** It could not be brought back when that was last looked at: its project or its drive was away. */
  apart?: boolean
  /** When what was set aside is deleted, at the earliest. Worked out for the window. */
  due?: number
  /** The 30 days are over: what was set aside, and git's mark on a discarded commit, are gone. */
  endedAt?: number
  /** The person discarded the work: its branch went too. */
  discarded?: boolean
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
  /** The part of `bytes` that is not in git, and goes 30 days later. */
  later: number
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

/** What is only in a task's copy, to show before it is discarded. */
export interface Loss {
  /** A copy of a folder without git: it is deleted, not put aside. */
  forGood?: true
  /** Folder still there. */
  exists: boolean
  uncommitted: string[]
  /** Not in git: the topmost folders and files, the largest first. */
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
  /** Freed now. */
  bytes: number
  /** Set aside for 30 days. */
  later: number
  /** Copies that were safe a moment ago and are not any more, or are held open. Left as they were. */
  skipped: { path: string; why: string }[]
  /** An unexpected problem that ended the run. */
  error?: string
}

/** What "Delete now" did. */
export interface DropResult {
  deleted: number
  bytes: number
  /** Still there, and why. */
  left: { path: string; why: string }[]
}

export const CLEAN_DAYS = [7, 14, 30] as const
/** What is offered, and what the list in Settings goes by until something is chosen. */
export const CLEAN_DAYS_DEFAULT = 7

/** How long files that are not in git stay after their copy went. */
export const HELD_DAYS = 30

/** Days without use after which copies are cleaned up by themselves. Null: never, which it is until the person has agreed once, and for anything in the file that is not one of the three choices. */
export function cleanDays(v: unknown): number | null {
  return (CLEAN_DAYS as readonly unknown[]).includes(v) ? (v as number) : null
}

export function sizeWords(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return bytes > 0 ? 'under 1 MB' : '0 MB'
}

const few = (files: string[], max = 4): string => files.slice(0, max).join(', ') + (files.length > max ? ` and ${files.length - max} more` : '')

/** 21 Jan, or 21 Jan 2028 when it is not this year's. */
export function dayWords(at: number, now = Date.now()): string {
  const d = new Date(at)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}

/** What a piece usually is, for the display of sizes only. Nothing is ever decided by it. */
export function kindOf(name: string): string {
  const last = name.split('/').pop() || name
  return last === 'node_modules' ? 'installed packages' : /^(?:out|dist|build|\.next|\.nuxt|\.svelte-kit|\.turbo|\.vite|\.parcel-cache|\.cache|__pycache__)$/.test(last) ? 'build output' : ''
}

/**
 * What was set aside, in two parts: files by their own names, which a person may want to look at, and what usually is
 * installed or built, in one word each with the names of its folders.
 */
export function heldParts(h: HeldFiles, max = 4): { own: string; rest: string } {
  const own = h.items.filter((x) => !kindOf(x.name)).map((x) => (x.bytes >= 1024 ** 2 ? `${x.name} (${sizeWords(x.bytes)})` : x.name))
  const rest = ['installed packages', 'build output'].flatMap((kind) => {
    const of = h.items.filter((x) => kindOf(x.name) === kind)
    return of.length ? [`${kind} (${few(of.map((x) => x.name), 2)}, ${sizeWords(of.reduce((n, x) => n + x.bytes, 0))})`] : []
  }).join(' and ')
  const more = h.more + Math.max(0, own.length - max)
  if (!own.length) return { own: '', rest: rest ? rest + (more ? ` and ${more} more` : '') : 'a folder with a hidden note or mark on it' }
  return { own: own.slice(0, max).join(', ') + (more ? ` and ${more} more` : ''), rest }
}

export function heldWords(h: HeldFiles, max?: number): string {
  const { own, rest } = heldParts(h, max)
  return own && rest ? `${own}, plus ${rest}` : own || rest
}

/** What a copy is called for a person: its task, or what its branch was named after. Its folder's name only when nothing else is known. */
export function copyName(c: { title?: string; branch: string | null; path: string }): string {
  if (c.title) return c.title
  const said = /^task\/t\d+-(.+)$/.exec(c.branch || '')?.[1].replace(/-+/g, ' ')
  return said ? said[0].toUpperCase() + said.slice(1) : c.path.split(/[\\/]/).filter(Boolean).pop() || c.path
}

/** Where the rest of a copy is, right after it went. Nothing when there was no rest. */
export function asideWords(h: HeldFiles | undefined, due: number | undefined): string | undefined {
  return h ? `What was only there is kept until at least ${dayWords(due ?? Date.now() + HELD_DAYS * 86_400_000)} in Settings, Work copies, then deleted.` : undefined
}

/** What Discard does, and what of it is only there, for the person to read before confirming. */
export function lossWords(l: Loss): string {
  if (l.blocked) return `${l.blocked} It cannot be discarded now.`
  if (l.forGood) return `This task’s own copy is deleted and cannot be brought back. ${l.uncommitted.length ? `Only here: ${few(l.uncommitted)}. ` : ''}Your folder stays as it is.`
  const only = [
    l.commits ? `${l.commits === 1 ? '1 saved step that is' : `${l.commits} saved steps that are`} nowhere else` : '',
    l.uncommitted.length ? `changes not saved as a step: ${few(l.uncommitted)}` : '',
    // Files with names of their own first: what is installed or built must not hide them.
    l.files.length ? `files left out of the saved steps: ${few([...l.files].sort((a, b) => Number(!!kindOf(a.replace(/ \(\d+ files\)$/, ''))) - Number(!!kindOf(b.replace(/ \(\d+ files\)$/, '')))))}` : '',
  ].filter(Boolean)
  return `${l.exists ? 'This task’s own copy goes, with its saved steps.' : 'Its saved steps go; the copy itself is not there.'} ${only.length ? `Only here: ${only.join('; ')}. All of it is kept for ${HELD_DAYS} days in Settings, Work copies, then deleted.` : `It can be brought back for ${HELD_DAYS} days in Settings, Work copies. After that it is gone.`}`
}

/** What Merge does to the folder, for the person to read before it. */
export const MERGE_WORDS = `Adding it also removes this task’s own copy. Anything only in that copy is kept for ${HELD_DAYS} days, then deleted.`
