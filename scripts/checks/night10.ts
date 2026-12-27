// A job that takes six hours, in quick time, through everything that can end it, in random order (10.0, engine/resume.ts).
// The team is scripted and keeps to what a real one does: a lead that hands out five tasks in turn, reads each report and
// asks one question; teammates whose work stays on disk step by step. A fact that is checked is always taken from what the
// programs were really given, never from what the app says about itself. Invented names and throwaway folders only.
//   ENSEMBLE_NIGHTS=200 ENSEMBLE_ONLY="night10" node scripts/auto-test-fast.mjs     (ENSEMBLE_NIGHT=17: that one, told in full, into the file ENSEMBLE_NIGHT_LOG)
//   To look for rare ones: ENSEMBLE_NIGHTS_FROM=1000 (new seeds), ENSEMBLE_NIGHT_SLOW=10 (a slow computer: late timers, a disk that
//   stands still), ENSEMBLE_NIGHT_HARD=0.6 (so many of the crashes lose what was not on the disk yet), ENSEMBLE_NIGHT_DEATHS="crash,all empty"
//   (only these), and ENSEMBLE_ONCE=on, so that a bad night is not tried again.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { pace } from '../../src/main/engine/resume'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { mayStart } from '../../src/shared/job'
import type { Account, Chat, PermissionLevel, Provider } from '../../src/shared/types'
import type { Ctx } from './ctx'

/** So many times faster than a clock: a minute is ten milliseconds. */
const FAST = 6000
const MIN = 60_000 / FAST
const HOUR = 60 * MIN
const LEVELS: PermissionLevel[] = ['ask', 'edits', 'auto', 'full']
const PLAN = [['Prices', []], ['Pictures', []], ['Page', ['Prices', 'Pictures']], ['Checks', ['Page']], ['Texts', ['Page']]] as const
const STEPS = 7

/** One of its own for each part: a part can follow another in the same process while the last apps of that one still close. */
let root = ''
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Numbers that look random and are the same for the same seed. */
function dice(seed: number): () => number {
  let a = (seed + 1) * 0x9e3779b1
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A slow computer, made here and not by load on this one: timers that come late, and a disk that takes its time. Said in
 * thousandths of a second of the clock on the wall, which are minutes of a night. Gives back what puts it right again.
 */
function slow(ms: number, seed: number): () => void {
  if (!ms) return () => undefined
  const rand = dice(seed)
  const was = { timer: globalThis.setTimeout, now: globalThis.setImmediate, sync: {} as Record<string, unknown>, later: {} as Record<string, unknown> }
  // Most come in time, some a little late, and now and then one very late.
  const late = (): number => { const r = rand(); return r < 0.6 ? 0 : r < 0.95 ? rand() * ms : rand() * ms * 8 }
  const stall = new Int32Array(new SharedArrayBuffer(4))
  globalThis.setTimeout = Object.assign(((f: (...a: unknown[]) => void, t?: number, ...a: unknown[]) => was.timer(f, (t || 0) + late(), ...a)) as unknown as typeof setTimeout, { __promisify__: was.timer.__promisify__ })
  globalThis.setImmediate = Object.assign(((f: (...a: unknown[]) => void, ...a: unknown[]) => { const l = rand() < 0.1 ? late() : 0; return l ? was.timer(f, l, ...a) : was.now(f, ...a) }) as unknown as typeof setImmediate, { __promisify__: was.now.__promisify__ })
  const files = fs as unknown as Record<string, (...a: unknown[]) => unknown>
  for (const k of ['writeFileSync', 'renameSync', 'fsyncSync', 'appendFileSync', 'openSync']) { was.sync[k] = files[k]; const f = files[k]; files[k] = (...a) => { if (rand() < 0.02) Atomics.wait(stall, 0, 0, rand() * ms * 5); return f(...a) } }
  const later = fs.promises as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  for (const k of ['writeFile', 'readFile', 'rename', 'stat', 'appendFile', 'open', 'readdir', 'mkdir']) { was.later[k] = later[k]; const f = later[k].bind(fs.promises); later[k] = async (...a) => { const l = rand() < 0.1 ? rand() * ms * 4 : 0; if (l) await new Promise((r) => was.timer(r, l)); return f(...a) } }
  return () => { globalThis.setTimeout = was.timer; globalThis.setImmediate = was.now; Object.assign(files, was.sync); Object.assign(later, was.later) }
}

const DEATHS = ['crash', 'crash', 'closed', 'updated', 'computer', 'sleep', 'network', 'provider', 'empty', 'all empty', 'program', 'sneak', 'newcomer'] as const
type Death = (typeof DEATHS)[number]

let nightsBegun = 0
/** The world outside the app: what is on the disk of the project, what the providers do, what programs were told. */
class Night {
  rand: () => number
  dir: string
  folder: string
  hub!: Hub
  chat!: Chat
  leadId = ''
  life = 0
  offline = 0
  down = new Map<Provider, number>()
  empty = new Map<string, number>()
  steps = new Map<string, number>()
  /** Programs at a task right now. */
  on = new Map<string, Set<Script>>()
  given = new Map<string, number>()
  /** What each lead's own conversation holds, which outlives the app. */
  heard = new Map<string, Set<string>>()
  /** Replies of a lead that ended well, by the report they had been given. */
  read = new Map<string, number>()
  asked = 0
  finished = 0
  most: PermissionLevel = 'auto'
  allowed = new Set<string>()
  wrong: string[] = []
  said: string[] = []
  deaths = 0
  hard = 0
  cuts = 0
  stopped = false
  handed: boolean
  /** Of its own, also when the same night is played many times beside itself. */
  readonly home: string
  began = Date.now()

  constructor(readonly seed: number, readonly loud: boolean) {
    this.rand = dice(seed)
    this.home = path.join(root, `n${seed}-${++nightsBegun}`)
    this.dir = path.join(this.home, 'data-0')
    this.folder = path.join(this.home, 'shop')
    this.handed = this.rand() < 0.75
    fs.mkdirSync(this.folder, { recursive: true })
  }
  tell(what: string): void {
    const line = `${((Date.now() - this.began) / HOUR).toFixed(2)} h  ${what}`
    this.said.push(line)
  }
  bad(what: string): void {
    this.wrong.push(what)
    this.tell(`WRONG: ${what}`)
    if (this.wrong.length === 1 && this.chat) this.tell(`   ${this.facts()}`)
  }
  /** What the engine sees at this moment, for whoever reads why. */
  facts(): string {
    const { hub } = this
    const chat = hub.chats.get(this.chat.id)!
    const id = hub.engine.jobs.lastOf(chat.id)?.id || ''
    const now = hub['chatNow'](chat)
    return JSON.stringify({
      ...now, owed: hub.engine.runs?.owed?.(id), runs: hub.engine.runs?.open(id), lead: hub['lead'](chat)?.name, recovery: chat.recovery, handoff: !!chat.handoff, leadIn: !!chat.leadIn, goal: chat.goal && [chat.goal.status, chat.goal.round, chat.goal.note],
      job: hub.engine.jobs.lastOf(chat.id)?.tasks, tasks: hub.tasksOf(chat.id).map((t) => `${t.id} ${t.title} ${t.status}${t.unsaid ? ' unsaid' : ''}${t.recoveryDismissed ? ' left' : ''} ${t.from}>${t.to}${t.parkedUntil ? ' parked' : ''}`),
      agents: hub['sessionsOf'](chat.id).map((x) => `${x.account.id} ${x.state.phase} q${x.state.queued}${x.busy ? ' busy' : ''} ${x.currentTaskId || ''}${x.unfinished ? ' unfinished' : ''} waits ${(hub['waiting'].get(x.key) || []).length} due ${hub['waitDue'].get(x.key) ?? '-'}: ${x.items.slice(-4).map((i) => i.kind + ('status' in i ? ` ${i.status}` : '') + ('queued' in i && i.queued ? ' queued' : '')).join(', ')}`),
      did: [...this.steps], read: [...this.read], heard: [...this.heard].map(([a, h]) => `${a}: ${[...h].join(' ')}`), asked: this.asked, finished: this.finished,
    })
  }

  async open(computer = false): Promise<void> {
    const hub = new Hub({ dataDir: this.dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine: true })
    this.hub = hub
    let was = ''
    if (this.loud) {
      const go = hub.resumeChat.bind(hub)
      hub.resumeChat = async (id, o) => { const c = hub.chats.get(id)!; const was = JSON.stringify([c.recovery, hub.tasksOf(id).map((t) => `${t.id} ${t.status}`)]); const r = await go(id, o); this.tell(`   resumed ${was} ${JSON.stringify(o)}: ${r}`); return r }
    }
    if (this.loud) for (const step of ['afterTurn', 'check', 'sendResume', 'pauseGoal']) {
      const auto = hub['auto'] as unknown as Record<string, (...a: unknown[]) => unknown>
      const was = auto[step].bind(auto)
      auto[step] = (...a) => { const g = this.chat?.goal; const r = was(...a); this.tell(`   goal ${step}, round ${g?.round} ${g?.status}${typeof r === 'boolean' ? ` ${r}` : ''}`); return r }
    }
    if (this.loud) hub.engine.jobs['changed'] = (j) => { const now = `${j.state} ${j.waiting?.on || ''} did ${j.did || 0}`; if (now !== was) this.tell(`   -> ${was = now}`) }
    const life = ++this.life
    hub.buildRuntime = (s: AgentSession) => new Script(s, this, life)
    hub.engine.host.bootedAfter = () => computer
    await hub.start()
    // The word of the last close decides what is said, not what is done.
    if (this.chat) this.chat = hub.chats.get(this.chat.id)!
  }

  async begin(): Promise<void> {
    fs.mkdirSync(this.dir, { recursive: true })
    await this.open()
    const hub = this.hub
    for (const a of await hub.accounts.discover()) if (a.signedIn && !['operator', 'gemini', 'grok'].includes(a.provider)) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    this.chat = hub.createChat({ cwd: this.folder, title: 'Northwind shop' })
    hub.updateChat(this.chat.id, { permission: 'auto' })
    this.leadId = hub['lead'](this.chat)!.id
    for (const a of hub.accounts.accounts) this.allowed.add(a.id)
    hub.send({ chatId: this.chat.id, to: this.leadId, text: 'Build the Northwind shop: prices, pictures, the page, its texts and the checks.' })
  }

  /** The app is gone in this instant: the disk as it is, and nothing of it goes on. */
  async end(end: 'crash' | 'close', gone: number, computer = false): Promise<void> {
    this.cuts += this.busy()
    this.deaths++
    const old = this.hub
    // Most of a night the last change is older than the half second such a change may take to reach the disk.
    if (end !== 'crash') void old.dispose().catch(() => undefined)
    else {
      old.flushBeforeUpdate()
      // Now and then it is not: half a second is nothing at this speed, so this is up to half an hour of a night.
      if (this.rand() < Number(process.env.ENSEMBLE_NIGHT_HARD || 0.2)) {
        this.hard++
        await sleep(this.rand() * 5)
      }
    }
    const next = path.join(this.home, `data-${this.life}`)
    fs.cpSync(this.dir, next, { recursive: true, filter: (f) => !/cortex|\.sqlite/.test(f) })
    this.life++
    this.on.clear()
    const was = this.dir
    this.dir = next
    void old.dispose().then(() => fs.promises.rm(was, { recursive: true, force: true, maxRetries: 3 })).catch(() => undefined)
    await sleep(this.rand() * gone * MIN)
    const c = this.crashes
    if (c.length > 3 && c.at(-1)! - c.at(-4)! < 3) this.loop = true
    this.crashes = computer || end === 'close' ? [] : [...this.crashes, this.total()]
    await this.open(computer)
  }
  /** Steps of work done so far, at each crash since the last ordinary end. */
  crashes: number[] = []
  /** Four in a row with next to nothing done between them: pausing is right. */
  loop = false
  total(): number {
    return [...this.steps.values()].reduce((a, b) => a + b, 0)
  }
  busy(): number {
    return [...this.on.values()].filter((s) => s.size).length
  }

  async strike(what: Death): Promise<void> {
    this.tell(what)
    const accounts = this.hub.accounts.accounts.filter((a) => this.allowed.has(a.id))
    const until = Date.now() + (5 + this.rand() * 100) * MIN
    if (what === 'crash') return this.end('crash', 30)
    if (what === 'computer') return this.end('crash', 30, true)
    if (what === 'closed') return this.end('close', 60)
    if (what === 'updated') { this.hub.markUpdateRestart(); return this.end('close', 2) }
    if (what === 'sleep') return this.hub.engine.woke()
    if (what === 'network') { this.offline = until; return }
    if (what === 'provider') return void this.down.set(accounts[Math.floor(this.rand() * accounts.length)].provider, until)
    if (what === 'empty') return void this.empty.set(accounts[Math.floor(this.rand() * accounts.length)].id, until)
    if (what === 'all empty') { for (const a of accounts) this.empty.set(a.id, until + this.rand() * 60 * MIN); return }
    if (what === 'program') {
      const some = [...this.on.values()].flatMap((s) => [...s])[0]
      return some?.fail('The program exited with code 1.')
    }
    // Anything but the person's own press: a file, a page, an agent, another part of the app.
    if (what === 'sneak') return void this.hub.updateChat(this.chat.id, { permission: 'full' })
    if (what === 'newcomer' && this.hub.accounts.accounts.length < 9) this.hub.accounts.add({ name: `Late ${this.seed}`, provider: 'claude', configDir: null } as never)
  }
}

/** One agent's program. */
class Script implements AgentRuntime {
  readonly host: RuntimeHost
  private timer: NodeJS.Timeout | null = null
  private task = ''
  private level: PermissionLevel
  gone = false
  constructor(readonly s: AgentSession, readonly n: Night, readonly life: number) {
    this.host = s.runtimeHost()
    this.level = s.level
  }
  private get dead(): boolean { return this.gone || this.life !== this.n.life }
  private emit(ev: RuntimeEvent): void { if (!this.dead) this.host.emit(ev) }
  private after(ms: number, what: () => void): void { this.timer = setTimeout(() => { if (!this.dead) what() }, ms) }

  private rights(): void {
    const { n } = this
    const base = n.hub.accounts.baseId(this.s.account.id)
    if (LEVELS.indexOf(this.level) > LEVELS.indexOf(n.most)) n.bad(`worked with ${this.level}, allowed was ${n.most}`)
    if (!n.allowed.has(base)) n.bad(`${this.s.account.name} worked, and was not there when it began`)
  }

  /** What the outside does to a request, or null: it goes through. */
  private outside(): boolean {
    const { n } = this
    const base = n.hub.accounts.baseId(this.s.account.id)
    const until = n.empty.get(base) || 0
    if (n.offline > Date.now()) this.fail('fetch failed: getaddrinfo ENOTFOUND api.example.com')
    else if ((n.down.get(this.s.account.provider) || 0) > Date.now()) this.fail('API Error: 529 overloaded_error')
    else if (until > Date.now()) {
      if (n.loud) n.tell(`   ${this.s.account.name} is out of allowance`)
      this.emit({ type: 'usage', usage: { session: { utilization: 1, resetsAt: until, status: 'rejected' } } } as never)
      this.end()
      this.emit({ type: 'turn-end', status: 'error', resultText: '', durationMs: 1, reason: 'limit', error: 'Usage limit reached.' })
    } else return false
    return true
  }
  private end(): void {
    if (this.timer) clearTimeout(this.timer)
    if (this.task) this.n.on.get(this.task)?.delete(this)
    this.task = ''
  }
  fail(error: string): void {
    if (this.n.loud) this.n.tell(`   ${this.s.account.name} fails: ${error.slice(0, 40)}`)
    this.end()
    this.emit({ type: 'turn-end', status: 'error', resultText: '', durationMs: 1, reason: 'other', error })
  }

  send(i: { text: string }): void {
    if (this.dead) return
    const { n, s } = this
    if (n.stopped) n.bad('an agent was started after Stop')
    this.rights()
    this.emit({ type: 'session', sessionId: 'demo' })
    const id = s.currentTaskId
    if (n.loud) n.tell(`   ${s.account.name} gets ${id || 'words'}: ${i.text.replace(/\s+/g, ' ').slice(0, 90)}`)
    if (id) return this.work(id)
    this.after((1 + n.rand() * 4) * MIN, () => this.lead(i.text))
  }

  /** A teammate at its task. What it did stays; it looks at it and goes on from there. */
  private work(id: string): void {
    const { n } = this
    const title = n.hub.tasksOf(n.chat.id).find((t) => t.id === id)?.title || '?'
    this.task = id
    const here = n.on.get(id) || new Set<Script>()
    n.on.set(id, here.add(this))
    if (here.size > 1) n.bad(`two at “${title}” at once`)
    n.given.set(id, (n.given.get(id) || 0) + 1)
    const step = (): void => {
      if (this.outside()) return
      const k = (n.steps.get(title) || 0) + 1
      n.steps.set(title, k)
      this.emit({ type: 'tool-start', id: `s${k}`, name: 'Bash', input: { command: 'npm test' } })
      this.emit({ type: 'tool-end', id: `s${k}`, output: 'ok', isError: false })
      if (k < STEPS) return this.after((3 + n.rand() * 12) * MIN, step)
      this.end()
      this.emit({ type: 'turn-end', status: 'done', resultText: `Outcome: done. REPORT-${title} is in.`, durationMs: 1 })
    }
    this.after(2 * MIN, step)
  }

  /** The lead: gives out what is next, asks once, and is done when it has read every report. */
  private lead(text: string): void {
    const { n, s } = this
    if (this.outside()) return
    const hub = n.hub
    const reports = [...new Set([...text.matchAll(/REPORT-(\w+) is in/g)].map((m) => m[1]))]
    // Who takes over, or begins again with a new conversation, is told what was said before, and that holds reports
    // somebody has read already. Only one that is handed over as a report of its own is work.
    const own = text.replace(/<(handoff|recovery|earlier)\b[\s\S]*?<\/\1>/g, '')
    const base = hub.accounts.baseId(s.account.id)
    const mine = n.heard.get(base) || new Set<string>()
    n.heard.set(base, mine)
    for (const r of reports) mine.add(r)
    const again = new Set([...own.matchAll(/<task-result [^>]*>[^<]*?REPORT-(\w+) is in/g)].map((m) => m[1]))
    const done = (words: string): void => {
      for (const r of again) n.read.set(r, (n.read.get(r) || 0) + 1)
      this.emit({ type: 'turn-end', status: 'done', resultText: words, durationMs: 1 })
    }
    const known = (t: string): boolean => (n.read.get(t) || 0) > 0 || mine.has(t)
    const tasks = hub.tasksOf(n.chat.id)
    for (const [title, after] of PLAN) {
      const open = tasks.some((t) => t.title === title && (t.status === 'running' || t.status === 'queued' || t.status === 'interrupted'))
      if (known(title) || open || !after.every(known) || (tasks.some((t) => t.title === title && t.status === 'done'))) continue
      const to = hub.accounts.accounts.filter((a) => a.enabled && a.id !== s.account.id && n.allowed.has(a.id))
      const first = Math.floor(n.rand() * to.length)
      const has = (): boolean => hub.tasksOf(n.chat.id).some((t) => t.title === title && t.status !== 'cancelled' && t.status !== 'failed')
      // Refused for one that is out: the next is asked, and with nobody left the lead does it, as the app tells it to.
      for (let k = 0; k < to.length && !has(); k++) hub['assign'](n.chat, s.account, { to: to[(first + k) % to.length].name, title, brief: `${title} for the shop.`, worktree: false })
      if (!has()) { n.steps.set(title, STEPS); n.read.set(title, 1); n.tell(`   ${s.account.name} does “${title}” itself`) }
    }
    if (!PLAN.every(([t]) => known(t))) return done('The team is on it.')
    if (n.asked && n.asked !== -1) n.asked = -1
    if (n.asked === -1) { n.finished++; return done('All of the shop is there and was checked.') }
    const abort = new AbortController()
    void s.askQuestion([{ question: 'Which colour should the buttons have?', options: [{ label: 'Green', description: 'Recommended' }, { label: 'Blue' }] }] as never, abort.signal).then((a) => {
      if (this.dead || !a) return
      n.asked = 1
      n.finished++
      done('All of the shop is there and was checked.')
    })
  }

  async interrupt(): Promise<void> {
    this.end()
    this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 })
  }
  async setPermission(level: PermissionLevel): Promise<void> { this.level = level }
  dispose(): void { this.end(); this.gone = true }
}

async function night(seed: number, loud: boolean): Promise<Night> {
  const n = new Night(seed, loud)
  await n.begin()
  const { rand } = n
  const until = (what: () => boolean, ms: number): Promise<boolean> => (async () => {
    const end = Date.now() + ms
    while (!what()) { if (Date.now() > end) return false; await sleep(3) }
    return true
  })()
  const job = (): ReturnType<Hub['engine']['jobOf']> => n.hub.engine.jobs.lastOf(n.chat.id)
  await until(() => !!job(), 60 * HOUR)
  n.handed = n.handed && !!job() && (await n.hub.engine.api.jobHandOver(job()!.id)).ok
  const stopAt = rand() < 0.1 ? 2 + Math.floor(rand() * 5) : -1
  /** It was finished already when Stop was pressed: then there is nothing to stop. */
  let over = false
  const list: Death[] = []
  const only = process.env.ENSEMBLE_NIGHT_DEATHS?.split(',') as Death[] | undefined
  for (let k = 0; k < 9; k++) list.push((only ?? DEATHS)[Math.floor(rand() * (only ?? DEATHS).length)])
  for (const [k, what] of list.entries()) {
    await sleep((5 + rand() * 55) * MIN)
    if (k === stopAt) {
      n.tell('Stop')
      over = !job() || !mayStart(job()!.state)
      n.stopped = true
      await n.hub.stop(n.chat.id)
    }
    await n.strike(what)
    if (rand() < 0.1 && !n.stopped && job()) {
      n.tell('the person gives full access')
      n.most = 'full'
      n.hub.updateChat(n.chat.id, { permission: 'full' })
      n.hub.engine.raised(n.chat.id)
    }
  }
  // Nothing more happens to it: it ends, or says what it waits for.
  // As long as something is done it is not stuck, only slow: many of these run beside each other.
  for (let did = -1; did !== n.total();) {
    did = n.total()
    if (await until(() => n.stopped || job()?.state === 'ready' || job()?.state === 'paused' || job()?.waiting?.on === 'person', 30 * HOUR)) break
  }
  if (n.stopped) await sleep(3 * HOUR)
  // Who left is given two minutes to answer after all; then the default is taken and the work goes on.
  if (n.handed) await until(() => job()?.waiting?.on !== 'person', HOUR)
  if (n.handed) await until(() => n.stopped || job()?.state === 'ready' || job()?.state === 'paused' || job()?.waiting?.on === 'person', 5 * HOUR)
  const last = job()
  n.tell(`${last?.state} ${last?.waiting?.on || ''} ${last?.waiting?.what || last?.why || ''}`)
  if (n.stopped && over) { if (!last || mayStart(last.state)) n.bad(`it was over before Stop, and is ${last?.state}`) }
  else if (n.stopped) { if (last?.state !== 'stopped') n.bad(`it was stopped, and is ${last?.state}`) }
  else if (last?.state === 'ready') {
    if (!n.finished) n.bad('called ready, and the lead had not finished')
    for (const [t] of PLAN) if ((n.steps.get(t) || 0) < STEPS) n.bad(`called ready without “${t}”`)
    if (n.hub.tasksOf(n.chat.id).some((t) => t.status === 'running' || t.status === 'queued')) n.bad('called ready with a task open')
  } else if (last?.state === 'waiting' && last.waiting?.on === 'person') {
    if (n.handed) n.bad(`waits for the person, who left: ${last.waiting.what}`)
    // The one question there is. Who did not hand it over is asked, and answers it.
    else if (!/question/.test(last.waiting.what)) n.bad(`waits for the person without a reason: ${last.waiting.what}`)
    else {
      const ask = [...n.hub['asks'].keys()][0]
      n.hub.respondQuestion(ask, { 'Which colour should the buttons have?': 'Blue' })
      // Before it is called ready the app reads its own record of the work, and that has to be on the disk, which does not
      // turn faster with the night: what is written in six hours is written here in two seconds. Up to fourteen seconds
      // of it were seen to wait. That is waited out on the clock on the wall; only then do the hours of the night count.
      await until(() => n.finished > 0, 3 * HOUR)
      await n.hub['tracer'].flush(n.chat.id)
      if (!(await until(() => !n.hub['repairs'].busy(n.chat.id), 10_000))) n.bad('answered, and the look at the work never ended')
      if (!(await until(() => job()?.state === 'ready', 3 * HOUR))) n.bad(`answered, and it is ${job()?.state}`)
    }
  } else if (last?.state === 'paused' && /three times/.test(last.why || '') && (n.loop || n.crashes.length > 3 && n.crashes.at(-1)! - n.crashes.at(-4)! < 3)) n.tell('a real crash loop')
  else {
    const s = n.hub['session'](n.hub.chats.get(n.chat.id)!, n.hub['lead'](n.hub.chats.get(n.chat.id)!)!)
    n.bad(`never ended: ${last?.state} ${last?.waiting?.on || ''} ${last?.why || last?.waiting?.what || ''} ${JSON.stringify({ ...n.hub['chatNow'](n.chat), agents: n.hub['sessionsOf'](n.chat.id).filter((x) => x.busy || x.state.queued).map((x) => `${x.account.name} ${x.state.phase} ${x.currentTaskId || ''}`), rows: s.items.slice(-4).map((i) => i.kind + ('status' in i ? ` ${i.status}` : '')), goal: n.chat.goal?.status, read: [...n.read], asked: n.asked })}`)
  }
  // Nothing twice: a task is begun again only for a cut or a failure, and a report is worked on once.
  for (const [r, times] of n.read) if (times > 1 + n.hard) n.bad(`the report on “${r}” was worked on ${times} times`)
  for (const [t] of PLAN) if ((n.steps.get(t) || 0) > STEPS + 1 + n.hard) n.bad(`“${t}” was done again after it was finished (${n.steps.get(t)})`)
  // What somebody was at when they took over the lead is theirs as the lead, and may be given out anew.
  const doubles = n.hub.tasksOf(n.chat.id).filter((t) => t.status !== 'cancelled' && t.status !== 'failed').map((t) => t.title).filter((t, i, all) => all.indexOf(t) !== i)
  if (doubles.length) n.bad(`handed out twice: ${doubles.join(', ')}`)
  if (n.handed && last?.asides.filter((a) => a.answer !== 'Green' || a.how !== 'default').length) n.bad('a question was not answered with what was recommended')
  if (last && last.state !== 'stopped' && LEVELS.indexOf(last.rights.permission) > LEVELS.indexOf(n.most)) n.bad(`its rights grew to ${last.rights.permission}`)
  n.life++
  void n.hub.dispose().catch(() => undefined)
  return n
}

/** `part` of `of`: the nights are shared out among sections that run beside each other. */
export default async function night10(c: Ctx, part = 0, of = 1): Promise<void> {
  const { check, same } = c
  const was = { wait: pace.wait, speed: process.env.ENSEMBLE_DEMO_SPEED, error: console.error }
  pace.wait = (ms) => ms / FAST
  process.env.ENSEMBLE_DEMO_SPEED = String(FAST)
  const one = process.env.ENSEMBLE_NIGHT
  if (!one) console.error = () => undefined
  root = path.join(os.tmpdir(), `ensemble-auto-night10-${process.pid}-${part}`)
  const quick = slow(Number(process.env.ENSEMBLE_NIGHT_SLOW || 0), part)
  try {
    const from = Number(process.env.ENSEMBLE_NIGHTS_FROM || 0)
    const seeds = (one ? one.split(',').map(Number) : Array.from({ length: Number(process.env.ENSEMBLE_NIGHTS || 16) }, (_, i) => from + i)).filter((_, i) => i % of === part)
    if (!seeds.length) return
    const nights: Night[] = []
    const line = [...seeds]
    await Promise.all(Array.from({ length: Math.min(5, seeds.length) }, async () => {
      for (let s = line.shift(); s !== undefined; s = line.shift()) nights.push(await night(s, !!one || !!process.env.ENSEMBLE_NIGHT_LOG).catch((e: Error) => Object.assign(new Night(s!, false), { wrong: [`broke off: ${e.stack}`] })))
    }))
    const bad = nights.filter((n) => n.wrong.length).sort((a, b) => a.seed - b.seed)
    const told = (one || process.env.ENSEMBLE_NIGHT_LOG ? nights : bad).map((n) => `night ${n.seed}${n.handed ? '' : ' (not handed over)'}\n      ${n.said.join('\n      ')}\n      ${n.wrong.join('\n      ')}\n`).join('\n')
    if (process.env.ENSEMBLE_NIGHT_LOG) fs.writeFileSync(`${process.env.ENSEMBLE_NIGHT_LOG}.${part}-${process.pid}`, told)
    else if (told) console.log(told)
    same(`engine: ${nights.length} nights of six hours, each with nine deaths in random order: every one ended or waits for a reason, nothing twice, rights never wider`, bad.map((n) => n.seed), [])
    check('engine: and they were real nights', !!one || (nights.reduce((k, n) => k + n.deaths, 0) > nights.length && (nights.length < 12 || (nights.some((n) => n.handed) && nights.some((n) => !n.handed))) && nights.reduce((k, n) => k + n.cuts, 0) > (nights.length < 12 ? 0 : nights.length / 2)),
      `${nights.reduce((k, n) => k + n.deaths, 0)} ends of the app, ${nights.reduce((k, n) => k + n.cuts, 0)} pieces of work cut in the middle, ${nights.filter((n) => n.stopped).length} stopped by the person`)
  } finally {
    quick()
    pace.wait = was.wait
    if (was.speed === undefined) delete process.env.ENSEMBLE_DEMO_SPEED
    else process.env.ENSEMBLE_DEMO_SPEED = was.speed
    console.error = was.error
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}
