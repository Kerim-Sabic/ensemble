/**
 * Process-cut tests, using only self-created demo profiles. Bundle with the same externals as scripts/auto-test.
 * The child blocks synchronously on the observation. Only the parent can deliver the crash.
 * A second process recovery is compulsory. Evidence is the reloaded task record, not a UI tick.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { Hub } from '../../src/main/hub'
import type { Task } from '../../src/shared/types'

const cuts = ['cold-visible', 'saved-visible', 'cold-return', 'saved-return', 'started', 'queued-after', 'workers',
  'done-visible', 'done-return', 'failed-visible', 'failed-return', 'cancelled-visible', 'cancelled-return',
  'release-dependent', 'cancel-dependent', 'stop-all', 'flushed-control']
const protectedMode = process.argv.includes('--protected')
const root = path.resolve(process.env.ENSEMBLE_CRASH_ROOT ?? os.tmpdir())
const prefix = 'ensemble-crash-lab-'
const tag = 'LAB_BOUNDARY '
const write = (msg: unknown) => fs.writeSync(1, '\n' + tag + JSON.stringify(msg) + '\n')
const mark = (t: Task) => ({
  id: t.id, to: t.to, from: t.from, title: t.title, brief: t.brief, status: t.status,
  result: t.status === 'running' || t.status === 'queued' || t.status === 'interrupted' ? null : t.result ?? null,
  after: t.after ?? [], waiting: t.waitingOn ?? [],
})
type Row = ReturnType<typeof mark>
type Observation = { chat: string; rows: Row[]; starts: number; offers: string[]; other?: Row[] }
async function child(dir: string, stage: string, chat?: string): Promise<void> {
  assert.equal(path.dirname(dir), root)
  assert.ok(path.basename(dir).startsWith(prefix))
  assert.equal(fs.readFileSync(path.join(dir, '.synthetic'), 'utf8'), 'demo-only')
  assert.ok(cuts.includes(stage))
  let id = ''
  let other = ''
  let starts = 0
  let reached = false
  const read = (target: string): Observation => ({
    chat: target, rows: hub.chats.has(target) ? hub.tasksOf(target).map(mark) : [],
    starts, offers: hub.chats.get(target)?.recovery?.tasks || [],
    ...(other ? { other: hub.chats.has(other) ? hub.tasksOf(other).map(mark) : [] } : {}),
  })
  const freeze = () => {
    assert.ok(!reached && !!id)
    reached = true
    write({ ...read(id), otherId: other })
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000)
    throw new Error('Parent failed to kill the experiment')
  }
  const hub = new Hub({
    dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {},
    emit: ev => {
      if (chat || !id || ev.type !== 'task' || ev.task.chatId !== id) return
      if ((stage === 'cold-visible' || stage === 'saved-visible') && ev.task.status === 'queued') freeze()
      if (stage === ev.task.status + '-visible') freeze()
    },
  })
  hub.buildRuntime = session => ({
    send() { starts++; if (stage === 'started' && !chat) freeze() },
    async interrupt() { session.emit({ type: 'turn-end', status: 'interrupted', durationMs: 0, resultText: '' }) },
    dispose() {},
  })
  await hub.start()
  if (chat) {
    other = process.env.ENSL_OTHER || ''
    write(read(chat))
    await hub.dispose()
    return
  }
  for (const c of await hub.accounts.discover()) if (c.signedIn) hub.accounts.add({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })
  await hub.accounts.refresh()
  hub.updateSettings({ worktrees: false, smartTitles: false })
  if (protectedMode) {
    if (process.argv.includes('--omit-commit')) hub['saveHandoff'] = () => true
    hub.updateSettings({ protectedHandoffs: true } as never)
    assert.equal((hub.settings as unknown as {protectedHandoffs?:boolean}).protectedHandoffs, true)
  }
  const c = hub.createChat({ cwd: dir, title: 'Demo operation' })
  id = c.id
  const lead = hub.lead(c)!
  const workers = hub.accounts.accounts.filter(a => a.id !== lead.id && a.enabled)
  assert.ok(workers.length >= 2)
  if (!stage.startsWith('cold-')) hub['saveChats'].flush()
  function assign(n: number, after?: string[], target = c) {
    const answer = hub['assign'](target, lead, {
      title: 'Record ' + n, to: workers[n % workers.length].name, brief: 'Return the count of filled squares in this synthetic checkerboard.',
      after, worktree: false,
    })
    assert.ok(hub.tasksOf(target.id).length > n, answer)
  }
  assign(0)
  if (stage.endsWith('-return') && /^(cold|saved)/.test(stage)) freeze()
  if (stage === 'queued-after') { assign(1, ['t1']); freeze() }
  const deadline = Date.now() + 7000
  async function started(n: number) {
    while (starts < n && !reached && Date.now() < deadline) await new Promise<void>(r => setTimeout(r, 5))
    assert.ok(starts >= n, 'the scripted provider must actually have started')
  }
  await started(1)
  if (stage === 'workers') {
    assign(1)
    await started(2)
    assign(2, ['t1', 't2'])
    freeze()
  }
  const t = hub.tasksOf(id)[0]
  assert.equal(t.status, 'running')
  if (stage.endsWith('dependent') || stage === 'stop-all') assign(1, ['t1'])
  if (stage === 'stop-all') {
    const side = hub.createChat({ cwd: dir, title: 'Second demo operation' })
    other = side.id
    assign(0, undefined, side)
    await started(2)
  }
  hub['saveChats'].flush()
  hub.taskWrites.flush()
  if (stage === 'flushed-control') freeze()
  if (stage === 'stop-all') {
    await hub.stop(id)
    assert.ok(hub.tasksOf(id).every(x => x.status === 'cancelled'))
    assert.equal(hub.tasksOf(other)[0].status, 'running')
  } else {
    const status = stage.startsWith('failed') ? 'failed' : stage.startsWith('cancel') ? 'cancelled' : 'done'
    hub['setTask'](t, status, 'demo evidence for ' + status)
  }
  freeze()
}

const invoke = (dir: string, stage: string, chat?: string, other?: string) => new Promise<Observation & { otherId?: string }>((resolve, reject) => {
  const p = spawn(process.execPath, [process.argv[1], '--child', dir, stage, chat || '-', ...(protectedMode ? ['--protected'] : []),
    ...(process.argv.includes('--omit-commit') ? ['--omit-commit'] : [])], {
    env: { ...process.env, ENSL_OTHER: other || '', ENSEMBLE_DEMO: '1' }, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = '', err = '', killed = false
  const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('time limit at ' + stage + '\n' + err.slice(-620))) }, 35000)
  p.stderr.on('data', chunk => { err = (err + chunk).slice(-1900) })
  p.stdout.setEncoding('utf8').on('data', chunk => {
    out += chunk
    if (!chat && !killed && out.split('\n').slice(0,-1).some(line => line.startsWith(tag))) killed = p.kill('SIGKILL')
  })
  p.once('error', e => { clearTimeout(timer); reject(e) })
  p.once('close', (code, signal) => {
    clearTimeout(timer)
    try {
      const lines = out.split('\n').filter(line => line.startsWith(tag))
      assert.equal(lines.length, 1, stage + ' had no unique cut marker, exit ' + code + ' ' + err)
      if (chat) assert.equal(code, 0, err)
      else assert.ok(killed && (signal === 'SIGKILL' || code !== 0), 'child exited without forced termination')
      resolve(JSON.parse(lines[0].slice(tag.length)))
    } catch (e) { reject(e) }
  })
})

function compare(want: Observation, got: Observation): string[] {
  const failures: string[] = []
  const live = (r: Row) => ['running', 'queued'].includes(r.status)
  const normalize = (a: Row[]) => a.map(t => live(t) ? { ...t, status: 'interrupted' } : t)
  if (JSON.stringify(normalize(want.rows)) !== JSON.stringify(got.rows)) failures.push('record')
  if (JSON.stringify(normalize(want.other || [])) !== JSON.stringify(got.other || [])) failures.push('second-chat')
  if (got.starts) failures.push('replayed')
  if (JSON.stringify(want.rows.filter(live).map(t => t.id).sort()) !== JSON.stringify([...got.offers].sort())) failures.push('recovery-list')
  return failures
}
async function experiment() {
  const results = []
  const filter = process.argv.find(x => x.startsWith('--only='))?.slice(7)
  for (const stage of cuts.filter(s => !filter || filter.split(',').includes(s))) {
    const dir = fs.mkdtempSync(path.join(root, prefix))
    fs.writeFileSync(path.join(dir, '.synthetic'), 'demo-only', {flag: 'wx'})
    const want = await invoke(dir, stage)
    assert.ok(want.rows.length, stage)
    const a = await invoke(dir, stage, want.chat, want.otherId)
    const b = await invoke(dir, stage, want.chat, want.otherId)
    const errors = [compare(want, a), compare(want, b)]
    const result = { stage, expected: want.rows.map(t=>t.status), observed: [a,b].map(x=>x.rows.map(t=>t.status)), starts: [a.starts,b.starts], errors }
    console.log(JSON.stringify(result))
    results.push(result)
  }
  assert.ok(results.length)
  const failed = results.filter(r=>r.errors.some(x=>x.length)).length
  console.log(JSON.stringify({ mode: protectedMode ? 'protected' : 'baseline', cuts: results.length, failed, passed: results.length - failed }))
  if (protectedMode || !process.argv.includes('--measure')) assert.equal(failed, 0)
}

const [mode, file, stage, chat] = process.argv.slice(2)
const main = mode === '--child' ? child(file, stage, chat === '-' ? undefined : chat) : experiment()
main.then(()=>process.exit(0), e=>{console.error(e); process.exit(1)})
