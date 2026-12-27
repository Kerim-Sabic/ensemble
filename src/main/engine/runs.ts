import fs from 'node:fs'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import { isOver, mayStart, type Job, type JobReply, type RoomView, type Run, type RunCall, type RunsCall, type RunView } from '@shared/job'
import { incompleteReport, saysDone } from '@shared/outcome'
import { culpritNote } from '@shared/culprit'
import { calledWith, lastLines, lineUp, NOW_AND_THEN, report, sizeOf, standing, stillGoing, type Said } from '@shared/runs'
import { goOnWords } from '@shared/running'
import type { Task } from '@shared/types'
import type { RuntimeEvent, ToolOutput } from '../providers/types'
import type { AgentSession, Pending, TurnEnd } from '../session'
import { FIND } from '@shared/culprit'
import { readJson, uid, writeJson } from '../util'
import type { Engine } from './index'
import { askStop, claim, dropOutput, endHard, findShell, isOurs, launch, lifeOf, newOutput, prepare, sizeOnDisk, sweeping, swept, tailOf, type Life, type Place, type Shell } from './keeper'
import type { RunsPart, Who } from './part'
import { Room } from './room'
import { mayUseShell } from './shell-rights'
import { HOLDS_MS, onlyChecks, trackedPrint, untouched, WORTH_MS, type Tracked } from './still'

// Part A, the engine room: a command belongs to the app and not to the reply that started it.
//
//   <job>/runs/<run>/run.json   what it is and where it stands
//   <job>/runs/<run>/t1, t2 …   one folder for each time it was started (keeper.ts, keeper-script.ts)
//
// What happens to a command is always written before it is done: a kill at any moment leaves files from which the next
// start can tell whether it never began, still runs, has ended or was cut off (follow()).

const WAIT_S = 20
const WAIT_MAX_S = 60
/** A keeper needs a tenth of a second to come. After this its place is taken back, and it can never start. */
const COME_MS = 15_000
/** Without a sign of life for this long the system is asked whether it is still there. */
const STILL_MS = 30_000
/** The keeper ends everything within a second. One that shows no sign of life for this long is ended by the app itself. */
const STOP_MS = 8000
/**
 * Ending may take this long as long as whoever is at it shows that: a program whose own parent has ended is only found in
 * the system's list, and where thousands of programs run that takes many seconds. Cut short, it would stay for good.
 */
const SWEEP_MS = 2 * 60_000
/** So many are sent, one after another, to clear up after a killed keeper: the first may end in the middle of it too. */
const SWEEPS_MAX = 3
const SWEEP_COME_MS = 40_000
/** A round waits this long for a look at a command that takes its time. */
const LOOK_MS = 400
const TELL_AFTER_MS = 30 * 60_000
const KEEP_OUTPUT_MS = 7 * 24 * 3600_000
/** Started again by itself this often, when the agent said that it does no harm. */
const AGAIN_MAX = 2
const START_MAX = 3
const TAIL_LINES = 80

interface Saved {
  v: 1
  run: Run
  /** How often it was started, and of those how often it was cut off or never came. */
  t: number
  cut: number
  never: number
  /** The rights it was allowed with: with fewer it does not start any more. */
  level: string
  /** More to its end than the state says, in a few words. */
  why?: string
}

interface Live extends Saved {
  person?: number
  busy?: boolean
  /** What the disk did not take yet. */
  unsaved?: boolean
  launched?: number
  /** Its last sign of life, and when that was seen, on this app's own clock. */
  beat?: { at: number; seen: number }
  stopAt?: number
  /** Its keeper is gone: since when what it left is being ended, when somebody was last sent to do that, and how many so far. */
  sweepAt?: number
  sent?: { at: number; n: number }
  /** For a check: how the project stood when it began and when it ended. Lost with the app, and then it runs again. */
  still?: { start?: Tracked | null; end?: Promise<Tracked | null> }
  /** Its last state is final and its process gone. */
  closed?: boolean
  /** What the app adds to its result; undefined: not looked yet. */
  words?: string
  waiters: Set<() => void>
  /** Someone in a `run` call waits for it, who gets the result there. */
  held: number
  /** A reply about its end is on its way. */
  called?: boolean
  /** Its agent could not be told: gone, or stopped. It is tried again, but nothing else waits for that. */
  deaf?: boolean
  /** From before the app was opened. */
  before?: boolean
  pokes: number
  /** It waits for room on its drive. */
  room?: AbortController
  /** The person had its agent go on without it: it holds nothing open any more. */
  passed?: boolean
  watch?: { place: Place; at: number; text: TextDecoder; busy?: boolean }
}

const over = (r: Run): boolean => r.state !== 'queued' && r.state !== 'running'
const whoOf = (chatId: string, agentId: string): Who => ({ chatId, agentId })
/** A command that only waits: a loop that sleeps, or a sleep of half a minute and more. Not one that speaks of it. */
const SLEEPS = /^\s*(?:while|until|for)\b[\s\S]*\b(?:do|;)\s[\s\S]*\bsleep\b|(?:^|[;&|({\n]|\bdo\b)\s*(?:sleep\s+(?:[3-9]\d|\d{3,}|\d+m)\b|Start-Sleep\b[^;|]*\b(?:[3-9]\d|\d{3,})\b)/
const LEVELS = ['ask', 'edits', 'auto', 'full']
const now = (): number => performance.now()

export class Runs implements RunsPart {
  readonly computer = new Room()
  private readonly all = new Map<string, Live>()
  private readonly dir: string
  private timer: NodeJS.Timeout | null = null
  private closed = false
  private why?: string
  private roomTold = ''
  private touched = 0
  /** Tasks that wait for a place, in their order. */
  private readonly tasks = new Map<string, { chatId: string; taskId: string; note?: string }>()
  /** Let through a moment ago and not at work yet. */
  private readonly begun = new Map<string, number>()
  /** Agents that were told once that there is no need to sleep. */
  private readonly sleepers = new Map<string, 'saw' | 'told'>()
  private keeping?: { end(): void }
  /** The checks shorten these. */
  times = { come: COME_MS, still: STILL_MS, stop: STOP_MS, tell: TELL_AFTER_MS, tick: 1000, worth: WORTH_MS }
  found: () => Shell | null = findShell

  constructor(private readonly engine: Engine) {
    this.dir = engine.jobs.dir
  }

  private get host(): Engine['host'] {
    return this.engine.host
  }

  // ───────────── the app's day ─────────────

  start(): void {
    for (const job of this.engine.jobs.list()) {
      for (const id of job.runs) {
        const saved = readJson<Saved | null>(path.join(this.dir, job.id, 'runs', id, 'run.json'), null)
        // Not written before the app ended: then it was never started either.
        if (!saved?.run || saved.run.id !== id) continue
        const x: Live = { ...saved, waiters: new Set(), held: 0, pokes: 0, before: true }
        this.all.set(id, x)
        if (x.run.state === 'ended' || x.run.state === 'lost') x.closed = true
        x.launched = now()
        if (isOver(job.state)) this.end(x)
      }
    }
    const storage = this.host.storage()
    this.keeping = storage.keeper({
      id: 'jobs', what: 'output of commands',
      list: async () => {
        const list = []
        for (const x of this.all.values()) {
          if (!x.closed || !over(x.run)) continue
          const bytes = await sizeOnDisk(this.folder(x))
          const used = x.run.endedAt || x.run.queuedAt
          if (bytes) list.push({ key: x.run.id, at: this.folder(x), bytes, used, until: used + KEEP_OUTPUT_MS, again: 'no' as const, chatId: this.chatOf(x) })
        }
        return list
      },
      drop: async (key) => {
        const x = this.all.get(key)
        return !!x && over(x.run) && !!x.closed && dropOutput(this.folder(x))
      },
    })
    this.wind()
  }

  woke(): void {
    // Time went by without anybody being there: their next sign of life counts from now.
    for (const x of this.all.values()) if (x.beat) x.beat.seen = now()
    this.wind()
  }

  dispose(): void {
    this.closed = true
    for (const f of this.finding.values()) f.abort()
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.keeping?.end()
    for (const x of this.all.values()) {
      if (x.unsaved) this.save(x)
      for (const f of [...x.waiters]) f()
    }
  }

  awake(): boolean {
    return [...this.all.values()].some((x) => x.run.state === 'running' || (x.run.state === 'queued' && typeof this.engine.may(x.run.jobId) !== 'string'))
  }

  // ───────────── the agents' tools ─────────────

  /** Whether the agent can be given `run` at all. */
  offered(session: AgentSession): boolean {
    return typeof mayUseShell(session.account, session.chat, session.chat.permission) !== 'string' && !!this.found()
  }

  async run(session: AgentSession, call: RunCall, signal?: AbortSignal): Promise<string | ToolOutput> {
    const command = String(call.command ?? '').trim()
    if (!command) return no('Say which command.')
    const who = whoOf(session.chat.id, session.account.id)
    const shell = this.found()
    if (!shell) return no('This computer has no shell the app can use. Run it in your own shell.')
    if (this.host.gate(who)) return no('Not in a chat nobody is watching.')
    const job = this.engine.jobFor(who.chatId, session.cause)
    if (!job) return no('It could not be written down, so it was not started. Use your own shell.')
    const may = this.engine.may(job.id)
    if (typeof may === 'string') return no(`Not started. ${may}`)
    const taskId = session.currentTaskId
    const base = (taskId && this.host.tasks(who.chatId).find((t) => t.id === taskId)?.worktree?.path) || session.chat.cwd
    const cwd = path.resolve(base, String(call.cwd || '.'))
    if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) return no(`There is no folder ${cwd}.`)

    const find = FIND.exec(command)?.[1].trim()
    if (find) return this.find(who, find, cwd, signal)

    // The same one again while it is still on its way: once is enough.
    let x = [...this.all.values()].find((o) => !over(o.run) && o.run.jobId === job.id && o.run.by === who.agentId && o.run.command === command && o.run.cwd === cwd)
    if (!x) {
      const what = String(call.what || '').trim().slice(0, 200) || 'A command'
      const right = mayUseShell(session.account, session.chat, may.permission)
      if (typeof right === 'string') return no(right)
      const held = call.fresh === true ? null : await this.holds(job.id, command, cwd)
      if (held) {
        const min = Math.max(1, Math.round((Date.now() - held.run.endedAt!) / 60_000))
        return `Not run again: this check passed ${min} min ago (${held.run.id}) and not a file in the project has changed since. This is that result, reused. It is not a fresh proof; to run it all the same, call run with fresh: true.\n\n${this.say(held)}`
      }
      if (signal?.aborted) return no('Not started. This work was stopped.')
      const keyed = await this.host.keys?.(who, { command, names: call.keys, what, signal: signal ?? new AbortController().signal })
      if (keyed && 'no' in keyed) return no(keyed.no)
      // Who was asked for the key saw the command and said yes to both.
      if (right.ask && !keyed?.asked) {
        const r = await this.host.ask(who, { toolName: 'Bash', title: '', detail: what, input: { command, description: what, ...(cwd !== base ? { cwd } : {}) }, canRemember: false, signal: signal ?? new AbortController().signal, personOnly: right.personOnly })
        if (r.decision === 'deny') return no(r.note ? `Not started: ${r.note}` : 'The person said no to this command.')
      }
      const far = await this.host.reach?.(who, command, cwd)
      if (far) return no(far)
      const after = this.engine.may(job.id)
      if (signal?.aborted || typeof after === 'string') return no(`Not started. ${typeof after === 'string' ? after : 'This work was stopped.'}`)
      const made = this.make(job, { by: who.agentId, taskId, command, cwd, what, again: call.again === true && !keyed, level: may.permission, ...(keyed ? { keys: keyed.names } : {}) })
      if (typeof made === 'string') return no(made)
      x = made
      const lead = this.host.lead(session.chat)?.id === who.agentId
      if (lead && !taskId && !job.away) x.person = 1
      this.wind()
    }
    const wait = Math.max(0, Math.min(WAIT_MAX_S, Number.isFinite(call.wait) ? Number(call.wait) : WAIT_S))
    x.passed = false
    // Its end, or the person who has the agent go on without it (pass).
    await this.until(x, wait * 1000, signal, () => over(x.run) || !!x.passed)
    if (over(x.run) && !signal?.aborted) {
      this.told(x)
      await this.addWords(x)
      return this.say(x) + (await this.tip(who, x))
    }
    return `${x.run.id}: ${this.standingOf(x)}. You are called when it ends. Do something else now, or end your reply; do not sleep or ask for it again and again.`
  }

  private readonly finding = new Map<string, AbortController>()
  /** `find-change <check>`: which change broke it. Longer than a call may last, it is told later. */
  private async find(who: Who, check: string, cwd: string, signal?: AbortSignal): Promise<string | ToolOutput> {
    if (!this.host.hunt) return no('Not in this chat.')
    if (this.finding.has(who.chatId)) return no('It is being looked for already. You are told what comes of it.')
    const stop = new AbortController()
    this.finding.set(who.chatId, stop)
    const said = this.host.hunt(who, { command: check, cwd }, stop.signal).then(
      (r) => ('no' in r ? `The change that broke it was not found: ${r.no}` : culpritNote(r)),
      (e: Error) => `The change that broke it was not found: ${e.message}`,
    ).finally(() => this.finding.delete(who.chatId))
    const over_ = new Promise<null>((r) => { setTimeout(() => r(null), WAIT_MAX_S * 1000).unref(); signal?.addEventListener('abort', () => r(null), { once: true }) })
    const soon = await Promise.race([said, over_])
    if (soon !== null) return soon
    if (signal?.aborted) {
      stop.abort()
      return no('Stopped.')
    }
    void said.then((text) => { if (!this.closed && !stop.signal.aborted) this.host.wake(who, `<note from="Ensemble">\n${text}\n</note>`) })
    return 'The app is trying it out in a copy, at most ten minutes. You are told what it finds. Do something else now, or end your reply.'
  }

  /** A check that fails now and passed before: that the app can look for the change, in one line. */
  private async tip(who: Who, { run, words }: Live): Promise<string> {
    // One that fails now and then was broken by no change.
    if (run.state !== 'ended' || !run.code || !this.host.passedBefore || words?.includes(NOW_AND_THEN) || !onlyChecks(run.command, run.cwd)) return ''
    const at = await this.host.passedBefore(who, run.command).catch(() => undefined)
    return at ? `\n\nIt passed at ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. If the cause is not plain, run "find-change ${run.command}": the app tries out in a copy which change broke it.` : ''
  }

  /** A check that passed and whose result still holds. When in doubt there is none. */
  private async holds(jobId: string, command: string, cwd: string): Promise<Live | null> {
    const x = [...this.all.values()].filter((o) => o.run.jobId === jobId && o.run.command === command && o.run.cwd === cwd && over(o.run)).sort((a, b) => (b.run.endedAt || 0) - (a.run.endedAt || 0))[0]
    if (!x?.still?.start || !x.still.end || !x.closed || x.run.state !== 'ended' || x.run.code !== 0 || x.t !== 1) return null
    const took = x.run.endedAt! - (x.run.startedAt ?? x.run.endedAt!)
    if (took < this.times.worth || Date.now() - x.run.endedAt! > HOLDS_MS || Date.now() < x.run.endedAt!) return null
    const [end, is] = await Promise.all([x.still.end, trackedPrint(cwd)])
    const { start } = x.still
    if (!end || !is || start.root !== is.root || start.print !== end.print || end.print !== is.print || !(await untouched(is.left, x.run.endedAt!, Math.min(4000, took / 3)))) return null
    // Something may have been written while this was looked at.
    return (await trackedPrint(cwd))?.print === end.print ? x : null
  }

  async runs(session: AgentSession, call: RunsCall): Promise<string | ToolOutput> {
    const mine = [...this.all.values()].filter((x) => this.chatOf(x) === session.chat.id && x.run.by)
    if (!call.id) {
      const list = mine.filter((x) => !over(x.run) || Date.now() - (x.run.endedAt || 0) < 24 * 3600_000).slice(-20)
      if (!list.length) return 'No commands were started with run here.'
      return list.map((x) => `${x.run.id}: ${x.run.what}: ${this.standingOf(x)}`).join('\n')
    }
    const x = mine.find((o) => o.run.id === call.id)
    if (!x) return no(`There is no command ${call.id} here.`)
    if (call.stop) {
      // Someone else's work: theirs, the lead's or the person's to end.
      if (x.run.by !== session.account.id && this.host.lead(session.chat)?.id !== session.account.id) return no('Only whoever started it, or the lead, can end it.')
      if (!over(x.run)) this.end(x)
      if (x.run.by === session.account.id) this.told(x)
      await this.until(x, 10_000, undefined, () => !!x.closed)
    }
    if (over(x.run) && x.run.by === session.account.id) this.told(x)
    return this.say(x, Math.max(1, Math.min(400, Number(call.tail) || TAIL_LINES)))
  }

  // ───────────── the other parts and the window ─────────────

  async check(job: Job, call: { command: string; cwd: string; what: string }, signal?: AbortSignal): Promise<{ run: Run; tail: string }> {
    const may = this.engine.may(job.id)
    if (typeof may === 'string') throw new Error(may)
    let x = [...this.all.values()].find((o) => !over(o.run) && o.run.jobId === job.id && !o.run.by && o.run.command === call.command && o.run.cwd === call.cwd)
    if (!x) {
      const made = this.make(job, { by: '', command: call.command, cwd: call.cwd, what: call.what, again: true, level: may.permission })
      if (typeof made === 'string') throw new Error(made)
      x = made
      this.wind()
    }
    await this.until(x, Infinity, signal)
    if (signal?.aborted && !over(x.run)) this.end(x)
    return { run: { ...x.run }, tail: lastLines(tailOf(this.folder(x)).text, TAIL_LINES) }
  }

  /** The last lines of what a command said, for the record of the chat. */
  tail(runId: string): string {
    const x = this.all.get(runId)
    return x?.t ? lastLines(tailOf(this.folder(x)).text, TAIL_LINES) : ''
  }

  get(runId: string): Run | null {
    return this.all.get(runId)?.run ?? null
  }

  lined(chatId: string): boolean {
    return [...this.tasks.values()].some((t) => t.chatId === chatId)
  }

  open(jobId: string): number {
    return [...this.all.values()].filter((x) => x.run.jobId === jobId && !over(x.run)).length
  }

  room(): RoomView {
    const list = [...this.all.values()]
    const queued = list.filter((x) => x.run.state === 'queued').length
    const why = this.why ?? list.find((x) => x.run.state === 'queued' && x.why)?.why
    return { running: list.filter((x) => x.run.state === 'running').length, queued: queued + this.tasks.size, ...(queued && why ? { why } : {}) }
  }

  crowded(): string | undefined {
    this.computer.look()
    return this.computer.full([...this.all.values()].filter((x) => x.run.size === 'heavy' && x.run.state === 'running').length)
  }

  list(chatId: string): ReturnType<RunsPart['list']> {
    return [...this.all.values()].filter((x) => !over(x.run) && this.chatOf(x) === chatId).map((x) => {
      const u = this.host.times()?.usual(x.run.cwd, x.run.command)?.usual
      return { run: this.view(x), held: x.held > 0 && !!x.run.by, ...(x.run.state === 'queued' && (x.why ?? this.why) ? { why: x.why ?? this.why } : {}), ...(u ? { usual: { mid: u.mid, hi: u.hi, ...(u.atLeast ? { atLeast: true } : {}) } } : {}) }
    })
  }

  pass(runId: string): boolean {
    const x = this.all.get(runId)
    if (!x || over(x.run) || !x.run.by) return false
    x.passed = true
    if (x.held) {
      // In the middle of a reply, in its call of `run`: that call comes back now.
      for (const f of [...x.waiters]) f()
      return true
    }
    const who = whoOf(this.chatOf(x), x.run.by)
    if (this.host.busy(who)) return true
    this.host.waitsFor(who, [])
    return this.host.wake(who, `<command id="${x.run.id}" state="going on">\n${goOnWords(x.run.what)}\n</command>`, { taskId: x.run.taskId })
  }

  stop(runId: string): JobReply<RunView> {
    const x = this.all.get(runId)
    if (!x) return NONE
    if (!over(x.run)) this.end(x, 'by the person')
    return { ok: true, value: this.view(x) }
  }

  first(runId: string): JobReply<RunView> {
    const x = this.all.get(runId)
    if (!x) return NONE
    if (x.run.state !== 'queued') return { ok: false, why: 'It is not waiting any more.' }
    x.person = 2
    this.wind()
    return { ok: true, value: this.view(x) }
  }

  watch(runId: string, on: boolean): JobReply<{ text: string; at: number }> {
    const x = this.all.get(runId)
    if (!x) return NONE
    if (!on) {
      x.watch = undefined
      return { ok: true, value: { text: '', at: 0 } }
    }
    const { text, place, size } = tailOf(this.folder(x))
    x.watch = over(x.run) ? undefined : { place, at: size, text: new TextDecoder() }
    if (x.run.state === 'queued') x.person = 2
    return { ok: true, value: { text, at: Math.max(0, size - Buffer.byteLength(text)) } }
  }

  // ───────────── Stop ─────────────

  stopped(job: Job): void {
    this.finding.get(job.chatId)?.abort()
    for (const x of this.all.values()) if (x.run.jobId === job.id) this.end(x)
    for (const [id, t] of this.tasks) if (t.chatId === job.chatId) this.tasks.delete(id)
  }

  /** Put aside: a command would keep the computer busy for the person who is back. Its agent hears of it when it goes on. */
  rested(job: Job): void {
    for (const x of this.all.values()) if (x.run.jobId === job.id) this.end(x, 'because the work was put aside')
  }

  agentStopped(who: Who): void {
    for (const x of this.all.values()) {
      if (this.chatOf(x) !== who.chatId || x.run.by !== who.agentId) continue
      this.end(x)
      this.told(x)
    }
  }

  forget(chatId: string): void {
    this.finding.get(chatId)?.abort()
    // A keeper whose folder goes ends by itself as well (keeper-script.ts).
    for (const [id, x] of this.all) {
      if (this.chatOf(x) !== chatId) continue
      this.end(x)
      this.all.delete(id)
    }
    for (const [id, t] of this.tasks) if (t.chatId === chatId) this.tasks.delete(id)
  }

  // ───────────── replies ─────────────

  turnStart(session: AgentSession, pending: Pending): void {
    this.begun.delete(session.key)
    for (const x of this.of(session)) {
      if (!x.called) continue
      if (pending.text.includes(`<command id="${x.run.id}"`)) {
        x.called = false
        if (over(x.run)) this.told(x)
      }
    }
    if (this.of(session).length) this.show(session, false)
  }

  turnEnd(session: AgentSession, pending: Pending, ev: TurnEnd): boolean {
    const mine = this.of(session).filter((x) => (x.run.taskId || '') === (pending.taskId || ''))
    if (!mine.length) return false
    const text = ev.resultText.trim()
    // A finished report says that it waits for nothing more: a server that stays on, for one.
    if (ev.status === 'done' && pending.kind !== 'ask' && text && (saysDone(text) || incompleteReport(text))) {
      for (const x of mine) if (over(x.run)) this.told(x)
      return false
    }
    const waits = mine.filter((x) => (!over(x.run) && !x.passed) || (over(x.run) && !x.run.told))
    if (!waits.length) return false
    this.show(session, ev.status === 'done')
    // After the hub has settled this reply.
    this.wind(0)
    return ev.status === 'done' && pending.kind !== 'ask'
  }

  /** Someone who sleeps to wait for a command is told once, in a friendly way, that this is not needed. */
  step(session: AgentSession, ev: RuntimeEvent): void {
    if (this.sleepers.get(session.key) === 'told') return
    if ((ev.type === 'tool-start' || ev.type === 'tool-input') && SLEEPS.test(String((ev.input as { command?: unknown } | undefined)?.command ?? ''))) this.sleepers.set(session.key, 'saw')
    else if (ev.type === 'tool-end' && this.sleepers.get(session.key) === 'saw' && this.offered(session)) {
      if (session.nudge('A note from the app: you need not sleep or look again and again for a command to end. Start it with the `run` tool and end your reply, or do something else: you are called with the result.')) this.sleepers.set(session.key, 'told')
    }
  }

  // ───────────── how many agents ─────────────

  /** How many a chat may have. How many are at work at once is another matter: the rest wait in line (holdTask). */
  agents(): number {
    return this.computer.live()
  }

  private atWork(): number {
    for (const [k, at] of this.begun) if (now() - at > 5000) this.begun.delete(k)
    return this.host.atWork() + this.begun.size
  }

  holdTask(task: Task, _job: Job | null, note?: string): boolean {
    const key = `${task.chatId}:${task.to}`
    // Tasks are numbered in each chat: "t3" alone is one in every chat.
    const mine = `${task.chatId}:${task.id}`
    if (this.atWork() < this.computer.agents()) {
      this.tasks.delete(mine)
      this.begun.set(key, now())
      return false
    }
    this.tasks.set(mine, { chatId: task.chatId, taskId: task.id, note })
    this.wind()
    return true
  }

  // ───────────── one command ─────────────

  private folder(x: Live): string {
    return path.join(this.dir, x.run.jobId, 'runs', x.run.id, `t${Math.max(1, x.t)}`)
  }
  private chatOf(x: Live): string {
    return this.engine.jobs.get(x.run.jobId)?.chatId ?? ''
  }
  private of(session: AgentSession): Live[] {
    return [...this.all.values()].filter((x) => x.run.by === session.account.id && this.chatOf(x) === session.chat.id)
  }

  private make(job: Job, o: Pick<Run, 'by' | 'taskId' | 'command' | 'cwd' | 'what' | 'again' | 'keys'> & { level: string }): Live | string {
    const { level, ...rest } = o
    const run: Run = { id: uid('r'), jobId: job.id, ...rest, state: 'queued', size: sizeOf(o.command, this.host.times()?.usual(o.cwd, o.command)?.usual.mid), queuedAt: Date.now() }
    const x: Live = { v: 1, run, t: 0, cut: 0, never: 0, level, waiters: new Set(), held: 0, pokes: 0 }
    const NOT = 'It could not be written down, so it was not started. Check the free space on this drive.'
    if (!this.save(x)) return NOT
    const r = this.engine.jobs.add(job.id, 'runs', run.id)
    if (!r.ok) {
      fs.rmSync(path.join(this.dir, job.id, 'runs', run.id), { recursive: true, force: true })
      return r.why
    }
    this.all.set(run.id, x)
    this.emit(x)
    return x
  }

  private save(x: Live): boolean {
    const { v, run, t, cut, never, level, why } = x
    const file = path.join(this.dir, run.jobId, 'runs', run.id, 'run.json')
    let ok = false
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      ok = writeJson(file, { v, run, t, cut, never, level, why } satisfies Saved)
    } catch { /* the drive is full or gone: tried again */ }
    x.unsaved = !ok
    return ok
  }

  /** Every change of a command: on disk, then to the window. False: the disk did not take it. */
  private set(x: Live, patch: Partial<Run>): boolean {
    Object.assign(x.run, patch)
    const ok = this.save(x)
    this.emit(x)
    return ok
  }

  private told(x: Live): void {
    x.called = false
    if (!x.run.told) this.set(x, { told: true })
  }

  /** Puts it in its place: running, with everything written before the first step. */
  private async begin(x: Live): Promise<void> {
    const shell = this.found()
    if (!shell) return
    x.busy = true
    try {
      if (x.run.size === 'heavy') {
        // A full drive is cleaned up first; if that is not enough it waits here, and goes on by itself.
        const room = (x.room = new AbortController())
        const no = await this.host.storage().untilRoom([x.run.cwd, this.dir], { signal: room.signal, say: (words) => { x.why = words; this.emit(x) } })
        x.room = undefined
        if (over(x.run) || this.closed) return
        if (no) return this.end(x, no)
        x.why = undefined
        if (this.stillMay(x) !== true) return
      }
      const before = { state: x.run.state, startedAt: x.run.startedAt }
      x.t++
      if (!this.set(x, { state: 'running', startedAt: Date.now(), endedAt: undefined, code: undefined, pid: undefined, born: undefined })) {
        // Not written, so not done.
        x.t--
        Object.assign(x.run, before)
        this.why = 'this drive is full'
        return
      }
      const dir = this.folder(x)
      this.touch(true)
      if (x.t === 1 && x.run.by && onlyChecks(x.run.command, x.run.cwd)) x.still = { start: await trackedPrint(x.run.cwd) }
      if (x.run.keys) return await this.withKeys(x, dir, shell)
      await prepare(dir, { command: x.run.command, cwd: x.run.cwd, alive: path.join(this.dir, 'alive'), shell })
      // Stopped while that was written.
      if (over(x.run) || this.closed) return void claim(dir)
      x.launched = now()
      x.beat = undefined
      await launch(dir, this.dir, shell)
    } catch (e) {
      console.error('[run]', (e as Error).message)
      // Whether it began is decided by its own files (follow).
      x.launched = now() - this.times.come
    } finally {
      x.busy = false
    }
  }

  /** The app runs it itself: what it says is blanked before it is written anywhere (src/main/keys/runner.ts). */
  private async withKeys(x: Live, dir: string, shell: Shell): Promise<void> {
    try {
      if (!this.host.keyed) throw new Error('This app has no safe.')
      await this.host.keyed.start({ chatId: this.chatOf(x), names: x.run.keys!, dir, command: x.run.command, cwd: x.run.cwd, shell, over: () => this.wind(0) })
    } catch (e) {
      x.why = (e as Error).message
      if (!over(x.run)) this.set(x, { state: 'lost', endedAt: Date.now() })
      return this.close(x)
    }
    x.launched = now()
    x.beat = undefined
  }

  /** Looks at what became of a command that was started. The same after a second and after a restart. */
  private async follow(x: Live): Promise<void> {
    if (x.busy || x.closed || x.run.state === 'queued') return
    x.busy = true
    try {
      const dir = this.folder(x)
      const life = !x.t ? ({ is: 'never' } as Life) : x.run.keys ? this.host.keyed?.life(dir) ?? ({ is: 'gone', at: 0 } as Life) : await lifeOf(dir)
      const t = now()
      if (life.is === 'ended') return this.done(x, life)
      if (life.is === 'coming' && (t - (x.launched ?? 0) < this.times.come && !over(x.run) || !claim(dir))) return
      if (life.is === 'never' || life.is === 'coming') {
        if (over(x.run)) return this.close(x)
        // Certain: not one step of it was done, so it can simply be started again.
        x.never++
        if (x.never < START_MAX) return void this.set(x, { state: 'queued', startedAt: undefined })
        x.why = 'it could not be started'
        this.set(x, { state: 'lost', endedAt: Date.now() })
        return this.close(x)
      }
      if (life.is === 'gone') return this.gone(x, life.at)
      if (x.run.pid !== life.pid) this.set(x, { pid: life.pid, born: life.born })
      if (x.beat?.at !== life.beat) x.beat = { at: life.beat, seen: Date.now() - life.beat > this.times.still ? t - this.times.still : t }
      if (t - x.beat.seen >= this.times.still) {
        const ours = await isOurs(life.pid, life.born)
        if (ours === false) return this.gone(x, life.beat)
        // No answer says nothing: asked again in a while.
        x.beat.seen = now() - (ours ? 0 : this.times.still / 2)
      }
      if (over(x.run)) {
        // Asked for again: a stop before the last close may not have been written.
        askStop(dir)
        x.stopAt ??= t
        const asked = t - x.stopAt
        if (asked > this.times.stop && (asked > SWEEP_MS || Date.now() - life.beat > this.times.stop)) {
          x.stopAt = t
          await endHard(life.pid, life.born, dir)
        }
      }
    } finally {
      x.busy = false
    }
  }

  private done(x: Live, life: Extract<Life, { is: 'ended' }>): void {
    if (life.how === 'left') {
      x.why = 'the app was closed for too long'
      return this.gone(x, life.at)
    }
    if (over(x.run)) {
      this.set(x, { endedAt: life.at })
      return this.close(x)
    }
    this.set(x, { state: life.how === 'stopped' ? 'stopped' : 'ended', code: life.code, endedAt: life.at })
    if (x.still?.start && !life.code) x.still.end = trackedPrint(x.run.cwd)
    if (life.how === 'ended') this.host.times()?.record(x.run.cwd, x.run.command, life.at - (x.run.startedAt ?? life.at), life.code ? 'fail' : 'ok')
    this.close(x)
  }

  /** Its process is no more and left no word: switched off, crashed, or ended by somebody else. */
  private gone(x: Live, at: number): void {
    // Without its keeper the command itself may still run. Nothing is said and nothing started again before it is ended.
    const dir = this.folder(x)
    if (!swept(dir)) {
      if (this.sweeps(x, dir)) return
      // Not certain that it is over: then never twice.
      x.run.again = false
    }
    x.sweepAt = x.sent = undefined
    if (over(x.run)) return this.close(x)
    x.cut++
    // While the person can still say "Not now" it waits in its place: cut off is not lost.
    if (x.run.again && x.cut <= AGAIN_MAX && (this.stillMay(x) === true || this.counting(x))) return void this.set(x, { state: 'queued', startedAt: undefined, pid: undefined, born: undefined })
    this.set(x, { state: 'lost', endedAt: at || Date.now() })
    this.close(x)
  }

  /** Sends somebody to end what a killed keeper left running. True: that is being done. */
  private sweeps(x: Live, dir: string): boolean {
    const shell = this.found()
    const t = now()
    x.sweepAt ??= t
    if (!shell || t - x.sweepAt > SWEEP_MS) return false
    const sign = sweeping(dir, this.times.stop * 2)
    const since = x.sent ? t - x.sent.at : Infinity
    // On a full computer it can take long to come at all: that is waited for. One that came and shows no sign has ended in the middle of it.
    if (sign || since < this.times.stop * 2 || (sign === undefined && since < SWEEP_COME_MS)) return true
    const n = (x.sent?.n ?? 0) + 1
    if (n > SWEEPS_MAX) return false
    const sent = (x.sent = { at: t, n })
    launch(dir, this.dir, shell, true).catch(() => { sent.at = -Infinity })
    return true
  }

  private close(x: Live): void {
    x.closed = true
    this.lookIn(x)
    x.watch = undefined
    for (const f of [...x.waiters]) f()
    this.wind(0)
  }

  /** Ends it. The state is written first, then its process is asked, then made to. */
  private end(x: Live, why?: string): void {
    if (x.closed || over(x.run) && x.stopAt) return
    const ran = x.run.state !== 'queued'
    if (why) x.why = why
    if (!over(x.run)) this.set(x, { state: 'stopped', endedAt: Date.now() })
    x.stopAt = now()
    x.room?.abort()
    if (!ran || !x.t) return this.close(x)
    const dir = this.folder(x)
    // It has not come yet and now never will; or it is asked. Whether it is gone is looked at in the next rounds.
    if (!claim(dir) && !askStop(dir) && x.run.pid && x.run.born) void endHard(x.run.pid, x.run.born, dir)
    for (const f of [...x.waiters]) f()
    this.wind(0)
  }

  /** true: it may start. 'later': not now. Words: never again. */
  private stillMay(x: Live): true | 'later' | string {
    const job = this.engine.jobs.get(x.run.jobId)
    if (!job || isOver(job.state)) return 'its job is over'
    if (!mayStart(job.state)) return 'later'
    const may = this.engine.may(job.id)
    if (typeof may === 'string') return 'later'
    if (LEVELS.indexOf(may.permission) < LEVELS.indexOf(x.level)) return 'this chat may do less now than when it was asked for'
    if (x.run.by && this.host.gate(whoOf(job.chatId, x.run.by))) return 'later'
    return x.before && this.counting(x) ? 'later' : true
  }

  /**
   * The job goes on in a moment, unless the person says not now. Until then nothing from before the start begins by
   * itself and nobody is woken. What somebody at work asks for now is not held: the person set them to it.
   */
  private counting(x: Live): boolean {
    const job = this.engine.jobs.get(x.run.jobId)
    return !!job && !!this.engine.away?.holds(job)
  }

  /** Something ended and the agent who asked for it has not heard so yet, but will: the job is not over before that. */
  owed(jobId: string): boolean {
    return [...this.all.values()].some((x) => x.run.jobId === jobId && !!x.run.by && over(x.run) && !x.run.told && !x.deaf && this.canCall(x))
  }

  private until(x: Live, ms: number, signal?: AbortSignal, enough = (): boolean => over(x.run)): Promise<void> {
    return new Promise((resolve) => {
      if (enough() || signal?.aborted || this.closed) return resolve()
      x.held++
      const done = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', done)
        x.waiters.delete(look)
        x.held--
        resolve()
      }
      const look = (): void => { if (enough() || this.closed) done() }
      const timer = Number.isFinite(ms) ? setTimeout(done, ms) : undefined
      signal?.addEventListener('abort', done)
      x.waiters.add(look)
    })
  }

  // ───────────── the round ─────────────

  /** Once a second while anything is open, at once when something changed, and not at all otherwise. */
  private wind(soon?: number): void {
    if (this.closed) return
    if (!this.timer) {
      this.timer = setInterval(() => void this.round(), this.times.tick)
      this.timer.unref()
    }
    // What changed during a round is not missed by it.
    if (this.rounding) this.more = true
    else if (soon !== undefined) setTimeout(() => void this.round(), soon).unref()
    else void this.round()
  }

  private rounding: Promise<void> | null = null
  private more = false
  private round(): Promise<void> {
    if (this.closed) return Promise.resolve()
    return (this.rounding ??= this.go().catch((e: unknown) => {
      // The checks end the app in the middle by an error of their own.
      if (!this.closed) console.error('[run]', (e as Error).message)
    }).finally(() => {
      this.rounding = null
      if (!this.more) return
      this.more = false
      this.wind(0)
    }))
  }

  private async go(): Promise<void> {
    const open = [...this.all.values()].filter((x) => !x.closed)
    this.touch()
    this.computer.look()
    const looks = Promise.all(open.map(async (x) => {
      if (x.unsaved) this.save(x)
      // Taken or stopped, whoever did it: nothing of it runs on.
      const job = this.engine.jobs.get(x.run.jobId)
      if (!over(x.run) && job && isOver(job.state)) this.end(x)
      await this.follow(x)
      await this.lookIn(x)
    }))
    // Asking the system about one that has gone silent can take many seconds. The others do not wait for that: whoever is
    // still being looked at is left out until it is done (busy).
    let timer: NodeJS.Timeout | undefined
    await Promise.race([looks, new Promise((r) => { timer = setTimeout(r, LOOK_MS) })])
    clearTimeout(timer)
    looks.catch((e: unknown) => { if (!this.closed) console.error('[run]', (e as Error).message) })
    if (this.closed) return
    this.startNext()
    this.beginTasks()
    this.callThem()
    this.tellRoom()
    const idle = [...this.all.values()].every((x) => x.closed && !x.unsaved && (x.run.told || x.called || !x.run.by || !this.canCall(x))) && !this.tasks.size
    if (idle && this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Shows the keepers that the app is there. */
  private touch(force = false): void {
    if (!force && (now() - this.touched < 30_000 || ![...this.all.values()].some((x) => x.run.state === 'running'))) return
    this.touched = now()
    const file = path.join(this.dir, 'alive')
    try {
      const at = new Date()
      fs.utimesSync(file, at, at)
    } catch {
      try { fs.writeFileSync(file, '') } catch { /* a full drive: tried again in a second */ this.touched = 0 }
    }
  }

  private startNext(): void {
    const tasks = new Map<string, Task[]>()
    const behind = (x: Live): number => {
      if (!x.run.taskId) return 0
      const chatId = this.chatOf(x)
      if (!tasks.has(chatId)) tasks.set(chatId, this.host.tasks(chatId).filter((t) => t.status === 'queued' && t.waitingOn?.length))
      const seen = new Set([x.run.taskId])
      for (let grew = true; grew;) {
        grew = false
        for (const t of tasks.get(chatId)!) if (!seen.has(t.id) && t.waitingOn!.some((id) => seen.has(id))) { seen.add(t.id); grew = true }
      }
      return seen.size - 1
    }
    this.why = undefined
    const line = lineUp([...this.all.values()].filter((x) => x.run.state === 'queued' && !x.busy).map((x) => ({ x, id: x.run.id, queuedAt: x.run.queuedAt, person: x.person, behind: behind(x) })), Date.now())
    let heavy = [...this.all.values()].filter((x) => x.run.size === 'heavy' && (x.run.state === 'running' || (over(x.run) && !x.closed))).length
    for (const { x } of line) {
      const may = this.stillMay(x)
      // Its job must know of it first: after a crash nobody would look for a command that is in no record.
      if (may === 'later' || !this.engine.jobs.written(x.run.jobId)) continue
      if (may !== true) {
        this.end(x, may)
        continue
      }
      if (x.run.size === 'heavy') {
        // In their order: a later one does not slip past the one that waits.
        this.why ??= this.computer.full(heavy)
        if (this.why) continue
        heavy++
      }
      void this.begin(x)
    }
  }

  private beginTasks(): void {
    for (const [key, t] of this.tasks) {
      const task = this.host.tasks(t.chatId).find((o) => o.id === t.taskId)
      if (task?.status !== 'queued') {
        this.tasks.delete(key)
        continue
      }
      if (this.atWork() >= this.computer.agents()) return
      this.tasks.delete(key)
      this.host.begin(t.chatId, t.taskId, t.note)
    }
  }

  // ───────────── calling an agent ─────────────

  private canCall(x: Live): boolean {
    const job = this.engine.jobs.get(x.run.jobId)
    if (!job || isOver(job.state)) return false
    if (!x.run.taskId) return true
    const t = this.host.tasks(job.chatId).find((o) => o.id === x.run.taskId)
    return !!t && (t.status === 'running' || t.status === 'queued') && t.to === x.run.by
  }

  private callThem(): void {
    const groups = new Map<string, Live[]>()
    for (const x of this.all.values()) {
      if (!x.run.by || x.called || x.held || x.run.told || (!over(x.run) && !this.lingers(x)) || !this.canCall(x) || this.counting(x)) continue
      const key = `${this.chatOf(x)}|${x.run.by}|${x.run.taskId || ''}`
      groups.set(key, [...(groups.get(key) || []), x])
    }
    for (const list of groups.values()) {
      const { by, taskId, jobId } = list[0]!.run
      const chatId = this.engine.jobs.get(jobId)!.chatId
      const who = whoOf(chatId, by)
      // In the middle of a reply: it is told when that ends (turnEnd).
      if (this.host.busy(who)) continue
      const owed = !!taskId
      const ended = list.filter((x) => over(x.run))
      // What the app has to add comes with the call; it is there in a moment.
      if (this.host.after && ended.some((x) => x.words === undefined)) { void Promise.all(ended.map((x) => this.addWords(x))).then(() => this.wind()); continue }
      const text = ended.length ? calledWith(ended.map((x) => this.said(x)), owed) : stillGoing(this.said(list[0]!), owed)
      const now_ = ended.length ? ended : [list[0]!]
      // Before the call: the reply may begin within it.
      for (const x of now_) x.called = true
      if (this.host.wake(who, text, { taskId })) {
        for (const x of now_) {
          x.deaf = false
          if (!over(x.run)) { x.pokes++; x.called = false }
        }
      } else for (const x of now_) { x.called = false; x.deaf = true }
    }
  }

  /** It runs and runs, and somebody may be waiting for nothing: after half an hour, then an hour, then two. */
  private lingers(x: Live): boolean {
    if (x.run.state !== 'running' || (!x.run.taskId && x.pokes)) return false
    const usual = this.host.times()?.usual(x.run.cwd, x.run.command)?.usual.hi ?? 0
    return Date.now() - (x.run.startedAt ?? Date.now()) > Math.max(this.times.tell, usual * 1.5) * 2 ** x.pokes
  }

  /** What the agent's row says it waits for. */
  private show(session: AgentSession, rests: boolean): void {
    const list = rests ? this.of(session).filter((x) => !over(x.run)) : []
    this.host.waitsFor(whoOf(session.chat.id, session.account.id), list.map((x) => ({ what: x.run.what, since: x.run.startedAt ?? x.run.queuedAt })))
  }

  // ───────────── words ─────────────

  /** What the app adds to its result, once (src/main/after-step.ts). */
  private async addWords(x: Live): Promise<void> {
    if (x.words !== undefined) return
    const { command, cwd, state, code, by } = x.run
    const words = state !== 'ended' || !this.host.after ? '' : await this.host.after(whoOf(this.chatOf(x), by), { command, cwd, output: tailOf(this.folder(x)).text, failed: code !== 0 }).catch(() => '')
    x.words ??= words
  }

  private said(x: Live, lines = TAIL_LINES): Said {
    const dir = this.folder(x)
    return { run: x.run, tail: x.t ? lastLines(tailOf(dir).text, lines) : '', file: path.join(dir, 'out.log'), why: x.run.state === 'queued' ? x.why ?? this.why : x.why, words: x.words }
  }
  private say(x: Live, lines?: number): string {
    return report(this.said(x, lines))
  }
  private standingOf(x: Live): string {
    return standing(x.run, Date.now(), x.run.state === 'queued' ? x.why ?? this.why : x.why)
  }

  private view(x: Live): RunView {
    const { pid: _p, born: _b, told: _t, ...run } = x.run
    const place = run.state === 'queued' ? [...this.all.values()].filter((o) => o.run.state === 'queued' && (o === x || (o.person ?? 0) > (x.person ?? 0) || ((o.person ?? 0) === (x.person ?? 0) && o.run.queuedAt < run.queuedAt))).length : undefined
    return { ...run, chatId: this.chatOf(x), ...(place ? { place } : {}) }
  }

  private emit(x: Live): void {
    if (!this.closed) this.host.emit({ type: 'run', chatId: this.chatOf(x), run: this.view(x) })
  }

  private tellRoom(): void {
    const room = this.room()
    const key = JSON.stringify(room)
    if (key === this.roomTold) return
    this.roomTold = key
    this.host.emit({ type: 'room', room })
  }

  private async lookIn(x: Live): Promise<void> {
    const w = x.watch
    if (!w || w.busy) return
    w.busy = true
    try {
      for (let i = 0; i < 8; i++) {
        const got = await newOutput(this.folder(x), w.place)
        if (!got.length || this.closed) return
        this.host.emit({ type: 'run-out', chatId: this.chatOf(x), id: x.run.id, text: w.text.decode(got, { stream: true }), at: w.at })
        w.at += got.length
      }
    } finally {
      w.busy = false
    }
  }
}

const no = (text: string): ToolOutput => ({ text, isError: true })
const NONE = { ok: false as const, why: 'There is no such command.' }
