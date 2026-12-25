// ChatGPT agents over their lasting program, with a scripted program in place of the real one: what it is started
// with, what it is told and in which order, and what happens when it says no, too late, or nothing at all.
// The real program against a scripted model is `pnpm codexlive:loopback`.
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { LIVE_CHARS } from '../../src/shared/live'
import { CodexRuntime } from '../../src/main/providers/codex'
import { CodexLiveRuntime } from '../../src/main/providers/codex-live'
import { codexSpeeds, discoverModels } from '../../src/main/providers/codex-probe'
import { CodexWire } from '../../src/main/providers/codex-wire'
import type { PermissionAsk, RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import type { Ctx } from './ctx'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
interface Call { method: string; params: Any }

/** A stand-in for `codex app-server`. `on` may answer a request itself: a value, an Error, or 'silent'. */
class Program extends EventEmitter {
  static all: Program[] = []
  static next: Partial<Program> = {}
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  calls: Call[] = []
  replies = new Map<string, Any>()
  turns = 0
  alive = true
  killed = false
  on2: (method: string, params: Any) => Any = () => undefined
  private asked = 1000

  constructor() {
    super()
    Program.all.push(this)
    Object.assign(this, Program.next)
    let buf = ''
    this.stdin.setEncoding('utf8')
    this.stdin.on('data', (d: string) => {
      buf += d
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        this.take(JSON.parse(buf.slice(0, i)))
        buf = buf.slice(i + 1)
      }
    })
    this.stdin.on('end', () => this.leave(0))
  }
  private take(m: Any): void {
    if (!m.method) return void this.replies.set(String(m.id), m.error ? { error: m.error } : m.result)
    if (m.id === undefined) return
    this.calls.push({ method: m.method, params: m.params })
    const own = this.on2(m.method, m.params)
    if (own === 'silent') return
    if (own instanceof Error) return this.write({ id: m.id, error: { code: -32600, message: own.message } })
    const usual: Record<string, () => Any> = {
      'config/read': () => ({ config: {} }),
      'thread/start': () => ({ thread: { id: 'thread-1' } }),
      'thread/resume': () => ({ thread: { id: m.params.threadId } }),
      'turn/start': () => ({ turn: { id: `turn-${++this.turns}` } }),
      'turn/steer': () => ({ turnId: m.params.expectedTurnId }),
    }
    this.write({ id: m.id, result: own ?? usual[m.method]?.() ?? {} })
  }
  write(m: Any): void {
    this.stdout.write(`${JSON.stringify(m)}\n`)
  }
  /** Says something about the turn under way. */
  tell(method: string, params: Any = {}): void {
    this.write({ method, params: { threadId: 'thread-1', turnId: `turn-${this.turns}`, ...params } })
  }
  item(phase: 'started' | 'completed', item: Any): void {
    this.tell(`item/${phase}`, { item })
  }
  spent(): void {
    this.tell('thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens: 100, cachedInputTokens: 60, cacheWriteInputTokens: 0, outputTokens: 9, reasoningOutputTokens: 2, totalTokens: 109 }, last: { totalTokens: 50 }, modelContextWindow: 1000 } })
  }
  say(text: string, phase?: string): void {
    this.item('completed', { type: 'agentMessage', id: `m${Math.random()}`, text, phase })
  }
  /** Puts the words steered in last (or `back` before that) into the conversation. */
  takes(back = 1): void {
    const item = { type: 'userMessage', id: `u${Math.random()}`, clientId: this.made('turn/steer').at(-back).clientUserMessageId, content: [] }
    this.item('started', item)
    this.item('completed', item)
  }
  over(status = 'completed', error: Any = null): void {
    this.tell('turn/completed', { turn: { id: `turn-${this.turns}`, status, error } })
  }
  async ask(method: string, params: Any): Promise<Any> {
    const id = `q${this.asked++}`
    this.write({ id, method, params: { threadId: 'thread-1', turnId: `turn-${this.turns}`, ...params } })
    for (let i = 0; i < 400 && !this.replies.has(id); i++) await new Promise((r) => setTimeout(r, 5))
    return this.replies.get(id)
  }
  leave(code: number | null): void {
    if (!this.alive) return
    this.alive = false
    this.emit('exit', code, null)
  }
  kill(): void {
    this.killed = true
    setImmediate(() => this.leave(1))
  }
  made(method: string): Any[] {
    return this.calls.filter((c) => c.method === method).map((c) => c.params)
  }
}

export default async function codexlive90({ check, same, until, pause, work }: Ctx): Promise<void> {
  const L = CodexLiveRuntime as unknown as { launch: Any; resting: Map<string, number>; leaving: Map<string, unknown>; helloMs: number; openMs: number; stopMs: number }
  const kept = { launch: CodexWire.launch, helloMs: L.helloMs, openMs: L.openMs, stopMs: L.stopMs, send: CodexRuntime.prototype.send, steer: CodexRuntime.prototype.steer, revoke: CodexRuntime.prototype.revokeMedia }
  const home = fs.mkdtempSync(path.join(work, 'codexlive-'))
  const cwd = path.join(home, 'project')
  fs.mkdirSync(cwd)
  CodexWire.launch = (() => new Program()) as unknown as typeof CodexWire.launch
  const made: CodexLiveRuntime[] = []

  const agent = (o: Partial<RuntimeOptions> = {}, answer: (a: PermissionAsk) => Promise<Any> = async () => ({ decision: 'allow' })) => {
    const events: RuntimeEvent[] = []
    const asks: PermissionAsk[] = []
    const rt = new CodexLiveRuntime({
      account: { id: 'gpt', name: 'Fixture', provider: 'chatgpt' }, configDir: home, cwd, permission: 'auto', briefing: '', tools: [], executable: 'scripted', ...o,
      host: {
        emit: (e: RuntimeEvent) => void events.push(e),
        askPermission: (a: PermissionAsk) => (asks.push(a), answer(a)),
        askQuestion: async (q: Any[]) => Object.fromEntries(q.map((x) => [x.question, 'Blue'])),
      },
    } as unknown as RuntimeOptions)
    made.push(rt)
    const of = <T extends RuntimeEvent['type']>(type: T) => events.filter((e) => e.type === type) as Extract<RuntimeEvent, { type: T }>[]
    const human = (text: string, more: Partial<TurnInput> = {}): TurnInput => ({ text, origin: { kind: 'human' }, ...more })
    return {
      rt, events, asks, of, human,
      /** Sends, and waits until the program has the turn. */
      async go(text: string, more: Partial<TurnInput> = {}): Promise<Program> {
        const had = Program.all.at(-1)
        const n = had?.turns ?? 0
        rt.send(human(text, more))
        await until('the turn to start', () => { const p = Program.all.at(-1)!; return !!p && (p !== had ? p.turns > 0 : p.turns > n) && of('progress').length > 0 }, 4000)
        await pause(5)
        return Program.all.at(-1)!
      },
      ends: (n: number) => until(`end ${n}`, () => of('turn-end').length >= n, 4000),
    }
  }
  const textsOf = (p: Program): string[] => [...p.made('turn/start'), ...p.made('turn/steer')].flatMap((x) => x.input.filter((i: Any) => i.type === 'text').map((i: Any) => i.text))

  try {
    // ---- What it is started with
    for (const [level, sandbox, network] of [['ask', 'read-only', false], ['edits', 'workspace-write', false], ['auto', 'workspace-write', true], ['full', 'danger-full-access', true]] as const) {
      const a = agent({ permission: level, toolsUrl: 'http://127.0.0.1:1/x', connectors: { crm: { url: 'https://crm.example' } } })
      const p = await a.go('hello')
      const t = p.made('thread/start')[0]
      same(`codexlive90: at "${level}" the sandbox, network and approvals are what they were`, [t.sandbox, t.config.sandbox_workspace_write.network_access, t.approvalPolicy], [sandbox, network, 'never'])
      if (level === 'auto') {
        same('codexlive90: no helpers, no sleep tool and no video connector of its own', [t.config.agents, t.config.features, t.config.apps], [{ enabled: false }, { sleep_tool: false, multi_agent: false }, { connector_openai_video_tool: { enabled: false } }])
        same('codexlive90: the team tools keep their long wait, and connectors are given', [t.config.mcp_servers.team.tool_timeout_sec, t.config.mcp_servers.crm.url], [900, 'https://crm.example'])
        check('codexlive90: without a speed none is asked for', !('serviceTier' in t))
      }
      p.over()
      await a.ends(1)
      a.rt.dispose()
    }
    {
      Program.next = { on2: (m) => (m === 'config/read' ? { config: { model: 'own-model', model_reasoning_effort: 'low', sandbox_workspace_write: { writable_roots: ['C:/own'] } } } : undefined) }
      const vault = path.join(home, 'vault')
      const a = agent({ extraDirs: [vault], speed: 'priority', effort: 'persistent' })
      const p = await a.go('hello')
      const t = p.made('thread/start')[0]
      same('codexlive90: added folders join the person’s own', t.config.sandbox_workspace_write.writable_roots, [path.resolve(vault), 'C:/own'])
      same('codexlive90: speed and effort go out as they were chosen', [t.serviceTier, t.config.model_reasoning_effort], ['priority', 'persistent'])
      a.rt.dispose()
      const b = agent({ resumeId: 'thread-1' })
      const q = await b.go('on')
      const r = q.made('thread/resume')[0]
      same('codexlive90: a conversation carried on is told model, effort and standard speed, whatever it last ran with', [r.model, r.config.model_reasoning_effort, r.serviceTier], ['own-model', 'low', null])
      b.rt.dispose()
      const c = agent({ jsonOnly: true, permission: 'full' })
      const s = (await c.go('{}')).made('thread/start')[0]
      same('codexlive90: a reply without actions stays read-only, offline and without search', [s.sandbox, s.config.sandbox_workspace_write.network_access, s.config.web_search], ['read-only', false, 'disabled'])
      c.rt.dispose()
      Program.next = {}
    }

    // ---- One program, kept while nothing it was started from has changed
    {
      const a = agent({ briefing: 'BRIEF' })
      const p = await a.go('one')
      p.over(); await a.ends(1)
      const q = await a.go('two')
      check('codexlive90: the second message goes to the same program', q === p)
      same('codexlive90: the briefing comes with the first message only', textsOf(p).map((t) => t.includes('BRIEF')), [true, false])
      p.over(); await a.ends(2)
      fs.writeFileSync(path.join(home, 'config.toml'), '[projects."c:/x"]\ntrust_level = "trusted"\n')
      check('codexlive90: a folder the program adds to its own list changes nothing', (await a.go('three')) === p)
      p.over(); await a.ends(3)
      fs.writeFileSync(path.join(home, 'auth.json'), '{"signed":"in again"}')
      const r = await a.go('four')
      check('codexlive90: another sign-in starts a new program in the same conversation', r !== p && !p.alive && r.made('thread/resume')[0]?.threadId === 'thread-1')
      await a.rt.setPermission('ask')
      check('codexlive90: a new access level leaves the running reply alone', r.alive)
      r.over(); await a.ends(4)
      const s = await a.go('five')
      same('codexlive90: and holds from the next one', s.made('thread/resume')[0]?.sandbox, 'read-only')
      a.rt.dispose()
      await pause(10)
      check('codexlive90: letting the agent go ends its program', !s.alive && !s.killed)
    }

    // ---- Started ahead of the message
    {
      const a = agent()
      const n = Program.all.length
      a.rt.prepare()
      await until('the program', () => Program.all.length === n + 1)
      const p = await a.go('typed meanwhile')
      same('codexlive90: a program started ahead is the one the message goes to, and nothing was asked of the model before', [Program.all.length, p.turns, a.of('session').length], [n + 1, 1, 1])
      p.over(); await a.ends(1)
      a.rt.dispose()
    }

    // ---- What a step does, while it does it
    {
      const a = agent()
      const p = await a.go('work')
      p.item('started', { type: 'commandExecution', id: 'c', command: `"C:\\WINDOWS\\powershell.exe" -Command 'pnpm test'`, status: 'inProgress' })
      for (let i = 0; i < 40; i++) p.tell('item/commandExecution/outputDelta', { itemId: 'c', delta: `${String(i).padStart(4)} ${'x'.repeat(995)}\n` })
      await until('output', () => a.of('tool-live').length === 40)
      const live = a.of('tool-live')
      same('codexlive90: a command is shown as before', [a.of('tool-start')[0].name, a.of('tool-start')[0].input], ['Shell', { command: 'pnpm test' }])
      check('codexlive90: what it prints is there while it runs, the end of it, bounded', live.every((e) => e.live.kind === 'output' && e.live.text.length <= LIVE_CHARS) && (live.at(-1)!.live as Any).text.includes('  39 x'))
      p.item('completed', { type: 'commandExecution', id: 'c', command: 'pnpm test', aggregatedOutput: 'all of it', exitCode: 1, status: 'failed' })
      // A patch while the model writes it, then done.
      const file = path.join(cwd, 'a.ts')
      p.tell('item/fileChange/patchUpdated', { itemId: 'f', changes: [{ path: 'a.ts', kind: { type: 'add' }, diff: 'one\n' }] })
      p.tell('item/fileChange/patchUpdated', { itemId: 'f', changes: [{ path: 'a.ts', kind: { type: 'add' }, diff: 'one\ntwo\n' }] })
      fs.writeFileSync(file, 'one\ntwo\n')
      p.item('started', { type: 'fileChange', id: 'f', changes: [{ path: file, kind: { type: 'add' }, diff: 'one\ntwo\n' }], status: 'inProgress' })
      p.item('completed', { type: 'fileChange', id: 'f', changes: [{ path: file, kind: { type: 'add' }, diff: 'one\ntwo\n' }], status: 'completed' })
      p.item('started', { type: 'webSearch', id: 'w', query: '', action: null })
      p.item('completed', { type: 'webSearch', id: 'w', query: 'https://example.com', action: { type: 'openPage', url: 'https://example.com' } })
      p.item('completed', { type: 'webSearch', id: 'w2', query: 'word', action: { type: 'findInPage', url: 'https://example.com', pattern: 'word' } })
      p.tell('turn/plan/updated', { plan: [{ step: 'A', status: 'completed' }, { step: 'B', status: 'inProgress' }] })
      p.tell('item/agentMessage/delta', { itemId: 'm', delta: 'Hé' })
      p.tell('item/agentMessage/delta', { itemId: 'm', delta: 'llo' })
      p.item('completed', { type: 'agentMessage', id: 'm', text: 'Héllo' })
      p.tell('error', { willRetry: true, error: { message: 'dropped' } })
      p.spent()
      p.over(); await a.ends(1)
      const ends = a.of('tool-end')
      same('codexlive90: a failed command says so', [ends[0].output, ends[0].isError], ['all of it', true])
      const f = a.of('tool-start').filter((e) => e.name === 'FileChange')
      const patches = live.length && a.of('tool-live').filter((e) => e.live.kind === 'file').map((e) => (e.live as Any).lines)
      same('codexlive90: one row for a patch, growing as it is written', [f.length, patches], [1, [1, 2, 2]])
      const done = a.of('tool-input').filter((e) => e.id === f[0].id).at(-1)!.input as Any
      check('codexlive90: a finished change carries what the loop guard needs, and not the change itself', done.changes[0].kind === 'add' && /^[0-9a-f]{12}$/.test(done.after[file]) && !JSON.stringify(done).includes('diff'))
      const web = [...a.of('tool-start'), ...a.of('tool-input')].filter((e) => 'query' in (e.input as Any)).map((e) => e.input as Any)
      check('codexlive90: opened pages are told apart from searches, as the evidence reads them', web.some((w) => w.opened === 'https://example.com' && w.reading) && a.of('tool-start').filter((e) => e.name === 'WebSearch').length === 2)
      same('codexlive90: a plan is one Todo row', a.of('tool-start').filter((e) => e.name === 'Todo').map((e) => e.input), [{ todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'pending' }] }])
      const e = a.of('turn-end')[0]
      same('codexlive90: a dropped connection it recovers from is no failure', [e.status, e.resultText, e.usageRunning], ['done', 'Héllo', true])
      same('codexlive90: tokens by kind, and how full the memory is', [e.usage, a.of('context')[0]], [{ input: 40, cacheWrite: 0, cacheRead: 60, output: 9, reasoning: 2 }, { type: 'context', used: 50, max: 1000 }])
      check('codexlive90: every row is closed', a.of('tool-start').every((s) => ends.some((x) => x.id === s.id)))
      check('codexlive90: commands left running end with the reply', p.made('thread/backgroundTerminals/clean').length === 1)
      a.rt.dispose()
    }

    // ---- Words while it works
    {
      const a = agent()
      const p = await a.go('work')
      check('codexlive90: words wait for no step and cut none short', a.rt.steersAtStep && a.rt.steer(a.human('LEFT', { images: ['C:/a.png'] })))
      await until('the steer', () => p.made('turn/steer').length === 1)
      const s = p.made('turn/steer')[0]
      same('codexlive90: they go into the turn under way, pictures too', [s.expectedTurnId, s.input.map((i: Any) => i.type), p.made('turn/interrupt').length], ['turn-1', ['localImage', 'text'], 0])
      p.item('completed', { type: 'userMessage', id: 'u', clientId: s.clientUserMessageId, content: [] })
      p.say('Read.'); p.spent(); p.over(); await a.ends(1)
      await pause(20)
      same('codexlive90: words that were read need no other turn', p.turns, 1)

      // Refused: the turn had just ended.
      p.on2 = (m) => (m === 'turn/steer' ? new Error('no active turn to steer') : undefined)
      await a.go('again')
      a.rt.steer(a.human('RIGHT')); a.rt.steer(a.human('UP'))
      p.over()
      await until('a turn for them', () => p.turns === 3)
      same('codexlive90: words that came too late start a turn of their own, once, in order', p.made('turn/start').at(-1).input[0].text, 'RIGHT\n\nUP')
      same('codexlive90: for the app it is still one reply', a.of('turn-end').length, 1)
      p.over(); await a.ends(2)

      // Accepted, and the turn ended without taking them.
      p.on2 = () => undefined
      await a.go('third')
      a.rt.steer(a.human('DOWN'))
      await until('the steer', () => p.made('turn/steer').at(-1).input[0].text === 'DOWN')
      p.over()
      await until('a turn for them', () => p.turns === 5)
      same('codexlive90: words accepted but never taken in are given again', p.made('turn/start').at(-1).input[0].text, 'DOWN')
      p.over(); await a.ends(3)

      // In the conversation, but the model had already spoken its last.
      await a.go('fourth')
      p.spent()
      a.rt.steer(a.human('BACK'))
      await until('the steer', () => p.made('turn/steer').at(-1).input[0].text === 'BACK')
      p.item('completed', { type: 'userMessage', id: 'u2', clientId: p.made('turn/steer').at(-1).clientUserMessageId, content: [] })
      p.over()
      await until('another look', () => p.turns === 7)
      check('codexlive90: words that stand there unread are pointed at, not said twice', /last message above/.test(p.made('turn/start').at(-1).input[0].text) && textsOf(p).filter((t) => t.includes('BACK')).length === 1)
      p.over(); await a.ends(4)
      check('codexlive90: nothing is taken between replies', a.rt.steer(a.human('late')) === false)

      // No answer at all: said, not repeated.
      L.openMs = 60
      p.on2 = (m) => (m === 'turn/steer' ? 'silent' : undefined)
      await a.go('fifth')
      a.rt.steer(a.human('GONE'))
      await pause(5)
      p.over(); await a.ends(5)
      check('codexlive90: when it is not certain they arrived, the person is told and nothing is sent twice', a.of('notice').some((n) => /not certain/.test(n.text)) && p.turns === 8)
      L.openMs = kept.openMs
      a.rt.dispose()
    }

    // ---- The app's own words: a report or a note, by name
    {
      const a = agent()
      const note = (ref: string): boolean => a.rt.steer({ text: `NOTE ${ref}`, ref, origin: { kind: 'peer', name: 'Ensemble' } })
      const read = (): string[] => a.of('steered').map((e) => e.ref)
      const end = () => a.of('turn-end').at(-1)!
      const sent = (p: Program, n: number) => until('the steer', () => p.made('turn/steer').length === n)
      a.rt.send(a.human('one'))
      note('early')
      const p = await (async () => { await until('the turn', () => a.of('progress').length > 0, 4000); return Program.all.at(-1)! })()
      same('codexlive90: a note that came while the program started is in the message, and read with it', [textsOf(p), read()], [['one\n\nNOTE early'], ['early']])
      note('a')
      await sent(p, 1)
      await pause(20)
      same('codexlive90: a note that was only accepted is not read yet', read(), ['early'])
      p.takes()
      await until('the word of it', () => read().length === 2)
      p.say('Report.', 'final_answer'); p.spent(); p.over(); await a.ends(1)
      same('codexlive90: it is read, said once, when it stands in the conversation', [read(), end().missed, end().resultText], [['early', 'a'], undefined, 'Report.'])

      // A finished report still counts, whatever is said about a note that came right after it.
      await a.go('two')
      p.say('Outcome: done', 'final_answer')
      note('b'); await sent(p, 2); p.takes()
      p.say('Nothing to add.', 'final_answer'); p.spent(); p.over(); await a.ends(2)
      same('codexlive90: a report that was complete is kept when a note comes after it', end().resultText, 'Outcome: done\n\nNothing to add.')
      await a.go('three')
      p.say('I will look first.', 'commentary')
      note('c'); await sent(p, 3); p.takes()
      p.say('Outcome: done', 'final_answer'); p.spent(); p.over(); await a.ends(3)
      same('codexlive90: a remark on the way is not taken for the report', end().resultText, 'Outcome: done')
      await a.go('four')
      p.say('First answer.', 'final_answer')
      a.rt.steer(a.human('do it differently')); await sent(p, 4); p.takes()
      p.say('Second answer.', 'final_answer'); p.spent(); p.over(); await a.ends(4)
      same('codexlive90: what the person says after an answer gets a new one, as before', end().resultText, 'Second answer.')

      // Refused, because the turn had just ended: a turn of its own inside the same reply.
      p.on2 = (m) => (m === 'turn/steer' ? new Error('no active turn to steer') : undefined)
      await a.go('five')
      const turns = p.turns
      p.say('Outcome: done', 'final_answer')
      note('d'); await sent(p, 5)
      p.over()
      await until('a turn for it', () => p.turns === turns + 1 && read().includes('d'))
      p.say('That changes one thing.', 'final_answer'); p.over(); await a.ends(5)
      same('codexlive90: a note that came too late is read in a turn of its own, and the report kept', [read().filter((x) => x === 'd').length, end().missed, end().resultText], [1, undefined, 'Outcome: done\n\nThat changes one thing.'])

      // Stopped: what the program still wrote down is read, the rest is not.
      p.on2 = () => undefined
      await a.go('six')
      note('e'); note('f'); await sent(p, 7)
      void a.rt.interrupt()
      p.takes(2)
      p.over('interrupted'); await a.ends(6)
      same('codexlive90: Stop: a note that reached the conversation is said to be read, one that did not is left to be given again', [end().status, read().slice(-1), end().missed], ['interrupted', ['e'], undefined])

      // Never answered: given again by the app, so the program that may still hold it goes.
      L.openMs = 60
      p.on2 = (m) => (m === 'turn/steer' ? 'silent' : undefined)
      await a.go('seven')
      p.say('Outcome: done', 'final_answer')
      note('g'); await sent(p, 8)
      p.over(); await a.ends(7)
      same('codexlive90: a note nobody can vouch for is listed as missed, without bothering the person', [end().status, end().missed, end().resultText, read().includes('g'), a.of('notice').length], ['done', ['g'], 'Outcome: done', false, 0])
      L.openMs = kept.openMs
      const q = await a.go('eight')
      check('codexlive90: and the program that may still hold it is gone before the next message', q !== p && p.killed && q.made('thread/resume').length === 1)
      q.over(); await a.ends(8)
      same('codexlive90: a miss is told once', end().missed, undefined)
      a.rt.dispose()

      // The older way: a run is stopped to take them in, and the next one says when it has them.
      const runs: Any[][] = [
        [{ type: 'thread.started', thread_id: 't' }, { type: 'turn.started' }, { type: 'item.completed', item: { id: 'x', type: 'agent_message', text: 'Outcome: done', phase: 'final_answer' } }, 'wait'],
        [{ type: 'turn.started' }, { type: 'item.completed', item: { id: 'y', type: 'agent_message', text: 'Nothing to add.', phase: 'final_answer' } }, { type: 'turn.completed', usage: null }],
      ]
      const events: RuntimeEvent[] = []
      const older = new (class extends (CodexRuntime as unknown as new (o: Any) => Any) {
        makeThread(): Any {
          return { runStreamed: async (_: Any, { signal }: { signal: AbortSignal }) => ({ events: (async function* () {
            for (const ev of runs.shift()!) {
              if (ev !== 'wait') yield ev
              else if (!signal.aborted) await new Promise((r) => signal.addEventListener('abort', r, { once: true }))
            }
          })() }) }
        }
      })({ account: { id: 'gpt', name: 'Fixture', provider: 'chatgpt' }, configDir: home, cwd, permission: 'ask', executable: 'scripted', host: { emit: (e: RuntimeEvent) => void events.push(e) } })
      older.send(a.human('one'))
      await until('its report', () => events.some((e) => e.type === 'text-end'))
      older.steer({ text: 'NOTE h', ref: 'h', origin: { kind: 'peer', name: 'Ensemble' } })
      const early = events.some((e) => e.type === 'steered')
      await until('its end', () => events.some((e) => e.type === 'turn-end'))
      const over = events.at(-1) as Extract<RuntimeEvent, { type: 'turn-end' }>
      same('codexlive90: the older way says the same: read once the run that carries it has begun, and the report is kept', [early, events.filter((e) => e.type === 'steered'), over.status, over.missed, over.resultText], [false, [{ type: 'steered', ref: 'h' }], 'done', undefined, 'Outcome: done\n\nNothing to add.'])
      older.dispose()
    }

    // ---- Stop
    {
      const a = agent()
      const p = await a.go('work')
      p.item('started', { type: 'commandExecution', id: 'c', command: 'sleep' })
      p.tell('item/agentMessage/delta', { itemId: 'm', delta: 'Half' })
      a.rt.steer(a.human('and this'))
      await until('the words', () => a.of('text-delta').length === 1)
      void a.rt.interrupt()
      await until('the stop', () => p.made('turn/interrupt').length === 1)
      p.over('interrupted'); await a.ends(1)
      await pause(10)
      same('codexlive90: Stop ends the reply, its rows, its commands and what was not read', [a.of('turn-end')[0].status, a.of('text-end')[0].text, a.of('tool-end').length, p.made('thread/backgroundTerminals/clean').length, p.turns], ['interrupted', 'Half', 1, 1, 1])
      L.stopMs = 40
      p.on2 = (m) => (m === 'turn/interrupt' ? 'silent' : undefined)
      await a.go('more')
      void a.rt.interrupt()
      await a.ends(2)
      check('codexlive90: a program that does not stop is ended', p.killed && a.of('turn-end')[1].status === 'interrupted')
      L.stopMs = kept.stopMs
      const q = await a.go('next')
      check('codexlive90: and the next message carries on in a new one', q !== p && q.made('thread/resume').length === 1)
      // Access asked for after Stop, or for a reply that is over.
      void a.rt.interrupt()
      same('codexlive90: a stopped reply is allowed nothing', [await q.ask('item/commandExecution/requestApproval', { command: 'rm' }), a.asks.length], [{ decision: 'decline' }, 0])
      a.rt.dispose()
    }

    // ---- When it asks
    {
      let say: 'allow' | 'deny' = 'allow'
      const a = agent({}, async () => ({ decision: say }))
      const p = await a.go('work')
      same('codexlive90: a command it asks about goes to the person', [await p.ask('item/commandExecution/requestApproval', { command: 'del x', reason: 'outside' }), a.asks[0].toolName, a.asks[0].detail], [{ decision: 'accept' }, 'Shell', 'outside'])
      say = 'deny'
      same('codexlive90: and their no is a no', await p.ask('item/fileChange/requestApproval', { itemId: 'f' }), { decision: 'decline' })
      same('codexlive90: also to more access', await p.ask('item/permissions/requestApproval', { permissions: { network: { enabled: true } }, cwd }), { permissions: {}, scope: 'turn' })
      say = 'allow'
      same('codexlive90: a service’s plain question can be answered', (await p.ask('mcpServer/elicitation/request', { serverName: 'crm', mode: 'form', message: 'OK?', requestedSchema: { type: 'object', properties: {} } })).action, 'accept')
      const n = a.asks.length
      same('codexlive90: a form to fill in or a page to visit is turned down', [(await p.ask('mcpServer/elicitation/request', { serverName: 'crm', mode: 'form', message: 'Name?', requestedSchema: { type: 'object', properties: { n: {} }, required: ['n'] } })).action, (await p.ask('mcpServer/elicitation/request', { serverName: 'crm', mode: 'url', url: 'https://x', message: 'Go' })).action, a.asks.length], ['decline', 'decline', n])
      same('codexlive90: its question reaches the person, a secret never does', await p.ask('item/tool/requestUserInput', { questions: [{ id: 'q', question: 'Colour?', options: null }, { id: 's', question: 'Password?', isSecret: true }] }), { answers: { q: { answers: ['Blue'] }, s: { answers: [] } } })
      check('codexlive90: anything unknown is refused at once, never left hanging', !!(await p.ask('attestation/generate', {})).error)
      a.rt.dispose()
      const b = agent({ jsonOnly: true })
      const q = await b.go('{}')
      same('codexlive90: a reply without actions asks nobody', [await q.ask('execCommandApproval', { command: ['x'] }), b.asks.length], [{ decision: 'denied' }, 0])
      b.rt.dispose()
    }

    // ---- How it ends badly
    {
      const a = agent()
      let p = await a.go('work')
      p.over('failed', { message: 'You have reached it', codexErrorInfo: 'usageLimitExceeded' }); await a.ends(1)
      await a.go('work'); p.over('failed', { message: 'No', codexErrorInfo: 'unauthorized' }); await a.ends(2)
      await a.go('work'); p.over('failed', { message: 'Odd', codexErrorInfo: null }); await a.ends(3)
      same('codexlive90: out of allowance, signed out and the rest are told apart', a.of('turn-end').map((e) => e.reason), ['limit', 'auth', 'other'])
      await a.go('work')
      p.leave(3); await a.ends(4)
      check('codexlive90: a program that dies ends the reply as one that died, and nothing is sent again', /stopped unexpectedly.*exited with code 3/.test(a.of('turn-end')[3].error!) && Program.all.at(-1) === p)
      // The order to start is never answered: it may be running, so it is not given to another program.
      p = await a.go('work'); p.over(); await a.ends(5)
      let older = 0
      CodexRuntime.prototype.send = function () { older++ }
      L.openMs = 40
      p.on2 = (m) => (m === 'turn/start' ? 'silent' : undefined)
      a.rt.send(a.human('unknown'))
      await a.ends(6)
      same('codexlive90: a turn that may have begun is never done again elsewhere', [a.of('turn-end')[5].status, older], ['error', 0])
      L.openMs = kept.openMs
      a.rt.dispose()
    }

    // ---- The older way
    {
      const seen: { text: string; o: Any; alive: boolean }[] = []
      const steered: string[] = []
      const revoked: string[] = []
      let last: Any
      CodexRuntime.prototype.send = function (this: Any, i: TurnInput) { last = this; seen.push({ text: i.text, o: this.o, alive: Program.all.some((p) => p.alive) }) }
      CodexRuntime.prototype.steer = function (i: TurnInput) { return !!steered.push(i.text) }
      CodexRuntime.prototype.revokeMedia = function (why: string) { revoked.push(why) }
      const finish = (id = 'thread-1'): void => { last.o.host.emit({ type: 'session', sessionId: id }); last.o.host.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 }) }

      const a = agent({ briefing: 'BRIEF' })
      const p = await a.go('one')
      check('codexlive90: a clip approved while it works is not taken into this reply', a.rt.steer(a.human('see', { nativeVideoFor: 'gpt' })) === false)
      p.over(); await a.ends(1)
      a.rt.send(a.human('watch', { nativeVideoFor: 'gpt', nativeTimeline: ['C:/a.mp4'] }))
      await until('the older way', () => seen.length === 1)
      same('codexlive90: native video takes the older way, in the same conversation, with the lasting program gone first', [seen[0].o.resumeId, seen[0].o.briefed, seen[0].alive], ['thread-1', true, false])
      check('codexlive90: it says that words would cut a step short there', a.rt.steersAtStep === false && a.rt.steer(a.human('more')) && steered[0] === 'more')
      a.rt.revokeMedia('offline')
      same('codexlive90: offline reaches it', revoked, ['offline'])
      finish(); await a.ends(2)
      const q = await a.go('back')
      check('codexlive90: the next message is live again, same conversation, no second briefing', a.rt.steersAtStep && q !== p && q.made('thread/resume')[0]?.threadId === 'thread-1' && !textsOf(q)[0].includes('BRIEF'))
      a.rt.dispose()

      const g = agent({ guard: { check: async () => ({ allow: false }), shell: false, network: false } })
      const n = Program.all.length
      g.rt.send(g.human('unattended'))
      await until('the older way', () => seen.length === 2)
      same('codexlive90: a run nobody is watching never starts the lasting program', Program.all.length, n)
      finish(); await g.ends(1)
      g.rt.dispose()

      // It never says hello: this reply and the next few take the older way at once.
      L.helloMs = 60
      Program.next = { on2: () => 'silent' }
      const f = agent({ briefing: 'BRIEF' })
      f.rt.send(f.human('first'))
      await pause(10)
      f.rt.steer(f.human('and second'))
      f.rt.steer({ text: 'and a note', ref: 'n1', origin: { kind: 'peer', name: 'Ensemble' } })
      await until('the older way', () => seen.length === 3)
      same('codexlive90: a silent program: the reply goes the older way with all that was said, unbriefed', [seen[2].text, seen[2].o.briefed, seen[2].o.resumeId], ['first\n\nand second\n\nand a note', false, undefined])
      const before = f.of('steered').length
      last.o.host.emit({ type: 'progress', kind: 'accepted' })
      same('codexlive90: a note in it is read once that turn has begun', [before, f.of('steered').map((e) => e.ref)], [0, ['n1']])
      finish('thread-9'); await f.ends(1)
      const m = Program.all.length
      f.rt.send(f.human('next'))
      await until('the older way', () => seen.length === 4)
      same('codexlive90: it is not tried again for every message', [Program.all.length, seen[3].o.resumeId], [m, 'thread-9'])
      finish('thread-9'); await f.ends(2)
      L.resting.clear()
      L.helloMs = kept.helloMs
      // Too old to know the method that opens a conversation.
      Program.next = { on2: (x) => (x === 'thread/resume' ? new Error('unknown method') : undefined) }
      f.rt.send(f.human('third'))
      await until('the older way', () => seen.length === 5)
      same('codexlive90: a program without the method: the older way, once', seen[4].text, 'third')
      finish('thread-9'); await f.ends(3)
      Program.next = {}
      f.rt.dispose()
    }

    // ---- Pictures, long lines, speeds
    {
      const a = agent()
      const p = await a.go('draw')
      const dir = path.join(home, 'generated_images', 'thread-1')
      fs.mkdirSync(dir, { recursive: true })
      const [one, two] = ['one.png', 'two.png'].map((f) => path.join(dir, f))
      fs.writeFileSync(one, 'x'); fs.writeFileSync(two, 'x')
      p.item('completed', { type: 'imageGeneration', id: 'i', savedPath: one })
      await until('the picture', () => a.of('image').length === 1)
      // A tool's answer of several megabytes, in pieces that split a letter.
      const line = Buffer.from(`${JSON.stringify({ method: 'item/completed', params: { threadId: 'thread-1', turnId: 'turn-1', item: { type: 'mcpToolCall', id: 't', server: 'crm', tool: 'list', arguments: {}, status: 'completed', result: { content: [{ type: 'text', text: 'žluťoučký' }, { type: 'image', data: 'A'.repeat(3_000_000) }] } } } })}\n`)
      const cut = line.indexOf(Buffer.from('ž')) + 1
      const t = performance.now()
      for (const part of [line.subarray(0, cut), ...Array.from({ length: Math.ceil((line.length - cut) / 65536) }, (_, i) => line.subarray(cut + i * 65536, cut + (i + 1) * 65536))]) p.stdout.write(part)
      await until('the row', () => a.of('tool-end').length === 1)
      check('codexlive90: a long answer arrives whole and quickly, its picture counted and not copied', a.of('tool-end')[0].output.startsWith('žluťoučký') && a.of('tool-end')[0].output.length < 400 && performance.now() - t < 1500)
      p.over(); await a.ends(1)
      same('codexlive90: each generated picture is shown once, the first as soon as it is there', a.of('image').map((e) => e.path), [one, two])
      a.rt.dispose()

      same('codexlive90: speeds, slowest first, without standard or slower ones, credits marked', codexSpeeds([
        { id: 'ultrafast', name: 'Ultrafast', description: '3x speed, uses credits' }, { id: 'default', name: 'Standard' }, { id: 'flex', name: 'Flex' }, { id: 'priority', name: 'Fast', description: '1.5x speed, increased usage' },
      ]), [{ id: 'priority', name: 'Fast', description: '1.5x speed, increased usage' }, { id: 'ultrafast', name: 'Ultrafast', description: '3x speed, uses credits', extra: true }])
      const models = await discoverModels(async () => ({ data: [
        { model: 'a', displayName: 'A', description: '', hidden: false, isDefault: true, serviceTiers: [{ id: 'priority', name: 'Fast', description: '2x speed' }] },
        { model: 'b', displayName: 'B', description: '', hidden: false, isDefault: false, serviceTiers: [] },
      ] }))
      same('codexlive90: a model lists its speeds, or none', models.map((x) => x.speeds?.map((y) => y.id)), [['priority'], undefined])
    }
    await until('every program gone', () => !Program.all.some((p) => p.alive), 3000)
    same('codexlive90: no program is left', CodexWire.running.size, 0)
  } finally {
    for (const rt of made) rt.dispose()
    CodexWire.launch = kept.launch
    CodexRuntime.prototype.send = kept.send
    CodexRuntime.prototype.steer = kept.steer
    CodexRuntime.prototype.revokeMedia = kept.revoke
    Object.assign(L, { helloMs: kept.helloMs, openMs: kept.openMs, stopMs: kept.stopMs })
    L.resting.clear()
    Program.next = {}
    fs.rmSync(home, { recursive: true, force: true })
  }
}
