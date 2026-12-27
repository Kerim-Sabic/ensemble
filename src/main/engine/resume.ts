import fs from 'node:fs'
import path from 'node:path'
import { NOT_YOURS, OWN_CHOICE, REFUSED_WORDS, defaultFor, whyFor } from '@shared/decide'
import { UNSAVED, mayStart, type Aside, type Check, type Job, type JobReply, type Waits } from '@shared/job'
import type { Chat, Item, Task } from '@shared/types'
import type { AgentSession, Pending, TurnEnd } from '../session'
import type { Engine } from './index'
import type { AskNow, AwayPart, EngineHost } from './part'

// Part B: a job goes on by itself after whatever came between, and does what it can while nobody is here.
//
// What a job is doing is never kept twice. look() reads it from what is there (who is at work, which tasks are open,
// what waits, what the last reply was) and moves the job to the state that says so. Going on after a restart goes
// through the same door as the person's own Continue (Hub.resumeChat), so nothing is started a second time by it.

/** Time as the engine sees it. The checks make a night of it pass in a second. */
export const pace = { wait: (ms: number): number => ms }

const MIN = 60_000
/** After a restart, when the person did not hand the job over: this long to say "Not now". */
const COUNTDOWN = MIN
/** A provider that does not answer is tried again after so many minutes, then every fifteen. */
const TRIES = [1, 2, 5, 10]
const TRY = 15
/** How long a question of a job that was handed over waits for the person, who may still be at the door. */
const DOOR = 2 * MIN
/** An OK given afterwards counts for the next request within this time. */
const ALLOWED = 10 * MIN
/** Nothing has to be going on for this long before a job is called ready. */
const STILL = 1500
/** A report is put in front of its reader again this often before the person is asked. */
const TOLD = 3
const LOOK = 5000
/** Steps of work are noted at most this often. */
const STEP = 30_000

/** The connection or the provider's own service, not the work. */
const DOWN = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|fetch failed|network|connection (?:error|closed|lost|reset|refused|timed out|failed)|(?:stream|request) (?:closed|disconnected|ended|timed? ?out)|timed? ?out|overloaded|service unavailable|temporarily unavailable|bad gateway|gateway time|internal server error|server error|\b(?:500|502|503|504|520|522|524|529)\b/i
const DIED = /stopped unexpectedly|process exited|exited with code|terminated|spawn /i
/** The provider will not do it, or not for this account. The work is not sent to anybody else for that. */
const REFUSED = /usage polic|content (?:policy|filter)|violat|safety (?:system|filter|polic)|flagged|(?:account|organi[sz]ation|access)[^.]{0,40}(?:suspended|disabled|blocked|banned|terminated)|not (?:available|supported) in your (?:country|region)/i
const SET_ASIDE = 'Nobody is here to decide this, and it is not something to decide for them. Leave it exactly as it is, go on with everything else, and say at the end what waits for their answer.'

export const clock = (at: number): string => new Date(at).toLocaleString([], Math.abs(at - Date.now()) > 20 * 3600e3 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })
/** After this long nobody expects cut-off work to go on by itself: whoever opens the app then came to look something up. */
const LONG_AGO = 24 * 3600_000
const oneLine = (s: string, max = 160): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }

/** How the app ended last time. */
type Ended = 'closed' | 'updated' | 'crashed' | 'computer'
const ENDED: Record<Ended, string> = {
  closed: 'Ensemble was closed',
  updated: 'Ensemble was updated',
  crashed: 'Ensemble stopped unexpectedly',
  computer: 'The computer was restarted',
}

interface Outage { tries: number; since: number; until: number; name: string; provider: string }

export class Away implements AwayPart {
  private host: EngineHost
  private timer: NodeJS.Timeout | null = null
  private ended: Ended = 'closed'
  /** The accounts have been looked at: nothing goes on before that, a signed-in one would look signed out. */
  private ready = false
  private outages = new Map<string, Outage>()
  /** Since when nothing goes on, by job. */
  private still = new Map<string, number>()
  private soon = new Set<string>()
  private going = new Set<string>()
  /** Answers of the person on their way to the lead, by job. */
  private answering = new Map<string, number>()
  /** Went on after a restart since the app was opened. */
  private resumed = new Set<string>()
  /** A refusal or a dead end, until the person or a new reply changes it, by job. */
  private stuck = new Map<string, Waits>()
  /** When the person allowed something that had been left for them, by chat. */
  private allowed = new Map<string, number>()
  /** How often in a row a report was put in front of its reader again without being read, by job. */
  private told = new Map<string, number>()
  /** Finished steps since they were last noted, by chat. */
  private steps = new Map<string, { n: number; at: number }>()
  private settling = new Set<string>()

  constructor(private engine: Engine) {
    this.host = engine.host
  }

  private get jobs(): Engine['jobs'] {
    return this.engine.jobs
  }
  private get marker(): string {
    return path.join(this.jobs.dir, 'closed.json')
  }

  // ───────────── the app's day ─────────────

  start(): void {
    let closed = false
    try {
      closed = fs.existsSync(this.marker)
      if (closed) fs.rmSync(this.marker)
    } catch {
      /* it only decides which words are used */
    }
    this.ended = this.host.updating() ? 'updated' : closed ? 'closed' : this.host.bootedAfter(this.jobs.lastSign) ? 'computer' : 'crashed'
    const old = this.jobs.lastSign > 0 && Date.now() - this.jobs.lastSign > LONG_AGO
    for (const job of this.jobs.list()) {
      if (!mayStart(job.state)) continue
      const chat = this.host.chat(job.chatId)
      if (!chat) continue
      // A wish goes on only when there is room again, and never because the app was opened.
      if (job.spare) {
        this.jobs.go(job.id, 'paused', 'engine', { why: `${ENDED[this.ended]}. It goes on by itself when there is room again.`, rest: true })
        continue
      }
      // Nobody was in the middle of anything, only a command ran: there is nothing to go on with that they could stop.
      const only = job.state === 'waiting' && job.waiting?.on === 'command' && !chat.recovery && chat.goal?.status !== 'active'
      if (old && !job.away && !only) {
        this.jobs.go(job.id, 'paused', 'engine', { why: `${ENDED[this.ended]} while this was being worked on. That was more than a day ago, so it waits for you.` })
        continue
      }
      const at = Date.now() + (job.away || only || this.ended === 'updated' ? 0 : pace.wait(COUNTDOWN))
      this.jobs.go(job.id, 'waiting', 'engine', { waiting: { on: 'start', what: `${ENDED[this.ended]} while this was being worked on.`, until: at } })
    }
    this.timer = setInterval(() => this.tick(), Math.max(5, pace.wait(LOOK)))
    this.timer.unref?.()
  }

  signedIn(): void {
    this.ready = true
    this.tick()
  }

  woke(): void {
    // Timers stand still while the computer sleeps: what fell due meanwhile is due now.
    this.host.overdue()
    for (const job of this.jobs.list()) if (mayStart(job.state) && job.waiting?.on !== 'start') this.jobs.note(job.id, 'The computer slept, and woke up again.')
    this.tick()
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    try {
      if (fs.existsSync(this.jobs.dir)) fs.writeFileSync(this.marker, JSON.stringify({ at: Date.now() }))
    } catch {
      /* the next start then says "stopped unexpectedly" */
    }
  }

  private tick(): void {
    for (const job of this.jobs.list()) {
      if (!mayStart(job.state)) continue
      if (job.waiting?.on === 'start') {
        if (this.ready && (job.waiting.until || 0) <= Date.now()) void this.goOn(job.id)
        continue
      }
      this.look(job.id)
    }
    this.answers()
  }

  // ───────────── a job begins ─────────────

  task(task: Task, job: Job | null): void {
    const open = task.status === 'queued' || task.status === 'running'
    if (open && !job?.tasks.includes(task.id)) {
      const last = this.jobs.lastOf(task.chatId)
      // What is still ending after a Stop belongs to what was stopped.
      const chat = this.host.chat(task.chatId)
      if (last?.tasks.includes(task.id) || !chat || chat.watchId) return
      const mine = job ?? this.engine.jobFor(task.chatId, task.cause)
      if (mine) this.jobs.add(mine.id, 'tasks', task.id)
    }
    const now = this.jobs.of(task.chatId)
    if (now) this.later(now.id)
  }

  /** A goal was set: it is what this job has to reach. */
  goal(chat: Chat): void {
    const g = chat.goal
    const job = g && this.engine.jobFor(chat.id, g.cause)
    if (!job) return
    if (job.state === 'ready' || job.state === 'paused') this.jobs.go(job.id, 'working', 'person')
    this.jobs.set(job.id, { title: oneLine(g.text, 120), limits: { ...job.limits, until: g.deadline || undefined } })
    this.later(job.id)
  }

  /** The person wrote in the chat: their word sets a paused or finished job going, as Resume does. */
  spoke(chatId: string): void {
    const job = this.jobs.of(chatId)
    if (!job) return
    this.theirs(job)
    this.stuck.delete(job.id)
    if (job.state === 'paused' || job.state === 'ready') this.jobs.go(job.id, 'working', 'person')
    this.later(job.id)
  }

  // ───────────── going on after a restart ─────────────

  holds(job: Job): boolean {
    return job.waiting?.on === 'start' || this.going.has(job.id)
  }

  /** The person set a wish going themselves: from here on it is work like any other, and no longer waits for room. */
  private theirs(job: Job): void {
    if (job.spare) this.jobs.set(job.id, { spare: undefined })
  }

  private async goOn(id: string, pressed = false, room = false): Promise<void> {
    if (this.going.has(id)) return
    const job = this.jobs.get(id)
    const chat = job && this.host.chat(job.chatId)
    if (!job || !chat || !mayStart(job.state)) return
    this.going.add(id)
    try {
      const may = this.engine.may(id)
      if (typeof may === 'string') return void this.jobs.go(id, 'paused', 'engine', { why: `${may} Look at it, then press Resume.` })
      const crash = !pressed && !room && this.ended === 'crashed'
      const step = job.did || 0
      const last = job.starts.slice(-3)
      if (crash && last.length === 3 && last.every((s) => s.step === step && s.crash)) {
        return void this.jobs.go(id, 'paused', 'engine', { why: 'Ensemble stopped three times at the same place in this work. Look at what is there, then press Resume.' })
      }
      const line = room ? `There is room again. It went on at ${clock(Date.now())}.` : pressed ? 'You pressed Resume.' : `${ENDED[this.ended]}. The work went on by itself at ${clock(Date.now())}.`
      this.jobs.set(id, {
        starts: [...job.starts.slice(-19), { at: Date.now(), step, ...(crash ? { crash: true as const } : {}) }],
        log: [...(job.log || []).slice(-59), { at: Date.now(), text: line }],
      })
      const went = this.jobs.go(id, 'working', pressed ? 'person' : 'engine')
      if (!went.ok) return
      // From here on something starts that cannot be taken back.
      while (!(await this.jobs.sure(id))) {
        if (!this.timer) return
        await new Promise((r) => setTimeout(r, 1000))
      }
      if (this.jobs.get(id)?.state !== 'working') return
      const lead = this.host.lead(chat)
      if (lead && !pressed) this.host.notice({ chatId: chat.id, agentId: lead.id }, line)
      this.resumed.add(id)
      const said = await this.host.resume(chat.id, this.jobs.get(id)!.tasks, pressed || room, room)
      if (said) this.stuck.set(id, { on: 'person', what: said })
    } catch (e) {
      console.error('[going on]', (e as Error).message)
      this.stuck.set(id, { on: 'person', what: 'It could not go on by itself. Press Continue in the chat.' })
    } finally {
      this.going.delete(id)
      this.later(id)
    }
  }

  // ───────────── what it is doing ─────────────

  /** Looked at once everything that belongs to this moment has happened. */
  private later(id: string): void {
    if (this.soon.has(id)) return
    this.soon.add(id)
    setImmediate(() => {
      this.soon.delete(id)
      if (this.timer) this.look(id)
    })
  }

  private wait(job: Job, waiting: Waits): void {
    const w = job.waiting
    if (job.state === 'waiting' && w?.on === waiting.on && w.what === waiting.what && w.other?.id === waiting.other?.id && Math.abs((w.until || 0) - (waiting.until || 0)) < 1000) return
    this.jobs.go(job.id, 'waiting', 'engine', { waiting })
    if (job.away && !job.spare && waiting.on === 'person') this.host.tell(job.chatId, 'Needs you', waiting.what)
  }

  private look(id: string): void {
    const job = this.jobs.get(id)
    const chat = job && this.host.chat(job.chatId)
    if (!job || !chat || !mayStart(job.state) || job.waiting?.on === 'start' || this.going.has(id) || this.answering.has(id)) return
    const f = this.host.now(chat)
    const goal = chat.goal
    const work = (): void => { this.still.delete(id); if (job.state === 'waiting') this.jobs.go(id, 'working', 'engine') }
    const wait = (w: Waits): void => { this.still.delete(id); this.wait(job, w) }
    // Quiet for a moment, not between a report and its reader.
    const quiet = (): boolean => {
      const since = this.still.get(id)
      if (since === undefined) {
        this.still.set(id, Date.now())
        const t = setTimeout(() => { if (this.timer) this.look(id) }, pace.wait(STILL) + 5)
        t.unref?.()
        return false
      }
      if (Date.now() - since < pace.wait(STILL)) return false
      this.still.delete(id)
      return true
    }

    if (f.busy) return work()
    if (f.asks.length) return wait({ on: 'person', what: f.asks.some((a) => a.kind === 'question') ? 'Has a question for you.' : f.asks.some((a) => a.kind === 'signin') ? 'Needs you to sign in.' : 'Needs your OK.' })
    const out = this.outages.get(id)
    if (out && f.held) return wait({ on: 'outage', what: `${out.name} does not answer. It is tried again by itself.`, until: out.until, other: out.tries > 2 ? this.host.other(chat) : undefined })
    const stuck = this.stuck.get(id)
    if (stuck && !f.open) return wait(stuck)
    if (f.held || (goal?.status === 'paused' && goal.waiting === 'allowance')) return wait({ on: 'refill', what: 'Waits for allowance, and goes on by itself.', until: f.refill })
    const runs = this.engine.runs?.open(id) || 0
    if (runs || f.commands) return f.open || !runs ? work() : wait({ on: 'command', what: 'A command is still running.' })
    if (f.open || f.repairing || this.engine.runs?.owed?.(id)) return work()
    // A part that is done and that nobody has read about comes before all else: no job is over with it, and no goal is judged.
    if (!f.owed) this.told.delete(id)
    else if (f.last !== 'error') {
      if (job.state === 'waiting') this.jobs.go(id, 'working', 'engine')
      if (!quiet()) return
      const times = (this.told.get(id) || 0) + 1
      this.told.set(id, times)
      if (times <= TOLD) return this.host.tellOwed(chat)
      this.told.delete(id)
      this.stuck.set(id, { on: 'person', what: 'A part is finished, and its report could not be given to the team. Press Continue in the chat.' })
      return this.later(id)
    }
    if (goal?.status === 'active') return work()
    if (goal?.status === 'blocked' || goal?.status === 'paused') return wait({ on: 'person', what: goal.note || 'The goal waits for you.' })
    if (goal?.status === 'stopped' && goal.note && goal.note !== 'Stopped by you.' && (goal.endedAt || 0) > job.createdAt) return wait({ on: 'person', what: goal.note })
    if (f.cut) return wait({ on: 'person', what: 'A part was cut short and has not gone on. Press Continue in the chat.' })
    if (f.last === 'error') return wait({ on: 'person', what: f.error ? `The last reply failed: ${oneLine(f.error)}` : 'The last reply failed.', other: this.host.other(chat) })
    if (!f.last) return work()

    if (!quiet()) return
    // A report that came in just before the app ended is read before anything is called finished.
    if (f.unread && this.resumed.has(id)) return this.host.takeUp(chat)
    const r = this.jobs.go(id, 'ready', 'engine', { open: { tasks: 0, runs, repairs: f.repairing } })
    if (!r.ok) return wait({ on: 'person', what: r.why })
    this.outages.delete(id)
    // A wish says nothing at night: one line in the morning is enough.
    if (job.away && !job.spare) this.host.tell(job.chatId, 'Finished', job.title)
  }

  step(session: AgentSession, ev: { type: string; isError?: boolean }): void {
    if (ev.type === 'tool-end' && !ev.isError) this.did(session.chat.id)
  }

  /** Counts work, so that a crash loop can be told from a long job that was unlucky. */
  private did(chatId: string, now = false): void {
    const s = this.steps.get(chatId) ?? { n: 0, at: 0 }
    this.steps.set(chatId, s)
    s.n++
    if (!now && Date.now() - s.at < pace.wait(STEP)) return
    const job = this.jobs.of(chatId)
    if (!job || !mayStart(job.state)) return
    this.jobs.set(job.id, { did: (job.did || 0) + s.n })
    s.n = 0
    s.at = Date.now()
  }

  turnStart(session: AgentSession, _pending: Pending, job: Job | null): void {
    if (job && mayStart(job.state)) this.later(job.id)
  }

  turnEnd(session: AgentSession, _pending: Pending, ev: TurnEnd, job: Job | null): boolean {
    if (!job) return false
    if (ev.status === 'done') {
      this.did(session.chat.id, true)
      this.stuck.delete(job.id)
      const out = this.outages.get(job.id)
      if (out && out.provider === session.account.provider) {
        this.outages.delete(job.id)
        this.jobs.note(job.id, `${out.name} did not answer from ${clock(out.since)} on. It does again, and the work went on.`)
      }
    }
    this.later(job.id)
    return false
  }

  // ───────────── a reply that failed ─────────────

  failed(session: AgentSession, _pending: Pending, ev: TurnEnd, job: Job | null): { at: number; why: string } | undefined {
    if (!job || !mayStart(job.state)) return undefined
    const words = ev.error || ''
    const name = this.host.providerName(session.account)
    if (REFUSED.test(words)) {
      if (this.host.lead(session.chat)?.id === session.account.id) {
        this.stuck.set(job.id, { on: 'person', what: `${name} would not do this: ${oneLine(words)}`, other: this.host.other(session.chat) })
        this.jobs.note(job.id, `${name} would not do this: ${oneLine(words)}`)
      }
      return undefined
    }
    if (ev.reason === 'limit') return { at: Date.now() + pace.wait(TRY * MIN), why: 'limit' }
    if (ev.reason !== 'other' || !(DOWN.test(words) || DIED.test(words))) return undefined
    const was = this.outages.get(job.id)
    // Two agents that fail in the same minute are one outage.
    const same = was && was.until > Date.now()
    const tries = same ? was.tries : (was?.tries || 0) + 1
    const until = same ? was.until : Date.now() + pace.wait((TRIES[tries - 1] ?? TRY) * MIN)
    this.outages.set(job.id, { tries, since: was?.since ?? Date.now(), until, name, provider: session.account.provider })
    if (!was) this.host.notice({ chatId: session.chat.id, agentId: session.account.id }, `${name} does not answer right now. The work is kept, and tried again by itself.`)
    this.later(job.id)
    return { at: until, why: 'outage' }
  }

  // ───────────── the person goes ─────────────

  async check(chatId: string): Promise<Check[]> {
    const chat = this.host.chat(chatId)
    return chat ? this.host.leaving(chat) : []
  }

  async handOver(job: Job, until: number | null): Promise<JobReply> {
    const chat = this.host.chat(job.chatId)
    if (!chat) return { ok: false, why: 'This chat is gone.' }
    const checked = await this.host.leaving(chat)
    const last = this.jobs.get(job.id)!
    if (last.state === 'paused' || last.state === 'ready') {
      const went = this.jobs.go(job.id, 'working', 'person')
      if (!went.ok) return went
    }
    const r = this.jobs.set(job.id, { away: { since: Date.now(), ...(until ? { until } : {}), checked }, log: [...(last.log || []).slice(-59), { at: Date.now(), text: 'You handed it over.' }] })
    if (!r.ok) return r
    if (!(await this.jobs.sure(job.id))) return { ok: false, why: UNSAVED }
    if (last.waiting?.on === 'start' || last.state === 'paused') await this.goOn(job.id, true)
    this.stuck.delete(job.id)
    this.host.finish(chat, until, this.jobs.get(job.id)!)
    this.later(job.id)
    return { ok: true, value: undefined }
  }

  async handBack(job: Job): Promise<JobReply> {
    const r = this.jobs.set(job.id, { away: undefined, log: [...(job.log || []).slice(-59), { at: Date.now(), text: 'You took it back.' }] })
    return r.ok ? { ok: true, value: undefined } : r
  }

  async resume(job: Job): Promise<JobReply> {
    if (job.state !== 'paused' && !(job.state === 'waiting' && job.waiting?.on === 'start')) return { ok: true, value: undefined }
    this.theirs(job)
    if (job.state === 'paused') {
      // Pressed by the person, so what it once could not do is asked again from nothing.
      this.jobs.set(job.id, { starts: [] })
      const went = this.jobs.go(job.id, 'working', 'person')
      if (!went.ok) return went
    }
    this.stuck.delete(job.id)
    await this.goOn(job.id, true)
    const now = this.jobs.get(job.id)
    return now?.state === 'paused' ? { ok: false, why: now.why || 'It could not go on.' } : { ok: true, value: undefined }
  }

  /** A wish is put aside in the middle, by the app: what runs for it is ended by the caller once this is written. */
  fresh(job: Job): void {
    if (this.ready) this.look(job.id)
  }

  rest(job: Job, why: string): boolean {
    if (!job.spare || !mayStart(job.state)) return false
    const r = this.jobs.go(job.id, 'paused', 'engine', { why, rest: true })
    if (r.ok) this.jobs.note(job.id, `Put aside at ${clock(Date.now())}. ${why}`)
    return r.ok
  }

  /** There is room again for a wish the app put aside. False: it is not the app's to go on with. */
  async goOnAtRest(job: Job): Promise<boolean> {
    if (!job.spare || !job.rest || !this.ready) return false
    if (!this.jobs.go(job.id, 'working', 'engine').ok) return false
    this.stuck.delete(job.id)
    await this.goOn(job.id, false, true)
    return this.jobs.get(job.id)?.state !== 'paused'
  }

  async pause(job: Job): Promise<JobReply> {
    if (job.waiting?.on !== 'start') return { ok: false, why: 'It is being worked on. Press Stop to end it.' }
    const r = this.jobs.go(job.id, 'paused', 'person', { why: 'You said not now. Press Resume when it may go on.' })
    return r.ok ? { ok: true, value: undefined } : r
  }

  async askOther(job: Job): Promise<JobReply> {
    const chat = this.host.chat(job.chatId)
    const other = job.waiting?.other
    if (!chat || !other) return { ok: false, why: 'There is nobody else to ask right now.' }
    this.stuck.delete(job.id)
    this.outages.delete(job.id)
    this.jobs.note(job.id, `You asked ${other.name} instead.`)
    this.jobs.go(job.id, 'working', 'person')
    if (!(await this.jobs.sure(job.id))) return { ok: false, why: UNSAVED }
    const no = this.host.hand(chat, other.id)
    this.later(job.id)
    return no ? { ok: false, why: no } : { ok: true, value: undefined }
  }

  // ───────────── questions nobody answers ─────────────

  lets(chatId: string): boolean {
    return Date.now() - (this.allowed.get(chatId) || 0) < ALLOWED
  }

  asked(chatId: string): void {
    setImmediate(() => { if (this.timer) this.answers(chatId) })
  }

  /** Every open question of a chat where the person is away, or said "You decide". */
  private answers(only?: string): void {
    for (const chat of only ? [this.host.chat(only)].filter((c): c is Chat => !!c) : this.host.chats()) {
      const away = this.jobs.of(chat.id)?.away
      if (!away && !chat.youDecide) continue
      for (const ask of this.host.now(chat).asks) this.answerFor(chat, ask, away ? Math.max(ask.at, away.since) : ask.at, !!away)
    }
  }

  private answerFor(chat: Chat, ask: AskNow, since: number, away: boolean): void {
    if (this.settling.has(ask.requestId)) return
    // They pressed Allow in the list a moment ago: that step is asked again, and this once it is theirs to answer.
    if (ask.kind === 'permission' && !ask.about && this.lets(chat.id)) {
      this.allowed.delete(chat.id)
      this.settling.add(ask.requestId)
    }
    if (this.settling.has(ask.requestId)) return
    const decides = !!chat.youDecide
    const choices = ask.kind === 'question' && !ask.about ? (ask.questions || []).map((q) => ({ q, a: defaultFor(q) })) : []
    // Handed over without "You decide", a plan waits like any other OK. With it, a plan is a choice like the others:
    // it can be changed later, and gives nobody more access. Side by side or together: together.
    const plan = ask.about === 'plan' && decides
    const safe = plan || ask.about === 'parallel' || (choices.length > 0 && choices.every((c) => c.a !== null))
    // With "You decide" nothing waits, also when they are here. Otherwise somebody may still be at the door.
    if (!decides && (!away || Date.now() - since < pace.wait(DOOR))) return
    const job = this.engine.jobFor(chat.id)
    if (!job) return
    const by = this.host.account(ask.agentId)?.name || 'A teammate'
    const answer = plan ? 'Carried out as written' : ask.about === 'parallel' ? 'Kept with one teammate' : safe ? choices.map((c) => (c.a === OWN_CHOICE ? 'Left to the team' : c.a!)).join(' · ') : undefined
    const why = plan ? 'can be changed later' : !safe || ask.about ? undefined : choices.length === 1 ? whyFor(choices[0].q, choices[0].a!, by) : 'can be changed later'
    const aside: Aside = {
      at: Date.now(), question: plan ? `${by}'s plan` : ask.about === 'parallel' ? 'Work side by side' : ask.what, how: safe ? 'default' : 'set-aside', itemId: ask.itemId, kind: ask.about === 'plan' ? 'plan' : ask.kind,
      ...(answer ? { answer } : {}), ...(why ? { why } : {}), ...(ask.taskId ? { taskId: ask.taskId } : {}),
      ...(choices.length === 1 && choices[0].q.options.length ? { options: choices[0].q.options.map((o) => o.label) } : {}),
    }
    // Written down first: an answer nobody can find in the morning is worse than none.
    const r = this.jobs.set(job.id, { asides: [...job.asides.filter((x) => x.itemId !== ask.itemId), aside] })
    if (!r.ok) return
    this.settling.add(ask.requestId)
    if (ask.kind === 'question') this.host.answer(ask, Object.fromEntries(choices.map((c) => [c.q.question, safe ? c.a! : decides ? NOT_YOURS : SET_ASIDE])), aside.how)
    else this.host.answer(ask, null, aside.how, decides ? REFUSED_WORDS : SET_ASIDE)
  }

  async answer(job: Job, itemId: string, answer: string): Promise<JobReply> {
    const it = job.asides.find((a) => a.itemId === itemId)
    const text = oneLine(answer, 2000)
    if (!it) return { ok: false, why: 'This question is not there any more.' }
    if (!text) return { ok: false, why: 'Write an answer first.' }
    if (it.said && it.answer === text) return { ok: true, value: undefined }
    const chat = this.host.chat(job.chatId)
    const lead = chat && this.host.lead(chat)
    if (!chat || !lead) return { ok: false, why: 'Nobody leads this chat.' }
    const r = this.jobs.set(job.id, { asides: job.asides.map((a) => (a === it ? { ...a, answer: text, said: true as const } : a)) })
    if (!r.ok) return r
    if (it.kind === 'permission' && text === 'Allow') this.allowed.set(chat.id, Date.now())
    // The job is taken and over: what comes of the answer is a job of its own, in the chat's own folder.
    const taken = job.state === 'taken'
    const now = taken ? this.engine.jobFor(chat.id, job.cause) : job
    this.stuck.delete(job.id)
    if (now) this.stuck.delete(now.id)
    const state = now?.state
    if (now && (state === 'ready' || state === 'paused')) this.jobs.go(now.id, 'working', 'person')
    // Until the words are with the lead nothing goes on, and a look in between would call the job ready again.
    const at = now?.id ?? job.id
    this.answering.set(at, (this.answering.get(at) || 0) + 1)
    let safe = false
    try {
      safe = !!now && (await this.jobs.sure(job.id)) && (await this.jobs.sure(at))
    } finally {
      const left = this.answering.get(at)! - 1
      if (left) this.answering.set(at, left)
      else this.answering.delete(at)
    }
    const goal = !taken && chat.goal?.id === itemId ? this.host.goalAnswered(chat) : ''
    const told = safe && this.host.wake({ chatId: chat.id, agentId: lead.id }, `${goal}<answer>\nThe person has now answered something that was ${it.how === 'default' ? 'chosen for them' : 'left for them'} earlier.\nWhat it was: ${it.question}\n${it.how === 'default' && it.answer ? `What was chosen then: ${it.answer}\n` : ''}Their answer: ${text}\n${it.kind === 'permission' ? 'If they allow it, do it now; the app may ask them once more.' : 'Change what depended on it, and only that.'}${taken ? '\nThey have taken the finished work since: what you change now goes into the project as it is.' : ''}\n</answer>`)
    // Never "answered" on the list when nobody heard it.
    if (!told) {
      this.jobs.set(job.id, { asides: this.jobs.get(job.id)!.asides.map((a) => (a.itemId === itemId ? it : a)) })
      this.later(at)
      return { ok: false, why: 'The team cannot take your answer right now. Try again in a moment.' }
    }
    this.later(at)
    return { ok: true, value: undefined }
  }

  stopped(job: Job): void {
    this.outages.delete(job.id)
    this.stuck.delete(job.id)
    this.still.delete(job.id)
    this.host.dropHeld(job.chatId)
  }

  forget(chatId: string): void {
    this.steps.delete(chatId)
  }
}

/** The items of a chat that ask the person something. */
export type AskItem = Extract<Item, { kind: 'permission' | 'question' | 'signin' }>
