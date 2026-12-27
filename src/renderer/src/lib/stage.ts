// The stage: what opens beside the chat on a window with room for both, the title bar's tabs, and where an agent that
// waits for the person is answered. Pure, so scripts/checks/stage90.ts can hold every rule.

import type { ResultState, Shown } from '@shared/preview'
import type { Thing } from '@shared/thing'
import type { Item, Repair, Task } from '@shared/types'
import { stoppedAfter } from '../../../shared/work'
import { begins } from '../components/chat/settle'
import type { View } from '@/store'

/** Views about the open chat that are shown on the stage: beside the chat, or alone where there is no room for both. */
const STAGE = new Set<View>(['live', 'team', 'flow', 'result', 'sources'])
export const onStage = (v: View): boolean => STAGE.has(v)
/** These draw who is at work themselves, so the chat's own line above the message box can rest. */
export const showsWork = (v: View | null | undefined): boolean => v === 'live' || v === 'team' || v === 'flow'

/**
 * The one agent whose own row in the chat on screen says all there is to say: nobody else is at work, has been given
 * work or was at work during this request, nothing it started still runs, and nobody waits for the person.
 */
export const alone = (f: { running: string[]; focus: string | undefined; handed: boolean; resting: boolean; asks: boolean; joined: boolean }): string | null =>
  f.running.length === 1 && f.running[0] === f.focus && !f.handed && !f.resting && !f.asks && !f.joined ? f.running[0] : null

/** The keys Ctrl+1 to 5 and what each opens, as they were before the pages of the work were three (10.0, lib/places.ts). */
export const STAGE_TABS = [
  { value: 'chat', label: 'Chat', key: '1', what: 'What you and the team said' },
  { value: 'live', label: 'Live', key: '2', what: 'Watch the work' },
  { value: 'result', label: 'Result', key: '3', what: 'What the team made' },
  { value: 'flow', label: 'Team', key: '4', what: 'Who does what, and who talks to whom' },
  { value: 'sources', label: 'Sources', key: '5', what: 'What the answer stands on' },
] as const satisfies readonly { value: View; label: string; key: string; what: string }[]

export type Tab = (typeof STAGE_TABS)[number]['value']
export const tabForKey = (key: string): Tab | undefined => STAGE_TABS.find((t) => t.key === key)?.value
/** Which page of the work is lit for a view: the team, as a map or side by side, is one of Live's. */
export const tabOf = (view: View): View => (view === 'team' || view === 'flow' ? 'live' : view)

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

/** The small line that says a result has come while the person is looking at something else. */
export function readyWords(s: Pick<Shown, 'kind'>): string {
  const what = s.kind === 'page' ? 'page' : s.kind === 'app' ? 'app' : s.kind === 'picture' ? 'picture' : s.kind === 'video' ? 'video' : 'result'
  return `The ${what} is ready`
}

export interface StageFacts {
  view: View
  /** There is room for both, and the person has not given the stage the whole window. */
  both: boolean
  /** The person closed the stage in this chat, or chose what it shows: then it stays as they left it. */
  held: 'closed' | 'picked' | null
  /** Anything is under way in this chat: an agent at work or waiting for the person, a task out, a command waited for. */
  working: boolean
  /** Work of a size that makes it worth watching: a file written, a task handed out, a screen used, a plan. */
  worth: boolean
  /** An agent uses a screen now: that is something to watch. */
  screen?: boolean
  /** The stage has already been opened once for the present request. */
  opened: boolean
  /** Something came on show since this work began. */
  result: Pick<Shown, 'at'> | undefined
  /** The work is over and made only an answer: that stands in the chat. */
  answered?: boolean
  /** What the person has already seen of it. */
  seen: number
  /** The work is over, nothing came on show, and its answer stands on pages the team opened. */
  sourced: boolean
  /** They are using the stage at this moment. */
  touching: boolean
  /** They are looking at something in particular in Live: one agent's window, an earlier moment, a page of it. */
  looking: boolean
}

/**
 * Where the stage goes by itself, or null to leave it. Two moves and no more:
 *   1. work starts, and the bench opens beside the chat, once: who does which part, and in its place the thing itself
 *      from its first version on (10.0). Where an agent uses a screen it is Live instead, which shows that screen;
 *   2. the work has ended, and what came of it is there: the thing that was made or what changed, or the pages the
 *      answer stands on. Where there is only an answer, the chat has the whole room again.
 * While the work goes on the view never changes by itself. A view the person picked is never taken from them.
 */
export function nextStage(f: StageFacts): View | null {
  if (!f.both || f.touching || f.held) return null
  if (f.working) return !f.opened && f.worth && (f.view === 'chat' || f.view === 'sources') ? (f.screen ? 'live' : 'result') : null
  if (f.looking) return null
  const fresh = !!f.result && f.result.at > f.seen
  if (fresh && (f.view === 'chat' || f.view === 'live' || f.view === 'sources')) return 'result'
  if (fresh) return null
  // The bench without a thing on it, or Live with nothing more to watch.
  const idle = f.view === 'live' || (f.view === 'result' && f.opened)
  if (idle && f.sourced) return 'sources'
  if (idle && f.answered) return 'chat'
  return null
}

/**
 * Whether to say "The page is ready: Show": there is a result nobody has seen, and no chat is on screen, whose own card
 * would show it. With the chat there, the dot on the Result tab is enough.
 */
export const offersResult = (view: View, result: Shown | undefined, seen: number, chatShown: boolean): boolean => !chatShown && !!result && result.at > seen && view !== 'result'

/** As long as the app may take to say what was just made: it opens a page and looks at it before it calls it ready. */
export const PATIENCE = 6_000

/** Something came out a moment ago, and the app has not said yet what it is. `newest`: when it came, 0 for nothing. */
export const unnamed = (newest: number, thing: Pick<Thing, 'at'> | null | undefined, now: number): boolean => newest > 0 && now - newest < PATIENCE && (!thing || thing.at < newest - 2_000)

/** The work since `from` is over, but not yet told: what it made has no name, or is still being looked at. */
export const untold = (thing: Pick<Thing, 'at' | 'state'> | null | undefined, from: number): boolean => !thing || thing.state === 'growing' || thing.at < from - 2_000

// ───────────── how a piece of work ended ─────────────

/** Work that was stopped is never called done. */
export type Ending = 'done' | 'stopped' | 'failed'
/** How it ended, in words that stand on their own. How long it took is no headline: it is said beside it, or in a tooltip. */
export const ENDINGS: Record<Ending, string> = { done: 'Done', stopped: 'Stopped before it was finished', failed: 'Ended with an error' }

/** What the app tried to repair at the end of this work and could not: then it did not end well, whatever was made. */
export const stillOpen = (repair: Repair | undefined, run: { to: number }): Repair | undefined => (repair && repair.state !== 'met' && repair.state !== 'active' && repair.how !== 'before' && (repair.at || 0) >= run.to - 2_000 ? repair : undefined)

/** The headline of work that has ended: the thing it made where there is one ("Your pricing page is ready"), else how it ended. */
export const endedWords = (ending: Ending, run: { from: number; to: number }, thing?: Pick<Thing, 'headline' | 'at' | 'state' | 'kind'> | null, open?: Repair): string =>
  open ? open.title || 'Something still fails' : ending !== 'failed' && thing && thing.state !== 'growing' && thing.kind !== 'answer' && thing.at >= run.from && thing.at <= run.to + 5000 ? thing.headline : ENDINGS[ending]

/**
 * How the lead's last reply in the work between `from` and `to` ended, and what it took. Counted as the card under that
 * reply counts it (chat/EndRow.tsx), so both say the same word and the same time: from the message that asked for it
 * (or the end of the work before it), and on past it when a task was stopped after the lead's last word.
 */
export function replyOf(leadRows: readonly Item[], tasks: Task[], from: number, to: number): { ending: Ending; took: number } {
  let asked: Item | null = null
  let idle = true
  let before = 0
  let since = 0
  let start = 0
  let turn: Extract<Item, { kind: 'turn' }> | undefined
  for (const it of leadRows) {
    if (it.ts > to + 1500) break
    if (begins(it, asked, idle)) {
      asked = it
      since = before
      idle = false
    } else if (it.kind === 'turn') {
      idle = true
      before = it.ts
      if (it.ts >= from) {
        turn = it
        start = asked ? Math.max(asked.ts, since) : 0
      }
    } else if (it.kind !== 'peer' && it.kind !== 'notice') idle = false
  }
  // Stopped before the lead had said a word.
  if (!turn) return { ending: tasks.some((t) => (t.status === 'cancelled' || t.status === 'interrupted') && t.createdAt >= from && t.createdAt <= to) ? 'stopped' : 'done', took: to - from }
  const last = turn
  const next = leadRows.find((i) => i.kind === 'user' && i.ts > last.ts)?.ts
  const cut = stoppedAfter(last, tasks, next)
  const took = (start ? Math.max(last.durationMs, last.ts - start) : last.durationMs) + (cut ? cut - last.ts : 0)
  return { ending: cut || last.status === 'interrupted' ? 'stopped' : last.status === 'error' ? 'failed' : 'done', took }
}

/** Whose reply says how it ended: the lead's, or, when the person wrote to someone else and the lead took no part, the last one's who answered. */
export function replyRows(rows: Readonly<Record<string, Item[]>>, leadId: string | undefined, from: number, to: number): readonly Item[] {
  const inside = (i: Item): boolean => i.ts >= from && i.ts <= to + 1500
  const lead = (leadId && rows[leadId]) || []
  if (lead.some(inside)) return lead
  let best: readonly Item[] = lead
  let at = 0
  for (const list of Object.values(rows)) {
    const end = list.findLast((i) => i.kind === 'turn' && inside(i))
    if (end && end.ts > at) [best, at] = [list, end.ts]
  }
  return best
}

// ───────────── no disk paths in words ─────────────

/** A path from the chat's folder on, and only the name of one that lies elsewhere: a sentence never prints where things are on disk. */
export function plainPaths(text: string, cwd?: string): string {
  let out = text
  const root = cwd?.replace(/[\\/]+$/, '')
  if (root) {
    const any = root.split(/[\\/]/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')
    out = out.replace(new RegExp(`${any}[\\\\/]+`, 'gi'), '').replace(new RegExp(any, 'gi'), 'the project folder')
  }
  return out.replace(/(?:\b[A-Za-z]:[\\/]|(?<![\w.])\/(?:Users|home|tmp|var|private)\/)[^\s"'()<>|,;]*/g, (p) => p.split(/[\\/]+/).filter(Boolean).pop() || '')
}

// ───────────── an agent that waits for the person ─────────────

export type AskKind = 'permission' | 'question' | 'signin'
const ASKS: Record<AskKind, string> = { permission: 'waits for your OK', question: 'has a question', signin: 'needs you to sign in' }
/** "Main waits for your OK". */
export const askWords = (name: string, kind: AskKind): string => `${name} ${ASKS[kind]}`

/**
 * Where the buttons that answer it are. They are on screen exactly once:
 *   'transcript'  the card in the conversation that asked, which is the one on screen;
 *   'chat'        the card in the line above the message box, because the chat on screen is another agent's;
 *   'live'        the asking agent's window in Live, because no chat is on screen;
 *   'line'        the status line itself, because neither is on screen.
 */
export type AskPlace = 'transcript' | 'chat' | 'live' | 'line'

export function askPlace(f: {
  /** A conversation of this chat is on screen. */
  chatShown: boolean
  /** It is the one that asks (or all of them are side by side). */
  askerShown: boolean
  /** Live shows the agents' windows now, not a summary, a screen or an earlier moment. */
  liveShown: boolean
}): AskPlace {
  if (f.chatShown) return f.askerShown ? 'transcript' : 'chat'
  return f.liveShown ? 'live' : 'line'
}
