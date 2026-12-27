import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { PermissionLevel, QuestionSpec } from '@shared/types'
import { videoFailure, videoReceipt, videoToolInput, videoToolKind } from '@shared/astra'
import { isLimitText } from '@shared/limits'
import { LIVE_CHARS, lineCount, liveTail } from '@shared/live'
import { IMAGE_EXT } from '@shared/tools'
import { HAND_BACK_WORDS, summaryPoint } from '../saver/codex'
import { clip, uid } from '../util'
import {
  allowNativeVideo, codexConfig, codexHome, CodexRuntime, codexServers, codexSocialBlocks, codexUsage, fingerprints, generatedImages, openedPage, prettyCommand, threadOptions, codexHooks, GATE
} from './codex'
import { mediaRecord, shortenedReceipt } from './codex-media'
import { CodexWire, WireError, WireGone, type FileChangeRow, type LiveItem, type SandboxPolicy, type TokenCount, type TurnFailure, type UserInput } from './codex-wire'
import { CODEX_WAITS, CODEX_WAITS_OLD } from '@shared/own-work'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, RuntimeOptions, TurnInput } from './types'

// ChatGPT agents over a lasting program (`codex app-server`): it starts once and stays between replies, words join
// a reply that is under way, and what a step prints or writes is heard while it happens.
//
// codex.ts, one program per reply, stays for what needs it: native video, runs nobody is watching, and whenever the
// lasting program does not start or answer. Both keep the same conversation files, so an agent moves between them
// from one reply to the next. Only one program may hold a conversation at a time; the other is let go first.

/** Words given to the agent while it works. */
interface Steer {
  id: string
  input: TurnInput
  /** waiting: not sent yet. sent: no answer yet. taken: accepted. refused: certainly not in the turn. unclear: no answer came. */
  state: 'waiting' | 'sent' | 'taken' | 'refused' | 'unclear'
  answered?: Promise<void>
  /** The words stand in the conversation. */
  written?: boolean
  /** The model has answered at least once since. */
  read?: boolean
}

/** One piece of work for the app. Usually one turn of the program; more when words came too late for the first. */
interface Work {
  startedAt: number
  steers: Steer[]
  /** The program's turn under way, once it is known. */
  turnId: string | null
  /** Ends the wait for the turn under way. */
  settle: ((end: TurnOver) => void) | null
  /** Ends the wait for anything before the turn: the program starting. */
  stop: AbortController
  /** Takes down what the turn under way still asks the person. */
  asking: AbortController
  open: Map<string, { name: string; input: unknown }>
  texts: Map<string, { kind: 'text' | 'thinking'; text: string }>
  printed: Map<string, string>
  ranCommands: boolean
  shown: Set<string>
  todo: string | null
  /** The last thing the agent said, and whether it is an answer rather than a word along the way. */
  last: string
  complete: boolean
  /** Answers that were complete when only the app's own words came in after them. What follows is added to them. */
  said: string[]
  /** Words with a name of their own (TurnInput.ref) in the message that is about to be sent. */
  carried: TurnInput[]
  /** The names of words this reply is not known to have read. */
  missed: string[]
  steps: number
  total?: TokenCount
  /** What the conversation had used before this reply, for a copy: its running total starts at the original's. */
  base?: TokenCount
  stopTimer: ReturnType<typeof setTimeout> | undefined
}

interface TurnOver { error?: string; info?: unknown; stopped?: boolean }

/** Reasons a turn failed that mean the allowance is used up, as the program names them. */
const LIMITS = new Set(['usageLimitExceeded', 'rateLimitExceeded', 'apiKeySpendLimitExceeded', 'projectSpendLimitExceeded', 'organizationSpendLimitExceeded'])

const settingsOf = (home: string): string => {
  let text = ''
  try {
    text = fs.readFileSync(path.join(home, 'config.toml'), 'utf8')
  } catch {
    /* no settings of its own */
  }
  return createHash('sha1').update(text.trim()).digest('hex')
}
/** The folder and those above it up to its project's own: the program reads instructions and settings in all of them. */
const foldersOf = (cwd: string): string[] => {
  const all = [path.resolve(cwd)]
  while (!fs.existsSync(path.join(all[all.length - 1], '.git'))) {
    const up = path.dirname(all[all.length - 1])
    if (up === all[all.length - 1]) return all.slice(0, 1) // In no project: only its own count.
    all.push(up)
  }
  return all
}
const kindOf = (c: FileChangeRow): string => (typeof c.kind === 'string' ? c.kind : c.kind?.type || 'update')
const stampOf = (file: string): string => {
  try {
    const s = fs.statSync(file)
    return `${s.mtimeMs}:${s.size}`
  } catch {
    return '-'
  }
}

export class CodexLiveRuntime implements AgentRuntime {
  /**
   * How long the program gets to start and say hello, and then to open the conversation. Past it, this reply takes
   * the older way. It takes 0.2 s on a quiet computer and has taken 3 on a very busy one, where the older way is no quicker.
   */
  static helloMs = 10_000
  static openMs = 20_000
  /** After the program failed to start, replies take the older way for this long before it is tried again. */
  static restMs = 5 * 60_000
  /** How long a stopped turn gets to end before the program is ended instead. */
  static stopMs = 5_000
  /** How often it is asked what still runs of what a reply left running. */
  static leftMs = 2_000
  private static resting = new Map<string, number>()
  /** Conversations whose last program is still on its way out. */
  private static leaving = new Map<string, Promise<void>>()

  private disposed = false
  private interrupted = false
  private briefed: boolean
  private level: PermissionLevel
  /** The conversation on disk. Set once it holds a message: before that there is nothing another program could carry on. */
  private threadId: string | null
  /** The conversation the running program has open. */
  private openId: string | null = null
  /** The conversation at the last look of the model, in tokens. */
  private size = 0
  /** The same when a summary began. */
  private before = 0
  /** The conversation has been spoken in, so a briefing given now replaces an earlier one. */
  private spoken: boolean
  private wire: CodexWire | null = null
  /** What a turn of the running program may do, from the chat's access level. */
  private access: SandboxPolicy = { type: 'readOnly', networkAccess: false }
  /** What the running program was started from. Anything else now, and the next reply starts a new one. */
  private shape = ''
  private work: Work | null = null
  /** The older runtime, while a reply is on it. */
  private old: CodexRuntime | null = null

  constructor(private o: RuntimeOptions) {
    this.level = o.permission
    this.threadId = o.resumeId || null
    this.spoken = !!o.resumeId
    this.briefed = !!o.resumeId && o.briefed !== false
  }

  /** False while a reply is on the older runtime, which stops the running step to take words in. */
  get steersAtStep(): boolean {
    return !this.old
  }

  private emit(ev: RuntimeEvent): void {
    if (!this.disposed) this.o.host.emit(ev)
  }

  prepare(): void {
    if (this.o.guard || this.resting()) return
    void this.ready().catch(() => undefined)
  }

  send(input: TurnInput): void {
    void this.run(input)
  }

  // ---- The program and its conversation ----

  private resting(): boolean {
    return !this.o.executable || (CodexLiveRuntime.resting.get(this.o.executable) || 0) > Date.now()
  }

  /**
   * What a program reads once, when it starts: the sign-in, the account's settings and the folder's instructions.
   * One program per reply read them each time, so a change to any of them starts a new program.
   */
  private wanted(): string {
    const home = codexHome(this.o.configDir)
    const files = ['auth.json', 'AGENTS.md', 'AGENTS.override.md'].map((f) => path.join(home, f))
    for (const dir of foldersOf(this.o.cwd)) files.push(...['AGENTS.md', 'AGENTS.override.md', path.join('.codex', 'config.toml')].map((f) => path.join(dir, f)))
    return [this.level, settingsOf(home), ...files.map(stampOf)].join('|')
  }

  private async letGo(): Promise<void> {
    const wire = this.wire
    this.wire = null
    if (wire) this.leave(wire)
    if (this.threadId) await CodexLiveRuntime.leaving.get(this.threadId)
  }

  private leave(wire: CodexWire): void {
    this.dropLeft()
    const id = this.openId
    this.openId = null
    const gone = wire.close()
    if (!id) return
    const all = CodexLiveRuntime.leaving
    const wait = gone.then(() => {
      if (all.get(id) === wait) all.delete(id)
    })
    all.set(id, wait)
  }

  /** Ends a program that does not do as it is told. Nothing is asked of it again, not even in the moment it takes to go. */
  private drop(wire: CodexWire): void {
    if (this.wire === wire) {
      this.wire = null
      this.leave(wire)
    }
    wire.kill()
  }

  private starting: { shape: string; done: Promise<void> } | null = null

  /** The program is up, with the conversation open. One start at a time: a message that comes during one waits for it. */
  private ready(): Promise<void> {
    const shape = this.wanted()
    if (this.starting?.shape === shape) return this.starting.done
    if (this.wire && !this.wire.dead && this.openId && this.shape === shape) return Promise.resolve()
    const start = { shape, done: Promise.resolve() }
    this.starting = start
    start.done = this.start(start)
    const over = (): void => { if (this.starting === start) this.starting = null }
    start.done.then(over, over)
    return start.done
  }

  private async start(me: NonNullable<CodexLiveRuntime['starting']>): Promise<void> {
    await this.letGo()
    if (this.disposed) throw new Error('Closed.')
    // Something changed while the last program was on its way out: a start with newer settings counts, and none does once
    // this reply went the older way.
    if (this.starting !== me) {
      if (!this.starting) throw new Error('Closed.')
      return this.starting.done
    }
    const wire = new CodexWire(this.o.executable!, this.o.configDir, {
      note: (method, params) => { if (this.wire === wire) this.note(method, params) },
      ask: (method, params) => this.answer(method, params, this.wire === wire),
      gone: (why) => { if (this.wire === wire) this.work?.settle?.({ error: why }) },
    }, this.o.temp)
    this.wire = wire
    this.shape = me.shape
    try {
      await this.open(wire)
    } catch (e) {
      if (this.wire === wire) throw e
      // Overtaken by a newer start, or no longer wanted: nothing else knows this program, so it ends here.
      void wire.close()
      if (this.starting && this.starting !== me) return this.starting.done
      throw e
    }
  }

  private async open(wire: CodexWire): Promise<void> {
    const { o } = this
    try {
      await wire.call('initialize', {
        clientInfo: { name: 'ensemble', title: 'Ensemble', version: '9.0.1' },
        // For thread/backgroundTerminals/clean: stopping a turn leaves its commands running otherwise.
        capabilities: { experimentalApi: true },
      }, CodexLiveRuntime.helloMs)
    } catch (e) {
      if (!this.disposed && this.wire === wire) CodexLiveRuntime.resting.set(o.executable!, Date.now() + CodexLiveRuntime.restMs)
      throw e
    }
    wire.notify('initialized')
    // The same limits as the older runtime, from the same place.
    const t = threadOptions(o, this.level)
    const writes = t.sandboxMode === 'workspace-write'
    const [read, held] = await Promise.all([
      !this.threadId && !t.additionalDirectories?.length && !writes && !o.side ? undefined : wire.call<{ config?: OwnConfig }>('config/read', { includeLayers: false, cwd: o.cwd }, CodexLiveRuntime.openMs),
      writes && process.platform === 'win32' ? wire.call<{ status?: string }>('windowsSandbox/readiness', undefined, CodexLiveRuntime.openMs) : undefined,
    ])
    const own = read?.config
    const set = own?.sandbox_workspace_write
    const writable = [...new Set([...(t.additionalDirectories || []).map((d) => path.resolve(d)), ...(set?.writable_roots || [])])]
    // A conversation opened with write access makes the program take its folder for trusted, and write that down in the
    // person's own settings: the folder's own .codex could then start programs, outside any sandbox. So it is opened to
    // read only, and each turn says what it may do (turn). Whom to trust stays the person's choice, in those settings.
    // Without a sandbox set up in Windows the program lets an agent that may edit only read; a turn has to say that itself.
    this.access = t.sandboxMode === 'danger-full-access' ? { type: 'dangerFullAccess' }
      : !writes || (held && !/^(?:ready|updateRequired)$/.test(held.status || '')) ? { type: 'readOnly', networkAccess: false }
      : { type: 'workspaceWrite', writableRoots: writable, networkAccess: t.networkAccessEnabled === true, excludeTmpdirEnvVar: !!set?.exclude_tmpdir_env_var, excludeSlashTmp: !!set?.exclude_slash_tmp }
    // Every step is put to the app first (RuntimeHost.before). A question on the side only reads.
    const gate = o.beforeUrl && !o.side && !o.jsonOnly ? o.beforeUrl : undefined
    const trust = gate ? await this.gateTrust(wire) : undefined
    const config = {
      ...codexConfig({ ...codexSocialBlocks(o), ...codexServers({ ...o, beforeUrl: gate }) }),
      ...(trust ? { hooks: codexHooks(trust) } : {}),
      ...(o.saver ? summaryPoint(codexHome(o.configDir)) : {}),
      web_search: o.side && !o.side.web ? 'disabled' : t.webSearchMode,
      // This program runs a tool of an outside service without asking, and cannot tell reading from writing: a question on
      // the side gets none of them.
      ...(o.side ? { mcp_servers: { ...Object.fromEntries(Object.keys(own?.mcp_servers || {}).map((name) => [name, { enabled: false }])), ...codexServers({ toolsUrl: o.toolsUrl }) }, apps: { _default: { enabled: false } } } : {}),
      sandbox_workspace_write: { network_access: t.networkAccessEnabled === true, ...(t.additionalDirectories?.length ? { writable_roots: writable } : {}) },
    } as Record<string, unknown>
    // A conversation remembers the model, effort and speed it last ran with. An agent runs what it is set to now, so
    // each is always said when one is carried on.
    const model = t.model || (this.threadId ? own?.model || o.defaultModel : undefined)
    const effort = t.modelReasoningEffort || (this.threadId ? own?.model_reasoning_effort : undefined)
    if (effort) config.model_reasoning_effort = effort
    const params = {
      cwd: o.cwd, approvalPolicy: t.approvalPolicy, sandbox: 'read-only', config,
      ...(model ? { model } : {}),
      serviceTier: o.speed || own?.service_tier || (this.threadId ? null : undefined),
    }
    // A question on the side: a copy that is never written down, and the original is only read.
    const opened = o.side ? await wire.call<{ thread: { id: string } }>(this.threadId ? 'thread/fork' : 'thread/start', { ...params, ...(this.threadId ? { threadId: this.threadId, excludeTurns: true } : {}), ephemeral: true }, CodexLiveRuntime.openMs)
      // A conversation from Codex itself: carried on in a copy, so the one in Codex stays as it is.
      : this.threadId && o.forkSession ? await wire.call<{ thread: { id: string } }>('thread/fork', { ...params, threadId: this.threadId, excludeTurns: true }, CodexLiveRuntime.openMs)
      : this.threadId ? await this.resume(wire, { ...params, threadId: this.threadId, excludeTurns: true })
      : await wire.call<{ thread: { id: string } }>('thread/start', params, CodexLiveRuntime.openMs)
    if (trust && !(await this.gated(wire, opened.thread.id))) throw new Error('The ChatGPT program does not ask before its steps, so it was not started.')
    if (this.wire !== wire) throw new Error('Closed.')
    this.openId = opened.thread.id
    if (o.forkSession && this.threadId && this.openId !== this.threadId) {
      o.forkSession = false
      this.threadId = this.openId
      o.host.emit({ type: 'session', sessionId: this.openId })
    }
  }

  /** What each program calls the app's hook, and its fingerprint of it: asked once, on a conversation that is never written down. */
  private static readonly trusts = new Map<string, { key: string; hash: string }[]>()
  private async gateTrust(wire: CodexWire): Promise<{ key: string; hash: string }[]> {
    const known = CodexLiveRuntime.trusts.get(this.o.executable!)
    if (known) return known
    const { thread } = await wire.call<{ thread: { id: string } }>('thread/start', { cwd: this.o.cwd, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, config: { hooks: codexHooks() } }, CodexLiveRuntime.openMs)
    const mine = (await this.hooks(wire, thread.id)).filter((h) => h.source === 'sessionFlags' && h.handlerType === 'mcpTool' && h.server === GATE)
    if (!mine.some((h) => h.key && h.currentHash && isBefore(h))) throw new Error('The ChatGPT program does not take the question the app asks before each step.')
    const trust = mine.flatMap((h) => (h.key && h.currentHash ? [{ key: h.key, hash: h.currentHash }] : []))
    CodexLiveRuntime.trusts.set(this.o.executable!, trust)
    return trust
  }
  private async hooks(wire: CodexWire, threadId: string): Promise<Hook[]> {
    const { data } = await wire.call<{ data?: { hooks?: Hook[] }[] }>('hooks/list', { threadId }, CodexLiveRuntime.openMs)
    return (data || []).flatMap((d) => d.hooks || [])
  }
  /** Looked at, not assumed: a hook the program does not trust is passed over without a word. */
  private async gated(wire: CodexWire, threadId: string): Promise<boolean> {
    return (await this.hooks(wire, threadId)).some((h) => h.source === 'sessionFlags' && h.server === GATE && isBefore(h) && h.enabled && h.trustStatus === 'trusted')
  }

  /** Another program may have held this conversation a moment ago; only one can at a time, so it gets a little while to leave. */
  private async resume(wire: CodexWire, params: unknown): Promise<{ thread: { id: string } }> {
    const until = Date.now() + CodexLiveRuntime.helloMs
    for (;;) {
      try {
        return await wire.call('thread/resume', params, CodexLiveRuntime.openMs)
      } catch (e) {
        if (!(e instanceof WireError) || !/active writer/i.test(e.message) || Date.now() > until || this.disposed) throw e
        await new Promise((r) => setTimeout(r, 60))
      }
    }
  }

  // ---- A reply ----

  private async run(first: TurnInput): Promise<void> {
    this.interrupted = false
    this.rows.clear()
    const work: Work = {
      startedAt: Date.now(), steers: [], turnId: null, settle: null, stop: new AbortController(), asking: new AbortController(), open: new Map(), texts: new Map(), printed: new Map(),
      ranCommands: false, shown: new Set(), todo: null, last: '', complete: false, said: [], carried: [], missed: [], steps: 0, stopTimer: undefined,
    }
    this.work = work
    // A question on the side never goes the older way, which could neither copy a conversation nor leave no trace of one.
    if (this.o.side && this.resting()) return this.finish(work, { error: 'The ChatGPT program does not start right now. Try again in a few minutes.' })
    if (this.o.guard || allowNativeVideo(this.o, first) || this.resting()) return this.runOld(first, work)
    let input = first
    let over: TurnOver = {}
    for (let turn = 0; ; turn++) {
      const stopped = new Promise<'stopped'>((resolve) => work.stop.signal.addEventListener('abort', () => resolve('stopped'), { once: true }))
      let sent = false
      try {
        if ((await Promise.race([this.ready(), stopped])) === 'stopped' || this.interrupted) over = { stopped: true }
        else {
          // Words that came while the program was starting go in with the message itself.
          input = this.carry(work, input)
          over = await this.turn(input, work, () => { sent = true })
        }
      } catch (e) {
        if (this.disposed) return
        if (this.interrupted) over = { stopped: true }
        // Nothing has reached the model yet, or the program refused to begin: the older way can do this reply from the start.
        else if ((!sent || e instanceof WireError) && turn === 0 && !this.o.side) return this.runOld(this.carry(work, input), work)
        else over = { error: (e as Error).message }
      }
      if (this.disposed) return
      if (this.interrupted || over.stopped || over.error) break
      const late = await this.lateWords(work)
      if (this.disposed) return
      if (this.interrupted) break
      if (late) input = late
      else if (work.steers.length) input = this.carry(work)
      else break
    }
    this.finish(work, over)
  }

  private async turn(input: TurnInput, work: Work, sending: () => void): Promise<TurnOver> {
    const wire = this.wire
    if (!wire || !this.openId) throw new Error('The ChatGPT program is not running.')
    let text = input.text
    if (!this.briefed && this.o.briefing) {
      const again = this.spoken ? 'Your role or the team has changed. This briefing replaces the one you were given earlier.\n\n' : ''
      text = `<team-briefing>\n${again}${this.o.briefing}\n</team-briefing>\n\n${text}`
    }
    const owed = this.owed
    if (owed) text = `${HAND_BACK_WORDS}\n\n${owed}\n\nThe new message:\n\n${text}`
    const over = new Promise<TurnOver>((resolve) => { work.settle = resolve })
    sending()
    let turnId: string
    try {
      turnId = (await wire.call<{ turn: { id: string } }>('turn/start', { threadId: this.openId, input: this.inputs(text, input.images), sandboxPolicy: this.access }, CodexLiveRuntime.openMs)).turn.id
      if (this.owed === owed) this.owed = ''
    } catch (e) {
      work.settle = null
      if (e instanceof WireError) throw e // Refused outright: no turn was made.
      // No answer: it may be running all the same, so it is ended rather than asked again elsewhere.
      this.drop(wire)
      return { error: (e as Error).message }
    }
    this.briefed = true
    this.begun(work, turnId)
    if (this.interrupted) void this.stopTurn(work)
    const end = await over
    work.settle = null
    work.turnId = null
    work.asking.abort()
    work.asking = new AbortController()
    if (work.ranCommands || this.left.size || this.interrupted) {
      if (this.interrupted || end.error || this.o.side) this.endCommands(wire)
      else await this.leftRunning(wire)
    }
    return end
  }

  private begun(work: Work, turnId: string): void {
    if (work.turnId === turnId) return
    work.turnId = turnId
    this.threadId = this.openId
    this.spoken = true
    this.emit({ type: 'session', sessionId: this.openId!, model: this.o.model || this.o.defaultModel || undefined })
    this.emit({ type: 'progress', kind: 'accepted' })
    this.takenIn(work, work.carried.splice(0))
    this.passOn(work)
  }

  /** One message out of what was said meanwhile, behind `first` if there is one. */
  private carry(work: Work, first?: TurnInput, words = work.steers.splice(0).map((s) => s.input)): TurnInput {
    work.carried.push(...words)
    return joined(first ? [first, ...words] : words)
  }

  /** These words stand in the conversation now. */
  private takenIn(work: Work, words: TurnInput[]): void {
    if (!words.length) return
    // A report that was complete when only a note of the app's came in still counts, whatever is said about the note.
    if (work.complete && work.last && words.every((w) => w.origin.kind === 'peer')) {
      work.said.push(work.last)
      work.last = ''
    }
    work.complete = false
    for (const w of words) if (w.ref) this.emit({ type: 'steered', ref: w.ref })
  }

  /** Commands the agent left running when its reply ended, by the program's id of their step. They stay in its sandbox and end with it. */
  private left = new Map<string, { process: string; command: string }>()
  private leftTimer: NodeJS.Timeout | null = null

  /** What still runs after a reply. The agent goes on when it ends (src/main/own-work.ts); this program does not say so to it by itself. */
  private async leftRunning(wire: CodexWire): Promise<void> {
    try {
      const r = await wire.call<{ data: { itemId: string; processId: string; command: string }[] }>('thread/backgroundTerminals/list', { threadId: this.openId }, CodexLiveRuntime.stopMs)
      if (this.wire !== wire || this.disposed) return
      const now = new Map(r.data.map((x) => [x.itemId, { process: x.processId, command: prettyCommand(x.command) }]))
      const gone = [...this.left.keys()].filter((id) => !now.has(id))
      const more = [...now.keys()].some((id) => !this.left.has(id))
      this.left = now
      // Its own word that a command ended comes first, with the output. This is for one that went without a word.
      for (const id of gone) this.leftOver(id, 'cut', '')
      if (more) this.tellLeft()
      this.watchLeft(wire)
    } catch {
      // It cannot say what runs, so nothing is left running unseen.
      if (this.wire === wire && !this.disposed) this.endCommands(wire)
    }
  }

  private watchLeft(wire: CodexWire): void {
    if (this.leftTimer) clearTimeout(this.leftTimer)
    this.leftTimer = null
    if (!this.left.size) return
    this.leftTimer = setTimeout(() => {
      this.leftTimer = null
      if (this.wire === wire && !this.disposed && this.left.size) void this.leftRunning(wire)
    }, CodexLiveRuntime.leftMs)
    this.leftTimer.unref?.()
  }

  private tellLeft(over?: Extract<RuntimeEvent, { type: 'background' }>['over']): void {
    this.emit({ type: 'background', helpers: [], jobs: [...this.left].map(([id, x]) => ({ id: x.process, by: this.row(id), type: 'local_bash', what: x.command })), ...(over ? { over } : {}) })
  }

  private leftOver(item: string, how: 'ok' | 'fail' | 'cut', said: string, code?: number | null): void {
    const id = this.left.get(item)?.process
    this.left.delete(item)
    this.tellLeft({ by: this.row(item), id, how, said, code })
  }

  /** All of it went: with the program, or because this reply was stopped. */
  private dropLeft(): void {
    for (const id of [...this.left.keys()]) this.leftOver(id, 'cut', '')
  }

  /** Ends one command the agent left running. */
  async endJob(id: string): Promise<boolean> {
    const { wire } = this
    const item = [...this.left].find(([, x]) => x.process === id)?.[0]
    if (!wire || !item) return false
    const r = await wire.call<{ terminated: boolean }>('thread/backgroundTerminals/terminate', { threadId: this.openId, processId: id }, CodexLiveRuntime.stopMs).catch(() => null)
    if (r?.terminated && this.left.has(item)) this.leftOver(item, 'cut', '')
    return !!r?.terminated
  }

  /**
   * Commands still running when a reply is stopped end with it. A program that cannot do that is let go, which ends
   * them too.
   */
  private endCommands(wire: CodexWire): void {
    this.dropLeft()
    void wire.call('thread/backgroundTerminals/clean', { threadId: this.openId }, CodexLiveRuntime.stopMs).catch(() => {
      if (this.wire === wire) void this.letGo()
      else void wire.close()
    })
  }

  private inputs(text: string, images: string[] | undefined): UserInput[] {
    return [...(images || []).map((p) => ({ type: 'localImage' as const, path: p })), { type: 'text', text, text_elements: [] }]
  }

  private finish(work: Work, over: TurnOver): void {
    clearTimeout(work.stopTimer)
    if (this.work !== work || this.disposed) return
    work.asking.abort()
    this.closeRows(work)
    for (const p of generatedImages(this.o.configDir, this.threadId, work.startedAt)) if (!work.shown.has(p)) this.emit({ type: 'image', path: p })
    const stopped = this.interrupted
    const error = stopped ? undefined : over.error
    const info = typeof over.info === 'string' ? over.info : ''
    const limit = !!error && (LIMITS.has(info) || /usage limit|rate limit|quota|too many requests/i.test(error) || isLimitText(error))
    const auth = !!error && (info === 'unauthorized' || /not logged in|login|unauthorized|401/i.test(error))
    const t = work.total && (work.base ? less(work.total, work.base) : work.total)
    const usage = t && codexUsage({
      input_tokens: t.inputTokens, cached_input_tokens: t.cachedInputTokens, cache_write_input_tokens: t.cacheWriteInputTokens,
      output_tokens: t.outputTokens, reasoning_output_tokens: t.reasoningOutputTokens,
    })
    // The next message can come in while this is being said.
    this.work = null
    this.emit({
      type: 'turn-end',
      requestedEffort: this.o.effort || undefined,
      status: stopped ? 'interrupted' : error ? 'error' : 'done',
      resultText: [...work.said, work.last].filter(Boolean).join('\n\n'),
      durationMs: Date.now() - work.startedAt,
      steps: work.steps,
      tokens: t?.outputTokens || undefined,
      usage,
      usageRunning: usage ? true : undefined,
      reason: error ? (limit ? 'limit' : auth ? 'auth' : 'other') : undefined,
      error,
      ...(work.missed.length ? { missed: work.missed } : {}),
    })
  }

  private closeRows(work: Work): void {
    for (const [id, t] of work.texts) this.emit(t.kind === 'text' ? { type: 'text-end', id, text: t.text } : { type: 'thinking-end', id, text: t.text })
    work.texts.clear()
    for (const id of work.open.keys()) this.emit({ type: 'tool-end', id, output: clip(work.printed.get(id) || '', 16000), isError: false })
    work.open.clear()
    work.printed.clear()
    work.todo = null
  }

  // ---- Words while it works ----

  steer(input: TurnInput): boolean {
    if (this.disposed || this.interrupted) return false
    if (this.old) return this.old.steer(input)
    // A clip approved for native review needs the older runtime, so it gets a reply of its own right after this one.
    if (!this.work || allowNativeVideo(this.o, input)) return false
    this.work.steers.push({ id: uid('s'), input, state: 'waiting' })
    this.passOn(this.work)
    return true
  }

  private passOn(work: Work): void {
    const { wire, openId: threadId } = this
    if (!wire || !work.turnId || this.interrupted) return
    for (const s of work.steers) {
      if (s.state !== 'waiting') continue
      s.state = 'sent'
      s.answered = wire
        .call('turn/steer', { threadId, expectedTurnId: work.turnId, clientUserMessageId: s.id, input: this.inputs(s.input.text, s.input.images) }, CodexLiveRuntime.openMs)
        .then(() => { s.state = 'taken' }, (e) => { s.state = e instanceof WireError ? 'refused' : 'unclear' })
    }
  }

  /**
   * The turn is over. Words that did not make it into it, because it was ending just as they were sent, start one of
   * their own at once; words that stand in the conversation but came after the model's last look at it only need the
   * model to look again. Neither is ever sent twice.
   */
  private async lateWords(work: Work): Promise<TurnInput | null> {
    const { wire } = this
    await Promise.all(work.steers.map((s) => s.answered))
    const all = work.steers.splice(0)
    const unclear = all.filter((s) => s.state === 'unclear' && !s.written)
    // The app gives its own words again with the next reply. This program may still hold them, so it goes: they are read once.
    const again = unclear.flatMap((s) => s.input.ref || [])
    if (again.length) {
      work.missed.push(...again)
      if (wire) this.drop(wire)
    }
    if (unclear.length > again.length) {
      this.emit({ type: 'notice', level: 'warn', text: 'It is not certain that your last message reached the agent. Send it again if the reply does not take it into account.' })
    }
    const missed = all.filter((s) => !s.written && s.state !== 'unclear').map((s) => s.input)
    const unread = all.some((s) => s.written && !s.read)
    if (!missed.length && !unread) return null
    const look: TurnInput = { text: '(The last message above came in just as you were finishing. Read it and take it into account.)', origin: { kind: 'human' } }
    return this.carry(work, unread ? look : undefined, missed)
  }

  // ---- What the program says ----

  private note(method: string, p: Record<string, unknown>): void {
    if (this.disposed) return
    const work = this.work
    if (method === 'warning' || method === 'guardianWarning') {
      // A task may ask for another model than the one before it: that is the app's doing, not a problem to report.
      const text = String(p.message || '')
      if (text && !/recorded with model .+ but is resuming with/i.test(text)) this.emit({ type: 'notice', level: 'warn', text })
      return
    }
    if (method === 'configWarning' || method === 'deprecationNotice') {
      const text = [p.summary, p.details].filter((x) => typeof x === 'string' && x).join(' ')
      if (text) this.emit({ type: 'notice', level: 'warn', text })
      return
    }
    if (method === 'item/completed' && p.threadId === this.openId && this.left.has(String((p.item as LiveItem | undefined)?.id))) {
      const item = p.item as LiveItem
      const bad = item.status === 'failed' || item.status === 'declined' || (item.exitCode ?? 0) !== 0
      this.leftOver(item.id, bad ? 'fail' : 'ok', liveTail(item.aggregatedOutput || ''), item.exitCode)
    }
    // Its sandbox can take so long to come up that the command only begins when the reply is over.
    if (!work && method === 'item/started' && p.threadId === this.openId && (p.item as LiveItem | undefined)?.type === 'commandExecution' && this.wire && !this.interrupted) void this.leftRunning(this.wire)
    if (!work || p.threadId !== this.openId) return
    if (method === 'turn/started') {
      // Its answer to turn/start says the same; whichever comes first counts.
      if (work.settle) this.begun(work, (p.turn as { id: string }).id)
      return
    }
    const turnId = method === 'turn/completed' ? (p.turn as { id: string }).id : p.turnId
    if (!work.turnId || turnId !== work.turnId) return
    switch (method) {
      case 'turn/completed': {
        const turn = p.turn as { status: string; error?: TurnFailure | null }
        if (turn.status === 'completed') work.complete = true
        work.settle?.(turn.status === 'completed' ? {}
          : turn.status === 'interrupted' ? (this.interrupted ? { stopped: true } : { error: 'The agent stopped before finishing.' })
          : { error: turn.error?.message || 'The agent stopped before finishing.', info: turn.error?.codexErrorInfo })
        return
      }
      case 'error':
        // The turn's own end carries the error that ended it. This one is only a try that failed.
        if (p.willRetry) this.emit({ type: 'status', text: 'The connection dropped, trying again', waiting: true })
        return
      case 'thread/tokenUsage/updated': {
        const u = p.tokenUsage as { total: TokenCount; last: TokenCount; modelContextWindow?: number | null }
        work.total = u.total
        if (this.o.side) work.base ??= less(u.total, u.last)
        for (const s of work.steers) if (s.written) s.read = true
        if (u.last?.totalTokens) this.size = u.last.totalTokens
        if (u.last?.totalTokens && u.modelContextWindow) this.emit({ type: 'context', used: u.last.totalTokens, max: u.modelContextWindow })
        return
      }
      case 'turn/plan/updated':
        return this.plan(work, p.plan as { step: string; status: string }[])
      case 'item/agentMessage/delta':
        return this.words(work, 'text', String(p.itemId), String(p.delta ?? ''))
      case 'item/reasoning/summaryPartAdded':
        if (work.texts.get(this.row(String(p.itemId)))?.text) this.words(work, 'thinking', String(p.itemId), '\n')
        return
      case 'item/reasoning/summaryTextDelta':
        return this.words(work, 'thinking', String(p.itemId), String(p.delta ?? ''))
      case 'item/reasoning/textDelta':
        return this.emit({ type: 'progress', kind: 'thinking' })
      case 'item/commandExecution/outputDelta': {
        const id = this.row(String(p.itemId))
        if (!work.open.has(id)) return
        const all = (work.printed.get(id) || '') + String(p.delta ?? '')
        const kept = all.length > LIVE_CHARS * 4 ? all.slice(-LIVE_CHARS * 2) : all
        work.printed.set(id, kept)
        return this.emit({ type: 'tool-live', id, live: { kind: 'output', text: liveTail(kept) } })
      }
      case 'item/fileChange/patchUpdated':
        return this.files(work, this.row(String(p.itemId)), p.changes as FileChangeRow[], 'writing')
      case 'item/mcpToolCall/progress':
        return this.emit({ type: 'tool-heartbeat', id: this.row(String(p.itemId)) })
      case 'item/started':
        return this.item(work, p.item as LiveItem, false)
      case 'item/completed':
        return this.item(work, p.item as LiveItem, true)
    }
  }

  /** The program's own ids are only unique inside a conversation; the app's rows need more than that. */
  private rows = new Map<string, string>()
  private row(raw: string): string {
    let id = this.rows.get(raw)
    if (!id) this.rows.set(raw, (id = uid('x')))
    return id
  }

  private words(work: Work, kind: 'text' | 'thinking', raw: string, delta: string): void {
    if (!delta) return
    const id = this.row(raw)
    let t = work.texts.get(id)
    if (!t) {
      work.texts.set(id, (t = { kind, text: '' }))
      this.emit({ type: kind === 'text' ? 'text-start' : 'thinking-start', id })
    }
    t.text += delta
    this.emit({ type: kind === 'text' ? 'text-delta' : 'thinking-delta', id, text: delta })
  }

  private saidAll(work: Work, kind: 'text' | 'thinking', raw: string, text: string): void {
    const id = this.row(raw)
    if (!work.texts.delete(id)) {
      if (!text) return
      this.emit({ type: kind === 'text' ? 'text-start' : 'thinking-start', id })
    }
    this.emit(kind === 'text' ? { type: 'text-end', id, text } : { type: 'thinking-end', id, text })
  }

  private begin(work: Work, id: string, name: string, input: unknown): void {
    if (work.open.has(id)) this.emit({ type: 'tool-input', id, input })
    else {
      work.steps++
      this.emit({ type: 'tool-start', id, name, input })
    }
    work.open.set(id, { name, input })
    work.complete = false
  }

  private end(work: Work, id: string, output: string, isError: boolean): void {
    if (!work.open.delete(id)) return
    work.printed.delete(id)
    this.emit({ type: 'tool-end', id, output: clip(output, 16000), isError })
  }

  private plan(work: Work, plan: { step: string; status: string }[]): void {
    work.todo ??= uid('x')
    this.begin(work, work.todo, 'Todo', { todos: (plan || []).map((t) => ({ content: t.step, status: t.status === 'completed' ? 'completed' : 'pending' })) })
  }

  private files(work: Work, id: string, rows: FileChangeRow[], phase: 'writing' | 'started' | 'completed', failed = false): void {
    if (!rows?.length) return
    const names = rows.map((c) => path.basename(c.path))
    const summary = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ')
    const changes = rows.map((c) => ({ path: c.path, kind: kindOf(c) }))
    // Whole now and about to be applied: the patch goes along for the look at the files (src/main/undo/steps.ts); the hub takes it off again.
    const diffs = phase === 'started' && rows.some((c) => c.diff) ? { diffs: rows.map((c) => c.diff) } : undefined
    const input = { summary, changes, ...diffs, after: phase === 'completed' ? fingerprints(rows.map((c) => c.path), this.o.cwd) : undefined }
    const known = work.open.get(id)?.input as { changes?: unknown[] } | undefined
    if (phase === 'completed' || diffs || known?.changes?.length !== changes.length) this.begin(work, id, 'FileChange', input)
    if (phase === 'completed') return this.end(work, id, changes.map((c) => `${c.kind}  ${c.path}`).join('\n'), failed)
    // The file being written now is the last one of the patch.
    const now = rows[rows.length - 1]
    if (now.diff) this.emit({ type: 'tool-live', id, live: { kind: 'file', change: 'patch', path: now.path, text: liveTail(now.diff), lines: lineCount(now.diff) } })
  }

  private item(work: Work, item: LiveItem, done: boolean): void {
    const id = this.row(item.id)
    switch (item.type) {
      case 'userMessage': {
        const s = item.clientId ? work.steers.find((x) => x.id === item.clientId) : undefined
        if (!s || s.written) return
        s.written = true
        return this.takenIn(work, [s.input])
      }
      case 'agentMessage':
        if (!done) return this.emit({ type: 'progress', kind: 'writing' })
        if (item.text) {
          work.last = item.text
          work.complete = !item.phase || item.phase === 'final_answer'
        }
        return this.saidAll(work, 'text', item.id, item.text || '')
      case 'reasoning':
        if (!done) return this.emit({ type: 'progress', kind: 'thinking' })
        return this.saidAll(work, 'thinking', item.id, (item.summary || []).join('\n'))
      case 'commandExecution':
        work.ranCommands = true
        if (!done || !work.open.has(id)) this.begin(work, id, 'Shell', { command: prettyCommand(item.command || '') })
        if (done) this.end(work, id, item.aggregatedOutput || '', item.status === 'failed' || item.status === 'declined' || (item.exitCode ?? 0) !== 0)
        return
      case 'fileChange':
        return this.files(work, id, item.changes || [], done ? 'completed' : 'started', item.status === 'failed' || item.status === 'declined')
      case 'mcpToolCall':
        return this.tool(work, id, item, done)
      case 'webSearch':
        this.begin(work, id, 'WebSearch', { query: item.query || '', ...openedPage(item) })
        if (done) this.end(work, id, '', false)
        return
      case 'imageGeneration': {
        const file = item.savedPath
        if (done && file && IMAGE_EXT.test(file) && fs.existsSync(file)) {
          work.shown.add(file)
          this.emit({ type: 'image', path: file })
        }
        return
      }
      case 'contextCompaction':
        // Its size is counted anew before the summary is reported as done.
        if (!done) this.before = this.size
        if (!done) this.emit({ type: 'status', text: 'Tidying up the conversation' })
        else this.shortened(work)
        return
    }
  }

  /** What the program did not take in time after a summary. */
  private owed = ''

  /** The conversation was summarised: what must not be lost goes back in at once, from the app's own record. */
  private shortened(work: Work): void {
    const { wire, openId: threadId, o } = this
    if (!o.saver) return
    if (this.before) this.emit({ type: 'summarised', trigger: 'auto', pre: this.before, ...(this.size && this.size < this.before ? { post: this.size } : {}) })
    try {
      const notes = o.saver.handBack()
      if (!notes) return
      // It is not the person's message and needs no answer of its own: when the reply is just ending, it goes with the next one.
      this.owed = notes
      if (wire && work.turnId && !this.interrupted) void wire.call('turn/steer', { threadId, expectedTurnId: work.turnId, clientUserMessageId: uid('n'), input: this.inputs(`${HAND_BACK_WORDS}\n\n${notes}`, undefined) }, CodexLiveRuntime.openMs).then(() => { if (this.owed === notes) this.owed = '' }, () => undefined)
    } catch {
      /* The summary alone, as before. */
    }
  }

  private tool(work: Work, id: string, item: LiveItem, done: boolean): void {
    const content = item.result?.content || []
    const failed = item.status === 'failed' || !!item.error
    // A server that reviews video hands back handles and folders: nothing of them is passed on (see codex.ts).
    const video = videoToolKind(item.tool || '', item.server)
    if (video) {
      if (done && !work.open.has(id)) this.begin(work, id, `mcp__${item.server}__video_understanding_${video === 'view' ? 'video_view' : 'get_metadata'}`, videoToolInput(video, item.arguments as Record<string, unknown> | undefined))
      if (!done) return this.begin(work, id, `mcp__${item.server}__video_understanding_${video === 'view' ? 'video_view' : 'get_metadata'}`, videoToolInput(video, item.arguments as Record<string, unknown> | undefined))
      return this.end(work, id, failed ? videoFailure(item.error?.message) : video === 'metadata' ? 'Requested video details.' : videoReceipt(content), failed)
    }
    if (!done || !work.open.has(id)) this.begin(work, id, `mcp__${item.server}__${item.tool}`, item.arguments)
    if (!done) return
    const record = mediaRecord(content)
    if (record.shortened) return this.end(work, id, shortenedReceipt(record), failed || !!record.failed)
    // Pictures and sound a tool returned are counted, never copied into the activity.
    const media = content.some((c) => c.type === 'image' || c.type === 'audio') ? `\n${videoReceipt(content)}` : ''
    this.end(work, id, item.error ? item.error.message : content.map((c) => (typeof c.text === 'string' ? c.text : '')).filter(Boolean).join('\n') + media, failed)
  }

  // ---- What the program asks ----

  /**
   * Agents run without asking, so the program should have no question. If it has one, the person answers it; where
   * nobody can, or for a question this app does not know, the answer is no, never silence. The same for a question
   * from another conversation, or from a turn that is not the one under way: a yes there would allow something unseen.
   */
  private async answer(method: string, p: Record<string, unknown>, current: boolean): Promise<unknown> {
    const work = this.work
    const turn = work?.turnId
    const thread = p.threadId ?? p.conversationId
    const elsewhere = !turn || (thread != null && thread !== this.openId) || (p.turnId != null && p.turnId !== turn)
    const nobody = !current || elsewhere || this.interrupted || this.disposed || !!this.o.jsonOnly || !!this.o.guard
    const ask = async (toolName: string, title: string, input: unknown, detail?: unknown): Promise<'allow' | 'always' | 'deny'> => {
      if (nobody) return 'deny'
      const { decision } = await this.o.host.askPermission({ toolName, title, detail: typeof detail === 'string' && detail ? detail : undefined, input, canRemember: false, signal: work!.asking.signal })
      // An answer that comes after Stop, or for a turn that has ended, allows nothing.
      return this.work === work && work!.turnId === turn && !this.interrupted && !this.disposed ? decision : 'deny'
    }
    switch (method) {
      case 'item/commandExecution/requestApproval':
      case 'execCommandApproval': {
        const command = Array.isArray(p.command) ? p.command.join(' ') : String(p.command || '')
        const yes = (await ask('Shell', 'Run a command', { command: prettyCommand(command) }, p.reason)) !== 'deny'
        return { decision: method === 'execCommandApproval' ? (yes ? 'approved' : 'denied') : yes ? 'accept' : 'decline' }
      }
      case 'item/fileChange/requestApproval':
      case 'applyPatchApproval': {
        const known = typeof p.itemId === 'string' ? work?.open.get(this.row(p.itemId))?.input : undefined
        const input = known || { changes: Object.keys((p.fileChanges as object) || {}).map((f) => ({ path: f, kind: 'update' })) }
        const yes = (await ask('FileChange', 'Change files', { ...(input as object), ...(p.grantRoot ? { folder: p.grantRoot } : {}) }, p.reason)) !== 'deny'
        return { decision: method === 'applyPatchApproval' ? (yes ? 'approved' : 'denied') : yes ? 'accept' : 'decline' }
      }
      case 'item/permissions/requestApproval': {
        const yes = (await ask('Permissions', 'Go beyond this chat’s access level for this reply', { asked: p.permissions, folder: p.cwd }, p.reason)) !== 'deny'
        return { permissions: yes ? p.permissions : {}, scope: 'turn' }
      }
      case 'mcpServer/elicitation/request': {
        // Only a plain yes or no can be put to the person here: a form that must be filled in, or a page to visit, is turned down.
        const schema = p.requestedSchema as { required?: unknown[] } | undefined
        const plain = p.mode !== 'url' && !schema?.required?.length
        const yes = plain && (await ask(`mcp__${String(p.serverName)}`, String(p.message || `${String(p.serverName)} asks for your OK`), {})) !== 'deny'
        return { action: yes ? 'accept' : 'decline', content: yes ? {} : null, _meta: null }
      }
      case 'item/tool/requestUserInput': {
        const rows = (p.questions as { id: string; header?: string; question: string; isSecret?: boolean; options?: { label: string; description?: string }[] | null }[]) || []
        // Nothing secret is ever typed into a chat.
        const specs: QuestionSpec[] = rows.filter((q) => !q.isSecret).map((q) => ({ question: q.question, header: q.header, options: q.options || [] }))
        const said = nobody || !specs.length ? null : await this.o.host.askQuestion(specs, work!.asking.signal)
        return { answers: Object.fromEntries(rows.map((q) => [q.id, { answers: said?.[q.question] ? [said[q.question]] : [] }])) }
      }
      default:
        throw new Error(`Ensemble does not answer ${method}.`)
    }
  }

  // ---- Stop, access, the end ----

  async answers(ms: number): Promise<boolean | undefined> {
    const wire = this.wire
    if (this.old || !wire) return undefined
    try {
      await wire.call('model/list', {}, ms)
      return true
    } catch (e) {
      // A refusal is an answer; only silence, or a program that is gone, is not.
      return !(e instanceof WireGone)
    }
  }

  async interrupt(): Promise<void> {
    if (this.old) {
      this.interrupted = true
      return this.old.interrupt()
    }
    const work = this.work
    if (!work || this.interrupted) return
    this.interrupted = true
    work.stop.abort()
    work.asking.abort()
    if (work.turnId) await this.stopTurn(work)
  }

  private async stopTurn(work: Work): Promise<void> {
    const { wire } = this
    if (!wire || !work.turnId) return
    work.stopTimer ??= setTimeout(() => {
      // It does not stop when asked: the program goes, and everything it started with it.
      this.drop(wire)
      work.settle?.({ stopped: true })
    }, CodexLiveRuntime.stopMs)
    // A refusal means it ended by itself just before; silence is what the timer is for.
    await wire.call('turn/interrupt', { threadId: this.openId, turnId: work.turnId }, CodexLiveRuntime.stopMs).catch(() => undefined)
  }

  revokeMedia(why: string): void {
    // Native media is only ever on in the older runtime.
    this.old?.revokeMedia(why)
  }

  reviewCheckpoint() {
    return this.old?.reviewCheckpoint()
  }

  async setPermission(level: PermissionLevel): Promise<void> {
    // The running reply keeps the access it started with; the next one starts a program with the new one (wanted).
    this.level = level
    this.o.permission = level
    await this.old?.setPermission(level)
  }

  dispose(): void {
    if (this.leftTimer) clearTimeout(this.leftTimer)
    this.old?.dispose()
    this.old = null
    this.disposed = true
    clearTimeout(this.work?.stopTimer)
    this.work?.stop.abort()
    this.work?.asking.abort()
    this.work?.settle?.({ stopped: true })
    this.work = null
    const wire = this.wire
    this.wire = null
    if (wire) this.leave(wire)
  }

  // ---- The older way ----

  private toldOld = false
  private async runOld(input: TurnInput, work: Work): Promise<void> {
    // It cannot copy a conversation: it would write into the one in Codex.
    if (this.o.forkSession && this.threadId) return this.finish(work, { error: 'The conversation from Codex could not be copied just now, so nothing was sent. It is unchanged in Codex. Send your message again in a moment.' })
    this.starting = null
    await this.letGo()
    if (this.disposed) return
    if (this.interrupted) return this.finish(work, { stopped: true })
    const host = this.o.host
    // This way the program asks nobody before a step. So it gets no outside services, and the person is told.
    const gated = !!this.o.beforeUrl && !this.o.guard && !this.o.jsonOnly
    if (gated && !this.toldOld) {
      this.toldOld = true
      host.emit({ type: 'notice', level: 'warn', text: `ChatGPT answers this the older way. Its commands are not looked at before they run${Object.keys(this.o.connectors || {}).length ? ', and it gets no connected services until the usual way works again' : ''}.` })
    }
    const old: CodexRuntime = new CodexRuntime({
      ...this.o,
      ...(gated ? { connectors: {} } : {}),
      permission: this.level,
      resumeId: this.threadId || undefined,
      briefed: this.briefed,
      // Here the program ends with the reply, and its commands with it.
      briefing: this.o.briefing.replace(CODEX_WAITS, CODEX_WAITS_OLD),
      host: {
        reviewCheckpoints: () => host.reviewCheckpoints?.() === true,
        ...(host.reviewActivity ? { reviewActivity: (step) => host.reviewActivity!(step) } : {}),
        askPermission: (a) => host.askPermission(a),
        askQuestion: (q, s) => host.askQuestion(q, s),
        emit: (ev) => {
          if (ev.type === 'session') this.threadId = ev.sessionId
          if (ev.type === 'progress' && ev.kind === 'accepted') for (const w of work.carried.splice(0)) if (w.ref) host.emit({ type: 'steered', ref: w.ref })
          if (ev.type === 'turn-end' && this.old === old) {
            this.old = null
            this.work = null
          }
          host.emit(ev)
        },
      } satisfies RuntimeHost,
    })
    this.old = old
    old.send(this.carry(work, input))
    this.briefed = true
    this.spoken = true
  }
}

const isBefore = (h: Hook): boolean => /^pre_?tool_?use$/i.test(h.eventName || '')
interface Hook { key: string; eventName?: string; source: string; handlerType: string; server?: string; enabled?: boolean; currentHash?: string; trustStatus?: string }
interface OwnConfig { mcp_servers?: Record<string, unknown> | null; model?: string | null; model_reasoning_effort?: string | null; service_tier?: string | null; sandbox_workspace_write?: { writable_roots?: string[]; exclude_tmpdir_env_var?: boolean; exclude_slash_tmp?: boolean } | null }

const less = (a: TokenCount, b: TokenCount): TokenCount =>
  Object.fromEntries((Object.keys(a) as (keyof TokenCount)[]).map((k) => [k, Math.max(0, (a[k] || 0) - (b[k] || 0))]))

/** One message out of several, in the order they were said. */
function joined([first, ...rest]: TurnInput[]): TurnInput {
  if (!rest.length) return first
  const images = [first, ...rest].flatMap((m) => m.images || [])
  return {
    ...first,
    text: [first, ...rest].map((m) => m.text).join('\n\n'),
    localText: first.localText === undefined ? undefined : [first.localText, ...rest.map((m) => m.localText ?? m.text)].join('\n\n'),
    images: images.length ? images : undefined,
  }
}
