import fs from 'node:fs'
import path from 'node:path'
import type { ClientContext, ContentBlock, InitializeResponse, NewSessionRequest, PromptRequest, PromptResponse, SessionConfigOption } from '@agentclientprotocol/sdk'
import type { PermissionLevel } from '@shared/types'
import { acpSdk } from '../lazy'
import { isLimitText } from '@shared/limits'
import { acpServers, setting, values } from './acp-client'
import { AcpRuntime, type AcpCaps, type AcpConnect, type AcpEnd, type AcpWords, type ActiveTurn } from './acp-runtime'
import { connectGemini, geminiAuthError, geminiModels, geminiTeamTools, initializeGemini, selectGemini } from './gemini-acp'
import { findGemini } from './gemini-cli'
import type { RuntimeOptions, TurnInput } from './types'

/** The type of a sound file, for an ACP audio block; undefined for anything that is not one. */
export function soundMime(file: string): string | undefined {
  return ({ '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.weba': 'audio/webm' } as Record<string, string>)[path.extname(file).toLowerCase()]
}

/** The type of a video or a PDF, for an embedded resource; undefined for anything else. */
export function wholeMime(file: string): string | undefined {
  return ({ '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg', '.avi': 'video/x-msvideo', '.wmv': 'video/x-ms-wmv', '.3gp': 'video/3gpp', '.flv': 'video/x-flv', '.pdf': 'application/pdf' } as Record<string, string>)[path.extname(file).toLowerCase()]
}
/** Google's own limits for what goes in with a message (antigravity.google/docs/ide/extensions/acp). */
const ONE_FILE = 20 * 1024 * 1024
const ALL_FILES = 30 * 1024 * 1024

/** Said once in a chat whose Gemini cannot reach the team tools. */
export const GEMINI_ALONE = 'This version of the Antigravity CLI can\'t use Ensemble\'s team tools, so Gemini works alone in this chat. Update it for teamwork.'

/** Without the bundled stdio relay, true once this computer's Antigravity CLI has said it cannot reach Ensemble's team
 * tools (they are served over HTTP). The hub reads this before it gives a Gemini agent
 * team tools, a team to lead, or a place on the roster as a full teammate. Unknown
 * (the CLI has not answered yet) counts as able: the runtime then finds out itself. */
export const geminiAlone = (data: string, relay?: string): boolean => !relay && geminiTeamTools(findGemini(data)) === false

/** The tool servers Gemini is given (acp-client.ts). */
export const geminiServers = acpServers

function failure(e: unknown): Pick<AcpEnd, 'error' | 'reason'> {
  if (geminiAuthError(e)) return { reason: 'auth', error: 'Gemini needs a Google sign-in. Open its account and sign in again.' }
  if (e instanceof acpSdk().RequestError) {
    if (isLimitText(e.message) || /quota exceeded|quota reached|resource_exhausted|too many requests/i.test(e.message))
      return { reason: 'limit', error: 'Gemini reached a Google usage limit. Check your Antigravity quota before retrying.' }
    return { reason: 'other', error: 'Antigravity CLI could not finish the request. Check the Gemini account and connection, then try again.' }
  }
  // Filesystem and wire errors may carry file paths or untrusted output.
  const safe = e instanceof Error && e.constructor === Error && /^(?:Gemini |Antigravity CLI |Google |Update Google |That Gemini )/.test(e.message)
  return { reason: 'other', error: safe ? e.message : 'The connection to Gemini stopped. Check Google Antigravity CLI and try again.' }
}

const GEMINI_WORDS: AcpWords = {
  name: 'Gemini',
  starting: 'Connecting to Gemini',
  slowStart: 'Gemini took too long to start. Check your Google sign-in and try again.',
  forgotten: 'Google no longer has this conversation. Starting a fresh Gemini session.',
  noImages: 'Gemini did not offer image input for this chat. Remove the image or choose another model.',
  badImages: 'Gemini attachments must be image files totalling at most 20 MB.',
  declined: 'Gemini declined the request.',
  unfinished: 'Gemini reached the end of its turn before finishing.',
  levelFailed: 'Google could not apply the new permission level. Stopping this turn.',
}

/** The follow-ups of one turn: each is answered for by itself. */
interface FollowUps {
  acknowledgements: Map<string, Promise<void>>
  unconfirmed: Set<string>
}

/** Gemini, through Google's Antigravity CLI (acp-runtime.ts has the turn itself). */
export class GeminiRuntime extends AcpRuntime {
  readonly confirmsSteers = true
  protected readonly words = GEMINI_WORDS
  private followUps = new WeakMap<ActiveTurn, FollowUps>()
  /** The chat has been told that this Gemini works alone. */
  private toldAlone = false
  private alone = false

  constructor(o: RuntimeOptions, connect: AcpConnect = connectGemini, private ackGraceMs = 15_000) {
    if (o.guard) throw new Error('Gemini needs an attended chat. Choose a different account for unattended work.')
    if (!o.executable) throw new Error('Open the Gemini account to set up Google Antigravity CLI.')
    super(o, connect)
  }

  protected initialize(agent: ClientContext): Promise<InitializeResponse> {
    return initializeGemini(agent, this.o.executable!)
  }

  protected failure = failure

  protected opening(caps: AcpCaps | undefined): NewSessionRequest {
    // A CLI that cannot reach a tool server over HTTP cannot use the team tools. That is
    // no reason to fail the turn: it works alone, and the chat is told once (below).
    const http = !!caps?.mcpCapabilities?.http
    this.alone = !http && !this.o.jsonOnly && !(this.o.geminiRelay && this.o.toolsUrl)
    return {
      cwd: this.o.cwd, mcpServers: geminiServers(this.o, { http, sse: !!caps?.mcpCapabilities?.sse }),
      ...(caps?.sessionCapabilities?.additionalDirectories && !this.o.jsonOnly && this.o.extraDirs?.length ? { additionalDirectories: this.o.extraDirs } : {}),
    }
  }

  protected opened(_caps: AcpCaps | undefined, fresh: boolean): void {
    // Once per conversation: when it starts, or when the hub still expected team tools
    // (it learns from this same answer, so the next briefing no longer promises them).
    if (!this.alone || this.toldAlone || !(fresh || this.o.toolsUrl)) return
    this.toldAlone = true
    this.emit({ type: 'notice', level: 'warn', text: GEMINI_ALONE })
  }

  private waiting(turn: ActiveTurn): FollowUps {
    let f = this.followUps.get(turn)
    if (!f) this.followUps.set(turn, f = { acknowledgements: new Map(), unconfirmed: new Set() })
    return f
  }

  /** Antigravity steers an active prompt with a second prompt on that session.
   * Text only. Files and approved media must be checked on their own turn. */
  steer(input: TurnInput): boolean {
    const turn = this.active
    const id = this.sessionId
    const ref = input.ref
    const mine = turn && this.waiting(turn)
    if (this.disposed || this.o.jsonOnly || !turn?.accepting || !turn.prompting || turn.stop.signal.aborted ||
        !id || !ref || !mine || mine.acknowledgements.has(ref) || input.origin.kind !== 'human' || !input.text.trim() ||
        input.images?.length || input.audio?.length || input.audioFor || input.nativeVideoFor ||
        input.nativeTimeline?.length || input.nativeClips?.length) return false
    mine.unconfirmed.add(ref)
    // Let the session record the pending row before any bytes leave the process.
    const ack = Promise.resolve().then(async () => {
      if (!turn.accepting || turn.stop.signal.aborted || this.active !== turn) return
      const result = await turn.connection.agent.request<PromptResponse, PromptRequest>('session/prompt', {
        sessionId: id, prompt: [{ type:'text', text:input.text }],
      })
      if (this.active !== turn || turn.stop.signal.aborted || result.stopReason !== 'end_turn') return
      mine.unconfirmed.delete(ref)
      this.emit({ type: 'steered', ref })
    }).catch(() => {
      // No retry. A connection can fail after the action has taken effect.
    }).finally(() => {
      if (this.active === turn && !turn.stop.signal.aborted && mine.unconfirmed.has(ref))
        this.emit({ type: 'steer-unconfirmed', ref })
    })
    mine.acknowledgements.set(ref, ack)
    return true
  }

  /** The first prompt may finish just before an extra prompt's receipt.
   * Bound only that final wait. No timer limits a working primary prompt. */
  protected async settle(turn: ActiveTurn): Promise<void> {
    turn.accepting = false
    const mine = this.waiting(turn)
    if (!mine.unconfirmed.size || turn.stop.signal.aborted) return
    const signal = turn.stop.signal
    let timer: NodeJS.Timeout | undefined
    let release: () => void
    const boundary = new Promise<void>(resolve => {
      release = () => resolve()
      timer = setTimeout(release, this.ackGraceMs)
      signal.addEventListener('abort', release, {once:true})
    })
    try {
      await Promise.race([Promise.all(mine.acknowledgements.values()), boundary])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', release!)
    }
  }

  protected unread(turn: ActiveTurn | undefined, end: Pick<AcpEnd, 'status' | 'reason' | 'error'>): ReturnType<AcpRuntime['unread']> {
    const mine = turn && this.waiting(turn)
    const missed = mine?.unconfirmed.size ? [...mine.unconfirmed] : undefined
    return { missed, noReplay: !!mine?.acknowledgements.size, end: missed && end.status === 'done' ? { status: 'error', reason: 'other',
      error: 'Gemini finished the original reply but did not confirm every follow-up. Check the reply before sending anything again.' } : undefined }
  }

  protected async configure(turn: ActiveTurn, id: string, config: SessionConfigOption[]): Promise<string> {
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

  protected override takes(caps: AcpCaps | undefined): { audio: boolean; image: boolean; files: boolean } {
    return { ...super.takes(caps), files: !!caps?.promptCapabilities?.embeddedContext }
  }

  private async compose(input: TurnInput, imageSupport: boolean, withoutPromisedTools: boolean, audioSupport: boolean, fileSupport: boolean, model: string, signal: AbortSignal): Promise<ContentBlock[]> {
    let text = input.text
    // The briefing was written before the CLI said it cannot reach the team tools. Say so, so it does not plan around them.
    if (withoutPromisedTools) text = '<team-tools>\nThe team tools your briefing describes (roster, assign_task, message, ask, the board, memory and the rest) are not available to you in this session: this version of the Antigravity CLI cannot connect to them. Work alone here. If the request needs a teammate, say so plainly in your answer instead of trying to hand work over.\n</team-tools>\n\n' + text
    const blocks = await this.prompt({ ...input, text }, imageSupport)
    let bytes = blocks.reduce((n, b) => n + (b.type === 'image' ? Buffer.byteLength(b.data, 'base64') : 0), 0)
    // Sound the person approved for this message goes in as ACP audio blocks, a video or a PDF as an embedded resource,
    // when the agent says it takes them.
    // When it does not, or a file is too big, the agent is told so in words: it must not describe what it did not get.
    const unsent: string[] = []
    const approved = input.origin.kind === 'human' && input.audioFor?.accountId === this.o.account.id && input.audioFor?.model === model
    for (const file of input.audio || []) {
      signal.throwIfAborted()
      const name = path.basename(file)
      const whole = wholeMime(file)
      if (!approved || !(whole ? fileSupport : audioSupport)) {
        unsent.push(`${name} (${!approved ? 'no approval for this account and model' : `this Gemini agent does not take ${whole ? 'files with a message' : 'sound'}`})`)
        continue
      }
      const stat = await fs.promises.stat(file).catch(() => null)
      const mime = whole || soundMime(file)
      if (!stat?.isFile() || !stat.size || !mime || stat.size > ONE_FILE || bytes + stat.size > ALL_FILES) {
        unsent.push(`${name} (${!stat?.isFile() || !stat.size ? 'file missing or empty' : !mime ? 'unsupported format' : stat.size > ONE_FILE ? 'larger than the 20 MB Google takes for one file' : 'over the 30 MB Google takes with one message'})`)
        continue
      }
      bytes += stat.size
      const data = await fs.promises.readFile(file, { encoding: 'base64', signal })
      // By its name alone: where it lies on this computer is nobody's business.
      blocks.push(whole ? { type: 'resource', resource: { uri: `file:///${encodeURIComponent(name)}`, mimeType: mime, blob: data } } : { type: 'audio', mimeType: mime, data })
    }
    if (unsent.length) {
      const sound = (input.audio || []).every((f) => !wholeMime(f))
      blocks[0] = { type: 'text', text: `${(blocks[0] as { text: string }).text}

(These ${sound ? 'sound ' : ''}files were not sent with this message, so you cannot ${sound ? 'hear them; say so if asked how they sound' : 'see or hear them as they are; say so if asked about them, or open them with your own tools if you can'}: ${unsent.join('; ')}.)` }
      this.emit({ type: 'notice', level: 'warn', text: `${sound ? 'Sound' : 'Files'} not sent to Gemini: ${unsent.join('; ')}.` })
    }
    return blocks
  }

  protected async blocks(input: TurnInput, can: { audio: boolean; image: boolean; files?: boolean }, model: string, active: ActiveTurn): Promise<ContentBlock[]> {
    const { stop } = active
    const prepare = (turn: TurnInput, signal: AbortSignal) => this.compose(turn, can.image, this.alone && !!this.o.toolsUrl, can.audio, !!can.files, model, signal)
    if (!input.audio?.length) return prepare(input, stop.signal)
    const media = AbortSignal.any([stop.signal, active.media.signal])
    try {
      media.throwIfAborted()
      const prompt = await prepare(input, media)
      media.throwIfAborted()
      return prompt
    } catch (err) {
      if (stop.signal.aborted || !active.media.signal.aborted) throw err
      this.emit({ type: 'notice', level: 'info', text: `${(input.audio || []).some(wholeMime) ? 'Files' : 'Sound'} not sent to Gemini. Media approval ended during startup.` })
      const text = 'The approved files were not sent with this message. Keep them local.\n\n' + (input.localText ?? input.text)
      return prepare({ ...input, text, audio: undefined, audioFor: undefined }, stop.signal)
    }
  }
}
