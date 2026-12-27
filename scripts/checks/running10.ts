// Everything that runs in one list (10.0), "Go on without waiting" and "Stop" on each, a ChatGPT command that outlives
// its reply, and a job that says that it stopped. Scripted programs and invented names only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { pause } from '../../src/main/engine/stopped'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import type { Running } from '../../src/shared/running'
import type { Account, HubEvent, Task } from '../../src/shared/types'
import { timeWords } from '../../src/renderer/src/components/running/state'
import type { Ctx } from './ctx'

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[] = []
  gone = false
  asked: string[] = []
  open = false
  /** Only Claude's program can let go of a command it waits for. */
  setAside?: (step: string) => Promise<boolean>
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
    if (s.account.provider === 'claude') this.setAside = async (step) => { this.asked.push(`aside ${step}`); return true }
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void { this.open = true; this.heard.push(i.text); this.say({ type: 'session', sessionId: 'demo' }) }
  finish(text: string): void { this.open = false; this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async endJob(id: string): Promise<boolean> { this.asked.push(`end ${id}`); return true }
  async interrupt(): Promise<void> { this.open = false; this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

export default async function running10(c: Ctx): Promise<void> {
  const { check, same, until } = c
  const row = (o: Partial<Running>): Running => ({ id: 'x', chatId: 'c', by: 'a', kind: 'command', what: 'The tests', since: 0, state: 'running', waited: true, canPass: true, canStop: true, ...o })
  same('running: the time stands beside what it usually takes', [
    timeWords(row({ usual: { mid: 300_000, hi: 360_000 } }), 130_000), timeWords(row({ usual: { mid: 300_000, hi: 360_000 } }), 440_000), timeWords(row({}), 61_000),
    timeWords(row({ state: 'queued', why: 'the processor is busy' }), 5000), timeWords(row({ state: 'queued' }), 5000),
  ], ['2:10 of about 5 min', '7:20, usually 5 min', '1:01', 'Waits: the processor is busy', 'Waits for its turn'])

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-auto-running10-'))
  const events: HubEvent[] = []
  const notes: string[] = []
  const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: (t, b) => void notes.push(`${t}: ${b}`), emit: (ev) => void events.push(ev), engine: true })
  const was = { ...pause }
  Object.assign(pause, { still: 1200, look: 100 })
  try {
    hub.buildRuntime = (s: AgentSession) => new Fake(s)
    await hub.start()
    const chat = hub.createChat({ cwd: c.work, title: 'Northwind fair' })
    for (const f of await hub.accounts.discover()) if (f.signedIn) hub.accounts.add({ name: f.suggestedName, provider: f.provider, configDir: f.configDir })
    await hub.accounts.refresh()
    const lead = hub['lead'](chat)!
    const mates = hub.accounts.accounts.filter((a) => a.enabled && a.id !== lead.id)
    const claude = mates.find((a) => a.provider === 'claude')!
    const codex = mates.find((a) => a.provider === 'chatgpt')!
    const p = (a: Account): Fake => programs.get(`${chat.id}:${a.id}`)!
    const s = (a: Account): AgentSession => hub['session'](chat, a)
    const api = hub.nowRunning.api
    // Ten seconds are looked at, not waited for.
    const aged = (id: string): void => { const x = hub.nowRunning['steps'].get(id); if (x) x.since -= 11_000; const u = (x?.session.items.find((i) => i.id === id) as { usual?: { from: number } } | undefined)?.usual; if (u) u.from -= 11_000; for (const y of [lead, claude, codex]) for (const j of s(y).jobs) if (j.id === id) j.since -= 11_000 }
    const list = (): Promise<Running[]> => api.runningOf(chat.id)
    const give = async (to: Account, title: string, more: object = {}): Promise<Task> => {
      const said = String(hub['assign'](chat, lead, { to: to.name, title, brief: `${title}. Say what you find.`, worktree: false, ...more }))
      const t = hub.tasksOf(chat.id).find((x) => x.title === title)
      if (!t) throw new Error(said)
      return t
    }
    hub.send({ chatId: chat.id, to: lead.id, text: 'Build the Northwind fair page.' })
    await until('the lead has it', () => !!p(lead)?.open, 10_000)

    // A command in the middle of a reply.
    const test = await give(claude, 'Test the page')
    await until('it is at it', () => !!p(claude)?.open, 10_000)
    p(claude).say({ type: 'tool-start', id: 'k1', name: 'Bash', input: { command: 'npm test', description: 'All the tests' } })
    p(claude).say({ type: 'tool-start', id: 'k2', name: 'Read', input: { file_path: 'a.ts' } })
    same('running: nothing is listed in its first ten seconds', await list(), [])
    aged('k1')
    const one = await list()
    same('running: whose it is, what it is and what can be done', one.map((r) => [r.by, r.what, r.command, r.waited, r.canPass, r.canStop]), [[claude.id, 'All the tests', 'npm test', true, true, true]])
    hub.nowRunning.changed(chat.id)
    await until('the window has it', () => events.some((e) => e.type === 'running' && e.list.length === 1), 5000)
    same('running: "Go on without waiting" goes to its program', [await api.runningPass(chat.id, one[0]!.id), p(claude).asked], [{ ok: true, value: undefined }, ['aside k1']])
    p(claude).say({ type: 'tool-end', id: 'k1', output: 'Running in the background', isError: false })
    p(claude).say({ type: 'background', helpers: [], jobs: [{ id: 'j1', by: 'k1', type: 'local_bash', what: 'All the tests' }] })
    hub.nowRunning['began'].set('k1', Date.now() - 11_000)
    same('running: set aside, it stays in the list with the clock it had', (await list()).map((r) => [r.id, r.since <= Date.now() - 11_000]), [['own:j1', true]])
    aged('j1')
    same('running: it runs on behind the reply and holds nobody up', (await list()).map((r) => [r.id, r.waited, r.canPass, r.canStop]), [['own:j1', false, false, true]])

    // The reply ends and waits for it after all.
    p(claude).finish('The tests run. I wait for them.')
    same('running: now its agent waits for it', (await list()).map((r) => [r.waited, r.canPass]), [[true, true]])
    const heard = p(claude).heard.length
    same('running: and can be told to go on', (await api.runningPass(chat.id, 'own:j1')).ok, true)
    await until('it goes on', () => p(claude).heard.length > heard, 5000)
    check('running: the agent hears that the person wants it, on the same task', /go on without waiting for this: All the tests/.test(p(claude).heard.at(-1)!) && s(claude).currentTaskId === test.id, p(claude).heard.at(-1))
    same('running: Stop on it', [(await api.runningStop(chat.id, 'own:j1')).ok, p(claude).asked.at(-1)], [true, 'end j1'])
    p(claude).say({ type: 'background', helpers: [], jobs: [], over: { by: 'k1', id: 'j1', how: 'cut' } })
    same('running: what is over is off the list, and pressed too late says so', [await list(), await api.runningStop(chat.id, 'own:j1')], [[], { ok: false, why: 'It is over already.' }])
    await until('the window heard', () => events.filter((e) => e.type === 'running').at(-1)?.list.length === 0, 5000)
    p(claude).finish('Outcome: done. All good.')

    // ChatGPT: the command outlives the reply, and the app brings the end of it.
    const long = await give(codex, 'Convert the pictures')
    await until('it is at it', () => !!p(codex)?.open, 10_000)
    p(codex).say({ type: 'tool-start', id: 'x1', name: 'Bash', input: { command: 'node convert.js' } })
    aged('x1')
    same('running: a program that cannot let go of a command says so instead of a button that fails', (await list()).map((r) => [r.canPass, r.canStop]), [[false, false]])
    p(codex).say({ type: 'tool-end', id: 'x1', output: '', isError: false })
    p(codex).say({ type: 'background', helpers: [], jobs: [{ id: '4711', by: 'x1', type: 'local_bash', what: 'node convert.js' }] })
    p(codex).finish('It converts. I go on when it is through.')
    same('running: ChatGPT’s task stays open while what it left running goes on', [long.status, long.holding, s(codex).state.waitsFor?.map((w) => w.what)], ['running', true, ['node convert.js']])
    check('running: and the chat says to keep the app open', s(codex).items.some((i) => i.kind === 'notice' && /Keep Ensemble open until then/.test(i.text)))
    const n = p(codex).heard.length
    p(codex).say({ type: 'background', helpers: [], jobs: [], over: { by: 'x1', id: '4711', how: 'fail', code: 3, said: 'tick 1\ncannot read stall.png' } })
    await until('it hears the end', () => p(codex).heard.length > n, 4000)
    check('running: at once it is told how it ended, with its last lines, for that task', /failed with code 3/.test(p(codex).heard.at(-1)!) && /stall\.png/.test(p(codex).heard.at(-1)!) && s(codex).currentTaskId === long.id, p(codex).heard.at(-1))
    p(codex).finish('Outcome: done. One picture was broken.')

    // The app's own command.
    const run = hub.engine.tools(s(lead)).find((t) => t.name === 'run')!
    const call = run.run({ command: 'while [ ! -e never ]; do sleep 0.2; done', what: 'The build', wait: 60 }) as Promise<unknown>
    await until('it runs', () => (hub.engine.runs!.list(chat.id)[0]?.run.state === 'running'), 15_000)
    const live = hub.engine.runs!.list(chat.id)[0]!
    const all = hub.engine.runs as unknown as { all: Map<string, { run: { startedAt: number } }> }
    all.all.get(live.run.id)!.run.startedAt -= 11_000
    same('running: a command of the app’s own is in the same list', (await list()).map((r) => [r.what, r.by, r.waited, r.canPass, r.canStop]), [['The build', lead.id, true, true, true]])
    const at = Date.now()
    same('running: its agent goes on at once', (await api.runningPass(chat.id, `run:${live.run.id}`)).ok, true)
    const said = String(await call)
    check('running: with a word on what becomes of it', Date.now() - at < 1000 && /You are called when it ends/.test(said), said)
    same('running: Stop ends it', (await api.runningStop(chat.id, `run:${live.run.id}`)).ok, true)
    await until('gone', () => !hub.engine.runs!.list(chat.id).length, 15_000)

    // Everything stops with a part open.
    const job = hub.engine.jobOf(chat.id)!
    const open = await give(claude, 'Check the prices')
    await until('it is at it', () => p(claude).open, 10_000)
    // The reports of the others come first, one reply after another.
    for (let i = 0; i < 15; i++) { if (p(lead).open) p(lead).finish('Handed out.'); await c.pause(120) }
    same('stopped: nobody says so while somebody works', hub.engine.jobOf(chat.id)!.state, 'working')
    const s1 = s(claude)
    // Its reply is lost: the task is open, and nobody is at it.
    const pending = s1['current']
    s1['current'] = null
    ;(s1 as unknown as { state: { phase: string; queued: number } }).state.phase = 'idle'
    open.holding = true
    await until('it says so', () => hub.engine.jobOf(chat.id)!.state === 'paused', 6000)
    const now = hub.engine.jobOf(chat.id)!
    check('stopped: with the reason in one plain sentence', /^Everything stopped with one part open\. .*Check the prices/.test(now.why || ''), now.why)
    same('stopped: the person is told once', notes.filter((x) => x.startsWith('It stopped')).length, 1)
    s1['current'] = pending
    same('stopped: Resume is allowed from there', [hub.engine.jobs.go(job.id, 'working', 'person').ok, hub.engine.jobOf(chat.id)!.why], [true, undefined])
  } finally {
    Object.assign(pause, was)
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
}
