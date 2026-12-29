// What a person coming back to a chat needs to know first, worked out from the chat's real tasks and
// its agents' real states, never estimated: what needs them, what is under way, and what finished
// (and how much of it finished while they were away). Pure, so scripts/checks/activity57.ts holds it.

import type { AgentPhase, Task } from '@shared/types'
import { awaitsReview } from '@shared/work-copies'

export { awaitsReview }

/** A request for the person, or a record they can look back at. */
export interface WorkEntry {
  kind: 'approval' | 'failed' | 'interrupted' | 'stopped' | 'review'
  /** The agent it is about (approvals and stopped agents), or the task's owner. */
  accountId: string
  task?: Task
  /** What the agent is asking or doing, as the agent said it (approvals). */
  activity?: string
  /** When it happened, for the order within a kind; 0 when unknown. */
  at: number
}

export interface AgentNow {
  accountId: string
  phase?: AgentPhase
  activity?: string
  /** Only set when the corresponding request still has a pending card. */
  pendingItemId?: string
}

export interface Work {
  /** Live requests first, then project changes awaiting a decision. */
  needs: WorkEntry[]
  /** Unsuccessful attempts stay accessible without asking for a response. */
  stopped: WorkEntry[]
  /** Running first (longest under way first), then queued in the order they were handed out. */
  active: Task[]
  /** Done and cancelled, newest first. */
  finished: Task[]
  done: number
  cancelled: number
  /** Done while the person was away (see `away` in workOf). */
  fresh: Set<string>
  total: number
}

/**
 * `away`: from the last time this chat's panel was looked at to when it was opened now; null the first
 * time. Only what finished in that window is "while you were away": not what finishes as you watch.
 */
export function workOf(tasks: Task[], agents: AgentNow[], away: { from: number; to: number } | null): Work {
  const needs: WorkEntry[] = []
  const stopped: WorkEntry[] = []
  const failedOwners = new Set<string>()
  for (const t of tasks) {
    if (t.status === 'failed' || t.status === 'interrupted') {
      stopped.push({ kind: t.status, accountId: t.to, task: t, at: t.finishedAt || t.startedAt || t.createdAt })
      failedOwners.add(t.to)
    } else if (awaitsReview(t)) needs.push({ kind: 'review', accountId: t.to, task: t, at: t.finishedAt || t.createdAt })
  }
  for (const a of agents) {
    if (a.phase === 'waiting' && a.pendingItemId) needs.push({ kind: 'approval', accountId: a.accountId, activity: a.activity, at: 0 })
    // An agent stopped with a problem is said once: through its failed task when it has one.
    else if (a.phase === 'error' && !failedOwners.has(a.accountId)) stopped.push({ kind: 'stopped', accountId: a.accountId, at: 0 })
  }
  needs.sort((x, y) => Number(x.kind === 'review') - Number(y.kind === 'review') || y.at - x.at)
  stopped.sort((x, y) => y.at - x.at)

  const running = tasks.filter((t) => t.status === 'running').sort((a, b) => (a.startedAt || a.createdAt) - (b.startedAt || b.createdAt))
  const queued = tasks.filter((t) => t.status === 'queued').sort((a, b) => a.createdAt - b.createdAt)
  const finished = tasks.filter((t) => t.status === 'done' || t.status === 'cancelled').sort((a, b) => (b.finishedAt || b.createdAt) - (a.finishedAt || a.createdAt))
  const fresh = new Set(away === null ? [] : finished.filter((t) => t.status === 'done' && (t.finishedAt || 0) > away.from && (t.finishedAt || 0) <= away.to).map((t) => t.id))
  return {
    needs,
    stopped,
    active: [...running, ...queued],
    finished,
    done: finished.filter((t) => t.status === 'done').length,
    cancelled: finished.filter((t) => t.status === 'cancelled').length,
    fresh,
    total: tasks.length,
  }
}

/** The section's one line of counts, only the parts that are there: "2 need you · 3 under way · 9 done". */
export function workLine(w: Work): string {
  if (!w.needs.length && !w.active.length && w.total && w.done !== w.total) return `${w.total} task${w.total === 1 ? '' : 's'}`
  return [w.needs.length ? `${w.needs.length} need${w.needs.length === 1 ? 's' : ''} you` : '', w.active.length ? `${w.active.length} under way` : '', w.done ? `${w.done} done` : ''].filter(Boolean).join(' · ')
}

/** What a request or stopped attempt says on its second line. */
export function entryLine(n: WorkEntry, name: string): string {
  switch (n.kind) {
    case 'approval':
      return n.activity?.trim() || `${name} is waiting for your OK`
    case 'failed':
      return n.task?.stopped === 'limit' ? `${name} reached its limit` : `${name} could not finish it`
    case 'interrupted':
      return 'Interrupted when the app closed'
    case 'stopped':
      return `${name} stopped with a problem`
    case 'review':
      return 'Review the changes before adding them to your project'
  }
}

/** Show short lists at rest. Long histories stay compact even when there is no current work. */
export const WORK_PREVIEW = 6
export const finishedOpen = (w: Work): boolean => w.needs.length === 0 && w.active.length === 0 && w.finished.length <= WORK_PREVIEW

/** Where "last looked at" is kept, per chat, in this window only. */
export const seenKey = (chatId: string): string => `ensemble.activity.seen.${chatId}`
