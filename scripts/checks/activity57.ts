import type { Ctx } from './ctx'
import type { Task } from '../../src/shared/types'
import { entryLine, finishedOpen, workLine, workOf } from '../../src/renderer/src/components/activity'

// The activity panel's Work section (src/renderer/src/components/activity.ts): what needs the person,
// what is under way, what finished and what finished while they were away. Invented tasks only.
export default async function activityChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const T = (id: string, status: Task['status'], extra: Partial<Task> = {}): Task => ({ id, chatId: 'c', title: `Task ${id}`, brief: '', from: 'lead', to: 'ada', status, createdAt: 100, ...extra })
  const tasks: Task[] = [
    T('q1', 'queued', { createdAt: 300 }),
    T('r1', 'running', { startedAt: 250 }),
    T('r2', 'running', { startedAt: 200 }),
    T('d1', 'done', { finishedAt: 1000 }),
    T('d2', 'done', { finishedAt: 2000 }),
    T('d3', 'done', { finishedAt: 3000 }),
    T('x1', 'cancelled', { finishedAt: 1500 }),
    T('f1', 'failed', { to: 'harbor', finishedAt: 1800 }),
    T('i1', 'interrupted', { startedAt: 400 }),
    T('w1', 'done', { finishedAt: 2500, worktree: { state: 'active' } as Task['worktree'] }),
  ]
  const waiting = { accountId: 'scout', phase: 'waiting', pendingItemId: 'ask', activity: 'Wants to run the deploy script' } as const
  const w = workOf(tasks, [waiting, { accountId: 'harbor', phase: 'error' }, { accountId: 'nova', phase: 'error' }, { accountId: 'ada', phase: 'tool' }], { from: 1600, to: 2600 })

  same('activity: only live requests and pending changes need the person', w.needs.map((n) => `${n.kind}:${n.task?.id || n.accountId}`), ['approval:scout', 'review:w1'])
  same('activity: missed work is separate, newest first, without duplicating a stopped agent', w.stopped.map((n) => `${n.kind}:${n.task?.id || n.accountId}`), ['failed:f1', 'interrupted:i1', 'stopped:nova'])
  same('activity: under way is running first (longest first), then queued', w.active.map((t) => t.id), ['r2', 'r1', 'q1'])
  same('activity: finished is newest first, and counts done and cancelled apart', [w.finished.map((t) => t.id), w.done, w.cancelled], [['d3', 'w1', 'd2', 'x1', 'd1'], 4, 1])
  same('activity: only what finished while you were away is marked', [...w.fresh].sort(), ['d2', 'w1'])
  check('activity: nothing is marked the first time a chat is looked at', workOf(tasks, [], null).fresh.size === 0)
  check('activity: what finishes as you watch is not "while you were away"', !workOf([T('n', 'done', { finishedAt: 5000 })], [], { from: 1000, to: 4000 }).fresh.has('n'))
  check('activity: a cancelled task is never marked new', !workOf([T('c1', 'cancelled', { finishedAt: 2000 })], [], { from: 1000, to: 3000 }).fresh.size)
  same('activity: one line of counts, only the parts there are', [workLine(w), workLine(workOf([T('a', 'done', { finishedAt: 1 })], [], null)), workLine(workOf([], [waiting], null))], ['2 need you · 3 under way · 4 done', '1 done', '1 needs you'])
  check('activity: finished folds away while something needs you or is under way', !finishedOpen(w) && finishedOpen(workOf([T('a', 'done')], [], null)))
  same(
    'activity: requests give a next step and history explains the outcome',
    [...w.needs, ...w.stopped].map((n) => entryLine(n, 'Ada')),
    ['Wants to run the deploy script', 'Review the changes before adding them to your project', 'Ada could not finish it', 'Interrupted when the app closed', 'Ada stopped with a problem'],
  )
  same('activity: an approval with no words still says what it waits for', entryLine({ kind: 'approval', accountId: 'scout', at: 0 }, 'Scout'), 'Scout is waiting for your OK')
  const history = Array.from({ length: 513 }, (_, i) => T(String(i), i < 79 ? 'failed' : 'done'))
  const quiet = workOf(history, [{ accountId: 'ada', phase: 'error' }, { accountId: 'scout', phase: 'waiting' }], null)
  same('activity: 79 failures, 434 completed, no actionable card', [workLine(quiet), quiet.needs.length, quiet.stopped.length, quiet.finished.length, finishedOpen(quiet)], ['513 tasks', 0, 79, 434, false])
  const next = workOf(history, [{ ...waiting, accountId: 'ada' }], null)
  same('activity: a new request from the same agent is still visible', [next.needs.length, next.stopped.length, workLine(next)], [1, 79, '1 needs you · 434 done'])
  const interrupted = workOf([T('i', 'interrupted')], [], null)
  same('activity: a lone interruption is history', [workLine(interrupted), interrupted.needs.length, interrupted.stopped.length], ['1 task', 0, 1])
  same('activity: an empty chat has nothing to show', [workOf([], [], null).total, workOf([], [], null).needs.length], [0, 0])
}
