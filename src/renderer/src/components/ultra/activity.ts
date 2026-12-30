import type { Item, Task } from '@shared/types'

// A steering message belongs to the work in flight. Typing the next message
// into the queue must not hide the work ahead of it.
export function requestStart(items: Item[] | undefined): number | undefined {
  return items?.findLast(i => i.kind === 'user' && !i.steered && !i.withdrawn && !i.queued)?.ts
}

export const ongoing = (t: Task): boolean => t.status === 'running' || t.status === 'queued'
const priority = { failed: 0, interrupted: 0, running: 1, queued: 2, done: 3, cancelled: 4 }

export function activityFor(tasks: Task[], since: number | undefined) {
  const visible = tasks.filter(t => ongoing(t) || (since !== undefined && (t.finishedAt ?? t.createdAt) >= since))
  visible.sort((a,b) => priority[a.status] - priority[b.status] || a.createdAt - b.createdAt)
  const done = visible.filter(t => t.status === 'done').length
  const stopped = visible.filter(t => t.status === 'cancelled').length
  const issues = visible.filter(t => t.status === 'failed' || t.status === 'interrupted').length
  const waiting = visible.filter(t => t.status === 'queued' || (t.status === 'running' && t.holding)).length
  const count = visible.length
  const summary = [
    count > 0 && `${done} of ${count} done`,
    issues > 0 && `${issues} need${issues === 1 ? 's' : ''} attention`,
    waiting > 0 && `${waiting} waiting`,
    stopped > 0 && `${stopped} cancelled`,
  ].filter(Boolean).join(' · ')
  const running = visible.filter(t => t.status === 'running' && !t.holding)
  // A stopped task must never count as complete. Keep failures visible even
  // after the last worker goes idle.
  const headline = issues ? visible[0].title
    : running.length ? running[0].title
    : waiting ? taskLabel(visible.find(ongoing)!)
    : stopped ? 'Work stopped'
    : count ? 'Tasks complete' : ''
  return { visible, summary, issues, done, count, headline, working: running.length }
}

export function taskLabel(task: Task): string {
  if (task.status === 'queued') return task.waitingFor ? 'Waiting for ' + task.waitingFor : task.parkedUntil ? 'Waiting for allowance' : task.signIn ? 'Waiting for a sign-in' : 'Queued'
  if (task.status === 'running' && task.holding) return 'Waiting for reports'
  if (task.status === 'failed' && task.stopped === 'limit') return 'Stopped at its limit'
  return { failed: 'Failed', interrupted: 'Interrupted', running: 'Working', done: 'Done', cancelled: 'Cancelled' }[task.status]
}
