// What the card at the end of a piece of work offers, and what its number of files is made of. No drawing here.

import type { Doubt } from '@shared/trace'
import { FRESH_TITLE } from '@shared/repair'

export interface FinishState {
  /** Finished changes that wait for a look. */
  waiting: number
  /** All of them are from before this piece of work: the way to them stays, but it is not what comes next. */
  earlier?: boolean
  /** Someone is there who could check it. */
  canCheck: boolean
  /** The record of the work was read, or there is none. */
  known: boolean
  /** Somebody other than its author looked at it already. */
  reviewed: boolean
}

/**
 * What the card offers, the first step first. A check by someone else stands on the card only while nobody has made
 * one; after that it moves to the details, for whoever wants another. Until the record is read, nothing is said.
 */
export function offersOf(s: FinishState): { first: 'review' | 'check' | null; check: 'card' | 'details' | null } {
  const check = !s.canCheck || !s.known ? null : s.reviewed ? 'details' : 'card'
  return { first: s.waiting > 0 && !s.earlier ? 'review' : check === 'card' ? 'check' : null, check }
}

export const reviewLabel = (n: number): string => (n === 1 ? 'Review the change' : `Review ${n} changes`)

/** "Done" sounds as if it were in the project already. It is not, and the card says so. */
export const apartWords = (n: number): string => (n === 1 ? '1 change is kept apart until you have looked at it.' : `${n} changes are kept apart until you have looked at them.`)

export const earlierWords = (n: number): string => `${n} earlier ${n === 1 ? 'change' : 'changes'} still to review`

/** Said when "Review 3 changes" is pointed at. */
export const COPIES = 'Made in copies of your project. They go into your project once you have looked at them and added them.'

const flat = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '')
const low = (p: string): string => flat(p).toLowerCase()
const under = (p: string, dir: string): string | null => (dir && low(p).startsWith(`${low(dir)}/`) ? low(p).slice(low(dir).length + 1) : null)

export interface FilesPlace { total: number; project: number; waiting: number }

/**
 * Where the changed files are: in the project already, which is what an undo takes back, or in the copies that wait for
 * the person. Null when that cannot be said of every one of them, or when none waits: the plain number stands then.
 * `copies`: the waiting pieces of work, each with its folder and who made it.
 */
export function placeFiles(changed: { path: string; by: string[] }[], undo: { files: number; names: string[] } | undefined, copies: { path: string; by: string }[], cwd: string): FilesPlace | null {
  if (!undo || !copies.length || undo.names.length < undo.files) return null
  const mine = new Set(undo.names.map(low))
  const waits = new Set<string>()
  for (const f of changed) {
    const copy = copies.find((c) => under(f.path, c.path) !== null)
    if (copy) {
      waits.add(low(f.path))
      continue
    }
    const rel = /^([a-z]:|[\\/])/i.test(f.path) ? under(f.path, cwd) : low(f.path)
    if (rel === null) return null
    if (mine.has(rel)) continue
    // Not in the project after all: it is in the copy of whoever made it, or it was changed back.
    if (f.by.some((n) => copies.some((c) => c.by === n))) waits.add(rel)
  }
  return waits.size ? { total: undo.files + waits.size, project: undo.files, waiting: waits.size } : null
}

/** "4 in your project, 2 waiting for your review". */
export const placeWords = (p: FilesPlace): string => [p.project ? `${p.project} in your project` : '', `${p.waiting} waiting for your review`].filter(Boolean).join(', ')

// ───────────── the app's own repair ─────────────

/** Nothing is unfinished but the fresh look at what the repair says itself. */
const onlyFresh = (text: string): boolean => text.startsWith(`“${FRESH_TITLE}”`) && !/ and |”, “/.test(text)

/** How the app's own repair ended. */
export interface Mended { title: string; text?: string; met: boolean; move?: { label: string; run(): void } }

/** What failed is said by the repair, in full: not a second time as a doubt. */
export const besideRepair = (doubts: Doubt[], repair?: Mended): Doubt[] => (repair && !repair.met ? doubts.filter((d) => d.kind !== 'failed' && d.kind !== 'untested' && !(d.kind === 'unfinished' && onlyFresh(d.text))) : doubts)
