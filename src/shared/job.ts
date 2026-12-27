// A job: one request of the person, from the first message to the result they take (10.0). It lives in
// `<data>/jobs/<id>/` (src/main/engine/jobs.ts) and holds no copy of anything: tasks stay in tasks.json, messages in
// the transcript. What a job may do in each state, and with which rights, is decided here and nowhere else.
import type { PermissionLevel } from './types'

export type JobState = 'working' | 'waiting' | 'paused' | 'ready' | 'taken' | 'stopped'

export interface Rights {
  permission: PermissionLevel
  /** The accounts of the team, never agents started in the chat: those count as the account they work on. */
  accounts: string[]
  folder: string
}

export interface Waits {
  /** 'start': the app was closed or restarted, and it goes on by itself at `until` unless the person says not now. */
  on: 'command' | 'refill' | 'outage' | 'person' | 'room' | 'start'
  /** One plain sentence. */
  what: string
  /** When it is looked at again. */
  until?: number
  /** A provider refused, is down or blocked its account: who else could be asked. Only the person's press does it. */
  other?: { id: string; name: string }
}

/** One line of the check before the person leaves (engine/leave-check.ts). */
export interface Check {
  id: string
  ok: boolean
  /** One plain sentence. */
  says: string
  /** The button that puts it right, when there is one. */
  fix?: { label: string; does: string }
}

export interface Job {
  v: 1
  id: string
  chatId: string
  /** Ids of the person's messages it is there for. */
  cause: string[]
  title: string
  createdAt: number
  endedAt?: number
  state: JobState
  waiting?: Waits
  /** Plain words: why it is paused or stopped. */
  why?: string
  /** A wish from the person's list (src/shared/wishes.ts): worked on only with allowance that would run out unused. */
  spare?: true
  /** Paused by the app itself in the middle of a wish. Only then may the app go on with it as well: the list is the person's OK. */
  rest?: true
  /** The person handed it over. */
  away?: { since: number; until?: number; checked: Check[] }
  /** As they were at its start. They may only shrink. What holds at a moment is rightsNow(). */
  rights: Rights
  limits: { usd?: number; until?: number }
  /** Ids only. */
  tasks: string[]
  runs: string[]
  points: Point[]
  parts: Part[]
  /** Questions set aside, or answered by a default. */
  asides: Aside[]
  result?: { branch: string; copy: string; from: string; base: string; sha: string }
  /** Times it went on after a restart, to stop a crash loop. `step`: what `did` was then. */
  starts: { at: number; step: number; crash?: true }[]
  /** Counts finished steps of work, noted now and then. */
  did?: number
  /** What it came through, a line each, and every time the person gave it more access. The last 60. */
  log?: JobLine[]
}

/** `look`: two changes the app joined, to be looked at (src/shared/joins.ts). */
export interface JobLine { at: number; text: string; look?: string }

export interface Run {
  id: string
  jobId: string
  /** Who is woken when it ends. */
  by: string
  taskId?: string
  command: string
  cwd: string
  what: string
  state: 'queued' | 'running' | 'ended' | 'stopped' | 'lost'
  size: 'light' | 'heavy'
  /** Safe to run twice, said by the agent. */
  again: boolean
  /** The keys of the app's safe it is given, by name (src/main/keys). The app runs such a command itself, and it ends with the app. */
  keys?: string[]
  sandbox?: 'codex'
  pid?: number
  /** When the process was born: tells a reused pid from ours. */
  born?: number
  queuedAt: number
  startedAt?: number
  endedAt?: number
  code?: number
  told?: boolean
}

export interface Point {
  id: string
  text: string
  by: 'person' | 'agent'
  state: 'open' | 'claimed' | 'proven' | 'failed' | 'unchecked'
  proof?: { kind: 'run' | 'page' | 'file' | 'source' | 'person'; ref: string; at: number; sha?: string }
  checker?: string
  note?: string
}

export interface Part {
  taskId: string
  branch: string
  state: 'open' | 'queued' | 'checking' | 'joined' | 'clash' | 'failed'
  sha?: string
  files?: string[]
  owner?: string
}

export interface Aside {
  at: number
  question: string
  answer?: string
  /** Why it was that, or why it waits, in a few words. */
  why?: string
  how: 'default' | 'set-aside'
  taskId?: string
  itemId: string
  /** 'fork': a choice the team made while it worked, which nobody had to answer. */
  kind?: 'question' | 'permission' | 'signin' | 'fork' | 'plan'
  /** What there was to choose from. */
  options?: string[]
  /** The person has answered it since. */
  said?: true
}

// ───────────── states ─────────────

/** 'engine': the app itself, from facts. An agent never moves a job: what it says is only ever a claim. */
export type Mover = 'person' | 'engine'

/**
 * Every change of state there is, and who may make it. What is not here is not allowed.
 * Paused is left by the person's Resume only, ready by "Take it" or a new message only, taken and stopped never.
 * One exception, in refusal(): a wish the app itself put aside (Job.rest) may be gone on with by the app.
 */
export const MOVES: Record<JobState, Partial<Record<JobState, readonly Mover[]>>> = {
  working: { waiting: ['engine'], ready: ['engine'], paused: ['person', 'engine'], stopped: ['person', 'engine'] },
  waiting: { waiting: ['engine'], working: ['person', 'engine'], ready: ['engine'], paused: ['person', 'engine'], stopped: ['person', 'engine'] },
  paused: { working: ['person'], stopped: ['person', 'engine'] },
  ready: { working: ['person'], taken: ['person'], stopped: ['person', 'engine'] },
  taken: {},
  stopped: {},
}

export const isOver = (state: JobState): boolean => state === 'taken' || state === 'stopped'
/** Whether anything new may start for it: a reply, a task, a command, a join. */
export const mayStart = (state: JobState): boolean => state === 'working' || state === 'waiting'

const NAMES: Record<JobState, string> = { working: 'being worked on', waiting: 'waiting', paused: 'paused', ready: 'ready to look at', taken: 'taken', stopped: 'stopped' }

/** Why a change of state is not allowed, or null when it is. `rest`: the app itself put it aside (Job.rest). */
export function refusal(from: JobState, to: JobState, who: Mover, rest = false): string | null {
  const may = MOVES[from][to]
  if (may?.includes(who) || (rest && from === 'paused' && to === 'working')) return null
  if (isOver(from)) return `This job is ${NAMES[from]}. Nothing changes it any more.`
  if (may) return `Only ${may[0] === 'person' ? 'the person' : 'the app'} can do that while the job is ${NAMES[from]}.`
  return `A job that is ${NAMES[from]} cannot become ${NAMES[to]}.`
}

/** What still keeps a job from being ready, as one plain sentence, or null. The counts come from the task list and the runs. */
export function notReady(job: Pick<Job, 'points' | 'parts'>, open: { tasks: number; runs: number; repairs?: boolean }): string | null {
  const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`
  if (open.tasks) return `${n(open.tasks, 'task is', 'tasks are')} not finished.`
  if (open.runs) return `${n(open.runs, 'command is', 'commands are')} still running.`
  if (open.repairs) return 'What was found missing is being put right.'
  const parts = job.parts.filter((p) => p.state !== 'joined').length
  if (parts) return `${n(parts, 'part is', 'parts are')} not in the result yet.`
  const points = job.points.filter((p) => p.state !== 'proven' && p.state !== 'unchecked').length
  return points ? `${n(points, 'point is', 'points are')} not proven yet.` : null
}

// ───────────── rights ─────────────

const LEVELS: readonly PermissionLevel[] = ['ask', 'edits', 'auto', 'full']
/** The lower of the two. A level nobody knows counts as the lowest. */
export const lowerLevel = (a: PermissionLevel, b: PermissionLevel): PermissionLevel =>
  LEVELS[Math.max(0, Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b)))]

/** A full path without its last slash, comparable. Drives and shares ignore case, as Windows does. */
const plain = (p: string): string => {
  const s = p.replace(/\\/g, '/').replace(/(?<=[^/])\/+$/, '')
  return /^([a-z]:|\/\/)/i.test(s) ? s.toLowerCase() : s
}
const within = (inner: string, outer: string): boolean => {
  const [i, o] = [plain(inner), plain(outer)]
  return !!o && (i === o || i.startsWith(o.endsWith('/') ? o : `${o}/`))
}

/**
 * What a job may do at this moment: the lower of its rights at the start and the chat's now. Asked before every start,
 * wake, takeover, retry and join. A sentence instead of rights: nothing may start at all.
 * Both folders are full paths, without `..` in them.
 */
export function rightsNow(start: Rights, now: Rights): Rights | string {
  const folder = within(now.folder, start.folder) ? now.folder : within(start.folder, now.folder) ? start.folder : null
  if (!folder) return 'The chat works in another folder now than when this job began.'
  const accounts = start.accounts.filter((id) => now.accounts.includes(id))
  if (!accounts.length) return 'None of the accounts this job began with is on the team now.'
  return { permission: lowerLevel(start.permission, now.permission), accounts, folder }
}

// ───────────── what the window and the agents get ─────────────

/** A job as the window sees it: at most once a second. */
export interface JobView {
  id: string
  chatId: string
  title: string
  state: JobState
  waiting?: Waits
  why?: string
  /** Paused by the app for a while: it goes on by itself. */
  rest?: true
  createdAt: number
  endedAt?: number
  away?: Job['away']
  points: Point[]
  parts: Part[]
  asides: Aside[]
  tasks: string[]
  runs: string[]
  /** Whether there is one joined result to take. */
  result?: { branch: string; from: string }
  /** How often it went on after a restart. */
  restarts: number
  /** Its record cannot be written: a sentence for the person. */
  unsaved?: string
  /** What it came through, a line each. */
  log: JobLine[]
}

/** Said while a job's record cannot be written for a long time. */
export const UNSAVED = 'This work cannot be written down: its drive is full, not there, or another program holds it. Nothing new starts until that works again, then it goes on by itself.'

export function jobView(j: Job): JobView {
  const { id, chatId, title, state, waiting, why, rest, createdAt, endedAt, away, points, parts, asides, tasks, runs } = j
  return { id, chatId, title, state, waiting, why, ...(rest ? { rest } : {}), createdAt, endedAt, away, points, parts, asides, tasks, runs, result: j.result && { branch: j.result.branch, from: j.result.from }, restarts: j.starts.length, log: j.log || [] }
}

/** A command as the window sees it. */
export type RunView = Omit<Run, 'pid' | 'born' | 'told'> & { chatId: string; /** Its place in the line, while it is queued. */ place?: number }

/** What the whole computer is doing for all chats. */
export interface RoomView {
  running: number
  queued: number
  /** Why nothing new starts, when something waits. */
  why?: string
}

export type JobEvent =
  /** The chat's job changed. null: it has none any more. */
  | { type: 'job'; chatId: string; job: JobView | null }
  | { type: 'run'; chatId: string; run: RunView }
  /** New output of a command, only while someone looks at it (runLook). `at`: how many bytes came before. */
  | { type: 'run-out'; chatId: string; id: string; text: string; at: number }
  | { type: 'room'; room: RoomView }

/** What a press in the window comes back with. `why` is one plain sentence for the person. */
export type JobReply<T = undefined> = { ok: true; value: T } | { ok: false; why: string }

/** The window's calls (EnsembleApi). */
export interface JobApi {
  /** The chat's job: the open one, else the last. */
  jobOf(chatId: string): Promise<JobView | null>
  /** What could stop it while nobody is here. Only what needs a look has `ok: false`. */
  jobCheck(chatId: string): Promise<Check[]>
  /** With a chat's id its open job is meant, made now if there is none. */
  jobHandOver(jobOrChatId: string, until?: number | null): Promise<JobReply<JobView>>
  jobHandBack(jobId: string): Promise<JobReply<JobView>>
  /** Goes on: from paused, or at once instead of in a minute. */
  jobResume(jobId: string): Promise<JobReply<JobView>>
  /** "Not now", after a restart. */
  jobPause(jobId: string): Promise<JobReply<JobView>>
  /** "Ask someone else": the one in `waiting.other` leads from here, and is given the request. */
  jobAskOther(jobId: string): Promise<JobReply<JobView>>
  jobStop(jobId: string): Promise<JobReply<JobView>>
  jobTake(jobId: string): Promise<JobReply<JobView>>
  /** Adds a point (no id), changes its words, says yes to it (`proven`) or takes it away (`text: ''`). */
  jobSetPoint(jobId: string, point: { id?: string; text?: string; proven?: boolean }): Promise<JobReply<JobView>>
  /** Answers a question that was set aside, or changes what was chosen by default. */
  jobAnswer(jobId: string, itemId: string, answer: string): Promise<JobReply<JobView>>
  runStop(runId: string): Promise<JobReply<RunView>>
  /** Puts a queued command first. */
  runFirst(runId: string): Promise<JobReply<RunView>>
  /** Whether the window looks at this command's output: only then `run-out` comes. Answers with what there is so far. */
  runLook(runId: string, on: boolean): Promise<JobReply<{ text: string; at: number }>>
}

export const JOB_METHODS = ['jobOf', 'jobCheck', 'jobHandOver', 'jobHandBack', 'jobResume', 'jobPause', 'jobAskOther', 'jobStop', 'jobTake', 'jobSetPoint', 'jobAnswer', 'runStop', 'runFirst', 'runLook'] as const satisfies readonly (keyof JobApi)[]

/** The agents' three tools, as they are called. */
export interface RunCall { command: string; what: string; cwd?: string; again?: boolean; wait?: number; fresh?: boolean; keys?: string[] }
export interface RunsCall { id?: string; stop?: boolean; tail?: number }
export interface JobCall {
  do: 'read' | 'points' | 'prove' | 'blocked'
  points?: { id?: string; text: string }[]
  prove?: { point: string; kind: NonNullable<Point['proof']>['kind']; ref: string }
  why?: string
}

// ───────────── words ─────────────

/**
 * Whether a message hands its work over: it asks for the work to be finished, and says that nobody will be there or by
 * when it has to be done. Both have to be in it, so that "good night" or "finish the header" alone never does it.
 */
export function handsOver(text: string): boolean {
  const t = text.toLowerCase().replace(/[’`]/g, "'")
  if (/(?<!\p{L})(do not|don't|nicht|nemoj)(?!\p{L}).{0,30}\b(finish|over ?night|fertig|zavr)/u.test(t)) return false
  const finish = /(?<!\p{L})(finish|complete|get (it|this|that|everything) done|have (it|this|that|everything) (done|ready|finished)|keep (going|working)|carry on|(mach|macht|bring).{0,40}(fertig|zu ende)|arbeite.{0,30}weiter|zavrsi|završi|dovrsi|dovrši|nastavi)/u.test(t)
  const gone = /(?<!\p{L})(over ?night|while i('m| am)? (sleep|asleep|away|gone|out)|by (tomorrow|the) ?morning|by tomorrow|until (i am|i'm) back|before i('m| am)? (back|wake up)|i('m| am) (going|off) to (bed|sleep)|über nacht|bis morgen|während ich (schlafe|weg bin)|ich gehe (jetzt )?schlafen|preko noci|preko noći|do sutra|dok spavam|idem spavati)/u.test(t)
  return finish && gone
}
