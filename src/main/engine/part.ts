import type { JoinedFile } from '@shared/joins'
import type { Aside, Check, Job, JobCall, JobReply, Rights, RoomView, Run, RunCall, RunsCall, RunView } from '@shared/job'
import type { Shape } from '@shared/shape'
import type { TaskProfile } from '@shared/taskfit'
import type { Evidence, EvidenceRef } from '@shared/trace'
import type { Account, Chat, Item, PermissionDecision, QuestionSpec, Task, TaskWorktree } from '@shared/types'
import type { AgentRuntime, PermissionAsk, RuntimeEvent, ToolGate, ToolOutput } from '../providers/types'
import type { AgentSession, Pending, TurnEnd } from '../session'
import type { createWorktree } from '../worktrees'

// What the engine is made of. A part is an object with the hooks it needs; the engine asks them in the order they are
// plugged in (engine.use). Nothing here is called while the engine is off.

/** Someone's agent in a chat. */
export interface Who { chatId: string; agentId: string }

/** Something an agent asks the person, still open. */
export interface AskNow {
  requestId: string; itemId: string; agentId: string; taskId?: string; kind: 'question' | 'permission' | 'signin'; what: string; questions?: QuestionSpec[]; at: number
  /** 'plan': a plan to approve. 'post': what goes out in the person's name. 'parallel': how many work side by side. */
  about?: 'plan' | 'post' | 'parallel'
}

/** What is going on in a chat at this moment, read from what is there. */
export interface ChatNow {
  /** An agent is at work, or about to be: not one that only waits for an answer. */
  busy: boolean
  asks: AskNow[]
  /** Tasks that are running or lined up, and can go on: not those that wait for allowance or a provider. */
  open: boolean
  /** Something waits for allowance, or for a provider that does not answer. */
  held: boolean
  /** When the first account the chat may use refills. */
  refill?: number
  /** A command an agent started itself still runs. */
  commands: boolean
  /** What a check found missing is being put right. */
  repairing: boolean
  /** Work the last close cut short has not gone on. */
  cut: boolean
  /** The lead has something it was left and has not read, and nothing brings it to them by itself. */
  unread: boolean
  /** Finished parts of the job whose report nobody has read yet in a reply that ended well. */
  owed: number
  /** How the lead's last reply ended. */
  last?: 'done' | 'interrupted' | 'error'
  error?: string
}

/** What the engine can ask of the app. The hub gives it (hub.ts, "the engine"). */
export interface EngineHost {
  dataDir: string
  demo: boolean
  emit(ev: import('@shared/job').JobEvent): void
  chat(id: string): Chat | undefined
  chats(): Iterable<Chat>
  lead(chat: Chat): Account | null
  account(id: string): Account | undefined
  /** The account an agent works on; an account is its own. */
  baseOf(id: string): string
  tasks(chatId: string): Task[]
  /** The chat's rights as they are now. */
  rights(chat: Chat): Rights
  /** Tasks the last close of the app cut short, still waiting to be picked up. */
  cut(chat: Chat): string[]
  /** How many agents are at work, over all chats. */
  atWork(): number
  /**
   * The open tasks of a chat in which nothing goes on: nobody writes or is about to, nothing is held for allowance, no
   * question is open, no command of an agent's own runs. null: something does.
   */
  idle(chat: Chat): Task[] | null
  /** Whether the agent is in the middle of a reply. */
  busy(who: Who): boolean

  /**
   * Wakes an agent, or lines it up behind the reply under way. With `taskId` the reply belongs to that task, which
   * stays open meanwhile. False: it is not to be woken (stopped, gone, or the job may not go on).
   */
  wake(who: Who, text: string, more?: { taskId?: string; cause?: string[] }): boolean
  /** The shape that proved better for this person's work of its kind (src/main/tuner.ts), or the same. */
  tuned?(chat: Chat, text: string, shape: import('@shared/shape').Shape): import('@shared/shape').Shape
  /** One quiet line in the agent's transcript. */
  notice(who: Who, text: string, level?: 'info' | 'warn'): void
  /** Asks the person exactly as the agent's own shell would, Full access and its second model included. */
  ask(who: Who, ask: PermissionAsk): Promise<{ decision: PermissionDecision; note?: string }>
  /** Set in a chat nobody is watching: every command goes through its `check` first, as a shell does. */
  gate(who: Who): ToolGate | undefined
  /**
   * What a command would really touch, before it runs: a sentence when it may not. The person may be asked for it
   * (src/shared/reach.ts).
   */
  reach?(who: Who, command: string, cwd: string): Promise<string | null | undefined>
  /**
   * The keys a command needs from the app's safe, by name, once the person allowed this chat to use them for it; or why
   * not. `asked`: they saw the command and said yes. Null: it needs none (src/main/keys).
   */
  keys?(who: Who, o: { command: string; names?: unknown; what: string; signal: AbortSignal }): Promise<{ names: string[]; asked: boolean } | { no: string } | null>
  /** The app itself runs a command that was given keys, and knows what became of it. */
  keyed?: { start(o: { chatId: string; names: string[]; dir: string; command: string; cwd: string; shell: import('./keeper').Shell; over(): void }): Promise<void>; life(dir: string): import('./keeper').Life }
  /** A command is over: what the app adds for the agent, or '' (src/main/after-step.ts). */
  after?(who: Who, call: { command: string; cwd: string; output: string; failed: boolean }): Promise<string>
  /** Tries out in a copy which change broke this check, and when the chat's record last saw it pass (src/main/culprit). */
  hunt?(who: Who, what: { command: string; cwd: string }, signal?: AbortSignal): Promise<import('@shared/culprit').Culprit | { no: string }>
  passedBefore?(who: Who, command: string): Promise<number | undefined>
  /** What the agent's row says it waits for, and since when, or nothing. */
  waitsFor(who: Who, what: { what: string; since: number }[]): void
  /** The agent's running program, for what only it can do (Codex's `command/exec`). */
  runtime(who: Who): AgentRuntime | null

  /** Puts a queued task in front of its owner. Asks holdTask() again first. */
  begin(chatId: string, taskId: string, note?: string): void
  /** Starts what was lined up behind a finished task. Asks holdNext() again first. */
  next(chatId: string, taskId: string): void
  /** Sends a finished task back to its author, in their own copy. */
  sendBack(chatId: string, taskId: string, what: string, up?: boolean): Promise<{ ok: boolean; error?: string }>
  /** The checks the app ran itself on a finished task's work say it holds, or that it does not. */
  proven(task: Task, ok: boolean): void
  /** Somebody as good as the task's owner with nothing to do. */
  free(chat: Chat, task: Task): string | undefined
  /** Gives a task that has not begun to somebody else, and says so. */
  moveTo(task: Task, agentId: string): boolean
  /**
   * Brings files into the chat's folder by the app's own hand: a moment of the line of time, with a way back. `work`
   * answers with the files it brought, as full paths, or null.
   */
  bringIn(chat: Pick<Chat, 'id' | 'cwd'>, about: { task: string; agent: string }, work: () => Promise<string[] | null>): Promise<string[] | null>
  /** Alone in the project a folder belongs to (src/main/folder-line.ts). */
  alone<T>(dir: string, who: string, work: () => Promise<T>): Promise<T>
  /** The app joined two changes in one place by itself: kept to look at. Answers with what it is known by. */
  joins?(chatId: string, files: JoinedFile[]): string | undefined
  /** Whether what this task brought in since then is a moment in the line of time. */
  noted(chatId: string, task: string, since: number): Promise<boolean>
  /** Tasks of this chat may work in copies: not switched off, and somebody watches. */
  copies(chat: Chat): boolean
  /** Copies of such folders that are no task's: they count as used too. */
  besides?(): TaskWorktree[]
  /** Writes a changed task down (its work copy, for example). */
  saveTask(task: Task): boolean

  /** A fresh conversation that knows nothing of the chat. */
  judge(system: string, prompt: string, o?: { model?: string; cwd?: string; signal?: AbortSignal; account?: Account }): Promise<string>
  /** The app's own record of what a task ran and looked at. */
  evidence(chatId: string, ref: EvidenceRef): Promise<Evidence>
  /** What the chat has to show: opening a page and looking at it. */
  results(): import('../preview/results').Results
  /** Asked before anything big is written, and where temporary things go. */
  storage(): import('../storage/storage').Storage
  /** How long commands take in a project. */
  times(): import('../command-times').CommandTimes | null
  /** The chat's rows of an agent. */
  rows(who: Who): Item[]

  // Going on, and the person who left (resume.ts).
  now(chat: Chat): ChatNow
  /** The access changed: the programs that run are told. */
  relevel(chatId: string): void
  /** The app's own "restart to update" ended it last time. */
  updating(): boolean
  /** The computer was started after this moment. */
  bootedAfter(at: number): boolean
  /** Picks up what the last close cut short of these tasks, and a goal. Words: it needs the person. `room`: a wish goes on. */
  resume(chatId: string, tasks: string[], pressed: boolean, room?: boolean): Promise<string>
  /** The lead goes on, with what it had not read yet. */
  takeUp(chat: Chat): void
  /** Finished parts nobody has read about, and nothing on its way to change that: their readers are told now. */
  tellOwed(chat: Chat): void
  /** "Take it" for work that is not joined here: a wish from the person's list, in a copy of its own (src/main/wishes). */
  take?(chatId: string): Promise<JobReply | undefined>
  /** Timers that fell due while the computer slept. */
  overdue(): void
  /** What waits for allowance or a provider in a chat that was stopped is not sent any more. */
  dropHeld(chatId: string): void
  providerName(a: Account): string
  /** Who else could lead, of another provider first. Only named: nothing is sent to them. */
  other(chat: Chat): { id: string; name: string } | undefined
  /** The person asked somebody else: they lead, and get the last request. Words: it was not possible. */
  hand(chat: Chat, accountId: string): string | undefined
  leaving(chat: Chat): Promise<Check[]>
  /** The work is to be finished with nobody here: the lead is told, and sent back until it is. */
  finish(chat: Chat, until: number | null, job: Job): void
  /** Ends an open question with an answer of the app's own, marked as such. A plan is the only OK it may give. */
  answer(ask: AskNow, answers: Record<string, string> | null, how: Aside['how'], note?: string): void
  tell(chatId: string, title: string, body: string): void
  /** The person answered what a goal had stopped for: it goes on, and these words go ahead of the answer. */
  goalAnswered(chat: Chat): string
}

/** The hooks. Each is optional. Where something comes back, the first part with an answer decides. */
export interface EnginePart {
  /** The jobs are read; accounts and chats are known. Nothing has been started yet. */
  start?(): void | Promise<void>
  /** The computer woke from sleep. */
  woke?(): void
  /** The app closes: write down what is not yet, end nothing. */
  dispose?(): void

  /** The job was stopped, and that is on disk. End everything of it now. */
  stopped?(job: Job): void
  /** A wish was put aside in the middle, and that is on disk. Its commands end; it goes on another time. */
  rested?(job: Job): void
  /** One agent of the chat was stopped (not the lead): only what is theirs ends. */
  agentStopped?(who: Who): void
  /** The chat goes. Its jobs are stopped and still readable. */
  forget?(chatId: string): void

  /** The job changed, and that is written down. */
  jobChanged?(job: Job): void
  /** A task was made or changed, and that is written down. */
  task?(task: Task, job: Job | null): void
  /** A task is about to be put in front of its owner. True: not now; the part calls host.begin() later. */
  holdTask?(task: Task, job: Job | null, note?: string): boolean
  /** A task is done and others wait for it. True: not yet; the part calls host.next() later. */
  holdNext?(task: Task, job: Job | null): boolean
  /** Where a task's own copy is made from. */
  copyFrom?(chat: Chat, task: Task, job: Job | null): Partial<Parameters<typeof createWorktree>[0]> | undefined
  /** A folder without git: whether this task may have a copy of it all the same. */
  mayCopy?(chat: Chat, task: Task): boolean
  /** Makes that copy. Words: there is none, and why. */
  ownCopy?(chat: Chat, task: Task): Promise<TaskWorktree | string>
  /** The person presses Merge on one task. A sentence: not on its own. */
  holdMerge?(task: Task, job: Job | null): string | undefined
  /** Folders that are in use and not to be cleaned up. */
  folders?(): { dir: string; why: string }[]

  /** Everything an agent's program reports, before it is shown. */
  step?(session: AgentSession, ev: RuntimeEvent): void
  /** A reply starts. */
  turnStart?(session: AgentSession, pending: Pending, job: Job | null): void
  /**
   * A reply ended, before its task is settled. True: the work goes on (a command still runs, the agent was asked
   * "Is this finished?"), so the task stays open and nobody is told that it is over. For a reply that was stopped the
   * answer does not count.
   */
  turnEnd?(session: AgentSession, pending: Pending, ev: TurnEnd, job: Job | null): boolean
  /** A reply failed for no fault of the work. When it is tried again; until then the work is kept. */
  failed?(session: AgentSession, pending: Pending, ev: TurnEnd, job: Job | null): { at: number; why: string } | undefined
  /** An agent's own shell is about to run a command. Words: it is turned away with them. */
  shell?(session: AgentSession, call: { command: string; background: boolean; timeoutMs?: number }): string | undefined

  /** How many agents may be at work at once over all chats, when less than the chat's own limit. */
  agents?(chat: Chat): number | undefined
  /** Something still runs that the computer has to stay awake for. */
  awake?(): boolean
}

type Answer = Promise<string | ToolOutput>

/** Part A, the engine room. */
export interface RunsPart extends EnginePart {
  /** The agents' tools. */
  run(session: AgentSession, call: RunCall, signal?: AbortSignal): Answer
  runs(session: AgentSession, call: RunsCall): Answer
  /** For the other parts: a command of the app's own (a check before a join), and its end. */
  check(job: Job, call: { command: string; cwd: string; what: string }, signal?: AbortSignal): Promise<{ run: Run; tail: string }>
  get(runId: string): Run | null
  /** Whether the agent may be given the tools at all: only where it may use a shell. */
  offered(session: AgentSession): boolean
  /** Tasks of the chat wait for a free place on this computer. */
  lined(chatId: string): boolean
  /** The last lines of what it said. */
  tail?(runId: string): string
  /** How many of a job's commands are not over. */
  open(jobId: string): number
  /** A command ended, and its agent is still to hear so. */
  owed?(jobId: string): boolean
  room(): RoomView
  /** Why nothing heavy should start beside the work now. */
  crowded?(): string | undefined
  /** Everything of a chat that is not over, for the window's list. */
  list(chatId: string): { run: RunView; held: boolean; why?: string; usual?: { mid: number; hi: number; atLeast?: boolean } }[]
  /** Its agent goes on without waiting for it. */
  pass(runId: string): boolean
  stop(runId: string): JobReply<RunView>
  first(runId: string): JobReply<RunView>
  watch(runId: string, on: boolean): JobReply<{ text: string; at: number }>
}

/** Part C, one result. */
export interface JoinPart extends EnginePart {
  /** The commands that prove a joined state of this job. */
  proofs(job: Job): string[]
  /** "Take it": puts the result on the person's branch. */
  take(job: Job): Promise<JobReply>
  /** Several are about to work in this chat: what takes long is made ready. */
  warm(chat: Chat): void
  /** A folder without git whose tasks get copies all the same. */
  gives(chat: Chat): boolean
  /** One copy of a folder without git, by the person's own press: into the folder, or away. */
  bringOne(task: Task): Promise<{ ok: boolean; error?: string; conflicts?: string[] }>
  dropOne(task: Task): Promise<{ ok: boolean; error?: string }>
  /** The same for work that is no task's (a wish): a copy of what the folder holds now, into the folder, or away. */
  sideCopy(folder: string, about: { id: string; title: string }): Promise<TaskWorktree | string>
  bringCopy(wt: TaskWorktree, into: { id: string; cwd: string }, about: { task: string; agent: string; title: string }): Promise<{ ok: true; sha?: string } | { ok: false; error: string; conflicts?: string[] }>
  dropCopy(wt: TaskWorktree, bin?: (at: string) => Promise<void>): Promise<boolean>
}

/** Who does what (lead.ts). */
export interface LeadPart extends EnginePart {
  /** The person asked for something: the shape it gets. */
  asked(chat: Chat, text: string, read: TaskProfile, room: number): Shape
  /** Somebody hands work on. Words: not now, and why. `after`: behind these tasks. */
  give(chat: Chat, from: Account, work: { title: string; brief: string; to: string }, started?: boolean): { no?: string; after?: string[] }
  /** The lead was told to spare its own allowance: this one may have the whole of it. */
  spared(chatId: string, mate: string): void
  /** Who has worked on these files in this chat. */
  knows(chatId: string, text: string): string | undefined
  /** The person writes while others are at work: a note on who has what, or nothing. */
  underway(chat: Chat): string
  /** What the app knows and the brief does not say. */
  brief(task: Task, job: Job | null): string
}

/** Part D, proof. */
export interface ProofPart extends EnginePart {
  /** The agents' `job` tool. */
  job(session: AgentSession, call: JobCall): Answer
  setPoint(job: Job, point: { id?: string; text?: string; proven?: boolean }): JobReply
  /** Part C joined something: points that covered these files are open again. */
  joined(job: Job, taskId: string, files: string[] | null): void
}

/** Part B's own: going on after a restart, and the person who left. */
export interface AwayPart extends EnginePart {
  /** The accounts have been looked at after the start. */
  signedIn(): void
  /** True: not yet. The job waits to go on after a restart, or the person can still say not now. */
  holds(job: Job): boolean
  /** The person wrote in the chat. */
  spoke(chatId: string): void
  /** A goal was set. */
  goal(chat: Chat): void
  /** An agent asks the person something. */
  asked(chatId: string): void
  /** The person allowed something from the list: the next request is shown to them, whatever the chat is set to. */
  lets(chatId: string): boolean
  check(chatId: string): Promise<Check[]>
  pause(job: Job): Promise<JobReply>
  askOther(job: Job): Promise<JobReply>
  handOver(job: Job, until: number | null): Promise<JobReply>
  handBack(job: Job): Promise<JobReply>
  resume(job: Job): Promise<JobReply>
  /** Reads now where it stands, not at the next beat. */
  fresh(job: Job): void
  rest(job: Job, why: string): boolean
  goOnAtRest(job: Job): Promise<boolean>
  answer(job: Job, itemId: string, answer: string): Promise<JobReply>
}
