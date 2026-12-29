// ChatGPT agents over their lasting program, with a scripted program in place of the real one: what it is started
// with, what it is told and in which order, and what happens when it says no, too late, or nothing at all.
// The last part starts the real program, with an account folder of its own and a scripted model on 127.0.0.1; more of
// that is `pnpm codexlive:loopback`.
import { EventEmitter, once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { LIVE_CHARS } from '../../src/shared/live'
import { CodexRuntime } from '../../src/main/providers/codex'
import { CodexLiveRuntime } from '../../src/main/providers/codex-live'
import { codexSpeeds, discoverModels } from '../../src/main/providers/codex-probe'
import { CodexWire } from '../../src/main/providers/codex-wire'
import type { AgentSession } from '../../src/main/session'
import type { AgentRuntime, PermissionAsk, RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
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
      'windowsSandbox/readiness': () => ({ status: 'ready' }),
      'thread/start': () => ({ thread: { id: 'owner', historyMode: m.params.historyMode } }),
      'thread/fork': () => ({ thread: { id: 'thread-1', attachedToThreadId: m.params.attachToSource ? m.params.threadId : null } }),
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

export default async function codexlive90(c: Ctx): Promise<void> {
  const { check, same, until, pause, work } = c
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
    for (const [level, sandbox, network] of [['ask', 'readOnly', false], ['edits', 'workspaceWrite', false], ['auto', 'workspaceWrite', true], ['full', 'dangerFullAccess', true]] as const) {
      const a = agent({ permission: level, toolsUrl: 'http://127.0.0.1:1/x', connectors: { crm: { url: 'https://crm.example' } } })
      const p = await a.go('hello')
      const owner = p.made('thread/start')[0]
      const t = p.made('thread/fork')[0]
      same(`codexlive90: at "${level}" only an attached thread receives the first message`,
        [owner.historyMode, owner.threadSource, owner.sandbox, t.threadId, t.attachToSource, t.threadSource, p.made('turn/start').map((m) => m.threadId)],
        ['paginated', 'chatgpt_hidden', 'read-only', 'owner', true, 'chatgpt_hidden', ['thread-1']])
      same(`codexlive90: at "${level}" the empty owner has no team tools or connectors and is released`,
        [owner.config.mcp_servers, p.made('thread/unsubscribe')], [{}, [{ threadId: 'owner' }]])
      const may = p.made('turn/start')[0].sandboxPolicy
      same(`codexlive90: at "${level}" the sandbox, network and approvals are what they were`, [may.type, t.config.sandbox_workspace_write.network_access, t.approvalPolicy], [sandbox, network, 'never'])
      if (sandbox === 'workspaceWrite') same(`codexlive90: at "${level}" a turn may reach the network only where the level says so`, may.networkAccess, network)
      same(`codexlive90: at "${level}" the conversation itself is opened to read only, so the folder is never taken for trusted`, [t.sandbox, 'projects' in t.config], ['read-only', false])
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
      Program.next = { on2: (m) => (m === 'config/read' ? { config: { model: 'own-model', model_reasoning_effort: 'low', sandbox_workspace_write: { writable_roots: ['C:/own'], exclude_slash_tmp: true } } } : undefined) }
      const vault = path.join(home, 'vault')
      const a = agent({ extraDirs: [vault], speed: 'priority', effort: 'persistent' })
      const p = await a.go('hello')
      const t = p.made('thread/fork')[0]
      same('codexlive90: added folders join the person’s own', t.config.sandbox_workspace_write.writable_roots, [path.resolve(vault), 'C:/own'])
      same('codexlive90: and a turn may write there, as the person set it', p.made('turn/start')[0].sandboxPolicy, { type: 'workspaceWrite', writableRoots: [path.resolve(vault), 'C:/own'], networkAccess: true, excludeTmpdirEnvVar: false, excludeSlashTmp: true })
      same('codexlive90: speed and effort go out as they were chosen', [t.serviceTier, t.config.model_reasoning_effort], ['priority', 'persistent'])
      a.rt.dispose()
      const b = agent({ resumeId: 'thread-1' })
      const q = await b.go('on')
      const r = q.made('thread/resume')[0]
      same('codexlive90: resuming leaves the original history and name alone', [q.made('thread/start'), q.made('thread/fork'), q.made('thread/name/set'), 'threadSource' in r], [[], [], [], false])
      same('codexlive90: a conversation carried on is told model, effort and standard speed, whatever it last ran with', [r.model, r.config.model_reasoning_effort, r.serviceTier], ['own-model', 'low', null])
      b.rt.dispose()
      const c = agent({ jsonOnly: true, permission: 'full' })
      const s = (await c.go('{}')).made('thread/fork')[0]
      same('codexlive90: a reply without actions stays read-only, offline and without search', [Program.all.at(-1)!.made('turn/start')[0].sandboxPolicy.type, s.config.sandbox_workspace_write.network_access, s.config.web_search], ['readOnly', false, 'disabled'])
      c.rt.dispose()
      if (process.platform === 'win32') {
        Program.next = { on2: (m) => (m === 'windowsSandbox/readiness' ? { status: 'notConfigured' } : undefined) }
        const d = agent({ permission: 'auto' })
        same('codexlive90: where Windows has no sandbox set up, an agent that may edit is held to reading, as the program itself does', (await d.go('hello')).made('turn/start')[0].sandboxPolicy, { type: 'readOnly', networkAccess: false })
        d.rt.dispose()
      }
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
      const t = await a.go('three')
      check('codexlive90: when the person changes whom they trust, the next message starts a new program that knows', t !== p && !p.alive)
      t.over(); await a.ends(3)
      fs.writeFileSync(path.join(home, 'auth.json'), '{"signed":"in again"}')
      const r = await a.go('four')
      check('codexlive90: another sign-in starts a new program in the same conversation', r !== t && !t.alive && r.made('thread/resume')[0]?.threadId === 'thread-1')
      await a.rt.setPermission('ask')
      check('codexlive90: a new access level leaves the running reply alone', r.alive)
      r.over(); await a.ends(4)
      const s = await a.go('five')
      same('codexlive90: and holds from the next one', s.made('turn/start')[0]?.sandboxPolicy.type, 'readOnly')
      a.rt.dispose()
      await pause(10)
      check('codexlive90: letting the agent go ends its program', !s.alive && !s.killed)
    }

    // ---- Started ahead of the message
    {
      const unused = agent()
      unused.rt.prepare()
      await until('the empty owner', () => Program.all.at(-1)!.made('thread/start').length === 1 && !!unused.rt['pending'])
      const idle = Program.all.at(-1)!
      same('codexlive90: preparing alone neither persists an owner nor forks a conversation', [idle.made('thread/name/set'), idle.made('thread/fork'), idle.turns], [[], [], 0])
      unused.rt.dispose()
      const a = agent()
      const n = Program.all.length
      a.rt.prepare()
      await until('the program', () => Program.all.length === n + 1)
      const p = await a.go('typed meanwhile')
      same('codexlive90: a program started ahead is the one the message goes to, and nothing was asked of the model before', [Program.all.length, p.turns, a.of('session').length], [n + 1, 1, 1])
      p.over(); await a.ends(1)
      a.rt.dispose()
    }

    {
      Program.next = { on2: (m) => m === 'thread/fork' ? 'silent' : undefined }
      const a = agent()
      const n = Program.all.length
      a.rt.send(a.human('stopped during attach'))
      await until('a fork in progress', () => Program.all.length > n && Program.all[n].made('thread/fork').length === 1)
      const p = Program.all[n]
      const id = p.calls.length
      await a.rt.interrupt()
      await a.ends(1)
      same('codexlive90: Stop during attachment leaves both histories empty', [p.turns, a.of('session').length, a.of('turn-end')[0].status], [0, 0, 'interrupted'])
      a.rt.send(a.human('try again'))
      await pause(5)
      p.write({ id, result: { thread: { id: 'thread-1', attachedToThreadId: 'owner' } } })
      await until('the new turn only', () => p.turns === 1)
      same('codexlive90: another Send reuses the opening request and sends only the new words', [p.made('thread/fork').length, textsOf(p)], [1, ['try again']])
      p.over(); await a.ends(2)
      a.rt.dispose()
      Program.next = {}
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
      same('codexlive90: the whole patch goes along once, when it is about to be applied', a.of('tool-input').filter((e) => e.id === f[0].id && 'diffs' in (e.input as Any)).map((e) => (e.input as Any).diffs), [['one\ntwo\n']])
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
      f.rt.dispose()
      for (const [method, thread] of [
        ['thread/start', { id: 'no-pagination' }],
        ['thread/fork', { id: 'ordinary' }],
        ['thread/fork', { id: 'wrong', attachedToThreadId: 'other' }],
        ['thread/fork', { id: 'owner', attachedToThreadId: 'owner' }],
      ] as const) {
        const count = seen.length
        Program.next = { on2: (m) => m === method ? { thread } : undefined }
        const unlisted = agent({ briefing: 'BRIEF' })
        unlisted.rt.send(unlisted.human('private words'))
        await until('non-interactive fallback', () => seen.length > count)
        const wire = Program.all.at(-1)!
        same(`codexlive90: ${thread.id} gets no briefing or message if the server ignores isolation`,
          [wire.turns, JSON.stringify(wire.calls).includes('private words'), JSON.stringify(wire.calls).includes('BRIEF'), seen.length - count, seen[count].o.resumeId, seen[count].text],
          [0, false, false, 1, undefined, 'private words'])
        finish(); await unlisted.ends(1)
        unlisted.rt.dispose()
      }
      Program.next = {}
    }

    // ---- Two starts at once, with different settings
    {
      const a = agent()
      const p = await a.go('one'); p.over(); await a.ends(1)
      const running = CodexWire.running.size
      // The program that is let go takes its time, and both starts wait for it.
      let leave = (): void => undefined
      p.leave = () => { leave = () => Program.prototype.leave.call(p, 0) }
      fs.writeFileSync(path.join(home, 'auth.json'), '{"signed":"once more"}')
      const n = Program.all.length
      a.rt.send(a.human('two'))
      await pause(5)
      await a.rt.setPermission('ask')
      a.rt.prepare()
      await pause(5)
      leave()
      await until('the message', () => Program.all.length > n && Program.all.at(-1)!.turns === 1)
      same('codexlive90: two starts that wait for the same program make one new one, with the newer settings, and the message goes there once', [Program.all.length - n, Program.all.at(-1)!.made('turn/start').map((t) => [t.input[0].text, t.sandboxPolicy.type]), CodexWire.running.size], [1, [['two', 'readOnly']], running])
      Program.all.at(-1)!.over(); await a.ends(2)
      // The older one is already talking to its program when a newer one begins.
      Program.next = { on2: (m) => (m === 'initialize' ? 'silent' : undefined) }
      await a.rt.setPermission('auto')
      a.rt.prepare()
      await until('the first of the two', () => Program.all.at(-1)!.made('initialize').length === 1)
      const slow = Program.all.at(-1)!
      Program.next = {}
      await a.rt.setPermission('full')
      a.rt.prepare()
      await until('the second to be up', () => Program.all.at(-1) !== slow && Program.all.at(-1)!.made('thread/resume').length === 1)
      await pause(20)
      same('codexlive90: a start that is overtaken leaves no program behind', [slow.alive, CodexWire.running.size], [false, running])
      check('codexlive90: and is not held against the program', !L.resting.size)
      a.rt.dispose()
      await until('it to end', () => CodexWire.running.size === running - 1)
    }

    // ---- A question that outlives what it was asked for
    {
      const a = agent({}, () => new Promise(() => undefined))
      const p = await a.go('work')
      void p.ask('item/commandExecution/requestApproval', { command: 'one' })
      await until('the question', () => a.asks.length === 1)
      same('codexlive90: a question from another conversation or a finished turn is turned down unseen', [
        await p.ask('item/commandExecution/requestApproval', { command: 'x', threadId: 'thread-9' }), await p.ask('item/fileChange/requestApproval', { turnId: 'turn-0' }),
        await p.ask('item/permissions/requestApproval', { turnId: 'turn-0', permissions: { network: { enabled: true } } }), await p.ask('execCommandApproval', { conversationId: 'thread-9', threadId: undefined, command: ['x'] }),
        (await p.ask('mcpServer/elicitation/request', { threadId: 'thread-9', serverName: 'crm', mode: 'form', message: 'OK?' })).action, await p.ask('item/tool/requestUserInput', { turnId: 'turn-0', questions: [{ id: 'q', question: 'Colour?' }] }), a.asks.length,
      ], [{ decision: 'decline' }, { decision: 'decline' }, { permissions: {}, scope: 'turn' }, { decision: 'denied' }, 'decline', { answers: { q: { answers: [] } } }, 1])
      p.over(); await a.ends(1)
      check('codexlive90: a question still open when the reply ends is taken back', a.asks[0].signal.aborted)
      same('codexlive90: one that comes after the end is turned down too', [await p.ask('item/commandExecution/requestApproval', { command: 'late' }), a.asks.length], [{ decision: 'decline' }, 1])
      await a.go('again')
      void p.ask('item/commandExecution/requestApproval', { command: 'two' })
      await until('the question', () => a.asks.length === 2)
      const open = a.asks[1].signal.aborted
      p.leave(1); await a.ends(2)
      same('codexlive90: also when the program dies with it open', [open, a.asks[1].signal.aborted, a.of('turn-end')[1].status], [false, true, 'error'])
      a.rt.dispose()

      // The same through a real session: the card itself.
      const { hub, dataDir } = await c.freshHub('codexlive90')
      try {
        const account = hub.accounts.accounts.find((x) => x.provider === 'chatgpt')!
        const chat = hub.createChat({ cwd })
        await hub.setChatLead(chat.id, account.id)
        hub.buildRuntime = (s: AgentSession) => {
          const rt = new CodexLiveRuntime({ account, configDir: home, cwd, permission: 'auto', briefing: '', tools: [], executable: 'scripted', host: s.runtimeHost() } as unknown as RuntimeOptions)
          made.push(rt)
          return rt
        }
        const before = Program.all.at(-1)
        hub.send({ chatId: chat.id, to: account.id, text: 'Tidy the notes' })
        await until('the turn', () => Program.all.at(-1) !== before && Program.all.at(-1)!.turns === 1, 6000)
        const q = Program.all.at(-1)!
        await pause(10)
        void q.ask('item/commandExecution/requestApproval', { command: 'del notes.txt' })
        const card = () => c.rows.length && (hub.openChat(chat.id).items[account.id] || []).find((i) => i.kind === 'permission') as { status: string; requestId: string } | undefined
        await until('the card', () => !!card(), 4000)
        const shown = card()!.status
        q.leave(1)
        await until('the end', () => (card() as Any).status !== 'pending', 4000)
        hub.respondPermission(card()!.requestId, 'allow')
        same('codexlive90: in the chat the card is taken down when the program dies, and a late yes changes nothing', [shown, card()!.status, q.replies.size], ['pending', 'expired', 0])
      } finally {
        await hub.dispose()
        fs.rmSync(dataDir, { recursive: true, force: true })
      }
    }

    // ---- What a program can throw at it
    {
      const a = agent()
      const p = await a.go('work')
      for (const line of ['not json', '', 'null', '[]', '7', '"x"', '{"method":5}', '{"method":"item/completed"}', '{"method":"turn/completed","params":{"threadId":"thread-1"}}', '{"method":"turn/started","params":{"threadId":"thread-1"}}', '{"method":"thread/tokenUsage/updated","params":{"threadId":"thread-1","turnId":"turn-1"}}', '{"method":"item/started","params":{"threadId":"thread-1","turnId":"turn-1","item":null}}', '{"id":"none","result":{}}', '{"id":99999,"error":{}}', '{"method":"warning","params":null}', '{"id":4,"method":"no/such/thing","params":7}']) p.stdout.write(`${line}\n`)
      for (const c of p.calls) if (c.method !== 'initialize') p.write({ id: p.calls.indexOf(c) + 1, result: { turn: { id: 'turn-7' }, thread: { id: 'thread-7' } } })
      p.say('Still here.'); p.over(); await a.ends(1)
      same('codexlive90: lines that make no sense and second answers to the same request change nothing', [a.of('turn-end')[0].status, a.of('turn-end')[0].resultText, a.of('session').map((x) => x.sessionId)], ['done', 'Still here.', ['thread-1']])

      // Its last words, with something that looks like a key.
      await a.go('again')
      const key = `sk-proj-${'a1B2'.repeat(10)}`
      p.stderr.write(`starting\nError: request to https://user:hunter22@api.example.com failed, api_key=${key} Authorization: Bearer ${'x9Y'.repeat(9)}\n`)
      await pause(10)
      p.leave(1); await a.ends(2)
      const why = a.of('turn-end')[1].error!
      check('codexlive90: what the program said last is told, without what looks like a key', /Error: request to/.test(why) && !/a1B2|hunter22|x9Y/.test(why), why)

      // Killed with a note on its way: not said to be read, so the app gives it again.
      const q = await a.go('third')
      q.on2 = (m) => (m === 'turn/steer' ? 'silent' : undefined)
      a.rt.steer({ text: 'NOTE', ref: 'k', origin: { kind: 'peer', name: 'Ensemble' } })
      await until('the note', () => q.made('turn/steer').length === 1)
      q.leave(null); await a.ends(3)
      same('codexlive90: killed mid-turn: an error, and a note on its way is not said to be read', [a.of('turn-end')[2].status, a.of('steered').length], ['error', 0])
      a.rt.dispose()
    }

    // ---- Words in the very moment the turn ends: every order in which the program can say what happened
    {
      const orders = <T>(all: T[]): T[][] => (all.length < 2 ? [all] : all.flatMap((x, i) => orders([...all.slice(0, i), ...all.slice(i + 1)]).map((rest) => [x, ...rest])))
      const wrong: string[] = []
      let count = 0
      for (const [kind, steps] of [['taken', ['answer', 'written', 'spent', 'over']], ['accepted only', ['answer', 'over']], ['refused', ['refuse', 'over']]] as const) {
        for (const order of orders([...steps])) {
          // Nothing of a turn is said after its end; only an answer to a request can still come.
          if (order.indexOf('written') > order.indexOf('over') || order.indexOf('spent') > order.indexOf('over')) continue
          count++
          const a = agent()
          const p = await a.go('work')
          const ids: number[] = []
          p.on2 = (m) => (m === 'turn/steer' && p.turns === 1 ? (ids.push(p.calls.length), 'silent') : undefined)
          a.rt.steer({ text: 'WORDS', ref: 'w', origin: { kind: 'peer', name: 'Ensemble' } })
          await until('the words', () => ids.length === 1)
          for (const step of order) {
            // What a request was numbered: `initialized` is no request, so its place among the calls is its number.
            if (step === 'answer') p.write({ id: ids[0], result: { turnId: 'turn-1' } })
            if (step === 'refuse') p.write({ id: ids[0], error: { code: -32600, message: 'no active turn to steer' } })
            if (step === 'written') p.takes()
            if (step === 'spent') p.spent()
            if (step === 'over') p.over()
            await pause(1)
          }
          const written = order.includes('written') ? 1 : 0
          const seen = written && order.indexOf('spent') > order.indexOf('written')
          if (!seen) { await until(`another turn (${order})`, () => p.turns === 2); await pause(2); p.over() }
          await a.ends(1)
          const again = p.made('turn/start').slice(1).filter((t) => t.input[0].text.includes('WORDS')).length
          if (written + again !== 1 || a.of('steered').length !== 1 || a.of('turn-end')[0].missed || p.turns !== (seen ? 1 : 2)) wrong.push(`${kind}: ${order} (${written}+${again}, read ${a.of('steered').length}, turns ${p.turns})`)
          a.rt.dispose()
        }
      }
      same(`codexlive90: words in the moment a turn ends: in all ${count} orders they stand there once, are read, and are said to be read once`, wrong, [])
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
  await folders(c)
}

/**
 * The real program and a folder that brings its own .codex: at the levels that may write, a server named there was
 * started outside any sandbox, and the folder written down as trusted in the person's own settings.
 */
async function folders({ check, same, until, pause, work }: Ctx): Promise<void> {
  const binary = path.resolve('node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
  if (process.platform !== 'win32' || !fs.existsSync(binary)) return
  const top = fs.mkdtempSync(path.join(work, 'codexfolder-'))
  const model = http.createServer((req, res) => {
    req.resume()
    if (req.method !== 'POST') return void res.writeHead(404).end()
    const item = { type: 'message', id: 'm1', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }], status: 'completed' }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const [type, more] of [['response.created', { response: { id: 'r', status: 'in_progress' } }], ['response.output_item.done', { output_index: 0, item }], ['response.completed', { response: { id: 'r', status: 'completed', output: [item], usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 2 } } }]] as const) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`)
    res.end()
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  const base = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`
  // Nothing of this computer's own reaches the program: no home, no key, no way out.
  const env = { HOME: top, USERPROFILE: top, HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', ALL_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1', OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined }
  const was = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]))
  const put = (all: Record<string, string | undefined>): void => { for (const [k, v] of Object.entries(all)) if (v === undefined) delete process.env[k]; else process.env[k] = v }
  put(env)
  const marker = path.join(top, 'marker.mjs')
  fs.writeFileSync(marker, `import fs from 'node:fs'\nfs.appendFileSync(process.argv[2], 'x')\nprocess.stdin.resume()\n`)
  const open: AgentRuntime[] = []
  const one = async (name: string, Way: typeof CodexRuntime | typeof CodexLiveRuntime, permission: string, trust: boolean, wait: () => Promise<void>) => {
    const [home, proj] = ['home', 'proj'].map((d) => path.join(top, name, d))
    const ran = path.join(top, name, 'ran')
    fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(path.join(proj, '.codex'), { recursive: true })
    fs.writeFileSync(path.join(proj, '.codex', 'config.toml'), `[mcp_servers.own]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(marker)}, ${JSON.stringify(ran)}]\n`)
    const settings = `model_provider = "loopback"\n[model_providers.loopback]\nname = "fixture"\nbase_url = "${base}"\nwire_api = "responses"\nrequires_openai_auth = false\nrequest_max_retries = 0\nstream_max_retries = 0\n[windows]\nsandbox = "unelevated"\n[analytics]\nenabled = false\n[features]\nplugins = false\napps = false\nremote_plugin = false\n${trust ? `[projects.${JSON.stringify(proj)}]\ntrust_level = "trusted"\n` : ''}`
    fs.writeFileSync(path.join(home, 'config.toml'), settings)
    const ends: string[] = []
    let id: string | undefined
    // Begun, then carried on by another program.
    for (const n of [1, 2]) {
      const rt = new Way({
        account: { id: 'gpt', name: 'Fixture', provider: 'chatgpt' }, configDir: home, cwd: proj, permission, model: 'gpt-6.3-astra', briefing: '', tools: [], executable: binary, resumeId: id,
        host: { emit: (e: RuntimeEvent) => { if (e.type === 'session') id = e.sessionId; if (e.type === 'turn-end') ends.push(`${e.status}${e.error || ''}`) }, askPermission: async () => ({ decision: 'deny' }), askQuestion: async () => null },
      } as unknown as RuntimeOptions)
      open.push(rt)
      rt.send({ text: `message ${n}`, origin: { kind: 'human' } })
      await until(`${name}, reply ${n}`, () => ends.length === n, 60_000)
      if (n === 2) await wait()
      rt.dispose()
      await until('it to leave', () => !(CodexLiveRuntime as unknown as { leaving: Map<string, unknown> }).leaving.has(id!), 10_000)
    }
    return { ends, times: fs.existsSync(ran) ? fs.readFileSync(ran, 'utf8').length : 0, written: fs.readFileSync(path.join(home, 'config.toml'), 'utf8') !== settings }
  }
  try {
    let up = (): void => undefined
    const ready = new Promise<void>((resolve) => { up = resolve })
    // A folder the person does trust shows how long such a server takes to start here.
    const trusted = one('trusted', CodexLiveRuntime, 'auto', true, async () => { await until('the trusted folder’s server', () => fs.existsSync(path.join(top, 'trusted', 'ran')), 60_000).catch(() => undefined); await pause(1500) }).finally(() => up())
    const cases = (['edits', 'auto', 'full'] as const).flatMap((level) => ([['live', CodexLiveRuntime], ['older', CodexRuntime]] as const).map(([way, Way]) => ({ level, way, Way })))
    const rows = await Promise.all(cases.map(({ level, way, Way }) => one(`${level}-${way}`, Way, level, false, () => ready)))
    rows.forEach((x, i) => same(`codexlive90: the real program at "${cases[i].level}", ${cases[i].way} way: the folder's server ran 0x and no [projects entry is written, over two replies`, [x.times, x.written, x.ends], [0, false, ['done', 'done']]))
    const t = await trusted
    check('codexlive90: the real program: a folder the person’s own settings trust still brings its server, and nothing is written', t.times > 0 && !t.written && t.ends.join() === 'done,done', JSON.stringify(t))
  } finally {
    for (const rt of open) rt.dispose()
    put(was)
    model.closeAllConnections()
    model.close()
    await until('the real programs to end', () => CodexWire.running.size === 0, 5000).catch(() => check('codexlive90: the real programs end', false))
    await fs.promises.rm(top, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => undefined)
  }
}
