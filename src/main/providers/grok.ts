// Grok, through xAI's Grok Build program and its documented agent mode (`grok agent stdio`).
import type { ClientApp, ClientContext, ContentBlock, InitializeResponse, NewSessionRequest, PromptResponse, SessionConfigOption, ToolCallUpdate } from '@agentclientprotocol/sdk'
import type { PermissionLevel, QuestionSpec } from '@shared/types'
import { isLimitText } from '@shared/limits'
import { acpSdk } from '../lazy'
import { uid } from '../util'
import { acpServers, authError, selectSetting, setting, values } from './acp-client'
import { AcpRuntime, acpStep, type AcpCaps, type AcpConnect, type AcpEnd, type AcpWords, type ActiveTurn } from './acp-runtime'
import { connectGrok, grokContext, initializeGrok } from './grok-acp'
import { keepApart } from './grok-cli'
import { chooseFolder, plainEdit } from './grok-files'
import type { RuntimeOptions, TurnInput } from './types'

type Fields = Record<string, unknown>
const fields = (v: unknown): Fields => (v && typeof v === 'object' && !Array.isArray(v) ? v as Fields : {})
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

const WORDS: AcpWords = {
  name: 'Grok',
  starting: 'Connecting to Grok',
  slowStart: 'Grok took too long to start. Check your connection and try again.',
  forgotten: 'Grok no longer has this conversation. Starting a fresh one.',
  noImages: 'Your message was not sent: Grok does not take the picture. Remove it and send again.',
  badImages: 'Your message was not sent: a picture could not be read, is no image, or the pictures are over 20 MB together. Change them and send again.',
  declined: 'Grok declined the request.',
  unfinished: 'Grok reached the end of its turn before finishing.',
  levelFailed: 'Grok could not apply the new access level. Stopping this turn.',
}

/** Grok's own names for its steps, in the names the rest of the app knows. */
const STEPS: Record<string, string> = {
  read_file: 'Read', search_replace: 'Edit', write_file: 'Write', list_dir: 'LS', grep: 'Grep',
  run_terminal_command: 'Shell', run_terminal_cmd: 'Shell', bash: 'Shell',
  web_search: 'WebSearch', web_fetch: 'WebFetch', todo_write: 'TodoWrite', spawn_subagent: 'Task', search_tool: 'ToolSearch', exit_plan_mode: 'ExitPlanMode',
}

/** A step's name: a tool of a connection as `mcp__server__tool`, else Grok's own name for it. */
export function grokTool(call: Pick<ToolCallUpdate, 'title' | 'name' | 'rawInput' | 'kind'>): string {
  const raw = fields(call.rawInput)
  const said = String(call.name || call.title || '')
  const inner = said === 'use_tool' && typeof raw.tool_name === 'string' ? raw.tool_name : said
  if (/^[\w-]+?__[\w-]+$/.test(inner)) return inner.startsWith('mcp__') ? inner : 'mcp__' + inner
  if (/^(?:Web|X) search:/i.test(said) || raw.variant === 'WebSearch' || raw.variant === 'XSearch') return 'WebSearch'
  return STEPS[inner] || inner || call.kind || 'Grok'
}
const KNOWN = new Set(Object.values(STEPS))

/** The command of a step, also when it is only told in the title: "Execute `npm test`". */
function commandOf(call: ToolCallUpdate): string | undefined {
  const raw = fields(call.rawInput)
  const said = raw.command ?? raw.cmd
  if (typeof said === 'string' && said) return said
  if (Array.isArray(said) && said.length) return said.join(' ')
  return /^Execute `([\s\S]+)`$/.exec(call.title || '')?.[1]
}

function failure(e: unknown): Pick<AcpEnd, 'error' | 'reason'> {
  if (authError(e)) return { reason: 'auth', error: 'Grok needs a sign-in. Open its account and sign in again.' }
  if (e instanceof acpSdk().RequestError) {
    const data = fields(e.data)
    const said = [e.message, data.message, typeof e.data === 'string' ? e.data : ''].filter((s) => typeof s === 'string').join(' ')
    if (e.code === -32003 || isLimitText(said) || /free-usage-exhausted|rate limited|out of credits/i.test(said))
      return { reason: 'limit', error: 'Grok reached the usage limit of this account. Wait for it to refill or choose another teammate.' }
    if (data.http_status === 401) return { reason: 'auth', error: 'Grok needs a sign-in. Open its account and sign in again.' }
    if (data.http_status === 403 || /requires a Grok subscription/i.test(said))
      return { reason: 'other', error: 'This xAI account has no plan that includes Grok Build. Check its plan, or sign in with another account.' }
    return { reason: 'other', error: 'Grok could not finish the request. Check the Grok account and connection, then try again.' }
  }
  // Filesystem and wire errors may carry file paths or untrusted output.
  const safe = e instanceof Error && e.constructor === Error && /^(?:Grok |That Grok |Choose a project folder for Grok|Your message was not sent: )/.test(e.message)
  return { reason: 'other', error: safe ? e.message : 'The connection to Grok stopped. Try again, or check Grok Build in the account.' }
}

const NO_PICTURE = 'A picture did not reach Grok, so this answer was made without it. Attach it again as PNG or JPEG, or give it to another teammate.'

/** Words sent into the turn, and what Grok says of the replies it runs because of them. */
interface Added {
  waiting: Set<string>
  sent: Promise<void>[]
  taken: number
  /** Something arrived: an update, or word that another reply of its own is running. */
  stirred: () => void
  /** A reply that Grok started for words that came too late for this one is over. */
  over: () => void
  /** When Grok last said anything. */
  heard: number
}

/** How long a reply that Grok started by itself may say nothing. A step under way (a build, a test run) may take six times that. */
const SILENT = 10 * 60_000
const FELL_SILENT = 'Grok began to answer the words you added and then said nothing more, so this reply was ended. If the answer is missing, send those words again.'

export class GrokRuntime extends AcpRuntime {
  readonly steersAtStep = true
  protected readonly words = WORDS
  protected override readonly showThoughts = true
  private added = new WeakMap<ActiveTurn, Added>()
  private names = new Map<string, string>()
  private toldOfPicture?: ActiveTurn
  private models: unknown
  private model = ''

  constructor(o: RuntimeOptions, connect: AcpConnect = connectGrok(o.configDir), private lateMs = 1500, private silentMs = SILENT) {
    if (o.guard) throw new Error('Grok needs an attended chat. Choose a different account for unattended work.')
    if (!o.executable) throw new Error('Open the Grok account to set up Grok Build.')
    super(o, (exe, cwd, app, temp) => {
      chooseFolder(cwd)
      keepApart(o.configDir)
      return connect(exe, cwd, app, temp)
    })
  }

  protected failure = failure

  protected async initialize(agent: ClientContext): Promise<InitializeResponse> {
    const { hello, signedIn } = await initializeGrok(agent)
    // Never ask it to sign in from here: that could open a browser nobody asked for.
    if (!signedIn) throw new (acpSdk().RequestError)(-32000, 'signed out')
    this.models = fields(hello._meta).modelState
    return hello
  }

  protected override gone(e: unknown): boolean {
    return super.gone(e) || (e instanceof acpSdk().RequestError && fields(e.data).code === 'FS_NOT_FOUND')
  }

  /** It reads pictures in a message without announcing it (its session/prompt_parser.rs). */
  protected override takes(): { audio: boolean; image: boolean } {
    return { audio: false, image: true }
  }

  /** Grok never decides alone by a setting made elsewhere on this computer: each session is told how to ask. */
  private asks(level: PermissionLevel): { auto: boolean } {
    return { auto: level === 'auto' && !this.o.jsonOnly }
  }

  protected opening(caps: AcpCaps | undefined): NewSessionRequest {
    return {
      cwd: this.o.cwd, mcpServers: acpServers(this.o, { http: !!caps?.mcpCapabilities?.http, sse: !!caps?.mcpCapabilities?.sse }),
      _meta: { yoloMode: false, autoMode: this.asks(this.o.permission).auto },
    }
  }

  protected async configure(turn: ActiveTurn, id: string, config: SessionConfigOption[]): Promise<string> {
    const agent = turn.connection.agent
    const say = { missing: 'Grok no longer offers that model. Refresh the account and choose an available model.', refused: 'Grok did not apply the chosen setting. Refresh the account and try again.' }
    if (this.o.model) config = await selectSetting(agent, id, config, 'model', this.o.model, say)
    this.model = setting(config, 'model')?.currentValue || this.o.model || ''
    if (this.o.effort) {
      const level = values(setting(config, 'reasoning_effort')).find((v) => v.value.toLowerCase() === this.o.effort!.toLowerCase())
      if (level) await selectSetting(agent, id, config, 'reasoning_effort', level.value, say)
      else this.emit({ type: 'notice', level: 'warn', text: 'This Grok model does not offer that effort. Using its default.' })
    }
    turn.setMode = () => agent.notify('_x.ai/yolo_mode_changed', { sessionId: id, yolo_mode: false, auto_mode: this.asks(this.o.permission).auto })
    // Also for a conversation that is carried on: it may have been left at another level.
    await turn.setMode()
    return this.model
  }

  protected override label(call: ToolCallUpdate): string {
    const told = this.names.get(call.toolCallId)
    const name = told || grokTool(call)
    // A command stays a command, whatever it is called: the check at full access looks for it by that name.
    return call.kind === 'execute' && !KNOWN.has(name) && !(told && name.startsWith('mcp__')) ? 'Shell' : name
  }

  protected override input(call: ToolCallUpdate): unknown {
    return this.label(call) === 'Shell' ? { ...fields(call.rawInput), command: commandOf(call) ?? (call.title || '').replace(/`/g, ' ') } : super.input(call)
  }

  protected override notice(title: string): string {
    return 'Grok: ' + title.replace(/^\s*Grok\s*:\s*/i, '')
  }

  protected override step(call: ToolCallUpdate): { name: string; input: unknown } {
    // The first message names the tool; later ones replace the title with a sentence.
    const name = this.label(call)
    this.names.set(call.toolCallId, name)
    const raw = fields(call.rawInput)
    if (call.title === 'use_tool' || (name.startsWith('mcp__') && 'tool_input' in raw)) return { name, input: raw.tool_input ?? raw }
    if (name.startsWith('mcp__')) return { name, input: call.rawInput ?? {} }
    if (name === 'WebSearch') return { name, input: { query: raw.query || /search:\s*(.+)$/i.exec(call.title || '')?.[1] || '' } }
    const file = raw.file_path || raw.path || raw.target_file || raw.target_directory || call.locations?.[0]?.path
    if (['Read', 'Edit', 'Write', 'LS'].includes(name)) return { name, input: { ...raw, ...(typeof file === 'string' ? { file_path: file } : {}) } }
    const command = name === 'Shell' && commandOf(call)
    if (command) return { name, input: { ...raw, command } }
    if (KNOWN.has(name)) return { name, input: call.rawInput ?? {} }
    return acpStep(call, name)
  }

  protected override decided(call: ToolCallUpdate): 'allow' | undefined {
    const name = this.names.get(call.toolCallId)
    // The team's own tools carry their own rules; the hub decides there who is asked. Only those given to this
    // conversation, and only a step that Grok announced by that name: a title alone can say anything.
    if (name?.startsWith('mcp__team__')) return this.o.tools.some((t) => name === 'mcp__team__' + t.name) ? 'allow' : undefined
    // Only its own two ways to edit: xAI can give it others from afar, and those may name their files where nobody looks.
    if (this.o.permission !== 'edits' || !(name === 'Edit' || name === 'Write') || (call.kind && call.kind !== 'edit')) return undefined
    return plainEdit(call, this.o.cwd, this.o.extraDirs, [...(this.o.configDir ? [this.o.configDir] : []), ...(this.o.accountDirs || [])]) ? 'allow' : undefined
  }

  // ───────── Grok's own additions to the protocol ─────────

  private extra(turn: ActiveTurn): Added {
    let a = this.added.get(turn)
    if (!a) this.added.set(turn, a = { waiting: new Set(), sent: [], taken: 0, stirred: () => {}, over: () => {}, heard: 0 })
    return a
  }

  protected override listen(app: ClientApp, stop: AbortController): ClientApp {
    const same = (p: unknown): p is Fields => this.active?.stop === stop && !stop.signal.aborted && fields(p).sessionId === this.sessionId
    const any = (p: unknown): unknown => p
    const told = ({ params }: { params: unknown }): void => {
      const u = fields(fields(params).update)
      if (!same(params) || !this.active) return
      this.extra(this.active).heard = Date.now()
      // Grok goes on without a picture that it or xAI's server does not take, and says so only here. Its own words may name files.
      if (u.sessionUpdate === 'image_dropped' && this.toldOfPicture !== this.active) {
        this.toldOfPicture = this.active
        this.emit({ type: 'notice', level: 'warn', text: NO_PICTURE })
      }
      if (u.sessionUpdate === 'turn_completed' && String(u.prompt_id || u.promptId || '').startsWith('interject-fallback-')) this.extra(this.active).over()
    }
    // Live it uses the first name; the second is the one it keeps on disk and plays back.
    return app
      .onNotification('_x.ai/session_notification', any, told)
      .onNotification('_x.ai/session/update', any, told)
      .onNotification('_x.ai/queue/changed', any, ({ params }) => {
        if (same(params) && this.active && String(params.runningPromptId || '').startsWith('interject-fallback-')) this.extra(this.active).stirred()
      })
      .onRequest('_x.ai/ask_user_question', any, async ({ params }) => {
        const asked = fields(params).questions
        if (!same(params) || this.o.jsonOnly || !Array.isArray(asked)) return { outcome: 'cancelled' }
        const questions = asked.map(fields).filter((q) => typeof q.question === 'string').map((q): QuestionSpec => ({
          question: q.question as string, multiSelect: (q.multiSelect ?? q.multi_select) === true,
          options: (Array.isArray(q.options) ? q.options.map(fields) : []).filter((x) => typeof x.label === 'string')
            .map((x) => ({ label: x.label as string, description: typeof x.description === 'string' ? x.description : undefined })),
        }))
        const said = questions.length ? await this.person(this.o.host.askQuestion(questions, stop.signal)) : null
        return said ? { outcome: 'accepted', answers: Object.fromEntries(Object.entries(said).map(([q, a]) => [q, [a]])) } : { outcome: 'cancelled' }
      })
      .onRequest('_x.ai/exit_plan_mode', any, async ({ params }) => {
        if (!same(params) || this.o.jsonOnly) return { outcome: 'cancelled' }
        const { decision, note } = await this.person(this.o.host.askPermission({
          toolName: 'ExitPlanMode', title: 'Carry out this plan?', input: { plan: params.planContent }, canRemember: false, signal: stop.signal,
        }))
        return decision === 'deny' ? { outcome: 'cancelled', ...(note ? { feedback: note } : {}) } : { outcome: 'approved' }
      })
  }

  protected override update(u: Parameters<AcpRuntime['update']>[0]): void {
    const mine = this.active && this.added.get(this.active)
    if (mine) {
      mine.heard = Date.now()
      mine.stirred()
    }
    // Its echo of the person's own words is not the agent speaking, and the base ignores it.
    super.update(u)
  }

  /** Grok takes the words in at its next step and cuts nothing short. */
  steer(input: TurnInput): boolean {
    const turn = this.active
    const id = this.sessionId
    if (this.disposed || this.o.jsonOnly || !turn?.accepting || !turn.prompting || turn.stop.signal.aborted || !id || input.origin.kind !== 'human' ||
      input.audio?.length || input.nativeVideoFor || input.nativeTimeline?.length || input.nativeClips?.length) return false
    const mine = this.extra(turn)
    const ref = input.ref || uid('s')
    mine.waiting.add(ref)
    mine.sent.push((async () => {
      const content: ContentBlock[] = [{ type: 'text', text: input.text }, ...await this.pictures(input.images, true)]
      const got = fields(await turn.connection.agent.request<unknown, unknown>('_x.ai/interject', { sessionId: id, text: input.text, interjectionId: ref, content }))
      if (fields(got.result ?? got).status !== 'queued' || !mine.waiting.delete(ref)) return
      mine.taken++
      this.emit({ type: 'steered', ref })
    })().catch(() => { /* it stays in `waiting` and is reported as missed */ }))
    return true
  }

  /**
   * Words that arrive as the reply ends are not lost: Grok answers them in a reply of its own, on the same conversation.
   * It shows within a moment, and this turn then lasts until that one is over.
   */
  protected override async settle(turn: ActiveTurn, answer: PromptResponse): Promise<void> {
    turn.accepting = false
    const mine = this.added.get(turn)
    const signal = turn.stop.signal
    if (!mine || answer.stopReason !== 'end_turn' || signal.aborted) return
    const within = (ms: number, what: Promise<unknown>): Promise<boolean> => new Promise((resolve) => {
      const timer = ms ? setTimeout(() => resolve(false), ms) : undefined
      const end = (yes: boolean) => () => { clearTimeout(timer); resolve(yes) }
      void what.then(end(true), end(false))
      signal.addEventListener('abort', end(false), { once: true })
      void turn.connection.closed.then(end(false))
    })
    await within(5000, Promise.all(mine.sent))
    let left = mine.taken
    while (left-- > 0 && !signal.aborted) {
      const over = new Promise<void>((resolve) => { mine.over = resolve })
      if (!await within(this.lateMs, new Promise<void>((resolve) => { mine.stirred = resolve }))) return
      let gone = false
      const end = (): void => { gone = true }
      void over.then(end)
      void turn.connection.closed.then(end, end)
      mine.heard = Date.now()
      while (!gone && !signal.aborted) {
        // A card that waits for the person is not Grok's silence.
        if (this.cards) mine.heard = Date.now()
        const left = mine.heard + this.silentMs * (this.working ? 6 : 1) - Date.now()
        if (left <= 0) {
          this.emit({ type: 'notice', level: 'warn', text: FELL_SILENT })
          return
        }
        await within(left, over)
      }
    }
  }

  protected override unread(turn: ActiveTurn | undefined): ReturnType<AcpRuntime['unread']> {
    const waiting = turn && this.added.get(turn)?.waiting
    this.names.clear()
    return waiting?.size ? { missed: [...waiting] } : {}
  }

  /** What the reply used, in Grok's own numbers. A failed one says it too. */
  protected override report(answer: PromptResponse | undefined, error: unknown): Partial<AcpEnd> {
    const meta = fields(answer?._meta)
    const data = error instanceof Error && 'data' in error ? fields(error.data) : {}
    const u = fields(meta.usage ?? data.promptUsage)
    const cached = count(u.cachedReadTokens), written = count(u.cacheCreationTokens), output = count(u.outputTokens)
    const held = count(meta.totalTokens), max = grokContext(this.models, String(meta.modelId || this.model))
    if (held && max) this.emit({ type: 'context', used: Math.min(held, max), max })
    if (!count(u.inputTokens) && !output) return {}
    const whole = u.costIsPartial !== true && u.usageIsIncomplete !== true
    return {
      tokens: output,
      usage: {
        input: Math.max(0, count(u.inputTokens) - cached - written), cacheWrite: written, cacheRead: cached, output,
        ...(count(u.reasoningTokens) ? { reasoning: count(u.reasoningTokens) } : {}),
        ...(whole && count(u.costUsdTicks) ? { usd: count(u.costUsdTicks) / 1e10 } : {}),
      },
    }
  }
}
