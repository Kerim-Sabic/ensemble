import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { recoveryPlan } from '../../src/main/recovery-plan'
import { readJson } from '../../src/main/util'
import type { Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

export default async function recovery61(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('recovery61')
  const chat = hub.createChat({ cwd: c.work })
  const lead = hub.lead()!
  const [first, second] = hub['teamOf'](chat).filter(a => a.id !== lead.id)
  const row = (id: string, status: Task['status'], after?: string[]): Task => ({
    chatId: chat.id, id, status, from: lead.id, to: id === 't1' ? first.id : second.id,
    title: 'Check ' + id, brief: 'Read the sample', createdAt: Date.now(), after,
  })
  // Two independent branches plus a chain whose first teammate will be unavailable.
  const jobs = [row('t1', 'running'), row('t2', 'queued', ['t1']), row('t3', 'queued', ['t2']),
    row('t4', 'done'), row('t5', 'queued', ['t4']), row('t6', 'failed'), row('t7', 'queued', ['t6']),
    row('t8', 'queued', ['t7']), row('t9', 'queued', ['missing']), row('t10', 'cancelled'), row('t11', 'queued', ['t10'])]
  hub.tasksOf(chat.id).push(...jobs)
  hub['commitTask'](jobs[0])
  hub['session'](chat, first).add({ kind: 'tool', name: 'Bash', id: 'unfinished-export', ts: Date.now(), status: 'running', output: 'Exporting' })
  await hub.dispose()
  const reopen = async (checkStartup = false): Promise<Hub> => {
    const h = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
    let recoverable = false
    const open = h.openChat.bind(h)
    if (checkStartup) h.openChat = id => {
      if (id === chat.id) {
        const snapshot = readJson<Task[]>(path.join(dataDir, 'chats', id, 'tasks.json'), [])
        const index = readJson<Chat[]>(path.join(dataDir, 'chats.json'), [])
        recoverable = snapshot.some(t => t.id === 't1' && t.status === 'running') ||
          !!index.find(r => r.id === id)?.recovery?.tasks.includes('t1')
      }
      return open(id)
    }
    await h.start()
    h.openChat = open
    if (checkStartup) c.check('recovery: a second exit before the offer is written cannot lose a task-only chat', recoverable)
    h.auto.dispose()
    return h
  }
  const started: string[] = []
  const briefs = new Map<string, string>()
  const capture = (h: Hub): void => {
    const build = h.buildRuntime.bind(h)
    h.buildRuntime = (s, run) => {
      const runtime = build(s, run)
      runtime.send = input => {
        if (!s.currentTaskId) return
        started.push(s.currentTaskId)
        briefs.set(s.currentTaskId, input.text)
      }
      return runtime
    }
  }
  const finish = (h: Hub, id: string, text: string): void => {
    const session = h['session'](h.chats.get(chat.id)!, h.accounts.get(id)!)
    session.emit({ type: 'turn-end', status: 'done', resultText: text, durationMs: 10 })
  }
  const h = await reopen(true)
  try {
    capture(h)
    const current = h.chats.get(chat.id)!
    const tool = h.openChat(chat.id).items[first.id].find(i => i.id === 'unfinished-export')
    c.check('recovery: a tool without a result is never reported as successful',
      tool?.kind === 'tool' && tool.status === 'error' && tool.output?.includes('Exporting') && tool.output.includes('unknown'))
    const owner = h['session'](current, h.lead()!)
    const input: string[] = []
    owner.enqueue = p => { input.push(p.text) }
    h.send({ chatId: chat.id, to: h.lead()!.id, text: "Continue, but don't deploy" })
    c.check('recovery: revised scope goes to the lead before any restart',
      input[0]?.includes("Continue, but don't deploy") && !!current.recovery && !started.length)
    h.accounts.get(first.id)!.enabled = false
    const report = await h.resumeChat(chat.id)
    const tasks = h.tasksOf(chat.id)
    c.same('recovery: resume the independent branch only', started, ['t5'])
    c.same('recovery: no orphaned dependency waits', tasks.filter(t => t.status === 'queued').map(t => t.id), [])
    c.same('recovery: failed, cancelled and missing prerequisites stop entire branches',
      tasks.filter(t => t.status === 'cancelled').map(t => t.id), ['t7', 't8', 't9', 't10', 't11'])
    c.same('recovery: offline branch stays retryable including its dependents', current.recovery?.tasks, ['t1', 't2', 't3'])
    c.check('recovery: explain both unavailable and terminal blockers', ['t1', 't2', 't7', 't9'].every(id => report.includes(id)), report)
    const active = h['session'](current, h.lead()!).items.filter(i => i.kind === 'notice' && i.action?.kind === 'resume' && !i.action.done)
    c.same('recovery: one actionable Continue offer', active.length, 1)
    c.same('recovery: retry survives another exit immediately', readJson<Chat[]>(path.join(dataDir, 'chats.json'), []).find(r => r.id === chat.id)?.recovery?.tasks, ['t1', 't2', 't3'])
    c.same('recovery: decisions written to disk before returning', readJson<Task[]>(path.join(dataDir, 'chats', chat.id, 'tasks.json'), []).map(t => t.status), tasks.map(t => t.status))
    const assign = h['assign'](current, h.lead()!, { to: second.name, title: 'Review', brief: 'Read the output', after: ['t1'] })
    c.check('recovery: prevent new tasks being queued behind interrupted work', assign.includes('interrupted') && tasks.length === jobs.length, assign)
    finish(h, second.id, 'Independent work checked.')
    h.accounts.get(first.id)!.enabled = true
  } finally { await h.dispose() }

  const again = await reopen()
  try {
    capture(again)
    await again.resumeChat(chat.id)
    await again.resumeChat(chat.id)
    const tasks = again.tasksOf(chat.id)
    c.same('recovery: double Continue dispatches the first task once', started, ['t5', 't1'])
    c.check('recovery: prior tool activity reaches the interrupted task even without other unread messages',
      /middle of your work/.test(briefs.get('t1') || ''))
    c.same('recovery: dependent queued only behind a live prerequisite', tasks[1].waitingOn, ['t1'])
    finish(again, first.id, 'Checked the first export.')
    finish(again, second.id, 'Checked the second export.')
    c.same('recovery: completing prerequisites releases dependents exactly once in order', started, ['t5', 't1', 't2', 't3'])
    c.check('recovery: real provider inputs carry the newly finished prerequisite reports',
      briefs.get('t2')?.includes('Checked the first export.') && briefs.get('t3')?.includes('Checked the second export.'))
    finish(again, second.id, 'Checked the master export.')
    c.check('recovery: all resumed tasks settle', tasks.every(t => !['queued', 'running', 'interrupted'].includes(t.status)))
    c.check('recovery: no pending offer after success', !again.chats.get(chat.id)?.recovery)
    const abandoned = again.createChat({ cwd: c.work })
    const old = { ...row('t1', 'interrupted'), chatId: abandoned.id }
    again.tasksOf(abandoned.id).push(old)
    abandoned.recovery = { at: Date.now(), tasks: [old.id], agents: [] }
    again.dismissRecovery(abandoned.id)
    await again.resumeChat(abandoned.id)
    c.check('recovery: a stale Continue cannot revive dismissed work', old.status === 'interrupted' && old.recoveryDismissed)
    const next = row('t2', 'interrupted')
    const plan = recoveryPlan([old, next], ['t2'], () => 'ready')
    c.same('recovery: an update cannot offer a dismissed task again', [plan.older, plan.restart.map(t => t.id)], [[], ['t2']])
    const paused = recoveryPlan([row('t1', 'interrupted'), row('t2', 'interrupted', ['t1'])], ['t2'], () => 'ready')
    c.same('recovery: an update leaves older unfinished branches alone', [paused.older, paused.paused.size, paused.restart.length], [['t1'], 1, 0])
    const linked = row('t2', 'interrupted', ['t1'])
    const legacy = recoveryPlan([row('t1', 'interrupted'), linked], undefined, () => 'ready', ['t2'])
    c.same('recovery: offer a legacy prerequisite before restarting its dependent', [legacy.older, legacy.paused.size, legacy.restart.length], [['t1'], 1, 0])
    const dismissed = recoveryPlan([old, linked], ['t2'], () => 'ready')
    c.same('recovery: distinguish intentionally dismissed work from missing work', dismissed.stopped.get(linked), 'prerequisite t1 was dismissed')
    const removed = recoveryPlan([row('t1', 'interrupted'), linked], undefined, t => t.id === 't1' ? 'offline' : 'removed')
    c.same('recovery: a removed owner cannot also be waiting to retry after a prerequisite',
      [removed.stopped.get(linked), removed.paused.has(linked), removed.restart.length], ['an account was removed', false, 0])
  } finally { await again.dispose() }
}
