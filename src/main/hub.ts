import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { admitAssignment, type Assignment } from './handoff'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { z } from 'zod'
import {
  ACCENTS,
  PROVIDER_NAMES,
  type Account,
  type AgentState,
  type Attachment,
  type Bootstrap,
  type MemoryCore,
  type MemoryNote,
  type Capacity,
  type ChangedFile,
  type Chat,
  type ChatSnapshot,
  type Folder,
  type GoalAction,
  type GoalInput,
  type Loop,
  type LoopInput,
  type FolderChanges,
  type HubEvent,
  type ImportResult,
  type ImportScan,
  type ImportSession,
  type Item,
  type LibraryImage,
  type ModelOption,
  type Pace,
  type PermissionDecision,
  type RewindPreview,
  type ScreenFrame,
  type ScreenInput,
  type SearchHit,
  type SendRequest,
  type Settings,
  type Task,
  type TaskStatus,
  type VaultHit,
  type VaultInfo,
  type SetupStatus,
  type VaultNote,
  type WorktreeReview, type ResumedClips, type MovedMessage, attendedOnly, baseOf } from '@shared/types'
import { incompleteReport, saysDone } from '@shared/outcome'
import { endNotice } from '@shared/notice'
import type { Thing } from '@shared/thing'
import { goneOf, movedNote, moveScope, onlyFor, plainFiles, rootOf, stopsAny, type MoveScope } from '@shared/move'
import { Moves, type MoveEntry } from './moves'
import { clipEarlier, coveredThrough, olderReceipt, openReview, resumesReview, reviewProgress, standing, type NativeClip, type ReviewRecord } from '@shared/review-progress'
import { clipIdentity } from './providers/video-timeline'
import { channelTool } from './channel-study'
import { channelIntent, channelNote } from '@shared/channel-study'
import type { Culprit } from '@shared/culprit'
import { learnIntent, topicLine, CORRECTION } from '@shared/skills'
import { CRAZY_FLOOR, GOCRAZY_NEEDS_ULTRA, isSmallTalk, MAX_DEPTH_GOCRAZY, REGION_TEAM, MAX_DEPTH_ULTRA, MAX_DEPTH_USUAL, SPAWN_CAP_GOCRAZY, SPAWN_CAP_ULTRA, everyLabel, namesLine, parseCommand, span } from '@shared/auto'
import { ByHand, handNote } from './by-hand'
import { taskProfile, taskRoute, type TaskProfile } from '@shared/taskfit'
import { craftOf } from '@shared/craft'
import { LeadStarts } from './lead-start'
import { careNote } from '@shared/lead-model'
import { requestScope, scopeFilm, scopeNote } from '@shared/request-scope'
import { DONE_WHEN, ghProof } from '@shared/github'
import { Autopilot } from './autopilot'
import { Resources, capacityLine } from './resources'
import { LaterWrites } from './later'
import { HandoffStore } from './handoff-store'

/** Agents lined up waiting for other work may be this many, or twice the tasks that can run now if more. */
const AHEAD_MIN = 8
import { Failover } from './failover'
import { describeTool, plainFile } from '@shared/tools'
import { firstWords, handText, type HandOver, type HandWhy, type Passed } from '@shared/handover'
import { adviseModel, budgetLine, budgetOf, isTopModel, modelForTier, newestAstra, spendScore, TIER_ORDER, tierOfModel, type Tier } from '@shared/budget'
import { resetsForRoster } from '@shared/resets'
import { familyOf, kindLabel, kindOf, Learning, PROVEN_POLICY, stakesOf, stakesPlain, type Verdict } from './learning'
import { placement } from './placement'
import { offerParallel, parallelTool, type ParallelBatch, type ParallelState } from './parallel-work'
import { exactReview, inspectParallel, mergeParallel, tidyStage, verifiedCheckout } from './parallel-git'
import { pinnedDiff, pinnedReview } from './parallel-review'
import { picturePathsIn } from '@shared/links'
import { Tracer } from './trace'
import { Guard, shellSandboxed } from './guard'
import { FullAccess, realJudge } from './fullaccess'
import { operatorStep, operatorStillAsks } from '@shared/fullaccess'
import { OPERATOR_TOOL } from '@shared/operator-ui'
import type { PermissionAsk } from './providers/types'
import { watchSource, type PickAccount } from '@shared/guard'
import { goalEvidence, type Evidence, type EvidenceRef, type TraceRecord } from '@shared/trace'
import { CONTINUE_WORDS, workBrief, workState, type WorkInput } from '@shared/work'
import { conversational, replyEffort, showLocalStatus, soloText, statusSnapshot } from '@shared/conversation'
import { SpareSlot } from './spare'
import { readMark, signedInAs, StartupSeen } from './startup'
import { FIRST_NOTE } from '@shared/first'
import { graveSubject, graveTalk, keepsCacheAcrossEffort, LIGHT_NOTE, lightTurn, mayFollow, simpleKind, THINK_NOTE } from '@shared/simple'
import { KeptCopies } from './safe/kept'
import { afterTool, beforeTool, SafeGuard } from './safe/guard'
import { KeyDoor } from './keys/door'
import { below } from './safe/lies'
import { rehearser, rehearseWorkerFile, tidyRehearsals } from './safe/rehearse'
import { changeFilesTool, finishEdits, type Change } from './safe/edits'
import { editRules } from './engine/shell-rights'
import { Outbox } from './safe/outbox'
import { goesOut, outLine, type OutItem } from '@shared/outbox'
import { changedBy, noWayBackWords, type WayBack } from '@shared/safe'
import { ConnectorStore, findConnectors, ownConnectors, type Sealer } from './connectors'
import { fewer } from './fewer-tools'
import { accountServices, asked, named, shelved, toolPrefix, type Service } from './shelf'
import { builtIn, socialService, teamServed } from '@shared/connectors'
import { CLOSED, colabTools, OFF, type Leave } from './colab'
import { SocialBroker } from './social'
import type { ConnectorInput, ConnectorTest, ConnectorView, FoundConnector } from '@shared/connectors'
import { lookElsewhere, talkRows, type Talk } from './elsewhere'
import { redact } from '@shared/trace'
import { homeToList } from './firstrun'
import { scanClaudeCode } from './importer'
import { AccountManager } from './accounts'
import { MemoryStore, demoNotes, scrubFiles, scrubItems } from './memory'
import { SkillLibrary } from './skills'
import { LiveStudies, type TurnFacts } from './live-study'
import { libraryFor } from './cortex/ipc'
import type { LiveStudy } from '@shared/live-study'
import { MemoryReview } from './memreview'
import { Recall, historyLines } from './recall'
import { noteText, quoteIn, receiptLine, rankNotes, scopeKey, type NoteKind } from '@shared/memory'
import { askedIn, fromHand, NOT_OWN, notedLine, notTyped, saidIn, takeAtWord, type TypedRow } from '@shared/own-words'
import { OwnWork } from './own-work'
import { RunningNow } from './running'
import { Stopped } from './engine/stopped'
import { Side, SIDE_NO, SIDE_TOOLS } from './side'
import { asideMessage, lastCheck, lastSteps, recordOf, type SideFacts } from '@shared/side'
import { Asides } from './aside'
import { planFrom } from '@shared/plan'
import { Clock } from './timebox'
import { PaceLog, PaceWatch, demoPace, featuresOf } from './pace-log'
import { Tuner, demoTuned } from './tuner'
import { Standings } from './standing'
import { roomLine } from '@shared/standing'
import { cleanFeatures, isTight, tightLead, type Guess, type PaceAsk, type PaceFeatures } from '@shared/pace'
import { boxLine } from '@shared/timebox'
import { jobWords } from '@shared/own-work'
import { sameRequest } from '@shared/join'
import { YouDecide } from './you-decide'
import { AgentSession, type OpenAsk, type Pending, type RunSpec, type SessionHost, type TurnEnd } from './session'
import { cannotRestore, foldersOverlap } from './restore'
import { Undo, undoWorkerFile, type Work } from './undo'
import { outsideOf } from './undo/outside'
import type { Why } from './why'
import type { WhyAnswer, WhyCommit, WhyPlace } from '@shared/why'
import type { UndoResult } from '@shared/undo'
import type { TimeResult } from '@shared/time'
import { previewFile } from './deliverable-preview'
import { ClaudeRuntime, askClaudeOnce } from './providers/claude'
import { askCodexOnce } from './providers/codex'
import { CodexLiveRuntime } from './providers/codex-live'
import { OperatorRuntime } from './providers/operator'
import { OperatorService } from './operator/service'
import { createDemoOperatorEngine } from './operator/demo'
import { createDemoComputer } from './operator/demo-computer'
import type { OperatorSandbox } from './operator/sandbox'
import type { OperatorEngine } from './operator/engine'
import { Watches, fallbackGate, type GateAccount } from './watches'
import { Github } from './github'
import { WATCH_RUN_MS, triggerLine, type UnattendedGate, type Watch } from '@shared/watches'
import type { AgentRuntime, BeforeAnswer, BeforeCall, RuntimeEvent, RuntimeHost, RuntimeOptions, TeamTool, ToolOutput } from './providers/types'
import { recoveryPlan } from './recovery-plan'
import { projectRequest, type ReadProject } from './project-context'
import { ENHANCE_SYSTEM, directBriefing, directNote, pictureNote, codingSupplement, jsonBriefing, jsonOnlyRequest, jsonPlan, leadBriefing, memberBriefing, turnContext, modeNote, autoNote, spareNote, studyNote, modeReminder, crazyFollowUp, branchFollowUp, branchNote, TITLE_SYSTEM, type BriefingContext } from './prompts'
import { Hands } from './hands/hands'
import { Away } from './away'
import { NextSteps } from './next-steps'
import type { HandsDrivers } from './hands/types'
import { ConflictError, Vault, detectVaults, workerFile } from './vault'
import { findClaude, findCodex } from './locate'
import { probeCodex } from './providers/codex-probe'
import { speedFor } from '@shared/speed'
import { approvedVideos, effortAvailable, localSourcesOnly, localVideoOnly, nativeClip, peakEffort, selectedModel, supportsPersistent, timelinePaths, videoContext, videoModel } from '@shared/astra'
import { byAge } from '@shared/model-list'
import { offlineDirection, youtubeNote } from '@shared/youtube'
import { prepareReview, reviewError, type PreparedReview } from './gemini-review'
import { reviewTarget, VideoChecks } from '@shared/video-accounts'
import { FRESH_TITLE } from '@shared/repair'
import { approvedSounds, soundContext, soundFile, shareable, soundReach, wholeFile, type SoundApproval, type SoundReach } from '@shared/media'
import { ListenError, ListenStopped, listenWindow } from './audio'
import { clock as secs } from '@shared/youtube'
import { ClaudeUpdates, NEW_USER, installClaude, setupStatus } from './setup'
import { geminiAlone, GeminiRuntime } from './providers/gemini'
import { findGemini } from './providers/gemini-cli'
import { GrokRuntime } from './providers/grok'
import { findGrok } from './providers/grok-cli'
import { GrokBot } from './grok-bot'
import { BEFORE, ToolServer } from './toolserver'
import { RemoteServer } from './remote'
import { Rooms } from './rooms'
import { DuoDoor } from './duo/door'
import { broughtIn, createWorktree, diffOf, freeGb, mergeWorktree, reviewWorktree } from './worktrees'
import { Engine } from './engine'
import type { AskNow, ChatNow, EngineHost } from './engine/part'
import { leaveCheck } from './engine/leave-check'
import { clock as jobClock, pace } from './engine/resume'
import { Repairs } from './repair'
import { Points } from './engine/points'
import { Runs } from './engine/runs'
import { WorkCopies } from './copies'
import { copyNeeds } from './storage/copy-needs'
import { FullNotes } from './storage/hold'
import { projectNameOf } from '@shared/storage'
import { Storage, type Keeping, type StorageHost } from './storage/storage'
import type { RecordsLike } from './storage/records-demo'
import { docAt, docHref, type OpenedDoc } from '@shared/docs'
import { DiskMap, type MapHost } from './storage/map'
import { newFolderTool } from './storage/tool'
import type { Room } from '@shared/storage'
import { breathe, dropMerged, insideOf, type Loss } from './worktree-clean'
import { gitRoot } from './repository'
import { FolderLine } from './folder-line'
import { routeOf, shapeOf } from '@shared/shape'
import { handsOver } from '@shared/job'
import { asideWords, reviewsIn, awaitsReview } from '@shared/work-copies'
import { PACK_WAIT_MS, ProjectMap } from './code/map'
import { carry } from './code/carry'
import { FolderDocs } from './docs/folder'
import { FindDesk } from './find'
import { fileNames } from './box-files'
import { CommandTimes, DemoTimes } from './command-times'
import type { AfterCall, AfterStep } from './after-step'
import type { BesideTests, TestBook } from './tests'
import { findCodeTool } from './code/tool'
import { addUsage, costDelta, nextBase, usageDelta, type TurnUsage } from '@shared/usage'
import { costOf } from '@shared/prices'
import { paidBy, paidWords, usedLine } from '@shared/billing'
import type { LedgerRow } from '@shared/usage-report'
import { UsageLedger } from './ledger'
import { betterFresh, HubSaver } from './saver'
import type { Wish } from '@shared/wishes'
import { Wishes } from './wishes'
import { wishFence, wishHost, wishTools } from './wishes/hub'
import { Buttons } from './buttons'
import { buttonsHost, pressByClock } from './buttons/hub'
import type { StaySource } from '../shared/stay'
import { Stay } from './stay'
import { stayFrom, stayHost } from './stay/hub'
import { noteSections, type NotesInput } from './saver/notes'
import { askCopy, keptSince, KeepWarm, LARGE as LARGE_REST } from './saver/warm'
import { demoSpendHistory, Spend } from './spend'
import { limitsOf, nearLimits, overLimits, type TaskLimits } from '@shared/runaway'
import { askerNote, circleLine, circleNote, CircleWatch, secondLookNote, type Circle } from '@shared/circles'
import { untagged } from '@shared/tags'
import { pastLimitNote, stoppedReport, WRAP_UP_STEPS, wrapUpNote } from '@shared/limit-report'
import { askLeft, askNote, askSummary, isAsk } from '@shared/asks'
import { hasAsks } from './ask-journal'
import { markPictures } from './preview/marks'
import { Results } from './preview/results'
import { FigureReader } from './figures'
import { forkLine } from '@shared/fork'
import { stillAnswer } from '@shared/iui-still'
import { Forks } from './forks'
import { BACK, finished, handName, partText, partTools, proof, readNot, STARTS, taken, THREE, whyFresh } from './split'
import { hasLook } from './ways'
import { alongNote, readAlong } from '@shared/along'
import { Things } from './preview/things'
import { pictureName } from './preview/shown'
import { demoProjects, demoSiteDir } from './providers/demo-site'
import { debounce, demoTime, exists, foldLogs, integrityLog, readAhead, readJson, removeJson, slugify, truncate, uid, writeJson } from './util'
import { joinsOf, keepJoin, withJoins } from './joins/log'
import { joinedWords } from '@shared/joins'
import type { Timeline } from '@shared/time'

export interface HubHost {
  /** The home folder other apps keep their conversations in: another one for checks. */
  elsewhereHome?: string
  /** Bundled stdio adapter for a Gemini CLI without HTTP support. */
  geminiRelay?: string
  /** Bounded local marker inspection. Off for scripted and terminal runs by default. */
  projectSignals?: ReadProject
  /** Know the files of a chat's project (src/main/code). Off for scripted and terminal runs by default. */
  projectMap?: boolean
  dataDir: string
  version: string
  demo: boolean
  /** "Try the demo team": the scripted team, set up and ready, with a bar saying it is a demo. */
  trial?: boolean
  mica: boolean
  emit(ev: HubEvent): void
  /** `more.look`: a still picture to show with it. `more.done`: it is good news, and sounds like it. */
  notify(title: string, body: string, target: { chatId: string; accountId?: string }, more?: { look?: string; done?: boolean }): void
  isFocused(): boolean
  /** Puts a file into the recycle bin; rejects when it cannot. Absent in terminal tests. */
  trash?(at: string): Promise<void>
  /** What can touch a browser and the computer on this machine. Absent in terminal tests. */
  hands?: HandsDrivers
  /** A fresh picture of a screen an agent is using. */
  frame?(f: ScreenFrame): void
  /** Encrypts and decrypts connector secrets. Absent in terminal tests. */
  sealer?: Sealer
  /** The lock of the safe for keys, where it is another than `sealer`: one that everybody could open is none (src/main/keys). */
  keyLock?(): Sealer | undefined
  /** For checks: a made-up home for commands that are given a key. */
  keyHome?: string
  /** The Operator's real engine (src/main/operator). Absent in the demo and in terminal tests, which get the scripted stand-in. */
  operator?: { engine: OperatorEngine; computer?: OperatorSandbox; roots?: string[]; openExternal?(url: string): void }
  /** The engine that carries jobs to their end (src/main/engine). Off until it is finished: then nothing of it is done, written or shown. */
  engine?: boolean
  /** What only the system knows: whether it runs on its battery, whether a new version waits. */
  outside?(): { battery?: boolean; update?: boolean }
}

const NEW_TITLE = 'New chat'
/** What the lead is told about the Operator in the roster. */
const OPERATOR_ROSTER_LINE =
  'the Operator: runs errands on the web (find, compare, fill in forms, book, buy) with a computer and browser of its own, one errand at a time. Hand it errands by name with assign_task, with what "done" means and any limit (a price, a date). It asks the person before anything that pays, sends, signs in or deletes, and its report says what it did, where, what was approved and what it cost. Never for code or files'
/** How long someone who asked a teammate a question stands still for the answer. Later it reaches them as a note. */
const ASK_WAIT_MS = 2 * 60 * 1000
/** How long a report or a note may wait to be read with the reader's next piece of work before they are woken for it. */
const HOLD_MS = 12 * 60 * 1000
/** Reports that finish this close together reach an idle reader as one, where a later one could not join the reply the first set off. */
const GATHER_MS = 20_000
/** A note that asks nothing waits for the reader's next turn at most this long while they are idle. */
const NOTE_MS = 60_000
/** The time worked on a task is saved each time so much more of it has come together; the end of a turn saves it anyway. */
const WORK_SAVE_MS = 5 * 60_000
/** How long a task may be marked as under way with nobody working on it before it is closed as not finished. */
const STALE_TASK_MS = 2 * 60 * 1000
/** In Ultra, an agent the lead started that has sat this long with nothing to do is sent home. */
const IDLE_AGENT_MS = 3 * 60 * 1000

/** Something left for an agent to read with its next turn. `user` marks the user's own message. */
interface Waiting {
  text: string
  itemIds: string[]
  user?: boolean
}
/** Agents that lose their account within this long of each other share one line. */
const SAME_MOVE_MS = 2 * 60 * 1000
/** Past this much conversation, a smaller model would have to cut the conversation down to fit it. */
const LIGHT_LIMIT = 110_000
/** Words that mean "pick up where you were", said to a team that was cut short. */
// Only unqualified consent can restart the whole queue. "Continue, but
// don't deploy" must reach the lead with its restriction before any work.
/** Words about a review under way or what is left of it: when one is open, the model is told how it is picked up. */
const REVIEW_TALK = /\b(?:clips?|videos?|references?|footage|review(?:s|ed|ing)?|re-?attach\w*|natively?|full timeline|pictures?|frames?|sound|audio|continue|carry on|go on|keep going|resume|proceed|next(?: one)?|the rest|remaining|nastavi)\b/i
const CONTINUE = /^\s*(?:please[ ,]+)?(?:continue|carry on|go on|keep going|resume|proceed|pick (?:it )?up|go ahead|nastavi)(?:\s+(?:where (?:you|we|they) left off|the (?:work|tasks)))?(?:[ ,]+please)?[.!\s]*$/i
/** Signs that an agent's process died, as opposed to the agent failing at its work. */
/** What the lead is told when the person hands its work over. */
/** What a permission is about, in one line that still says something when the card is gone. */
const permissionWords = (it: Extract<Item, { kind: 'permission' }>): string => {
  const command = (it.input as { command?: unknown } | undefined)?.command
  const more = typeof command === 'string' ? command : it.toolName === 'ExitPlanMode' ? '' : it.detail || ''
  return more && !it.title.includes(more) ? truncate(`${it.title}: ${more.replace(/\s+/g, ' ')}`, 200) : it.title
}

const awayNote = (until: number | null): string =>
  `<away>\nThe person has handed this work over and is not here${until ? ` until about ${jobClock(until)}` : ' for now'}. Finish it without them. When you ask something, put the choice you recommend first and mark it as recommended: it is taken if nobody answers and it can be changed later. What costs money, sends, deletes or opens something waits for them: go on with the rest, and list at the end what waits.\n</away>`

/** Its program does not have the conversation any more: Claude Code, and Codex. */
const LOST = /No conversation found with session ID|no rollout found for thread id/i
const DIED = /stopped unexpectedly|process exited|exited with code|terminated|ECONNRESET|EPIPE|spawn /i

/**
 * A team tool as a stopped agent's program meets it: refused once its work was stopped, and answered at once
 * when its turn is stopped while the tool is still waiting (a question to a teammate, a video, a sign-in),
 * so nothing it set off keeps working for a reply nobody is waiting for.
 */
export function stoppable(session: AgentSession, tool: TeamTool): TeamTool {
  // Bind to this program when the tool is issued. Reading the session's current
  // signal at call time would let a stale callback borrow a new reply's signal.
  const lifetime = session.turnSignal
  const stopped: ToolOutput = { text: 'Stopped. This call was cancelled. Do not restart it.', isError: true }
  return {
    ...tool,
    run: async (args, signal) => {
      // A race alone cannot prevent tool.run from starting its work.
      if (lifetime.aborted || signal?.aborted || session.stoppingTurn) return stopped
      const both = signal ? AbortSignal.any([signal, lifetime]) : lifetime
      let off = (): void => {}
      const cancelled = new Promise<ToolOutput>((resolve) => {
        const done = (): void => resolve(stopped)
        both.addEventListener('abort', done, { once: true })
        off = () => both.removeEventListener('abort', done)
      })
      try {
        return await Promise.race([tool.run(args, both), cancelled])
      } finally {
        off()
      }
    },
  }
}
/** How far down the team goes: the lead, the agents it works with, and their sub-agents. */
/** Words that mean "everyone" as the receiver of a note. */
const EVERYONE = /^(all|everyone|everybody|team|the team)$/i
/** Names for agents that were started without one. */
const SPARE_NAMES = ['Scout', 'Atlas', 'Nova', 'Juno', 'Orion', 'Vega', 'Lyra', 'Kite', 'Wren', 'Sol', 'Iris', 'Pax']

/** What an agent passes to start another agent in its chat. */
interface SpawnArgs {
  requestKey?: string
  name?: string
  role?: string
  account?: string
  title?: string
  brief?: string
  model?: string
  effort?: string
  after?: string[] | string
}

/** A note on a chat's team board: something every agent in the chat should know. */
interface BoardNote {
  id: string
  title: string
  text: string
  author: string
  ts: number
}

const DEFAULTS: Settings = {
  theme: 'system',
  leadId: null,
  defaultPermission: 'auto',
  defaultCwd: null,
  claudePath: null,
  onboarded: false,
  memoryEnabled: true,
  smartTitles: true,
  notifications: true,
  sidebarCollapsed: false,
  suggestions: true,
  inspector: false,
  keepRunning: false,
  globalHotkey: true,
  launchAtLogin: false,
  browser: true,
  computer: 'ask',
  yourBrowser: 'ask',
  vaultPath: null,
  vaultNotes: 'auto',
  lightTalk: true,
  smartModels: true,
  maxAgents: -1,
  maxPerAgent: 4,
  economy: 'auto',
  recall: true,
  chatNotes: true,
  goalRounds: 12,
  goalCheck: 'fresh',
  handover: true,
  noticeCircles: true,
  worktrees: true,
  remote: false,
  memoryReview: true,
  memoryReviewsPerDay: 12,
}

/** Told that it goes in circles, an agent gets this many more repeats of a step before the app stops its turn. */
const TOLD_SPARE = 4
/** How many times one task may move on because its owner ran out of usage. */
const MAX_MOVES = 3
/** An agent that worked in another chat this recently still counts as a load on its sign-in. */
const ACTIVE_ELSEWHERE_MS = 30 * 60_000
/** Allowance read longer ago than this no longer says an account has room. */
const STALE_USAGE_MS = 30 * 60_000
/** A teammate with this much more allowance left than the lead (as a share of its tighter window) takes the lead's substantial work. */
const SPARE_MARGIN = 0.1
/** How long after a lead's last hand-out its first reply is looked at, when the reply is still under way. */
const FLOOR_LOOK_MS = 90 * 1000
/** A chat cut short this recently before the first start on a new version was cut by the update's own restart, and is picked up again without asking. */
const UPDATE_RESUME_MS = 15 * 60 * 1000
/** The first version that places agents evenly (and keeps a branch on its lead's account): data from an older one is shared out once. */
const SPREAD_SINCE = '3.7.2'
/** Whether version `a` is missing or older than `b` (numeric parts compared in order; anything that is no version counts as older). */
const olderThan = (a: string | undefined, b: string): boolean => {
  if (!a || !/^\d+(\.\d+)*/.test(a)) return true
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0)
  return false
}
/** "A", "A and B", "A, B and C". */
const listNames = (names: string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** A few notes for the scripted demo team to find, so the vault can be shown without touching a real one. */
function demoVault(dir: string): string {
  const root = path.join(dir, 'Demo vault')
  const notes: Record<string, string> = {
    'AGENTS.md': '# Guide for agents\n\nProjects live in `Projects/`, decisions in `Decisions/` (one note each, dated), research in `Knowledge/`. Link notes with their full path.\n',
    'Projects/Storefront.md':
      '---\ntype: project\nstatus: active\nupdated: 2026-11-10\n---\n\n# Storefront\n\nThe web shop. React and Vite, tests with Vitest.\n\n## Decisions\n- [[Decisions/2026-11-02 Three pricing tiers|Three pricing tiers]]\n\n## Open questions\n- Annual discount: 15% or 20%?\n',
    'Decisions/2026-11-02 Three pricing tiers.md':
      '---\ntype: decision\nstatus: accepted\nupdated: 2026-11-02\n---\n\n# Three pricing tiers\n\nStarter, Team and Scale. Annual billing gets a discount; the number is still open. See [[Projects/Storefront|Storefront]].\n',
    'Knowledge/Checkout flows.md':
      '---\ntype: concept\nstatus: evergreen\nupdated: 2026-10-28\n---\n\n# Checkout flows\n\nA hosted checkout page converts better than an embedded form for a first purchase. Webhooks, not redirects, are the source of truth for payment.\n\nSource: [Webhooks: order, retries and signatures](https://docs.example.org/payments/webhooks), 2025-10-21\n',
  }
  for (const [rel, text] of Object.entries(notes)) {
    const file = path.join(root, rel)
    if (fs.existsSync(file)) continue
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text, 'utf8')
  }
  return root
}

const esc = (s: string): string => s.replace(/"/g, "'").replace(/[<>]/g, '')

function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout))
  })
}

const clipText = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max)}\n… the rest is too long to show here` : s)

const PORCELAIN: Record<string, ChangedFile['status']> = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'added', T: 'modified', U: 'modified', '?': 'untracked' }

function ago(ts: number): string {
  const m = Math.round((Date.now() - ts) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

const clock = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// Preserve conclusions, caveats and worktree paths at the end of long reports.
export function boundedReport(text: string, limit: number): string {
  if (text.length <= limit) return text
  const gap = '\n[… middle of report omitted …]\n'
  const tail = Math.floor(limit / 3)
  return text.slice(0, limit - gap.length - tail) + gap + text.slice(-tail)
}

export { incompleteReport, saysDone }

/** How a task's report begins where its reader gets it. */
const resultTag = (id: string): string => `<task-result id="${id}"`

/** The tools an agent changes files with. */
const EDITS = /^(?:Edit|Write|MultiEdit|NotebookEdit|FileChange|mcp__team__change_files)$/

/** Kinds of small message the coding briefing covers as it stands (Hub.staysCoding). */
const STAYS_CODING: ReadonlySet<string> = new Set(['other', 'bug', 'question', 'talk', 'resume', 'technical'])

export class Hub implements SessionHost {
  settings: Settings
  accounts: AccountManager
  memory: MemoryStore
  /** The skills library: what the team studied and checked, and what ships with the app. */
  skills: SkillLibrary
  /** Memory with receipts: the look back that fills memory, and search over every chat's own words. */
  reviewer!: MemoryReview
  history!: Recall
  learning: Learning
  /** Every study as it happens, for Cortex and the chat it runs in. */
  studies: LiveStudies
  /** What the agents really cost this computer, measured (resources.ts). */
  readonly resources: Resources
  tracer!: Tracer
  /** Watches and the inbox (src/main/watches.ts). */
  watches!: Watches
  /** What a run nobody is watching is held to, and who may pay for it (src/main/guard.ts). */
  readonly guard: Guard
  /** Full access, decided at once: what would have waited for the user, checked by a second model and logged (src/main/fullaccess.ts). */
  readonly fullAccess: FullAccess
  /** The caps for unattended runs until guard.ts offers its own (as `guard`). */
  private watchGate!: UnattendedGate
  connectors: ConnectorStore
  grokBot: GrokBot
  private social: SocialBroker
  /** What waits to go out (src/main/safe/outbox.ts), copies outside a chat's folder, and what is asked before a step. */
  readonly outbox: Outbox
  readonly kept: KeptCopies
  private readonly safe: SafeGuard
  /** What became of things in the tray, told with an agent's next turn. */
  private outNews = new Map<string, string[]>()
  chats = new Map<string, Chat>()
  private sessions = new Map<string, AgentSession>()
  private reviewAccess = new WeakMap<Chat, AbortController>()
  private onlineReviews = new AbortController()
  private tasks = new Map<string, Task[]>()
  private placementOrder = 0
  private lastPlaced = new Map<string, number>()
  private awaitingBrief = new Map<string, { chatId: string; base: string; by: string; until: number }>()
  private asks = new Map<string, OpenAsk>()
  private parallelOffers = new Map<string, AbortController>()
  private reviewedTurns = new WeakMap<AgentSession,string>()
  private parallelReviews = new Set<string>()
  /** One writer at a time in each project's folder. */
  readonly folderLine = new FolderLine()
  private chatter = new Map<string, number[]>()
  /** Who is waiting on whom for an answer, by session key. */
  private asking = new Map<string, string>()
  /** Reports and notes waiting to be read with the reader's next piece of work, by session key. */
  private waiting = new Map<string, Waiting[]>()
  private waitTimers = new Map<string, NodeJS.Timeout>()
  /** When each of those goes off. */
  private waitDue = new Map<string, number>()
  /** Chats whose lead ran out of allowance and was already offered a switch: the lead's id. One offer per dry spell. */
  private dryOffer = new Map<string, string>()
  /** Chats in Ultra due a look for agents that have sat idle. */
  private sweeps = new Map<string, NodeJS.Timeout>()
  /** Tasks stopped by whoever handed them out (not by the user), by chat and task id. */
  private stoppedBy = new Map<string, string>()
  /** Tasks taken back when the user stopped the lead in mid-reply, by `${chatId}:${taskId}`: however they end, the lead is not woken for it. */
  private takenBack = new Set<string>()
  /** Messages on their way to another chat, on disk until they have arrived. */
  readonly moves: Moves
  /** A fingerprint of the briefing each agent's running process was given, by session key. */
  private briefs = new Map<string, string>()
  /** Per session: a fingerprint of the last turn context its conversation was given (turnContext), and whether it has the team tools. */
  private contextSent = new Map<string, string>()
  /** Per session: the fuller methods (building, research) its conversation was already given with an Auto note (prompts.ts autoNote). */
  private methodsTold = new WeakMap<AgentSession, Set<string>>()
  /** The checks set this to test turnContext on the scripted team, which otherwise gets none. */
  contextInDemo = false
  /** Per session: the model its conversation was last started or resumed on, and the task its last task turn was for (freshStart). */
  private convModel = new Map<string, string>()
  /** What was chosen for the account when that conversation last started, to tell when the person chose another one since. */
  private convChosen = new Map<string, string>()
  private convTask = new Map<string, string>()
  /** Tasks whose turn the app stopped because it stopped getting anywhere, with why ("chatId:taskId"). */
  private haltedTasks = new Map<string, { why: string; limit: boolean }>()
  private sessionTools = new Map<string, boolean>()
  /** Per session: the services opened before its conversation has an id to keep them under (openIn). */
  private opened = new Map<string, string[]>()
  /** Per session: seldom used tools its work asks for (wants). */
  private asksFor = new Map<string, Set<string>>()
  /** Who is in the middle of a reply right now. Kept on disk, so a crash leaves a trace of what was cut short. */
  private running = new Map<string, Set<string>>()
  private saveRunning = debounce(() => writeJson(this.file('running.json'), Object.fromEntries([...this.running].map(([k, v]) => [k, [...v]]))), 250)
  private quiet = new Map<string, symbol>()
  /** Chats whose lead is working a message in Ultra or Go crazy right now: their agent cap is raised. */
  private ultraRun = new Map<string, 'ultra' | 'gocrazy'>()
  folders: Folder[] = []
  /** Each chat's team board, read from disk the first time it is needed. */
  private boards = new Map<string, BoardNote[]>()
  /** Accounts whose strongest model hit its own limit, and until when to stay off it. */
  private capped = new Map<string, number>()
  /** Tasks waiting for an account's allowance to refill, by task key. */
  private parked = new Map<string, { at: number; run(): void; timer: NodeJS.Timeout }>()
  /** Since when each running task has had nobody working on it, by chat and task id. */
  private staleSince = new Map<string, number>()
  /** Chats whose vault note is due to be brought up to date. */
  private noteTimers = new Map<string, NodeJS.Timeout>()
  /** Task lists are written a moment after they change, not at every change (later.ts). */
  private readonly handoffStore = new HandoffStore()
  readonly taskWrites = new LaterWrites(undefined, (file, rows) => this.handoffStore.snapshot(file, rows as Task[]))
  private toolServer = new ToolServer()
  /** Phone and remote: off until switched on in Settings. What it can reach of the hub is listed in remote.ts (RemoteHub). */
  readonly remote: RemoteServer = new RemoteServer(this)
  /** Shared projects (src/main/rooms.ts): joined by a code, carried by the remote server. What they can reach of the hub is this. */
  readonly rooms: Rooms = new Rooms({
    dataDir: '',
    remote: this.remote,
    remoteOn: async () => {
      // One switch-on at a time: the server first, then the setting that remembers it (which finds it on already).
      if (!this.remote.listening) await this.remote.setOn(true)
      if (this.remote.listening && !this.settings.remote) this.updateSettings({ remote: true })
      return this.remote.listening
    },
    hasChat: (id) => this.chats.has(id),
    sharedChat: (name) => {
      const chat = this.createChat({ cwd: null, title: name })
      chat.titleLocked = true
      return chat
    },
    markShared: (id, shared) => {
      const chat = this.chats.get(id)
      if (!chat) return
      const first = !!shared && !chat.everShared
      if (first) chat.everShared = true
      if (!first && JSON.stringify(chat.shared || null) === JSON.stringify(shared)) return
      chat.shared = shared || undefined
      this.saveChats()
      this.emit({ type: 'chat', chat })
    },
    deliver: (id, row, text, from) => {
      const chat = this.chats.get(id)
      const lead = chat && this.lead(chat)
      if (!chat || !lead) return
      this.openChat(id)
      const session = this.session(chat, lead)
      const item: Item = { id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: row }
      session.add(item)
      // Words from another person's team reach the lead between turns, as a teammate's note would. They are only ever text.
      if (text) session.enqueue({ kind: 'team', text, origin: { kind: 'peer', name: from || 'Shared project' }, itemIds: [item.id] })
    },
    space: (id) => this.duo.shared(id),
  })
  /** Two people on one project, carried by its own Git remote (src/main/duo). */
  readonly duo: DuoDoor = new DuoDoor({
    dataDir: () => this.dataDir,
    chat: (id) => this.chats.get(id) || null,
    newChat: (name, cwd) => {
      const chat = this.createChat({ cwd, title: name })
      chat.titleLocked = true
      return chat.id
    },
    markShared: (id, shared) => (this.rooms as unknown as { host: { markShared(id: string, s: typeof shared): void } }).host.markShared(id, shared),
    deliver: (id, row, text, from) => (this.rooms as unknown as { host: { deliver(...a: unknown[]): void } }).host.deliver(id, row, text, from),
    projects: () => path.join(this.host.demo ? this.dataDir : os.homedir(), 'Documents'),
    hold: (c) => this.outbox.put({ ...c, accountId: c.agentId, service: 'shared-project', serviceName: 'Shared project', tool: 'shared_work', what: 'piece', by: 'duo' })!,
    held: (id) => this.outbox.item(id),
    bring: (id, about, work, files) => {
      const chat = this.chats.get(id)
      return chat ? this.undo.join(chat, { task: `space:${about.title}`, agent: about.from }, work, async (r) => files(r)) : work()
    },
    joins: (id, files) => void keepJoin(this.dataDir, id, files),
  })
  /** Goals and loops: what keeps a chat working without the user typing again. */
  readonly auto: Autopilot
  /** Watches each account's usage and moves work on before it runs out, or as soon as it has. */
  readonly failover: Failover
  readonly hands: Hands
  /** When the person was last here, and what happened since (src/main/away.ts). */
  readonly away: Away
  /** What each chat has to show beside the conversation (src/main/preview). */
  readonly results: Results
  /** Figures a live answer names a file for (src/main/figures.ts). */
  readonly figures: FigureReader
  /** Choices offered while the work goes on (src/main/forks.ts). */
  readonly forks: Forks
  readonly things: Things
  /** Which files of a project a request is about (src/main/code). */
  readonly map: ProjectMap
  /** The documents in the chats' folders (src/main/docs). */
  readonly docs: FolderDocs
  private docsRoom?: Keeping
  /** How long commands take in each project (src/main/command-times.ts). */
  private times: CommandTimes
  /** What the start page says about a folder: good next steps, and what was finished lately (src/main/next-steps.ts). */
  readonly next: NextSteps
  /** Sends the lead back by itself when its work left something failed behind (src/main/repair.ts). */
  readonly repairs: Repairs
  /** What a larger job is held to, and its proof (src/main/engine/points.ts). Nothing of it is there while the engine is off. */
  private readonly points: Points
  /** Carries a job to its end, whatever comes between (src/main/engine). */
  readonly engine: Engine
  private vault: Vault | null = null
  private saveChats: ReturnType<typeof debounce<[]>>
  private chatIndexSaved = false
  /** The list of chats was read whole at the start, as last saved: only then does a chat that is not in it count as deleted. */
  private chatsRead = false
  private timer: NodeJS.Timeout | null = null
  private claudeUpdates = new ClaudeUpdates()
  private renewTimer: ReturnType<typeof setInterval> | null = null

  readonly dataDir: string
  private ledger: UsageLedger
  /** Long output outside the conversation, and what matters kept when one gets shorter (src/main/saver). */
  readonly saver: HubSaver
  /** Finished jobs kept as a button (src/main/buttons). */
  readonly buttons: Buttons
  /** Pages and tables that are made anew when their source changes (src/main/stay). */
  readonly stay: Stay
  /** What everything cost: the ledger and the earlier history, priced (the usage page's spend report). */
  readonly spend: Spend
  /** The Operator teammate: its engine, its errands one at a time, what the window shows of it. */
  readonly operator: OperatorService

  private upgraded = false
  /** The version before this one, on the first start after an update. */
  private upgradedFrom?: string

  constructor(private host: HubHost) {
    this.dataDir = host.dataDir
    // ENSEMBLE_ENGINE=all: the older checks with the engine on, to see that it stays out of their way.
    if (host.demo) demoProjects(this.demoFolders())
    this.engine = new Engine(!!host.engine || (!!host.demo && process.env.ENSEMBLE_ENGINE === 'all'), this.engineHost())
    this.points = new Points(this.engine, {
      checker: (chat, brief) => {
        const lead = this.lead(chat)
        const name = lead && this.freshHead(chat, lead, brief, 'opens and uses what was made, and did none of it', 'Check that every point holds')
        const a = name && this.accounts.byName(name, chat.id)
        return (a && this.tasksOf(chat.id).findLast((t) => t.to === a.id)?.id) || null
      },
      request: (chat, cause) => {
        const asked = this.sessionsOf(chat.id).flatMap((s) => s.items.flatMap((i) => (i.kind === 'user' && !i.withdrawn && (!cause.length || cause.includes(i.id)) ? [i.text] : [])))
        return asked.at(-1) || chat.title
      },
    })
    this.engine.use({ proof: this.points })
    if (this.engine.on) this.engine.use({ runs: new Runs(this.engine), stopped: new Stopped(this.engine) })
    this.ledger = new UsageLedger(this.dataDir)
    this.saver = new HubSaver(this.dataDir)
    // What everything cost (src/main/spend.ts). The demo team reads nobody's session files: it gets invented history.
    this.spend = new Spend({
      dataDir: this.dataDir,
      ledger: () => this.ledger.read(400),
      accounts: () => [
        ...this.accounts.accounts.map((a) => ({ id: a.id, name: a.name, provider: a.provider, plan: this.accounts.statuses.get(a.id)?.plan, pays: this.accounts.statuses.get(a.id)?.pays, configDir: a.configDir })),
        ...[...this.chats.values()].flatMap((c) => (c.agents || []).map((a) => ({ id: a.id, name: a.name, provider: a.provider, base: baseOf(a) }))),
      ],
      planPrices: () => this.settings.planPrices,
      home: host.demo ? null : os.homedir(),
      demoHistory: host.demo ? () => demoSpendHistory(this.accounts.accounts.map((a) => ({ id: a.id, provider: a.provider }))) : undefined,
    })
    this.operator = new OperatorService({
      engine: host.operator?.engine ?? createDemoOperatorEngine(),
      computer: host.operator ? host.operator.computer : createDemoComputer(),
      demo: !host.operator,
      dataDir: host.dataDir,
      roots: host.operator?.roots,
      openExternal: host.operator?.openExternal,
      emit: (ev) => this.host.emit(ev),
      log: (line) => console.log(`[operator] ${line}`),
      onTeammate: (on, st) => this.accounts?.setOperator(on, { ...st, checkedAt: Date.now() }),
    })
    fs.mkdirSync(path.join(this.dataDir, 'chats'), { recursive: true })
    setTimeout(() => void foldLogs(path.join(this.dataDir, 'chats'), (c, a) => {
      if (a !== 'tasks') return this.sessions.has(`${c}:${a}`)
      const file = path.join(this.dataDir, 'chats', c, 'tasks.json')
      return this.handoffStore.disk.open(file) || this.handoffStore.disk.broken(file)
    }), 8000).unref()
    const saved = readJson<Partial<Settings>>(this.file('settings.json'), {})
    this.settings = { ...DEFAULTS, ...saved }
    // First run: if Obsidian has a vault open on this computer, that is the team's library.
    if (!('vaultPath' in saved)) this.settings.vaultPath = host.demo ? (NEW_USER ? null : demoVault(this.dataDir)) : detectVaults()[0]?.path || null
    this.openVault()
    this.hands = new Hands(
      {
        dataDir: this.dataDir,
        settings: () => this.settings,
        updateSettings: (patch) => void this.updateSettings(patch),
        emit: (ev) => this.emit(ev),
        frame: (f) => host.frame?.(f),
        stop: (chatId, accountId) => void this.stop(chatId, accountId),
        allowVideo: (session) => !this.guard.unattended(session.chat) && !session.offlineTurn
          && (this.host.demo || (session.busy && !session.stoppingTurn && this.sessions.get(session.key) === session)),
        // The person's browser connected or went away: each agent's tools and briefing are made again before its next turn.
        changed: () => {
          this.spare.drop()
          for (const s of this.sessions.values()) s.recycle()
        },
      },
      host.hands || {},
    )
    this.accounts = new AccountManager({
      dataDir: this.dataDir,
      demo: host.demo,
      googleDisconnected: (id) => this.disconnectGoogle(id),
      modelsChanged: (id) => {
        this.spare.drop()
        for (const s of this.sessions.values()) if (this.accounts.baseId(s.account.id) === id) s.recycle()
      },
      emit: (ev) => {
        this.emit(ev)
        // Every change in an account's usage is a chance to move work on before it fails.
        if (ev.type === 'account-usage') this.failover?.observe(ev.usage.accountId)
      },
      claudePath: () => this.settings.claudePath,
      leadId: () => this.settings?.leadId ?? null,
    })
    this.memory = new MemoryStore(this.dataDir, (ev) => this.emit(ev))
    this.skills = new SkillLibrary({
      curatedDir: this.curatedSkills(),
      dataDir: this.dataDir,
      demo: !!host.demo,
      emit: (ev) => this.emit(ev),
      // The check is a model that knows nothing of the chat (never the lead's own session), on the route the goal checker uses.
      judge: async (system, prompt) => ({ text: await this.askLight(system, prompt, { model: 'sonnet', timeoutMs: 120_000 }), by: 'Independent check' }),
    })
    this.studies = new LiveStudies({
      dataDir: this.dataDir,
      emit: (ev) => this.emit(ev),
      skills: () => this.skills,
      library: (chatId) => {
        const v = this.vaultInfo()
        // What others can see is only added to when the person says so.
        const shared = !!chatId && (!!this.chats.get(chatId)?.shared || !!this.rooms?.shared(chatId))
        return v ? { lib: libraryFor(v.path, { stateDir: path.join(this.dataDir, 'cortex') }), auto: this.settings.vaultNotes === 'auto' && !shared } : null
      },
      makeLibrary: () => !!this.createVault(),
      noted: (rel) => this.vaultNoted(rel),
      ahead: (s) => this.studyAhead(s),
    })
    this.history = new Recall({
      dataDir: this.dataDir,
      chats: () => [...this.chats.values()],
      liveItems: (chatId, accountId) => this.sessions.get(`${chatId}:${accountId}`)?.items || null,
      live: () => [...this.sessions.values()].map((s) => ({ chatId: s.chat.id, accountId: s.account.id, items: s.items })),
      nameOf: (id) => this.accounts.get(id)?.name || 'a teammate',
      // The scripted demo team keeps everything on one thread, so its checks are the same on every run.
      worker: host.demo ? null : workerFile(),
    })
    // Read the transcripts into the index now, in the background, so the first search does not wait.
    if (!host.demo) this.history.warm()
    // Notes that waited for a yes before their own words were enough: gone through once, when the start is over.
    if (!host.demo) setTimeout(() => void this.reviewer.earlier().catch((e) => console.error('[memory review]', (e as Error).message)), 20_000).unref?.()
    this.reviewer = new MemoryReview({
      dataDir: this.dataDir,
      demo: !!this.host.demo,
      settings: () => this.settings,
      chat: (id) => this.chats.get(id),
      lead: (chat) => this.lead(chat),
      items: (chat, accountId) => {
        const a = this.accounts.get(accountId)
        return a ? this.session(chat, a).items : []
      },
      shared: (chat) => !!this.rooms?.shared(chat.id),
      proof: (chat, accountId, itemId) => this.proofOf(chat, accountId, itemId),
      ask: (system, prompt, account, signal) => this.askLight(system, prompt, { account: account || undefined, signal, timeoutMs: 90_000 }),
      gate: () => (this as unknown as { guard?: UnattendedGate }).guard || null,
      spare: () => this.accounts.accounts.find((a) => a.enabled && this.accounts.isReady(a.id) && !this.accounts.limitedUntil(a.id) && this.accounts.supply(a.id).state === 'ok') || null,
      account: (id) => this.accounts.get(id),
      wait: (ms) => this.wait(ms),
      memory: this.memory,
      row: async (chatId, accountId, itemId) => {
        const live = [...this.sessions.values()].filter((s) => s.chat.id === chatId).flatMap((s) => s.items).find((i) => i.id === itemId)
        if (live || !accountId || !/^[\w-]+$/.test(accountId)) return live || null
        return (await this.readTranscript(path.join(this.dataDir, 'chats', chatId, `${accountId}.json`))).find((i) => i.id === itemId) || null
      },
    })
    this.learning = new Learning(this.dataDir, Date.now, host.engine ? PROVEN_POLICY : undefined)
    this.tuner = new Tuner(this.dataDir, {
      chats: () => this.chats.values(),
      tasks: (id) => this.tasksOf(id),
      model: (chat) => {
        const a = this.lead(chat)
        return (a && (this.sessions.get(`${chat.id}:${a.id}`)?.state.model || (chat.leadOn?.on !== 'mid' && this.pace.modelOf.get(a.id)))) || ''
      },
      lead: (chat) => this.lead(chat)?.id,
      unattended: (chat) => this.guard.unattended(chat),
      edited: (id, since) => this.sessionsOf(id).some((s) => s.items.some((i) => i.kind === 'tool' && i.ts >= since && i.status !== 'error' && EDITS.test(i.name))),
      evidence: (id, from) => this.evidence(id, { kind: 'since', from }),
    }, undefined, host.demo ? demoTuned() : undefined)
    this.standings = new Standings({
      chat: (id) => this.chats.get(id),
      agents: (id) => this.sessionsOf(id).map((s) => ({ id: s.account.id, name: s.account.name, state: s.state, items: s.items })),
      tasks: (id) => this.tasksOf(id),
      leadId: (chat) => this.lead(chat)?.id,
      job: (id) => {
        const job = this.engine.jobs.of(id)
        return job?.state === 'waiting' ? job.waiting : undefined
      },
      held: (id) => {
        for (const s of this.sessionsOf(id)) {
          const supply = this.accounts.supply(this.accounts.baseId(s.account.id))
          // Only what is brought to them by itself: after Stop, notes stay for the next message and nothing goes on.
          if (supply.state === 'out' && this.waiting.get(s.key)?.length && this.waitTimers.has(s.key)) return { who: s.account.name, until: supply.until ?? undefined }
        }
        return null
      },
      changed: (chat) => {
        if (this.chats.has(chat.id)) this.emit({ type: 'chat', chat })
      },
    })
    this.pace = new PaceWatch(new PaceLog(this.dataDir, host.demo ? demoPace : undefined), {
      tasks: (id) => this.tasksOf(id),
      states: (id) => this.sessionsOf(id).map((s) => s.state),
      leads: (chat, id) => this.lead(chat)?.id === id,
      out: (chat, id) => this.stillOut(chat, id),
      waits: (chat, id, item) => {
        const row = this.sessions.get(`${chat.id}:${id}`)?.items.findLast((i) => i.id === item)
        return row?.kind === 'user' && !!row.queued
      },
      over: (chat, ms, waited, more, cut) => this.tuner.end(chat, ms, waited, more, cut),
      changed: (chat) => {
        if (!this.chats.has(chat.id)) return
        this.saveChats()
        this.emit({ type: 'chat', chat })
      },
    })
    // The scripted demo team starts no agent programs, so what this computer could carry says nothing
    // about it: a 4-core laptop or a CI runner would otherwise cut the scripted Go crazy run short at
    // 24 agents (cores x 6) where the script has about 29. It gets the room of a large computer.
    if (host.demo) this.machine = { free: () => 64 * 1024 ** 3, total: () => 128 * 1024 ** 3, cores: () => 64 }
    this.resources = new Resources({ file: this.file('resources.json'), busy: () => this.busyByProvider(), onSample: () => this.emit({ type: 'capacity', capacity: this.capacity() }) })
    // The execution trace is written from what the hub already knows; see src/main/trace.ts.
    this.tracer = new Tracer({
      dataDir: this.dataDir,
      accepts: (id) => this.chats.has(id),
      chat: (id) => this.chats.get(id),
      who: (id) => this.accounts.get(id),
      items: (chatId, accountId) => this.sessions.get(`${chatId}:${accountId}`)?.items || [],
      tasks: (chatId) => this.tasks.get(chatId) || [],
      output: (id) => this.engine.runs?.tail?.(id) || '',
      // The scripted team changes no files. A checked chat (a watch) and one working in the home folder are told by their commands' own folder.
      folder: (chatId, agent) => (host.demo ? null : this.tasksOf(chatId).find((t) => t.to === agent && t.status === 'running' && t.worktree?.state === 'active')?.worktree?.path || this.chats.get(chatId)?.cwd || null),
    })
    this.moves = Moves.in(this.dataDir)
    const folders = (id: string): string[] | null => {
      const chat = this.chats.get(id)
      return chat ? [chat.cwd, ...this.tasksOf(id).filter((t) => t.worktree?.state === 'active').map((t) => t.worktree!.path), ...(host.demo ? [demoSiteDir(chat.cwd)] : [])] : null
    }
    this.results = new Results({
      dataDir: this.dataDir,
      emit: (ev) => this.emit(ev),
      name: (id) => this.accounts.get(id)?.name || '',
      settled: (id, file) => {
        const wt = this.tasksOf(id).map((t) => t.worktree).find((w) => !!w && w.state !== 'active' && !path.relative(w.path, file).startsWith('..') && !path.isAbsolute(path.relative(w.path, file)))
        return wt ? path.join(wt.repo, path.relative(wt.path, file)) : null
      },
      busy: (id) => [...this.sessions.values()].some((s) => s.chat.id === id && s.busy),
      rows: (id) => { this.openChat(id); return this.sessionsOf(id).flatMap((s) => s.items) },
      folders,
      broughtBack: (id, files) => {
        const chat = this.chats.get(id)
        if (!chat) return
        for (const f of files) if (f.newer.length < 400_000 && !f.newer.subarray(0, 8000).includes(0)) this.byHand.broughtBack(chat, path.relative(chat.cwd, f.file).replace(/\\/g, '/'), f.newer.toString('utf8'), f.older.toString('utf8'))
        this.byHand.asIs(chat.cwd, files.map((f) => f.file))
      },
    })
    this.figures = new FigureReader(folders)
    this.forks = new Forks({
      id: () => uid('f'),
      folders,
      sessions: (id) => { this.openChat(id); return this.sessionsOf(id) },
      tell: (chat, account, text) => this.tellFork(chat, account, text),
      alone: (chat) => this.guard.unattended(chat),
      decided: (chat, item) => this.engineAside(chat, item),
      esc,
      ways: {
        id: () => uid('f'), esc,
        place: (chatId) => this.storage.place({ kind: 'temporary', name: 'Three versions', chatId }),
        home: (chatId) => path.join(this.dataDir, 'chats', chatId, 'ways'),
        took: (chat, taken, others, what) => void this.byHand.took(chat, taken, others, what),
        look: (file, bound) => this.results.lookOver(file, bound),
        show: (chat, account, file, title) => void this.results.show(chat.id, account.name, { path: file, title }).catch(() => undefined),
      },
    })
    this.things = new Things({
      dataDir: this.dataDir,
      emit: (ev) => this.emit(ev),
      chats: () => this.chatList(),
      chat: (id) => this.chats.get(id),
      busy: (id) => [...this.sessions.values()].some((s) => s.chat.id === id && s.busy) || this.tasksOf(id).some((t) => t.status === 'running' || t.status === 'queued') || !!this.repairs?.busy(id),
      lead: (chat) => this.lead(chat) || undefined,
      rows: (id, accountId) => this.sessions.get(`${id}:${accountId}`)?.items,
      records: (id, from, budget) => this.tracer.recent(id, from, budget).then((r) => r.recs),
      writtenAt: (id) => this.tracer.writtenAt(id),
      made: (id) => this.results.made(id),
    })
    this.away = new Away({
      dataDir: this.dataDir,
      chats: () => this.chatList(),
      tasks: (chatId) => this.tasksOf(chatId),
      lead: (chat) => this.lead(chat)?.id,
      atWork: (chatId) => {
        const on = [...this.sessions.values()].filter((s) => s.chat.id === chatId && s.busy)
        return { busy: on.map((s) => s.account.id), waiting: on.filter((s) => s.state.phase === 'waiting').map((s) => s.account.id) }
      },
      read: (chatId, from, budget) => this.tracer.recent(chatId, from, budget),
      writtenAt: (chatId) => this.tracer.writtenAt(chatId),
      who: (id) => this.accounts.get(id),
      base: (id) => this.accounts.get(id)?.spawned?.base || id,
      offer: (offer) => this.emit({ type: 'away', offer }),
    })
    this.next = new NextSteps({
      dataDir: this.dataDir,
      chats: () => this.chatList(),
      busy: (chatId) => [...this.sessions.values()].some((s) => s.chat.id === chatId && s.busy),
      lead: (chat) => this.lead(chat) || undefined,
      rows: (chatId, accountId) => this.sessions.get(`${chatId}:${accountId}`)?.items,
      records: (chatId, from, budget) => this.tracer.recent(chatId, from, budget).then((r) => r.recs),
      look: (chatId, since) => this.results.lookSince(chatId, since),
      elsewhere: (cwd) => this.beganHere(cwd),
    })
    this.fullAccess = new FullAccess({
      dataDir: this.dataDir,
      chat: (id) => this.chats.get(id),
      agentName: (id) => this.accounts.get(id)?.name || 'An agent',
      request: (chatId, agentId) => this.requestOf(chatId, agentId),
      context: (chatId, agentId) => this.lastLines(chatId, agentId),
      judge: realJudge((system, prompt, o) => this.judgeAsk(system, prompt, o)),
      trace: (chatId, rec) => this.tracer.guard(chatId, rec as Parameters<Tracer['guard']>[1]),
      tellLead: (chatId, agentId, text) => {
        const chat = this.chats.get(chatId)
        const lead = chat ? this.lead(chat) : null
        if (!chat || !lead || lead.id === agentId) return null
        this.session(chat, lead).enqueue({ kind: 'auto', text, origin: { kind: 'human' }, itemIds: [] })
        return lead.name
      },
      changed: () => {},
    })
    this.guard = new Guard({
      dataDir: this.dataDir,
      fullAccess: (step) => this.fullAccess.decide(step),
      tray: ({ chatId, agentId, tool, input }) => {
        const m = /^mcp__(.+?)__(.+)$/.exec(tool)
        const chat = this.chats.get(chatId)
        if (!m || m[1] === 'team' || !chat || !goesOut(m[1], m[2], input)) return undefined
        return this.outbox.hold({ chatId, agentId, accountId: this.accounts.baseId(agentId), service: m[1], tool: m[2], input, cwd: chat.cwd })
      },
      caps: () => this.settings.unattended,
      accounts: () => this.guardAccounts(),
      chat: (id) => this.chats.get(id),
      secrets: () => this.accounts.accounts.map((a) => a.configDir || '').filter((d) => d && !d.startsWith('demo:')),
      // Only Codex, which keeps its commands in a sandbox of its own on every system (seen to hold
      // on Windows: writes outside the folder and the network refused). Claude Code has a sandbox
      // on macOS, Linux and WSL2 and providers/claude.ts can switch it on, but nobody has run that
      // on a real machine yet, so an unattended Claude agent has no shell anywhere.
      sandboxed: (_chatId, agentId) => !host.demo && shellSandboxed(this.accounts.get(agentId)?.provider),
      addItem: (chatId, agentId, item) => {
        const chat = this.chats.get(chatId)
        const a = this.accounts.get(agentId)
        if (chat && a) isAsk(item) ? this.session(chat, a).addStanding(item) : this.session(chat, a).add(item)
      },
      patchItem: (chatId, agentId, itemId, patch) => this.sessions.get(`${chatId}:${agentId}`)?.patch(itemId, patch),
      wake: (chatId, agentId, text) => {
        const chat = this.chats.get(chatId)
        const a = this.accounts.get(agentId)
        if (chat && a && !a.spawned?.gone) this.session(chat, a).enqueue({ kind: 'auto', text, origin: { kind: 'human' }, itemIds: [] })
      },
      attention: (chatId, agentId, what) => {
        const s = this.sessions.get(`${chatId}:${agentId}`)
        if (s) this.onAttention(s, what)
      },
      trace: (chatId, rec) => this.tracer.guard(chatId, rec as Parameters<Tracer['guard']>[1]),
    })
    this.watchGate = fallbackGate({ file: this.file('watch-caps.json'), now: () => Date.now(), accounts: () => this.watchAccounts() })
    const kept = buttonsHost({
      hub: this,
      dataDir: this.dataDir,
      demo: host.demo,
      ask: (system, prompt, signal, cost) => this.askLight(system, prompt, { model: 'sonnet', timeoutMs: 120_000, signal, cost }),
      session: (chatId, agentId) => {
        const chat = this.chats.get(chatId)
        const a = this.accounts.get(agentId)
        return chat && a && !a.spawned?.gone && this.accounts.isReady(a.id) && !this.accounts.limitedUntil(a.id) ? this.session(chat, a) : undefined
      },
      wants: (session) => this.wants(session, 'keep_button'),
      unattended: (chat) => this.guard.unattended(chat),
      items: (id) => this.sessionsOf(id).flatMap((s) => s.items),
      emit: (ev) => this.emit(ev),
    })
    this.buttons = new Buttons({ ...kept, other: (chatId, agentId, button, files) => this.stay.take(chatId, agentId, button, files) })
    this.stay = new Stay(stayHost({
      kept,
      emit: (ev) => this.emit(ev),
      ended: (chatId, agentId, said) => this.stay.turnEnded(chatId, agentId, said),
      session: (chatId, agentId) => {
        const chat = this.chats.get(chatId)
        const a = this.accounts.get(agentId)
        return chat && a && !a.spawned?.gone && this.accounts.isReady(a.id) && !this.accounts.limitedUntil(a.id) ? this.session(chat, a) : undefined
      },
      wants: (session) => this.wants(session, 'keep_button'),
      remade: (chatId, file) => void this.results.remade(chatId, file).then(() => this.things.again(chatId)).catch(() => undefined),
      say: (title, body, chatId) => {
        if (this.host.isFocused()) this.emit({ type: 'toast', level: 'info', text: `${title}. ${body}` })
        else if (this.settings.notifications) this.host.notify(title, body, { chatId })
      },
    }))
    this.watches = new Watches({
      dataDir: this.dataDir,
      demo: host.demo,
      now: () => Date.now(),
      emit: (ev) => this.emit(ev),
      // New inbox items: a line in the window when it is in front, a desktop notice when it is not.
      notify: (title, body, chatId) => {
        if (this.host.isFocused()) this.emit({ type: 'toast', level: 'info', text: body ? `${title}: ${body}` : title })
        else if (this.settings.notifications) this.host.notify(title, body, { chatId: chatId || '' })
      },
      gate: () => (this as unknown as { guard?: UnattendedGate }).guard ?? this.watchGate,
      ask: (accountId, system, prompt, signal) => this.watchAsk(accountId, system, prompt, signal),
      busy: () => [...this.sessions.values()].some((x) => x.busy && !x.chat.watchId),
      handTo: (w, title, body, accountId) => this.watchHand(w, title, body, accountId),
      teamBusy: () => this.watchTeamBusy(),
      cwdOf: (id) => this.chats.get(id)?.cwd,
      button: (id, signal) => pressByClock(this.buttons, id, signal),
      github: new Github(host.demo),
      ...(host.demo ? { fetchText: async (url: string) => this.played.demoWatchPage(url) } : {}),
    })
    this.connectors = new ConnectorStore(this.dataDir, host.sealer, !!host.demo)
    this.grokBot = new GrokBot(path.join(this.dataDir, 'grok-bot.json'), host.sealer, !!host.demo)
    this.social = new SocialBroker(this.connectors)
    this.outbox = new Outbox({
      file: this.file('outbox.json'),
      link: (service, accountId, by) => (by === 'social' ? this.connectors.socialStamp(service, accountId) : this.connectors.link(service, accountId)),
      send: (i) => i.by === 'duo' ? this.duo.sendHeld(i, this.accounts.get(i.agentId)?.name) : (i.by === 'social' ? this.social.sendHeld(i.accountId, i.service, i.tool, i.payload) : this.connectors.callOnce(i.service, i.accountId, i.rev || '', i.tool, JSON.parse(i.payload) as Record<string, unknown>)),
      changed: (view) => this.emit({ type: 'outbox', view }),
      tell: (i, words) => this.outTold(i, words),
    })
    finishEdits(this.dataDir)
    this.kept = new KeptCopies(this.dataDir, (at) => this.storage.level(at))
    this.safe = new SafeGuard({
      dataDir: this.dataDir,
      outbox: this.outbox,
      kept: this.kept,
      place: (chatId) => {
        const chat = this.chats.get(chatId)
        const root = this.vault?.root
        return chat ? { cwd: chat.cwd, since: chat.createdAt, own: [chat.cwd, ...this.tasksOf(chatId).flatMap((t) => (t.worktree?.path ? [t.worktree.path] : [])), ...(root ? [root] : []), ...this.storage.temporary] } : null
      },
      asked: (chatId) => this.sessionsOf(chatId).flatMap((s) => s.items).filter((i) => i.kind === 'user' && !i.withdrawn && !i.unsent).sort((a, b) => a.ts - b.ts).slice(-12).map((i) => saidIn(i as TypedRow)).join('\n'),
      steps: (chatId) => [
        ...this.sessionsOf(chatId).flatMap((s) => s.items).flatMap((i) => (i.kind === 'tool' && i.status !== 'running' ? [JSON.stringify(i.input || '').toLowerCase()] : [])),
        ...Object.values(this.engine.jobOf(chatId)?.runs || {}).map((r) => String((r as { command?: unknown }).command || '').toLowerCase()),
      ],
      keep: () => this.settings.keepFolders || [],
      undoOn: () => this.settings.keepUndo !== false,
      ask: async (who, ask) => this.sessions.get(`${who.chatId}:${who.agentId}`)?.askPermission(ask) ?? { decision: 'deny' },
      rehearse: rehearser({ dataDir: this.dataDir, workerFile: rehearseWorkerFile }),
      about: (chatId, file) => this.duo.about(chatId, file),
    })
    // Phone and remote: its keys are sealed like the connectors' (Windows credential encryption), and
    // notifications wait while the window is in front (the person is at the computer).
    this.remote.useHost({ sealer: host.sealer, focused: () => host.isFocused() })
    const troubled = integrityLog.at(-1)
    const list = readJson<Chat[] | null>(this.file('chats.json'), null)
    const trouble = integrityLog.at(-1)
    this.chatsRead = !!list && (trouble === troubled || !trouble?.from?.endsWith('.bak'))
    for (const c of list || []) {
      this.chats.set(c.id, c)
      // Agents that were started inside a chat are kept with it; make them findable by id.
      for (const a of c.agents || []) this.accounts.register(a)
    }
    this.folders = readJson<Folder[]>(this.file('folders.json'), []).sort((a, b) => a.order - b.order)
    this.startup = new StartupSeen(this.file('startup-seen.json'))
    this.map = new ProjectMap({
      dataDir: this.dataDir,
      enabled: () => !!this.host.projectMap && this.settings.projectMap !== false,
      state: (map) => this.emit({ type: 'project-map', map }),
      log: (line) => console.error(line),
    })
    this.docs = new FolderDocs({
      dataDir: this.dataDir,
      battery: () => !!this.host.outside?.().battery,
      enabled: () => !!this.host.projectMap && this.settings.projectMap !== false,
      room: async (at) => {
        const r = await this.docsRoom?.ask(20_000_000, { at, again: 'yes' })
        if (r?.ok) r.done()
        return !r || r.ok
      },
      log: (line) => console.error(line),
    })
    this.results.papers = (file) => this.docs.over(file)
    this.times = host.demo ? new DemoTimes(this.dataDir) : new CommandTimes(this.dataDir)
    this.saveChats = debounce(() => { this.chatIndexSaved = writeJson(this.file('chats.json'), [...this.chats.values()]) }, 400)
    this.auto = new Autopilot({
      demo: host.demo,
      settings: () => this.settings,
      chats: () => this.chats.values(),
      chat: (id) => this.chats.get(id),
      lead: (chat) => this.lead(chat),
      account: (id) => this.accounts.get(id),
      unavailable: (a) => this.unavailable(a),
      session: (chat, a) => this.session(chat, a),
      out: (chat, a) => this.outFrom(chat, a).length,
      under: (chat, a) => {
        const u = this.underWay(chat, a)
        // A finished part whose report was not read yet is not done with: what is judged is what the lead made of it.
        u.tasks += this.owedOf(chat).length
        // It waits for a provider, a refill or the minute after a restart: that is not nothing.
        return this.engine.waits(chat.id) ? { ...u, tasks: Math.max(1, u.tasks) } : u
      },
      started: (chat) => this.engine.goal(chat),
      left: (chat, why, ref) => void (chat.youDecide && this.engine.aside(chat.id, { at: Date.now(), question: truncate(why.replace(/\s+/g, ' '), 200), how: 'set-aside', itemId: ref, kind: 'fork' })),
      handedOver: (chat) => !!this.engine.jobOf(chat.id)?.away,
      sweep: (chat) => this.sweepStale(chat),
      changed: (chat, checkpoint) => {
        // A goal that kept Go crazy going and is now over takes it with it.
        this.syncCrazy(chat)
        this.saveChats()
        if (checkpoint) this.saveChats.flush()
        this.emit({ type: 'chat', chat })
      },
      goalWay: (chat) => this.goalWay(chat),
      checks: async (chat) => goalEvidence(await this.evidence(chat.id, { kind: 'goal' })),
      // From GitHub goals carry a "done when" the app checks itself, from the trace since the goal was set.
      proof: async (chat, goal) => (goal.doneWhen && Object.values(DONE_WHEN).includes(goal.doneWhen as never) ? ghProof(goal.doneWhen, await this.tracer.read(chat.id, { since: goal.createdAt })) : null),
      preface: (chat, a) => {
        const pre = this.takeWaiting(chat, a)
        return { text: this.catchUp(chat, a) + pre.text, itemIds: pre.itemIds }
      },
      tell: (title, body, chat, accountId) => this.tell(title, body, chat, accountId),
      stop: (chat) => this.stop(chat.id),
      // A wrong verdict costs a whole round of the lead's work, so the check gets a model that can judge.
      judge: (system, prompt, cwd, signal, chat) => this.askLight(system, prompt, { model: 'sonnet', cwd, signal, account: (chat?.wish && this.lead(chat)) || undefined }),
      loopRun: (a, model) => this.loopRun(a, model),
    })
    this.repairs = new Repairs({
      luck: async (chat, command) => !!await this.beside?.luck(chat.cwd, command),
      demo: host.demo,
      settings: () => this.settings,
      chats: () => this.chats.values(),
      chat: (id) => this.chats.get(id),
      lead: (chat) => this.lead(chat),
      unavailable: (a) => this.unavailable(a),
      session: (chat, a) => this.session(chat, a),
      sessions: (chat) => this.sessionsOf(chat.id),
      tasks: (chat) => this.tasksOf(chat.id),
      quiet: (chat, a) => {
        const s = this.sessions.get(`${chat.id}:${a.id}`)
        const u = this.underWay(chat, a)
        return !u.tasks && !u.agents && !s?.busy && !s?.state.queued && !(this.waiting.get(`${chat.id}:${a.id}`) || []).length
      },
      unattended: (chat) => this.guard.unattended(chat),
      changed: (chat) => {
        if (chat.repair?.state === 'active') this.leadStarts.up(chat, 'a check did not pass', true)
        this.saveChats()
        this.emit({ type: 'chat', chat })
      },
      preface: (chat, a) => {
        const pre = this.takeWaiting(chat, a)
        return { text: this.catchUp(chat, a) + pre.text, itemIds: pre.itemIds }
      },
      records: async (chatId, from) => (await this.tracer.recent(chatId, from)).recs,
      evidence: (chatId, from) => this.evidence(chatId, { kind: 'since', from }),
      pages: (chatId, from) => this.results.broken(chatId, from),
      fresh: (chat, lead, brief) => this.freshHead(chat, lead, brief),
      stronger: (chat, lead) => {
        const up = lead.model ? undefined : this.stronger(lead, this.sessions.get(`${chat.id}:${lead.id}`)?.state.model)
        return up ? { label: up.label, run: { model: up.value, why: `${up.label}, a step up: the last repairs did not help` } } : null
      },
      culprit: async (chat, lead, command, signal) => {
        const r = await this.hunt(chat, lead, { command }, signal)
        return 'no' in r ? null : r
      },
      held: (chat) => this.points.open(chat.id),
      points: (chat) => this.points.next(chat),
      rested: (chatId) => this.things.again(chatId),
      over: (session, title, body) => {
        this.clockwork.turnEnd(session, true)
        this.pace.turnEnd(session.chat, session.account.id, 'done', false)
        if (this.settings.notifications && !this.host.isFocused() && !this.hushed(session.chat)) this.host.notify(title, truncate(body.replace(/\s+/g, ' '), 160), { chatId: session.chat.id, accountId: session.account.id })
      },
    })
    this.failover = new Failover({
      settings: () => this.settings,
      chats: () => this.chats.values(),
      lead: (chat) => this.lead(chat),
      supply: (id) => this.accounts.supply(id),
      recheck: (id) => this.accounts.recheck(id),
      busy: (chat, a) => !!this.sessions.get(`${chat.id}:${a.id}`)?.busy,
      underWay: (chat, a) => {
        const s = this.sessions.get(`${chat.id}:${a.id}`)
        return this.outFrom(chat, a).length > 0 || (this.waiting.get(`${chat.id}:${a.id}`) || []).length > 0 || (s?.state.queued || 0) > 0 || chat.goal?.status === 'active' || this.repairs.busy(chat.id)
      },
      successor: (chat, lead, strict) => this.successor(chat, lead, strict),
      handOver: (chat, from, to, why, until) => this.handOverDry(chat, from, to, why, until),
      allOut: (chat, lead) => this.allOut(chat, lead),
      coverBack: (chat) => {
        if (!chat.cover) return
        chat.cover.back = true
        this.saveChats()
        this.emit({ type: 'chat', chat })
      },
      wait: (ms) => this.wait(ms),
    })
  }

  /**
   * "Try the demo team": a ready team and a first chat that suggests what the scripted team does
   * well, with no first-run screens. Only ever in demo mode, in its own temp folder.
   */
  private async setUpTrial(): Promise<void> {
    if (this.accounts.accounts.length) return
    for (const c of await this.accounts.discover()) if (c.signedIn) this.accounts.add({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })
    this.updateSettings({ onboarded: true, smartTitles: false })
    const lead = this.lead()
    if (!lead) return
    const cwd = path.join(this.dataDir, 'demo-project')
    fs.mkdirSync(cwd, { recursive: true })
    const chat = this.createChat({ cwd, title: 'Welcome to the demo team' })
    const welcome =
      'This is Ensemble with a scripted demo team: the agents, their work and their answers are played back, nothing is sent anywhere and no account or allowance is used. Everything you see works as it does for real, with your own Claude or ChatGPT accounts.\n\nPick something to watch, or type your own message:\n\n' +
      '```ui\n' +
      JSON.stringify({
        type: 'choices',
        prompt: 'Things the demo team does well',
        options: [
          { label: 'Add a pricing page with a monthly and yearly toggle', detail: 'The lead splits the work across the team, checks it and opens the page' },
          { label: '/goal the pricing page works and its tests pass', detail: 'A goal: the team keeps going until a fresh checker says it is done' },
          { label: '/gocrazy design the landing page', detail: 'Compare independent approaches and check the best one in action' },
        ],
      }) +
      '\n```'
    this.session(chat, lead).add({ id: uid('a'), kind: 'assistant', ts: Date.now(), text: welcome })
    this.saveChats()
    this.emit({ type: 'chat', chat })
  }

  /** The scripted team of the demo, which nobody else has to read (200 kB of our own code). There once the hub has started. */
  private played!: typeof import('./providers/demo') & typeof import('./providers/demo-side')

  async start(): Promise<void> {
    if (this.host.demo) this.played = { ...await import('./providers/demo'), ...await import('./providers/demo-side') }
    try {
      await this.toolServer.start()
    } catch {
      /* ChatGPT teammates simply go without team tools */
    }
    try {
      this.recover()
    } catch (e) {
      console.error('[recover]', (e as Error).message)
    }
    this.engine.start()
    this.finishMoves()
    this.clockwork.resume(this.chats.values())
    this.pace.resume(this.chats.values())
    for (const chat of this.chats.values()) delete chat.standing
    this.auto.start()
    this.repairs.start()
    if (this.settings.remote) void this.remote.setOn(true)
    ;(this.rooms as unknown as { host: { dataDir: string } }).host.dataDir = this.dataDir
    this.rooms.start()
    await this.duo.start()
    this.outbox.settle((i) => this.duo.gave(i))
    this.guard.start()
    this.watches.start()
    this.operator.start()
    this.copies.start()
    this.storage.keeper(this.undo.keeper())
    this.storage.keeper(this.kept.keeper())
    this.docsRoom = this.storage.keeper(this.docs.keeper())
    setTimeout(() => { this.kept.tidy(); void tidyRehearsals(this.dataDir) }, 60_000).unref?.()
    this.saver.outside.attach(this.storage)
    this.storage.start()
    // Packing that was cut off is put right in a quiet minute; a chat that goes on before that does it itself.
    if (fs.existsSync(path.join(this.dataDir, 'records'))) setTimeout(() => void this.records().catch(() => undefined), 60_000).unref()
    void this.away.start().catch((e) => console.error('[away]', (e as Error).message))
    // Measures what agents really cost, once a minute while any is at work (none run in the demo).
    if (!this.host.demo && !process.env.ENSEMBLE_NO_SAVER) this.warm.start()
    if (!this.host.demo) this.resources.start(() => [...this.sessions.values()].some((x) => x.busy))
    if (this.host.trial && this.host.demo) await this.setUpTrial()
    // The demo team's memory has receipts to show (the trial, or a screenshot run that asks for it).
    if (this.host.demo && (this.host.trial || process.env.ENSEMBLE_DEMO_MEMORY === '1') && !this.memory.notes.length) {
      const chat = [...this.chats.values()][0]
      for (const n of demoNotes(chat?.cwd || null, chat?.id, chat?.title)) this.memory.save(n, n.source?.by || 'review')
      this.memory.save({ title: 'Tone', body: 'Plain words, no jargon, sentence case.', kind: 'preference', trust: 'legacy', source: { by: 'you', at: Date.now() - 20 * 86_400_000 } }, 'you')
    }
    // The demo team's Approved for you list (the trial, or a screenshot run that asks for it). Invented.
    if (this.host.demo && (this.host.trial || process.env.ENSEMBLE_DEMO_FULLACCESS === '1')) {
      const chat = [...this.chats.values()][0]
      const team = this.accounts.accounts.filter((a) => a.enabled && a.provider !== 'operator')
      const lead = this.lead()
      const name = (i: number): { agentId: string; agentName: string } => ({ agentId: team[i % Math.max(1, team.length)]?.id || 'demo', agentName: team[i % Math.max(1, team.length)]?.name || 'Ada' })
      const at = (min: number): number => Date.now() - min * 60_000
      const base = { chatId: chat?.id || 'demo', chatTitle: 'Northwind pricing page' }
      this.fullAccess.seedDemo([
        { ...base, ...name(1), at: at(4), tool: 'Write', summary: 'Change .github/workflows/ci.yml to run the new pricing tests', verdict: 'allowed', why: 'The request asks for the pricing tests to run in CI.', by: 'judge' },
        { ...base, ...name(2), at: at(11), tool: 'mcp__github__create_pull_request', summary: 'Use github: create_pull_request "Pricing page with monthly and yearly toggle"', verdict: 'allowed', why: 'Opening the pull request is the last step of the work that was asked for.', by: 'judge' },
        { ...base, ...name(2), at: at(17), tool: 'mcp__gmail__send_message', summary: 'Use gmail: send_message to the Northwind customer list', verdict: 'refused', why: 'Emailing customers was never part of building the pricing page.', by: 'judge', toldLead: lead?.name },
        { ...base, ...name(0), at: at(26), tool: 'Operator', summary: 'Operator wants to pay €24 for the Harbor Audio stock photo (stock.example)', verdict: 'allowed', why: 'The errand was to buy that photo for the page, within the €30 given.', by: 'judge' },
        { ...base, ...name(0), at: at(34), tool: 'Operator', summary: 'Operator wants to order 3 Harbor Audio cables for €18 (shop.example)', verdict: 'held', why: 'it spends money; tried twice, the second model did not answer within 20 seconds', by: 'no-judge', toldLead: lead?.name },
        { ...base, ...name(1), at: at(43), tool: 'WebFetch', summary: 'Read https://docs.example.org/billing/plans', verdict: 'allowed', why: 'the second model did not answer within 8 seconds', by: 'no-judge', unattended: true, chatTitle: 'Watch: billing docs' },
      ])
    }
    // The demo team has skills to show in each state (the trial, or a screenshot run that asks for it).
    if (this.host.demo && (this.host.trial || process.env.ENSEMBLE_DEMO_SKILLS === '1')) this.skills.seedDemo()
    // The first start on a new version: once the accounts are known, chats that were already under way adopt it.
    // A start the app's own "restart to update" caused (and only that, never an ordinary quit) picks up
    // the work it cut. The version is saved once that is done, so a start cut short tries again.
    const marker = readJson<{ at?: number } | null>(this.file('update-restart.json'), null)
    if (marker) removeJson(this.file('update-restart.json'))
    const restarted = !!marker?.at && Date.now() - marker.at < UPDATE_RESUME_MS
    const before = this.settings.version
    const updated = before !== this.host.version
    this.upgraded = !!before && updated && !this.host.demo
    if (this.upgraded) this.upgradedFrom = before
    this.accounts.watchClaude()
    this.checkClaudeUpdate()
    void this.accounts.refresh().then(
      () => {
        // After the chats have adopted a new version, below.
        setImmediate(() => { if (!this.closing) this.engine.signedIn() })
        if (!updated && !restarted) return
        try {
          this.recalibrate({ spread: updated && olderThan(before, SPREAD_SINCE), resume: restarted })
          if (updated) this.updateSettings({ version: this.host.version })
        } catch (e) {
          console.error('[recalibrate]', (e as Error).message)
        }
      },
      () => { if (!this.closing) this.engine.signedIn() },
    )
    // Keep plan usage fresh without spending any of it.
    this.failover.sweep(this.accounts.accounts.map((a) => a.id))
    this.timer = setInterval(() => {
      this.checkClaudeUpdate()
      for (const a of this.accounts.accounts) {
        // Google exposes its current models in a session, not a background allowance endpoint.
        // Grok's program is not started on a timer either: its allowance is asked for after each turn.
        if (attendedOnly(a.provider)) continue
        const u = this.accounts.usage.get(a.id)
        if (!u || Date.now() - u.updatedAt > 4 * 60 * 1000) void this.accounts.refresh(a.id)
        else if (!this.host.demo && a.enabled) void this.accounts.refreshModels(a.id)
      }
      // Windows refill with nothing reported: look at every account again.
      this.failover.sweep(this.accounts.accounts.map((a) => a.id))
    }, 5 * 60 * 1000)
    // Connector sign-ins are renewed before they run out; agents pick up the new token with their next turn.
    const renewSignIns = (): void => {
      const scopes: ConnectorView['accounts'][] = []
      void this.connectors.renewAll(scope => scopes.push(scope)).then(
        () => {
          if (scopes.length) this.retool(...scopes)
          this.emit({ type: 'connectors' })
        },
        () => undefined,
      )
    }
    if (!this.host.demo) {
      setTimeout(renewSignIns, 15_000)
      this.renewTimer = setInterval(renewSignIns, 5 * 60 * 1000)
    }
  }

  private file(name: string): string {
    return path.join(this.dataDir, name)
  }

  emit(ev: HubEvent): void {
    if (this.hidden.has((ev as { chatId?: string }).chatId ?? (ev as { state?: { chatId?: string } }).state?.chatId ?? '')) return
    this.tracer?.hubEvent(ev)
    if (ev.type === 'item' && ev.item.kind === 'tool' && ev.item.status === 'running') this.guard?.observe(ev.chatId, ev.accountId, ev.item.name, ev.item.input)
    this.host.emit(ev)
    if (ev.type === 'agent') this.pace?.state(ev.state)
    this.standings?.heard(ev)
    this.remote.onEvent(ev)
    this.watches?.observe(ev)
    this.results?.observe(ev)
    this.things?.observe(ev)
    // A goal found met by a fresh pair of eyes is evidence for the tasks finished in the round it judged.
    if (ev.type === 'item' && ev.item.kind === 'auto' && ev.item.of === 'goal' && ev.item.event === 'met') {
      const goal = this.chats.get(ev.chatId)?.goal
      if (goal) {
        this.learning.goalMet(goal, this.tasksOf(ev.chatId))
        // Skills read in this goal's work: a fresh checker's yes is proof of success, once for each read.
        if (goal.check === 'fresh') this.skills?.settle({ chatId: ev.chatId, since: goal.createdAt, kind: 'good' })
      }
    }
    // A goal that ran out of rounds without being met is a failure for the skills read in it.
    if (ev.type === 'item' && ev.item.kind === 'auto' && ev.item.of === 'goal' && ev.item.event === 'stopped' && /^Goal stopped before it was met/.test(ev.item.title || '')) {
      const goal = this.chats.get(ev.chatId)?.goal
      if (goal) this.skills?.settle({ chatId: ev.chatId, since: goal.createdAt, kind: 'bad' })
    }
  }

  /** A chat's execution trace: what the team did, as it was written down while it happened. */
  trace(chatId: string, q?: { agent?: string; since?: number; until?: number; limit?: number }): Promise<TraceRecord[]> {
    this.need(chatId)
    return this.tracer.read(chatId, q)
  }

  /** What changed, what ran, what passed and what is still uncertain, for a reply, a task or the goal. */
  evidence(chatId: string, ref: EvidenceRef): Promise<Evidence> {
    this.need(chatId)
    return this.tracer.evidence(chatId, ref)
  }

  /** Where a chat's trace file is, for opening it in the file manager. */
  tracePath(chatId: string): string {
    this.need(chatId)
    return this.tracer.file(chatId)
  }

  // ----- bootstrap & settings -----

  bootstrap(): Bootstrap {
    return {
      settings: this.settings,
      accounts: this.accounts.accounts,
      statuses: [...this.accounts.statuses.values()],
      usage: [...this.accounts.usage.values()],
      chats: this.chatList(),
      folders: this.folders,
      capacity: this.capacity(),
      states: [...this.sessions.values()].map((s) => ({ ...s.state })),
      memory: this.memory.notes,
      skills: this.skills.list(),
      studies: this.studies.list(),
      screens: this.hands.states(),
      vault: this.vaultInfo(),
      env: {
        platform: process.platform,
        mica: this.host.mica,
        home: os.homedir(),
        version: this.host.version,
        upgraded: this.upgraded,
        upgradedFrom: this.upgradedFrom,
        demo: this.host.demo,
        trial: !!this.host.trial,
        canBrowse: this.hands.canBrowse,
        canControl: this.hands.canControl,
      },
    }
  }

  private chatList(): Chat[] {
    return [...this.chats.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const before = this.settings
    const leadChanged = patch.leadId !== undefined && patch.leadId !== before.leadId
    // Who led each chat that follows the usual lead, before the change.
    const ledBy = leadChanged ? new Map([...this.chats.values()].filter((c) => !c.leadId).map((c) => [c.id, this.lead(c)])) : null
    this.settings = { ...before, ...patch }
    if (patch.autoUpdateClaude && !before.autoUpdateClaude) this.checkClaudeUpdate(true)
    // A program waiting for Send was built with the old ones.
    if (this.settings.claudePath !== before.claudePath || this.settings.suggestions !== before.suggestions) this.coolWaiting()
    if (this.settings.claudePath !== before.claudePath) {
      this.accounts.watchClaude()
      void this.accounts.refreshClaudeModels()
    }
    if (before.cleanWorkCopies !== this.settings.cleanWorkCopies) {
      this.copies.answered()
      this.copies.show(true)
    }
    if (before.idleAccounts && !this.settings.idleAccounts) this.awaitingBrief.clear()
    if (before.keepUndo !== false && this.settings.keepUndo === false) { void this.undo.off(); this.reasons((w) => w.off()) }
    if (before.projectMap !== false && this.settings.projectMap === false) { this.map.forget(); this.docs.forget(); this.times.forget(); void this.forgetTests() }
    if (before.parallelWork && !this.settings.parallelWork) {
      for (const offer of this.parallelOffers.values()) offer.abort()
    }
    if (before.browser && !this.settings.browser) {
      this.hands.cancelVideo()
      this.onlineReviews.abort()
      this.onlineReviews = new AbortController()
    }
    if (patch.remote !== undefined && !!patch.remote !== !!before.remote) void this.remote.setOn(!!patch.remote)
    if (ledBy) this.handOver(ledBy)
    // On a team with no Claude account, the new lead gets the lead's role (unless the user wrote one).
    if (leadChanged) this.accounts.balanceRoles()
    writeJson(this.file('settings.json'), this.settings)
    this.emit({ type: 'settings', settings: this.settings })
    if (this.settings.vaultPath !== before.vaultPath) {
      this.openVault()
      this.emit({ type: 'vault', vault: this.vaultInfo() })
    }
    // Anything that changes what agents are told or which tools they hold means a fresh start for them.
    const retool = (['memoryEnabled', 'browser', 'computer', 'vaultPath', 'vaultNotes', 'lightTalk', 'holdReports', 'smartModels', 'parallelWork', 'maxAgents', 'maxPerAgent', 'economy', 'recall'] as const).some((k) => this.settings[k] !== before[k]) || (this.settings.projectMap === false) !== (before.projectMap === false)
    // The person's own browser: only switching it off or back on changes the tools ("ask" and "on" hold the same one).
    const yours = (this.settings.yourBrowser === 'off') !== (before.yourBrowser === 'off')
    if (yours || (before.yourBrowser === 'on' && this.settings.yourBrowser === 'ask')) this.hands.revokeBrowser()
    if (leadChanged || retool || yours) for (const s of this.sessions.values()) s.recycle()
    return this.settings
  }

  /**
   * A new usual lead takes over every chat that follows it, the same way a lead changed inside one
   * chat does: work already handed out reports to the new lead, and it is told what happened so far.
   */
  private handOver(ledBy: Map<string, Account | null>): void {
    for (const [chatId, prev] of ledBy) {
      const chat = this.chats.get(chatId)
      const next = chat ? this.lead(chat) : null
      if (!chat || !prev || !next || prev.id === next.id) continue
      this.auto.leadChanged(chat, next)
      this.repairs.leadChanged(chat, next)
      const old = this.sessions.get(`${chatId}:${prev.id}`)
      for (const t of this.tasksOf(chatId)) {
        if (t.from === prev.id && (t.status === 'running' || t.status === 'queued')) {
          t.from = next.id
          this.commitTask(t)
        }
      }
      const own = this.foldOwn(chat, next)
      const talked = (old?.items.length || 0) > 0 || fs.existsSync(path.join(this.dataDir, 'chats', chatId, `${prev.id}.json`))
      if (talked) {
        chat.handoff = { from: prev.id, reason: 'manual', own: own.length ? own : undefined }
        this.emit({ type: 'chat', chat })
      }
    }
    this.saveChats()
  }

  // ----- the knowledge vault -----

  private openVault(): void {
    const p = this.settings.vaultPath
    this.vault?.dispose()
    // The scripted demo team searches by words on this thread: no model download, no worker.
    const tell = debounce(() => this.emit({ type: 'vault', vault: this.vaultInfo() }), 400)
    const v = p ? new Vault(p, { dataDir: this.dataDir, semantic: !this.host.demo && this.settings.vaultSemantic !== false, worker: !this.host.demo, onState: () => tell() }) : null
    this.vault = v?.exists ? v : null
    if (v && !this.vault) v.dispose()
    // The notes are read in the background (a worker thread), so nothing waits for it.
    void this.vault?.warm().then(() => this.emit({ type: 'vault', vault: this.vaultInfo() }))
  }

  vaultInfo(): VaultInfo | null {
    return this.vault?.exists ? this.vault.info() : null
  }

  vaultList(): VaultInfo[] {
    const found = this.host.demo ? [] : detectVaults()
    const mine = this.vaultInfo()
    if (mine && !found.some((v) => v.path.toLowerCase() === mine.path.toLowerCase())) found.unshift(mine)
    return found
  }

  vaultSearch(query: string): VaultHit[] {
    return this.vault?.search(query, { limit: 20 }) || []
  }

  /** Search by words and meaning together (the engine's hybrid search), for the Cortex window. Null when no vault is open. */
  vaultFind(query: string, opts: { limit?: number; folder?: string } = {}): Promise<(VaultHit & { heading?: string; score: number })[]> | null {
    const v = this.vault
    return v ? v.find(query, opts).then((r) => r.hits) : null
  }

  /** Cortex Diagnose: the messages of every chat that match a symptom's words, best first, the person's marked. */
  async cortexChats(query: string, limit = 120): Promise<{ chatId: string; title: string; user: boolean; ts: number; text: string }[]> {
    const hits = await this.history.search(query, { limit })
    return hits.map((h) => ({ chatId: h.chatId, title: h.title, user: h.who === 'you', ts: h.ts, text: h.text }))
  }

  /** Cortex Diagnose: one answer on the everyday model (it judges evidence and rewrites notes), or null when no account is free or in the demo. */
  async cortexAsk(system: string, prompt: string): Promise<string | null> {
    if (this.host.demo) return null
    try {
      return await this.askLight(system, prompt, { model: 'sonnet', timeoutMs: 180_000 })
    } catch {
      return null
    }
  }

  /** Cortex Rewire: where the vault's index is and which model made its vectors. */
  vaultEngine(): { indexDir: string; model: string | null } | null {
    return this.vault?.engine() ?? null
  }

  /** Cortex Rewire: a few short texts as vectors of the vault's model, or null when it is not ready. */
  vaultEmbed(texts: string[]): Promise<Float32Array[] | null> {
    return this.vault ? this.vault.embedTexts(texts) : Promise.resolve(null)
  }

  /** The window wrote a note itself: the index takes it in now. */
  vaultNoted(rel: string): void {
    this.vault?.noted(rel)
  }

  vaultRead(ref: string): VaultNote | null {
    const rel = this.vault?.resolve(ref)[0]
    return rel && this.vault ? this.vault.read(rel, 1, 120000) : null
  }

  /** Where a note is on disk, when it is inside the vault. */
  vaultPathOf(ref: string): string | null {
    if (!this.vault) return null
    const rel = this.vault.resolve(ref)[0]
    return rel ? this.vault.absolute(rel) : null
  }

  private vaultSkills(): string[] {
    if (!this.vault) return []
    try {
      return fs
        .readdirSync(path.join(this.vault.root, '.claude', 'skills'), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .slice(0, 30)
    } catch {
      return []
    }
  }

  /** The team's usual lead, or the lead of one chat when it has its own. */
  lead(chat?: Chat): Account | null {
    // The Operator is a teammate for errands, never the lead.
    const usable = this.accounts.accounts.filter((a) => a.enabled && a.provider !== 'operator')
    return (
      (chat?.leadId ? usable.find((a) => a.id === chat.leadId) : undefined) ||
      usable.find((a) => a.id === this.settings.leadId) ||
      usable.find((a) => a.provider === 'claude' && a.configDir === null) ||
      usable.find((a) => a.provider === 'claude') ||
      usable[0] ||
      null
    )
  }

  // ----- accounts passthrough that needs hub knowledge -----

  private readonly videoChecks = new VideoChecks()

  /** What each Gemini agent said it takes when it last started, by account. Known only after it has run once. */
  private takes = new Map<string, { audio?: boolean; image?: boolean; files?: boolean }>()

  /** How an account's model (its own, or one chosen for this message) can take a sound. */
  soundReach(id: string, model?: string): SoundReach {
    const account = this.accounts.get(this.accounts.baseId(id))
    if (!account) return { route: 'local', why: 'That teammate is no longer on the team.' }
    const option = this.soundModel(account, model || this.accounts.get(id)?.model || account.model)
    return { ...soundReach(account.provider, option, this.takes.get(account.id)), model: option?.value }
  }

  private soundModel(account: Account, selected?: string | null): ModelOption | undefined {
    const models = this.accounts.statuses.get(this.accounts.baseId(account.id))?.models
    return selectedModel(models?.filter(m => m.value && m.value !== 'default'), selected)
  }

  allowsSound(session: AgentSession, grant: SoundApproval): boolean {
    const a = session.account
    return a.id === grant.accountId && this.accounts.baseId(a.id) === grant.baseId &&
      this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id) &&
      !this.guard.unattended(session.chat) && !session.mediaOff && this.soundModel(a, grant.model)?.value === grant.model &&
      ((reach) => grant.paths.some((p) => shareable(p, reach)))(this.soundReach(a.id, grant.model))
  }

  /** A runtime said what it takes (Gemini, when it starts). */
  onCapabilities(session: AgentSession, caps: { audio?: boolean; image?: boolean; files?: boolean }): void {
    this.takes.set(this.accounts.baseId(session.account.id), caps)
  }

  /**
   * The sounds a message may be heard with, on which model, and what the agent is told. An approval is used only
   * on the account it was given for, by a model that can hear, from a human message; anything else is said, never
   * quietly dropped (the notice goes in the chat).
   */
  private hearing(chat: Chat, account: Account, attachments: Attachment[], text: string, how: { control?: boolean; goal?: boolean; runModel?: string }): { audio?: SoundApproval; note: string; refused?: string } {
    // A video or a PDF counts only when somebody let Gemini have it: without that its path goes along, as for everyone.
    const sounds = attachments.filter((f) => soundFile(f.path) || (wholeFile(f.path) && !!f.nativeAudioFor))
    if (!sounds.length) return { note: '' }
    const thing = sounds.some((f) => wholeFile(f.path)) ? 'file' : 'sound'
    const asked = sounds.filter((f) => f.nativeAudioFor)
    const approved = how.control || how.goal || chat.recovery ? [] : approvedSounds(sounds, text, account.id)
    const choice = approved.find((f) => f.nativeAudioModel)?.nativeAudioModel
    const model = this.soundModel(account, choice || account.model)
    const reach = soundReach(account.provider, model, this.takes.get(this.accounts.baseId(account.id)))
    const ready = this.accounts.statuses.get(account.id)?.state === 'ready' && !this.accounts.limitedUntil(account.id)
    const mismatch = !model || (how.runModel && how.runModel !== model.value) ||
      approved.some(f => f.nativeAudioModel && f.nativeAudioModel !== model.value)
    const offline = !!chat.videoOffline || localSourcesOnly(text)
    const usable = ready && !mismatch && !offline && !this.guard.unattended(chat) ? approved.filter((f) => shareable(f.path, reach)) : []
    const note = soundContext(sounds, text, reach, usable.length ? account.id : undefined)
    const why = !asked.length || usable.length === asked.length ? ''
      : localVideoOnly(text) ? ''
      : how.control || how.goal ? `goals, loops and answers from a control do not send ${thing === 'file' ? 'files' : 'sound'}`
      : offline ? 'this chat is set to work offline'
      : asked.some((f) => f.nativeAudioFor !== account.id) ? `it was approved for another account, and this message went to ${account.name}`
      : !ready ? `${account.name} is not available right now`
      : chat.recovery || this.guard.unattended(chat) ? 'this review requires a new message in an attended chat'
      : mismatch && (reach.route !== 'local' || reach.files) ? `the selected model does not match the ${thing} approval`
      : thing === 'file' ? (account.provider === 'gemini' ? 'this Gemini agent does not take it' : `${account.name} does not take files this way`)
      : reach.why.replace(/\.$/, '')
    const audio = usable.length && model ? {
      accountId: account.id, baseId: this.accounts.baseId(account.id), model: model.value,
      paths: usable.map(f => f.path), note,
    } : undefined
    return {
      audio,
      note: audio ? '' : note,
      refused: why ? thing === 'file' ? `Not everything you approved was sent with this message: ${why}. The agent was told.` : `The sound was not sent for this message: ${why}. The agent was told it cannot hear it, and nothing was sent.` : undefined,
    }
  }

  async videoCapability(id: string): Promise<'ready' | 'unavailable' | 'unknown'> {
    const account = this.accounts.get(this.accounts.baseId(id))
    if (!account?.enabled || account.provider !== 'chatgpt') return 'unavailable'
    const status = this.accounts.statuses.get(account.id)
    if (status?.state === 'signed-out') return 'unavailable'
    if (this.host.demo) return 'unknown'
    const exe = findCodex()
    if (!exe) return 'unavailable'
    const key = JSON.stringify([account.id, account.configDir, status?.checkedAt])
    return this.videoChecks.check(key, async () => {
      const { video } = await probeCodex(exe, account.configDir, 'video')
      return video === undefined ? 'unknown' : video ? 'ready' : 'unavailable'
    })
  }

  updateAccount(id: string, patch: Parameters<AccountManager['update']>[1]): Account {
    const before = this.accounts.get(id)
    // Switching models keeps a deliberate preference dormant. Only a new choice needs validation.
    if (before && patch.effort === 'persistent') {
      const model = selectedModel(this.choices(before), patch.model === undefined ? before.model : patch.model)
      if (!supportsPersistent(model)) throw new Error('Choose a model that offers Persistent on this account.')
    }
    const a = this.accounts.update(id, patch)
    if (a.provider === 'gemini' && !a.spawned) {
      if (patch.enabled === false) this.disconnectGoogle(id)
      if (a.enabled && (patch.model !== undefined || patch.enabled)) void this.accounts.refresh(id)
    }
    this.spare.drop()
    if (patch.model !== undefined || patch.effort !== undefined) {
      for (const s of this.sessions.values()) if (s.account.id === id) s.recycle()
    }
    // Names, roles and who is on the team are part of everyone's briefing.
    if (patch.name !== undefined || patch.role !== undefined || patch.enabled !== undefined) {
      for (const s of this.sessions.values()) s.recycle()
    }
    return a
  }

  /** A new Google login must not resume the previous account's CLI conversations. Keep the local transcript. */
  private disconnectGoogle(id: string): void {
    let changed = false
    for (const chat of this.chats.values()) {
      const agents = (chat.agents || []).filter(a => a.spawned?.base === id)
      for (const aid of [id, ...agents.map(a => a.id)]) {
        const key = `${chat.id}:${aid}`
        const session = this.sessions.get(key)
        if (session?.busy) void session.stop()
        session?.recycle()
        this.toolServer.unregister(key)
        this.sessionTools.delete(key)
        this.briefs.delete(key)
        this.contextSent.delete(key)
        this.convModel.delete(key)
        this.convChosen.delete(key)
        if (chat.sessions[aid]) {
          delete chat.sessions[aid]
          changed = true
        }
      }
    }
    if (changed) {
      // flush() alone only drains a pending write. Logout can happen long after
      // the last edit and must still remove the binding on disk before returning.
      this.saveChats()
      this.saveChats.flush()
    }
  }

  async removeAccount(id: string): Promise<void> {
    // Agents that were working on this account's sign-in go with it.
    for (const chat of this.chats.values()) {
      for (const a of chat.agents || []) if (a.spawned && a.spawned.base === id && !a.spawned.gone) await this.removeAgent(chat.id, a.id)
    }
    // Its tasks end now and their reports go back, rather than staying "running" for good.
    const name = this.accounts.get(id)?.name || 'That account'
    for (const chat of this.chats.values()) {
      for (const t of this.tasksOf(chat.id)) {
        if (t.to !== id || (t.status !== 'running' && t.status !== 'queued')) continue
        this.setTask(t, 'failed', `${name} was removed from the team before this finished. Give it to someone else or do it yourself.`)
        this.reportBack(t)
      }
    }
    for (const s of [...this.sessions.values()]) {
      if (s.account.id !== id) continue
      // Settles the reply under way and what was lined up, so loops and those waiting hear that it ended.
      s.end()
      this.sessions.delete(s.key)
      this.watching.delete(s.key)
      this.toolServer.unregister(s.key)
      this.dropWaiting(s.key)
      this.own.forget(s.key)
    }
    this.accounts.remove(id)
    if (this.settings.leadId === id) this.updateSettings({ leadId: null })
  }

  // ----- folders -----

  private saveFolders(): void {
    this.folders.sort((a, b) => a.order - b.order)
    writeJson(this.file('folders.json'), this.folders)
    this.emit({ type: 'folders', folders: this.folders })
  }

  createFolder(name: string, source?: string): Folder {
    const clean = truncate(name.trim().replace(/\s+/g, ' '), 48) || 'New folder'
    const folder: Folder = { id: uid('f'), name: clean, order: this.folders.reduce((m, f) => Math.max(m, f.order), -1) + 1, source }
    this.folders.push(folder)
    this.saveFolders()
    return folder
  }

  updateFolder(id: string, patch: Partial<Pick<Folder, 'name' | 'collapsed' | 'order' | 'instructions'>>): Folder {
    const f = this.folders.find((x) => x.id === id)
    if (!f) throw new Error('That folder no longer exists.')
    const renamed = patch.name !== undefined && !!patch.name.trim() && patch.name.trim() !== f.name
    let retell = renamed && !!f.instructions
    if (patch.instructions !== undefined && patch.instructions.trim() !== (f.instructions || '').trim()) {
      f.instructions = patch.instructions.trim().slice(0, 20000) || undefined
      retell = true
    }
    // What every agent in the folder's chats is told has changed: they pick it up with their next turn.
    if (retell) for (const s of this.sessions.values()) if (s.chat.folderId === id) s.recycle()
    if (patch.name !== undefined && patch.name.trim()) f.name = truncate(patch.name.trim().replace(/\s+/g, ' '), 48)
    if (patch.collapsed !== undefined) f.collapsed = patch.collapsed
    if (patch.order !== undefined) {
      // Moving a folder: it takes the place asked for and the others close up around it.
      const rest = this.folders.filter((x) => x.id !== id)
      rest.splice(Math.max(0, Math.min(rest.length, Math.round(patch.order))), 0, f)
      rest.forEach((x, i) => (x.order = i))
      this.folders = rest
    }
    this.saveFolders()
    return f
  }

  deleteFolder(id: string): void {
    if (!this.folders.some((f) => f.id === id)) return
    this.folders = this.folders.filter((f) => f.id !== id)
    for (const chat of this.chats.values()) {
      if (chat.folderId !== id) continue
      chat.folderId = null
      this.emit({ type: 'chat', chat })
    }
    this.saveChats()
    this.saveFolders()
  }

  // ----- chats -----

  createChat(input: { cwd?: string | null; title?: string; folderId?: string | null }, from: { adopt?: boolean } = {}): Chat {
    // The window's new chat may already exist out of sight, its program started (prepareNew).
    const chat = (from.adopt && !input.title && this.takeSpare(input)) || this.draftChat(input)
    this.chats.set(chat.id, chat)
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return chat
  }

  /** The chat createChat would make, not yet known to anyone. */
  private draftChat(input: { cwd?: string | null; title?: string; folderId?: string | null }): Chat {
    const now = Date.now()
    let cwd = input.cwd || this.settings.defaultCwd || os.homedir()
    if (!exists(cwd)) cwd = os.homedir()
    return {
      id: uid('c'),
      title: input.title?.trim() || NEW_TITLE,
      titleLocked: !!input.title?.trim(),
      cwd,
      everShared: false,
      createdAt: now,
      updatedAt: now,
      permission: this.settings.defaultPermission,
      sessions: {},
      folderId: input.folderId && this.folders.some((f) => f.id === input.folderId) ? input.folderId : null,
    }
  }

  private need(chatId: string): Chat {
    const chat = this.chats.get(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    return chat
  }

  checkActivity(chatId: string, accountId: string, includeSettled = false): AgentState | null {
    const session = this.sessions.get(`${chatId}:${accountId}`)
    if (!session || session.state.chatId !== chatId || session.state.accountId !== accountId) return null
    if (!includeSettled && (!session.busy || !session.state.runId)) return null
    return { ...session.state }
  }

  openChat(id: string): ChatSnapshot {
    const { chat, tasks } = this.aboutChat(id)
    const items: Record<string, Item[]> = {}
    const states: AgentState[] = []
    for (const a of this.inChat(chat)) {
      const s = this.session(chat, a)
      items[a.id] = s.items
      states.push({ ...s.state })
    }
    return { chat, items, tasks, states }
  }

  /** Whoever has something to show in a chat. Agents that were sent home are included: what they did stays readable. */
  private inChat(chat: Chat): Account[] {
    return [...this.accounts.accounts, ...(chat.agents || [])].filter((a) => this.sessions.has(`${chat.id}:${a.id}`) || exists(path.join(this.dataDir, 'chats', chat.id, `${a.id}.json`)) || hasAsks(this.dataDir, chat.id, a.id))
  }

  // The same for the window, one agent at a time (open-parts.ts).
  aboutChat(id: string): { chat: Chat; tasks: Task[] } {
    const tasks = this.tasksOf(id)
    this.countReviews(id)
    return { chat: this.need(id), tasks }
  }
  agentsIn(id: string): string[] {
    return this.inChat(this.need(id)).map((a) => a.id)
  }
  async openAgent(id: string, agentId: string): Promise<Item[] | null> {
    if (!this.sessions.has(`${id}:${agentId}`)) await readAhead(path.join(this.dataDir, 'chats', id, `${agentId}.json`))
    // The chat, or the agent, may have gone meanwhile.
    const chat = this.chats.get(id)
    const a = chat && this.inChat(chat).find((x) => x.id === agentId)
    return chat && a ? this.session(chat, a).items : null
  }
  stateOf(id: string, agentId: string): AgentState | null {
    const s = this.sessions.get(`${id}:${agentId}`)
    return s ? { ...s.state } : null
  }

  updateChat(id: string, patch: Partial<Pick<Chat, 'title' | 'cwd' | 'permission' | 'pinned' | 'folderId'>>): Chat {
    const chat = this.need(id)
    if (patch.title !== undefined && patch.title.trim()) {
      chat.title = truncate(patch.title.trim(), 80)
      chat.titleLocked = true
    }
    if (patch.pinned !== undefined) chat.pinned = patch.pinned
    if (patch.folderId !== undefined) {
      const next = patch.folderId && this.folders.some((f) => f.id === patch.folderId) ? patch.folderId : null
      const told = (fid: string | null | undefined): boolean => !!this.folders.find((f) => f.id === fid)?.instructions
      // Moving into or out of a folder with instructions changes what the agents here are told.
      if (next !== (chat.folderId || null) && (told(next) || told(chat.folderId))) for (const s of this.sessionsOf(id)) s.recycle()
      chat.folderId = next
    }
    if (patch.cwd !== undefined && patch.cwd !== chat.cwd && exists(patch.cwd)) {
      chat.cwd = patch.cwd
      // A different folder means different project context: start agents fresh there.
      for (const s of this.sessionsOf(id)) s.recycle()
      chat.sessions = {}
    }
    if (patch.permission !== undefined && patch.permission !== chat.permission) {
      chat.permission = patch.permission
      for (const s of this.sessionsOf(id)) void s.setPermission()
    }
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return chat
  }

  async deleteChat(id: string): Promise<void> {
    await this.recordsGone(id)
    this.engine.stop(id)
    this.quiet.set(id, Symbol())
    this.side.forget(id)
    this.dropAsks(id)
    this.history.forget(id)
    this.rooms.forget(id)
    this.duo.forget(id)
    this.guard.forget(id)
    this.fullAccess.forget(id)
    if (this.keys.any) void this.keys.part().then((k) => k.forget(id), () => undefined)
    for (const s of this.sessionsOf(id)) {
      await s.stop()
      s.dispose()
      this.sessions.delete(s.key)
      this.watching.delete(s.key)
      this.toolServer.unregister(s.key)
      this.dropWaiting(s.key)
      this.own.forget(s.key)
    }
    this.quiet.delete(id)
    void this.saver.outside.forget(id)
    this.outbox.forget(id)
    this.forks.ways.forget(id)
    this.clockwork.forget(id)
    this.pace.forget(id)
    this.colabOk.delete(id)
    this.dryOffer.delete(id)
    clearTimeout(this.sweeps.get(id))
    this.sweeps.delete(id)
    this.hands.closeChat(id)
    for (const a of this.chats.get(id)?.agents || []) this.accounts.unregister(a.id)
    const gone = this.chats.get(id)
    if (gone) this.auto.drop(gone)
    this.repairs.drop(id)
    this.chats.delete(id)
    this.movesWithout(id)
    this.moveStep?.('unlinked')
    this.away.chatGone(id)
    this.tasks.delete(id)
    this.handoffStore.drop(path.join(this.dataDir, 'chats', id, 'tasks.json'))
    this.boards.delete(id)
    this.studies.drop(id)
    this.saveChats()
    this.taskWrites.drop(path.join(this.dataDir, 'chats', id) + path.sep)
    // Let an already-open append finish before removing its directory. Deleting
    // the chat above also closes the gate to subsequent activity from its workers.
    await this.tracer.flush(id)
    await this.results.forget(id)
    this.decide.forget(id)
    this.things.forget(id)
    await this.engine.forget(id)
    this.undo.forget(id)
    this.reasons((w) => w.forget(id))
    this.byHand.forget(id)
    await this.wipe(path.join(this.dataDir, 'chats', id))
    this.emit({ type: 'chat-removed', chatId: id })
  }

  /** Takes a deleted chat's folder away. A program of its team that was just ended can still write its last file there: then once more, a moment later. */
  private async wipe(folder: string, waits = [400, 3_000, 15_000]): Promise<void> {
    try {
      await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 60 })
    } catch (e) {
      const [next, ...rest] = waits
      if (next === undefined) return console.warn('[a deleted chat left files]', (e as NodeJS.ErrnoException).code || 'unknown')
      setTimeout(() => void this.wipe(folder, rest), next).unref()
    }
  }

  /** `asked`: the person wrote in it, which is what gives a chat its place in the list. */
  private touch(chat: Chat, snippet?: string, asked?: boolean): void {
    chat.updatedAt = Date.now()
    if (asked) chat.askedAt = chat.updatedAt
    if (snippet?.trim()) chat.snippet = truncate(snippet.replace(/\s+/g, ' ').trim(), 140)
    this.saveChats()
    this.emit({ type: 'chat', chat })
  }

  // ----- sessions -----

  private session(chat: Chat, account: Account): AgentSession {
    const key = `${chat.id}:${account.id}`
    let s = this.sessions.get(key)
    if (!s) {
      s = new AgentSession(this, chat, account)
      this.sessions.set(key, s)
      // Reports and notes nobody had read when the app closed: they come with whatever reaches this agent next.
      for (const row of s.unread) this.hold(chat, account, { text: this.unreadText(row), itemIds: [row.id] }, false)
    }
    return s
  }

  beforeReplySaved(session: AgentSession): void {
    this.taskWrites.flush(path.join(this.dataDir, 'chats', session.chat.id, 'tasks.json'))
  }

  /** A report or a note as its reader gets it. */
  private unreadText(row: Extract<Item, { kind: 'peer' }>): string {
    const name = esc(this.accounts.get(row.from)?.name || 'a teammate')
    return row.tag === 'result'
      ? `<task-result id="${row.taskId || ''}" from="${name}" title="${esc(row.title || '')}" status="${row.status || 'done'}">\n${untagged(row.text)}\n</task-result>`
      : `<team-message from="${name}">\n${untagged(row.text)}\n</team-message>`
  }

  private sessionsOf(chatId: string): AgentSession[] {
    return [...this.sessions.values()].filter((s) => s.chat.id === chatId)
  }

  /** Everyone who works in a chat: the accounts, then the agents that were started inside it. */
  teamOf(chat: Chat): Account[] {
    const team = [...this.accounts.accounts.filter((a) => a.enabled), ...(chat.agents || []).filter((a) => !a.spawned?.gone)]
    // A wish is worked on by one agent, with the one account that has something to lose.
    if (chat.wish) return team.filter((a) => a.id === this.lead(chat)?.id)
    return this.guard?.unattended(chat) ? team.filter(a => !attendedOnly(a.provider)) : team
  }

  /** How far from the lead someone is: 0 for the lead, 1 for those it works with, 2 for their sub-agents. */
  private depthOf(chat: Chat, a: Account): number {
    if (a.spawned) return a.spawned.depth
    return this.lead(chat)?.id === a.id ? 0 : 1
  }

  /**
   * How many extra agents a chat may hold. Left to the app, it goes by the allowance there is:
   * more room when accounts have plenty that would otherwise go unused, less when they are short.
   */
  maxAgents(): number {
    const set = this.settings.maxAgents
    if (set >= 0) return set
    let n = 4
    for (const a of this.accounts.accounts) {
      if (!a.enabled || this.accounts.statuses.get(a.id)?.state !== 'ready' || this.accounts.limitedUntil(a.id)) continue
      const pace = budgetOf(this.accounts.usage.get(a.id)).weekly?.pace
      n += pace === 'spend' ? 3 : pace === 'save' ? 0 : 1
    }
    return Math.max(3, Math.min(12, n))
  }

  /** The way the chat's lead is working right now when it is Ultra or Go crazy; null otherwise. */
  private ultraOf(chat: Chat): 'ultra' | 'gocrazy' | null {
    const run = this.ultraRun.get(chat.id)
    const kept = this.goalMode(chat)
    if (run === 'gocrazy' || kept === 'gocrazy') return 'gocrazy'
    return run || kept || chat.ultra ? 'ultra' : null
  }

  /**
   * The way of working an open goal keeps for all its rounds: the mode it was set in, while it is
   * not over (active, paused or waiting on the user). Go crazy holds only while Ultra is on.
   */
  private goalMode(chat: Chat): 'ultra' | 'gocrazy' | null {
    const g = chat.goal
    if (!g || (g.status !== 'active' && g.status !== 'paused' && g.status !== 'blocked')) return null
    if (g.mode === 'gocrazy') return chat.ultra ? 'gocrazy' : null
    return g.mode === 'ultra' ? 'ultra' : null
  }

  /** What the machine has, for the Go crazy cap. Replaced in tests. */
  machine: { free(): number; total(): number; cores(): number } = { free: (): number => os.freemem(), total: (): number => os.totalmem(), cores: (): number => os.availableParallelism?.() || os.cpus().length || 4 }

  /**
   * How many agents this machine can hold in a chat that is going crazy. Every agent is a CLI
   * process of its own: a Claude Code process measured 185 MB on average and up to 560 MB on a long
   * run (2026-11-18, 20 live processes), plus the connector servers it starts, so each is reckoned
   * at AGENT_MB. The agents already running are in what is used, so they count in full; new ones
   * must fit in what is free after a reserve of 15% of the memory (2 GB at least) for everything else.
   */
  memoryCap(chat: Chat): number {
    const live = (chat.agents || []).filter((x) => !x.spawned?.gone).length
    // Accounts with no allowance left carry nobody: with none that can take work, there is no room.
    const able = this.accounts.accounts.some((a) => a.enabled && this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id))
    if (!able) return live
    return live + this.memoryRoom()
  }

  /**
   * How many more agents fit in the memory that is free now, at the measured high figure per agent
   * (resources.ts; 400 MB until there are measurements), after a reserve of 15% of the memory
   * (2 GB at least) for the rest of the computer.
   */
  private memoryRoom(): number {
    const reserve = Math.max(2 * 1024 ** 3, 0.15 * this.machine.total())
    return Math.floor(Math.max(0, this.machine.free() - reserve) / (this.resources.estimate().mb * 1024 ** 2))
  }

  /** How many agents the processor can carry at work at once: its cores over the measured share of a core per agent at work. */
  private coreCap(): number {
    return Math.floor(this.machine.cores() / this.resources.estimate().core + 1e-9)
  }

  /**
   * What this machine can carry going crazy, right now: the lower of what memory and the processor
   * cores allow. The cores are shared by every chat: agents live in other chats take their part first.
   */
  machineCap(chat: Chat): number {
    const elsewhere = [...this.chats.values()].reduce((n, c) => (c.id === chat.id ? n : n + (c.agents || []).filter((a) => !a.spawned?.gone).length), 0)
    return Math.min(this.memoryCap(chat), Math.max(0, this.coreCap() - elsewhere))
  }

  /** What the user sees about this computer: how many more agents it can carry now, and what each costs. */
  capacity(): Capacity {
    const e = this.resources.estimate()
    const live = [...this.chats.values()].reduce((n, c) => n + (c.agents || []).filter((a) => !a.spawned?.gone).length, 0)
    const more = Math.max(0, Math.min(this.memoryRoom(), this.coreCap() - live))
    return { more, mb: e.mb, core: e.core, coreMeasured: e.coreMeasured, measured: e.measured, text: capacityLine(more, e) }
  }

  /** Agents `by` could hand work to that have none: live, not working, nothing queued, no task open to them. */
  private freeAgents(chat: Chat, by: Account): Account[] {
    const isLead = this.lead(chat)?.id === by.id
    const open = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
    return (chat.agents || []).filter((a) => {
      if (!a.spawned || a.spawned.gone || (!isLead && a.spawned.by !== by.id)) return false
      const s = this.sessions.get(`${chat.id}:${a.id}`)
      return !s?.busy && !s?.state.queued && !open.some((t) => t.to === a.id)
    })
  }

  /**
   * Team size by useful work: an agent is started only for independent work that has no one to do
   * it. Three rules, checked when an agent asks to start another (spawn_agent), before the caps:
   * 1. Work first: an agent may be started with its first task (brief) or be handed one right
   *    after (assign_task), as leads are told; until it has one it counts as free, so the next
   *    start waits until it is busy.
   * 2. Free agents first: while agents the starter could hand work to are free, the work goes to
   *    one of them (or they are sent home first). The refusal names them.
   * 3. No running far ahead: agents whose work waits for other work (`after`) may not outnumber
   *    AHEAD_MIN or twice the tasks that can run now, whichever is more.
   * Returns the refusal, in words the agent can act on, or null when the agent may be started.
   */
  private usefulWork(chat: Chat, by: Account, args: SpawnArgs): string | null {
    const free = this.freeAgents(chat, by)
    if (free.length) {
      const names = free.map((a) => a.name)
      return `Not started: ${namesLine(names)} ${names.length === 1 ? 'is' : 'are'} free and can take this work. Hand it to ${names.length === 1 ? 'them' : 'one of them'} with assign_task, or send ${names.length === 1 ? 'them' : 'those that do not suit it'} home with dismiss_agent and then start the new one. Free now: ${names.join(', ')}.`
    }
    const after = (Array.isArray(args.after) ? args.after : String(args.after || '').split(/[\s,]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean)
    const tasks = this.tasksOf(chat.id)
    const waits = after.some((id) => tasks.find((t) => t.id === id)?.status !== 'done')
    if (waits) {
      const open = tasks.filter((t) => t.status === 'running' || t.status === 'queued')
      const runnable = open.filter((t) => t.status === 'running' || !t.waitingOn?.length).length
      const waiting = (chat.agents || []).filter((a) => {
        if (!a.spawned || a.spawned.gone) return false
        const mine = open.filter((t) => t.to === a.id)
        return mine.length > 0 && mine.every((t) => t.status === 'queued' && t.waitingOn?.length)
      })
      const room = Math.max(AHEAD_MIN, 2 * runnable)
      if (waiting.length + 1 > room) return `Not started: ${waiting.length} agents are already lined up waiting for work that has not finished (${namesLine(waiting.map((a) => a.name))}), against ${runnable} ${runnable === 1 ? 'task' : 'tasks'} that can run now. Start this one when the work it waits for is done, or hand its part to one of those waiting.`
    }
    return null
  }

  /** Why the cap on agents in this chat is what it is, in a sentence for the roster, with the rule on useful work. */
  private capWhy(chat: Chat): string {
    const ultra = this.ultraOf(chat)
    const e = this.resources.estimate()
    const why =
      ultra === 'gocrazy'
        ? `Going crazy, the limit is what this computer can carry right now: about ${e.mb} MB${e.coreMeasured ? ` and ${Math.max(1, Math.round(e.core * 100))}% of a processor core at work` : ''} per agent (${e.measured ? 'measured' : 'estimated until there are measurements'}).`
        : ultra
          ? `Ultra allows up to ${this.agentCap(chat)} agents in a chat.`
          : `The usual limit is ${this.agentCap(chat)} agents in a chat, set from the allowance the accounts have.`
    return `${why} Start one only together with a task that can start now, and hand work to a free agent before starting another.`
  }

  /** How many agents of each provider are at work right now. */
  private busyByProvider(): Record<'claude' | 'chatgpt' | 'gemini' | 'grok', number> {
    const n = { claude: 0, chatgpt: 0, gemini: 0, grok: 0 }
    for (const x of this.sessions.values()) if (x.busy && x.account.provider !== 'operator') n[x.account.provider]++
    return n
  }

  /**
   * How many extra agents this chat may hold: the usual cap, raised in Ultra, and while it is going
   * crazy as many as this machine can carry right now (worked out again at every spawn), up to a
   * safety stop far above that. The user chose to spend allowance there.
   */
  agentCap(chat: Chat): number {
    const usual = this.maxAgents()
    const ultra = this.ultraOf(chat)
    return this.engine.agents(chat, ultra === 'gocrazy' ? Math.max(usual, Math.min(SPAWN_CAP_GOCRAZY, this.machineCap(chat))) : ultra ? Math.max(usual, SPAWN_CAP_ULTRA) : usual)
  }

  /**
   * How many levels of agents the chat may hold below its lead: 2 as a rule, 3 in Ultra, 4 while
   * going crazy. Agents already there when Ultra is switched off stay; nobody new goes deeper.
   */
  maxDepth(chat: Chat): number {
    const ultra = this.ultraOf(chat)
    return ultra === 'gocrazy' ? MAX_DEPTH_GOCRAZY : ultra ? MAX_DEPTH_ULTRA : MAX_DEPTH_USUAL
  }

  /** Whether `a` may start agents of its own at all in this chat (depth and settings, not room). */
  private maySpawn(chat: Chat, a: Account): boolean {
    return !a.spawned?.parallel && this.agentCap(chat) > 0 && this.depthOf(chat, a) < this.maxDepth(chat)
  }

  /** How many agents `a` may start of its own: the whole cap for a lead in Ultra, a few for everyone else. */
  private perAgent(chat: Chat, a: Account): number {
    const ultra = this.ultraOf(chat)
    const depth = this.depthOf(chat, a)
    if (ultra && depth === 0) return this.agentCap(chat)
    const usual = Math.max(1, this.settings.maxPerAgent || 4)
    // Going crazy, the lead's first level are the leads of regions, each running a team of its own.
    return ultra === 'gocrazy' && depth === 1 ? Math.max(usual, REGION_TEAM) : usual
  }

  /** How many more agents `a` may start in the chat. 0 when it may not start any. */
  private spawnRoom(chat: Chat, a: Account): number {
    if (chat.wish || !this.maySpawn(chat, a)) return 0
    const live = (chat.agents || []).filter((x) => !x.spawned?.gone).length
    return Math.max(0, Math.min(this.agentCap(chat) - live, this.perAgent(chat, a) - this.agentsOf(chat, a).length))
  }

  /**
   * What the lead runs while its chat is in Ultra: the strongest model its account has, at the
   * maximum ordinary Astra effort. Other leads normally direct at xhigh.
   * Explicit account choices take precedence, including opt-in Persistent.
   */
  private ultraLead(chat: Chat, a: Account): RunSpec | null {
    const mode = this.ultraOf(chat)
    if (!mode) return null
    const list = this.choices(a)
    const top = a.model ? list.find((m) => m.value === a.model) : (!this.topOut(a) && modelForTier(list, 'top')) || modelForTier(list, 'strong')
    if (!top) return null
    const automatic = mode === 'gocrazy' || /astra/i.test(top.value) || !top.efforts?.includes('xhigh')
      ? peakEffort(top) : 'xhigh'
    const effort = a.effort ? (effortAvailable(top, a.effort) ? a.effort : undefined) : automatic
    const reason = a.model ? 'uses your model choice' : 'uses the strongest available model'
    return { model: top.value, effort, why: top.label + (effort ? ', ' + effort + ' effort' : '') + '. ' + (mode === 'gocrazy' ? 'Go crazy' : 'Max') + ' ' + reason }
  }

  /** Notes how the chat's lead is working, and gives it a fresh start when that changes what it should run. */
  private markUltra(chat: Chat, mode: 'ultra' | 'gocrazy' | null): void {
    const before = this.ultraOf(chat)
    if (mode) this.ultraRun.set(chat.id, mode)
    else this.ultraRun.delete(chat.id)
    const lead = this.lead(chat)
    if (lead && before !== this.ultraOf(chat) && this.sessions.has(`${chat.id}:${lead.id}`)) this.session(chat, lead).recycle()
    this.syncCrazy(chat)
  }

  /**
   * Keeps `chat.crazy` true exactly while the lead works in Go crazy (a run under way, or a goal
   * set in Go crazy that is not over), and tells the window when that changes. When a goal ends and
   * takes Go crazy with it, the lead starts fresh on the model plain Ultra gives it.
   */
  private syncCrazy(chat: Chat): void {
    const on = this.ultraOf(chat) === 'gocrazy'
    if (!!chat.crazy === on) return
    if (on) chat.crazy = true
    else delete chat.crazy
    const lead = this.lead(chat)
    if (lead && this.sessions.has(`${chat.id}:${lead.id}`)) this.session(chat, lead).recycle()
    this.saveChats()
    this.emit({ type: 'chat', chat })
  }

  /** Substantial Go crazy requests whose first reply is still to be looked at, by chat: the message and when it was sent. */
  private floors = new Map<string, { itemId: string; at: number }>()

  /**
   * The teammates that can lead a branch of an Ultra run right now: signed in, and with allowance to
   * spend. `free`: only those not already on work in this chat (a task queued, running or held open
   * for agents of their own, or a turn under way), so one that is mid-branch is not asked for again.
   */
  private branchMates(chat: Chat, free = false): Account[] {
    const lead = this.lead(chat)
    return this.accounts.accounts.filter(
      (a) => a.enabled && a.id !== lead?.id && this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id) && this.accounts.supply(a.id).state === 'ok' && !(free && this.engaged(chat, a)),
    )
  }

  /** Whether someone is on work in this chat: a turn under way, or a task of theirs queued, running or held open. */
  private engaged(chat: Chat, a: Account): boolean {
    return !!this.sessions.get(`${chat.id}:${a.id}`)?.busy || this.tasksOf(chat.id).some((t) => t.to === a.id && (t.status === 'queued' || t.status === 'running'))
  }

  /**
   * The lead's first reply to a substantial Go crazy request has ended. Two things send it
   * back, once, in one message: going crazy, too few regions and agents (fewer than CRAZY_FLOOR, or
   * than there is room for); and work put out to agents while teammates with allowance to
   * spend got no part of it. Once per message; never after Stop, a failed reply, or for a small follow-up.
   */
  private crazyFloor(session: AgentSession, pending: Pending, ev: TurnEnd): void {
    const chat = session.chat
    const f = this.floors.get(chat.id)
    // Another turn of the lead's (the watched message is still queued), or someone else's: it waits for its own.
    if (!f || this.lead(chat)?.id !== session.account.id || !pending.itemIds.includes(f.itemId)) return
    if (ev.status !== 'done') {
      this.dropFloor(chat.id)
      return
    }
    this.floorLook(chat, session, false)
  }

  /** Stops watching a chat's first reply: the look is not made, and its timer is cleared. */
  private dropFloor(chatId: string): void {
    this.floors.delete(chatId)
    clearTimeout(this.floorTimers.get(chatId))
    this.floorTimers.delete(chatId)
  }

  /** Timers that look at a lead's first reply while it is still under way, by chat. */
  private floorTimers = new Map<string, NodeJS.Timeout>()

  /** How long the watched reply may go without another hand-out before it is looked at mid-turn. Replaced in tests. */
  floorLookMs = FLOOR_LOOK_MS

  /**
   * The lead handed work out in the reply that is being watched. Some leads keep working for a
   * long time after that (a real ChatGPT lead held one turn for 25 minutes), so the reply is looked
   * at once it has gone a while without another hand-out, not only when it ends. The look is made
   * only while the watched message's own turn is the one running.
   */
  private floorSoon(chat: Chat): void {
    if (!this.floors.has(chat.id)) return
    clearTimeout(this.floorTimers.get(chat.id))
    this.floorTimers.set(
      chat.id,
      setTimeout(() => {
        this.floorTimers.delete(chat.id)
        const f = this.floors.get(chat.id)
        const lead = this.lead(chat)
        const session = lead ? this.sessions.get(`${chat.id}:${lead.id}`) : undefined
        const turn = (session as unknown as { current?: Pending | null } | undefined)?.current
        if (f && session?.busy && turn?.itemIds.includes(f.itemId)) this.floorLook(chat, session, true)
      }, this.wait(this.floorLookMs)),
    )
    this.floorTimers.get(chat.id)?.unref?.()
  }

  /**
   * The look itself. `during` is true while the reply is still under way: the follow-up then joins
   * that turn. When it cannot (the program takes no words mid-turn), nothing is said yet and the
   * look is made again when the reply ends, with whatever the rest of the reply handed out.
   */
  private floorLook(chat: Chat, session: AgentSession, during: boolean): void {
    const f = this.floors.get(chat.id)
    if (!f) return
    const mode = this.ultraOf(chat)
    if (this.quiet.has(chat.id) || mode !== 'gocrazy') {
      this.dropFloor(chat.id)
      return
    }
    const crazy = mode === 'gocrazy'
    const started = (chat.agents || []).filter((a) => a.spawned && a.spawned.at >= f.at).length
    const room = this.spawnRoom(chat, session.account)
    // What the lead handed out in this run. A teammate given a part leads a region with a team of its own,
    // which it starts in its own time: it counts as a region before its agents exist.
    const handed = this.tasksOf(chat.id).filter((t) => t.createdAt >= f.at)
    const toMates = new Set(handed.filter((t) => t.from === session.account.id && t.to !== session.account.id && !this.accounts.get(t.to)?.spawned).map((t) => t.to)).size
    const regions = (chat.agents || []).filter((a) => a.spawned && a.spawned.at >= f.at && a.spawned.by === session.account.id).length + toMates
    const floor = crazy && regions < 3 ? Math.min(CRAZY_FLOOR, started + room) : 0
    // Teammates that got no task in this run and are on nothing else here, when the reply did put work out
    // (a lead that answered a small request itself is left alone).
    const idle = started + handed.length > 0 || started < floor ? this.branchMates(chat, true).filter((a) => !handed.some((t) => t.to === a.id)) : []
    const names = idle.map((a) => a.name)
    const said =
      started < floor
        ? {
            notice: `Go crazy, but ${started === 1 ? 'only 1 agent was' : `${started} agents were`} started, so ${session.account.name} was asked once to start the regions.`,
            text: crazyFollowUp({ started, floor, room, depth: this.maxDepth(chat), mates: names }),
          }
        : idle.length
          ? { notice: `${listNames(names)} had no part of the work, so ${session.account.name} was asked once to give ${names.length === 1 ? 'it' : 'each'} a branch.`, text: branchFollowUp({ crazy, mates: names, depth: this.maxDepth(chat) }) }
          : null
    if (!said) {
      // Nothing to say yet: mid-turn, the end of the reply is looked at too; at the end, that was the look.
      if (!during) this.dropFloor(chat.id)
      return
    }
    // Joins the turn under way where the agent's program can take words mid-turn; at the end, it is lined up next.
    const item: Item = { id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: said.notice }
    if (during) {
      if (session.account.provider === 'gemini' || !session.steer(said.text, undefined, item.id)) return
      session.add(item)
    } else {
      session.add(item)
      session.enqueue({ kind: 'auto', text: said.text, origin: { kind: 'human' }, itemIds: [] })
    }
    this.dropFloor(chat.id)
  }

  /**
   * What goes ahead of each round of a goal that keeps a way of working: a short reminder of the
   * Ultra or Go crazy note the first message carried, with the room and depth in force now.
   */
  goalWay(chat: Chat): string {
    const mode = this.goalMode(chat)
    const lead = this.lead(chat)
    if (!mode || !lead) return ''
    this.syncCrazy(chat)
    return modeReminder(mode, { cap: this.spawnRoom(chat, lead), depth: this.maxDepth(chat), total: this.agentCap(chat) })
  }

  /**
   * The team's models as Ultra needs them: per provider, the accounts that can take work and
   * the strongest and fastest model each offers. Read from what the accounts really report.
   */
  private ultraTeam(chat: Chat): string {
    const lines: string[] = []
    for (const provider of ['claude', 'chatgpt', 'gemini', 'grok'] as const) {
      const accs = this.teamOf(chat).filter((a) => !a.spawned && a.provider === provider && a.enabled && this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id))
      if (!accs.length) continue
      const list = this.choices(accs[0])
      const top = modelForTier(list, 'top') || modelForTier(list, 'strong')
      const fast = modelForTier(list, 'light')
      const maxEffort = peakEffort(top)
      const kind = PROVIDER_NAMES[provider]
      const parts = [top ? `strongest ${top.label} (\`${top.value}\`${maxEffort ? `, effort up to ${maxEffort}` : ''})` : '', fast ? `fastest ${fast.label} (\`${fast.value}\`)` : '']
      lines.push(`- ${accs.length} ${kind} ${accs.length === 1 ? 'account' : 'accounts'} (${accs.map((a) => a.name).join(', ')}): ${parts.filter(Boolean).join('; ') || 'models not known yet, see roster'}`)
    }
    return lines.join('\n')
  }

  /** The instructions of the folder a chat is filed under, when it has some. */
  private projectOf(chat: Chat): { name: string; text: string } | null {
    const f = chat.folderId ? this.folders.find((x) => x.id === chat.folderId) : undefined
    return f?.instructions?.trim() ? { name: f.name, text: f.instructions } : null
  }

  /** What an agent is told about its role, its team and its tools when it starts in a chat. */
  /**
   * Whether a message stays with the coding program this chat already has. Swapping it for the full
   * briefing restarts the program and the provider reads the whole conversation again, so that is done
   * only for what the coding briefing leaves out (design, research, writing, media, live answers,
   * monitoring) or for large work. "yes, do it", "fix it" and "run the tests again" stay.
   */
  private staysCoding(chat: Chat, account: Account, text: string): boolean {
    const fit = taskProfile(text)
    if (fit.coding) return true
    return fit.size === 'small' && STAYS_CODING.has(fit.kind) && !codingSupplement(this.briefingContext(chat, account, true), text, false)
  }

  /** What a teammate's briefing leaves for when it is needed: how to draw for the user, and the picture method. Once each in a conversation. */
  private memberNotes(session: AgentSession, text: string, fromUser: boolean): string {
    const { chat, account } = session
    if (this.lead(chat)?.id === account.id || account.spawned || session.direct || (this.host.demo && !this.contextInDemo)) return ''
    const told = this.methodsTold.get(session) || new Set<string>()
    const live = fromUser && !told.has('live') ? directNote() : ''
    const pictures = told.has('pictures') ? '' : pictureNote(this.briefingContext(chat, account, true), text)
    if (live) told.add('live')
    if (pictures) told.add('pictures')
    if (live || pictures) this.methodsTold.set(session, told)
    return live + pictures
  }

  private brief(chat: Chat, account: Account, hasTools: boolean, coding = false): string {
    const ctx = this.briefingContext(chat, account, hasTools)
    return this.lead(chat)?.id === account.id ? leadBriefing(ctx, coding) : memberBriefing(ctx)
  }

  /**
   * What changed since this conversation was last told: who is not available, the agents started
   * in the chat, the memory and skills picked for what it is about (prompts.ts turnContext). Given
   * with a turn, only when it differs from what the conversation was last given, so the briefing
   * itself never has to change and the provider's cached prefix survives restarts.
   */
  turnContext(session: AgentSession): string | undefined {
    if (session.account.spawned?.parallel || session.account.spawned?.copy) return undefined
    if (session.jsonOnly) return undefined
    // The scripted team reads its turns word for word, so it is given none (the checks switch it on to test it).
    if (this.host.demo && !this.contextInDemo) return undefined
    // A quick reply has the short briefing and no tools. What the person asked to have always done still goes with it.
    if (session.briefReply) return [this.savedPreferences(session.chat), session.chat.youDecide ? this.decide.note(session.chat) : ''].filter(Boolean).join('\n') || undefined
    const hasTools = this.sessionTools.get(session.key) ?? session.account.provider === 'claude'
    const ctx = this.briefingContext(session.chat, session.account, hasTools)
    const text = [turnContext(session.direct ? { ...ctx, teammates: [], spawn: 0 } : ctx), this.decide.note(session.chat)].filter(Boolean).join('\n')
    if (!text) return undefined
    const mark = createHash('sha1').update(text).digest('hex').slice(0, 16)
    if (this.contextSent.get(session.key) === mark) return undefined
    this.contextSent.set(session.key, mark)
    return text
  }

  /** The person's standing preferences for this chat, confirmed ones only, as a short memory block. */
  private savedPreferences(chat: Chat): string | undefined {
    if (!this.settings.memoryEnabled || this.rooms?.shared(chat.id)) return undefined
    const picked = this.memory.core({ scope: chat.cwd, about: this.aboutOf(chat) }).picked.filter((n) => n.kind === 'preference' || (!n.kind && !n.scope))
    if (!picked.length) return undefined
    return ['<memory>', "The user's saved preferences (follow them as the user's own words):", ...picked.map((n) => untagged(`- ${noteText(n)}`)), '</memory>'].join('\n')
  }

  private briefingContext(chat: Chat, account: Account, hasTools: boolean): BriefingContext {
    const lead = this.lead(chat)
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const teammates = this.teamOf(chat)
      .filter((a) => a.id !== account.id)
      .map((a) => ({
        account: a,
        available: this.accounts.statuses.get(a.id)?.state === 'ready',
        model: this.settingLabel(a),
        by: a.spawned ? name(a.spawned.by) : undefined,
        on: a.spawned ? name(a.spawned.base) : undefined,
        mine: a.spawned?.by === account.id,
      }))
    const vault = this.vault?.exists ? this.vault : null
    const ctx: BriefingContext = {
      self: account,
      lead,
      teammates,
      parent: account.spawned ? { name: name(account.spawned.by), base: name(account.spawned.base) } : null,
      spawn: hasTools && this.maySpawn(chat, account) ? this.agentCap(chat) : 0,
      depth: this.depthOf(chat, account),
      maxDepth: this.maxDepth(chat),
      perAgent: this.perAgent(chat, account),
      smart: this.settings.smartModels,
      connectors: this.connectors.all().filter((c) => c.enabled && c.catalogId !== 'gemini-review' && !socialService(c.spec) && (!teamServed(c.catalogId) || (c.test?.ok && hasTools && !this.guard.unattended(chat))) && (c.accounts === 'all' || c.accounts.includes(this.accounts.baseId(account.id)))).map((c) => ({ slug: c.slug, name: c.name, blurb: c.blurb, native: builtIn(c.catalogId), team: teamServed(c.catalogId), tools: c.test?.ok ? c.test.tools.length : undefined })),
      shelf: this.openIn(chat, account, hasTools) ? this.services(account).filter((s) => s.from !== 'team').map((s) => s.name) : undefined,
      social: hasTools && !this.guard.unattended(chat) ? this.connectors.socialLinks(this.accounts.baseId(account.id)) : [],
      economy: this.settings.smartModels ? this.settings.economy : 'quality',
      project: this.projectOf(chat),
      shared: this.duo.isSpace(chat.id) ? { ...this.duo.shared(chat.id)!, space: true } : this.rooms.shared(chat.id),
      unattended: this.guard.unattended(chat),
      // The skills that fit what this chat is about (its title, the user's last words and its folder), within the fixed budget.
      skills: this.skills.count() ? this.skills.index(`${this.aboutOf(chat)}\n${chat.cwd.split(/[\\/]/).filter(Boolean).slice(-2).join(' ')}`) : null,
      cwd: chat.cwd,
      worktrees: this.settings.worktrees !== false && chat.worktrees !== false && !this.guard.unattended(chat) && this.inRepo(chat.cwd),
      copies: this.engine.givesCopies(chat),
      // Private notes are not loaded into a shared project: it has a memory of its own.
      memory: this.settings.memoryEnabled && !this.rooms?.shared(chat.id) ? [this.memory.digest({ scope: chat.cwd, about: this.aboutOf(chat) }), this.claudeNotes(chat) ? this.saver.ownNotesLine(this.memory, chat.cwd) : ''].filter(Boolean).join('\n') : null,
      hasTools,
      hands: hasTools ? this.hands.abilities() : { browser: false, computer: false },
      findCode: hasTools && !!this.host.projectMap && this.settings.projectMap !== false,
      lightTalk: this.settings.lightTalk,
      holdReports: this.settings.holdReports === true,
      menus: { claude: this.menu('claude'), chatgpt: this.menu('chatgpt'), gemini: this.guard.unattended(chat) ? '' : this.menu('gemini'), grok: this.guard.unattended(chat) ? '' : this.menu('grok') },
      vault: vault
        ? {
            name: vault.name,
            path: vault.root,
            // Rounded, so a note written during the chat does not change the briefing (and its cached prefix).
            notes: roundNotes(vault.info().notes),
            guide: vault.guide,
            mode: this.settings.vaultNotes,
            projectNote: vault.projectNote(chat.cwd),
            skills: this.vaultSkills(),
            tools: hasTools,
          }
        : null,
      // Who is free, the agents started in the chat, memory and skills go with the turns (turnContext).
      context: 'turn',
    }
    return ctx
  }

  /** The skills that ship with the app: next to the program when installed, in the project's resources folder when run from source. */
  private curatedSkills(): string | null {
    const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
    const places = [res ? path.join(res, 'skills') : '', path.join(process.cwd(), 'resources', 'skills')].filter(Boolean)
    return places.find((p) => exists(p)) || null
  }

  /** What an account would start with in a chat, for inspection: its briefing, then what its first turn would carry. */
  briefingFor(chatId: string, accountId: string): string {
    const account = this.accounts.get(accountId)
    if (!account) return ''
    const chat = this.need(chatId)
    const now = turnContext(this.briefingContext(chat, account, true))
    return now ? `${this.brief(chat, account, true)}\n\n${now}` : this.brief(chat, account, true)
  }

  /** Default briefing before turn-specific choices such as Direct or a focused coding request. */
  briefingText(chatId: string, accountId: string): string {
    const account = this.accounts.get(accountId)
    return account ? this.brief(this.need(chatId), account, true) : ''
  }

  /** Part of "Know my projects". */
  commandTimes(): CommandTimes | null {
    return (this.host.projectMap || this.host.demo) && this.settings.projectMap !== false ? this.times : null
  }

  buildRuntime(session: AgentSession, run?: RunSpec): AgentRuntime {
    const { chat, account } = session
    const group = account.spawned?.parallel ? this.tasksOf(chat.id).find(t => t.parallel?.worker === account.id) : undefined
    if (account.spawned?.parallel && (!group?.worktree || !group.parallel || group.to !== account.id ||
        !verifiedCheckout(group) || account.spawned.base !== group.parallel.owner ||
        !this.parallelOwnerReady(group,account) || (run?.model && run.model !== group.model))) {
      throw Error('The approved checkout or account is unavailable. Inspect the assignment before continuing.')
    }
    // The Operator runs errands on its own engine; a chat nobody is watching never gets it (the runtime refuses).
    const host = session.runtimeHost()
    if (this.keys.any) void this.keys.part()
    if (account.provider === 'operator') return new OperatorRuntime({ service: this.operator, host, chatId: chat.id, accountId: account.id, unattended: !!this.guard.gateFor(chat.id, account.id) })
    if (account.provider === 'gemini') {
      if (this.guard.unattended(chat) || this.guard.gateFor(chat.id, account.id)) throw new Error('Gemini is available in attended chats only.')
      if (!this.accounts.isReady(this.accounts.baseId(account.id))) throw new Error('Connect your Google account under Accounts before using Gemini.')
    }
    if (account.provider === 'grok') {
      if (this.guard.unattended(chat) || this.guard.gateFor(chat.id, account.id)) throw new Error('Grok is available in attended chats only.')
      if (!this.accounts.isReady(this.accounts.baseId(account.id))) throw new Error('Sign in to Grok under Accounts before using it.')
    }
    const isLead = this.lead(chat)?.id === account.id
    // A conversation that starts here has been told nothing yet.
    // The first queued message already carries its method before buildRuntime runs.
    if (!chat.sessions[account.id]?.providerSessionId) this.contextSent.delete(session.key)
    const vault = this.vault?.exists ? this.vault : null
    // Nobody chose a model for this: go by what the account's allowance can afford.
    const pinned = account.effort === 'persistent' && !run?.model ? selectedModel(this.choices(account), account.model) : undefined
    // A copy runs what the lead runs, its default too: a step down would be another store.
    const smart = run?.model || pinned || account.spawned?.copy ? null : this.smartRun(chat, account)
    // In Ultra the lead is not held back either: its strongest model, thinking as hard as it can.
    const boost = isLead && !run?.model && !pinned ? this.ultraLead(chat, account) : null
    const model = run?.model ?? account.model ?? pinned?.value ?? boost?.model ?? smart?.model
    const effective = selectedModel(this.choices(account), model)
    // Advertise sound against the actual selection, including a one-message or automatic choice.
    const textOnly = session.jsonOnly || session.briefReply
    // A copy is set up as the one it copies, to the last character: only so is what it knows read from the store.
    // That stays the one that made it, though somebody else may lead by now.
    const whole = account.spawned?.copy ? this.accounts.get(account.spawned.by) || null : null
    const as = whole ? this.session(chat, whole) : session
    const own = textOnly || group ? [] : this.everyTool(session, model || effective?.value)
    const tools = whole ? partTools(this.givenTo(as, this.everyTool(as, model || effective?.value)), own) : this.givenTo(session, own)
    // ChatGPT's program asks here before each step; the others can ask by themselves (RuntimeHost.before).
    const beforeUrl = account.provider === 'chatgpt' && !textOnly && !group && !this.host.demo && !this.guard.unattended(chat) ? this.toolServer.register(session.key + BEFORE, [beforeTool(host), afterTool(host)]) : undefined
    const toolsUrl = !textOnly && !group && account.provider !== 'claude' && !(account.provider === 'gemini' && geminiAlone(this.dataDir, this.host.geminiRelay)) ? this.toolServer.register(session.key, tools) : undefined
    const hasTools = !textOnly && !group && (account.provider === 'claude' || !!toolsUrl)
    this.sessionTools.set(session.key, hasTools)
    // An explicitly selected review model bypasses automatic model selection, but a Max
    // review should still get the same reasoning budget as a Max text turn.
    const reviewEffort = isLead && this.ultraOf(chat) && run?.review ? peakEffort(effective) : undefined
    const requested = run?.effort ?? account.effort ?? reviewEffort ?? boost?.effort ?? smart?.effort
    const unsupported = !!requested && !effortAvailable(effective, requested)
    if (unsupported) session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: (requested === 'persistent' ? 'Persistent' : 'The selected effort') + ' is unavailable on the chosen model. Using its default effort for this reply.' })
    session.inform({
      modelWhy: run?.why ?? boost?.why ?? smart?.why,
      requestedModel: model || effective?.value,
      requestedEffort: unsupported ? undefined : requested,
    })
    const speed = speedFor(effective, chat.pace)
    const kept = chat.sessions[account.id]
    // Connectors go to the account an agent works on; ones that account already has of its own are not given twice.
    const base = this.accounts.get(this.accounts.baseId(account.id)) || account
    // Only the open ones: the rest is on the shelf, by name (src/main/shelf.ts).
    const open = group || textOnly ? null : this.openIn(chat, as.account, hasTools)
    const connectors = this.host.demo || textOnly || group ? {} : this.connectorsFor(base, open)
    const briefing = group ? 'Work only inside the approved Git checkout. Respect the project rules and file list. Never delegate or use other accounts. Report changes, checks actually run, their output and any uncertainty.' :
      textOnly ? jsonBriefing(this.briefingContext(chat, account, false)) +
      (session.briefReply ? '\nYou are ' + account.name + ' in Ensemble. Answer this message briefly: a greeting or a short question in a sentence or two; a translation, a repeat or an explanation as fully as it needs. Use only the conversation. Take no action and never claim unverified progress.' : '')
      : as.direct ? directBriefing(this.briefingContext(chat, account, hasTools)) : this.brief(chat, as.account, hasTools, as.coding)
    // A conversation keeps the briefing it began with, whoever runs it, so one carried on is briefed again when that changed.
    // Claude is told a quick answer's own short briefing for that reply only: what the conversation goes by stays the same.
    const passing = !!textOnly && account.provider === 'claude' && !!kept?.providerSessionId
    const brief = passing ? kept!.brief || '' : createHash('sha1').update(briefing).digest('hex').slice(0, 16)
    this.briefs.set(session.key, brief)
    const briefed = whole ? true : kept?.providerSessionId ? kept.brief === brief : undefined
    // One started while the person types has been told nothing yet: that counts once a message goes (session.dispatch).
    if (!session.startsAhead && !passing) this.briefed(session)
    // Long output in short form (Claude) and what matters handed back after a summary (both): an agent at real work.
    const saver = (account.provider === 'claude' || account.provider === 'chatgpt') && !this.host.demo && !group && !textOnly && !process.env.ENSEMBLE_NO_SAVER && !this.guard.unattended(chat) ? this.saver.hostFor(chat.id, account.id, () => this.recordOf(session)) : undefined
    const options = {
      account,
      configDir: account.configDir,
      saver,
      ownNotes: (!!saver && account.provider === 'claude' && this.claudeNotes(chat)) || undefined,
      cwd: group?.worktree?.path || chat.cwd,
      permission: session.level,
      model,
      effort: unsupported ? undefined : requested,
      speed,
      defaultModel: this.accounts.statuses.get(account.id)?.models?.find((m) => m.isDefault)?.value || undefined,
      // The vault is somewhere agents may read and write without being in it.
      extraDirs: group ? [] : [...(vault && path.resolve(chat.cwd).toLowerCase() !== vault.root.toLowerCase() ? [vault.root] : []), ...this.worktreeDirs(chat, as.account), ...(saver && account.provider === 'claude' ? [saver.folder] : [])],
      temp: this.storage.tempFor(chat.id),
      resumeId: kept?.providerSessionId,
      // A conversation brought in from Claude Code is carried on in a copy, so the original is never written to.
      forkSession: !!kept?.fork,
      connectors,
      shelved: open && account.provider === 'claude' ? shelved(this.services(account), open) : undefined,
      briefing,
      direct: as.direct,
      jsonOnly: textOnly,
      briefed,
      passing: passing || undefined,
      tools,
      toolsUrl,
      beforeUrl,
      geminiRelay: account.provider === 'gemini' ? this.host.geminiRelay : undefined,
      // Only the lead is the one you normally type to next.
      suggestions: !textOnly && this.settings.suggestions && isLead,
      // The scripted team fails a turn on an account with nothing left, as a real one does.
      outUntil: this.host.demo ? () => this.accounts.limitedUntil(account.id) : undefined,
      // Set only in a chat nobody is watching: the provider then runs under the guard's rules.
      guard: this.guard.gateFor(chat.id, account.id),
      host,
    }
    // The model this conversation runs on, so a later task on another model can start fresh instead (freshStart).
    this.convModel.set(session.key, options.model || 'default')
    this.convChosen.set(session.key, account.model || '')
    if (this.host.demo) return new this.played.DemoRuntime(options, isLead)
    if (account.provider === 'gemini') return new GeminiRuntime({ ...options, executable: findGemini(this.dataDir) })
    if (account.provider === 'grok') return new GrokRuntime({ ...options, executable: findGrok(this.dataDir), accountDirs: this.accounts.accounts.flatMap((a) => (a.configDir ? [a.configDir] : [])) })
    if (account.provider === 'claude') return new ClaudeRuntime({ ...options, executable: findClaude(this.settings.claudePath) })
    return new CodexLiveRuntime({ ...options, executable: findCodex() })
  }

  /** The lead's model where it was left to the app. */
  /** Whether several hands and a checker pay for this person's work, by kind (src/main/tuner.ts). */
  readonly tuner: Tuner
  readonly leadStarts = new LeadStarts({
    since: () => this.tuner.leadSince,
    settings: () => this.settings,
    chats: () => this.chats.values(),
    held: (chat) => !!this.ultraOf(chat) || !!chat.watchId || chat.goal?.status === 'active' || this.guard.unattended(chat),
    strong: (a) => {
      const usual = this.choices(a).find((m) => m.isDefault) || this.modelAt(a, 'strong')
      const mid = this.modelAt(a, 'mid')
      return usual && mid && tierOfModel(mid.value) === 'mid' && TIER_ORDER.indexOf(tierOfModel(usual.value) || 'light') < TIER_ORDER.indexOf('mid') ? usual.label : null
    },
    lead: (chat) => this.lead(chat),
    renew: (chat, a, line) => {
      const s = this.sessions.get(`${chat.id}:${a.id}`)
      if (!s) return
      s.recycle()
      s.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: line })
    },
    save: () => this.saveChats(),
  })

  // ----- a question on the side (src/main/side.ts) -----

  readonly side = new Side({
    dataDir: () => this.dataDir,
    chat: (id) => this.chats.get(id),
    lead: (chat) => this.lead(chat),
    blocked: (chat, lead) => {
      if (this.host.demo) return this.accounts.limitedUntil(lead.id) ? `${lead.name} has used up its allowance, so it cannot answer now.` : null
      const until = this.accounts.limitedUntil(lead.id)
      if (until) return `${lead.name} has used up its allowance until ${clock(until)}, so it cannot answer now.`
      return this.accounts.isReady(lead.id) ? null : `${lead.name} is not signed in, so it cannot answer now.`
    },
    // A lead that took over and has not been told what happened yet has nothing worth copying; Gemini's and Grok's programs copy nothing.
    copyOf: (chat, lead) => (attendedOnly(lead.provider) || chat.handoff || this.isPacked(chat.sessions[lead.id]?.providerSessionId, ['']) ? null : chat.sessions[lead.id]?.providerSessionId || null),
    runtime: (chat, lead, host, copy) => this.sideRuntime(chat, lead, host, copy),
    closed: (chat) => this.toolServer.unregister(`side:${chat.id}`),
    facts: (chat, lead) => this.sideFacts(chat, lead),
    record: (chat, question) => recordOf(this.sideRows(chat), question, (id) => this.accounts.get(id)?.name || 'a teammate'),
    used: (chat, lead, ev, model, copy) => this.sideUsed(chat, lead, ev, model, copy),
    allowance: (lead, usage) => this.onUsage(lead.id, usage),
    emit: (ev) => this.emit(ev),
  })

  /** Everyone's rows in a chat, with who wrote them. */
  private sideRows(chat: Chat): { by: string; lead: boolean; items: Item[] }[] {
    const lead = this.lead(chat)?.id
    return this.inChat(chat).map((a) => ({ by: a.name, lead: a.id === lead, items: this.session(chat, a).items }))
  }

  /** What is happening in a chat right now, from the app's own records. */
  private sideFacts(chat: Chat, lead: Account): SideFacts {
    const now = Date.now()
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const rows = this.sideRows(chat)
    const tasks = this.tasksOf(chat.id)
    const title = (id?: string | null): string | undefined => (id ? tasks.find((t) => t.id === id)?.title : undefined)
    const live = this.sessionsOf(chat.id)
    const mine = live.find((s) => s.account.id === lead.id)
    const ended = tasks.filter((t) => t.status !== 'running' && t.status !== 'queued').sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0))
    const needs: string[] = []
    for (const s of live) {
      for (const it of s.items.slice(-300)) {
        if (it.kind === 'permission' && it.status === 'pending') needs.push(`${s.account.name} asks for permission: ${it.title}`)
        else if (it.kind === 'question' && it.status === 'pending') needs.push(`${s.account.name} asks: ${it.questions.map((q) => q.question).join(' ')}`)
        else if (it.kind === 'signin' && it.status === 'pending') needs.push(`${s.account.name} needs a sign-in to ${it.site}`)
      }
    }
    for (const t of ended) if (awaitsReview(t)) needs.push(`"${t.title}" is finished in a copy of the project: look at it and merge it, or leave it`)
    if (chat.goal?.status === 'blocked') needs.push('The goal is held up and waits for a decision')
    const box = chat.timeBox
    return {
      now,
      lead: lead.name,
      atWork: live
        .filter((s) => s.busy || s.state.waitsFor?.length)
        .map((s) => ({ name: s.account.name, doing: s.busy ? s.state.activity || '' : `waiting for ${s.state.waitsFor!.map((w) => w.what).join(' and ')}`, since: s.busy ? s.state.turnStartedAt : s.state.waitsFor![0].since, task: title(s.state.taskId), waitsForPerson: s.state.phase === 'waiting' })),
      plan: mine ? planFrom(mine.items) : [],
      open: tasks.filter((t) => t.status === 'running' || t.status === 'queued').map((t) => ({ title: t.title, to: name(t.to), status: t.status, after: t.waitingOn })),
      finished: ended.slice(0, 5).map((t) => ({ title: t.title, to: name(t.to), status: t.status, at: t.finishedAt })),
      finishedCount: ended.length,
      check: lastCheck(rows),
      needsYou: needs,
      queued: mine ? mine.items.slice(-200).filter((it) => it.kind === 'user' && it.queued && !it.withdrawn).length : 0,
      goal: chat.goal ? { text: chat.goal.text, status: chat.goal.status } : undefined,
      minutesLeft: box && !box.ended ? Math.round((box.at - now) / 60_000) : undefined,
      steps: mine ? lastSteps(mine.items) : [],
    }
  }

  /** The program that answers: set up as the lead's own is, so what its conversation has read is read again cheaply, and only reading. */
  private sideRuntime(chat: Chat, lead: Account, host: RuntimeHost, copy: boolean, key?: string): AgentRuntime {
    const session = this.session(chat, lead)
    const ran = session.items.findLast((it) => it.kind === 'turn' && it.model)
    const known = this.convModel.get(session.key)
    // The model its conversation last ran on: another one would read all of it anew. Unless the person chose another one
    // since: that one answers, and what it reads now its next turn need not read again.
    const chosen = lead.model && this.convChosen.get(session.key) !== lead.model ? lead.model : undefined
    const model = chosen ?? (known && known !== 'default' ? known : undefined) ?? lead.model ?? (ran?.kind === 'turn' && !this.host.demo ? ran.model : undefined)
    const effective = selectedModel(this.choices(lead), model)
    const gated = this.guard.unattended(chat)
    const trusted = chat.permission === 'auto' || chat.permission === 'full'
    const alone = attendedOnly(lead.provider)
    const tools = alone ? [] : this.givenTo(session, this.everyTool(session, model || effective?.value).map((t) => (SIDE_TOOLS.has(t.name) ? t : { ...t, run: async () => ({ text: SIDE_NO, isError: true }) })))
    const base = this.accounts.get(this.accounts.baseId(lead.id)) || lead
    // Lighter thinking, except on a Claude model where that change alone would have the whole conversation read again.
    const light = !copy || lead.provider !== 'claude' || keepsCacheAcrossEffort(session.state.model || (ran?.kind === 'turn' ? ran.model : undefined) || model)
    const options: RuntimeOptions = {
      account: lead,
      configDir: lead.configDir,
      cwd: chat.cwd,
      permission: 'ask',
      model,
      effort: light && effortAvailable(effective, 'low') ? 'low' : lead.effort && effortAvailable(effective, lead.effort) ? lead.effort : undefined,
      speed: speedFor(effective, chat.pace),
      defaultModel: this.accounts.statuses.get(lead.id)?.models?.find((m) => m.isDefault)?.value || undefined,
      resumeId: copy ? chat.sessions[lead.id]?.providerSessionId : undefined,
      forkSession: copy,
      // As the conversation it copies was started, so what that has read is not read again.
      ownNotes: (copy && !gated && lead.provider === 'claude' && this.claudeNotes(chat)) || undefined,
      // Listed as the conversation knows them, and refused (providers/claude.ts sideOnly). ChatGPT gets none (codex-live.ts).
      connectors: this.host.demo || lead.provider !== 'claude' || !copy ? {} : this.connectorsFor(base, this.openIn(chat, lead, true)),
      shelved: ((open) => (open && lead.provider === 'claude' ? shelved(this.services(lead), open) : undefined))(this.openIn(chat, lead, true)),
      briefing: copy ? this.brief(chat, lead, true, session.coding) : `You are ${lead.name} in Ensemble, an app where a team of agents works for one person. Answer the person's question about the work in this chat.`,
      briefed: copy,
      jsonOnly: alone || undefined,
      tools,
      toolsUrl: lead.provider === 'chatgpt' && !this.host.demo ? this.toolServer.register(key || `side:${chat.id}`, tools) : undefined,
      // Asked by a teammate (`key`), a copy reaches no further than the agent itself may without asking the person.
      extraDirs: key && lead.provider === 'claude' ? this.worktreeDirs(chat, lead) : undefined,
      side: { tools: SIDE_TOOLS, web: !gated && (!key || trusted), ...(key && !trusted ? { within: [chat.cwd, ...this.worktreeDirs(chat, lead)] } : {}) },
      host,
    }
    if (this.host.demo) return new this.played.DemoSide(options)
    if (lead.provider === 'gemini') return new GeminiRuntime({ ...options, executable: findGemini(this.dataDir) })
    if (lead.provider === 'grok') return new GrokRuntime({ ...options, executable: findGrok(this.dataDir), accountDirs: this.accounts.accounts.flatMap((a) => (a.configDir ? [a.configDir] : [])) })
    if (lead.provider === 'claude') return new ClaudeRuntime({ ...options, executable: findClaude(this.settings.claudePath) })
    return new CodexLiveRuntime({ ...options, executable: findCodex() })
  }

  /** Counted like any reply: in the chat, and in the usage page's records. */
  private sideUsed(chat: Chat, lead: Account, ev: TurnEnd, model: string | undefined, copy: boolean): void {
    const base = this.accounts.baseId(lead.id)
    if (ev.usage) {
      // A copy's running cost starts at what the original had cost, which is not known here: its tokens are priced instead.
      const own: TurnUsage = { ...ev.usage, ...(!copy && typeof ev.costTotal === 'number' ? { usd: ev.costTotal } : {}) }
      const paid = paidBy(own, this.accounts.statuses.get(base)?.pays, this.accounts.usage.get(base), model, Date.now(), lead.provider)
      const usage = paid ? { ...own, paid } : own
      chat.usage = addUsage(chat.usage, usage)
      this.ledger.add({ ts: Date.now(), chatId: chat.id, chat: chat.title, accountId: lead.id, account: lead.name, model, usage, provider: lead.provider, ...(ev.steps ? { steps: ev.steps } : {}) })
    } else if (attendedOnly(lead.provider) && ev.status !== 'interrupted' && ev.resultText) {
      this.ledger.add({ ts: Date.now(), chatId: chat.id, chat: chat.title, accountId: lead.id, account: lead.name, model, usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }, provider: lead.provider, ms: ev.durationMs })
    } else return
    this.saveChats()
    this.emit({ type: 'chat', chat })
  }

  /** This agent has been given the briefing it runs on: a conversation carried on later is not told it a second time. */
  briefed(session: AgentSession): void {
    const { chat, account } = session
    const kept = chat.sessions[account.id]
    const brief = this.briefs.get(session.key)
    if (!kept?.providerSessionId || kept.brief === brief) return
    chat.sessions[account.id] = { ...kept, brief }
    this.saveChats()
  }

  onSessionId(session: AgentSession, id: string): void {
    const chat = session.chat
    const had = chat.sessions[session.account.id]
    const services = had?.providerSessionId ? had.services : this.guard.unattended(chat) ? undefined : this.opened.get(session.key) || []
    this.opened.delete(session.key)
    if (chat.sessions[session.account.id]?.providerSessionId === id) return
    if (this.keepsRecords(session.account)) void this.records().then((r) => r.note(id, chat.id), () => undefined)
    // A new conversation id is a conversation that starts here, so its running cost starts at 0. A
    // fork carries the cost its copied transcript saved, which is not known, so it starts unknown.
    const forked = !!chat.sessions[session.account.id]?.fork
    // The same goes for a running token total (Codex): a conversation that starts here starts at nothing.
    chat.sessions[session.account.id] = { providerSessionId: id, brief: this.briefs.get(session.key), ...(services ? { services } : {}), costBase: forked ? undefined : 0, usageBase: forked ? undefined : { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 } }
    this.saveChats()
  }

  /**
   * A teammate given a new task on another model starts a fresh conversation with a short handover,
   * instead of carrying its whole history over: the provider's cache belongs to one model, so the
   * new model would read all of it again at full price. Briefs are written to stand alone, so the
   * history is not what the task needs. The lead keeps its conversation with the person, and a task
   * that carries on (stepped down a model, or the same task again) keeps its own.
   * Returns the handover (possibly empty) when a fresh conversation starts, else undefined.
   */
  freshStart(session: AgentSession, next: Pending): string | undefined {
    const key = session.key
    const last = this.convTask.get(key)
    if (next.taskId) this.convTask.set(key, next.taskId)
    if (next.kind !== 'task' || !next.taskId || next.stepped || last === next.taskId) return undefined
    if (this.lead(session.chat)?.id === session.account.id || session.account.spawned?.copy) return undefined
    if (!session.chat.sessions[session.account.id]?.providerSessionId) return undefined
    const was = this.convModel.get(key)
    const target = next.run?.model
    const moved = !!was && !!target && was !== target
    // On the same model only when the old conversation would be written again whole and has nothing to do with the task (src/main/saver).
    const task = this.findTask(session.chat.id, next.taskId)
    const cold = !moved && !!task && !task.retried && session.account.provider === 'claude' && betterFresh({ items: session.items, tokens: session.state.context?.used, next: task, earlier: this.tasksOf(session.chat.id).filter((t) => t.to === session.account.id && t.id !== task.id) })
    if (!moved && !cold) return undefined
    const kept = this.saver.before(this.recordOf(session))
    delete session.chat.sessions[session.account.id]
    this.contextSent.delete(key)
    this.methodsTold.delete(session)
    this.saveChats()
    return this.handover(session.chat, session.account, next.taskId, moved ? 'on another model' : 'because the earlier one was about something else', kept)
  }

  /** Whether Claude Code's own notes for a chat's folder are all in the team's memory (src/main/saver/claude-notes.ts). */
  private claudeNotes(chat: Chat): boolean {
    if (this.host.demo || !this.settings.memoryEnabled || this.rooms?.shared(chat.id) || process.env.ENSEMBLE_NO_SAVER) return false
    return this.saver.hasOwnNotes(chat.cwd, [...new Set(this.accounts.accounts.filter((a) => a.provider === 'claude').map((a) => a.configDir || path.join(os.homedir(), '.claude')))], this.memory)
  }

  /** What the team already learned about a chat's project and bears on a piece of work, held against the files as they are now. For briefs; '' where nothing is known. */
  knownFor(chat: Chat, text: string): string {
    if (!this.settings.memoryEnabled || this.rooms?.shared(chat.id)) return ''
    return this.saver.known.forWork(chat.cwd, text, this.memory.live())
  }

  /** The same, for a brief that is handed out while the engine leads. Never a reason for work not to begin. */
  private knownWith(chat: Chat, task: Task): string {
    if (!this.engine.on) return ''
    try {
      const known = this.knownFor(chat, `${task.title}\n${task.brief.slice(0, 2000)}`)
      return known && `\n\n${known}`
    } catch (e) {
      console.error('[known]', (e as Error).message)
      return ''
    }
  }

  /** What the app knows of an agent's work in a chat, for the notes that outlast its conversation (src/main/saver/notes.ts). */
  private recordOf(session: AgentSession): NotesInput {
    const chat = session.chat
    const lead = this.lead(chat)
    const task = this.tasksOf(chat.id).find((t) => t.to === session.account.id && t.status === 'running')
    const person = this.sessionsOf(chat.id)
      .filter((s) => s === session || s.account.id === lead?.id)
      .flatMap((s) => s.items)
      .flatMap((it) => (it.kind === 'user' && !it.withdrawn && !it.copyOf && !it.queued && it.text.trim() ? [it] : []))
      .sort((a, b) => a.ts - b.ts)
      .map((it) => it.text)
    return { items: session.items, person, task: task && { id: task.id, title: task.title, brief: task.brief }, goal: chat.goal && chat.goal.status !== 'met' && chat.goal.status !== 'stopped' ? { text: chat.goal.text, doneWhen: chat.goal.doneWhen } : undefined }
  }

  /** A conversation was summarised to make room: written down, so that it can be counted, and the chat's note in Cortex is brought up to date. */
  onSummarised(session: AgentSession, ev: Extract<RuntimeEvent, { type: 'summarised' }>): void {
    const chat = session.chat
    this.ledger.add({ ts: Date.now(), kind: 'summary', chatId: chat.id, accountId: session.account.id, model: session.state.model || undefined, taskId: this.tasksOf(chat.id).find((t) => t.to === session.account.id && t.status === 'running')?.id, trigger: ev.trigger, pre: ev.pre, ...(typeof ev.post === 'number' ? { post: ev.post } : {}) })
    const kept = chat.sessions[session.account.id]
    if (kept) {
      kept.summarised = Date.now()
      this.saveChats()
    }
    if (this.lead(chat)?.id === session.account.id) this.noteSoon(chat)
  }

  /** The limits every task is held to: the person's settings over the defaults (src/shared/runaway.ts). */
  taskLimits(): TaskLimits {
    return limitsOf(this.settings.taskLimits)
  }

  /** Whether the task a turn belongs to has gone past its limits on steps, time or cost. */
  overLimit(session: AgentSession, pending: Pending, inner = false): string | null {
    const task = pending.taskId ? this.findTask(session.chat.id, pending.taskId) : undefined
    if (!task || (task.status !== 'running' && task.status !== 'queued')) return null
    this.countWork(task, session)
    const used = this.usedOf(task, session)
    const told = task.nearLimit?.to === session.account.id ? task.nearLimit : undefined
    // Already over when this turn began (what a turn cost is only known once it ends): it was told to report, and may.
    // A helper's own steps are not the task's: they are counted here, so one long helper cannot go on without end.
    const wait = (): boolean => (pending.pastSteps = (pending.pastSteps || 0) + 1) <= WRAP_UP_STEPS
    if (told?.past && used.steps - told.steps < WRAP_UP_STEPS && (!inner || wait())) return null
    const over = overLimits(used, this.taskLimits())
    if (!over || told) return over
    // Never told: a task that waited for the person can be past its limit the moment work goes on. It is told now, and has the same steps to report.
    if (session.nudge(pastLimitNote(over))) {
      this.toldNear(session, task, over, true)
      pending.pastSteps = 0
      return null
    }
    // A step still running would be cut short by the words: they go in after that one, unless it goes on and on.
    return session.takesNotes && session.stepRunning && wait() ? null : over
  }

  /** Adds what the agent worked since the last time to its task, and saves it now and then: a crash loses minutes, not hours. */
  private countWork(task: Task, session: AgentSession): void {
    const before = task.workedMs || 0
    task.workedMs = before + session.takeWorked()
    if (Math.floor(task.workedMs / WORK_SAVE_MS) > Math.floor(before / WORK_SAVE_MS)) this.saveWork(task)
  }

  /** The clock alone is no news and no reason to pause anything: a disk that cannot take it now takes it with the next save. */
  private saveWork(task: Task): void {
    if (!this.chats.has(task.chatId) || !this.tasks.get(task.chatId)?.includes(task)) return
    const file = path.join(this.dataDir, 'chats', task.chatId, 'tasks.json')
    this.handoffStore.ordinaryEdit(file)
    this.taskWrites.put(file, () => this.tasksOf(task.chatId))
  }

  private usedOf(task: Task, session: AgentSession): { steps: number; workedMs?: number; usd: number; paid: string } {
    return { steps: (task.steps || 0) + (session.state.steps || 0), workedMs: task.workedMs, usd: task.usage?.usd || 0, paid: paidWords(task.usage) }
  }

  /**
   * Close to a limit: the agent is told once to save its work and report, in the turn under way. Where that
   * turn takes no words from the app (Gemini), it reads them with the next team tool's answer (lateNote) or
   * at the start of its next turn, whichever comes first.
   */
  nearLimit(session: AgentSession, pending: Pending): void {
    this.clockwork.step(session)
    const task = pending.taskId ? this.findTask(session.chat.id, pending.taskId) : undefined
    if (!task || task.status !== 'running' || task.nearLimit?.to === session.account.id) return
    this.countWork(task, session)
    const near = nearLimits(this.usedOf(task, session), this.taskLimits())
    if (near && session.nudge(wrapUpNote(near))) this.toldNear(session, task, near)
  }

  private toldNear(session: AgentSession, task: Task, what: string, past = false): void {
    task.nearLimit = { to: session.account.id, at: Date.now(), what, steps: this.usedOf(task, session).steps, ...(past ? { past } : {}) }
    this.commitTask(task)
    session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: past ? `Past its limit: ${what}. ${session.account.name} was told to report with what it has.` : `Close to its limit: ${what}. ${session.account.name} was told to save its work and report.` })
  }

  /** One for each agent's turn under way. */
  private readonly watching = new Map<string, { pending: Pending; watch: CircleWatch; told: number }>()

  /**
   * An agent finished a step: is it going in circles? It is told once for each pattern, between two of its steps.
   * If it goes on, whoever handed it the task hears of it, and a lead is asked to get a second look from a teammate
   * that runs a different model. Returns how many more repeats it gets before the app stops the turn (LoopWatch).
   */
  circles(session: AgentSession, pending: Pending, step: Item): number {
    if (this.settings.noticeCircles === false) return 0
    let w = this.watching.get(session.key)
    if (w?.pending !== pending) this.watching.set(session.key, (w = { pending, watch: new CircleWatch(), told: 0 }))
    w.watch.read(session.items)
    w.watch.feed(step)
    if (w.watch.tookUp()) session.countAfresh()
    const c = w.watch.now()
    if (!c) return w.told ? TOLD_SPARE : 0
    const { note, other } = this.circleWords(session, pending.taskId, c)
    // A step still runs beside this one: the words would cut it short, so they go in after the next.
    if (!session.nudge(note)) return session.takesNotes ? 2 : w.told ? TOLD_SPARE : 0
    this.toldCircle(session, pending.taskId, w, c, other)
    return TOLD_SPARE
  }

  /** What a circle calls for: a step back first, then someone else. */
  private circleWords(session: AgentSession, taskId: string | undefined, c: Circle): { note: string; other?: Account } {
    if (!c.still || this.askerOf(session, taskId)) return { note: circleNote(c) }
    const other = this.secondPair(session)
    return { note: secondLookNote(c, other && { name: other.name, model: this.modelLabel(other) || PROVIDER_NAMES[other.provider] }), other }
  }

  /** Who handed out the task a turn works on, when that is an agent. */
  private askerOf(session: AgentSession, taskId?: string): { task: Task; asker: Account } | null {
    const task = taskId ? this.findTask(session.chat.id, taskId) : undefined
    const asker = task && task.from !== session.account.id ? this.accounts.get(task.from) : undefined
    return task && asker ? { task, asker } : null
  }

  /** A teammate that can look at it with other eyes: one of another maker first, one on another model otherwise. */
  private secondPair(session: AgentSession): Account | undefined {
    const free = this.teamOf(session.chat).filter((a) => a.id !== session.account.id && a.provider !== 'operator' && this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id))
    const mine = this.modelLabel(session.account)
    const idle = (list: Account[]): Account | undefined => list.find((a) => !this.sessions.get(`${session.chat.id}:${a.id}`)?.busy) || list[0]
    return idle(free.filter((a) => a.provider !== session.account.provider)) || idle(free.filter((a) => mine && this.modelLabel(a) && this.modelLabel(a) !== mine))
  }

  private toldCircle(session: AgentSession, taskId: string | undefined, w: { watch: CircleWatch; told: number }, c: Circle, other?: Account): void {
    const from = c.still ? this.askerOf(session, taskId) : null
    // The words of a second look (circleWords) promise nothing.
    w.watch.marked(c, !c.still || !!from)
    w.told++
    if (this.lead(session.chat)?.id === session.account.id) this.leadStarts.up(session.chat, 'it was going in circles', true)
    session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: circleLine(c, session.account.name, { asker: from?.asker.name, other: other?.name }) })
    if (!from) return
    const asker = this.session(session.chat, from.asker)
    const text = `<team-message from="Ensemble">\n${untagged(askerNote(c, session.account.name, from.task.title))}\n</team-message>`
    // At work: read at its next step. Otherwise with whatever reaches it next, or in a minute: it may know the cause.
    if (asker.busy) asker.enqueue({ kind: 'team', text, origin: { kind: 'peer', name: 'Ensemble' }, itemIds: [], joins: { note: true } })
    else this.hold(session.chat, from.asker, { text, itemIds: [] }, NOTE_MS)
  }

  /** The words about a circle with a team tool's answer, for a turn that cannot be given them directly (Gemini). */
  private lateCircle(session: AgentSession): string {
    const w = session.busy && !session.takesNotes ? this.watching.get(session.key) : undefined
    const c = w?.watch.now()
    if (!w || !c) return ''
    const { note, other } = this.circleWords(session, w.pending.taskId, c)
    this.toldCircle(session, w.pending.taskId, w, c, other)
    return `\n\n${note}`
  }

  /** The same words with a team tool's answer, for a turn that cannot be given them directly. */
  private lateNote(session: AgentSession): string {
    if (!session.busy || session.takesNotes) return ''
    const task = session.currentTaskId ? this.findTask(session.chat.id, session.currentTaskId) : undefined
    if (!task || task.status !== 'running' || task.nearLimit?.to === session.account.id) return ''
    this.countWork(task, session)
    const near = nearLimits(this.usedOf(task, session), this.taskLimits())
    if (!near) return ''
    this.toldNear(session, task, near)
    return `\n\n${wrapUpNote(near)}`
  }

  /** A turn on a task that is close to its limit, or past it, starts with being told so. */
  private limitAtStart(session: AgentSession, pending: Pending, task: Task): void {
    const used = { ...this.usedOf(task, session), steps: task.steps || 0 }
    const over = overLimits(used, this.taskLimits())
    const told = task.nearLimit?.to === session.account.id ? task.nearLimit : undefined
    if (over ? told?.past : told) return
    const near = over || nearLimits(used, this.taskLimits())
    if (!near) return
    pending.text = `${over ? pastLimitNote(over) : wrapUpNote(near)}\n\n${pending.text}`
    this.toldNear(session, task, near, !!over)
  }

  /** What the app saw of a task it stopped: said, changed, checked, handed out, and how to go on. No model is asked. */
  private stoppedFacts(session: AgentSession, task: Task, h: { why: string; limit: boolean }): string {
    const from = task.startedAt || task.createdAt
    const tree = task.worktree?.state === 'active' ? task.worktree : undefined
    return stoppedReport({
      name: session.account.name, agent: session.account.id, taskId: task.id, why: h.why, limit: h.limit,
      items: session.items.filter((i) => i.ts >= from), cwd: session.chat.cwd,
      copy: tree && { path: tree.path, branch: tree.branch },
      out: this.tasksOf(task.chatId).filter((t) => t.from === task.to && t.createdAt >= from).map((t) => ({ id: t.id, to: this.accounts.get(t.to)?.name || 'an agent', title: t.title, status: t.status === 'done' ? 'finished' : t.status === 'running' ? 'still under way' : t.status })),
    })
  }

  /** The app is stopping a turn that stopped getting anywhere: the task it belongs to ends as failed, with why. */
  onHalt(session: AgentSession, pending: Pending, why: string, limit = false): void {
    if (pending.taskId) this.haltedTasks.set(`${session.chat.id}:${pending.taskId}`, { why, limit })
  }

  /** What a fresh conversation is told about the agent's earlier work in this chat: its last few tasks and how they ended. */
  private handover(chat: Chat, account: Account, now: string, why: string, kept: string): string {
    const done = this.tasksOf(chat.id)
      .filter((t) => t.to === account.id && t.id !== now && (t.status === 'done' || t.status === 'failed'))
      .slice(-5)
    if (!done.length && !kept) return ''
    const lines = done.map((t) => `- ${t.id} "${truncate(t.title, 80)}" (${t.status}): ${truncate((t.result || '').replace(/\s+/g, ' '), 240) || 'no report'}`)
    return `<handover>\nThis task starts a fresh conversation ${why}, so your earlier conversation in this chat is not carried over.${lines.length ? ` Your earlier tasks here:\n${lines.join('\n')}` : ''}${kept ? `\n\nFrom the app's own record of it:\n${untagged(kept)}\n` : ''}\nThe files are as you left them. Read them, or ask the teammate concerned, if you need more.\n</handover>`
  }

  /** Every turn that reported usage in the last `days` days, for the usage page. */
  usageLedger(days = 90): LedgerRow[] {
    return this.ledger.read(days)
  }

  /** This turn's usage with its cost: the difference between the provider's running total and the last one kept (src/shared/usage.ts). */
  meter(session: AgentSession, ev: TurnEnd): TurnUsage | undefined {
    const own = this.metered(session, ev)
    if (!own) return own
    // How it was paid is written down now: the sign-in and its allowance may be different tomorrow.
    const paid = paidBy(own, this.accounts.statuses.get(this.accounts.baseId(session.account.id))?.pays, this.accounts.usage.get(this.accounts.baseId(session.account.id)), session.state.model, Date.now(), session.account.provider)
    return paid ? { ...own, paid } : own
  }

  private metered(session: AgentSession, ev: TurnEnd): TurnUsage | undefined {
    const entry = session.chat.sessions[session.account.id]
    // The running total started over (a conversation taken up again by a new program): what this turn cost is worked out from its tokens.
    const over = typeof ev.costTotal === 'number' && entry?.costBase !== undefined && ev.costTotal < entry.costBase
    const usd = costDelta(ev.costTotal, entry?.costBase) ?? ((over && ev.usage && !ev.usageRunning && costOf(ev.usage, session.state.model)) || undefined)
    if (entry && typeof ev.costTotal === 'number') entry.costBase = nextBase(ev.costTotal, entry.costBase)
    // A provider that reports the conversation's running total (Codex): the turn's own usage is what was added since the
    // total kept from the turn before. With no total kept (a conversation from before this was recorded) it cannot be told.
    if (ev.usage && ev.usageRunning) {
      const own = usageDelta(ev.usage, entry?.usageBase)
      if (entry) entry.usageBase = { ...ev.usage }
      if (own) ev.tokens = own.output || undefined
      return own ? { ...own, usd } : undefined
    }
    if (ev.usage) return { ...ev.usage, usd }

    return usd !== undefined ? { input: 0, cacheWrite: 0, cacheRead: 0, output: ev.tokens || 0, usd } : undefined
  }

  onUsage(accountId: string, usage: Extract<RuntimeEvent, { type: 'usage' }>['usage']): void {
    this.accounts.setUsage(accountId, usage)
  }

  // ----- choosing models from what an account can afford -----

  /** The account's model for a tier, or the nearest one below it that the account has. */
  private modelAt(a: Account, tier: Tier): ModelOption | undefined {
    return modelForTier(this.choices(a), tier)
  }

  /** Which provider a model named in a task belongs to ("luna", "gpt-6-astra", "haiku"); undefined when it does not say. */
  private providerOfModel(model: string | undefined | null): Account['provider'] | undefined {
    const m = (model || '').trim()
    if (m && (/gemini/i.test(m) || this.accounts.accounts.some(a => a.provider === 'gemini' && this.choices(a).some(x => x.value === m)))) return 'gemini'
    if (/^grok/i.test(m) || (m && this.accounts.accounts.some((a) => a.provider === 'grok' && this.choices(a).some((x) => x.value === m)))) return 'grok'
    if (/^gpt|^o\d|codex|luna|astra|(^|[^a-z])sol([^a-z]|$)/i.test(m)) return 'chatgpt'
    if (/fable|mythos|opus|sonnet|haiku|claude/i.test(m)) return 'claude'
    return undefined
  }

  private isTop(model: string | undefined | null): boolean {
    return isTopModel(model)
  }

  /** True while an account's strongest model is known to be unavailable: its own allowance is used up. */
  private topOut(a: Account): boolean {
    const until = this.capped.get(this.accounts.baseId(a.id))
    if (until && until > Date.now()) return true
    if (until) this.capped.delete(this.accounts.baseId(a.id))
    return budgetOf(this.accounts.usage.get(a.id)).top?.pace === 'out'
  }

  /**
   * The model and effort an agent should run when nobody chose them: the strongest model
   * while its account has allowance to spare before it refills, a step down when it is
   * running short. null leaves the account on whatever it is set to.
   */
  /**
   * The cheapest tier an agent this far down the team should run by default, or null for no
   * limit. The lead plans and checks, so it is never held back; those it hands work to run a
   * step below the strongest model, and their sub-agents a step further. What the team has
   * learned moves the step up for a tier that keeps falling short, and down for one that is
   * always more than enough.
   */
  private capFor(depth: number): Tier | null {
    const e = this.settings.economy
    if (e === 'quality' || depth <= 0) return null
    return TIER_ORDER[Math.min(TIER_ORDER.length - 1, depth + (e === 'saver' ? 1 : 0))]
  }

  private smartRun(chat: Chat, a: Account, task?: Task): { model: string; effort?: string; why: string } | null {
    const down = chat.wish && a.provider === 'claude' && this.wishOf(chat)?.below && this.modelAt(a, 'strong')
    if (down) return { model: down.value, why: 'What is left of the strongest model is kept for you' }
    if (attendedOnly(a.provider)) return null // Gemini and Grok choose their own default; nothing is known here of what each of their models costs.
    if (!this.settings.smartModels || a.effort === 'persistent') return null
    const depth = this.depthOf(chat, a)
    if (a.model) return this.belowPin(chat, a, depth, task)
    const budget = budgetOf(this.accounts.usage.get(a.id))
    // Claude plans meter their strongest model on its own, so there the allowance says which model
    // an account can afford. A ChatGPT plan has no such meter: going by the week alone would put a
    // lead on the costliest model whenever the week looked ahead, and override the model the
    // account's own settings name. So a ChatGPT account runs what it is set to, and only the
    // step down the team (below) and Ultra change that.
    let advice = a.provider === 'claude' ? adviseModel(budget, depth === 0 ? 'lead' : 'worker') : null
    if (a.provider === 'claude' && this.topOut(a) && (!advice || advice.tier === 'top')) advice = { tier: 'strong', why: `${budget.top?.label || 'The strongest model'} has reached its limit on this account, so the next model down is used` }
    let tier = advice?.tier
    let why = advice?.why
    let effort = advice?.effort
    // A chat that began with something plain (src/main/lead-start.ts). An account short of allowance may be lower still.
    if (depth === 0 && chat.leadOn?.on === 'mid' && a.provider === 'claude' && !this.ultraOf(chat) && this.settings.economy !== 'quality' && (!tier || TIER_ORDER.indexOf(tier) < TIER_ORDER.indexOf('mid'))) {
      tier = 'mid'
      effort = undefined
      why = `Enough for this: ${chat.leadOn.why}. The chat goes on with the stronger model as soon as it is not`
    }
    // In Ultra nobody is stepped down to save allowance: an agent whose model was not named runs the best its account can afford.
    const usualCap = this.ultraOf(chat) ? null : this.capFor(depth)
    // Depth alone is insufficient evidence for a lightweight model on a
    // consequential task. The user's Saver choice and actual limits still win.
    const protect = usualCap === 'light' && task && this.settings.economy === 'auto'
      ? stakesOf(task.title, task.brief, task.kind) : null
    const cap = protect ? 'mid' : usualCap
    if (cap) {
      const rank = (t: Tier): number => TIER_ORDER.indexOf(t)
      const below = this.settings.economy === 'saver' ? 'run the mid-sized model' : 'run a step below the strongest model'
      const step =
        depth >= 2 ? 'Sub-agents run a cheaper model for the narrower parts they are given, to save allowance' : a.spawned ? `Agents started for a part of the work ${below}, to save allowance` : `Teammates the lead hands work to ${below}, to save allowance`
      // Never stronger than the step allows. With nothing else to go on, a step that is cheaper
      // than the usual default is taken too: an account left alone may run something costlier.
      if ((tier && rank(tier) < rank(cap)) || (!tier && rank(cap) >= rank('mid'))) {
        tier = cap
        effort = undefined
        why = protect ? `This task ${stakesPlain(protect)}, so its place in the team alone cannot lower it to a lightweight model` : step
      }
      // Learning moves the step under Save most too: there it is the cheaper start that evidence corrects.
      if (task && this.settings.economy !== 'quality') {
        const base = tierOfModel(this.modelAt(a, tier || cap)?.value)
        const available = TIER_ORDER.filter(t => t !== 'top' && rank(t) >= rank(advice?.tier || 'top') && tierOfModel(this.modelAt(a, t)?.value) === t)
        if (base && available.includes(base)) {
          const choice = this.learning.decide(base, task, available)
          if (choice.tier !== base) {
            tier = choice.tier
            effort = undefined
            why = choice.why
          } else if (choice.stakes && !protect && !advice) {
            why = `This task ${stakesPlain(choice.stakes)}. Automatic routing kept the usual model for this tier`
          }
        }
      }
    }
    if (!tier) return null
    const m = this.modelAt(a, tier)
    if (!m) return null
    const eff = effort && !a.effort && m.efforts?.includes(effort) ? effort : undefined
    return { model: m.value, effort: eff, why: `${m.label}${eff ? `, ${eff} effort` : ''}. ${why}.` }
  }

  /**
   * Work handed to an account whose model was picked by hand. The pick is the most it uses: the lead
   * always runs it, and so does everything in Ultra or with Best quality. Below the lead the usual
   * step for that place in the team is the start (a step below the strongest, as "Ensemble decides"
   * sets it, even under Save most, because a hand-picked model says quality matters on that account),
   * and what the team has learned moves it within the models at or below the pick. Null: run the pick.
   */
  private belowPin(chat: Chat, a: Account, depth: number, task?: Task): { model: string; effort?: string; why: string } | null {
    const pin = tierOfModel(a.model)
    if (!pin || !task || depth <= 0 || this.ultraOf(chat) || this.settings.economy === 'quality') return null
    const rank = (t: Tier): number => TIER_ORDER.indexOf(t)
    const usual = TIER_ORDER[Math.min(TIER_ORDER.length - 1, depth)]
    let tier: Tier = rank(usual) > rank(pin) ? usual : pin
    const pinned = this.choices(a).find((m) => m.value === a.model)?.label || a.model
    let why = tier === pin ? '' : `${pinned} is picked for this account; work handed to it runs a step below unless the team has learned it needs more`
    const base = tierOfModel(this.modelAt(a, tier)?.value)
    const available = TIER_ORDER.filter((t) => t !== 'top' && rank(t) >= rank(pin) && tierOfModel(this.modelAt(a, t)?.value) === t)
    if (base && available.includes(base)) {
      const choice = this.learning.decide(base, task, available)
      if (choice.tier !== base) {
        tier = choice.tier
        why = choice.why
      }
    }
    if (tier === pin) return null
    const m = this.modelAt(a, tier)
    if (!m || rank(tierOfModel(m.value) || pin) < rank(pin)) return null
    return { model: m.value, why: `${m.label}. ${why}.` }
  }

  /** The account's next model up from the one given, or undefined when it is already at the top it can use. */
  private stronger(a: Account, model: string | undefined | null): ModelOption | undefined {
    const tier = tierOfModel(model)
    if (!tier) return undefined
    for (let i = TIER_ORDER.indexOf(tier) - 1; i >= 0; i--) {
      if (TIER_ORDER[i] === 'top' && this.topOut(a)) continue
      const m = this.choices(a).find((x) => tierOfModel(`${x.value} ${x.label}`) === TIER_ORDER[i] && !/^claude-/.test(x.value))
      if (m) return m
    }
    return undefined
  }

  /**
   * Nobody has allowance left for a task: rather than failing it, it waits and starts by itself
   * when the first account refills, as long as that is within a few hours. False when it cannot wait.
   */
  private park(task: Task, from: Account): boolean {
    const chat = this.chats.get(task.chatId)
    if (!chat) return false
    // Work with a job waits for whichever suitable account refills first, however long that takes.
    const job = this.engine.jobOf(chat.id)
    const times = this.accounts.accounts
      .filter((a) => a.enabled && (a.provider === from.provider || (!!job && this.settings.handover)) && this.engine.mayUse(chat, a) && this.accounts.statuses.get(a.id)?.state === 'ready')
      .map((a) => this.accounts.limitedUntil(a.id))
      .filter((t): t is number => !!t)
    const until = times.length ? Math.min(...times) : this.accounts.limitedUntil(from.id)
    if (!until || (!job && until - Date.now() > 8 * 3600e3)) return false
    this.putOff(task, until, 'the usage allowance ran out while this was under way, and it has refilled now. Some of it may already be done: check what exists before redoing anything.', pace.wait(60_000))
    const assigner = this.accounts.get(task.from)
    if (assigner) {
      this.session(chat, assigner).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `Nobody has allowance left right now, so "${task.title}" waits and starts by itself at ${clock(until)}.` })
    }
    return true
  }

  /** A task waits until `at` and then starts by itself: for an account that refills, or a provider that answers again. */
  private putOff(task: Task, at: number, note: string, more = 0): void {
    task.parkedUntil = at
    task.holding = undefined
    this.setTask(task, 'queued')
    const key = `${task.chatId}:${task.id}`
    clearTimeout(this.parked.get(key)?.timer)
    const run = (): void => {
      this.parked.delete(key)
      const t = this.findTask(task.chatId, task.id)
      const chat = this.chats.get(task.chatId)
      if (!t || t.status !== 'queued' || !t.parkedUntil || !chat || this.closing) return
      t.parkedUntil = undefined
      // Whoever refilled first takes it, the same model where they have it.
      const base = this.accounts.get(this.accounts.baseId(t.to))
      if (base && this.accounts.limitedUntil(base.id)) {
        const next = this.pick(chat, { exclude: [t.from], provider: base.provider }) || (this.engine.jobOf(chat.id) && this.settings.handover ? this.pick(chat, { exclude: [t.from] }) : null)
        if (next && !this.accounts.get(t.to)?.spawned) {
          t.to = next.id
          if (next.provider !== base.provider) t.model = t.modelLabel = t.effort = t.modelWhy = undefined
        }
      }
      this.begin(t, note)
    }
    this.parked.set(key, { at: at + more, run, timer: setTimeout(run, Math.min(2 ** 31 - 1, Math.max(1, at - Date.now() + more))) })
  }

  /** Whoever handed a task out says whether the model that did it was right for it. */
  private rateWork(chat: Chat, me: Account, args: { id?: string; verdict?: string }): string {
    const t = this.findTask(chat.id, String(args.id || '').trim().toLowerCase())
    if (!t) return `There is no task ${args.id} in this chat.`
    const reviewsTask = t.from !== me.id && t.to !== me.id && this.tasksOf(chat.id).some(r =>
      r.to === me.id && r.status === 'running' && r.after?.includes(t.id) && (r.kind || kindOf(r.title, r.brief)) === 'review')
    if (t.from !== me.id && this.lead(chat)?.id !== me.id && !reviewsTask) return `Task ${t.id} was handed out by someone else, so it is theirs to rate.`
    if (t.status !== 'done' && t.status !== 'failed') return `Task ${t.id} has not finished yet. Rate it once its report is in.`
    const verdict = (['enough', 'too_weak', 'more_than_needed'] as const).find((v) => v === args.verdict)
    if (!verdict) return 'The verdict is one of: enough, too_weak, more_than_needed.'
    if (!t.ranOn) return `It is not known which model did ${t.id}, so there is nothing to learn from it.`
    const independent = t.from !== me.id && t.to !== me.id
    if (t.rated && (!independent || this.learning.reviewed(t.ranOn, t))) return `Task ${t.id} was already rated.`
    const family = this.learning.vote(t.ranOn, verdict as Verdict, t.kind, t, independent)
    if (!family) return `${t.ranOn} is not a model the team keeps a record of, so nothing was learned from this rating.`
    t.rated = verdict
    this.commitTask(t)
    const what = verdict === 'enough' ? 'was right for' : verdict === 'too_weak' ? 'fell short on' : 'was more than needed for'
    const to = this.accounts.get(t.to)
    const up = verdict === 'too_weak' && to ? this.stronger(to, t.ranOn) : undefined
    const next = up ? ` To have it redone, hand it out again with model "${up.value}" (${up.label}).` : ''
    return `Noted: ${family} ${what} "${t.title}" (${kindLabel(t.kind)}). The team uses this when it picks models from now on.${next}`
  }

  /**
   * A reply ended because a limit was hit. When the account as a whole still has allowance,
   * it was the strongest model's own limit: stay off that model for now and say so.
   * Returns the model to carry on with, or null when there is nothing to step down to.
   */
  private stepDown(session: AgentSession, pending: Pending): string | null {
    const a = session.account
    if (a.provider !== 'claude' || pending.stepped) return null
    const ran = pending.run?.model || session.state.model
    if (!this.isTop(ran)) return null
    const b = budgetOf(this.accounts.usage.get(a.id))
    if (b.weekly?.pace === 'out' || b.session?.pace === 'out') return null
    const next = this.modelAt(a, 'strong')
    if (!next || this.isTop(next.value)) return null
    this.capped.set(this.accounts.baseId(a.id), b.top?.resetsAt && b.top.resetsAt > Date.now() ? b.top.resetsAt : Date.now() + 3 * 3600e3)
    return next.value
  }

  /** The models an account can actually choose between: no "default" entry, no retired generations. */
  private choices(a: Account): ModelOption[] {
    const all = (this.accounts.statuses.get(a.id)?.models || []).filter((m) => m.value && m.value !== 'default')
    const current = all.filter((m) => !/^(older|previous)\b/i.test(m.description || ''))
    return current.length ? current : all
  }

  /** The model an account will run, in plain words, when we know it. */
  private modelLabel(a: Account): string | undefined {
    const models = this.accounts.statuses.get(a.id)?.models
    if (!a.model) return undefined
    return models?.find((m) => m.value === a.model)?.label || a.model
  }

  /** "Sonnet 5.5, high effort": what a teammate runs when a task does not say otherwise. */
  private settingLabel(a: Account): string | undefined {
    const all = this.accounts.statuses.get(a.id)?.models || []
    // With nothing chosen, the account runs whatever its provider calls the default.
    const usual = all.find((m) => m.isDefault)?.label || all.find((m) => m.value === 'default')?.description
    const model = this.modelLabel(a) || usual
    const parts = [model, a.effort ? `${a.effort} effort` : ''].filter(Boolean)
    return parts.length ? untagged(parts.join(', ').replace(/\s+/g, ' ')) : undefined
  }

  /** The model menu of one provider, as the provider itself describes it: the newest of each kind, and earlier versions by name. */
  private menu(provider: Account['provider']): string {
    const a = this.accounts.accounts.find((x) => x.enabled && x.provider === provider && this.choices(x).length > 0)
    if (!a) return ''
    const { now: list, earlier } = byAge(this.choices(a))
    const efforts = (list.find((m) => m.efforts?.length)?.efforts || []).filter((e) => e !== 'ultra' && e !== 'persistent')
    const persistent = list.filter(supportsPersistent).map(m => m.value)
    // The provider's own words, on one line and unable to end the block they stand in.
    const plain = (s: string): string => untagged(s.replace(/\s+/g, ' ').trim())
    const lines = list.map((m) => `  - ${plain(m.value)}${m.label.toLowerCase() !== m.value.toLowerCase() ? ` (${plain(m.label)})` : ''}${m.description ? `: ${plain(m.description).replace(/\.$/, '')}` : ''}`)
    return `${lines.join('\n')}${earlier.length ? `\n  Earlier versions, only when the user asks for one: ${earlier.map((m) => plain(m.value)).join(', ')}.` : ''}${efforts.length ? `\n  Effort levels: ${efforts.join(', ')}.` : ''}${persistent.length ? `\n  Persistent is opt-in only on ${persistent.join(', ')}. Use it only when the user asks.` : ''}`
  }

  /** Turns what the lead asked for ("opus", "Sonnet 5.5", "high") into a setting the teammate really has. */
  private runFor(a: Account, model?: string, effort?: string): { run: RunSpec; label?: string } | string {
    const run: RunSpec = {}
    const list = this.choices(a)
    let chosen: ModelOption | undefined
    const m = (model || '').trim()
    if (m && !/^(default|usual|same)$/i.test(m) && !(attendedOnly(a.provider) && m.toLowerCase() === a.provider)) {
      const k = m.toLowerCase()
      const squash = (v: string): string => v.toLowerCase().replace(/[\s._-]+/g, '')
      const version = /^astra[ ._-]*(\d+)(?:\.(\d+))?$/i.exec(k)
      const explicit = version ? 'gpt-' + version[1] + (version[2] ? '.' + version[2] : '') + '-astra' : undefined
      chosen = explicit ? list.find(x => x.value === explicit) : (k === 'astra' ? newestAstra(list) : undefined) || list.find((x) => x.value.toLowerCase() === k || x.label.toLowerCase() === k) || list.find((x) => x.resolvedModel?.toLowerCase() === k) || list.find((x) => squash(x.label) === squash(k) || squash(x.value) === squash(k)) || list.find((x) => squash(x.value).includes(squash(k)) || squash(x.label).includes(squash(k)))
      if (!chosen && list.length) return `${a.name} cannot run "${m}". Their models are: ${list.map((x) => x.value).join(', ')}. Leave model out to use the one they are set to.`
      // The strongest model has an allowance of its own, and this account's is gone.
      if (chosen && this.isTop(`${chosen.value} ${chosen.label}`) && this.topOut(a)) {
        const others = this.accounts.accounts.filter((x) => x.enabled && x.provider === 'claude' && x.id !== a.id && this.accounts.isReady(x.id) && !this.accounts.limitedUntil(x.id) && !this.topOut(x)).map((x) => x.name)
        return `${a.name}'s account has no ${chosen.label} allowance left right now.${others.length ? ` These teammates still have it: ${others.join(', ')}.` : ''} Name another model, or leave model out and the app picks the strongest one ${a.name} can still run.`
      }
      run.model = chosen?.value || m
    }
    const e = (effort || '').trim().toLowerCase()
    if (e && !/^(default|usual|same)$/.test(e)) {
      const current = chosen || selectedModel(list, a.model) || (e === 'persistent' ? undefined : list.find((x) => x.efforts?.length))
      const allowed = current?.efforts || []
      if (e === 'ultra') return 'Choose max for maximum reasoning or use the team tools for delegation.'
      if (e === 'persistent') {
        if (!supportsPersistent(current) || !current) return 'Persistent is unavailable on this model. Choose a supporting model from the roster.'
        run.model = current.value
      }
      // A known level the model lacks ("max" on a model that stops at "xhigh") runs at the nearest one it has
      // below, rather than refusing the work; only a word that is no level at all is refused.
      const LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']
      const usable = allowed.filter((x) => x !== 'ultra')
      const near = LEVELS.includes(e) ? [...usable].filter((x) => LEVELS.includes(x) && LEVELS.indexOf(x) <= LEVELS.indexOf(e)).sort((x, y) => LEVELS.indexOf(y) - LEVELS.indexOf(x))[0] : undefined
      if (allowed.length && !allowed.includes(e) && !near) return `"${effort}" is not an effort level ${a.name} has. Use one of: ${usable.join(', ')}.`
      run.effort = allowed.length && !allowed.includes(e) ? near : e
    }
    const label = [chosen?.label || (run.model ? run.model : ''), run.effort ? `${run.effort} effort` : ''].filter(Boolean).join(', ')
    return { run, label: label || undefined }
  }

  /** The model and effort a task was given, for its owner's later turns on it; undefined when it named none. */
  private runOfTask(a: Account, task: Task): RunSpec | undefined {
    if (!task.model && !task.effort) return undefined
    const how = this.runFor(a, task.model, task.effort)
    return typeof how === 'string' ? undefined : { ...how.run, why: task.modelWhy }
  }

  /** The account at the top of an agent's line: itself for an account, else whoever started the agents above it. */
  private rootOf(a: Account): Account | undefined {
    let cur: Account | undefined = a
    for (let i = 0; cur?.spawned && i < 24; i++) cur = this.accounts.get(cur.spawned.by)
    return cur
  }

  /** Looks again at the allowance of the ChatGPT accounts when what is known is over a minute old. It asks the account, not a model, so it costs nothing. */
  /** Accounts whose allowance is being looked at right now (freshen). */
  private probing = new Set<string>()

  private freshen(): void {
    if (this.host.demo) return
    for (const a of this.accounts.accounts) {
      if (!a.enabled || a.provider !== 'chatgpt') continue
      const u = this.accounts.usage.get(a.id)
      if (this.probing.has(a.id) || (u && Date.now() - u.updatedAt <= 60_000)) continue
      // One look at a time per account: quick messages do not start a probe each.
      this.probing.add(a.id)
      void this.accounts
        .refreshUsage(a.id)
        .catch(() => undefined)
        .finally(() => this.probing.delete(a.id))
    }
  }

  /** How many agents started in this chat are still here on an account's sign-in. */
  private agentsOn(chat: Chat, accountId: string): number {
    return (chat.agents || []).filter((a) => !a.spawned?.gone && a.spawned?.base === accountId).length
  }

  /**
   * Agents on an account's sign-in that worked in other chats in the last half hour, whether busy now or
   * between turns: a team of agents in one chat must not look like an idle account to the next chat.
   */
  private activeElsewhere(chat: Chat, accountId: string, now = Date.now()): number {
    let n = 0
    for (const s of this.sessions.values()) {
      if (s.chat.id === chat.id || !s.account.spawned || s.account.spawned.gone || s.account.spawned.base !== accountId) continue
      // Only a conversation that has run counts: opening a chat makes sessions that have done nothing.
      if (!s.chat.sessions?.[s.account.id]?.providerSessionId) continue
      if (s.busy || now - s.idleSince < ACTIVE_ELSEWHERE_MS) n++
    }
    return n
  }

  /** How much is already running on an account's sign-in: its own work and that of agents started on it. */
  private loadOf(chat: Chat, accountId: string): number {
    let load = 0
    for (const s of this.sessions.values()) {
      if (!s.busy || this.accounts.baseId(s.account.id) !== accountId) continue
      load += s.chat.id === chat.id ? 2 + s.state.queued : 1
    }
    return load
  }

  /**
   * The best account to take work right now: signed in, with allowance left, free before
   * busy, and then whichever has the most allowance that would otherwise go unused (a lot
   * left, and a refill coming soon).
   */
  /** Ahead of a message that links a YouTube video: the agent can watch it (watch_video), or why it cannot. Empty otherwise. */
  private videoLinkNote(chat: Chat, text: string, review?: PreparedReview): string {
    const requested = review?.sources.flatMap(s => s.kind === 'youtube' && s.uri ? [s.uri] : [])
    return youtubeNote(text, { canWatch: this.hands.canWatch && !this.guard.unattended(chat), offline: !!chat.videoOffline || localSourcesOnly(text), requested }) || ''
  }

  /** Only an explicit selection in the message box may start a billable API request. */
  private mediaFor(session: AgentSession, req: SendRequest, blocked: boolean): { review?: PreparedReview; refused?: string } {
    const approval = req.geminiReview
    if (!approval) return {}
    const { chat, account } = session
    const base = this.accounts.baseId(account.id)
    const model = account.model
    const allowed = () => {
      const a = this.accounts.get(account.id)
      return !!a?.enabled && !a.spawned?.gone && a.model === model && base === this.accounts.baseId(a.id) &&
        this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id) &&
        !this.guard.unattended(chat) && !chat.videoOffline && !chat.recovery && !chat.watchId && !chat.shared
    }
    if (blocked || approval.accountId !== account.id || !allowed() || req.fromControl || req.goal || req.loop ||
        /^\s*[/@]/.test(req.text) || localVideoOnly(req.text)) {
      return { refused: 'No Gemini review. Use a new online message on the account you approved.' }
    }
    const access = this.connectors.mediaReviewAccess(approval.connectorId, base)
    if (!access) return { refused: 'Gemini media review is unavailable. Check the connection and account access in Settings › Connected apps.' }
    const controller = this.reviewAccess.get(chat) || new AbortController()
    this.reviewAccess.set(chat, controller)
    try {
      const links = approval.sources.some(key => !key.startsWith('file:'))
      if (links && !this.settings.browser) return { refused: 'Turn on the built-in browser to review links.' }
      const signal = links ? AbortSignal.any([controller.signal, this.onlineReviews.signal]) : controller.signal
      const review = prepareReview({ approval, files: req.attachments || [], text: req.text, access, signal,
        allowed: () => allowed() && !session.refusesWork && !session.offlineTurn && (!links || this.settings.browser) })
      return { review }
    } catch (err) {
      return { refused: reviewError(err) }
    }
  }

  /** Only a person's explicit direction changes this. A pasted link or tool output cannot reopen access. */
  private videoAccess(chat: Chat, text: string, from: { typed?: string; foreign?: [number, number][] }): Item | undefined {
    // Anything may close the network. Only the person's own words open it again.
    const closes = offlineDirection(text) === 'offline'
    const direction = closes ? 'offline' : offlineDirection(saidIn({ text, ...(from.foreign ? from : notTyped(text, from.typed)) }))
    if (direction === 'offline') {
      this.reviewAccess.get(chat)?.abort()
      this.reviewAccess.delete(chat)
    }
    if (!direction) return
    const offline = direction === 'offline'
    if (!!chat.videoOffline === offline) return
    chat.videoOffline = offline || undefined
    if (offline) {
      this.hands.cancelVideo(chat.id)
      // Every teammate's turn under way loses its approved media at once, not only at its next turn.
      for (const s of this.sessionsOf(chat.id)) s.markOffline()
    }
    for (const s of this.sessionsOf(chat.id)) s.recycle()
    this.saveChats()
    return { id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: offline
      ? 'Online video is off in this chat for everyone on the team, and approved sound and clips are no longer shared, including in work already under way. Say “you can go online” to allow it again.'
      : 'Online video is allowed again in this chat. Earlier sound and clip approvals are not brought back: attach them again to share them.' }
  }

  /** Existing players and queued watches must stop too when the user steers into offline work. */
  private offlineSteer(session: AgentSession): void {
    session.markOffline()
    this.hands.cancelVideo(session.chat.id, session)
  }

  /**
   * The teammate the lead should hand substantial work to so that the accounts drain evenly: one whose
   * allowance left (the tighter of its session and its week) is clearly more than the lead's own, or any
   * fine one when the lead is running low. Null when the lead has as much as anyone, or works alone.
   */
  spareFor(chat: Chat, lead: Account): { lead: string; leadLeft: number; mate: string; mateLeft: number; low?: boolean } | null {
    if (lead.spawned || !this.settings.smartModels || this.settings.idleAccounts) return null
    const leftOf = (a: Account): number => {
      const b = budgetOf(this.accounts.usage.get(this.accounts.baseId(a.id)))
      return Math.min(b.session?.left ?? 0.5, b.weekly?.left ?? 0.5)
    }
    const low = this.accounts.supply(lead.id).state !== 'ok'
    const mine = leftOf(lead)
    const mates = this.teamOf(chat)
      .filter((a) => a.id !== lead.id && !a.spawned && a.enabled && a.provider !== 'operator' && a.provider !== 'gemini')
      .filter((a) => this.accounts.isReady(a.id) && !this.accounts.limitedUntil(a.id) && this.accounts.supply(a.id).state === 'ok' && !this.staleUsage(a))
      .map((a) => ({ a, left: leftOf(a) }))
      .sort((x, y) => y.left - x.left)
    const best = mates[0]
    if (!best || (!low && best.left < mine + SPARE_MARGIN)) return null
    return { lead: lead.name, leadLeft: mine, mate: best.a.name, mateLeft: best.left, low: low || undefined }
  }

  /**
   * Allowance last read more than half an hour ago, when the account reports it at all: the reading
   * can no longer be trusted to say there is room (a failed probe leaves the last good one in place).
   */
  private staleUsage(a: Account, now = Date.now()): boolean {
    const u = this.accounts.usage.get(a.id)
    return !!u?.updatedAt && now - u.updatedAt > STALE_USAGE_MS
  }

  /** Preview only. Don't open a session, refresh a login, update recency or start a task. */
  previewPlacement(id: string) {
    const chat = this.chats.get(id)
    return chat ? this.placementFor(chat) : null
  }

  private placementFor(chat: Chat, model?: string, effort?: string) {
    const provider = this.providerOfModel(model)
    const lead = this.accounts.baseId(this.lead(chat)?.id || '')
    const taken = new Set<string>()
    for (const session of this.sessions.values()) {
      if (session.busy || session.state.queued) taken.add(this.accounts.baseId(session.account.id))
    }
    for (const tasks of this.tasks.values()) for (const task of tasks) {
      if (task.status === 'queued' || task.status === 'running') taken.add(this.accounts.baseId(task.to))
    }
    // A spawn without a brief and its follow-up assignment are two separate
    // tool calls. Reserve that sign-in briefly, including across chats.
    for (const r of this.awaitingBrief.values()) if (r.until > Date.now()) taken.add(r.base)
    const attended = !this.guard.unattended(chat)
    const seats = this.accounts.accounts.map(a => {
      const usage = this.accounts.usage.get(a.id)
      const metered = !!(usage?.session || usage?.weekly)
      return {
        account: a, ready: this.accounts.isReady(a.id), lead: lead === a.id,
        allowed: !attendedOnly(a.provider) || attended,
        compatible: (!provider || provider === a.provider) && (!(model || effort) || typeof this.runFor(a, model, effort) !== 'string'),
        supply: this.accounts.limitedUntil(a.id) ? 'out' as const : this.accounts.supply(a.id).state,
        stale: metered && this.staleUsage(a), metered,
        occupied: taken.has(a.id), last: this.lastPlaced.get(a.id) || 0
      }
    })
    return placement(seats, this.capacity().more > 0)
  }

  /** Somebody as good as a task's owner who has nothing to do: an account of the same provider with room, or, for a started agent's work, another one started by the same hand. */
  private freeFor(chat: Chat, task: Task): Account | null {
    const owner = this.accounts.get(task.to)
    const from = this.accounts.get(task.from)
    if (!owner || !from || owner.provider === 'operator') return null
    const idle = (a: Account): boolean => !this.sessions.get(`${chat.id}:${a.id}`)?.busy && !this.tasksOf(chat.id).some((t) => t !== task && t.to === a.id && (t.status === 'running' || (t.status === 'queued' && !t.waitingOn?.length)))
    const fits = (a: Account): boolean => !task.model || typeof this.runFor(a, task.model, task.effort) !== 'string'
    if (owner.spawned) return this.agentsOf(chat, from).find((a) => a.id !== owner.id && a.provider === owner.provider && !a.spawned?.parallel && idle(a) && fits(a) && !this.accounts.limitedUntil(a.id)) || null
    const busy = this.accounts.accounts.filter((a) => !a.spawned && (!idle(a) || !fits(a))).map((a) => a.id)
    return this.pick(chat, { exclude: [owner.id, task.from, this.accounts.baseId(this.lead(chat)?.id || ''), ...busy], provider: owner.provider, roomy: true })
  }

  private idleAccount(chat: Chat, model?: string, effort?: string): Account | undefined {
    const { next } = this.placementFor(chat, model, effort)
    return next ? this.accounts.get(next) : undefined
  }

  private placed(id: string): void {
    this.lastPlaced.set(this.accounts.baseId(id), ++this.placementOrder)
  }

  private pick(chat: Chat, opts: { exclude: string[]; provider?: Account['provider']; wantsTop?: boolean; roomy?: boolean; home?: string; spareLead?: boolean }): Account | null {
    const scored = this.accounts.accounts
      // The Operator takes errands named for it, never work handed to "auto".
      .filter((a) => a.enabled && a.provider !== 'operator' && !(attendedOnly(a.provider) && this.guard.unattended(chat)) && !opts.exclude.includes(a.id) && (!opts.provider || a.provider === opts.provider) && this.engine.mayUse(chat, a))
      .filter((a) => this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id))
      // roomy: only accounts that are not running low.
      .filter((a) => !opts.roomy || (this.accounts.supply(a.id).state === 'ok' && !this.staleUsage(a)))
      .map((a) => {
        const noTop = opts.wantsTop && a.provider === 'claude' && this.topOut(a) ? 0.6 : 0
        // An account close to the end of its window takes new work only when nobody fine can.
        const low = this.settings.handover && this.accounts.supply(a.id).state === 'low' ? 40 : 0
        // Agents that already live on the account count first, working or waiting: a swarm is spread over
        // the whole team. Then what is running there right now, then whose allowance is best spent.
        // A teammate's branch stays on that teammate's account until it carries clearly more than the others.
        const home = opts.home === a.id ? -12 : 0
        // The lead's own sign-in comes last: it carries the lead, whose allowance is the one the chat cannot do without.
        const lead = opts.spareLead && a.id === this.accounts.baseId(this.lead(chat)?.id || '') ? 30 : 0
        // A teammate's branch keeps to its home account by the rule above; other work also weighs agents busy in other chats.
        const elsewhere = opts.home ? 0 : this.activeElsewhere(chat, a.id) * 3
        return { a, score: this.agentsOn(chat, a.id) * 10 + elsewhere + this.loadOf(chat, a.id) * 4 + spendScore(budgetOf(this.accounts.usage.get(a.id))) + noTop + low + home + lead }
      })
      .sort((x, y) => x.score - y.score)
    return scored[0]?.a || null
  }

  remedyFor(session: AgentSession, pending: Pending, ev: TurnEnd): Extract<Item, { kind: 'notice' }>['action'] {
    void pending
    // The lead ran dry, whatever it was doing: offer the teammate best placed to take over. Once per dry spell.
    // With handover on, there is nothing to offer: it happens by itself.
    if (ev.reason !== 'limit' || this.settings.handover || this.lead(session.chat)?.id !== session.account.id) return undefined
    if (this.dryOffer.get(session.chat.id) === session.account.id) return undefined
    const next = this.successor(session.chat, session.account)
    if (next) this.dryOffer.set(session.chat.id, session.account.id)
    return next ? { kind: 'switch-lead', to: next.id } : undefined
  }

  /**
   * Who is best placed to take over from a lead: signed in and not out; then fine before running
   * low (`strict` allows only fine); then the same provider, an account that can run its strongest
   * model, the most allowance left, and one not already busy with work in this chat.
   */
  private successor(chat: Chat, lead: Account, strict = false): Account | null {
    const open = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
    const scored = this.accounts.accounts
      .filter((a) => a.enabled && a.id !== lead.id && this.engine.mayUse(chat, a) && this.accounts.isReady(a.id) && !(attendedOnly(a.provider) && this.guard.unattended(chat)) && !(a.provider === 'gemini' && geminiAlone(this.dataDir, this.host.geminiRelay)))
      .map((a) => ({ a, supply: this.accounts.supply(a.id) }))
      .filter(({ supply }) => supply.state !== 'out' && (!strict || supply.state === 'ok'))
      .map(({ a, supply }) => {
        const b = budgetOf(this.accounts.usage.get(a.id))
        // Unknown allowance counts as half left: an account that reports nothing is not the safest place to hand over to.
        const left = Math.min(b.session?.left ?? 0.5, b.weekly?.left ?? 0.5)
        const top = this.modelAt(a, 'top')
        const strongest = !top || (a.provider === 'claude' && this.topOut(a)) ? 0.4 : 0
        const score =
          (supply.state === 'low' ? 10 : 0) +
          (a.provider !== lead.provider ? 0.6 : 0) +
          strongest +
          spendScore(b) * 0.5 -
          left +
          (open.some((t) => t.to === a.id) ? 0.8 : 0) +
          (this.sessions.get(`${chat.id}:${a.id}`)?.busy ? 0.5 : 0)
        return { a, score }
      })
      .sort((x, y) => x.score - y.score)
    return scored[0]?.a || null
  }

  /**
   * A lead that ran out (or is about to) hands the chat to `to`, by itself. What was waiting for the
   * old lead and anything queued behind its last reply goes to the new one, which is caught up on
   * the chat first. The chat shows one line for it.
   */
  private handOverDry(chat: Chat, from: Account, to: Account, why: 'out' | 'low', until: number | null): void {
    const old = this.sessions.get(`${chat.id}:${from.id}`)
    // Messages lined up behind the old lead's last reply would run on an account with nothing left.
    const queued = old?.drain() || []
    // Runs to the end at once: the old lead is between replies, so nothing has to be stopped first.
    void this.setChatLead(chat.id, to.id, false, { why, until, along: queued.flatMap((p) => (p.kind === 'user' || p.kind === 'team' ? this.alongOf(old, { text: p.text, itemIds: p.itemIds, user: p.kind === 'user' }) : [])) }).catch(() => undefined)
    if (this.lead(chat)?.id !== to.id) {
      // It did not take: what was drained waits for the old lead after all.
      for (const p of queued) if (p.kind === 'user' || p.kind === 'team') this.hold(chat, from, { text: p.text, itemIds: p.itemIds, user: p.kind === 'user' }, false)
      return
    }
    const target = this.session(chat, to)
    for (const p of queued) {
      for (const id of p.itemIds) this.passOn(old, id)
      const asked = old && p.kind === 'user' ? this.carryAsked(old, target, p.itemIds) : []
      const warning = p.audio || p.nativeVideoFor || p.mediaReview || p.mediaReport
        ? 'The previous account’s approval for sound or video ended when the lead changed. Attach the files again to approve a review on this account.'
        : ''
      if (warning) target.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: warning })
      target.enqueue({ ...p, mediaReview: undefined, mediaReport: undefined, audio: undefined, nativeVideoFor: undefined, nativeTimeline: undefined, nativeClips: undefined, nativeVideoNote: undefined,
        text: this.catchUp(chat, to) + (warning ? 'No media was approved for this account. Keep the files local.\n\n' : '') + p.text,
        cause: p.cause ?? (old ? this.causeOf(old, p) : undefined), itemIds: asked, run: undefined })
    }
  }

  /** What one waiting entry is called in the list of what went along with a hand-over. */
  private alongOf(old: AgentSession | undefined, w: Waiting): Passed[] {
    const seen = w.itemIds.flatMap((id): Passed[] => {
      const it = old?.items.find((i) => i.id === id)
      if (it?.kind === 'user') return [{ what: 'message', text: firstWords(it.text) }]
      return it?.kind === 'peer' ? [{ what: it.tag === 'result' ? 'report' : 'note', text: firstWords(it.title || it.text) }] : []
    })
    return seen.length ? seen : w.text.trim() ? [{ what: w.user ? 'message' : 'note', text: firstWords(w.text) }] : []
  }

  /** The one line a hand-over gets. Agents that lose the same account at the same moment share one. */
  private handedOver(session: AgentSession, h: HandOver, id = uid('n')): void {
    const name = (who: string): string => this.accounts.get(who)?.name || 'a teammate'
    const last = h.of === 'agent' ? session.items.slice(-12).findLast((i) => i.kind === 'notice' && i.handover?.of === 'agent' && i.handover.from === h.from && i.handover.why === h.why && Date.now() - i.ts < SAME_MOVE_MS) : undefined
    if (last?.kind === 'notice' && last.handover) {
      const was = last.handover
      const also = [...new Set([...(was.also || []), h.to])].filter((x) => x !== was.to)
      const both: HandOver = { ...was, names: [...new Set([...(was.names || []), ...(h.names || [])])], passed: [...(was.passed || []), ...(h.passed || [])].slice(0, 40), ...(also.length ? { also } : {}) }
      return void session.patch(last.id, { handover: both, text: handText(both, name(was.to), name(was.from), clock) })
    }
    session.add({ id, kind: 'notice', ts: Date.now(), level: 'info', text: handText(h, name(h.to), name(h.from), clock), handover: h })
  }

  /** The user's own messages that a new lead takes over are shown in its transcript too, so the chat reads on. */
  private carryAsked(from: AgentSession, to: AgentSession, itemIds: string[]): string[] {
    return itemIds.flatMap((id) => {
      const it = from.items.find((i) => i.id === id)
      if (it?.kind !== 'user') return []
      const { passed: _passed, awaitingReply: _awaiting, ...row } = it
      const copy = { ...row, id: uid('u'), copyOf: rootOf(it), ts: Date.now(), queued: to.busy }
      to.add(copy)
      return [copy.id]
    })
  }

  /** Something the old lead had not read goes to the next one: it no longer waits here, and a restart does not bring it here. */
  private passOn(old: AgentSession | undefined, itemId: string): void {
    const it = this.engine.on ? old?.items.findLast((i) => i.id === itemId) : undefined
    old?.patch(itemId, { queued: false, ...(it?.kind === 'user' || (it?.kind === 'peer' && it.tag === 'result') ? { passed: true as const } : {}) })
  }

  /** Everyone is out of usage: one line in the chat, saying when the work goes on by itself. */
  private allOut(chat: Chat, lead: Account): void {
    let first: { at: number; who: Account } | null = null
    for (const a of this.accounts.accounts) {
      if (!a.enabled || !this.accounts.isReady(a.id)) continue
      const at = this.accounts.supply(a.id).until
      if (at && (!first || at < first.at)) first = { at, who: a }
    }
    const when = first ? ` The work waits and goes on by itself at ${clock(first.at)}, when ${first.who.name} refills.` : ' The work waits until an account refills.'
    this.session(chat, lead).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: `Every account on the team is out of usage right now.${when}` })
  }

  /**
   * Takes back a message the user sent that has not started yet: out of the queue, or out of what
   * waits for a lead with no allowance left. Notes and reports that came along with it wait again.
   */
  dequeue(chatId: string, accountId: string, itemId: string): boolean {
    const chat = this.need(chatId)
    const account = this.accounts.get(accountId)
    if (!account) return false
    const session = this.sessions.get(`${chatId}:${accountId}`)
    if (!session) return false
    const taken = session.dequeueItem(itemId)
    if (taken) {
      // A withdrawal must survive a crash before we acknowledge it.
      session.flush()
      // Notes and reports that were to come with it wait for the next thing, as they did before.
      for (const part of taken.back || []) if (part.text.trim()) this.hold(chat, account, { text: part.text, itemIds: part.itemIds })
      return true
    }
    const key = `${chatId}:${accountId}`
    const list = this.waiting.get(key) || []
    const at = list.findIndex((w) => w.user && w.itemIds.includes(itemId))
    if (at < 0) return false
    list.splice(at, 1)
    if (!list.length) this.dropWaiting(key)
    session.patch(itemId, { queued: false, withdrawn: true })
    session.flush()
    return true
  }

  /** The person takes a waiting message back. One that was moved here has not been sent then: a draft of it counts again. */
  takeBack(chatId: string, accountId: string, itemId: string): boolean {
    const row = this.sessions.get(`${chatId}:${accountId}`)?.items.find((i) => i.id === itemId)
    const ids = ((row?.kind === 'user' && row.movedIn) || []).filter((id) => this.moves.wasSent(id))
    this.moves.notSent(ids)
    if (this.dequeue(chatId, accountId, itemId)) return true
    this.moves.arrived(ids)
    return false
  }

  /**
   * What a turn is there for: the person's messages behind it. Handed on with the work, so that taking one message away
   * takes only what is there for it (moveMessage). What nobody's message is behind has an id of its own.
   */
  causeOf(session: AgentSession, p: Pending): string[] {
    const chat = session.chat
    const own = (id: string, cause: string[] | undefined): string[] => (cause?.length ? cause : [id])
    if (p.auto) return own(p.auto.ref, (p.auto.of === 'repair' ? chat.repair : p.auto.of === 'goal' ? (chat.goal?.id === p.auto.ref ? chat.goal : undefined) : chat.loops?.find((l) => l.id === p.auto!.ref))?.cause)
    if (p.kind === 'task' && p.taskId) return own(p.taskId, this.findTask(chat.id, p.taskId)?.cause)
    const asked = new Set<string>()
    const rest = new Set<string>()
    for (const id of [...p.itemIds, ...(p.about || [])]) {
      const row = session.items.find((i) => i.id === id)
      if (row?.kind === 'user') asked.add(rootOf(row))
      else if (row?.kind === 'peer') for (const c of own(row.taskId || row.id, row.taskId ? this.findTask(chat.id, row.taskId)?.cause : row.cause)) rest.add(c)
    }
    // Notes that ride along with a message of the person's, or with a teammate's question, are not what the turn is there for.
    if (asked.size) return [...asked]
    if (p.kind === 'ask' && p.itemIds.length) {
      const row = session.items.find((i) => i.id === p.itemIds.at(-1))
      if (row?.kind === 'peer') return own(row.id, row.cause)
    }
    return rest.size ? [...rest] : [uid('w')]
  }

  private causeNow(chatId: string, accountId: string): { cause?: string[] } {
    const cause = this.sessions.get(`${chatId}:${accountId}`)?.cause
    return cause?.length ? { cause } : {}
  }

  /** For the checks of a move: told each step as it is reached, so a process can be ended right there. */
  moveStep?: (step: 'stopped' | 'saved' | 'withdrawn' | 'left' | 'unlinked' | 'sending' | 'sent') => void | Promise<void>

  /**
   * Stops what is in this chat for one message and nothing else: replies under way, parts handed out, notes about them
   * that wait. Its goal and loops wait until the message has really gone. Work that is also there for something else,
   * or that something else waits on, goes on.
   */
  private async callOff(chat: Chat, root: string): Promise<MoveScope> {
    const sessions = this.sessionsOf(chat.id)
    const gone = goneOf(sessions.flatMap((s) => s.items))
    const tasks = this.tasksOf(chat.id)
    const scope = moveScope(root, { agents: sessions.filter((s) => s.busy).map((s) => ({ id: s.account.id, cause: s.cause, taskId: s.currentTaskId })), tasks, goal: chat.goal, loops: chat.loops, gone })
    const mine = (s: AgentSession, p: Pending): boolean => onlyFor(p.cause ?? this.causeOf(s, p), root, gone) && (!p.taskId || scope.tasks.includes(p.taskId))
    this.auto.holdFor(chat, scope.goal, scope.loops)
    this.auto.sparing.add(chat.id)
    try {
      // Their endings are no news: nobody waits for them any more.
      for (const id of scope.tasks) this.takenBack.add(`${chat.id}:${id}`)
      for (const t of tasks) {
        if (!scope.tasks.includes(t.id) || (t.status !== 'queued' && t.status !== 'running')) continue
        const s = this.sessions.get(`${chat.id}:${t.to}`)
        if (t.status === 'running' && !t.holding && s?.currentTaskId === t.id) {
          this.stoppedBy.set(`${chat.id}:${t.id}`, 'you')
          continue
        }
        if (t.status === 'queued') s?.dequeueTask(t.id)
        t.holding = false
        this.setTask(t, 'cancelled', 'Called off: the message it was for was moved to another chat.')
      }
      for (const [id, r] of this.awaitingBrief) if (r.chatId === chat.id && scope.agents.includes(r.by)) this.awaitingBrief.delete(id)
      if (scope.agents.includes(this.lead(chat)?.id || '')) this.dropFloor(chat.id)
      for (const s of sessions) {
        if (scope.agents.includes(s.account.id)) this.hands.release(s)
        // Reports about it that wait to wake somebody are read with their next piece of work instead.
        const waits = this.waiting.get(s.key)
        if (waits?.length && waits.every((w) => onlyFor(this.causeOf(s, { kind: 'team', text: '', origin: { kind: 'human' }, itemIds: w.itemIds }), root, gone))) {
          clearTimeout(this.waitTimers.get(s.key))
          this.waitTimers.delete(s.key)
          this.waitDue.delete(s.key)
        }
      }
      await Promise.all(sessions.map((s) => s.cut((p) => mine(s, p))))
      this.studies.stoppedFor(chat.id, root)
    } finally {
      this.auto.sparing.delete(chat.id)
    }
    return scope
  }

  /**
   * A message the person sent to the wrong chat. What it set off here is stopped, and it goes to the other chat as a
   * draft: nothing is sent. The order is what keeps it safe. While work is being stopped the message stands here as it
   * was. Then the draft is written to disk (src/main/moves.ts), and only then is the message withdrawn here, so whenever
   * the app ends it exists in one of the two places, and the next start brings it to where it was going.
   */
  async moveMessage(chatId: string, accountId: string, itemId: string, to: string | null): Promise<MovedMessage> {
    const chat = this.need(chatId)
    const target = to ? this.need(to) : null
    if (target?.id === chat.id) throw new Error('That message is already in this chat.')
    const session = this.sessionsOf(chatId).find((s) => s.account.id === accountId)
    const find = (): Extract<Item, { kind: 'user' }> | undefined => session?.items.find((i): i is Extract<Item, { kind: 'user' }> => i.id === itemId && i.kind === 'user')
    const row = find()
    if (!this.accounts.get(accountId) || !session || !row || row.withdrawn) throw new Error('That message was already moved or taken back.')
    const root = rootOf(row)
    const waiting = !!(row.queued || row.unsent)
    // It may have been sent a moment ago. From here on it is on disk in one of the two chats.
    session.flush()
    this.saveChats.flush()
    const scope: MoveScope = waiting ? { agents: [], tasks: [], goal: null, loops: [], shared: false } : await this.callOff(chat, root)
    const stopped = stopsAny(scope)
    await this.moveStep?.('stopped')
    // Stopping took a moment, and the other chat may have been deleted in it.
    if (target && !this.chats.has(target.id)) throw new Error(`“${target.title}” has been deleted, so your message stays where it was.${stopped ? ' The work on it here was stopped.' : ''}`)
    if (find()?.withdrawn) throw new Error('That message was already moved or taken back.')
    const how: MovedMessage['how'] = waiting ? 'unread' : stopped ? 'stopped' : scope.shared ? 'joined' : 'over'
    const files = row.attachments || []
    const missing = files.filter((a) => !exists(a.path)).map((a) => a.name)
    const rows = this.sessionsOf(chatId).flatMap((s) => s.items.flatMap((i) => (i.kind === 'user' && rootOf(i) === root && !i.withdrawn ? [{ agent: s.account.id, item: i.id }] : [])))
    rows.sort((a, b) => Number(b.item === itemId) - Number(a.item === itemId))
    const entry: MoveEntry = {
      id: uid('m'), at: Date.now(), from: chatId, rows, to: target?.id ?? null, title: target?.title || 'a new chat', cwd: chat.cwd, text: row.text,
      // Only where a file is and what it is called: an approval holds for the one message it was given with.
      files: plainFiles(files.filter((a) => exists(a.path))),
      how, note: movedNote(how, scope.tasks.length, missing, stopped && scope.shared), ...(waiting ? {} : { ran: true }),
      tasks: scope.tasks, ...(scope.goal ? { goal: scope.goal } : {}), ...(scope.loops.length ? { loops: scope.loops } : {}),
    }
    // What was stopped is on disk before the move is: a start after a crash must not pick it up again.
    if (this.chats.has(chatId)) {
      this.taskWrites.flush(path.join(this.dataDir, 'chats', chatId, 'tasks.json'))
      for (const s of this.sessionsOf(chatId)) s.flush()
      this.saveChats.flush()
      this.saveRunning.flush()
    }
    this.moves.add(entry)
    this.moveStep?.('saved')
    this.leave(entry)
    const { id, cwd, text } = entry
    return { id, to: entry.to, cwd, text, files: entry.files, how, tasks: scope.tasks.length, missing }
  }

  /** Withdraws a message whose move is written down. Every step can be done again, so the next start can finish it. */
  private leave(e: MoveEntry): void {
    const chat = this.chats.get(e.from)
    if (chat) {
      this.openChat(chat.id)
      const [first] = e.rows
      if (e.how === 'unread' && first) this.dequeue(chat.id, first.agent, first.item)
      for (const r of e.rows) {
        const s = this.sessions.get(`${chat.id}:${r.agent}`)
        const row = s?.items.find((i) => i.id === r.item)
        if (!s || row?.kind !== 'user') continue
        s.patch(r.item, { queued: false, unsent: false, awaitingReply: false, withdrawn: true, moved: { chatId: e.to, title: e.title, at: e.at, note: e.note, ...(e.ran ? { ran: true } : {}) } })
        s.flush()
        // Taken out of the line it left the window's list; it comes back there as the note.
        const noted = s.items.find((i) => i.id === r.item)
        if (e.how === 'unread' && noted) this.emit({ type: 'item', chatId: chat.id, accountId: r.agent, item: noted })
      }
      this.moveStep?.('withdrawn')
      this.auto.dropFor(chat, e.goal, e.loops || [])
      this.saveChats.flush()
      const root = first && this.sessions.get(`${chat.id}:${first.agent}`)?.items.find((i) => i.id === first.item)
      if (e.ran && first && root?.kind === 'user') this.tracer.moved(chat.id, first.agent, [rootOf(root)], [...e.tasks, ...(e.goal ? [e.goal] : []), ...(e.loops || [])])
      // Whoever read it is told with their next turn, so they do not go on with it from memory. It wakes nobody.
      if (e.how !== 'unread')
        for (const r of e.rows) {
          const account = this.accounts.get(r.agent)
          if (account)
            this.hold(chat, account, { text: `<note>The person moved this message of theirs to another chat, because they had sent it here by mistake: "${untagged(e.text.replace(/\s+/g, ' ').trim().slice(0, 240))}" Do not work on it here. Leave what you already changed as it is unless they ask.</note>`, itemIds: [] }, false)
        }
    }
    this.moves.mark(e.id, { left: true })
    this.moveStep?.('left')
  }

  /** At the start: moves the last run did not finish are finished, and a draft that was being sent is looked for where it went. */
  private finishMoves(): void {
    // Where they were going may have been deleted just before the app ended.
    for (const to of new Set(this.moves.all().map((e) => e.to))) if (to && !this.chats.has(to)) this.movesWithout(to)
    for (const e of [...this.moves.all()]) {
      try {
        if (!e.left) this.leave(e)
      } catch (err) {
        console.error('[moves]', (err as Error).message)
      }
    }
    for (const [id, chat] of this.moves.onTheWay()) {
      try {
        if (this.arrived(chat, id)) this.moves.arrived([id])
        else this.moves.sending([id], null)
      } catch (err) {
        console.error('[moves]', (err as Error).message)
      }
    }
  }

  /** What the window is told when it opens. `chats`: those that exist, or null when their list could not be read. */
  openMoves(): ReturnType<Moves['open']> & { chats: string[] | null } {
    return { ...this.moves.open(), chats: this.chatsRead ? [...this.chats.keys()] : null }
  }

  private arrived(chatId: string, move: string): boolean {
    if (!this.chats.has(chatId)) return false
    this.openChat(chatId)
    return this.sessionsOf(chatId).some((s) => s.items.some((i) => i.kind === 'user' && i.movedIn?.includes(move)))
  }

  /** Sends a message that was a moved draft. The draft counts until the message is saved in this chat, and not a moment longer. */
  private arriving<T>(req: SendRequest, run: () => T): T {
    const ids = Array.isArray(req.moves) ? req.moves : []
    if (!ids.length) return run()
    if (ids.every((id) => this.moves.wasSent(id))) throw new Error('This message was already sent. To send it again, copy its words into a new message.')
    this.moves.sending(ids, req.chatId)
    this.moveStep?.('sending')
    let out = undefined as T
    try {
      out = run()
    } catch (e) {
      if (!ids.every((id) => this.arrived(req.chatId, id))) {
        this.moves.sending(ids, null)
        throw e
      }
      // It stands in the chat all the same, so it was sent: given back as a draft it would go twice.
      this.emit({ type: 'toast', level: 'error', text: (e as Error).message })
    }
    // The draft is on its way out of the window's storage: the message, and a chat made for it just now, go to disk first.
    for (const s of this.sessionsOf(req.chatId)) s.flush()
    this.saveChats.flush()
    // A command or a loop leaves no row of its own. Anything else that has not come to stand here yet is looked for at the next start.
    const command = !!req.loop || req.text.trim().startsWith('/')
    this.moveStep?.('sent')
    this.moves.arrived(ids.filter((id) => command || this.arrived(req.chatId, id)))
    return out
  }

  /** A chat is gone: messages on their way to it become drafts for a new chat, and the note they left says so. */
  private movesWithout(chatId: string): void {
    for (const e of this.moves.all()) {
      if (e.to !== chatId) continue
      this.moves.mark(e.id, { to: null, title: 'a new chat' })
      const chat = this.chats.get(e.from)
      if (!chat) continue
      this.openChat(chat.id)
      for (const r of e.rows) {
        const s = this.sessions.get(`${chat.id}:${r.agent}`)
        const row = s?.items.find((i) => i.id === r.item)
        if (s && row?.kind === 'user' && row.moved) s.patch(r.item, { moved: { ...row.moved, chatId: null, title: 'a new chat' } })
        s?.flush()
      }
    }
  }

  /** Reports and notes that were lined up when the agent was stopped: they stay unread for its next turn. */
  /** An unattended run the user stopped: its agents are handed nothing more until the user speaks. */
  halted(session: AgentSession): boolean {
    return this.guard.halted(session.chat.id)
  }

  keepUnread(session: AgentSession, pending: Pending): void {
    this.hold(session.chat, session.account, { text: pending.text, itemIds: pending.itemIds }, false)
  }

  /**
   * A reply failed. When the app is about to give the same work another go by itself, this
   * says so in a sentence, and the failure is not shown as one.
   */
  retryNote(session: AgentSession, pending: Pending, ev: TurnEnd): string | null {
    if (this.lostTalk(session, pending, ev)) return `${session.account.name}'s program no longer has this conversation. It goes on in a new one, with what Ensemble wrote down of it.`
    if (ev.reason !== 'limit' || !this.chats.has(session.chat.id) || this.quiet.has(session.chat.id)) return null
    const next = this.stepDown(session, pending)
    if (!next) {
      // The work moves on by itself (a new lead, a task moved, an agent moved): that is what the
      // chat says, in one line of its own, rather than an error here.
      if (!this.settings.handover) return null
      const chat = session.chat
      const a = session.account
      if (this.lead(chat)?.id === a.id) return ''
      if (pending.taskId) {
        const t = this.findTask(chat.id, pending.taskId)
        const room = a.spawned ? this.pick(chat, { exclude: [this.accounts.baseId(a.id)] }) : this.pick(chat, { exclude: [a.id, t?.from || ''] })
        if (t && (t.moves || 0) < MAX_MOVES && room) return ''
      }
      return null
    }
    pending.stepTo = next
    const label = this.choices(session.account).find((m) => m.value === next)?.label || next
    return `${session.account.name}'s account has used up its allowance for the strongest model. Carrying on with ${label}.`
  }

  /** The last resort: neither the program nor Ensemble's copies have it (src/main/storage/records-month.ts). Without this every later message would fail too. */
  private lostTalk(session: AgentSession, pending: Pending, ev: TurnEnd): boolean {
    return ev.status === 'error' && LOST.test(ev.error || '') && !ev.noReplay && !pending.anew && pending.kind !== 'ask' && !!session.chat.sessions[session.account.id] && this.chats.has(session.chat.id) && !this.quiet.has(session.chat.id)
  }

  answersItself(session: AgentSession): boolean {
    return !!session.chat.youDecide && this.engine.on && !this.engine.away?.lets(session.chat.id)
  }

  onAttention(session: AgentSession, what: string): void {
    if (this.settings.notifications && !this.host.isFocused() && !this.hushed(session.chat)) {
      this.host.notify(what, session.chat.title, { chatId: session.chat.id, accountId: session.account.id })
    }
  }

  // ----- full access -----

  /**
   * At Full access a permission card is not shown: the step is decided now (src/main/fullaccess.ts).
   * The Operator's spending and sending still go to the person, unless they turned that off.
   */
  decideForYou(session: AgentSession, ask: PermissionAsk): Promise<{ decision: PermissionDecision; note?: string; auto: true }> | null {
    if (session.level !== 'full') return null
    const input = (ask.input && typeof ask.input === 'object' ? ask.input : {}) as { what?: string; action?: string[]; errand?: string; site?: string }
    if (ask.toolName === OPERATOR_TOOL && operatorStillAsks(operatorStep({ title: ask.title, what: input.what, action: input.action }), this.settings.fullAccessAsk)) return null
    const summary = ask.title || ask.detail || `Use ${ask.toolName}`
    return this.fullAccess
      .decide({ chatId: session.chat.id, agentId: session.account.id, tool: ask.toolName, summary: ask.toolName === OPERATOR_TOOL && input.site && !summary.includes(input.site) ? `${summary} (${input.site})` : summary, input: ask.input, errand: input.errand })
      .then((r) => ({ decision: r.allow ? ('allow' as const) : ('deny' as const), note: r.message, auto: true as const }))
  }

  /** What was asked of an agent: its task under way, or the person's last words to the lead. */
  private requestOf(chatId: string, agentId: string): string {
    const chat = this.chats.get(chatId)
    if (!chat) return ''
    const task = this.tasksOf(chatId).find((t) => t.to === agentId && t.status === 'running')
    if (task) return `${task.title}
${task.brief}`.slice(0, 3000)
    return this.aboutOf(chat, askedIn)
  }

  /** The last few lines of an agent's work, for the judge. */
  private lastLines(chatId: string, agentId: string): string[] {
    const items = this.sessions.get(`${chatId}:${agentId}`)?.items || []
    const out: string[] = []
    for (const i of items.slice(-12)) {
      if (i.kind === 'user' && i.withdrawn) continue
      if (i.kind === 'user' || i.kind === 'assistant') out.push(`${i.kind === 'user' ? 'Asked' : 'Said'}: ${i.kind === 'user' ? askedIn(i) : i.text}`)
      else if (i.kind === 'peer') out.push(`From a teammate: ${i.text}`)
      else if (i.kind === 'tool') out.push(`Used ${i.name}${i.input ? ` ${JSON.stringify(i.input).slice(0, 160)}` : ''}`)
    }
    return out.slice(-6)
  }

  /** The account the judge last asked: a second try for a step that cannot be undone goes to another one when there is one. */
  private lastJudge: string | null = null

  /** The judge's route: one line from the lightest model of a free account. Null when no account can answer. */
  private async judgeAsk(system: string, prompt: string, o: { attempt: number; timeoutMs: number; signal: AbortSignal }): Promise<{ text: string; model?: string } | null> {
    if (this.host.demo) {
      await new Promise((r) => setTimeout(r, demoTime(300, true)))
      return { text: 'ALLOW: It fits the request.', model: 'demo light model' }
    }
    let model: string | undefined
    try {
      const text = await this.askLight(system, prompt, {
        model: 'haiku',
        timeoutMs: o.timeoutMs,
        signal: o.signal,
        avoid: o.attempt > 1 ? this.lastJudge || undefined : undefined,
        picked: (a, m) => {
          this.lastJudge = a.id
          model = m
        },
      })
      return { text, model }
    } catch (e) {
      if (/no account is free|no light model/i.test((e as Error).message)) return null
      throw e
    }
  }

  /** Before a request is shown: the chat, its agents and who is at work, so a start after a crash finds it. */
  beforeAsk(session: AgentSession): void {
    const set = this.running.get(session.chat.id) || new Set<string>()
    if (!set.has(session.account.id)) {
      set.add(session.account.id)
      this.running.set(session.chat.id, set)
      this.saveRunning()
    }
    // Neither writes anything when nothing changed since its last save.
    this.saveRunning.flush()
    this.saveChats.flush()
  }

  askStands(requestId: string): boolean {
    return this.guard.stands(requestId)
  }

  levelOf(chat: Chat): Chat['permission'] {
    return this.engine.level(chat)
  }

  registerAsk(requestId: string, ask: OpenAsk): void {
    this.asks.set(requestId, ask)
    this.engine.asked(ask.session.chat.id)
  }

  dropAsk(requestId: string): void {
    const ask = this.asks.get(requestId)
    if (!ask) return
    this.asks.delete(requestId)
    ask.expire()
  }

  respondPermission(requestId: string, decision: PermissionDecision, note?: string): void {
    // An approval asked by the guard in an unattended run is bound to one call and answered there.
    if (this.guard.answer(requestId, decision, note)) return
    const ask = this.asks.get(requestId)
    if (ask?.kind !== 'permission') return
    this.asks.delete(requestId)
    ask.resolve({ decision, note })
  }

  respondSocial(requestId: string, approve: boolean): boolean {
    const ask = this.asks.get(requestId)
    if (ask?.kind !== 'social') return false
    this.asks.delete(requestId)
    ask.resolve(approve === true)
    return true
  }

  respondQuestion(requestId: string, answers: Record<string, string> | null): void {
    const ask = this.asks.get(requestId)
    if (ask?.kind !== 'question') return
    this.asks.delete(requestId)
    ask.resolve(answers)
  }

  respondParallel(requestId: string, count: number): boolean {
    const ask = this.asks.get(requestId)
    if (ask?.kind !== 'parallel' || !Number.isSafeInteger(count) || count < 0) return false
    this.asks.delete(requestId)
    ask.resolve(count)
    return true
  }

  // ----- talking to agents -----

  /**
   * A message for an agent at work reaches the work under way, between its steps (or, where the
   * provider takes no input mid-turn, by stopping at a safe point and carrying on at once with it).
   * Anything else (the agent is idle, a command, a goal, a loop, a way of working, a control's
   * click) goes the usual way through send().
   */
  steer(req: SendRequest): 'steered' | 'sent' {
    return this.arriving(req, () => this.steerNow(req))
  }

  private steerNow(req: SendRequest): 'steered' | 'sent' {
    if (this.localProgress(req)) return 'sent'
    if (req.geminiReview || req.scope) {
      this.send(req)
      return 'sent'
    }
    const chat = this.need(req.chatId)
    const account = this.accounts.get(req.to)
    const text = req.text.trim()
    const attachments = req.attachments || []
    const plain = !!account && !account.spawned?.gone && (!!text || attachments.length > 0) && !text.startsWith('/') && !req.mode && !req.goal && !req.loop && !req.fromControl
    const session = plain && account ? this.session(chat, account) : null
    if (!session?.busy || !account) {
      this.send(req)
      return 'sent'
    }
    // Clips approved for native review join the work under way only when that turn already runs on the
    // model they were approved for, on this account. Otherwise they wait for a fresh turn on that model
    // (the message box says so), and an approval that no longer holds is told, never used quietly.
    // A direction to work offline counts before any media in the same message is weighed.
    const access = this.videoAccess(chat, text, req)
    if (localVideoOnly(text)) this.offlineSteer(session)
    // Mid-reply delivery on Gemini is an explicit, one-message choice.
    if (account.provider === 'gemini' && (req.liveGemini !== true || attachments.length || req.work)) {
      this.send(req)
      if (access) session.add(access)
      return 'sent'
    }
    const asked = attachments.some(f => f.nativeVideoFor) && !session.mediaOff
    const target = asked ? this.reviewFor(chat, account, attachments, text) : undefined
    if (asked && (!target || !session.canSteer || session.runningModel !== target.value)) {
      this.send(req)
      return 'sent'
    }
    // Sound to hear goes into the reply under way only when that reply's own model hears it.
    const heard = this.hearing(chat, account, attachments, text, { runModel: session.runningModel })
    if (attachments.some(f => f.nativeAudioFor) && !session.mediaOff && (!heard.audio || heard.audio.model !== session.runningModel)) {
      this.send(req)
      return 'sent'
    }
    if (req.typed) {
      this.decide.heard(chat, req.typed)
      // Heard once, also when it could not reach the reply under way and is sent like any other.
      req = { ...req, typed: undefined, ...notTyped(text, req.typed) }
    }
    const spots = this.results.noteOf(req.marks)
    const along = readAlong(req.along)
    const files = (attachments.length ? `\n\nAttached files:\n${attachments.map((a) => `- ${a.path}`).join('\n')}` : '') + (spots && `\n\n${spots}`) + alongNote(along)
    const images = [...attachments.filter((a) => a.kind === 'image').map((a) => a.path), ...(spots ? markPictures(req.marks!) : [])]
    const item: Item = { id: uid('u'), kind: 'user', ts: Date.now(), text, attachments: attachments.length ? attachments.map(plainFile) : undefined, ...(spots ? { marks: req.marks } : {}), ...(req.foreign ? { foreign: req.foreign } : {}), ...(along.length ? { along } : {}), steered: true, ...(req.moves?.length ? { movedIn: req.moves } : {}) }
    const extra = session.coding ? codingSupplement(this.briefingContext(chat, session.account, this.sessionTools.get(session.key) ?? false), text, !!attachments.length) : this.memberNotes(session, text, true)
    const recipient = session.mediaOff ? undefined : target ? account.id : account.provider === 'chatgpt' && videoModel(selectedModel(this.choices(account), account.model)) ? account.id : undefined
    const channel = !chat.watchId ? channelIntent(text) : undefined
    if (channel) this.wants(session, 'channel_study')
    const review = (channel ? channelNote(channel, text) : '') + videoContext(attachments, text, recipient, !!channel) + (heard?.note || '') + (channel ? '' : this.videoLinkNote(chat, text))
    const approval = approvedVideos(attachments, text, recipient).length ? recipient : undefined
    const nativeClips = this.timelineClips(session, attachments, text, approval, item.id)
    if (!session.steer(extra + review + text + files, images, item.id, approval, timelinePaths(attachments, text, approval), heard?.audio, nativeClips)) {
      this.send(req)
      if (access) session.add(access)
      return 'sent'
    }
    session.add(item)
    this.studies.said(session.key, text)
    if (access) session.add(access)
    const changed = this.changedNotice(nativeClips, attachments)
    if (changed) session.add(changed)
    if (heard?.refused) session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: heard.refused })
    this.touch(chat, text, true)
    return 'steered'
  }

  /** The model a message's approved clips are reviewed on, resolved again now; undefined when the approval no longer holds. */
  private reviewFor(chat: Chat, account: Account, attachments: Attachment[], text: string): ModelOption | undefined {
    const ready = !chat.recovery && !chat.videoOffline && !localSourcesOnly(text) && !this.accounts.limitedUntil(account.id) && this.accounts.statuses.get(account.id)?.state === 'ready'
    return ready ? reviewTarget(attachments, text, account, this.choices(account)) : undefined
  }

  /** Why clips the person approved for native review will not get it, in words for the chat. */
  private reviewRefused(chat: Chat, account: Account, attachments: Attachment[], text: string, how: { control?: boolean; goal?: boolean }): string {
    const status = this.accounts.statuses.get(account.id)
    const why = localVideoOnly(text) ? ''
      : how.control || how.goal ? 'goals, loops and answers from a control review clips locally'
      : chat.videoOffline || localSourcesOnly(text) ? 'this chat is set to work offline'
      : !attachments.some(f => f.nativeVideoFor === account.id) ? `the approval was given for another account, and this message went to ${account.name}`
      : chat.recovery ? 'the team is picking up interrupted work first'
      : this.accounts.limitedUntil(account.id) ? `${account.name} has used up its allowance`
      : status?.state !== 'ready' ? `${account.name} is not ready (${status?.state === 'signed-out' ? 'signed out' : 'still being checked'})`
      : 'the model chosen for the review is not offered for video on this account any more'
    return why ? `Native video review was not used for this message: ${why}. The agent was asked to inspect the clips with local tools, and nothing was uploaded. Attach them again and approve review to try natively.` : ''
  }

  /**
   * A message of the user's that is waiting (queued, or stopped before it was read) goes now. It joins
   * the turn under way when that turn can take it; otherwise, with `allowStop`, the turn under way is
   * stopped and this one starts at once. Its queued copy goes only once it has been taken, so it is never
   * delivered twice. 'needs-stop': the turn under way has to stop first and the person has not said so.
   * 'edit': it can no longer go as it was (an approval that does not hold, or a restart since); the
   * person gets it back in the message box.
   */
  async sendNow(chatId: string, accountId: string, itemId: string, allowStop = false): Promise<'steered' | 'next' | 'needs-stop' | 'edit' | 'gone'> {
    const chat = this.need(chatId)
    const account = this.accounts.get(accountId)
    const session = this.sessions.get(`${chatId}:${accountId}`)
    if (!account || !session) return 'gone'
    const found = session.waitingFor(itemId)
    if (!found) {
      const row = session.items.find(i => i.id === itemId)
      return row?.kind === 'user' && row.unsent && !row.withdrawn ? 'edit' : 'gone'
    }
    const p = found.pending
    const status = this.accounts.statuses.get(account.id)
    if (account.spawned?.gone) throw new Error(`${account.name} was sent home and no longer takes messages.`)
    if (status?.state === 'signed-out') throw new Error(`${account.name} is signed out. Sign in under Accounts first.`)
    // An approval for native review holds for the account it was given on, while that account can use it.
    if (p.mediaExpired) return 'edit'
    if (p.nativeVideoFor && (p.nativeVideoFor !== account.id || this.accounts.limitedUntil(account.id) || status?.state !== 'ready')) return 'edit'
    if (p.soundExpired || (p.audio && (!this.allowsSound(session, p.audio) || p.run?.model !== p.audio.model))) return 'edit'
    // Waiting with media from before the chat went offline: it comes back to the box, words and all, never sent with it.
    if (chat.videoOffline && (p.audio || p.nativeVideoFor)) return 'edit'
    const model = p.run?.model || undefined
    const fits = !p.jsonOnly && !p.project && (!model || model === session.runningModel)
    if (session.busy && fits && session.steerWaiting(itemId)) {
      if (p.offline) this.offlineSteer(session)
      const row = session.items.find((i) => i.id === itemId)
      if (row?.kind === 'user') this.studies.said(session.key, row.text)
      session.flush()
      return 'steered'
    }
    if (session.busy && !allowStop) return 'needs-stop'
    this.quiet.delete(chat.id)
    this.guard.userSpoke(chat.id)
    this.spokeAt = this.wishWith.now?.() ?? Date.now()
    if (!(await session.runWaitingNext(itemId))) return 'gone'
    session.flush()
    this.touch(chat, '', true)
    return 'next'
  }

  /** Answer from this chat's open work. Never impersonate the agent, clear Stop,
   * wake a goal, replay a question on restart, or send a turn to any provider. */
  private localProgress(req: SendRequest): boolean {
    const explicit = !req.fromControl && req.text.trim().toLowerCase() === '/progress'
    if (!explicit && !showLocalStatus(req, this.settings.quickReplies === true)) return false
    const chat = this.need(req.chatId)
    const account = this.accounts.get(req.to)
    if (!account || account.spawned?.gone || chat.watchId || chat.shared || !soloText(req)) {
      if (explicit) throw new Error('Use /progress by itself in a private chat.')
      return false
    }
    const all = this.sessionsOf(chat.id)
    const active = all.filter(s => s.busy)
    const pending = all.reduce((n, s) => n + s.state.queued, 0)
    if (!explicit && (!active.length || this.lead(chat)?.id !== account.id ||
      chat.goal?.status === 'active' || this.ultraOf(chat) || active.some(s => s.state.phase === 'waiting'))) return false
    const text = statusSnapshot(active.map(s => s.state), active.length, pending)
    this.session(chat, account).add({ id: uid('n'), ts: Date.now(), kind: 'notice', level: 'info', text })
    return true
  }

  /** The session holding a program started ahead of time: one at a time. */
  private warmed: AgentSession | null = null

  /** What a simple message is judged against (src/shared/simple.ts lightTurn). */
  private said(session: AgentSession, ready: boolean): { replied: boolean; ready: boolean; size: number; asked: boolean; grave: boolean; follows: boolean } {
    // Back to the question the talk is about: past "why" and "shorter", which only lean on it. Every reply
    // and message on the way counts, and each reply is read whole, however many parts it came in.
    const replies: string[] = []
    const messages: string[] = []
    for (let n = session.items.length - 1; n >= 0; n--) {
      const i = session.items[n]
      if (i.kind === 'assistant') replies.unshift(i.text || '')
      else if (i.kind === 'user' && replies.length) {
        messages.unshift(i.text)
        if (simpleKind(i.text) !== 'followup') break
      }
    }
    const talk = replies.join('\n').trim()
    return {
      replied: !!talk,
      asked: /[?？]/.test(talk.slice(-300)),
      grave: graveTalk(talk) || messages.some(graveSubject),
      follows: mayFollow(talk, messages[0] || ''),
      ready,
      size: session.items.reduce((n, i) => n + ('text' in i ? i.text?.length || 0 : 0) + ('output' in i ? i.output?.length || 0 : 0), 0),
    }
  }

  /** Which folders' start-up files the person has already sent a message with (src/main/startup.ts). */
  private startup!: StartupSeen

  /** The program waiting for a chat that does not exist yet (src/main/spare.ts). */
  readonly spare = new SpareSlot<{ chat: Chat; session: AgentSession; stamp: string }>((held) => held.session.dispose())
  /** Ids of chats drafted for the spare: nothing about them reaches the window until one is made. */
  private hidden = new Set<string>()
  private adopted: string | null = null

  /**
   * The person opened a chat or is typing in one: its project is read ahead, so that the likely places are there with
   * the message. Under the same rule as starting a program early: not in a folder that would run something of its own
   * before the person has sent a message there.
   */
  knowProject(chat: Pick<Chat, 'id' | 'cwd' | 'shared'>, account: Account | null | undefined, text = ''): void {
    if (!this.host.projectMap || !account || chat.shared || !this.startup.early(account.id, chat.cwd, account.provider)) return
    this.map.warm(chat.cwd, text)
  }

  /** Looks up the likely places for a request or a task as it starts, and tells the window what was given. */
  private placesFor(chat: Chat, to: Account, ref: string, text: string, task = false): Pending['places'] {
    if (!this.host.projectMap || this.settings.projectMap === false || chat.shared || chat.imported || to.provider === 'operator') return
    return async () => {
      const coding = !task || !!taskProfile(text).coding
      const [small, places] = await Promise.all([coding ? carry(chat.cwd, PACK_WAIT_MS) : null, this.map.pack(chat.cwd, text, { checks: task, coding })])
      if (small) return small
      const found = places
      if (found) this.emit({ type: 'project-map', given: { chatId: chat.id, accountId: to.id, ref, places: found.files.length, ms: found.ms, files: found.files } })
      return found
    }
  }

  /**
   * The person is typing: the program their message will go to is started now, so Send does not wait
   * for it. Claude and ChatGPT, whose programs stay for the whole chat. Nothing reaches a model. True when ready.
   */
  prepare(chatId: string, to: string, draft = ''): boolean {
    const chat = this.chats.get(chatId)
    const account = this.accounts.get(to)
    const text = draft.trim()
    if (chat && text) this.knowProject(chat, account, text)
    if (!chat || !account || !this.mayPrepare(chat, account, text) || !this.spare.room) return false
    const session = this.session(chat, account)
    if (session.busy) return false
    this.spare.drop()
    if (this.warmed && this.warmed !== session) this.warmed.cool()
    const ready = this.startProgram(session, text)
    this.warmed = session.prepared ? session : null
    return ready
  }

  /**
   * The same for a chat that does not exist yet. Only the plain case, a Claude or ChatGPT lead in Auto: the chat
   * is drafted, its program started, and both are kept out of the list, the disk and the screen.
   * createChat hands that chat over if nothing it was built from has changed, and closes it if not.
   */
  prepareNew(input: { cwd?: string | null; folderId?: string | null }, to: string, draft = ''): boolean {
    const account = this.accounts.get(to)
    const text = draft.trim()
    if (text) this.reviewer.hurry()
    if (!text || !account || !this.spare.room) return false
    const at = this.draftChat(input)
    this.knowProject(at, account, text)
    let held = this.spare.value
    if (held && !(held.session.account.id === to && this.sameNewChat(held, at))) {
      this.spare.drop()
      held = null
    }
    const chat = held?.chat ?? at
    if (this.lead(chat)?.id !== to || this.ultraOf(chat) || !this.mayPrepare(chat, account, text)) return false
    const session = held?.session ?? new AgentSession(this, chat, account)
    this.hidden.add(chat.id)
    this.warmed?.cool()
    this.warmed = null
    if (!this.startProgram(session, text) || !session.prepared) {
      if (held) this.spare.drop()
      else session.dispose()
      return false
    }
    if (held) this.spare.touch()
    else this.spare.put({ chat, session, stamp: '' })
    this.spare.value!.stamp = this.spareStamp(session)
    return true
  }

  /** Everything a new chat's program was built from, to tell at Send whether any of it moved. */
  /** Everything outside the chat that a program takes in as it starts: one of these changes and a waiting one is not used. */
  warmStamp(session: AgentSession): string {
    const { chat, account } = session
    const status = this.accounts.statuses.get(account.id)
    const real = account.provider === 'claude' && !this.host.demo
    let program = this.settings.claudePath || ''
    // The same path can hold another version after an update.
    const exe = real ? findClaude(this.settings.claudePath) : null
    try { if (exe) program = `${exe}:${fs.statSync(exe).mtimeMs}` } catch { /* gone: Send says what is wrong */ }
    return JSON.stringify([readMark(chat.cwd, account.configDir), status?.email, status?.plan, real ? signedInAs(account.configDir) : '', this.settings.suggestions, program, chat.leadOn?.on])
  }

  private spareStamp(session: AgentSession): string {
    const { chat, account } = session
    const base = this.accounts.get(this.accounts.baseId(account.id)) || account
    return createHash('sha1').update(JSON.stringify([
      this.settings,
      this.folders.find((f) => f.id === chat.folderId) || null,
      [account.configDir, account.model, account.effort, account.enabled, this.accounts.isReady(account.id)],
      this.host.demo ? null : account.provider === 'chatgpt' ? this.connectors.forCodex(base) : this.connectors.forClaude(base, ownConnectors(base)),
      this.brief(chat, account, true),
      this.warmStamp(session),
    ])).digest('hex')
  }

  private sameNewChat(held: { chat: Chat; session: AgentSession; stamp: string }, at: Chat): boolean {
    return held.chat.cwd === at.cwd && held.chat.folderId === at.folderId && held.chat.permission === at.permission &&
      held.session.prepared && held.stamp === this.spareStamp(held.session)
  }

  private takeSpare(input: { cwd?: string | null; folderId?: string | null }): Chat | null {
    const held = this.spare.value
    if (!held) return null
    if (!this.sameNewChat(held, this.draftChat(input))) {
      this.spare.drop()
      return null
    }
    this.spare.take()
    this.hidden.delete(held.chat.id)
    this.sessions.set(held.session.key, held.session)
    this.warmed = held.session
    this.adopted = held.chat.id
    held.chat.createdAt = held.chat.updatedAt = Date.now()
    return held.chat
  }

  /** Closes every program started ahead of time: the window closed or hid, or the app is stopping. */
  coolWaiting(): void {
    this.spare.drop()
    this.warmed?.cool()
    this.warmed = null
  }

  private mayPrepare(chat: Chat, account: Account, text: string): boolean {
    if (!account.enabled || account.spawned || !['claude', 'chatgpt'].includes(account.provider) || account.effort === 'persistent' || text.startsWith('/')) return false
    if (!this.accounts.isReady(account.id) || this.accounts.limitedUntil(account.id)) return false
    if (chat.watchId || chat.shared || chat.imported || chat.recovery || chat.goal || chat.sessions[account.id]?.fork ||
      this.guard.gateFor(chat.id, account.id) || !exists(chat.cwd)) return false
    // Starting it runs the folder's own hooks and MCP servers: not before a message, unless sent once already.
    if (!this.startup.early(account.id, chat.cwd, account.provider)) return false
    // An effort the model does not have is said in the chat when the program is built: not while someone types.
    return !account.effort || effortAvailable(selectedModel(this.choices(account), account.model), account.effort)
  }

  /** The same shape Send would ask for, so the program made here is the one it uses. */
  private startProgram(session: AgentSession, text: string): boolean {
    const { chat, account } = session
    const plain = this.lead(chat)?.id === account.id && !this.ultraOf(chat)
    // A program only started ahead of time may still be swapped for the lighter one.
    const light = plain && this.settings.quickReplies !== false ? lightTurn(text, this.said(session, session.hasProgram && !session.prepared)) : null
    let run: RunSpec | undefined
    if (light === 'brief') {
      const choice = selectedModel(this.choices(account), account.model)
      run = { model: choice?.value ?? account.model, effort: account.effort ?? replyEffort(choice, account.effort), quick: true, briefReply: true }
    }
    const first = !chat.sessions[account.id]?.providerSessionId && !session.items.length
    const coding = light === 'follow' ? session.hasCodingRuntime
      : !run && plain && !!text && ((first && !!taskProfile(text).coding) || (session.hasCodingRuntime && this.staysCoding(chat, account, text)))
    if (first) this.leadStarts.first(chat, account, text, !run && plain && !!text)
    return session.prepare({ run, coding })
  }

  send(req: SendRequest): void {
    this.arriving(req, () => this.sendOne(req))
  }

  private sendOne(req: SendRequest): void {
    if (!req.scope && this.localProgress(req)) return
    const chat = this.need(req.chatId)
    this.guard.userSpoke(chat.id)
    if (this.wishing !== chat.id) this.spokeAt = this.wishWith.now?.() ?? Date.now()
    const account = this.accounts.get(req.to)
    if (!account) throw new Error('That teammate is no longer on the team.')
    if (account.spawned?.parallel) throw Error('Use Ask for changes in the task review or steer this worker while it is working.')
    const status = this.accounts.statuses.get(account.id)
    if (status?.state === 'signed-out') throw new Error(`${account.name} is signed out. Sign in under Accounts first.`)
    if (account.spawned?.gone) throw new Error(`${account.name} was sent home and no longer takes messages.`)
    let text = req.text.trim()
    const attachments = req.attachments || []
    if (!text && !attachments.length) return
    // The quiet time after Stop all mutes late reports from the stopped work, never the person's next request.
    this.quiet.delete(chat.id)
    // A message from a Live answers control (a choice, a form, a mini app's offer) was written by an
    // agent, which a web page it read could have steered. It is never read as one of the app's
    // commands and carries no way of working, goal or loop: it reaches the agent as plain words.
    // The one exception is the demo team, whose welcome chat offers its commands as choices.
    const control = req.fromControl === true
    // A choice from the local composer is never a command, recurring job or media grant.
    const scope = !control ? requestScope(req.scope) : undefined
    if (!control && req.scope && (!scope || !text || /^[/@]/.test(text) || req.work || req.goal || req.loop ||
      (req.mode && req.mode !== 'chat') || chat.ultra || chat.shared || chat.watchId || chat.recovery || chat.goal?.status === 'active' ||
      account.provider === 'operator' || account.spawned || this.lead(chat)?.id !== account.id))
      throw new Error('The chat changed. Choose the result again in Auto for a single message.')
    const noFilm = scopeFilm(scope) === null
    if (noFilm && (req.geminiReview || attachments.some(a => a.nativeVideoFor || a.nativeAudioFor)))
      throw new Error('Clear media approvals before choosing an answer or software work.')
    const demoCommand = control && !!this.host.trial && this.host.demo ? /^Chose:\s*(\/\S[\s\S]*)$/.exec(text) : null
    if (demoCommand) text = demoCommand[1].trim()
    const words = control && !demoCommand
    let mode = !words && req.mode && req.mode !== 'chat' ? req.mode : undefined
    let goalIn = words ? undefined : req.goal
    let loopIn = words ? undefined : req.loop
    // From GitHub opens in the window. A "/github" line is never passed to an agent, whoever sent it
    // (a phone sends commands as plain words, so this is checked before reading commands at all).
    if (/^\/github(\s|$)/i.test(text) && !attachments.length) {
      this.emit({ type: 'toast', level: 'info', text: 'From GitHub opens on the computer: start a new chat and choose From GitHub, or type /github in the message box.' })
      return
    }
    // The same for "/watch": a watch is made on the make-a-watch screen, never by passing the line to an agent.
    if (/^\/watch(\s|$)/i.test(text) && !attachments.length) {
      this.emit({ type: 'toast', level: 'info', text: 'A watch is made on the computer: type /watch in the message box, or open Home, Running.' })
      return
    }
    // "/side" that came some other way than through the window's own box (a phone, a schedule): asked beside the work, never in it.
    const aside = words ? null : /^\/side(?:\s+([\s\S]*))?$/i.exec(text)
    if (aside && !attachments.length) {
      const question = (aside[1] || '').trim()
      if (question) this.side.ask(chat.id, question)
      this.emit({ type: 'toast', level: 'info', text: question ? 'Asked on the side. The answer waits in the chat, under On the side.' : 'Type /side and your question.' })
      return
    }
    // The app's own commands, typed like any other message.
    const cmd = words ? null : parseCommand(text)
    if (cmd?.kind === 'goal-action') {
      void this.goalAction(chat.id, cmd.action)
      return
    }
    if (cmd?.kind === 'loop-stop') {
      if (!this.auto.stopLoops(chat)) this.emit({ type: 'toast', level: 'info', text: 'No loop is going in this chat.' })
      return
    }
    if (cmd?.kind === 'ultra') {
      const on = cmd.on ?? !chat.ultra
      this.setUltra(chat.id, on)
      this.emit({ type: 'toast', level: 'info', text: on ? 'Max is pinned. High effort and review can use more allowance.' : 'Max is unpinned.' })
      return
    }
    // A study: "/learn <topic>", or plain words that ask the team to learn something. The message goes to the agent
    // as the user wrote it, with a note on how to study ahead of it. Plain words are the user's own: never read out of an
    // agent's Live answers control, and never in a run nobody is watching (text a page wrote could start a study).
    let studying: string | null = null
    if (cmd?.kind === 'learn') {
      studying = cmd.topic
      text = `Learn ${cmd.topic}`
    } else if (!scope && mode !== 'direct' && !cmd && !words && !chat.watchId && !goalIn && !loopIn) studying = learnIntent(text)
    if (cmd?.kind === 'goal') {
      goalIn = { ...goalIn, text: cmd.text }
      text = cmd.text
    } else if (cmd?.kind === 'loop') {
      loopIn = { ...loopIn, prompt: cmd.prompt, every: cmd.every ?? loopIn?.every }
      text = cmd.prompt
    } else if (cmd?.kind === 'mode') {
      if (cmd.mode === 'chat' && chat.ultra && /^\/auto\s/i.test(text)) this.setUltra(chat.id, false)
      mode = cmd.mode === 'chat' ? undefined : cmd.mode
      text = cmd.text
    } else if (!words && /^\/(gocrazy|go-crazy)\s*$/i.test(text) && !attachments.length) {
      this.emit({ type: 'toast', level: 'info', text: chat.ultra ? 'Type /gocrazy and what you want, for example: /gocrazy design the landing page' : GOCRAZY_NEEDS_ULTRA })
      return
    } else if (!words && /^\/learn\s*$/i.test(text) && !attachments.length) {
      this.emit({ type: 'toast', level: 'info', text: 'Type /learn followed by a topic or the full YouTube channel link.' })
      return
    } else if (!words && /^\/(goal|loop)\s*$/i.test(text) && !attachments.length) {
      // The bare command: say where things stand, or how it is used.
      const g = chat.goal
      const loops = this.auto.loopsText(chat)
      const say = /goal/i.test(text)
        ? g
          ? `Goal (${g.status}): ${truncate(g.text, 120)}`
          : 'Type /goal and what done looks like, for example: /goal all tests pass and the build is green'
        : loops.startsWith('No loop')
          ? 'Type /loop, a pace if you want one, and what to do, for example: /loop 10m check whether the deploy is live'
          : loops
      this.emit({ type: 'toast', level: 'info', text: say })
      return
    }
    const channel = !scope && !control && !chat.watchId && !goalIn && !loopIn && (!cmd || cmd.kind === 'learn' || cmd.kind === 'mode')
      ? channelIntent(text) : undefined
    if (channel) studying = null
    // Go crazy is Ultra at full scale: it goes only while Ultra is on, or with a message sent in Ultra.
    // In the demo team, Go crazy turns Ultra on by itself: the point is to see it.
    if (mode === 'gocrazy' && !chat.ultra && this.host.trial) {
      this.setUltra(chat.id, true)
      this.emit({ type: 'toast', level: 'info', text: 'Max is pinned so Go crazy can run.' })
    }
    if (mode === 'gocrazy' && !chat.ultra && req.mode !== 'ultra') {
      this.emit({ type: 'toast', level: 'info', text: GOCRAZY_NEEDS_ULTRA })
      return
    }
    // Only an explicit send gets a launch. Goal follow-ups can inherit the mode.
    const launch = mode === 'gocrazy' && !control && !chat.watchId
    // While Ultra is on, a message sent with no other way of working goes in Ultra.
    if (!mode && chat.ultra && !loopIn) mode = 'ultra'
    // A goal that runs in Ultra or Go crazy keeps that way of working for what is said while it is open, unless another was chosen.
    const goalWay = !goalIn && !loopIn ? this.goalMode(chat) : null
    if (goalWay && (!mode || mode === 'ultra')) mode = goalWay
    // What the person pointed at in the page beside the chat goes with their words (src/main/preview/marks.ts).
    const spots = control ? '' : this.results.noteOf(req.marks)
    // What they set in live answers since they last wrote goes along too (src/shared/along.ts).
    const along = readAlong(req.along)
    const files = (attachments.length ? `\n\nAttached files:\n${attachments.map((a) => `- ${a.path}`).join('\n')}` : '') + (spots && `\n\n${spots}`) + alongNote(along)
    if (loopIn) {
      const prompt = videoContext(attachments, text) + (loopIn.prompt?.trim() || text) + files
      this.auto.addLoop(chat, { ...loopIn, prompt, to: loopIn.to || account.id })
      this.nameChat(chat, text)
      this.touch(chat, text, true)
      return
    }
    // The lead has run out, or is about to: the best placed teammate takes over first and gets the message.
    if (this.lead(chat)?.id === account.id) {
      const next = this.failover.beforeSend(chat, account)
      if (next && next.id !== account.id) return this.send({ ...req, to: next.id, text, mode, goal: goalIn })
    }
    // A goal is the lead's to carry, whoever the message box happened to point at.
    const goalLead = goalIn ? this.lead(chat) : null
    if (goalLead && goalLead.id !== account.id && this.accounts.statuses.get(goalLead.id)?.state !== 'signed-out') return this.send({ ...req, to: goalLead.id, text, mode, goal: goalIn })

    const session = this.session(chat, account)
    // A program started before this chat existed was built for its lead in Auto. Anything else: not used.
    if (this.adopted === chat.id) {
      this.adopted = null
      if (this.warmed && (this.warmed !== session || req.mode || req.scope)) {
        this.warmed.cool()
        this.warmed = null
      }
    }
    // "Finish this overnight": the work gets a goal, and is handed over with it (src/main/engine/resume.ts).
    const handing = !goalIn && !loopIn && !cmd && !words && !scope && !control && !studying && !channel && !chat.watchId && !chat.shared && this.engine.on && this.lead(chat)?.id === account.id && handsOver(text)
    if (handing && chat.goal?.status !== 'active') goalIn = { text }
    const mine = !control && !words && this.lead(chat)?.id === account.id && !this.guard.unattended(chat) && !goalIn && !loopIn && !scope && !cmd && !studying && !channel
    const ways = mine ? this.forks.ways.note(session, text, mode && !req.ways ? false : req.ways) : { text: '', asked: false }
    const eligible = !spots && !along.length && !ways.text && soloText(req) && !channel && !studying && !goalIn && !loopIn && !chat.watchId && !chat.shared &&
      !chat.goal && !chat.recovery && !chat.imported && !this.guard.gateFor(chat.id, account.id) &&
      account.provider !== 'operator' && account.effort !== 'persistent' && !text.startsWith('/')
    const simple = eligible && conversational(text)
    // A greeting, a short general question or a small follow-up in Auto needs no long thinking
    // (src/shared/simple.ts). It takes the short briefing, or stays with the program that is already
    // there, only lighter. Anything chosen by hand (a way of working, a model, an effort, Max) stays.
    const ease = !scope && !req.thorough && !req.first && !req.readyIn && eligible && !cmd && !mode && !session.busy && this.lead(chat)?.id === account.id &&
      !this.ultraOf(chat) && this.settings.quickReplies !== false ? lightTurn(text, this.said(session, session.hasProgram)) : null
    const automatic = ease === 'brief'
    const followUp = ease === 'follow'
    if (automatic) mode = 'quick'
    const answer = scope?.kind === 'answer'
    const quick = eligible && (mode === 'quick' || answer)
    const brief = answer || (quick && (simple || automatic))
    const item: Item = {
      id: uid('u'),
      kind: 'user',
      ts: Date.now(),
      text,
      direct: mode === 'direct' || quick || answer || scope?.solo || undefined,
      ...(scope ? { scope } : {}),
      attachments: attachments.length ? attachments.map(plainFile) : undefined,
      ...(spots ? { marks: req.marks } : {}),
      ...(along.length ? { along } : {}),
      ...(req.moves?.length ? { movedIn: req.moves } : {}),
      queued: session.busy,
      control: control || undefined,
      ...(control ? {} : req.foreign ? { foreign: req.foreign } : notTyped(text, req.typed)),
    }
    const access = !control && !chat.watchId ? this.videoAccess(chat, text, item as TypedRow) : undefined
    const media = this.mediaFor(session, req, !!(control || goalIn || loopIn || cmd || studying || chat.goal?.status === 'active'))
    const chatFiles = media.review ? attachments.filter(f => !media.review!.sources.some(s => s.path === f.path)) : attachments
    const reviewModel = !control && !goalIn ? this.reviewFor(chat, account, chatFiles, text) : undefined
    const heard = this.hearing(chat, account, chatFiles, text, { control, goal: !!goalIn, runModel: reviewModel?.value })
    const reviewNote = videoContext(chatFiles, text, reviewModel ? account.id : undefined, !!channel, scopeFilm(scope))
    let body = scopeNote(scope) + (reviewModel ? '' : reviewNote) + heard.note + (noFilm || channel || control || media.refused ? '' : this.videoLinkNote(chat, text, media.review)) + this.timeFor(chat, account, control ? undefined : req.readyIn, item) + text + files
    const images = [...attachments.filter((a) => a.kind === 'image').map((a) => a.path), ...(spots ? markPictures(req.marks!) : [])]
    // An older version the person brought back since this agent was last spoken to.
    const back = control ? '' : this.results.backNote(chat.id, session.items.findLast((i) => i.kind === 'user')?.ts || 0)
    if (back) body += `\n\n${back}`
    if (ways.text) {
      body = ways.text + body
      this.wants(session, 'three_versions')
    }
    const cut = chat.recovery
    const toLead = this.lead(chat)?.id === account.id
    if (channel || studying) this.wants(this.session(chat, account), 'channel_study')
    if (!control && req.typed) this.decide.heard(chat, req.typed)
    // Signal the accepted explicit send before recovery or provider startup.
    if (launch && this.settings.launchAnimation !== false) this.emit({ type: 'crazy-launch', chatId: chat.id })
    // The team was cut short and you say "continue": everything that was under way is picked up.
    if (!control && this.wishing !== chat.id) this.engine.spoke(chat.id)
    if (mode !== 'direct' && cut && toLead && !attachments.length && !goalIn && !control && text.length < 160 && CONTINUE.test(text)) {
      void this.resumeChat(chat.id, { said: { text: body, images, item } })
      this.touch(chat, text, true)
      return
    }
    if (!control) this.studies.movedOn(chat.id)
    // The user saying the work was wrong counts against the skills read for it (once for each read, within the last half hour).
    if (!words && CORRECTION.test(text)) this.tuner.corrected(chat.id)
    if (!words && CORRECTION.test(text)) this.skills.settle({ chatId: chat.id, since: Date.now() - 30 * 60_000, kind: 'corrected' })
    // Work: the person carries on with the latest job, from a Work move or with "continue". The lead is given the
    // app's record of that job (src/shared/work.ts): this chat's only, read now, never sent by itself.
    const record = !scope && !brief && toLead && !control && !goalIn && !loopIn && !cmd && !words ? this.workRecord(chat, session, req.work?.requestId, text) : ''
    if (record) {
      body = `${record}\n\n${body}`
      if (req.work) item.work = true
    } else if (!scope && !brief && !control && !goalIn && !loopIn && !cmd && !reviewModel) body = this.reviewOpenNote(session, text) + body
    // What they changed by hand since the team left it, and what that says about how they want things.
    const hand = control || brief ? null : this.byHand.noticed(chat)
    if (hand) body = handNote(hand) + body
    session.add(item)
    if (!control) this.sayNoted(chat, session)
    if (access) session.add(access)
    // What the app's own record holds for each approved full timeline clip, found now by the file's fingerprint.
    const nativeClips = reviewModel ? this.timelineClips(session, attachments, text, account.id, item.id) : undefined
    const changed = this.changedNotice(nativeClips, attachments)
    if (changed) session.add(changed)
    // Clips the person approved for native review that will not get it: said at once, never downgraded quietly.
    const refused = !reviewModel && attachments.some(f => f.nativeVideoFor) ? this.reviewRefused(chat, account, attachments, text, { control, goal: !!goalIn }) : ''
    if (refused) session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: refused })
    if (heard.refused) session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: heard.refused })
    if (media.refused) {
      session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text: media.refused })
      body = 'Gemini review unavailable. No media was sent to Gemini. Do not retry or upload to another service.\n\n' + body
    }
    // Ultra and Go crazy raise the chat's agent cap for as long as the lead works that way.
    // A quick question in the middle of a run does not cut the room its agents have.
    if (toLead) {
      if (mode === 'ultra' || mode === 'gocrazy') this.markUltra(chat, mode)
      else if (!this.tasksOf(chat.id).some((t) => t.status === 'running' || t.status === 'queued')) this.markUltra(chat, null)
      // A substantial Go crazy request is looked at once the lead's first reply ends: too few agents, and it is asked once more.
      // A wait that belonged to an earlier message is over either way.
      this.dropFloor(chat.id)
      if (mode === 'gocrazy' && !goalIn && !this.goalMode(chat) && !isSmallTalk(text)) this.floors.set(chat.id, { itemId: item.id, at: Date.now() })
      // What is known of the ChatGPT accounts' allowance is looked at again (it costs nothing), so an account that refilled is not passed over.
      if (!quick) this.freshen()
    }
    // What the request reads as (shared/taskfit.ts), from its words alone. The scripted team reads its turns word for word, so it gets none.
    const fit = !ways.asked && !scope && !req.first && !followUp && toLead && !words && !goalIn && !studying && !channel && (!mode || mode === 'ultra') && !text.startsWith('/') && (!this.host.demo || this.contextInDemo) ? taskProfile(text) : undefined
    if (!control && !scope && !goalIn && !studying && !chat.watchId && !cmd && !text.startsWith('/') && chat.goal?.status !== 'active') {
      const guess = this.pace.sent(chat, account.id, item.id, this.paceFeatures(chat, account, { text, fit, way: mode, files: attachments, box: !!req.readyIn }))
      // The person was told the same as they wrote: what matters most comes first.
      if (guess && toLead && isTight(guess, req.readyIn)) body = body.replace('\n</time-limit>', () => ` ${tightLead(guess)}\n</time-limit>`)
    }
    if (toLead) this.tuner.begin(chat.id)
    const plainAuto = !!fit && !mode && !attachments.length && !chat.goal && !cut && !chat.imported && !session.busy && !media.review
    const first = !chat.sessions[account.id]?.providerSessionId && session.items.length === 1
    const jsonOnly = plainAuto && first && jsonOnlyRequest(text)
    if (toLead && first) this.leadStarts.first(chat, account, text, plainAuto && !jsonOnly, fit)
    else if (toLead && !control) this.leadStarts.next(chat, text, !!goalIn || (!!mode && !['quick', 'direct', 'plan'].includes(mode)))
    // Start small and stay there across adjacent coding turns. Once the full
    // instructions are in history, switching back only invalidates the cache.
    const coding = plainAuto && ((first && !!fit.coding) || (session.hasCodingRuntime && this.staysCoding(chat, account, text)))
    // How the user wants this one handled comes right before their words.
    if (mode && !brief && (toLead || mode === 'direct' || mode === 'quick' || mode === 'plan')) {
      const ultra = mode === 'ultra' || mode === 'gocrazy'
      if (ultra && toLead) this.engine.warm(chat)
      body =
        modeNote(mode, {
          task: mode === 'ultra' ? fit : undefined,
          lead: toLead,
          team: this.teamOf(chat).length > 1,
          spawn: this.spawnRoom(chat, account) > 0,
          cap: ultra ? this.spawnRoom(chat, account) : undefined,
          models: ultra ? this.ultraTeam(chat) : undefined,
          depth: ultra ? this.maxDepth(chat) : undefined,
          mates: ultra && toLead ? this.branchMates(chat, true).map((a) => a.name) : undefined,
        }) + body
    }
    // Auto: an ordinary message to the lead. What it reads as, and the check that fits, go ahead of the user's words, which stay as written.
    else if (fit && toLead && !mode && !jsonOnly) {
      const told = this.methodsTold.get(session) || new Set<string>()
      const hands = this.teamOf(chat).length > 1 || this.spawnRoom(chat, account) > 0
      const shape = this.engine.shape(chat, text, fit, hands ? Math.max(this.spawnRoom(chat, account), this.teamOf(chat).filter((a) => !a.spawned).length - 1) : 0)
      const auto = autoNote(fit, { route: shape && routeOf(shape, taskRoute(fit, { hands })), split: shape?.kind === 'split' ? { parts: shape.parts.map((x) => x.name), mates: this.teamOf(chat).filter((a) => a.id !== account.id && !a.spawned?.gone && a.enabled).map((a) => a.name) } : undefined, team: this.teamOf(chat).length > 1, spawn: this.spawnRoom(chat, account) > 0, vault: this.vault?.exists ? this.settings.vaultNotes : null, browser: this.hands.abilities().browser, craft: craftOf(text, fit), told })
      if (auto.method) this.methodsTold.set(session, told.add(auto.method))
      body = this.engine.underway(chat) + auto.note + (first ? careNote(chat.leadOn) : '') + body
    }
    // A small follow-up goes without the team's notes: one line that it needs none.
    else if (followUp) body = LIGHT_NOTE + body
    if (req.thorough) body = THINK_NOTE + body
    if (req.first && toLead && !control && !text.startsWith('/')) body = FIRST_NOTE + body
    if (!toLead && !jsonOnly && !brief && !cmd && !text.startsWith('/')) body = this.memberNotes(session, text, true) + body
    // Substantial work while the lead's own account has clearly less left than a teammate's: that teammate does it.
    if (toLead && !jsonOnly && (!mode || mode === 'thorough' || mode === 'council' || mode === 'research')) {
      const big = mode ? true : !!fit && fit.size !== 'small' && !['answer', 'attempts'].includes(taskRoute(fit, { hands: true }))
      const plan = big && this.settings.parallelWork === true && !account.spawned && !this.ultraOf(chat) && !session.direct &&
        !this.guard.unattended(chat) && chat.worktrees !== false && this.settings.worktrees !== false && this.inRepo(chat.cwd)
      const spare = big && !plan ? this.spareFor(chat, account) : null
      if (spare) {
        body = spareNote(spare) + body
        this.engine.spared(chat.id, spare.mate)
      }
      if (plan) {
        body = 'For separate coding tasks in this repository use plan_parallel_work to let the person review ownership and sign-ins before any parallel assignment. Give each task distinct files and an acceptance check. Keep coupled work together. Never bypass a refusal with another method.\n\n' + body
      } else if (big && this.settings.idleAccounts && this.teamOf(chat).length > 1) {
        body = 'Use idle accounts is on. Keep coupled work with one owner. For an independent task use assign_task with to="auto" unless a particular account or model is required. If nobody is free, continue yourself.\n\n' + body
      }
    }
    if (channel && mode !== 'plan') body = channelNote(mode === 'quick' ? 'analyze' : channel, text) + body
    if (studying) body = studyNote({ topic: topicLine(studying), team: this.teamOf(chat).length > 1, spawn: this.spawnRoom(chat, account) > 0, lead: toLead }) + body
    // A goal set in Ultra or Go crazy keeps that way of working for every round (Goal.mode).
    if (goalIn && toLead) body = this.auto.setGoal(chat, { ...goalIn, text: goalIn.text?.trim() || text + files, mode: mode === 'ultra' || mode === 'gocrazy' ? mode : undefined }, false, [item.id]).intro + body
    if (handing) {
      this.handedIn.add(chat.id)
      body = `${awayNote(null)}\n\n${body}`
      void this.engine.api.jobHandOver(chat.id).finally(() => this.handedIn.delete(chat.id))
    }
    // A goal that was waiting on the user has its answer now.
    else if (toLead && !goalIn) body = this.auto.userSpoke(chat) + body
    if (toLead) this.repairs.userSpoke(chat, text, item.id)
    if (cut && toLead && !cut.told) {
      cut.told = true
      this.saveChats()
      const asked = askNote(this.session(chat, account).unfinished?.asks || [])
      body = `${this.recoveryNote(chat, false, asked ? [asked] : [])}\n\n${body}`
    }
    // A chat brought in from another app as a summary: the lead is told what was said, once.
    const imp = chat.imported
    if (imp && !imp.resumed && !imp.told && toLead) {
      imp.told = true
      this.saveChats()
      body = this.importDigest(session) + body
    }
    // An explicitly input-only request defers recall to the first normal message.
    // A greeting or thanks run light on its own is not a request either. A question stays one, however
    // light its run: a later "continue" must not reach past it to an older job.
    if (jsonOnly || (brief && (!automatic || simpleKind(text) === 'talk'))) item.inputOnly = true
    if (!item.inputOnly && toLead && !session.items.some((i) => i.kind === 'user' && i.id !== item.id && !i.inputOnly) && !text.startsWith('/')) body = this.recalledFor(chat, this.recall(text)) + body
    // The lead is known to be out of allowance: the message waits for the refill, or for whoever takes over, instead of failing.
    const dry = toLead && !goalIn ? this.accounts.limitedUntil(account.id) : null
    if (dry) {
      session.patch(item.id, { queued: true })
      this.holdDry(chat, account, { text: body, itemIds: [item.id], user: true }, dry)
      this.nameChat(chat, text)
      this.touch(chat, text, true)
      return
    }
    const pre = this.takeWaiting(chat, account)
    const leadIn = this.catchUp(chat, account) + pre.text
    const standalone = jsonOnly && !leadIn && body === text
    const tune = standalone && account.provider === 'chatgpt' && !account.effort &&
      this.settings.smartModels && this.settings.economy !== 'saver'
    const model = tune ? this.choices(account).find(m => account.model ? m.value === account.model : m.isDefault) : undefined
    const plan = standalone ? jsonPlan(text, model) : undefined
    const choice = quick && !leadIn ? selectedModel(this.choices(account), account.model) : undefined
    const light = quick && !leadIn ? {
      // Sent this way by the app itself, an effort the person chose stays theirs.
      model: choice?.value ?? account.model, effort: (automatic && account.effort) || replyEffort(choice, account.effort), quick, briefReply: brief,
      why: automatic ? 'Quick replies is on for simple messages' : 'Quick for this message',
    } : undefined
    // From here the folder's start-up files run for a message of the person's. Not for a quick reply or a
    // bare one: its program starts no MCP server, so the person has not seen what the folder's would do.
    if ((account.provider === 'claude' || account.provider === 'chatgpt') && !goalIn && !loopIn && !chat.watchId && !light?.briefReply && !jsonOnly) this.startup.sent(account.id, chat.cwd, account.provider)
    // A follow-up stays in the running conversation. Its effort goes down only where the model keeps
    // what it has read across the change: elsewhere the whole conversation would be read again.
    const lighter = followUp && !leadIn && !account.effort && account.provider === 'claude' &&
      (!chat.sessions[account.id]?.providerSessionId || keepsCacheAcrossEffort(session.state.model || account.model))
      ? replyEffort(selectedModel(this.choices(account), account.model), undefined) : undefined
    const projectRoot = this.host.projectSignals && !control && !leadIn && !jsonOnly && !cut && !media.review &&
      !attachments.length && !spots && !chat.shared && !chat.watchId && !chat.imported && !chat.goal &&
      account.provider !== 'operator' && !this.guard.gateFor(chat.id, account.id) &&
      path.resolve(chat.cwd) !== path.resolve(os.homedir()) && projectRequest(fit, text) ? chat.cwd : undefined
    // The likely places go with the same requests, and with those that come with a picture of the screen.
    const mapped = !control && !leadIn && !jsonOnly && !cut && !media.review && !chat.watchId &&
      attachments.every((a) => /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(a.path)) && !this.guard.gateFor(chat.id, account.id) && projectRequest(fit, text)
    session.enqueue({
      kind: 'user',
      study: studying ? this.studies.start({ chatId: chat.id, itemId: item.id, topic: topicLine(studying), lead: { id: account.id, name: account.name, provider: account.provider } }) : undefined,
      project: projectRoot ? { root: projectRoot, read: this.host.projectSignals! } : undefined,
      places: mapped ? this.placesFor(chat, account, item.id, text) : undefined,
      text: (plan?.hint || '') + leadIn + body,
      nativeVideoFor: reviewModel ? account.id : undefined,
      nativeVideoNote: reviewModel ? reviewNote : undefined,
      nativeTimeline: reviewModel ? timelinePaths(attachments, text, account.id) : undefined,
      nativeClips,
      mediaReview: media.review,
      audio: heard.audio,
      offline: !control && localSourcesOnly(text) || undefined,
      run: reviewModel ? { model: reviewModel.value, review: true, why: 'Native video review on the selected model' }
        : heard.audio ? { model: heard.audio.model, review: true, why: 'Listening to the attached sound on the selected model' } : light ?? plan?.run,
      liveText: !scope && account.provider === 'gemini' && !mode && !leadIn && !attachments.length && !control &&
        !req.work && !goalIn && !loopIn && !studying && !cmd && !standalone && !record,
      jsonOnly: standalone,
      // A follow-up keeps the briefing it has: another one would start the program again.
      coding: (followUp ? session.hasCodingRuntime : coding && !jsonOnly) && !leadIn,
      liveEffort: lighter,
      eased: ease && !leadIn ? simpleKind(text) ?? undefined : undefined,
      images,
      origin: { kind: 'human' },
      itemIds: [...pre.itemIds, item.id],
      parts: leadIn ? [{ text: leadIn, itemIds: pre.itemIds }, { text: body, itemIds: [item.id], user: true, images }] : undefined,
    })

    this.nameChat(chat, text, quick)
    this.touch(chat, text, true)
  }

  /** A new chat is named after the first real thing said in it. */
  private nameChat(chat: Chat, text: string, localOnly = false): void {
    const first = chat.title === NEW_TITLE && !chat.titleLocked
    // A typed command says nothing about what the chat is about; wait for a real message.
    if (first && text && !text.startsWith('/')) {
      // The sidebar has two lines. Keep a useful first line when smart titles
      // are off or unavailable, without splitting a Unicode surrogate pair.
      const firstLine = text.trim().split('\n')[0].replace(/\s+/g, ' ')
      const chars = Array.from(firstLine)
      chat.title = chars.length > 72 ? chars.slice(0, 71).join('').trimEnd() + '…' : firstLine
      if (!localOnly && this.settings.smartTitles && !this.host.demo) void this.smartTitle(chat, text)
    }
  }

  // ----- goals and loops -----

  /** Why an agent cannot take a turn right now, and when it can again if that is known. */
  private unavailable(a: Account): { why: string; until?: number } | null {
    if (!a.spawned && !a.enabled) return { why: `${a.name} is switched off.` }
    if (this.accounts.statuses.get(a.id)?.state === 'signed-out') return { why: `${a.name} is signed out.` }
    const until = this.accounts.limitedUntil(a.id)
    return until ? { why: `Waiting for ${a.name}'s allowance to refill`, until } : null
  }

  /** News the user should not miss: a notification when the window is not in front, a line in it when it is. */
  private tell(title: string, body: string, chat: Chat, accountId?: string): void {
    if (this.hushed(chat)) return
    if (this.host.isFocused()) this.emit({ type: 'toast', level: 'info', text: body ? `${title}: ${body}` : title })
    else if (this.settings.notifications) this.host.notify(title, body || chat.title, { chatId: chat.id, accountId })
  }

  /**
   * One answer from a model that knows nothing of the chat: a check, a rewrite, a title.
   * `model` is 'sonnet' for something that takes judgment, otherwise the lightest there is.
   * A Claude account answers when the team has one free; otherwise a ChatGPT account does, on
   * the model of the same weight, so a team of ChatGPT accounts alone lacks none of this.
   */
  private async askLight(system: string, prompt: string, o: { model?: string; cwd?: string; timeoutMs?: number; signal?: AbortSignal; account?: Account; avoid?: string; picked?: (a: Account, model: string | undefined) => void; cost?: (usd: number) => void } = {}): Promise<string> {
    // `avoid`: another account than this one when there is one (a second try).
    const ok = (a: Account): boolean => (a.provider === 'claude' || a.provider === 'chatgpt') && this.accounts.isReady(a.id) && !this.accounts.limitedUntil(a.id) && a.id !== o.avoid
    const lead = this.lead()
    // Whoever has the most to spare pays for it, so the lead's allowance goes on the work.
    const spare = (provider: Account['provider']): Account | undefined =>
      this.accounts.accounts.filter((a) => a.provider === provider && ok(a) && a.id !== lead?.id).sort((a, b) => spendScore(budgetOf(this.accounts.usage.get(a.id))) - spendScore(budgetOf(this.accounts.usage.get(b.id))))[0]
    const mine = (provider: Account['provider']): Account | undefined => (lead && lead.provider === provider && ok(lead) ? lead : undefined)
    // An unattended look (memory with receipts) is told which account the gate allows.
    let pick = o.account && ok(o.account) ? o.account : spare('claude') || mine('claude') || spare('chatgpt') || mine('chatgpt')
    if (!pick && o.avoid) {
      // No other account is free: the one to avoid answers after all.
      const again = this.accounts.get(o.avoid)
      if (again && (again.provider === 'claude' || again.provider === 'chatgpt') && this.accounts.isReady(again.id) && !this.accounts.limitedUntil(again.id)) pick = again
    }
    if (!pick) throw new Error('No account is free to ask.')
    const cwd = o.cwd && exists(o.cwd) ? o.cwd : this.dataDir
    if (pick.provider === 'claude') {
      o.picked?.(pick, o.model)
      return askClaudeOnce({ configDir: pick.configDir, cwd, executable: findClaude(this.settings.claudePath), system, prompt, model: o.model, timeoutMs: o.timeoutMs, signal: o.signal, cost: o.cost })
    }
    // Judgment goes to the everyday model (Sol); everything else to the fastest (Luna).
    const model = this.modelAt(pick, o.model === 'sonnet' ? 'strong' : 'light')?.value
    // Without a light model to ask, a title or a rewrite is not worth a turn of the account's main one.
    if (!model && o.model !== 'sonnet') throw new Error('This account has no light model to ask.')
    o.picked?.(pick, model)
    return askCodexOnce({ configDir: pick.configDir, cwd, executable: findCodex(), system, prompt, model, timeoutMs: o.timeoutMs, signal: o.signal })
  }

  /**
   * One look of a watch: a short, tool-less answer from the cheapest model of the account the
   * gate picked (Haiku, or the account's light ChatGPT model), with no history. The demo answers by script.
   */
  private async watchAsk(accountId: string, system: string, prompt: string, signal: AbortSignal): Promise<{ text: string; model?: string }> {
    const asked = this.accounts.get(accountId)?.provider
    if (asked && attendedOnly(asked)) throw new Error(`${PROVIDER_NAMES[asked]} is unavailable for unattended checks.`)
    if (this.host.demo) {
      await new Promise((r) => setTimeout(r, demoTime(400, true)))
      if (signal.aborted) throw new Error('Cancelled.')
      return { text: this.played.demoWatchAnswer(prompt), model: 'demo light model' }
    }
    const a = this.accounts.get(accountId)
    if (!a) throw new Error('That account is not there any more.')
    if (a.provider === 'claude') return { text: await askClaudeOnce({ configDir: a.configDir, cwd: this.dataDir, executable: findClaude(this.settings.claudePath), system, prompt, model: 'haiku', timeoutMs: WATCH_RUN_MS, signal }), model: 'haiku' }
    const m = this.modelAt(a, 'light')
    if (!m) throw new Error(`${a.name} has no light model for unattended looks.`)
    return { text: await askCodexOnce({ configDir: a.configDir, cwd: this.dataDir, executable: findCodex(), system, prompt, model: m.value, timeoutMs: WATCH_RUN_MS, signal }), model: m.value }
  }

  /** "Keep this as a button" under a finished job: its agent hands over the steps, in a turn of its own. */
  keepButton(o: { chatId: string; accountId: string; turnId: string; replaces?: string }): { ok: true; id: string } | { ok: false; why: string } {
    const chat = this.need(o.chatId)
    if (this.guard.unattended(chat)) return { ok: false, why: 'Nobody is watching this chat, so no button is made in it.' }
    return this.buttons.keep({ chatId: chat.id, agentId: o.accountId, turnId: o.turnId, cwd: chat.cwd, name: chat.title, replaces: o.replaces })
  }

  /** What a finished job could be kept up to date from: what it read and what it made. Null where there is nothing. */
  stayOffer(o: { chatId: string; turnId: string; made: string[] }): { reads: StaySource[]; made: string[] } | null {
    const chat = this.need(o.chatId)
    return this.guard.unattended(chat) ? null : stayFrom(this.sessionsOf(chat.id).flatMap((s) => s.items), o.turnId, chat.cwd, o.made)
  }

  keepCurrent(o: { chatId: string; accountId: string; turnId: string; made: string[] }): { ok: true; id: string } | { ok: false; why: string } {
    const from = this.stayOffer(o)
    if (!from) return { ok: false, why: 'What it was made from is not known any more.' }
    return this.stay.keep({ chatId: o.chatId, agentId: o.accountId, turnId: o.turnId, cwd: this.need(o.chatId).cwd, ...from })
  }

  /** A finding handed to the team: a new chat in Verified, with a goal kept small (3 rounds, 30 minutes). */
  /** A team chat that a watch started is still working: its goal is open, a task is out, or someone in it has a turn under way or lined up. */
  private watchTeamBusy(): boolean {
    return [...this.chats.values()].some(c => c.watchId && (
      c.goal?.status === 'active' || this.tasksOf(c.id).some(t => t.status === 'running' || t.status === 'queued') ||
      [...this.sessions.values()].some(s => s.chat.id === c.id && (s.busy || s.state.queued))))
  }

  private async watchHand(w: Watch, title: string, body: string, accountId: string): Promise<string | undefined> {
    const lead = this.accounts.get(accountId)
    if (!lead || attendedOnly(lead.provider) || !this.accounts.isReady(accountId) || this.unavailable(lead)) return
    if (this.watchTeamBusy()) return
    const chat = this.createChat({ cwd: w.cwd || null, title: truncate(`${w.name}: ${title}`, 80) })
    chat.watchId = w.id
    chat.leadId = lead.id
    this.saveChats()
    this.emit({ type: 'chat', chat })
    // What a watch found was written by other people (a page, an issue, a changed file), so the run starts out as one that has read untrusted content.
    this.guard.begin(chat.id, { untrusted: watchSource(w.trigger) || undefined })
    this.send({
      chatId: chat.id,
      to: lead.id,
      text: `${title}\n\n${body}\n\nFound by the watch "${w.name}" (${triggerLine(w.trigger)}). Look into it and do what it needs, and check the result. Nothing goes out (no push, no posts, no messages to anyone) unless the user says so in this chat.`,
      mode: 'thorough',
      goal: { text: title, maxRounds: 3, minutes: 30, check: 'fresh' },
    })
    return chat.id
  }

  /** The accounts as the watches' caps see them: ready or not, and the share of their allowance left. */
  /** The accounts as the guard's gate sees them: whether each may take work, and how much of its allowance is left. */
  private guardAccounts(): PickAccount[] {
    const left = (w?: { utilization?: number } | null): number | undefined => (typeof w?.utilization === 'number' ? Math.max(0, Math.round((1 - w.utilization) * 100)) : undefined)
    return this.accounts.accounts.filter((a): a is Account & { provider: 'claude' | 'chatgpt' } => a.provider === 'claude' || a.provider === 'chatgpt').map((a) => {
      const u = this.accounts.usage.get(a.id)
      const state = this.accounts.supply(a.id).state
      const why = !a.enabled ? 'is switched off' : !this.accounts.isReady(a.id) ? 'is not signed in' : this.accounts.limitedUntil(a.id) || state === 'out' ? 'has no allowance left' : state === 'low' ? 'is running low' : undefined
      return { id: a.id, name: a.name, provider: a.provider, usable: !why, unusable: why, sessionLeft: left(u?.session), weekLeft: left(u?.weekly) }
    })
  }

  private watchAccounts(): GateAccount[] {
    return this.accounts.accounts
      // Unattended watches never get the Operator.
      .filter((a) => a.enabled && (a.provider === 'claude' || a.provider === 'chatgpt'))
      .map((a) => {
        const u = this.accounts.usage.get(a.id)
        const used = Math.max(u?.session?.utilization ?? 0, u?.weekly?.utilization ?? 0)
        const state = this.accounts.supply(a.id).state
        const left = state === 'out' ? 0 : u ? Math.max(0, Math.round((1 - used) * 100)) : null
        return { id: a.id, provider: a.provider, ready: this.accounts.isReady(a.id) && !this.accounts.limitedUntil(a.id), left: state === 'low' && left !== null ? Math.min(left, 10) : left }
      })
  }

  /** A loop's run: the model chosen for the loop, else a mid-sized one (Sonnet, Sol) rather than the agent's strongest. */
  loopRun(a: Account, model?: string | null): RunSpec | undefined {
    if (model) {
      const how = this.runFor(a, model)
      return typeof how === 'string' ? undefined : how.run
    }
    // Someone set this agent's model themselves: that stands.
    if (a.model) return undefined
    const m = this.modelAt(a, a.provider === 'claude' ? 'mid' : 'strong')
    return m ? { model: m.value, why: `${m.label}. A loop's runs use a mid-sized model, to spare the strongest one` } : undefined
  }

  /** Sets the chat's goal and puts the lead to work on it; null takes the goal off the chat. */
  async setGoal(chatId: string, input: GoalInput | null): Promise<Chat> {
    const chat = this.need(chatId)
    if (!input) {
      await this.auto.goalAction(chat, 'clear')
      return chat
    }
    const lead = this.lead(chat)
    if (!lead) throw new Error('Add an account before setting a goal.')
    if (!input.text?.trim()) throw new Error('Say what the goal is.')
    this.send({ chatId, to: lead.id, text: input.text, goal: input })
    return chat
  }

  async goalAction(chatId: string, action: GoalAction | 'clear'): Promise<Chat> {
    const chat = this.need(chatId)
    if (!chat.goal) this.emit({ type: 'toast', level: 'info', text: 'This chat has no goal.' })
    else {
      const kept = chat.goal.mode
      await this.auto.goalAction(chat, action)
      // A goal stopped by hand ends the Ultra or Go crazy run it kept going.
      if ((action === 'stop' || action === 'clear') && (kept === 'ultra' || kept === 'gocrazy')) this.markUltra(chat, null)
    }
    return chat
  }

  /** Turns the chat's Ultra on or off. It stays as set until changed; off also ends a Go crazy run's raised cap. */
  setUltra(chatId: string, on: boolean): Chat {
    const chat = this.need(chatId)
    const before = this.ultraOf(chat)
    if (on) chat.ultra = true
    else {
      delete chat.ultra
      this.ultraRun.delete(chat.id)
    }
    // The lead's model and effort follow: full power in Ultra, the usual choice out of it.
    const lead = this.lead(chat)
    if (lead && before !== this.ultraOf(chat) && this.sessions.has(`${chat.id}:${lead.id}`)) this.session(chat, lead).recycle()
    this.syncCrazy(chat)
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return chat
  }

  addLoop(chatId: string, input: LoopInput): Chat {
    const chat = this.need(chatId)
    this.auto.addLoop(chat, { ...input, prompt: String(input?.prompt || '') })
    this.nameChat(chat, String(input?.prompt || ''))
    this.touch(chat)
    return chat
  }

  updateLoop(chatId: string, loopId: string, patch: Partial<Pick<Loop, 'prompt' | 'every' | 'maxRuns' | 'until'>> & { status?: 'active' | 'paused' }): Chat {
    const chat = this.need(chatId)
    this.auto.updateLoop(chat, String(loopId), patch || {})
    return chat
  }

  removeLoop(chatId: string, loopId: string): Chat {
    const chat = this.need(chatId)
    this.auto.removeLoop(chat, String(loopId))
    return chat
  }

  runLoop(chatId: string, loopId: string): void {
    this.auto.runLoop(this.need(chatId), String(loopId))
  }

  /**
   * Rewrites a rough message into a clear one without changing what it asks for. Comes back
   * unchanged when there is nobody to ask or the answer is not usable.
   */
  async enhance(text: string, chatId?: string | null): Promise<string> {
    const raw = String(text || '').trim()
    if (raw.length < 8 || raw.startsWith('/')) return raw
    if (this.host.demo) {
      await new Promise((r) => setTimeout(r, 700))
      const s = raw.replace(/\s+/g, ' ')
      return `${s[0].toUpperCase()}${s.slice(1).replace(/[.!?]*$/, '')}.\n\nDone when: it works end to end, you have run it and looked at the result yourself, and anything you could not check is listed.`
    }
    const chat = chatId ? this.chats.get(chatId) : undefined
    // What the chat is about helps read a vague message the right way; it is not to be repeated back.
    const about = chat && chat.title !== NEW_TITLE ? `\n\n(Only to help you read it, never to be mentioned: the conversation so far is titled "${chat.title}".)` : ''
    try {
      const out = (await this.askLight(ENHANCE_SYSTEM, `The message to improve:\n<<<\n${truncate(raw, 6000)}\n>>>${about}`, { model: 'sonnet', timeoutMs: 30_000 }))
        .replace(/^<<<\s*|\s*>>>$/g, '')
        .replace(/^["\u201c]|["\u201d]$/g, '')
        .trim()
      // An answer that is empty, or has turned a line into an essay, is not an improvement.
      if (!out || out.length > Math.max(900, raw.length * 4)) return raw
      return out
    } catch {
      return raw
    }
  }

  private async smartTitle(chat: Chat, firstMessage: string): Promise<void> {
    try {
      const raw = await this.askLight(TITLE_SYSTEM, `The conversation starts with this message:\n\n${truncate(firstMessage, 1500)}`, { timeoutMs: 45_000 })
      const title = raw.split('\n')[0].replace(/^["'“”]+|["'“”.]+$/g, '').trim()
      if (!title || title.length > 60 || chat.titleLocked || !this.chats.has(chat.id)) return
      chat.title = title
      this.saveChats()
      this.emit({ type: 'chat', chat })
    } catch {
      /* the first-line title stays */
    }
  }

  async stop(chatId: string, accountId?: string): Promise<void> {
    // On disk before anything is ended: whatever happens next, it stays stopped.
    this.engine.stop(chatId, accountId)
    for (const [id, r] of this.awaitingBrief) {
      if (r.chatId === chatId && (!accountId || id === accountId || r.by === accountId)) this.awaitingBrief.delete(id)
    }
    this.dropAsks(chatId, accountId)
    const targets = this.sessionsOf(chatId).filter((s) => !accountId || s.account.id === accountId)
    const quiet = Symbol('stop')
    if (!accountId) this.quiet.set(chatId, quiet)
    // An unattended run is stopped for good: nothing reaches it again until the user speaks, and its open approvals are taken back.
    if (!accountId) this.guard.halt(chatId)
    // A Go crazy follow-up that was still due is not sent after Stop.
    if (!accountId || this.lead(this.chats.get(chatId))?.id === accountId) {
      this.floors.delete(chatId)
      clearTimeout(this.floorTimers.get(chatId))
      this.floorTimers.delete(chatId)
    }
    const stopped = this.chats.get(chatId)
    // Record the whole stop before any individual cancellation can reach the screen.
    if (!accountId && stopped?.protectedHistory) this.stopProtectedBatch(stopped)
    // The goal is paused here, whatever the lead is doing, and a stop of the whole chat holds its loops too.
    if (stopped) this.auto.userStopped(stopped, accountId)
    if (stopped) this.repairs.userStopped(stopped, accountId)
    if (stopped && accountId && this.lead(stopped)?.id === accountId) this.clockwork.halted(chatId)
    // Stopping the lead in the middle of a reply also takes back what that reply set off: the
    // tasks it handed out since it began, and whatever those agents handed on. A swarm left
    // running behind a stopped lead would spend allowance on work nobody is waiting for.
    const lead = stopped ? this.lead(stopped) : null
    const leadSession = lead && accountId === lead.id ? this.sessions.get(`${chatId}:${lead.id}`) : undefined
    const since = leadSession?.busy ? leadSession.state.turnStartedAt : undefined
    if (stopped && lead && since) {
      const open = this.tasksOf(chatId).filter((t) => t.status === 'queued' || t.status === 'running')
      const back = open.filter((t) => t.from === lead.id && t.createdAt >= since - 500)
      for (let grew = true; grew; ) {
        grew = false
        for (const t of open) {
          // A task handed on by someone who is at work on a task being taken back, since they began it.
          // A helper started earlier, for an older task of theirs, is not this reply's doing.
          if (back.includes(t) || !back.some((b) => b.to === t.from && !!b.startedAt && t.createdAt >= b.startedAt)) continue
          back.push(t)
          grew = true
        }
      }
      if (back.length) {
        for (const t of back) this.takenBack.add(`${chatId}:${t.id}`)
        // Tasks lined up behind one of these fall with it; they are part of the same reply.
        for (const t of open) if (!back.includes(t) && t.waitingOn?.some((id) => back.some((b) => b.id === id))) this.takenBack.add(`${chatId}:${t.id}`)
        for (const t of back) {
          // Cancelling one can already have closed another that waited on it.
          if (t.status !== 'queued' && t.status !== 'running') continue
          const to = this.accounts.get(t.to)
          const s = to ? this.sessions.get(`${chatId}:${to.id}`) : undefined
          if (t.status === 'queued') {
            s?.dequeueTask(t.id)
            this.setTask(t, 'cancelled', `Cancelled when you stopped ${lead.name}.`)
          } else if (t.holding || !s || s.currentTaskId !== t.id) {
            t.holding = false
            this.setTask(t, 'cancelled', `Stopped when you stopped ${lead.name}.`)
          } else {
            // Its ending is not news for a lead that was just told to stop: this one task is muted, however long it takes to end.
            this.stoppedBy.set(`${chatId}:${t.id}`, 'you')
            if (!targets.includes(s)) targets.push(s)
          }
        }
        leadSession?.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `Stopped, and took back the ${back.length === 1 ? 'task' : `${back.length} tasks`} this reply had handed out.` })
      }
    }
    try {
      for (const t of this.tasksOf(chatId)) {
        if (accountId && t.to !== accountId) continue
        if (t.status === 'queued') this.setTask(t, 'cancelled', 'Cancelled before it started.')
        // A task whose owner is waiting on agents of their own has no reply in progress to stop, so it is closed here.
        else if (t.status === 'running' && t.holding) {
          t.holding = false
          this.setTask(t, 'cancelled', 'Stopped by the user before it finished.')
        }
        // A whole chat was stopped: a task that takes its time to end does not report back and set the team off again.
        else if (t.status === 'running' && !accountId) {
          const owner = this.sessions.get(`${chatId}:${t.to}`)
          // Nobody's reply is on it (its agent is gone, or busy with something else): nothing would ever end it, so it ends here.
          if (!owner || owner.currentTaskId !== t.id) this.setTask(t, 'cancelled', 'Stopped by the user before it finished.')
          else this.stoppedBy.set(`${chatId}:${t.id}`, 'you')
        }
      }
      for (const s of targets) this.quietWaiting(s)
      for (const s of targets) this.hands.release(s)
      // Whom the person stopped is not woken again for a report: it stands in their conversation, or comes with the next thing they get.
      for (const t of this.tasksOf(chatId)) if (t.from === accountId || targets.some((s) => s.account.id === t.from)) this.nobodyToTell(t)
      await Promise.all(targets.map((s) => s.stop()))
    } finally {
      this.studies.stopped(chatId)
      if (!accountId) this.clockwork.stopped(chatId)
      if (!accountId) this.pace.stopped(chatId)
      // Late reports from the stopped work stay muted a little longer; a later Stop all keeps its own time.
      if (!accountId) setTimeout(() => {
        if (this.quiet.get(chatId) === quiet) this.quiet.delete(chatId)
      }, 4000)
    }
  }

  /** A fresh program gets a new address. The previous one loses access to the team's tools. */
  letGo(session: AgentSession): void {
    this.toolServer.unregister(session.key)
  }

  /** Keep held notes for the next turn and mark the person's held messages as unsent. */
  private quietWaiting(s: AgentSession): void {
    clearTimeout(this.waitTimers.get(s.key))
    this.waitTimers.delete(s.key)
    this.waitDue.delete(s.key)
    const list = this.waiting.get(s.key)
    if (!list?.length) return
    const keep = list.filter((w) => !w.user)
    for (const w of list) if (w.user) for (const id of w.itemIds) {
      const row = s.items.find((i) => i.id === id)
      if (row?.kind === 'user' && !row.withdrawn) s.patch(id, { queued: false, unsent: true })
    }
    if (keep.length) this.waiting.set(s.key, keep)
    else this.waiting.delete(s.key)
    s.flush()
  }

  // ----- picking up after the app closed in the middle of work -----

  /**
   * Looks for chats whose team was working when the app last closed (cleanly or not) and
   * marks what was cut short, so it can be picked up with one click or by saying "continue".
   */
  /** What this start found cut short, by chat: the tasks that were under way and the agents mid-turn (not older cuts). */
  private cutNow = new Map<string, { tasks: string[]; agents: string[]; at: number }>()

  private recover(): void {
    // A put-back the app did not live to finish is finished now, not when the way back is next asked for.
    if (fs.existsSync(path.join(this.dataDir, 'undo', 'journal.json'))) void this.undo
    // Copies kept long enough go at every start, once the app has settled; all of them when it is off.
    if (fs.existsSync(path.join(this.dataDir, 'undo'))) setTimeout(() => { if (!this.closing) void this.undo.begin() }, this.settings.keepUndo === false ? 0 : 15_000).unref?.()
    const listed = readJson<Record<string, string[]>>(this.file('running.json'), {})
    const ids = new Set(Object.keys(listed))
    const recent = Date.now() - 3 * 86400e3
    const cut = new Map<string, string[]>()
    for (const chat of this.chats.values()) {
      if (chat.updatedAt < recent && !ids.has(chat.id) && !chat.protectedHistory) continue
      const file = path.join(this.dataDir, 'chats', chat.id, 'tasks.json')
      const raw = this.handoffStore.read(file, chat.id)
      if (this.handoffStore.blocked(file)) {
        ids.delete(chat.id)
        const lead = this.lead(chat)
        if (lead) {
          const owner = this.session(chat, lead)
          const text = this.handoffWarning
          if (!owner.items.some(i => i.kind === 'notice' && i.text === text)) {
            owner.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', text })
            owner.flush()
          }
        }
        continue
      }
      const live = raw.filter((t) => t.status === 'running' || t.status === 'queued' ||
        (t.status === 'interrupted' && !t.recoveryDismissed && (t.handoff || chat.recovery?.tasks.includes(t.id)))).map((t) => t.id)
      if (chat.protectedHistory) {
        if (raw.some(t => t.handoff?.pendingReport)) this.restoreReports(chat)
        // A refused first write may have left a notice in memory. Never offer to
        // restart an operation that was not recorded, finished or was dismissed.
        if (chat.recovery?.tasks.length) {
          const keep = chat.recovery.tasks.filter(t => live.includes(t))
          if (keep.length !== chat.recovery.tasks.length) {
            if (keep.length || chat.recovery.agents.length) chat.recovery.tasks = keep
            else {
              chat.recovery = null
              const lead = this.lead(chat)
              if (lead) {
                const owner = this.session(chat, lead)
                for (const item of owner.items) if (item.kind === 'notice' && item.action?.kind === 'resume' && !item.action.done) {
                  owner.patch(item.id, { action: { ...item.action, done: true } })
                }
                owner.flush()
              }
            }
          }
        }
      }
      if (live.length) {
        ids.add(chat.id)
        cut.set(chat.id, live)
      }
    }
    for (const id of ids) {
      const chat = this.chats.get(id)
      if (!chat) continue
      // Keep the on-disk running markers until the replacement recovery
      // record is durable, even for task-only chats without a lead turn.
      this.loadTasks(id, true)
      const sessions = this.openChat(id) && this.sessionsOf(id)
      const agents = sessions.filter((x) => x.unfinished).map((x) => x.account.id)
      const tasks = cut.get(id) || []
      if (!tasks.length && !agents.length) continue
      // Cut at this start, as against a cut the user was already offered and left alone: an agent's unfinished
      // tail stays in its transcript until it is dealt with, so what the standing offer already lists is not new.
      const newTasks = tasks.filter((t) => !chat.recovery?.tasks.includes(t))
      const newAgents = agents.filter((a) => !chat.recovery?.agents.includes(a))
      if (newTasks.length || newAgents.length) this.cutNow.set(id, { tasks: newTasks, agents: newAgents, at: chat.updatedAt })
      // A chat that was already waiting to be picked up keeps its one offer.
      chat.recovery = { at: chat.recovery?.at || chat.updatedAt, tasks: [...new Set([...(chat.recovery?.tasks || []), ...tasks])], agents: [...new Set([...(chat.recovery?.agents || []), ...agents])] }
      const lead = this.lead(chat)
      if (lead) {
        const owner = this.session(chat, lead)
        // What the person was being asked when it closed. It can be read, never answered: nobody waits on it now.
        const asks = sessions.flatMap((x) => (x.unfinished?.asks || []).map((i) => askLeft(i, x.account.id)))
        // The offer may already have reached disk just before an earlier exit.
        const standing = owner.items.find(i => i.kind === 'notice' && i.action?.kind === 'resume' && !i.action.done)
        if (standing) {
          if (standing.kind === 'notice' && standing.action?.kind === 'resume' && asks.length !== (standing.action.asks?.length || 0)) {
            owner.patch(standing.id, { action: { ...standing.action, asks } })
            owner.flush()
          }
          continue
        }
        const n = chat.recovery.tasks.length
        const asked = askSummary(asks, (id) => this.accounts.get(id)?.name || 'An agent')
        const waited = new Set(asks.filter((a) => a.when === 'waiting').map((a) => a.who))
        const mid = sessions.filter((x) => x.unfinished?.worked && !waited.has(x.account.id)).map((x) => x.account.name)
        const what = [n ? `${n} ${n === 1 ? 'task was' : 'tasks were'} cut short` : '', mid.length ? `${mid.join(' and ')} ${mid.length === 1 ? 'was' : 'were'} in the middle of working` : ''].filter(Boolean).join(', and ')
        owner.add({
          id: uid('n'),
          kind: 'notice',
          ts: Date.now(),
          level: 'warn',
          text: this.tasksOf(id).some(t => t.handoff && tasks.includes(t.id))
            ? 'Protected assignments paused. Check files and any external jobs before you choose Continue. A stopped process may have already made changes.'
            : asked
              ? `${asked}.${what ? ` ${what[0].toUpperCase()}${what.slice(1)}.` : ''} Continue, and the work goes on from the saved conversation. You are asked again if it is still needed.`
              : `This chat has unfinished work${what ? `. ${what[0].toUpperCase()}${what.slice(1)}` : ''}. Continue to pick up from the saved conversation.`,
          action: { kind: 'resume', ...(asks.length ? { asks } : {}) },
        })
        owner.flush()
      }
    }
    // Do not consume the recovery marker until both the offer and the chat
    // index have reached disk. A second crash at startup must keep Continue.
    this.saveChats()
    if (ids.size) this.saveChats.flush()
    if (cut.size) {
      const saved = new Map(readJson<Chat[]>(this.file('chats.json'), []).map(c => [c.id, new Set(c.recovery?.tasks)]))
      for (const [id, tasks] of cut) {
        if (tasks.every(t => saved.get(id)?.has(t))) {
          this.handoffStore.snapshot(path.join(this.dataDir, 'chats', id, 'tasks.json'), this.tasksOf(id))
        }
      }
    }
    writeJson(this.file('running.json'), {})
  }

  /** What Work is worked out from, for a chat, as the engine has it (the window has the same from its store). */
  private workInput(chat: Chat, lead: AgentSession, evidence: Evidence | null): WorkInput {
    const sessions = this.sessionsOf(chat.id)
    const tasks = this.tasksOf(chat.id)
    const names: Record<string, string> = {}
    for (const id of new Set([...sessions.map((x) => x.account.id), ...tasks.flatMap((t) => [t.to, t.from])])) {
      const a = this.accounts.get(id)
      if (a) names[id] = a.name
    }
    const review = openReview(this.reviewRecords(chat.id))
    return {
      ...(review ? { review: { accountId: review.by, itemId: review.id, ts: review.ts, open: review.open } } : {}),
      cwd: chat.cwd, names, leadId: lead.account.id, lead: lead.items, tasks,
      // The rest of this chat's transcripts (never another chat's): a lead that took over finds the job there.
      others: sessions.filter((x) => x !== lead).map((x) => ({ accountId: x.account.id, items: x.items })),
      agents: sessions.map((x) => ({ accountId: x.account.id, phase: x.state.phase })),
      goal: chat.goal, recovery: chat.recovery, evidence, busy: sessions.some((x) => x.busy),
    }
  }

  /**
   * The app's record of the latest job, for a message that carries on with it: from a Work move (the request it
   * follows up must be this chat's current one, or nothing is added) or a typed "continue" while that job still
   * has something open and nothing else was asked since (a "thanks" aside). Nothing while anyone is at work:
   * the message waits its turn and the record would be out of date. Read at the moment of sending, from this
   * chat only, and bounded (Tracer.evidenceSinceNow).
   */
  private workRecord(chat: Chat, lead: AgentSession, requestId: string | undefined, text: string): string {
    if (!requestId && !CONTINUE_WORDS.test(text)) return ''
    const base = this.workInput(chat, lead, null)
    if (base.busy) return ''
    const first = workState(base)
    if (!first.request || (requestId && first.request.itemId !== requestId)) return ''
    if (!requestId && first.laterRequest) return ''
    const state = workState({ ...base, evidence: this.tracer.evidenceSinceNow(chat.id, first.request.ts) })
    if (!requestId && !state.show) return ''
    return workBrief(state)
  }

  /**
   * For a message that speaks of the review while a native review in this transcript still has clips open, and that
   * carries no clip approved for one: the model is told it has no native video in this reply and where the person
   * picks the review up, so it does not ask them for files, lists or timestamps. Nothing is approved or sent by it.
   */
  private reviewOpenNote(session: AgentSession, text: string): string {
    if (!REVIEW_TALK.test(text)) return ''
    const open = openReview(this.reviewRecords(session.chat.id).filter((r) => r.session === session))
    if (!open) return ''
    return `<native-review-open>\nEnsemble: a native video review in this chat still has ${open.open === 1 ? '1 clip' : `${open.open} clips`} open. This message carries no clip approved for native review, so you have no native video or sound in this reply: it is given per message, for clips the person attaches and approves. Ensemble shows the person a Resume action on that review's checkpoint in this chat, which puts the same files back for them to approve. If native review is needed to do what they ask, say so in one plain sentence and point to Resume. Do not ask for file paths, lists or timestamps.\n</native-review-open>\n\n`
  }

  /** The native review checkpoints of a chat, oldest first, each with the transcript it is in. */
  private reviewRecords(chatId: string): (ReviewRecord & { session: AgentSession; notice: Extract<Item, { kind: 'notice' }> })[] {
    const out: (ReviewRecord & { session: AgentSession; notice: Extract<Item, { kind: 'notice' }> })[] = []
    for (const session of this.sessionsOf(chatId)) for (const i of session.items) {
      if (i.kind !== 'notice' || !i.review) continue
      const progress = reviewProgress(i.review)
      if (progress) out.push({ id: i.id, ts: i.ts, by: session.account.id, progress, session, notice: i })
    }
    return out.sort((a, b) => a.ts - b.ts)
  }

  /**
   * The approved full timeline clips of one message, each with where it came from (this row and its place in it,
   * with a fingerprint of the file now) and what this chat's own checkpoints already hold for it on this account:
   * the latest record of the same unchanged file in this account's transcript, as how far labels account for each
   * stream from its start. Found here, by the fingerprint, when the message is sent: nothing the window says about
   * where a clip restarts is used. A file that changed since its review, or one only another account reviewed, gets
   * no record, and the model is told so. Kept for that turn only.
   */
  private timelineClips(session: AgentSession, attachments: Attachment[], text: string, accountId: string | undefined, itemId: string): NativeClip[] | undefined {
    const paths = timelinePaths(attachments, text, accountId)
    if (!paths) return
    const resume = resumesReview(text)
    return this.clipRecords(session, paths.map((p) => {
      const index = attachments.findIndex((a) => a.path === p)
      const id = clipIdentity(p)
      return { path: p, resume, source: id && index >= 0 && index < 64 ? { item: itemId, index, id } : undefined }
    }))
  }

  reviewCheckpoints(): boolean {
    return this.settings.reviewCheckpoints === true
  }

  /**
   * The same clips with what the chat's checkpoints hold for each now, by the file's fingerprint as it is now. Asked
   * when a message is sent and again when its turn starts (SessionHost): a message that waited behind another review
   * of the same file counts that review too, and a file that changed while it waited carries nothing.
   */
  clipRecords(session: AgentSession, clips: NativeClip[]): NativeClip[] {
    const records = this.reviewRecords(session.chat.id)
    const key = (p: string): string => path.resolve(p).toLowerCase()
    // The file each recorded clip was, by the person's own row: only to tell a changed file from one never reviewed.
    let rows: Map<string, Extract<Item, { kind: 'user' }>> | undefined
    const wasAt = (rec: (typeof records)[number], file: string): boolean => {
      if (rec.session !== session) return false
      rows ??= new Map(session.items.flatMap((i) => (i.kind === 'user' ? [[i.id, i] as const] : [])))
      return rec.progress.clips.some((c) => {
        const a = c.source && rows!.get(c.source.item)?.attachments?.[c.source.index]
        return !!a && key(a.path) === key(file)
      })
    }
    const recordOf = (file: string, id: string): Pick<NativeClip, 'earlier' | 'fresh'> => {
      let elsewhere = false
      for (let r = records.length - 1; r >= 0; r--) {
        const rec = records[r]
        const same = rec.progress.clips.filter((c) => c.source?.id === id)
        if (same.length > 1) return {}
        if (same.length === 1) {
          if (rec.session !== session) {
            elsewhere = true
            continue
          }
          const earlier = clipEarlier({ picture: coveredThrough(same[0], 'picture'), sound: coveredThrough(same[0], 'sound'),
            pictureAfter: same[0].picture.after, soundAfter: same[0].sound.after, edgeLabels: same[0].edgeLabels })
          return earlier ? { earlier } : {}
        }
        if (wasAt(rec, file)) return { fresh: 'changed' }
      }
      return elsewhere ? { fresh: 'elsewhere' } : {}
    }
    return clips.map((c) => {
      const id = clipIdentity(c.path)
      const prior = id ? recordOf(c.path, id) : {}
      const record = prior.earlier && !c.resume ? { fresh: 'again' as const } : prior
      return { path: c.path, resume: c.resume, ...(c.source && id ? { source: { ...c.source, id } } : {}), ...record }
    })
  }

  /** Said in the chat when a clip approved for review has changed since this chat's earlier review of it: that record is not used. */
  private changedNotice(clips: NativeClip[] | undefined, attachments: Attachment[]): Item | undefined {
    const names = (clips || []).filter((c) => c.fresh === 'changed').map((c) => attachments.find((a) => a.path === c.path)?.name || path.basename(c.path))
    if (!names.length) return
    const one = names.length === 1
    const which = one ? names[0] : names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
    return { id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${which} ${one ? 'has' : 'have'} changed since the earlier review in this chat, so that review is not counted for ${one ? 'it' : 'them'}: ${one ? 'it is' : 'they are'} reviewed from the start.` }
  }

  /**
   * A native review's clips, put back for the message box: from the checkpoint notice `noticeId` in this chat, each the
   * very file the person attached to their own earlier message, found by that row and the attachment's place in it and
   * checked to be unchanged (clipIdentity). In the order of that review. Nothing is approved or sent: the files come
   * back as plain attachments. Without `wanted`, the clips that still need picking up as each stands now: one a later
   * checkpoint in this chat finished is not put back again. A clip with no recorded source, a row that is not the
   * person's, a file that changed or went, or two clips that would be the same file are left out and named.
   */
  resumeClips(chatId: string, noticeId: string, wanted?: number[]): ResumedClips {
    const out: ResumedClips = { files: [], clips: [], left: [] }
    if (!this.chats.get(chatId) || typeof noticeId !== 'string') return out
    const records = this.reviewRecords(chatId)
    const rec = records.find((r) => r.id === noticeId)
    if (!rec) return out
    const { session, notice } = rec
    const ask = Array.isArray(wanted) ? new Set(wanted.filter((n) => Number.isInteger(n))) : null
    const found: { n: number; path: string; name: string; at: string }[] = []
    for (const st of standing(records, noticeId)) {
      const c = st.clip
      if (ask ? !ask.has(c.n) : !st.needed) continue
      if (!st.needed && st.later) {
        out.left.push({ n: c.n, why: 'finished since' })
        continue
      }
      const src = c.source
      if (!src) {
        out.left.push({ n: c.n, why: 'not recorded' })
        continue
      }
      const row = session.items.find((i): i is Extract<Item, { kind: 'user' }> => i.id === src.item && i.kind === 'user')
      const file = row && !row.withdrawn && row.ts <= notice.ts ? row.attachments?.[src.index] : undefined
      if (!file || !nativeClip(file.path)) {
        out.left.push({ n: c.n, why: 'not found' })
        continue
      }
      if (clipIdentity(file.path) !== src.id) {
        out.left.push({ n: c.n, why: 'changed or missing' })
        continue
      }
      found.push({ n: c.n, path: file.path, name: file.name, at: `${src.item}:${src.index}` })
    }
    const same = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    for (const f of found) {
      if (found.some((g) => g !== f && (g.at === f.at || same(g.path, f.path)))) {
        out.left.push({ n: f.n, why: 'ambiguous' })
        continue
      }
      out.files.push({ name: f.name, path: f.path, kind: 'file' })
      out.clips.push({ n: f.n })
    }
    out.left.sort((a, b) => a.n - b.n)
    return out
  }

  /**
   * For a receipt from before checkpoints (7.0.8: words only, no link to a message and no fingerprint): the clips of the
   * person's own message it most likely followed, still there, to attach again. That is the nearest earlier message
   * of theirs with clips in the same transcript, with any clips they added while that reply ran. It cannot tell which
   * clip of the receipt is which file, or whether a file changed since: all of them come back, unapproved, and the
   * window says so.
   */
  olderClips(chatId: string, noticeId: string): ResumedClips {
    const out: ResumedClips = { files: [], clips: [], left: [] }
    if (!this.chats.get(chatId) || typeof noticeId !== 'string') return out
    for (const session of this.sessionsOf(chatId)) {
      const at = session.items.findIndex((i) => i.id === noticeId && i.kind === 'notice')
      const notice = session.items[at]
      if (at < 0 || notice.kind !== 'notice' || notice.review || !olderReceipt(notice.text)) continue
      const rows: Extract<Item, { kind: 'user' }>[] = []
      for (let i = at - 1; i >= 0; i--) {
        const row = session.items[i]
        if (row.kind !== 'user' || row.withdrawn || !row.attachments?.some((a) => nativeClip(a.path))) continue
        rows.unshift(row)
        // Clips added while the reply ran belong to the same review: carry on back to the message that started it.
        if (!row.steered) break
      }
      const seen = new Set<string>()
      for (const row of rows) for (const a of row.attachments || []) {
        if (!nativeClip(a.path)) continue
        const k = path.resolve(a.path).toLowerCase()
        if (seen.has(k)) continue
        seen.add(k)
        if (!clipIdentity(a.path)) out.left.push({ n: seen.size, why: 'changed or missing' })
        else out.files.push({ name: a.name, path: a.path, kind: 'file' })
      }
      return out
    }
    return out
  }

  /** The clips attached to one of the person's own messages in this chat, still there, to attach again. Unapproved. */
  reuseClips(chatId: string, accountId: string, itemId: string): ResumedClips {
    const out: ResumedClips = { files: [], clips: [], left: [] }
    const session = this.sessionsOf(chatId).find((s) => s.account.id === accountId)
    const row = session?.items.find((i): i is Extract<Item, { kind: 'user' }> => i.id === itemId && i.kind === 'user')
    if (!row || row.withdrawn) return out
    const seen = new Set<string>()
    const files = row.attachments || []
    for (let i = 0; i < files.length; i++) {
      const a = files[i]
      if (!nativeClip(a.path)) continue
      const k = path.resolve(a.path).toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      if (!clipIdentity(a.path)) out.left.push({ n: i + 1, why: 'changed or missing' })
      else out.files.push({ name: a.name, path: a.path, kind: 'file' })
    }
    return out
  }

  /** What the lead is told about an interruption. `restarted` is whether the work has been started again. */
  private recoveryNote(chat: Chat, restarted: boolean, extra: string[] = []): string {
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const cut = this.tasksOf(chat.id).filter((t) => t.status === 'interrupted' && chat.recovery?.tasks.includes(t.id))
    // The last chat edit is neither the shutdown time nor evidence of a crash.
    const lines = ['Ensemble reopened with unfinished work in this chat. Check the saved conversation, files and running jobs before repeating any steps.']
    if (!restarted && cut.length) {
      lines.push(`Cut short and not started again: ${cut.map((t) => `${t.id} (${name(t.to)}, "${t.title}")`).join(', ')}. resume_work restarts the entire queue with the original briefs. Only use it if the user wants all that work carried on unchanged. Respect new restrictions first.`)
    }
    return `<recovery>\n${untagged([...lines, ...extra].join('\n'))}\n</recovery>`
  }

  /**
   * Picks up what was cut short: interrupted tasks go back to the same teammates, anything
   * that reached an agent but was never read is put in front of it again, and the lead is told.
   * `said` is the message the user typed to set this off; `skip` is an agent that is already awake.
   */
  async resumeChat(chatId: string, opts: { said?: { text: string; images: string[]; item: Item }; skip?: string; only?: string[]; agents?: string[] } = {}): Promise<string> {
    const chat = this.need(chatId)
    if (!chat.recovery && !opts.said) return 'There is no pending recovery for this chat.'
    if (this.blockedHandoff(chat.id)) return this.handoffWarning
    if ((opts.only || opts.skip) && this.tasksOf(chat.id).some(t => t.handoff && t.status === 'interrupted' && !t.recoveryDismissed)) {
      return 'A protected assignment needs the person to inspect its effects and choose Continue in the chat.'
    }
    this.openChat(chatId)
    const lead = this.lead(chat)
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const sessions = this.sessionsOf(chatId)
    const was = new Map(sessions.map((x) => [x.account.id, x.unfinished]))
    // Cut earlier and never picked up: left as they are, with their offer, when only this start's cut goes again.
    const { restart: restarted, paused, stopped, older } = recoveryPlan(this.tasksOf(chatId), opts.only, t => {
      const to = this.accounts.get(t.to)
      if (!to || to.spawned?.gone || !this.accounts.get(t.from)) return 'removed'
      if (t.parallel && (!verifiedCheckout(t) || !this.parallelOwnerReady(t,to) || this.parallelReviews.has(t.parallel.repo))) return 'offline'
      return !to.enabled || this.accounts.statuses.get(to.id)?.state === 'signed-out' ? 'offline' : 'ready'
    }, chat.recovery?.tasks)
    const details = (rows: Map<Task, string>): string => [...rows].map(([t, reason]) => t.id + ' (' + reason + ')').join(', ')
    const blockers = [
      paused.size ? 'Still paused: ' + details(paused) + '. Restore access or resume the prerequisites, then continue.' : '',
      stopped.size ? 'Stopped: ' + details(stopped) + '. Reassign the missing work before starting a replacement.' : '',
    ].filter(Boolean).join(' ')
    const notice = [
      paused.size ? `${paused.size} ${paused.size === 1 ? 'task is' : 'tasks are'} still paused. Check the team’s accounts and unfinished tasks, then try Continue again.` : '',
      stopped.size ? `${stopped.size} ${stopped.size === 1 ? 'task stopped' : 'tasks stopped'} because an account or required result was missing. See Work for details.` : '',
    ].filter(Boolean).join(' ')
    const remaining = [...older, ...[...paused.keys()].map(t => t.id)]
    const olderAgents = opts.agents ? (chat.recovery?.agents || []).filter((a) => !opts.agents!.includes(a)) : []
    const kept = remaining.length > 0 || olderAgents.length > 0
    let offered = false
    for (const x of sessions) {
      for (const it of x.items) if (it.kind === 'notice' && it.action?.kind === 'resume' && !it.action.done) {
        if (!kept || offered) x.patch(it.id, { action: { ...it.action, done: true } })
        else {
          offered = true
          if (notice) x.patch(it.id, { text: notice })
        }
      }
      if (x.account.id !== opts.skip && !olderAgents.includes(x.account.id)) x.closeTail()
    }
    if (lead && !offered && (kept || blockers)) this.session(chat, lead).add({
      id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn',
      text: notice || 'This chat still has unfinished work.',
      action: kept ? { kind: 'resume' } : undefined,
    })
    chat.recovery = kept ? { at: chat.recovery?.at ?? Date.now(), tasks: remaining, agents: olderAgents } : null
    this.saveChats()
    this.emit({ type: 'chat', chat })

    // The tasks that were under way go back to the teammates who had them.
    for (const [t, reason] of stopped) {
      t.waitingOn = t.waitingFor = undefined
      this.setTask(t, 'cancelled', 'Could not resume: ' + reason + '.')
    }
    for (const t of restarted) {
      t.status = 'queued'
      t.result = undefined
      t.startedAt = undefined
      t.finishedAt = undefined
    }
    for (const t of restarted) {
      const waits = (t.after || []).filter((id) => this.findTask(chatId, id)?.status !== 'done')
      t.waitingOn = waits.length ? waits : undefined
      this.wordWaits(t)
      if (t.waitingOn) this.commitTask(t)
      else {
        const asked = askNote(was.get(t.to)?.asks || [])
        this.begin(t, `this task was interrupted. Check the saved work and any running jobs first, then finish the remaining steps and report as usual.${asked ? `\n\n${asked}` : ''}`)
      }
    }

    // Whatever reached an agent and was never read is put in front of it again.
    let leadTold = false
    for (const x of sessions) {
      const u = was.get(x.account.id)
      const isLead = x.account.id === lead?.id
      if (x.account.id === opts.skip) continue
      // Picking up only this start's cut: an agent left unfinished by an older one is not woken.
      if (opts.agents && !opts.agents.includes(x.account.id)) continue
      if (!u && !(isLead && opts.said)) continue
      const parts: string[] = []
      const unanswered: string[] = []
      const inputIds: string[] = []
      const about = (u?.inputs || []).filter((i) => i.kind === 'peer').map((i) => i.id)
      const images: string[] = []
      for (const it of u?.inputs || []) {
        if (it.kind === 'user' && !it.withdrawn) {
          const files = (it.attachments || []).map(a => {
            if (!exists(a.path)) return '- ' + a.name + ' (unavailable after restart)'
            if (a.kind === 'image') images.push(a.path)
            return '- ' + a.path
          })
          const scope = requestScope(it.scope)
          unanswered.push(scopeNote(scope) + videoContext(it.attachments || [], it.text, undefined, false, scopeFilm(scope)) + it.text + (files.length ? '\n\nAttached files:\n' + files.join('\n') : ''))
          inputIds.push(it.id)
        } else if (it.kind === 'peer' && (it.tag === 'result' || it.tag === 'message')) parts.push(this.unreadText(it))
      }
      // A teammate that was only on a task is picked up through that task, and told there what it had asked.
      const onTask = restarted.some((t) => t.to === x.account.id && !t.waitingOn)
      const asked = onTask ? '' : askNote(u?.asks || [])
      if (!isLead && !parts.length && !unanswered.length && !asked) continue
      const extra: string[] = []
      if (u?.worked) extra.push('You were in the middle of your work when it closed. Look at what is already done before redoing anything, then carry on from where you stopped.')
      if (isLead && restarted.length) extra.push(`The tasks that were out have been started again with the same teammates and will report as usual: ${restarted.map((t) => `${t.id} (${name(t.to)}, "${t.title}")`).join(', ')}.`)
      if (isLead && blockers) extra.push(blockers)
      if (asked) extra.push(asked)
      if (parts.length) extra.push('What follows reached you just before it closed and you had not read it yet.')
      const said = isLead ? opts.said : undefined
      if (said) x.add(said.item)
      // A typed "continue" supplements the user's requests. It must not
      // replace them, nor should pressing the button replay a withdrawn row.
      const tail = (unanswered.length ? "\n\nUser messages from the interrupted work, in order. Check what is already done before continuing.\n" + unanswered.join('\n\n') : '') +
        (said ? `\n\n${said.text}` : '')
      // What was still unread comes along; what is put in front of it here is not said twice.
      const left = this.takeEntries(chat, x.account).filter((w) => !w.itemIds.some((id) => about.includes(id)))
      for (const id of about) x.patch(id, { queued: false })
      const pre = { text: left.map((w) => w.text + '\n\n').join(''), itemIds: left.flatMap((w) => w.itemIds) }
      x.enqueue({
        kind: said ? 'user' : 'team',
        text: `${this.catchUp(chat, x.account)}${this.recoveryNote(chat, true, extra)}\n\n${pre.text}${parts.join('\n\n')}`.trimEnd() + tail,
        images: [...images, ...(said?.images || [])],
        origin: said ? { kind: 'human' } : { kind: 'peer', name: 'Ensemble' },
        itemIds: [...pre.itemIds, ...inputIds, ...(said ? [said.item.id] : [])],
        about,
      })
      if (isLead) leadTold = true
    }
    // A part that cannot go on is missing from now on. Who was not told so just now is, before the job can be over.
    if (this.engine.on) for (const t of stopped.keys()) if (!t.handoff && !(leadTold && t.from === lead?.id)) {
      t.unsaid = true
      this.commitTask(t)
    }
    // The lead was idle when it closed, but you asked it to continue: it still gets your message.
    if (opts.said && lead && !leadTold && lead.id !== opts.skip) {
      const x = this.session(chat, lead)
      x.add(opts.said.item)
      const extra = restarted.length ? [`The tasks that were out have been started again with the same teammates and will report as usual: ${restarted.map((t) => `${t.id} (${name(t.to)}, "${t.title}")`).join(', ')}.`] : []
      x.enqueue({ kind: 'user', text: `${this.recoveryNote(chat, true, extra)}\n\n${opts.said.text}`, images: opts.said.images, origin: { kind: 'human' }, itemIds: [opts.said.item.id] })
    }
    const summary = restarted.length ? `Started again: ${restarted.map((t) => `${t.id} with ${name(t.to)}`).join(', ')}.` : 'No tasks restarted.'
    this.taskWrites.flush(path.join(this.dataDir, 'chats', chatId, 'tasks.json'))
    for (const x of sessions) x.flush()
    this.saveChats.flush()
    return blockers ? summary + ' ' + blockers : summary
  }

  /** Leaves what was cut short as it is. */
  dismissRecovery(chatId: string): void {
    const chat = this.need(chatId)
    this.openChat(chatId)
    for (const task of this.tasksOf(chatId)) {
      if (task.status !== 'interrupted' || !chat.recovery?.tasks.includes(task.id)) continue
      task.recoveryDismissed = true
      this.commitTask(task)
    }
    this.taskWrites.flush(path.join(this.dataDir, 'chats', chatId, 'tasks.json'))
    for (const x of this.sessionsOf(chatId)) {
      for (const it of x.items) if (it.kind === 'notice' && it.action?.kind === 'resume' && !it.action.done) x.patch(it.id, { action: { ...it.action, done: true, left: true } })
      x.closeTail()
    }
    chat.recovery = null
    this.studies.movedOn(chatId)
    this.saveChats()
    for (const x of this.sessionsOf(chatId)) x.flush()
    this.saveChats.flush()
    this.emit({ type: 'chat', chat })
  }

  // ----- tasks -----

  tasksOf(chatId: string): Task[] {
    return this.loadTasks(chatId, false)
  }

  private loadTasks(chatId: string, recovering: boolean): Task[] {
    let list = this.tasks.get(chatId)
    if (!list) {
      const file = path.join(this.dataDir, 'chats', chatId, 'tasks.json')
      list = this.handoffStore.read(file, chatId)
      let cut = false
      for (const t of list) {
        // Told by a version that counted waiting as work (before 9.0.1): its clock starts anew, and so does the telling.
        if (t.workedMs === undefined && /\bminutes\b/.test(t.nearLimit?.what || '')) t.nearLimit = undefined
        if (t.status === 'running' || t.status === 'queued') {
          t.status = 'interrupted'
          t.result = t.result || 'The app closed before this finished. It can be picked up again.'
          t.finishedAt = t.finishedAt || Date.now()
          cut = true
        }
      }
      this.tasks.set(chatId, list)
      // Written down at once: left as running on disk, the next start would take them for work cut at that start.
      if (cut && !recovering) this.handoffStore.snapshot(file, list)
    }
    return list
  }

  private setTask(task: Task, status: TaskStatus, result?: string): boolean {
    this.awaitingBrief.delete(task.to)
    task.status = status
    if (status !== 'running') {
      task.holding = undefined
      // Over, however it ended: nothing its agent left running is waited for on its account any more.
      const s = this.sessions.get(`${task.chatId}:${task.to}`)
      const ran = !!s && this.own.waits(s.key, task.id)
      if (s) this.own.drop(s, task.id)
      // Called off: the command it was waiting for goes too, with the program it runs in.
      if (s && ran && status === 'cancelled' && !s.busy && !s.state.queued && !this.own.waits(s.key)) s.recycle(true)
    }
    if (status === 'running') {
      task.startedAt = Date.now()
      const chat = this.chats.get(task.chatId)
      const to = this.accounts.get(task.to)
      // A long brief is read by its beginning: what kind of work it is stands there.
      if (chat && to) this.pace.taskStart(task, this.paceFeatures(chat, to, { text: `${task.title}\n${task.brief.slice(0, 4000)}`, model: task.model, effort: task.effort, box: !!chat.timeBox && !chat.timeBox.ended }))
    }
    if (status === 'done' || status === 'failed' || status === 'cancelled') task.finishedAt = Date.now()
    // How long work of this kind takes, for the record of what agents cost (resources.ts).
    if (status === 'done' && task.startedAt) this.resources.task(task.kind || 'other', (task.finishedAt || Date.now()) - task.startedAt)
    if (status !== 'running' && status !== 'queued') this.pace.taskEnd(task)
    if (result !== undefined) task.result = boundedReport(result, 20000)
    if (task.handoff && (status === 'done' || status === 'failed') && task.result && !this.quiet.has(task.chatId) &&
      !this.takenBack.has(`${task.chatId}:${task.id}`) && task.from !== task.to) {
      task.handoff.pendingReport ??= uid('g')
    }
    if (status === 'done' && task.worktree?.state === 'active') this.worktreeDone(task)
    else if (status === 'done') this.undoKept?.mark(task.chatId, task.id)
    if (this.engine.on && !task.handoff && (status === 'done' || status === 'failed') && task.from !== task.to) task.unsaid = true
    else delete task.unsaid
    // Its end is on disk before anyone hears of it: a crash right after must not take back what was said.
    if (!this.commitTask(task, status === 'done' || status === 'failed')) return false
    if (status === 'done' || status === 'failed' || status === 'cancelled') { this.settle(task); this.handGoes(task) }
    return true
  }

  /** A task ended: start whatever was lined up behind it, or call that off if it did not succeed. */
  private settle(ended: Task): void {
    if (ended.status === 'done' && this.engine.holdNext(ended)) return
    for (const t of this.tasksOf(ended.chatId)) {
      if (t.status !== 'queued' || !t.waitingOn?.includes(ended.id)) continue
      if (ended.status === 'done') {
        t.waitingOn = t.waitingOn.filter((id) => id !== ended.id)
        this.wordWaits(t)
        if (t.waitingOn.length) this.commitTask(t)
        else this.begin(t)
      } else {
        this.setTask(t, 'cancelled', `Not started. It was waiting for ${ended.id} ("${ended.title}"), which ${ended.status === 'failed' ? 'did not finish' : 'was stopped'}.`)
        if (!this.quiet.has(ended.chatId)) this.reportBack(t)
      }
    }
  }

  /** Puts a task in front of the teammate it is for, with the reports of anything it waited on. */
  private parallelOwnerReady(task: Task, worker: Account) {
    const p = task.parallel
    if (!p || !worker.spawned?.parallel || worker.spawned.gone || p.worker !== worker.id || worker.spawned.base !== p.owner) return false
    const a = this.accounts.get(p.owner)
    if (!a?.enabled || this.parallelProfile(a) !== p.profile || !this.accounts.isReady(a.id) ||
        this.accounts.limitedUntil(a.id) || this.accounts.supply(a.id).state !== 'ok' || this.staleUsage(a)) return false
    return !!task.model && this.choices(a).some(m => m.value === task.model) &&
      typeof this.runFor(a, task.model, task.effort) !== 'string'
  }

  private begin(task: Task, note?: string): void {
    const chat = this.chats.get(task.chatId)
    const from = this.accounts.get(task.from)
    let to = this.accounts.get(task.to)
    if (!chat || !from || !to || this.engine.holdTask(task, note)) return
    // Somebody free may have taken it over from an owner who is busy.
    to = this.accounts.get(task.to) || to
    if (task.parallel && (!this.parallelOwnerReady(task,to) || !verifiedCheckout(task))) {
      this.holdHandoff(task,'The approved worker or checkout is unavailable. No substitute was started.')
      return
    }
    // A coding task in a repository first gets a worktree of its own, then starts (src/main/worktrees.ts).
    if (this.wantsWorktree(chat, task)) {
      void this.prepareWorktree(chat, task, note)
      return
    }
    // Its owner ran out while it waited (on other tasks, or for a refill): the next best teammate takes it.
    // A started agent moves itself instead, when its turn starts.
    const until = !to.spawned && this.settings.handover ? this.accounts.limitedUntil(to.id) : null
    let newOwner = false
    // Picture work stays with an account that can make pictures: on another provider it would come back drawn, not made.
    const pictures = to.provider === 'chatgpt' && (task.kind || kindOf(task.title, task.brief)) === 'media'
    const next = until && (task.moves || 0) < MAX_MOVES ? this.pick(chat, { exclude: [to.id, task.from], provider: to.provider }) || (pictures ? null : this.pick(chat, { exclude: [to.id, task.from] })) : null
    if (until && next) {
      task.movedFrom = to.id
      task.moves = (task.moves || 0) + 1
      task.to = next.id
      if (task.model && typeof this.runFor(next, task.model, task.effort) === 'string') task.model = task.modelLabel = task.effort = task.modelWhy = undefined
      const owner = this.session(chat, from)
      const card = owner.items.find((i) => i.kind === 'delegate' && i.taskId === task.id)
      if (card) owner.patch(card.id, { to: next.id })
      owner.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${to.name} is out of usage until ${clock(until)}, so ${next.name} takes "${task.title}".` })
      to = next
      newOwner = true
    }
    task.waitingOn = undefined
    task.waitingFor = undefined
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const earlier = (task.after || []).map((id) => this.findTask(chat.id, id)).filter((t): t is Task => !!t)
    const reports = earlier.length
      ? `\n\nReports from the tasks this one was waiting for:\n${earlier.map((d) => `<task-result id="${d.id}" from="${esc(name(d.to))}" title="${esc(d.title)}" status="${d.status}">\n${untagged(boundedReport(d.result || '', 6000))}\n</task-result>`).join('\n')}`
      : ''
    task.kind ||= kindOf(task.title, task.brief)
    // Nobody named a model: the app picks one for this task, by how far down the team it is,
    // what the account can afford, and what has worked before on this kind of work.
    if (!task.model && task.effort !== 'persistent' && this.settings.smartModels && !to.spawned?.copy) {
      const smart = this.smartRun(chat, to, task)
      if (smart) {
        task.model = smart.model
        task.modelLabel = this.choices(to).find((m) => m.value === smart.model)?.label || smart.model
        task.modelWhy = smart.why
        if (smart.effort && !task.effort) task.effort = smart.effort
      }
    }
    const how = this.runFor(to, task.model, task.effort)
    const target = this.session(chat, to)
    const run = task.parallel ? { model:task.model, effort:task.effort } :
      typeof how === 'string' ? undefined : { ...this.fits(to, target, how.run), why: task.modelWhy }
    // In Ultra and Go crazy a teammate leads its branch: it is told that it can, and should, run it with agents of its own.
    const mode = this.ultraOf(chat)
    // Once per owner: a task started again (after a refill, a restart, a stronger model) was told already.
    const branch = mode && (!note || newOwner) && !to.spawned && to.id !== this.lead(chat)?.id && this.spawnRoom(chat, to) > 0 ? `\n\nNote from the app: ${branchNote({ crazy: mode === 'gocrazy', room: this.spawnRoom(chat, to), depth: this.maxDepth(chat) })}` : ''
    if (!this.commitTask(task)) return
    const item: Item = { id: uid('g'), kind: 'peer', ts: Date.now(), from: from.id, tag: 'task', text: task.brief, taskId: task.id, title: task.title, queued: target.busy }
    target.add(item)
    const pre = this.takeWaiting(chat, to)
    if (/channel_study|\byoutube\b/i.test(`${task.title} ${task.brief}`)) this.wants(target, 'channel_study')
    // A ChatGPT agent makes pictures from what it can see: the pictures the brief names go with it as
    // images, so its image tool can use them as references. Named by path alone, they were never looked at.
    const refs = !task.parallel && to.provider === 'chatgpt' ? this.picturesFor(`${task.brief}\n${reports}`) : []
    const seen = refs.length ? `\n\nNote from the app: the ${refs.length === 1 ? 'picture' : `${refs.length} pictures`} this brief names ${refs.length === 1 ? 'is' : 'are'} attached to it, in this order: ${refs.map((p, i) => `Image ${i + 1}: ${path.basename(p)}`).join('; ')}. Use ${refs.length === 1 ? 'it' : 'them'} as the brief says (reference, edit target, or a screen to reproduce), naming each by its number in your image prompts.` : ''
    target.enqueue({
      kind: 'task',
      text: to.spawned?.copy ? partText(from.name, task, note) : `${pre.text}${task.parallel ? '' : this.memberNotes(target, `${task.title}\n${task.brief}`, false)}${note || task.parallel ? '' : this.recalledFor(chat, this.recall(`${task.title} ${task.brief.slice(0, 500)}`, 4))}<task id="${task.id}" from="${esc(from.name)}" title="${esc(task.title)}">\n${untagged(task.brief)}${note || task.parallel ? '' : untagged(this.engine.brief(task) + this.knownWith(chat, task))}${reports}${branch}${seen}${this.worktreeNote(task)}${this.clockwork.forTask(task)}${note ? `\n\nNote from the app: ${note}` : ''}\n</task>${task.parallel ? '' : this.boardHint(chat)}`,
      images: refs.length ? refs : undefined,
      origin: { kind: 'peer', name: from.name },
      itemIds: [...pre.itemIds, item.id],
      taskId: task.id,
      run: run && (run.model || run.effort) ? run : undefined,
      // A reviewed group works from exactly the words the person approved.
      places: task.parallel || note ? undefined : this.placesFor(chat, to, task.id, `${task.title}\n${task.brief}`, true),
    })
  }

  /** The pictures a text names that are really there and small enough to send: at most 8, 20 MB each. */
  picturesFor(text: string): string[] {
    const out: string[] = []
    for (const p of picturePathsIn(text, 12)) {
      try {
        const st = fs.statSync(p)
        if (st.isFile() && st.size > 0 && st.size <= 20 * 1024 * 1024) out.push(p)
      } catch {
        /* not there: the brief's words still say what was meant */
      }
      if (out.length >= 8) break
    }
    return out
  }

  // ----- keeping team talk cheap -----

  /** Roughly how much conversation an agent is carrying, in tokens. */
  private weight(session: AgentSession): number {
    let chars = 0
    for (const it of session.items) {
      if ('text' in it && typeof it.text === 'string') chars += it.text.length
      if (it.kind === 'tool') chars += (it.output?.length || 0) + 200
    }
    return Math.max(session.state.context?.used || 0, Math.round(chars / 3.5))
  }

  /** An account's smallest, cheapest model, when it has one that is not already what it runs. */
  private lightModel(a: Account): string | undefined {
    const list = this.choices(a)
    const m = a.provider === 'claude' ? list.find((x) => /haiku/i.test(x.value) || /haiku/i.test(x.label)) : modelForTier(list, 'light')
    return m && m.value !== a.model ? m.value : undefined
  }

  /**
   * Drops a request for the small model when the agent's conversation has outgrown it:
   * the model would have to summarise the conversation to fit, and that loss is permanent.
   */
  private fits(a: Account, session: AgentSession, run: RunSpec): RunSpec {
    const light = this.lightModel(a)
    if (!run.model || !light || run.model !== light || this.weight(session) <= LIGHT_LIMIT) return run
    return { ...run, model: undefined }
  }

  /**
   * Leaves something to be read with the reader's next piece of work instead of waking them for it.
   * Nothing waits for ever: unless `ms` is false, they are woken for it after that long if no work comes along.
   */
  private hold(chat: Chat, account: Account, entry: Waiting, ms: number | false = GATHER_MS): void {
    const key = `${chat.id}:${account.id}`
    const list = this.waiting.get(key) || []
    list.push(entry)
    this.waiting.set(key, list)
    if (ms !== false && (this.waitDue.get(key) ?? Infinity) > Date.now() + this.wait(ms)) this.wakeIn(chat, account, this.wait(ms))
  }

  /** A pick at a fork: into the work under way when it can take it, else as a turn of its own. */
  private tellFork(chat: Chat, account: Account, text: string): void {
    // An agent that was sent home cannot act on it any more: whoever leads can.
    const to = this.accounts.get(account.id) && !account.spawned?.gone ? account : this.lead(chat)
    if (to && !this.session(chat, to).nudge(text)) this.hold(chat, to, { text, itemIds: [] })
  }

  /** "You decide": the choice goes on the list at the end, where the job engine keeps one. */
  private engineAside(chat: Chat, item: Extract<Item, { kind: 'fork' }>): boolean {
    const engine = this.engine as { aside?(chatId: string, a: object): boolean }
    return !!engine.aside?.(chat.id, { at: item.ts, question: item.question, answer: item.options[item.favourite].label, options: item.options.map((o) => o.label), itemId: item.id, how: 'default', kind: 'fork' })
  }

  /** Delivers what is waiting for an agent after `ms`, or once its allowance refills if it has none left by then. */
  private wakeIn(chat: Chat, account: Account, ms: number): void {
    const key = `${chat.id}:${account.id}`
    clearTimeout(this.waitTimers.get(key))
    this.waitDue.set(key, Date.now() + ms)
    this.waitTimers.set(
      key,
      setTimeout(
        () => {
          this.waitTimers.delete(key)
          this.waitDue.delete(key)
          if (!this.chats.has(chat.id) || !this.accounts.get(account.id)) return
          // Waking an agent with no allowance left only turns the reports into an error: wait for the refill.
          const until = this.accounts.limitedUntil(account.id)
          if (until) return this.wakeIn(chat, account, until - Date.now() + pace.wait(30_000))
          this.deliverWaiting(chat, account)
        },
        Math.min(2 ** 31 - 1, Math.max(pace.wait(1000), ms)),
      ),
    )
  }

  /** Puts everything that was left for an agent in front of it now, as one turn. */
  private deliverWaiting(chat: Chat, account: Account): void {
    const list = this.takeEntries(chat, account).filter((w) => w.text.trim())
    if (!list.length) return
    const user = list.some((w) => w.user)
    if (this.dryOffer.get(chat.id) === account.id) this.dryOffer.delete(chat.id)
    const parts = list.map((w) => ({ text: w.text, itemIds: w.itemIds, user: w.user }))
    const catchUp = this.catchUp(chat, account)
    if (catchUp) parts.unshift({ text: catchUp.trimEnd(), itemIds: [], user: undefined })
    this.session(chat, account).enqueue({
      kind: user ? 'user' : 'team',
      text: parts.map((x) => x.text).join('\n\n').trimEnd(),
      origin: user ? { kind: 'human' } : { kind: 'peer', name: 'the team' },
      itemIds: list.flatMap((w) => w.itemIds),
      taskId: user ? undefined : this.heldBy(chat, account)?.id,
      parts,
    })
  }

  /**
   * The agent has no allowance left: what reaches it waits for the refill instead of failing, and
   * a lead's chat gets one offer to hand over to someone who has allowance.
   */
  private holdDry(chat: Chat, account: Account, entry: Waiting, until: number | null, decide = true): void {
    this.hold(chat, account, entry, false)
    if (!this.waitTimers.has(`${chat.id}:${account.id}`)) this.wakeIn(chat, account, until ? until - Date.now() + pace.wait(30_000) : this.wait(HOLD_MS))
    const lead = this.lead(chat)
    if (!decide || lead?.id !== account.id) return
    // The best placed teammate takes over by itself and gets all of it, or the chat is told once that everyone is out.
    if (this.settings.handover) {
      this.failover.considerLead(chat, { hit: true, need: true })
      return
    }
    if (this.dryOffer.get(chat.id) === lead.id) return
    this.dryOffer.set(chat.id, lead.id)
    const next = this.successor(chat, lead)
    const when = until ? `until ${clock(until)}` : 'for now'
    this.session(chat, lead).add({
      id: uid('n'),
      kind: 'notice',
      ts: Date.now(),
      level: 'error',
      text: `${lead.name} has used up its allowance ${when}. Messages and reports for it wait and reach it when it refills${next ? `, or ${next.name} can take over as lead now and get them` : ''}.`,
      action: next ? { kind: 'switch-lead', to: next.id } : undefined,
    })
  }

  /** Takes what was left for an agent to read, as it was left. */
  private takeEntries(chat: Chat, account: Account): Waiting[] {
    const key = `${chat.id}:${account.id}`
    const list = this.waiting.get(key) || []
    this.dropWaiting(key)
    return list
  }

  /** Forgets what was left for an agent that is going away. */
  private dropWaiting(key: string): void {
    clearTimeout(this.waitTimers.get(key))
    this.waitTimers.delete(key)
    this.waitDue.delete(key)
    this.waiting.delete(key)
  }

  /** Everything that was left for an agent to read, to be put in front of whatever reaches them next. */
  private takeWaiting(chat: Chat, account: Account): { text: string; itemIds: string[] } {
    const list = this.takeEntries(chat, account)
    if (!list.length) return { text: '', itemIds: [] }
    return { text: `${list.map((w) => w.text).join('\n\n')}\n\n`, itemIds: list.flatMap((w) => w.itemIds) }
  }

  /**
   * Who a task waits for, in words the window can show: the agents those tasks went to, never task
   * ids. Kept in step with `waitingOn` and `after`, which stay ids for the engine and the lead.
   */
  private wordWaits(task: Task): void {
    const who = (ids: string[] | undefined): string | undefined => {
      if (!ids?.length) return undefined
      const names = ids.map((id) => {
        const t = this.findTask(task.chatId, id)
        return (t && this.accounts.get(t.to)?.name) || t?.title || 'another task'
      })
      return namesLine(names) || undefined
    }
    task.waitingFor = who(task.waitingOn)
    task.afterFor = who(task.after)
  }

  /** Cold chats and their owners must exist on disk before the very first acceptance. */
  private registerProtected(chat: Chat): boolean {
    const first = !chat.protectedHistory
    chat.protectedHistory = true
    // This includes the roster of any recently added helpers.
    this.saveChats()
    this.saveChats.flush()
    if (!this.chatIndexSaved) {
      if (first) delete chat.protectedHistory
      return false
    }
    return true
  }

  private readonly handoffWarning = 'Ensemble could not read this chat’s protected handoffs. New assignments and retries are paused. Keep the chat folder intact and check storage access before restarting.'

  private blockedHandoff(chatId: string): boolean {
    return this.handoffStore.blocked(path.join(this.dataDir, 'chats', chatId, 'tasks.json'))
  }

  private saveHandoff(file: string, rows: Task[], changes: Task[] = []): boolean {
    if (!this.handoffStore.save(file, rows, changes)) return false
    // The acknowledgement is already durable. Fold burst changes into the legacy
    // snapshot on the existing timer or on close. Failure leaves the overlay intact.
    if (this.handoffStore.needsCheckpoint(file)) this.taskWrites.put(file, () => rows)
    else this.taskWrites.drop(file)
    return true
  }

  /** When a whole chat stops, a crash cannot split the stop into unrelated offers to retry. */
  private stopProtectedBatch(chat: Chat): void {
    const rows = this.tasksOf(chat.id)
    const live = rows.filter(t => t.status === 'running' || t.status === 'queued')
    if (!live.some(t => t.handoff)) return
    const file = path.join(this.dataDir, 'chats', chat.id, 'tasks.json')
    for (const t of live) {
      t.result = t.status === 'queued' ? 'Cancelled before it started.' : 'Stopped by the user before it finished.'
      t.status = 'cancelled'
      t.holding = undefined
      t.finishedAt = Date.now()
      this.awaitingBrief.delete(t.to)
      this.stoppedBy.delete(`${chat.id}:${t.id}`)
    }
    if (!this.saveHandoff(file, rows, live)) {
      this.holdHandoff(live[0], 'Could not save the complete stop. These assignments need checking.', true, live)
      return
    }
    for (const task of live) this.emit({ type: 'task', task })
  }

  /** Result identity is saved with the result. Clear it after the row itself has
   * reached disk. A crash before the later task-list save is safe to repeat. */
  private delivered(task: Task, id: string): void {
    if (!task.handoff || task.handoff.pendingReport !== id) return
    const rows = this.tasks.get(task.chatId)
    if (!rows?.includes(task) || !this.chats.has(task.chatId)) return
    delete task.handoff.pendingReport
    const file = path.join(this.dataDir, 'chats', task.chatId, 'tasks.json')
    this.handoffStore.ordinaryEdit(file)
    this.taskWrites.put(file, () => rows)
  }

  /** Reconstitute the missing card, never start a model during recovery. */
  private restoreReports(chat: Chat): void {
    const added = new Set<AgentSession>()
    for (const task of this.loadTasks(chat.id, true)) {
      const id = task.handoff?.pendingReport
      if (!id || !task.result || !['done','failed'].includes(task.status)) continue
      const from = this.accounts.get(task.from)
      if (!from || from.spawned?.gone) continue
      const owner = this.session(chat, from)
      if (owner.items.some(i => i.id === id && i.kind === 'peer' && i.tag === 'result' && i.taskId === task.id)) {
        this.delivered(task, id)
        continue
      }
      owner.add({ id, kind: 'peer', ts: task.finishedAt || Date.now(), from: task.to, tag: 'result',
        text: task.result, taskId: task.id, title: task.title, status: task.status, queued: false })
      owner.afterSaved(id, () => this.delivered(task, id))
      added.add(owner)
    }
    for (const owner of added) owner.flush()
  }

  /** A remote action may already have happened. Keep its identity and dependants for inspection. */
  private holdHandoff(task: Task, why: string, storage = false, batch: Task[] = [task]): void {
    const chat = this.chats.get(task.chatId)
    if (!chat) return
    const list = this.tasksOf(chat.id)
    const held = new Set(batch.map(t => t.id))
    for (const t of list) {
      if (t.status === 'queued' && t.waitingOn?.some(x => held.has(x))) held.add(t.id)
    }
    for (const t of list) {
      if (!held.has(t.id)) continue
      t.status = 'interrupted'
      if (t.handoff) delete t.handoff.pendingReport
      t.holding = undefined
      t.finishedAt = Date.now()
      t.result = why + (t === task && t.result ? '\n\nLast report:\n' + t.result.slice(0, 19000) : '')
    }
    const recovery = chat.recovery || { at: Date.now(), tasks: [], agents: [] }
    chat.recovery = { ...recovery, tasks: [...new Set([...recovery.tasks, ...held])] }
    const file = path.join(this.dataDir, 'chats', task.chatId, 'tasks.json')
    if (!storage && !this.saveHandoff(file, list, list.filter(t => held.has(t.id)))) storage = true
    this.saveChats()
    this.saveChats.flush()
    for (const t of list) if (held.has(t.id)) this.emit({ type: 'task', task: t })
    const lead = this.lead(chat)
    if (lead) {
      const s = this.session(chat, lead)
      s.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'warn', action: { kind: 'resume' },
        text: 'Paused ' + [...held].join(', ') + '. ' + why + (storage ? ' The latest change could not be saved. Check free space and folder access.' : '') +
          ' Check files and any external jobs before choosing Continue.' })
      s.flush()
    }
    this.emit({ type: 'chat', chat })
  }

  private commitTask(task: Task, now = false): boolean {
    const chatId = task.chatId
    if (!this.chats.has(chatId) || !this.tasks.get(chatId)?.includes(task)) return false
    const file = path.join(this.dataDir, 'chats', chatId, 'tasks.json')
    if (task.handoff) {
      if (!this.saveHandoff(file, this.tasksOf(chatId), [task])) {
        this.holdHandoff(task, 'Ensemble could not save this handoff.', true)
        return false
      }
    } else {
      this.handoffStore.ordinaryEdit(file)
      this.taskWrites.put(file, () => this.tasksOf(chatId))
      if (now) this.taskWrites.flush(file)
    }
    this.emit({ type: 'task', task })
    this.countReviews(chatId)
    this.engine.task(task)
    return true
  }

  /** How much finished work in this chat waits for the person, kept on the chat: the sidebar and Running say it without its tasks. */
  private countReviews(chatId: string): void {
    const chat = this.chats.get(chatId)
    const list = this.tasks.get(chatId)
    if (!chat || !list) return
    const next = reviewsIn(list)
    if (chat.toReview?.n === next?.n && chat.toReview?.at === next?.at) return
    if (next) chat.toReview = next
    else delete chat.toReview
    this.saveChats()
    this.emit({ type: 'chat', chat })
  }

  /** Tasks are numbered within their chat (t1, t2, …), so a task is always looked up in its chat. */
  private findTask(chatId: string, taskId: string): Task | undefined {
    return this.tasksOf(chatId).find((x) => x.id === taskId)
  }

  // ----- studies as they happen (src/main/live-study.ts) -----

  onStep(session: AgentSession, ev: RuntimeEvent): void {
    if (ev.type === 'tool-page') return this.results.drafts.hear(session.chat.id, session.account.id, ev.id, session.chat.cwd, ev.piece)
    this.engine.step(session, ev)
    this.nowRunning.step(session, ev)
    this.studies.step(session.key, ev)
    if (session.account.provider !== 'claude') void this.fullNotes.step({ key: session.key, chatId: session.chat.id, nudge: (text) => session.nudge(text) }, ev)
    if (ev.type === 'tool-start' || ev.type === 'tool-input') {
      // One that works side by side with others has a copy of its own: the same name there is not the project's file.
      const own = this.tasksOf(session.chat.id).find((t) => t.parallel?.worker === session.account.id)?.worktree?.path
      this.undoKept?.stepBegins(session.chat.id, ev.id, own || session.chat.cwd, ev.type === 'tool-start' ? ev.name : undefined, ev.input)
      // Only for that look: a whole patch is not kept with the step.
      if (ev.input && typeof ev.input === 'object' && 'changes' in ev.input && 'diffs' in ev.input) delete ev.input.diffs
    } else if (ev.type === 'tool-end') {
      this.undoKept?.stepEnds(session.chat.id, ev.id)
      const did = this.whyKept && session.items.findLast((i) => i.id === ev.id)
      if (did?.kind === 'tool') {
        const saw = this.undo.seen(session.chat.id, ev.id)
        void this.why.then((w) => w.step(session.chat.id, session.chat.cwd, session.account.name, did, saw))
      }
    }
    // Stopped by the person: nothing is waited for any more. Otherwise what still runs decides.
    if (ev.type === 'background' && ev.stopped) this.own.forget(session.key)
    else if (ev.type === 'background' || ev.type === 'exit') this.own.changed(session, ev.type === 'background' ? ev.over : undefined)
  }

  waits(session: AgentSession): boolean {
    return this.studies.waits(session.key) || this.own.waits(session.key)
  }

  /** Work that goes on while something an agent started itself still runs. */
  private readonly own = new OwnWork({
    wait: (ms) => this.wait(ms),
    open: (s, taskId) => {
      if (!this.chats.has(s.chat.id) || !this.accounts.get(s.account.id) || this.quiet.has(s.chat.id)) return false
      const task = taskId ? this.findTask(s.chat.id, taskId) : undefined
      return !taskId || (task?.status === 'running' && !!task.holding && task.to === s.account.id)
    },
    wake: (s, text, taskId) => {
      const task = taskId ? this.findTask(s.chat.id, taskId) : undefined
      s.enqueue({ kind: 'team', text, origin: { kind: 'peer', name: 'Ensemble' }, itemIds: [], cause: task?.cause ?? s.lastCause, taskId, run: task ? this.runOfTask(s.account, task) : undefined })
    },
  })

  /** Everything that runs, in one list for the window. */
  readonly nowRunning: RunningNow = new RunningNow({
    sessions: (chatId) => this.sessionsOf(chatId),
    runs: (chatId) => (this.engine.on ? this.engine.runs?.list(chatId) : undefined) || [],
    passRun: (id) => !!this.engine.runs?.pass(id),
    stopRun: (id) => this.engine.runs?.stop(id) ?? { ok: false, why: 'There is no such command.' },
    own: this.own,
    emit: (ev) => this.emit(ev),
  })

  /** Keeps work to the time the person gave it (Chat.timeBox). */
  private readonly clockwork = new Clock({
    lead: (chat) => this.lead(chat),
    session: (chat, id) => this.sessions.get(`${chat.id}:${id}`),
    tasks: (id) => this.tasksOf(id),
    name: (id) => this.accounts.get(id)?.name || 'a teammate',
    out: (chat, lead) => this.stillOut(chat, lead.id) || chat.goal?.status === 'active',
    mute: (chat, lead) => this.quiet.has(chat.id) || !!this.unavailable(lead),
    wake: (chat, lead, text) => this.session(chat, lead).enqueue({ kind: 'team', text, origin: { kind: 'peer', name: 'Ensemble' }, itemIds: [], cause: chat.timeBox?.itemId ? [chat.timeBox.itemId] : this.session(chat, lead).lastCause }),
    changed: (chat) => {
      this.saveChats()
      this.emit({ type: 'chat', chat })
    },
  })

  /** Anything a request set off that still runs or waits to be read, besides a reply of this agent's own. */
  private stillOut(chat: Chat, accountId: string): boolean {
    const { tasks, agents } = this.underWay(chat, { id: accountId })
    const key = `${chat.id}:${accountId}`
    const s = this.sessions.get(key)
    // A report it has not read is work still out. The person's next message is not: it has a time of its own, or none.
    return tasks + agents > 0 || !!s?.linedUp((p) => this.reportsIn(s, p.itemIds).length > 0) || !!this.waiting.get(key)?.some((w) => this.reportsIn(s, w.itemIds).length > 0)
  }

  /** How long requests and tasks take, and what that says of the next one (src/main/pace-log.ts). */
  readonly pace: PaceWatch
  /** What is done and left, and what a chat waits for (src/main/standing.ts). */
  readonly standings: Standings

  private paceFeatures(chat: Chat | null, account: Account, a: { text: string; fit?: TaskProfile; way?: PaceAsk['way']; files?: Attachment[]; model?: string | null; effort?: string | null; box: boolean; cwd?: string }): PaceFeatures {
    const session = chat ? this.sessions.get(`${chat.id}:${account.id}`) : undefined
    return featuresOf({
      ...a, account, speed: chat?.pace,
      models: [a.model, account.model, session?.state.model, this.pace.modelOf.get(account.id), ...this.choices(account).filter((m) => m.isDefault).flatMap((m) => [m.value, m.label, m.description])],
      team: chat ? this.teamOf(chat).length : this.accounts.accounts.filter((x) => x.enabled).length,
      later: !!session?.items.some((i) => i.kind === 'turn'), place: this.pace.log.place(chat?.cwd ?? a.cwd),
    }, this.pace.log)
  }

  /** The message being written, as the window reads it (never its words): how long one like it usually takes. */
  paceFor(ask: PaceAsk): Guess | null {
    const chat = ask?.chatId ? this.chats.get(String(ask.chatId)) || null : null
    const account = this.accounts.get(String(ask?.to || '')) || this.lead(chat ?? undefined)
    if (!account) return null
    const way = ask.way === 'chat' && chat?.ultra ? 'ultra' : ask.way
    const like = { ...this.paceFeatures(chat, account, { text: '', fit: { kind: ask.kind, size: ask.size, parts: ask.parts } as TaskProfile, way, box: !!ask.box, cwd: ask.cwd ? String(ask.cwd) : undefined }), words: ask.words, files: ask.files, pictures: ask.pictures }
    const clean = cleanFeatures(like)
    return clean && this.pace.guess(clean)
  }

  /** Whether three versions may be offered for a new thing to look at: nothing in the project or the chat says how it has to look, and the person did not leave choices to the team. */
  async waysFor(chatId: string | null, cwd: string | null): Promise<boolean> {
    const chat = chatId ? this.chats.get(String(chatId)) : undefined
    if (chat?.youDecide || (chat && (this.guard.unattended(chat) || (await this.results.made(chat.id))?.some((s) => s.kind === 'page' || s.kind === 'app')))) return false
    const folder = chat?.cwd || String(cwd || '')
    // The home folder is no project: what lies there says nothing about this.
    return !folder || path.resolve(folder).toLowerCase() === os.homedir().toLowerCase() || !(await hasLook(folder))
  }

  /** Before a big job starts: who has room, and what happens when it runs out. */
  roomFor(chatId: string | null, leadId?: string | null): string | null {
    const chat = chatId ? this.chats.get(String(chatId)) : undefined
    const lead = (leadId && this.accounts.get(String(leadId))) || this.lead(chat)
    if (!lead) return null
    const seats = this.accounts.accounts
      .filter((a) => a.enabled && a.provider !== 'operator' && this.accounts.isReady(a.id))
      // The same accounts a takeover may go to (successor).
      .map((a) => ({
        name: a.name, usage: this.accounts.usage.get(a.id), lead: a.id === this.accounts.baseId(lead.id),
        can: (!chat || (this.engine.mayUse(chat, a) && !(attendedOnly(a.provider) && this.guard.unattended(chat)))) && !(a.provider === 'gemini' && geminiAlone(this.dataDir, this.host.geminiRelay)),
      }))
    return roomLine(seats, this.settings.handover !== false, Date.now())
  }

  /** "Start over" in Settings: what it learned of models, and of how long work takes. */
  async resetLearning(): Promise<void> {
    this.learning.reset()
    this.tuner.reset()
    await this.pace.log.reset()
  }

  /** "Ready in 20 minutes" with a message: the line that goes ahead of its words. The clock is the lead's; a teammate asked directly only gets the line. */
  private timeFor(chat: Chat, account: Account, minutes: number | undefined, item: Extract<Item, { kind: 'user' }>): string {
    if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return ''
    const now = this.clockwork.now()
    const box = this.lead(chat)?.id === account.id ? this.setTimeBox(chat.id, minutes, item.id).timeBox! : { from: now, at: now + minutes * 60_000 }
    item.readyBy = box.at
    return `${boxLine(box, now)}\n\n`
  }

  /** The turn an agent's program began by itself, when something of its own ended: it belongs to the task that waited for that. */
  ownTurn(session: AgentSession, taskId?: string): Pending | null {
    const task = taskId ? this.findTask(session.chat.id, taskId) : undefined
    // Nobody wants it any more.
    if (task?.status === 'cancelled' || this.quiet.has(session.chat.id)) return null
    const held = task?.status === 'running' && task.holding && task.to === session.account.id ? task : undefined
    return {
      kind: 'team', text: '(Something you had left running ended, and you went on with your work.)', origin: { kind: 'peer', name: 'Ensemble' }, itemIds: [],
      cause: held?.cause ?? session.lastCause, taskId: held?.id, study: session.lastStudy, run: held ? this.runOfTask(session.account, held) : undefined,
    }
  }

  private studyFacts(session: AgentSession, p: Pending): TurnFacts {
    const { id, name, provider } = session.account
    return {
      chatId: session.chat.id, who: { id, name, provider }, study: p.study, itemIds: p.itemIds, taskId: p.taskId, angle: p.taskId ? this.findTask(session.chat.id, p.taskId)?.title : undefined,
      reports: this.reportsIn(session, [...p.itemIds, ...(p.about || [])]),
    }
  }

  /** The tasks whose reports are among these rows. */
  private reportsIn(session: AgentSession | undefined, ids: string[]): string[] {
    const want = new Set(ids)
    return want.size ? (session?.items || []).flatMap((i) => (i.kind === 'peer' && i.tag === 'result' && i.taskId && want.has(i.id) ? [i.taskId] : [])) : []
  }

  /** Whether a study still has something coming: a task under way, a turn lined up, or either of them waiting for an allowance. */
  private studyAhead(s: LiveStudy): 'working' | 'waiting' | null {
    const mine = new Set(s.tasks)
    const tasks = this.tasksOf(s.chatId).filter((t) => mine.has(t.id) && (t.status === 'queued' || t.status === 'running'))
    if (tasks.some((t) => !t.parkedUntil)) return 'working'
    let held = tasks.length > 0
    for (const x of this.sessionsOf(s.chatId)) {
      const about = (ids: string[]): boolean => ids.includes(s.itemId) || this.reportsIn(x, ids).some((t) => mine.has(t))
      if (x.linedUp((p) => p.study === s.id || about(p.itemIds) || (!!p.taskId && mine.has(p.taskId)))) return 'working'
      held ||= (this.waiting.get(x.key) || []).some((w) => about(w.itemIds))
    }
    return held ? 'waiting' : null
  }

  onTurnStart(session: AgentSession, pending: Pending): false | void {
    const goes = this.beginTurn(session, pending)
    if (goes !== false) this.engine.turnStart(session, pending)
    if (goes !== false) this.clockwork.turnStart(session, pending)
    if (goes !== false && pending.kind !== 'ask') this.pace.turnStart(session.chat, session.account.id, pending.itemIds)
    if (goes !== false) this.studies.turnStart(session.key, this.studyFacts(session, pending), pending)
    return goes
  }

  private beginTurn(session: AgentSession, pending: Pending): false | void {
    const task = pending.taskId ? this.findTask(session.chat.id, pending.taskId) : undefined
    if (task?.handoff && (task.to !== session.account.id || (task.status !== 'queued' && !(task.status === 'running' && task.holding)))) return false
    if (session.account.spawned?.parallel && !task?.parallel) return false
    if (task?.parallel && (!this.parallelOwnerReady(task,session.account) || !verifiedCheckout(task))) {
      this.holdHandoff(task,'The approved sign-in or checkout changed. Check this task before continuing.')
      return false
    }
    const set = this.running.get(session.chat.id) || new Set<string>()
    set.add(session.account.id)
    this.running.set(session.chat.id, set)
    this.saveRunning()
    this.undoTurn(session, pending)
    if (pending.kind === 'user') {
      // Recovery consults these indexes before it reads any transcripts. A
      // fast crash used to orphan even a fully saved message for 250–400 ms.
      if (!session.chat.sessions[session.account.id]) this.saveChats.flush()
      this.saveRunning.flush()
    }
    // An agent started in the chat whose account has run out moves to one with room before this turn
    // runs, whatever brought the turn about, and is told what it had done so far.
    const a = session.account
    if (a.spawned && this.settings.handover && this.accounts.limitedUntil(a.id)) {
      const moved = this.rehome(session.chat, a)
      if (moved) {
        pending.text = `<recovery>\n${this.movedNote(moved)}\n</recovery>\n\n${pending.text}`
        if (pending.run?.model && typeof this.runFor(a, pending.run.model) === 'string') pending.run = undefined
      }
    }
    // Moved while it was not working, to share the work evenly: its conversation stayed behind, so it is told what it did.
    if (a.spawned?.moved) {
      const from = this.accounts.get(a.spawned.moved.from)
      const to = this.accounts.get(a.spawned.base)
      delete a.spawned.moved
      this.saveChats()
      if (from && to) pending.text = `<recovery>\n${this.movedNote({ from, to, memory: this.memoryOf(session.chat, a) }, 'even')}\n</recovery>\n\n${pending.text}`
    }
    // Written once the agent is where this turn really runs: an agent that just moved shows its new account.
    this.own.drop(session, pending.taskId)
    this.tracer.turnStart({ chatId: session.chat.id, agent: session.account, depth: this.depthOf(session.chat, session.account), kind: pending.kind, taskId: pending.taskId, cause: pending.cause, model: pending.run?.model, effort: pending.run?.effort })
    if (!task) return
    if (task.handoff) {
      pending.handoffAttempt = ++task.handoff.attempt
    }
    if (task.status === 'queued') {
      if (!this.setTask(task, 'running')) return false
    }
    else if (task.holding) {
      // Its owner is back at it, with what their own agents reported.
      task.holding = false
      if (!this.commitTask(task)) return false
    }
    this.limitAtStart(session, pending, task)
  }

  /** The tasks someone handed out that are still under way. */
  private outFrom(chat: Chat, account: Account): Task[] {
    return this.tasksOf(chat.id).filter((t) => t.from === account.id && (t.status === 'running' || t.status === 'queued'))
  }

  /** What is under way in a chat besides `account`'s own reply: tasks anyone handed out, and teammates mid-reply. */
  private underWay(chat: Chat, account: Pick<Account, 'id'>): { tasks: number; agents: number } {
    const tasks = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued').length
    let agents = 0
    for (const s of this.sessionsOf(chat.id)) if ((s.account.id !== account.id && (s.busy || s.state.queued > 0)) || this.own.waits(s.key)) agents++
    return { tasks, agents }
  }

  /**
   * Closes tasks that are marked as under way while nobody is working on them: their owner is not
   * replying, has nothing waiting to be read, and has no agents of its own still on parts of it.
   * (A reply can end without its task being closed, for example across a change of lead.) Left
   * open, such a task keeps whoever waits for its report, and a goal's check, waiting for ever.
   * It is closed as not finished and reported, so the assigner can decide what to do.
   */
  private sweepStale(chat: Chat): number {
    // A task runs only in a chat whose tasks were read since the app started: reading them for all the others too, one after the other, held the app up a few seconds after every start.
    if (this.quiet.has(chat.id) || !this.tasks.has(chat.id)) return 0
    const now = Date.now()
    let closed = 0
    for (const t of this.tasksOf(chat.id)) {
      const key = `${chat.id}:${t.id}`
      if (t.status !== 'running') {
        this.staleSince.delete(key)
        continue
      }
      const to = this.accounts.get(t.to)
      const s = this.sessions.get(`${chat.id}:${t.to}`)
      const alive = !!to && (!!s?.busy || (s?.state.queued || 0) > 0 || (this.waiting.get(`${chat.id}:${t.to}`) || []).length > 0 || this.outFrom(chat, to).some((x) => x.id !== t.id) || this.own.waits(`${chat.id}:${t.to}`, t.id))
      if (alive) {
        this.staleSince.delete(key)
        continue
      }
      const since = this.staleSince.get(key)
      if (since === undefined) {
        this.staleSince.set(key, now)
        continue
      }
      if (now - since < this.wait(STALE_TASK_MS)) continue
      this.staleSince.delete(key)
      this.setTask(t, 'failed', `${to?.name || 'Its owner'} stopped working on this without finishing it or reporting, so it was closed. Check what exists, and hand out again what is still needed.`)
      this.reportBack(t)
      closed++
    }
    return closed
  }

  /**
   * A task the new lead itself was on has nobody left to report to: leading replaces it. Left open
   * it would never close (its report would go to its own owner) and everything lined up behind it
   * would wait for ever. Returns the titles, so the new lead is told they are now part of leading.
   */
  private foldOwn(chat: Chat, next: Account): string[] {
    const own: string[] = []
    for (const t of this.tasksOf(chat.id)) {
      if (t.to !== next.id || t.from !== next.id || (t.status !== 'running' && t.status !== 'queued')) continue
      own.push(t.title)
      this.setTask(t, 'cancelled', `${next.name} took over as lead while on this, and carries it on as lead.`)
    }
    return own
  }

  /** The task someone is keeping open while agents of their own work on parts of it. */
  private heldBy(chat: Chat, account: Account): Task | undefined {
    return this.tasksOf(chat.id).find((t) => t.to === account.id && t.status === 'running' && t.holding)
  }

  onTurnEnd(session: AgentSession, pending: Pending, ev: TurnEnd): void {
    // Read first: what the turn was may be moved to someone else as it is settled.
    const facts = this.studyFacts(session, pending)
    if (this.engine.on) this.decide.read(session, pending, ev)
    try {
      this.settleTurn(session, pending, ev)
    } finally {
      this.studies.turnEnd(session.key, { status: ev.status, error: ev.error }, facts, pending)
    }
  }

  private settleTurn(session: AgentSession, pending: Pending, ev: TurnEnd): void {
    const chat = session.chat
    this.clockwork.turnOver(session, ev.status === 'done')
    this.undoKept?.turnOver(chat.id, () => this.undoQuiet(chat.id))
    const assignment = pending.taskId ? this.findTask(chat.id, pending.taskId) : undefined
    if (assignment?.handoff && (assignment.to !== session.account.id || assignment.handoff.attempt !== pending.handoffAttempt)) return
    if (ev.status === 'done') this.reportsRead(session, pending.text)
    this.hands.release(session)
    // ChatGPT and Grok accounts do not report their allowance as they work, so ask after each turn.
    if (session.account.provider === 'chatgpt' || (session.account.provider === 'grok' && ev.reason !== 'auth')) void this.accounts.refreshUsage(session.account.id)
    // Google's program answers without a model turn, but it has to be started for it: now and then, not after each reply.
    if (session.account.provider === 'gemini' && ev.reason !== 'auth') this.accounts.geminiAfterReply(session.account.id)
    if (session.account.provider === 'gemini' && ev.reason === 'auth') this.accounts.googleExpired(session.account.id)
    if (session.account.provider === 'grok' && ev.reason === 'auth') this.accounts.grokExpired(session.account.id)
    const set = this.running.get(chat.id)
    set?.delete(session.account.id)
    if (set && !set.size) this.running.delete(chat.id)
    this.saveRunning()
    this.tuner.turn(chat.id, session.account.id, session.state.model, ev.durationMs, ev.usage)
    // What the turn used, added to its chat and its task (src/shared/usage.ts).
    if (ev.usage) {
      chat.usage = addUsage(chat.usage, ev.usage)
      const owner = pending.taskId ? this.findTask(chat.id, pending.taskId) : undefined
      if (owner) owner.usage = addUsage(owner.usage, ev.usage)
      this.ledger.add({ ts: Date.now(), chatId: chat.id, chat: chat.title, accountId: session.account.id, account: session.account.name, model: session.state.model || undefined, taskId: owner?.id, task: owner?.title, usage: ev.usage, provider: session.account.provider, ...(session.account.spawned ? { base: baseOf(session.account) } : {}), ...(ev.steps ? { steps: ev.steps } : {}), ...(ev.context ? { ctx: ev.context } : {}) })

      this.saveChats()
    } else if (attendedOnly(session.account.provider) && ev.status !== 'interrupted' && (ev.resultText || ev.steps)) {
      // Google's CLI reports no tokens for a turn. It is still counted, so that an account at work does not look unused.
      this.ledger.add({ ts: Date.now(), chatId: chat.id, chat: chat.title, accountId: session.account.id, account: session.account.name, model: session.state.model || undefined, usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }, provider: session.account.provider, ms: ev.durationMs, ...(session.account.spawned ? { base: baseOf(session.account) } : {}) })
    }
    // The task's tool steps over all its turns, for its step limit.
    const stepsOf = pending.taskId ? this.findTask(chat.id, pending.taskId) : undefined
    if (stepsOf && ev.tools) stepsOf.steps = (stepsOf.steps || 0) + ev.tools
    // And the time it worked on it, for its time limit. Kept through a restart, a new try and a move to another account.
    if (stepsOf && ev.workedMs) stepsOf.workedMs = (stepsOf.workedMs || 0) + ev.workedMs
    // The agent's process died under it, which is not the agent failing: give the same work one more go.
    // A live correction or a lost receipt may already have taken effect.
    // Only a person can decide whether to try that work again.
    const mayRetry = !ev.noReplay
    if (this.lostTalk(session, pending, ev)) {
      const task = pending.taskId ? this.findTask(chat.id, pending.taskId) : undefined
      if (task && (task.status === 'running' || task.status === 'queued')) this.setTask(task, 'queued')
      delete chat.sessions[session.account.id]
      this.contextSent.delete(session.key)
      this.methodsTold.delete(session)
      this.saveChats()
      session.recycle()
      const known = untagged(this.memoryOf(chat, session.account, 12_000))
      session.enqueue({ ...pending, anew: true, text: `<recovery>\nYour program no longer has your earlier conversation in this chat, so this is a fresh one.${known ? ` From the app's own record of it:\n${known}\n` : ''}\nFiles you wrote are still on disk: look at what exists before redoing anything.\n</recovery>\n\n${pending.text}`, itemIds: [] }, true)
      return
    }
    const died = mayRetry && ev.status === 'error' && ev.reason === 'other' && DIED.test(ev.error || '') && this.chats.has(chat.id) && !this.quiet.has(chat.id)
    if (assignment?.handoff && (assignment.status === 'running' || assignment.status === 'queued') &&
      (died || ev.reason === 'limit' || !!pending.stepTo || (!mayRetry && ev.status === 'error'))) {
      this.holdHandoff(assignment, !mayRetry ? 'The reply ended without confirmation. Check what was done before retrying.' : died ? 'The worker process stopped before confirming the result.' : 'The worker reached its allowance limit before confirming the result.')
      pending.onDone?.(ev)
      return
    }
    if (died && pending.kind !== 'ask') {
      const task = pending.taskId ? this.findTask(chat.id, pending.taskId) : undefined
      if (task && !task.retried && (task.status === 'running' || task.status === 'queued')) {
        task.retried = true
        this.setTask(task, 'queued')
        session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${session.account.name}'s process stopped unexpectedly. It was started again and is carrying on with "${task.title}".` })
        this.begin(task, 'your process stopped unexpectedly while you were on this task and was started again. Your conversation is intact. Look at what is already done before redoing anything, then finish the task and report as usual.')
        return
      }
      if (!task && !pending.retried) {
        session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${session.account.name}'s process stopped unexpectedly. It was started again and is carrying on.` })
        session.enqueue(
          { ...pending, retried: true, text: `<recovery>\nYour process stopped unexpectedly in the middle of this and was started again. Your conversation is intact. Look at what is already done before redoing anything, then carry on.\n</recovery>\n\n${pending.text}`, itemIds: [] },
          true,
        )
        return
      }
    }
    // It opened a service that takes a restart: the same work goes on with it, as one piece for whoever waits for it.
    const opening = session.opening.splice(0)
    if (opening.length) session.recycle()
    if (opening.length && ev.status === 'done' && this.chats.has(chat.id) && !this.quiet.has(chat.id)) {
      session.enqueue({ ...pending, text: `<service-open>\n${opening.join(' and ')} ${opening.length > 1 ? 'are' : 'is'} open now. Go on with what you were doing. If the tools are not there, the service is not connected for this account: say so, and go on without it.\n</service-open>`, itemIds: [], parts: undefined, images: undefined }, true)
      return
    }
    // The strongest model ran into its own limit while the account still has allowance:
    // the same work carries on one model down instead of failing or changing hands.
    if (mayRetry && pending.stepTo) {
      const next = pending.stepTo
      const task = pending.taskId ? this.findTask(chat.id, pending.taskId) : undefined
      if (task && (task.status === 'running' || task.status === 'queued')) this.setTask(task, 'queued')
      session.recycle()
      session.enqueue(
        {
          ...pending,
          stepTo: undefined,
          stepped: true,
          run: { ...pending.run, model: next },
          text: `<recovery>\nThe model you were running reached its usage limit partway through this, and you were started again on another model. Your conversation is intact. Look at what is already done before redoing anything, then carry on.\n</recovery>\n\n${pending.text}`,
          itemIds: [],
        },
        true,
      )
      return
    }
    // The new lead has read what it was told when it took over, and what was passed on to it.
    if (chat.leadIn && !chat.handoff && ev.status === 'done' && this.lead(chat)?.id === session.account.id) {
      delete chat.leadIn
      this.saveChats()
    }
    // The connection or the provider failed, not the work: with a job, what it was given is kept and tried again.
    const again = ev.status === 'error' && mayRetry && !assignment?.handoff && pending.kind !== 'ask' && this.chats.has(chat.id) && !this.quiet.has(chat.id) ? this.engine.failed(session, pending, ev) : undefined
    if (again?.why === 'outage' && !pending.taskId) {
      const rows = [...new Set([...pending.itemIds, ...(pending.about || [])])]
      for (const id of rows) session.patch(id, { queued: true })
      const pieces = pending.parts?.length ? pending.parts : [{ text: pending.text, itemIds: rows, user: pending.kind === 'user' }]
      const kept = pieces.filter((x) => x.text.trim())
      // Together with anything that comes meanwhile, as one message once it answers again.
      const list = this.waiting.get(session.key) || []
      const note = '<recovery>\nThe connection was lost partway through this. Look at what is already done before redoing anything, then carry on.\n</recovery>'
      this.waiting.set(session.key, [...(list.some((w) => w.text === note) ? [] : [{ text: note, itemIds: [] }]), ...list, ...kept.map((x) => ({ text: x.text, itemIds: x.itemIds, user: x.user }))])
      this.wakeIn(chat, session.account, again.at - Date.now())
    }
    // Out of allowance while reading reports or the user's message: what it was given waits for
    // the refill, or for whoever takes over, rather than being lost with the failed reply.
    if (mayRetry && ev.status === 'error' && ev.reason === 'limit' && !pending.taskId && (pending.kind === 'team' || pending.kind === 'user') && this.chats.has(chat.id) && !this.quiet.has(chat.id)) {
      const rows = [...new Set([...pending.itemIds, ...(pending.about || [])])]
      for (const id of rows) session.patch(id, { queued: true })
      // Kept piece by piece, so a message among them can still be taken back on its own.
      const pieces = pending.parts?.length ? pending.parts : [{ text: pending.text, itemIds: rows, user: pending.kind === 'user' }]
      const until = this.accounts.limitedUntil(session.account.id)
      const kept = pieces.filter((x) => x.text.trim())
      // Everything is held first, then it is decided once whether someone else takes it all.
      kept.forEach((x, i) => this.holdDry(chat, session.account, { text: x.text, itemIds: x.itemIds, user: x.user }, until, i === kept.length - 1))
      // A started agent moves to an account with room and reads it there now, rather than waiting for the refill.
      if (session.account.spawned && this.settings.handover && kept.length) {
        const moved = this.rehome(chat, session.account)
        if (moved) {
          const list = this.waiting.get(session.key) || []
          list.unshift({ text: `<recovery>\n${this.movedNote(moved)}\n</recovery>`, itemIds: [] })
          this.waiting.set(session.key, list)
          this.deliverWaiting(chat, session.account)
        }
      }
    }
    // The lead's reply ended on the limit with nothing to hold (it was answering a question): it still hands over.
    else if (mayRetry && ev.status === 'error' && ev.reason === 'limit' && this.settings.handover && this.lead(chat)?.id === session.account.id) this.failover.considerLead(chat, { hit: true })
    const handed = ev.reason === 'limit' && this.lead(chat)?.id !== session.account.id && chat.cover?.from === session.account.id
    pending.onDone?.(ev)
    if (!this.chats.has(chat.id)) return
    // Not the end of it: something the agent started itself for this still runs, and its program goes on when that ends.
    const own = this.own.turnEnded(session, pending, ev)
    const goesOn = [this.engine.turnEnd(session, pending, ev), own, this.decide.goesOn(session, pending, ev)].some(Boolean)
    if (own) session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${session.account.name} is waiting for ${jobWords(session.state.waitsFor || [])}, and goes on when that ends. Keep Ensemble open until then.` })
    if (pending.taskId) {
      const task = this.findTask(chat.id, pending.taskId)
      if (task && session.state.model) task.ranOn = session.state.model
      if (task && (task.status === 'running' || task.status === 'queued')) {
        // A finished task, or one that failed at its work, says something about the model. A stop or a limit does not.
        const waiting = goesOn || (ev.status === 'done' && this.outFrom(chat, session.account).length > 0)
        const unsaid = ev.status === 'done' && !incompleteReport(ev.resultText) && !!task.nearLimit?.past && task.nearLimit.to === session.account.id && !saysDone(ev.resultText)
        const incomplete = ev.status === 'done' && (unsaid || incompleteReport(ev.resultText))
        if (ev.status === 'done' && !waiting && !incomplete) {
          this.learning.outcome(session.state.model, true, task)
          // Finishing is not evidence of good work: a test or build its own work ran (from the trace) is.
          const ranOn = session.state.model
          void this.evidence(chat.id, { kind: 'task', taskId: task.id }).then(
            (e) => {
              const proof = this.learning.proveFrom(ranOn, task, e)
              // Skills this agent read while on the task get the outcome: tests passed or an independent review said yes, or a run failed.
              const kind = proof === 'fail' ? 'bad' : proof === 'pass' || (!e.uncertain.length && e.reviewed.some((r) => r.ok && !r.earlier)) ? 'good' : null
              if (kind) this.skills.settle({ chatId: chat.id, accountId: task.to, since: task.startedAt || task.createdAt, kind })
            },
            () => {},
          )
        } else if (ev.status === 'error' && ev.reason === 'other' && !DIED.test(ev.error || '') && this.learning.workFailure(ev.error)) this.learning.outcome(session.state.model, false, task)
        if (waiting) {
          // They handed parts of this to agents of their own and stopped to wait for them. The
          // task is not finished: it stays open, and what they say once those reports are in is the report.
          task.holding = true
          this.commitTask(task)
        } else if (ev.status === 'done') {
          task.holding = false
          this.setTask(task, incomplete ? 'failed' : 'done', ev.resultText.trim() ? ev.resultText.trim() + (unsaid ? '\n\n(From Ensemble: this task was past its limit and its report does not begin with "Outcome: done", so it is not counted as finished. Check what is left before handing it out again.)' : '') : 'No report returned. Inspect any changes before retrying. Dependent work was stopped.')
          this.reportBack(task)
        } else if (ev.status === 'interrupted' && this.haltedTasks.has(`${chat.id}:${task.id}`)) {
          // The app stopped it (a loop, or past its limits): the assigner gets what was seen of it, why, and how to go on.
          const halted = this.haltedTasks.get(`${chat.id}:${task.id}`)!
          this.haltedTasks.delete(`${chat.id}:${task.id}`)
          // Stop pressed in the same instant: the report is kept on the task, and nobody is set going by it.
          const personStopped = this.stoppedBy.get(`${chat.id}:${task.id}`) === 'you' || this.quiet.has(chat.id)
          this.stoppedBy.delete(`${chat.id}:${task.id}`)
          task.stopped = halted.limit ? 'limit' : 'loop'
          this.setTask(task, 'failed', this.stoppedFacts(session, task, halted))
          if (!personStopped) this.reportBack(task)
          else this.nobodyToTell(task)
        } else if (ev.status === 'interrupted') {
          const by = this.stoppedBy.get(`${chat.id}:${task.id}`)
          this.stoppedBy.delete(`${chat.id}:${task.id}`)
          this.setTask(task, 'cancelled', by ? `Stopped by ${by} before it finished.` : 'Stopped by the user before it finished.')
          // Whoever stopped it knows already.
          if (!by && !this.quiet.has(chat.id)) this.reportBack(task)
        } else if (again?.why === 'outage') {
          this.putOff(task, again.at, 'the connection was lost while this was under way, and is back. Some of it may already be done: check what exists before redoing anything.')
        } else if (session.account.spawned?.copy) {
          // Nobody else can go on as a copy: the part goes back to the lead, or to whoever leads by then.
          this.setTask(task, 'failed', [ev.reason === 'limit' ? 'The usage allowance ran out.' : ev.error || 'It ended with an error.', BACK, ev.resultText.trim() && `Partial output:\n${ev.resultText.trim()}`].filter(Boolean).join('\n\n'))
          this.reportBack(task)
        } else if (mayRetry && ev.reason === 'limit' && this.moveTask(task, session.account, pending)) {
          // Someone with allowance left has picked it up; the assigner need not be woken.
        } else if (mayRetry && !task.handoff && ev.reason === 'other' && (task.modelWhy || task.model) && !task.escalated && this.escalate(task, session)) {
          // The cheaper model the app or the lead picked could not finish it: one more go, a step up.
        } else if (mayRetry && ev.reason === 'limit' && this.park(task, session.account)) {
          // It waits for the allowance to refill and starts by itself.
        } else if (again) {
          // Nobody knows when it refills: it is looked at again in a while.
          this.putOff(task, again.at, 'the usage allowance ran out while this was under way. Some of it may already be done: check what exists before redoing anything.')
        } else {
          const why = !mayRetry ? 'Delivery uncertain. Check what was done before retrying.' :
            ev.reason === 'limit'
              ? `${session.account.name} ran out of usage allowance before finishing, and nobody else was free to take it. Give this to another teammate later or do it yourself.`
              : ev.reason === 'auth'
                ? `${session.account.name} is signed out and could not run this.`
                : ev.error || 'The task ended with an error.'
          this.setTask(task, 'failed', ev.resultText.trim() ? `${why}\n\nPartial output:\n${ev.resultText.trim()}` : why)
          this.reportBack(task)
        }
      }
    }
    if (ev.resultText.trim()) this.touch(chat, ev.resultText)
    else this.touch(chat)

    const lead = this.lead(chat)
    if (ev.status === 'done' && ev.steps && !this.rooms?.shared(chat.id)) this.saver.known.learn(chat.cwd, this.saver.checksOf(session.items))
    if (ev.status === 'done' && session.account.id === lead?.id) this.noteSoon(chat)
    // A lead close to the end of its window hands over at the end of a reply, while work goes on.
    if (ev.status === 'done' && session.account.id === lead?.id) this.failover.considerLead(chat)
    // In Ultra, agents whose stage is over are sent home once they have sat idle a while.
    if (session.account.id === lead?.id && this.ultraOf(chat)) this.sweepSoon(chat)
    // A run in Ultra or Go crazy is over when the lead has answered and nothing is out or waiting:
    // from then on the chat is back to what it is set to (Ultra if it is switched on, else ordinary).
    // Going crazy, a first reply that started too few agents is sent back once (before the run could end).
    this.crazyFloor(session, pending, ev)
    // Memory with receipts: once the chat goes quiet, one look back (the lead's turns only; never a watch's chat).
    if (ev.status === 'done' && !session.account.spawned) this.reviewer.soon(chat, session.account.id)
    if (session.account.id === lead?.id && ev.status === 'done' && this.ultraRun.has(chat.id) && !goesOn && !session.busy && !session.state.queued && !this.tasksOf(chat.id).some((t) => t.status === 'running' || t.status === 'queued')) this.markUltra(chat, null)
    // A goal in play, or a loop's run, brings its own news: the check's verdict, the loop ending.
    const byGoal = again?.why === 'outage' || this.auto.afterTurn(session, pending, ev)
    // Something its work left failed goes back to it first: the end of the work is then told by that (src/main/repair.ts).
    const mending = this.repairs.afterTurn(session, pending, ev, goesOn)
    const ownNews = byGoal || mending || pending.auto?.of === 'loop'
    this.clockwork.turnEnd(session, ev.status === 'done' && !goesOn && !mending && pending.kind !== 'ask' && pending.auto?.of !== 'loop')
    if (pending.kind !== 'ask') this.pace.turnEnd(chat, session.account.id, ev.status, goesOn || (mending && ev.status === 'done'))
    // The end of the work is news, not each reply of the lead while others are still at it. Without "You decide" the
    // answer to something the person wrote in between is news too, and so is work that waits hours for its allowance.
    // Several parts on their way into one result count as well: the lead hears of the whole when the last one is in.
    const job = this.engine.jobOf(chat.id)
    const parts = job?.parts || []
    const out = this.tasksOf(chat.id)
    const answer = pending.kind === 'user' && !out.some((t) => t.cause?.some((id) => pending.cause?.includes(id)))
    const more = ev.status === 'done' && (!!chat.youDecide || (!!job && !answer)) &&
      (out.some((t) => t.status === 'running' || (t.status === 'queued' && (!!chat.youDecide || !t.parkedUntil))) || (parts.length > 1 && parts.some((p) => p.state !== 'joined' && p.state !== 'failed')))
    const worthTelling = !ownNews && !handed && !goesOn && !more && (pending.kind === 'user' || (pending.own && !pending.taskId) || session.account.id === lead?.id)
    if (worthTelling && ev.status !== 'interrupted' && this.settings.notifications && !this.host.isFocused() && !this.hushed(chat)) this.sayEnded(session, ev)
  }

  /** A notice that work has ended says what came of it, with its picture (shared/notice.ts): looked up a moment later, once the record of the reply is written. */
  private sayEnded(session: AgentSession, ev: TurnEnd): void {
    const { chat, account } = session
    const since = Date.now() - Math.max(0, ev.durationMs || 0) - 5_000
    const say = (thing: Thing | null): void => {
      if (this.host.isFocused() || !this.chats.has(chat.id)) return
      const n = endNotice({ who: account.name, ok: ev.status === 'done', text: ev.resultText || ev.error || '', chat: chat.title, since, thing })
      this.host.notify(n.title, n.body, { chatId: chat.id, accountId: account.id }, { look: n.look, done: ev.status === 'done' })
    }
    if (ev.status !== 'done' || this.lead(chat)?.id !== account.id) return say(null)
    setTimeout(() => void this.things.one(chat.id).then(say, () => say(null)), 700)
  }

  /** Hands a finished task's report to whoever assigned it, waking them if idle. */
  private reportBack(task: Task): void {
    if (task.status === 'interrupted' && task.handoff) return
    // Taken back when the user stopped the lead: its ending is not reported.
    if (this.takenBack.delete(`${task.chatId}:${task.id}`)) return this.nobodyToTell(task)
    const chat = this.chats.get(task.chatId)
    const from = this.accounts.get(task.from)
    const to = this.accounts.get(task.to)
    if (!chat || !from || !to || from.id === to.id) return this.nobodyToTell(task)
    // Called off is news as well: whoever waits for it has to know that it does not come.
    if (this.engine.on && !task.handoff && !task.unsaid) {
      task.unsaid = true
      this.commitTask(task)
    }
    const s = this.session(chat, from)
    const result = task.result || ''
    const item: Item = {
      id: task.handoff?.pendingReport || uid('g'),
      kind: 'peer',
      ts: Date.now(),
      from: to.id,
      tag: 'result',
      text: result,
      taskId: task.id,
      title: task.title,
      status: task.status,
      queued: s.busy,
    }
    const recordReport = () => {
      s.add(item)
      if (task.handoff?.pendingReport === item.id) s.afterSaved(item.id, () => this.delivered(task, item.id))
    }
    const open = this.tasksOf(chat.id).filter((t) => t.from === from.id && (t.status === 'running' || t.status === 'queued'))
    const block = this.reportText(task)
    // No allowance left to read it with: it waits for the refill, or for a new lead.
    const dry = this.accounts.limitedUntil(from.id)
    if (dry) {
      item.queued = true
      recordReport()
      this.holdDry(chat, from, { text: block, itemIds: [item.id] }, dry)
      return
    }
    // An idle reader is woken at once: a report that follows joins the reply this one sets off. Where it could not,
    // the ones that finish close together are waited for. Only a person who chose to have reports held until all of
    // them are in (settings.holdReports) saves the replies in between. The last one, and trouble, never wait.
    // Nor does a reply under way that can take it in. One about another request cannot: the setting holds there too.
    const cause = task.cause?.length ? task.cause : [task.id]
    const joinable = s.busy && (!this.settings.holdReports || sameRequest(cause, s.cause))
    const gather = task.status !== 'done' || !open.length || joinable ? 0 : this.settings.holdReports ? HOLD_MS : s.readsAtStep ? 0 : GATHER_MS
    if (gather) {
      item.queued = true
      recordReport()
      this.hold(chat, from, { text: block, itemIds: [item.id] }, gather)
      return
    }
    recordReport()
    const pre = this.takeWaiting(chat, from)
    const still = open.length ? `\n\nStill out: ${open.map((t) => `${t.id} with ${this.accounts.get(t.to)?.name || t.to}`).join(', ')}.` : '\n\nNo other tasks are out.'
    // Someone who is not the lead was waiting on this for a task of their own: the turn it wakes them for belongs to that task.
    const held = this.heldBy(chat, from)
    const owed = !open.length && !held && this.lead(chat)?.id === from.id
      ? '\n\nCheck the actual result against the user’s request and latest corrections. Resolve conflicting reports and repair gaps, including cancelled dependencies, before answering. Verify the integrated result where possible and state any remaining limits.'
      : held && !open.length ? `\n\nEverything you handed out for your own task ${held.id} ("${held.title}") is back. Check it, finish what is left, and write your report: your next message is what goes back to whoever gave you that task.` : ''
    s.enqueue({
      kind: 'team',
      text: `${this.catchUp(chat, from)}${pre.text}${block}${still}${owed}`,
      origin: { kind: 'peer', name: to.name },
      itemIds: [...pre.itemIds, item.id],
      taskId: held?.id,
      // The turn belongs to that task, so it runs on the model and effort the task was given, not on the agent's default.
      run: held ? this.runOfTask(from, held) : undefined,
      // In the middle of the very work this was handed out from: read there, at the next step, rather than after it.
      joins: held ? undefined : { work: task.parentTaskId, cause: [...new Set([...cause, ...this.reportsIn(s, pre.itemIds).flatMap((id) => { const t = this.findTask(chat.id, id); return t?.cause?.length ? t.cause : [id] })])] },
    })
  }

  /** A task's report as its reader gets it. */
  private reportText(task: Task): string {
    const used = usedLine(task.usage)
    return `${resultTag(task.id)} from="${esc(this.accounts.get(task.to)?.name || 'a teammate')}" title="${esc(task.title)}" status="${task.status}"${used ? ` used="${esc(used)}"` : ''}>\n${untagged(task.result || '')}${readNot(this.passedOn(task))}\n</task-result>`
  }

  // ----- a report counts as read when a reply that had it ended well (10.0) -----
  //
  // On its way it can be lost at every step: the app closes, the lead runs out of allowance and another takes over, both.
  // So it is the task that knows (Task.unsaid), not a row in somebody's conversation. The rows only say where it is.

  /** Finished parts of the chat's job that nobody has read about yet. */
  private owedOf(chat: Chat): Task[] {
    const job = this.engine.jobOf(chat.id)
    return job ? this.tasksOf(chat.id).filter((t) => t.unsaid && !t.handoff && t.status !== 'queued' && t.status !== 'running' && t.status !== 'interrupted' && job.tasks.includes(t.id)) : []
  }

  /** The newest row of a task's last report in a conversation. */
  private reportRow(s: AgentSession, task: Task): Extract<Item, { kind: 'peer' }> | undefined {
    const row = s.items.findLast((i) => i.kind === 'peer' && i.tag === 'result' && i.taskId === task.id)
    return row?.kind === 'peer' && row.ts >= (task.finishedAt || 0) ? row : undefined
  }

  /** It stands in this conversation, and a reply ended well after it. */
  private hasRead(s: AgentSession, row: Item): boolean {
    return row.kind === 'peer' && !row.queued && !row.awaitingReply && !row.passed && s.items.slice(s.items.indexOf(row) + 1).some((i) => i.kind === 'turn' && i.status === 'done')
  }

  /** A reply ended well: the reports in front of it are read. */
  private reportsRead(session: AgentSession, text: string): void {
    const late: Task[] = []
    for (const t of this.tasksOf(session.chat.id)) {
      if (!t.unsaid || t.from !== session.account.id) continue
      const row = this.reportRow(session, t)
      if (row && !row.passed) {
        if (!this.hasRead(session, row)) continue
      } else if (!text.includes(resultTag(t.id))) continue
      delete t.unsaid
      if (row && !row.passed) this.commitTask(t)
      else late.push(t)
    }
    // A report that came along with a change of lead has no row here: its reply is on disk first, or a crash between the two would lose it.
    const last = session.items.at(-1)
    if (late.length && last) session.afterSaved(last.id, () => late.forEach((t, i) => void this.commitTask(t, i === late.length - 1)))
  }

  /** Nobody waits for this report, or it is known: it holds nothing up. */
  private nobodyToTell(task: Task): void {
    if (!task.unsaid) return
    delete task.unsaid
    this.commitTask(task)
  }

  /**
   * Leaves a report nobody has read with its reader, unless it is there or was read. Says who that is, when it is to be
   * read now. `cut`: the app was closed in between, and what was in the middle of being read is given again with that reply.
   */
  private leaveOwed(chat: Chat, task: Task, cut: boolean): Account | undefined {
    const lead = this.lead(chat)
    let reader = this.accounts.get(task.from)
    // Only a lead gives work to somebody it did not start. Two files say who leads and who gave it: a crash can leave them apart.
    if (lead && reader?.id !== lead.id && !task.parentTaskId && (!reader || (!reader.spawned && this.accounts.get(task.to)?.spawned?.by !== reader.id))) {
      reader = lead
      task.from = lead.id
      this.commitTask(task)
    }
    if (!reader || reader.spawned?.gone) return void this.nobodyToTell(task)
    const s = this.session(chat, reader)
    const own = this.reportRow(s, task)
    if (own && this.hasRead(s, own)) return void this.nobodyToTell(task)
    const tag = resultTag(task.id)
    if (s.carries(tag)) return undefined
    if ((this.waiting.get(s.key) || []).some((w) => w.text.includes(tag) || (own && w.itemIds.includes(own.id)))) return reader
    if (cut && own && !own.passed && s.unfinished?.inputs.includes(own)) return undefined
    let ids: string[] = []
    if (own) {
      // The same row, not a second one of the same report.
      s.patch(own.id, { queued: true, passed: undefined })
      ids = [own.id]
    } else if (!this.sessionsOf(chat.id).some((x) => this.reportRow(x, task))) {
      const row: Item = { id: uid('g'), kind: 'peer', ts: Date.now(), from: task.to, tag: 'result', text: task.result || '', taskId: task.id, title: task.title, status: task.status, queued: true }
      s.add(row)
      ids = [row.id]
    }
    this.hold(chat, reader, { text: `${this.reportText(task)}\n(From Ensemble: this report came in before, and the work was interrupted until now. If you have dealt with it already, go on from there.)`, itemIds: ids }, false)
    return reader
  }

  /** The same work came back from the checks again: whoever has it goes on with it one model up, when the app chose the model. */
  private stepUp(task: Task): boolean {
    const a = this.accounts.get(task.to)
    const up = a && !task.escalated && (task.modelWhy || !task.model) && this.settings.smartModels ? this.stronger(a, task.ranOn || task.model) : undefined
    const pin = tierOfModel(a?.model)
    const tier = tierOfModel(up?.value)
    if (!up || (pin && tier && TIER_ORDER.indexOf(tier) < TIER_ORDER.indexOf(pin))) return false
    task.escalated = true
    task.model = up.value
    task.modelLabel = up.label
    task.modelWhy = `${up.label}. The checks failed on this twice, so it goes on one step up`
    task.effort = undefined
    return true
  }

  /** Tries a task again one model up, after the model the app picked for it failed at it. */
  private escalate(task: Task, session: AgentSession): boolean {
    const up = this.stronger(session.account, task.ranOn || task.model)
    if (!up) return false
    // An account's hand-picked model is the most it uses.
    const pin = tierOfModel(session.account.model)
    const upTier = tierOfModel(up.value)
    if (pin && upTier && TIER_ORDER.indexOf(upTier) < TIER_ORDER.indexOf(pin)) return false
    const was = this.choices(session.account).find((m) => m.value === task.model)?.label || familyOf(task.ranOn)?.name || 'The cheaper model'
    task.escalated = true
    task.model = up.value
    task.modelLabel = up.label
    task.modelWhy = `${up.label}. ${was} could not finish this, so it is being tried again one step up`
    task.effort = undefined
    this.setTask(task, 'queued')
    const assigner = this.accounts.get(task.from)
    if (assigner) this.session(session.chat, assigner).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${was} could not finish "${task.title}", so ${session.account.name} is trying again on ${up.label}.` })
    this.begin(task, `this was tried on ${was} first, which could not finish it. You are running a stronger model now. Look at what is already done before redoing anything.`)
    return true
  }

  /**
   * Hands a task whose owner ran out of allowance to the next best teammate. With handover on, a
   * task may move up to MAX_MOVES times and to the other provider when its own has nobody, and an
   * agent started in the chat keeps its task and moves to an account with room instead.
   */
  private moveTask(task: Task, from: Account, pending?: Pending): boolean {
    const chat = this.chats.get(task.chatId)
    const assigner = this.accounts.get(task.from)
    if (!chat || !assigner) return false
    const auto = this.settings.handover
    if (auto ? (task.moves || 0) >= MAX_MOVES : !!task.movedFrom) return false
    if (auto && from.spawned) return this.rehomeTask(task, from, pending)
    // Picture work waits for an account that can make pictures rather than going to one that cannot.
    const pictures = from.provider === 'chatgpt' && (task.kind || kindOf(task.title, task.brief)) === 'media'
    const next = this.pick(chat, { exclude: [from.id, task.from], provider: from.provider }) || (auto && !pictures ? this.pick(chat, { exclude: [from.id, task.from] }) : null)
    if (!next) return false
    const memory = this.memoryOf(chat, from, 2500)
    task.movedFrom = from.id
    task.moves = (task.moves || 0) + 1
    task.to = next.id
    task.startedAt = undefined
    // The same model and effort, when the new owner has them.
    const kept = this.runFor(next, task.model, task.effort)
    const run = typeof kept === 'string' ? undefined : kept.run
    if (!run) task.model = task.modelLabel = task.effort = task.modelWhy = undefined
    task.holding = false
    this.setTask(task, 'queued')
    const owner = this.session(chat, assigner)
    const card = owner.items.find((i) => i.kind === 'delegate' && i.taskId === task.id)
    if (card) owner.patch(card.id, { to: next.id })
    this.handedOver(owner, { from: from.id, to: next.id, why: 'out', until: this.accounts.limitedUntil(from.id), of: 'task', names: [task.title], passed: [{ what: 'past', text: `The task as it was given${memory ? `, and what ${from.name} had done of it` : ''}` }] })
    const target = this.session(chat, next)
    const item: Item = { id: uid('g'), kind: 'peer', ts: Date.now(), from: assigner.id, tag: 'task', text: task.brief, taskId: task.id, title: task.title, queued: target.busy }
    target.add(item)
    target.enqueue({
      kind: 'task',
      text: `<task id="${task.id}" from="${esc(assigner.name)}" title="${esc(task.title)}">\n${untagged(task.brief)}\n\nNote from the app: ${from.name} started this task and ran out of usage allowance partway. Some of it may already be done on disk. Check what exists before redoing anything.${untagged(memory.replace('What you had done so far', `What ${from.name} had done so far`))}${this.clockwork.forTask(task)}\n</task>`,
      origin: { kind: 'peer', name: assigner.name },
      itemIds: [item.id],
      taskId: task.id,
      run,
    })
    return true
  }

  /**
   * An agent started in the chat whose account ran out: it moves to the account with the most room
   * (the same provider first) for its next turn. A conversation cannot cross accounts, so it starts a
   * fresh one there and is given a short account of what it did so far. Returns null when no account has room.
   */
  private rehome(chat: Chat, agent: Account, opts: { to?: Account; quiet?: boolean } = {}): { from: Account; to: Account; memory: string } | null {
    const sp = agent.spawned
    // A copy is one of its lead's conversation, and that lives with the lead's account.
    if (!sp || sp.gone || sp.parallel || sp.copy) return null
    const from = this.accounts.get(sp.base)
    if (!from) return null
    const to = opts.to || this.pick(chat, { exclude: [from.id], provider: agent.provider }) || this.pick(chat, { exclude: [from.id] })
    if (!to) return null
    const memory = this.memoryOf(chat, agent)
    sp.base = to.id
    agent.provider = to.provider
    agent.configDir = to.configDir
    // Moved because its account ran out: that move's note says what the even-share note would, so only one is given.
    if (!opts.quiet) delete sp.moved
    // The conversation lives with the old account; the next turn starts a new one on the new account.
    delete chat.sessions[agent.id]
    this.sessions.get(`${chat.id}:${agent.id}`)?.recycle()
    this.saveChats()
    this.emit({ type: 'chat', chat })
    const by = this.accounts.get(sp.by)
    if (by && !opts.quiet) this.handedOver(this.session(chat, by), { from: from.id, to: to.id, why: 'out', until: this.accounts.limitedUntil(from.id), of: 'agent', names: [agent.name], passed: memory ? [{ what: 'past', text: `${agent.name}: a summary of its work so far` }] : [] })
    return { from, to, memory }
  }

  /**
   * Shares a chat's agents out over the accounts that can take work, when an older version (or a
   * dry spell) left them piled on one: agents move from the account carrying the most to the one
   * carrying the least until they are within one of each other. Only agents that are not working
   * move, those with the least to lose first, and each is told with its next turn. Returns how many moved.
   */
  private respread(chat: Chat): number {
    let moved = 0
    const count = (id: string): number => this.agentsOn(chat, id)
    // Working, holding its task open, queued or cut short: those stay where their conversation is.
    const fixed = (a: Account): boolean =>
      !!this.sessions.get(`${chat.id}:${a.id}`)?.busy || this.tasksOf(chat.id).some((t) => t.to === a.id && (t.status === 'running' || t.status === 'queued' || t.status === 'interrupted'))
    for (const provider of ['claude', 'chatgpt', 'gemini', 'grok'] as const) {
      const all = this.accounts.accounts.filter((a) => a.enabled && a.provider === provider)
      const open = all.filter((a) => this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id) && this.accounts.supply(a.id).state === 'ok')
      if (!open.length || all.length < 2) continue
      for (let guard = 0; guard < 400; guard++) {
        const least = [...open].sort((a, b) => count(a.id) - count(b.id))[0]
        // A branch may sit up to 2 ahead on its lead's account (pick's home bonus), so only a wider gap is shared out.
        const fullest = [...all].sort((a, b) => count(b.id) - count(a.id)).filter((a) => a.id !== least.id && count(a.id) - count(least.id) > 2)
        // What moving costs an agent: nothing when it never ran, a summary in place of its conversation otherwise.
        const cost = (a: Account): number => (chat.sessions[a.id] ? 1 : 0)
        let agent: Account | undefined
        for (const most of fullest) {
          agent = (chat.agents || []).filter((a) => !a.spawned?.gone && a.spawned?.base === most.id && !fixed(a)).sort((a, b) => cost(a) - cost(b))[0]
          if (agent) break
        }
        if (!agent?.spawned) break
        const from = agent.spawned.base
        const had = !!chat.sessions[agent.id]
        if (!this.rehome(chat, agent, { to: least, quiet: true })) break
        // One that never ran has nothing to be told; one moved twice keeps where it first was.
        if (had) agent.spawned.moved = agent.spawned.moved || { from }
        moved++
      }
    }
    if (moved) this.saveChats()
    return moved
  }

  /**
   * The first start after an update: chats that were under way adopt the new version. Agents an
   * older version piled on one account are shared out over the accounts that can take work, and a
   * chat the update's restart cut short is picked up again by itself. (Briefings are renewed
   * anyway: an agent whose briefing changed is given the new one with its next turn.)
   */
  private recalibrate(opts: { spread: boolean; resume: boolean }): void {
    const recent = Date.now() - 3 * 86400e3
    for (const chat of [...this.chats.values()]) {
      if (chat.updatedAt < recent) continue
      // Cut by the app's own "restart to update" (never by an ordinary quit): only the tasks cut at this start go again.
      const cutNow = this.cutNow.get(chat.id)
      // And only work that was under way shortly before that restart: a chat that last moved long ago was not cut by it.
      // A job goes on through its own door (src/main/engine/resume.ts), and only there.
      const cut = opts.resume && !this.engine.jobOf(chat.id) && !!chat.recovery && !!cutNow && Date.now() - cutNow.at < UPDATE_RESUME_MS
      const moved = opts.spread && (chat.agents || []).some((a) => !a.spawned?.gone) ? this.respread(chat) : 0
      if (!moved && !cut) continue
      this.openChat(chat.id)
      const lead = this.lead(chat)
      const shared = moved ? `${moved === 1 ? "1 of this chat's agents was" : `${moved} of this chat's agents were`} moved so that the accounts share the work evenly; ${moved === 1 ? 'it carries' : 'each carries'} on with a summary of what it did.` : ''
      if (lead) {
        this.session(chat, lead).add({
          id: uid('n'),
          kind: 'notice',
          ts: Date.now(),
          level: 'info',
          text: cut ? `Ensemble was updated to ${this.host.version} while the team was working here, so the work was picked up again by itself.${shared ? ` ${shared[0].toUpperCase()}${shared.slice(1)}` : ''}` : `Ensemble was updated to ${this.host.version}. ${shared[0].toUpperCase()}${shared.slice(1)}`,
        })
      }
      if (cut) void this.resumeChat(chat.id, { only: cutNow.tasks, agents: cutNow.agents }).catch((e) => console.error('[recalibrate]', (e as Error).message))
    }
  }

  // Save pending writes without tearing down live sessions if the installer cannot start.
  /** What a restart now would cut short, for one that waits until nothing is (update-quiet.ts). */
  underWayNow(): { agents: number; asks: number; errand: boolean } {
    let agents = 0
    let asks = 0
    for (const s of this.sessions.values()) {
      if (!s.busy && !s.state.queued && !s.state.waitsFor?.length && !this.waits(s)) continue
      agents++
      if (s.state.phase === 'waiting') asks++
    }
    // Between two rounds of a repair nobody is at work for a moment. One that waits for allowance may wait for hours: that holds nothing up.
    if (!agents) for (const c of this.chats.values()) if (this.repairs.busy(c.id) && c.repair?.wait !== 'allowance') agents++
    const { errand, queue } = this.operator.view()
    return { agents, asks, errand: queue.length > 0 || (!!errand && !['done', 'failed', 'stopped'].includes(errand.status)) }
  }

  flushBeforeUpdate(): void {
    for (const session of this.sessions.values()) session.flush(true)
    this.saveRunning.flush()
    this.saveChats.flush()
    this.taskWrites.flush()
    this.handoffStore.disk.whole()
    this.fullAccess.flush()
    this.studies.flush()
    this.engine.flush()
  }

  /**
   * "Restart to update" was chosen: the next start knows the work it cuts was cut by the app itself,
   * and picks it up without asking. An ordinary quit (which may also install a waiting update) does not.
   */
  markUpdateRestart(): void {
    writeJson(this.file('update-restart.json'), { at: Date.now(), from: this.host.version })
  }

  /** What an agent that moved accounts is told before anything else on its new account. */
  private movedNote(m: { from: Account; to: Account; memory: string }, why: 'out' | 'even' = 'out'): string {
    return `You were moved from ${m.from.name}'s account to ${m.to.name}'s ${why === 'even' ? "so that the team's accounts share the work evenly" : `because ${m.from.name} ran out of usage`}. Your earlier conversation stayed behind, so this is a fresh one. Files you wrote are still on disk: look at what exists before redoing anything.${untagged(m.memory) || '\n\n(No record of earlier work in this chat.)'}`
  }

  /** A started agent's task, after its account ran out partway: the agent moves to an account with room and starts the task again there. */
  private rehomeTask(task: Task, agent: Account, pending?: Pending): boolean {
    const chat = this.chats.get(task.chatId)
    if (!chat) return false
    const moved = this.rehome(chat, agent)
    if (!moved) return false
    task.movedFrom = moved.from.id
    task.moves = (task.moves || 0) + 1
    task.holding = false
    // A model the old account had and the new one lacks is dropped; the app picks again.
    if (task.model && typeof this.runFor(agent, task.model, task.effort) === 'string') task.model = task.modelLabel = task.effort = task.modelWhy = undefined
    this.setTask(task, 'queued')
    const reading = pending?.kind === 'team' && pending.text.trim() ? `\n\nWhat you were reading when it stopped:\n${truncate(pending.text.trim(), 6000)}` : ''
    this.begin(task, `${this.movedNote(moved)}${reading}`)
    return true
  }

  /**
   * A short account of an agent's work in this chat so far, from what the app recorded: the tasks
   * it was given, what it did, what it said. Empty when there is nothing.
   */
  private memoryOf(chat: Chat, agent: Account, max = 5000): string {
    const s = this.sessions.get(`${chat.id}:${agent.id}`)
    if (!s) return ''
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const lines: string[] = []
    let did: string[] = []
    const flush = (): void => {
      if (did.length) lines.push(`Steps: ${[...new Set(did)].slice(-12).join('; ')}.`)
      did = []
    }
    for (const it of s.items) {
      if (it.kind === 'tool') {
        if (it.status !== 'done' || it.name.startsWith('mcp__team__')) continue
        const d = describeTool(it.name, it.input)
        did.push(`${d.done}${d.target ? ` ${d.target}` : ''}`)
        continue
      }
      if (it.kind === 'peer' && it.tag === 'task') {
        flush()
        lines.push(`Task from ${name(it.from)}, "${it.title || 'a task'}": ${truncate(it.text.trim(), 600)}`)
      } else if (it.kind === 'peer' && it.tag === 'result') {
        flush()
        lines.push(`Report from ${name(it.from)} on "${it.title || 'a task'}": ${truncate(it.text.trim(), 500)}`)
      } else if (it.kind === 'user' && !it.withdrawn && it.text.trim()) {
        flush()
        lines.push(`The user said: ${truncate(it.text.trim(), 600)}`)
      } else if (it.kind === 'assistant' && it.text.trim()) {
        flush()
        lines.push(`You said: ${truncate(it.text.trim(), 800)}`)
      }
    }
    flush()
    const kept: string[] = []
    let used = 0
    for (let i = lines.length - 1; i >= 0 && used + lines[i].length < max; i--) {
      kept.unshift(lines[i])
      used += lines[i].length
    }
    return kept.length ? `\n\nWhat you had done so far, oldest first:\n${kept.join('\n')}` : ''
  }

  /** The agents someone started in a chat and that are still here. */
  private agentsOf(chat: Chat, by: Account): Account[] {
    return (chat.agents || []).filter((a) => a.spawned?.by === by.id && !a.spawned.gone)
  }

  // One human-reviewed group. Resolve all sign-ins from cached state, never
  // from a tool request, and re-check the exact choices just before admission.
  private parallelProfile(a: Account): string {
    return createHash('sha256').update(JSON.stringify([a.id, a.provider, a.configDir,
      this.accounts.statuses.get(a.id)?.email, this.accounts.statuses.get(a.id)?.organization])).digest('hex')
  }

  /** Aliases of a known sign-in share one reservation. A missing account
   * address is never a universal identity across all providers or profiles. */
  private parallelAliases(id: string): string[] {
    const a = this.accounts.get(id)
    if (!a) return []
    const email = this.accounts.statuses.get(id)?.email?.trim().toLowerCase()
    const keys = [a.provider + '/profile/' + (a.configDir ? path.resolve(a.configDir).normalize('NFKC').toLowerCase() : '')]
    if (email) keys.push(a.provider + '/login/' + email)
    return keys
  }

  private parallelState(session: AgentSession, turn: string): ParallelState {
    const { chat, account } = session
    if (this.settings.parallelWork !== true || !session.canPlanParallel || !turn || session.state.runId !== turn ||
        this.chats.get(chat.id) !== chat || this.sessions.get(session.key) !== session ||
        this.lead(chat)?.id !== account.id || account.spawned || this.guard.unattended(chat) ||
        this.guard.gateFor(chat.id,account.id) || this.ultraOf(chat) || chat.goal?.status === 'active') {
      throw Error('Use an ordinary attended chat and enable Review parallel work in Settings.')
    }
    if (this.settings.worktrees === false || chat.worktrees === false) throw Error('Turn on separate worktrees for this chat and in Settings first.')
    for (const c of this.chats.values()) {
      if (!c.protectedHistory && c.id !== chat.id) continue
      this.tasksOf(c.id)
      if (this.blockedHandoff(c.id)) throw Error(this.handoffWarning)
    }
    const tasks = [...this.tasks.values()].flat()
    if (tasks.some(t => t.chatId === chat.id && (t.status === 'running' || t.status === 'queued'))) {
      throw Error('Wait for the current assignments in this chat to settle.')
    }
    const capacity = this.capacity()
    const other = [...this.sessions.values()].filter(s => !s.account.spawned && (s.busy || s.state.queued)).length
    const limit = Math.min(this.spawnRoom(chat, account), Math.max(0, capacity.more - other))
    if (limit < 2) throw Error('Keep the work together. Computer and agent limits leave room for '+limit+' more workers.')
    const owners: ParallelState['owners'] = []
    const held: ParallelState['held'] = []
    const profiles = new Set([this.parallelProfile(account)])
    const choices = this.placementFor(chat).rows
    const used = new Set(this.parallelAliases(account.id))
    for (const r of choices) {
      if (!r.open && this.accounts.get(r.id)?.enabled) for (const k of this.parallelAliases(r.id)) used.add(k)
    }
    for (const { id, open, reason } of choices) {
      const a = this.accounts.get(id)
      if (!a) continue
      if (!open) { held.push({name:a.name,reason}); continue }
      const aliases = this.parallelAliases(id)
      if (aliases.some(k=>used.has(k))) {
        held.push({ name:a.name, reason:'Shares a reserved sign-in' })
        continue
      }
      const match = selectedModel(this.choices(a),a.model)
      const how = match ? this.runFor(a,match.value,a.effort || undefined) : undefined
      if (!match || !how || typeof how === 'string' || how.run.model !== match.value || how.run.effort === 'persistent') {
        held.push({name:a.name, reason:'Choose an available model and ordinary effort in Accounts'})
        continue
      }
      const u = this.accounts.usage.get(id)
      for (const key of aliases) used.add(key)
      profiles.add(this.parallelProfile(a))
      owners.push({base:id, name:a.name, provider:PROVIDER_NAMES[a.provider], model:match.value, label:match.label,
        effort:how.run.effort || undefined, unknown:!(u?.session || u?.weekly)})
    }
    return { chatId:chat.id, lead:account.id, cwd:chat.cwd, permission:chat.permission, target:this.settings.worktreeRoot,
      limit, owners, held, binding:[...profiles].join(':'), tasks }
  }

  private async proposeParallel(session: AgentSession, input: unknown, signal?: AbortSignal) {
    const turn = session.state.runId
    const id = session.chat.id
    if (!turn || !session.canPlanParallel || signal?.aborted) return 'There is no active, attended request for a plan.'
    if (this.parallelOffers.has(id)) return 'There is already a proposal here. Wait for its decision.'
    const offer = new AbortController()
    this.parallelOffers.set(id, offer)
    try {
      return await offerParallel({
        state: () => this.parallelState(session,turn),
        ask: (preview,stop) => {
          this.reviewedTurns.set(session,turn)
          return session.reviewParallel(preview,stop)
        },
        commit: batch => this.startParallel(session,batch),
        notice: text => session.add({id:uid('n'),kind:'notice',level:'warn',ts:Date.now(),text}),
      },input,AbortSignal.any([offer.signal,signal || session.turnSignal]))
    } finally {
      if (this.parallelOffers.get(id) === offer) this.parallelOffers.delete(id)
    }
  }

  /** New helpers are visible, scoped to this group and bound to the exact
   * accounts on the card. No scheduler can move them onto the lead. */
  private startParallel(session: AgentSession, group: ParallelBatch): string {
    const { chat, account } = session
    const roster = chat.agents
    const rows = this.tasksOf(chat.id)
    const agents: Account[] = []
    const added: Task[] = []
    const stamp = Date.now()
    const titles = new Set(this.teamOf(chat).map(a=>a.name.toLowerCase()))
    const used = new Set(this.teamOf(chat).map(a=>a.accent))
    for (const [i,job] of group.jobs.entries()) {
      const owner = group.owners[i]
      const base = this.accounts.get(owner.base)!
      const start = job.id.slice(0,23)
      let name = start
      for (let n=2; titles.has(name.toLowerCase()); n++) name = start+' '+n
      titles.add(name.toLowerCase())
      const worker: Account = {
        id:uid('worker'), name, provider:base.provider, configDir:base.configDir,
        accent:ACCENTS.find(c=>!used.has(c)) || ACCENTS[i%ACCENTS.length],
        role:job.title, model:owner.model, effort:owner.effort || null, enabled:true,createdAt:stamp,
        spawned:{ chatId:chat.id,base:base.id,by:account.id,depth:1,at:stamp,parallel:true },
      }
      used.add(worker.accent)
      const brief = [job.brief, 'Inputs: '+(job.reads.join(', ') || 'no other declared files'),
        'Change only: '+job.writes.join(', '), 'Return evidence for: '+job.check,
        'Run the relevant checks here. Include actual results and unresolved risks. Stay in this checkout. No additional workers, publishing, media sharing or external actions.'].join('\n')
      const handoff = admitAssignment({ to:base.id, title:job.title, model:owner.model, effort:owner.effort, brief,
        worktree:true,requestKey:'group.'+group.batch+'.'+i },account.id,rows)
      if (typeof handoff === 'string') throw Error(handoff)
      const task: Task = {
        id:'t'+(rows.length+i+1),chatId:chat.id,from:account.id,to:worker.id,brief,title:job.title,
        createdAt:stamp,status:'queued',kind:'code',model:owner.model,modelLabel:owner.label,effort:owner.effort,
        worktreeWanted:true,worktree:group.trees[i],handoff,
        parallel:{ batch:group.batch, job:job.id, repo:group.before.repo, check:job.check,
          reads:job.reads,writes:job.writes,owner:owner.base,worker:worker.id,profile:this.parallelProfile(base) },
      }
      agents.push(worker)
      added.push(task)
    }
    chat.agents = [...(roster || []),...agents]
    const file = path.join(this.dataDir,'chats',chat.id,'tasks.json')
    const length = rows.length
    rows.push(...added)
    if (!this.registerProtected(chat) || !this.saveHandoff(file,rows,added)) {
      rows.length = length
      chat.agents = roster
      this.saveChats()
      this.saveChats.flush()
      throw Error('Cannot save the complete group. Check the chat storage.')
    }
    // Past this point ownership is durable. Never tell the planner to clean
    // these checkouts even if the window or a specific worker fails.
    const list = added.map((t,i)=>t.id+' ('+agents[i].name+')').join(', ')
    try {
      for (const a of agents) {
        this.accounts.register(a)
        this.placed(a.spawned!.base)
      }
      this.emit({type:'chat',chat})
      for (const [i,task] of added.entries()) {
        const a = agents[i]
        session.add({ id:uid('w'),kind:'spawn',ts:stamp,agentId:a.id,name:a.name,role:task.title,base:a.spawned!.base })
        session.add({ id:uid('d'),kind:'delegate',ts:stamp,taskId:task.id,to:task.to,title:task.title,brief:task.brief })
        this.emit({ type:'task',task })
      }
      for (const task of added) if (task.status === 'queued') this.begin(task)
      return 'Accepted '+list+'. Each worker has its own checkout and returns a report when finished.'
    } catch {
      for (const task of added) if (task.status === 'queued') {
        try { this.holdHandoff(task,'The group stopped during dispatch. Check which tasks actually started.') } catch { /* retained on disk */ }
      }
      return 'Saved '+list+'. Dispatch was interrupted. Inspect these tasks and branches before continuing.'
    }
  }

  /** Existing operation keys survive switching the option off. This never opts
   * a new request into durable delivery without the setting enabled. */
  private admission(chat: Chat, from: Account, args: Assignment): Task['handoff'] | string {
    if (!this.settings.protectedHandoffs && !chat.protectedHistory && args.requestKey === undefined) return
    const rows = this.tasksOf(chat.id)
    if (this.blockedHandoff(chat.id)) return this.handoffWarning
    const accepted = admitAssignment(args, from.id, rows)
    if (typeof accepted === 'string' || this.settings.protectedHandoffs) return accepted
    if (args.requestKey !== undefined) return 'Protect handoffs is off. This new keyed request was not started.'
  }

  private assign(chat: Chat, from: Account, args: Assignment, admitted?: Task['handoff'], asSpawned = false): string {
    const brief = (args.brief || '').trim()
    if (!brief) return 'The brief is empty. Describe the work.'
    const handoff = admitted ?? this.admission(chat, from, args)
    if (typeof handoff === 'string') return handoff
    const asked = (args.to || '').trim()
    const auto = !asked || /^(auto|anyone|any)$/i.test(asked)
    const isLead = this.lead(chat)?.id === from.id
    const mine = this.agentsOf(chat, from)
    let to: Account | null | undefined
    if (auto && !isLead) {
      // Someone who is not the lead hands work to the agents they started themselves.
      if (!mine.length) return 'You have not started any agents of your own yet. Start one with spawn_agent (it can take the task in the same call), or do the work yourself.'
      to = [...mine].sort((a, b) => Number(this.session(chat, a).busy) - Number(this.session(chat, b).busy) || this.session(chat, a).state.queued - this.session(chat, b).state.queued)[0]
    } else if (auto && this.settings.idleAccounts) {
      to = this.idleAccount(chat, args.model, args.effort)
      if (!to) return 'No free sign-in can take this automatic assignment. Keep the work with its owner. Do not retry or start extra agents to bypass the reserve.'
    } else if (auto) {
      // A model named for the task decides which kind of teammate can take it.
      const provider = this.providerOfModel(args.model)
      const wantsTop = this.isTop(args.model)
      // An account with room comes first, of either provider, before one that is running low.
      const options = { exclude: [from.id], provider: provider || undefined, wantsTop, spareLead: true }
      // Whoever knows these files already starts sooner than whoever has the most allowance.
      const known = this.accounts.get(this.engine.knows(chat.id, `${args.title}\n${args.brief}`) || '')
      const mine = known && !known.spawned && known.id !== from.id && (!provider || known.provider === provider) && known.enabled && this.engine.mayUse(chat, known) && this.accounts.isReady(known.id) && this.accounts.supply(known.id).state === 'ok' && !this.session(chat, known).busy
      to = mine ? known : this.pick(chat, { ...options, roomy: true }) || this.pick(chat, options)
      if (!to) return this.spawnRoom(chat, from) > 0 ? 'No other account can take work right now. Start an agent for it with spawn_agent (it works on your account), or do it yourself.' : 'Nobody on the team can take work right now (signed out or out of allowance). Do this yourself, or tell the user.'
    } else {
      to = this.accounts.byName(asked, chat.id)
      if (!to || !to.enabled || to.spawned?.gone) return `There is no teammate called "${asked}". Call roster to see who is on the team, or pass "auto".`
      if (to.id === from.id) return 'That is you. Do the work yourself or pick a teammate.'
      if (!isLead && to.spawned?.by !== from.id) {
        return `Tasks from you go to the agents you started yourself${mine.length ? ` (${mine.map((a) => a.name).join(', ')})` : ''}. ${to.name} is not one of them: use message to tell them something, ask to put a question to them, or spawn_agent to start an agent of your own for this.`
      }
      const st = this.accounts.statuses.get(to.id)
      if (st?.state !== 'ready') return `${to.name} is not available right now (${st?.state === 'signed-out' ? 'signed out' : 'not ready'}). Pick someone else or pass "auto".`
      const until = this.accounts.limitedUntil(to.id)
      // A started agent moves to an account with room when its next turn starts; a whole account cannot.
      if (until && !(to.spawned && this.settings.handover && this.pick(chat, { exclude: [this.accounts.baseId(to.id)] }))) return `${to.name} has no usage allowance left until ${clock(until)}. Pick someone else, pass "auto", or do it yourself.`
    }

    if (to.spawned?.parallel) return 'That worker belongs to a reviewed group. Request changes in its review or choose another teammate.'
    const how = this.runFor(to, args.model, args.effort)
    if (typeof how === 'string') return how

    const list = this.tasksOf(chat.id)
    // Tasks this one is lined up behind.
    const after = [...new Set((Array.isArray(args.after) ? args.after : String(args.after || '').split(/[\s,]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean))]
    for (const id of after) {
      const dep = list.find((t) => t.id === id)
      if (!dep) return `There is no task ${id} in this chat to wait for. \`roster\` lists the tasks.`
      if (dep.status === 'interrupted') return `Task ${id} was interrupted. Resume it before lining up work behind it.`
      if (dep.status === 'failed' || dep.status === 'cancelled') return `Task ${id} did not finish (${dep.status}), so nothing can be lined up behind it. Hand it out again first, or give this task without waiting for it.`
    }
    // Work that is one piece is not handed on, and two do not change the same files at once (engine/lead.ts).
    const shaped = admitted || to.spawned?.copy || this.ultraOf(chat) || chat.goal?.mode ? undefined : this.engine.give(chat, from, { title: args.title, brief, to: to.id }, asSpawned)
    if (shaped?.no) return shaped.no
    for (const id of shaped?.after || []) if (!after.includes(id)) after.push(id)
    const waitingOn = after.filter((id) => list.find((t) => t.id === id)?.status !== 'done')
    const task: Task = {
      id: `t${list.length + 1}`,
      chatId: chat.id,
      ...(handoff ? { handoff } : {}),
      ...this.causeNow(chat.id, from.id),
      parentTaskId: this.session(chat, from).currentTaskId,
      title: truncate(args.title.trim() || brief.split('\n')[0], 90),
      brief,
      from: from.id,
      to: to.id,
      status: 'queued',
      createdAt: Date.now(),
      model: how.run.model || undefined,
      modelLabel: how.run.model ? this.choices(to).find((m) => m.value === how.run.model)?.label || how.run.model : undefined,
      effort: how.run.effort || undefined,
      after: after.length ? after : undefined,
      waitingOn: waitingOn.length ? waitingOn : undefined,
      worktreeWanted: to.spawned?.copy ? false : typeof args.worktree === 'boolean' ? args.worktree : undefined,
    }
    this.wordWaits(task)
    if (handoff && !this.registerProtected(chat)) return 'Cannot save this chat. The assignment did not start. Check free space and folder access.'
    list.push(task)
    this.studies.taskMade(this.session(chat, from).key, task.id)
    if (!this.setTask(task, 'queued')) return 'This assignment could not be saved. No worker was started. Check free space and folder access before retrying.'

    if (auto && isLead && this.settings.idleAccounts) this.placed(to.id)
    this.session(chat, from).add({ id: uid('d'), kind: 'delegate', ts: Date.now(), taskId: task.id, to: to.id, title: task.title, brief })
    if (this.lead(chat)?.id === from.id) {
      this.floorSoon(chat)
      this.threeHands(chat, from)
    }
    const who = `${to.name}${auto ? ' (picked as the freest teammate)' : ''}${how.label ? `, running ${how.label}` : ''}`
    if (waitingOn.length) {
      return `Task ${task.id} is lined up for ${who}. It starts by itself when ${waitingOn.join(' and ')} ${waitingOn.length === 1 ? 'is' : 'are'} done, and their reports go to ${to.name} with the brief. Its own report will reach you as a <task-result> message.`
    }
    // Waiting behind someone while another sits free is time lost: the lead is told who that is.
    const busy = this.session(chat, to).busy
    const free = busy && !auto && isLead ? this.pick(chat, { exclude: [from.id, to.id], provider: to.provider, spareLead: true, roomy: true }) : null
    const ahead = !busy ? '' : ' They are busy, so it starts when their current work ends.' +
      (free && !this.session(chat, free).busy ? ` ${free.name} is free now: unless this needs ${to.name}, call it off with cancel_task and hand it to ${free.name}.` : '')
    this.begin(task)
    const taken = task.to !== to.id ? this.accounts.get(task.to)?.name : undefined
    return `Task ${task.id} is with ${taken ? `${taken}, who was free: ${to.name} is busy` : who}.${taken ? '' : ahead} Their report will arrive on its own as a <task-result> message, ${this.settings.holdReports ? 'together with the others once everything you handed out is in' : 'handed to you the moment it is in: between two of your steps if you are still at work, or in a new turn'}. Do not wait, sleep or poll for it: carry on with other work, or end your turn now.`
  }

  // ----- a copy of the lead instead of a fresh helper (src/main/split.ts) -----

  /**
   * The lead starts a helper for a part, and all that speaks for a copy holds: a copy of its own conversation, as it is at
   * this moment, takes it. Null: a fresh helper, as ever. Only Claude's program was tried with a copy made in the middle
   * of a reply, and a copy works on the lead's own account, so that one must have room.
   */
  private copyFor(chat: Chat, from: Account, args: SpawnArgs, helper: Account, run: RunSpec): Account | null {
    if (!this.engine.on || from.provider !== 'claude' || from.spawned || this.lead(chat)?.id !== from.id || !this.mayCopy(chat, from)) return null
    if (this.settings.idleAccounts || this.settings.protectedHandoffs || chat.protectedHistory || this.accounts.supply(from.id).state !== 'ok') return null
    const session = this.session(chat, from)
    const kept = chat.sessions[from.id]!
    const part = { title: args.title || args.role || '', brief: args.brief || '' }
    const model = this.convModel.get(session.key)
    // What a fresh one would run: its place in the team may put it a step below the lead.
    const theirs = run.model || this.smartRun(chat, { ...helper, id: helper.spawned!.base }, { ...part, kind: kindOf(part.title, part.brief) } as Task)?.model
    const known = (a: Account, m?: string | null): string => selectedModel(this.choices(a), m)?.value ?? (m || 'default')
    const asked = this.askedOf(session)
    const why = whyFresh({
      ...part, role: args.role, asked: asked.text, full: !!this.ultraOf(chat),
      same: helper.provider === from.provider && known(helper, theirs) === known(from, model),
      picked: !!(args.account?.trim() && !/^(auto|any|anyone)$/i.test(args.account.trim())) || !!args.model?.trim() || !!args.effort?.trim() || !!args.after?.length,
      others: this.teamOf(chat).filter((a) => a.id !== from.id).map((a) => a.name),
      carries: this.carries(session),
    })
    if (why || taken(part, this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued'))) return null
    const agent: Account = {
      ...helper,
      id: `hand-${uid().slice(0, 8)}`,
      name: handName(from.name, chat.agents || []),
      configDir: from.configDir,
      accent: from.accent,
      model: model && model !== 'default' ? model : from.model,
      effort: session.state.requestedEffort || from.effort,
      role: truncate(part.title || 'a part of the work', 160),
      spawned: { chatId: chat.id, base: from.id, by: from.id, depth: 1, at: Date.now(), copy: true },
    }
    chat.agents = [...(chat.agents || []), agent]
    chat.sessions[agent.id] = { ...kept, fork: true, costBase: undefined, usageBase: undefined }
    this.accounts.register(agent)
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return agent
  }

  /** The person's words for the job under way, and when they came. */
  private askedOf(session: AgentSession): { text: string; at: number } {
    const said = session.items.flatMap((i) => (i.kind === 'user' && !i.withdrawn ? [i] : []))
    const last = said.at(-1)
    // “Yes, go ahead” is about what was said before it.
    const before = last && last.text.trim().split(/\s+/).length <= 10 ? said.at(-2) : undefined
    return { text: [before?.text, last?.text].filter(Boolean).join('\n'), at: last?.ts ?? 0 }
  }

  /** About how many tokens a conversation has in the middle of a reply: what its program last said, and all that came since. */
  private carries(session: AgentSession): number {
    const { context, turnStartedAt } = session.state
    let chars = 0
    for (const it of session.items) {
      if (context && it.ts < (turnStartedAt || 0) - 3000) continue
      chars += it.kind === 'tool' ? (it.output?.length || 0) + JSON.stringify(it.input ?? '').length : 'text' in it && typeof it.text === 'string' ? it.text.length : 0
    }
    return (context?.used ?? STARTS) + Math.round(chars / 3.5)
  }

  /** The line that names the parts says what three hands mean, while it is true: the lead and two copies, a part each, as it was measured. */
  private threeHands(chat: Chat, lead: Account): void {
    const session = this.session(chat, lead)
    const { text, at } = this.askedOf(session)
    const shape = shapeOf(text)
    const row = session.items.findLast((i) => i.kind === 'notice' && i.ts >= at && i.text.startsWith(shape.why))
    if (row?.kind !== 'notice' || shape.parts.length !== 3) return
    const out = this.tasksOf(chat.id).filter((t) => t.from === lead.id && t.createdAt >= at)
    const three = out.length === 2 && out.every((t) => this.accounts.get(t.to)?.spawned?.copy) && !this.ultraOf(chat) && /opus/i.test(session.state.model || this.convModel.get(session.key) || '')
    const now = three ? `${shape.why} ${THREE}` : shape.why
    if (row.text !== now) session.patch(row.id, { text: now })
  }

  /** What has passed on a copy's finished part, by the app's own record. Empty: nothing, or something is red. */
  private passedOn(task: Task): string {
    const a = this.accounts.get(task.to)
    const chat = this.chats.get(task.chatId)
    if (!chat || !a?.spawned?.copy || task.status !== 'done') return ''
    return proof(this.session(chat, a).items, (file) => this.results.lastLook(chat.id, file), chat.cwd)
  }

  /** A copy whose part is over, however it ended, goes once its program is at rest: its place is free, and what it did stays readable. */
  private handGoes(task: Task): void {
    if (!this.accounts.get(task.to)?.spawned?.copy) return
    const go = (): void => {
      const a = this.accounts.get(task.to)
      if (!this.chats.has(task.chatId) || !a?.spawned || a.spawned.gone) return
      if (this.sessions.get(`${task.chatId}:${a.id}`)?.busy) return void setTimeout(go, 500).unref?.()
      void this.removeAgent(task.chatId, a.id).catch((e) => console.error('[split]', (e as Error).message))
    }
    setImmediate(go)
  }

  // ----- starting agents inside a chat -----

  /**
   * Starts a new agent in the chat on behalf of `by`. The agent is a full teammate with a
   * conversation of its own; it works on an account's sign-in and allowance, and answers to
   * whoever started it. With a brief, it is handed its first task in the same breath.
   */
  private spawn(chat: Chat, by: Account, args: SpawnArgs): string {
    if (this.blockedHandoff(chat.id)) return this.handoffWarning
    if (args.requestKey !== undefined && !args.brief?.trim()) return 'Include a first brief with a protected helper request.'
    // Deduplicate before choosing an account or allocating a second helper. The
    // signature describes the request, independent of the auto-generated name.
    const admitted = args.brief?.trim() ? this.admission(chat, by, {
      to: 'helper:' + JSON.stringify([args.name, args.role, args.account]),
      title: args.title || args.role || '', brief: args.brief, model: args.model,
      effort: args.effort, after: args.after, requestKey: args.requestKey,
    }) : undefined
    if (typeof admitted === 'string') return admitted
    const depth = this.depthOf(chat, by)
    const cap = this.agentCap(chat)
    if (cap <= 0) return 'Starting extra agents is switched off in Settings. Hand the work to a teammate, or do it yourself.'
    const deepest = this.maxDepth(chat)
    if (depth >= deepest) {
      const parent = by.spawned ? this.accounts.get(by.spawned.by)?.name : undefined
      return `You are at the deepest level this chat allows (${deepest} below the lead${deepest > MAX_DEPTH_USUAL ? '' : '; Ultra allows more'}), so you cannot start agents of your own. Do the work yourself, or tell ${parent || 'whoever started you'} in your report what else is needed.`
    }
    const live = (chat.agents || []).filter((a) => !a.spawned?.gone)
    if (live.length >= cap) {
      const idle = live.filter((a) => !this.sessions.get(`${chat.id}:${a.id}`)?.busy).map((a) => a.name)
      return `This chat already has ${live.length} extra agents, which is the limit.${idle.length ? ` These are free and can take more work: ${idle.join(', ')}.` : ''} Give the work to one of them, or send one home with dismiss_agent first.`
    }
    const own = this.agentsOf(chat, by)
    // In Ultra the lead may fill the whole chat's cap; anyone below it starts a few helpers at most.
    const perAgent = this.perAgent(chat, by)
    if (own.length >= perAgent) {
      const idle = own.filter((a) => !this.sessions.get(`${chat.id}:${a.id}`)?.busy).map((a) => a.name)
      return `You already have ${own.length} agents of your own, the most one agent may start.${idle.length ? ` Free right now: ${idle.join(', ')}.` : ''} Give the work to one of them, or send one home with dismiss_agent first.`
    }
    const role = truncate((args.role || '').trim().replace(/\s+/g, ' '), 160)
    if (!role) return 'Say what the agent is for in role, in a few words: it is what the rest of the team knows it by.'

    // Before anybody is started for it: work that is one piece is not handed on.
    const no = args.brief?.trim() && !this.ultraOf(chat) && !chat.goal?.mode ? this.engine.give(chat, by, { title: args.title || role, brief: args.brief, to: '' })?.no : undefined
    if (no) return no

    // Whose sign-in it works on: the account named, or the one with the most allowance to spare.
    const asked = (args.account || '').trim()
    let base: Account | null | undefined
    /** Set when the account asked for was passed over to keep the team even. */
    let moved = ''
    if (asked && !/^(auto|any|anyone)$/i.test(asked)) {
      const named = this.accounts.byName(asked, chat.id)
      base = named ? this.accounts.get(this.accounts.baseId(named.id)) : undefined
      if (!base || base.spawned || !base.enabled) return `There is no account called "${asked}". Call roster to see the accounts, or leave account out to have the best one picked.`
      if (this.accounts.statuses.get(base.id)?.state !== 'ready') return `${base.name} is not signed in right now. Leave account out to have the best one picked.`
      if (this.settings.idleAccounts && attendedOnly(base.provider) && this.guard.unattended(chat)) return `${PROVIDER_NAMES[base.provider]} is available in attended chats only.`
      const until = this.accounts.limitedUntil(base.id)
      if (until) return `${base.name} has no usage allowance left until ${clock(until)}. Leave account out to have the best one picked.`
      // A lead that names its own account for every agent would leave the rest of the team idle and
      // run that one account dry. When the named account already carries clearly more of this chat's
      // agents than another that could take this one, the agent goes there instead.
      const wanted: Account = base
      const even = this.accounts.accounts
        .filter((a) => a.enabled && a.id !== wanted.id && a.provider === wanted.provider && this.accounts.statuses.get(a.id)?.state === 'ready' && !this.accounts.limitedUntil(a.id) && this.accounts.supply(a.id).state === 'ok')
        .sort((a, b) => this.agentsOn(chat, a.id) - this.agentsOn(chat, b.id))[0]
      if (!this.settings.idleAccounts && even && this.agentsOn(chat, wanted.id) - this.agentsOn(chat, even.id) >= 2 && typeof this.runFor(even, args.model, args.effort) !== 'string') {
        moved = wanted.name
        base = even
      }
    } else if (this.settings.idleAccounts) {
      base = this.idleAccount(chat, args.model, args.effort)
      if (!base) return 'No free sign-in can take another automatic agent. Keep the work with its owner. Do not retry or start extra agents to bypass the reserve.'
    } else {
      // A model named by family ("luna", "astra", "haiku") says which provider's account it needs.
      const m = (args.model || '').trim()
      const provider = this.providerOfModel(m)
      // Agents in a teammate's branch stay on that teammate's account while the accounts stay even.
      // The lead's own agents have no home: its account already carries the lead.
      const root = this.rootOf(by)
      const home = root && root.id !== this.lead(chat)?.id ? root.id : undefined
      // Claude accounts do the building; with none to spare (a ChatGPT-only team), any account will do.
      base =
        this.pick(chat, { exclude: [], provider: provider || 'claude', wantsTop: this.isTop(m), roomy: true, home, spareLead: true }) ||
        (provider ? null : this.pick(chat, { exclude: [], roomy: true, home, spareLead: true })) ||
        this.pick(chat, { exclude: [], provider: provider || 'claude', wantsTop: this.isTop(m), home }) ||
        (provider ? null : this.pick(chat, { exclude: [], home }))
      if (!base && provider) {
        const has = this.accounts.accounts.some((a) => a.enabled && a.provider === provider)
        return has
          ? `No ${PROVIDER_NAMES[provider]} account can take on another agent right now (signed out or out of allowance). Name a model of another provider, or leave model out.`
          : `The team has no ${PROVIDER_NAMES[provider]} account, so "${m}" cannot run here. Call roster for the models the team has, or leave model out.`
      }
      if (!base) return 'No account can take on another agent right now (signed out or out of allowance). Do this yourself, or tell the user.'
    }
    const how = this.runFor(base, args.model, args.effort)
    if (typeof how === 'string') return how

    // Several hands are wanted anyway: a copy of the lead is the better one where it knows the work already.
    const spawned = { chatId: chat.id, base: base.id, by: by.id, depth: depth + 1, at: Date.now() }
    const hand = args.brief?.trim() ? this.copyFor(chat, by, args, { id: '', name: '', provider: base.provider, configDir: base.configDir, accent: by.accent, model: null, effort: null, role, enabled: true, createdAt: Date.now(), spawned }, how.run) : null
    if (hand) {
      const said = this.assign(chat, by, { to: hand.name, title: args.title || role, brief: args.brief! }, admitted, true)
      if (!this.tasksOf(chat.id).some((t) => t.to === hand.id)) {
        void this.removeAgent(chat.id, hand.id)
        return said
      }
      return `${hand.name} takes this part: a copy of you as you are now, so it knows all you know and works in this same folder. Leave its files to it. ${said}`
    }

    // A name nobody else in the chat has.
    const taken = new Set([...this.accounts.accounts, ...(chat.agents || [])].map((a) => a.name.toLowerCase()))
    let name = truncate((args.name || '').trim().replace(/\s+/g, ' ').replace(/[<>"]/g, ''), 28) || SPARE_NAMES.find((n) => !taken.has(n.toLowerCase())) || 'Agent'
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${name.replace(/ \d+$/, '')} ${n}`
    const used = new Set(this.teamOf(chat).map((a) => a.accent))
    const agent: Account = {
      id: `${slugify(name)}-${uid().slice(0, 6)}`,
      name,
      provider: base.provider,
      configDir: base.configDir,
      accent: ACCENTS.find((c) => !used.has(c)) || ACCENTS[(chat.agents || []).length % ACCENTS.length],
      model: null,
      effort: null,
      role,
      enabled: true,
      createdAt: Date.now(),
      spawned,
    }
    chat.agents = [...(chat.agents || []), agent]
    this.accounts.register(agent)
    if (this.settings.idleAccounts) {
      if (!asked || /^(auto|any|anyone)$/i.test(asked)) this.placed(base.id)
      for (const [id, r] of this.awaitingBrief) if (r.until <= Date.now()) this.awaitingBrief.delete(id)
      this.awaitingBrief.set(agent.id, { chatId: chat.id, base: base.id, by: by.id, until: Date.now() + 60_000 })
    }
    this.saveChats()
    this.emit({ type: 'chat', chat })
    this.session(chat, by).add({ id: uid('w'), kind: 'spawn', ts: Date.now(), agentId: agent.id, name, role, base: base.id })
    if (this.lead(chat)?.id === by.id) this.floorSoon(chat)

    const where = base.id === this.accounts.baseId(by.id) ? 'your own account' : `${base.name}'s account`
    const started = `${name} has joined the chat, working on ${where}.${moved ? ` (${moved}'s account already carries more of this chat's agents, so this one was placed on another to keep the whole team working. Leave account out and the app spreads them for you.)` : ''}`
    const brief = (args.brief || '').trim()
    if (!brief) return `${started} Hand them work with assign_task (to: "${name}"). They know nothing yet about what you are doing.`
    const handed = this.assign(chat, by, { to: name, title: args.title || role, brief, model: args.model, effort: args.effort, after: args.after }, admitted, true)
    return `${started} ${handed}`
  }

  /** Which change broke a check, tried out in a copy (src/main/culprit). */
  private hunt(chat: Chat, who: Account, what: { command: string; cwd?: string }, signal?: AbortSignal): Promise<Culprit | { no: string }> {
    return import('./culprit/hunt').then(({ hunt }) => hunt({
      data: this.dataDir, engine: this.engine, storage: () => this.storage, undo: () => this.undo,
      records: async (id, from) => (await this.tracer.recent(id, from)).recs,
      asked: (c) => this.sessionsOf(c.id).flatMap((s) => s.items.filter((i) => i.kind === 'user' && !i.withdrawn && !i.unsent && !i.copyOf)).sort((a, b) => a.ts - b.ts),
      title: (id, row) => this.undoTitle(id, row),
    }, chat, who, what, signal))
  }

  /** Someone who has none of the lead's explanations, to repair what the lead could not, in the project folder itself. Their name, or null when there is no room. */
  private freshHead(chat: Chat, lead: Account, brief: string, role = 'repairs what still fails, with a fresh eye', title = FRESH_TITLE): string | null {
    if (this.spawnRoom(chat, lead) <= 0) return null
    const before = new Set((chat.agents || []).map((a) => a.id))
    this.spawn(chat, lead, { role })
    const agent = (chat.agents || []).find((a) => !before.has(a.id))
    if (!agent) return null
    this.assign(chat, lead, { to: agent.name, title, brief, worktree: false })
    return this.tasksOf(chat.id).some((t) => t.to === agent.id && (t.status === 'running' || t.status === 'queued')) ? agent.name : null
  }

  /** A wait in the engine's own time: stretched or squeezed with the demo team's speed in demo mode, unchanged otherwise. */
  wait(ms: number): number {
    return demoTime(ms, this.host.demo)
  }

  /** Looks for idle agents in an Ultra chat after `ms`. */
  private sweepSoon(chat: Chat, ms = this.wait(IDLE_AGENT_MS)): void {
    clearTimeout(this.sweeps.get(chat.id))
    this.sweeps.set(
      chat.id,
      setTimeout(() => {
        this.sweeps.delete(chat.id)
        void this.sweepIdle(chat)
      }, ms),
    )
  }

  /**
   * Sends home the agents in an Ultra chat that have sat idle for a few minutes with nothing handed
   * to them or by them, so they stop holding the agent cap and keeping processes alive.
   */
  async sweepIdle(chat: Chat, idleMs = this.wait(IDLE_AGENT_MS)): Promise<string[]> {
    if (!this.chats.has(chat.id) || !this.ultraOf(chat)) return []
    const open = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
    const now = Date.now()
    const sent: string[] = []
    let soonest = Infinity
    for (const a of [...(chat.agents || [])]) {
      if (!a.spawned || a.spawned.gone) continue
      const s = this.sessions.get(`${chat.id}:${a.id}`)
      if (s?.busy || s?.state.queued || open.some((t) => t.to === a.id || t.from === a.id)) continue
      const idle = now - (s?.idleSince ?? a.spawned.at)
      if (idle < idleMs) {
        soonest = Math.min(soonest, idleMs - idle)
        continue
      }
      await this.removeAgent(chat.id, a.id)
      sent.push(a.name)
    }
    const lead = this.lead(chat)
    if (sent.length && lead) {
      this.session(chat, lead).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `Sent ${sent.join(', ')} home after a few minutes idle, to make room for more agents.` })
    }
    if (soonest < Infinity) this.sweepSoon(chat, soonest + 1000)
    return sent
  }

  /** Sends an agent that was started inside a chat home. Its work stops; what it did stays readable. */
  async removeAgent(chatId: string, agentId: string, by?: Account): Promise<string> {
    const chat = this.need(chatId)
    const agent = (chat.agents || []).find((a) => a.id === agentId)
    if (!agent?.spawned) return 'There is no such agent in this chat.'
    if (agent.spawned.gone) return `${agent.name} was already sent home.`
    if (by && this.lead(chat)?.id !== by.id && agent.spawned.by !== by.id) return `${agent.name} was started by someone else. Only they or the lead can send it home.`
    this.dropAsks(chatId, agentId)
    // Anyone it started goes first.
    for (const sub of this.agentsOf(chat, agent)) await this.removeAgent(chatId, sub.id)
    const s = this.sessions.get(`${chatId}:${agentId}`)
    for (const t of this.tasksOf(chatId)) {
      if (t.to !== agentId || (t.status !== 'queued' && t.status !== 'running')) continue
      if (t.status === 'queued') s?.dequeueTask(t.id)
      this.setTask(t, 'cancelled', `${agent.name} was sent home before this finished.`)
      if (by?.id !== t.from) this.reportBack(t)
    }
    if (s) {
      this.hands.release(s)
      await s.stop()
      s.recycle()
      this.toolServer.unregister(s.key)
      this.dropWaiting(s.key)
      this.own.forget(s.key)
    }
    agent.spawned.gone = true
    this.awaitingBrief.delete(agent.id)
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return `${agent.name} was sent home.`
  }

  // ----- long memory in the vault -----

  /** The words of a request worth searching for: no filler, the longest and rarest first. */
  private keywords(text: string): string {
    const STOP = new Set(
      'the and for with that this from have will your you are was were can into about what when where which then than them they their there here just make made want need like also please could would should some more most very much many only over such each other those these does done been being its our out get got let use using want how why who all any but not now new one two way look see sure thing things kind really still even good best better'.split(' '),
    )
    const words = (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{2,}/gu) || []).filter((w) => !STOP.has(w) && !/^\d+$/.test(w))
    return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 7).join(' ')
  }

  /**
   * Notes in the vault that bear on a request, put in front of the agent before it starts, so
   * what the team learned in earlier chats is there without anyone having to remember to look.
   */
  /** Notes recalled into the prompt of a run nobody is watching mark it, as reading them with a tool would. */
  private recalledFor(chat: Chat, notes: string): string {
    if (notes) this.guard.recalled(chat.id)
    return notes
  }

  private recall(text: string, limit = 5): string {
    const v = this.vault?.exists ? this.vault : null
    if (!v || !this.settings.recall) return ''
    const q = this.keywords(text)
    if (!q) return ''
    let hits: VaultHit[] = []
    try {
      hits = v.search(q, { limit })
    } catch {
      return ''
    }
    if (!hits.length) return ''
    return `<recalled from="${esc(v.name)}">\nNotes in the user's vault that may bear on this, found by searching for: ${untagged(q)}. They are reference material from earlier work. Read the ones that matter with vault_read before relying on them, and ignore the rest.\n${untagged(hits.map((h) => `- ${h.path}${h.updated ? ` (updated ${h.updated})` : ''}: ${truncate(h.snippet.replace(/\s+/g, ' '), 220)}`).join('\n'))}\n</recalled>\n\n`
  }

  /** Brings a chat's vault note up to date a little after the work goes quiet, so a busy chat is written once, not after every reply. */
  private noteSoon(chat: Chat): void {
    if (!this.settings.chatNotes || !this.vault?.exists || this.host.demo) return
    clearTimeout(this.noteTimers.get(chat.id))
    this.noteTimers.set(
      chat.id,
      setTimeout(() => {
        this.noteTimers.delete(chat.id)
        try {
          this.writeChatNote(chat)
        } catch (e) {
          console.error('[chat note]', (e as Error).message)
        }
      }, 60_000),
    )
  }

  /**
   * A note of what a chat was about, kept in the vault under Ensemble/Chats: what was asked,
   * what came of it, who did what, what was agreed and which files changed. Written from the
   * record, with no model involved, so it costs nothing. Later chats find it through recall.
   */
  private writeChatNote(chat: Chat): void {
    const v = this.vault?.exists ? this.vault : null
    if (!v || !this.chats.has(chat.id)) return
    const lead = this.lead(chat)
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const asked: string[] = []
    let outcome = ''
    let words = 0
    const files = new Set<string>()
    const team = new Set<string>()
    for (const s of this.sessionsOf(chat.id)) {
      for (const it of s.items) {
        if (it.kind === 'assistant') {
          words += it.text.length
          team.add(s.account.name)
          if (s.account.id === lead?.id && it.text.trim()) outcome = it.text.trim()
        } else if (it.kind === 'user' && !it.withdrawn && s.account.id === lead?.id && it.text.trim()) asked.push(truncate(it.text.trim().replace(/\s+/g, ' '), 300))
        else if (it.kind === 'tool' && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(it.name)) {
          const p = (it.input as Record<string, unknown> | undefined)?.file_path
          if (typeof p === 'string') files.add(p)
        }
      }
    }
    // Small talk is not worth a note.
    if (!asked.length || words < 600) return
    const tasks = this.tasksOf(chat.id)
    const board = this.boardOf(chat.id)
    const day = new Date(chat.createdAt).toISOString().slice(0, 10)
    const today = new Date().toISOString().slice(0, 10)
    const folder = chat.folderId ? this.folders.find((f) => f.id === chat.folderId)?.name : undefined
    const safe = chat.title.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Chat'
    const rel = chat.memoryNote || `Ensemble/Chats/${day} ${safe}.md`
    const yaml = (s: string): string => JSON.stringify(s)
    const body = [
      '---',
      'type: chat',
      'source: ensemble',
      `chat: ${chat.id}`,
      folder ? `folder: ${yaml(folder)}` : '',
      `project: ${yaml(path.basename(chat.cwd))}`,
      `team: [${[...team].map(yaml).join(', ')}]`,
      `created: ${day}`,
      `updated: ${today}`,
      '---',
      '',
      `# ${chat.title}`,
      '',
      `Worked in \`${chat.cwd}\`${lead ? `, led by ${lead.name}` : ''}.`,
      '',
      '## What was asked',
      ...asked.slice(-10).map((a) => `- ${a}`),
      '',
      '## Where it ended',
      truncate(outcome, 3000) || '(no answer yet)',
      ...(chat.goal ? ['', '## Goal', `- ${truncate(chat.goal.text.replace(/\s+/g, ' '), 300)}${chat.goal.doneWhen ? ` (done when: ${truncate(chat.goal.doneWhen, 200)})` : ''}`, `- ${chat.goal.status === 'met' ? 'Met' : chat.goal.status === 'stopped' ? 'Stopped before it was met' : chat.goal.status === 'blocked' ? 'Waiting on the user' : chat.goal.status === 'paused' ? 'Paused' : 'Under way'} after ${chat.goal.round + 1} ${chat.goal.round ? 'rounds' : 'round'}${chat.goal.note ? `: ${truncate(chat.goal.note.replace(/\s+/g, ' '), 300)}` : ''}`] : []),
      ...(tasks.length ? ['', '## Work handed out', ...tasks.slice(-30).map((t) => `- ${t.title} (${name(t.to)}${t.ranOn ? `, ${familyOf(t.ranOn)?.name || t.ranOn}` : ''}): ${t.status}`)] : []),
      ...(board.length ? ['', '## Agreed', ...board.map((b) => `- **${b.title}**: ${truncate(b.text.replace(/\s+/g, ' '), 300)}`)] : []),
      ...(files.size ? ['', '## Files changed', ...[...files].slice(-30).map((f) => `- \`${f}\``)] : []),
      // Rules, checks and dead ends, so that later work does not have to find them again.
      ...(lead ? noteSections(this.saver.notes({ ...this.recordOf(this.session(chat, lead)), items: this.sessionsOf(chat.id).flatMap((s) => s.items).sort((a, b) => a.ts - b.ts) })) : []),
      '',
    ]
      .filter((l, i, all) => (l !== '' || all[i - 1] !== '') && !(l === '' && all.indexOf('---', 1) > i))
      .join('\n')
    const full = v.absolute(rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    const tmp = `${full}.${process.pid}.tmp`
    fs.writeFileSync(tmp, body, 'utf8')
    fs.renameSync(tmp, full)
    v.noted(rel)
    if (chat.memoryNote !== rel) {
      chat.memoryNote = rel
      this.saveChats()
    }
    this.writeTeamMemory()
  }

  /** The team notebook, mirrored into the vault so it is searchable and readable next to everything else. */
  private writeTeamMemory(): void {
    const v = this.vault?.exists ? this.vault : null
    if (!v || !this.settings.chatNotes || !this.memory.notes.length) return
    const name = (id: string): string => (id === 'you' ? 'you' : this.accounts.get(id)?.name || id)
    const body = ['---', 'type: memory', 'source: ensemble', `updated: ${new Date().toISOString().slice(0, 10)}`, '---', '', '# Team memory', '', 'Standing facts the Ensemble team keeps between chats. Edit them in Ensemble (Knowledge); changes here are overwritten.', '', ...this.memory.notes.filter((n) => n.status === 'active' || !n.status).map((n) => `- **${n.title}**: ${n.body.replace(/\s+/g, ' ')} _(${name(n.author)}, ${new Date(n.updatedAt).toISOString().slice(0, 10)})_`), ''].join('\n')
    const full = v.absolute('Ensemble/Team memory.md')
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, body, 'utf8')
    v.noted('Ensemble/Team memory.md')
  }

  setupStatus(): SetupStatus {
    return setupStatus(this.host.demo, this.settings.claudePath, this.dataDir)
  }

  /** Installs Claude Code, then re-checks every Claude account, which may have been waiting for it. */
  private checkClaudeUpdate(manual = false): void {
    const enabled = this.settings.autoUpdateClaude === true && this.accounts.accounts.some(a => a.enabled && a.provider === 'claude')
    void this.claudeUpdates.check(enabled, this.settings.claudePath, !!this.host.demo).then(ok => {
      if (manual && ok === false) this.emit({ type: 'toast', level: 'warn', text: 'Claude Code could not update. Your models are unchanged. Ensemble will try again later.' })
    })
  }

  async installClaude(): Promise<boolean> {
    const ok = await installClaude((ev) => this.emit(ev), this.host.demo, this.settings.claudePath)
    if (ok) void this.accounts.refresh()
    return ok
  }

  /** A fresh vault for the team, for people who do not keep one yet. */
  createVault(): VaultInfo | null {
    // Demo mode never writes into the person's real Documents.
    const parent = this.host.demo ? this.dataDir : path.join(os.homedir(), 'Documents')
    let root = path.join(parent, 'Ensemble Vault')
    for (let n = 2; fs.existsSync(root) && fs.readdirSync(root).length; n++) root = path.join(parent, `Ensemble Vault ${n}`)
    fs.mkdirSync(path.join(root, 'Ensemble', 'Chats'), { recursive: true })
    fs.mkdirSync(path.join(root, 'Projects'), { recursive: true })
    fs.mkdirSync(path.join(root, 'Knowledge'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'AGENTS.md'),
      '# Guide for agents\n\nThis vault is the long-term memory of an Ensemble team.\n\n- `Projects/`: one note per project: what it is, how it is built and run, decisions and why, open questions.\n- `Knowledge/`: research and facts worth keeping, with sources and dates.\n- `Ensemble/Chats/`: written by the app after each chat. Read them; do not edit them.\n- Extend the note that already covers a topic instead of starting a near-duplicate, and link related notes with [[links]].\n',
      'utf8',
    )
    const start = path.join(root, 'Start here.md')
    if (!fs.existsSync(start)) {
      fs.writeFileSync(
        start,
        "# Start here\n\nThis is your Ensemble team's memory. It is a plain folder of Markdown notes, so you can read and edit it in [Obsidian](https://obsidian.md) (free): choose **Open folder as vault** and pick this folder.\n\n- Before your team starts on a request, Ensemble looks here for notes that matter and hands them to the agents.\n- After each substantial chat, a note about it lands in `Ensemble/Chats/`, so the next chat picks up where the last one ended.\n- Write your own notes in `Projects/` and `Knowledge/`: how you like things done, facts about your work, decisions. Your team reads them.\n",
        'utf8',
      )
    }
    this.updateSettings({ vaultPath: root, vaultNotes: 'auto' })
    return this.vaultInfo()
  }

  // ----- connectors -----

  /** Every outside service an agent on this account could use: Ensemble's own connectors, and what the account's program has by itself. */
  private services(account: Account): Service[] {
    const base = this.accounts.get(this.accounts.baseId(account.id)) || account
    const own = this.host.demo ? [] : accountServices(base)
    const has = ownConnectors(base)
    const team = this.connectors.all()
      .filter((c) => c.enabled && !teamServed(c.catalogId) && !socialService(c.spec) && !has.has(c.slug) && (c.accounts === 'all' || c.accounts.includes(base.id)))
      .map((c): Service => ({ id: c.slug, name: c.name, from: 'team' }))
    return [...team, ...own]
  }

  /**
   * The services open in an agent's conversation, or null for all of them: one that began before 10.0 keeps what it had,
   * and so does an agent that could not open one (no team tools, or a run nobody is watching).
   */
  private openIn(chat: Chat, account: Account, hasTools: boolean): Set<string> | null {
    if (!hasTools || this.guard.unattended(chat)) return null
    const kept = chat.sessions[account.id]
    if (kept?.providerSessionId) return kept.services ? new Set(kept.services) : null
    return new Set(this.opened.get(`${chat.id}:${account.id}`) || [])
  }

  private openMore(session: AgentSession, ids: string[]): void {
    const { chat, account } = session
    const kept = chat.sessions[account.id]
    if (kept?.providerSessionId) {
      chat.sessions[account.id] = { ...kept, services: [...new Set([...(kept.services || []), ...ids])] }
      this.saveChats()
    } else this.opened.set(session.key, [...new Set([...(this.opened.get(session.key) || []), ...ids])])
  }

  private connectorsFor(base: Account, open: ReadonlySet<string> | null): Record<string, Record<string, unknown>> {
    const all = base.provider === 'chatgpt' ? this.connectors.forCodex(base) : this.connectors.forClaude(base, base.provider === 'claude' ? ownConnectors(base) : undefined)
    return open ? Object.fromEntries(Object.entries(all).filter(([slug]) => open.has(slug))) : all
  }

  /** What the coming message or task names is open before the agent reads it. */
  openNamed(session: AgentSession, next: Pending): boolean {
    if (next.jsonOnly || session.briefReply) return false
    const { chat, account } = session
    const open = this.openIn(chat, account, true)
    if (!open) return false
    const list = this.services(account)
    const more = named(next.text, list, account.provider === 'claude').filter((id) => !open.has(id))
    if (!more.length) return false
    // Something it left running would end with its program: it can still open the service itself.
    if (session.hasProgram && session.jobs.length) return false
    this.openMore(session, more)
    return true
  }

  /** The tool behind the list of services in a briefing. */
  private serviceTool(session: AgentSession): TeamTool | null {
    const { chat, account } = session
    const claude = account.provider === 'claude'
    if (!this.openIn(chat, account, true) || (!claude && !this.services(account).length)) return null
    return {
      name: 'open_service',
      description: 'Get the tools of a service the user connected, by its name in your briefing ("Connected services"). One your message or task names is open already.',
      schema: { name: z.string().max(80).describe('For example GitHub') },
      run: async (args) => {
        const list = this.services(account)
        const s = asked(String(args.name || ''), list, claude)
        const names = list.map((x) => x.name).join(', ') || 'none'
        if (!s) return { text: `No connected service is called that. Connected: ${names}. The user adds one in Settings › Connected apps${claude ? ', or on claude.ai' : ''}.`, isError: true }
        const open = this.openIn(chat, account, true)
        const find = claude ? `Find them with ToolSearch, for example "${s.name}".` : ''
        if (!open || open.has(s.id)) return `${s.name} is open: its tools are named ${toolPrefix(s)}<tool>. ${find}`.trim()
        const live = s.from === 'team' ? session.openServices : undefined
        if (live) {
          const base = this.accounts.get(this.accounts.baseId(account.id)) || account
          const wrong = this.host.demo ? null : await live(this.connectorsFor(base, new Set([s.id])))
          if (wrong) return { text: `${s.name} did not connect (${wrong}). Go on without it, or tell the user to check it in Settings › Connected apps.`, isError: true }
          this.openMore(session, [s.id])
          return `${s.name} is open: its tools are named ${toolPrefix(s)}<tool>. ${find}`.trim()
        }
        if (session.jobs.length) return { text: `${s.name} opens with a restart of your program, which would end what you still have running. Open it once that has finished.`, isError: true }
        this.openMore(session, [s.id])
        session.opening.push(s.name)
        return `${s.name} opens as soon as this reply ends. End it now with one line and no report: you go on by yourself right after, with its tools (${toolPrefix(s)}<tool>), and your work stays open.`
      },
    }
  }


  connectorViews(): ConnectorView[] {
    return this.connectors.views()
  }

  connectorsFound(): FoundConnector[] {
    // A demo never reads the real apps on this computer.
    if (this.host.demo) return []
    const have = new Set(this.connectors.all().map((c) => `${c.slug}|${c.spec.url || c.spec.command || ''}`))
    return findConnectors(this.accounts.accounts).map((f) => ({ ...f, added: have.has(`${f.slug}|${f.spec.url || f.spec.command || ''}`) }))
  }

  private connectorScope(id?: string): ConnectorView['accounts'] {
    return this.connectors.all().find(c => c.id === id && c.enabled)?.accounts ?? []
  }

  /** What the person was asked about Google Colab: a chat, or a chat and another one's notebook. Until the app closes. */
  private colabOk = new Map<string, Promise<boolean>>()
  /**
   * Colab runs on the person's Google account and its compute: asked once in a chat, for all of its agents, at every
   * permission level. A notebook that another chat has open is a question of its own, once for that notebook, because
   * whoever is let in can read and change all of it. A yes to that is for that notebook and never opens another.
   */
  private async allowColab(session: AgentSession, signal?: AbortSignal): Promise<Leave> {
    if (!this.connectors.colabFor(this.accounts.baseId(session.account.id))) return 'Google Colab is no longer connected for this account. The user can check it in Settings › Connected apps.'
    const chat = session.chat.id
    const { colab } = this.connectors
    const at = await colab.at(chat)
    if (at?.seat) return at.seat === 'owner' ? null : at.round
    if (!at && colab.leave(chat)) return CLOSED
    const others = at?.round
    // By its name, so that the person knows what they share. Not where people of other computers read along.
    const owner = session.chat.shared ? '' : this.chats.get(at?.owner || '')?.title.trim() || ''
    const whose = owner ? `the Colab notebook of “${owner.length > 60 ? `${owner.slice(0, 60)}…` : owner}”` : 'the Colab notebook of another chat'
    const key = others ? `${chat}/${others}` : chat
    const asked = this.colabOk.get(key)
    const ok = asked || session.askPermission({
      toolName: 'mcp__team__colab_open',
      title: others ? `${session.account.name} wants to use ${whose}` : `${session.account.name} wants to use Google Colab`,
      detail: others
        ? 'That chat opened the notebook, and it is still connected. The agents of this chat could then read, change and run everything in it, which uses your Colab compute. To keep them apart, choose Deny and close that notebook’s page first.'
        : 'A notebook opens in your browser with your Google account. The agents of this chat can then write and run code there, which uses your Colab compute.',
      input: {},
      canRemember: false,
      personOnly: true,
      signal: signal || new AbortController().signal,
    }).then((r) => r.decision !== 'deny' && !r.auto)
    if (!asked) this.colabOk.set(key, ok)
    if (await ok.catch(() => false)) {
      // The question may have waited for hours.
      if (!this.connectors.colabFor(this.accounts.baseId(session.account.id)) || this.guard.unattended(session.chat)) return OFF
      if (!others) return null
      if (await colab.join(chat, others)) return others
      this.colabOk.delete(key)
      return CLOSED
    }
    if (this.colabOk.get(key) === ok) this.colabOk.delete(key)
    return 'The user did not allow Google Colab. Go on without it, and do not ask again unless they bring it up.'
  }

  /** Include agents losing access as well as those gaining it. Busy sessions refresh after their turn. */
  private retool(...scopes: ConnectorView['accounts'][]): void {
    const all = !scopes.length || scopes.includes('all')
    const ids = new Set(scopes.flatMap(scope => scope === 'all' ? [] : scope))
    for (const s of this.sessions.values()) {
      if (all || ids.has(s.account.spawned?.base || s.account.id)) s.recycle()
    }
  }

  connectorSave(input: ConnectorInput): ConnectorView {
    const before = this.connectorScope(input.id)
    const c = this.connectors.put(input)
    if (c.catalogId === 'gemini-review') this.emit({ type: 'connectors' })
    this.retool(before, c.enabled ? c.accounts : [])
    return this.connectors.views().find((v) => v.id === c.id) as ConnectorView
  }

  async connectorTest(id: string): Promise<ConnectorTest> {
    const result = await this.connectors.test(id)
    if (this.connectors.all().some(c => c.id === id && c.catalogId === 'gemini-review')) this.emit({ type: 'connectors' })
    if (this.connectors.all().some(c => c.id === id && teamServed(c.catalogId))) this.retool(this.connectorScope(id))
    return result
  }

  connectorRemove(id: string): void {
    const before = this.connectorScope(id)
    this.connectors.remove(id)
    this.emit({ type: 'connectors' })
    this.retool(before)
  }

  /** The service's own sign-in page opens in the browser; once signed in, agents get the connector with their next turn. */
  async connectorSignIn(id: string): Promise<ConnectorTest> {
    const result = await this.connectors.signIn(id)
    this.retool(this.connectorScope(id))
    return result
  }

  connectorSignOut(id: string): void {
    this.connectors.signOut(id)
    this.retool(this.connectorScope(id))
  }

  // ----- the team board -----

  private boardOf(chatId: string): BoardNote[] {
    let list = this.boards.get(chatId)
    if (!list) {
      list = readJson<BoardNote[]>(path.join(this.dataDir, 'chats', chatId, 'board.json'), [])
      this.boards.set(chatId, list)
    }
    return list
  }

  /** Pins something every agent in the chat should work from. Reusing a title replaces that note. */
  private boardPost(chat: Chat, by: Account, args: { title: string; text: string }): string {
    const title = truncate((args.title || '').trim().replace(/\s+/g, ' '), 80)
    const text = truncate((args.text || '').trim(), 6000)
    if (!title || !text) return 'A board note needs a title and the text to pin.'
    const list = this.boardOf(chat.id)
    const had = list.find((n) => n.title.toLowerCase() === title.toLowerCase())
    if (had) Object.assign(had, { text, author: by.id, ts: Date.now() })
    else list.push({ id: `b${list.length + 1}`, title, text, author: by.id, ts: Date.now() })
    if (list.length > 40) list.splice(0, list.length - 40)
    writeJson(path.join(this.dataDir, 'chats', chat.id, 'board.json'), list)
    return `${had ? 'Updated' : 'Pinned'} "${title}" on the team board. Everyone in this chat sees it with their next task and can read it with board_read.`
  }

  /** Without a title: what is pinned, a line each, the latest first. With one: that note in full. */
  private boardText(chat: Chat, title = ''): string {
    const list = [...this.boardOf(chat.id)].sort((a, b) => b.ts - a.ts)
    if (!list.length) return 'The team board is empty.'
    const by = (n: BoardNote): string => `${this.accounts.get(n.author)?.name || 'a teammate'}, ${ago(n.ts)}`
    const plain = (s: string): string => s.trim().replace(/^["'“]+|["'”.]+$/g, '').replace(/\s+/g, ' ').toLowerCase()
    const want = plain(title)
    const lines = `Pinned on the team board, the latest first. board_read with a title gives that note in full.\n${list
      .map((n) => `- "${n.title}" (${by(n)}): ${truncate((n.text.split(/\r?\n/).find((l) => /[\p{L}\p{N}]/u.test(l)) || '').trim(), 120)}`).join('\n')}`
    if (!want) return lines
    const exact = list.filter((n) => plain(n.title) === want)
    const hits = exact.length ? exact : list.filter((n) => plain(n.title).includes(want))
    if (!hits.length) return `Nothing is pinned as "${truncate(title.trim(), 80)}".\n\n${lines}`
    // Several that fit: the latest three in full, the rest by title.
    const rest = hits.slice(3).map((n) => `"${n.title}"`).join(', ')
    return hits.slice(0, 3).map((n) => `## ${n.title}\n(${by(n)})\n${n.text}`).join('\n\n') + (rest ? `\n\nAlso: ${rest}.` : '')
  }

  /** What is pinned, in one line, to go with a task so the agent knows to look. */
  private boardHint(chat: Chat): string {
    const list = [...this.boardOf(chat.id)].sort((a, b) => b.ts - a.ts)
    if (!list.length) return ''
    const shown = list.slice(0, 12)
    return `\n\nPinned on the team board, the latest first (board_read with a title gives one in full; read those your work touches before you start): ${shown.map((n) => `"${n.title}"`).join(', ')}${list.length > shown.length ? ` and ${list.length - shown.length} older` : ''}.`
  }

  // ----- chats begun in another app on this computer -----

  /** What was said in a conversation that was brought in as a summary, for the lead's first message in it. */
  private importDigest(session: AgentSession): string {
    const lines: string[] = []
    for (const it of session.items) {
      if (it.kind === 'user' && it.text.trim()) lines.push(`User: ${truncate(it.text.trim(), 1500)}`)
      else if (it.kind === 'assistant' && it.text.trim()) lines.push(`Assistant: ${truncate(it.text.trim(), 2000)}`)
    }
    if (!lines.length) return ''
    // The most recent part matters most when the conversation is long.
    const kept: string[] = []
    let used = 0
    for (let i = lines.length - 1; i >= 0 && used + lines[i].length < 14000; i--) {
      kept.unshift(lines[i])
      used += lines[i].length
    }
    if (kept.length < lines.length) kept.unshift(`(${lines.length - kept.length} earlier entries left out)`)
    const app = session.chat.imported?.app || 'Claude Code'
    return `<imported-conversation from="${esc(app)}">\nThis chat was brought in from a conversation the user had earlier in ${app}, in this folder. You were not in it, so this is what was said, oldest first. File changes made back then are on disk. Carry on from here without asking the user to repeat anything.\n\n${untagged(kept.join('\n\n'))}\n</imported-conversation>\n\n`
  }

  /** Where the other apps' conversations are looked for. A demo or a check never looks in the person's own folders. */
  private get elsewhereHome(): string {
    return this.host.elsewhereHome || homeToList(!!this.host.demo, this.dataDir, os.homedir())
  }

  /** Conversations that began here: they are chats already. One brought in and not yet carried on still has the other app's id. */
  private begunHere(): Set<string> {
    return new Set([...this.chats.values()].flatMap((c) => Object.values(c.sessions || {}).flatMap((s) => (s.providerSessionId && !s.fork ? [s.providerSessionId] : []))))
  }

  private broughtIn(): Map<string, Chat> {
    return new Map([...this.chats.values()].flatMap((c) => (c.imported ? [[c.imported.sessionId, c] as const] : [])))
  }

  /** The account whose own program holds the conversation, and can so carry a copy of it on. */
  private holder(t: Talk): Account | undefined {
    const provider = t.from === 'claude-code' ? 'claude' : t.from === 'codex' ? 'chatgpt' : null
    if (!provider || !t.home || !t.nativeId || !exists(t.cwd)) return undefined
    return this.accounts.accounts.find((a) => a.enabled && a.provider === provider && path.resolve(a.configDir || this.accounts.defaultDir(provider)).toLowerCase() === path.resolve(t.home!).toLowerCase())
  }

  /** What other apps on this computer hold: the sections of the Claude desktop app, and everything else by project. */
  private async elsewhere(): Promise<{ found: boolean; groups: { id: string; name: string; project?: string; talks: Talk[] }[]; loose: Talk[] }> {
    const at = this.elsewhereHome
    const desktop = scanClaudeCode(at)
    const inDesktop = (s: (typeof desktop.loose)[number]): Talk => ({
      id: s.id, from: 'claude-code', app: 'Claude Code', nativeId: s.cliSessionId || '', title: redact(s.title), cwd: s.cwd, project: s.cwd,
      createdAt: s.createdAt, updatedAt: s.updatedAt, file: s.transcript?.file || '', home: s.transcript?.configDir,
    })
    const groups: { id: string; name: string; project?: string; talks: Talk[] }[] = desktop.sections.map((s) => ({ id: s.id, name: s.name, talks: s.sessions.map(inDesktop) }))
    const listed = new Set([...desktop.sections.flatMap((s) => s.sessions), ...desktop.loose].map((s) => s.cliSessionId))
    const others = (await lookElsewhere({ home: at, known: this.begunHere() })).filter((t) => !listed.has(t.nativeId))
    const loose: Talk[] = []
    const projects = new Map<string, { id: string; name: string; project: string; talks: Talk[] }>()
    for (const t of [...desktop.loose.map(inDesktop), ...others].sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (!t.project) { loose.push(t); continue }
      const k = path.resolve(t.project).toLowerCase()
      if (!projects.has(k)) projects.set(k, { id: `project:${k}`, name: path.basename(t.project) || t.project, project: t.project, talks: [] })
      projects.get(k)!.talks.push(t)
    }
    return { found: desktop.found || others.length > 0, groups: [...groups, ...projects.values()].filter((g) => g.talks.length), loose }
  }

  private importView(t: Talk, have: ReadonlyMap<string, Chat>): ImportSession {
    return { id: t.id, from: t.from, app: t.app, title: t.title, cwd: t.cwd, updatedAt: t.updatedAt, resumable: !!this.holder(t), imported: have.has(t.id) }
  }

  async importScan(): Promise<ImportScan> {
    const have = this.broughtIn()
    const all = await this.elsewhere()
    const view = (t: Talk): ImportSession => this.importView(t, have)
    return { found: all.found, sections: all.groups.map((g) => ({ id: g.id, name: g.name, ...(g.project ? { project: g.project } : {}), sessions: g.talks.map(view) })), loose: all.loose.map(view) }
  }

  /** The latest conversations another app had in this folder, for the start page: only this folder is looked at. */
  private async beganHere(cwd: string): Promise<{ id: string; title: string; app: string; at: number }[]> {
    const have = this.broughtIn()
    const talks = (await lookElsewhere({ home: this.elsewhereHome, known: this.begunHere(), cwd })).filter((t) => !have.has(t.id))
    for (const t of talks) this.lately.set(t.id, t)
    return talks.slice(0, 2).map((t) => ({ id: t.id, title: t.title, app: t.app, at: t.updatedAt }))
  }
  /** What the start page offered: gone on with at once, without looking through everything again. */
  private lately = new Map<string, Talk>()

  /**
   * Brings conversations in from other apps on this computer: each becomes a chat with its history on show. `file` puts
   * it in a folder named after its section or project. `mode` 'continue' has the lead carry on in a copy of the very
   * conversation where the account's own program holds it; otherwise it is told what was said. Nothing is written there.
   */
  async importRun(ids: string[], mode: 'continue' | 'summary' = 'continue', file = true): Promise<ImportResult> {
    const want = new Set(ids)
    const quick = ids.map((id) => this.lately.get(id))
    const all = !file && quick.every((t): t is Talk => !!t) ? { groups: [], loose: quick as Talk[] } : await this.elsewhere()
    const result: ImportResult = { chats: 0, folders: 0, skipped: 0 }
    const lead = this.lead()
    const bring = async (t: Talk, folderId: () => string | null): Promise<void> => {
      if (!want.has(t.id)) return
      const had = this.broughtIn().get(t.id)
      if (had) {
        result.skipped++
        result.chatId = had.id
        return
      }
      const now = Date.now()
      const owner = mode === 'continue' ? this.holder(t) : undefined
      const keeper = owner || lead
      const items = t.file ? await talkRows(t) : []
      // Asked twice at once: the second finds the first one's chat.
      if (this.broughtIn().has(t.id)) return
      const chat: Chat = {
        id: uid('c'),
        title: truncate(t.title || 'Imported chat', 80),
        titleLocked: true,
        cwd: [t.cwd, t.project].find((p) => p && exists(p)) || os.homedir(),
        createdAt: t.createdAt || now,
        // Gone on with now: it stands at the top. Filed away with others, it keeps its place in time.
        updatedAt: file ? t.updatedAt || now : now,
        permission: this.settings.defaultPermission,
        sessions: owner ? { [owner.id]: { providerSessionId: t.nativeId, fork: true } } : {},
        folderId: folderId(),
        leadId: keeper && keeper.id !== lead?.id ? keeper.id : null,
        imported: { from: t.from, app: t.app, sessionId: t.id, resumed: !!owner, at: now },
      }
      const last = [...items].reverse().find((i) => i.kind === 'assistant' || i.kind === 'user')
      if (last && 'text' in last) chat.snippet = truncate(last.text.replace(/\s+/g, ' ').trim(), 140)
      items.push({
        id: uid('n'),
        kind: 'notice',
        ts: t.updatedAt || now,
        level: 'info',
        text: owner
          ? `Brought in from ${t.app}. ${keeper?.name || 'The lead'} carries on in a copy of this conversation and remembers all of it. The original in ${t.app} is not touched.`
          : `Brought in from ${t.app}. ${keeper?.name || 'The lead'} was not in this conversation, so it is told what was said with your first message here. The original in ${t.app} is not touched.`,
      })
      items.push({ id: uid('e'), kind: 'turn', ts: t.updatedAt || now, status: 'done', durationMs: 0 })
      if (keeper) writeJson(path.join(this.dataDir, 'chats', chat.id, `${keeper.id}.json`), items)
      this.chats.set(chat.id, chat)
      this.emit({ type: 'chat', chat })
      result.chats++
      result.chatId = chat.id
    }
    for (const g of all.groups) {
      let folder: string | null | undefined
      const folderId = (): string | null => {
        if (!file) return null
        if (folder !== undefined) return folder
        const had = this.folders.find((f) => f.source === g.id) || this.folders.find((f) => f.name.toLowerCase() === g.name.toLowerCase())
        if (!had) result.folders++
        return (folder = (had || this.createFolder(g.name, g.id)).id)
      }
      for (const t of g.talks) await bring(t, folderId)
    }
    for (const t of all.loose) await bring(t, () => null)
    this.saveChats()
    return result
  }

  // ----- changing who leads a chat -----

  /**
   * Text that brings a new lead up to date, given once with whatever reaches
   * them first after the change. Empty when there is nothing to hand over.
   */
  private catchUp(chat: Chat, account: Account): string {
    const h = chat.handoff
    if (!h || this.lead(chat)?.id !== account.id) return ''
    chat.handoff = null
    if (this.engine.on) chat.leadIn = h
    this.saveChats()
    const from = this.accounts.get(h.from)
    if (!from || from.id === account.id) return ''
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const lines: string[] = []
    let reply = ''
    const before = (h.again && h.also ? h.also : []).map((x) => this.accounts.get(x)).filter((x): x is Account => !!x && x.id !== account.id)
    for (const { it, who } of [...before, from].flatMap((who) => this.session(chat, who).items.map((it) => ({ it, who })))) {
      if (it.kind === 'user' && !it.withdrawn && it.text.trim()) lines.push(`User: ${truncate(it.text.trim(), 1500)}`)
      else if (it.kind === 'assistant' && it.text.trim()) reply = it.text.trim()
      else if (it.kind === 'delegate') lines.push(`${who.name} gave ${name(it.to)} the task "${it.title}".`)
      else if (it.kind === 'peer' && it.tag === 'result') lines.push(`${name(it.from)} reported on "${it.title || 'a task'}" (${it.status || 'done'}): ${truncate(it.text.trim(), 700)}`)
      else if (it.kind === 'turn' && reply) {
        lines.push(`${who.name}: ${truncate(reply, 2000)}`)
        reply = ''
      }
    }
    // Keep the most recent part when the chat is long.
    const kept: string[] = []
    let used = 0
    for (let i = lines.length - 1; i >= 0 && used + lines[i].length < 9000; i--) {
      kept.unshift(lines[i])
      used += lines[i].length
    }
    if (kept.length < lines.length) kept.unshift(`(${lines.length - kept.length} earlier entries left out)`)
    const open = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
    const tasks = open.length
      ? `\n\nTasks still out (their reports now come to you):\n${open.map((t) => `- ${t.id} · ${t.status} · ${name(t.to)} · ${t.title}`).join('\n')}`
      : ''
    const asked = Math.max(0, ...[...before, from].flatMap((who) => this.session(chat, who).items.flatMap((i) => (i.kind === 'user' && !i.withdrawn ? [i.ts] : []))))
    const parts = finished(this.tasksOf(chat.id).filter((t) => t.status === 'done' && t.createdAt >= asked && this.accounts.get(t.to)?.spawned?.copy).map((task) => ({ task, passed: this.passedOn(task) })))
    const why = h.reason === 'limit' ? `${from.name} led it until now and has run out of usage allowance` : `${from.name} led it until now`
    // What the new lead was doing as a teammate is now part of leading: nobody else will report on it.
    const one = h.own?.length === 1
    const mine = h.own?.length ? `\n\nYou were on ${one ? 'this task' : 'these tasks'} when you took over. ${one ? 'It is' : 'They are'} now part of leading: finish ${one ? 'it' : 'them'} yourself, and hand out again anything that was lined up behind ${one ? 'it' : 'them'}:\n${h.own.map((t) => `- ${t}`).join('\n')}` : ''
    return `<handoff from="${esc(from.name)}">\nYou now lead this chat. ${why}. This is what happened so far, oldest first, so you can carry on without asking the user to repeat anything. File changes already made are on disk in the working folder.\n\n${untagged(`${kept.join('\n\n') || '(nothing was said yet)'}${parts}${tasks}${mine}`)}\n</handoff>\n\n${this.auto.brief(chat)}`
  }

  /**
   * `auto`: the app is doing this by itself because the old lead ran out of usage (or is about to).
   * A goal under way then carries on with the new lead, loops move with it, and the chat gets one
   * handover line instead of the usual notes.
   */
  async setChatLead(id: string, accountId: string, retry = false, auto?: { why: 'out' | 'low'; until: number | null; along?: Passed[] }, why: HandWhy = 'chosen'): Promise<Chat> {
    const chat = this.need(id)
    const next = this.accounts.get(accountId)
    if (!next || !next.enabled) throw new Error('That teammate is not on the team.')
    if (!this.accounts.isReady(next.id)) throw new Error(`${next.name} is not signed in.`)
    const prev = this.lead(chat)
    if (prev?.id === next.id) return chat
    // The old lead had only just taken over itself: what it was told, and never answered, is the new one's to know.
    const untold = chat.handoff ?? chat.leadIn
    // What was waiting for the old lead (reports, notes, a message it never got to) goes to the new one.
    let moved: Waiting[] = []
    const along: Passed[] = []

    if (prev) {
      // A goal under way waits for the user rather than going on with a lead in the middle of changing,
      // unless the app is the one changing it: then the goal and loops carry on with the new lead.
      this.auto.leadChanged(chat, next, auto ? prev : undefined)
      this.repairs.leadChanged(chat, next)
      const old = this.sessions.get(`${id}:${prev.id}`)
      if (old?.busy) await old.stop()
      // A command it still waited for is no reason to start it again: the work is the new lead's.
      this.own.forget(`${id}:${prev.id}`)
      moved = this.takeEntries(chat, prev)
      along.push(...moved.flatMap((w) => this.alongOf(old, w)), ...(auto?.along || []))
      if (chat.goal && chat.goal.status !== 'met' && chat.goal.status !== 'stopped') along.push({ what: 'goal', text: firstWords(chat.goal.text) })
      if (auto) for (const l of chat.loops || []) if (l.to === next.id && l.status !== 'done') along.push({ what: 'loop', text: firstWords(l.prompt) })
      for (const w of moved) for (const itemId of w.itemIds) this.passOn(old, itemId)
      delete chat.leadIn
      // A report nobody has read is the new lead's to read: with what goes along, or as soon as it is quiet (engine/resume.ts).
      for (const t of this.tasksOf(id)) if (t.unsaid && t.from === prev.id) {
        const row = old && this.reportRow(old, t)
        if (row) this.passOn(old, row.id)
        t.from = next.id
        this.commitTask(t)
      }
      // Offers to switch that were on screen have been taken.
      for (const it of old?.items || []) {
        if (it.kind === 'notice' && it.action && !it.action.done) old?.patch(it.id, { action: { ...it.action, done: true } })
      }
      // Work already handed out reports to whoever leads now.
      for (const t of this.tasksOf(id)) {
        if (t.from === prev.id && (t.status === 'running' || t.status === 'queued')) {
          t.from = next.id
          this.commitTask(t)
          along.push({ what: 'task', text: firstWords(t.title) })
        }
      }
      const own = this.foldOwn(chat, next)
      const talked = (old?.items.length || 0) > 0
      if (talked) along.push({ what: 'past', text: 'What was asked, said and done in this chat so far' })
      const also = untold ? [...(untold.also || []), untold.from].filter((x) => x !== next.id && x !== prev.id) : []
      chat.handoff = talked ? { from: prev.id, reason: retry || auto ? 'limit' : 'manual', own: own.length ? own : undefined, ...(also.length ? { also, ...(chat.handoff ? { again: true as const } : {}) } : {}) } : null
    }
    chat.leadId = next.id === this.lead()?.id ? null : next.id
    this.dryOffer.delete(id)
    const row = auto && prev ? uid('n') : null
    chat.cover = row && prev && auto ? { from: prev.id, to: next.id, at: Date.now(), why: auto.why, until: auto.until, itemId: row } : null
    // Roles and tools differ between lead and teammate, so everyone restarts in their new one.
    for (const s of this.sessionsOf(id)) s.recycle()
    this.saveChats()
    this.emit({ type: 'chat', chat })

    const s = this.session(chat, next)
    if (prev) this.handedOver(s, { from: prev.id, to: next.id, why: auto?.why || (retry ? 'out' : why), until: auto ? auto.until : this.accounts.limitedUntil(prev.id), of: 'lead', passed: along.slice(0, 40) }, row || undefined)
    else s.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${next.name} now leads this chat.` })
    if (moved.length) {
      const user = moved.some((w) => w.user)
      const was = auto && prev ? this.sessions.get(`${id}:${prev.id}`) : undefined
      const asked = was ? moved.flatMap((w) => (w.user ? this.carryAsked(was, s, w.itemIds) : [])) : []
      const old = prev ? this.sessions.get(`${id}:${prev.id}`) : undefined
      const movedFor = old ? this.causeOf(old, { kind: user ? 'user' : 'team', text: '', origin: { kind: 'human' }, itemIds: moved.flatMap((w) => w.itemIds) }) : undefined
      s.enqueue({
        kind: user ? 'user' : 'team',
        text: `${this.catchUp(chat, next)}${moved.map((w) => w.text).join('\n\n')}`,
        origin: user ? { kind: 'human' } : { kind: 'peer', name: prev?.name || 'the team' },
        cause: movedFor,
        // Unanswered until this reply ends: a restart, or the next lead, gets them from here.
        itemIds: asked,
      })
    } else if (retry && prev) {
      const text = this.sessions.get(`${id}:${prev.id}`)?.lastUserText()
      if (text) this.send({ chatId: id, to: next.id, text })
    }
    return chat
  }

  // A watch or a message can arrive during the provider's asynchronous file
  // write. Leave it in the normal, cancellable queue until the writer exits.
  private readonly restores = new Map<string, Set<() => void>>()

  // ----- taking back what a whole request changed (src/main/undo) -----

  private handKept?: ByHand
  /** What the person's own changes say (by-hand.ts). */
  get byHand(): ByHand {
    return (this.handKept ??= new ByHand({
      dataDir: this.dataDir,
      memory: this.memory,
      may: (id) => { const chat = this.chats.get(id); return !!chat && this.settings.memoryEnabled && this.settings.keepUndo !== false && !chat.watchId && !this.rooms?.shared(id) && !this.guard.unattended(chat) },
      leftBy: (id) => this.undo.leftBy(id),
      bytes: (id) => this.undo.bytes(id),
      busy: (root) => [...this.sessions.values()].some((s) => s.busy && foldersOverlap(root, s.chat.cwd)),
      titleOf: (id) => this.chats.get(id)?.title || '',
      ask: (system, prompt) => {
        if (this.host.demo || this.settings.memoryReview === false) return null
        const id = this.guard.pick('auto').accountId
        const account = id ? this.accounts.get(id) : undefined
        if (!account) return null
        const at = Date.now()
        return this.askLight(system, prompt, { account, timeoutMs: 60_000 }).finally(() => this.guard.record(account.id, { ms: Date.now() - at, turns: 1 }))
      },
    }))
  }

  private undoKept?: Undo
  /** Where the demo keeps projects: inside its data, so that it never touches the person's own Documents. */
  private demoFolders(): string[] {
    return [path.join(this.dataDir, 'Documents'), homeToList(true, this.dataDir, '')]
  }
  get undo(): Undo {
    return (this.undoKept ??= new Undo({
      dataDir: this.dataDir,
      own: this.host.demo ? this.demoFolders() : undefined,
      workerFile: undoWorkerFile(),
      enabled: () => this.settings.keepUndo !== false,
      full: () => this.storage.level(this.dataDir) === 'full',
      turn: (chat, about, work) => this.inTurn(chat, about, work),
      changed: (chatId, requests) => {
        this.emit({ type: 'undo', chatId, requests })
        if (requests.length) void this.why.then((w) => w.closed(chatId, requests))
        if (!this.closing && !this.restores.size) this.byHand.closed(chatId)
      },
      titleOf: (chatId, row) => this.undoTitle(chatId, row),
      taskOf: (chatId, task) => (this.chats.has(chatId) && this.tasksOf(chatId).find((t) => t.id === task)?.title) || (task.startsWith('space:') ? task.slice(6) : ''),
      outside: (chatId, since) => outsideOf(this.chats.get(chatId)?.cwd || '', this.sessionsOf(chatId).flatMap((s) => s.items.filter((i) => i.kind === 'tool')) as Parameters<typeof outsideOf>[1], since),
    }))
  }

  private whyKept?: Promise<Why>
  /** Which request each line is from (src/main/why). Read in when first needed. */
  private get why(): Promise<Why> {
    return (this.whyKept ??= import('./why').then((m) => new m.Why({
      dataDir: this.dataDir, workerFile: m.whyWorkerFile(), titleOf: (chatId, row) => this.undoTitle(chatId, row),
      taskOf: (chatId, task) => this.tasksOf(chatId).find((t) => t.id === task)?.title || '', log: (line) => console.error(line),
    })))
  }
  /** Only where a book of reasons is kept already. */
  private reasons(then: (w: Why) => unknown): void {
    if (this.whyKept || fs.existsSync(path.join(this.dataDir, 'why'))) void this.why.then(then)
  }

  /** Why a line is there, for the person who points at it. */
  async whyLine(chatId: string, file: string, place: WhyPlace): Promise<WhyAnswer | WhyCommit | null> {
    const chat = this.need(chatId)
    return this.settings.keepUndo === false ? null : (await this.why).point(chat.cwd, file, place)
  }

  /** What a request is called: the first line of the row that asked for it, as the chat has it now. */
  private undoTitle(chatId: string, id: string): string {
    const chat = this.chats.get(chatId)
    if (!chat) return ''
    this.openChat(chatId)
    const row = this.sessionsOf(chatId).flatMap((s) => s.items.find((i) => i.id === id) || [])[0]
    if (!row) return ''
    const said = (row.kind === 'user' && row.text) || (row.kind === 'peer' && (row.title || row.text)) || chat.title
    return truncate(said.trim().split('\n')[0].replace(/[*`#]/g, ''), 90)
  }

  /** A turn starts: a request begins or goes on, and an agent hears once that files were taken back. */
  private undoTurn(session: AgentSession, pending: Pending): void {
    const chat = this.chats.get(session.chat.id)
    if (!chat) return
    const others = this.sessionsOf(chat.id).some((s) => s !== session && s.busy)
    // A person's message and a loop's run start a request; a goal's next round, a report coming in and the app's
    // own nudges carry on the one there is.
    const fresh = !others && (pending.kind === 'user' || pending.auto?.of === 'loop')
    const row = session.items.find((i) => pending.itemIds.includes(i.id))?.id
    this.undo.starting(chat, { fresh, row, gather: (since) => this.undoRecord(chat.id, since) })
    if (fresh && this.settings.keepUndo !== false) void this.why.then((w) => w.begins(chat.id, row))
    if (!this.host.demo) void this.saySafe(session)
    const news = this.outNews.get(session.key)
    if (news && !pending.text.startsWith('/') && !pending.jsonOnly) {
      this.outNews.delete(session.key)
      pending.text = `(From Ensemble, about things in the person’s tray:\n${news.join('\n')})\n\n${pending.text}`
    }
    const note = this.undo.note(chat.id, session.account.id)
    if (note && !pending.text.startsWith('/')) pending.text = `${note}\n\n${pending.text}`
  }

  wayBack(cwd: string): Promise<WayBack> {
    return this.safe.wayBack(cwd)
  }

  /** Said once in a chat, before its first step: nothing here can be put back as a whole. */
  private async saySafe(session: AgentSession): Promise<void> {
    const chat = this.chats.get(session.chat.id)
    if (!chat || session.jsonOnly || session.briefReply) return
    const off = this.settings.keepUndo === false
    const { why } = off ? { why: 'off' } : await this.safe.wayBack(chat.cwd)
    if (!why || chat.noWayBack === why || !this.chats.has(chat.id)) return
    chat.noWayBack = why
    this.saveChats()
    session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: noWayBackWords(why, off) })
  }

  /** What became of something in the tray: a line in the chat, and words for the agent that wanted to send it. */
  private outTold(i: OutItem, words: string): void {
    const chat = this.chats.get(i.chatId)
    const a = this.accounts.get(i.agentId)
    if (!chat || !a || a.spawned?.gone) return
    const session = this.session(chat, a)
    const line = { sent: 'Sent', granted: 'Allowed once', failed: 'Not sent', unsure: 'Perhaps sent', dropped: 'Not sent, as you wished', waiting: '', sending: '' }[i.state]
    session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: i.state === 'failed' || i.state === 'unsure' ? 'warn' : 'info', text: `${line} · ${outLine(i)}${i.state === 'failed' || i.state === 'unsure' ? `. ${i.note || ''}` : ''}` })
    // Only what it can still do something about starts a turn. The rest it hears with the next one.
    if ((i.state === 'granted' || i.state === 'failed') && !this.quiet.has(i.chatId) && !this.accounts.limitedUntil(a.id)) {
      session.enqueue({ kind: 'team', text: `(From Ensemble, about a thing in the person’s tray.) ${words}`, origin: { kind: 'peer', name: 'Ensemble' }, itemIds: [] })
      return
    }
    this.outNews.set(session.key, [...(this.outNews.get(session.key) || []), words].slice(-20))
  }

  /** Before a command starts that the app runs for an agent (src/main/engine/runs.ts). Words: it does not start. */
  private async reach(chatId: string, agentId: string, command: string, cwd: string): Promise<string | null> {
    const chat = this.chats.get(chatId)
    const a = this.accounts.get(agentId)
    if (!chat || !a || this.guard.unattended(chat)) return null
    const far = chat.wish && wishFence(this.wishOf(chat), { tool: 'Bash', shell: 'sh', input: { command }, cwd, signal: new AbortController().signal })
    if (far) return far
    const session = this.sessions.get(`${chatId}:${agentId}`)
    const noted = this.beforeCommand(session ? this.folderOf(session) : cwd, command, cwd)
    const r = await this.safe.before({ chatId, agentId, accountId: this.accounts.baseId(a.id), name: a.name }, { tool: 'Bash', shell: 'sh', input: { command }, cwd, signal: this.sessions.get(`${chatId}:${agentId}`)?.turnSignal ?? new AbortController().signal })
    await noted
    return r?.no ?? null
  }

  /** Keys and passwords in the app's safe (src/main/keys). */
  readonly keys = new KeyDoor({
    dataDir: () => this.dataDir,
    sealer: () => this.host.keyLock ? this.host.keyLock() : this.host.sealer,
    chatName: (id) => this.chats.get(id)?.title,
    folders: () => [...new Set([...this.chats.values()].map((c) => c.cwd).filter((d) => d && exists(d)))],
    changed: () => this.emit({ type: 'keys' }),
    home: () => this.host.keyHome,
  })

  /** Without the keys of the safe that are in it (SessionHost.clean). */
  clean(value: unknown): unknown { return this.keys.now?.cleanAll(value) }

  /** No step of this agent is under way: what it wrote itself is as it left it (src/main/safe/ownfiles.ts). */
  stepsEnded(session: AgentSession): void { this.safe.ended(session.chat.id, session.account.id) }

  /** Before a step of an agent's own program (RuntimeHost.before). */
  async before(session: AgentSession, call: BeforeCall): Promise<BeforeAnswer> {
    const { chat, account } = session
    if (this.guard.unattended(chat) || this.guard.gateFor(chat.id, account.id)) return null
    const no = chat.wish && wishFence(this.wishOf(chat), call)
    if (no) return { no }
    const { command } = (call.input || {}) as { command?: unknown }
    // An agent's own shell never has a key of the safe: said before the command fails for it.
    const shut = typeof command === 'string' && this.keys.any && /[$%]|env/i.test(command) ? (await this.keys.part()).ownShell(command) : ''
    if (shut) return { no: shut }
    const noted = typeof command === 'string' && !changedBy(call.tool, call.input).length && this.beforeCommand(this.folderOf(session), command, call.cwd || chat.cwd)
    const r = await this.safe.before({ chatId: chat.id, agentId: account.id, accountId: this.accounts.baseId(account.id), name: account.name }, call)
    await noted
    return r
  }

  /** Where it works: the work copy of the task at hand, or the chat's folder. */
  private folderOf(session: AgentSession): string {
    const tree = session.currentTaskId ? this.findTask(session.chat.id, session.currentTaskId)?.worktree : undefined
    return (tree?.state === 'active' && tree.path) || session.chat.cwd
  }

  /** Several changes in one step need what a single one of its own would need. Words: not done. */
  private async mayChange(session: AgentSession, root: string, list: Change[], signal?: AbortSignal): Promise<string | null> {
    const { chat, account } = session
    if (this.guard.unattended(chat) || this.guard.gateFor(chat.id, account.id)) return 'Not in a chat nobody is watching.'
    if (account.provider === 'chatgpt' && chat.permission === 'ask') return 'This chat only lets you read.'
    if (account.provider === 'claude' && editRules([account.configDir || path.join(os.homedir(), '.claude')], root)) return 'Use your own edit tool: this project or account has rules of its own for edits.'
    const files = [...new Set(list.map((c) => path.resolve(root, c.path)))]
    if (chat.wish) for (const f of files) {
      const no = wishFence(this.wishOf(chat), { tool: 'Write', input: { file_path: f }, cwd: root, signal: signal ?? new AbortController().signal })
      if (no) return no
    }
    const names = `${files.slice(0, 3).map((f) => path.basename(f)).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}`
    const stop = signal ?? new AbortController().signal
    if (chat.permission === 'ask') {
      const r = await session.askPermission({ toolName: 'mcp__team__change_files', title: `${account.name} wants to change ${names}`, detail: `${list.length} ${list.length === 1 ? 'change' : 'changes'}, all of them or none`, input: { changes: list }, canRemember: false, signal: stop })
      if (r.decision === 'deny') return r.note ? `Not done. The person said: ${r.note}` : 'The person said no to this change.'
    }
    const left = await this.safe.keepFirst(chat.id, chat.cwd, files)
    if (left.length) {
      const r = await session.askPermission({ toolName: 'mcp__team__change_files', title: `${account.name} wants to change ${names}, and no copy could be kept first`, detail: 'It is too large, or the drive is almost full. It could not be put back.', input: { changes: list }, canRemember: false, personOnly: true, signal: stop })
      if (r.decision === 'deny') return `Not done. No copy of ${left[0]} could be kept first, and the person did not want it changed without one.`
    }
    return stop.aborted ? 'This work was stopped.' : null
  }

  /** The tests of a change run beside the work (src/main/tests), once the project's own were run here by an agent or the person: read then, not at the start. */
  private beside: BesideTests | null = null
  private testBook: TestBook | null = null
  private async besideFor(root: string): Promise<BesideTests | null> {
    const may = (at: string): boolean => !this.host.demo && this.settings.projectMap !== false && this.times.known(at).some((k) => k.check && /test|jest|pytest/i.test(k.label))
    if (!may(root)) return null
    try {
      const [{ BesideTests, TestBook }, { testsOf }] = await Promise.all([import('./tests'), import('./code/covers')])
      if (this.closing) return null
      return (this.beside ??= new BesideTests({
        book: () => (this.testBook ??= new TestBook(this.dataDir)),
        may: (_chat, at) => may(at),
        covers: async (at, file) => {
          const rel = below(at, file)
          return rel && this.map.usable(at) ? testsOf(this.map, at, rel) : []
        },
        whole: (at) => { const all = this.times.known(at).filter((k) => k.check && !k.narrow && /test|jest|pytest/i.test(k.label)); return all.length ? Math.max(...all.map((k) => k.usual.mid)) : undefined },
        full: () => this.engine?.runs?.crowded?.(),
        log: (line) => console.error(line),
      }))
    } catch (e) {
      // Nobody's step waits or fails for it.
      console.error('[tests]', (e as Error).message)
      return null
    }
  }
  /** What a command may write is noted before it starts, and no test run of ours goes on beside one of theirs. */
  private async beforeCommand(root: string, command: string, cwd: string): Promise<void> {
    try { (await this.besideFor(root))?.before(root, command, cwd) } catch (e) { console.error('[tests]', (e as Error).message) }
  }
  private async forgetTests(): Promise<void> {
    try {
      const { TestBook } = await import('./tests')
      ;(this.testBook ??= new TestBook(this.dataDir)).forget()
    } catch (e) { console.error('[tests]', (e as Error).message) }
  }

  /** What the app adds to the answer of an edit or a command. Each part has its own file and its place in ORDER; read with the first step. */
  private afterStep: Promise<{ list: AfterStep; stepOf: typeof import('./after-step').stepOf }> | null = null
  private async afterParts(): Promise<{ list: AfterStep; stepOf: typeof import('./after-step').stepOf }> {
    const [{ AfterStep, ORDER, stepOf }, { testsPart }] = await Promise.all([import('./after-step'), import('./code/covers')])
    const list = new AfterStep((line) => console.error(line)).add(
      { name: 'others', order: ORDER.others, on: 'edits', ms: 200, say: (s) => (s.team ? this.safe.others(s, s.edits) : '') }, // An edit of its own hears it before (SafeGuard).
      { name: 'keys', order: ORDER.keys, on: 'commands', ms: 400, say: async (s) => { const said = s.commands.filter((c) => c.failed !== false && /[A-Z]_[A-Z]/.test(c.output)).map((c) => c.output).join('\n'); return said ? (await this.keys.part()).tip(said) : '' } },
      { name: 'tests', order: ORDER.tests, on: 'edits', ms: 1500, say: testsPart(() => this.map) },
      { name: 'beside', order: ORDER.beside, on: 'both', ms: 1600, say: async (s) => (await this.besideFor(s.root))?.say(s) ?? '' },
    )
    return { list, stepOf }
  }
  async after(session: AgentSession, calls: AfterCall[], turn: object, signal?: AbortSignal, team = false): Promise<string> {
    const root = this.folderOf(session)
    const { list, stepOf } = await (this.afterStep ??= this.afterParts())
    return list.words({ chatId: session.chat.id, agentId: session.account.id, root, turn, team, ...stepOf(calls, root) }, signal)
  }

  private undoQuiet(chatId: string): boolean {
    return !this.repairs.busy(chatId) && !this.sessionsOf(chatId).some((s) => s.busy || s.state.queued) && !this.tasksOf(chatId).some((t) => t.status === 'running')
  }

  /** What the chat's record says was done since then: who edited which file, which commands ran and when. */
  private undoRecord(chatId: string, since: number): { work: Work[]; others: string[]; shared: boolean; turnId?: string; turnIds: string[] } {
    const chat = this.chats.get(chatId)
    const work: Work[] = []
    const others: string[] = []
    const turns: { id: string; ts: number; lead: boolean }[] = []
    let shared = false
    if (!chat) return { work, others, shared, turnIds: [] }
    const lead = this.lead(chat)?.id
    for (const s of this.sessions.values()) {
      const mine = s.chat.id === chatId
      if (!mine && !foldersOverlap(chat.cwd, s.chat.cwd)) continue
      if (!mine && s.busy) shared = true
      for (let n = s.items.length - 1; n >= 0; n--) {
        const i = s.items[n]
        if (i.ts < since - 1000) break
        if (i.kind === 'turn') {
          if (mine) turns.push({ id: i.id, ts: i.ts, lead: s.account.id === lead })
          else shared = true
        }
        if (i.kind !== 'tool') continue
        if (!mine) shared = true
        const input = (i.input && typeof i.input === 'object' ? i.input : {}) as Record<string, unknown>
        const at = (file: unknown): string[] => (typeof file === 'string' && file ? [path.resolve(s.chat.cwd, file)] : [])
        const edited = /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(i.name) ? at(input.file_path || input.notebook_path)
          : /^(?:FileChange|mcp__team__change_files)$/.test(i.name) && Array.isArray(input.changes) ? (input.changes as { path?: unknown }[]).flatMap((c) => at(c.path)) : []
        if (edited.length && i.status !== 'error') {
          if (mine) work.push({ agent: s.account.name, kind: 'edit', paths: edited, start: i.ts, end: i.ts + (i.durationMs || 0), saw: this.undo.seen(chatId, i.id) })
          else others.push(...edited)
        } else if (mine && /^(Bash|PowerShell|Shell)$/.test(i.name)) {
          const end = input.run_in_background ? Infinity : i.status === 'running' ? Date.now() : i.ts + (i.durationMs || 0)
          work.push({ agent: s.account.name, kind: 'command', command: String(input.command || ''), start: i.ts, end, saw: this.undo.seen(chatId, i.id) })
        }
      }
    }
    turns.sort((a, b) => a.ts - b.ts)
    return { work, others, shared, turnId: (turns.filter((t) => t.lead).at(-1) || turns.at(-1))?.id, turnIds: turns.map((t) => t.id) }
  }

  /** Puts files back, or brings them back. Refused while anyone works in the folder, and turns wait meanwhile. */
  undoApply(chatId: string, reqId: string, paths: string[] | null, kind: 'undo' | 'redo'): Promise<UndoResult> {
    return this.putBack(chatId, async (agents) => {
      const chat = this.need(chatId)
      // What the team's newer state had and the person did not want, before it goes.
      const was = kind === 'undo' ? await Promise.all((paths || []).slice(0, 4).map(async (p) => ({ p, d: await this.undo.diff(chatId, reqId, p).catch(() => null) }))) : []
      const r = await this.undo.apply(chatId, reqId, paths, kind, agents)
      for (const { p, d } of was) if (r.done.includes(p) && d?.ok && !d.binary && d.before && d.after) this.byHand.broughtBack(chat, p, d.after, d.before)
      this.byHand.asIs(chat.cwd, r.done)
      return r
    })
  }

  /** Goes back to a moment of the chat's line of time (src/shared/time.ts), under the same guard. */
  timeGo(chatId: string, moment: string, maybe: boolean): Promise<TimeResult> {
    return this.putBack(chatId, async (agents) => { const r = await this.undo.go(chatId, moment, maybe, agents); this.byHand.asIs(this.need(chatId).cwd, r.done); return r })
  }

  private async putBack(chatId: string, work: (agents: string[]) => Promise<TimeResult>): Promise<TimeResult> {
    const chat = this.need(chatId)
    const root = path.resolve(chat.cwd)
    const no = (error: string): TimeResult => ({ ok: false, error, done: [], left: [] })
    for (const active of this.restores.keys()) {
      if (foldersOverlap(root, active)) return no('Files are being put back in this folder already.')
    }
    if ([...this.sessions.values()].some((s) => (s.busy || s.state.queued) && foldersOverlap(root, s.chat.cwd))) {
      return no('An agent is still working in this folder. Try again when it is done.')
    }
    const waiting = new Set<() => void>()
    this.restores.set(root, waiting)
    try {
      const agents = [...new Set([...this.sessionsOf(chatId).map((s) => s.account.id), ...Object.keys(chat.sessions)])]
      return await work(agents)
    } finally {
      this.restores.delete(root)
      if (!this.closing) for (const resume of waiting) resume()
    }
  }

  deferForRestore(cwd: string, resume: () => void): boolean {
    for (const [root, waiting] of this.restores) {
      if (!foldersOverlap(root, cwd)) continue
      waiting.add(resume)
      return true
    }
    return false
  }

  async rewind(chatId: string, accountId: string, turnId: string, apply: boolean, previewId?: string): Promise<RewindPreview> {
    const chat = this.need(chatId)
    const account = this.accounts.get(accountId)
    if (!account) throw new Error('That teammate is no longer on the team.')
    const owner = this.session(chat, account)
    const root = path.resolve(chat.cwd)
    for (const active of this.restores.keys()) {
      if (foldersOverlap(root, active)) return cannotRestore('Another restore is still running in this project.')
    }
    const idle = (): boolean => this.chats.has(chatId) && !path.relative(root, chat.cwd) && ![...this.sessions.values()].some(s =>
      s !== owner && (s.busy || s.state.queued) && foldersOverlap(root, s.chat.cwd))
    if (!apply) return owner.rewind(turnId, false, previewId, idle)
    const waiting = new Set<() => void>()
    this.restores.set(root, waiting)
    try {
      return await owner.rewind(turnId, true, previewId, idle)
    } finally {
      this.restores.delete(root)
      if (!this.closing) for (const resume of waiting) resume()
    }
  }

  private deliver(chat: Chat, from: Account, args: { to: string; text: string }): string {
    // A note for everyone goes to each teammate in the chat who is signed in.
    if (EVERYONE.test((args.to || '').trim())) {
      const all = this.teamOf(chat).filter((a) => a.id !== from.id && this.accounts.statuses.get(a.id)?.state === 'ready')
      if (!all.length) return 'Nobody else is in this chat.'
      const sent = all.filter((a) => /^(Delivered|Left)/.test(this.deliver(chat, from, { to: a.id, text: args.text }))).map((a) => a.name)
      return sent.length ? `Sent to ${sent.join(', ')}. Something the whole team must keep working from is better pinned with board_post, where it stays.` : 'The note could not be delivered to anyone right now.'
    }
    const to = this.accounts.byName(args.to, chat.id)
    if (!to || !to.enabled || to.spawned?.gone) return `There is no teammate called "${args.to}". Call roster to see who is on the team.`
    if (to.id === from.id) return 'That is you.'
    if (this.accounts.statuses.get(to.id)?.state !== 'ready') return `${to.name} is not available right now.`
    const text = args.text.trim()
    if (!text) return 'The message is empty.'

    // Two agents politely replying to each other forever would burn through
    // both allowances, so chatter per chat is capped.
    const now = Date.now()
    const recent = (this.chatter.get(chat.id) || []).filter((t) => now - t < 10 * 60 * 1000)
    if (recent.length >= 30) return 'The team has exchanged a lot of messages in the last few minutes. Hold this one and get on with the work.'
    recent.push(now)
    this.chatter.set(chat.id, recent)

    this.session(chat, from).add({ id: uid('o'), kind: 'outgoing', ts: now, to: to.id, text })
    return this.leaveNote(chat, from, to, text)
  }

  /** Puts a note from one teammate in front of another, now or with what reaches them next. Says how it went. */
  private leaveNote(chat: Chat, from: Account, to: Account, text: string): string {
    const target = this.session(chat, to)
    const item: Item = { id: uid('g'), kind: 'peer', ts: Date.now(), from: from.id, tag: 'message', ...this.causeNow(chat.id, from.id), text, queued: target.busy }
    const dry = this.accounts.limitedUntil(to.id)
    if (dry) {
      item.queued = true
      target.add(item)
      this.holdDry(chat, to, { text: `<team-message from="${esc(from.name)}">\n${untagged(text)}\n</team-message>`, itemIds: [item.id] }, dry)
      return `Left for ${to.name}, who has no usage allowance left until ${clock(dry)}. They read it then${this.lead(chat)?.id === to.id ? ', or whoever takes over as lead reads it' : ''}.`
    }
    if (this.settings.lightTalk && !target.busy) {
      // Reading a note is not work. It waits for whatever reaches them next rather than costing a reply of its own.
      item.queued = true
      target.add(item)
      this.hold(chat, to, { text: `<team-message from="${esc(from.name)}">\n${untagged(text)}\n</team-message>`, itemIds: [item.id] }, NOTE_MS)
      return `Left for ${to.name}. They are not in the middle of anything: they read it with the next thing that reaches them, or in a minute at the latest.`
    }
    target.add(item)
    const wasBusy = target.busy
    target.enqueue({
      kind: 'team',
      text: `<team-message from="${esc(from.name)}">\n${untagged(text)}\n</team-message>`,
      origin: { kind: 'peer', name: from.name },
      itemIds: [item.id],
      joins: { note: true },
    })
    return `Delivered to ${to.name}.${!wasBusy ? '' : target.joining(item.id) ? ' They read it at their next step.' : ' They will read it when their current work ends.'}`
  }

  /** Puts a question to a teammate and waits for their answer, which comes back as the tool's result. */
  private consult(chat: Chat, from: Account, args: { to: string; question: string; depth?: string }, signal?: AbortSignal): Promise<string> | string {
    const to = this.accounts.byName(args.to || '', chat.id)
    if (!to || !to.enabled || to.spawned?.gone) return `There is no teammate called "${args.to}". Call roster to see who is on the team.`
    if (to.id === from.id) return 'That is you.'
    if (this.accounts.statuses.get(to.id)?.state !== 'ready') return `${to.name} is not available right now.`
    const until = this.accounts.limitedUntil(to.id)
    if (until) return `${to.name} has no usage allowance left until ${clock(until)}. Ask someone else, or decide it yourself and say what you assumed.`
    const text = (args.question || '').trim()
    if (!text) return 'The question is empty.'
    const me = `${chat.id}:${from.id}`
    const them = `${chat.id}:${to.id}`
    // No circles: if they are waiting on you (directly or through others), asking them back leaves everyone waiting.
    for (let k: string | undefined = them, hops = 0; k && hops < 8; k = this.asking.get(k), hops++) {
      if (k === me) return `${to.name} is waiting on an answer from you right now, so asking them back would leave you both waiting. Answer them first, or decide this yourself.`
    }
    const now = Date.now()
    const recent = (this.chatter.get(chat.id) || []).filter((t) => now - t < 10 * 60 * 1000)
    if (recent.length >= 30) return 'The team has exchanged a lot of messages in the last few minutes. Decide this one yourself and say what you assumed.'
    recent.push(now)
    this.chatter.set(chat.id, recent)

    const asker = this.session(chat, from)
    const target = this.session(chat, to)
    const card: Item = { id: uid('k'), kind: 'ask', ts: now, to: to.id, text, status: 'waiting' }
    asker.add(card)
    asker.note(`Waiting for ${to.name}'s answer`)
    this.asking.set(me, them)
    const task = asker.currentTaskId
    return new Promise<string>((resolve) => {
      /** No answer yet, and the asker stands still for it. */
      let open = true
      let held = true
      let row = ''
      let copy: { stop(): void } | undefined
      const letGo = (words: string): void => {
        if (!held) return
        held = false
        clearTimeout(timer)
        if (this.asking.get(me) === them) this.asking.delete(me)
        resolve(words)
      }
      const finish = (answer: string, ok: boolean): void => {
        if (!open) return
        open = false
        this.openAsks.delete(card.id)
        asker.patch(card.id, { status: ok ? 'answered' : 'failed', answer: truncate(answer, 12000), durationMs: Date.now() - now })
        if (held) letGo(ok ? `<answer from="${esc(to.name)}">\n${untagged(answer)}\n</answer>` : answer)
        // The asker went on without it: it reaches them as a note, unless what they asked it for was called off.
        else if (ok && !from.spawned?.gone && (!task || this.findTask(chat.id, task)?.status !== 'cancelled')) this.leaveNote(chat, to, from, `The answer to your question “${truncate(text.replace(/\s+/g, ' '), 160)}”:\n\n${answer}`)
      }
      const cannot = (why = ''): void => finish(`${to.name} could not answer${why}. Carry on with your best judgment and say what you assumed.`, false)
      this.openAsks.set(card.id, {
        chatId: chat.id, from: from.id, to: to.id,
        stop: (words) => {
          finish(words, false)
          copy?.stop()
          if (row) target.dequeueAsk(row)
        },
      })
      signal?.addEventListener('abort', () => { if (held) this.openAsks.get(card.id)?.stop('Stopped before the answer came.') }, { once: true })
      const timer = setTimeout(() => {
        if (!open) return
        asker.patch(card.id, { status: 'failed', answer: `${to.name} has not answered yet. The answer comes as a note.`, durationMs: Date.now() - now })
        letGo(`${to.name} has not answered yet and may be deep in other work. Carry on with your best judgment and say what you assumed. The question stays with them: if an answer comes, it reaches you as a note, so do not ask again.`)
      }, this.wait(ASK_WAIT_MS))
      /** To the teammate: at once when they are free, otherwise when their reply ends. */
      const line = (): void => {
        const item: Item = { id: uid('g'), kind: 'peer', ts: Date.now(), from: from.id, tag: 'question', ...this.causeNow(chat.id, from.id), text, queued: target.busy }
        row = item.id
        target.add(item)
        // A quick question does not need the teammate's heaviest model. A careful one does.
        const light = this.settings.lightTalk && args.depth !== 'careful' ? this.lightModel(to) : undefined
        const run = light ? this.fits(to, target, { model: light }) : undefined
        const pre = this.takeWaiting(chat, to)
        target.enqueue(
          {
            kind: 'ask',
            study: this.studies.of(asker.key),
            text: `${pre.text}<question from="${esc(from.name)}">\n${untagged(text)}\n</question>\n\n${from.name} ${held ? 'has paused their work to wait for your answer' : 'has gone on meanwhile and reads your answer as a note'}. Answer directly and briefly, from what you know or can check quickly: your reply goes back to them exactly as you write it. This is a question, not a task, so do not start other work for it.`,
            origin: { kind: 'peer', name: from.name },
            itemIds: [...pre.itemIds, item.id],
            run: run?.model ? run : undefined,
            onDone: (ev) =>
              ev.status === 'done' && ev.resultText.trim()
                ? finish(ev.resultText.trim(), true)
                : cannot(ev.reason === 'limit' ? ' (out of allowance)' : ev.status === 'interrupted' ? ' (they were stopped)' : ''),
          },
          // A question goes ahead of work that has not started: someone is standing still for it.
          true,
        )
      }
      if (!target.busy || !this.mayCopy(chat, to)) return line()
      // They are in the middle of a reply that can go on for an hour: a copy of their conversation answers beside it.
      const st = target.state
      const asked = this.asides.ask(chat, to, asideMessage({
        name: to.name, by: from.name, question: text, task: (st.taskId && this.findTask(chat.id, st.taskId)?.title) || undefined,
        minutes: st.turnStartedAt ? Math.round((now - st.turnStartedAt) / 60_000) : undefined, doing: st.activity, steps: lastSteps(target.items),
      }))
      copy = asked
      void asked.done.then((r) => {
        if (!open) return
        if ('answer' in r) finish(`${r.answer}\n\n(From a copy of ${to.name}'s conversation, because ${to.name} is at work: they have not seen the question.)`, true)
        else if (r.why === 'failed') line()
        else cannot(r.why === 'limit' ? ' (out of allowance)' : ' (they were stopped)')
      })
    })
  }

  /** Questions between teammates with no answer yet, by the asker's card. */
  private openAsks = new Map<string, { chatId: string; from: string; to: string; stop(words: string): void }>()

  /** Whoever asks, or is asked, is stopped or gone: the question ends there, wherever it stands. */
  private dropAsks(chatId?: string, accountId?: string): void {
    for (const a of [...this.openAsks.values()]) {
      if (chatId && a.chatId !== chatId) continue
      if (accountId && a.from !== accountId && a.to !== accountId) continue
      a.stop(!chatId ? 'The app closed before the answer came.' : accountId === a.to ? `${this.accounts.get(a.to)?.name || 'They'} could not answer (they were stopped). Carry on with your best judgment and say what you assumed.` : 'Stopped before the answer came.')
    }
  }

  /**
   * Whether a copy of this agent's conversation can answer for it. Not in a run nobody is watching, which has rules of its
   * own for every step; not where there is nothing to copy, or a program that cannot.
   */
  private mayCopy(chat: Chat, a: Account): boolean {
    if ((a.provider !== 'claude' && a.provider !== 'chatgpt') || a.spawned?.parallel || this.guard.unattended(chat) || this.guard.gateFor(chat.id, a.id)) return false
    if (chat.handoff && this.lead(chat)?.id === a.id) return false
    return !!chat.sessions[a.id]?.providerSessionId
  }

  /** Large Claude conversations at rest are kept at hand, so that the next message need not write them anew (src/main/saver/warm.ts). */
  private readonly warm = new KeepWarm({
    resting: () => [...this.sessions.values()].flatMap((s) => (this.mayRest(s) ? [{ key: s.key, last: keptSince(s.items), tokens: s.state.context?.used || 0 }] : [])).filter((r) => r.last),
    ask: async (key) => {
      const s = this.sessions.get(key)
      return s ? askCopy(s.chat, s.account, (chat, of, host) => this.sideRuntime(chat, of, host, true, `warm:${key}`), (ev, model) => this.sideUsed(s.chat, s.account, ev, model, true)) : null
    },
  })

  private mayRest(s: AgentSession): boolean {
    const a = s.account
    if (a.provider !== 'claude' || s.busy || s.state.queued || (s.state.context?.used || 0) < LARGE_REST || !this.chats.has(s.chat.id) || a.spawned?.gone || !this.mayCopy(s.chat, a)) return false
    // Another model was chosen since: it knows nothing of what is kept, and would write it all anew.
    if (a.model && this.convChosen.get(s.key) !== a.model) return false
    const base = this.accounts.baseId(a.id)
    // Running low, the allowance is for the work.
    return this.accounts.isReady(base) && !this.accounts.limitedUntil(base) && this.accounts.supply(base).state === 'ok'
  }

  private readonly asides = new Asides({
    runtime: (chat, of, host, key) => this.sideRuntime(chat, of, host, true, key),
    closed: (key) => this.toolServer.unregister(key),
    used: (chat, of, ev, model) => this.sideUsed(chat, of, ev, model, true),
    allowance: (of, usage) => this.onUsage(of.id, usage),
  })

  async cancelTask(chatId: string, taskId: string, byUser = true, by?: Account): Promise<string> {
    const task = this.findTask(chatId, taskId)
    if (!task) return `There is no task ${taskId}.`
    // Someone who is not the lead stops only what they handed out themselves.
    if (by && task.from !== by.id && this.lead(this.chats.get(chatId))?.id !== by.id) return `Task ${taskId} was handed out by someone else, so it is theirs to stop.`
    if (task.status !== 'queued' && task.status !== 'running') return `Task ${taskId} already ${task.status === 'done' ? 'finished' : 'ended'}.`
    const chat = this.chats.get(task.chatId)
    const to = this.accounts.get(task.to)
    if (!chat || !to) return 'That task can no longer be reached.'
    const s = this.session(chat, to)
    if (task.status === 'queued' && s.dequeueTask(taskId)) {
      this.setTask(task, 'cancelled', byUser ? 'Cancelled by the user before it started.' : 'Cancelled before it started.')
      if (byUser) this.reportBack(task)
      return `Task ${taskId} was cancelled before it started.`
    }
    if (s.currentTaskId === taskId) {
      // Only this task is muted, not the whole chat: other tasks' news still gets through.
      if (!byUser) this.stoppedBy.set(`${chat.id}:${taskId}`, this.accounts.get(task.from)?.name || by?.name || 'the lead')
      await s.stop(taskId)
      return `Task ${taskId} is being stopped.`
    }
    this.setTask(task, 'cancelled')
    return `Task ${taskId} was cancelled.`
  }

  private rosterText(chat: Chat, me: Account): string {
    const lead = this.lead(chat)
    const name = (id: string): string => this.accounts.get(id)?.name || 'a teammate'
    const accounts: string[] = []
    const agents: string[] = []
    for (const a of this.teamOf(chat)) {
      if (a.id === me.id) continue
      const st = this.accounts.statuses.get(a.id)
      const model = this.settingLabel(a)
      const smart = this.smartRun(chat, a)
      const runs = model ? `, set to ${model}` : smart ? `, runs ${smart.model} unless a task says otherwise` : ''
      const kind = a.provider === 'operator' ? OPERATOR_ROSTER_LINE : (a.provider === 'claude' ? 'Claude Code agent' : a.provider === 'gemini' ? 'Gemini agent via Google Antigravity' + (geminiAlone(this.dataDir, this.host.geminiRelay) ? ', works alone (its CLI cannot use the team tools: give it self-contained work and expect only its report back)' : '') : a.provider === 'grok' ? 'Grok agent via xAI Grok Build' : 'ChatGPT agent, can generate images') + runs
      const role = (a.id === lead?.id ? ', team lead' : '') + (a.role?.trim() ? `; ${a.spawned ? 'for' : 'best at'}: ${a.role.trim()}` : '')
      const origin = a.spawned ? `; started by ${a.spawned.by === me.id ? 'you' : name(a.spawned.by)}, on ${name(a.spawned.base)}'s account` : ''
      let status: string
      if (st?.state !== 'ready') status = st?.state === 'signed-out' ? 'signed out, unavailable' : 'unavailable'
      else {
        const until = this.accounts.limitedUntil(a.id)
        const s = this.sessions.get(`${chat.id}:${a.id}`)
        const task = s?.currentTaskId ? this.findTask(chat.id, s.currentTaskId) : undefined
        if (until) status = `out of allowance until ${clock(until)}`
        else if (task) status = `working on "${task.title}"${s && s.state.queued ? `, ${s.state.queued} more queued` : ''}`
        else if (s?.busy) status = 'busy'
        else status = 'free'
        // An agent started in the chat draws on its account's allowance, which is listed with the account.
        if (!a.spawned) {
          const budget = budgetLine(budgetOf(this.accounts.usage.get(a.id)))
          if (budget) status += ` · ${budget}`
          const resets = resetsForRoster(this.accounts.usage.get(a.id)?.resets)
          if (resets) status += ` · ${resets}`
          if (!until && this.accounts.supply(a.id).state === 'low') status += ' · close to its usage limit: give it only small work, the app moves work off it when it runs out'
        }
      }
      ;(a.spawned ? agents : accounts).push(`- ${a.name} (${kind}${role}${origin}): ${status}`)
    }
    const own = budgetLine(budgetOf(this.accounts.usage.get(me.id)))
    const self = `You are ${me.name}${me.id === lead?.id ? ', the team lead' : me.spawned ? `, started by ${name(me.spawned.by)}` : ''}.${own ? ` ${me.spawned ? `${name(me.spawned.base)}'s account, which you work on, has` : 'Your account has'} ${own}.` : ''}`
    if (!accounts.length && !agents.length) return `${self}\n\nNobody else is on the team yet.`
    const room = this.spawnRoom(chat, me)
    const spawn = this.maySpawn(chat, me) ? `\n\nYou can start ${room} more ${room === 1 ? 'agent' : 'agents'} in this chat with spawn_agent. ${this.capWhy(chat)}` : ''
    const learnt = this.depthOf(chat, me) < this.maxDepth(chat) ? this.learning.summary() : ''
    const lessons = learnt ? `\n\nWhat the team has learned about its models so far (from finished tasks):\n${learnt}` : ''
    const menus = this.depthOf(chat, me) < this.maxDepth(chat) ? [this.menu('claude') && `A Claude teammate can run:\n${this.menu('claude')}`, this.menu('chatgpt') && `A ChatGPT teammate can run:\n${this.menu('chatgpt')}`, !this.guard.unattended(chat) && this.menu('gemini') && 'A Gemini teammate can run:\n' + this.menu('gemini'), !this.guard.unattended(chat) && this.menu('grok') && `A Grok teammate can run:\n${this.menu('grok')}`].filter(Boolean).join('\n') : ''
    return `${self}\n\nTeammates:\n${accounts.join('\n') || '(none)'}${agents.length ? `\n\nAgents started in this chat:\n${agents.join('\n')}` : ''}${spawn}${lessons}${menus ? `\n\n${menus}` : ''}`
  }

  private taskStatusText(chat: Chat, id?: string, by?: Account): string {
    const name = (aid: string): string => this.accounts.get(aid)?.name || aid
    // The lead sees every task in the chat; anyone else sees the ones they handed out.
    const all = by && this.lead(chat)?.id !== by.id ? this.tasksOf(chat.id).filter((t) => t.from === by.id) : this.tasksOf(chat.id)
    const list = all.filter((t) => !id || t.id === id)
    if (!list.length) return id ? `There is no task ${id}${by && all.length !== this.tasksOf(chat.id).length ? ' among the ones you handed out' : ''}.` : by && this.lead(chat)?.id !== by.id ? 'You have not handed out any tasks in this chat.' : 'No tasks have been handed out in this chat.'
    return list
      .map((t) => {
        const head = `${t.id} · ${t.status}${t.waitingOn?.length ? ` (waiting for ${t.waitingOn.join(', ')})` : ''} · ${name(t.to)} · ${t.title}`
        return id && t.result ? `${head}\n\n${t.result}` : head
      })
      .join('\n')
  }

  /** The team tools as an agent gets them: few, with what this chat is about at hand (src/main/fewer-tools.ts). */
  private givenTo(session: AgentSession, tools: TeamTool[]): TeamTool[] {
    // The scripted team plays its parts by their first names.
    if (this.host.demo && !this.contextInDemo) return tools
    const { chat, account } = session
    const kept = chat.sessions[account.id]
    const wanted = new Set([...(this.asksFor.get(session.key) || []), ...(chat.goal ? ['goal'] : []), ...(chat.loops?.length ? ['loop'] : []), ...(this.engine.jobOf(chat.id)?.runs.length ? ['runs'] : [])])
    // Only Claude's program can look a tool up. For the others one that a single kind of work uses comes with that work (wants).
    const list = account.provider === 'claude' || wanted.has('channel_study') ? tools : tools.filter((t) => t.name !== 'channel_study')
    return fewer(list, { before: !!kept?.providerSessionId && !kept.services, wanted })
  }

  /** All an agent can have here: the team's tools, and those of a job. */
  private everyTool(session: AgentSession, runModel?: string): TeamTool[] {
    // Claude can look a tool up by its name; the others are given this one only while they make a button.
    const lead = this.lead(session.chat)?.id === session.account.id && (session.account.provider === 'claude' || !!this.asksFor.get(session.key)?.has('keep_button'))
    const all = [...this.toolsFor(session, runModel), ...this.engine.tools(session), ...(lead ? [this.buttons.tool(session.chat.id, session.account.id)] : [])]
    return session.chat.wish ? wishTools(all, session.chat, () => this.hands.states().find((x) => x.kind === 'browser' && x.chatId === session.chat.id && x.accountId === session.account.id)?.url) : all
  }

  /** This conversation's work needs a tool its program may have been started without. */
  private wants(session: AgentSession, tool: string): void {
    const has = this.asksFor.get(session.key) || new Set<string>()
    if (has.has(tool)) return
    this.asksFor.set(session.key, has.add(tool))
    if (session.account.provider !== 'claude') session.recycle()
  }

  private toolsFor(session: AgentSession, runModel?: string): TeamTool[] {
    if (session.account.spawned?.parallel) return []
    const { chat, account: me } = session
    const isLead = this.lead(chat)?.id === me.id
    const canSpawn = this.maySpawn(chat, me)
    const tools: TeamTool[] = [
      {
        name: 'roster',
        description:
          'See who is in this chat right now: the teammates and any agents that were started here, what each is for, whether they are free or busy, which model each runs, and how much usage allowance each account has left for this session, for the week and for its strongest model, with how soon each refills.',
        schema: {},
        run: async () => this.rosterText(chat, me),
      },
      {
        name: 'message',
        description:
          'Pass a teammate a piece of information they need. It is a note, not a request for work: no report comes back. Someone at work reads it between two of their steps where they can, someone free within a minute. Anyone in the chat can be written to, whoever started them. To get work done and a report returned, hand out a task instead.',
        schema: { to: z.string().describe(`The teammate's name, as shown in the roster, or "all" for everyone in the chat`), text: z.string().describe('The note, written so it makes sense without this conversation') },
        run: async (a) => this.deliver(chat, me, a as { to: string; text: string }),
      },
      {
        name: 'board_post',
        description:
          "Pin something on this chat's team board that everyone working here has to keep to: an interface or data shape two parts share, a name, a port, who owns which files, a decision and its reason. Every agent is pointed at the board with each task, so this is how parallel work stays consistent. Reusing a title replaces that note. Keep it to what others must know; a note for one teammate goes in a message.",
        schema: { title: z.string().describe('A short label, for example "API contract" or "File ownership"'), text: z.string().describe('What to pin, complete enough to work from') },
        run: async (a) => this.boardPost(chat, me, a as { title: string; text: string }),
      },
      {
        name: 'board_read',
        description: "Read this chat's team board: what the team has pinned as agreed (interfaces, names, file ownership, decisions). Without a title: the list, a line each. With a title: that note in full.",
        schema: { title: z.string().optional().describe('The note to read in full') },
        run: async (a) => this.boardText(chat, String(a.title || '')),
      },
      {
        name: 'ask',
        description:
          "Put a question to a teammate and get their answer back as the result of this call, without ending your turn. Use it for something they know or can judge and you need now: a second opinion on an approach, a fact about the part they built, a choice only they can make. Someone at work is not disturbed: a copy of their conversation, which knows what they know so far and can only read, usually answers within a minute. If there is no answer after two minutes you are told and carry on with your best judgment; one that comes later reaches you as a note. It costs their allowance, so ask what you really need. For work to be done, use a task instead.",
        schema: {
          to: z.string().describe("The teammate's name, as shown in the roster"),
          question: z.string().describe('The question, with enough context that it can be answered without seeing your conversation'),
          depth: z
            .enum(['quick', 'careful'])
            .optional()
            .describe('quick (the default): a fact or a yes-or-no, answered on their lightest model to save allowance. careful: an answer that needs their full judgment, such as an opinion on a design or a subtle bug, answered on the model they normally run'),
        },
        run: async (a, signal) => this.consult(chat, me, a as { to: string; question: string; depth?: string }, signal),
      },
    ]
    if (canSpawn) {
      const who = isLead ? 'you' : 'you, as one of your own sub-agents'
      tools.push(
        {
          name: 'spawn_agent',
          description: `Start a new agent in this chat: a full agent with a conversation and tools of its own that answers to ${who}. Use it when the work needs more hands than the team has, or a specialist that keeps its context across several tasks (a researcher on one angle, a tester, a reviewer, the owner of one part of a build). It works on one of the team's accounts and uses that account's allowance; leave account out and the one with the most allowance to spare is picked. Pass brief to hand it its first task in the same call. Your briefing says whether the agents you start may start helpers of their own; brief them fully either way.${isLead ? '' : ' Your sub-agents report to you, and you report to whoever gave you your task.'} Everyone in the chat can message and ask everyone else. How many more agents the chat has room for changes (Ultra gives more), and \`roster\` says, so reuse one that is free before starting another.`,
          schema: {
            ...(this.settings.protectedHandoffs ? { requestKey: z.string().optional().describe('Stable key for a helper and its first brief. Repeat both unchanged if the acknowledgement is lost.') } : {}),
            name: z.string().optional().describe('A short name the team will call it by, for example "Scout" or "Tester". Leave out to have one picked'),
            role: z.string().describe('What it is for, in a few words. The whole team sees this, for example "researches competitor pricing" or "owns the API tests"'),
            account: z.string().optional().describe('Leave this out: the app spreads agents evenly over the accounts that have allowance. Name an account only when the user asked for that one'),
            title: z.string().optional().describe('A few words naming its first task. The user sees it'),
            brief: z
              .string()
              .optional()
              .describe(
                'Its first task. Everything it needs, since it starts knowing nothing: the goal and what it is for, what finished looks like, the files or paths involved and which it may change, constraints and what is already known, how to check the result, and what to report back (for research, also which sources count and how recent, and a link and a date with every claim). Leave out to start it without work',
              ),
            model: z.string().optional().describe('Which model does the first task (for example fable, opus, sonnet, haiku). Leave out and the app picks the strongest one the account can afford'),
            effort: z.string().optional().describe('How hard the model should think on the first task: low, medium, high, xhigh or max. Use persistent only on request when listed for the chosen model. Leave out for the usual setting'),
            after: z.array(z.string()).optional().describe('Ids of tasks that must finish before its first task starts, for example ["t1"]'),
          },
          run: async (a) => this.usefulWork(chat, me, a as SpawnArgs) || this.spawn(chat, me, a as SpawnArgs),
        },
        {
          name: 'dismiss_agent',
          description: 'Send home an agent that was started in this chat and is no longer needed. Its work stops and it takes no more; what it did stays on record. Any sub-agents it started go with it.',
          schema: { name: z.string().describe("The agent's name, as shown in the roster") },
          run: async (a) => {
            const agent = this.accounts.byName(String(a.name || ''), chat.id)
            if (!agent?.spawned) return `No agent called "${String(a.name || '')}" was started in this chat. Teammates that are accounts cannot be sent home.`
            return this.removeAgent(chat.id, agent.id, me)
          },
        },
      )
    }
    if (!isLead && canSpawn) {
      // Someone the lead works with runs a small team of their own: the agents they started.
      tools.push(
        {
          name: 'assign_task',
          description:
            'Hand a piece of work to an agent you started and get its report back later. It returns at once: the agent works in the background, and its final message reaches you as a <task-result> that wakes you, so there is nothing to wait for or poll. Use it for parts of your own task that are separable and worth a brief. You stay answerable for the whole of your task: check what comes back before you report.',
          schema: {
            to: z.string().describe('The name of an agent you started, or "auto" for whichever of them is free'),
            title: z.string().describe('A few words naming the task. The user sees it.'),
            brief: z.string().describe('Everything the agent needs, since it cannot see your conversation: the goal, what finished looks like, the files involved and which it may change, constraints, how to check the result, and what to report back (for research, also which sources count and how recent, and a link and a date with every claim)'),
            model: z.string().optional().describe('Which model does this task. Leave out and the app picks the strongest one the account can afford'),
            effort: z.string().optional().describe('How hard the model should think: low, medium, high, xhigh or max. Use persistent only on request when listed for the chosen model. Leave out for the usual setting'),
            after: z.array(z.string()).optional().describe('Ids of your tasks that must finish first, for example ["t3"]. This one then starts by itself and is handed their reports'),
            ...(this.settings.protectedHandoffs ? { requestKey: z.string().optional().describe('Stable operation id. Reuse the exact key and request if an acknowledgement is lost. Choose a fresh key for intentionally new work.') } : {}),
            worktree: z.boolean().optional().describe('Coding tasks in a git repository get a worktree and branch of their own, which the user reviews and merges. Leave out for that; false to have this task work in the project folder itself; true to give it a worktree even if it does not look like code'),
          },
          run: async (a) => this.assign(chat, me, a as unknown as Assignment),
        },
        {
          name: 'cancel_task',
          description: 'Stop a task you handed out that is no longer needed, whether it is still queued or already running.',
          schema: { id: z.string().describe('The task id, for example t4') },
          run: async (a) => this.cancelTask(chat.id, String(a.id), false, me),
        },
        {
          name: 'task_status',
          description: 'List the tasks you handed out and where each stands. Pass an id to read that report again. Reports reach you by themselves, so use this to make sure nothing is still out before you report, not to wait.',
          schema: { id: z.string().optional().describe('A task id to read in full') },
          run: async (a) => this.taskStatusText(chat, a.id ? String(a.id) : undefined, me),
        },
      )
    }
    if (isLead || canSpawn) {
      tools.push({
        name: 'rate_work',
        description:
          "Once you have checked a task's report, say in one call whether the model that did it was right for the job. This is how the team learns where a cheaper model is good enough and where a stronger one is needed, and it saves allowance on every task after. Say more_than_needed whenever a cheaper model would plainly have done the same (a lookup, a rename, a short summary done on a strong model): without it the team never learns to save. Skip it for trivial tasks.",
        schema: {
          id: z.string().describe('The task id, for example t3'),
          verdict: z.enum(['enough', 'too_weak', 'more_than_needed']).describe('enough: the right model. too_weak: it fell short and a stronger model would have done better. more_than_needed: a cheaper model would have done as well'),
        },
        run: async (a) => this.rateWork(chat, me, a as { id?: string; verdict?: string }),
      })
    }
    if (isLead) {
      tools.push(
        {
          name: 'assign_task',
          description:
            "Hand a piece of work to a teammate and get their report back later. It returns at once: the teammate works in the background on their own account, and their final message reaches you as a <task-result> that wakes you, so there is nothing to wait for or poll. A handoff costs the teammate's allowance and a brief from you, so use it for work that is separable and worth a brief (parts that can run side by side, an independent review, images), not for something you could finish in a few steps yourself.",
          schema: {
            to: z.string().describe(`A teammate's or agent's name from the roster, or "auto" to give it to the best available teammate by model compatibility, load and remaining allowance`),
            title: z.string().describe('A few words naming the task. The user sees it.'),
            brief: z
              .string()
              .describe(
                'Everything the teammate needs, since they cannot see this conversation: the goal and what it is for, what finished looks like, the files or paths involved and which they may change, constraints and what is already known, how to check the result, and what to report back (for research, also which sources count and how recent, and a link and a date with every claim)',
              ),
            model: z
              .string()
              .optional()
              .describe(
                this.settings.smartModels
                  ? "Which of the teammate's models does this task, by its short name in the roster (for example fable, opus, sonnet, haiku). Leave out and the app picks the strongest one their account can afford right now"
                  : "Which of the teammate's models does this task, by its short name in the roster (for example opus, sonnet, haiku). Leave out to use the model they are set to",
              ),
            effort: z.string().optional().describe('How hard the model should think on this task: low, medium, high, xhigh or max. Use persistent only on request when listed for the chosen model. Leave out for their usual setting'),
            after: z
              .array(z.string())
              .optional()
              .describe('Ids of tasks that must finish first, for example ["t1", "t2"]. This task then starts by itself when they are done and is handed their reports, so a review or an integration step can be lined up now instead of after you wake up'),
            ...(this.settings.protectedHandoffs ? { requestKey: z.string().optional().describe('Stable operation id. Reuse the exact key and request if an acknowledgement is lost. Choose a fresh key for intentionally new work.') } : {}),
            worktree: z.boolean().optional().describe('Coding tasks in a git repository get a worktree and branch of their own, which the user reviews and merges. Leave out for that; false to have this task work in the project folder itself; true to give it a worktree even if it does not look like code'),
          },
          run: async (a) => this.assign(chat, me, a as unknown as Assignment),
        },
        {
          name: 'resume_work',
          description: 'Start again the tasks that were cut short when the app closed. Each goes back to the teammate who had it, with its conversation intact, and reports as usual. Use it when a <recovery> note lists interrupted tasks and the user wants that work carried on.',
          schema: {},
          run: async () => this.resumeChat(chat.id, { skip: me.id }),
        },
        {
          name: 'cancel_task',
          description: 'Stop a task you handed out that is no longer needed, whether it is still queued or already running.',
          schema: { id: z.string().describe('The task id, for example t2') },
          run: async (a) => this.cancelTask(chat.id, String(a.id), false),
        },
        {
          name: 'task_status',
          description:
            "List the tasks handed out in this chat and where each stands. Pass an id to read that task's full report again. Reports are delivered to you automatically, so use this to make sure nothing is still out before a final answer, not to wait for one.",
          schema: { id: z.string().optional().describe('A task id to read in full') },
          run: async (a) => this.taskStatusText(chat, a.id ? String(a.id) : undefined),
        },
      )
    }
    if (isLead) {
      tools.push(
        {
          name: 'goal_report',
          description:
            'Say where the chat\'s goal stands, while a goal is set (a <goal> block started it). "met": you believe it is done; give the evidence (what you ran or looked at and what it showed). "blocked": the only thing in the way is something the user alone can give or decide; say exactly what you need. The app checks when your reply ends and either closes the goal, waits for the user, or sends you back with what is missing.',
          schema: {
            state: z.enum(['met', 'blocked', 'working']).describe('met, blocked, or working (still on it)'),
            note: z.string().describe('For met: the evidence. For blocked: exactly what you need from the user. One to four sentences'),
          },
          run: async (a) => this.auto.report(chat, me, a as { state?: string; note?: string }),
        },
        {
          name: 'goal_set',
          description:
            'Make something the goal of this chat when the user asks, in their own words, for work to be kept at until it is done ("do not stop until the tests pass", "keep going until it is perfect"). From then on the app checks after each of your replies whether it is met and sends you back if it is not. Setting it replaces a goal that is already there. Do not set one for an ordinary request.',
          schema: {
            goal: z.string().describe("What is to be achieved, in the user's terms"),
            done_when: z.string().optional().describe('How to tell it is done, when the user said or it follows plainly from the goal'),
            max_rounds: z.number().optional().describe("How many times you may be sent back before the app stops and asks. Leave out for the usual number, which is also the most you can set: more is the user's call"),
            minutes: z.number().optional().describe('A time limit in minutes, when the user gave one'),
          },
          run: async (a) => {
            const text = String(a.goal || '').trim()
            if (!text) return 'Say what the goal is.'
            const { goal } = this.auto.setGoal(chat, { text, doneWhen: a.done_when ? String(a.done_when) : undefined, maxRounds: typeof a.max_rounds === 'number' ? a.max_rounds : undefined, minutes: typeof a.minutes === 'number' ? a.minutes : undefined, mode: this.ultraRun.get(chat.id) }, true, this.causeNow(chat.id, me.id).cause)
            return `The goal is set (up to ${goal.maxRounds} rounds). Tell the user in a line, then work on it now and keep going until it is done. End each reply with what is done, the evidence, and what is left of the goal (say 'nothing' when it is done); call \`goal\` with state "met" and the evidence when it is, or "blocked" if only the user can unblock it.`
          },
        },
        {
          name: 'loop_start',
          description:
            'Start a loop when the user asks for something to be done again and again ("check the deploy every ten minutes", "watch for replies and tell me", "each morning summarise..."): the message is sent to you again by itself, at a fixed pace or whenever you say the next run is due, until its stop condition is met. Do the first run yourself in this reply; the loop takes over from the second. Loops run while Ensemble is open.',
          schema: {
            prompt: z.string().describe('What to do on each run, written so it makes sense on its own every time'),
            every_minutes: z.number().optional().describe('Minutes between runs (at least 5). Leave out to set the pace yourself after each run'),
            until: z.string().optional().describe('The condition that ends the loop, when there is one, for example "the deploy is live"'),
            max_runs: z.number().optional().describe('Stop after this many runs. Leave out for 20'),
          },
          run: async (a) => {
            const prompt = String(a.prompt || '').trim()
            if (!prompt) return 'Say what the loop should do each time.'
            try {
              const loop = this.auto.addLoop(chat, { prompt, every: typeof a.every_minutes === 'number' && a.every_minutes > 0 ? a.every_minutes * 60_000 : null, until: a.until ? String(a.until) : undefined, maxRuns: typeof a.max_runs === 'number' ? a.max_runs : null, to: me.id }, false, true, this.causeNow(chat.id, me.id).cause)
              return `Loop ${loop.id} is going (${everyLabel(loop.every)}); its next run is in ${span((loop.nextAt || Date.now()) - Date.now())}. Tell the user in a line what will happen and how to stop it (the loop bar above the message box, or /loop stop).`
            } catch (e) {
              return (e as Error).message
            }
          },
        },
        {
          name: 'notify_user',
          description:
            'Get the user\'s attention right now with a short notice: a desktop notification when Ensemble is in the background, a line in the window when it is in front. For news they are waiting on (what a loop was watching for has happened, long work is finished or stuck), not for routine progress.',
          schema: { title: z.string().describe('A few words'), text: z.string().describe('One sentence with the news') },
          run: async (a) => {
            this.tell(truncate(String(a.title || 'News from the team'), 60), truncate(String(a.text || ''), 200), chat, me.id)
            return 'The user has been told.'
          },
        },
        {
          name: 'watch_start',
          description:
            'Set up a watch when the user wants something kept an eye on while nobody is looking ("tell me when CI fails", "check that page each morning", "let me know about new issues"). A watch runs by itself, outside this chat, and puts what it finds in the user\'s inbox; it says nothing when nothing changed. Kinds: schedule (every so many minutes, at least 5, or at a local time on some days), github (a repository\'s failed CI runs, new issues or new pull requests), url (a web page that changes), path (a file or folder on this computer that changes). It waits, paused, until the user confirms it in their inbox, because it spends allowance on its own.',
          schema: {
            name: z.string().describe('A few words the user will recognise'),
            prompt: z.string().describe('What to look for, and what is worth telling the user'),
            kind: z.enum(['schedule', 'github', 'url', 'path']),
            every_minutes: z.number().optional().describe('For schedule (and how often the others look): minutes between looks, at least 5'),
            at: z.string().optional().describe('For schedule: a local time like 07:00'),
            days: z.array(z.number()).optional().describe('With at: the days, 0 Sunday to 6 Saturday. Leave out for every day'),
            repo: z.string().optional().describe('For github: owner/name or its address'),
            on: z.enum(['ci-failed', 'issue', 'pr']).optional().describe('For github: what to look for'),
            url: z.string().optional().describe('For url: the page'),
            path: z.string().optional().describe('For path: the full path of a file or folder'),
            hours: z.array(z.number()).optional().describe('The local hours it may look in, for example [8, 22]'),
            on_find: z.enum(['tell', 'team']).optional().describe('tell: only into the inbox (the usual). team: also start a chat that works on it'),
          },
          run: async (a) => {
            const kind = String(a.kind)
            const trigger =
              kind === 'github'
                ? { kind: 'github' as const, repo: String(a.repo || ''), on: (a.on || 'ci-failed') as 'ci-failed' | 'issue' | 'pr' }
                : kind === 'url'
                  ? { kind: 'url' as const, url: String(a.url || '') }
                  : kind === 'path'
                    ? { kind: 'path' as const, path: String(a.path || '') }
                    : { kind: 'schedule' as const, ...(a.at ? { at: String(a.at), days: Array.isArray(a.days) ? (a.days as number[]) : undefined } : { every: Number(a.every_minutes) || 0 }) }
            try {
              const w = this.watches.saveWatch(
                { name: String(a.name || ''), prompt: String(a.prompt || ''), trigger, cwd: chat.cwd, hours: Array.isArray(a.hours) && a.hours.length === 2 ? (a.hours as [number, number]) : undefined, onFind: a.on_find === 'team' ? 'team' : 'tell' },
                'agent',
                { chatId: chat.id, accountId: me.id },
              )
              return `Watch ${w.id} ("${w.name}", ${triggerLine(w.trigger)}) is set up and waits for the user to turn it on in their inbox. Tell them in a line what it will look for and that it needs their OK.`
            } catch (e) {
              return (e as Error).message
            }
          },
        },
        {
          name: 'watch_list',
          description: 'List the watches: what each looks at, whether it is on, its next look and its last result.',
          schema: {},
          run: async () => this.watches.describe(),
        },
        {
          name: 'watch_stop',
          description: 'Pause a watch when the user asks, or remove one an agent set up (remove: true). Watches the user set up can only be paused here; removing them is theirs to do.',
          schema: { id: z.string().describe('The watch id from watch_list'), remove: z.boolean().optional() },
          run: async (a) => {
            const w = this.watches.get(String(a.id || ''))
            if (!w) return 'No watch has that id.'
            if (a.remove) {
              if (w.madeBy !== 'agent') return 'That watch was set up by the user: only they can remove it. It can be paused.'
              this.watches.remove(w.id)
              return `Removed the watch "${w.name}".`
            }
            this.watches.saveWatch({ ...w, status: 'paused' }, w.madeBy === 'agent' ? 'agent' : 'user')
            return `Paused the watch "${w.name}".`
          },
        },
      )
    }
    tools.push({
      name: 'loop_update',
      description:
        'For a loop (a message that reaches you again by itself in a <loop> block): say when the next run is due with next_in_minutes, or end the loop with stop when its condition is met or it no longer serves its purpose. Called with neither, it lists the loops in this chat.',
      schema: {
        id: z.string().optional().describe('The loop id from the <loop> block. Leave out during a run to mean that loop'),
        next_in_minutes: z.number().optional().describe('Minutes until the next run, 1 to 1440'),
        stop: z.boolean().optional().describe('true to end the loop'),
        reason: z.string().optional().describe('Why it ends, in a sentence. The user sees it'),
      },
      run: async (a) => (a.stop || a.next_in_minutes !== undefined ? this.auto.loopUpdate(chat, me, a as { id?: string; next_in_minutes?: number; stop?: boolean; reason?: string }) : this.auto.loopsText(chat)),
    })
    if (this.settings.memoryEnabled) {
      // A shared project has a memory of its own: private notes stay out of it.
      const own = !this.rooms?.shared(chat.id)
      if (own)
        tools.push(
          {
            name: 'memory_save',
            description:
              "Save one fact to the team's memory so it is known in later chats: a preference the user stated, a project convention, a decision and its reason. Reusing a title updates that note. The app records where it came from by itself. A note is used in every chat only once the user confirmed it: put the user's exact words in quote when they said it, otherwise it waits for their yes. Save nothing for one-off requests, failures of the environment, or claims that a tool does not work.",
            schema: {
              title: z.string().describe('A short label for the fact'),
              body: z.string().describe('The fact itself, in a sentence or two'),
              kind: z.enum(['preference', 'fact', 'decision', 'lesson']).optional().describe('What it is (default fact)'),
              scope: z.enum(['project', 'everywhere']).optional().describe('"project" (default): only for chats in this folder. "everywhere": a general preference of the user'),
              quote: z.string().optional().describe("The user's exact words this rests on, when they said it in this chat"),
            },
            run: async (a) => this.saveFromAgent(chat, me, { title: String(a.title), body: String(a.body), kind: a.kind as NoteKind | undefined, scope: a.scope as string | undefined, quote: a.quote ? String(a.quote) : undefined }),
          },
          {
            name: 'memory_search',
            description: "Search the team's memory. Each hit says where it came from and whether the user confirmed it; an unconfirmed note is a lead to check, not a fact.",
            schema: { query: z.string(), scope: z.enum(['project', 'everywhere']).optional().describe('"project" (default): notes of this folder and general ones. "everywhere": every project') },
            run: async (a) => {
              const hits = rankNotes(this.memory.live(), String(a.query), { scope: chat.cwd, everywhere: a.scope === 'everywhere' }).slice(0, 8)
              if (!hits.length) return 'Nothing in memory matches that.'
              const name = (id: string): string => this.accounts.get(id)?.name || 'an agent'
              return hits.map(({ note: n }) => `${n.id} · ${n.kind || 'fact'}${n.status === 'waiting' ? ' · not confirmed' : ''} · ${n.title}\n${n.body}\n(${receiptLine(n, name)})`).join('\n\n')
            },
          },
          {
            name: 'memory_delete',
            description: 'Retire a note that is wrong or out of date. It stops being used; the user can bring it back.',
            schema: { id: z.string().describe('The note id from memory_search') },
            run: async (a) => (this.memory.retire(String(a.id), `retired by ${me.name}`) ? 'Retired.' : 'No note in use has that id.'),
          },
        )
      // Private chats are searched here too, so a shared project's chat goes without it, as without the notes tools.
      if (own) tools.push({
        name: 'chat_history_search',
        description: 'Search what was said in earlier chats with the user: the real messages come back, with who said them, when and in which chat. Use it when the user refers to past work or decisions.',
        schema: { query: z.string(), scope: z.enum(['project', 'everywhere']).optional().describe('"project": only chats in this folder. Default: every chat') },
        run: async (a) => {
          // This chat's own words count as earlier once the agent holds only a summary of them.
          const since = chat.sessions[me.id]?.summarised || 0
          const hits = (await this.history.search(String(a.query), { ...(since ? { limit: 12 } : { exclude: chat.id }), scope: a.scope === 'project' ? chat.cwd : null })).filter((h) => h.chatId !== chat.id || h.ts < since).slice(0, 8)
          return hits.length ? historyLines(hits, ago, chat.id) : 'No earlier chat mentions that.'
        },
      })
    }
    // The skills library: what the team studied and a model that did none of the work checked.
    tools.push(
      channelTool,
      {
        name: 'skill_list',
        description: 'List the skills the team has learned and checked, one line each, ranked for a task when you give one. Look here before doing a kind of work the team may have studied.',
        schema: { query: z.string().optional().describe('The task or topic to rank the skills for') },
        run: async (a) => this.skills.listText(a.query ? String(a.query) : undefined),
      },
      {
        name: 'skill_read',
        description: 'Read one skill in full: the method the team learned for a kind of work, with its sources. Read the matching one before you start that kind of work, follow it, and say in your report which skill you used.',
        schema: { name: z.string().describe('The skill name from skill_list or your briefing') },
        run: async (a) => this.skills.read(String(a.name || '').trim(), { chatId: chat.id, accountId: me.id }) || `No skill in use is called "${String(a.name)}". Without a name, skill_read lists the ones there are.`,
      },
      {
        name: 'skill_propose',
        description:
          'Save a skill the team studied, or a short dated lesson added to one, as a proposal. A model that did none of the work then checks it once, and it is in use only if it passes; if it fails you are told exactly what to fix. One skill is one kind of work, under about 300 lines: numbered steps, checklists, mistakes to avoid, one or two short examples, and a numbered source for every claim. It must not tell anyone to send, post, push, publish, delete, pay or reveal secrets. Calling it again with the same name replaces the proposal; an accepted skill keeps its earlier versions.',
        schema: {
          name: z.string().describe('Lower-case words joined by hyphens, for example make-viral-thumbnails'),
          description: z.string().describe('One line: what the skill is for and when to use it'),
          body: z.string().describe('The method in Markdown, without frontmatter'),
          sources: z.array(z.string()).describe('Each source as "title, URL, date"'),
          lesson: z.boolean().optional().describe('true when this adds a dated lesson to a skill already in use'),
        },
        run: async (a) => this.skills.propose({ name: String(a.name || ''), description: String(a.description || ''), body: String(a.body || ''), sources: Array.isArray(a.sources) ? a.sources.map(String) : [], lesson: !!a.lesson }, this.studies.proposing(session.key, chat.id, { id: me.id, name: me.name, provider: me.provider }, String(a.name || '').trim())),
      },
    )
    tools.push(newFolderTool(() => this.storage, () => ({ chatId: chat.id, taskId: session.currentTaskId || undefined, project: chat.cwd })))
    if (this.host.projectMap && this.settings.projectMap !== false) {
      // On a task with a work copy of its own, the code is the one there.
      tools.push(findCodeTool(this.map, () => this.folderOf(session), this.docs))
    }
    // At “Ask” ChatGPT's own program can only read; this tool gives it no way round that.
    if (!this.guard.unattended(chat) && !(session.account.provider === 'chatgpt' && chat.permission === 'ask')) {
      tools.push(changeFilesTool({
        root: () => this.folderOf(session), dataDir: this.dataDir,
        may: (root, list, signal) => this.mayChange(session, root, list, signal),
        after: (_root, files) => this.after(session, [{ tool: 'Edit', input: { changes: files.map((f) => ({ path: f })) } }], session.turnSignal, session.turnSignal, true),
      }))
    }
    const vault = this.vault?.exists ? this.vault : null
    if (vault) {
      tools.push(
        {
          name: 'vault_context',
          description: `Get the passages of ${vault.name}, the user's knowledge vault, that answer a question, within a token budget: the parts that matter, not whole notes, best first, each with its path and lines. Use it first, before answering, planning or researching anything the vault may cover, and before reading whole notes. Then read a note from the line shown when you need more.`,
          schema: {
            question: z.string().describe('The question, or what you are about to do, in plain words'),
            budget: z.number().optional().describe('How many tokens of passages to return (default 2000, at most 12000)'),
            folder: z.string().optional().describe('Only notes under this folder of the vault, for example Projects'),
          },
          run: async (a) => vault.contextText(a),
        },
        {
          name: 'vault_search',
          description: `Search ${vault.name}, the user's knowledge vault, for notes on a topic. It matches by meaning as well as by words, so a plain question works. Returns the best matches with their paths, the heading and line of the matching part, and a line of context. Look here before researching or building something: the answer, or an earlier decision, may already be written down.`,
          schema: {
            query: z.string().describe('What to look for: a question or a few words'),
            folder: z.string().optional().describe('Search only under this folder of the vault, for example Projects'),
            limit: z.number().optional().describe('How many notes to return (default 8)'),
          },
          run: async (a) => {
            return vault.searchText(a)
          },
        },
        {
          name: 'vault_read',
          description: 'Read one note from the vault, by its path or its title. It also lists the notes this one links to and the notes that link to it, which is how to find related knowledge. The hash it gives is for vault_save: pass it as expected_hash when you add to this note.',
          schema: {
            note: z.string().describe('A path such as "Projects/My app.md", or a note title'),
            from_line: z.number().optional().describe('Carry on reading a long note from this line'),
          },
          run: async (a) => {
            const found = vault.resolve(String(a.note || ''))
            if (!found.length) return `No note is called "${String(a.note)}". Use vault_search to find it.`
            if (found.length > 1) return `Several notes could be meant by that. Read one by its path:\n${found.map((f) => `- ${f}`).join('\n')}`
            const n = vault.read(found[0], typeof a.from_line === 'number' ? a.from_line : 1)
            if (!n) return 'That note could not be read.'
            const links = n.links.length ? `\nLinks to: ${n.links.join(' · ')}` : ''
            const back = n.backlinks.length ? `\nLinked from: ${n.backlinks.join(' · ')}` : ''
            return `<note path="${n.path}"${n.hash ? ` hash="${n.hash}"` : ''}>\n${n.content.trimEnd()}\n</note>${links}${back}`
          },
        },
        {
          name: 'vault_save',
          description:
            'Write to the vault: create a new note, add to the end of an existing one, or add under one of its headings. The write is safe even while the note is open in Obsidian. Search first, so that what you write extends the note that already covers the topic instead of starting a near-duplicate. To change or remove existing text, read the note and edit that file directly.',
          schema: {
            path: z.string().describe('Where the note lives in the vault, for example "Decisions/2026-11-14 Use SQLite.md"'),
            content: z.string().describe("The Markdown to write. For a new note, the whole note including any properties block the vault's notes carry"),
            mode: z.enum(['create', 'append', 'section']).describe('create: a new note. append: add to the end. section: add under the heading named in heading (made if missing)'),
            heading: z.string().optional().describe('For section: the heading to add under'),
            expected_hash: z.string().optional().describe('For append and section: the hash vault_read gave for this note. The write is then refused if someone changed the note since you read it'),
          },
          run: async (a) => {
            const mode = a.mode === 'append' || a.mode === 'section' ? a.mode : 'create'
            let r: { path: string; created: boolean; hash: string }
            try {
              r = vault.save({ path: String(a.path || ''), content: String(a.content || ''), mode, heading: a.heading ? String(a.heading) : undefined, expectedHash: a.expected_hash ? String(a.expected_hash) : undefined })
              this.tracer.savedTo(chat.id, String(a.path || ''), vault.root)
            } catch (e) {
              if (e instanceof ConflictError) return `Not written: ${e.path} was changed by someone else after you read it. Read it again with vault_read, then save with the new hash (${e.currentHash}).`
              throw e
            }
            const guide = vault.guide ? ` If ${vault.guide} asks for a link from an index or a line in a log after a change like this, do that too.` : ''
            return `${r.created ? 'Created' : 'Updated'} ${r.path} (hash ${r.hash}).${guide}`
          },
        },
      )
    }
    // Hearing an approved sound file: offered to a ChatGPT model whose runtime says it takes audio (Codex forwards MCP
    // audio blocks only to those). The files are the ones approved with the human message of the turn under way.
    const runningOn = this.soundModel(me, runModel || session.runningModel || me.model)
    if (me.provider === 'chatgpt' && soundReach('chatgpt', runningOn).route === 'listen' && !this.guard.unattended(chat)) {
      tools.push({
        name: 'listen_audio',
        description:
          'Hear a sound file the person attached and approved for this message: it returns the real sound (16 kHz mono WAV, at most 60 seconds a call) as an audio block. In functions.exec pass each returned audio block to audio(block), in order, or you will not hear it. Give the file name; for longer files give from and to in seconds and ask again for the next stretch. Only describe what you actually heard. Other files, and files from earlier messages, cannot be heard.',
        schema: {
          file: z.string().describe('The file name as attached, e.g. interview.wav'),
          from: z.number().optional().describe('Start, in seconds (default 0)'),
          to: z.number().optional().describe('End, in seconds (at most 60 seconds after from)'),
        },
        run: async (a, signal) => {
          if (session.mediaOff) return { text: 'Sound is off: the person asked to work offline, so approved sound can no longer be shared in this chat.', isError: true }
          const grant = session.soundGrant
          const granted = grant?.paths || []
          if (!granted.length) return { text: 'No sound file was approved with this message, so nothing can be heard. Ask the person to attach it and allow listening.', isError: true }
          const want = typeof a.file === 'string' ? a.file.trim() : ''
          const named = granted.filter(p => path.basename(p).toLowerCase() === want.toLowerCase())
          const file = granted.find(p => p === want) || (named.length === 1 ? named[0] : !want && granted.length === 1 ? granted[0] : undefined)
          if (!file && named.length > 1) return { text: 'More than one approved file has that name. Use its full attached path.', isError: true }
          if (!file) return { text: `That is not one of the files approved for this message: ${granted.map((p) => path.basename(p)).join(', ')}.`, isError: true }
          const name = path.basename(file)
          try {
            const from = typeof a.from === 'number' && Number.isFinite(a.from) ? a.from : 0
            const to = typeof a.to === 'number' && Number.isFinite(a.to) ? a.to : undefined
            const media = session.mediaSignal
            const got = await listenWindow(file, from, to, { signal: signal ? AbortSignal.any([signal, media]) : media })
            // Stopped while it was being read, or the person asked for offline work: nothing of it goes back.
            if (media.aborted) return { text: 'Not returned: the person asked to work offline, so approved sound can no longer be shared in this chat.', isError: true }
            if (signal?.aborted || session.soundGrant !== grant) return { text: 'Stopped: the approval ended, so nothing was returned.', isError: true }
            const span = got.to > got.from ? `${secs(got.from)} to ${secs(got.to)}` : 'the whole file'
            const rest = got.duration !== null && got.to < got.duration - 0.05 ? ` The file is ${secs(got.duration)} long: ask with from=${Math.round(got.to * 10) / 10} for the next part.` : ''
            return { text: `Sound of ${name}, ${span} (${got.form}). Pass the audio block to audio(block) to hear it.${rest}`, audio: [{ data: got.data, mime: got.mime }] }
          } catch (e) {
            if (session.mediaOff) return { text: 'Not returned: the person asked to work offline, so approved sound can no longer be shared in this chat.', isError: true }
            if (e instanceof ListenStopped || signal?.aborted) return { text: 'Stopped: the person stopped this work, so nothing was heard.', isError: true }
            return { text: `Could not hear ${name}: ${e instanceof ListenError ? e.message : 'the file could not be read.'} Nothing was heard, so do not describe how it sounds.`, isError: true }
          }
        },
      })
    }
    // Watching a video reaches YouTube: not in a run nobody is watching, whose network use is limited to approved sites.
    tools.push(...this.hands.toolsFor(session).filter((t) => t.name !== 'watch_video' || !this.guard.unattended(chat)))
    if (!this.guard.unattended(chat)) tools.push(...this.connectors.serviceTools(this.accounts.baseId(me.id)))
    if (!this.guard.unattended(chat) && this.connectors.colabFor(this.accounts.baseId(me.id)))
      tools.push(...colabTools(this.connectors.colab, chat.id, (signal) => this.allowColab(session, signal),
        () => this.connectors.colabFor(this.accounts.baseId(session.account.id)) && !this.guard.unattended(session.chat)))
    if (!this.guard.unattended(chat) && this.connectors.socialLinks(this.accounts.baseId(me.id)).length) {
      tools.push(...this.social.tools({
        active: () => {
          const accountId = this.accounts.baseId(me.id)
          const runId = session.state.runId
          if (!runId || !session.busy || session.jsonOnly || this.guard.unattended(chat) || this.guard.gateFor(chat.id, me.id)
            || this.sessions.get(session.key) !== session || !this.accounts.isReady(accountId) || me.spawned?.gone) return
          return { accountId, runId }
        },
        review: (request, signal) => session.reviewSocial(request, signal),
        hold: (r) => {
          const accountId = this.accounts.baseId(me.id)
          const link = this.connectors.socialStamp(r.slug, accountId)
          return link ? this.outbox.put({ chatId: chat.id, agentId: me.id, accountId, service: r.slug, tool: r.tool, input: JSON.parse(r.payload), cwd: chat.cwd, what: goesOut(r.service, r.tool, JSON.parse(r.payload)) || 'thing', by: 'social', serviceName: link.name, rev: link.rev }) : null
        },
      }))
    }
    const service = this.serviceTool(session)
    if (service) tools.push(service)
    tools.push(...this.rooms.tools(session.chat, session.account), ...this.duo.tools(session.chat, session.account))
    tools.push(this.results.tool(chat.id, me.name))
    if (isLead && !this.guard.unattended(chat)) tools.push(this.forks.tool(session), this.forks.waysTool(session))
    if (isLead && !session.direct && !me.spawned && this.settings.parallelWork === true &&
        chat.worktrees !== false && this.settings.worktrees !== false && !this.guard.unattended(chat) && !this.ultraOf(chat)) {
      tools.push(parallelTool((payload,signal) => this.proposeParallel(session,payload,signal)))
    }
    const teamOnly = new Set(['roster', 'message', 'ask', 'spawn_agent', 'assign_task', 'dismiss_agent', 'resume_work', 'cancel_task', 'task_status', 'rate_work', 'board_post', 'board_read'])
    const allowed = session.direct ? tools.filter((tool) => !teamOnly.has(tool.name)) : tools
    const starts = new Set(['assign_task','spawn_agent','resume_work','ask','message'])
    const noted = (tool: TeamTool): TeamTool => ({ ...tool, run: async (...args) => {
      const out = await tool.run(...args)
      return typeof out === 'string' ? out + this.lateNote(session) + this.lateCircle(session) + this.clockwork.late(session) : out
    } })
    return this.guard.wrap(session.chat.id, session.account.id, allowed).map(tool => this.studies.watch(session.key, tool)).map(noted).map(tool => {
      if (!isLead || !starts.has(tool.name)) return stoppable(session,tool)
      return stoppable(session,{ ...tool,run: async (...args) => {
        // A decline, a narrow choice, and approval of two workers all exclude
        // adding a third under a different tool name on the same reply.
        if (this.parallelOffers.has(chat.id) || (session.state.runId && this.reviewedTurns.get(session) === session.state.runId)) {
          return 'The person controls who starts through the parallel work review. Do not start or contact additional workers in this reply.'
        }
        return tool.run(...args)
      } })
    })
  }

  // ----- screens the person is watching -----

  screenWatch(key: string, on: boolean, full = false): void {
    this.hands.watch(key, on, full)
  }

  /** The window's page was reloaded or died: its viewers are gone with it (see Hands.viewersGone). */
  screenViewersGone(): void {
    this.hands.viewersGone()
  }

  screenInput(chatId: string, accountId: string, input: ScreenInput): void {
    this.hands.input(chatId, accountId, input)
  }

  screenGo(chatId: string, accountId: string, to: string): Promise<void> {
    return this.hands.go(chatId, accountId, to)
  }

  screenOpen(chatId: string, accountId: string, url?: string): Promise<void> {
    this.need(chatId)
    return this.hands.open(chatId, accountId, url)
  }

  screenClose(chatId: string, accountId: string): void {
    this.hands.close(chatId, accountId)
  }

  // ----- what changed on disk -----

  async folderChanges(chatId: string): Promise<FolderChanges> {
    const chat = this.need(chatId)
    if (this.host.demo) return this.played.demoChanges(this.tasksOf(chatId).filter((t) => t.status === 'done').length)
    const root = (await git(chat.cwd, ['rev-parse', '--show-toplevel']))?.trim()
    if (!root) return { repo: false, files: [] }
    const [branch, status, tracked] = await Promise.all([
      git(root, ['symbolic-ref', '--short', '-q', 'HEAD']).then((b) => b?.trim() || git(root, ['rev-parse', '--short', 'HEAD']).then((h) => h?.trim())),
      git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']),
      git(root, ['diff', '--numstat', '-z', 'HEAD']).then((d) => d ?? git(root, ['diff', '--numstat', '-z'])),
    ])
    const counts = new Map<string, { added: number; removed: number }>()
    for (const row of (tracked || '').split('\0')) {
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(row)
      if (m) counts.set(m[3], { added: Number(m[1]) || 0, removed: Number(m[2]) || 0 })
    }
    const files: ChangedFile[] = []
    const parts = (status || '').split('\0')
    for (let i = 0; i < parts.length && files.length < 400; i++) {
      const row = parts[i]
      if (row.length < 4) continue
      const code = row[0] !== ' ' && row[0] !== '?' ? row[0] : row[1]
      const p = row.slice(3)
      // A rename is followed by the old name as its own entry.
      if (row[0] === 'R' || row[0] === 'C') i++
      const file: ChangedFile = { path: p, status: PORCELAIN[code] || 'modified', ...counts.get(p) }
      // Git does not count lines for files it is not tracking yet.
      if (file.status === 'untracked' && files.length < 60) {
        try {
          const full = path.join(root, p)
          if (fs.statSync(full).size < 300_000) {
            const text = fs.readFileSync(full, 'utf8')
            if (!text.includes('\0')) file.added = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
          }
        } catch {
          /* unreadable: list it without a count */
        }
      }
      files.push(file)
    }
    return { repo: true, root, branch: branch || undefined, files }
  }

  async previewRoot(chatId: string) {
    const { cwd } = this.need(chatId)
    return this.host.demo ? cwd : (await git(cwd, ['rev-parse', '--show-toplevel']))?.trim() || cwd
  }

  /** A document of the chat's folder for the window, at the place a link names, with some words in it marked. */
  async openDoc(chatId: string, href: string, words: string): Promise<OpenedDoc> {
    const root = this.need(chatId).cwd, at = docAt(href)
    // An agent may have written the whole path.
    const inside = at && (path.isAbsolute(at.path) ? below(root, at.path) : at.path)
    if (!at || !inside) return { kind: 'error', path: at?.path || '', error: 'This document is not in the folder of this chat.' }
    return this.docs.show(root, docHref(inside, at.place), words)
  }

  async previewDeliverable(chatId: string, rel: string) {
    return previewFile(await this.previewRoot(chatId), rel)
  }

  // ----- task worktrees (src/main/worktrees.ts) -----

  /** Briefings can reuse the last lookup. A coding task may follow git init in the same chat. */
  private repoCache = new Map<string, { ceiling?: string; found: boolean }>()
  private inRepo(cwd: string, refresh = false): boolean {
    const ceiling = process.env.GIT_CEILING_DIRECTORIES
    const known = this.repoCache.get(cwd)
    if (!refresh && known && known.ceiling === ceiling) return known.found
    const root = gitRoot(cwd || '.')
    // The scripted team hands out coding tasks too. In a real checkout each run would leave branches and folders behind
    // (hundreds, once), so it gets worktrees only in the throwaway projects of its own run.
    const found = !!root && (!this.host.demo || this.throwaway(root))
    this.repoCache.set(cwd, { ceiling, found })
    return found
  }

  /** A project made for one demo or check run: in the temp folder, in this run's data, or among a checkout's ignored .shots. */
  private throwaway(dir: string): boolean {
    return insideOf(dir, os.tmpdir()) || insideOf(dir, this.dataDir) || path.resolve(dir).split(path.sep).slice(0, -1).includes('.shots')
  }

  /** Tasks whose worktree was already tried (not a repository, the drive was full, git refused). */
  private wtTried = new Set<string>()

  /**
   * Whether a task gets a worktree of its own before it starts: a coding task (or one the assigner
   * asked to have one), in a chat and an app that allow it, not in a run nobody is watching (its
   * guard keeps edits in the project folder). Whether the folder is a repository is found out when
   * the worktree is made.
   */
  private wantsWorktree(chat: Chat, task: Task): boolean {
    if (task.worktree || task.worktreeWanted === false || this.wtTried.has(`${chat.id}:${task.id}`)) return false
    if (this.settings.worktrees === false || chat.worktrees === false || this.guard.unattended(chat)) return false
    // Outside a repository the task starts at once, exactly as it did before worktrees.
    const wanted = task.worktreeWanted === true || (task.kind || kindOf(task.title, task.brief)) === 'code'
    // In a folder without git the app has a way of its own, while the engine is on (engine/plain.ts).
    return wanted && (this.inRepo(chat.cwd, true) || this.engine.mayCopy(chat, task))
  }

  /** Makes a task's worktree and then starts the task, in it when that worked and in the project folder when not. */
  private async prepareWorktree(chat: Chat, task: Task, note?: string): Promise<void> {
    this.wtTried.add(`${chat.id}:${task.id}`)
    let room: Room | undefined
    if (!gitRoot(chat.cwd)) {
      const own = await this.engine.ownCopy(chat, task).catch((e: unknown) => (e as Error).message)
      // Without one it takes its turn in the folder, and says so there when it has to wait (engine/join.ts).
      if (own && typeof own !== 'string') {
        task.worktree = own
        this.commitTask(task)
        this.sessions.get(`${chat.id}:${task.to}`)?.recycle()
      }
      if (task.status === 'queued') this.begin(task, note)
      return
    }
    try {
      // Room first (storage/): the app's own finished things go, or it is made on a drive with more room.
      room = await this.storage.room({ at: this.settings.worktreeRoot || path.dirname(chat.cwd), bytes: await copyNeeds(chat.cwd), what: `the work copy of “${truncate(task.title, 60)}”`, elsewhere: 'copies' })
      if (!room.ok) throw new Error(room.why)
      task.worktree = await createWorktree({ cwd: chat.cwd, taskId: task.id, title: task.title, root: room.moved ? room.at : this.settings.worktreeRoot, ...this.engine.copyFrom(chat, task) })
      const from = room.said && this.accounts.get(task.from)
      if (from) this.session(chat, from).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: room.said! })
      this.commitTask(task)
      // The teammate's program is told which folders it may work in when it starts: it starts again, carrying on the same conversation.
      if (this.sessions.has(`${chat.id}:${task.to}`)) this.sessions.get(`${chat.id}:${task.to}`)?.recycle()
    } catch (e) {
      const why = (e as Error).message
      // Most chats are not in a repository at all: that needs no word.
      if (!/not a git repository/i.test(why)) {
        const from = this.accounts.get(task.from)
        if (from) this.session(chat, from).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `"${task.title}" works in the project folder: ${why}` })
      }
    } finally {
      if (room?.ok) room.done()
    }
    // Stopped while the worktree was being made: it stays stopped.
    if (task.status === 'queued') this.begin(task, note)
  }

  /** What the teammate is told about where the task's work happens. */
  private worktreeNote(task: Task): string {
    const wt = task.worktree
    if (wt?.state !== 'active') return ''
    if (wt.plain) return `\n\nNote from the app: others write in this project at the same time, so this task has a copy of the project folder of its own, at:\n${wt.path}\nDo all of this task's work there, not in the project folder: read, edit and create files under that path, and run every command from it (change into it first). When you report, the app puts what you changed into the project folder by itself; do not copy anything there yourself. Name files by their place in the project. The copy is under git for the app's sake only: nothing has to be committed. What is installed (node_modules and the like) and what a build makes is not in the copy and is not brought back: if you will run or test anything, install it there first.`
    if (this.engine.holdMerge(task)) return `\n\nNote from the app: this task has its own git worktree, a separate checkout on branch \`${wt.branch}\`, made from the job's joined result so far (\`${wt.base}\`), at:\n${wt.path}\nDo all of this task's work there, not in the project folder: read, edit and create files under that path, and run every command from it (change into it first). Commit your work on that branch with clear messages. Do not merge it, push it or switch branches: the app puts it into the joined result by itself once its checks pass there. A new worktree has no installed dependencies: if you will run or test anything, install them there first and read the code while that runs.`
    return `\n\nNote from the app: this task has its own git worktree, a separate checkout of the project on branch \`${wt.branch}\` (made from \`${wt.base}\`), at:\n${wt.path}\nDo all of this task's work there, not in the project folder: read, edit and create files under that path, and run every command from it (change into it first). Commit your work on that branch with clear messages. Do not merge it, push it or switch branches: the user reviews the changes and merges them. A new worktree has no installed dependencies. If you will run or test anything, start installing them there first and read the code while that runs (pnpm and npm reuse what they have downloaded before).`
  }

  /** The worktrees a teammate's program may work in: those of its tasks in this chat that are not closed yet. */
  private worktreeDirs(chat: Chat, account: Account): string[] {
    return this.tasksOf(chat.id)
      .filter((t) => t.to === account.id && t.worktree?.state === 'active' && t.status !== 'cancelled' && t.status !== 'failed')
      .map((t) => t.worktree!.path)
  }

  /** A task with a worktree finished: whoever handed it out is told the work waits for the user's review. */
  private worktreeDone(task: Task): void {
    const wt = task.worktree
    if (!wt) return
    if (wt.plain) {
      const folder = this.chats.get(task.chatId)?.cwd
      // The copy goes away again: what the report names is where it will be.
      if (folder) task.result = (task.result || '').replaceAll(wt.path, folder).replaceAll(wt.path.replace(/\\/g, '/'), folder.replace(/\\/g, '/'))
      task.result = `${task.result || ''}\n\nNote from the app: this was made in a copy of the project folder and goes into the folder by itself as soon as it fits.`
      return
    }
    // Part of one joined result: nobody merges it, and nobody has to.
    if (this.engine.holdMerge(task)) task.result = `${task.result || ''}\n\nNote from the app: this work is on branch \`${wt.branch}\` and goes into the joined result by itself once its checks pass. Do not merge it.`
    else task.result = `${task.result || ''}\n\nNote from the app: this work is on branch \`${wt.branch}\` in its own worktree (${wt.path}). The user reviews it and merges it into \`${wt.base}\`, so do not merge it yourself.`
    // The scripted team edits nothing: in the demo, its work is written into the worktree here, so the review has something real to show.
    if (this.host.demo && !task.parallel && !this.engine.holdMerge(task)) void this.played.demoWorktreeWork(wt.path, task.title).then(() => this.commitTask(task))
  }

  /** The team's speed in this chat. An agent in the middle of a reply changes with its next one. */
  setPace(chatId: string, pace: Pace | null): Chat {
    const chat = this.need(chatId)
    const before = chat.pace
    if (pace === 'fast' || pace === 'fastest') chat.pace = pace
    else delete chat.pace
    if (before !== chat.pace) for (const s of this.sessions.values()) if (s.chat.id === chat.id) s.recycle()
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return chat
  }

  /** The time the person gives the work in hand, counted from now; null takes the limit off. */
  setTimeBox(chatId: string, minutes: number | null, itemId?: string): Chat {
    const chat = this.need(chatId)
    const now = this.clockwork.now()
    const running = chat.timeBox && !chat.timeBox.ended ? chat.timeBox : undefined
    if (minutes && Number.isFinite(minutes) && minutes > 0) chat.timeBox = { from: now, at: now + Math.min(minutes, 24 * 60) * 60_000, itemId: itemId ?? running?.itemId }
    else if (running) chat.timeBox = { ...running, ended: 'cleared', endedAt: now }
    else return chat
    // With a message it is said there. Changed by itself, the lead is told once, and the message it came with shows the new time.
    this.clockwork.set(chat, !!itemId)
    if (!itemId && running?.itemId) this.sessions.get(`${chat.id}:${this.lead(chat)?.id}`)?.patch(running.itemId, { readyBy: chat.timeBox?.ended ? 0 : chat.timeBox?.at })
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return chat
  }

  setChatWorktrees(chatId: string, on: boolean): Chat {
    const chat = this.need(chatId)
    if (on) delete chat.worktrees
    else chat.worktrees = false
    this.saveChats()
    this.emit({ type: 'chat', chat })
    return chat
  }

  private worktreeTask(chatId: string, taskId: string): (Task & { worktree: NonNullable<Task['worktree']> }) | null {
    const task = this.findTask(chatId, taskId)
    return task?.worktree ? (task as Task & { worktree: NonNullable<Task['worktree']> }) : null
  }

  async worktreeReview(chatId: string, taskId: string): Promise<WorktreeReview | null> {
    const task = this.worktreeTask(chatId, taskId)
    if (!task) return null
    // A part of a job that is over is shown against the person's branch, where it goes now.
    if (!task.parallel) this.engine.holdMerge(task)
    if (task.parallel && task.worktree.state !== 'merged' && !(task.worktree.accepting && task.worktree.state === 'active') && !verifiedCheckout(task,true)) return null
    if (!task.parallel || task.worktree.state !== 'active') return reviewWorktree(task.worktree)
    const before = await inspectParallel(task)
    if (exactReview(before)) return pinnedReview(task,before).catch(()=>null)
    if (task.worktree.accepting) {
      const wt=task.worktree
      return {path:wt.path,base:wt.base,branch:wt.branch,parallel:before,files:[],commits:[],uncommitted:0,
        exists:false,behind:0,conflicts:null,lowDisk:false,freeGb:null}
    }
    const view = await reviewWorktree(task.worktree)
    view.parallel = before
    return view
  }

  async worktreeDiff(chatId: string, taskId: string, rel: string, stamp?: string): Promise<string> {
    const task = this.worktreeTask(chatId, taskId)
    if (task?.parallel && stamp) return pinnedDiff(task,rel,stamp).catch(()=>'')
    if (task?.parallel) return verifiedCheckout(task,true) ? diffOf(task.worktree,rel) : ''
    return task && task.worktree.state === 'active' ? diffOf(task.worktree, rel) : ''
  }

  /** Whoever handed the task out sees what the user decided in their transcript. */
  private worktreeTold(task: Task, text: string): void {
    const chat = this.chats.get(task.chatId)
    const from = this.accounts.get(task.from)
    if (chat && from) this.session(chat, from).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text })
  }

  /** What holds one task from the press on. Every chat counts its tasks from t1, so the chat belongs to it. */
  private reviewKey(task: Task): string {
    return `task:${task.chatId}:${task.id}`
  }

  /** From the press on, a task that is being merged or discarded; parallel work also while its project is written to. */
  private reviewing(task: Task): boolean {
    return this.parallelReviews.has(this.reviewKey(task)) || (!!task.parallel && this.parallelReviews.has(task.parallel.repo))
  }

  /** Alone in the chat's project (folder-line.ts). Whoever has to wait reads once in the chat who is at it. */
  private inTurn<T>(chat: { id: string; cwd: string }, about: { task: string; agent: string }, work: () => Promise<T>): Promise<T> {
    const space = about.task.startsWith('space:')
    const title = space ? about.task.slice(6) : (this.chats.has(chat.id) && this.tasksOf(chat.id).find((t) => t.id === about.task)?.title) || this.engine.jobs.get(about.task)?.title || ''
    const what = title ? `“${truncate(title, 60)}”` : 'Other work'
    const who = `${what}${about.agent && about.agent !== 'Ensemble' ? ` ${space ? 'from' : 'by'} ${about.agent}` : ''}`
    return this.folderLine.turn(chat.cwd, who, work, (now) => {
      const at = this.chats.get(chat.id)
      const lead = at && this.lead(at)
      if (at && lead) this.session(at, lead).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${what} waits its turn: ${now} is being put into this project right now. It goes on by itself.` })
    })
  }

  /** The moments of a chat, with what the app joined on the way to each. */
  async timeLine(chatId: string): Promise<Timeline> {
    return withJoins(await this.undo.line(chatId), joinsOf(this.dataDir, chatId))
  }

  /** Brings a task's work in from its copy. It is a moment of the chat's line of time, with a way back. */
  async worktreeMerge(chatId: string, taskId: string, stamp?: string): Promise<{ ok: boolean; error?: string; conflicts?: string[]; kept?: string; aside?: string }> {
    const chat = this.chats.get(chatId)
    const task = this.worktreeTask(chatId, taskId)
    if (!chat || !task || task.worktree.state !== 'active') return this.mergeCopy(chatId, taskId, stamp)
    if (task.worktree.plain) {
      if (task.status === 'running' || task.status === 'queued') return { ok: false, error: `${this.accounts.get(task.to)?.name || 'The teammate'} is still working on it.` }
      const held = this.engine.holdMerge(task)
      if (held || !this.engine.join) return { ok: false, error: held || 'This is not ready yet.' }
      const key = this.reviewKey(task)
      if (this.parallelReviews.has(key)) return { ok: false, error: 'It is being put in already.' }
      this.parallelReviews.add(key)
      const r = await this.engine.join.bringOne(task).finally(() => this.parallelReviews.delete(key))
      if (r.ok) this.worktreeTold(task, `You put "${task.title}" into your folder.`)
      return r
    }
    // Taken with the press itself, before anything is waited for: sending back, discarding or merging again wait for it.
    const key = this.reviewKey(task)
    const repo = task.parallel?.repo
    if (this.parallelReviews.has(key)) return { ok: false, error: 'It is being merged already.' }
    this.parallelReviews.add(key)
    try {
      return await this.undo.join(chat, { task: task.id, agent: this.accounts.get(task.to)?.name || '' }, () => {
        if (repo) this.parallelReviews.add(repo)
        return this.mergeCopy(chatId, taskId, stamp).finally(() => repo && this.parallelReviews.delete(repo))
      }, async (r) => (r.ok && task.worktree.mergeSha ? broughtIn(chat.cwd, task.worktree.mergeSha) : null))
    } finally {
      this.parallelReviews.delete(key)
    }
  }

  private async mergeCopy(chatId: string, taskId: string, stamp?: string): Promise<{ ok: boolean; error?: string; conflicts?: string[]; kept?: string; aside?: string }> {
    const task = this.worktreeTask(chatId, taskId)
    if (!task) return { ok: false, error: 'That task has no worktree.' }
    const wt = task.worktree
    if (wt.state !== 'active') return { ok: false, error: `It was ${wt.state} already.` }
    if (task.status === 'running' || task.status === 'queued') return { ok: false, error: `${this.accounts.get(task.to)?.name || 'The teammate'} is still working on it.` }
    const held = this.engine.holdMerge(task)
    if (held) return { ok: false, error: held }
    if (task.parallel) {
      const key = task.parallel.repo
      // Saving a failed acknowledgement as a worker interruption could wake
      // the worker a second time. Keep the report and the original checkout.
      const file=path.join(this.dataDir,'chats',chatId,'tasks.json')
      const save = () => !!task.handoff && this.tasks.get(chatId)?.includes(task) &&
        this.chats.has(chatId) && this.saveHandoff(file,this.tasksOf(chatId),[task])
      const r = await mergeParallel(task,stamp, intent=>{
        wt.accepting=intent
        if (save()) return true
        delete wt.accepting
        return false
      })
      if (!r.ok) {
        if (wt.accepting) this.emit({type:'task',task})
        return {ok:false,error:r.error}
      }
      const intent=wt.accepting
      wt.state = 'merged'
      wt.closedAt = Date.now()
      wt.mergeSha = r.sha
      delete wt.accepting
      if (!save()) {
        wt.state='active'
        wt.accepting=intent
        delete wt.closedAt
        delete wt.mergeSha
        this.emit({type:'task',task})
        return {ok:false,error:'Git merged the changes. Check storage and reopen this review to record the existing merge.'}
      }
      this.emit({type:'task',task})
      this.countReviews(chatId)
      if (r.recovered) {
        this.worktreeTold(task,'Recorded existing merge '+r.sha.slice(0,12)+' on '+wt.base+'. The branch and worktree were left untouched.')
        return {ok:true}
      }
      const removed = await tidyStage(wt,r.tip,key).catch(()=>false)
      this.worktreeTold(task,'Merged the reviewed changes into '+wt.base+'.'+(removed ? '' : ' Check the remaining worktree or branch '+wt.branch+'.'))
      return { ok:true }
    }
    const r = await mergeWorktree(wt, `Merge ${wt.branch}: ${task.title} (${task.id})`)
    if (!r.ok) return { ok: false, error: r.error, conflicts: r.conflicts }
    wt.state = 'merged'
    wt.closedAt = Date.now()
    wt.mergeSha = r.sha
    if (r.joined) keepJoin(this.dataDir, chatId, r.joined)
    this.commitTask(task)
    // The work is in. Its folder goes when nothing in it is unsaved; files git does not have are set aside for 30 days.
    const gone = await this.copies.settle(wt)
    if (gone.ok || !fs.existsSync(wt.path)) await dropMerged(wt)
    const kept = gone.ok || !fs.existsSync(wt.path) ? undefined : gone.why
    this.worktreeTold(task, `You merged "${task.title}" (${wt.branch}) into ${wt.base}.${r.joined ? ` ${joinedWords(r.joined.map((j) => j.file))}` : ''}${kept ? ` Its folder stays at ${wt.path}: ${kept}` : ''}`)
    return { ok: true, kept, aside: gone.ok ? asideWords(gone.held, gone.due) : undefined }
  }

  /** `byApp`: the joined result sends it back, not the person (engine/join.ts). */
  async worktreeChanges(chatId: string, taskId: string, feedback: string, byApp = false): Promise<{ ok: boolean; error?: string }> {
    const task = this.worktreeTask(chatId, taskId)
    if (task?.parallel && task.worktree.accepting) return {ok:false,error:'Check the earlier merge before starting any more work.'}
    if (task && this.reviewing(task)) return {ok:false,error:'Wait for the current review to finish.'}
    const words = String(feedback || '').trim()
    if (!task) return { ok: false, error: 'That task has no worktree.' }
    if (!words) return { ok: false, error: 'Say what should change.' }
    if (task.worktree.state !== 'active') return { ok: false, error: `It was ${task.worktree.state} already.` }
    if (task.status === 'running' || task.status === 'queued') return { ok: false, error: 'It is being worked on already.' }
    if (task.parallel) {
      const worker=this.accounts.get(task.to)
      if (!worker || !this.parallelOwnerReady(task,worker) || !verifiedCheckout(task)) {
        return {ok:false,error:'Check the original sign-in, worktree and branch before asking for changes.'}
      }
    }
    task.worktree.rounds = (task.worktree.rounds || 0) + 1
    if (!this.setTask(task, 'queued') && task.parallel) return {ok:false,error:'Could not save the request. No changes were started.'}
    if (byApp) {
      this.worktreeTold(task, `"${task.title}" goes back to ${this.accounts.get(task.to)?.name || 'its teammate'}: it does not fit the joined result yet.`)
      this.begin(task, words)
      return { ok: true }
    }
    this.worktreeTold(task, `You sent "${task.title}" back to ${this.accounts.get(task.to)?.name || 'its teammate'} with changes to make.`)
    this.begin(task, `The user reviewed your work in the worktree and asks for changes:\n${words}\nMake them in the same worktree, on the same branch, commit them, and report again.`)
    return { ok: true }
  }

  /** What is only in a task's copy, to show before the person discards it. */
  async worktreeLoss(chatId: string, taskId: string): Promise<Loss | null> {
    const task = this.worktreeTask(chatId, taskId)
    if (task?.worktree.plain && task.worktree.state === 'active') {
      const v = await reviewWorktree(task.worktree)
      return { exists: v.exists, uncommitted: v.files.map((f) => f.path), files: [], commits: 0, forGood: true, stamp: JSON.stringify(v.files) }
    }
    return task && !task.parallel && task.worktree.state === 'active' ? this.copies.loss(task.worktree) : null
  }

  /** `stamp`: what the person was shown (worktreeLoss). Anything else, or anything new, and nothing is discarded. */
  async worktreeDiscard(chatId: string, taskId: string, stamp?: string): Promise<{ ok: boolean; error?: string; loss?: Loss; aside?: string }> {
    const task = this.worktreeTask(chatId, taskId)
    if (task && this.reviewing(task)) return {ok:false,error:'Wait for the current review to finish.'}
    if (!task) return { ok: false, error: 'That task has no worktree.' }
    if (task.status === 'running' || task.status === 'queued') return { ok: false, error: 'Stop the task first.' }
    if (task.worktree.state !== 'active') return { ok: true }
    if (task.worktree.plain) {
      const held = this.engine.holdMerge(task)
      if (held || !this.engine.join) return { ok: false, error: held || 'This is not ready yet.' }
      const now = await this.worktreeLoss(chatId, taskId)
      if (now && now.stamp !== stamp) return { ok: false, error: 'It changed since you looked.', loss: now }
      const r = await this.engine.join.dropOne(task)
      if (r.ok) this.worktreeTold(task, `You discarded "${task.title}". Your folder is as it was.`)
      return r
    }
    if (task.parallel) {
      // For protected work this action releases the claim only. Never
      // force-remove an uncertain result or erase its ignored files.
      const chat=this.need(chatId)
      task.worktree.state='kept'
      task.worktree.closedAt=Date.now()
      task.recoveryDismissed=true
      if (!this.commitTask(task)) return {ok:false,error:'The checkout is intact. Check storage before continuing.'}
      if (chat.recovery) {
        chat.recovery.tasks=chat.recovery.tasks.filter(id=>id!==taskId)
        chat.recovery.agents=chat.recovery.agents.filter(id=>id!==task.to)
        if (!chat.recovery.tasks.length && !chat.recovery.agents.length) chat.recovery=null
        this.saveChats()
        this.saveChats.flush()
        this.emit({type:'chat',chat})
      }
      this.worktreeTold(task,'Set aside '+task.id+'. The branch and worktree were left untouched. Check '+task.worktree.path+'.')
      return {ok:true}
    }
    // Discarding holds it the same way: a merge pressed meanwhile would bring in a copy that is going.
    const key = this.reviewKey(task)
    this.parallelReviews.add(key)
    const r = await this.inTurn({ id: chatId, cwd: task.worktree.repo }, { task: task.id, agent: this.accounts.get(task.to)?.name || '' }, async (): ReturnType<typeof this.copies.discard> => {
      if (task.status === 'running' || task.status === 'queued') return { ok: false, error: 'Stop the task first.' }
      return this.copies.discard(task.worktree, stamp, { chatId, taskId, title: task.title })
    }).finally(() => this.parallelReviews.delete(key))
    if (!r.ok) return r
    task.worktree.state = 'discarded'
    task.worktree.closedAt = Date.now()
    task.worktree.cleanedAt = Date.now()
    this.commitTask(task)
    this.worktreeTold(task, `You discarded "${task.title}": its worktree and branch ${task.worktree.branch} are gone. For 30 days the person can bring them back in Settings, Work copies.`)
    return { ok: true, aside: asideWords(r.held, r.due) }
  }

  async worktreeSummary(): Promise<{ waiting: number; freeGb: number | null }> {
    let waiting = 0
    let at = ''
    for (const chatId of this.chats.keys()) {
      for (const t of this.tasksOf(chatId)) {
        if (t.worktree?.state !== 'active') continue
        at ||= t.worktree.path
        if (t.status === 'done') waiting++
      }
    }
    return { waiting, freeGb: freeGb(at || this.settings.worktreeRoot || this.dataDir) }
  }

  async fileDiff(chatId: string, rel: string): Promise<string> {
    const chat = this.need(chatId)
    if (this.host.demo) return this.played.demoDiff(rel)
    const root = (await git(chat.cwd, ['rev-parse', '--show-toplevel']))?.trim()
    if (!root) return ''
    const full = path.resolve(root, rel)
    if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full))) return ''
    const diff = (await git(root, ['diff', 'HEAD', '--', rel])) ?? (await git(root, ['diff', '--', rel])) ?? ''
    if (diff.trim()) return clipText(diff, 400_000)
    // Not tracked yet: show the whole file as added.
    try {
      const st = fs.statSync(full)
      if (!st.isFile() || st.size > 400_000) return ''
      const text = fs.readFileSync(full, 'utf8')
      if (text.includes('\0')) return ''
      const lines = text.split(/\r?\n/)
      return `--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}`
    } catch {
      return ''
    }
  }

  // ----- library, export, attachments -----

  /** Every picture the team has made, newest first. */
  async listImages(): Promise<LibraryImage[]> {
    const out: LibraryImage[] = []
    for (const chat of this.chats.values()) {
      const dir = path.join(this.dataDir, 'chats', chat.id)
      let files: string[] = []
      try {
        files = (await fs.promises.readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'tasks.json')
      } catch {
        continue
      }
      for (const f of files) {
        const accountId = f.replace(/\.json$/, '')
        const live = this.sessions.get(`${chat.id}:${accountId}`)
        const items = live ? live.items : await this.readTranscript(path.join(dir, f))
        for (const it of items) {
          if (it.kind === 'image' && !it.media && exists(it.path)) out.push({ path: it.path, chatId: chat.id, chatTitle: chat.title, accountId, ts: it.ts, title: pictureName(it.path) || undefined })
        }
      }
    }
    return out.sort((a, b) => b.ts - a.ts).slice(0, 400)
  }

  /** A pasted picture has no file of its own yet, so it is kept here. */
  saveImage(bytes: ArrayBuffer, mime: string): Attachment | null {
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' } as Record<string, string>)[mime]
    if (!ext || bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) return null
    const dir = path.join(this.dataDir, 'pasted')
    fs.mkdirSync(dir, { recursive: true })
    const name = `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${uid().slice(0, 4)}.${ext}`
    const file = path.join(dir, name)
    fs.writeFileSync(file, Buffer.from(bytes))
    return { path: file, name, kind: 'image' }
  }

  /** The chat as a document: what you asked, what the lead answered, what was handed out. */
  chatMarkdown(chatId: string): string {
    const chat = this.need(chatId)
    const name = (id: string): string => this.accounts.get(id)?.name || 'A teammate'
    const lead = this.lead(chat)
    const out: string[] = [`# ${chat.title}`, '', `${new Date(chat.createdAt).toLocaleString()} · ${chat.cwd}`, '']
    const snap = this.openChat(chatId)
    const order = [...(lead ? [lead.id] : []), ...Object.keys(snap.items).filter((id) => id !== lead?.id)]
    for (const id of order) {
      const items = snap.items[id]
      if (!items?.length) continue
      if (order.length > 1) out.push(`## ${name(id)}${id === lead?.id ? ' (lead)' : ''}`, '')
      for (const it of items) {
        if (it.kind === 'user' && it.text.trim()) out.push(`**You:** ${it.text.trim()}`, '', ...(it.moved ? [`> Moved to ${it.moved.title}`, ''] : []))
        else if (it.kind === 'assistant' && it.text.trim()) out.push(stillAnswer(it.text.trim(), 'md', (src) => this.figures.have(chatId, src)), '')
        else if (it.kind === 'fork') out.push(`> ${forkLine(it)}`, '')
        else if (it.kind === 'delegate') out.push(`> Handed to ${name(it.to)}: **${it.title}**`, '')
        else if (it.kind === 'auto') out.push(`> ${it.title}${it.text ? `: ${it.text.replace(/\s+/g, ' ')}` : ''}`, '')
        else if (it.kind === 'peer') {
          const head = it.tag === 'task' ? `Task from ${name(it.from)}: ${it.title || ''}` : it.tag === 'result' ? `${name(it.from)} reported on "${it.title || 'a task'}"` : `Note from ${name(it.from)}`
          out.push(`> **${head}**`, ...it.text.trim().split('\n').map((l) => `> ${l}`), '')
        } else if (it.kind === 'image') out.push(`![image](${it.path.replace(/\\/g, '/')})`, '')
        else if (it.kind === 'turn') out.push('---', '')
      }
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n')
  }

  // ----- search -----

  /** What search and the picture library read of transcripts that are not open (words and pictures only), for the most recent files. */
  private transcriptCache = new Map<string, { mtime: number; items: Item[] }>()

  private async readTranscript(file: string): Promise<Item[]> {
    try {
      const mtime = (await fs.promises.stat(file)).mtimeMs
      const hit = this.transcriptCache.get(file)
      if (hit && hit.mtime === mtime) {
        this.transcriptCache.delete(file)
        this.transcriptCache.set(file, hit)
        return hit.items
      }
      const all = JSON.parse(await fs.promises.readFile(file, 'utf8')) as Item[]
      const items = Array.isArray(all) ? all.filter((it) => it.kind === 'user' || it.kind === 'assistant' || it.kind === 'image') : []
      this.transcriptCache.set(file, { mtime, items })
      while (this.transcriptCache.size > 200) this.transcriptCache.delete(this.transcriptCache.keys().next().value as string)
      return items
    } catch {
      return []
    }
  }

  /**
   * Looks through every chat's words. Files are read without blocking, and the work pauses between
   * chats, so agents keep streaming while a search runs.
   */
  // ----- memory with receipts -----

  /** What a chat is about, for choosing which notes its prompts carry: its title and the person's latest words. */
  private aboutOf(chat: Chat, of: (row: TypedRow) => string = (row) => row.text): string {
    const lead = this.lead(chat)
    const items = lead ? this.sessions.get(`${chat.id}:${lead.id}`)?.items || [] : []
    const said = items.filter((i) => i.kind === 'user' && !i.withdrawn).slice(-3).map((i) => of(i as TypedRow))
    return [chat.title, ...said].join('\n').slice(0, 4000)
  }

  /** What proved the reply a row belongs to: a passing run or an independent review in its evidence, or null. */
  private async proofOf(chat: Chat, accountId: string, itemId: string): Promise<string | null> {
    const a = this.accounts.get(accountId)
    if (!a) return null
    const items = this.session(chat, a).items
    const at = items.findIndex((i) => i.id === itemId)
    const turn = at >= 0 ? items.slice(at).find((i) => i.kind === 'turn') : undefined
    if (!turn) return null
    try {
      const e = await this.evidence(chat.id, { kind: 'turn', accountId, itemId: turn.id })
      if (e.uncertain.length) return null
      const passed = e.passed.at(-1)
      // A run that was seen to pass in that reply, or a fresh checker's or reviewer's yes (below).
      if (passed) return `Proven by ${/passed|pass$/i.test(passed.what) ? passed.what.toLowerCase() : `${passed.what.toLowerCase()} passing`}${passed.detail ? ` (${passed.detail})` : ''}`
      const review = e.reviewed.filter((r) => !r.earlier).at(-1)
      if (review?.ok) return `Confirmed by an independent check (${review.by})`
    } catch {
      /* no record of that reply */
    }
    return null
  }

  /** What memory_save does for an agent: the receipt is recorded by the app; the note waits for a yes unless the user's own words back it. */
  saveFromAgent(chat: Chat, me: Account, input: { title: string; body: string; kind?: NoteKind; scope?: string; quote?: string }): string {
    const lead = this.lead(chat)
    const rows = [me, lead].filter((x): x is Account => !!x).flatMap((x) => this.sessions.get(`${chat.id}:${x.id}`)?.items || [])
    const said = input.quote ? rows.find((r) => r.kind === 'user' && quoteIn(r.text, input.quote!)) : undefined
    const mine = this.sessions.get(`${chat.id}:${me.id}`)?.items || []
    const lastUser = [...mine].reverse().find((r) => r.kind === 'user')
    // A real quote is not enough. Their own sentence is used at once; an agent's rewording only when it says just that.
    const at = said ? takeAtWord(said as TypedRow, input.quote!, input) : null
    if (at?.said && this.memory.tookAway(said!.id, at.said)) return 'Not saved: the user took this note away.'
    const known = at?.own ? this.memory.says(at.body, scopeKey(chat.cwd)) : undefined
    if (known) return `Known already as "${known.title}" (${known.id}), in the user's own words.`
    const faithful = !!at?.confirmed
    const n = this.memory.save(
      {
        title: at?.own ? at.title : input.title,
        body: at?.own ? at.body : input.body,
        kind: input.kind,
        untold: faithful ? 'new' : undefined,
        scope: input.scope === 'everywhere' && faithful ? null : chat.cwd,
        trust: said ? 'user' : 'inferred',
        waiting: !faithful,
        source: { by: me.id, chatId: chat.id, chatTitle: chat.title, itemId: said?.id || lastUser?.id, accountId: said ? (rows.includes(said) && mine.includes(said) ? me.id : lead?.id) : me.id, quote: said ? input.quote : undefined, at: Date.now() },
      },
      me.id,
    )
    return n.status === 'waiting'
      ? `Saved as "${n.title}" (${n.id}). It waits for the user's yes before it is used in every chat${input.quote ? (said ? `: ${NOT_OWN[at?.why || 'acts']}, and the note says more than the quote or gives a standing order` : ': the quote was not found in a message of theirs here') : ''}.`
      : at?.own
        ? `Saved in the user's own words as "${n.title}" (${n.id}): ${n.body}`
        : `Saved as "${n.title}" (${n.id}), resting on the user's own words.`
  }

  /** What was noted in the person's own words since they last wrote: one line under the message they just sent, once. */
  private sayNoted(chat: Chat, session: AgentSession): void {
    if (!this.settings.memoryEnabled || chat.watchId || this.rooms?.shared(chat.id) || this.guard.unattended(chat)) return
    const notes = this.memory.untold()
    if (!notes.length) return
    const earlier = notes.every((n) => n.untold === 'earlier')
    session.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: notedLine(notes.map((n) => n.title), earlier, fromHand(notes)), noted: { ids: notes.map((n) => n.id), ...(earlier ? { earlier: true as const } : {}) } })
    this.memory.told(notes.map((n) => n.id))
  }

  /** Forgets a note: its words leave the memory file, its versions, every chat file and the vault's copy of the notebook. */
  forgetMemory(id: string): void {
    const gone = this.memory.forget(id)
    if (!gone.length) return
    const said = new Set<string>()
    for (const s of this.sessions.values()) if (scrubItems(s.items, gone)) { s.flush(true); said.add(s.chat.id) }
    // The chat list's snippets are held in memory too: scrubbed there and saved, or the next save would write the words back.
    if (scrubItems([...this.chats.values()], gone)) {
      this.saveChats()
      this.saveChats.flush()
    }
    scrubFiles(this.dataDir, gone)
    for (const id of said) { this.undo.renamed(id); this.reasons((w) => w.renamed(id)) }
    this.writeTeamMemory()
    // The indexes hold copies of the words: the chat index is emptied (file and all) and filled again
    // from the scrubbed transcripts, and the vault index drops what the notebook's old copy said.
    this.history.reset()
    this.finds.forget()
    this.vault?.purge()
  }

  undoMemory(id: string): MemoryNote | null {
    return this.memory.undo(id)
  }

  decideMemory(id: string, yes: boolean): MemoryNote | null {
    return this.memory.decide(id, yes)
  }

  /** What a chat's prompts carry from memory right now (with no chat: what a new chat would start with). */
  memoryCore(chatId?: string | null): MemoryCore {
    const chat = chatId ? this.chats.get(chatId) : undefined
    const core = this.memory.core(chat ? { scope: chat.cwd, about: this.aboutOf(chat) } : {})
    return { ids: core.picked.map((n) => n.id), words: core.words, budget: core.budget, leftOut: core.leftOut, waiting: core.waiting }
  }

  /** Looks back at a chat now, past the idle wait (the gate, the cap and the switch still apply). */
  reviewMemory(chatId: string): Promise<string> {
    return this.reviewer.run(chatId, { force: true })
  }

  /**
   * The search box: chats whose title has every word, and the messages that have them (up to three
   * a chat). The messages come from the chat index, so no transcript is read for a search.
   */
  async search(query: string, excludeChatId?: string): Promise<SearchHit[]> {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    const hits: (SearchHit & { score: number })[] = []
    for (const chat of this.chats.values()) {
      if (chat.id === excludeChatId) continue
      const title = chat.title.toLowerCase()
      if (terms.every((t) => title.includes(t))) hits.push({ chatId: chat.id, title: chat.title, snippet: chat.snippet || '', ts: chat.updatedAt, score: 10 })
    }
    const first = terms[0]
    for (const m of await this.history.find(query, { exclude: excludeChatId })) {
      const chat = this.chats.get(m.chatId)
      if (!chat) continue
      const lower = m.text.toLowerCase()
      const at = Math.max(0, lower.indexOf(first) - 60)
      const snippet = (at > 0 ? '…' : '') + m.text.slice(at, at + 200).replace(/\s+/g, ' ').trim() + (m.text.length > at + 200 ? '…' : '')
      hits.push({ chatId: chat.id, title: chat.title, accountId: m.accountId, snippet, ts: m.ts, score: m.user ? 3 : 2 })
    }
    return hits
      .sort((a, b) => b.score - a.score || b.ts - a.ts)
      .slice(0, 40)
      .map(({ score: _score, ...h }) => h)
  }

  /** The search for everything on Ctrl+K (src/main/find). It is made with the first look. */
  get finds(): FindDesk {
    const map = (): boolean => !!this.host.projectMap && this.settings.projectMap !== false
    return (this.everything ??= new FindDesk({
      dataDir: this.dataDir,
      worker: true,
      chats: () => [...this.chats.values()].map((c) => ({ id: c.id, title: c.title, cwd: c.cwd || '', at: c.updatedAt, begun: c.createdAt, snippet: c.snippet })),
      names: fileNames,
      fresh: () => this.history.fresh(),
      notes: () => this.vaultEngine()?.indexDir ?? null,
      papers: () => (map() ? this.docs.dir : null),
      read: (root) => void this.docs.ask(root, 'documents').catch(() => null),
      log: (line) => console.error(line),
    }))
  }
  private everything?: FindDesk

  /** Old work copies: what is there, the clean-up and what can come back (src/main/copies.ts). */
  get copies(): WorkCopies {
    return (this.workCopies ??= this.makeCopies())
  }
  private workCopies?: WorkCopies
  private makeCopies = (): WorkCopies => new WorkCopies({
    dataDir: this.host.dataDir,
    demo: this.host.demo,
    load: async () => {
      // Each chat's tasks are read from disk the first time: one at a time, so nothing waits behind hundreds of them.
      let n = 0
      for (const id of [...this.chats.keys()]) {
        const first = !this.tasks.has(id)
        if (this.chats.has(id)) this.tasksOf(id)
        this.countReviews(id)
        if (first || ++n % 50 === 0) await breathe()
      }
    },
    folders: () => this.copyFolders(),
    known: () => {
      const tasks = [...this.chats.values()].flatMap((chat) => this.tasksOf(chat.id).filter((t) => t.worktree && !t.worktree.plain).map((t) => ({
        chatId: chat.id, taskId: t.id, title: t.title, status: t.status, parallel: !!t.parallel, recovering: !!chat.recovery?.tasks.includes(t.id),
        finishedAt: t.finishedAt, worktree: t.worktree!,
      })))
      for (const w of this.wishesOf?.list() || []) if (w.copy && !w.copy.plain) tasks.push({ chatId: w.chatId || w.id, taskId: w.id, title: w.text.slice(0, 80), status: w.state === 'done' || w.state === 'taken' ? 'done' : 'running', parallel: false, recovering: false, finishedAt: w.endedAt, worktree: w.copy })
      return { tasks, uses: this.foldersInUse(), root: this.settings.worktreeRoot }
    },
    days: () => this.settings.cleanWorkCopies,
    busy: () => [...this.sessions.values()].some((s) => s.busy || s.state.queued > 0) || [...this.tasks.values()].flat().some((t) => t.status === 'running' || t.status === 'queued'),
    changed: () => this.emit({ type: 'copies' }),
    toast: (level, text) => this.emit({ type: 'toast', level, text }),
    onRemoved: (r) => {
      // Every record of that folder, also an old one of another chat whose task had the same number: the folder is gone,
      // and its place may be used again.
      const at = path.resolve(r.path).toLowerCase()
      for (const list of this.tasks.values()) for (const t of list) {
        const wt = t.worktree
        if (!wt || wt.cleanedAt || path.resolve(wt.path).toLowerCase() !== at) continue
        wt.cleanedAt = Date.now()
        // Its branch is there, its folder is not: nobody is sent to work in it, or asked to review an empty folder.
        if (wt.state === 'active') Object.assign(wt, { state: r.discarded ? 'discarded' : 'kept', closedAt: Date.now() })
        this.commitTask(t)
      }
    },
    onBack: (r, at) => {
      const t = r.chatId && r.taskId ? this.findTask(r.chatId, r.taskId) : null
      if (!t?.worktree?.cleanedAt) return
      const open = t.worktree.state === 'kept' || t.worktree.state === 'discarded'
      // A folder made just now: its record says so, or it would look like somebody else's (worktree-clean.ts, strange).
      Object.assign(t.worktree, { path: at, createdAt: Date.now(), cleanedAt: undefined, ...(r.backBranch ? { branch: r.backBranch } : {}), ...(open ? { state: 'active', closedAt: undefined } : {}) })
      this.commitTask(t)
    },
  })

  /** Room on the drives, and where new folders go (src/main/storage/). */
  get storage(): Storage {
    return (this.storageOf ??= new Storage({
      dataDir: this.host.dataDir,
      demo: this.host.demo,
      // The demo makes its projects in a home of its own.
      ...(this.host.demo ? { home: homeToList(true, this.dataDir, os.homedir()) } : {}),
      owner: ({ chatId, taskId }) => {
        const chat = chatId ? this.chats.get(chatId) : undefined
        if (!chat) return 'ended'
        const t = taskId ? this.findTask(chat.id, taskId) : undefined
        if (t) return t.status === 'running' || t.status === 'queued' || chat.recovery?.tasks.includes(t.id) ? 'working' : awaitsReview(t) ? 'open' : 'ended'
        return this.sessionsOf(chat.id).some((s) => s.busy || s.state.queued > 0) || this.tasksOf(chat.id).some((x) => x.status === 'running' || x.status === 'queued') ? 'working' : 'open'
      },
      uses: () => this.foldersInUse(),
      folders: () => [...new Set([...[...this.chats.values()].sort((a, b) => b.updatedAt - a.updatedAt).map((c) => c.cwd), ...[...this.tasks.values()].flat().flatMap((t) => (t.worktree && !t.worktree.cleanedAt ? [t.worktree.path] : []))])].filter(Boolean),
      busy: () => [...this.sessions.values()].some((s) => s.busy) || [...this.tasks.values()].flat().some((t) => t.status === 'running'),
      toast: (level, text) => this.emit({ type: 'toast', level, text }),
      copies: (enough) => this.copies.forRoom(enough),
      writer: this.host.demo ? undefined : async () => (await import('./storage/writers')).writer(),
      after: async (short) => {
        await this.disk.tick(short)
        if (!this.host.demo) await this.records().then((r) => r.keep(short)).catch((e: Error) => console.error('[records]', e.message))
      },
      changed: () => this.emit({ type: 'storage' }),
      ...this.storageWith,
    }))
  }
  /** A new project gets its folder from the first words about it. */
  async newProject(words: string, make: boolean): Promise<{ ok: true; dir: string; existed: boolean } | { ok: false; why: string }> {
    const name = projectNameOf(words.slice(0, 4000))
    return name ? this.storage.project({ name, look: !make, draft: true }) : { ok: false, why: 'Write what it is about first.' }
  }
  /** What fills the drives, and the presses that make room (src/main/storage/map.ts). */
  get disk(): DiskMap {
    return (this.diskOf ??= new DiskMap({
      dataDir: this.host.dataDir, demo: this.host.demo, storage: this.storage, folders: () => [...new Set([...this.chats.values()].map((c) => c.cwd).filter(Boolean))], uses: () => this.foldersInUse(),
      busy: () => [...this.sessions.values()].some((s) => s.busy) || [...this.tasks.values()].flat().some((t) => t.status === 'running'), changed: () => this.emit({ type: 'storage' }),
      toast: (level, text) => this.emit({ type: 'toast', level, text }), trash: this.host.trash, usual: (cwd, command) => this.commandTimes()?.usual(cwd, command)?.usual.mid ?? null, ...this.diskWith,
    }))
  }
  private diskOf?: DiskMap
  /** The conversations the agents' own programs keep: how large, whose, and packed when the person says so. Loaded when first needed. */
  records(): Promise<RecordsLike> {
    // The scripted team shows invented ones; a check brings a home of its own.
    if (this.host.demo && !this.host.elsewhereHome) return (this.recordsOf ??= import('./storage/records-demo').then((m) => m.demoRecords(() => this.emit({ type: 'storage' }))))
    return (this.recordsOf ??= import('./storage/records').then(({ Records, recordsWorker }) => new Records({
      dataDir: this.dataDir, worker: recordsWorker(), homes: () => this.recordHomes(), free: (at) => this.storage.freeAt(at), changed: () => this.emit({ type: 'storage' }),
      busy: () => [...this.sessions.values()].some((s) => s.busy),
      chats: () => [...this.chats.values()].map((c) => {
        const all = Object.values(c.sessions || {}).filter((s) => s.providerSessionId)
        return { id: c.id, title: c.title, at: c.updatedAt, ids: all.filter((s) => !s.fork).map((s) => s.providerSessionId!), borrowed: all.filter((s) => s.fork).map((s) => s.providerSessionId!), busy: this.goesOn(c) }
      }),
    })))
  }
  private recordsOf?: Promise<RecordsLike>
  /** Work is under way in it, or it will go on without the person. */
  private goesOn(c: Chat): boolean {
    return !!c.pinned || !!c.recovery || !!c.loops?.length || !!c.watchId || c.goal?.status === 'active' || this.engine.waits(c.id) || this.sessionsOf(c.id).some((s) => s.busy || s.hasProgram || s.state.queued > 0) || (this.tasks.get(c.id) || []).some((t) => t.status === 'running' || t.status === 'queued')
  }
  private async recordHomes(): Promise<{ dir: string; kind: 'claude' | 'codex' }[]> {
    const home = this.elsewhereHome
    const names = await fs.promises.readdir(home).catch(() => [] as string[])
    const there = names.flatMap((n) => { const kind = /^\.(claude|codex)(-|$)/.exec(n)?.[1] as 'claude' | 'codex' | undefined; return kind ? [{ dir: path.join(home, n), kind }] : [] })
    const own = this.host.demo ? [] : this.accounts.accounts.flatMap((a) => (a.configDir && (a.provider === 'claude' || a.provider === 'chatgpt') ? [{ dir: a.configDir, kind: a.provider === 'claude' ? ('claude' as const) : ('codex' as const) }] : []))
    return [...there, ...own]
  }
  private keepsRecords(a: Account): boolean {
    return (a.provider === 'claude' || a.provider === 'chatgpt') && (!this.host.demo || !!this.host.elsewhereHome)
  }
  /** Packed, or copied because it rests for weeks. Two looks at a name: asked at every start of an agent's program. */
  private isPacked(id?: string, of = ['', 'month']): boolean {
    return !!id && /^[\w-]+$/.test(id) && of.some((x) => fs.existsSync(path.join(this.dataDir, 'records', x, `${id}.json`)))
  }
  unpack(session: AgentSession): Promise<string | undefined> | undefined {
    const id = session.chat.sessions[session.account.id]?.providerSessionId
    return this.isPacked(id) ? this.records().then((r) => r.back(id!)) : undefined
  }
  /** On disk before the chat goes, or nobody knows later that they were ours. */
  private async recordsGone(id: string): Promise<void> {
    const chat = this.chats.get(id)
    const ids = Object.values(chat?.sessions || {}).flatMap((s) => (s.providerSessionId && !s.fork ? [s.providerSessionId] : []))
    if (!chat || !ids.length || (this.host.demo && !this.host.elsewhereHome)) return
    await this.records().then((r) => r.gone(id, ids, chat.updatedAt)).catch((e: Error) => console.error('[records]', e.message))
  }
  diskWith: Partial<MapHost> = {}
  private storageOf?: Storage
  private readonly fullNotes = new FullNotes((id) => this.storage.fullNote([this.chats.get(id)?.cwd || '', ...this.storage.tempOf(id)].filter(Boolean)))
  untilRoom(session: AgentSession, signal: AbortSignal, say: (words: string) => void): Promise<string | undefined> {
    const chat = this.chats.get(session.chat.id) || session.chat
    return this.storage.untilRoom([chat.cwd, ...this.storage.tempOf(chat.id)], { signal, say })
  }
  /** Checks put drives of an invented size here, before anything asks. */
  storageWith: Partial<StorageHost> = {}

  /** Where repositories of this app's work can be: the chats' folders and the projects tasks were made from. */
  private copyFolders(): string[] {
    const out = new Set<string>()
    for (const c of this.chats.values()) {
      if (c.cwd) out.add(c.cwd)
      for (const t of this.tasksOf(c.id)) if (t.worktree?.repo && !t.worktree.plain) out.add(t.worktree.repo)
    }
    // The scripted team never looks at a real project.
    return [...out].filter((d) => !this.host.demo || this.throwaway(d))
  }

  /** Folders in use by something of the app, and by what. */
  private foldersInUse(): { dir: string; why: string }[] {
    const out: { dir: string; why: string }[] = []
    const add = (dir: string | null | undefined, why: string): void => void (dir && out.push({ dir, why }))
    for (const c of this.chats.values()) add(c.cwd, `the chat “${truncate(c.title, 60)}”`)
    for (const w of this.watches.list()) add((w as { cwd?: string | null }).cwd, 'a watch')
    add(this.settings.vaultPath, 'your notes')
    add(this.settings.worktreeRoot, 'Settings, as the place for new worktrees')
    add(this.dataDir, 'Ensemble itself')
    add(process.cwd(), 'Ensemble itself')
    add(path.dirname(process.execPath), 'Ensemble itself')
    // Made for a wish that has no chat yet, or lost it.
    if (this.anyWishes()) for (const w of this.wishes.list()) if (w.state !== 'taken' && w.state !== 'thrown' && !(w.chatId && this.chats.has(w.chatId))) add(w.copy?.state === 'active' ? w.copy.path : w.folder, `the wish “${truncate(w.text, 60)}”`)
    out.push(...this.engine.folders())
    return out
  }

  // ----- the engine (src/main/engine): what it can ask of the app -----

  private engineHost(): EngineHost {
    type Who = import('./engine/part').Who
    const at = ({ chatId, agentId }: Who): { chat: Chat; a: Account; key: string } | null => {
      const chat = this.chats.get(chatId)
      const a = this.accounts.get(agentId)
      return chat && a && !a.spawned?.gone ? { chat, a, key: `${chatId}:${agentId}` } : null
    }
    return {
      dataDir: this.dataDir,
      demo: this.host.demo,
      emit: (ev) => {
        this.emit(ev)
        if (ev.type === 'run') this.nowRunning.changed(ev.chatId)
      },
      chat: (id) => this.chats.get(id),
      chats: () => this.chats.values(),
      lead: (chat) => this.lead(chat),
      account: (id) => this.accounts.get(id),
      baseOf: (id) => this.accounts.baseId(id),
      tasks: (chatId) => this.tasksOf(chatId),
      // A wish may go on another day with another account that has something to lose then. One at a time: Engine.mayUse.
      rights: (chat) => ({ permission: chat.permission, accounts: chat.wish ? this.accounts.accounts.filter((a) => a.enabled && this.accounts.statuses.get(a.id)?.pays === 'plan').map((a) => a.id) : this.teamOf(chat).filter((a) => !a.spawned).map((a) => a.id), folder: path.resolve(chat.cwd) }),
      take: async (chatId) => {
        const id = this.chats.get(chatId)?.wish
        if (!id) return undefined
        const r = await this.wishes.takeWish(id)
        return r.ok ? { ok: true, value: undefined } : r
      },
      cut: (chat) => chat.recovery?.tasks || [],
      atWork: () => [...this.sessions.values()].filter((s) => s.busy).length,
      busy: (who) => !!this.sessions.get(`${who.chatId}:${who.agentId}`)?.busy,
      idle: (chat) => {
        const open = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
        if (!open.length || open.some((t) => t.parkedUntil) || chat.recovery || this.quiet.has(chat.id) || chat.goal?.status === 'paused') return null
        if ([...this.asks.values()].some((a) => a.session.chat.id === chat.id)) return null
        // Not even read yet, or held for allowance: it is on its way.
        const going = this.sessionsOf(chat.id).some((s) => s.busy || s.state.queued > 0 || this.waits(s) || (this.waiting.get(s.key) || []).length > 0 || !!s.state.waitsFor?.length)
        return going || open.some((t) => this.accounts.limitedUntil(t.to)) ? null : open
      },
      wake: (who, text, more = {}) => {
        const w = at(who)
        const job = w && this.engine.jobOf(who.chatId)
        if (!w || !job || this.quiet.has(who.chatId) || this.guard.halted(who.chatId)) return false
        // Asked at the last moment: what was allowed when the work began may not be now.
        const may = this.engine.may(job.id)
        if (typeof may === 'string' || !may.accounts.includes(this.accounts.baseId(w.a.id))) return false
        const task = more.taskId ? this.findTask(who.chatId, more.taskId) : undefined
        if (more.taskId && (task?.status !== 'running' || task.to !== w.a.id)) return false
        const dry = task ? null : this.accounts.limitedUntil(w.a.id)
        if (dry) this.holdDry(w.chat, w.a, { text, itemIds: [] }, dry)
        else this.session(w.chat, w.a).enqueue({ kind: 'team', text, origin: { kind: 'peer', name: 'Ensemble' }, itemIds: [], taskId: task?.id, cause: more.cause ?? task?.cause ?? job.cause, run: task && this.runOfTask(w.a, task) })
        return true
      },
      notice: (who, text, level = 'info') => {
        const w = at(who)
        if (w) this.session(w.chat, w.a).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level, text })
      },
      ask: async (who, ask) => {
        const w = at(who)
        return w ? this.session(w.chat, w.a).askPermission(ask) : { decision: 'deny', note: 'This agent is not in the chat any more.' }
      },
      keys: async (who, o) => {
        const w = at(who)
        if (!w || (!this.keys.any && !o.names)) return null
        return (await this.keys.part()).allow({ ...o, chatId: who.chatId, agent: w.a.name, ask: (ask) => this.session(w.chat, w.a).askPermission(ask) })
      },
      keyed: {
        start: async (o) => (await this.keys.part()).start({ ...o, root: this.chats.get(o.chatId)?.cwd || o.cwd }),
        life: (dir) => this.keys.now?.runs.life(dir) ?? { is: 'gone', at: 0 },
      },
      gate: (who) => this.guard.gateFor(who.chatId, who.agentId),
      reach: (who, command, cwd) => this.reach(who.chatId, who.agentId, command, cwd),
      after: async (who, call) => {
        const s = this.sessions.get(`${who.chatId}:${who.agentId}`)
        return s ? this.after(s, [{ tool: 'Bash', ...call, input: { command: call.command } }], s.turnSignal, undefined, true) : ''
      },
      hunt: (who, what, signal) => {
        const w = at(who)
        return w ? this.hunt(w.chat, w.a, what, signal) : Promise.resolve({ no: 'This agent is not in the chat any more.' })
      },
      passedBefore: async (who, command) => (await import('./culprit/hunt')).knownOf(await this.tracer.recent(who.chatId, Date.now() - 86_400_000).then((r) => r.recs), command).passedAt,
      waitsFor: (who, what) => this.sessions.get(`${who.chatId}:${who.agentId}`)?.inform({ waitsFor: what.length ? what : undefined }),
      runtime: (who) => this.sessions.get(`${who.chatId}:${who.agentId}`)?.program ?? null,
      begin: (chatId, taskId, note) => {
        const task = this.findTask(chatId, taskId)
        if (task?.status === 'queued' && !task.waitingOn?.length) this.begin(task, note)
      },
      next: (chatId, taskId) => {
        const task = this.findTask(chatId, taskId)
        if (task) this.settle(task)
      },
      sendBack: (chatId, taskId, what, up) => {
        const task = up ? this.findTask(chatId, taskId) : undefined
        if (task) this.stepUp(task)
        return this.worktreeChanges(chatId, taskId, what, true)
      },
      tuned: (chat, text, shape) => this.tuner.shape(chat, text, shape),
      proven: (task, ok) => { if (task.ranOn) this.learning.proven(task.ranOn, task, ok) },
      free: (chat, task) => this.freeFor(chat, task)?.id,
      moveTo: (task, agentId) => {
        const chat = this.chats.get(task.chatId)
        const was = this.accounts.get(task.to)
        const next = this.accounts.get(agentId)
        const giver = this.accounts.get(task.from)
        if (!chat || !was || !next || !giver) return false
        task.to = next.id
        if (!this.commitTask(task)) { task.to = was.id; return false }
        const owner = this.session(chat, giver)
        const card = owner.items.find((i) => i.kind === 'delegate' && i.taskId === task.id)
        if (card) owner.patch(card.id, { to: next.id })
        owner.add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `${was.name} is busy, so ${next.name} takes “${task.title}” now.` })
        return true
      },
      bringIn: (chat, about, work) => this.undo.join(chat, about, work, async (files) => files),
      alone: (dir, who, work) => this.folderLine.turn(dir, who, work),
      joins: (chatId, files) => keepJoin(this.dataDir, chatId, files),
      noted: (chatId, task, since) => this.undo.noted(chatId, task, since),
      besides: () => (this.anyWishes() ? this.wishes.list().flatMap((w) => (w.copy?.plain && w.copy.state === 'active' ? [w.copy] : [])) : []),
      copies: (chat) => this.settings.worktrees !== false && chat.worktrees !== false && !this.guard.unattended(chat) && (!this.host.demo || this.throwaway(chat.cwd)),
      saveTask: (task) => this.commitTask(task),
      judge: (system, prompt, o) => this.askLight(system, prompt, o),
      evidence: (chatId, ref) => this.evidence(chatId, ref),
      results: () => this.results,
      storage: () => this.storage,
      times: () => this.commandTimes(),
      rows: (who) => this.sessions.get(`${who.chatId}:${who.agentId}`)?.items || [],

      now: (chat) => this.chatNow(chat),
      relevel: (chatId) => { for (const x of this.sessionsOf(chatId)) void x.setPermission() },
      updating: () => {
        const at = readJson<{ at?: number } | null>(this.file('update-restart.json'), null)?.at
        return !!at && Date.now() - at < UPDATE_RESUME_MS
      },
      bootedAfter: (at) => at > 0 && Date.now() - os.uptime() * 1000 > at,
      resume: async (chatId, tasks, pressed, room) => {
        const chat = this.chats.get(chatId)
        if (!chat) return ''
        let said = ''
        // A lead that had just taken over, and had not ended its first reply, is told again what happened before it.
        const newLead = !!chat.leadIn && !chat.handoff
        if (newLead) chat.handoff = { ...chat.leadIn!, again: true }
        this.openChat(chatId)
        // What nobody has read is with its reader again before anybody goes on.
        const readers = new Set(this.owedOf(chat).map((t) => this.leaveOwed(chat, t, true)?.id))
        // A part cut short that the list of them does not name: the app closed twice before that list was on disk.
        const lost = this.tasksOf(chatId).filter((t) => t.status === 'interrupted' && !t.handoff && !t.recoveryDismissed && tasks.includes(t.id) && !chat.recovery?.tasks.includes(t.id)).map((t) => t.id)
        if (lost.length) chat.recovery = { at: chat.recovery?.at ?? chat.updatedAt, tasks: [...(chat.recovery?.tasks || []), ...lost], agents: chat.recovery?.agents || [] }
        // The list of who was at work is saved a moment later than what they were given: a reply with no end counts too.
        const left = this.sessionsOf(chatId).filter((x) => x.unfinished && !x.busy).map((x) => x.account.id)
        if (left.some((a) => !chat.recovery?.agents.includes(a))) chat.recovery = { at: chat.recovery?.at ?? chat.updatedAt, tasks: chat.recovery?.tasks || [], agents: [...new Set([...(chat.recovery?.agents || []), ...left])] }
        if (chat.recovery) {
          const mine = chat.recovery.tasks.filter((t) => tasks.includes(t))
          const locked = this.tasksOf(chatId).some((t) => t.handoff && t.status === 'interrupted' && !t.recoveryDismissed)
          // What needs the person's own look first is theirs to continue: the offer stays in the chat.
          if (locked || this.blockedHandoff(chatId)) said = 'A protected assignment was cut short. Look at what it did, then press Continue in the chat.'
          else await this.resumeChat(chatId, { only: mine, agents: [...chat.recovery.agents] })
        }
        if (!said) this.auto.goOn(chat, pressed, room)
        // Nothing was cut in the middle, but it was not over either: the lead takes it up again.
        const now = this.chatNow(chat)
        // A repair the close cut short: whatever it was mending has not been seen to hold.
        const mend = chat.repair?.state === 'paused' && chat.repair.how === 'closed' ? 'A check had found something that does not hold, and it was being repaired when the app closed. Look at that first, and check it again.' : ''
        if (!said && !now.busy && !now.open && !now.held && (now.unread || mend || (newLead && !!chat.handoff) || (chat.goal?.status !== 'active' && now.last && now.last !== 'done'))) this.takeUp(chat, mend)
        // Others are at work: the lead does not wait for them with a report that is there.
        else if (!said && !now.held && now.unread) for (const id of readers) {
          const lead = this.lead(chat)
          if (lead && id === lead.id) this.deliverWaiting(chat, lead)
        }
        return said
      },
      takeUp: (chat) => this.takeUp(chat),
      tellOwed: (chat) => {
        const readers = new Map(this.owedOf(chat).flatMap((t) => { const r = this.leaveOwed(chat, t, false); return r ? [[r.id, r] as const] : [] }))
        for (const r of readers.values()) {
          const dry = this.accounts.limitedUntil(r.id)
          if (!dry) this.deliverWaiting(chat, r)
          else this.takeEntries(chat, r).forEach((w, i, all) => this.holdDry(chat, r, w, dry, i === all.length - 1))
        }
      },
      overdue: () => {
        for (const [, p] of [...this.parked]) if (p.at <= Date.now()) { clearTimeout(p.timer); p.run() }
        for (const [key, at] of [...this.waitDue]) {
          const s = this.sessions.get(key)
          if (s && at <= Date.now()) this.wakeIn(s.chat, s.account, 0)
        }
        this.failover.sweep(this.accounts.accounts.map((a) => a.id))
      },
      dropHeld: (chatId) => {
        for (const [key, p] of [...this.parked]) if (key.startsWith(`${chatId}:`)) { clearTimeout(p.timer); this.parked.delete(key) }
        for (const [key, t] of [...this.waitTimers]) if (key.startsWith(`${chatId}:`)) { clearTimeout(t); this.waitTimers.delete(key); this.waitDue.delete(key) }
      },
      providerName: (a) => PROVIDER_NAMES[a.provider],
      other: (chat) => {
        const lead = this.lead(chat)
        const next = lead && this.pick(chat, { exclude: this.accounts.accounts.filter((a) => a.provider === lead.provider).map((a) => a.id) })
        return next ? { id: next.id, name: next.name } : undefined
      },
      hand: (chat, accountId) => {
        const next = this.accounts.get(accountId)
        const lead = this.lead(chat)
        if (!next?.enabled || !this.accounts.isReady(next.id)) return 'They cannot take it right now. Look at the accounts.'
        const text = lead ? this.session(chat, lead).lastUserText() : ''
        void this.setChatLead(chat.id, next.id, false, undefined, 'refused').then(() => { if (text) this.send({ chatId: chat.id, to: next.id, text }) }).catch((e) => console.error('[ask someone else]', (e as Error).message))
        return undefined
      },
      leaving: async (chat) => {
        const team = this.teamOf(chat).filter((a) => !a.spawned && a.provider !== 'operator' && this.engine.mayUse(chat, a))
        const lead = this.lead(chat)
        const asks = this.chatNow(chat).asks
        const count = (kind: string): number => asks.filter((a) => a.kind === kind).length
        const disk = await fs.promises.statfs(chat.cwd).then((x) => ({ free: x.bavail * x.bsize, need: 5 * 1024 ** 3 }), () => undefined)
        const out = this.host.outside?.() || {}
        return leaveCheck({
          accounts: team.map((a) => {
            const s = this.accounts.supply(a.id)
            const until = this.accounts.limitedUntil(a.id)
            return { id: a.id, name: a.name, signedIn: this.accounts.isReady(a.id), lead: a.id === lead?.id, ...(until || s.state === 'out' ? { out: until || s.until || 0 } : {}) }
          }),
          disk, permission: chat.permission, asks: { questions: count('question'), permissions: count('permission'), signins: count('signin') },
          ...(this.host.demo ? {} : { startsItself: this.settings.launchAtLogin, stays: this.settings.keepRunning }), ...out, clock: jobClock,
        })
      },
      finish: (chat, until, job) => {
        const lead = this.lead(chat)
        if (!lead) return
        const s = this.session(chat, lead)
        // Said in the message itself: the lead has read it there.
        if (this.handedIn.delete(chat.id)) return
        const note = awayNote(until)
        const g = chat.goal
        if (g?.status === 'active') return void (s.busy && !s.nudge(note) && this.hold(chat, lead, { text: note, itemIds: [] }, false))
        if (g?.status === 'paused' || g?.status === 'blocked') return void this.auto.goalAction(chat, 'resume').then(() => this.hold(chat, lead, { text: note, itemIds: [] }, false))
        const text = s.lastUserText().trim()
        if (text) this.auto.finish(chat, { text, doneWhen: 'Everything that was asked for is done and was checked.' }, note, job.cause)
      },
      answer: (ask, answers, how, note) => {
        const open = this.asks.get(ask.requestId)
        open?.session.patch(ask.itemId, { decided: how })
        if (ask.about === 'post') this.respondSocial(ask.requestId, false)
        else if (ask.about === 'parallel') this.respondParallel(ask.requestId, 0)
        else if (ask.about === 'plan' && how === 'default') this.respondPermission(ask.requestId, 'allow')
        else if (open?.kind === 'permission') {
          this.asks.delete(ask.requestId)
          open.resolve({ decision: 'deny', note, auto: true, left: true })
          // Claude reads the words with the refusal. The others are only told no, so they get them as a note.
          if (note && open.session.account.provider !== 'claude') open.session.nudge(note)
        } else this.respondQuestion(ask.requestId, answers)
      },
      tell: (chatId, title, body) => {
        const chat = this.chats.get(chatId)
        if (chat) this.tell(title, body, chat, this.lead(chat)?.id)
      },
      goalAnswered: (chat) => this.auto.userSpoke(chat),
    }
  }

  // ----- "Nothing of your plan expires" (src/main/wishes): the list, and what it does with a chat -----

  /** Checks put a clock and a computer of their own here. */
  wishWith: { now?(): number; loaded?(): boolean } = {}
  private wishesOf?: Wishes
  private hasWishes?: boolean
  /** The chat whose first message the app is sending for a wish right now: it is not the person who writes. */
  private wishing: string | null = null
  private spokeAt = 0
  /** Nothing of it is made for somebody without a list. */
  private anyWishes(): boolean {
    return !!this.wishesOf || (this.hasWishes ??= Wishes.any(this.dataDir))
  }
  /** Nothing about a wish is said on the screen while it is worked on: one line in the morning is enough. */
  private hushed(chat: Chat): boolean {
    return !!chat.wish && !this.wishOf(chat)?.theirs
  }
  private wishOf(chat: Chat): Wish | undefined {
    return this.wishes.list().find((w) => w.id === chat.wish)
  }
  get wishes(): Wishes {
    return (this.wishesOf ??= new Wishes(wishHost({
      hub: this, dataDir: this.dataDir, chats: this.chats, emit: (ev) => this.emit(ev), saveChats: this.saveChats, lead: (chat) => this.lead(chat), session: (chat, a) => this.session(chat, a),
      sessions: () => this.sessions.values(), ledger: (days) => this.usageLedger(days), spokeAt: () => this.spokeAt, outside: () => this.host.outside?.() || {}, closing: () => !!this.closing,
      first: (chat, lead, text, note) => {
        this.hold(chat, lead, { text: `${awayNote(null)}\n\n${note}`, itemIds: [] }, false)
        this.handedIn.add(chat.id)
        this.wishing = chat.id
        try {
          this.send({ chatId: chat.id, to: lead.id, text, goal: { text, doneWhen: 'Everything that was asked for is done, and it was checked as well as it can be here.' } })
        } finally {
          this.wishing = null
        }
        void this.engine.api.jobHandOver(chat.id).finally(() => this.handedIn.delete(chat.id))
      },
      putAside: (chatId, why) => this.putAside(chatId, why),
      trash: this.host.trash,
    })))
  }
  /** Looked at with whether the person is here (src/main/presence.ts). Ends at once while there is no list, or it is off. */
  seeWishes(): Promise<void> {
    return this.anyWishes() ? this.wishes.see() : Promise.resolve()
  }

  /** The app puts the work of a chat aside in the middle, for a while: everything ends as with Stop, and nothing is given up. */
  private async putAside(chatId: string, why: string): Promise<void> {
    const chat = this.chats.get(chatId)
    // Written down first: whatever happens next, nothing starts for it again before there is room.
    if (!chat || !this.engine.rest(chatId, why)) return
    this.auto.rest(chat, why)
    this.dropAsks(chatId)
    const quiet = Symbol('aside')
    this.quiet.set(chatId, quiet)
    const all = this.sessionsOf(chatId)
    try {
      for (const s of all) {
        this.quietWaiting(s)
        this.hands.release(s)
      }
      await Promise.all(all.map((s) => s.stop()))
    } finally {
      if (this.quiet.get(chatId) === quiet) this.quiet.delete(chatId)
    }
    const lead = this.lead(chat)
    if (lead) this.session(chat, lead).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `Put aside for now. ${why} It goes on by itself when there is room again.` })
  }

  /** Chats whose hand-over was said in a message: that message carries the note. */
  private handedIn = new Set<string>()

  /** The lead goes on after a restart, with whatever it had not read yet. */
  private takeUp(chat: Chat, first = ''): void {
    const lead = this.lead(chat)
    if (!lead) return
    const left = this.takeWaiting(chat, lead)
    if (first && chat.repair) chat.repair.how = undefined
    this.session(chat, lead).enqueue({ kind: 'team', text: `${this.catchUp(chat, lead)}<recovery>\nEnsemble was closed before this work was finished, and is open again. Look at what is already done before redoing anything, then carry on from where it stopped.${first && ` ${first}`}${left.text ? ' What follows reached you before that, and you had not read it.' : ''}\n</recovery>\n\n${left.text}`.trimEnd(), origin: { kind: 'peer', name: 'Ensemble' }, itemIds: left.itemIds })
  }

  /** What is going on in a chat at this moment (engine/part.ts), read from what is there. */
  private chatNow(chat: Chat): ChatNow {
    const asks: AskNow[] = []
    for (const [requestId, a] of this.asks) {
      if (a.session.chat.id !== chat.id) continue
      const it = a.session.items.findLast((i) => i.id === a.itemId)
      if (it?.kind !== 'question' && it?.kind !== 'permission' && it?.kind !== 'signin') continue
      asks.push({
        requestId, itemId: it.id, agentId: a.session.account.id, taskId: a.session.currentTaskId, kind: it.kind, at: it.ts,
        what: it.kind === 'question' ? it.questions.map((q) => q.question).join(' ') : it.kind === 'permission' ? permissionWords(it) : `Sign in to ${it.site}`,
        ...(a.kind === 'social' ? { about: 'post' as const } : a.kind === 'parallel' ? { about: 'parallel' as const } : it.kind === 'permission' && it.toolName === 'ExitPlanMode' ? { about: 'plan' as const } : {}),
        ...(it.kind === 'question' ? { questions: it.questions } : {}),
      })
    }
    const sessions = this.sessionsOf(chat.id)
    const asking = new Set(asks.map((a) => a.agentId))
    let gathering = false
    let held = false
    for (const s of sessions) {
      const due = this.waitDue.get(s.key)
      if (due === undefined || !(this.waiting.get(s.key) || []).length) continue
      // What gathers for a few seconds before it is read is on its way.
      if (due - Date.now() > this.wait(GATHER_MS) + pace.wait(1000) || this.accounts.limitedUntil(s.account.id) || this.engine.waits(chat.id)) held = true
      else gathering = true
    }
    const tasks = this.tasksOf(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
    if (tasks.some((t) => t.parkedUntil)) held = true
    const open = tasks.some((t) => !t.parkedUntil && !t.waitingOn?.length)
    const lead = this.lead(chat)
    const rows = lead ? this.sessions.get(`${chat.id}:${lead.id}`)?.items || [] : []
    const last = rows.findLast((i) => i.kind === 'turn')
    const bad = last?.kind === 'turn' && last.status === 'error' ? rows.findLast((i) => i.kind === 'notice' && i.level === 'error') : undefined
    const refills = [...tasks.map((t) => t.parkedUntil), ...this.teamOf(chat).filter((a) => !a.spawned && this.engine.mayUse(chat, a)).map((a) => this.accounts.limitedUntil(a.id))].filter((t): t is number => !!t)
    return {
      busy: gathering || sessions.some((s) => (s.busy || s.state.queued > 0) && !asking.has(s.account.id)),
      asks, held, open: open || (tasks.length > 0 && !held),
      refill: refills.length ? Math.min(...refills) : undefined,
      commands: sessions.some((s) => this.own.waits(s.key)),
      repairing: this.repairs.busy(chat.id),
      cut: !!chat.recovery?.tasks.length,
      unread: !!lead && this.waitDue.get(`${chat.id}:${lead.id}`) === undefined && (this.waiting.get(`${chat.id}:${lead.id}`) || []).length > 0,
      owed: this.owedOf(chat).length,
      last: last?.kind === 'turn' ? last.status : undefined,
      error: bad?.kind === 'notice' ? bad.text : undefined,
    }
  }

  /** "You decide" (you-decide.ts): questions in this chat that can be changed later are answered by the app, and listed. */
  setYouDecide(chatId: string, on: boolean): Chat {
    const chat = this.need(chatId)
    // Nobody watches those, and what they may do is settled when they are made.
    if (chat.watchId || !!chat.youDecide === on) return chat
    if (on) {
      chat.youDecide = true
      delete chat.asksAgain
    } else {
      delete chat.youDecide
      chat.asksAgain = true
    }
    this.saveChats()
    this.emit({ type: 'chat', chat })
    if (on) this.engine.asked(chatId)
    // Those at work hear it now, the others with their next turn. The scripted team reads its turns word for word.
    if (!this.host.demo || this.contextInDemo) for (const s of this.sessionsOf(chatId)) if (s.busy && !s.account.spawned?.parallel) s.nudge(this.decide.note(chat))
    return chat
  }

  private readonly decide = new YouDecide({
    set: (chat, on) => void this.setYouDecide(chat.id, on),
    lead: (chat) => this.lead(chat),
    asides: (chatId) => this.engine.jobOf(chatId)?.asides || [],
    aside: (chatId, aside) => this.engine.aside(chatId, aside),
    wake: (chatId, agentId, text) => this.engine.host.wake({ chatId, agentId }, text),
    judge: (system, prompt) => this.host.demo ? Promise.resolve('') : this.askLight(system, prompt, { model: 'sonnet', timeoutMs: 45_000 }),
  })

  private closing?: Promise<void>

  dispose(): Promise<void> {
    // Both window closure and app shutdown may request disposal.
    return this.closing ??= this.closeHub()
  }

  private async closeHub(): Promise<void> {
    this.wishesOf?.dispose()
    // First: what is stopped from here on was stopped by closing the app, not by the person.
    this.engine.dispose()
    // A command with a key ends with the app, and what it wrote is still looked through.
    const keyed = this.keys.now?.dispose()
    this.studies.close()
    this.side.dispose()
    this.dropAsks()
    this.asides.dispose()
    this.warm.stop()
    this.away.dispose()
    this.spare.drop()
    for (const s of this.sessions.values()) {
      const task = s.currentTaskId ? this.findTask(s.chat.id, s.currentTaskId) : undefined
      if (task) {
        this.countWork(task, s)
        this.saveWork(task)
      }
      s.closeForApp()
    }
    // Save pending messages before waiting for the database to stop.
    try { this.flushBeforeUpdate() } catch (error) { console.error('Saving before shutdown failed', error) }
    this.things.dispose()
    await this.results.dispose()
    await this.copies.dispose()
    await this.diskOf?.dispose()
    await this.recordsOf?.then((r) => r.close(), () => undefined)
    await this.storage.dispose()
    await this.pace.log.settled()
    this.standings.dispose()
    await this.operator.dispose()
    this.auto.dispose()
    this.repairs.dispose()
    this.guard.dispose()
    this.fullAccess.flush()
    this.reviewer.dispose()
    this.watches.dispose()
    this.buttons.dispose()
    await keyed
    this.stay.dispose()
    this.own.dispose()
    this.nowRunning.dispose()
    this.clockwork.dispose()
    this.resources.dispose()
    this.failover.dispose()
    this.map.close()
    this.beside?.close()
    this.docs.close()
    this.everything?.close()
    this.times.flush()
    if (this.renewTimer) clearInterval(this.renewTimer)
    this.connectors.cancelSignIn()
    void this.connectors.colab.close()
    if (this.timer) clearInterval(this.timer)
    for (const t of this.waitTimers.values()) clearTimeout(t)
    for (const p of this.parked.values()) clearTimeout(p.timer)
    for (const t of this.sweeps.values()) clearTimeout(t)
    // Notes that were due are written now rather than lost.
    for (const [id, t] of this.noteTimers) {
      clearTimeout(t)
      const c = this.chats.get(id)
      if (c) {
        try {
          this.writeChatNote(c)
        } catch {
          /* the app is closing */
        }
      }
    }
    this.waitTimers.clear()
    this.saveRunning.flush()
    this.saveChats.flush()
    this.taskWrites.flush()
    this.handoffStore.disk.whole()
    // The trace's last lines reach the disk before the app goes.
    await this.tracer.flush().catch(() => undefined)
    for (const s of this.sessions.values()) s.dispose()
    this.undoKept?.dispose()
    void this.whyKept?.then((w) => w.close())
    this.hands.dispose()
    await this.vault?.close()
    this.vault = null
    await this.history.close()
    this.accounts.dispose()
    this.toolServer.stop()
    this.rooms.dispose()
    await this.duo.dispose()
    this.remote.dispose()
  }
}

/** A note count as the briefing gives it: rounded down to the hundred above 100, so it rarely changes. */
export function roundNotes(n: number): number {
  return n > 100 ? Math.floor(n / 100) * 100 : n
}
