// "Safe to leave: nothing needs you", said under a job that takes a while (10.0). It is a promise, so it stands on facts
// the window holds and is left out whenever one of them speaks against it. Pure, so scripts/checks/calm10.ts can check it.
import type { PermissionLevel } from '@shared/types'

export interface LeaveFacts {
  /** Somebody of this chat is at work, and does not only wait for an answer. */
  working: boolean
  /** How long this work has been going on, and about how long it still takes, where that is known. In milliseconds. */
  elapsed: number
  left?: number
  /** An OK, a question or a sign-in is open in this chat, whoever asks. */
  asks: boolean
  /** The chat stands on the list of what needs the person, for whatever reason. */
  needs: boolean
  /** Somebody who has work here is signed out or out of its allowance. */
  stuck: boolean
  /** How often this chat asks before a step. */
  level: PermissionLevel
  /** The person is told when something comes up while they are away. */
  told: boolean
}

/** Shorter work is not worth leaving for. */
export const LONG_RUN = 75_000
export const LONG_LEFT = 120_000

export function safeToLeave(f: LeaveFacts): boolean {
  if (!f.working || f.asks || f.needs || f.stuck) return false
  if (f.elapsed < LONG_RUN && !(f.left !== undefined && f.left >= LONG_LEFT)) return false
  // Where every step or every risky one is asked about, one may still come: then it is only safe when they are told.
  if (f.level === 'ask' || f.level === 'edits') return false
  return f.level === 'full' || f.told
}
