import path from 'node:path'
import type { Account, AgentState, Chat, HubEvent, Item, PermissionDecision, PermissionLevel, QuestionSpec, RewindPreview } from '@shared/types'
import type { TurnUsage } from '@shared/usage'
import { ANSWER_MS, CARRY_ON, LOOK_MS, QUIET_MS } from '@shared/quiet'
import { SOCIAL_DEADLINE, SOCIAL_NAMES, socialAction, type SocialReview } from '@shared/social'
import type { SocialHost } from './social'
import type { ParallelPreview } from '@shared/parallel'
import { LIVE_GAP_MS, type StepLive } from '@shared/live'
import { LoopWatch, type TaskLimits } from '@shared/runaway'
import { WorkClock } from '@shared/workclock'
import { roomToRetry } from '@shared/circles'
import { heldStep, holdWords, outlasts } from '@shared/command-times'
import { SHELL_TOOLS } from '@shared/trace'
import { StepClock, type CommandTimes } from './command-times'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { describeTool, HIDDEN_TEAM_TOOLS, isHandsTool, mediaKind, mediaPathsIn, MEDIA_EXT, toolLine } from '@shared/tools'
import { reviewProgress } from '@shared/review-progress'
import { videoToolInput, videoToolKind, videoToolOutput } from '@shared/astra'
import type { SoundApproval } from '@shared/media'
import { reviewError, reviewFailure, type PreparedReview } from './gemini-review'
import { isAsk, isCut, saidYes, type AskItem } from '@shared/asks'
import { AskJournal } from './ask-journal'
import { readJson, Saver, uid } from './util'
import { cannotRestore, RestoreGuard } from './restore'
import { readProject, type ReadProject } from './project-context'
import { JOIN_NOTE, mayJoin, type Joins } from '@shared/join'
import { ownJob, type OwnJob } from '@shared/own-work'
import type { AgentRuntime, PermissionAsk, RuntimeEvent, RuntimeHost, TurnInput } from './providers/types'

/** A turn waiting to run (or running). */
export interface Pending {
  /** The person's messages it is there for, or an id of its own when it is nobody's (Hub.causeOf). Set when it starts; a copy made for someone else keeps it. */
  cause?: string[]
  /** Steps that ended past the task's limit while the agent could not be told, or inside a helper's step. In memory only. */
  pastSteps?: number
  /** One approved pass before this chat receives the message. Never persisted, steered or retried. */
  mediaReview?: PreparedReview
  /** In-memory result for a same-account retry. Contains no credential or callable approval. */
  mediaReport?: { accountId: string; note: string }
  mediaExpired?: boolean
  /** In-memory consent, tied to one message and its intended account. */
  nativeVideoFor?: string
  nativeTimeline?: string[]
  nativeClips?: import('@shared/review-progress').NativeClip[]
  nativeVideoNote?: string
  /** Sound files the person approved for this account to hear with this message (src/shared/media.ts). Only on a user turn. */
  audio?: SoundApproval
  soundExpired?: boolean
  /** This request rules out online video, even if the chat allows it. */
  offline?: boolean
  /** Aborted when the person asks for offline work during this turn: reads of approved media stop at once. Never saved. */
  media?: AbortController
  /**
   * 'ask' is a teammate's question: someone is waiting on the answer. 'auto' is something the
   * app sends by itself on the user's standing instruction: the next round of a goal, a loop's run.
   */
  kind: 'user' | 'task' | 'team' | 'ask' | 'auto'
  /** For an 'auto' turn that belongs to a loop, or to the repair of something that failed: which one. */
  auto?: { of: 'goal' | 'loop' | 'repair' | 'points'; ref: string }
  /** One self-contained user request. Never inherited by later turns. */
  jsonOnly?: boolean
  /** Narrower lead briefing only. Permissions and available tools do not change. */
  coding?: boolean
  /** The app chose to run this light: the reply says so, and offers to think longer. */
  eased?: 'talk' | 'question' | 'followup'
  /** Scoped to a direct user request for project work, never saved to chat history. */
  project?: { root: string; read: ReadProject }
  /** Looks up the likely places for this work in the project (src/main/code). In time or not at all, and never saved. */
  places?: () => Promise<{ text: string; files: string[] } | null>
  /** What the model reads. */
  text: string
  images?: string[]
  origin: TurnInput['origin']
  /** Transcript rows shown as "queued" until this starts. */
  itemIds: string[]
  taskId?: string
  /** The protected assignment that the provider actually accepted. */
  handoffAttempt?: number
  /** Only a plain Gemini message is eligible to join a running prompt on Send now. */
  liveText?: boolean
  /** The model and effort this turn should run at, when someone chose them for it. */
  run?: RunSpec
  /** A simple follow-up: lighter effort for this reply alone, on the program already running (src/shared/simple.ts). */
  liveEffort?: string
  /** Told how the turn ended, or that it never ran. */
  onDone?(ev: TurnEnd): void
  /** The study (src/main/live-study.ts) this turn is part of, when the message asked for one. */
  study?: string
  /** Rows this turn picks up again after a restart, besides the person's own in `itemIds`. */
  about?: string[]
  /** Run again once already, after the agent's process died under it. */
  retried?: boolean
  /**
   * What the turn is made of, when it bundles several things: notes and reports that were waiting,
   * and the user's own messages. A message the user takes back is removed on its own.
   */
  parts?: TurnPart[]
  /** Run again once already on a lesser model, after the strongest one hit its limit. */
  stepped?: boolean
  /** Started once more in a new conversation, because its program had lost the old one. */
  anew?: boolean
  /** The model the hub is about to give this another go on. */
  stepTo?: string
  /**
   * A report or a note that may be read inside the turn under way instead of after it (src/shared/join.ts). `work`: the
   * task it belongs to, or none: a report joins only a turn on that same work. Absent work with `note`: it joins any.
   */
  joins?: Joins
  /** The program began this turn by itself (RuntimeEvent 'woke'): there is nothing to send. */
  own?: boolean
  /** Stopped or taken back after it was given: whatever the turn has not read when it ends waits for the next one. */
  held?: boolean
  /** It was given to the turn under way under this name and is not yet known to be read. It stays in the line until it is. */
  joined?: string
}

/** One piece of a turn that bundles several. `user` marks the user's own message. */
export interface TurnPart {
  text: string
  itemIds: string[]
  user?: boolean
  images?: string[]
}

export interface RunSpec {
  /** Explicitly one reply. Cannot be folded into a heavier turn already in progress. */
  quick?: boolean
  /** Self-contained conversation. No project actions, team tools or connectors. */
  briefReply?: boolean
  model?: string | null
  effort?: string | null
  /** Explicit account-bound video review, with its own reasoning budget. */
  review?: boolean
  /** Why the app chose this model, when it did. Shown to the person; not part of what the agent runs on. */
  why?: string
}

const specKey = (r?: RunSpec): string => (r?.review ? 'review|' : '') + `${r?.model || ''}|${r?.effort || ''}`

/**
 * After the person stops a reply (or the app halts it), how long the agent's program gets to say it
 * stopped before the turn is settled as stopped without it. Only an explicit stop starts this clock:
 * a long silence in a turn nobody stopped is never cut short.
 */
export const STOP_GRACE_MS = 150

/** A listen_audio call as it is kept and shown: the file's name and the window, never a folder. */
function listenInput(name: string, input: unknown): unknown {
  if (!/(?:^|__)listen_audio$/.test(name) || !input || typeof input !== 'object') return input
  const i = input as Record<string, unknown>
  return { file: typeof i.file === 'string' ? path.basename(i.file) : undefined, from: i.from, to: i.to }
}

/** Asks another agent and waits for the answer. */
const ASK_TOOL = 'mcp__team__ask'

/** What a program says only while a turn is under way. Outside one it is late, and is not shown. */
const LIVE_EVENTS = new Set<RuntimeEvent['type']>(['progress', 'status', 'steered', 'text-start', 'text-delta', 'text-end', 'thinking-start', 'thinking-delta', 'thinking-end', 'tool-start', 'tool-input', 'tool-end', 'tool-heartbeat', 'image'])

export type TurnEnd = Extract<RuntimeEvent, { type: 'turn-end' }>

export interface SessionHost {
  dataDir: string
  /** How long commands take in each project (src/main/command-times.ts); null when the person has that off. */
  commandTimes?(): CommandTimes | null
  deferForRestore?(cwd: string, resume: () => void): boolean
  /** Answers once the drives this agent writes to have room (src/main/storage/). `say` gets the sentence while it waits. */
  untilRoom?(session: AgentSession, signal: AbortSignal, say: (words: string) => void): Promise<string | undefined>
  /** Puts a packed conversation back before its agent goes on (src/main/storage/records.ts). Nothing when it is not packed; else a sentence when it could not be. */
  unpack?(session: AgentSession): Promise<string | undefined> | undefined
  emit(ev: HubEvent): void
  buildRuntime(session: AgentSession, run?: RunSpec): AgentRuntime
  onTurnStart(session: AgentSession, pending: Pending): false | void
  onTurnEnd(session: AgentSession, pending: Pending, ev: TurnEnd): void
  /** Everything the agent's program reports, before it is shown. Between turns that is only what its helpers still do. */
  onStep?(session: AgentSession, ev: RuntimeEvent): void
  /** The agent's own shell is about to run a command. Words: it is turned away with them (src/main/engine). */
  engine?: { shell(session: AgentSession, call: { command: string; background: boolean; timeoutMs?: number }): string | undefined }
  /** Asked before a step that could leave, reach far or not be put back (src/main/safe/guard.ts). */
  before?(session: AgentSession, call: import('./providers/types').BeforeCall): Promise<import('./providers/types').BeforeAnswer>
  /** What the app adds to the answer of an edit or a command (src/main/after-step.ts). */
  after?(session: AgentSession, calls: import('./after-step').AfterCall[], turn: object, signal?: AbortSignal): Promise<string>
  /** A value without the keys of the app's safe that are in it. Undefined: there is none. */
  clean?(value: unknown): unknown
  /** Whether helpers this agent left at work are still waited for: its program is not let go meanwhile. */
  waits?(session: AgentSession): boolean
  /** What the agent's program said it takes (pictures, sound). */
  onCapabilities?(session: AgentSession, caps: { audio?: boolean; image?: boolean }): void
  reviewCheckpoints?(): boolean
  /** What the chat's own review checkpoints hold now for clips about to be reviewed: read again when the turn starts. */
  clipRecords?(session: AgentSession, clips: import('@shared/review-progress').NativeClip[]): import('@shared/review-progress').NativeClip[]
  allowsSound?(session: AgentSession, grant: SoundApproval): boolean
  /** A stopped turn's program was let go: whatever address it was given for the team's tools stops answering. */
  letGo?(session: AgentSession): void
  onSessionId(session: AgentSession, id: string): void
  onUsage(accountId: string, usage: Extract<RuntimeEvent, { type: 'usage' }>['usage']): void
  /** A one-click way out of a failed turn, when there is one. */
  remedyFor(session: AgentSession, pending: Pending, ev: TurnEnd): Extract<Item, { kind: 'notice' }>['action']
  /**
   * What to say instead of an error when the app is about to give the same work another go.
   * An empty string: the app is moving the work on and says so elsewhere, so no row here.
   */
  retryNote(session: AgentSession, pending: Pending, ev: TurnEnd): string | null
  onAttention(session: AgentSession, what: string): void
  /** The app answers this agent's next request itself, at once. */
  answersItself?(session: AgentSession): boolean
  /** A request is about to be shown: what a restart needs to find this chat and agent again goes to disk first. */
  beforeAsk?(session: AgentSession): void
  /** An unattended run's request that can still be answered after a restart (src/main/guard.ts): nobody waits on it. */
  askStands?(requestId: string): boolean
  /** The access that holds in a chat now. Absent: the chat's own. */
  levelOf?(chat: Chat): PermissionLevel
  registerAsk(requestId: string, ask: OpenAsk): void
  dropAsk(requestId: string): void
  /** Reports and notes that were waiting when the agent was stopped: kept unread for its next turn, not lost. */
  keepUnread(session: AgentSession, pending: Pending): void
  /** The program woke the agent by itself: the turn that is now under way (own-work.ts), or null when it is not to go on. `taskId`: the task that was for. */
  ownTurn?(session: AgentSession, taskId?: string): Pending | null
  /** What a turn is there for (Pending.cause). */
  causeOf?(session: AgentSession, pending: Pending): string[]
  /** True for an unattended run the user stopped (src/main/guard.ts): it is handed nothing but the user's own words. */
  halted?(session: AgentSession): boolean
  /**
   * This turn's usage with its cost worked out from the provider's running total, recorded on the
   * turn row and added to the task and chat totals. Absent in hosts that keep no account of cost.
   */
  meter?(session: AgentSession, ev: TurnEnd): TurnUsage | undefined
  /** The agent's conversation was summarised to make room (src/main/saver). */
  onSummarised?(session: AgentSession, ev: Extract<RuntimeEvent, { type: 'summarised' }>): void
  /** What to add to a turn about what changed since its conversation was last told, or nothing. */
  turnContext?(session: AgentSession): string | undefined
  /** What a program started ahead of time was built from outside the chat: the files it read as it started, the sign-in, settings. */
  warmStamp?(session: AgentSession): string
  /** A program started ahead of time has its first message, and with it the briefing it was built with. */
  briefed?(session: AgentSession): void
  /**
   * A string when this turn should start a fresh conversation (the old one is let go): the handover
   * to put ahead of the turn's own words, possibly empty. Null or undefined: carry on as before.
   */
  freshStart?(session: AgentSession, next: Pending): string | null | undefined
  /** Opens the outside services the coming message names. True when the program has to start again for it. */
  openNamed?(session: AgentSession, next: Pending): boolean
  /** The limits a task is held to (src/shared/runaway.ts). */
  taskLimits?(): TaskLimits
  /** Whether the task this turn belongs to has gone past its limits on steps, time or cost: the reason, or null. */
  overLimit?(session: AgentSession, pending: Pending, inner?: boolean): string | null
  /** The app is stopping this turn because it stopped getting anywhere (a loop, or a task past its limits). */
  onHalt?(session: AgentSession, pending: Pending, why: string, limit: boolean): void
  /** Between two steps, with no limit reached: the moment to tell the agent that one is close. */
  nearLimit?(session: AgentSession, pending: Pending): void
  /** A step of its own ended: notices when the agent goes in circles and tells it (src/shared/circles.ts). How many more repeats it gets before the app stops it. */
  circles?(session: AgentSession, pending: Pending, step: Item): number
  /** A reply ended and is about to be written down: what it speaks of goes to disk first. */
  beforeReplySaved?(session: AgentSession): void
  /** A step of its own ended, and no other of them is under way. */
  stepsEnded?(session: AgentSession): void
  /**
   * At Full access: the decision made at once for a permission card, so nothing waits for the
   * person (src/main/fullaccess.ts). Null when this one still goes to them (a level below Full, or
   * an Operator step of a kind they asked to be asked about).
   */
  decideForYou?(session: AgentSession, ask: PermissionAsk): Promise<{ decision: PermissionDecision; note?: string; auto: true }> | null
}

/** A question to the person that is still on screen. `expire` settles it as dismissed. */
export type OpenAsk = { session: AgentSession; itemId: string; expire(): void } & (
  | { kind: 'permission'; resolve(r: { decision: PermissionDecision; note?: string; auto?: boolean; left?: boolean }): void }
  | { kind: 'social'; resolve(approve: boolean): void }
  | { kind: 'parallel'; resolve(count: number): void }
  | { kind: 'question'; resolve(r: Record<string, string> | null): void }
)

/**
 * How long an agent's own program (Claude Code or Codex, with the connector servers it started)
 * stays open after its last turn. Closed after that and opened again on the next turn, which
 * resumes the same conversation. A Claude Code process holds 250 to 380 MB here (census of the
 * installed app, 2026-11-20) and takes about 3 s to start (claude --version, 2.6 to 3.5 s), so a
 * team that waits holds memory only for those at work. Checks set it shorter.
 */
export const IDLE = { closeMs: 4 * 60 * 1000, /** A program started while the person typed, and never sent to. */ prepareMs: 2 * 60 * 1000 }
/** How often a transcript that is changing is written while its agent works (each write is the whole file); a reply's end is written at once. */
export const SAVE_GAP_MS = 10_000
/** Kinds of row saved at once, when they are added and when they change (an approval answered, a question settled). */
export const SAVE_NOW_KINDS: ReadonlySet<string> = new Set(['user', 'permission', 'question', 'signin', 'auto', 'notice'])
/**
 * Rows that arrive in dozens in a big team (reports, handoffs, agents started, notes, questions to a
 * teammate) are saved within SAVE_SOON_MS instead: each is also kept elsewhere that is saved sooner
 * (the task list, the chat's agents, the goal), so a crash in that second loses a row, not the work.
 */
export const SAVE_SOON_KINDS: ReadonlySet<string> = new Set(['peer', 'ask', 'delegate', 'spawn', 'outgoing'])
export const SAVE_SOON_MS = 2500
const MAX_INPUT_JSON = 12000

const cut = (v: unknown, most: number): unknown => (typeof v === 'string' && v.length > most ? `${v.slice(0, most)}\n… ${v.length - most} more characters` : v)

function trimInput(input: unknown): unknown {
  if (input === undefined) return undefined
  try {
    const s = JSON.stringify(input)
    if (s.length <= MAX_INPUT_JSON) return input
    // Keep the shape readable but drop the bulk (file contents, long patches).
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = k === 'changes' && Array.isArray(v) ? v.slice(0, 60).map((c) => (c && typeof c === 'object' ? Object.fromEntries(Object.entries(c).map(([n, x]) => [n, cut(x, 600)])) : c)) : cut(v, 2000)
    }
    return out
  } catch {
    return undefined
  }
}

export class AgentSession implements RuntimeHost {
  items: Item[] = []
  state: AgentState
  private queue: Pending[] = []
  private current: Pending | null = null
  /** Local transcript IDs only. A lost response does not tell us whether the action happened. */
  private followUps = new Map<string, boolean>()
  /**
   * Messages of the user's that were waiting their turn when the work was stopped, by row id. Nothing
   * sends them by itself; the person can send one now (resend) or take it back. Lost on restart, when
   * the row can still be edited and sent again.
   */
  private parked = new Map<string, Pending>()
  /** The turn the person (or the app) asked to stop, until it has ended. */
  private stopping: Pending | null = null
  get stoppingTurn(): boolean { return !!this.stopping }
  private stoppingDone?: () => void
  /**
   * Set when a turn was stopped (by the person or the app) and ended; cleared when the next turn starts.
   * Until then the stopped program gets no tool run, no question put to the person and no say in what
   * the window shows (src/shared/runaway.ts is for loops; this is for Stop).
   */
  private afterStop = false
  /** Aborted when the turn under way is stopped: what its tools are waiting on lets go at once. */
  private turnAbort = new AbortController()
  private preparing: Pending | null = null
  /** Files this conversation was already given as likely places. */
  private toldPlaces = new Set<string>()
  /** The line about command times this conversation was last given. */
  private toldTimes = ''
  /** Commands already warned about in this turn: sent again, they run. */
  private heldOnce = new Set<string>()
  private clock = new StepClock(() => this.commandTimes)
  private priorProject?: { root: string; hint: string }
  /** This turn's tool calls, watched for a loop (src/shared/runaway.ts). */
  private loops = new LoopWatch()
  /** Why the app is stopping the turn under way, once it decided to. */
  private haltWhy: string | null = null
  private runtime: AgentRuntime | null = null
  private recordReview = false
  private file: string
  private saver: Saver
  /** Rows by id. Transcripts run to thousands of rows and every streamed word looks one up. */
  private byId = new Map<string, Item>()
  /**
   * Set when the app last closed in the middle of this agent's work: whether it had started,
   * and what had been said to it that it never answered.
   */
  unfinished: { worked: boolean; inputs: Item[]; asks: AskItem[] } | null = null
  /** Open requests to the person, on disk before they are on screen. */
  private askLog: AskJournal
  /** The app is closing: a request that ends now was not answered or stopped by anyone. */
  private appClosing = false
  private deltas = new Map<string, string>()
  private deltaTimer: NodeJS.Timeout | null = null
  /** What running steps are writing or printing, waiting for the next moment the window may hear of it (src/shared/live.ts). */
  private stepLive = new Map<string, StepLive>()
  private stepLiveShown = new Set<string>()
  private stepLiveTimer: NodeJS.Timeout | null = null
  private started = new Map<string, number>()
  private hidden = new Map<string, string>()
  private idleTimer: NodeJS.Timeout | null = null
  private readonly restoreGuard = new RestoreGuard()
  private restoring = false
  /** `quiet`: the app answers it itself in a moment ("You decide"), so nobody is told that it waits. */
  private openAsks = new Map<string, { itemId: string; activity: string; quiet?: boolean }>()
  /** How long it really works, for the time limit of its task. */
  private readonly worked = new WorkClock()
  private underAsk?: Pick<AgentState, 'phase' | 'activity'>
  private liveTools = new Map<string, { activity: string; heartbeat?: number; plan?: boolean }>()
  /** A silent program (src/shared/quiet.ts): when it was last heard, and what was already done about it. */
  private heardAt = Date.now()
  private quietTimer?: NodeJS.Timeout
  private askingAlive = false
  private saidQuiet?: Pending
  private restartedFor?: Pending
  private signalTimer?: NodeJS.Timeout
  /** Media already put on show, by path and when it was written, so a file is shown once per version. */
  private shown = new Set<string>()
  /** What those files hold, so one picture saved in two places (the generator's folder and the project) is shown once. */
  private shownContent = new Set<string>()

  /** True the first time a media file's content is seen in this session; false for a second copy of the same thing. */
  private fresh(p: string): boolean {
    try {
      const st = fs.statSync(p)
      const fd = fs.openSync(p, 'r')
      const head = Buffer.alloc(Math.min(st.size, 65536))
      fs.readSync(fd, head, 0, head.length, 0)
      fs.closeSync(fd)
      const key = `${st.size}:${createHash('sha1').update(head).digest('hex')}`
      if (this.shownContent.has(key)) return false
      this.shownContent.add(key)
      return true
    } catch {
      // Not readable just now: show it rather than lose it.
      return true
    }
  }
  /** The process no longer matches the team (new role, model or lead): replace it before the next turn. */
  private stale = false
  /** The model and effort the running process was started with. */
  private spec = specKey()
  /** The permission level the running process was started with, or null when none is running. */
  private builtAt: PermissionLevel | null = null
  /** The turn a program is being started for ahead of time (prepare), so the same getters read it. */
  private drafting: Pending | null = null
  /** Set while the process was started ahead of time and has had no turn: what it was started from. */
  private warm: string | null = null
  /** What the window showed before a light follow-up changed it. */
  private beforeLight: Pick<AgentState, 'requestedEffort' | 'modelWhy'> | null = null
  /** Ended for good (its account or chat is gone): nothing more starts here. */
  private ended = false
  /** Reports and notes from before the app closed that no reply had read, for the hub to put in front of the next one. */
  readonly unread: Extract<Item, { kind: 'peer' }>[] = []
  /** When the agent last finished a reply (or was set up), for sending idle agents home. */
  idleSince = Date.now()

  constructor(
    private host: SessionHost,
    readonly chat: Chat,
    readonly account: Account,
  ) {
    this.file = path.join(host.dataDir, 'chats', chat.id, `${account.id}.json`)
    this.items = readJson<Item[]>(this.file, [])
    this.askLog = new AskJournal(host.dataDir, chat.id, account.id)
    const kept = this.askLog.left()
    for (const ask of kept) {
      // What the transcript did not get to: the request itself, or the answer given to it. A row the
      // transcript already holds settled is the later word.
      const at = this.items.findIndex((i) => i.id === ask.id)
      if (at < 0) this.items.push(ask)
      else if (isAsk(this.items[at]) && (this.items[at] as AskItem).status === 'pending') this.items[at] = ask
    }
    const wasOpen = new Set<string>()
    const lost = new Set<string>()
    const waited = new Set<string>()
    // Anything that was mid-flight when the app last closed is over now.
    for (const it of this.items) {
      if ('streaming' in it && it.streaming) it.streaming = false
      if (it.kind === 'user' && it.delivery === 'pending') it.delivery = 'unconfirmed'
      // Queued input may be above the previous reply's closing row. Keep
      // that fact across another restart, even though the live queue is gone.
      if (it.kind === 'user' && it.queued && !it.withdrawn) it.awaitingReply = true
      if (it.kind === 'peer' && it.queued && (it.tag === 'result' || it.tag === 'message') && !it.passed) waited.add(it.id)
      if ('queued' in it && it.queued) it.queued = false
      // Native video calls saved before their names were read right kept the clip's reference, cursor and folder: shown no more.
      if (it.kind === 'tool') {
        const video = videoToolKind(it.name)
        if (video) {
          it.input = videoToolInput(video, it.input)
          it.output = videoToolOutput(video, it.output, it.status === 'error')
        } else if (it.output?.startsWith('{"content":[') && /"type":"(?:audio|image)","data":/.test(it.output)) {
          // Older clients displayed the first part of the serialized, shortened MCP result.
          it.output = 'Tool record shortened. Media count unavailable.'
        }
      }
      if (it.kind === 'tool' && it.status === 'running') {
        it.status = 'error'
        lost.add(it.id)
        it.output = [it.output, 'Ensemble closed before the result arrived. The outcome is unknown. Check before retrying.'].filter(Boolean).join('\n')
      }
      if (isAsk(it) && it.status === 'pending' && !(it.kind === 'permission' && it.unattended && host.askStands?.(it.requestId))) {
        it.status = 'expired'
        wasOpen.add(it.id)
      }
      // A crash between approval and receipt leaves no trustworthy delivery
      // result. A restored chat cannot be waiting on the old transport.
      if (it.kind === 'permission' && it.status === 'allowed' && it.social && !it.social.result)
        it.social = { ...it.social, result: it.social.demo ? 'simulation' : 'unknown' }
      if (it.kind === 'ask' && it.status === 'waiting') {
        it.status = 'failed'
        it.answer = 'The app closed before the answer came.'
      }
      if (it.kind === 'screen' && it.status === 'running') it.status = 'error'
      this.byId.set(it.id, it)
    }
    // Every reply ends with a closing row. Anything after the last one was cut short.
    let last = -1
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].kind === 'turn') {
        last = i
        break
      }
    }
    const tail = this.items.slice(last + 1)
    // Requests the app closed on. One that was open was never answered; a yes with nothing after it is
    // one nobody saw the result of. The guard's own requests outlive the turn and are not part of it.
    tail.forEach((it, n) => {
      if (!isAsk(it) || it.cut || (it.kind === 'permission' && it.unattended)) return
      if (wasOpen.has(it.id)) it.cut = { when: 'waiting' }
      else if (saidYes(it) && !(it.kind === 'permission' && it.social) &&
        !tail.slice(n + 1).some((x) => x.kind === 'assistant' || x.kind === 'thinking' || x.kind === 'tool' || isAsk(x)) &&
        // The step it was for may stand above it, already finished.
        !(it.kind === 'permission' && tail.slice(0, n).some((x) => x.kind === 'tool' && x.name === it.toolName && !lost.has(x.id) && JSON.stringify(x.input) === JSON.stringify(it.input)))) it.cut = { when: 'answered' }
    })
    const asks = tail.filter(isCut)
    for (const it of this.items) if (it.kind === 'peer' && waited.has(it.id)) {
      it.queued = true
      this.unread.push(it)
    }
    const worked = asks.length > 0 || tail.some((i) => i.kind === 'assistant' || i.kind === 'thinking' || i.kind === 'tool' || i.kind === 'screen' || i.kind === 'delegate' || i.kind === 'ask' || i.kind === 'outgoing')
    // What went on to the next lead unread is theirs: given to this one as well, the same report would be worked on twice.
    const inputs = this.items.filter((i, index) => i.kind === 'user'
      ? !i.withdrawn && !i.delivery && !i.passed && (index > last || i.awaitingReply)
      : i.kind === 'peer' && !i.passed && (index > last || i.awaitingReply))
    if (worked || inputs.length) this.unfinished = { worked, inputs, asks }
    this.state = { chatId: chat.id, accountId: account.id, phase: 'idle', queued: 0 }
    this.saver = new Saver(this.file, () => [...this.items, ...this.checkpoint()], SAVE_GAP_MS, { list: () => this.items, more: () => this.checkpoint() })
    // Their own files go once the transcript holds them as they stand now.
    for (const ask of kept) this.afterSaved(ask.id, () => this.askLog.drop(ask.requestId))
  }

  /** A recovery row for this save only. The next save replaces it. The
   * live transcript gets the normal final receipt from the adapter exactly once. */
  private checkpoint(): Item[] {
    if (!this.recordReview || !this.current || !this.state.reviewActivity || !this.state.runId) return []
    // A broken adapter must never block saving unrelated messages.
    let review: ReturnType<typeof reviewProgress>
    try { review = reviewProgress(this.runtime?.reviewCheckpoint?.()) } catch { return [] }
    if (!review) return []
    return [{ id: 'nr_' + this.state.runId, kind: 'notice', level: 'warn', ts: Date.now(),
      text: 'Last checkpoint before the review closed. Later pages may be missing. Select the files again to resume.',
      review: { ...review, ended: 'closed' } }]
  }

  /**
   * Streamed text and tool rows are saved at most every SAVE_GAP_MS. Rows that record a decision or
   * something somebody is waiting on are saved at once (SAVE_NOW_KINDS): the person's own words,
   * a teammate's task, report, question or note, a request for permission and its answer, a question
   * to the person and its answer, a goal or loop row, an agent started. What a crash can lose is
   * then streamed text and tool rows only.
   */
  private persist(kind?: string, quiet = false): void {
    if (kind && !quiet && SAVE_NOW_KINDS.has(kind)) this.saver.now()
    else if (kind && !quiet && SAVE_SOON_KINDS.has(kind)) this.saver.soon(SAVE_SOON_MS)
    else this.saver.touch()
  }

  /** Draws a line under work that was cut short, once it has been dealt with. */
  closeTail(): void {
    if (!this.unfinished) return
    for (const i of this.unfinished.inputs) if (i.kind === 'user' || i.kind === 'peer') {
      this.changing(i)
      delete i.awaitingReply
    }
    for (const i of this.unfinished.asks) this.patch(i.id, { cut: { ...i.cut, done: true } })
    this.unfinished = null
    this.add({ id: uid('e'), kind: 'turn', ts: Date.now(), status: 'interrupted', durationMs: 0 })
  }

  /** Puts everything on disk right now. `whole`: in the one file every version reads, for the moment before the app closes. */
  flush(whole = false): void {
    this.flushDeltas()
    this.saver.flushSync(whole)
  }

  /** Call before a row changes other than through patch(), so the next save has it. */
  private changing(row: Item): void {
    this.saver.log?.before(row)
  }

  /** Clear a durable delivery only once this particular row was actually saved. */
  afterSaved(id: string, acknowledge: () => void): void {
    if (!this.items.some(item => item.id === id)) return
    this.saver.afterSave(() => {
      if (this.items.some(item => item.id === id)) acknowledge()
    })
  }

  get key(): string {
    return `${this.chat.id}:${this.account.id}`
  }

  get busy(): boolean {
    return this.current !== null || this.restoring
  }

  // Read the actual queued user item, never infer authority from text inside a report.
  get coding(): boolean {
    const turn = this.current ?? this.drafting
    // A turn of the app's own (a check to run again, a teammate's result) goes on with the briefing the conversation
    // has: another one would start the program anew and send all of it once more.
    return turn?.kind === 'user' ? !!turn.coding : !!turn && this.hasCodingRuntime
  }

  get hasCodingRuntime(): boolean {
    return this.spec.endsWith('|coding')
  }

  get jsonOnly(): boolean {
    const turn = this.current ?? this.drafting
    return turn?.kind === 'user' && turn.jsonOnly === true
  }

  get briefReply(): boolean {
    const turn = this.current ?? this.drafting
    return turn?.kind === 'user' && (turn.run?.briefReply === true || turn.itemIds.some(id => {
      const row = this.byId.get(id)
      return row?.kind === 'user' && row.scope?.kind === 'answer'
    }))
  }

  get direct(): boolean {
    return !!this.current?.itemIds.some((id) => {
      const item = this.byId.get(id)
      return item?.kind === 'user' && item.direct
    })
  }

  /** What the reply under way is there for. */
  get cause(): string[] | undefined {
    return this.current?.cause
  }

  get currentTaskId(): string | undefined {
    return this.current?.taskId
  }

  /** Time worked in this turn since the last call. Whoever asks counts it to the task. */
  takeWorked(): number {
    return this.worked.take(Date.now())
  }

  get canPlanParallel(): boolean {
    return this.current?.kind === 'user' && !this.refusesWork && !this.jsonOnly && !this.briefReply && !this.direct
  }

  // ----- transcript -----

  add(item: Item): void {
    if (item.kind === 'user' && this.followUps.get(item.id) === false) item.delivery = 'pending'
    if (this.byId.has(item.id)) this.saver.log?.lose()
    this.saver.log?.added(item)
    this.items.push(item)
    this.byId.set(item.id, item)
    this.host.emit({ type: 'item', chatId: this.chat.id, accountId: this.account.id, item })
    this.persist(item.kind)
  }

  patch(id: string, patch: Record<string, unknown>): void {
    const it = this.byId.get(id)
    if (!it) return
    this.changing(it)
    Object.assign(it, patch)
    this.host.emit({ type: 'item-patch', chatId: this.chat.id, accountId: this.account.id, id, patch })
    // 'queued' flips when a queued message starts: not worth a whole-file write of its own.
    this.persist(it.kind, Object.keys(patch).every((k) => k === 'queued'))
  }

  private delta(id: string, text: string): void {
    const it = this.byId.get(id)
    if (!it || !('text' in it)) return
    this.changing(it)
    it.text += text
    this.deltas.set(id, (this.deltas.get(id) || '') + text)
    // Twelve updates a second reads as smooth typing and leaves the window time for everything else.
    if (!this.deltaTimer) this.deltaTimer = setTimeout(() => this.flushDeltas(), 85)
    this.persist()
  }

  private flushDeltas(): void {
    if (this.deltaTimer) clearTimeout(this.deltaTimer)
    this.deltaTimer = null
    for (const [id, text] of this.deltas) {
      this.host.emit({ type: 'item-delta', chatId: this.chat.id, accountId: this.account.id, id, text })
    }
    this.deltas.clear()
  }

  /** Passes on what a running step writes or prints, the latest state only and at most every LIVE_GAP_MS. */
  private showLive(id: string, live: StepLive): void {
    this.stepLive.set(id, live)
    if (!this.stepLiveTimer) this.stepLiveTimer = setTimeout(() => this.flushLive(), LIVE_GAP_MS)
  }

  private flushLive(): void {
    if (this.stepLiveTimer) clearTimeout(this.stepLiveTimer)
    this.stepLiveTimer = null
    for (const [id, live] of this.stepLive) {
      this.stepLiveShown.add(id)
      const name = this.hidden.get(id)
      this.host.emit({ type: 'step-live', chatId: this.chat.id, accountId: this.account.id, id, live, ...(name ? { name } : {}) })
    }
    this.stepLive.clear()
  }

  /** The step has ended (or, without an id, everything has): nothing of it is live any more. */
  private endLive(id?: string): void {
    for (const x of id ? [id] : [...new Set([...this.stepLive.keys(), ...this.stepLiveShown])]) {
      this.stepLive.delete(x)
      if (this.stepLiveShown.delete(x)) this.host.emit({ type: 'step-live', chatId: this.chat.id, accountId: this.account.id, id: x, live: null })
    }
  }

  /** What the last reply was there for: helpers it started may still be at work. */
  lastCause?: string[]
  /** The study the last reply was part of, for the same reason. */
  lastStudy?: string

  private setState(patch: Partial<AgentState>): void {
    clearTimeout(this.signalTimer)
    this.signalTimer = undefined
    // A stream or a second request must never cover up an unanswered prompt.
    if (this.underAsk) Object.assign(this.state, this.underAsk)
    Object.assign(this.state, patch, { queued: this.queue.length, taskId: this.current?.taskId ?? null, cause: this.current?.cause })
    const first = [...this.openAsks.values()].find((a) => !a.quiet)
    this.underAsk = first ? { phase: this.state.phase, activity: this.state.activity } : undefined
    this.state.pendingItemId = first?.itemId
    if (first) Object.assign(this.state, { phase: 'waiting', activity: first.activity })
    this.host.emit({ type: 'agent', state: { ...this.state } })
  }

  /** Record actual provider activity as it arrives. Coalesce only the IPC, never the clock.
   * The timer publishes pending samples once. An idle stream cannot keep it ticking. */
  private signal(kind: AgentState['signalKind'], heartbeat?: number): void {
    if (!this.current || this.ended) return
    if (kind) {
      // A step that says something of itself is counted by its start and end (tool-start, tool-input, tool-end).
      if (kind !== 'tool' && kind !== 'tool-end' && kind !== 'status') this.worked.alive(Date.now())
      this.state.lastSignalAt = Date.now()
      this.state.signalKind = kind
    } else {
      this.state.toolHeartbeatAt = heartbeat
    }
    this.signalTimer ??= setTimeout(() => this.setState({}), 900)
  }

  private toolDone(id: string): void {
    this.liveTools.delete(id)
    const remaining = [...this.liveTools.values()]
    const latest = remaining.at(-1)
    const toolHeartbeatAt = Math.max(0, ...remaining.map(t => t.heartbeat || 0)) || undefined
    this.setState(latest
      ? { phase: 'tool', activity: latest.activity, toolHeartbeatAt }
      : { phase: 'thinking', activity: 'Thinking', toolHeartbeatAt: undefined })
    this.joinWaiting()
  }

  // ----- turns -----

  enqueue(p: Pending, front = false): void {
    // A run nobody is watching that the user stopped takes nothing more until they speak to it again.
    if (p.kind !== 'user' && this.host.halted?.(this)) {
      if (p.kind === 'team') this.host.keepUnread(this, p)
      else {
        for (const id of p.itemIds) this.patch(id, { queued: false })
        p.onDone?.({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
      }
      return
    }
    if (front) this.queue.unshift(p)
    else this.queue.push(p)
    this.joinWaiting()
    this.setState({})
    this.pump()
  }

  /**
   * Takes a message of the user's out of the queue before it starts. Returns what was taken, so
   * whatever came along with it can be put back; null when it already started or is not there.
   */
  dequeueItem(itemId: string): { back?: TurnPart[] } | null {
    const parked = this.parked.get(itemId)
    if (parked) {
      for (const id of parked.itemIds) this.parked.delete(id)
      this.patch(itemId, { unsent: false, withdrawn: true })
      return { back: parked.parts?.filter((x) => !x.user && !x.itemIds.includes(itemId)) }
    }
    const i = this.queue.findIndex((q) => (q.kind === 'user' || q.kind === 'team') && q.itemIds.includes(itemId))
    if (i < 0) return null
    const p = this.queue[i]
    const parts: TurnPart[] = p.parts?.length ? p.parts : [{ text: p.text, itemIds: p.itemIds, user: p.kind === 'user', images: p.images }]
    const mine = parts.find((x) => x.itemIds.includes(itemId))
    // Only the user's own words can be taken back, not a teammate's note that rides with them.
    if (!mine?.user) return null
    const rest = parts.filter((x) => x !== mine)
    this.queue.splice(i, 1)
    this.patch(itemId, { queued: false, withdrawn: true })
    let back: TurnPart[] | undefined
    if (rest.some((x) => x.user)) {
      // Other messages of the user's are in the same turn: it keeps its place without this one.
      this.queue.splice(i, 0, { ...p, parts: rest, text: rest.map((x) => x.text).join('\n\n'), itemIds: rest.flatMap((x) => x.itemIds), images: rest.flatMap((x) => x.images || []) })
    } else if (rest.length) back = rest
    this.setState({})
    return { back }
  }

  /**
   * Gives the turn under way what is lined up for it to read, between two steps (or while one runs, where that cuts nothing
   * short). Each stays in the line, shown as waiting, until the program says it was read or the turn ends well: a turn that
   * is stopped, fails or dies before that leaves it exactly where it was, for the next one.
   */
  private joinWaiting(): void {
    const cur = this.current
    if (!cur || this.haltWhy || !this.canSteer || !this.takesNotes || this.jsonOnly || this.direct) return
    const atStep = this.runtime!.steersAtStep === true
    if (!atStep && (this.stepRunning || this.state.phase === 'responding')) return
    const all = this.queue.filter((p) => p.kind === 'team' && p.joins && !p.joined && mayJoin(p.joins, cur))
    // Each addition restarts a program that cannot take words while it runs: what is there goes in as one.
    for (const group of atStep ? all.map((p) => [p]) : all.length ? [all] : []) {
      const ref = uid('j')
      const text = `${JOIN_NOTE}\n\n${group.map((p) => p.text).join('\n\n')}`
      if (!this.runtime!.steer!({ text, ref, origin: { kind: 'peer', name: 'Ensemble' } })) return
      for (const p of group) p.joined = ref
    }
  }

  /** This row was given to the turn under way, which reads it at its next step (or has read it by now). */
  joining(itemId: string): boolean {
    return this.queue.some((p) => p.joined && p.itemIds.includes(itemId)) || !!this.current?.itemIds.includes(itemId)
  }

  /** What was given to the turn under way has been read (`ref`, or all of it): it is part of that turn from here on. */
  private readIn(ref?: string): void {
    const cur = this.current
    const took = this.queue.filter((p) => p.joined && (!ref || p.joined === ref))
    if (!cur || !took.length) return
    this.queue = this.queue.filter((p) => !took.includes(p))
    for (const p of took) {
      // A report is work of its own: the turn is now there for what it was handed out for as well. A note only comes along.
      if (!p.joins?.note) cur.cause = [...new Set([...(cur.cause || []), ...(p.joins?.cause || [])])]
      // Another go at this turn carries the words with it, as it does the person's.
      cur.parts ??= [{ text: cur.text, itemIds: [...cur.itemIds], user: cur.kind === 'user', images: cur.images }]
      cur.parts.push(...(p.parts || [{ text: p.text, itemIds: p.itemIds }]))
      cur.text += `\n\n${p.text}`
      cur.itemIds.push(...p.itemIds)
      for (const id of p.itemIds) this.patch(id, { queued: false })
    }
    this.lastCause = cur.cause
    this.setState({})
  }

  /** Whether the reply under way, or one lined up behind it, has these words in front of it. */
  carries(words: string): boolean {
    return !!this.current?.text.includes(words) || this.queue.some((p) => p.text.includes(words))
  }

  /** Whether something lined up behind the turn under way is what `test` looks for. */
  linedUp(test: (p: Pending) => boolean): boolean {
    return this.queue.some(test)
  }

  /** Removes a not-yet-started task from the queue. */
  dequeueTask(taskId: string): boolean {
    const i = this.queue.findIndex((q) => q.taskId === taskId)
    if (i < 0) return false
    const [p] = this.queue.splice(i, 1)
    for (const id of p.itemIds) this.patch(id, { queued: false })
    this.setState({})
    return true
  }

  /** Takes a teammate's question back before it is read. */
  dequeueAsk(itemId: string): void {
    const i = this.queue.findIndex((q) => q.kind === 'ask' && q.itemIds.at(-1) === itemId)
    if (i < 0) return
    const [p] = this.queue.splice(i, 1)
    // Notes that were to ride along with it are still to be read.
    const notes = p.itemIds.slice(0, -1)
    if (notes.length) this.host.keepUnread(this, { ...p, kind: 'team', itemIds: notes, text: p.text.slice(0, p.text.indexOf('<question from=')).trimEnd(), onDone: undefined })
    this.patch(itemId, { queued: false })
    this.setState({})
  }

  private readonly resumeAfterRestore = (): void => this.pump()

  private pump(): void {
    if (this.ended || this.current || this.restoring || !this.queue.length) return
    if (this.host.deferForRestore?.(this.chat.cwd, this.resumeAfterRestore)) return
    this.restoreGuard.clear()
    const next = this.queue.shift() as Pending
    // Several teammate notes waiting at once are read together in one turn.
    if (next.kind === 'team') {
      while (this.queue[0]?.kind === 'team') {
        const more = this.queue.shift() as Pending
        if (next.parts || more.parts) next.parts = [...(next.parts || [{ text: next.text, itemIds: [...next.itemIds] }]), ...(more.parts || [{ text: more.text, itemIds: more.itemIds }])]
        next.text += `\n\n${more.text}`
        next.itemIds.push(...more.itemIds)
      }
    }
    this.begin(next)
  }

  /** What still runs in this agent's program that it started itself. */
  jobs: OwnJob[] = []
  /** Services this agent opened in the reply under way that take a restart of its program: it goes on with them right after (hub settleTurn). */
  opening: string[] = []
  /** The task each was started for, also once it has ended. */
  private jobTasks = new Map<string, string | undefined>()
  /** Those whose step is known, and with it the command and its time. The list can name one before that. */
  private jobSteps = new Set<string>()

  /** When each was first seen, and when the person last stopped this agent: what is older than that starts nothing. */
  private jobSince = new Map<string, number>()
  private stoppedAt = 0
  private allOff = false

  private trackJobs(ev: Extract<RuntimeEvent, { type: 'background' }>): void {
    if (ev.gone) this.jobs = []
    if (ev.gone || !ev.jobs) return
    this.jobs = ev.jobs.map((j) => {
      const before = this.jobs.find((x) => x.id === j.id)
      const step = j.by ? this.byId.get(j.by) : undefined
      if (before && (this.jobSteps.has(j.id) || step?.kind !== 'tool')) return before
      if (step?.kind === 'tool') this.jobSteps.add(j.id)
      if (!this.jobTasks.has(j.id)) this.jobTasks.set(j.id, this.current?.taskId)
      if (!this.jobSince.has(j.id)) this.jobSince.set(j.id, Date.now())
      return ownJob(j, step?.kind === 'tool' ? step.input : undefined, before?.since ?? Date.now(), this.jobTasks.get(j.id))
    })
  }

  /** The program is at work by itself: a turn like any other from here on, except that nothing is sent. */
  private woke(job?: string): void {
    if (this.ended || this.current || this.restoring || !this.runtime || !this.host.ownTurn) return
    const since = job ? this.jobSince.get(job) : undefined
    const old = since === undefined ? this.afterStop : since <= this.stoppedAt
    const turn = old ? null : this.host.ownTurn(this, job ? this.jobTasks.get(job) : undefined)
    if (turn) this.begin({ ...turn, own: true })
    else void this.runtime.interrupt().catch(() => {})
  }

  private get commandTimes(): CommandTimes | null {
    return this.chat.shared || this.chat.imported || this.account.provider === 'operator' ? null : this.host.commandTimes?.() ?? null
  }

  private timesNote(): string {
    const line = this.commandTimes?.line(this.chat.cwd, this.account.provider) || ''
    if (!line || line === this.toldTimes) return ''
    this.toldTimes = line
    return `<project-times>\n${line}\n</project-times>`
  }

  /** The step's command is about to run: its clock starts, and the row shows what it usually takes. */
  private timeStep(id: string, name: string, input: unknown): void {
    const command = SHELL_TOOLS.has(name) && name !== 'BashOutput' ? (input as { command?: unknown } | undefined)?.command : undefined
    if (typeof command !== 'string') return
    const usual = this.clock.runs(id, this.chat.cwd, command, Date.now())
    if (usual) this.patch(id, { usual })
  }

  private begin(next: Pending): void {
    this.heldOnce.clear()
    for (const id of next.itemIds) {
      const item = this.byId.get(id)
      if (item?.kind === 'user' && !item.withdrawn) {
        this.changing(item)
        item.awaitingReply = true
      }
      this.patch(id, { queued: false })
    }
    // A report given to it is kept as unanswered too: a second close in the middle must not lose what the first one brought back.
    for (const id of [...next.itemIds, ...(next.about || [])]) {
      const item = this.byId.get(id)
      if (item?.kind !== 'peer' || (item.tag !== 'result' && item.tag !== 'message')) continue
      this.changing(item)
      item.awaitingReply = true
    }
    next.cause ??= this.host.causeOf?.(this, next)
    this.lastCause = next.cause
    this.lastStudy = next.study
    this.current = next
    this.worked.start(Date.now())
    this.recordReview = next.kind === 'user' && next.origin.kind === 'human' && this.account.provider === 'chatgpt' &&
      !this.chat.shared && !this.chat.watchId && this.host.reviewCheckpoints?.() === true
    this.afterStop = false
    this.loops.reset(this.host.taskLimits?.())
    this.haltWhy = null
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.setState({ phase: 'starting', activity: 'Starting', turnStartedAt: Date.now(), runId: uid('run'),
      error: undefined, suggestion: undefined, steps: 0 })
    if (this.host.onTurnStart(this, next) === false) {
      if (next.own) void this.runtime?.interrupt().catch(() => {})
      this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
      return
    }
    if (next.own) return this.joinWaiting()
    if (next.mediaReview) {
      const review = next.mediaReview
      next.mediaReview = undefined
      this.preparing = next
      this.setState({ phase: 'tool', activity: 'Reviewing media with Gemini' })
      void this.prepareMedia(next, review)
      return
    }
    const project = next.kind === 'user' && !this.jsonOnly && !this.direct ? next.project : undefined
    const places = this.jsonOnly ? undefined : next.places
    const packed = this.runtime ? undefined : this.host.unpack?.(this)
    if (project || places || packed) {
      if (project && project.root !== this.chat.cwd) return this.folderChanged()
      this.preparing = next
      if (packed) this.setState({ activity: 'Unpacking the conversation' })
      void Promise.all([project ? readProject(project.root, project.read) : '', places ? places().catch(() => null) : null, packed]).then(([hint, found, no]) => {
        if (this.ended || this.preparing !== next || this.current !== next) return
        this.preparing = null
        if (no) return this.stillPacked(no)
        if (project && project.root !== this.chat.cwd) return this.folderChanged()
        this.dispatch(next, hint, found)
      })
      return
    }
    this.dispatch(next)
  }

  private async prepareMedia(next: Pending, review: PreparedReview): Promise<void> {
    const signal = this.turnSignal
    const result = next.kind === 'user' && next.origin.kind === 'human' && !next.offline &&
      review.accountId === this.account.id && !this.chat.videoOffline && !this.refusesWork
      ? await review.run(AbortSignal.any([signal, this.mediaSignal])).catch(error => reviewFailure(reviewError(error)))
      : reviewFailure('Gemini media approval expired. Select the media again for a new review.')
    if (signal.aborted || this.ended || this.preparing !== next || this.current !== next) return
    this.preparing = null
    this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: result.ok ? 'info' : 'warn', text: result.notice })
    this.setState({ phase: 'starting', activity: 'Starting' })
    // Keep the result separate from the user row, project hint and handover. Retrying the chat must never re-bill.
    next.mediaReport = { accountId: review.accountId, note: result.note }
    const packed = this.runtime ? undefined : this.host.unpack?.(this)
    if (packed) {
      this.preparing = next
      const no = await packed
      if (signal.aborted || this.ended || this.preparing !== next || this.current !== next) return
      this.preparing = null
      if (no) return this.stillPacked(no)
    }
    this.dispatch(next)
  }

  private stillPacked(text: string): void {
    this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text })
    this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
  }

  private folderChanged(): void {
    this.add({
      id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn',
      text: 'The working folder changed before this request started. Check the selected folder and resend the request there.',
    })
    this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
  }

  private dispatch(next: Pending, hint = '', found: { text: string; files: string[] } | null = null): void {
    try {
      // A new task on another model starts a fresh conversation with a short handover, rather than
      // the whole history being read again, uncached, by the new model (hub freshStart).
      const handover = this.host.freshStart?.(this, next)
      if (typeof handover === 'string') this.dropProgram()
      // A task can ask for its own model and effort; otherwise the conversation carries over.
      // Direct and team turns expose different tools even on the same model.
      const spec = this.shapeKey(next.run)
      // A program started ahead of time is used only if nothing it was built from has changed since.
      const ahead = this.warm !== null
      if (ahead) {
        if (this.warm !== this.warmKey()) this.stale = true
        this.warm = null
      }
      if (this.host.openNamed?.(this, next)) this.stale = true
      if (this.stale || (this.runtime && this.spec !== spec)) {
        this.stale = false
        this.dropProgram()
      }
      if (ahead && this.runtime) this.host.briefed?.(this)
      if (!this.runtime) {
        this.setState({ phase: 'starting', activity: 'Waking up', model: undefined, requestedModel: undefined, requestedEffort: undefined })
        this.runtime = this.host.buildRuntime(this, next.run)
        this.spec = spec
        this.builtAt = this.level
        this.beforeLight = null
      }
      if (next.liveEffort) {
        this.beforeLight ??= { requestedEffort: this.state.requestedEffort, modelWhy: this.state.modelWhy }
        this.inform({ requestedEffort: next.liveEffort, modelWhy: 'Light effort for a simple message' })
      } else if (this.beforeLight) {
        this.inform(this.beforeLight)
        this.beforeLight = null
      }
      // What changed since the conversation was last told (who is free, memory, skills) rides with the
      // turn, after its words, so the briefing and the cached prefix stay the same (hub turnContext).
      const now = this.host.turnContext?.(this)
      const fresh = hint && (this.priorProject?.root !== this.chat.cwd || this.priorProject.hint !== hint || typeof handover === 'string')
      if (next.project) this.priorProject = hint ? { root: this.chat.cwd, hint } : undefined
      if (typeof handover === 'string') { this.toldPlaces.clear(); this.toldTimes = '' }
      // Mostly the same places as before in this conversation: they are not told twice.
      const places = found && found.files.filter((f) => !this.toldPlaces.has(f)).length * 3 > found.files.length ? found : null
      for (const f of places?.files || []) this.toldPlaces.add(f)
      // With a request or a task that gets the project's places (hub placesFor), the usual times of its commands too.
      const times = next.places ? this.timesNote() : ''
      const context = [fresh ? hint : '', places?.text, times, now].filter(Boolean).join('\n\n')
      // A message waiting from before the chat went offline keeps its words; its media stays local.
      const offline = !!this.chat.videoOffline || !!next.offline
      let video = next.kind === 'user' && next.nativeVideoFor === this.account.id && !offline
      const clips = video && next.nativeClips ? this.host.clipRecords?.(this, next.nativeClips) ?? next.nativeClips : undefined
      if (clips && next.nativeClips?.some((before, i) => before.source && before.source.id !== clips[i]?.source?.id)) {
        video = false
        next.nativeVideoFor = next.nativeTimeline = next.nativeClips = next.nativeVideoNote = undefined
        this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: 'An approved clip changed while the message waited. Native review stayed off. Attach the current file and approve it again.' })
      }
      if (next.kind === 'user' && next.nativeVideoFor && offline) {
        next.nativeVideoFor = next.nativeTimeline = next.nativeClips = next.nativeVideoNote = undefined
        this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: 'Native video review was not used: this chat is set to work offline. Nothing was uploaded. Attach the clips again and approve review once online work is allowed.' })
      }
      const sound = next.audio && this.canHear(next.audio) ? next.audio : undefined
      if (next.audio && !sound) {
        next.audio = undefined
        this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: offline ? 'info' : 'warn', text: offline
          ? 'Sound stayed local: this chat is set to work offline. Nothing was shared. Attach the sound again to approve a new review once online work is allowed.'
          : 'Sound stayed local. The original account or model is unavailable. Attach the sound again to approve a new review.' })
      }
      const opening = typeof handover === 'string' && handover ? handover + '\n\n' : ''
      const instructions = (video ? next.nativeVideoNote || '' : '') + (sound?.note || '')
      const media = !next.mediaReport ? '' : next.mediaReport.accountId === this.account.id && !offline
        ? next.mediaReport.note : reviewFailure('The media report was withheld because access changed.').note
      const message = media + next.text + (context ? '\n\n' + context : '')
      this.runtime.send({ text: opening + instructions + message, localText: instructions ? opening + message : undefined,
        images: next.images, origin: next.origin, effort: next.liveEffort,
        holdOnLoss: next.handoffAttempt ? true : undefined,
        nativeVideoFor: video ? next.nativeVideoFor : undefined,
        nativeTimeline: video ? next.nativeTimeline : undefined,
        // A message can wait its turn: what is on record for its clips is read now, not when it was sent.
        nativeClips: video ? clips : undefined,
        audio: sound?.paths, audioFor: sound && { accountId: sound.accountId, model: sound.model } })
      this.joinWaiting()
      this.heardAt = Date.now()
      this.quietTimer ??= setInterval(() => void this.lookAtSilence(), LOOK_MS)
      this.quietTimer.unref?.()
    } catch (e) {
      this.emit({ type: 'turn-end', status: 'error', resultText: '', durationMs: 0, reason: 'other', error: (e as Error).message })
    }
  }

  /** Puts the program away. What the agent left running in it goes too, and whoever counted on that is told. */
  private dropProgram(): void {
    this.runtime?.dispose()
    this.runtime = null
    if (!this.jobs.length) return
    this.jobs = []
    this.host.onStep?.(this, { type: 'background', helpers: [], gone: true })
  }

  /** The program at work, where it can take more services as it runs. */
  get openServices(): AgentRuntime['openServices'] {
    return this.runtime?.openServices?.bind(this.runtime)
  }

  private shapeKey(run?: RunSpec): string {
    return specKey(run) + (this.jsonOnly ? '|json' : this.briefReply ? '|brief' : this.direct ? '|direct' : this.coding ? '|coding' : '')
  }

  /** What a program started ahead of time was built from. A change to any of it and it is not used. */
  private warmKey(): string {
    const { chat, account } = this
    return JSON.stringify([chat.cwd, this.level, chat.leadId, chat.ultra, chat.worktrees, account.model, account.effort, account.configDir, chat.sessions[account.id]?.providerSessionId, this.host.warmStamp?.(this)])
  }

  /** A program with the full briefing is here to carry the next message: left by a turn, or started while typing. */
  get hasProgram(): boolean {
    return !!this.runtime && !this.stale && !/\|(?:brief|json)$/.test(this.spec) && (this.warm === null || this.warm === this.warmKey())
  }

  /** A program was started ahead of time and no message has reached it. */
  get prepared(): boolean {
    return this.warm !== null && !!this.runtime
  }

  /** The program being built is started ahead of time: whether a message will ever reach it is not known. */
  get startsAhead(): boolean {
    return !!this.drafting
  }

  /**
   * Starts the program the next message will go to, before it is sent, so Send does not wait for it.
   * Nothing is asked of the model: the program waits for its first message. One left from an earlier
   * turn is left alone. True when one is ready.
   */
  prepare(shape: Pick<Pending, 'run' | 'coding' | 'jsonOnly'>): boolean {
    if (this.ended || this.busy || this.queue.length || this.restoring) return false
    if (this.runtime && this.warm === null) return true
    // Put back while the person still types.
    if (!this.runtime && this.host.unpack?.(this)) return false
    this.drafting = { kind: 'user', text: '', itemIds: [], origin: { kind: 'human' }, ...shape }
    try {
      const spec = this.shapeKey(shape.run)
      if (this.runtime && !this.stale && spec === this.spec && this.warm === this.warmKey()) return true
      this.cool()
      this.stale = false
      this.runtime = this.host.buildRuntime(this, shape.run)
      this.spec = spec
      this.builtAt = this.level
      this.beforeLight = null
      this.warm = this.warmKey()
      this.runtime.prepare?.()
    } catch {
      this.cool()
      return false // Send builds it again and says what went wrong.
    } finally {
      this.drafting = null
    }
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(this.rest, IDLE.prepareMs)
    return true
  }

  /** Puts away a program started ahead of time that no message has reached. */
  cool(): void {
    if (this.warm === null || this.busy) return
    this.warm = null
    this.runtime?.dispose()
    this.runtime = null
    this.builtAt = null
  }

  /**
   * Words from the person for the turn under way. The runtime takes them into the turn itself;
   * they also join the turn's own text, so a retry of the turn carries them. False when no turn is
   * running or the runtime cannot take words mid-turn: the caller lines them up instead.
   */
  steer(text: string, images: string[] | undefined, itemId: string | string[], nativeVideoFor?: string, nativeTimeline?: string[], audio?: SoundApproval,
    nativeClips?: import('@shared/review-progress').NativeClip[]): boolean {
    const cur = this.current
    if (!this.canSteer || !cur || !this.runtime?.steer) return false
    const ids = Array.isArray(itemId) ? itemId : [itemId]
    const ref = this.runtime.confirmsSteers ? ids[0] : undefined
    if (this.runtime.confirmsSteers && (!ref || ids.length !== 1 || this.followUps.has(ref))) return false
    const words = `(Sent while you were working. Take it into account now; if it changes what you should do, change course.)\n\n${text}`
    // Offline work: the words still reach the turn, the media never does.
    if (this.mediaOff) {
      audio = undefined
      nativeVideoFor = undefined
      nativeTimeline = undefined
      nativeClips = undefined
    }
    if ((audio && !this.canHear(audio)) || (nativeVideoFor && nativeVideoFor !== this.account.id)) return false
    if (!this.runtime.steer({ text: (audio?.note || '') + words, images, ref, origin: { kind: 'human' },
      nativeVideoFor, nativeTimeline: nativeVideoFor ? nativeTimeline : undefined, nativeClips: nativeVideoFor ? nativeClips : undefined,
      audio: audio?.paths, audioFor: audio && { accountId: audio.accountId, model: audio.model } })) return false
    if (ref) this.followUps.set(ref, false)
    // Sound approved with words steered into this turn may be heard in it (and only in it).
    if (audio) {
      const previous = cur.audio && this.canHear(cur.audio) ? cur.audio.paths : []
      cur.audio = { ...audio, paths: [...new Set([...previous, ...audio.paths])] }
    }
    cur.itemIds.push(...ids)
    cur.cause = [...new Set([...(cur.cause || []), ...ids.map((id) => { const row = this.byId.get(id); return row?.kind === 'user' ? row.copyOf ?? id : id })])]
    this.lastCause = cur.cause
    cur.text += `\n\n${words}`
    if (images?.length) cur.images = [...(cur.images || []), ...images]
    if (cur.parts) cur.parts.push({ text: words, itemIds: ids, user: true, images })
    return true
  }

  /** Whether the app's own words can reach a turn under way: not where each addition is the person's explicit choice (Gemini). */
  get takesNotes(): boolean {
    return this.account.provider !== 'gemini' && !!this.runtime?.steer && !this.runtime.confirmsSteers
  }

  /** Whether a report that comes while this agent works can be read in that same reply without cutting anything short. */
  get readsAtStep(): boolean {
    return this.runtime ? this.takesNotes && this.runtime.steersAtStep === true : this.account.provider === 'claude'
  }

  /** With which access it works now: the chat's, or less while a job began with less (src/main/engine). */
  get level(): PermissionLevel {
    return this.host.levelOf?.(this.chat) ?? this.chat.permission
  }

  /** A step is under way: words put in now may cut it short. */
  get stepRunning(): boolean {
    // A plan's row stays open until the reply ends (ChatGPT): no work is cut short by words that come meanwhile.
    return [...this.liveTools.values()].some((t) => !t.plan)
  }

  /**
   * Words from the app itself for the turn under way, put in between two steps. Nothing of theirs is shown as
   * the person's. False while a running step would be cut short by them, or where it cannot be done.
   */
  nudge(text: string): boolean {
    if (!this.canSteer || !this.takesNotes || this.haltWhy || (this.stepRunning && !this.runtime!.steersAtStep)) return false
    return this.runtime!.steer!({ text, origin: { kind: 'peer', name: 'Ensemble' } })
  }

  /** The agent said why it repeats a step, as a note from the app asked it to: its tries are counted from nothing. */
  countAfresh(): void {
    this.loops.afresh()
  }

  /** A turn is under way that can take the person's words now (not one being stopped, not one still reading the project). */
  get canSteer(): boolean {
    return !this.ended && !this.preparing && !this.briefReply && !!this.current && this.stopping !== this.current && !!this.runtime?.steer
  }

  /**
   * The work here was stopped and nothing new has started: what its program still asks for (a team tool,
   * a question, an OK) is refused rather than run or put to the person.
   */
  get refusesWork(): boolean {
    return this.ended || this.afterStop || (!!this.stopping && this.stopping === this.current)
  }

  get offlineTurn(): boolean {
    return !!this.current?.offline
  }

  /**
   * The person asked for offline work: from now on this turn uses no native media. Approved sound can no longer be
   * heard (a read under way is aborted), and the runtime puts native video review away for the rest of the turn.
   */
  markOffline(): void {
    // A rapid return online must never unlock media that was waiting in the queue.
    if (this.chat.videoOffline) {
      for (const p of this.queue) {
        if (p.audio || p.nativeVideoFor || p.mediaReview || p.mediaReport) {
          p.offline = true
          p.mediaExpired = true
        }
      }
    }
    const cur = this.current
    if (!cur) return
    cur.offline = true
    cur.media?.abort()
    this.runtime?.revokeMedia?.('the person asked to work offline')
  }

  /** Aborted once this turn goes offline (or when there is no turn): pass it to any read of approved media. */
  get mediaSignal(): AbortSignal {
    const cur = this.current
    if (!cur || cur.offline || this.chat.videoOffline) return AbortSignal.abort()
    cur.media ??= new AbortController()
    return cur.media.signal
  }

  /** No native media for this turn: the chat is set to offline work, or the person asked for it in this turn. */
  get mediaOff(): boolean {
    return !!this.chat.videoOffline || !!this.current?.offline
  }

  /** Shared by a program's replies until Stop. A replacement program gets a new signal. */
  get turnSignal(): AbortSignal {
    return this.turnAbort.signal
  }

  /** Stop disconnects the old provider even if its SDK already queued a callback.
   * While stopping, accept its final reply so the session can settle immediately. */
  /** The agent's program, for what only it can do. */
  get program(): AgentRuntime | null {
    return this.runtime
  }

  runtimeHost(): RuntimeHost {
    const lifetime = this.turnSignal
    return {
      reviewCheckpoints: () => lifetime === this.turnSignal && !lifetime.aborted && !!this.current && this.recordReview && !this.mediaOff,
      reviewActivity: step => {
        if (!this.current || !this.recordReview || this.mediaOff || lifetime !== this.turnSignal || lifetime.aborted) return
        // Reuse the normal tool signal and transcript timer. No extra disk write per page.
        this.state.reviewActivity = step
        this.signalTimer ??= setTimeout(() => this.setState({}), 900)
      },
      emit: ev => {
        if (lifetime !== this.turnSignal || (lifetime.aborted && !this.stoppingTurn)) return
        // What a step was given and gave back is written down without a key of the safe, whoever's program ran it.
        this.emit(/^tool-(?:start|input|live|end)$/.test(ev.type) ? (this.host.clean?.(ev) as RuntimeEvent | undefined) ?? ev : ev)
      },
      askPermission: ask => lifetime.aborted
        ? Promise.resolve({ decision: 'deny', note: 'This work was stopped.' })
        : this.askPermission(ask),
      askQuestion: (questions, signal) => lifetime.aborted ? Promise.resolve(null) : this.askQuestion(questions, signal),
      slowCommand: (command, timeoutMs) => {
        if (lifetime !== this.turnSignal || lifetime.aborted || !this.current) return
        const found = this.commandTimes?.usual(this.chat.cwd, command)
        // Only a time measured here, only past what this call waits, and only once.
        if (!found || !outlasts(found.usual, timeoutMs) || this.heldOnce.has(found.key)) return
        this.heldOnce.add(found.key)
        return holdWords(found.usual, timeoutMs)
      },
      untilRoom: async (signal) => {
        if (!this.host.untilRoom || lifetime !== this.turnSignal || lifetime.aborted || !this.current) return
        let held = false
        const no = await this.host.untilRoom(this, AbortSignal.any([signal, lifetime]), (words) => {
          held = true
          this.signal('status')
          this.setState({ activity: words })
        })
        if (held && !lifetime.aborted) this.setState({ activity: 'Working' })
        return no
      },
      shell: call => this.host.engine?.shell(this, call),
      before: call => lifetime.aborted ? Promise.resolve({ no: 'This work was stopped.' }) : this.host.before?.(this, call) ?? Promise.resolve(null),
      clean: (value) => this.host.clean?.(value),
      after: (calls, signal) => lifetime.aborted ? Promise.resolve('') : this.host.after?.(this, calls, lifetime, signal ? AbortSignal.any([signal, lifetime]) : lifetime) ?? Promise.resolve(''),
    }
  }

  /**
   * The sound files the person approved for the turn under way, for the listen tool. Nothing for a turn that is being
   * stopped, a teammate's turn or no turn: an approval never outlives the message it came with.
   */
  private canHear(grant: SoundApproval): boolean {
    const cur = this.current
    return !!cur && cur.kind === 'user' && cur.origin.kind === 'human' && !this.refusesWork && !cur.offline && !this.chat.videoOffline &&
      this.account.id === grant.accountId && this.runningModel === grant.model &&
      (!this.state.model || this.state.model === grant.model) && this.host.allowsSound?.(this, grant) === true
  }

  get soundGrant(): SoundApproval | undefined {
    const grant = this.current?.audio
    return grant && this.canHear(grant) ? grant : undefined
  }

  get approvedSound(): string[] {
    return this.soundGrant?.paths || []
  }

  /** The model the turn under way runs on, as far as the app knows. */
  get runningModel(): string | undefined {
    return this.current?.run?.model || this.state.model || this.account.model || undefined
  }

  /** A message of the user's that is waiting here: in the queue, or stopped before it was read. */
  waitingFor(itemId: string): { pending: Pending; parked: boolean } | null {
    const parked = this.parked.get(itemId)
    if (parked) return { pending: parked, parked: true }
    const pending = this.queue.find((q) => q.kind === 'user' && q.itemIds.includes(itemId))
    return pending ? { pending, parked: false } : null
  }

  /**
   * The person wants a waiting message read now: it joins the turn under way. Only its own copy goes
   * (the queued one is taken out once the runtime has it), so it is never delivered twice. False when
   * the turn cannot take it; then it stays exactly where it was.
   */
  steerWaiting(itemId: string): boolean {
    const row = this.byId.get(itemId)
    if (row?.kind === 'user' && row.scope) return false
    const found = this.waitingFor(itemId)
    // A study is a piece of work of its own, never words inside another reply.
    if (!found || !this.canSteer || found.pending.study || found.pending.run?.quick || found.pending.mediaReview || found.pending.mediaExpired) return false
    const p = found.pending
    if (this.runtime?.confirmsSteers) {
      const it = this.byId.get(itemId)
      if (!p.liveText || it?.kind !== 'user' || it.attachments?.length || it.control || it.direct || it.work || it.text.trim().startsWith('/')) return false
    }
    if (p.soundExpired || !this.steer((p.nativeVideoNote || '') + p.text, p.images, p.itemIds, p.kind === 'user' ? p.nativeVideoFor : undefined, p.nativeTimeline, p.kind === 'user' ? p.audio : undefined, p.kind === 'user' ? p.nativeClips : undefined)) return false
    this.unwait(p, found.parked)
    for (const id of p.itemIds) {
      const it = this.byId.get(id)
      this.patch(id, it?.kind === 'user' ? { queued: false, unsent: false, steered: true,
        delivery: this.followUps.get(id) === false ? 'pending' : undefined } : { queued: false })
    }
    this.setState({})
    return true
  }

  /**
   * The person wants a waiting message to start now, and the turn under way cannot take it (another
   * model, a provider that takes nothing mid-turn): it goes first in line and the turn under way is
   * stopped. Whatever else waited keeps its place behind it.
   */
  async runWaitingNext(itemId: string): Promise<boolean> {
    const found = this.waitingFor(itemId)
    if (!found || this.ended || found.pending.soundExpired || found.pending.mediaExpired) return false
    const p = found.pending
    this.unwait(p, found.parked)
    this.queue.unshift(p)
    for (const id of p.itemIds) this.patch(id, { queued: true, unsent: false })
    this.setState({})
    if (this.current) await this.interruptCurrent()
    else this.pump()
    return true
  }

  private unwait(p: Pending, parked: boolean): void {
    if (parked) for (const id of p.itemIds) this.parked.delete(id)
    else this.queue.splice(this.queue.indexOf(p), 1)
  }

  /**
   * Stops the turn under way and makes sure it ends: if the agent's program has not said so within
   * STOP_GRACE_MS, the turn is settled as stopped and the program is let go (anything it says later
   * is not listened to; the next turn starts a fresh one that resumes the conversation).
   */
  private async interruptCurrent(): Promise<void> {
    const cur = this.current
    if (!cur) return
    this.stopping = cur
    this.turnAbort.abort()
    if (this.preparing) {
      this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
      return
    }
    // A provider can hang on the interrupt itself. Start the deadline before asking it.
    if (this.stoppingDone) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try { this.settleStopped(cur) } finally { resolve() }
      }, STOP_GRACE_MS)
      this.stoppingDone = () => {
        clearTimeout(timer)
        this.stoppingDone = undefined
        resolve()
      }
      try {
        void this.runtime?.interrupt().catch(() => this.settleStopped(cur))
      } catch {
        this.settleStopped(cur)
      }
    })
  }

  private settleStopped(cur: Pending): void {
    if (this.current !== cur || this.ended) return
    const runtime = this.runtime
    this.runtime = null
    try { runtime?.dispose() } catch { /* it may already be gone */ }
    if (this.current === cur) this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: Date.now() - (this.state.turnStartedAt || Date.now()) })
  }

  /** A line under the agent's name while it waits on something that is not its own work. */
  note(activity: string): void {
    if (this.current) this.setState({ phase: 'tool', activity })
  }

  /** Something about this agent that the hub worked out, such as why it runs the model it runs. */
  inform(patch: Pick<AgentState, 'modelWhy' | 'requestedModel' | 'requestedEffort' | 'waitsFor'>): void {
    this.setState(patch)
  }

  /**
   * Stops the reply under way and what is lined up behind it. Reports and notes from the team
   * that were waiting are not thrown away: they stay unread and come with the agent's next turn.
   */
  /** Takes everything lined up behind the current turn out of the queue, unstarted, for someone else to run. */
  drain(): Pending[] {
    const out = this.queue
    this.queue = []
    if (out.length) this.setState({})
    return out
  }

  /** Stops the turn under way because it stopped getting anywhere; the queue is left as it is. */
  async halt(why: string, limit = false): Promise<void> {
    if (!this.current || this.haltWhy) return
    this.haltWhy = why
    this.host.onHalt?.(this, this.current, why, limit)
    await this.interruptCurrent()
  }

  /**
   * Takes back only what `mine` picks: the turn under way and what is lined up, when a message they were for has gone
   * elsewhere. Everything else in the line stays and goes on. Reports and notes stay unread for the next turn.
   */
  async cut(mine: (p: Pending) => boolean): Promise<void> {
    for (const p of this.queue.filter(mine)) {
      if (this.given(p)) continue
      this.queue.splice(this.queue.indexOf(p), 1)
      if (p.kind === 'team') {
        this.host.keepUnread(this, p)
        continue
      }
      for (const id of p.itemIds) this.patch(id, { queued: false })
      p.onDone?.({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
    }
    this.setState({})
    if (this.current) {
      if (!mine(this.current)) return
      for (const id of [...this.openAsks.keys()]) this.host.dropAsk(id)
      await this.interruptCurrent()
    } else if (this.host.waits?.(this) && this.lastCause && mine({ kind: 'user', text: '', origin: { kind: 'human' }, itemIds: [], cause: this.lastCause })) {
      this.host.onStep?.(this, { type: 'background', helpers: [], gone: true, stopped: true })
      this.recycle()
    }
  }

  /** The turn under way has these words already: only its end tells whether it read them. */
  private given(p: Pending): boolean {
    if (!this.current || !p.joined) return false
    return (p.held = true)
  }

  /** `only`: the one task that is called off. Other work of this agent's goes on, and hears if a command of its own was lost. */
  async stop(only?: string): Promise<void> {
    if (!only) this.stoppedAt = Date.now()
    this.allOff = !only
    const queue = this.queue
    this.queue = []
    for (const p of queue) {
      if (this.given(p)) {
        this.queue.push(p)
        continue
      }
      if (p.kind === 'team') {
        this.host.keepUnread(this, p)
        continue
      }
      if (p.kind === 'user') {
        if (p.mediaReview || p.mediaReport || p.nativeVideoFor) {
          p.mediaReview = undefined
          p.mediaReport = undefined
          p.nativeVideoFor = p.nativeVideoNote = p.nativeTimeline = p.nativeClips = undefined
          p.mediaExpired = true
        }
        if (p.audio) {
          p.audio = undefined
          p.soundExpired = true
        }
        // Never read, and never sent again by itself: the row says so, and offers to send it now.
        for (const id of p.itemIds) {
          const it = this.byId.get(id)
          if (it?.kind === 'user' && !it.withdrawn) {
            this.parked.set(id, p)
            this.patch(id, { queued: false, unsent: true })
          } else this.patch(id, { queued: false })
        }
      } else for (const id of p.itemIds) this.patch(id, { queued: false })
      // Whoever was waiting on this turn learns that it is not going to happen.
      p.onDone?.({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 })
    }
    this.setState({})
    for (const id of [...this.openAsks.keys()]) this.host.dropAsk(id)
    if (this.current) await this.interruptCurrent()
    // Nothing is being written, but helpers it started are still at work: Stop is for them too.
    else if (this.host.waits?.(this)) {
      this.host.onStep?.(this, { type: 'background', helpers: [], gone: true, stopped: true })
      this.recycle(true)
    }
    // Commands it had left running end with the program, also those no work waits for: their end would set it going again.
    if (this.jobs.length) this.recycle(true)
    this.allOff = false
  }

  /**
   * Passes a new permission level to the running process. The process applies what it can at
   * once; one that is in the middle of a reply is also replaced once that reply ends, so the
   * next turn runs at the new level for certain and never keeps a level the user lowered.
   */
  async setPermission(): Promise<void> {
    if (this.current && this.runtime && this.builtAt !== this.level) this.stale = true
    await this.runtime?.setPermission(this.level)
  }

  /** The permission level of the running process, or null when none is running. */
  get runsAt(): PermissionLevel | null {
    return this.runtime ? this.builtAt : null
  }

  private readonly rest = (): void => {
    if (this.host.waits?.(this)) this.idleTimer = setTimeout(this.rest, IDLE.closeMs)
    else this.recycle()
  }

  /** Drop the process so the next turn starts fresh (new model, new role), or because what it still ran was stopped. */
  recycle(stopped?: boolean): void {
    if (this.current || this.restoring) {
      this.stale = true
      return
    }
    this.stale = false
    this.warm = null
    this.jobs = []
    if (this.runtime) this.host.onStep?.(this, { type: 'background', helpers: [], gone: true, stopped })
    this.runtime?.dispose()
    this.runtime = null
    this.builtAt = null
  }

  /** The last thing the person typed here, for carrying over to another teammate. */
  lastUserText(): string {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]
      if (it.kind === 'user' && !it.withdrawn && it.text.trim()) return it.text
    }
    return ''
  }

  /** Puts files back to how they were before the reply a turn row belongs to. */
  async rewind(turnId: string, apply: boolean, previewId?: string, available: () => boolean = () => true): Promise<RewindPreview> {
    const turn = this.byId.get(turnId)
    if (turn?.kind !== 'turn' || !turn.checkpoint || turn.undone) return cannotRestore('There is nothing to undo for that reply.')
    if (this.ended || this.busy || this.queue.length || !available()) return cannotRestore('Wait for work in this project to finish first.')
    if (this.stale) this.recycle()
    const no = this.runtime ? undefined : await this.host.unpack?.(this)
    if (no) return cannotRestore(no)
    if (!this.runtime) {
      this.runtime = this.host.buildRuntime(this)
      this.spec = specKey()
      this.builtAt = this.level
    }
    const runtime = this.runtime
    if (!runtime.rewind) return cannotRestore(`${this.account.name} cannot undo file changes.`)
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.restoring = true
    try {
      const checkpoint = turn.checkpoint
      const r = await this.restoreGuard.run(turnId, this.chat.cwd, apply, previewId,
        write => runtime.rewind!(checkpoint, write),
        () => !this.ended && !this.stale && this.runtime === runtime && !this.queue.length && available())
      if (apply && r.ok) {
        for (const it of this.items.slice(this.items.indexOf(turn))) if (it.kind === 'turn' && it.checkpoint) this.patch(it.id, { undone: true })
        const n = r.files.length
        this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `Restored ${n} ${n === 1 ? 'file' : 'files'} to the state before that reply.` })
      }
      return r
    } finally {
      this.restoring = false
      if (this.stale) this.recycle()
      if (!this.ended && this.runtime) this.idleTimer = setTimeout(this.rest, IDLE.closeMs)
      this.pump()
    }
  }

  /** Keep the saved input unfinished, without starting a provider during shutdown. */
  abandonPreparation(): void {
    this.preparing = null
  }

  /** The app is closing. What is on screen now was not answered: it is kept as such for the next start. */
  closeForApp(): void {
    this.appClosing = true
    this.abandonPreparation()
  }

  dispose(): void {
    this.stoppingDone?.()
    clearTimeout(this.signalTimer)
    this.signalTimer = undefined
    clearInterval(this.quietTimer)
    this.abandonPreparation()
    if (this.idleTimer) clearTimeout(this.idleTimer)
    // The program goes first: what it says on the way out (a native review's checkpoint) is then saved with the rest.
    this.runtime?.dispose()
    this.runtime = null
    this.flush(true)
    this.builtAt = null
  }

  /**
   * Ends this agent for good, when its account or its chat goes. Unlike closing the app, nothing
   * is left to pick up later: the reply under way and everything lined up behind it are settled
   * as stopped, so tasks report back and loops do not wait for a run that will never end.
   */
  end(): void {
    if (this.ended) return
    this.ended = true
    this.turnAbort.abort()
    const queue = this.queue
    this.queue = []
    for (const id of [...this.openAsks.keys()]) this.host.dropAsk(id)
    // The process goes first, so nothing it says afterwards lands on a settled turn.
    this.runtime?.dispose()
    this.runtime = null
    const stopped: TurnEnd = { type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 }
    if (this.current) this.emit({ ...stopped, durationMs: Date.now() - (this.state.turnStartedAt || Date.now()) })
    for (const p of queue) {
      for (const id of p.itemIds) this.patch(id, { queued: false })
      this.host.onTurnEnd(this, p, stopped)
    }
    this.dispose()
  }

  /**
   * A turn that has been silent for a long time, with no command running and nothing asked of the person: the
   * program is asked whether it still answers. If it does, it is left to go on and the person is told once. If it
   * does not, it is started again in the same turn, once; a second time, the turn is ended.
   */
  async lookAtSilence(now = Date.now()): Promise<void> {
    const cur = this.current
    if (!cur) return
    if (this.ended || this.preparing || this.stopping || this.openAsks.size || this.liveTools.size || this.jobs.length || this.state.phase === 'waiting') {
      this.heardAt = now
      return
    }
    const runtime = this.runtime
    if (!runtime?.answers || this.askingAlive || now - this.heardAt < QUIET_MS) return
    const since = this.heardAt
    this.askingAlive = true
    const answered = await runtime.answers(ANSWER_MS).catch(() => undefined)
    this.askingAlive = false
    if (this.current !== cur || this.runtime !== runtime || this.heardAt !== since || this.ended || this.stopping) return
    const say = (level: 'info' | 'warn', text: string): void => this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level, text })
    const minutes = Math.round((now - since) / 60_000)
    if (answered !== false) {
      if (answered && this.saidQuiet !== cur) say('info', `Nothing heard from ${this.account.name} for ${minutes} minutes. Its program still answers, so it is left to go on. Stop ends the wait.`)
      this.saidQuiet = cur
      return
    }
    if (this.restartedFor === cur) {
      say('warn', `${this.account.name}’s program stopped answering again, so the reply was ended. Send “carry on” to try once more.`)
      this.settleStopped(cur)
      return
    }
    this.restartedFor = cur
    this.runtime = null
    try { runtime.dispose() } catch { /* it may already be gone */ }
    say('warn', `${this.account.name}’s program stopped answering. It was started again and carries on.`)
    try {
      this.runtime = this.host.buildRuntime(this, cur.run)
      this.heardAt = Date.now()
      this.runtime.send({ text: CARRY_ON, origin: cur.origin })
    } catch (e) {
      this.emit({ type: 'turn-end', status: 'error', resultText: '', durationMs: 0, reason: 'other', error: (e as Error).message })
    }
  }

  // ----- RuntimeHost -----

  emit(ev: RuntimeEvent): void {
    this.heardAt = Date.now()
    // Activity with no turn under way is from a program that already ended (or was stopped): it is not
    // shown, so a stopped agent never reads as working again and nothing it says lands on a later turn.
    // A study still hears what its helpers do after the reply that started them (src/main/live-study.ts).
    if (ev.type === 'background') {
      this.trackJobs(ev)
      if (ev.over) this.clock.jobEnded(ev.over.by, ev.over.how, Date.now())
      if (ev.gone) this.clock.drop(true)
    }
    if (ev.type === 'exit') this.jobs = []
    if (ev.type === 'woke') return this.woke(ev.job)
    if (!this.current && LIVE_EVENTS.has(ev.type)) {
      this.host.onStep?.(this, ev)
      return
    }
    this.host.onStep?.(this, ev)
    switch (ev.type) {
      case 'steer-unconfirmed':
        if (this.followUps.get(ev.ref) === false && !this.stopping)
          this.patch(ev.ref, { delivery: 'unconfirmed', awaitingReply: false })
        return
      case 'steered':
        if (!this.followUps.has(ev.ref)) return this.readIn(ev.ref)
        if (this.followUps.get(ev.ref) === false && !this.stopping) {
          this.followUps.set(ev.ref, true)
          this.patch(ev.ref, { delivery: 'confirmed' })
        }
        return
      case 'tool-heartbeat': {
        const tool = this.liveTools.get(ev.id)
        if (tool && this.current) {
          tool.heartbeat = Date.now()
          this.signal(undefined, tool.heartbeat)
        }
        return
      }
      case 'progress': {
        if (!this.current || this.ended) return
        const first = !this.state.lastSignalAt
        this.signal(ev.kind)
        // The model is writing a step.
        if (ev.kind === 'tool') this.worked.alive(Date.now())
        if (ev.kind === 'tool' || (this.liveTools.size && ev.kind === 'accepted')) return
        const phase = ev.kind === 'writing' ? 'responding' : 'thinking'
        const activity = ev.kind === 'writing' ? 'Writing' : ev.kind === 'accepted' ? 'Working' : 'Thinking'
        const previous = this.underAsk || this.state
        if (first || previous.phase !== phase || previous.activity !== activity) this.setState({ phase, activity })
        return
      }
      case 'session':
        this.signal('connected')
        this.host.onSessionId(this, ev.sessionId)
        if (ev.model) this.setState({ model: ev.model })
        return

      case 'status':
        this.signal('status')
        if (ev.waiting) this.worked.waits(Date.now())
        else this.worked.status(Date.now())
        this.setState({ activity: ev.text })
        return

      case 'text-start':
        this.signal('writing')
        this.add({ id: ev.id, kind: 'assistant', ts: Date.now(), text: '', streaming: true })
        this.setState({ phase: 'responding', activity: 'Writing' })
        return

      case 'text-delta':
        if (ev.text) this.signal('writing')
        this.delta(ev.id, ev.text)
        return

      case 'text-end':
        this.signal('writing')
        this.flushDeltas()
        this.patch(ev.id, { text: ev.text, streaming: false })
        return

      case 'thinking-start':
        this.signal('thinking')
        this.started.set(ev.id, Date.now())
        this.add({ id: ev.id, kind: 'thinking', ts: Date.now(), text: '', streaming: true })
        this.setState({ phase: 'thinking', activity: 'Thinking' })
        return

      case 'thinking-delta':
        if (ev.text) this.signal('thinking')
        this.delta(ev.id, ev.text)
        return

      case 'thinking-end': {
        this.signal('thinking')
        this.flushDeltas()
        const t0 = this.started.get(ev.id)
        const patch: Record<string, unknown> = { streaming: false }
        if (t0) patch.durationMs = Date.now() - t0
        if (ev.text) patch.text = ev.text
        this.patch(ev.id, patch)
        return
      }

      case 'tool-start': {
        this.signal('tool')
        this.worked.step(ev.id, Date.now(), ev.parentId)
        if (ev.name === ASK_TOOL && ev.input) this.worked.waits(Date.now())
        if (!ev.parentId || HIDDEN_TEAM_TOOLS.has(ev.name) || isHandsTool(ev.name))
          this.liveTools.set(ev.id, { activity: toolLine(ev.name, ev.input), plan: ev.name === 'Todo' || undefined })
        // These show up as their own cards (a handoff, a step on a screen), not as a tool row.
        if (HIDDEN_TEAM_TOOLS.has(ev.name) || isHandsTool(ev.name)) {
          this.hidden.set(ev.id, ev.name)
          this.setState({ phase: 'tool', activity: toolLine(ev.name, ev.input), steps: (this.state.steps || 0) + 1 })
          return
        }
        // One reading of the clock for both: a step dated later than it began would end after the next one started,
        // and a passing test right behind a change would then read as older than the change.
        const began = Date.now()
        this.started.set(ev.id, began)
        const video = videoToolKind(ev.name)
        this.add({ id: ev.id, kind: 'tool', ts: began, name: ev.name, input: video ? videoToolInput(video, ev.input) : listenInput(ev.name, trimInput(ev.input)), status: 'running', parentId: ev.parentId })
        if (!ev.parentId) this.setState({ phase: 'tool', activity: toolLine(ev.name, ev.input), steps: (this.state.steps || 0) + 1 })
        this.timeStep(ev.id, ev.name, ev.input)
        return
      }

      case 'tool-input': {
        this.signal('tool')
        // Written in full. What another agent is asked is that agent's work from here on, not this one's.
        if (this.hidden.get(ev.id) === ASK_TOOL) this.worked.waits(Date.now())
        else this.worked.runs(ev.id, Date.now())
        if (this.hidden.has(ev.id)) return
        const it = this.byId.get(ev.id)
        if (it?.kind !== 'tool') return
        const video = videoToolKind(it.name)
        // Up to here the model was writing the step. From now on it runs.
        const t0 = this.started.get(ev.id)
        const wrote = t0 && it.status === 'running' && it.wroteMs === undefined ? { wroteMs: Date.now() - t0 } : {}
        this.patch(ev.id, { input: video ? videoToolInput(video, ev.input) : listenInput(it.name, trimInput(ev.input)), ...wrote })
        if (it.status === 'running') this.timeStep(ev.id, it.name, ev.input)
        if (!it.parentId && it.status === 'running') {
          const activity = toolLine(it.name, ev.input)
          const tool = this.liveTools.get(ev.id)
          if (tool) tool.activity = activity
          if ((this.underAsk || this.state).activity !== activity) this.setState({ phase: 'tool', activity })
        }
        return
      }

      case 'tool-live':
        // Only a step that is under way: anything later is an echo. A step shown as a card (a brief, a question) has no row yet.
        if ((this.byId.get(ev.id)?.kind === 'tool' && this.started.has(ev.id)) || this.hidden.has(ev.id)) this.showLive(ev.id, ev.live)
        return

      case 'tool-end': {
        this.signal('tool-end')
        this.worked.ended(ev.id, Date.now())
        this.endLive(ev.id)
        if (this.hidden.delete(ev.id)) {
          this.toolDone(ev.id)
          return
        }
        const t0 = this.started.get(ev.id)
        this.started.delete(ev.id)
        const it = this.byId.get(ev.id)
        const video = it?.kind === 'tool' ? videoToolKind(it.name) : null
        // An agent of its own (Task) is only the frame around steps that are counted one by one.
        const busy = (id: string): boolean => { const x = this.byId.get(id); return x?.kind === 'tool' && x.status === 'running' && !/^(?:Agent|Task)$/.test(x.name) }
        if (![...this.started.keys()].some(busy)) this.host.stepsEnded?.(this)
        this.patch(ev.id, { status: ev.isError ? 'error' : 'done', output: video ? videoToolOutput(video, ev.output, ev.isError) : ev.output, durationMs: t0 ? Date.now() - t0 : undefined })
        if (!ev.isError && it?.kind === 'tool') this.showMade(it.name, it.input, ev.output)
        if (it?.kind === 'tool') this.clock.ended(ev.id, ev.output, ev.isError, !!(it.input as { run_in_background?: unknown } | undefined)?.run_in_background, Date.now())
        if (it?.kind === 'tool' && !it.parentId) this.toolDone(ev.id)
        // The same failing call or edit again and again, or a task past its limits: the app stops the turn.
        // A command held back with a warning did not run: asking again is no circle.
        if (it?.kind === 'tool' && this.current && !this.haltWhy && !(ev.isError && heldStep(ev.output))) {
          const spare = it.parentId ? 0 : this.host.circles?.(this, this.current, this.byId.get(ev.id) || it) || 0
          const loop = this.loops.record(it.name, it.input, ev.isError, spare, ev.isError ? roomToRetry(it.name, it.input, ev.output || '') : 0)
          const over = loop ? null : this.host.overLimit?.(this, this.current, !!it.parentId) || null
          if (loop || over) void this.halt((loop || over)!, !loop)
          else if (!this.stopping) this.host.nearLimit?.(this, this.current)
        }
        return
      }

      case 'image':
        this.signal('image')
        if (this.fresh(ev.path)) this.add({ id: uid('i'), kind: 'image', ts: Date.now(), path: ev.path })
        return

      case 'usage':
        this.host.onUsage(this.account.id, ev.usage)
        return

      case 'notice':
        if (ev.review && this.state.reviewActivity) this.setState({ reviewActivity: undefined })
        this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: ev.level, text: ev.text, ...(ev.review ? { review: ev.review } : {}) })
        return

      case 'context':
        this.setState({ context: { used: ev.used, max: ev.max } })
        return

      case 'summarised':
        this.host.onSummarised?.(this, ev)
        return

      case 'suggestion':
        if (!this.current) this.setState({ suggestion: ev.text })
        return

      case 'capabilities':
        this.host.onCapabilities?.(this, { audio: ev.audio, image: ev.image, ...(ev.files === undefined ? {} : { files: ev.files }) })
        return

      case 'turn-end': {
        if (!this.current) return
        if (this.followUps.size && ev.status !== 'done') ev.noReplay = true
        for (const [ref, confirmed] of this.followUps) {
          if (!confirmed || ev.missed?.includes(ref)) {
            this.patch(ref, { delivery: 'unconfirmed', queued: false, awaitingReply: false })
            ev.noReplay = true
          }
        }
        this.followUps.clear()
        // A turn ends well only once what it was given is read. Anything else stays in the line, for the next turn.
        if (ev.status === 'done') for (const ref of new Set(this.queue.map((p) => p.joined))) if (ref && !ev.missed?.includes(ref)) this.readIn(ref)
        for (const p of this.queue) p.joined = undefined
        const held = this.queue.filter((p) => p.held)
        if (held.length) this.queue = this.queue.filter((p) => !p.held)
        for (const p of held) this.host.keepUnread(this, p)
        const stopped = !!this.stopping && this.stopping === this.current
        this.stoppingDone?.()
        this.stopping = null
        if (stopped) this.afterStop = true
        this.preparing = null
        if (ev.status !== 'done' && this.current?.project) this.priorProject = undefined
        if (ev.status !== 'done' && this.current?.places) { this.toldPlaces.clear(); this.toldTimes = '' }
        // What the person stopped ran at least this long.
        if (stopped) this.clock.stopped(Date.now())
        else this.clock.drop()
        this.flushDeltas()
        const pending = this.current
        for (const it of this.items) {
          if ('streaming' in it && it.streaming) this.patch(it.id, { streaming: false })
          if (it.kind === 'tool' && it.status === 'running') this.patch(it.id, { status: ev.status === 'done' ? 'done' : 'error' })
        }
        // Empty replies happen (a turn that only used tools); don't leave blank rows.
        if (this.items.some((it) => it.kind === 'assistant' && !it.text.trim())) {
          this.items = this.items.filter((it) => {
            const blank = it.kind === 'assistant' && !it.text.trim()
            if (blank) {
              this.byId.delete(it.id)
              this.saver.log?.removed(it)
            }
            return !blank
          })
        }
        for (const id of [...this.openAsks.keys()]) this.host.dropAsk(id)
        this.hidden.clear()
        this.liveTools.clear()
        this.started.clear()
        this.endLive()
        // A failure the app is about to put right by itself is told as what it is doing about it.
        const retry = ev.status === 'error' && pending && !ev.noReplay ? this.host.retryNote(this, pending, ev) : null
        if (retry) {
          this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: retry })
        } else if (ev.status === 'error' && retry === null) {
          const action = pending && !ev.noReplay ? this.host.remedyFor(this, pending, ev) : undefined
          this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'error', text: this.explain(ev), action })
        }
        if (this.haltWhy) this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: `The app stopped this reply because ${this.haltWhy}.` })
        const failed = ev.status === 'error' && retry === null
        // The tool steps counted during the turn, kept before the state below forgets them.
        ev.tools = this.state.steps || 0
        this.worked.stop(Date.now())
        ev.workedMs = this.worked.take(Date.now())
        // Tokens by kind and this turn's share of the conversation's running cost (src/shared/usage.ts).
        if (this.host.meter) ev.usage = this.host.meter(this, ev)
        this.add({ id: uid('e'), kind: 'turn', ts: Date.now(), status: retry !== null ? 'interrupted' : ev.status, durationMs: ev.durationMs, steps: ev.steps, tokens: ev.tokens, usage: ev.usage, checkpoint: ev.checkpoint, model: this.state.model, requestedEffort: ev.requestedEffort, inputIds: pending?.itemIds, ...(pending?.eased && ev.status === 'done' && retry === null ? { eased: pending.eased } : {}) })
        // Commit the closing row and its consumed inputs in the same snapshot.
        for (const id of [...(pending?.itemIds || []), ...(pending?.about || [])]) {
          const item = this.byId.get(id)
          if (item?.kind === 'user' || item?.kind === 'peer') {
            this.changing(item)
            delete item.awaitingReply
          }
        }
        // A finished reply is the moment to be fully on disk. Not before the tasks it handed out: with those lost in a
        // crash, a reply that says they are out would stand there as the end of it.
        this.host.beforeReplySaved?.(this)
        this.unfinished = null
        this.saver.now()
        this.current = null
        clearInterval(this.quietTimer)
        this.quietTimer = undefined
        this.setState({
          phase: failed ? 'error' : 'idle',
          activity: undefined,
          turnStartedAt: undefined,
          runId: undefined,
          reviewActivity: undefined,
          lastSignalAt: undefined,
          signalKind: undefined,
          toolHeartbeatAt: undefined,
          resumedAt: undefined,
          steps: undefined,
          error: failed ? this.explain(ev) : undefined,
        })
        this.idleSince = Date.now()
        // A stopped program is let go: the next turn starts a fresh one on the same conversation, so nothing
        // the stopped one says later can reach it.
        if (stopped) {
          const runtime = this.runtime
          this.runtime = null
          const ran = this.jobs.length > 0
          this.jobs = []
          try { runtime?.dispose() } catch { /* the provider may already have exited */ }
          // The commands in it went too. Other work that waited for one is told (own-work.ts), unless the person stopped the agent.
          if (ran) this.host.onStep?.(this, { type: 'background', helpers: [], gone: true, stopped: this.allOff })
          this.host.letGo?.(this)
          // Old callbacks keep their aborted signal. A new tool set can be built even
          // before the next message starts, as soon as the old address is gone.
          if (!this.ended) this.turnAbort = new AbortController()
        }
        // Automatic retries, allowance changes and lead handoffs start another turn.
        if (pending?.audio) {
          pending.audio = undefined
          if (ev.status === 'error') pending.text = 'The previous sound approval expired. Keep the file local.\n\n' + pending.text
        }
        if (pending) this.host.onTurnEnd(this, pending, ev)
        if (this.stale) this.recycle()
        if (this.idleTimer) clearTimeout(this.idleTimer)
        if (!this.ended) this.idleTimer = setTimeout(this.rest, IDLE.closeMs)
        this.pump()
        return
      }

      case 'exit': {
        this.runtime?.dispose()
        this.runtime = null
        // The program ended with a turn still open: the turn ends too, or the agent would look busy for good.
        if (!this.current) return
        const stopped = this.stopping === this.current
        this.emit(stopped ? { type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 }
          : { type: 'turn-end', status: 'error', resultText: '', durationMs: Date.now() - (this.state.turnStartedAt || Date.now()), reason: 'other', error: 'The agent process stopped unexpectedly.' })
        return
      }
    }
  }

  /**
   * Pictures, sound and video a step just made, put in the chat as they appear, so the person
   * sees how the work is going without opening folders. Only files written during this reply
   * count: something that was merely read is not news.
   */
  private showMade(tool: string, input: unknown, output: string): void {
    const since = (this.state.turnStartedAt || Date.now()) - 3000
    const found: string[] = []
    const add = (p: string): void => {
      const full = path.isAbsolute(p) ? p : path.resolve(this.chat.cwd, p)
      if (MEDIA_EXT.test(full) && !found.includes(full)) found.push(full)
    }
    const inp = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
    for (const k of ['file_path', 'path', 'output_path', 'output', 'out', 'filename', 'output_file', 'save_path', 'image_path', 'audio_path', 'video_path']) {
      const v = inp[k]
      if (typeof v === 'string' && v.length < 400) add(v)
    }
    if (Array.isArray(inp.changes)) for (const c of inp.changes as Record<string, unknown>[]) if (typeof c.path === 'string') add(c.path)
    // A command names what it writes, often relative to the working folder.
    if (typeof inp.command === 'string') for (const m of inp.command.matchAll(/[^\s"'`|;&<>]+\.(?:png|jpe?g|gif|webp|svg|mp3|wav|ogg|m4a|aac|flac|opus|mp4|webm|mov)\b/gi)) add(m[0])
    for (const p of mediaPathsIn(output || '')) add(p)
    if (!found.length) return
    // When one picture is named twice (a generator's own folder and a copy in the project), the
    // copy is the one wanted: it goes first, so the content check drops the generator's.
    found.sort((a, b) => Number(/[\\/]generated_images[\\/]/i.test(a)) - Number(/[\\/]generated_images[\\/]/i.test(b)))
    let n = 0
    for (const p of found) {
      if (n >= 8) break
      try {
        const st = fs.statSync(p)
        if (!st.isFile() || st.size === 0 || st.mtimeMs < since) continue
        const key = `${p.toLowerCase()}|${Math.round(st.mtimeMs)}`
        if (this.shown.has(key)) continue
        this.shown.add(key)
        if (!this.fresh(p)) continue
        const k = mediaKind(p)
        this.add({ id: uid('i'), kind: 'image', ts: Date.now(), path: p, media: k === 'audio' || k === 'video' ? k : undefined })
        n++
      } catch {
        /* not there (yet), or not a file */
      }
    }
    void tool
  }

  private explain(ev: TurnEnd): string {
    if (ev.noReplay) {
      const why = ev.reason === 'limit' ? 'The account reached its limit.' :
        ev.reason === 'auth' ? 'The account needs to sign in again.' : 'The reply ended without full confirmation.'
      return why + ' Check what was done before resending. Ensemble did not retry.'
    }
    if (ev.reason === 'limit') return `${this.account.name} has used up its allowance for now. It will be available again when the limit resets.`
    if (ev.reason === 'auth') return `${this.account.name} is signed out. Sign in again under Accounts, then resend.`
    return ev.error || 'Something went wrong and the reply stopped.'
  }

  /** A plain sentence for the approval card: who wants to do what. */
  private askTitle(ask: PermissionAsk): string {
    const who = this.account.name
    if (ask.title) return ask.title.replace(/^Claude\b/, who)
    if (ask.toolName === 'ExitPlanMode') return `${who} has a plan ready for you to approve`
    const s = describeTool(ask.toolName, ask.input)
    switch (s.icon) {
      case 'terminal':
        return `${who} wants to run a command`
      case 'edit':
        return `${who} wants to edit ${s.target || 'a file'}`
      case 'write':
        return `${who} wants to create ${s.target || 'a file'}`
      case 'read':
        return `${who} wants to read ${s.target || 'a file'}`
      case 'web':
        return `${who} wants to go online${s.target ? `: ${s.target}` : ''}`
      case 'plug':
        return `${who} wants to use ${s.target}`
      default:
        return `${who} wants to use ${ask.toolName}`
    }
  }

  /** Puts a request in front of the person: on disk first, then on screen, so no closing can lose one they saw. */
  private showAsk(item: AskItem, activity: string, attention: string): void {
    this.host.beforeAsk?.(this)
    const kept = this.askLog.put(item)
    this.add(item)
    // It is shown and can be answered all the same; only its copy for after a crash is missing.
    if (!kept) this.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: 'The disk would not save this request, so it may not survive a crash. Answer it while Ensemble is open, and check the free space.' })
    const quiet = !!this.host.answersItself?.(this)
    this.openAsks.set(item.requestId, { itemId: item.id, activity, ...(quiet ? { quiet } : {}) })
    this.worked.asked(true, Date.now())
    this.setState({})
    if (!quiet) return this.host.onAttention(this, attention)
    // It could not after all (a disk that will not write, a job that is over): then it is the person's like any other.
    const t = setTimeout(() => {
      const open = this.openAsks.get(item.requestId)
      if (!open) return
      delete open.quiet
      this.setState({})
      this.host.onAttention(this, attention)
    }, 3000)
    t.unref?.()
  }

  /** A request nobody waits on (an unattended run's, src/main/guard.ts): on disk first as well. */
  addStanding(item: AskItem): void {
    this.host.beforeAsk?.(this)
    this.askLog.put(item)
    this.add(item)
    this.afterSaved(item.id, () => this.askLog.drop(item.requestId))
  }

  /** How a request ended: on disk before the agent hears it. Its own file goes once the transcript has it. */
  private settleAsk(itemId: string, how: { status: string; answers?: Record<string, string> }): void {
    if (!this.openAsks.size) this.worked.asked(false, Date.now())
    const item = this.byId.get(itemId)
    if (!item || !isAsk(item)) return
    // Ended by closing the app, not by the person or a stop: the next start says so.
    const patch = this.appClosing && how.status === 'expired' ? { ...how, cut: { when: 'waiting' } } : how
    this.askLog.put({ ...item, ...patch } as AskItem)
    this.patch(itemId, patch)
    this.afterSaved(itemId, () => this.askLog.drop(item.requestId))
    this.setState(this.current && !this.openAsks.size ? { resumedAt: Date.now() } : {})
  }

  /** Never goes through Full access, remembered decisions, phone buttons or model tools. */
  reviewSocial(request: SocialReview, signal: AbortSignal): ReturnType<SocialHost['review']> {
    if (signal.aborted || !this.current || this.refusesWork) return Promise.resolve({ approved: false, mark() {} })
    const requestId = uid('social')
    const itemId = uid('q')
    const expiresAt = Date.now() + SOCIAL_DEADLINE
    const target = SOCIAL_NAMES[request.service]
    const action = socialAction(request.service, request.tool, JSON.parse(request.payload))
    this.showAsk({
      kind: 'permission', id: itemId, ts: Date.now(), requestId, expiresAt,
      title: action + ' · ' + target, toolName: 'mcp__team__social_call', social: { ...request },
      canRemember: false, status: 'pending',
    }, 'Waiting for your review of ' + target, 'Review ' + target + ' in the desktop app')
    return new Promise(resolve => {
      const cancel = () => this.host.dropAsk(requestId)
      const timer = setTimeout(cancel, SOCIAL_DEADLINE)
      const done = (status: 'allowed' | 'denied' | 'expired') => {
        if (!this.openAsks.delete(requestId)) return
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        if (signal.aborted || Date.now() >= expiresAt) status = 'expired'
        this.settleAsk(itemId, { status })
        resolve({
          approved: status === 'allowed',
          late: status === 'expired' && !signal.aborted && Date.now() >= expiresAt - 1000,
          mark: result => this.patch(itemId, { social: { ...request, result } }),
        })
      }
      this.host.registerAsk(requestId, {
        kind: 'social', session: this, itemId, resolve: ok => done(ok ? 'allowed' : 'denied'), expire: () => done('expired'),
      })
      signal.addEventListener('abort', cancel, { once: true })
    })
  }

  askPermission(ask: PermissionAsk): Promise<{ decision: PermissionDecision; note?: string; auto?: boolean; left?: boolean }> {
    if (this.refusesWork) return Promise.resolve({ decision: 'deny', note: 'The person stopped this work.' })
    // Full access: nothing waits for the person. The step is decided now and logged instead.
    const auto = this.level === 'full' && !ask.personOnly ? this.host.decideForYou?.(this, ask) : null
    if (auto) return auto
    const requestId = uid('p')
    const itemId = uid('q')
    this.showAsk({
      id: itemId,
      kind: 'permission',
      ts: Date.now(),
      requestId,
      toolName: ask.toolName,
      title: this.askTitle(ask),
      detail: ask.detail,
      input: trimInput(ask.input),
      canRemember: ask.canRemember,
      status: 'pending',
    }, 'Waiting for your OK', `${this.account.name} needs your OK`)
    return new Promise((resolve) => {
      const done = (r: { decision: PermissionDecision; note?: string; auto?: boolean; left?: boolean }, status: string): void => {
        if (!this.openAsks.delete(requestId)) return
        this.settleAsk(itemId, { status })
        // Waiting for the OK was not running.
        const command = (ask.input as { command?: unknown } | undefined)?.command
        if (typeof command === 'string') {
          for (const id of this.clock.answered(command, r.decision !== 'deny', Date.now())) {
            const step = this.byId.get(id)
            if (step?.kind === 'tool' && step.usual) this.patch(id, { usual: { ...step.usual, from: Date.now() } })
          }
        }
        resolve(r)
      }
      this.host.registerAsk(requestId, {
        kind: 'permission',
        session: this,
        itemId,
        resolve: (r) => done(r, r.decision === 'deny' ? 'denied' : r.decision === 'always' ? 'always' : 'allowed'),
        expire: () => done({ decision: 'deny' }, 'expired'),
      })
      ask.signal.addEventListener('abort', () => this.host.dropAsk(requestId))
      void ask.would?.then((would) => { if (would && this.openAsks.has(requestId)) this.patch(itemId, { would }) })
    })
  }

  /**
   * Puts a card in front of the user asking them to sign in to a site in this agent's browser,
   * and waits until they say they have, or skip it. Resolves true when they signed in.
   */
  askSignIn(site: string, url: string, why: string): Promise<boolean> {
    if (this.refusesWork) return Promise.resolve(false)
    const requestId = uid('p')
    const itemId = uid('q')
    this.showAsk({ id: itemId, kind: 'signin', ts: Date.now(), requestId, site, url, why: why || undefined, status: 'pending' },
      `Waiting for you to sign in to ${site}`, `${this.account.name} needs you to sign in to ${site}`)
    return new Promise((resolve) => {
      const done = (ok: boolean, status: 'done' | 'skipped' | 'expired'): void => {
        if (!this.openAsks.delete(requestId)) return
        this.settleAsk(itemId, { status })
        resolve(ok)
      }
      this.host.registerAsk(requestId, {
        kind: 'question',
        session: this,
        itemId,
        resolve: (answers) => done(!!answers, answers ? 'done' : 'skipped'),
        expire: () => done(false, 'expired'),
      })
    })
  }

  /** A dedicated, one-use decision on the desktop. Generic question replies,
   * full access, and approvals for other tools cannot answer it. */
  reviewParallel(parallel: ParallelPreview, signal: AbortSignal): Promise<number> {
    if (signal.aborted || !this.canPlanParallel || Date.now() >= parallel.expiresAt) return Promise.resolve(0)
    const requestId = uid('p')
    const itemId = uid('q')
    const question = 'Review parallel work in Ensemble on your computer'
    this.showAsk({
      id: itemId, kind: 'question', ts: Date.now(), requestId, parallel, status: 'pending',
      questions: [{ question, options: [] }],
    }, 'Waiting for you to review parallel work', 'Check which teammates may start')
    return new Promise((resolve) => {
      const cancel = () => this.host.dropAsk(requestId)
      const timeout = setTimeout(cancel, Math.max(0, parallel.expiresAt - Date.now()))
      const finish = (count?: number) => {
        if (!this.openAsks.delete(requestId)) return
        clearTimeout(timeout)
        signal.removeEventListener('abort', cancel)
        if (signal.aborted || !this.canPlanParallel || Date.now() >= parallel.expiresAt ||
          !Number.isInteger(count) || count! < 0 || count! > parallel.first.length) count = undefined
        this.settleAsk(itemId, count === undefined ? { status: 'expired' } :
          { status: 'answered', answers: { [question]: count ? 'Approved ' + count : 'Kept together' } })
        resolve(count || 0)
      }
      this.host.registerAsk(requestId, {
        kind: 'parallel', session: this, itemId, resolve: finish, expire: () => finish(),
      })
      signal.addEventListener('abort', cancel, { once: true })
      if (signal.aborted || !this.canPlanParallel) cancel()
    })
  }

  askQuestion(questions: QuestionSpec[], signal: AbortSignal): Promise<Record<string, string> | null> {
    if (this.refusesWork) return Promise.resolve(null)
    const requestId = uid('p')
    const itemId = uid('q')
    this.showAsk({ id: itemId, kind: 'question', ts: Date.now(), requestId, questions, status: 'pending' }, 'Waiting for your answer', `${this.account.name} has a question`)
    return new Promise((resolve) => {
      const done = (answers: Record<string, string> | null, status: string): void => {
        if (!this.openAsks.delete(requestId)) return
        this.settleAsk(itemId, answers ? { status, answers } : { status })
        resolve(answers)
      }
      this.host.registerAsk(requestId, {
        kind: 'question',
        session: this,
        itemId,
        resolve: (answers) => done(answers, answers ? 'answered' : 'expired'),
        expire: () => done(null, 'expired'),
      })
      signal.addEventListener('abort', () => this.host.dropAsk(requestId))
    })
  }
}
