// No real account. All starts are counted at the AgentRuntime boundary, after the durable write.
import { HandoffStore } from '../../src/main/handoff-store'
import type { Pending } from '../../src/main/session'
import type { TurnEnd } from '../../src/main/providers/types'
import { admitAssignment } from '../../src/main/handoff'
import type { Task } from '../../src/shared/types'
import type { Ctx } from './ctx'
import path from 'node:path'
import fs from 'node:fs'

const done: TurnEnd = { type: 'turn-end', status: 'done', resultText: 'A unique synthetic result.', durationMs: 100 }
export default async function handoff8(c: Ctx) {
  const { same, check } = c
  const { hub: h, dataDir } = await c.freshHub('handoff8')
  const starts = new Map<string, Pending[]>()
  const real = h['saveHandoff'].bind(h)
  let fail: string | undefined
  const startProof: boolean[] = []
  const file = (chatId: string) => path.join(dataDir, 'chats', chatId, 'tasks.json')
  const recorded = (chatId: string) => new HandoffStore().read(file(chatId), chatId)
  h['saveHandoff'] = (f, rows, changes) => (!fail || !rows.some(t => t.status === fail)) && real(f, rows, changes)
  h.buildRuntime = s => {
    const host = s.runtimeHost()
    return {
      send() {
        const p = s['current']!
        if (!p.taskId) return
        const list = starts.get(s.chat.id) || []
        list.push(p)
        starts.set(s.chat.id, list)
        const saved = recorded(s.chat.id).find(t => t.id === p.taskId)
        startProof.push(saved?.status === 'running' && saved.to === s.account.id && saved.handoff?.attempt === p.handoffAttempt)
      },
      async interrupt() { host.emit({ ...done, status: 'interrupted' }) },
      dispose() {},
    }
  }
  const request = (to: string, name = 'A', extra = {}) => ({
    title: 'Count ' + name, brief: 'Count the coloured squares in ' + name, requestKey: 'count.' + name, to, worktree: false, ...extra,
  })
  const make = () => {
    const chat = h.createChat({ cwd: c.work, title: 'Checked handoff' })
    const from = h.lead(chat)!
    const [a,b] = h.accounts.accounts.filter(x => x.enabled && !x.spawned && x.id !== from.id)
    const assign = (name = 'A', extra = {}) => h['assign'](chat, from, request(name === 'A' ? a.name : b.name, name, extra))
    const session = h['session'](chat,a)
    return { chat, from, a,b, assign, session, rows: () => h.tasksOf(chat.id), sent: () => starts.get(chat.id) || [] }
  }
  try {
    const untouched = make()
    check('protection is opt-in', !h.settings.protectedHandoffs)
    check('an unsupported keyed operation cannot silently downgrade to ordinary delivery',
      untouched.assign().includes('off') && !untouched.rows().length)
    untouched.assign('A', { requestKey: undefined })
    check('a standard handoff has no id or persisted attempt', untouched.rows().length === 1 && !untouched.rows()[0].handoff)
    await h.stop(untouched.chat.id)
    startProof.length = 0
    h.updateSettings({ protectedHandoffs: true, worktrees: false, smartTitles: false })
    const x = make()
    x.assign()
    await c.until('scripted provider receives one protected turn', () => x.sent().length === 1)
    check('the actual request key is absent from both persisted and active task records', !JSON.stringify(recorded(x.chat.id)).includes('count.A') && !JSON.stringify(x.rows()).includes('count.A'))
    check('a repeated request after a lost acknowledgement returns the original id', /t1 is already recorded/.test(x.assign()))
    check('using that key for something else is refused', /different assignment/.test(x.assign('A',{title:'different'})))
    check('invalid keys do not leak to disk', /stable request key/.test(x.assign('A',{requestKey:'invalid key'})))
    same('the three repeats started nothing', [x.rows().length,x.sent().length], [1,1])
    x.assign('B',{after:['t1']})
    same('the dependent is saved and held', recorded(x.chat.id).map(t => t.status), ['running','queued'])
    const stale = {...x.sent()[0],handoffAttempt:0}
    h.onTurnEnd(x.session, stale, done)
    same('a previous attempt cannot complete a task or release its dependent', [x.rows()[0].status,x.sent().length], ['running',1])
    h.onTurnEnd(h['session'](x.chat,x.b), x.sent()[0], done)
    same('a different owner cannot release it', [x.rows()[0].status,x.sent().length], ['running',1])
    x.session.emit(done)
    await c.until('dependent is released', () => x.sent().length === 2)
    same('the result was saved before release', [recorded(x.chat.id)[0].result, recorded(x.chat.id)[1].status], [done.resultText,'running'])
    check('the done request id remains stable', /t1 is already recorded \(done\)/.test(x.assign()))
    const replay = admitAssignment(request(x.a.name), x.from.id, structuredClone(recorded(x.chat.id)))
    check('a fresh reader makes the same key decision', typeof replay === 'string' && replay.includes('t1 is already recorded'))
    await h.stop(x.chat.id)
    for (const status of ['queued','running','done']) {
      const trial = make()
      let disk: Task['status'][] = []
      let handled = false
      if (status !== 'done') fail = status
      trial.assign()
      if (status === 'done') {
        await c.until('start the storage fault case', () => trial.sent().length === 1)
        trial.assign('B', {after:['t1']})
        fail = status
        trial.session.emit(done)
        // Read in the same step as the failed save: a snapshot that was already waiting on its timer may be written after
        // it, and replaces the old record with the paused one, as it should.
        disk = recorded(trial.chat.id).map(t => t.status)
        handled = trial.rows().every(t => t.status === 'interrupted')
      }
      await c.pause(22)
      fail = undefined
      same('storage failure at ' + status + ' prevents dispatch past that boundary', trial.sent().length, status === 'done' ? 1 : 0)
      check('storage failure at ' + status + ' is visible', h['session'](trial.chat,trial.from).items.some(i => i.kind === 'notice' && /free space/.test(i.text)))
      check('no false success at ' + status, trial.rows().every(t => t.status === 'interrupted') && !trial.session.busy)
      if (status === 'done') same('the old disk record remains available after the failed result', [handled, disk], [true, ['running','queued']])
      await h.stop(trial.chat.id)
    }
    for (const failure of ['dead','limit']) {
      const y = make()
      y.assign()
      await c.until('start the uncertain result case', () => y.sent().length === 1)
      y.assign('B', {after:['t1']})
      y.session.emit({...done, status:'error', resultText:'',reason:failure === 'limit' ? 'limit':'other', error:failure === 'limit'?'Allowance exhausted':'Process exited with code 17'})
      await c.pause(25)
      same(failure + ' pauses both tasks without replay', [y.sent().length,recorded(y.chat.id).map(t => t.status),y.chat.recovery?.tasks], [1,['interrupted','interrupted'],['t1','t2']])
      check(failure + ' a worker cannot restart an ambiguous operation', (await h.resumeChat(y.chat.id,{skip:y.from.id})).includes('person'))
      check(failure + ' an update cannot auto-resume it', (await h.resumeChat(y.chat.id,{only:['t1']})).includes('person'))
      same(failure + ' no second operation', y.sent().length, 1)
      if (failure === 'dead') {
        await h.resumeChat(y.chat.id)
        await c.until('a manual resume starts a new generation', () => y.sent().length === 2)
        same('second generation only', y.sent().map(p => p.handoffAttempt), [1,2])
        h.onTurnEnd(y.session, y.sent()[0], done)
        same('a late callback after restart cannot release dependencies', y.rows().map(t => t.status), ['running','queued'])
      }
      await h.stop(y.chat.id)
    }
    const removed = make()
    removed.assign()
    await c.until('a protected chat can be removed during a burst', () => removed.sent().length === 1)
    removed.assign('B', {after:['t1']})
    check('the protected burst was outstanding', fs.existsSync(file(removed.chat.id)+'.handoffs'))
    const abandoned=removed.rows()[0]
    const traceFailures=h.tracer.failures
    await h.deleteChat(removed.chat.id)
    check('a final worktree callback cannot save a task that is no longer owned', !h['commitTask'](abandoned))
    h.tracer.hubEvent({ type:'task', task:abandoned })
    await h.tracer.flush(removed.chat.id)
    same('no trace append races removal',h.tracer.failures,traceFailures)
    h.taskWrites.flush()
    check('the delayed checkpoint cannot recreate a deleted chat', !fs.existsSync(path.dirname(file(removed.chat.id))))
    const damaged=make()
    damaged.assign()
    await c.until('first admission for the corruption trial', () => damaged.sent().length === 1)
    await h.stop(damaged.chat.id)
    h.taskWrites.flush()
    const key=file(damaged.chat.id)
    fs.writeFileSync(key+'.handoffs','{"checksum":"truncated')
    h['tasks'].delete(damaged.chat.id)
    damaged.chat.recovery = {at:Date.now(),tasks:['t1'],agents:[]}
    same('unreadable handoffs cannot be treated as an empty work list', damaged.rows().length, 0)
    h.updateSettings({protectedHandoffs:false})
    check('a damaged protected chat refuses ordinary replacements after the switch goes off',
      damaged.assign('A',{requestKey:undefined}).includes('paused'))
    check('a damaged chat refuses fresh helpers', h['spawn'](damaged.chat,damaged.from,{name:'Peer',role:'Review'}).includes('paused'))
    check('a damaged chat refuses a recovery replay', (await h.resumeChat(damaged.chat.id)).includes('paused'))
    h.taskWrites.flush()
    same('the damaged record is retained for inspection with no new starts', [fs.readFileSync(key+'.handoffs','utf8'),damaged.sent().length], ['{"checksum":"truncated',1])
    check('every protected invocation had its matching durable running row at send', startProof.length >= 5 && startProof.every(Boolean), JSON.stringify(startProof))
  } finally { await h.dispose() }
}
