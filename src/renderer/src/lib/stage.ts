// The stage: what opens beside the chat on a window with room for both. Pure, so scripts/checks/stage90.ts can hold it.

import type { ResultState, Shown } from '@shared/preview'
import type { View } from '@/store'

/** Views about the open chat that are shown on the stage: beside the chat, or alone where there is no room for both. */
const STAGE = new Set<View>(['live', 'team', 'flow', 'result', 'sources', 'side'])
export const onStage = (v: View): boolean => STAGE.has(v)
/** These draw who is at work themselves, so the chat's own strip above the message box can rest. */
export const showsWork = (v: View | null | undefined): boolean => v === 'live' || v === 'team' || v === 'flow'

export const GAP = 6
const CHAT_MIN = 372
const STAGE_MIN = 470
/** Under this much room there is one at a time. */
export const ROOM_FOR_BOTH = 900

/** How wide the chat is beside the stage, or null where there is no room for both. `picked` is what the person dragged it to. */
export function chatWidth(area: number, picked: number | null): number | null {
  if (area < ROOM_FOR_BOTH) return null
  const usual = Math.min(620, Math.max(408, area * 0.385))
  return Math.round(Math.max(CHAT_MIN, Math.min(area - GAP - STAGE_MIN, picked ?? usual)))
}

/** What is worth opening by itself: a thing to look at, not every file that was touched. */
export function worthShowing(r: ResultState | undefined, since = 0): Shown | undefined {
  return r?.shown.find((s) => s.at >= since && (s.from === 'shown' || s.kind === 'app' || s.kind === 'page' || s.kind === 'picture' || s.kind === 'video'))
}

export interface StageFacts {
  view: View
  /** There is room for both, and the person has not given the stage the whole window. */
  both: boolean
  /** The person closed the stage in this chat, or chose what it shows: then it stays as they left it. */
  held: 'closed' | 'picked' | null
  /** Work the size of which makes it worth watching: a file written, a task handed out, a screen used, a plan. */
  working: boolean
  /** Something came on show since this work began. */
  result: Shown | undefined
  /** What the person has already seen of it. */
  seen: number
  /** The work is over, nothing came on show, and its answer stands on pages the team opened. */
  sourced: boolean
  /** They are using the stage at this moment. */
  touching: boolean
}

/**
 * Where the stage goes by itself, or null to leave it. It opens when there is work to watch, and turns to the result
 * when there is one: what was made, or the pages an answer stands on.
 */
export function nextStage(f: StageFacts): View | null {
  if (!f.both || f.touching || f.held) return null
  const fresh = !!f.result && f.result.at > f.seen
  // The sources stand there by themselves only once work is over, so new work takes their place.
  if (fresh && (f.view === 'chat' || f.view === 'live' || f.view === 'sources')) return 'result'
  if ((f.view === 'chat' || f.view === 'sources') && f.working) return 'live'
  if (f.view === 'live' && f.sourced) return 'sources'
  return null
}
