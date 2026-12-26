/** What fills the drives, for the window: a handful of piles in plain words, never a tree of folders. */

import type { Level } from './storage'

/** Who may decide. `ours`: Ensemble itself. `again`: a program can make it again. `yours`: only the person. `rest`: nothing to win here. */
export type PileClass = 'ours' | 'again' | 'yours' | 'rest'

export interface Piece {
  /** What the window hands back to say which one it means. */
  id: string
  name: string
  bytes: number
  at: string
  /** Last change, in milliseconds. */
  changed?: number
  /** One of several with the same content, and where another one is. */
  twin?: string
  /** Offered for the recycle bin or another drive. */
  offer?: boolean
}

export interface Pile {
  id: string
  cls: PileClass
  title: string
  bytes: number
  /** What it costs to get it back, or why it is only shown. */
  cost: string
  pieces: Piece[]
  /** How many more there are than `pieces`. */
  more?: number
  /** The program's own clean command can do it. `always`: allowed for good. */
  clean?: { command: string; removes: string; doc: string; always: boolean; waits?: boolean }
}

export interface DriveView { at: string; name: string; free: number; size: number; level: Level; /** Bytes an hour, when it fills. */ perHour: number }
export interface DidView { at: number; bytes: number; words: string }

/** Who writes most this moment. */
export interface Writer { name: string; perMinute: number; folder?: string }

export interface DiskView {
  drives: DriveView[]
  piles: Pile[]
  did: DidView[]
  /** Drives that things can be moved to. */
  others: { name: string; at: string; free: number }[]
  /** When the last whole look ended; null: never. */
  lookedAt: number | null
  looking: boolean
  /** Folders seen so far while it looks. */
  seen: number
  writer: Writer | null
}

/** The one line outside Settings, while a drive is short. */
export interface StorageLine { name: string; free: number; level: Level; win: number }

/** What can be won with one press each. */
export const winnable = (v: Pick<DiskView, 'piles'>): number => v.piles.filter((p) => p.clean && !p.clean.waits).reduce((n, p) => n + p.bytes, 0)

const MINUTE = 60_000
/** Kept short on purpose: a person reads it in a glance. */
export function minutesWords(ms: number): string {
  const m = Math.max(1, Math.round(ms / MINUTE))
  return m === 1 ? 'about a minute' : m < 60 ? `about ${m} minutes` : `about ${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? 'hour' : 'hours'}`
}
