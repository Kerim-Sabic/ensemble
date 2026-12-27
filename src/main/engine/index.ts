import path from 'node:path'
import { isOver, jobView, mayStart, rightsNow, type Job, type JobApi, type JobReply, type JobView, type Rights } from '@shared/job'
import type { Account, Chat, Task } from '@shared/types'
import type { RuntimeEvent, TeamTool } from '../providers/types'
import type { AgentSession, Pending, TurnEnd } from '../session'
import type { createWorktree } from '../worktrees'
import { Jobs } from './jobs'
import type { AwayPart, EngineHost, EnginePart, JoinPart, ProofPart, RunsPart } from './part'
import { jobTools } from './tools'

/**
 * The engine: carries a job to its end through a restart, an unanswered question or the end of a reply.
 *
 * It is off unless the app is told otherwise (HubHost.engine). Off, every hook below answers at once with "nothing to
 * say", no file is written or read, no tool is offered and no event is sent: the app is 9.0's.
 *
 * The hub and the sessions call the methods here and know nothing of what is behind them; the parts (part.ts) are
 * plugged in with use().
 */
export class Engine {
  readonly jobs: Jobs
  private parts: EnginePart[] = []
  /** Each part under its own name, for the others. Absent until it is there. */
  runs?: RunsPart
  join?: JoinPart
  proof?: ProofPart
  away?: AwayPart
  /** "It stopped, and why" (stopped.ts). */
  stopped?: EnginePart
  /** When the window was last told of a chat's job, and what is still to be said. */
  private told = new Map<string, { at: number; timer?: NodeJS.Timeout }>()
  private closed = false

  constructor(readonly on: boolean, readonly host: EngineHost) {
    this.jobs = new Jobs(path.join(host.dataDir, 'jobs'), (job) => this.tell(job))
  }

  use(parts: { runs?: RunsPart; join?: JoinPart; proof?: ProofPart; away?: AwayPart; stopped?: EnginePart }): void {
    Object.assign(this, parts)
    this.parts = [this.away, this.runs, this.join, this.proof, this.stopped].filter((p): p is NonNullable<typeof p> => !!p)
  }

  /** One part that throws must not take the reply, or the other parts, with it. */
  private each<R>(what: (p: EnginePart) => R | undefined): R | undefined {
    if (!this.on || this.closed) return undefined
    for (const p of this.parts) {
      try {
        const r = what(p)
        if (r !== undefined && r !== false) return r
      } catch (e) {
        console.error('[engine]', (e as Error).message)
      }
    }
    return undefined
  }
  /** The same for hooks where everyone is told. */
  private all(what: (p: EnginePart) => void): void {
    this.each((p) => void what(p) as undefined)
  }

  // ───────────── the app's day ─────────────

  /** After the hub has found what the last close cut short, and before anything goes on. */
  start(): void {
    if (!this.on) return
    this.jobs.load()
    this.jobs.moveUp(() => [...this.before()])
    this.all((p) => {
      const r = p.start?.()
      if (r) r.catch((e: unknown) => console.error('[engine]', (e as Error).message))
    })
  }

  private *before(): Generator<import('./jobs').Before> {
    for (const chat of this.host.chats()) {
      const g = chat.goal
      const goal = g && (g.status === 'active' || g.status === 'paused' || g.status === 'blocked') ? g : null
      const tasks = this.host.cut(chat)
      if (goal || tasks.length) yield { chatId: chat.id, title: chat.title, goal, tasks, rights: this.host.rights(chat) }
    }
  }

  /** The computer woke from sleep. */
  woke(): void {
    this.all((p) => p.woke?.())
  }

  /** "Restart to update", or the app closes: all there is reaches the disk. Nothing is ended by it. */
  flush(): void {
    if (this.on) this.jobs.flush()
  }

  dispose(): void {
    if (!this.on || this.closed) return
    this.all((p) => p.dispose?.())
    this.closed = true
    for (const t of this.told.values()) clearTimeout(t.timer)
    this.jobs.dispose()
  }

  // ───────────── jobs ─────────────

  jobOf(chatId: string): Job | null {
    return this.on ? this.jobs.of(chatId) : null
  }

  /** The chat's open job, made now if there is none: at the first command, handed-out task, point or hand-over. */
  jobFor(chatId: string, cause: string[] = []): Job | null {
    const chat = this.on ? this.host.chat(chatId) : undefined
    if (!chat) return null
    const r = this.jobs.make({ chatId, title: chat.title, cause, rights: this.host.rights(chat) })
    return r.ok ? r.job : null
  }

  /**
   * With which rights the job may do something now, or why it may not: the one question before every start, wake,
   * takeover, retry and join.
   */
  may(jobId: string): Rights | string {
    const job = this.on ? this.jobs.get(jobId) : null
    const chat = job && this.host.chat(job.chatId)
    if (!job || !chat) return 'There is no such job.'
    if (!mayStart(job.state)) return job.why || (job.state === 'paused' ? 'This job is paused.' : 'This job is over.')
    return rightsNow(job.rights, this.host.rights(chat))
  }

  /** Whether an account may be brought into the chat's work by the app. The person can always do it themselves. */
  mayUse(chat: Chat, account: Account): boolean {
    const job = this.jobOf(chat.id)
    return !job || job.rights.accounts.includes(this.host.baseOf(account.id))
  }

  /** Tells the window: at once, then at most once a second. */
  private tell(job: Job): void {
    if (this.closed) return
    const t = this.told.get(job.chatId) ?? { at: 0 }
    this.told.set(job.chatId, t)
    if (t.timer) return
    const say = (): void => {
      t.at = Date.now()
      t.timer = undefined
      const last = this.jobs.lastOf(job.chatId)
      this.host.emit({ type: 'job', chatId: job.chatId, job: last && jobView(last) })
    }
    const due = t.at + 1000 - Date.now()
    if (due <= 0) return say()
    t.timer = setTimeout(say, due)
    t.timer.unref()
  }

  // ───────────── Stop ─────────────

  /**
   * The person stopped the chat, or one agent in it. Called before anything else is done about it. Stopping the lead
   * stops the job. A job that is paused or ready does nothing, so a Stop meant for a reply leaves it; its own Stop is
   * jobStop.
   */
  stop(chatId: string, agentId?: string): void {
    if (!this.on) return
    const chat = this.host.chat(chatId)
    if (agentId && chat && this.host.lead(chat)?.id !== agentId) return this.all((p) => p.agentStopped?.({ chatId, agentId }))
    const job = this.jobs.of(chatId)
    if (!job) return
    if (mayStart(job.state)) this.jobs.stop(job.id, 'You stopped it.')
    // Also when it was paused: its commands were still running.
    const now = this.jobs.get(job.id)!
    this.all((p) => p.stopped?.(now))
  }

  async forget(chatId: string): Promise<void> {
    if (!this.on) return
    this.all((p) => p.forget?.(chatId))
    await this.jobs.forget(chatId)
    clearTimeout(this.told.get(chatId)?.timer)
    this.told.delete(chatId)
  }

  // ───────────── hooks in the hub ─────────────

  task(task: Task): void {
    if (this.on) this.all((p) => p.task?.(task, this.jobs.of(task.chatId)))
  }

  /** True: the task does not start now. */
  holdTask(task: Task, note?: string): boolean {
    return !!this.each((p) => p.holdTask?.(task, this.jobs.of(task.chatId), note))
  }

  /** True: what waits for this task does not start yet. */
  holdNext(task: Task): boolean {
    return !!this.each((p) => p.holdNext?.(task, this.jobs.of(task.chatId)))
  }

  copyFrom(chat: Chat, task: Task): Partial<Parameters<typeof createWorktree>[0]> {
    return this.each((p) => p.copyFrom?.(chat, task, this.jobs.of(chat.id))) ?? {}
  }

  holdMerge(task: Task): string | undefined {
    return this.each((p) => p.holdMerge?.(task, this.jobs.of(task.chatId)))
  }

  folders(): { dir: string; why: string }[] {
    return this.on ? this.parts.flatMap((p) => p.folders?.() ?? []) : []
  }

  step(session: AgentSession, ev: RuntimeEvent): void {
    if (this.on) this.all((p) => p.step?.(session, ev))
  }

  turnStart(session: AgentSession, pending: Pending): void {
    this.all((p) => p.turnStart?.(session, pending, this.jobs.of(session.chat.id)))
  }

  /** True: the work this reply was for goes on. */
  turnEnd(session: AgentSession, pending: Pending, ev: TurnEnd): boolean {
    let on = false
    this.all((p) => { if (p.turnEnd?.(session, pending, ev, this.jobs.of(session.chat.id))) on = true })
    return on && ev.status !== 'interrupted'
  }

  shell(session: AgentSession, call: { command: string; background: boolean; timeoutMs?: number }): string | undefined {
    return this.each((p) => p.shell?.(session, call))
  }

  /** The chat's own limit of agents, or what the computer has room for when that is less. */
  agents(chat: Chat, cap: number): number {
    return Math.min(cap, this.each((p) => p.agents?.(chat)) ?? cap)
  }

  /** Whether the computer has to stay awake: a job is on its way and not waiting for the person. */
  get awake(): boolean {
    if (!this.on) return false
    return this.jobs.list().some((j) => mayStart(j.state) && j.waiting?.on !== 'person') || !!this.each((p) => p.awake?.())
  }

  tools(session: AgentSession): TeamTool[] {
    // Without its part `run` would be a shell the guard does not know: not in a chat nobody is watching.
    if (!this.on || session.account.spawned?.parallel || session.account.provider === 'operator' || this.host.gate({ chatId: session.chat.id, agentId: session.account.id })) return []
    return jobTools(this, session)
  }

  // ───────────── the window ─────────────

  readonly api: JobApi = {
    jobOf: async (chatId) => {
      const job = this.on ? this.jobs.lastOf(String(chatId)) : null
      return job && jobView(job)
    },
    jobHandOver: (id, until) => this.press(id, (job) => this.away?.handOver(job, typeof until === 'number' ? until : null)),
    jobHandBack: (id) => this.press(id, (job) => this.away?.handBack(job)),
    jobResume: (id) => this.press(id, (job) => this.away?.resume(job)),
    jobStop: (id) =>
      this.press(id, (job) => {
        if (job.state === 'taken') return { ok: false, why: 'This job is taken. Nothing changes it any more.' }
        this.jobs.stop(job.id, 'You stopped it.')
        this.all((p) => p.stopped?.(this.jobs.get(job.id)!))
        return { ok: true, value: undefined }
      }),
    jobTake: (id) => this.press(id, (job) => this.join?.take(job)),
    jobSetPoint: (id, point) => this.press(id, (job) => (isOver(job.state) ? { ok: false, why: 'This job is over.' } : this.proof?.setPoint(job, point || {}))),
    jobAnswer: (id, itemId, answer) => this.press(id, (job) => this.away?.answer(job, String(itemId), String(answer))),
    runStop: async (id) => this.runs?.stop(String(id)) ?? WAIT,
    runFirst: async (id) => this.runs?.first(String(id)) ?? WAIT,
    runLook: async (id, on) => this.runs?.watch(String(id), !!on) ?? WAIT,
  }

  private async press(id: string, what: (job: Job) => JobReply | Promise<JobReply> | undefined): Promise<JobReply<JobView>> {
    const job = this.on ? this.jobs.get(String(id)) : null
    if (!this.on) return WAIT
    if (!job) return { ok: false, why: 'There is no such job.' }
    const r = (await what(job)) ?? WAIT
    if (!r.ok) return r
    return { ok: true, value: jobView(this.jobs.get(job.id) ?? job) }
  }
}

const WAIT = { ok: false as const, why: 'This is not ready yet.' }
