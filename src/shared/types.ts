import type { TurnUsage, UsageTotal } from './usage'
import type { ParallelAcceptance, ParallelClaim, ParallelInspection, ParallelPreview } from './parallel'
import type { CortexUndoResult, CortexAcceptResult, CortexActivity, CortexDiagnosis, CortexTumor, CortexTumorAction, CortexTumorResult, CortexGraphData, CortexHit, CortexLibraryInfo, CortexNote, CortexNoteRow, CortexRelated, CortexResortOptions, CortexResortReport, CortexResortProgress, CortexDiagnoseProgress, CortexSaveResult, CortexTreeNode, ReviewItem } from './cortex-types'
import type { JobApi, JobEvent } from './job'
import type { WishApi } from './wishes'
import type { KeyMethods } from './keys'
import type { RunningApi, RunningEvent } from './running'
import type { OperatorBridge, OperatorHubEvent } from './operator-ui'
import type { TaskLimits } from './runaway'
import type { CortexImportAsk, CortexImportEvent, CortexImportPreview, CortexImportResult, CortexImportStatus, CortexImportVerify, CortexLibraryRecord, DetectedVault } from './cortex-import-types'
// Types shared by the main process, the preload bridge and the renderer.

import type { ConnectorInput, ConnectorTest, ConnectorView, FoundConnector } from './connectors'

/** 'operator' is the Operator teammate (src/shared/operator-ui.ts): no sign-in, it runs on its own engine. */
export type Provider = 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'operator'

export const PROVIDER_NAMES: Record<Provider, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok', operator: 'Operator' }

/** Providers whose program is only used while a person is there: their own limits on what a tool may do cannot be checked from here. */
export const attendedOnly = (provider: string | undefined): boolean => provider === 'gemini' || provider === 'grok'

export type AccentKey = 'clay' | 'violet' | 'teal' | 'blue' | 'amber' | 'rose' | 'green' | 'slate'
export const ACCENTS: AccentKey[] = ['clay', 'violet', 'teal', 'blue', 'amber', 'rose', 'green', 'slate']

/** How much an agent may do without asking. Maps onto each provider's own modes. */
export type PermissionLevel = 'ask' | 'edits' | 'auto' | 'full'

export interface Account {
  id: string
  name: string
  provider: Provider
  /** null means the provider's default profile (Grok: ~/.grok). Gemini uses the active Antigravity CLI sign-in. */
  configDir: string | null
  accent: AccentKey
  /** null means "whatever this account is set to use". */
  model: string | null
  effort: string | null
  /** What this teammate is best used for, in the user's words. The lead sees it. */
  role?: string | null
  enabled: boolean
  createdAt: number
  /**
   * Set on an agent that another agent started inside one chat. It is not an account of its
   * own: it works on `base`'s sign-in and allowance, and exists only in that chat.
   */
  spawned?: SpawnInfo
}

export interface SpawnInfo {
  /** A copy of the lead's own conversation that makes one part of its work, and goes when that is in (src/main/split.ts). */
  copy?: boolean
  /** Permanent binding for a person-reviewed parallel assignment. */
  parallel?: boolean
  chatId: string
  /** The account whose sign-in and allowance it uses. */
  base: string
  /** Who started it: an account id, or another spawned agent's id. */
  by: string
  /** 1 for an agent the lead started, 2 for a sub-agent started by one of those. */
  depth: number
  at: number
  /** Sent home: it no longer takes work, but what it did stays readable. */
  gone?: boolean
  /** Moved to another account while it was not working (to share the work evenly); it is told with its next turn. */
  moved?: { from: string }
}

/** The account an agent's sign-in, allowance and status belong to. */
export const baseOf = (a: Pick<Account, 'id' | 'spawned'>): string => a.spawned?.base || a.id

export interface ModelOption {
  value: string
  /** The provider's current target of an alias. The saved selection remains the alias. */
  resolvedModel?: string
  inputModalities?: string[]
  label: string
  description?: string
  efforts?: string[]
  /** The effort the provider uses when none is chosen. */
  defaultEffort?: string
  /** The model the provider picks when none is chosen. */
  isDefault?: boolean
  /** The faster speeds this account may run the model at, as the provider lists them. Absent: standard speed only. */
  speeds?: SpeedOption[]
}

/** A speed tier of a model. The same model and quality, sooner, for more of the plan's allowance or for money. */
export interface SpeedOption {
  /** The provider's own id, handed back to it as it is. */
  id: string
  name: string
  description?: string
  /** Paid with money beyond the plan (Claude's usage credits), so it is never chosen without the person's own yes. */
  extra?: boolean
}

/** A slash command or skill the account's agent understands, e.g. /review. */
export interface CommandInfo {
  name: string
  description: string
  hint?: string
}

export interface AccountStatus {
  accountId: string
  state: 'checking' | 'ready' | 'signed-out' | 'error'
  email?: string
  plan?: string
  /** How this sign-in pays, when it says so: with a plan, or by use through the API (src/shared/billing.ts). */
  pays?: import('./billing').Pays
  organization?: string
  error?: string
  models?: ModelOption[]
  commands?: CommandInfo[]
  checkedAt: number
}

export interface UsageWindow {
  /** 0..1 */
  utilization: number
  /** epoch ms */
  resetsAt: number | null
  status?: 'allowed' | 'allowed_warning' | 'rejected'
}

/** A limit reset an account holds and can use when it chooses (not the refill the clock brings). */
export interface LimitReset {
  /** What it restores, in the provider's words: "Full reset (Weekly + 5 hr)". */
  label: string
  count: number
  /** epoch ms; null when it does not expire. */
  expiresAt: number | null
}

/**
 * The resets an account holds. 'listed' has the items (possibly none); 'not-reported' means the provider does
 * not tell apps like this one, so the person has to look (`where`). See src/shared/resets.ts.
 */
export interface AccountResets {
  state: 'listed' | 'not-reported'
  items: LimitReset[]
  total: number
  where?: string
}

/** What Google said when asked for the Gemini allowance (src/shared/gemini-usage.ts). */
export interface GeminiAllowance {
  /** 'read': the bars are Google's numbers. 'words': it answered, but not with numbers that can be read for sure.
   * 'not-offered': this version of its CLI does not tell apps. */
  state: 'read' | 'words' | 'not-offered' | 'signed-out' | 'failed'
  text?: string
  /** Its numbers, for 'read'. A limit it did not name is not there, whatever an earlier answer said. */
  session?: UsageWindow
  weekly?: UsageWindow
  at: number
}

export interface AccountUsage {
  accountId: string
  session?: UsageWindow
  weekly?: UsageWindow
  scoped?: { label: string; utilization: number; resetsAt: number | null }[]
  resets?: AccountResets
  /** ChatGPT: whether the account holds credits that pay once the allowance is used. Absent: not read. */
  credits?: boolean
  updatedAt: number
  /** Where the account stands, worked out by the app from the windows above (see shared/failover.ts). */
  supply?: Supply
}

/**
 * Whether an account can take work: 'ok', 'low' (close to the end of its session or weekly
 * window, so new work goes elsewhere while others have room) or 'out' (used up until `until`).
 */
export interface Supply {
  state: 'ok' | 'low' | 'out'
  /** When the window that decides this refills, when known. */
  until: number | null
  window?: 'session' | 'weekly'
}

export interface Placement {
  next?: string
  rows: { id: string; reason: string; open: boolean }[]
}

/**
 * A lead that ran out (or was about to) and the teammate who took over by itself. Kept on the
 * chat until the lead changes again, so the window can say "covered by" and offer to hand back.
 */
export interface Cover {
  from: string
  to: string
  at: number
  why: 'out' | 'low'
  /** When the old lead's allowance refills, when known. */
  until: number | null
  /** The old lead has allowance again: the handover row offers to hand back. */
  back?: boolean
  /** The handover row in the new lead's transcript. */
  itemId: string
}

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  leadId: string | null
  defaultPermission: PermissionLevel
  defaultCwd: string | null
  claudePath: string | null
  /** Only the standard user installation, and only after an explicit opt-in. */
  autoUpdateClaude?: boolean
  onboarded: boolean
  memoryEnabled: boolean
  /** Memory with receipts: after a chat goes quiet, one short look back on the lightest model proposes notes, each resting on an exact quote. */
  memoryReview?: boolean
  /** At most this many of those looks a day. */
  memoryReviewsPerDay?: number
  /** Limits on one task: repeated failing calls or edits, failures in a row, steps, minutes, cost (src/shared/runaway.ts). Missing values use the defaults there. */
  taskLimits?: Partial<TaskLimits>
  smartTitles: boolean
  notifications: boolean
  /** A soft sound with a notice: one for finished work, one for when it needs you. Unset: on. */
  sounds?: boolean
  /** The daily limits on work nobody is watching (watches, memory reviews). Unset: DEFAULT_CAPS in watches.ts. */
  unattended?: import('./watches').UnattendedCaps
  /** Even at Full access, ask before the Operator spends money or sends messages in the person's name. Both on unless turned off. */
  fullAccessAsk?: import('./fullaccess').FullAccessAsk
  sidebarCollapsed: boolean
  launchAnimation?: boolean
  launchSound?: boolean
  /** The Team list in the sidebar is folded to one row of lights. */
  teamCollapsed?: boolean
  /** Offer a likely next message after each reply. */
  suggestions: boolean
  /** The activity panel beside the chat. */
  inspector: boolean
  /** Closing the window keeps the team running in the tray. */
  keepRunning: boolean
  /** Work and its result open beside the chat by themselves when there is room. Absent is on. */
  autoStage?: boolean
  /** At the end of a job the files, the code and the checks stand open in the answer instead of behind one line. Absent is off. */
  showDetails?: boolean
  /** Ctrl+Shift+Space brings the window up from anywhere. */
  globalHotkey: boolean
  launchAtLogin: boolean
  /** Agents may use the built-in web browser. */
  browser: boolean
  /** Agents may use this computer's screen, mouse and keyboard: never, after asking in each chat, or freely. */
  computer: 'off' | 'ask' | 'on'
  /**
   * Agents may use the person's own Brave (or another Chromium browser) through the Ensemble extension:
   * never, after asking in each chat and before acting on each new site, or freely.
   */
  yourBrowser: 'off' | 'ask' | 'on'
  /** The folder of notes the team reads before work and writes what it learns into. null means none. */
  vaultPath: string | null
  /** When the team writes to the vault: only when asked, or on its own after substantial work. */
  vaultNotes: 'ask' | 'auto'
  /** Search the vault by meaning as well as by words. It downloads a small language model once (about 120 MB). Default on. */
  vaultSemantic?: boolean
  /** A monthly cost the user does not want to pass, in US dollars at API prices; the usage page warns near it. Null or 0: none. */
  monthlyBudgetUsd?: number | null
  /** What an account's plan costs a month in US dollars, by account id, where the person set their own figure (seats, regions and tax differ). Absent or null: the price table's figure. */
  planPrices?: Record<string, number | null>

  /** Cortex libraries made by a finished, verified transfer from Obsidian. Recording one does not change vaultPath: that is the user's choice. */
  cortexLibraries?: CortexLibraryRecord[]
  /** Obsidian vaults the user asked not to be asked about again (their paths, lowercased). */
  cortexImportDismissed?: string[]
  /**
   * Spend as little allowance as possible on the team talking among itself: a note waits a moment for
   * the reader's next piece of work, quick questions go to the teammate's lightest model.
   */
  lightTalk: boolean
  /**
   * Finished reports wait until everything handed out is back, or for 12 minutes, so the reader is woken fewer times.
   * Only when the person chose it. Absent, an idle reader is woken the moment a report is in.
   */
  holdReports?: boolean
  /**
   * Choose each agent's model from what its account can afford: the strongest model while
   * there is allowance to spare before it resets, a step down when it is running short.
   * An account with a model picked by hand is left alone.
   */
  smartModels: boolean
  /** Opt in to one automatic worker per free sign-in, keeping the lead's sign-in clear. */
  idleAccounts?: boolean
  /** A lighter reply for simple messages in Auto (on unless false), and, when true, activity questions answered without a provider. */
  quickReplies?: boolean
  /** Know which files a request is about, and give them along with it (on unless false). src/main/code. */
  projectMap?: boolean
  /** Keep copies of a chat's files, so what a request changed can be taken back (on unless false). src/main/undo. */
  keepUndo?: boolean
  /** Folders that are always kept, whatever a job is: files in them are copied before a change, and deleting there always asks. */
  keepFolders?: string[]
  /** Optionally include a numeric checkpoint in ordinary transcript saves during full native reviews. */
  reviewCheckpoints?: boolean
  /** Opt-in per new assignment. Persist transitions before dispatch and reconcile uncertain results explicitly. */
  protectedHandoffs?: boolean
  /** Ask before starting one group of independent work in a clean repository. */
  parallelWork?: boolean
  /** How many extra agents the team may start in one chat. 0 means none, -1 lets the app decide from the allowance left. */
  maxAgents: number
  /** How many agents any one agent may start. */
  maxPerAgent: number
  /**
   * How models are chosen further down the team. 'auto': the lead gets the strongest model
   * the allowance allows, those it hands work to a step down, their sub-agents a step further,
   * adjusted by what the team has learned. 'saver': one step cheaper again. 'quality': no steps down.
   */
  economy: 'saver' | 'auto' | 'quality'
  /** Look in the vault for notes that bear on each new request and task, and put them in front of the agent. */
  recall: boolean
  /** Keep a note in the vault of every substantial chat: what was asked, what came of it, what was decided. */
  chatNotes: boolean
  /** How many times the lead is sent back to a goal before the app stops and asks. */
  goalRounds: number
  /** Who says a goal is met: a fresh checker that did not do the work, or the lead's own word. */
  goalCheck: GoalCheck
  /**
   * When an account runs out of usage (or is about to), the work moves on by itself: the best
   * placed teammate takes over as lead, tasks move, started agents move to an account with room.
   * Off: the lead is only offered a switch, as before.
   */
  handover: boolean
  /** Tell an agent that goes in circles to step back, and get someone else in when it goes on (src/shared/circles.ts). Unset: on. */
  noticeCircles?: boolean
  /** Each coding task in a git repository gets a worktree and branch of its own, reviewed before it is merged. Unset: on. */
  worktrees?: boolean
  /** Where task worktrees go. Unset: next to the project folder. */
  worktreeRoot?: string | null
  /** Clean up finished work copies by themselves after 7, 14 or 30 days without use. Null: never. Unset: nobody has agreed to it yet, so never. */
  cleanWorkCopies?: number | null
  /** Phone and remote: a small server on the local network a paired phone can reach. Off until switched on. */
  remote: boolean
  /** Voice in the message box: the language spoken (the speech model's name for it) and whether a few spoken commands act. Unset: English, commands on. */
  voice?: { language: string; commands: boolean }
  /** The version of the app this data was last opened with. A different one means an update was installed. */
  version?: string
}

/** What the team has learned about one model family. */
export interface ModelRecord {
  family: string
  tier: 'top' | 'strong' | 'mid' | 'light'
  done: number
  failed: number
  /** Ratings from whoever handed the work out. */
  enough: number
  weak: number
  more: number
  updatedAt: number
  /** The same ratings, split by the kind of work, so a model can be right for one kind and not another. */
  kinds?: Record<string, { enough: number; weak: number; more: number }>
}

/** A named group of chats in the sidebar. */
export interface Folder {
  id: string
  name: string
  collapsed?: boolean
  order: number
  /** The Claude Code section it was made from, so importing again adds to it instead of making a second one. */
  source?: string
  /** What every agent in this folder's chats is told, in the user's words, like a project's instructions. */
  instructions?: string
}

export interface Chat {
  /** This chat includes protected assignments and needs to be checked even after a long absence. */
  protectedHistory?: boolean
  id: string
  title: string
  /** A request to keep video work offline carries over to follow-ups and helpers. */
  videoOffline?: boolean
  /** Set on a chat a watch started for a finding: the work in it is unattended. */
  watchId?: string
  /** The wish from the person's list this chat works on, until they take it or throw it away (src/shared/wishes.ts). */
  wish?: string
  titleLocked?: boolean
  cwd: string
  createdAt: number
  updatedAt: number
  /** When the person last wrote in it: its place in the list. What agents do meanwhile moves nothing. */
  askedAt?: number
  permission: PermissionLevel
  /** Where the lead started when its model was left to the app, and whether it stepped up since (src/shared/lead-model.ts). */
  leadOn?: import('./lead-model').LeadStart
  /** Why nothing in its folder can be put back as a whole, once the person has been told (src/main/safe). */
  noWayBack?: string
  pinned?: boolean
  /** In a shared project (joined by a code): its name, who else is in it, and whether it is connected. */
  shared?: import('./rooms').ChatShared
  /** Whether other people were ever in it; it stays true after sharing stops. Absent: a chat from before this was kept, so nobody knows. */
  everShared?: boolean
  snippet?: string
  /** "You decide": the app answers questions that can be changed later by itself, and lists what it chose. */
  youDecide?: true
  /** "You decide" was on in this chat and was taken back: the agents are told once more that they may ask. */
  asksAgain?: true
  /** Who leads this chat, when it is not the team's usual lead. */
  leadId?: string | null
  /** Set when the lead changed mid-chat. The new lead is caught up with its next message. */
  handoff?: { from: string; reason: 'limit' | 'manual'; /** Tasks the new lead itself was on, now part of leading. */ own?: string[]; /** Leads before that one whose successor never got to answer, oldest first. */ also?: string[]; /** Nothing of it reached the new lead yet, so theirs is told too. */ again?: true } | null
  /** The same, from when the new lead was told until its first reply is done: told again if the app ends in between (10.0). */
  leadIn?: Chat['handoff']
  /** Set when a teammate took over as lead by itself because the lead ran out of usage. */
  cover?: Cover | null
  /**
   * Set when the app was closed, or crashed, while this chat's team was working: what was cut
   * short, so it can be picked up again. `told` means the lead has already been told.
   */
  recovery?: { at: number; tasks: string[]; agents: string[]; told?: boolean } | null
  /**
   * Provider-side session ids, so every agent can pick the conversation back up. `fork` means
   * the conversation belongs to something else (Claude Code) and is carried on in a copy.
   */
  /** brief: a fingerprint of the briefing the conversation was last given, so a changed one is given again. */
  /** costBase: the conversation's running cost total the provider last reported, so the next turn's cost is the difference (src/shared/usage.ts costDelta). */
  sessions: Record<string, { providerSessionId?: string; fork?: boolean; brief?: string; /** When this conversation was last shortened to a summary: what was said before is then the past for its agent. */ summarised?: number; /** The outside services open in this conversation (src/main/shelf.ts). Absent: it began before 10.0, with all of them. */ services?: string[]; costBase?: number; /** The conversation's running token total the provider last reported (Codex), so the next turn's usage is the difference. */ usageBase?: TurnUsage }>
  /** What every turn in this chat used, added up. */
  usage?: UsageTotal
  /** The folder it is filed under. Absent or null means none. */
  folderId?: string | null
  /** The chat's own note in the vault, once one has been written, relative to the vault. */
  memoryNote?: string
  /** Agents that were started inside this chat by the lead or by a teammate. */
  agents?: Account[]
  /**
   * Set on a chat begun in another app on this computer. `app` is its name for the person. `resumed` means the lead picks up the very same
   * conversation; otherwise it is told what was said, once, with the first message (`told`).
   */
  imported?: { from: ImportFrom; app?: string; sessionId: string; resumed: boolean; told?: boolean; at: number }
  /** What the team keeps working towards in this chat until it is met, when one was set. */
  goal?: Goal | null
  /** Messages that repeat by themselves in this chat. */
  loops?: Loop[]
  /**
   * Ultra is on for this chat: every message sent with no other mode goes as 'ultra' (many agents,
   * the strongest models, full effort). It stays on until it is turned off. '/gocrazy' needs it.
   */
  ultra?: boolean
  /** False: tasks in this chat work in the project folder, without worktrees of their own. */
  worktrees?: boolean
  /** How quickly the team's models answer in this chat. Absent: the providers' standard speed. */
  pace?: Pace
  /** While work is under way: what is done and left, and what it waits for (src/main/standing.ts). Every screen reads this one. */
  standing?: import('./standing').Standing
  /** The time the person gave for the work in hand, when they gave one. It stays, with how it ended, until the next one. */
  timeBox?: TimeBox
  /** What the app sent the lead back for by itself, and how that stands (src/main/repair.ts). */
  repair?: Repair
  /** The request under way: since when, and how long ones like it usually take when enough is known (src/shared/pace.ts). Set by the app; gone when it ends. */
  expect?: import('./pace').Expect
  /** Finished work that waits for the person's review in copies of its own: how many, and when the last of it finished. Set by the app. */
  toReview?: { n: number; at: number }
  /**
   * True while the lead works in Go crazy: a Go crazy run under way, or a goal set in Go crazy that
   * is not over yet. Set by the app; arrives with the usual `chat` event.
   */
  crazy?: boolean
}

/**
 * 'fast': every agent whose model has a faster speed inside its plan uses the first step up. 'fastest': the quickest one
 * its plan includes. A speed paid for with money beyond the plan (SpeedOption.extra) is never chosen by this.
 */
export type Pace = 'fast' | 'fastest'

/** "Ready in about 20 minutes": the time the person gave for a piece of work. The app keeps an eye on it with the team. */
export interface TimeBox {
  /** When the time started, and when the work should be ready. */
  from: number
  at: number
  /** The message it came with (its row in the lead's transcript), when it came with one. */
  itemId?: string
  /** How it ended: the lead delivered in time ('met') or after it ('late'), or the person took the limit off ('cleared'). */
  ended?: 'met' | 'late' | 'cleared'
  endedAt?: number
  /** The lead is not set going by the end of the time: it was once already ('told'), or the person stopped it and has not spoken since. */
  hush?: 'told' | 'stopped'
}

/** The app sends the lead back when a request left something failed behind, before it is called done. */
export interface Repair {
  id: string
  /** 'active' while it is at it. 'met': repaired. 'stopped': it ended with something open. 'paused': the person stopped it, or the app closed. */
  state: 'active' | 'met' | 'stopped' | 'paused'
  /** When the request began, and the messages it is there for. */
  from: number
  cause: string[]
  /** Whose transcript its row is in, and which row. */
  by: string
  row: string
  round: number
  /** What is still open, by key. */
  keys?: string[]
  /** What it waits for. */
  wait?: 'allowance' | 'retry' | 'lead'
  /** The way was changed once, and whom or what that brought in. */
  anew?: boolean
  fresh?: string
  /** When and how it ended, and the words of its row. */
  at?: number
  how?: 'repaired' | 'alone' | 'checked' | 'changed' | 'luck' | 'before' | 'stuck' | 'blocked' | 'stopped' | 'closed' | 'time'
  title?: string
  text?: string
  /** The person let it be. */
  left?: boolean
}

// ───────────── goals, loops and ways of working ─────────────

/**
 * How the lead goes about one message.
 * 'chat': the lead decides. 'quick': the lead answers alone, no handoffs. 'plan': a plan first,
 * work starts once the user approves it. 'thorough': the whole team from the start, and a fresh
 * reviewer before the answer. 'council': every model answers on its own and the lead compares
 * them. 'research': angles, sources, and a check of the claims. 'ultra': a staged pipeline of many
 * agents on the strongest models at full effort (scouts, builders, judges, refinement), spending
 * allowance freely. 'gocrazy': ultra at full scale; only allowed while the chat's Ultra is on.
 */
export type WorkMode = 'chat' | 'quick' | 'direct' | 'plan' | 'thorough' | 'council' | 'research' | 'ultra' | 'gocrazy'
export const WORK_MODES: WorkMode[] = ['chat', 'quick', 'direct', 'plan', 'thorough', 'council', 'research', 'ultra', 'gocrazy']

export type GoalCheck = 'fresh' | 'self'

/**
 * 'active': being worked on. 'paused': waits for the user to resume it. 'met': done, and checked.
 * 'blocked': the lead needs something only the user can give. 'stopped': ended without being met
 * (the user stopped it, or it ran out of rounds or time).
 */
export type GoalStatus = 'active' | 'paused' | 'met' | 'blocked' | 'stopped'

/** Something the team keeps working on until it is done: after each reply the app checks, and sends the lead back if it is not. */
export interface Goal {
  id: string
  /** The person's messages it is there for (Hub.causeOf). Absent: nobody's, or from before this was kept. */
  cause?: string[]
  /** What is to be achieved, in the user's words. */
  text: string
  /** How to tell it is done, when the user said. */
  doneWhen?: string
  status: GoalStatus
  /** How many times the lead has been sent back to it so far. 0 while the first reply is under way. */
  round: number
  /** After this many rounds the app stops and asks. */
  maxRounds: number
  /** Stop at this time whatever the state. Epoch ms. */
  deadline?: number | null
  check: GoalCheck
  createdAt: number
  endedAt?: number
  /** Why it stands where it stands: the latest verdict, what is missing, or why it stopped. */
  note?: string
  /** One line for each check made so far, oldest first. */
  log: { round: number; ts: number; met: boolean; note: string }[]
  /** A check is being made right now. */
  checking?: boolean
  /**
   * What an active goal is waiting for, when it is not the lead's own reply: 'team' (work the team
   * still has under way), 'retry' (a reply failed and is tried again shortly). On a paused goal,
   * 'allowance': it carries on by itself when the lead's usage allowance is back.
   */
  waiting?: 'team' | 'retry' | 'allowance' | null
  /**
   * The way of working the goal was set in, when it was Ultra or Go crazy: every round runs that
   * way (its note, its cap and depth) until the goal ends.
   */
  mode?: WorkMode
}

export interface GoalInput {
  text: string
  doneWhen?: string
  maxRounds?: number
  /** A time limit, in minutes from now. */
  minutes?: number | null
  check?: GoalCheck
  /** Set by the app: the way of working the goal keeps for every round (only 'ultra' or 'gocrazy' are kept). */
  mode?: WorkMode
}

/** 'more' gives a goal that ran out of rounds or time another batch and carries on. */
export type GoalAction = 'pause' | 'resume' | 'stop' | 'more'

/** A message that is sent again by itself: every so often, or whenever the agent says the next run is due. */
export interface Loop {
  id: string
  /** The person's messages it is there for (Hub.causeOf). Absent: nobody's, or from before this was kept. */
  cause?: string[]
  /** What is said to the agent each time. */
  prompt: string
  /** Who it is said to. An account or agent id; normally the lead. */
  to: string
  /** Milliseconds between the start of one run and the next. null: the agent sets the pace itself after each run. */
  every: number | null
  /** 'done' means it ended for good: it met its stop condition, ran out of runs, or the agent ended it. */
  status: 'active' | 'paused' | 'done'
  /** Runs started so far. */
  runs: number
  /** Stop after this many runs. null or absent: no limit. */
  maxRuns?: number | null
  /** Stop once this is true. The agent judges it after each run. */
  until?: string
  /** When the next run is due. Epoch ms. null while paused or done. */
  nextAt: number | null
  lastAt?: number
  /** A line on how the last run went. */
  last?: string
  /** Why it is paused or done, when the app or the agent did that. */
  note?: string
  /** A run is under way right now. */
  running?: boolean
  /** The model each run uses, when the user chose one. Absent: a mid-sized model (Sonnet on Claude, Sol on ChatGPT). */
  model?: string | null
  createdAt: number
}

export interface LoopInput {
  prompt: string
  /** Milliseconds between runs, at least 60000. null or absent: the agent paces itself. */
  every?: number | null
  maxRuns?: number | null
  until?: string
  /** Who runs it. Absent: the chat's lead. */
  to?: string
  /** Run once right away (the default), or wait one interval first. */
  startNow?: boolean
  /** The model each run uses. Absent: a mid-sized model, so a loop does not spend the strongest one. */
  model?: string | null
}

export type AgentPhase = 'idle' | 'starting' | 'thinking' | 'responding' | 'tool' | 'waiting' | 'error'

/** Timestamps are local receipt times. A tool heartbeat is kept separate from actual output. */
export type RunSignal = 'connected' | 'accepted' | 'thinking' | 'writing' | 'tool' | 'tool-end' | 'image' | 'status'

export interface AgentState {
  chatId: string
  accountId: string
  phase: AgentPhase
  /** Short present-tense line, e.g. "Reading src/app.ts". */
  activity?: string
  queued: number
  taskId?: string | null
  /** The person's messages the reply under way is there for (Hub.causeOf). */
  cause?: string[]
  model?: string
  turnStartedAt?: number
  /** Transient. Never written to the transcript or sent to a provider. */
  runId?: string
  requestedModel?: string
  requestedEffort?: string
  lastSignalAt?: number
  signalKind?: RunSignal
  reviewActivity?: import('./review-progress').ReviewActivity
  toolHeartbeatAt?: number
  resumedAt?: number
  pendingItemId?: string
  error?: string
  /** How full the agent's working memory is, in tokens. */
  context?: { used: number; max: number }
  /** A likely next message, offered in the message box. */
  suggestion?: string
  /** How many steps (tool calls) the reply in progress has taken so far. */
  steps?: number
  /** Why the app chose the model this agent is running, when it chose one. */
  modelWhy?: string
  /** Its reply has ended, but the work goes on: what it started itself (a command, a watch, a helper) and waits for. */
  waitsFor?: { what: string; since: number }[]
}

export interface Attachment {
  /** Explicit per-message permission for native video review on this account. */
  nativeVideoFor?: string
  /** Explicit one-message model choice. Only used with matching nativeVideoFor. */
  nativeVideoModel?: string
  /** Request sequential native audio and picture pages. Never grants upload permission. */
  nativeTimeline?: boolean
  /** Explicit per-message permission for this account's model to hear this sound file (src/shared/media.ts). */
  nativeAudioFor?: string
  /** Explicit one-message model choice for hearing it. Only used with matching nativeAudioFor. */
  nativeAudioModel?: string
  path: string
  name: string
  kind: 'image' | 'file'
  /** A whole folder: only shown differently, agents get its path like any file's. */
  folder?: boolean
}

/** A message on its way to another chat, kept by the main process until its draft is safe there (src/main/moves.ts). */
export interface OpenMove {
  id: string
  /** The chat it goes to. Null: a new one, in `cwd`. */
  to: string | null
  /** The folder of the chat it came from. */
  cwd: string
  text: string
  files: Attachment[]
}

/** What became of a message moved to another chat (hub.moveMessage). */
export interface MovedMessage extends OpenMove {
  /** 'unread': nobody had read it. 'stopped': the work it had set off was stopped. 'joined': what is under way is also there for something else, and goes on. 'over': its reply had ended. */
  how: 'unread' | 'stopped' | 'joined' | 'over'
  /** Parts handed to teammates because of it that were called off. */
  tasks: number
  /** Names of files that are no longer there. */
  missing: string[]
}

/** Clips put back for the message box (resumeClips, reuseClips, olderClips), in order. Never with an approval, and never with a time to restart at. */
export interface ResumedClips {
  files: { name: string; path: string; kind: 'file' }[]
  /** For each file, the clip of the earlier review it is (resumeClips only). */
  clips: { n: number }[]
  /** Clips that could not be put back, and why, in fixed words. 'finished since': a later review in this chat has all of it. */
  left: { n: number; why: 'not recorded' | 'changed or missing' | 'not found' | 'ambiguous' | 'finished since' }[]
}

export interface QuestionSpec {
  question: string
  header?: string
  multiSelect?: boolean
  options: { label: string; description?: string }[]
}

interface ItemBase {
  id: string
  ts: number
}

/**
 * On a request to the person that Ensemble closed on (src/shared/asks.ts): before they answered
 * ('waiting'), or right after a yes, before it is known what came of it ('answered'). The agent that
 * asked is gone, so it can be read but never answered. `done`: the work was picked up, or left.
 */
export interface AskCut {
  when: 'waiting' | 'answered'
  done?: boolean
}

/** One such request, as the offer to continue lists it. */
export interface AskLeft {
  who: string
  itemId: string
  ask: 'permission' | 'question' | 'signin'
  when: AskCut['when']
  title: string
  detail?: string
  answer?: string
}

export type Item =
  /** withdrawn: the user took it back before it started; it is not shown and was never sent.
   * unsent: the work was stopped while this waited its turn; the agent never read it, and nothing sends it again by itself.
   * work: sent from a Work move, with the app's record of the work. control: an answer given with a control in a reply (a choice, a form). */
  | (ItemBase & { kind: 'user'; text: string; /** The row this is a copy of, in the chat's earlier lead. */ copyOf?: string; /** Not read here before the lead changed: it went on to the next one, who has it now. */ passed?: true; /** Moves (src/main/moves.ts) that ended with this message. */ movedIn?: string[]; direct?: boolean; /** Spots in a page this message is about, with what should change. */ marks?: import('./preview').PageMarks; /** The person wants it ready by then (Chat.timeBox). Moves with the time while that work runs; 0 once the limit is off. */ readyBy?: number; scope?: import('./request-scope').RequestScope; inputOnly?: boolean; attachments?: Attachment[]; queued?: boolean; awaitingReply?: boolean; withdrawn?: boolean; /** Sent here by mistake and carried to another chat as a draft (chatId null: a new one). Always withdrawn too, so it is never run again here. */ moved?: { chatId: string | null; title: string; at: number; /** What became of the work here, in words. */ note: string; /** A reply here had begun on it: what followed was that message's work, not this chat's. */ ran?: boolean }; steered?: boolean; /** Stretches of the text they did not type (pasted, dropped, put in by the app): where each begins and how long it is. */ foreign?: [number, number][]; delivery?: 'pending' | 'unconfirmed' | 'confirmed'; unsent?: boolean; work?: boolean; control?: boolean; /** What they had set in live answers, which went along (src/shared/along.ts). */ along?: string[] })
  | (ItemBase & {
      kind: 'peer'
      from: string
      /** Given to a reply that has not ended: a restart gives it again. */
      awaitingReply?: boolean
      /** Not read here before the lead changed: it went on to the next one, and a restart does not give it here again. */
      passed?: true
      tag: 'message' | 'task' | 'result' | 'question'
      /** The person's messages its sender was at work on (Hub.causeOf). */
      cause?: string[]
      text: string
      taskId?: string
      title?: string
      status?: TaskStatus
      queued?: boolean
    })
  | (ItemBase & { kind: 'assistant'; text: string; streaming?: boolean })
  | (ItemBase & { kind: 'thinking'; text: string; streaming?: boolean; durationMs?: number })
  | (ItemBase & {
      kind: 'tool'
      name: string
      input?: unknown
      output?: string
      status: 'running' | 'done' | 'error'
      durationMs?: number
      /** The part of durationMs in which the model was still writing the step's input. The rest is the step itself. */
      wroteMs?: number
      /** What the step's command usually takes in this project, and when it really began (command-times.ts). */
      usual?: { mid: number; hi: number; atLeast?: boolean; from: number }
      images?: string[]
      parentId?: string
    })
  | (ItemBase & { kind: 'delegate'; taskId: string; to: string; title: string; brief: string })
  /** A new agent this one started in the chat. */
  | (ItemBase & { kind: 'spawn'; agentId: string; name: string; role: string; base: string })
  | (ItemBase & { kind: 'outgoing'; to: string; text: string })
  | (ItemBase & {
      /** A question put to a teammate, with the answer once it comes back. */
      kind: 'ask'
      to: string
      text: string
      status: 'waiting' | 'answered' | 'failed'
      answer?: string
      durationMs?: number
    })
  | (ItemBase & {
      kind: 'permission'
      requestId: string
      toolName: string
      title: string
      detail?: string
      /** What it would do, tried on a copy. Comes a moment after the question, or not at all. */
      would?: string
      input?: unknown
      canRemember?: boolean
      /** A one-shot review that can only be answered from the desktop social card. */
      social?: import('./social').SocialReview
      status: 'pending' | 'allowed' | 'always' | 'denied' | 'expired'
      /** Nobody answered, and the app did not wait: the choice that can be changed later, or left for the person. */
      decided?: 'default' | 'set-aside'
      /** Asked by the guard in a run nobody is watching: it covers this one call only, "always" is not offered, and it lapses at `expiresAt`. */
      unattended?: boolean
      expiresAt?: number
      /** Why it asks and what the run has touched, a line each, for the card. */
      risk?: string[]
      cut?: AskCut
    })
  | (ItemBase & {
      /** An agent needs the user to sign in to a site in its browser, and waits. */
      kind: 'signin'
      requestId: string
      site: string
      url: string
      why?: string
      status: 'pending' | 'done' | 'skipped' | 'expired'
      /** Nobody answered, and the app did not wait: the choice that can be changed later, or left for the person. */
      decided?: 'default' | 'set-aside'
      cut?: AskCut
    })
  | (ItemBase & {
      kind: 'question'
      requestId: string
      questions: QuestionSpec[]
      parallel?: ParallelPreview
      status: 'pending' | 'answered' | 'expired'
      /** Nobody answered, and the app did not wait: the choice that can be changed later, or left for the person. */
      decided?: 'default' | 'set-aside'
      answers?: Record<string, string>
      cut?: AskCut
    })
  /** A choice offered while the work goes on (src/shared/fork.ts). It never waits for the person, so it is not one of the asks. */
  | (ItemBase & { kind: 'fork' } & import('./fork').Fork)
  | (ItemBase & {
      kind: 'notice'
      level: 'info' | 'warn' | 'error'
      text: string
      /** A one-click way out of the problem the notice describes. */
      action?: { kind: 'switch-lead'; to: string; done?: boolean } | { kind: 'resume'; done?: boolean; asks?: AskLeft[]; left?: boolean }
      /** Work went from one agent or account to another: one calm line, with what went along behind a press (src/shared/handover.ts). */
      handover?: import('./handover').HandOver
      /** What was noted in the person's own words since they last wrote: the notes' ids. `earlier`: said before this version. */
      noted?: { ids: string[]; earlier?: true }
      /**
       * A native video review's checkpoint: per clip, what came back of pictures and sound, as bounded numbers
       * (src/shared/review-progress.ts). `text` keeps the 7.0.8 wording for older readers. Read only through
       * reviewProgress(), which drops anything that is not a number or a known state.
       */
      review?: import('./review-progress').ReviewProgress
    })
  | (ItemBase & {
      /**
       * Something the app did by itself for a goal or a loop: set it, checked it, sent the lead
       * back, ran it again, ended it. Shown as a slim card in the transcript.
       */
      kind: 'auto'
      of: 'goal' | 'loop' | 'repair'
      event: 'set' | 'check' | 'met' | 'blocked' | 'paused' | 'resumed' | 'stopped' | 'run' | 'done'
      /** The goal's or the loop's id. */
      ref: string
      /** One line, e.g. "Goal set" or "Check 2 of 12: not there yet". */
      title: string
      /** The detail: what is still missing, the loop's message, why it ended. */
      text?: string
      /** Which round or run this was, and out of how many when there is a limit. */
      round?: number
      max?: number
      /** A change of lead set this off: the hand-over line beside it says so already, so the window leaves this row out. */
      handed?: boolean
    })
  /** Something an agent made or found: a picture, or with `media` set, a sound or a video. */
  | (ItemBase & { kind: 'image'; path: string; caption?: string; media?: 'audio' | 'video' })
  | (ItemBase & {
      /** One thing an agent did in its browser or on the computer. */
      kind: 'screen'
      surface: ScreenKind
      action: string
      /** Past tense, e.g. "Clicked Sign in". */
      label: string
      status: 'running' | 'done' | 'error'
      /** Where it acted, as fractions of the screen's width and height. */
      x?: number
      y?: number
      /** A picture of the screen right after. */
      shot?: string
      url?: string
      error?: string
      durationMs?: number
    })
  | (ItemBase & {
      kind: 'turn'
      status: 'done' | 'interrupted' | 'error'
      durationMs: number
      steps?: number
      /** Tokens the model wrote this turn. */
      tokens?: number
      /** Tokens by kind and the provider's cost estimate for this turn (src/shared/usage.ts). */
      usage?: TurnUsage
      /** Present when the turn changed files and they can be put back. */
      checkpoint?: string
      /** Queued messages can appear before a preceding turn's closing row. */
      inputIds?: string[]
      /** Effort sent to the provider, when explicit. */
      requestedEffort?: string
      /** The model the reply ran on. */
      model?: string
      /** The app ran this reply light by itself (shared/simple.ts), and what kind of message it answered. */
      eased?: 'talk' | 'question' | 'followup'
      undone?: boolean
    })

export type ItemKind = Item['kind']

/** 'interrupted' means the app closed while the task was under way; it can be picked up again. */
export type TaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted'

export interface Task {
  /** The person's messages it is there for (Hub.causeOf). Absent: nobody's, or from before this was kept. */
  cause?: string[]
  parallel?: ParallelClaim
  /** An idempotency key digest and a per-dispatch generation. Never an account credential. */
  handoff?: {
    key?: string
    signature: string
    attempt: number
    /** A result on disk whose chat row may still be in transit. Never a request to run the model again. */
    pendingReport?: string
  }
  id: string
  chatId: string
  /** Which assignment this work belongs to, if delegated from a running task. */
  parentTaskId?: string
  title: string
  brief: string
  from: string
  to: string
  status: TaskStatus
  createdAt: number
  startedAt?: number
  finishedAt?: number
  result?: string
  /** Who had this first, when it was moved to someone else. */
  movedFrom?: string
  /** How many times it moved because its owner ran out of usage. */
  moves?: number
  /** The model and effort the lead asked for, when it chose them for this task. */
  model?: string
  modelLabel?: string
  effort?: string
  /** Tasks this one was lined up behind. It starts when they are done and is handed their reports. */
  after?: string[]
  /** Those of them that have not finished yet. Empty or absent once the task may start. */
  waitingOn?: string[]
  /** `waitingOn` in plain words for the window: who those tasks went to ("Scout 1 and Scout 2", "4 scouts"). Never task ids. */
  waitingFor?: string
  /** `after` in plain words for the window, the same way. */
  afterFor?: string
  /**
   * It is over, and nobody has read its report in a reply that ended well (10.0). Whatever comes between (a crash, a new
   * lead, an allowance that ran out), it is told until somebody has, and no job is ready before that.
   */
  unsaid?: true
  /** Started again after the agent's process died under it. This happens once. */
  retried?: boolean
  /** The user chose Leave it. Later update restarts must not offer this work again. */
  recoveryDismissed?: boolean
  /** The model the task actually ran on. */
  ranOn?: string
  /** What the turns of this task used, added up (src/shared/usage.ts). */
  usage?: UsageTotal
  /** Tool steps over all of the task's turns, for its limit (src/shared/runaway.ts). */
  steps?: number
  /** Time really worked on it over all of its turns and owners, for the same limit (src/shared/workclock.ts). Absent on tasks from before 9.0.1. */
  workedMs?: number
  /**
   * The owner was told, once, that the task is close to its limit (src/shared/limit-report.ts): when, what it was
   * told, and the steps taken by then. `past`: it was already over when its turn began, so it has a few steps to report.
   */
  nearLimit?: { to: string; at: number; what: string; steps: number; past?: boolean }
  /** The app stopped it: 'limit' (past a limit) or 'loop' (going round in circles). Its report is the app's own record. */
  stopped?: 'limit' | 'loop'
  /** What kind of work it is, worked out from its title and brief: research, code, review, writing, media, routine. */
  kind?: string
  /** Set when the app chose the model, not whoever handed the task out, with the reason. */
  modelWhy?: string
  /** Tried again on a stronger model after the cheaper one could not finish it. This happens once. */
  escalated?: boolean
  /** Nobody had allowance left: it starts by itself at this time. */
  parkedUntil?: number
  /** What whoever handed it out thought of the model for this job. */
  rated?: 'enough' | 'too_weak' | 'more_than_needed'
  /**
   * Whoever has this task handed parts of it to agents of their own and is waiting for them.
   * The task stays open until those are back and its owner has had the last word.
   */
  holding?: boolean
  /** Its own git worktree and branch, when it changes files in a repository (src/main/worktrees.ts). */
  worktree?: TaskWorktree
  /** Whoever handed it out said: true, give it a worktree even if it does not look like code; false, never. */
  worktreeWanted?: boolean
}

/** A task's own checkout of the repository, on a branch of its own, reviewed before it is merged back. */
export interface TaskWorktree {
  /** The worktree folder. */
  path: string
  /** The task's branch, task/<id>-<slug>. */
  branch: string
  /** The branch the work came from and goes back into. */
  base: string
  /** The base branch's commit when the worktree was made. */
  baseSha: string
  /** The top folder of the project checkout. */
  repo: string
  state: 'active' | 'merged' | 'discarded' | 'kept'
  createdAt: number
  /** When it was merged, set aside for manual use, or discarded. */
  closedAt?: number
  /** Its folder was cleaned up (src/main/copies.ts). The branch is still there, and Settings can bring the folder back. */
  cleanedAt?: number
  /** The merge commit. */
  mergeSha?: string
  /** A merge may already be in Git. Only reconcile it, never repeat it. */
  accepting?: ParallelAcceptance
  /** Rounds of "ask for changes" so far. */
  rounds?: number
  /** A copy of a folder without git: `repo` is the app's own store for it, and the work goes into the folder by itself (src/main/engine/plain.ts). */
  plain?: true
}

export interface WorktreeCommit {
  sha: string
  subject: string
  author: string
  at: number
}

/** What the review pane shows for a task's worktree. */
export interface WorktreeReview {
  parallel?: ParallelInspection
  path: string
  branch: string
  base: string
  /** The folder is still there. */
  exists: boolean
  /** Changed since the branch left the base: commits and uncommitted work together. */
  files: ChangedFile[]
  commits: WorktreeCommit[]
  /** Files changed but not committed yet (they are committed when merged). */
  uncommitted: number
  /** Commits the base branch has gained since. */
  behind: number
  /** Files that would conflict when merged; empty when it merges cleanly, null when git cannot tell. */
  conflicts: string[] | null
  freeGb: number | null
  /** The drive is getting full. */
  lowDisk: boolean
}

export interface MemoryNote {
  id: string
  title: string
  body: string
  /** 'you' or an account id. */
  author: string
  createdAt: number
  updatedAt: number
  /** Memory with receipts (src/shared/memory.ts). Notes from before receipts have none of these. */
  kind?: import('./memory').NoteKind
  trust?: import('./memory').NoteTrust
  status?: import('./memory').NoteStatus
  /** The project folder it belongs to (scopeKey form), or none for everywhere. */
  scope?: string | null
  source?: import('./memory').NoteSource
  /** Earlier states, newest last, so a change can be undone. */
  versions?: import('./memory').NoteVersion[]
  /** For a waiting note that would change or retire another one when confirmed. */
  replaces?: string
  retires?: boolean
  forgottenAt?: number
  /** Set while the person has not been told of it yet (one line where they are next). 'earlier': said before this version. */
  untold?: 'new' | 'earlier'
}

/** What goes into a chat's prompts from memory right now, for the window. */
export interface MemoryCore {
  ids: string[]
  words: number
  budget: number
  leftOut: number
  waiting: number
}

/** One row found in earlier chats. */
export interface HistoryHit {
  chatId: string
  title: string
  itemId: string
  accountId: string
  /** Who said it: 'you' or the agent's name. */
  who: string
  ts: number
  text: string
  score: number
}

export interface AccountCandidate {
  provider: Provider
  configDir: string | null
  suggestedName: string
  signedIn: boolean
  email?: string
  plan?: string
}

/** What a new computer already has, for the first-run screens. */
export interface SetupStatus {
  claudeCanUpdate?: boolean
  /** Claude Code can be found (installed, or set in Settings). */
  claude: boolean
  /** The ChatGPT runtime is bundled, so this is normally true. */
  chatgpt: boolean
  /** Google Antigravity CLI is installed, or can be downloaded on demand during sign-in. */
  gemini?: boolean
  geminiCanDownload?: boolean
  /** xAI's Grok Build is installed, or can be downloaded on demand during sign-in. */
  grok?: boolean
  grokCanDownload?: boolean
  obsidian: boolean
  /** Windows only: Git for Windows, which Claude Code uses for its shell. */
  gitBash: boolean
}

export interface LoginProgress {
  accountId: string
  state: 'starting' | 'waiting' | 'success' | 'failed' | 'cancelled'
  /** Download percentage when Google sign-in first needs the local helper. */
  pct?: number
  url?: string
  /** A code to confirm on the page that opened (Grok). */
  code?: string
  message?: string
}

export interface ChatSnapshot {
  chat: Chat
  items: Record<string, Item[]>
  tasks: Task[]
  states: AgentState[]
}

/** A piece of a chat on its way to the window: rows by agent, in order, and the agents whose last rows these are. */
export interface ChatPart {
  rows: [string, Item[]][]
  states: AgentState[]
  done: string[]
  end: boolean
}

export interface ChangedFile {
  /** Relative to the chat's folder, forward slashes. */
  path: string
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
  added?: number
  removed?: number
}

/** What is different on disk in a chat's folder, when it is a git repository. */
export type FilePreview = { text: string; format: 'markdown' | 'text' | 'html' } | { error: string }

export interface FolderChanges {
  repo: boolean
  root?: string
  branch?: string
  files: ChangedFile[]
}

export interface RewindPreview {
  ok: boolean
  /** Single-use confirmation bound to this file list and the current disk versions. */
  previewId?: string
  error?: string
  files: string[]
  added: number
  removed: number
}

export interface LibraryImage {
  path: string
  /** What its file is called, when that says something. */
  title?: string
  chatId: string
  chatTitle: string
  accountId: string
  ts: number
}

// ───────────── browser and computer ─────────────

/** 'brave' is a tab of the person's own browser, driven through the Ensemble extension. */
export type ScreenKind = 'browser' | 'desktop' | 'brave'

/** A browser an agent is driving, or the computer's own screen while an agent controls it. */
export interface ScreenState {
  chatId: string
  accountId: string
  kind: ScreenKind
  /** True while the agent is in the middle of using it. */
  active: boolean
  width: number
  height: number
  url?: string
  title?: string
  loading?: boolean
  canGoBack?: boolean
  canGoForward?: boolean
  /** The latest thing the agent did, for the pointer drawn over the picture. */
  pointer?: { x: number; y: number; action: string; label: string; ts: number }
}

/** One picture of a screen, sent as it changes. */
export interface ScreenFrame {
  /** `${chatId}:${accountId}:${kind}` */
  key: string
  width: number
  height: number
  data: Uint8Array
}

/** What the person does when they take the mouse in an agent's browser. Positions are fractions of the page. */
export type ScreenInput =
  | { type: 'mouse'; action: 'move' | 'down' | 'up'; x: number; y: number; button?: 'left' | 'middle' | 'right'; clicks?: number; mods?: string[] }
  | { type: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { type: 'key'; action: 'down' | 'up'; key: string; mods?: string[] }

// ───────────── knowledge vault ─────────────

export interface VaultInfo {
  path: string
  name: string
  notes: number
  /** The vault's own instructions for agents, when it has them (AGENTS.md or CLAUDE.md). */
  guide?: string
  /**
   * How search over the vault stands. `phase`: 'scanning' (notes are being read), 'downloading' (the
   * language model, once), 'embedding' (vectors are being made), 'ready' (words and meaning),
   * 'lexical' (words only, by choice) or 'error'. `vectors` of `total` parts of notes can be found by meaning.
   */
  index?: { phase: 'scanning' | 'downloading' | 'embedding' | 'ready' | 'lexical' | 'error'; vectors: number; total: number; model: string | null; download?: { loaded: number; total: number }; error?: string }
}

export interface VaultHit {
  /** Relative to the vault, forward slashes. */
  path: string
  title: string
  folder: string
  type?: string
  status?: string
  updated?: string
  snippet: string
}

export interface VaultNote {
  path: string
  title: string
  content: string
  truncated?: boolean
  /** Notes this one links to, and notes that link here. */
  links: string[]
  backlinks: string[]
  mtime: number
  /** Fingerprint of the file as read. A write that passes it back is refused if the note changed since. */
  hash?: string
  /** How many lines the note has. */
  lines?: number
}

// ───────────── bringing chats in from other apps on this computer ─────────────

export type ImportFrom = 'claude-code' | 'codex' | 'gemini' | 'grok'

/** One conversation found in another app. */
export interface ImportSession {
  /** The app's own id for it. */
  id: string
  from: ImportFrom
  /** The app, as a person calls it: "Codex", "Claude Code in Conductor". */
  app: string
  title: string
  cwd: string
  updatedAt: number
  /** The whole conversation is on disk, so the lead can carry on in it rather than be told about it. */
  resumable: boolean
  /** Already brought in earlier. */
  imported: boolean
}

/** A sidebar section of the Claude desktop app, or a project, with its conversations from every app. */
export interface ImportSection {
  id: string
  name: string
  /** The project's folder. Absent for a section of the Claude desktop app. */
  project?: string
  sessions: ImportSession[]
}

export interface ImportScan {
  /** False when nothing was found on this computer. */
  found: boolean
  sections: ImportSection[]
  /** Conversations whose folder is not known. */
  loose: ImportSession[]
}

export interface ImportResult {
  chats: number
  folders: number
  skipped: number
  /** The chat of the last one asked for, new or brought in earlier. */
  chatId?: string
}

export interface SearchHit {
  chatId: string
  title: string
  accountId?: string
  snippet: string
  ts: number
}

export type UpdateStatus =
  | { state: 'checking'; manual: boolean }
  | { state: 'current' }
  | { state: 'unavailable'; macInstaller?: 'arm64' | 'x64' }
  | { state: 'retry'; reason: UpdateFailure; minutes: number; background?: boolean }
  | { state: 'failed'; reason: UpdateFailure; background?: boolean; /** reason 'start', 'undone', 'files' and 'held': the version that is not installed. */ version?: string; /** reason 'space' before a restart: the drive, its free bytes and the bytes the update needs. */ drive?: string; free?: number; needed?: number }
  | { state: 'downloading'; version: string; percent?: number; /** Bytes so far and in all, and the seconds left at the speed of now. */ done?: number; total?: number; left?: number }
  /** `preparing` (Windows): unpacked and tried beside the running version. `quick`: that is done, the restart takes seconds. */
  /** `wait`: the person asked for a restart once the team is done, and this is what it still waits for. */
  | { state: 'verifying' | 'preparing' | 'ready' | 'installing'; version: string; quick?: boolean; wait?: UpdateWait }

/** What a restart at the next quiet moment waits for: an answer from the person, agents at work, the Operator, or only for calm. */
export type UpdateWait = { for: 'you' | 'agents'; agents: number } | { for: 'errand' | 'moment' }

/** `start`: the new version did not start when it was tried. `undone`: it was installed, did not open, and the one before came back. */
export type UpdateFailure = 'space' | 'check' | 'download' | 'verification' | 'install' | 'start' | 'undone' | 'files' | 'held'

export interface Bootstrap {
  update?: UpdateStatus
  settings: Settings
  accounts: Account[]
  statuses: AccountStatus[]
  usage: AccountUsage[]
  chats: Chat[]
  folders: Folder[]
  states: AgentState[]
  memory: MemoryNote[]
  /** The skills library (curated and learned). Absent in a build from before it. */
  skills?: import('./skills').SkillInfo[]
  studies?: import('./live-study').LiveSummary[]
  screens: ScreenState[]
  vault: VaultInfo | null
  env: {
    /** First run after upgrading an existing installation. */
    upgraded?: boolean
    /** The version it had before. */
    upgradedFrom?: string
    platform: string
    mica: boolean
    home: string
    version: string
    demo: boolean
    /** "Try the demo team": the app was restarted into the scripted team, and shows a bar saying so. */
    trial?: boolean
    /** Whether this build can drive a browser and the computer at all. */
    canBrowse: boolean
    canControl: boolean
  }
  /** What this computer can carry: see Capacity. */
  capacity?: Capacity
}

/**
 * How many more agents this computer can carry now, and what each costs, from what was measured
 * (estimated until there are measurements). `text` is the plain line to show the user.
 */
export interface Capacity {
  more: number
  /** Memory per agent, MB (the high figure). */
  mb: number
  /** Share of a processor core per agent at work. */
  core: number
  /** Whether the processor share was measured (else it is the old estimate). */
  coreMeasured?: boolean
  measured: boolean
  text: string
}

/** Everything the main process pushes to the window. */
/** The person's own browser, reached through the Ensemble extension (src/main/hands/brave). */
export interface BraveStatus {
  /**
   * off: the bridge is not running (a test, or it could not start). waiting: no extension has ever paired.
   * paired: paired before, but the extension is not connected now (the browser is closed). connected: ready.
   */
  state: 'off' | 'waiting' | 'paired' | 'connected'
  /** The local port the bridge listens on, 127.0.0.1 only. */
  port: number
  /** From the connected extension: the browser's name and version, for example "Brave 158". */
  browser?: string
  extensionVersion?: string
  /** The extension is older or newer than this app expects and should be reloaded. */
  outdated?: boolean
  /** Open tabs, and how many of them agents opened or are using. */
  tabs: number
  agentTabs: number
  /** The folder the person loads into the browser as an unpacked extension. */
  folder: string
  error?: string
}

export interface BraveTabInfo {
  id: number
  windowId: number
  url: string
  title: string
  active: boolean
  /** Opened by an agent (it sits in the "Ensemble" tab group). */
  ours: boolean
}

export type HubEvent =
  | { type: 'brave'; status: BraveStatus }
  | OperatorHubEvent
  /** A chat's job, its commands and the computer's room for them (src/shared/job.ts). */
  | JobEvent
  /** What runs for a chat right now (src/shared/running.ts). */
  | RunningEvent
  | { type: 'capacity'; capacity: Capacity }
  /** The watches changed (made, changed, ran, removed). */
  | { type: 'watches'; watches: import('./watches').Watch[] }
  /** The kept buttons: made, pressed, at a step, done (src/shared/button.ts). */
  | { type: 'buttons'; buttons: import('./button').ButtonCard[] }
  /** What is kept up to date: made anew, stopped, current (src/shared/stay.ts). */
  | { type: 'stays'; stays: import('./stay').StayCard[] }
  /** A result was opened for a phone, looked at there, or closed again (src/shared/phone.ts). For the window alone: it holds the secret. */
  | { type: 'phone'; phone: import('./phone').PhoneState | null; ended?: { shownId: string; why: import('./phone').PhoneEnd } }
  /** Someone came back to work that finished or waits (or answered that offer: null). src/shared/away.ts. */
  | { type: 'away'; offer: import('./away').AwayOffer | null }
  /** The inbox changed: a finding, something that needs the user, a watch that keeps failing. */
  | { type: 'inbox'; items: import('./watches').InboxItem[] }
  | { type: 'settings'; settings: Settings }
  | { type: 'accounts'; accounts: Account[] }
  | { type: 'account-status'; status: AccountStatus }
  | { type: 'account-usage'; usage: AccountUsage }
  | { type: 'login'; progress: LoginProgress }
  | { type: 'chat'; chat: Chat }
  | { type: 'chat-removed'; chatId: string }
  /** What waits to go out, or went (src/shared/outbox.ts). */
  | { type: 'outbox'; view: import('./outbox').OutboxView }
  | { type: 'undo'; chatId: string; requests: import('./undo').UndoRequest[] }
  | { type: 'folders'; folders: Folder[] }
  | { type: 'agent'; state: AgentState }
  | { type: 'item'; chatId: string; accountId: string; item: Item }
  | { type: 'item-patch'; chatId: string; accountId: string; id: string; patch: Record<string, unknown> }
  | { type: 'item-delta'; chatId: string; accountId: string; id: string; text: string }
  /** What a running step is writing or printing right now, for the live view; null once it has ended. Never saved.
   *  `name`: the step's tool, for one that has no row of its own (a brief being written). */
  | { type: 'step-live'; chatId: string; accountId: string; id: string; live: import('./live').StepLive | null; name?: string }
  | { type: 'task'; task: Task }
  | { type: 'memory'; notes: MemoryNote[] }
  | { type: 'skills'; skills: import('./skills').SkillInfo[] }
  /** A study moved on (src/shared/live-study.ts), or its chat was deleted. */
  | { type: 'study'; study: import('./live-study').LiveSummary; record: import('./live-study').LiveStudy }
  | { type: 'study-gone'; id: string }
  | { type: 'toast'; level: 'info' | 'warn' | 'error'; text: string }
  | { type: 'crazy-launch'; chatId: string }
  | { type: 'theme'; dark: boolean }
  | { type: 'focus-chat'; chatId: string; accountId?: string }
  /** One of the app's own keys, pressed while the page shown beside the chat had them. */
  | { type: 'key'; key: string; ctrl: boolean; alt: boolean }
  | { type: 'screen'; screen: ScreenState }
  | { type: 'screen-closed'; chatId: string; accountId: string; kind: ScreenKind }
  | { type: 'vault'; vault: VaultInfo | null }
  /** A new version is on its way, or downloaded and ready to install. */
  | ({ type: 'update' } & UpdateStatus)
  /** Progress of installing Claude Code from the first-run screen. */
  | { type: 'setup'; stage: 'download' | 'install' | 'done' | 'failed'; pct?: number; message?: string }
  /** Connectors changed in the background (a sign-in renewed or ran out): the window re-reads them. */
  | { type: 'connectors' }
  /** Something about the keys in the safe is different. */
  | { type: 'keys' }
  /** What is known of old work copies changed (Settings asks again). */
  | { type: 'copies' }
  | { type: 'wishes' }
  | { type: 'storage' }
  /** The window was brought up from the tray or the global shortcut. */
  | { type: 'summon'; fresh?: boolean }
  /** What a chat has to show beside the conversation changed (src/shared/preview.ts). */
  | { type: 'result'; result: import('./preview').ResultState }
  /** What a job made, as the one thing to put in front of the person (shared/thing.ts). Null: nothing to show yet. */
  | { type: 'thing'; chatId: string; thing: import('./thing').Thing | null }
  /** A question on the side, its answer as it is written, or its thread cleared (src/shared/side.ts). */
  | import('./side').SideEvent
  /** What the app knows of a project's files moved on, or likely places went along with a request (src/shared/code-map.ts). */
  | import('./code-map').ProjectMapEvent

export interface SendRequest {
  /** What the person pointed at in a page of this chat, and what should change there. The words of the message may be empty. */
  marks?: import('./preview').PageMarks
  /** Messages moved here whose draft this was (OpenMove): with this they have arrived. */
  moves?: string[]
  /** Chosen locally for this message. Carries no approvals. */
  scope?: import('./request-scope').RequestScope
  /** The person chose to steer a busy Gemini session for this message only. */
  liveGemini?: true
  /** One optional, user-approved Google media request. Never part of the saved message. */
  geminiReview?: import('./gemini-review').GeminiReview
  /**
   * Sent from a Work move (src/shared/work.ts): the request it follows up, by its row id in this chat's
   * lead transcript. The engine then gives the lead the app's record of that work with the message.
   */
  work?: { requestId: string }
  chatId: string
  to: string
  text: string
  attachments?: Attachment[]
  /** How the lead should go about this message. Absent means 'chat'. */
  mode?: WorkMode
  /**
   * Makes this message the chat's goal: the lead works on it, the app checks after each reply,
   * and sends the lead back until it is met. `goal.text` may be left empty to use `text`.
   */
  goal?: Partial<GoalInput>
  /** Makes this message a loop: it runs now and then again by itself. `loop.prompt` may be left empty to use `text`. */
  loop?: Partial<LoopInput>
  /**
   * Set when a Live answers control sent this (a choice, a form, a mini app's offer) rather than the
   * person typing it. Such a message is never read as an app command and carries no mode, goal or loop.
   */
  fromControl?: boolean
  /** What the person set in live answers since their last message, a line each (src/shared/along.ts). */
  along?: string[]
  /** Set by the engine: where the words are that they did not type, once `typed` has been read (src/shared/own-words.ts). */
  foreign?: [number, number][]
  /** "Think longer" on a quick reply: the same words again, never run light. */
  thorough?: boolean
  /** A new person's very first request, from the first-start screen (src/shared/first.ts). */
  first?: true
  /** The person wants this ready in about so many minutes (Chat.timeBox). */
  readyIn?: number
  /** Three versions to choose from (src/shared/ways.ts). false: one, whatever the words look like. Absent: as the words say. */
  ways?: boolean
  /**
   * What the person typed themselves, without what they pasted or the app added. Set only by a box they write in. It is
   * the one thing that can switch "You decide" on or off by words (src/main/you-decide.ts).
   */
  typed?: string
}

export type PermissionDecision = 'allow' | 'always' | 'deny'

/** A phone or another computer paired for "Phone and remote". */
export interface RemoteDevice {
  id: string
  name: string
  createdAt: number
  lastSeen: number
  /** It has a live connection open right now. */
  online?: boolean
  /** How it was paired: on this network (Wi-Fi, Tailscale) or through the relay ("From anywhere"). */
  via?: 'wifi' | 'relay'
  /** It gets notifications. */
  notifications?: boolean
}

/** "From anywhere" in the "Phone and remote" settings: Tailscale, HTTPS for its name, the relay, notifications. */
export interface RemoteReach {
  tailscale: { installed: boolean; running: boolean; name: string | null; url: string | null; httpsReady: boolean }
  https: { on: boolean; cert: { name: string; expires: number } | null; url: string | null }
  relay: { url: string; on: boolean; connected: boolean; error: string | null; link: string | null }
  push: { needs: boolean; goals: boolean; found: boolean; phones: number }
  /** Set when the user's "Get the HTTPS certificate" did not work. */
  certError?: string
}

export interface RemoteReachPatch {
  relayUrl?: string
  relayOn?: boolean
  https?: boolean
  push?: Partial<Record<'needs' | 'goals' | 'found', boolean>>
}

/** Where "Phone and remote" stands, for the settings section. */
export interface RemoteInfo {
  on: boolean
  listening: boolean
  port: number | null
  /** Why it could not start, when it could not. */
  error?: string
  /** The addresses a phone can open: on the same Wi-Fi, or over a private network such as Tailscale. */
  addresses: { url: string; label: string; kind: 'wifi' | 'private' | 'this' }[]
  devices: RemoteDevice[]
  /** A pairing under way: the one-time code and when it stops working. */
  pairing: { code: string; expiresAt: number } | null
}

/** The typed bridge exposed on window.ensemble. */
export interface EnsembleApi extends OperatorBridge, JobApi, RunningApi, WishApi, KeyMethods {
  bootstrap(): Promise<Bootstrap>
  onEvent(cb: (ev: HubEvent) => void): () => void

  /** Questions on the side: a thread of its own beside each chat that never touches the work (src/shared/side.ts). */
  side(chatId: string): Promise<import('./side').SideTurn[]>
  /** The person is typing one: the copy that answers is made ready. Calls no model. */
  sidePrepare(chatId: string): Promise<void>
  sideAsk(chatId: string, question: string): Promise<import('./side').SideTurn>
  /** The figures a live answer names a file for, read now; its age only, with `figuresAge` (src/main/figures.ts). */
  figuresRead(chatId: string, source: string): Promise<{ ok: true; source: string; at: number; name: string } | { ok: false; why: string; gone?: true }>
  figuresAge(chatId: string, file: string): Promise<number | null>
  /** The person's pick at a fork (src/main/forks.ts), and the page of one of its options. */
  forkPick(chatId: string, itemId: string, option: number): Promise<'same' | 'told' | 'gone'>
  forkPage(chatId: string, itemId: string, option: number): Promise<string | null>
  /** Stops the answer being written, or takes back one that waits. All of them without an id. */
  sideStop(chatId: string, id?: string): Promise<void>
  sideClear(chatId: string): Promise<void>
  /** This answer was sent into the work. */
  sideTold(chatId: string, id: string): Promise<void>

  /** What a chat has to show, pages and programs open beside it, and pointing at them (src/shared/preview.ts). */
  result(chatId: string): Promise<import('./preview').ResultState>
  /** `v`: an older version, from the copies kept of its files. */
  previewOpen(chatId: string, shownId: string, v?: number): Promise<import('./preview').OpenPreview | { error: string }>
  /** Puts an older version's files back as a new version. Without `go` it only says what that would write. */
  previewBack(chatId: string, shownId: string, v: number, go: boolean): Promise<import('./preview').BackResult>
  previewClose(id: string): Promise<void>
  /** Lets an open page load things from the web, or keeps it offline again. Reloads it. */
  previewOnline(id: string, on: boolean): Promise<import('./preview').OpenPreview>
  /** The element at a spot in the open page, in the page's own pixels; with `selector` that one, wherever it is. */
  previewPoint(id: string, at: { x: number; y: number; up?: number; selector?: string }): Promise<import('./preview').PointedAt | null>
  /** Where these elements are now, in the page's own pixels, so pins stay on them. Null for one that is gone. */
  previewWhere(id: string, selectors: string[]): Promise<(import('./preview').Box | null)[] | null>
  previewScroll(id: string, by: { x: number; y: number }): Promise<void>
  /** Tries styles, words or a picture of the person's (`picture`: its file) on the page itself. Nothing is saved; null puts the element back. */
  previewTry(id: string, selector: string, change: { styles?: Record<string, string>; words?: string; picture?: string } | null): Promise<void>
  /** A picture of the open page, or of one spot in it (in the window's own pixels), kept with the chat. */
  previewShot(id: string, box?: import('./preview').Box): Promise<string | null>
  /** Starts one of the project's own scripts, as the person asked. */
  devStart(chatId: string, script: string): Promise<import('./preview').DevRun>
  devStop(chatId: string): Promise<void>
  /** The one result that is open for a phone in the same network, if any (src/shared/phone.ts). */
  phoneNow(): Promise<import('./phone').PhoneState | null>
  /** What there is to say before it is opened: can it be, in which network, what will Windows ask. Opens nothing. */
  phoneBefore(chatId: string, shownId: string): Promise<import('./phone').PhoneBefore>
  phoneOn(chatId: string, shownId: string, address?: string): Promise<import('./phone').PhoneState | { error: string }>
  phoneOff(): Promise<void>

  updateSettings(patch: Partial<Settings>): Promise<Settings>
  previewPlacement(chatId: string): Promise<Placement | null>

  discoverAccounts(): Promise<AccountCandidate[]>
  setupStatus(): Promise<SetupStatus>
  /** Downloads and installs Claude Code; progress arrives as `setup` events. */
  installClaude(): Promise<boolean>
  addAccount(input: { name: string; provider: Provider; configDir?: string | null; create?: boolean; accent?: AccentKey }): Promise<Account>
  updateAccount(id: string, patch: Partial<Pick<Account, 'name' | 'accent' | 'model' | 'effort' | 'role' | 'enabled'>>): Promise<Account>
  removeAccount(id: string): Promise<void>
  refreshAccounts(id?: string): Promise<void>
  refreshModels(id: string): Promise<boolean>
  /** Asks Google's CLI for the Gemini allowance. `again`: the person pressed Refresh. */
  geminiAllowance(id: string, again?: boolean): Promise<GeminiAllowance>
  /** Work for the person's Grok Bot (src/shared/grok-bot.ts), on their press only. The key never comes back to the window. */
  grokBot(): Promise<import('./grok-bot').GrokBotStatus>
  grokBotSave(input: { url: string; key: string }): Promise<import('./grok-bot').GrokBotStatus>
  grokBotForget(): Promise<import('./grok-bot').GrokBotStatus>
  grokBotSend(text: string): Promise<import('./grok-bot').GrokBotSent>
  /** Null when Grok Bot was opened. */
  grokBotOpen(text: string): Promise<import('./grok-bot').GrokBotSent | null>
  login(id: string): Promise<void>
  submitLoginCode(id: string, code: string): Promise<void>
  cancelLogin(id: string): Promise<void>
  logout(id: string): Promise<void>

  createChat(input: { cwd?: string | null; title?: string; folderId?: string | null }): Promise<Chat>
  /** `first`: the agent on screen, whose rows come before the others'. */
  openChat(id: string, first?: string): Promise<{ chat: Chat; tasks: Task[]; key: string; part: ChatPart }>
  openChatPart(key: string): Promise<ChatPart>
  /** Read only the current local run. Does not create a session or contact an account. */
  checkActivity(chatId: string, accountId: string, includeSettled?: boolean): Promise<AgentState | null>
  updateChat(id: string, patch: Partial<Pick<Chat, 'title' | 'cwd' | 'permission' | 'pinned' | 'folderId'>>): Promise<Chat>
  deleteChat(id: string): Promise<void>

  createFolder(name: string): Promise<Folder>
  updateFolder(id: string, patch: Partial<Pick<Folder, 'name' | 'collapsed' | 'order' | 'instructions'>>): Promise<Folder>
  /** Removes the folder. Its chats are kept and go back to the unfiled list. */
  deleteFolder(id: string): Promise<void>

  /** Looks for conversations in the other apps on this computer (src/main/elsewhere.ts, importer.ts). Reads only. */
  importScan(): Promise<ImportScan>
  /**
   * Brings the chosen conversations in. `file`: each under a folder named after its section or project. 'continue'
   * has the lead carry on in a copy of the conversation itself where its program can; 'summary' tells it what was said.
   */
  importRun(sessionIds: string[], mode?: 'continue' | 'summary', file?: boolean): Promise<ImportResult>

  /** Outside services every agent can use, how to add one, and what other apps on this computer already have. */
  connectors(): Promise<ConnectorView[]>
  connectorsFound(): Promise<FoundConnector[]>
  connectorSave(input: ConnectorInput): Promise<ConnectorView>
  connectorRemove(id: string): Promise<void>
  connectorTest(id: string): Promise<ConnectorTest>
  /** Opens the service's own sign-in page in the browser and resolves once signed in and tried. */
  connectorSignIn(id: string): Promise<ConnectorTest>
  connectorCancelSignIn(): Promise<void>
  connectorSignOut(id: string): Promise<void>

  /** Sites the team's browser is signed in to (it keeps their cookies), and signing out of one. */
  browserSites(): Promise<{ site: string; cookies: number }[]>
  browserForget(site: string): Promise<void>

  /** What the team has learned about its models, and forgetting it. */
  learning(): Promise<ModelRecord[]>
  resetLearning(): Promise<void>
  /** What it learned of the ways of working, in plain sentences, and forgetting one of them. */
  tuned(): Promise<{ id: string; text: string }[]>
  forgetTuned(id: string): Promise<void>
  /** How long a message like this one usually takes, or null when too little is known. Its words stay in the window. */
  paceFor(ask: import('./pace').PaceAsk): Promise<import('./pace').Guess | null>
  /** Before a big job starts: who has room, and what happens when it runs out. In one line, or null. */
  roomFor(chatId: string | null, leadId?: string | null): Promise<string | null>
  /** Whether the look of something new is still open here, so that three versions may be offered (src/shared/ways.ts). */
  waysFor(chatId: string | null, cwd: string | null): Promise<boolean>
  /** How many finished jobs the time estimates rest on. */
  paceKnown(): Promise<number>

  /** Sends home an agent that was started inside a chat. What it did stays readable. */
  removeAgent(chatId: string, agentId: string): Promise<void>
  searchChats(query: string): Promise<SearchHit[]>
  /** The search for everything is about to be used: it takes in what there is now, and the window's own commands and settings. */
  findOpen(own: import('./find').OwnDoc[], chatId?: string | null): Promise<void>
  /** Everything that fits what was typed, best first. Null: a newer letter took its place. */
  findAll(typed: string, chatId?: string | null): Promise<import('./find').FindAnswer | null>
  /** Every turn that reported usage in the last `days` days (at most 400), oldest first, for the usage page. */
  usageLedger(days?: number): Promise<import('./usage-report').LedgerRow[]>
  /**
   * What everything cost: all accounts, all models, every kind of token, in US dollars at the vendors'
   * API list prices (src/shared/spend-types.ts). `days` is the last N days or 'all' (the default).
   */
  usageSpend(opts?: import('./spend-types').SpendOptions): Promise<import('./spend-types').SpendReport>
  /** Steps decided for the user at Full access, newest first: the quiet "Approved for you" list in the Inbox. */
  approvedForYou(limit?: number): Promise<import('./fullaccess').AutoDecision[]>
  /** The same figures as CSV text: one line per day, account and model in the range. */
  usageSpendCsv(opts?: import('./spend-types').SpendOptions): Promise<string>
  /** Asks where to save that CSV and writes it. Null when the person closed the dialog. */
  usageSpendSave(opts?: import('./spend-types').SpendOptions): Promise<{ path: string } | null>
  /** Earlier history: 'read' starts reading the session files Claude Code and Codex keep on this computer (read-only, in the background); 'cancel' stops it. Answers the state; poll usageSpend for progress. */
  usageSpendHistory(action: 'read' | 'cancel'): Promise<import('./spend-types').SpendHistory>
  /** Puts another teammate in charge of a chat and catches them up. `retry` resends your last message to them. */
  setChatLead(id: string, accountId: string, retry?: boolean): Promise<Chat>
  /** "You decide" for this chat (Chat.youDecide). */
  setYouDecide(id: string, on: boolean): Promise<Chat>
  /** Takes back a message of yours that is waiting and has not started. False when it already started or is gone. */
  dequeue(chatId: string, accountId: string, itemId: string): Promise<boolean>
  /**
   * A message of yours that is waiting (queued, or stopped before it was read) goes now: into the work under
   * way when it can take it ('steered'), or first after stopping the reply under way, only with allowStop
   * ('next'; without it, 'needs-stop'). 'edit': it cannot go as it was and belongs back in the message box.
   */
  sendNow(chatId: string, accountId: string, itemId: string, allowStop?: boolean): Promise<'steered' | 'next' | 'needs-stop' | 'edit' | 'gone'>
  /** Phone and remote: whether it is on, where a phone can reach it, the paired devices, and a pairing under way. */
  remoteInfo(): Promise<RemoteInfo>
  /** Makes a fresh one-time code for pairing a device. The one before it stops working. */
  remotePair(): Promise<RemoteInfo>
  /** Removes a paired device. Its access ends at once. */
  remoteRemove(deviceId: string): Promise<RemoteInfo>
  /** "From anywhere": where it stands (reads Tailscale's status; changes nothing). */
  remoteReach(): Promise<RemoteReach>
  remoteReachSet(patch: RemoteReachPatch): Promise<RemoteReach>
  /** The user's own action: runs `tailscale cert` for this computer's name. Never called by itself. */
  remoteTailscaleCert(): Promise<RemoteReach>
  /** Shared projects: where one stands (null when the chat is in none). */
  roomInfo(chatId: string): Promise<import('./rooms').RoomInfo | null>
  /** Shares a chat's project and gives the join code. Switches "Phone and remote" on when it is off. */
  roomShare(chatId: string, myName: string, projectName?: string): Promise<import('./rooms').RoomInfo>
  /** Joins a shared project with its code: connects to the other computer and makes a chat for it. */
  roomJoin(code: string, myName: string): Promise<import('./rooms').RoomInfo>
  /** Removes one person from a project shared from here. Their access ends at once and the code changes. */
  roomRemove(chatId: string, memberId: string): Promise<import('./rooms').RoomInfo | null>
  /** Stops sharing a project (host), or leaves one that was joined (member). */
  roomStop(chatId: string): Promise<void>
  roomLeave(chatId: string): Promise<void>
  /** Adds a note to the shared project memory. Returns a line saying what happened. */
  roomNote(chatId: string, title: string, body: string): Promise<string>
  /** Two people on one project, carried by its Git remote (src/main/duo): every call goes through this one door. */
  space<K extends keyof import('./duo').DuoCalls>(what: K, ...args: Parameters<import('./duo').DuoCalls[K]>): ReturnType<import('./duo').DuoCalls[K]>
  /** A chat's execution trace: what the team did, written down as it happened. Oldest first. */
  trace(chatId: string, q?: { agent?: string; since?: number; until?: number; limit?: number }): Promise<import('./trace').TraceRecord[]>
  /** What changed, what ran, what passed and what is still uncertain, for a reply, a task or the chat's goal. */
  evidence(chatId: string, ref: import('./trace').EvidenceRef): Promise<import('./trace').Evidence>
  /** Where a chat's trace file is on disk. */
  tracePath(chatId: string): Promise<string>
  /** Unattended work today against its daily limits (src/main/guard.ts). */
  unattendedToday(): Promise<{ runs: number; byAccount: Record<string, number>; caps: import('./watches').UnattendedCaps }>
  /**
   * A message for an agent that is working: it reaches the work under way instead of waiting for
   * it to end. 'steered' when it did; 'sent' when the agent was not working, or the message is a
   * command, a goal, a loop or a way of working, so it went the usual way.
   */
  steer(req: SendRequest): Promise<'steered' | 'sent'>
  /** Picks up what was cut short when the app closed: interrupted tasks start again and the lead is told. */
  resumeChat(id: string): Promise<void>
  /** Leaves what was cut short as it is. */
  dismissRecovery(id: string): Promise<void>
  /** What the start page shows for a folder: good next steps and what was finished lately (src/shared/next-steps.ts). Read from this computer only. */
  homeFacts(cwd: string, recent?: string[]): Promise<import('./next-steps').HomeFacts>
  /** What these chats' jobs made, one thing each (shared/thing.ts); of the newest chats when none is named. */
  things(chatIds?: string[]): Promise<import('./thing').Thing[]>
  /** Not this step again, as it stands. */
  dismissNextStep(id: string): Promise<void>
  /**
   * A native review's clips put back for the message box, from the checkpoint notice `noticeId` in this chat: each the
   * very file the person attached then, checked to be unchanged. Without `clips`, the ones still to be picked up as
   * each stands now. Unapproved: nothing is sent or approved here.
   */
  resumeClips(chatId: string, noticeId: string, clips?: number[]): Promise<ResumedClips>
  /**
   * For a receipt from before checkpoints (7.0.8), which names no file: the clips of the person's own message it
   * most likely followed, still there and unapproved. It cannot say which clip is which or whether one changed.
   */
  olderClips(chatId: string, noticeId: string): Promise<ResumedClips>
  /** The clips attached to one of the person's own messages in this chat, still there and unapproved, to attach again. */
  reuseClips(chatId: string, accountId: string, itemId: string): Promise<ResumedClips>
  /** "Fix it": the app sends the lead to what fails now, round by round, as it does by itself. Why not, in a sentence, or '' once it is under way. */
  repairNow(chatId: string): Promise<string>
  exportChat(id: string): Promise<string | null>
  folderChanges(id: string): Promise<FolderChanges>
  /** First run: a folder's top-level names and whether it is a git repository (read only). */
  folderProbe(dir: string | null): Promise<import('./firstrun').FolderProbe>
  /** First run: the app's own folder for a first task (not made yet) and recent git projects. Writes nothing. */
  firstFolders(): Promise<import('./firstrun').FirstFolders>
  /** First run: makes the app's own folder (Documents\Ensemble) and returns its path. */
  makeFirstFolder(): Promise<string>
  fileDiff(id: string, path: string): Promise<string>
  previewDeliverable(id: string, path: string): Promise<FilePreview>
  /** A document of the chat's folder, at the place its link names, with these words marked (src/shared/docs.ts). */
  openDoc(id: string, href: string, words: string): Promise<import('./docs').OpenedDoc>
  saveDeliverableCopy(id: string, folder: string, name: string, text: string): Promise<{ file: string; relative?: string } | null>
  videoCapability(accountId: string): Promise<'ready' | 'unavailable' | 'unknown'>
  /** Sizes of MP4 or WebM files already attached in the message box, for native video readiness: one local stat each, in order, never a path back. */
  clipSizes(paths: string[]): Promise<import('./clip-readiness').ClipSize[]>
  estimateClips(id: string, paths: string[]): Promise<import('./review-estimate').ClipTimingResult[]>
  cancelEstimate(id: string): Promise<void>
  /** How this account's model (or the one named, for this message only) can take a sound: src/shared/media.ts. */
  soundReach(accountId: string, model?: string): Promise<import('./media').SoundReach>
  /** Puts files back to how they were before a reply. `apply: false` only previews. */
  rewind(chatId: string, accountId: string, turnId: string, apply: boolean, previewId?: string): Promise<RewindPreview>
  listImages(): Promise<LibraryImage[]>
  /** What can still be taken back in a chat, newest request first (src/shared/undo.ts). */
  outboxView(): Promise<import('./outbox').OutboxView>
  /** Exactly these, as they were shown. */
  outboxSend(presses: import('./outbox').OutPress[]): Promise<{ sent: number; not: number }>
  outboxDrop(ids: string[]): Promise<void>
  outboxAllow(press: import('./outbox').OutPress): Promise<boolean>
  outboxForbid(service: string, tool: string, accountId?: string, what?: string): Promise<void>
  outboxClear(): Promise<void>
  /** Copies of files outside a chat's folder, newest first. */
  keptList(chatId?: string): Promise<import('./safe').KeptCopy[]>
  keptBack(id: string): Promise<{ ok: boolean; error?: string }>
  /** Whether a folder has a way back, before anything is asked for there. */
  wayBack(cwd: string): Promise<import('./safe').WayBack>
  undoList(chatId: string): Promise<import('./undo').UndoRequest[]>
  undoPreview(chatId: string, reqId: string): Promise<import('./undo').UndoPreview>
  undoDiff(chatId: string, reqId: string, file: string): Promise<import('./undo').UndoDiff>
  undoApply(chatId: string, reqId: string, paths: string[]): Promise<import('./undo').UndoResult>
  undoRedo(chatId: string, reqId: string): Promise<import('./undo').UndoResult>
  /** Which request of the person's a line of a file is from. Null: not known. */
  whyLine(chatId: string, file: string, at: import('./why').WhyPlace): Promise<import('./why').WhyAnswer | import('./why').WhyCommit | null>
  /** The line of moments of a chat (src/shared/time.ts). It changed whenever an `undo` event of the chat arrives. */
  timeLine(chatId: string): Promise<import('./time').Timeline>
  /** Two changes in one place the app joined by itself: what each of the two did. Null: it is not kept any more. */
  joinedLook(chatId: string, id: string): Promise<import('./joins').JoinedOnce | null>
  /** What going back to a moment would do. Writes nothing. */
  timePlan(chatId: string, moment: string): Promise<import('./time').TimePlan>
  /** Goes back. `maybe`: also files that may be the person's own. */
  timeGo(chatId: string, moment: string, maybe: boolean): Promise<import('./time').TimeResult>
  /** A thing on show as it was at a moment. */
  timeThing(chatId: string, moment: string, shownId: string): Promise<import('./time').TimeThing>
  /** One file then and now, for those who want to read it. */
  timeText(chatId: string, moment: string, file: string): Promise<import('./undo').UndoDiff>
  /** What is different to be seen in a thing between now (or the moment `now`) and the first of `then` at which it was another. */
  timeDiffer(chatId: string, then: string[], now: string, shownId: string, size: { w: number; h: number }): Promise<import('./differ/shown').Differs | null>

  /** Ask for (or stop asking for) pictures of a screen while it is on show. `full` is every frame; otherwise an occasional one. */
  screenWatch(key: string, on: boolean, full?: boolean): Promise<void>
  /** Says a picture was drawn, so the next one may be sent. Keeps a busy window from being buried in frames. */
  frameSeen(key: string): void
  /** Live answers: keep a mini app's HTML in the main process and get the address of its locked frame. */
  appFrame(req: { html: string; theme: Record<string, string>; dark: boolean }): Promise<string>
  /** The person's own mouse and keyboard, passed to an agent's browser. */
  screenInput(chatId: string, accountId: string, input: ScreenInput): Promise<void>
  /** 'back', 'forward', 'reload', or an address to open. */
  screenGo(chatId: string, accountId: string, to: string): Promise<void>
  /** Opens a teammate's browser without waiting for them to. */
  screenOpen(chatId: string, accountId: string, url?: string): Promise<void>
  screenClose(chatId: string, accountId: string): Promise<void>
  onFrame(cb: (frame: ScreenFrame) => void): () => void

  /** Makes a new, empty vault for the team in Documents and uses it. */
  createVault(): Promise<VaultInfo | null>
  /** Obsidian vaults found on this computer. */
  vaultList(): Promise<VaultInfo[]>
  vaultSearch(query: string): Promise<VaultHit[]>
  vaultRead(path: string): Promise<VaultNote | null>
  /** Opens a note in Obsidian (or the default app). */
  vaultOpen(path: string): Promise<void>

  // ───────────── Cortex (src/main/cortex) ─────────────
  cortexLibrary(): Promise<CortexLibraryInfo | null>
  cortexStudy(name: string, page?: number): Promise<import('./study-map').StudySnapshot | null>
  cortexSaveStudy(name: string, fingerprint: string): Promise<import('./study-map').StudySaved>
  /** The live record of a study; saving what it learned as a note (in a new library when asked for one), and taking that note back. */
  liveStudy(id: string): Promise<import('./live-study').LiveStudy | null>
  liveStudySave(id: string, makeLibrary?: boolean): Promise<{ ok: true; path?: string } | { ok: false; error: string }>
  liveStudyUndo(id: string): Promise<{ ok: true; path?: string } | { ok: false; error: string }>
  cortexTree(): Promise<CortexTreeNode | null>
  cortexList(folder: string): Promise<CortexNoteRow[]>
  cortexRecent(): Promise<CortexNoteRow[]>
  cortexSearch(query: string, opts?: { limit?: number; folder?: string }): Promise<CortexHit[]>
  cortexRead(ref: string): Promise<CortexNote | null>
  /** expectedHash is the hash from cortexRead; null saves without checking. A changed file comes back as a conflict. */
  cortexSave(path: string, content: string, expectedHash: string | null): Promise<CortexSaveResult>
  cortexAsset(ref: string, fromNote?: string): Promise<{ mime: string; url: string; bytes: number } | null>
  cortexReview(): Promise<ReviewItem[]>
  cortexDecide(id: string, state: ReviewItem['state'], snoozeDays?: number): Promise<void>
  cortexGraph(opts?: { focus?: string; depth?: 1 | 2 | 3; max?: number; orphans?: boolean }): Promise<CortexGraphData>
  /** Time travel: when each note was written, what changed and was linked, and where it came from. `chats` looks through the chats first. */
  cortexTime(opts?: { chats?: boolean; note?: string }): Promise<import('./cortex-time').CortexTime | null>
  cortexActivity(): Promise<CortexActivity[]>
  /** Tags and property names of every note, read from the library's cached index (no note is read here). Used by the Tags pane. */
  cortexPropertyIndex(): Promise<import('./cortex-types').CortexPropertyIndexRow[]>
  /** Obsidian's daily-note and template settings for the open library (read only). */
  cortexNoteSettings(): Promise<import('./cortex-types').CortexNoteSettings>
  /** Goes through every note: places it, groups it by topic, finds links and duplicates. Progress arrives on the 'cortex:resort' event. */
  cortexResort(opts?: CortexResortOptions): Promise<CortexResortReport>
  /** The report the last kept Re-sort made, or null when there is none. */
  cortexResortLast(): Promise<CortexResortReport | null>
  /** Cortex in Claude Code and Claude Desktop: whether it is registered, what connecting writes, connect, disconnect. */
  cortexConnectStatus(): Promise<import('./cortex-types').CortexConnectStatus[]>
  cortexConnectPlan(target: import('./cortex-types').CortexConnectTarget): Promise<import('./cortex-types').CortexConnectPlan>
  cortexConnect(target: import('./cortex-types').CortexConnectTarget, opts?: { skill?: boolean }): Promise<import('./cortex-types').CortexConnectResult>
  cortexDisconnect(target: import('./cortex-types').CortexConnectTarget): Promise<import('./cortex-types').CortexConnectResult>
  /** Writes [[target]] into each source note (append-only, with its hash). The person has confirmed. */
  cortexAcceptLinks(pairs: { source: string; target: string }[]): Promise<CortexAcceptResult>
  /** Notes close in meaning to this one, for the reader's "Related" list. */
  cortexRelated(path: string, limit?: number): Promise<CortexRelated[]>
  /** Takes a batch of written links back out (exactly the lines it appended); a note that changed since is left alone. */
  cortexUndoLinks(batch: string): Promise<CortexUndoResult>
  /** Stops a Rewire that is running, and keeps nothing from it (no result is written once cancelled). */
  cortexResortCancel(): Promise<void>
  /** Looks into what is going wrong (in the person's words) and marks the notes behind it as tumors. Progress arrives on the 'cortex:diagnose' event. */
  cortexDiagnose(symptom: string, opts?: { days?: number }): Promise<CortexDiagnosis>
  /** The last diagnosis, or null. */
  cortexDiagnosisLast(): Promise<CortexDiagnosis | null>
  /** Every open tumor, across diagnoses. */
  cortexTumors(): Promise<CortexTumor[]>
  /** Rewrite, rewire, remove, restore or dismiss one tumor. Nothing is written until the person has confirmed. */
  cortexTumorAct(id: string, action: CortexTumorAction): Promise<CortexTumorResult>
  /** Stops a Diagnose that is running; nothing is marked. */
  cortexDiagnoseCancel(): Promise<void>
  cortexImportDetect(): Promise<DetectedVault[]>
  cortexImportPreview(path: string): Promise<CortexImportPreview>
  cortexImportStart(path: string, destination?: string): Promise<{ id: string }>
  cortexImportCancel(id: string): Promise<void>
  cortexImportResult(id: string): Promise<CortexImportResult | null>
  // ───────────── Bring your knowledge to Cortex (src/main/cortex-import.ts) ─────────────
  /** Obsidian vaults on this computer, from Obsidian's own list and a look in the usual folders. Never writes. */
  /** A read-only scan of a vault: what would come over and what needs a decision. */
  /** Starts a transfer into a new library (default ~/Cortex/<name>). Progress arrives on onCortexImport. An interrupted one at the same destination is resumed. Rejects at once, with a plain reason, for an unsafe destination. */
  /** Brings over what changed in the vault since the last transfer into this library. Never deletes. */
  cortexImportUpdate(path: string, destination: string): Promise<{ id: string }>
  /** Nothing there, an interrupted transfer to resume, or a finished library to update. */
  cortexImportStatus(path: string, destination?: string): Promise<CortexImportStatus>
  /** Where a library for this vault goes by default. */
  cortexImportDefaultDestination(path: string): Promise<string>
  /** Opens the folder picker for a different library folder. Null if cancelled. */
  cortexImportPickDestination(): Promise<string | null>
  /** Proves a library matches its vault, file by file (SHA-1 of both). Takes minutes on a big vault. */
  cortexImportVerify(path: string, destination: string, quick?: boolean): Promise<CortexImportVerify>
  /** The last report written into a library: a short plain summary and the full JSON. */
  cortexImportReport(destination: string): Promise<{ summary: string; report: unknown } | null>
  /** Libraries made by finished, verified transfers. */
  cortexImportLibraries(): Promise<CortexLibraryRecord[]>
  /** True when Obsidian vaults were found that have not been transferred and the user has not dismissed the prompt. */
  cortexImportAsk(): Promise<CortexImportAsk>
  /** Stops asking about this vault, or about every vault found now when no path is given. */
  cortexImportDismiss(path?: string): Promise<void>
  onCortexImport(cb: (ev: CortexImportEvent) => void): () => void
  /** Progress of a Re-sort, pushed on the 'cortex:resort' channel. */
  onCortexResort(cb: (ev: CortexResortProgress) => void): () => void
  /** Progress of a diagnosis, pushed on the 'cortex:diagnose' channel. */
  onCortexDiagnose(cb: (ev: CortexDiagnoseProgress) => void): () => void

  send(req: SendRequest): Promise<void>
  /** The person is typing in a chat: start what their message will go to, ahead of Send. No model is called. */
  prepareChat(chatId: string, to: string, draft: string, fresh?: { cwd?: string | null; folderId?: string | null }): Promise<boolean>
  stop(chatId: string, accountId?: string): Promise<void>

  /** Sets the chat's goal and puts the lead to work on it. null takes the goal off the chat (it stops if it was running). */
  setGoal(chatId: string, input: GoalInput | null): Promise<Chat>
  goalAction(chatId: string, action: GoalAction): Promise<Chat>
  addLoop(chatId: string, input: LoopInput): Promise<Chat>
  /** Changes a loop. `status` pauses it or sets it going again. */
  updateLoop(chatId: string, loopId: string, patch: Partial<Pick<Loop, 'prompt' | 'every' | 'maxRuns' | 'until'>> & { status?: 'active' | 'paused' }): Promise<Chat>
  removeLoop(chatId: string, loopId: string): Promise<Chat>
  /** Runs a loop right now without waiting for its time. */
  runLoop(chatId: string, loopId: string): Promise<void>
  /**
   * Rewrites a rough message into a clear one (what is wanted, what done looks like, what to
   * watch out for) without changing what it asks for. Returns the text unchanged when it cannot.
   */
  enhance(text: string, chatId?: string | null): Promise<string>
  /** Restarts the app into the scripted demo team (true), or back into the real app (false). */
  switchDemo(on: boolean): Promise<void>
  /** Turns the chat's Ultra on or off. The chat also arrives through the usual `chat` event. */
  setUltra(chatId: string, on: boolean): Promise<Chat>
  /** Task worktrees on or off for one chat. */
  setChatWorktrees(chatId: string, on: boolean): Promise<Chat>
  /** How quickly the team's models answer in this chat; null is the standard speed. Agents at work change with their next reply. */
  setPace(chatId: string, pace: Pace | null): Promise<Chat>
  /** Gives the work in hand so many minutes from now, or takes the limit off (null). */
  setTimeBox(chatId: string, minutes: number | null): Promise<Chat>
  worktreeReview(chatId: string, taskId: string): Promise<WorktreeReview | null>
  worktreeDiff(chatId: string, taskId: string, path: string, stamp?: string): Promise<string>
  /** Merge a task's branch into its base. Nothing changes when it would conflict. */
  worktreeMerge(chatId: string, taskId: string, stamp?: string): Promise<{ ok: boolean; error?: string; conflicts?: string[]; /** Merged, and its folder stays: why. */ kept?: string; /** Merged, and where the files git does not have are. */ aside?: string }>
  /** Send the task back to its teammate with feedback, in the same worktree. */
  worktreeChanges(chatId: string, taskId: string, feedback: string): Promise<{ ok: boolean; error?: string }>
  /** What is only in a task's copy. Null when there is nothing to discard. */
  worktreeLoss(chatId: string, taskId: string): Promise<import('./work-copies').Loss | null>
  /** Remove a task's worktree and branch; for 30 days all of it can be brought back. `stamp`: from worktreeLoss, for exactly what was shown. */
  worktreeDiscard(chatId: string, taskId: string, stamp?: string): Promise<{ ok: boolean; error?: string; loss?: import('./work-copies').Loss; /** Where the files git does not have are. */ aside?: string }>
  /** Worktrees waiting for review, stale ones, and free space, for Settings. */
  worktreeSummary(): Promise<{ waiting: number; freeGb: number | null }>
  /** The folder for a new project out of the first words about it: beside the others, or the one it has. `make`: false only names it. */
  newProject(words: string, make: boolean): Promise<{ ok: true; dir: string; existed: boolean } | { ok: false; why: string }>
  /** What fills the drives. Answers from what is known; looking goes on in the background ('storage' events). */
  storageView(again?: boolean): Promise<import('./disk-map').DiskView>
  /** The line for the sidebar while a drive is short, else null. Starts nothing. */
  storageLine(): Promise<import('./disk-map').StorageLine | null>
  /** Runs a program's own clean command for one kind of cache. */
  storageClean(id: string): Promise<{ ok: boolean; words: string }>
  /** Lets one kind of cache be cleaned by itself from now on, or not any more. */
  storageAlways(id: string, on: boolean): Promise<void>
  /** One file of the person's into the recycle bin. `id`: from the view, for exactly the file that was shown. */
  storageTrash(id: string): Promise<{ ok: boolean; words: string }>
  /** The same file to another built-in drive: copied, compared, then taken away. */
  storageMove(id: string, drive: string): Promise<{ ok: boolean; words: string }>
  /** The conversations the agents' own programs keep: sizes and chats, never contents. `again`: look now. */
  recordsView(again?: boolean): Promise<import('./records').RecordsView>
  /** Packs those of deleted chats and of finished ones older than the person's days. Answers when it is done. */
  recordsPack(): Promise<import('./records').RecordsDid>
  /** Puts every packed one back. */
  recordsUnpack(): Promise<import('./records').RecordsDid>
  /** After how many days without a word a finished chat is offered for packing. */
  recordsDays(days: number): Promise<void>
  /** Old work copies, why each one stays, and what was cleaned up. Answers at once; looking goes on in the background ('copies' events). */
  workCopies(refresh?: boolean): Promise<import('./work-copies').CopiesView>
  /** Removes the folders of the copies that are safe to go now. `only`: these ones, which merely look like the app's and the person chose. Every branch stays. */
  cleanWorkCopies(only?: string[]): Promise<import('./work-copies').CopiesResult>
  /** Makes a removed copy's folder again with exactly the commit it had, and with the files that were set aside. `anew`: on a new branch, when its own has moved on (`moved`). */
  bringBackCopy(id: string, anew?: boolean): Promise<{ ok: true; path: string; branch: string; files: 'back' | 'gone' | 'none' } | { ok: false; error: string; moved?: boolean; /** Where the files are meanwhile. */ at?: string }>
  /** Deletes what was set aside for these removed copies, for good, before their 30 days are over. */
  deleteSetAside(ids: string[]): Promise<import('./work-copies').DropResult>
  /** The one-time offer to clean up, or null. */
  workCopiesOffer(): Promise<import('./work-copies').CopiesOffer | null>
  /** The offer was answered or put away: it does not come again. */
  workCopiesAnswered(): Promise<void>
  /** From GitHub (read only): the repository of a folder or a pasted address, with its open issues, open pull requests and failed runs. */
  githubList(q: { cwd?: string | null; address?: string | null }): Promise<import('./github').GhList>
  /** From GitHub (read only): one issue, pull request or failed run in full, to build verified work from. */
  githubItem(q: { repo: string; kind: 'issue' | 'pull' | 'run'; number: number }): Promise<import('./github').GhItem>
  /** Pages and tables kept up to date. Each change also arrives as a `stays` event. */
  stays(): Promise<import('./stay').StayCard[]>
  /** What a finished job read and made, when it can be kept up to date. */
  stayOffer(o: { chatId: string; turnId: string; made: string[] }): Promise<{ reads: import('./stay').StaySource[]; made: string[] } | null>
  keepCurrent(o: { chatId: string; accountId: string; turnId: string; made: string[] }): Promise<{ ok: true; id: string } | { ok: false; why: string }>
  checkStay(id: string): Promise<void>
  repairStay(id: string): Promise<{ ok: true } | { ok: false; why: string }>
  removeStay(id: string): Promise<void>
  /** Jobs kept as a button. Each change also arrives as a `buttons` event. */
  buttons(): Promise<import('./button').ButtonCard[]>
  /** Asks the agent that did a finished job for its steps. `replaces`: the button this one takes the place of. */
  keepButton(o: { chatId: string; accountId: string; turnId: string; replaces?: string }): Promise<{ ok: true; id: string } | { ok: false; why: string }>
  /** What stands against these inputs, before anything runs; null when nothing does. */
  checkButton(id: string, inputs: Record<string, string>): Promise<string | null>
  runButton(id: string, inputs: Record<string, string>): Promise<import('./button').ButtonAnswer>
  stopButton(id: string): Promise<void>
  /** The team does what a run could not: the id of its chat. */
  handButton(id: string, runId: string): Promise<string | null>
  buttonSteps(id: string): Promise<{ name: string; text: string }[]>
  renameButton(id: string, name: string): Promise<void>
  removeButton(id: string): Promise<void>
  /** Watches: jobs Ensemble runs by itself. Each change also arrives as a `watches` event. */
  watches(): Promise<import('./watches').Watch[]>
  /** Makes a watch, or changes one (`input.id`). The window speaks for the user: it may turn on a watch an agent made, and make a 'command' watch. */
  saveWatch(input: import('./watches').WatchInput): Promise<import('./watches').Watch>
  removeWatch(id: string): Promise<void>
  /** Looks now, whatever the schedule; resolves when the run is over. */
  runWatch(id: string): Promise<import('./watches').Watch>
  /**
   * A message sent to the wrong chat: stops the work it set off here and marks it as moved, so it never runs here
   * again. Sends nothing anywhere; the window puts what comes back into the other chat's message box. `to` null: a new chat.
   */
  moveMessage(chatId: string, accountId: string, itemId: string, to: string | null): Promise<MovedMessage>
  /** Moved messages whose draft may not have been kept by the window: asked for when it opens. */
  openMoves(): Promise<{ open: OpenMove[]; /** Those whose message has been sent: a draft of one is left over from before a crash. */ sent: string[]; /** Every chat there is, or null when their list could not be read. */ chats: string[] | null }>
  /** 'placed': their draft is in the window. 'kept': it was still there when the window opened. 'gone': the person emptied or discarded it. */
  settleMoves(ids: string[], how: 'placed' | 'kept' | 'gone'): Promise<void>
  /** The offer to show what happened while the person was away, when one is open. Changes arrive as `away` events. */
  awayOffer(): Promise<import('./away').AwayOffer | null>
  /** What happened in the last absence ('last'), or in the last 24 hours ('day', and when no absence is on record). */
  awayDigest(scope?: 'last' | 'day'): Promise<import('./away').AwayDigest>
  /** The person opened or dismissed that offer: it does not come back. */
  awayAnswered(id: string): Promise<void>
  /** The inbox, newest first. Each change also arrives as an `inbox` event. */
  inbox(): Promise<import('./watches').InboxItem[]>
  markInbox(id: string, patch: { read?: boolean; done?: boolean }): Promise<import('./watches').InboxItem[]>
  respondPermission(requestId: string, decision: PermissionDecision, note?: string): Promise<void>
  respondSocial(requestId: string, approve: boolean): Promise<boolean>
  respondQuestion(requestId: string, answers: Record<string, string> | null): Promise<void>
  respondParallel(requestId: string, count: number): Promise<boolean>
  cancelTask(chatId: string, taskId: string): Promise<void>

  saveMemory(note: { id?: string; title: string; body: string; kind?: import('./memory').NoteKind; scope?: string | null }): Promise<MemoryNote>
  deleteMemory(id: string): Promise<void>
  /** Memory with receipts: forget (the words are removed from every file), undo the last change, answer a waiting note, what a chat's prompts carry, look back at a chat now. */
  forgetMemory(id: string): Promise<void>
  undoMemory(id: string): Promise<MemoryNote | null>
  decideMemory(id: string, yes: boolean): Promise<MemoryNote | null>
  /** The person has seen, on the start page, that these were noted. */
  toldMemory(ids: string[]): Promise<void>
  memoryCore(chatId?: string | null): Promise<MemoryCore>
  reviewMemory(chatId: string): Promise<string>
  /** The skills library: a skill's whole file (the one in use, or the proposal waiting for its check), switching one off or on, removing a learned one, its earlier versions and bringing one back. Each change also arrives as a `skills` event. */
  skillText(name: string, which?: 'use' | 'proposed'): Promise<string | null>
  skillSet(name: string, on: boolean): Promise<boolean>
  skillRemove(name: string): Promise<boolean>
  skillVersions(name: string): Promise<{ n: number; learned: string }[]>
  skillRestore(name: string, n: number): Promise<boolean>
  skillProblems(): Promise<string[]>

  checkUpdates(): Promise<void>
  /** While a picture fills the window, the window's own buttons are drawn quietly on the dark. Windows only. */
  dimWindowButtons(on: boolean): Promise<void>
  presentLaunch(active: boolean): Promise<void>

  /** Opens the quick ask bar (src/main/quick.ts). The other quick* calls are answered only to the bar's window. */
  quickOpen(): Promise<void>
  onQuickShow(cb: (v: import('./quick').QuickShow) => void): () => void
  onQuickHidden(cb: () => void): () => void
  onQuickBlur(cb: () => void): () => void
  quickReady(): Promise<void>
  quickShown(seq: number): Promise<void>
  quickHide(): Promise<void>
  quickSize(height: number): Promise<void>
  quickWatch(chatId: string | null, answering: boolean): Promise<void>
  quickScreen(text: string): Promise<Attachment | null>
  /** What was copied, read only when the person asks for it. */
  quickClip(): Promise<string>
  quickMain(chatId: string): Promise<void>
  quickTell(chatId: string): Promise<void>
  /** Restarts Ensemble on the downloaded version: now, once the team is done, or (`stay`) not after all. */
  installUpdate(when?: 'now' | 'quiet' | 'stay'): Promise<void>
  /** The person's own browser through the Ensemble extension (src/main/hands/brave). */
  braveStatus(): Promise<BraveStatus>
  /** A one-time code the person types into the extension to pair it. Valid for ten minutes. */
  bravePair(): Promise<{ code: string; expiresAt: number }>
  /** Forget the paired extension: it has to be paired again. */
  braveUnpair(): Promise<BraveStatus>
  /** Shows the extension folder in Explorer, so it can be loaded into the browser. */
  braveOpenFolder(): Promise<void>
  pickFolder(): Promise<string | null>
  pickFiles(): Promise<Attachment[]>
  scanFilm(path: string, requestId: string): Promise<import('./film-scan').FilmScanResult>
  cancelFilmScan(requestId: string): Promise<void>
  saveFilmProject(idea: import('./director').FilmIdea): Promise<string | null>
  /** Saves a pasted picture so it can be attached. */
  saveImage(bytes: ArrayBuffer, mime: string): Promise<Attachment | null>
  /** Saves a long pasted text so it can be attached. */
  saveText(text: string): Promise<Attachment | null>
  /** The names of the files in a folder, for "@" in the message box. Never those that hold keys or passwords. */
  fileNames(cwd: string): Promise<string[]>
  openPath(path: string): Promise<void>
  /**
   * A link in a reply that points at something on this computer: opens it with its usual app,
   * shows archives and anything that runs in their folder, or ('copy') puts a text file's words on
   * the clipboard. Rejects, in words for the user, when there is nothing there.
   */
  openLocal(path: string, how: 'open' | 'copy'): Promise<'opened' | 'shown' | 'copied'>
  showInFolder(path: string): Promise<void>
  /** Puts a picture on the clipboard. */
  copyImage(path: string): Promise<void>
  openExternal(url: string): Promise<void>
  fileUrl(path: string): string
  /** Start dragging this file out of the window, onto the desktop or into another program. */
  dragOut(path: string): void
  /** A notice went up: play its soft sound. */
  onChime(cb: (kind: import('./details').Chime) => void): () => void
  pathForFile(file: File): string
}
