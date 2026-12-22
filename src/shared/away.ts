// "While you were away": when the person was gone, and what the record says happened meanwhile.
// Pure: no clock, disk or window of its own, so every rule here can be checked. Everything told comes from
// stored events (the trace, the tasks, the chat's own state). Nothing is summed up by a model.
import type { Account, Chat, Task } from './types'
import { incompleteReport } from './outcome'
import { evidenceOf, type CheckRun, type TraceRecord } from './trace'

const MIN = 60_000

// ───────────── being away ─────────────

/**
 * How long counts as away. `computer`: nobody touched this computer (or it slept, was locked, or Ensemble was
 * closed). `inFront`: the same, but with Ensemble left open in front, where someone may simply be watching.
 * `elsewhere`: the person was at the computer, only not in Ensemble.
 */
export const AWAY = { computer: 20 * MIN, inFront: 30 * MIN, elsewhere: 60 * MIN } as const

/** A stretch in which the person was not at Ensemble. */
export interface Absence {
  id: string
  /** The last moment they were seen in Ensemble. */
  from: number
  /** The moment they were back in it. */
  to: number
  /** 'gone': away from the computer for most of it. 'elsewhere': at the computer, in other windows. */
  kind: 'gone' | 'elsewhere'
}

export interface Presence {
  /** The last moment the person was known to be in Ensemble. */
  seenAt: number
  /** The last input of theirs on this computer. */
  inputAt: number
  /** The longest stretch without input since `seenAt`. */
  quiet: number
  /** Ensemble has been the window in front ever since `seenAt`. */
  inFront: boolean
  /** The last real absence, kept so the page can be opened again. */
  absence?: Absence
  /** The absence whose offer the person has answered (opened or dismissed): it is not offered again. */
  answered?: string
}

/** What the computer says at one moment. */
export interface Look {
  now: number
  /** Milliseconds since the last input on this computer, whatever window it went to. */
  idle: number
  /** Ensemble's window is in front, shown and not minimised. Since when, when it is. */
  focusedAt?: number
  locked?: boolean
  /** The last moment an agent moved the mouse or typed on this computer: that input is not the person's. */
  drivenAt?: number
  /** The last sleep this computer woke from. No input can have happened inside it. */
  slept?: { from: number; to: number }
}

export const freshPresence = (now: number): Presence => ({ seenAt: now, inputAt: now, quiet: 0, inFront: true })

/** A click on the window gives it focus a moment after the input itself. */
const CLICK_MS = 2_000

/**
 * One look at the computer. Returns the presence after it, and the absence that just ended, if one did.
 * Only the person's own input in Ensemble's window counts as being back: a window that comes to the front by
 * itself, a computer that wakes for an update, and an agent at the mouse do not.
 */
export function look(p: Presence, l: Look): { presence: Presence; back?: Absence } {
  // A clock set back must not leave a moment in the future to be measured from.
  const seenAt = Math.min(p.seenAt, l.now)
  const before = Math.min(Math.max(p.inputAt, seenAt), l.now)
  let input = l.now - Math.max(0, l.idle)
  if (l.slept && input > l.slept.from && input < l.slept.to) input = l.slept.from
  const front = l.focusedAt !== undefined && !l.locked
  const inFront = p.inFront && front
  const mine = input > before && !(l.drivenAt !== undefined && input <= l.drivenAt + 1_500)
  if (!mine) return { presence: { ...p, seenAt, inputAt: before, inFront } }
  const quiet = Math.max(p.quiet, input - before)
  const here = front && input >= (l.focusedAt as number) - CLICK_MS
  if (!here) return { presence: { ...p, seenAt, inputAt: input, quiet, inFront } }
  const gap = input - seenAt
  const next: Presence = { ...p, seenAt: input, inputAt: input, quiet: 0, inFront: true }
  if (!isAway(gap, quiet, p.inFront)) return { presence: next }
  const back: Absence = { id: `away-${Math.round(input)}`, from: seenAt, to: input, kind: quiet >= gap * 0.6 ? 'gone' : 'elsewhere' }
  return { presence: { ...next, absence: back }, back }
}

const isAway = (gap: number, quiet: number, inFront: boolean): boolean => quiet >= (inFront ? AWAY.inFront : AWAY.computer) || gap >= AWAY.elsewhere

/** Presence as read from disk, or null when the file is not one. */
export function readPresence(v: unknown, now: number): Presence | null {
  const p = v as Partial<Presence> | null
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0
  if (!p || typeof p !== 'object' || !num(p.seenAt)) return null
  const a = p.absence
  const absence = a && num(a.from) && num(a.to) && a.to > a.from && typeof a.id === 'string' ? { id: a.id, from: a.from, to: a.to, kind: a.kind === 'elsewhere' ? 'elsewhere' as const : 'gone' as const } : undefined
  return {
    seenAt: Math.min(p.seenAt, now),
    inputAt: num(p.inputAt) ? Math.min(p.inputAt, now) : Math.min(p.seenAt, now),
    quiet: num(p.quiet) ? p.quiet : 0,
    // The window was closed in between, so it was not in front all along.
    inFront: false,
    ...(absence ? { absence } : {}),
    ...(typeof p.answered === 'string' ? { answered: p.answered } : {}),
  }
}

// ───────────── what happened ─────────────

/** Words an agent wrote, and the exact place they stand. */
export interface AwayWords {
  text: string
  agent: string
  at: number
  /** The row in the chat they belong to, when the record names it. */
  item?: string
}

export interface AwayTask {
  id: string
  title: string
  agent: string
  at: number
  /** done, failed, or stopped before the end. Never 'done' for anything else. */
  state: 'done' | 'failed' | 'stopped'
  /** The app stopped it: past its limit, or going round in circles. 'part': its own report says that something is left. */
  by?: 'limit' | 'loop' | 'part'
  words?: string
  /** Its changes wait in a worktree of their own for the person's review. */
  review?: boolean
}

export interface AwayMade {
  path: string
  media?: string
  agent: string
  at: number
  /** Not on disk any more when the page was put together. */
  gone?: boolean
}

export interface AwayChecks {
  state: 'passed' | 'failed' | 'stale'
  /** "Tests", "Build". */
  what: string[]
  /** The run's own line, when it printed one. */
  line?: string
}

/**
 * How one chat's work stood when the person came back. 'done': the last reply in it really finished. 'running':
 * somebody was on it then. 'stopped': cut short or stopped before the end. 'failed': it ended with an error.
 */
export type AwayState = 'done' | 'running' | 'stopped' | 'failed'

export interface AwayStory {
  chatId: string
  title: string
  cwd: string
  state: AwayState
  /** When it got there. */
  at: number
  /** It has moved on since: gone on after it ended, or ended after it was still running. The chat says how. */
  later?: boolean
  /** Its reply finished, but these parts of it did not, and nobody has finished them since: task ids. */
  short?: string[]
  words?: AwayWords
  /** Why it stopped or failed, in the app's or the provider's own words. */
  why?: string
  /** The row that shows where it stands. */
  place?: { agent: string; item: string }
  /** The part that says why it stands there, when no reply of the chat's own has followed it. */
  part?: string
  /** Nobody is on it because no account had allowance left: it goes on by itself at this time. */
  resumesAt?: number
  goal?: { text: string; status: string }
  tasks: AwayTask[]
  made: AwayMade[]
  madeCount: number
  files: string[]
  fileCount: number
  checks?: AwayChecks
  /** Time somebody was at work on it, counted once however many were. */
  worked: number
  agents: string[]
  runs: AwayRun[]
  /** The record does not reach back to the start. */
  partial?: boolean
}

/** One unbroken piece of work by one agent. */
export interface AwayRun {
  agent: string
  /** The account whose allowance it ran on. */
  base: string
  from: number
  to: number
  end: 'done' | 'stopped' | 'failed' | 'running' | 'cut'
}

export interface AwayWorker {
  id: string
  name: string
  worked: number
  replies: number
  tasks: number
  chats: number
  /** Agents started on this account that did part of it. */
  helpers: number
}

export interface AwayDigest {
  from: number
  to: number
  /** Null for the last day, when no absence is on record or that was asked for. */
  absence: Absence | null
  stories: AwayStory[]
  workers: AwayWorker[]
  /** Names of everyone in it, so agents that have since gone home are still named. */
  names: Record<string, { name: string; base: string; accent?: Account['accent'] }>
  /** What was finished last before a time in which nothing happened, newest first. */
  before?: AwayBefore[]
}

/** One chat that was finished before the time the page is about. */
export interface AwayBefore {
  chatId: string
  title: string
  cwd: string
  at: number
  /** Finished, but not all of it. */
  short?: true
  words?: AwayWords
}

export interface AwayCounts {
  /** Finished, all of it. */
  done: number
  /** Answered, with a part that did not finish. */
  part?: number
  running: number
  /** Stopped or failed. */
  broke: number
  waiting: number
}

/** What the card that offers the page is told: enough to count and name, no words from any chat. */
export interface AwayOffer extends Absence {
  chats: { chatId: string; title: string; state: AwayState; /** Finished, but not all of it. */ short?: boolean; /** Finished changes there wait for a review. */ review?: boolean }[]
}

export interface AwayInput {
  chat: Pick<Chat, 'id' | 'title' | 'cwd' | 'goal' | 'recovery'>
  lead?: string
  recs: TraceRecord[]
  tasks: Task[]
  /** Agents at work in this chat right now. */
  busy: Set<string>
  from: number
  to: number
  now: number
  base(id: string): string
  name(id: string): string
  partial?: boolean
}

export const MAX_MADE = 24
export const MAX_FILES = 60

/** Everything one agent did in one go, from where each piece of work begins and ends in the record. */
export function runsOf(recs: TraceRecord[], i: Pick<AwayInput, 'from' | 'now' | 'busy' | 'base'>): AwayRun[] {
  const out: AwayRun[] = []
  const open = new Map<string, { from: number; last: number }>()
  const known = new Set<string>()
  const close = (agent: string, to: number, end: AwayRun['end']): void => {
    const o = open.get(agent)
    if (!o) return
    open.delete(agent)
    out.push({ agent, base: i.base(agent), from: Math.max(o.from, i.from), to: Math.max(to, i.from), end })
  }
  for (const r of recs) {
    if (!('agent' in r) || !r.agent) continue
    if (r.t === 'turn-start') {
      // A start with no end before it: the app was closed or crashed in between.
      const o = open.get(r.agent)
      if (o) close(r.agent, o.last, 'cut')
      open.set(r.agent, { from: r.ts, last: r.ts })
    } else if (r.t === 'turn-end') {
      // Begun before the record we read: its own length says when.
      if (!open.has(r.agent)) open.set(r.agent, { from: r.ts - (r.ms || 0), last: r.ts })
      close(r.agent, r.ts, r.status === 'done' ? 'done' : r.status === 'error' ? 'failed' : 'stopped')
    } else {
      const o = open.get(r.agent)
      if (o) o.last = r.ts
      // Steps before any start: it was at work already. One that trails in after an end, or a line about a goal, is no work.
      else if (!known.has(r.agent) && (r.t === 'tool' || r.t === 'made')) open.set(r.agent, { from: r.ts, last: r.ts })
    }
    known.add(r.agent)
  }
  for (const [agent, o] of [...open]) {
    if (i.busy.has(agent)) close(agent, i.now, 'running')
    else close(agent, o.last, 'cut')
  }
  // At work since before the record we read, without a word in it yet.
  for (const agent of i.busy) if (!known.has(agent)) out.push({ agent, base: i.base(agent), from: i.from, to: i.now, end: 'running' })
  return out.filter((r) => r.to > i.from).sort((a, b) => a.from - b.from || a.to - b.to)
}

/** Time covered by at least one of these, counted once. */
export function covered(spans: { from: number; to: number }[]): number {
  let sum = 0
  let end = -Infinity
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    if (s.to <= end) continue
    sum += s.to - Math.max(s.from, end)
    end = s.to
  }
  return sum
}

const ENDED: Record<string, AwayTask['state'] | undefined> = { done: 'done', failed: 'failed', cancelled: 'stopped', interrupted: 'stopped' }
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** How one part ended, beside its name. Nothing for one that is done. */
export const partWords = (t: Pick<AwayTask, 'state' | 'by'>): string =>
  t.state === 'done' ? '' : t.by === 'part' ? 'finished only in part' : t.by === 'limit' ? 'stopped at its limit' : t.by === 'loop' ? 'stopped, going in circles' : t.state === 'failed' ? 'did not finish' : 'stopped'

/** Why a chat stands still on a part of it, in a sentence. */
const partWhy = ({ t, by, state }: PartAt): string =>
  by === 'part' ? `“${t.title}” was finished only in part. Its report says what is left.`
  : by === 'limit' ? `“${t.title}” was stopped at its limit. Its report says what is there and how to go on.`
  : by === 'loop' ? `“${t.title}” was stopped because it was going round in circles. Its report says how to go on.`
  : state === 'failed' ? `“${t.title}” could not be finished.`
  : `“${t.title}” was stopped before it finished.`

/** What the checks of this stretch show, or nothing at all when none ran. */
export function checksOf(runs: CheckRun[] | undefined): AwayChecks | undefined {
  const known = (runs || []).filter((r) => r.state === 'passed' || r.state === 'failed' || r.state === 'stale')
  if (!known.length) return undefined
  const state = known.some((r) => r.state === 'failed') ? 'failed' : known.some((r) => r.state === 'stale') ? 'stale' : 'passed'
  const of = known.filter((r) => r.state === state)
  // Something ran whose end nobody could read: that is not "the checks passed".
  if (state === 'passed' && (runs || []).some((r) => r.state === 'unknown')) return undefined
  return { state, what: [...new Set(of.map((r) => r.what))], ...(of.length === 1 && of[0].summary ? { line: of[0].summary } : {}) }
}

/**
 * Without the work on messages that belonged elsewhere: the person moved those on, so what came of them here is no news
 * of this chat. That is the turns that ran for them and the parts handed out for them, by what each one says it was for,
 * and nothing that merely happened around the same time.
 */
function withoutMoved(recs: TraceRecord[], tasks: Task[]): { recs: TraceRecord[]; tasks: Task[] } {
  const ids = new Set<string>()
  const parts = new Set<string>()
  for (const r of recs) if (r.t === 'moved') ((r.of || []).forEach((x) => ids.add(x)), (r.parts || []).forEach((x) => parts.add(x)))
  if (!ids.size) return { recs, tasks }
  const skipping = new Set<string>()
  return {
    recs: recs.filter((r) => {
      if (r.t === 'moved') return false
      if (r.t === 'task') return !parts.has(r.id)
      if (r.t === 'auto') return !r.ref || !parts.has(r.ref)
      if (!('agent' in r) || !r.agent) return true
      if (r.t === 'turn-start') {
        if ((r.task && parts.has(r.task)) || (r.cause?.length && r.cause.every((x) => ids.has(x)))) skipping.add(r.agent)
        else skipping.delete(r.agent)
      }
      const skip = skipping.has(r.agent)
      if (r.t === 'turn-end') skipping.delete(r.agent)
      return !skip
    }),
    tasks: tasks.filter((t) => !parts.has(t.id)),
  }
}

/** How one part stood at a moment: still open, or ended and how. */
interface PartAt {
  t: Task
  open?: boolean
  at: number
  state: AwayTask['state']
  by?: AwayTask['by']
  /** Called off by the lead or the person: not wanted any more, so nothing is missing without it. */
  off?: boolean
  result?: string
}

/**
 * How a part stood at `to`. The task itself only knows how it stands now, so one that has ended, or gone on, since
 * then is read from the record. Null for one that was handed out later.
 */
function partAt(t: Task, recs: TraceRecord[], runs: AwayRun[], to: number): PartAt | null {
  if (t.createdAt > to) return null
  const run = runs.findLast((r) => r.agent === t.to)
  const ended = (status: string, stopped: Task['stopped'] | undefined, at: number, result: string | undefined): PartAt => {
    // Ended by its own account, but only part of the way: a report that says so is never "done".
    const some = status === 'done' && !!result && incompleteReport(result)
    const by = some ? 'part' : status === 'failed' ? stopped : undefined
    return { t, at, state: by ? 'stopped' : (ENDED[status] as AwayTask['state']), ...(by ? { by } : {}), ...(status === 'cancelled' ? { off: true } : {}), ...(result ? { result } : {}) }
  }
  // Marked as interrupted when the app next started; it really ended where its work breaks off.
  if (ENDED[t.status] && t.finishedAt && t.finishedAt <= to) return ended(t.status, t.stopped, t.status === 'interrupted' && run?.end === 'cut' ? run.to : t.finishedAt, t.result)
  const rec = recs.findLast((r): r is Extract<TraceRecord, { t: 'task' }> => r.t === 'task' && r.id === t.id && r.ts <= to)
  if (rec && ENDED[rec.status]) return ended(rec.status, rec.stopped, rec.ts, rec.result)
  if (run?.end === 'cut') return ended('interrupted', undefined, run.to, undefined)
  // Started again since: it had ended before that.
  if (t.finishedAt && t.finishedAt <= to && (t.startedAt || Infinity) > to) return ended('interrupted', undefined, t.finishedAt, undefined)
  return { t, at: to, open: true, state: 'stopped' }
}

/** The goal as it stood at `to`, from the record where it has moved on since. */
function goalAt(goal: Chat['goal'], recs: TraceRecord[], to: number): { status: string; at: number; text?: string; note?: string } | undefined {
  const then = goal && (goal.createdAt || 0) <= to ? goal : undefined
  if (then && then.status !== 'active' && then.endedAt && then.endedAt <= to) return { status: then.status, at: then.endedAt, text: then.text, note: then.note }
  const rec = recs.findLast((r): r is Extract<TraceRecord, { t: 'auto' }> => r.t === 'auto' && r.of === 'goal' && r.ts <= to)
  if (!rec) return then && (then.status === 'active' || (then.endedAt || 0) > to) ? { status: 'active', at: then.createdAt, text: then.text } : undefined
  const over = ['met', 'blocked', 'stopped', 'paused'].includes(rec.event)
  return { status: over ? rec.event : 'active', at: rec.ts, ...(then ? { text: then.text } : {}), ...(over && rec.text ? { note: rec.text } : {}) }
}

/**
 * One chat's part of the page, or null when nothing happened in it in that time. Everything in it is how things stood
 * at `to`, when the person came back: work that ended, went on or was put right after that is not told as if it had
 * happened while they were gone. `later` says that there is more by now.
 */
export function storyOf(i: AwayInput): AwayStory | null {
  const within = (ts: number | undefined): boolean => ts !== undefined && ts >= i.from && ts <= i.to
  const own = withoutMoved(i.recs, i.tasks)
  const all = own.recs.filter((r) => r.ts >= i.from && r.ts <= i.now)
  const recs = all.filter((r) => r.ts <= i.to)
  const runs = runsOf(all, i).filter((r) => r.from <= i.to).map((r) => (r.to > i.to || (r.to === i.to && r.end === 'running') ? { ...r, to: i.to, end: 'running' as const } : r))
  const ends = recs.filter((r): r is Extract<TraceRecord, { t: 'turn-end' }> => r.t === 'turn-end')
  const parts = own.tasks.map((t) => partAt(t, recs, runs, i.to)).filter((p) => p !== null)
  const open = parts.filter((p) => p.open)
  const tasks = parts.filter((p) => !p.open && within(p.at))
  const goal = goalAt(i.chat.goal, recs, i.to)
  const goalOver = goal && goal.status !== 'active' && goal.status !== 'paused' && within(goal.at) ? goal : undefined
  const recovery = i.chat.recovery && i.chat.recovery.at <= i.to ? i.chat.recovery : undefined

  // The lead speaks for the chat. In a chat whose lead has changed, whoever led it then does.
  const byLead = ends.filter((r) => r.agent === i.lead)
  const led = byLead.length ? byLead : ends.filter((r) => i.base(r.agent) === r.agent)
  const last = led.at(-1)
  // Work that breaks off without an end, after the last reply and with nothing of that agent's after it.
  const cut = runs.filter((r, n) => r.end === 'cut' && r.to > (last?.ts ?? 0) && !runs.some((o, m) => m > n && o.agent === r.agent)).at(-1)
  const atWork = runs.some((r) => r.end === 'running')
  // Handed out and not begun, or a goal between two rounds: nobody is on it that moment, and it is not finished either.
  const running = atWork || (!recovery && !cut && (open.length > 0 || goal?.status === 'active'))
  const happened = ends.length > 0 || tasks.length > 0 || !!goalOver || !!cut || (!!recovery && within(recovery.at)) || recs.some((r) => r.t === 'made') || (running && runs.length > 0)
  if (!happened) return null

  const said = [...led].reverse().find((r) => r.status === 'done' && r.said)
  const byEnd = [...tasks].sort((a, b) => b.at - a.at)
  const newestTask = byEnd[0] as PartAt | undefined
  // A part that ended badly after the last reply: that reply spoke before it and cannot stand for the whole.
  const undone = last && byEnd.find((p) => p.state !== 'done' && p.at > last.ts)
  let part: PartAt | undefined

  let state: AwayState
  let why: string | undefined
  if (running) state = 'running'
  else if (recovery) {
    state = 'stopped'
    why = 'Ensemble was closed while this was being worked on.'
  } else if (goalOver && goalOver.status !== 'met') {
    state = 'stopped'
    why = goalOver.note || (goalOver.status === 'blocked' ? 'The goal needs a decision from you.' : 'The goal stopped before it was met.')
  } else if (undone && last?.status === 'done') {
    state = undone.state
    why = partWhy(undone)
    part = undone
  } else if (cut) {
    state = 'stopped'
    why = 'It was cut off before it finished.'
  } else if (last) {
    state = last.status === 'done' ? 'done' : last.status === 'error' ? 'failed' : 'stopped'
    if (state === 'failed') why = last.error || 'It ended with an error.'
    else if (state === 'stopped') why = 'It was stopped before it finished.'
  } else if (newestTask) {
    state = newestTask.state
    if (state !== 'done') {
      why = partWhy(newestTask)
      part = newestTask
    }
  } else state = goalOver ? 'done' : 'stopped'

  // The last reply came after them and may know better; the page still says that they are open. One the lead or the
  // person called off is not: it was not wanted any more. Nor is one that somebody finished later.
  const short = state !== 'done' ? [] : tasks.filter((p) => p.state !== 'done' && !p.off && !tasks.some((o) => o.state === 'done' && o.at > p.at && same(o.t.title, p.t.title))).map((p) => p.t.id)

  const evidence = evidenceOf(recs, i.from, i.to, (id) => i.name(id))
  const seen = new Set<string>()
  const made: AwayMade[] = []
  for (const r of [...recs].reverse()) {
    if (r.t !== 'made') continue
    const k = r.path.replace(/\\/g, '/').toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    made.push({ path: r.path, media: r.media, agent: r.agent, at: r.ts })
  }
  const words: AwayWords | undefined = said
    ? { text: said.said as string, agent: said.agent, at: said.ts, item: said.item }
    : newestTask?.state === 'done' && newestTask.result
      ? { text: newestTask.result.slice(0, 1600), agent: newestTask.t.to, at: newestTask.at }
      : undefined
  const parked = running && !atWork ? Math.min(...open.map((p) => p.t.parkedUntil || Infinity)) : Infinity
  // How it stands by now is the chat's to say; the page only says that it moved on.
  const onIt = i.busy.size > 0 || own.tasks.some((t) => t.status === 'queued' || t.status === 'running') || i.chat.goal?.status === 'active'
  const later = running ? !onIt : all.some((r) => r.t === 'turn-start' && r.ts > i.to)
  const at = running ? i.to : part ? part.at : cut && state === 'stopped' ? cut.to : (last?.ts ?? newestTask?.at ?? goalOver?.at ?? recovery?.at ?? runs.at(-1)?.to ?? i.to)
  const files = evidence.changed.map((c) => c.path).filter((p) => !seen.has(p.replace(/\\/g, '/').toLowerCase()))
  return {
    chatId: i.chat.id,
    title: i.chat.title,
    cwd: i.chat.cwd,
    state,
    at,
    ...(later ? { later: true } : {}),
    ...(words ? { words } : {}),
    ...(why ? { why } : {}),
    ...(last ? { place: { agent: last.agent, item: last.item } } : {}),
    ...(part ? { part: part.t.id } : {}),
    ...(short.length ? { short } : {}),
    ...(Number.isFinite(parked) ? { resumesAt: parked } : {}),
    ...(goalOver?.text ? { goal: { text: goalOver.text, status: goalOver.status } } : {}),
    tasks: tasks
      .sort((a, b) => a.at - b.at)
      .map((p) => ({
        id: p.t.id,
        title: p.t.title,
        agent: p.t.to,
        at: p.at,
        state: p.state,
        ...(p.by ? { by: p.by } : {}),
        ...(p.result ? { words: p.result.slice(0, 600) } : {}),
        // What waits for a review now: once looked at, it is gone from here too.
        ...(p.t.status === 'done' && p.t.worktree?.state === 'active' ? { review: true } : {}),
      })),
    made: made.slice(0, MAX_MADE),
    madeCount: made.length,
    files: files.slice(0, MAX_FILES),
    fileCount: files.length,
    ...((): { checks?: AwayChecks } => {
      const checks = checksOf(evidence.runs)
      return checks ? { checks } : {}
    })(),
    worked: covered(runs),
    agents: [...new Set(runs.map((r) => r.agent))],
    runs,
    ...(i.partial ? { partial: true } : {}),
  }
}

/** How much a finished piece of work weighs on the page: what the person asked for and can look at comes first. */
const weight = (s: AwayStory): number =>
  (s.goal?.status === 'met' ? 6 : 0) + Math.min(4, s.madeCount) + (s.fileCount ? 2 : 0) + (s.checks?.state === 'passed' ? 2 : 0) + Math.min(6, s.tasks.length) + Math.min(6, s.worked / (30 * MIN)) + (s.words ? 1 : 0)

/** Most important first: what went wrong, what is done (the biggest first), then what is still going. */
export function orderStories(list: AwayStory[]): AwayStory[] {
  const rank: Record<AwayState, number> = { failed: 0, stopped: 1, done: 2, running: 3 }
  return [...list].sort((a, b) => rank[a.state] - rank[b.state] || weight(b) - weight(a) || b.at - a.at)
}

/**
 * The numbers for the headline. Every chat is counted once: one that waits for the person is counted there, whatever
 * else is true of it, so the parts add up to the chats on the page. `loose`: questions that belong to no chat.
 */
export function countsOf(stories: { chatId: string; state: AwayState; short?: string[] | boolean }[], waiting: Set<string>, loose = 0): AwayCounts {
  const n = { done: 0, part: 0, running: 0, broke: 0 }
  for (const s of stories) {
    const end = endOf(s, waiting)
    if (end !== 'waiting') n[end]++
  }
  return { done: n.done, ...(n.part ? { part: n.part } : {}), running: n.running, broke: n.broke, waiting: waiting.size + loose }
}

/** The one place a chat has on the page: in the headline, on its line in the night, and in the lists. */
export type AwayEnd = 'done' | 'part' | 'waiting' | 'broke' | 'running'
export const endOf = (s: { chatId: string; state: AwayState; short?: string[] | boolean }, waiting: Set<string>): AwayEnd =>
  waiting.has(s.chatId) ? 'waiting' : s.state === 'done' ? (s.short ? 'part' : 'done') : s.state === 'running' ? 'running' : 'broke'

/** The last few chats that were finished, newest first: a page about a quiet time still leads somewhere. */
export const lastFinished = (stories: AwayStory[], waiting: Set<string>, most = 3): AwayBefore[] =>
  stories
    .filter((s) => ['done', 'part'].includes(endOf(s, waiting)))
    .sort((a, b) => b.at - a.at)
    .slice(0, most)
    .map((s) => ({ chatId: s.chatId, title: s.title, cwd: s.cwd, at: s.at, ...(s.short ? { short: true as const } : {}), ...(s.words ? { words: s.words } : {}) }))

/** Which accounts did the work, the one that worked longest first. An agent's work counts for the account it ran on. */
export function workersOf(stories: AwayStory[], name: (id: string) => string): AwayWorker[] {
  const by = new Map<string, { runs: AwayRun[]; replies: number; tasks: number; chats: Set<string>; helpers: Set<string> }>()
  const of = (id: string): NonNullable<ReturnType<typeof by.get>> => {
    let w = by.get(id)
    if (!w) by.set(id, (w = { runs: [], replies: 0, tasks: 0, chats: new Set(), helpers: new Set() }))
    return w
  }
  const base = new Map<string, string>()
  for (const s of stories) {
    for (const r of s.runs) {
      base.set(r.agent, r.base)
      const w = of(r.base)
      w.runs.push(r)
      w.chats.add(s.chatId)
      if (r.agent !== r.base) w.helpers.add(`${s.chatId}:${r.agent}`)
      if (r.end === 'done') w.replies++
    }
    for (const t of s.tasks) if (t.state === 'done') of(base.get(t.agent) || t.agent).tasks++
  }
  return [...by].map(([id, w]) => ({ id, name: name(id), worked: covered(w.runs), replies: w.replies, tasks: w.tasks, chats: w.chats.size, helpers: w.helpers.size })).sort((a, b) => b.worked - a.worked)
}

/** Whether there is anything to come back to. Work that is merely still going is not a reason to speak up. */
export const worthOffering = (c: AwayCounts): boolean => c.done + (c.part || 0) + c.broke + c.waiting > 0

// ───────────── in words ─────────────

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
const count = (n: number, start: boolean): string => (n < WORDS.length ? (start ? WORDS[n] : WORDS[n].toLowerCase()) : String(n))

/** "7 h 42 min", "35 min", "2 days 3 h". */
export function awayFor(ms: number): string {
  const m = Math.max(1, Math.round(ms / MIN))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
  const d = Math.floor(h / 24)
  return `${d} ${d === 1 ? 'day' : 'days'}${h % 24 ? ` ${h % 24} h` : ''}`
}

/**
 * The whole night in one line: what finished, then what needs the person, then what went wrong, then what still ran.
 * `back`: it is told of an absence that is over, so what was running then may have ended by now.
 */
export function headline(c: AwayCounts, back = false): string {
  const parts: string[] = []
  const say = (n: number, one: string, many: string): void => {
    if (n) parts.push(`${count(n, !parts.length)} ${n === 1 ? one : many}`)
  }
  say(c.done, 'chat finished', 'chats finished')
  say(c.part || 0, parts.length ? 'in part' : 'chat finished in part', parts.length ? 'in part' : 'chats finished in part')
  say(c.waiting, parts.length ? 'needs you' : 'chat needs you', parts.length ? 'need you' : 'chats need you')
  say(c.broke, parts.length ? 'did not finish' : 'chat did not finish', parts.length ? 'did not finish' : 'chats did not finish')
  if (!parts.length) return c.running ? `${count(c.running, true)} ${c.running === 1 ? (back ? 'chat was' : 'chat is') : back ? 'chats were' : 'chats are'} still being worked on${back ? ' when you came back' : ''}.` : 'Nothing happened while you were away.'
  if (parts.length === 1) return `${parts[0]}.`
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`
}

/** The start of what somebody wrote, as plain text cut where a sentence ends. `cut` says there is more to read. */
export function opening(text: string, max = 280): { text: string; cut: boolean } {
  // A report's first line for the app ("Outcome: done"), code, blocks drawn by the window and tables say nothing out of place.
  const body = text
    .replace(/^\s*outcome:\s*\w+\s*\.?\s*(\n|$)/i, '')
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .replace(/^\s*\|.*$/gm, '')
    .replace(/^\s*([-*_]\s*){3,}$/gm, '')
  const paras = body
    .split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+\.)\s)|\n(?=\s*#{1,6}\s)/)
    .map((p) => p.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim())
    // A heading alone is a label for text that is not there. So is a line that is all bold.
    .filter((p) => p && !/^#{1,6}\s[^\n]*$/.test(p) && !/^(\*\*|__)[^\n*_]+\1:?$/.test(p))
  let out = ''
  for (const [n, p] of paras.entries()) {
    // Points without a full stop of their own get a dot between them.
    const next = out ? `${out}${/[.!?:…]$/.test(out) ? ' ' : ' · '}${p}` : p
    if (next.length > max && out) return { text: out, cut: true }
    if (next.length > max) {
      const head = next.slice(0, max)
      const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '))
      return stop > max * 0.45 ? { text: head.slice(0, stop + 1), cut: true } : { text: `${head.slice(0, Math.max(head.lastIndexOf(' '), max * 0.6)).replace(/[\s,;:]+$/, '')}…`, cut: true }
    }
    out = next
    // A list's first points run on into the next only while they stay short.
    if (out.length > max * 0.6 && n < paras.length - 1) return { text: out, cut: true }
  }
  return { text: out, cut: false }
}

// ───────────── the night as a line ─────────────

/**
 * The sky over an hour of the day, always deep enough to carry white words (see away85's contrast check).
 * [hour, colour high up, colour at the horizon]
 */
const SKY: [number, string, string][] = [
  [0, '#0b1026', '#141d40'],
  [4.5, '#10163a', '#22295a'],
  [6, '#25275a', '#6a4166'],
  [7, '#34427e', '#96565a'],
  [8.5, '#2c5586', '#3f73a0'],
  [13, '#245a92', '#3a77ab'],
  [17, '#2c5384', '#5a6a94'],
  [18.5, '#333869', '#92544f'],
  [20, '#1f2350', '#4a3463'],
  [22, '#0f1534', '#1b2350'],
  [24, '#0b1026', '#141d40'],
]

const hex = (c: string): number[] => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16))
const mix = (a: string, b: string, t: number): string => {
  const [x, y] = [hex(a), hex(b)]
  return `#${x.map((v, k) => Math.round(v + (y[k] - v) * t).toString(16).padStart(2, '0')).join('')}`
}

export function skyAt(hour: number): { high: string; low: string } {
  const h = ((hour % 24) + 24) % 24
  const k = SKY.findIndex(([at], n) => n > 0 && h <= at)
  const [a, b] = [SKY[Math.max(0, k - 1)], SKY[Math.max(1, k)]]
  const t = b[0] === a[0] ? 0 : (h - a[0]) / (b[0] - a[0])
  return { high: mix(a[1], b[1], t), low: mix(a[2], b[2], t) }
}

/** How dark it is, 0 by day to 1 at night: how strongly the stars show. */
export function darkness(hour: number): number {
  const h = ((hour % 24) + 24) % 24
  if (h >= 21.5 || h <= 4.5) return 1
  if (h > 4.5 && h < 6.5) return (6.5 - h) / 2
  if (h > 19.5 && h < 21.5) return (h - 19.5) / 2
  return 0
}

const hourOf = (ts: number): number => {
  const d = new Date(ts)
  return d.getHours() + d.getMinutes() / 60
}

/** The sky across a stretch of time, as stops for a gradient from left (0) to right (1). */
export function skyStops(from: number, to: number, steps = 16): { at: number; high: string; low: string }[] {
  // Longer than two days the hours would only flicker: one calm night stands for them.
  if (to - from > 48 * 60 * MIN) return [{ at: 0, ...skyAt(23) }, { at: 1, ...skyAt(5.6) }]
  return Array.from({ length: steps + 1 }, (_, k) => ({ at: k / steps, ...skyAt(hourOf(from + ((to - from) * k) / steps)) }))
}

/** Round clock times to write under the line: as many as fit, never crowded, never on top of either end. */
export function hourMarks(from: number, to: number, most = 8): number[] {
  const span = to - from
  const step = [15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].map((m) => m * MIN).find((s) => span / s <= most) || 10080 * MIN
  const out: number[] = []
  const d = new Date(from)
  d.setHours(0, 0, 0, 0)
  // By local clock, so a mark stands on the hour on the night the clocks change too.
  for (let k = 0; k < 4000; k++) {
    const at = step >= 1440 * MIN ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + (k * step) / (1440 * MIN)).getTime() : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, (k * step) / MIN).getTime()
    if (at >= to) break
    // In spring an hour is missing: its marks would fall on the ones after it and stand there twice.
    if (at > from + span * 0.045 && at < to - span * 0.045 && at > (out.at(-1) ?? 0)) out.push(at)
  }
  return out
}

/** One account's work in one chat along the line, with pieces that all but touch joined. 0 is the start, 1 the end. */
export function trailsOf(story: AwayStory, from: number, to: number): { base: string; parts: { a: number; b: number; end: AwayRun['end'] }[] }[] {
  const span = Math.max(1, to - from)
  const by = new Map<string, { a: number; b: number; end: AwayRun['end'] }[]>()
  for (const r of story.runs) {
    if (r.from >= to) continue
    const a = Math.max(0, (r.from - from) / span)
    const b = Math.min(1, (r.to - from) / span)
    const parts = by.get(r.base) || []
    by.set(r.base, parts)
    const prev = parts.at(-1)
    if (prev && a <= prev.b + 0.006) {
      if (b >= prev.b) prev.end = r.end
      prev.b = Math.max(prev.b, b)
    } else parts.push({ a, b, end: r.end })
  }
  return [...by].map(([base, parts]) => ({ base, parts }))
}
