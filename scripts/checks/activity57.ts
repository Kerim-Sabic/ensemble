import type { Ctx } from './ctx'
import type { Task } from '../../src/shared/types'
import { finishedOpen, needLine, workLine, workOf } from '../../src/renderer/src/components/activity'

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
  const w = workOf(tasks, [{ accountId: 'scout', phase: 'waiting', activity: 'Wants to run the deploy script' }, { accountId: 'harbor', phase: 'error' }, { accountId: 'nova', phase: 'error' }, { accountId: 'ada', phase: 'tool' }], { from: 1600, to: 2600 })

  same('activity: what needs you, most urgent first', w.needs.map((n) => `${n.kind}:${n.task?.id || n.accountId}`), ['approval:scout', 'failed:f1', 'interrupted:i1', 'stopped:nova', 'review:w1'])
  check('activity: an agent that stopped is said once, through its failed task', !w.needs.some((n) => n.kind === 'stopped' && n.accountId === 'harbor'))
  same('activity: under way is running first (longest first), then queued', w.active.map((t) => t.id), ['r2', 'r1', 'q1'])
  same('activity: finished is newest first, and counts done and cancelled apart', [w.finished.map((t) => t.id), w.done, w.cancelled], [['d3', 'w1', 'd2', 'x1', 'd1'], 4, 1])
  same('activity: only what finished while you were away is marked', [...w.fresh].sort(), ['d2', 'w1'])
  check('activity: nothing is marked the first time a chat is looked at', workOf(tasks, [], null).fresh.size === 0)
  check('activity: what finishes as you watch is not "while you were away"', !workOf([T('n', 'done', { finishedAt: 5000 })], [], { from: 1000, to: 4000 }).fresh.has('n'))
  check('activity: a cancelled task is never marked new', !workOf([T('c1', 'cancelled', { finishedAt: 2000 })], [], { from: 1000, to: 3000 }).fresh.size)
  same('activity: one line of counts, only the parts there are', [workLine(w), workLine(workOf([T('a', 'done', { finishedAt: 1 })], [], null)), workLine(workOf([], [{ accountId: 'scout', phase: 'waiting' }], null))], ['5 need you · 3 under way · 4 done', '1 done', '1 needs you'])
  check('activity: finished folds away while something needs you or is under way', !finishedOpen(w) && finishedOpen(workOf([T('a', 'done')], [], null)))
  same(
    'activity: each need says what to do in plain words',
    w.needs.map((n) => needLine(n, 'Ada')),
    ['Wants to run the deploy script', 'Ada could not finish it', 'Cut short when the app closed. It can pick up again', 'Ada stopped with a problem', 'Finished in its own copy. Review it and add it to your project, or throw it away'],
  )
  same('activity: an approval with no words still says what it waits for', needLine({ kind: 'approval', accountId: 'scout', at: 0 }, 'Scout'), 'Scout is waiting for your OK')
  same('activity: an empty chat has nothing to show', [workOf([], [], null).total, workOf([], [], null).needs.length], [0, 0])
}
