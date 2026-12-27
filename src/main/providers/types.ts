import type { z } from 'zod'
import type { TurnUsage } from '@shared/usage'
import type { Account, AccountUsage, PermissionDecision, PermissionLevel, QuestionSpec, RewindPreview } from '@shared/types'

/** One thing to hand an agent: a typed message, a task brief, or a teammate's note. */
export interface TurnInput {
  text: string
  /** Original message without Ensemble's upload instructions, in case approval ends during startup. */
  localText?: string
  /** Only a human request can opt in. Never recover this from conversation text. */
  nativeVideoFor?: string
  /** Approved files for the full timeline, held for this turn only. */
  nativeTimeline?: string[]
  /** For those files: where each came from in the chat and any resume start the person sent. In memory only, never persisted. */
  nativeClips?: import('@shared/review-progress').NativeClip[]
  images?: string[]
  /**
   * Sound files the person approved for this account to hear, with this human message only (src/shared/media.ts).
   * A runtime that can take sound in the message sends their samples (Gemini over ACP); the others ignore it, and
   * the ChatGPT runtime's models ask for them with the listen_audio tool instead.
   */
  audio?: string[]
  /** The receiving adapter must match both before attaching any audio bytes. */
  audioFor?: { accountId: string; model: string }
  /** Who is speaking. Agents treat a person and a teammate differently. */
  origin: { kind: 'human' } | { kind: 'peer'; name: string }
  /**
   * For words steered into a turn under way: the transcript row they belong to, or the name the session gave them. A runtime
   * that can tell says `steered` with it once the turn has taken them in, and lists it in turn-end's `missed` when it never did.
   */
  ref?: string
  /** The person opted into holding ambiguous work for confirmation. */
  holdOnLoss?: true
  /** Lighter effort for this turn alone, on the program already running. Runtimes that cannot ignore it. */
  effort?: string
}

/** Said with a message the user sends into a turn under way, where the model reads it between steps. */
export const STEER_NOTE = '(I sent this while you were working. Take it into account from here on.)'
/** Said when the work had to be paused to take the message in, and goes on in a fresh turn. */
export const STEER_RESUME = '(I sent this while you were working, so your work was paused for a moment. Carry on from where you were, taking this into account.)'

export interface PermissionAsk {
  toolName: string
  title: string
  detail?: string
  input: unknown
  canRemember: boolean
  signal: AbortSignal
  /** Only the person can answer this one: Full access does not decide it either. */
  personOnly?: boolean
  /** What it would do, tried on a copy: one sentence, a moment after the question, or nothing (src/main/safe/rehearse). */
  would?: Promise<string | undefined>
}

/** Provider-neutral events. Both runtimes speak only this to the rest of the app. */
export type RuntimeEvent =
  | { type: 'session'; sessionId: string; model?: string }
  /** What the agent said it takes, when it says (Gemini's ACP agent, at start): kept to show how it can take media. */
  | { type: 'capabilities'; audio?: boolean; image?: boolean; /** Files as they are, a video or a PDF (ACP embedded resources). */ files?: boolean }
  /** `waiting`: nothing is being worked on meanwhile (a lost connection, another errand first). */
  | { type: 'status'; text: string; waiting?: true }
  | { type: 'progress'; kind: 'accepted' | 'thinking' | 'writing' | 'tool' }
  | { type: 'tool-heartbeat'; id: string }
  | { type: 'text-start'; id: string }
  | { type: 'text-delta'; id: string; text: string }
  | { type: 'text-end'; id: string; text: string }
  | { type: 'thinking-start'; id: string }
  | { type: 'thinking-delta'; id: string; text: string }
  | { type: 'thinking-end'; id: string; text?: string }
  | { type: 'tool-start'; id: string; name: string; input?: unknown; parentId?: string }
  | { type: 'tool-input'; id: string; input: unknown }
  /** What a running step is writing or printing right now (src/shared/live.ts). The session passes it on at a calm pace and keeps nothing. */
  | { type: 'tool-live'; id: string; live: import('@shared/live').StepLive }
  /** More of a page the step is writing (shared/page-writing.ts). */
  | { type: 'tool-page'; id: string; piece: import('@shared/page-writing').PageText }
  | { type: 'tool-end'; id: string; output: string; isError: boolean }
  | { type: 'image'; path: string }
  /**
   * The helpers this agent's program still has at work in the background, by the step that started each (Claude Code
   * lets them work on after the reply has ended). `waking`: the step whose helper just reported back between replies,
   * while the program acts on it by itself. `gone`: the program was let go, and them with it (`stopped`: by the person).
   */
  | { type: 'background'; helpers: string[]; waking?: string | null; gone?: boolean; stopped?: boolean
      /** Everything the agent itself left running in its program, the whole list each time: `by` is the step that started it. */
      jobs?: { id: string; by?: string; type?: string; what?: string }[]
      /**
       * A job that just ended: the step that started it, and how it went. With `said` (the end of its output) the
       * program tells the agent nothing by itself: the app does.
       */
      over?: { by: string; how: 'ok' | 'fail' | 'cut'; id?: string; said?: string; code?: number | null } }
  /** The program set the agent going again by itself, because something of its own (`job`) ended. It ends with a turn-end like any turn. */
  | { type: 'woke'; job?: string }
  | { type: 'usage'; usage: Omit<AccountUsage, 'accountId' | 'updatedAt'> }
  /** review: a native review's checkpoint as typed numbers (src/shared/review-progress.ts), beside the text older readers show. */
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; text: string; review?: import('@shared/review-progress').ReviewProgress }
  /** How full the agent's context window is after the latest reply. */
  | { type: 'context'; used: number; max: number }
  /** A likely next message from the person, offered after a reply. */
  | { type: 'suggestion'; text: string }
  | {
      type: 'turn-end'
      requestedEffort?: string
      status: 'done' | 'interrupted' | 'error'
      resultText: string
      durationMs: number
      steps?: number
      /** Top-level tool steps the session counted this turn (set by the session, not the provider). */
      tools?: number
      /** Time the agent worked since it was last counted to its task (set by the session, not the provider). */
      workedMs?: number
      /** Tokens the model wrote this turn. */
      tokens?: number
      /**
       * Tokens by kind for this turn. The provider leaves `usd` out: Claude reports cost only as a
       * running total for the conversation (`costTotal`), and the session turns it into this
       * turn's share (src/shared/usage.ts costDelta) before the turn is recorded.
       */
      usage?: TurnUsage
      /** `usage` is the conversation's running total, not this turn's own (Codex reports it so): the session takes the difference from the last one kept. */
      usageRunning?: boolean
      /** What the reply did to the agent's conversation, when the provider says (src/shared/saver.ts). */
      context?: import('@shared/saver').TurnContext
      /** The provider's running cost total for the whole conversation, in US dollars, when it reports one. */
      costTotal?: number
      /** Set when the turn changed files and the provider can put them back. */
      checkpoint?: string
      /** Why it failed, when we can tell. */
      reason?: 'limit' | 'auth' | 'other'
      error?: string
      /** Steered words this turn is not known to have read. The server may have seen a follow-up before the connection broke. */
      missed?: string[]
      /** A reply may already have taken effect. Never send a second copy automatically. */
      noReplay?: boolean
    }
  /** The provider acknowledged the follow-up. This cannot prove the model followed it. */
  | { type: 'steered'; ref: string }
  | { type: 'steer-unconfirmed'; ref: string }
  /** The conversation was summarised to make room: tokens before, and after when the program says. */
  | { type: 'summarised'; trigger: 'auto' | 'manual'; pre: number; post?: number }
  | { type: 'exit'; error?: string }

/** A step an agent's program is about to take, as that program names it. */
export interface BeforeCall { tool: string; input: unknown; cwd?: string; shell?: 'sh' | 'ps'; signal: AbortSignal }
/**
 * Null: it goes on as always. `no`: it is not taken, and the agent hears why. `asked`: the person has just said yes to
 * exactly this. `tell`: words for the agent beside the step, which goes on.
 */
export type BeforeAnswer = { no: string; asked?: undefined; tell?: undefined } | { asked?: true; tell?: string; no?: undefined } | null

export interface RuntimeHost {
  /** Sample once per turn. A cached runtime may serve multiple turns. */
  reviewCheckpoints?(): boolean
  reviewActivity?(step: import('@shared/review-progress').ReviewActivity): void
  emit(ev: RuntimeEvent): void
  /**
   * `auto` is set when nobody was asked: at Full access the step was decided at once by a second
   * model (src/main/fullaccess.ts). A refusal's reason is then in `note`, written for the agent.
   */
  /** `auto`: nobody was asked. `left`: turned down because the person wants no questions, and on their list. */
  askPermission(ask: PermissionAsk): Promise<{ decision: PermissionDecision; note?: string; auto?: boolean; left?: boolean }>
  askQuestion(questions: QuestionSpec[], signal: AbortSignal): Promise<Record<string, string> | null>
  /**
   * A foreground shell command is about to run and will be waited for `timeoutMs`. Words back hold it, once
   * a turn: it usually takes longer here (src/shared/command-times.ts).
   */
  slowCommand?(command: string, timeoutMs: number): string | undefined
  /** Answers once there is room on the drives this work writes to; words back when there still is none after hours (src/main/storage/hold.ts). */
  untilRoom?(signal: AbortSignal): Promise<string | undefined>
  /** The agent's own shell is about to run a command. Words back turn it away: it belongs in the team's `run` tool (src/main/engine). */
  shell?(call: { command: string; background: boolean; timeoutMs?: number }): string | undefined
  /** Asked before a command, a file change or a connector's tool, at every access level (src/main/safe/guard.ts). */
  before?(call: BeforeCall): Promise<BeforeAnswer>
  /** Steps of its own program are done. Words for the agent about them, or '' (src/main/after-step.ts). */
  after?(calls: import('../after-step').AfterCall[], signal?: AbortSignal): Promise<string>
  /** What a tool gave back, without the keys of the app's safe that are in it. Undefined: there is none (src/main/keys). */
  clean?(value: unknown): unknown
}

/** What a tool hands back: words, and sometimes pictures for the model to look at. */
export interface ToolOutput {
  text: string
  images?: { data: string; mime: string }[]
  /** Real sound, sent as MCP audio blocks (base64 and its type). */
  audio?: { data: string; mime: string }[]
  isError?: boolean
}

/** A tool the team hub offers to an agent, independent of how it is delivered. */
export interface TeamTool {
  name: string
  description: string
  schema: z.ZodRawShape
  /** Seldom needed: an agent whose program can look tools up begins with its name only (src/main/fewer-tools.ts). */
  rare?: boolean
  /** For the agent's program itself, never shown to the model (src/main/providers/codex.ts codexHooks). */
  appOnly?: boolean
  run(args: Record<string, unknown>, signal?: AbortSignal): Promise<string | ToolOutput>
}

export const toolText = (r: string | ToolOutput): string => (typeof r === 'string' ? r : r.text)

/** Tool output in the shape agents expect: text first, then any pictures, then any sound. */
export function toolContent(r: string | ToolOutput): { content: ({ type: 'text'; text: string } | { type: 'image' | 'audio'; data: string; mimeType: string })[]; isError?: boolean } {
  if (typeof r === 'string') return { content: [{ type: 'text', text: r }] }
  return {
    content: [
      { type: 'text', text: r.text },
      ...(r.images || []).map((i) => ({ type: 'image' as const, data: i.data, mimeType: i.mime })),
      ...(r.audio || []).map((a) => ({ type: 'audio' as const, data: a.data, mimeType: a.mime })),
    ],
    ...(r.isError ? { isError: true } : {}),
  }
}

export interface RuntimeOptions {
  account: Account
  /** Resolved config folder, or null for the provider default. */
  configDir: string | null
  cwd: string
  permission: PermissionLevel
  /** The model and effort for this run. null means the account's own default. */
  model?: string | null
  /** What the account runs when no model is chosen, when that is known. Only for showing it. */
  defaultModel?: string
  effort?: string | null
  /** The speed this account runs at: one of the chosen model's `speeds` (ModelOption). null or absent is the provider's standard speed. */
  speed?: string | null
  /** Folders besides the working one that the agent may read and write (the knowledge vault). */
  extraDirs?: string[]
  /** Where what it starts puts temporary files (src/main/storage/temp.ts). Absent: the computer's own temp folder. */
  temp?: string
  /** The accounts' own folders, with their sign-ins and settings: nothing there is changed without asking. */
  accountDirs?: string[]
  resumeId?: string
  /** Outside services, by name, in the shape this provider takes them. */
  connectors?: Record<string, Record<string, unknown>>
  /** Services the account's own program would load by itself, left closed until somebody names one (src/main/shelf.ts). */
  shelved?: { deny: string[]; cloud: boolean }
  /** Carry the resumed conversation on in a copy of its own, leaving the original as it is. */
  forkSession?: boolean
  /** Role and team briefing appended to the agent's own instructions. */
  direct?: boolean
  /** Self-contained response, no connectors or actions. The prompt sets the output format. */
  jsonOnly?: boolean
  briefing: string
  /**
   * For a resumed conversation: false when the briefing has changed since it was last given
   * (a new role, a new team), so a provider that sends it as a message sends it again.
   */
  briefed?: boolean
  /** The briefing holds for this one reply, inside a conversation that keeps the one it has (a quick answer, words only). */
  passing?: boolean
  tools: TeamTool[]
  executable?: string | null
  /** URL of the local team-tools endpoint, for providers that reach tools over HTTP. */
  toolsUrl?: string
  /** Where ChatGPT's program asks before each step (RuntimeHost.before), as `toolsUrl` is where it finds the team's tools. */
  beforeUrl?: string
  geminiRelay?: string
  /** Ask the provider to predict the person's next message after each reply. */
  suggestions?: boolean
  /** Demo only: when the account's allowance is used up, so a scripted turn fails as a real one would. */
  outUntil?: () => number | null
  /**
   * Set only for a run nobody is watching (src/main/guard.ts). The provider then runs under its
   * strictest settings and asks nobody: every tool call it can see first goes through `check`.
   */
  guard?: ToolGate
  /** Long output in short form, and what matters handed back after a summary (src/main/saver). Absent: neither. */
  saver?: import('../saver/claude-hooks').SaverHost
  /** Claude Code's own notes for this folder are in the team's memory, so it need not carry them too. */
  ownNotes?: boolean
  /**
   * A question on the side (src/main/side.ts): with `resumeId` and `forkSession` it carries on a copy of that conversation.
   * It may only read, whatever the chat's access level, and nothing of it is kept by the provider's program.
   * `tools`: the team tools it may use. `web`: whether it may look things up. `within`: the only folders it may read files in.
   */
  side?: { tools: ReadonlySet<string>; web: boolean; within?: string[] }
  host: RuntimeHost
}

/** What a provider is handed for an unattended run: the check each tool call passes, and what the run may have at all. */
export interface ToolGate {
  /** Decides one tool call before it runs. `allow: false` comes with what to tell the agent. Never throws. */
  check(tool: string, input: unknown): Promise<{ allow: boolean; message?: string }>
  /** Whether this run may have a shell tool at all: only where the provider keeps commands inside a sandbox of its own. */
  shell: boolean
  /** Whether sandboxed commands may reach the network. */
  network: boolean
}

export interface AgentRuntime {
  /** Start the program now, ahead of its first message. Calls no model. Runtimes with nothing to start leave it out. */
  prepare?(): void
  /** Current full review at transcript save time. Never creates a media grant. */
  reviewCheckpoint?(): import('@shared/review-progress').ReviewProgress | undefined
  /** Begin a turn. The caller guarantees the previous turn has ended. */
  send(input: TurnInput): void
  /** If true, use turn-local receipt IDs and wait for a separate acknowledgement. */
  readonly confirmsSteers?: boolean
  /** Give a running agent more outside services, between two of its steps. Resolves to what went wrong, or null. Absent where that takes a restart. */
  openServices?(more: Record<string, Record<string, unknown>>): Promise<string | null>
  /**
   * Words for the turn under way, from the person, while the agent works. The runtime gets them
   * into this same turn (between its steps, or by stopping at a safe point and carrying on at once
   * with them) and ends the turn only once they have been taken in. Returns false when no turn is
   * running, so the caller can line the message up for the next turn instead.
   */
  steer?(input: TurnInput): boolean
  /**
   * True where words given to `steer` while a step runs wait for that step to end and cut nothing short (Claude Code,
   * and ChatGPT over its live connection). Absent where the running step is stopped to take them in (one ChatGPT program
   * per reply): there the app's own words wait until no step is running.
   */
  readonly steersAtStep?: boolean
  interrupt(): Promise<void>
  /**
   * Whether the program still answers, asked without calling a model, within `ms`. Undefined when it cannot be
   * asked just now. Runtimes with no such question leave it out; a silent one is then left alone.
   */
  answers?(ms: number): Promise<boolean | undefined>
  /**
   * The person asked for offline work while this turn runs: native media (video review, sound) ends for the rest of
   * the turn at once, and nothing steered in later in the same turn can reopen it. Runtimes without native media
   * need not implement it.
   */
  revokeMedia?(why: string): void
  setPermission(level: PermissionLevel): Promise<void>
  /** Lets the agent go on at once while this step of it (a command, a helper) runs on in the background. False: not possible, or it is over. */
  setAside?(step: string): Promise<boolean>
  /** Ends one thing the agent started: `job` of the background list, or a step still under way. */
  endJob?(id: string): Promise<boolean>
  /** Puts files back to how they were before the turn a checkpoint belongs to. */
  rewind?(checkpoint: string, apply: boolean): Promise<RewindPreview>
  dispose(): void
}
