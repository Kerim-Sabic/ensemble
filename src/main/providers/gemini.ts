import fs from 'node:fs'
import path from 'node:path'
import {
  ClientApp, RequestError, type ClientConnection, type ContentBlock, type McpServer, type RequestPermissionRequest,
  type RequestPermissionResponse, type SessionConfigOption, type SessionUpdate, type ToolCallUpdate,
  type NewSessionRequest, type NewSessionResponse, type PromptRequest, type PromptResponse,
} from '@agentclientprotocol/sdk'
import type { PermissionLevel } from '@shared/types'
import { isLimitText } from '@shared/limits'
import { clip, mimeOf, uid } from '../util'
import { connectGemini, geminiAuthError, geminiModels, geminiTeamTools, initializeGemini, selectGemini, setting, values } from './gemini-acp'
import { findGemini } from './gemini-cli'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions, TurnInput } from './types'

/** The type of a sound file, for an ACP audio block; undefined for anything that is not one. */
export function soundMime(file: string): string | undefined {
  return ({ '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.weba': 'audio/webm' } as Record<string, string>)[path.extname(file).toLowerCase()]
}

const pairs = (obj: unknown): { name: string; value: string }[] =>
  Object.entries(obj || {}).map(([name, value]) => ({ name, value: String(value) }))

/** Said once in a chat whose Gemini cannot reach the team tools. */
export const GEMINI_ALONE = 'This version of the Antigravity CLI can\'t use Ensemble\'s team tools, so Gemini works alone in this chat. Update it for teamwork.'

/** Without the bundled stdio relay, true once this computer's Antigravity CLI has said it cannot reach Ensemble's team
 * tools (they are served over HTTP). The hub reads this before it gives a Gemini agent
 * team tools, a team to lead, or a place on the roster as a full teammate. Unknown
 * (the CLI has not answered yet) counts as able: the runtime then finds out itself. */
export const geminiAlone = (data: string, relay?: string): boolean => !relay && geminiTeamTools(findGemini(data)) === false

/** Only connectors granted to this account, passed per session over stdio.
 * The local team endpoint is reserved and always belongs to the hub.
 * A server reached over HTTP or SSE is offered only to a CLI that said it can use one. */
export function geminiServers(o: Pick<RuntimeOptions, 'toolsUrl' | 'geminiRelay' | 'connectors' | 'guard' | 'jsonOnly'>, can: { http?: boolean; sse?: boolean } = { http: true }): McpServer[] {
  if (o.guard || o.jsonOnly) return []
  const servers: McpServer[] = []
  if (o.toolsUrl && can.http) servers.push({ name: 'team', type: 'http', url: o.toolsUrl, headers: [] })
  else if (o.toolsUrl && o.geminiRelay) {
    // ACP requires stdio even when HTTP isn't advertised. Keep the agent's
    // private route out of the command line and out of other connectors.
    servers.push({ name: 'team', command: process.execPath, args: [o.geminiRelay],
      env: pairs({ ELECTRON_RUN_AS_NODE: '1', ENSEMBLE_TEAM_URL: o.toolsUrl }) })
  }
  for (const [name, c] of Object.entries(o.connectors || {})) {
    if (name === 'team') continue
    if (c.type === 'stdio' && typeof c.command === 'string') {
      servers.push({ name, command: c.command, args: Array.isArray(c.args) ? c.args.map(String) : [], env: pairs(c.env) })
    } else if (typeof c.url === 'string' && ((c.type === 'http' && can.http) || (c.type === 'sse' && can.sse))) {
      servers.push({ name, type: c.type, url: c.url, headers: pairs(c.headers) })
    }
  }
  return servers
}

function toolLabel(call: ToolCallUpdate): string {
  return call.name || call.title || call.kind || 'Gemini'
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
function step(call: ToolCallUpdate): { name: string; input: unknown } {
  const raw = call.rawInput
  const original = toolLabel(call)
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

function toolOutput(call: ToolCallUpdate): string {
  const parts = (call.content || []).map(c =>
    c.type === 'content' && c.content.type === 'text' ? c.content.text : c.type === 'diff' ? 'Changed ' + c.path : '',
  ).filter(Boolean)
  const out = call.rawOutput
  return clip(parts.join('\n') || (typeof out === 'string' ? out : out == null ? '' : JSON.stringify(out)), 24000)
}

type End = Extract<RuntimeEvent, { type: 'turn-end' }>
type OpenTool = { id: string; call: ToolCallUpdate }
type ActiveTurn = {
  stop: AbortController
  media: AbortController
  connection: ClientConnection
  prompting: boolean
  accepting: boolean
  acknowledgements: Map<string, Promise<void>>
  unconfirmed: Set<string>
  setMode?: () => Promise<void>
}

function failure(e: unknown): Pick<End, 'error' | 'reason'> {
  if (geminiAuthError(e)) return { reason: 'auth', error: 'Gemini needs a Google sign-in. Open its account and sign in again.' }
  if (e instanceof RequestError) {
    if (isLimitText(e.message) || /quota exceeded|quota reached|resource_exhausted|too many requests/i.test(e.message))
      return { reason: 'limit', error: 'Gemini reached a Google usage limit. Check your Antigravity quota before retrying.' }
    return { reason: 'other', error: 'Antigravity CLI could not finish the request. Check the Gemini account and connection, then try again.' }
  }
  // Filesystem and wire errors may carry file paths or untrusted output.
  const safe = e instanceof Error && e.constructor === Error && /^(?:Gemini |Antigravity CLI |Google |Update Google |That Gemini )/.test(e.message)
  return { reason: 'other', error: safe ? e.message : 'The connection to Gemini stopped. Check Google Antigravity CLI and try again.' }
}

/** One ACP process per active turn. The conversation lives with Google’s CLI
 * and is resumed by id. No command line or temporary file contains the prompt. */
export class GeminiRuntime implements AgentRuntime {
  readonly confirmsSteers = true
  private active?: ActiveTurn
  private sessionId?: string
  private briefed: boolean
  private disposed = false
  private message?: { id: string; text: string; source?: string | null }
  private last = ''
  private tools = new Map<string, OpenTool>()
  private steps = 0
  /** The chat has been told that this Gemini works alone. */
  private toldAlone = false

  constructor(private o: RuntimeOptions, private connect = connectGemini, private ackGraceMs = 15_000) {
    if (o.guard) throw new Error('Gemini needs an attended chat. Choose a different account for unattended work.')
    if (!o.executable) throw new Error('Open the Gemini account to set up Google Antigravity CLI.')
    this.sessionId = o.resumeId
    this.briefed = !!o.resumeId && o.briefed !== false
  }

  private emit(ev: RuntimeEvent): void {
    if (!this.disposed) this.o.host.emit(ev)
  }

  send(input: TurnInput): void {
    void this.run(input)
  }

  /** Antigravity steers an active prompt with a second prompt on that session.
   * Text only. Files and approved media must be checked on their own turn. */
  steer(input: TurnInput): boolean {
    const turn = this.active
    const id = this.sessionId
    const ref = input.ref
    if (this.disposed || this.o.jsonOnly || !turn?.accepting || !turn.prompting || turn.stop.signal.aborted ||
        !id || !ref || turn.acknowledgements.has(ref) || input.origin.kind !== 'human' || !input.text.trim() ||
        input.images?.length || input.audio?.length || input.audioFor || input.nativeVideoFor ||
        input.nativeTimeline?.length || input.nativeClips?.length) return false
    turn.unconfirmed.add(ref)
    // Let the session record the pending row before any bytes leave the process.
    const ack = Promise.resolve().then(async () => {
      if (!turn.accepting || turn.stop.signal.aborted || this.active !== turn) return
      const result = await turn.connection.agent.request<PromptResponse, PromptRequest>('session/prompt', {
        sessionId: id, prompt: [{ type:'text', text:input.text }],
      })
      if (this.active !== turn || turn.stop.signal.aborted || result.stopReason !== 'end_turn') return
      turn.unconfirmed.delete(ref)
      this.emit({ type: 'steered', ref })
    }).catch(() => {
      // No retry. A connection can fail after the action has taken effect.
    }).finally(() => {
      if (this.active === turn && !turn.stop.signal.aborted && turn.unconfirmed.has(ref))
        this.emit({ type: 'steer-unconfirmed', ref })
    })
    turn.acknowledgements.set(ref, ack)
    return true
  }

  /** The first prompt may finish just before an extra prompt's receipt.
   * Bound only that final wait. No timer limits a working primary prompt. */
  private async finishFollowUps(turn: ActiveTurn): Promise<void> {
    turn.accepting = false
    if (!turn.unconfirmed.size || turn.stop.signal.aborted) return
    const signal = turn.stop.signal
    let timer: NodeJS.Timeout | undefined
    let release: () => void
    const boundary = new Promise<void>(resolve => {
      release = () => resolve()
      timer = setTimeout(release, this.ackGraceMs)
      signal.addEventListener('abort', release, {once:true})
    })
    try {
      await Promise.race([Promise.all(turn.acknowledgements.values()), boundary])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', release!)
    }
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
    const { decision } = await this.o.host.askPermission({
      toolName: toolLabel(call), title: call.title || 'Allow this Gemini action?',
      input: call.rawInput || { action: call.title, locations: call.locations },
      detail: call.locations?.map(loc => loc.path).join(', '), canRemember: false, signal,
    })
    const choice = decision === 'deny' ? deny : allow
    return signal.aborted || !choice ? cancel : { outcome: { outcome: 'selected', optionId: choice.optionId } }
  }

  private finishMessage(): void {
    if (!this.message) return
    this.last = this.message.text
    this.emit({ type: 'text-end', id: this.message.id, text: this.last })
    this.message = undefined
  }

  private update(u: SessionUpdate): void {
    switch (u.sessionUpdate) {
      case 'agent_thought_chunk':
        this.emit({ type: 'progress', kind: 'thinking' })
        break
      case 'agent_message_chunk': {
        if (u.content.type !== 'text' || !u.content.text) break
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
          this.emit({ type: 'tool-start', id: open.id, ...step(u) })
        } else {
          open.call = { ...open.call, ...u }
          if (u.rawInput != null || u.locations?.length) this.emit({ type: 'tool-input', id: open.id, input: step(open.call).input })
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
        this.emit({ type: 'notice', level: u.severity === 'warning' ? 'warn' : u.severity === 'error' ? 'error' : 'info', text: clip(u.title, 500) })
        break
      case 'plan':
      case 'plan_update':
        this.emit({ type: 'progress', kind: 'accepted' })
        break
    }
  }

  private async configure(turn: ActiveTurn, id: string, config: SessionConfigOption[]): Promise<string> {
    const agent = turn.connection.agent
    const options = geminiModels(config)
    const model = this.o.model || this.o.defaultModel || options.find(m => m.isDefault)?.value
    if (!model || !options.some(m => m.value === model)) {
      throw new Error('Gemini no longer offers that model. Refresh the account and choose an available model.')
    }
    config = await selectGemini(agent, id, config, 'model', model)
    const effort = this.o.effort
    if (effort) {
      const offered = values(setting(config, 'thought_level'))
      const level = offered.find(v => v.value === effort) || offered.find(v => v.value.toLowerCase() === effort.toLowerCase())
      if (level) {
        config = await selectGemini(agent, id, config, 'thought_level', level.value)
      } else this.emit({ type: 'notice', level: 'warn', text: 'This Gemini model does not offer that effort. Using its default.' })
    }
    // "Ask if risky" corresponds to Google's sandboxed Auto mode when offered.
    // Full access uses Default so requests still come to the hub's reviewer.
    // Serialize rapid changes. A stricter selection must never be lost to a late reply.
    let inFlight: Promise<void> | undefined
    const apply = async () => {
      let level: PermissionLevel
      do {
        turn.stop.signal.throwIfAborted()
        level = this.o.permission
        const wanted = this.o.jsonOnly ? 'default' : level === 'edits' ? 'accept-edits' : level === 'auto' ? 'auto' : 'default'
        const modes = values(setting(config, 'mode'))
        const mode = modes.some(m => m.value === wanted) ? wanted : 'default'
        if (modes.length) config = await selectGemini(agent, id, config, 'mode', mode)
        else await agent.request('session/set_mode', { sessionId: id, modeId: 'default' })
      } while (level !== this.o.permission)
    }
    turn.setMode = () => inFlight ||= apply().finally(() => { inFlight = undefined })
    await turn.setMode()
    return model
  }

  private async prompt(input: TurnInput, imageSupport: boolean, withoutPromisedTools: boolean, audioSupport: boolean, model: string, signal: AbortSignal): Promise<ContentBlock[]> {
    let text = input.text
    // The briefing was written before the CLI said it cannot reach the team tools. Say so, so it does not plan around them.
    if (withoutPromisedTools) text = '<team-tools>\nThe team tools your briefing describes (roster, assign_task, message, ask, the board, memory and the rest) are not available to you in this session: this version of the Antigravity CLI cannot connect to them. Work alone here. If the request needs a teammate, say so plainly in your answer instead of trying to hand work over.\n</team-tools>\n\n' + text
    if (!this.briefed && this.o.briefing) text = '<team-briefing>\n' + this.o.briefing + '\n</team-briefing>\n\n' + text
    const blocks: ContentBlock[] = [{ type: 'text', text }]
    let bytes = 0
    for (const file of input.images || []) {
      if (!imageSupport) throw new Error('Gemini did not offer image input for this chat. Remove the image or choose another model.')
      const stat = await fs.promises.stat(file)
      bytes += stat.size
      if (!stat.isFile() || !mimeOf(file).startsWith('image/') || bytes > 20 * 1024 * 1024) throw new Error('Gemini attachments must be image files totalling at most 20 MB.')
      blocks.push({ type: 'image', mimeType: mimeOf(file), data: await fs.promises.readFile(file, 'base64') })
    }
    // Sound the person approved for this message goes in as ACP audio blocks, when the agent says it takes them.
    // When it does not, or a file is too big, the agent is told so in words: it must not describe what it did not get.
    const unsent: string[] = []
    const approved = input.origin.kind === 'human' && input.audioFor?.accountId === this.o.account.id && input.audioFor?.model === model
    for (const file of input.audio || []) {
      signal.throwIfAborted()
      const name = path.basename(file)
      if (!approved || !audioSupport) {
        unsent.push(`${name} (${!approved ? 'no approval for this account and model' : 'this Gemini agent does not take sound'})`)
        continue
      }
      const stat = await fs.promises.stat(file).catch(() => null)
      const mime = soundMime(file)
      if (!stat?.isFile() || !stat.size || !mime || bytes + stat.size > 20 * 1024 * 1024) {
        unsent.push(`${name} (${!stat?.isFile() || !stat.size ? 'file missing or empty' : !mime ? 'unsupported format' : 'exceeds the 20 MB message limit'})`)
        continue
      }
      bytes += stat.size
      blocks.push({ type: 'audio', mimeType: mime, data: await fs.promises.readFile(file, { encoding: 'base64', signal }) })
    }
    if (unsent.length) {
      blocks[0] = { type: 'text', text: `${(blocks[0] as { text: string }).text}

(These sound files were not sent with this message, so you cannot hear them; say so if asked how they sound: ${unsent.join('; ')}.)` }
      this.emit({ type: 'notice', level: 'warn', text: `Sound not sent to Gemini: ${unsent.join('; ')}.` })
    }
    return blocks
  }

  private async run(input: TurnInput): Promise<void> {
    const start = Date.now()
    let end: Pick<End, 'status' | 'reason' | 'error'> = { status: 'done' }
    const stop = new AbortController()
    this.last = ''
    this.steps = 0
    let setupTimer: NodeJS.Timeout | undefined
    let lostAfterSend = false
    try {
      const app = new ClientApp()
        .onNotification('session/update', ({ params }) => {
          if (!this.disposed && this.active?.stop === stop && this.active.prompting && !stop.signal.aborted && params.sessionId === this.sessionId)
            this.update(params.update)
        })
        .onRequest('session/request_permission', ({ params, signal }) => this.permission(params, AbortSignal.any([signal, stop.signal])))
      const connection = this.connect(this.o.executable!, this.o.cwd, app)
      const active: ActiveTurn = { stop, connection, prompting: false, accepting:false,
        media: new AbortController(), acknowledgements:new Map(), unconfirmed:new Set() }
      this.active = active
      const { agent } = connection
      setupTimer = setTimeout(() => connection.close(new Error('Gemini took too long to start. Check your Google sign-in and try again.')), 60000)
      this.emit({ type: 'status', text: 'Connecting to Gemini' })
      const caps = (await initializeGemini(agent, this.o.executable!)).agentCapabilities
      // A CLI that cannot reach a tool server over HTTP cannot use the team tools. That is
      // no reason to fail the turn: it works alone, and the chat is told once (below).
      const http = !!caps?.mcpCapabilities?.http
      const alone = !http && !this.o.jsonOnly && !(this.o.geminiRelay && this.o.toolsUrl)
      const cwd = this.o.cwd
      const settings: NewSessionRequest = {
        cwd, mcpServers: geminiServers(this.o, { http, sse: !!caps?.mcpCapabilities?.sse }),
        ...(caps?.sessionCapabilities?.additionalDirectories && !this.o.jsonOnly && this.o.extraDirs?.length ? { additionalDirectories: this.o.extraDirs } : {}),
      }
      let id = this.sessionId
      let config: SessionConfigOption[] | null | undefined
      if (id) {
        try {
          const session = caps?.sessionCapabilities?.resume
            ? await agent.request('session/resume', { ...settings, sessionId: id })
            : await agent.request('session/load', { ...settings, sessionId: id })
          config = session?.configOptions
        } catch (e) {
          if (!(e instanceof RequestError && e.code === -32002)) throw e
          this.briefed = false
          this.emit({ type: 'notice', level: 'warn', text: 'Google no longer has this conversation. Starting a fresh Gemini session.' })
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
      // Once per conversation: when it starts, or when the hub still expected team tools
      // (it learns from this same answer, so the next briefing no longer promises them).
      if (alone && !this.toldAlone && (fresh || this.o.toolsUrl)) {
        this.toldAlone = true
        this.emit({ type: 'notice', level: 'warn', text: GEMINI_ALONE })
      }
      this.emit({ type: 'capabilities', audio: !!caps?.promptCapabilities?.audio, image: !!caps?.promptCapabilities?.image })
      const model = await this.configure(active, id, config || [])
      stop.signal.throwIfAborted()
      const prepare = (turn: TurnInput, signal: AbortSignal) => this.prompt(turn, !!caps?.promptCapabilities?.image,
        alone && !!this.o.toolsUrl, !!caps?.promptCapabilities?.audio, model, signal)
      let prompt: ContentBlock[]
      if (input.audio?.length) {
        const media = AbortSignal.any([stop.signal, active.media.signal])
        try {
          media.throwIfAborted()
          prompt = await prepare(input, media)
          media.throwIfAborted()
        } catch (err) {
          if (stop.signal.aborted || !active.media.signal.aborted) throw err
          this.emit({ type: 'notice', level: 'info', text: 'Sound not sent to Gemini. Media approval ended during startup.' })
          const text = 'The sound files were not sent with this message. Keep them local.\n\n' + (input.localText ?? input.text)
          prompt = await prepare({ ...input, text, audio: undefined, audioFor: undefined }, stop.signal)
        }
      } else prompt = await prepare(input, stop.signal)
      stop.signal.throwIfAborted()
      clearTimeout(setupTimer)
      this.sessionId = id
      this.emit({ type: 'session', sessionId: id, model })
      active.prompting = true
      active.accepting = input.origin.kind === 'human'
      this.emit({ type: 'progress', kind: 'accepted' })
      const { stopReason } = await agent.request<PromptResponse, PromptRequest>('session/prompt', { sessionId: id, prompt })
      await this.finishFollowUps(active)
      this.briefed = true
      if (stopReason === 'cancelled') end = { status: 'interrupted' }
      else if (stopReason === 'refusal') end = { status: 'error', reason: 'other', error: 'Gemini declined the request.' }
      else if (stopReason !== 'end_turn') end = { status: 'error', reason: 'other', error: 'Gemini reached the end of its turn before finishing.' }
    } catch (e) {
      lostAfterSend = !!this.active?.prompting && (!(e instanceof RequestError) || !!this.steps || !!this.message || !!this.last)
      end = { status: 'error', ...failure(e) }
    } finally {
      clearTimeout(setupTimer)
      if (stop.signal.aborted) end = { status: 'interrupted' }
      stop.abort()
      const active = this.active
      this.active = undefined
      const missed = active?.unconfirmed.size ? [...active.unconfirmed] : undefined
      if (missed && end.status === 'done') end = { status:'error', reason:'other',
        error:'Gemini finished the original reply but did not confirm every follow-up. Check the reply before sending anything again.' }
      const noReplay = ((!!input.holdOnLoss && lostAfterSend) || !!active?.acknowledgements.size) && end.status !== 'done'
      active?.connection.close()
      this.finishMessage()
      this.tools.clear()
      this.emit({ type: 'turn-end', ...end, missed, noReplay, steps: this.steps, durationMs: Date.now() - start, resultText: this.last })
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
        this.emit({ type: 'notice', level: 'warn', text: 'Google could not apply the new permission level. Stopping this turn.' })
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
