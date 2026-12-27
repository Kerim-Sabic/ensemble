// The engine's first step (10.0): a job's record outlives a stop at any moment, a damaged file and a full disk; every
// change of state is allowed or refused in one place; Stop wins; rights never grow; what 9.0 left opens paused; and with
// the engine off nothing of it is there. Scripted programs, invented names and throwaway folders only.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { engineHost } from './engine-host'
import { Engine } from '../../src/main/engine'
import { Journal, journalIo, patience } from '../../src/main/engine/journal'
import { FROM_BEFORE, Jobs } from '../../src/main/engine/jobs'
import type { EnginePart, JoinPart, ProofPart, RunsPart } from '../../src/main/engine/part'
import { NOT_READY } from '../../src/main/engine/tools'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TeamTool } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { lowerLevel, notReady, rightsNow, type Job, type JobState, type Mover, type Rights } from '../../src/shared/job'
import type { Account, Chat, HubEvent, PermissionLevel, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

const root = path.join(os.tmpdir(), 'ensemble-auto-engine10')
let n = 0
const fresh = (name: string): string => path.join(root, `${name}-${++n}`)
const real = { ...journalIo }
const usual = (): void => void Object.assign(journalIo, real)

/** The app ends here: nothing after this is done. */
class Killed extends Error {}
const RIGHTS: Rights = { permission: 'auto', accounts: ['a', 'b'], folder: 'C:\\work\\shop' }

async function hushed<T>(run: () => T | Promise<T>): Promise<T> {
  const was = console.error
  console.error = () => undefined
  try {
    return await run()
  } finally {
    console.error = was
  }
}

export default async function engine10(c: Ctx): Promise<void> {
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  try {
    states(c)
    rights(c)
    await hushed(() => record(c))
    await hushed(() => stopping(c))
    await killedForReal(c)
  await heldFiles(c)
    await fromBefore(c)
    await off(c)
    await hooks(c)
  } finally {
    usual()
    // A folder still held says nothing about what was checked, and must not hide what went wrong before.
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}

// ───────────── the record ─────────────

interface Rec { a: number; b?: string; list: string[] }

/** What a job's life writes, change by change. `at` is called once a change has been said to be done. */
function life(dir: string, at: (rec: Rec) => void): void {
  const j = Journal.create<Rec>(dir, { a: 0, list: [] })
  at(j.value)
  for (const patch of [{ a: 1 }, { b: 'Wörter ✓\nmore', list: ['one'] }, { a: 2, b: undefined }, { list: ['one', 'two'] }] as Partial<Rec>[]) {
    at(j.change(patch))
    if (patch.a === 1) j.save()
  }
  j.save()
  // A long log becomes short again.
  ;(j as unknown as { bytes: number }).bytes = 1e9
  at(j.change({ a: 3 }))
  j.save()
  j.close()
}

function record(c: Ctx): void {
  const { check, same } = c
  const all: string[] = []
  const whole = fresh('life')
  let steps = 0
  journalIo.step = () => void steps++
  life(whole, (r) => all.push(JSON.stringify(r)))
  usual()
  const open = (dir: string): { what: string; rec: string; n: number } => {
    const f = Journal.open<Rec>(dir)
    if (f.what === 'none' || f.what === 'lost') return { what: f.what, rec: '', n: -1 }
    f.journal.close()
    return { what: f.what, rec: JSON.stringify(f.journal.value), n: f.journal.n }
  }
  same('engine: a record reads back as it was left, a field that was taken away included', [open(whole).rec, open(whole).n], [all.at(-1), 5])
  check('engine: the log is one line again after it grew long, and no temp file is left', fs.readFileSync(path.join(whole, 'steps.log'), 'utf8').trim().split('\n').length === 1 && !fs.readdirSync(whole).some((f) => f.endsWith('.tmp')))

  // Killed before and after every write and every rename, and in the middle of every write.
  let bad = 0
  let runs = 0
  for (const half of [false, true]) {
    for (let at = 1; at <= (half ? 30 : steps); at++) {
      const dir = fresh('kill')
      const done: string[] = []
      let count = 0
      let dead = false
      const die = (): never => { dead = true; throw new Killed() }
      if (half) journalIo.write = (fd, text) => {
        if (++count !== at) return real.write(fd, text)
        real.write(fd, text.slice(0, Math.floor(text.length / 2)))
        die()
      }
      else journalIo.step = () => void (++count === at && die())
      try {
        life(dir, (r) => done.push(JSON.stringify(r)))
      } catch (e) {
        if (!(e instanceof Killed)) throw e
      }
      usual()
      if (!dead) break
      runs++
      const got = open(dir)
      // What was said to be done is there. At most the one change that was being written is there too.
      const right = done.length ? got.what === 'whole' && [all[done.length - 1], all[done.length]].includes(got.rec) : got.what === 'none' || got.rec === all[0]
      // And it can be written to and read again.
      const again = Journal.open<Rec>(dir)
      let on = true
      if (again.what === 'whole') {
        again.journal.change({ a: 9 })
        again.journal.close()
        on = JSON.parse(open(dir).rec).a === 9
      }
      if (!right || !on) { bad++; console.log('   ', half ? 'half write' : 'step', at, done.length, got) }
    }
  }
  same(`engine: killed at every one of ${runs} moments, the record has all that was done and nothing half done`, [bad, runs > 30], [0, true])

  // The log cut off at every single byte of its last two lines.
  const cut = fresh('cut')
  const j = Journal.create<Rec>(cut, { a: 0, list: [] })
  const states = [JSON.stringify(j.value)]
  const sizes = [fs.statSync(path.join(cut, 'steps.log')).size]
  for (const a of [1, 2]) {
    states.push(JSON.stringify(j.change({ a })))
    sizes.push(fs.statSync(path.join(cut, 'steps.log')).size)
  }
  const bytes = fs.readFileSync(path.join(cut, 'steps.log'))
  let wrong = 0
  for (let size = sizes[0]; size <= bytes.length; size++) {
    const dir = fresh('cut')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'steps.log'), bytes.subarray(0, size))
    // The line is whole without its line end.
    const lines = sizes.filter((s) => size >= s - 1).length
    const got = open(dir)
    if (got.what !== 'whole' || got.rec !== states[lines - 1]) wrong++
  }
  j.close()
  same('engine: a log cut off at any byte opens with the state before the line that was cut', wrong, 0)

  // Damage. Each on a copy of the same folder: job.json behind the log by two changes.
  const src = fresh('src')
  const s = Journal.create<Rec>(src, { a: 0, list: [] })
  s.change({ a: 1 })
  s.save()
  s.change({ b: 'kept' })
  s.change({ list: ['last'] })
  const spoil = (what: (dir: string, log: string[]) => void): ReturnType<typeof open> => {
    const dir = fresh('spoil')
    fs.cpSync(src, dir, { recursive: true })
    what(dir, fs.readFileSync(path.join(dir, 'steps.log'), 'utf8').trim().split(/\n+/))
    return open(dir)
  }
  const write = (dir: string, lines: string[]): void => fs.writeFileSync(path.join(dir, 'steps.log'), lines.join('\n') + '\n')
  const last = JSON.stringify({ a: 1, list: ['last'], b: 'kept' })
  const norm = (r: { what: string; rec: string }): [string, unknown] => [r.what, r.rec && Object.entries(JSON.parse(r.rec)).sort()]
  const want = Object.entries(JSON.parse(last)).sort()
  same('engine: a damaged last line: the state before it', norm(spoil((d, l) => write(d, [...l.slice(0, 3), l[3].replace('last', 'lost')]))), ['whole', Object.entries({ a: 1, b: 'kept', list: [] }).sort()])
  same('engine: a damaged job.json is made again from the log', norm(spoil((d) => fs.writeFileSync(path.join(d, 'job.json'), '{"n":'))), ['whole', want])
  same('engine: a missing job.json too', norm(spoil((d) => fs.rmSync(path.join(d, 'job.json')))), ['whole', want])
  same('engine: a damaged first line of the log: job.json stands in, and the lines after it still count', norm(spoil((d, l) => write(d, ['x' + l[0], ...l.slice(1)]))), ['whole', want])
  same('engine: a line lost in the middle is noticed, and what came after it is not thrown away', norm(spoil((d, l) => write(d, [l[0], l[1], 'rubbish', l[3]]))), ['gap', Object.entries({ a: 1, list: ['last'] }).sort()])
  same('engine: the log alone gone: the last whole record', norm(spoil((d) => fs.rmSync(path.join(d, 'steps.log')))), ['whole', Object.entries({ a: 1, list: [] }).sort()])
  same('engine: both damaged: it says so', spoil((d) => { write(d, ['x']); fs.writeFileSync(path.join(d, 'job.json'), 'x') }).what, 'lost')
  s.close()

  // A full disk, simulated: a few bytes still go, the rest does not.
  const f = Journal.create<Rec>(fresh('full'), { a: 0, list: [] })
  const full = (fd: number, text: string): void => {
    // What is written over in place needs no room.
    if (/^stopped/.test(text)) return real.write(fd, text)
    real.write(fd, text.slice(0, 12))
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
  }
  const size = fs.statSync(path.join(f.dir, 'steps.log')).size
  journalIo.write = full
  let refused = false
  try { f.change({ a: 1 }) } catch { refused = true }
  same('engine: on a full disk a change is refused, nothing has changed, and no half line is left', [refused, f.value.a, f.n, fs.statSync(path.join(f.dir, 'steps.log')).size], [true, 0, 0, size])
  usual()
  f.change({ a: 2 })
  f.close()
  same('engine: with room again it goes on', [open(f.dir).what, JSON.parse(open(f.dir).rec).a], ['whole', 2])
  // The line reached the disk and only then something went wrong, and it could not be taken back: the next one replaces it.
  const g = Journal.create<Rec>(fresh('ghost'), { a: 0, list: [] })
  fs.appendFileSync(path.join(g.dir, 'steps.log'), (() => {
    const t = Journal.create<Rec>(fresh('ghost'), { a: 0, list: [] })
    t.change({ a: 7 })
    t.close()
    return '\n' + fs.readFileSync(path.join(t.dir, 'steps.log'), 'utf8').trim().split(/\n+/)[1] + '\n'
  })())
  g.change({ a: 8 })
  same('engine: a change that was refused but got to the disk is replaced by the next', JSON.parse(open(g.dir).rec).a, 8)
  g.close()

  const jobs = new Jobs(fresh('jobs'))
  journalIo.write = full
  const no = jobs.make({ chatId: 'c1', title: 'Shop', rights: RIGHTS })
  same('engine: a job that cannot be written is not made, and leaves nothing', [no.ok, jobs.list().length, fs.existsSync(jobs.dir) ? fs.readdirSync(jobs.dir).length : 0], [false, 0, 0])
  usual()
  jobs.dispose()
}

/** A scanner, the search index or a backup holds a file: for a moment, for seconds, for ever. */
async function heldFiles(c: Ctx): Promise<void> {
  const { check, same } = c
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const held = (): never => { throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }) }
  /** What a start after a crash at this moment would find. */
  const crash = (dir: string): { what: string; rec: Rec | null; files: string[] } => {
    const copy = fresh('crash')
    fs.cpSync(dir, copy, { recursive: true })
    const now = { ...journalIo }
    usual()
    const f = Journal.open<Rec>(copy)
    const found = f.what === 'whole' || f.what === 'gap' ? f.journal : null
    found?.close()
    Object.assign(journalIo, now)
    return { what: f.what, rec: found?.value ?? null, files: fs.readdirSync(copy).sort() }
  }
  // How long the app's own thread is made to stand still, whatever this computer is doing.
  const nap = Atomics.wait
  let slept = 0
  let most = 0
  const calls = (what: () => void): void => { slept = 0; what(); most = Math.max(most, slept) }
  Atomics.wait = ((a: Int32Array, i: number, v: number, ms = 0) => { slept += ms; return nap(a, i, v, ms) }) as typeof Atomics.wait
  const long = patience.long
  try {
    // Every rename fails for five seconds, from before the job is made.
    const free = Date.now() + 5000
    let failed = 0
    journalIo.rename = (from, to) => (Date.now() < free ? (failed++, held()) : real.rename(from, to))
    const dir = fresh('held')
    let j!: Journal<Rec>
    calls(() => { j = Journal.create<Rec>(dir, { a: 0, list: [] }) })
    const list: string[] = []
    let wrong = 0
    for (let a = 1; Date.now() < free - 300; a++) {
      list.push(`${a}`)
      calls(() => j.change({ a, list: [...list] }))
      // Long enough to be made short: at once in the first half, beside the app in the second.
      ;(j as unknown as { bytes: number }).bytes = 1e9
      if (Date.now() < free - 2800) calls(() => j.save())
      if (a % 10 === 0) {
        const got = crash(dir)
        if (got.what !== 'whole' || got.rec?.a !== a || got.rec.list.length !== a) wrong++
      }
      await wait(25)
    }
    same('engine: every rename fails for five seconds: nothing throws, and a crash at any moment of it loses nothing', [failed > 10, wrong, list.length > 20, await j.sure()], [true, 0, true, true])
    await c.until('it is tidied up', () => !fs.readdirSync(dir).some((f) => /\.(?:tmp|new)$/.test(f)) && fs.existsSync(path.join(dir, 'job.json')) && fs.readFileSync(path.join(dir, 'steps.log'), 'utf8').trim().split(/\n+/).length < list.length, 15_000)
    check('engine: once it is let go the log is short again and job.json is there', true)
    j.close()
    same('engine: and it reads back whole', [crash(dir).what, crash(dir).rec?.list.length], ['whole', list.length])
    usual()

    // The log itself is held and nothing else.
    const one = fresh('held')
    const k = Journal.create<Rec>(one, { a: 0, list: [] })
    const log = fs.statSync(path.join(one, 'steps.log')).ino
    journalIo.write = (fd, text) => (fs.fstatSync(fd).ino === log ? held() : real.write(fd, text))
    calls(() => k.change({ a: 1 }))
    calls(() => k.change({ a: 2, list: ['x'] }))
    const second = crash(one)
    same('engine: the log is held: the change is on the disk all the same, a crash loses nothing, and one file is left after the next start', [k.written, second.what, second.rec, second.files], [true, 'whole', { a: 2, list: ['x'] }, ['job.json', 'steps.log', 'stop']])
    usual()
    k.change({ a: 3 })
    same('engine: let go, it goes on in the first file, in the right order', crash(one).rec?.a, 3)
    k.close()

    // Nothing in the folder can be written for a while.
    const all = fresh('held')
    const m = Journal.create<Rec>(all, { a: 0, list: [] })
    journalIo.write = held
    calls(() => m.change({ a: 1 }))
    calls(() => m.change({ a: 2, list: ['y'] }))
    let sure: boolean | null = null
    void m.sure().then((x) => (sure = x))
    await wait(150)
    same('engine: nothing can be written: it counts, but whoever has to be sure waits, and a crash finds the state before', [m.value.a, m.written, sure, crash(all).rec?.a], [2, false, null, 0])
    usual()
    await c.until('it is written', () => sure !== null, 5000)
    same('engine: let go, all of it is written by itself, in the right order', [sure, crash(all).what, crash(all).rec], [true, 'whole', { a: 2, list: ['y'] }])
    m.close()

    // And for ever. The job says so, nothing new starts, Stop holds, and it goes on once the disk is back.
    patience.long = 400
    const heard: (string | undefined)[] = []
    const chat = { id: 'c1', cwd: root, title: 'Shop', permission: 'auto', agents: [], sessions: {} } as never
    const engine = new Engine(true, engineHost({ dataDir: fresh('for-ever'), chat: () => chat, chats: () => [chat], rights: () => RIGHTS, emit: (ev) => { if (ev.type === 'job') heard.push(ev.job?.unsaved) } }))
    engine.start()
    const job = engine.jobFor('c1')!
    journalIo.write = held
    const before = engine.jobs.set(job.id, { did: 1 }).ok
    await c.until('it says so', () => heard.some(Boolean), 5000)
    const now = await engine.api.jobOf('c1')
    same('engine: held for ever: the first change still counts, then none, nothing new may start, and the job says it in plain words', [before, engine.jobs.set(job.id, { did: 2 }).ok, typeof engine.may(job.id), await engine.jobs.sure(job.id), /cannot be written down/.test(now?.unsaved || '')], [true, false, 'string', false, true])
    const ok = engine.jobs.stop(job.id, 'You stopped it.')
    same('engine: Stop holds even then', [ok, engine.jobs.get(job.id)?.state], [false, 'stopped'])
    usual()
    await c.until('it is written', () => engine.jobs.written(job.id) && !engine.jobs.stuck(job.id), 8000)
    await c.until('and said', () => heard.at(-1) === undefined, 5000)
    // The very moment something is written again, not two seconds later.
    const later = Journal.open<{ state: string; did: number }>(path.join(engine.jobs.dir, job.id))
    same('engine: the disk is back: what was decided is on it, and the sentence is gone', later.what === 'whole' && [later.journal.value.state, later.journal.value.did], ['stopped', 1])
    engine.dispose()
    patience.long = long

    // What a crash leaves beside the log.
    const src = fresh('left')
    const l = Journal.create<Rec>(src, { a: 0, list: [] })
    const old = fs.readFileSync(path.join(src, 'steps.log'), 'utf8')
    l.change({ a: 1 })
    l.change({ a: 2 })
    l.flush()
    const left = (what: (dir: string) => void): [string, number | undefined, string[]] => {
      const at = fresh('left')
      fs.cpSync(src, at, { recursive: true })
      what(at)
      const r = crash(at)
      return [r.what, r.rec?.a, r.files.filter((f) => /tmp|new|more/.test(f))]
    }
    const damaged = (at: string): void => { fs.writeFileSync(path.join(at, 'steps.log'), 'x'); fs.rmSync(path.join(at, 'job.json')) }
    const whole = fs.readFileSync(path.join(crashed(src), 'steps.log'), 'utf8')
    same('engine: a start with something left beside the log: an older one changes nothing, a half one neither, a whole one stands in for a damaged log', [
      left((at) => fs.writeFileSync(path.join(at, 'steps.log.new'), old)),
      left((at) => fs.writeFileSync(path.join(at, 'steps.log.tmp'), whole.slice(0, 40))),
      left((at) => { damaged(at); fs.writeFileSync(path.join(at, 'steps.log.new'), whole) }),
      left((at) => { damaged(at); fs.writeFileSync(path.join(at, 'steps.log.tmp'), whole) }),
      left((at) => { fs.rmSync(path.join(at, 'job.json')); fs.renameSync(path.join(at, 'steps.log'), path.join(at, 'steps.log.tmp')) })[0],
    ], [['whole', 2, []], ['whole', 2, []], ['whole', 2, []], ['whole', 2, []], 'none'])
    // Held while the app starts: "not there" would lose the job without a word.
    let tries = 0
    journalIo.read = (file) => (/steps\.log$/.test(file) && ++tries < 5 ? held() : real.read(file))
    const slow = Journal.open<Rec>(src)
    journalIo.read = held
    const never = Journal.open<Rec>(src)
    usual()
    same('engine: a record held while the app starts is waited for, and never taken for "there is none"', [slow.what === 'whole' && slow.journal.value.a, never.what], [2, 'lost'])
    l.close()
    check('engine: in all of this the app’s own thread never stood still for longer than a few milliseconds', most <= 12, `${most} ms`)
  } finally {
    usual()
    patience.long = long
    Atomics.wait = nap
  }
}
/** The folder as a start leaves it: one whole line. */
function crashed(dir: string): string {
  const copy = fresh('one')
  fs.cpSync(dir, copy, { recursive: true })
  const f = Journal.open<Rec>(copy)
  if (f.what === 'whole') f.journal.close()
  return copy
}

/** A process of its own, ended by the system while it writes: twelve times, and each goes on where the last one was cut. */
async function killedForReal(c: Ctx): Promise<void> {
  const bundle = path.join(root, 'child.mjs')
  execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/engine10-child.ts'), '--platform', 'node', '--format', 'esm', '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
  const one = (dir: string, after: number): Promise<number> =>
    new Promise((done, no) => {
      const p = spawn(process.execPath, [bundle, dir], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      let err = ''
      p.stdout.on('data', (d: Buffer) => {
        if (!out) setTimeout(() => p.kill('SIGKILL'), after)
        out += d
      })
      p.stderr.on('data', (d: Buffer) => { err += d })
      p.on('error', no)
      p.on('close', () => (err ? no(new Error(err)) : done(Number(out.slice(0, out.lastIndexOf('\n')).split('\n').at(-1)))))
    })
  const seen: string[] = []
  await Promise.all([1, 2, 3].map(async (k) => {
    const dir = fresh('real')
    for (let i = 0; i < 4; i++) {
      const said = await one(dir, 15 + i * 23 + k * 7)
      const f = Journal.open<{ count: number }>(dir)
      const got = f.what === 'whole' ? f.journal.value.count : -1
      if (f.what === 'whole') f.journal.close()
      // It may have been cut between the change and saying so.
      if (!(said > 0) || got < said || got > said + 1) seen.push(`${k}.${i}: said ${said}, there ${got}`)
    }
  }))
  c.same('engine: a process killed by the system while it writes, twelve times: all it had said is there, at most one more', seen, [])
}

// ───────────── states ─────────────

const STATES: JobState[] = ['working', 'waiting', 'paused', 'ready', 'taken', 'stopped']
/** Written out a second time on purpose: from, to, who. Everything that is not here is refused. */
const ALLOWED = new Set([
  'working>waiting engine', 'working>ready engine', 'working>paused person', 'working>paused engine', 'working>stopped person', 'working>stopped engine',
  'waiting>waiting engine', 'waiting>working person', 'waiting>working engine', 'waiting>ready engine', 'waiting>paused person', 'waiting>paused engine', 'waiting>stopped person', 'waiting>stopped engine',
  'paused>working person', 'paused>stopped person', 'paused>stopped engine',
  'ready>working person', 'ready>taken person', 'ready>stopped person', 'ready>stopped engine',
])
/** The way into each state from a new job. */
const WAY: Record<JobState, (jobs: Jobs, id: string) => void> = {
  working: () => {},
  waiting: (j, id) => void j.go(id, 'waiting', 'engine', { waiting: { on: 'command', what: 'the build' } }),
  paused: (j, id) => void j.go(id, 'paused', 'person', { why: 'You paused it.' }),
  ready: (j, id) => void j.go(id, 'ready', 'engine', { open: { tasks: 0, runs: 0 } }),
  taken: (j, id) => { WAY.ready(j, id); j.go(id, 'taken', 'person') },
  stopped: (j, id) => void j.stop(id),
}

function states(c: Ctx): void {
  const { check, same } = c
  const jobs = new Jobs(fresh('states'))
  const wrong: string[] = []
  let tried = 0
  for (const from of STATES) for (const to of STATES) for (const who of ['person', 'engine'] as Mover[]) {
    const r = jobs.make({ chatId: `c${++tried}`, title: 'Shop', rights: RIGHTS })
    if (!r.ok) throw new Error(r.why)
    const { id } = r.job
    WAY[from](jobs, id)
    if (jobs.get(id)?.state !== from) wrong.push(`never got to ${from}`)
    if (to === 'stopped') {
      jobs.stop(id)
      // Stop needs no leave from anyone. Only what was taken stays taken.
      if (jobs.get(id)?.state !== (from === 'taken' ? 'taken' : 'stopped')) wrong.push(`${from}>stopped`)
      continue
    }
    const went = jobs.go(id, to, who, { waiting: { on: 'refill', what: 'Ada’s account' }, open: { tasks: 0, runs: 0 } })
    const now = jobs.get(id)!
    const may = ALLOWED.has(`${from}>${to} ${who}`) || (from === to && from !== 'waiting')
    if (went.ok !== may || now.state !== (may ? to : from) || (!went.ok && !/^[A-Z].*\.$/.test(went.why))) wrong.push(`${from}>${to} ${who}: ${went.ok}`)
    if (!!now.waiting !== (now.state === 'waiting') || !!now.endedAt !== (now.state === 'taken' || now.state === 'stopped')) wrong.push(`${from}>${to} ${who}: its fields`)
  }
  same(`engine: each of ${tried} changes of state is allowed or refused as written down, and a refusal says why`, wrong, [])
  const at = jobs.make({ chatId: 'ready', title: 'Shop', rights: RIGHTS })
  if (!at.ok) return
  const { id } = at.job
  const ready = (open = { tasks: 0, runs: 0 }): string => { const r = jobs.go(id, 'ready', 'engine', { open }); return r.ok ? 'ready' : r.why }
  const point = (state: Job['points'][number]['state']): void => void jobs.set(id, { points: [{ id: 'p1', text: 'The page opens', by: 'agent', state }] })
  same('engine: not ready while a task, a command, a part or a point is open; one that could not be checked may stay',
    [
      ready({ tasks: 2, runs: 0 }), ready({ tasks: 0, runs: 1 }),
      ...(['open', 'claimed', 'failed'] as const).map((s) => (point(s), ready())),
      (point('unchecked'), jobs.set(id, { parts: [{ taskId: 't1', branch: 'b', state: 'clash' }] }), ready()),
      (jobs.set(id, { parts: [{ taskId: 't1', branch: 'b', state: 'joined' }] }), ready()),
    ],
    ['2 tasks are not finished.', '1 command is still running.', '1 point is not proven yet.', '1 point is not proven yet.', '1 point is not proven yet.', '1 part is not in the result yet.', 'ready'])
  check('engine: without knowing what is open, nothing is called ready', !jobs.go(jobs.of('c1')?.id || '', 'ready', 'engine').ok && notReady({ points: [], parts: [] }, { tasks: 0, runs: 0 }) === null)
  const first = jobs.make({ chatId: 'one', title: 'Shop', rights: RIGHTS })
  const second = jobs.make({ chatId: 'one', title: 'Another', rights: RIGHTS })
  same('engine: a chat has one open job', first.ok && second.ok && first.job.id === second.job.id, true)
  jobs.dispose()
}

function rights(c: Ctx): void {
  const { check, same } = c
  const levels: PermissionLevel[] = ['ask', 'edits', 'auto', 'full']
  const wrong = levels.flatMap((a, i) => levels.filter((b, k) => lowerLevel(a, b) !== levels[Math.min(i, k)]).map((b) => `${a}/${b}`))
  same('engine: of two access levels the lower one holds, whichever is the job’s', wrong, [])
  same('engine: a level nobody knows is the lowest', lowerLevel('root' as PermissionLevel, 'full'), 'ask')
  const now = (more: Partial<Rights>): Rights | string => rightsNow(RIGHTS, { ...RIGHTS, ...more })
  same('engine: full access given to the chat later is not the job’s', now({ permission: 'full' }), RIGHTS)
  same('engine: access taken away counts at once', (now({ permission: 'ask' }) as Rights).permission, 'ask')
  same('engine: an account that came later is not brought in; one that left is out', (now({ accounts: ['b', 'c'] }) as Rights).accounts, ['b'])
  same('engine: the smaller of two folders holds, however it is written', [now({ folder: 'c:/work/shop/web' }), now({ folder: 'C:\\work' }), now({ folder: 'c:/WORK/shop/' })].map((r) => (r as Rights).folder), ['c:/work/shop/web', 'C:\\work\\shop', 'c:/WORK/shop/'])
  check('engine: another folder, a folder whose name only begins the same, or none of the accounts: nothing starts',
    [now({ folder: 'C:\\work\\shop-2' }), now({ folder: 'D:\\else' }), now({ accounts: ['z'] })].every((r) => typeof r === 'string'))
  same('engine: capital letters count where the system counts them', typeof rightsNow({ ...RIGHTS, folder: '/home/a/Shop' }, { ...RIGHTS, folder: '/home/a/shop' }), 'string')
}

// ───────────── Stop ─────────────

function stopping(c: Ctx): void {
  const { check, same } = c
  const dir = fresh('stop')
  const again = (): Jobs => { const j = new Jobs(dir); j.load(); return j }
  const jobs = again()
  const make = (chatId: string): string => { const r = jobs.make({ chatId, title: 'Shop', rights: RIGHTS }); if (!r.ok) throw new Error(r.why); return r.job.id }
  const a = make('a')
  jobs.stop(a, 'You stopped it.')
  const after = [jobs.go(a, 'working', 'person'), jobs.go(a, 'paused', 'engine'), jobs.set(a, { title: 'x' }), jobs.add(a, 'runs', 'r1')].map((r) => r.ok)
  same('engine: once stopped, nothing changes a job, not even its title', [after, jobs.get(a)?.title, jobs.get(a)?.why], [[false, false, false, false], 'Shop', 'You stopped it.'])

  // The app dies at every moment of a Stop.
  let bad = 0
  let moments = 0
  for (let at = 1; at < 30; at++) {
    const id = make(`k${at}`)
    let count = 0
    let marked = false
    let dead = false
    journalIo.step = (what) => {
      if (what === 'after the stop') marked = true
      if (++count === at) { dead = true; throw new Killed() }
    }
    try { jobs.stop(id) } catch (e) { if (!(e instanceof Killed)) throw e }
    usual()
    if (!dead) break
    moments++
    const later = new Jobs(dir)
    later.load()
    const { state, endedAt } = later.get(id)!
    if (state !== (marked ? 'stopped' : 'working') || (marked && !endedAt)) bad++
    later.dispose()
  }
  same('engine: the app killed at any moment of a Stop: from its first write on, the job stays stopped', [bad, moments > 3], [0, true])

  // A full disk, and a record that says otherwise afterwards.
  const b = make('b')
  journalIo.write = (fd, text) => {
    if (/^stopped/.test(text)) return real.write(fd, text)
    throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
  }
  const saved = jobs.stop(b)
  usual()
  const late = again()
  same('engine: Stop on a full disk is written all the same, and holds after a restart', [saved, jobs.get(b)?.state, late.get(b)?.state], [true, 'stopped', 'stopped'])
  late.dispose()

  // Not even that could be written: it is stopped now, and written as soon as it can be.
  const d = make('d')
  journalIo.write = () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }) }
  const none = jobs.stop(d)
  const held = [jobs.get(d)?.state, jobs.go(d, 'working', 'person').ok]
  usual()
  ;(jobs as unknown as { again(): void }).again()
  const then = again()
  same('engine: a Stop the disk refuses holds at once, and is written when it can be', [none, held, then.get(d)?.state], [false, ['stopped', false], 'stopped'])
  then.dispose()

  // A hole in the record: never on by itself.
  const e = make('e')
  jobs.set(e, { title: 'One' })
  jobs.set(e, { title: 'Two' })
  jobs.dispose()
  const file = path.join(dir, e, 'steps.log')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"One"', '"0ne"'))
  fs.rmSync(path.join(dir, e, 'job.json'))
  const g = again()
  const job = g.get(e)
  same('engine: a job with a hole in its record opens paused, with what is known, and says why', [job?.state, job?.title, /could not be read/.test(job?.why || '')], ['paused', 'Two', true])
  for (const f of ['steps.log', 'job.json']) fs.writeFileSync(path.join(dir, e, f), 'rubbish')
  const h = again()
  check('engine: one that cannot be read at all is left where it is, and the others open', h.get(e) === null && h.lost.includes(e) && fs.existsSync(file) && h.get(a)?.state === 'stopped')
  g.dispose()
  h.dispose()
}

// ───────────── what 9.0 left ─────────────

const start = async (dataDir: string, engine: boolean, emit: (ev: HubEvent) => void = () => {}): Promise<Hub> => {
  const hub = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit, engine })
  await hub.start()
  return hub
}
const team = async (hub: Hub): Promise<void> => {
  for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
  await hub.accounts.refresh()
}
const json = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T

async function fromBefore(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fresh('before')
  const old = await start(dir, false)
  await team(old)
  const chats: Record<string, Chat> = {}
  for (const name of ['goal', 'paused', 'blocked', 'met', 'cut', 'plain']) chats[name] = old.createChat({ cwd: c.work, title: `Shop ${name}` })
  await old.dispose()
  const file = path.join(dir, 'chats.json')
  // As 9.0 leaves them on disk when it is closed hard in the middle of work.
  const goal = (status: string): object => ({ id: `g-${status}`, cause: ['u1'], text: `The ${status} shop works`, doneWhen: 'the tests pass', status, round: 2, maxRounds: 12, check: 'fresh', createdAt: 1000, log: [] })
  const list = json<(Chat & { goal?: object })[]>(file)
  for (const [name, status] of [['goal', 'active'], ['paused', 'paused'], ['blocked', 'blocked'], ['met', 'met']]) list.find((x) => x.id === chats[name].id)!.goal = goal(status) as never
  const [lead, mate] = json<Account[]>(path.join(dir, 'accounts.json'))
  const task = (id: string, status: string): object => ({ id, chatId: chats.cut.id, title: 'Prices', brief: 'Collect the prices.', from: lead.id, to: mate.id, status, createdAt: 1000 })
  fs.mkdirSync(path.join(dir, 'chats', chats.cut.id), { recursive: true })
  fs.writeFileSync(path.join(dir, 'chats', chats.cut.id, 'tasks.json'), JSON.stringify([task('t1', 'done'), task('t2', 'running'), task('t3', 'queued')]))
  for (const f of fs.readdirSync(dir)) if (/^chats\.json\./.test(f)) fs.rmSync(path.join(dir, f))
  fs.writeFileSync(file, JSON.stringify(list))
  const twin = fresh('before-off')
  fs.cpSync(dir, twin, { recursive: true })

  const without = await start(twin, false)
  const said: HubEvent[] = []
  const hub = await start(dir, true, (ev) => void said.push(ev))
  await c.pause(300)
  const of = (h: Hub, name: string): Job | null => h.engine.jobs.of(chats[name].id)
  same('engine: 9.0’s open goals and cut-short tasks are paused jobs; a goal that was met and a plain chat are none',
    Object.keys(chats).map((name) => of(hub, name)?.state ?? null), ['paused', 'paused', 'paused', null, 'paused', null])
  const g = of(hub, 'goal')
  same('engine: the goal’s words are its title, and "done when" its first point', [g?.title, g?.why, g?.points, g?.cause], ['The active shop works', FROM_BEFORE, [{ id: 'p1', text: 'the tests pass', by: 'person', state: 'open' }], ['u1']])
  same('engine: the tasks that were cut short are named, the finished one is not', of(hub, 'cut')?.tasks, ['t2', 't3'])
  check('engine: nothing starts by itself', !hub.chats.size || [...hub['sessions'].values()].every((s: AgentSession) => !s.busy && !s.state.queued))
  same('engine: a paused job goes on by the person’s press only', [hub.engine.jobs.go(g!.id, 'working', 'engine').ok, typeof hub.engine.may(g!.id)], [false, 'string'])
  check('engine: the window hears of them', said.filter((ev) => ev.type === 'job').length === 4)
  await Promise.all([hub.dispose(), without.dispose()])
  // The very same files as without the engine, whatever it wrote of its own.
  const plain = (at: string, rel: string): string => fs.readFileSync(path.join(at, rel), 'utf8').replace(/"(updatedAt|finishedAt|at|ts|checkedAt)":\d+/g, '"$1":0').replace(/"id":"n[0-9a-f]{12}"/g, '"id":"n"')
  const files = ['chats.json', `chats/${chats.cut.id}/tasks.json`]
  same('engine: 9.0’s own files are as 9.0 itself would leave them', files.filter((f) => plain(dir, f) !== plain(twin, f)), [])
  check('engine: off, not one file of it is made', !fs.existsSync(path.join(twin, 'jobs')))

  // Once only: what was stopped or deleted since does not come back.
  const second = await start(dir, true)
  second.engine.jobs.stop(of(second, 'goal')!.id)
  await second.deleteChat(chats.paused.id)
  await second.dispose()
  const third = await start(dir, true)
  same('engine: brought over once: a stopped one stays stopped, a deleted chat’s folder is gone',
    [of(third, 'goal'), third.engine.jobs.lastOf(chats.goal.id)?.state, third.engine.jobs.list().length, fs.readdirSync(path.join(dir, 'jobs')).filter((f) => f.includes(chats.paused.id))], [null, 'stopped', 3, []])
  await third.dispose()

  // The first start itself is killed after its first job.
  const half = new Jobs(fresh('half'))
  let made = 0
  const before = (): { chatId: string; title: string; tasks: string[]; rights: Rights }[] => ['x', 'y', 'z'].map((chatId) => ({ chatId, title: chatId, tasks: ['t1'], rights: RIGHTS }))
  journalIo.step = (what) => { if (what === 'after the rename to steps.log' && ++made === 2) throw new Killed() }
  try { half.moveUp(before) } catch (e) { if (!(e instanceof Killed)) throw e }
  usual()
  const next = new Jobs(half.dir)
  next.load()
  next.moveUp(before)
  same('engine: a first start cut short in the middle brings the rest over the next time, each once', next.list().map((j) => [j.chatId, j.state]).sort(), [['x', 'paused'], ['y', 'paused'], ['z', 'paused']])
  half.dispose()
  next.dispose()
}

// ───────────── off, and the hooks ─────────────

async function off(c: Ctx): Promise<void> {
  const { check, same } = c
  check('engine: it is off in the app, and the whole run of the scripted team left nothing of it', !c.hub.engine.on && !fs.existsSync(path.join(c.dataDir, 'jobs')))
  const chat = c.hub.createChat({ cwd: c.work, title: 'Shop' })
  const s = c.hub['session'](chat, c.lead)
  const api = c.hub.engine.api
  same('engine: off, no tool is offered, no limit or account changes, and every press says it is not ready',
    [
      c.hub.engine.tools(s), c.hub.engine.agents(chat, 7), c.hub.engine.mayUse(chat, c.lead), c.hub.engine.awake, c.hub.engine.jobFor(chat.id), await api.jobOf(chat.id),
      ...(await Promise.all([api.jobHandOver('x'), api.jobHandBack('x'), api.jobResume('x'), api.jobStop('x'), api.jobTake('x'), api.jobSetPoint('x', {}), api.jobAnswer('x', 'y', 'z'), api.runStop('x'), api.runFirst('x'), api.runLook('x', true)])).map((r) => r.ok),
    ],
    [[], 7, true, false, null, null, ...Array(10).fill(false)])
  await c.hub.deleteChat(chat.id)
}

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[] = []
  gone = false
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void {
    this.heard.push(i.text)
    this.say({ type: 'session', sessionId: 'demo' })
  }
  finish(text: string): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

/** What parts A, C and D will do, each hook by a stand-in. */
async function hooks(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fresh('hooks')
  const events: HubEvent[] = []
  const hub = await start(dir, true, (ev) => void events.push(ev))
  await team(hub)
  const chat = hub.createChat({ cwd: c.work, title: 'Northwind shop' })
  const lead = hub['lead'](chat)!
  const [x, y] = hub.accounts.accounts.filter((a) => a.enabled && a.id !== lead.id && a.provider !== 'gemini' && a.provider !== 'operator')
  let tools: TeamTool[] = []
  hub.engine.use({ runs: undefined })
  tools = hub.engine.tools(hub['session'](chat, lead))
  same('engine: a tool whose part is not there is not offered', tools.map((t) => t.name), ['job'])
  const points = await tools[0].run({ do: 'read' })
  check('engine: the points of a job are there from the start', points.text !== NOT_READY, points.text)
  // A stand-in for the part behind the commands, which has checks of its own.
  const no = async (): Promise<{ text: string; isError: boolean }> => ({ text: NOT_READY, isError: true })
  let offered = true
  hub.engine.use({ runs: { run: no, runs: no, open: () => 0, offered: () => offered } as unknown as RunsPart })
  tools = hub.engine.tools(hub['session'](chat, lead))
  same('engine: with its part, each of the tools goes to it',
    [tools.map((t) => t.name), await Promise.all(tools.slice(0, 2).map((t) => t.run({ command: 'npm test', what: 'Tests' })))], [['run', 'runs', 'job'], Array(2).fill({ text: NOT_READY, isError: true })])
  offered = false
  same('engine: an agent whose commands have to stay in its own sandbox gets no `run`', hub.engine.tools(hub['session'](chat, lead)).map((t) => t.name), ['job'])
  offered = true

  // What a program really gets, from the hub's own hand.
  const gpt = hub.accounts.accounts.find((a) => a.enabled && a.provider === 'chatgpt')!
  const handed = (h: Hub, at: Chat): string[] => {
    const given: string[] = []
    const was = h['toolServer'].register
    h['toolServer'].register = (_key: string, list: TeamTool[]) => { given.push(...list.map((t) => t.name)); return 'http://127.0.0.1:1/x' }
    try { h.buildRuntime(h['session'](at, h.accounts.get(gpt.id) || c.hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!)).dispose() } finally { h['toolServer'].register = was }
    return given.filter((x) => x === 'run' || x === 'runs' || x === 'job' || x === 'roster')
  }
  const plain = c.hub.createChat({ cwd: c.work, title: 'Shop' })
  same('engine: a program is handed the three tools with the engine on, and none of them with it off', [handed(hub, chat), handed(c.hub, plain)], [['roster', 'run', 'runs', 'job'], ['roster']])
  // They follow the rules of the light start (light10): `runs` begins as a name on Claude until there is a command to look at.
  const onClaude = hub.accounts.accounts.find((a) => a.enabled && a.provider === 'claude')!
  const quiet = hub.createChat({ cwd: c.work, title: 'Light' })
  const s0 = hub['session'](quiet, onClaude)
  hub.contextInDemo = true
  const byName = (): string[] => hub['givenTo'](s0, hub['everyTool'](s0)).filter((t) => t.rare && ['run', 'runs', 'job'].includes(t.name)).map((t) => t.name)
  const first = [byName(), hub.engine.jobOf(quiet.id)]
  const own = hub.engine.jobFor(quiet.id)!
  hub.engine.jobs.add(own.id, 'runs', 'r1')
  same('engine: on Claude `runs` begins as a name and is at hand once a command was started; looking makes no job', [first, byName()], [[['runs'], null], []])
  hub.contextInDemo = false
  await hub.deleteChat(quiet.id)
  await c.hub.deleteChat(plain.id)

  hub.buildRuntime = (s: AgentSession) => new Fake(s)
  const program = (a: Account): Fake => programs.get(`${chat.id}:${a.id}`)!
  const seen: string[] = []
  const hold = { task: true, next: true, goesOn: true }
  const part: EnginePart = {
    task: (t) => void seen.push(`${t.id} ${t.status}`),
    holdTask: (t) => t.to === y.id && hold.task,
    holdNext: () => hold.next,
    step: (_s, ev) => { if (ev.type === 'tool-start') seen.push(`step ${ev.name}`) },
    turnStart: (s) => void seen.push(`start ${s.account.id === lead.id ? 'lead' : 'mate'}`),
    turnEnd: (s) => s.account.id === x.id && hold.goesOn,
    shell: (_s, call) => (call.background ? 'Use run for this.' : undefined),
    stopped: (job) => {
      const kept = fs.readFileSync(path.join(dir, 'jobs', job.id, 'stop'), 'utf8')
      seen.push(`stopped ${job.state} ${/^stopped/.test(kept)} ${hub['session'](chat, lead).busy}`)
    },
    agentStopped: () => void seen.push('agent stopped'),
    folders: () => [{ dir: path.join(dir, 'result'), why: 'a job' }],
    agents: () => 2,
  }
  hub.engine.use({ join: part as JoinPart })
  // One part with a fault in it.
  hub.engine['parts'].unshift({ task: () => { throw new Error('a fault') }, turnEnd: () => { throw new Error('a fault') } })
  await hushed(async () => {
    hub.send({ chatId: chat.id, to: lead.id, text: 'Build the Northwind shop and check every price in it.' })
    await c.until('the lead has it', () => !!program(lead)?.heard.length)
    const job = hub.engine.jobFor(chat.id, ['u1'])!
    check('engine: a job is made when it is needed, with the chat’s rights', job.state === 'working' && job.rights.permission === chat.permission && job.rights.accounts.includes(x.id) && hub.engine.awake)
    const give = (to: Account, title: string, more = {}): Task => {
      hub['assign'](chat, lead, { to: to.name, title, brief: `${title}. Say what you find.`, worktree: false, ...more })
      return hub.tasksOf(chat.id).find((t) => t.title === title)!
    }
    const a = give(x, 'Collect the prices')
    const b = give(y, 'Write the page', { after: [a.id] })
    const other = give(y, 'Draw the sign')
    await c.until('the mate has it', () => !!program(x)?.heard.length)
    program(x).say({ type: 'tool-start', id: 's1', name: 'Bash', input: { command: 'npm test' } })
    same('engine: the shell hook turns a command away with words, and lets the others through', [program(x).host.shell?.({ command: 'npm run dev', background: true }), program(x).host.shell?.({ command: 'ls', background: false })], ['Use run for this.', undefined])
    same('engine: a task that is held does not start; its part starts it when there is room', [other.status, !!program(y)], ['queued', false])
    hold.task = false
    hub.engine.host.begin(chat.id, other.id)
    await c.until('it starts', () => !!program(y)?.heard.length)
    check('engine: and then it goes to its owner', program(y).heard[0].includes('Draw the sign') && other.status === 'running')

    program(x).finish('The tests still run.')
    same('engine: a reply that ends while its command runs leaves the task open, and nobody is told that it is over', [a.status, a.holding, program(lead).heard.length], ['running', true, 1])
    hold.goesOn = false
    const before = program(x).heard.length
    same('engine: the wake reaches the one who waits, for that task', [hub.engine.host.wake({ chatId: chat.id, agentId: x.id }, 'The tests ended with code 0.', { taskId: a.id }), program(x).heard.length - before, program(x).heard.at(-1)?.includes('code 0'), a.holding], [true, 1, true, false])
    program(x).finish('Outcome: done. All prices are in.')
    same('engine: its report closes it, but what waits for it is held until the part lets it go', [a.status, b.status, b.waitingOn], ['done', 'queued', [a.id]])
    hold.next = false
    hub.engine.host.next(chat.id, a.id)
    program(y).finish('Outcome: done. The sign is drawn.')
    await c.until('the next one starts', () => b.status === 'running')
    check('engine: then it starts, with the report it waited for', program(y).heard.at(-1)!.includes('All prices are in'))
    check('engine: every change of a task and every step is heard, whatever another part does wrong', ['t1 queued', 't1 running', 't1 done', 'step Bash', 'start lead', 'start mate'].every((w) => seen.includes(w)), seen.join(', '))
    same('engine: the limit of agents is the computer’s when that is less', hub.agentCap(chat), 2)
    check('engine: its folders are not cleaned up', hub['foldersInUse']().some((f) => f.why === 'a job'))

    const strange = { ...y, id: 'later' } as Account
    same('engine: an account that was not there at the start is not brought in by the app', [hub.engine.mayUse(chat, x), hub.engine.mayUse(chat, strange)], [true, false])
    hub.updateChat(chat.id, { permission: 'ask' })
    same('engine: rights are asked anew each time', (hub.engine.may(job.id) as Rights).permission, 'ask')

    await hub.stop(chat.id, y.id)
    same('engine: one agent stopped: the job goes on', [seen.at(-1) === 'agent stopped' || seen.includes('agent stopped'), hub.engine.jobs.get(job.id)?.state], [true, 'working'])
    await hub.stop(chat.id)
    check('engine: Stop is on disk before the first reply is ended', seen.includes('stopped stopped true true'), seen.slice(-6).join(', '))
    same('engine: after a Stop nobody is woken, and the computer may sleep', [hub.engine.host.wake({ chatId: chat.id, agentId: lead.id }, 'Go on.'), hub.engine.awake, hub.engine.jobs.of(chat.id)], [false, false, null])
    const views = events.filter((ev): ev is Extract<HubEvent, { type: 'job' }> => ev.type === 'job')
    await c.until('the window hears of the stop', () => events.some((ev) => ev.type === 'job' && ev.job?.state === 'stopped'))
    check('engine: the window gets a small picture of the job, not its rights or folders', views.length > 0 && !('rights' in views[0].job!) && !JSON.stringify(views).includes(JSON.stringify(job.rights.folder)))
  })
  await hushed(() => hub.dispose())
}
