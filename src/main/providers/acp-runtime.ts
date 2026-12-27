// One turn with an agent that speaks the Agent Client Protocol: start its program, open or resume the conversation,
// set it up, send the message, pass on what it says and does, and end. What differs between providers (their words,
// their settings, how words reach a turn under way) is in gemini.ts and grok.ts.
import fs from 'node:fs'
import type {
  ClientApp, ClientConnection, ClientContext, ContentBlock, InitializeResponse, NewSessionRequest, NewSessionResponse, PromptRequest, PromptResponse,
  RequestPermissionRequest, RequestPermissionResponse, SessionConfigOption, SessionUpdate, ToolCallUpdate,
} from '@agentclientprotocol/sdk'
import type { PermissionLevel } from '@shared/types'
import { acpSdk } from '../lazy'
import { clip, mimeOf, uid } from '../util'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions, TurnInput } from './types'

export type AcpEnd = Extract<RuntimeEvent, { type: 'turn-end' }>
export type AcpCaps = NonNullable<InitializeResponse['agentCapabilities']>
export type AcpConnect = (exe: string, cwd: string, app: ClientApp, temp?: string) => ClientConnection
type OpenTool = { id: string; call: ToolCallUpdate }

export type ActiveTurn = {
  stop: AbortController
  media: AbortController
  connection: ClientConnection
  prompting: boolean
  accepting: boolean
  setMode?: () => Promise<void>
}

/** What is said in a chat, in this provider's name. */
export interface AcpWords {
  name: string
  starting: string
  slowStart: string
  forgotten: string
  noImages: string
  badImages: string
  declined: string
  unfinished: string
  levelFailed: string
}

/**
 * A search of the web comes as a "search", like looking through files, or as a "fetch" with words and no address.
 * Told apart by what the step says of itself. Its words come from the input, else from its title.
 */
function webSearch(call: ToolCallUpdate, label: string): { query: string } | null {
  if (label.startsWith('mcp__') || (call.kind !== 'search' && call.kind !== 'fetch')) return null
  const raw = call.rawInput && typeof call.rawInput === 'object' && !Array.isArray(call.rawInput) ? call.rawInput as Record<string, unknown> : {}
  const said = [call.name, call.title].filter(Boolean).join(' ')
  const asked = [raw.query, raw.Query, raw.search_query].find((q): q is string => typeof q === 'string' && !!q.trim())
  const linked = /https?:\/\//i.test(said + ' ' + JSON.stringify(raw))
  const named = /\b(?:google|web|internet|online)\b.{0,12}\bsearch|\bsearch\w*\b.{0,12}\b(?:the )?(?:web|google|internet|online)\b|web_search|search_web|google_search/i.test(said)
  if (call.kind === 'search' ? !named : linked || (!asked && !named)) return null
  return { query: asked || /["“']([^"”]{2,200})["”']/.exec(call.title || '')?.[1] || /\bfor:?\s+(.{2,200})$/i.exec(call.title || '')?.[1] || '' }
}

/** Map ACP's structured activity kinds to the same transcript and recap labels
 * as the other providers. Permission reviews keep the original provider request. */
export function acpStep(call: ToolCallUpdate, original: string): { name: string; input: unknown } {
  const raw = call.rawInput
  const web = webSearch(call, original)
  if (web) return { name: 'WebSearch', input: { ...web } }
  const byKind: Partial<Record<NonNullable<ToolCallUpdate['kind']>, string>> = {
    read: 'Read', edit: 'Edit', search: 'Grep', execute: 'Shell', fetch: 'WebFetch',
  }
  const name = original.startsWith('mcp__') ? original : (call.kind && byKind[call.kind]) || original
  const fields = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  if (name === 'Read' || name === 'Edit') {
    const file = fields.file_path || fields.path || fields.AbsolutePath || fields.TargetFile || call.locations?.[0]?.path
    if (typeof file === 'string') return { name, input: { ...fields, file_path: file } }
  }
  if (name === 'Shell' && typeof fields.CommandLine === 'string' && !fields.command)
    return { name, input: { ...fields, command: fields.CommandLine } }
  return { name, input: raw ?? { title: call.title } }
}

const plainObject = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})

/** A step that is a connector's tool, in whichever of the ways a program names those. Only for connectors it was given. */
export function connectorStep(call: ToolCallUpdate, names: string[]): { name: string; input: unknown } | null {
  const raw = plainObject(call.rawInput)
  const text = (...keys: string[]): string => String(keys.map((k) => raw[k]).find((x) => typeof x === 'string' && x) || '')
  const plain = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]+/g, '_')
  const server = text('ServerName', 'serverName', 'server_name', 'server')
  const tool = text('ToolName', 'toolName', 'tool_name', 'tool')
  const known = server && tool && names.find((n) => plain(n) === plain(server))
  if (known) return { name: `mcp__${known}__${tool}`, input: raw.Arguments ?? raw.arguments ?? raw.args ?? raw.tool_input ?? raw.input ?? {} }
  for (const title of [call.name, call.title]) {
    if (!title) continue
    for (const n of names) {
      const id = n.replace(/[^A-Za-z0-9]+/g, '[^A-Za-z0-9]+')
      const m = new RegExp(`^(?:mcp_+)?${id}(?:__|_|/|:|\\.)([\\w.-]+)$`, 'i').exec(title) || new RegExp(`^([\\w.-]+) \\(${id}(?: MCP Server)?\\)`, 'i').exec(title)
      if (m) return { name: `mcp__${n}__${m[1]}`, input: call.rawInput ?? {} }
    }
  }
  return null
}

function toolOutput(call: ToolCallUpdate): string {
  const parts = (call.content || []).map(c =>
    c.type === 'content' && c.content.type === 'text' ? c.content.text : c.type === 'diff' ? 'Changed ' + c.path : '',
  ).filter(Boolean)
  const out = call.rawOutput
  return clip(parts.join('\n') || (typeof out === 'string' ? out : out == null ? '' : JSON.stringify(out)), 24000)
}

/** One ACP process per active turn. The conversation lives with the provider’s CLI
 * and is resumed by id. No command line or temporary file contains the prompt. */
export abstract class AcpRuntime implements AgentRuntime {
  protected active?: ActiveTurn
  protected sessionId?: string
  protected briefed: boolean
  protected disposed = false
  protected steps = 0
  protected abstract readonly words: AcpWords
  /** The provider's thoughts are shown as they come. Without it the chat only says that it is thinking. */
  protected readonly showThoughts: boolean = false
  private message?: { id: string; text: string; source?: string | null }
  private thought?: { id: string; text: string }
  private last = ''
  private tools = new Map<string, OpenTool>()

  constructor(protected o: RuntimeOptions, private connect: AcpConnect) {
    this.sessionId = o.resumeId
    this.briefed = !!o.resumeId && o.briefed !== false
  }

  // ───────── what each provider says for itself ─────────

  protected abstract initialize(agent: ClientContext): Promise<InitializeResponse>
  /** Sets the model, the effort and the access level, and says which model it runs on. */
  protected abstract configure(turn: ActiveTurn, id: string, config: SessionConfigOption[]): Promise<string>
  protected abstract opening(caps: AcpCaps | undefined): NewSessionRequest
  protected abstract failure(e: unknown): Pick<AcpEnd, 'error' | 'reason'>
  /** The provider no longer has this conversation. */
  protected gone(e: unknown): boolean {
    return e instanceof acpSdk().RequestError && e.code === -32002
  }
  /** Further messages of the program than the protocol names. */
  protected listen(app: ClientApp, _stop: AbortController): ClientApp {
    return app
  }
  /** The conversation is open: anything the chat has to be told about it. */
  protected opened(_caps: AcpCaps | undefined, _fresh: boolean): void {}
  protected takes(caps: AcpCaps | undefined): { audio: boolean; image: boolean; files?: boolean } {
    return { audio: !!caps?.promptCapabilities?.audio, image: !!caps?.promptCapabilities?.image }
  }
  /** The message as the program gets it. */
  protected blocks(input: TurnInput, can: { audio: boolean; image: boolean; files?: boolean }, _model: string, _turn: ActiveTurn): Promise<ContentBlock[]> {
    return this.prompt(input, can.image)
  }
  protected meta(): PromptRequest['_meta'] {
    return undefined
  }
  /** The answer is there: words sent into the turn may still be on their way. */
  protected async settle(_turn: ActiveTurn, _answer: PromptResponse): Promise<void> {}
  /** Words sent into this turn that nobody confirmed. */
  protected unread(_turn: ActiveTurn | undefined, _end: Pick<AcpEnd, 'status' | 'reason' | 'error'>): { missed?: string[]; noReplay?: boolean; end?: Pick<AcpEnd, 'status' | 'reason' | 'error'> } {
    return {}
  }
  protected report(_answer: PromptResponse | undefined, _error: unknown): Partial<AcpEnd> {
    return {}
  }
  protected label(call: ToolCallUpdate): string {
    return call.name || call.title || call.kind || this.words.name
  }
  protected step(call: ToolCallUpdate): { name: string; input: unknown } {
    return acpStep(call, this.label(call))
  }
  /** What the person, or the check at full access, is shown of the step. */
  protected input(call: ToolCallUpdate): unknown {
    return call.rawInput || { action: call.title, locations: call.locations }
  }
  /** The program's own words to the person. */
  protected notice(title: string): string {
    return title
  }
  /** Decided without asking the person, by the rules of the chat's access level. Undefined: ask. */
  protected decided(_call: ToolCallUpdate): 'allow' | 'deny' | undefined {
    return undefined
  }

  // ───────── the turn ─────────

  /** Cards that wait for the person. */
  protected cards = 0
  protected async person<T>(answer: Promise<T>): Promise<T> {
    this.cards++
    try { return await answer } finally { this.cards-- }
  }
  /** A step is under way. */
  protected get working(): boolean {
    return this.tools.size > 0
  }

  protected emit(ev: RuntimeEvent): void {
    if (!this.disposed) this.o.host.emit(ev)
  }

  send(input: TurnInput): void {
    void this.run(input)
  }

  revokeMedia(_why: string): void {
    this.active?.media.abort()
  }

  private async permission(p: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse> {
    const cancel = { outcome: { outcome: 'cancelled' } } as const
    if (signal.aborted || !this.active?.prompting || p.sessionId !== this.sessionId) return cancel
    const call = { ...this.tools.get(p.toolCall.toolCallId)?.call, ...p.toolCall }
    const allow = p.options.find(x => x.kind === 'allow_once')
    const deny = p.options.find(x => x.kind === 'reject_once')
    // Never choose a permanent rule on the person's behalf, even a permanent refusal.
    if (this.o.jsonOnly || !allow) return deny ? { outcome: { outcome: 'selected', optionId: deny.optionId } } : cancel
    // Judged by what was announced when the question came, not by what arrives while the app looks at the step.
    const decided = this.decided(call)
    // Before any rule of the access level: what leaves waits in the tray, what reaches far is asked about.
    const step = connectorStep(call, Object.keys(this.o.connectors || {})) || this.step(call)
    const first = this.o.host.before && !this.o.guard && !this.o.side ? await this.person(this.o.host.before({ tool: step.name, input: step.name.startsWith('mcp__') ? step.input : { ...plainObject(step.input), ...plainObject(this.input(call)) }, signal }).catch(() => ({ no: 'The app could not check this step.', asked: undefined }))) : null
    if (first?.no) {
      this.refusedWith(call, first.no)
      return signal.aborted || !deny ? cancel : { outcome: { outcome: 'selected', optionId: deny.optionId } }
    }
    const answer = (first?.asked ? 'allow' : undefined) || decided || (await this.person(this.o.host.askPermission({
      toolName: this.label(call), title: call.title || `Allow this ${this.words.name} action?`,
      input: this.input(call),
      detail: call.locations?.map(loc => loc.path).join(', '), canRemember: false, signal,
    }))).decision
    const choice = answer === 'deny' ? deny : allow
    return signal.aborted || !choice ? cancel : { outcome: { outcome: 'selected', optionId: choice.optionId } }
  }

  /** The protocol has no words for a no, so they go in as a message to the work under way. */
  private refusedWith(call: ToolCallUpdate, why: string): void {
    (this as AgentRuntime).steer?.({ text: `(From Ensemble, about the step “${(call.title || this.label(call)).slice(0, 120)}”.) ${why}`, origin: { kind: 'human' } })
  }

  private finishMessage(): void {
    this.finishThought()
    if (!this.message) return
    this.last = this.message.text
    this.emit({ type: 'text-end', id: this.message.id, text: this.last })
    this.message = undefined
  }

  private finishThought(): void {
    if (!this.thought) return
    this.emit({ type: 'thinking-end', id: this.thought.id, text: this.thought.text })
    this.thought = undefined
  }

  protected update(u: SessionUpdate): void {
    switch (u.sessionUpdate) {
      case 'agent_thought_chunk':
        if (this.showThoughts && u.content.type === 'text' && u.content.text) {
          if (!this.thought) {
            this.finishMessage()
            this.thought = { id: uid('g'), text: '' }
            this.emit({ type: 'thinking-start', id: this.thought.id })
          }
          this.thought.text += u.content.text
          this.emit({ type: 'thinking-delta', id: this.thought.id, text: u.content.text })
        } else this.emit({ type: 'progress', kind: 'thinking' })
        break
      case 'agent_message_chunk': {
        if (u.content.type !== 'text' || !u.content.text) break
        this.finishThought()
        if (u.messageId && this.message?.source && u.messageId !== this.message.source) this.finishMessage()
        if (!this.message) {
          this.message = { id: uid('g'), text: '', source: u.messageId }
          this.emit({ type: 'text-start', id: this.message.id })
        }
        this.message.text += u.content.text
        this.emit({ type: 'text-delta', id: this.message.id, text: u.content.text })
        break
      }
      case 'tool_call':
      case 'tool_call_update': {
        this.finishMessage()
        const key = u.toolCallId
        let open = this.tools.get(key)
        if (!open) {
          open = { id: uid('g'), call: u }
          this.tools.set(key, open)
          this.steps++
          this.emit({ type: 'tool-start', id: open.id, ...this.step(u) })
        } else {
          open.call = { ...open.call, ...u }
          if (u.rawInput != null || u.locations?.length) this.emit({ type: 'tool-input', id: open.id, input: this.step(open.call).input })
          else this.emit({ type: 'tool-heartbeat', id: open.id })
        }
        if (u.status === 'completed' || u.status === 'failed') {
          this.emit({ type: 'tool-end', id: open.id, output: toolOutput(open.call), isError: u.status === 'failed' })
          this.tools.delete(key)
        }
        break
      }
      case 'usage_update':
        if (u.size > 0 && u.used >= 0) this.emit({ type: 'context', used: u.used, max: u.size })
        break
      case 'notice':
        this.emit({ type: 'notice', level: u.severity === 'warning' ? 'warn' : u.severity === 'error' ? 'error' : 'info', text: clip(this.notice(u.title), 500) })
        break
      case 'plan':
      case 'plan_update':
        this.emit({ type: 'progress', kind: 'accepted' })
        break
    }
  }

  /** The words and the pictures. The first message of a conversation carries the briefing. */
  protected async prompt(input: TurnInput, imageSupport: boolean): Promise<ContentBlock[]> {
    const text = !this.briefed && this.o.briefing ? '<team-briefing>\n' + this.o.briefing + '\n</team-briefing>\n\n' + input.text : input.text
    return [{ type: 'text', text }, ...await this.pictures(input.images, imageSupport)]
  }

  protected async pictures(images: string[] | undefined, imageSupport: boolean): Promise<Extract<ContentBlock, { type: 'image' }>[]> {
    const blocks: Extract<ContentBlock, { type: 'image' }>[] = []
    let bytes = 0
    for (const file of images || []) {
      if (!imageSupport) throw new Error(this.words.noImages)
      const stat = await fs.promises.stat(file).catch(() => undefined)
      bytes += stat?.size || 0
      if (!stat?.isFile() || !mimeOf(file).startsWith('image/') || bytes > 20 * 1024 * 1024) throw new Error(this.words.badImages)
      blocks.push({ type: 'image', mimeType: mimeOf(file), data: await fs.promises.readFile(file, 'base64') })
    }
    return blocks
  }

  private async run(input: TurnInput): Promise<void> {
    const start = Date.now()
    let end: Pick<AcpEnd, 'status' | 'reason' | 'error'> = { status: 'done' }
    const stop = new AbortController()
    this.last = ''
    this.steps = 0
    let setupTimer: NodeJS.Timeout | undefined
    let lostAfterSend = false
    let answer: PromptResponse | undefined
    let broke: unknown
    try {
      const app = this.listen(new (acpSdk().ClientApp)()
        .onNotification('session/update', ({ params }) => {
          if (!this.disposed && this.active?.stop === stop && this.active.prompting && !stop.signal.aborted && params.sessionId === this.sessionId)
            this.update(params.update)
        })
        .onRequest('session/request_permission', ({ params, signal }) => this.permission(params, AbortSignal.any([signal, stop.signal]))), stop)
      const connection = this.connect(this.o.executable!, this.o.cwd, app, this.o.temp)
      const active: ActiveTurn = { stop, connection, prompting: false, accepting: false, media: new AbortController() }
      this.active = active
      const { agent } = connection
      setupTimer = setTimeout(() => connection.close(new Error(this.words.slowStart)), 60000)
      this.emit({ type: 'status', text: this.words.starting })
      const caps = (await this.initialize(agent)).agentCapabilities
      const settings = this.opening(caps)
      let id = this.sessionId
      let config: SessionConfigOption[] | null | undefined
      if (id) {
        try {
          const session = caps?.sessionCapabilities?.resume
            ? await agent.request('session/resume', { ...settings, sessionId: id })
            : await agent.request('session/load', { ...settings, sessionId: id })
          config = session?.configOptions
        } catch (e) {
          if (!this.gone(e)) throw e
          this.briefed = false
          this.emit({ type: 'notice', level: 'warn', text: this.words.forgotten })
          id = undefined
        }
      }
      let fresh = false
      if (!id) {
        const session = await agent.request<NewSessionResponse, NewSessionRequest>('session/new', settings)
        id = session.sessionId
        config = session.configOptions
        fresh = true
      }
      this.opened(caps, fresh)
      const can = this.takes(caps)
      this.emit({ type: 'capabilities', ...can })
      const model = await this.configure(active, id, config || [])
      stop.signal.throwIfAborted()
      const prompt = await this.blocks(input, can, model, active)
      stop.signal.throwIfAborted()
      clearTimeout(setupTimer)
      this.sessionId = id
      this.emit({ type: 'session', sessionId: id, model })
      active.prompting = true
      active.accepting = input.origin.kind === 'human'
      this.emit({ type: 'progress', kind: 'accepted' })
      const _meta = this.meta()
      answer = await agent.request<PromptResponse, PromptRequest>('session/prompt', { sessionId: id, prompt, ...(_meta ? { _meta } : {}) })
      await this.settle(active, answer)
      this.briefed = true
      const { stopReason } = answer
      if (stopReason === 'cancelled') end = { status: 'interrupted' }
      else if (stopReason === 'refusal') end = { status: 'error', reason: 'other', error: this.words.declined }
      else if (stopReason !== 'end_turn') end = { status: 'error', reason: 'other', error: this.words.unfinished }
    } catch (e) {
      broke = e
      lostAfterSend = !!this.active?.prompting && (!(e instanceof acpSdk().RequestError) || !!this.steps || !!this.message || !!this.last)
      end = { status: 'error', ...this.failure(e) }
    } finally {
      clearTimeout(setupTimer)
      if (stop.signal.aborted) end = { status: 'interrupted' }
      stop.abort()
      const active = this.active
      this.active = undefined
      const left = this.unread(active, end)
      end = left.end || end
      const noReplay = ((!!input.holdOnLoss && lostAfterSend) || !!left.noReplay) && end.status !== 'done'
      active?.connection.close()
      this.finishMessage()
      this.tools.clear()
      this.emit({ type: 'turn-end', ...end, ...this.report(answer, broke), missed: left.missed, noReplay, steps: this.steps, durationMs: Date.now() - start, resultText: this.last })
    }
  }

  async interrupt(): Promise<void> {
    const active = this.active
    if (!active || active.stop.signal.aborted) return
    active.stop.abort()
    if (this.sessionId && active.prompting) {
      const timer = setTimeout(() => active.connection.close(), 1500)
      timer.unref()
      void active.connection.closed.then(() => clearTimeout(timer))
      await active.connection.agent.notify('session/cancel', { sessionId: this.sessionId }).catch(() => {})
    } else active.connection.close()
  }

  async setPermission(level: PermissionLevel): Promise<void> {
    if (level === this.o.permission) return
    this.o.permission = level
    const turn = this.active
    if (!turn?.setMode) return // configure reads the latest choice before prompting
    try {
      await turn.setMode()
    } catch {
      if (this.active === turn && !turn.stop.signal.aborted) {
        this.emit({ type: 'notice', level: 'warn', text: this.words.levelFailed })
        await this.interrupt()
      }
    }
  }

  dispose(): void {
    this.disposed = true
    this.active?.stop.abort()
    this.active?.connection.close()
  }
}
