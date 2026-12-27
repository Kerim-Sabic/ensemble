// Everything that is running for a chat, in one list for the window: commands the app runs (10.0), commands and helpers
// inside an agent's own program, during a reply and after it. src/main/running.ts collects it.
import type { JobReply } from './job'

/** What runs shorter than this is not worth a line. */
export const SHOWN_AFTER_MS = 10_000

export interface Running {
  /** `run:`, `step:` or `own:` and its id there. */
  id: string
  chatId: string
  /** The agent it belongs to; '' for a command of the app's own (a check before a join). */
  by: string
  kind: 'command' | 'helper'
  /** In plain words where the agent said some, else the command. */
  what: string
  /** The command itself, when `what` is not it. */
  command?: string
  /** Since when it runs, or waits for its turn. */
  since: number
  /** What it usually takes here (ms), when that is known. */
  usual?: { mid: number; hi: number; atLeast?: boolean }
  state: 'running' | 'queued'
  /** Why it has not begun. */
  why?: string
  /** Its agent does nothing else until it ends. */
  waited: boolean
  /** The agent can be told to go on without waiting. */
  canPass: boolean
  canStop: boolean
}

export type RunningEvent = { type: 'running'; chatId: string; list: Running[] }

/** The window's calls (EnsembleApi). */
export interface RunningApi {
  runningOf(chatId: string): Promise<Running[]>
  /** "Go on without waiting": it runs on, its agent goes on at once and hears when it ends. */
  runningPass(chatId: string, id: string): Promise<JobReply>
  runningStop(chatId: string, id: string): Promise<JobReply>
}
export const RUNNING_METHODS = ['runningOf', 'runningPass', 'runningStop'] as const satisfies readonly (keyof RunningApi)[]

/** What an agent is told when the person wants it to go on. */
export const goOnWords = (what: string, told = true): string =>
  `The person wants you to go on without waiting for this: ${what}. It runs on by itself.${told ? ' You hear when it ends.' : ''} Do now whatever does not need its result. If everything left needs it, say what you have so far and end your reply.`
