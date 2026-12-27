import path from 'node:path'
import { UNSAVED, isOver, jobView, lowerLevel, mayStart, rightsNow, type Aside, type Job, type JobApi, type JobReply, type JobView, type Rights } from '@shared/job'
import type { Shape } from '@shared/shape'
import type { TaskProfile } from '@shared/taskfit'
import type { Account, Chat, PermissionLevel, Task, TaskWorktree } from '@shared/types'
import type { RuntimeEvent, TeamTool } from '../providers/types'
import type { AgentSession, Pending, TurnEnd } from '../session'
import type { createWorktree } from '../worktrees'
import { Jobs } from './jobs'
import { Join } from './join'
import { Lead } from './lead'
import type { AwayPart, EngineHost, EnginePart, JoinPart, LeadPart, ProofPart, RunsPart } from './part'
import { Away } from './resume'
import { jobTools } from './tools'

/** As the window calls them. */
const PERMISSION_LABELS: Record<PermissionLevel, string> = { ask: 'Ask first', edits: 'Edit freely', auto: 'Ask if risky', full: 'Full access' }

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
  lead?: LeadPart
  /** When the window was last told of a chat's job, and what is still to be said. */
  private told = new Map<string, { at: number; timer?: NodeJS.Timeout }>()
  private closed = false

  constructor(readonly on: boolean, readonly host: EngineHost) {
    this.jobs = new Jobs(path.join(host.dataDir, 'jobs'), (job) => this.changed(job))
    if (on) this.use({ away: new Away(this), join: new Join(this), lead: new Lead(this) })
  }

  use(parts: { runs?: RunsPart; join?: JoinPart; proof?: ProofPart; away?: AwayPart; lead?: LeadPart; stopped?: EnginePart }): void {
    Object.assign(this, parts)
    this.parts = [this.away, this.lead, this.runs, this.join, this.proof, this.stopped].filter((p): p is NonNullable<typeof p> => !!p)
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

  /** The accounts are known now. */
  signedIn(): void {
    if (this.on && !this.closed) this.away?.signedIn()
  }

  /** The person wrote in the chat. */
  spoke(chatId: string): void {
    if (this.on && !this.closed) this.away?.spoke(chatId)
  }

  goal(chat: Chat): void {
    if (this.on && !this.closed) this.away?.goal(chat)
  }

  /** Something was decided for the person: it joins the list of the chat's job. True once it is written down. */
  aside(chatId: string, aside: Aside): boolean {
    const job = this.jobFor(chatId)
    return !!job && this.jobs.set(job.id, { asides: [...job.asides.filter((a) => a.itemId !== aside.itemId), aside] }).ok
  }

  asked(chatId: string): void {
    if (this.on && !this.closed) this.away?.asked(chatId)
  }

  /**
   * The person gave the chat more in the window, with their own press: more access, or another lead. It counts for the
   * job that runs, from now on. Nothing else may call this.
   */
  raised(chatId: string, account?: string): void {
    const job = this.jobOf(chatId)
    const chat = job && this.host.chat(chatId)
    if (!job || !chat) return
    const now = this.host.rights(chat)
    const more = lowerLevel(job.rights.permission, now.permission) !== now.permission
    const id = account && this.host.baseOf(account)
    const joins = !!id && !job.rights.accounts.includes(id) && now.accounts.includes(id)
    if (!more && !joins) return
    const text = [more ? `You changed the access from “${PERMISSION_LABELS[job.rights.permission]}” to “${PERMISSION_LABELS[now.permission]}”.` : '', joins ? `You let ${this.host.account(id!)?.name || 'another account'} work on it.` : ''].filter(Boolean).join(' ')
    this.jobs.raise(job.id, { ...job.rights, permission: more ? now.permission : job.rights.permission, accounts: joins ? [...job.rights.accounts, id!] : job.rights.accounts }, text)
    this.host.relevel(chatId)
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
   * takeover, retry and join. `after`: also while it is ready to look at, for what is finished and only has to go in.
   */
  may(jobId: string, after = false): Rights | string {
    const job = this.on ? this.jobs.get(jobId) : null
    const chat = job && this.host.chat(job.chatId)
    if (!job || !chat) return 'There is no such job.'
    if (this.jobs.stuck(jobId)) return UNSAVED
    if (!mayStart(job.state) && !(after && job.state === 'ready')) return job.why || (job.state === 'paused' ? 'This job is paused.' : 'This job is over.')
    return rightsNow(job.rights, this.host.rights(chat))
  }

  /** With which access agents work in a chat: the chat's, or what its job began with when that is less. */
  level(chat: Chat): PermissionLevel {
    const job = this.jobOf(chat.id)
    return job ? lowerLevel(job.rights.permission, chat.permission) : chat.permission
  }

  /** Whether an account may be brought into the chat's work by the app. The person can always do it themselves. */
  mayUse(chat: Chat, account: Account): boolean {
    // A wish uses the one account that has something to lose, and nobody goes on with it when that is over.
    if (chat.wish) return this.host.lead(chat)?.id === account.id
    const job = this.jobOf(chat.id)
    return !job || job.rights.accounts.includes(this.host.baseOf(account.id))
  }

  private changed(job: Job): void {
    this.tell(job)
    this.all((p) => p.jobChanged?.(job))
  }

  private view(job: Job): JobView {
    return { ...jobView(job), ...(this.jobs.stuck(job.id) ? { unsaved: UNSAVED } : {}) }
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
      this.host.emit({ type: 'job', chatId: job.chatId, job: last && this.view(last) })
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

  /** The chat's work is a wish from the person's list: worked on only while there is room (src/main/wishes). */
  spare(chatId: string): boolean {
    const job = this.jobFor(chatId)
    return !!job && this.jobs.set(job.id, { spare: true }).ok
  }

  /** Puts such a job aside in the middle. False: there is none at work, or it is the person's own now. */
  rest(chatId: string, why: string): boolean {
    const job = this.jobOf(chatId)
    if (!job || !this.away?.rest(job, why)) return false
    const now = this.jobs.get(job.id)!
    this.all((p) => p.rested?.(now))
    return true
  }

  /** The chat's last job as it stands at this moment: an answer given a second ago is no longer waited for. */
  standsAt(chatId: string): Job | null {
    const job = this.jobOf(chatId)
    if (job) this.away?.fresh(job)
    return this.jobs.lastOf(chatId) ?? null
  }

  /** Goes on with it. */
  async goOnAtRest(chatId: string): Promise<boolean> {
    const job = this.jobOf(chatId)
    return !!job && !!(await this.away?.goOnAtRest(job))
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

  /** The person asked for something: the shape of the work, or nothing while the engine is off. */
  shape(chat: Chat, text: string, read: TaskProfile, room: number): Shape | undefined {
    if (!this.on || this.closed) return undefined
    // What the computer has room for, over all chats, with the lead itself at work.
    const cap = this.each((p) => p.agents?.(chat))
    const shape = this.lead?.asked(chat, text, read, cap === undefined ? room : Math.max(0, Math.min(room, cap - Math.max(1, this.host.atWork()))))
    if (shape?.kind === 'split') this.warm(chat)
    return shape
  }

  givesCopies(chat: Chat): boolean { return this.on && !this.closed && !!this.join?.gives(chat) }

  /** Many hands are about to begin in this chat. */
  warm(chat: Chat): void { if (this.on && !this.closed) this.join?.warm(chat) }

  /** Somebody hands work on. `started`: the helper for it is there already, so only its place in the line is asked. */
  give(chat: Chat, from: Account, work: { title: string; brief: string; to: string }, started = false): { no?: string; after?: string[] } | undefined {
    return this.on && !this.closed ? this.lead?.give(chat, from, work, started) : undefined
  }

  spared(chatId: string, mate: string): void { if (this.on && !this.closed) this.lead?.spared(chatId, mate) }

  /** Who in the chat has worked on the files these words name. */
  knows(chatId: string, text: string): string | undefined { return this.on && !this.closed ? this.lead?.knows(chatId, text) : undefined }

  underway(chat: Chat): string { return (this.on && !this.closed && this.lead?.underway(chat)) || '' }

  /** What goes with a brief: what the app knows and its writer did not say. */
  brief(task: Task): string {
    if (!this.on || this.closed) return ''
    try { return this.lead?.brief(task, this.jobs.of(task.chatId)) || '' } catch (e) { console.error('[engine]', (e as Error).message); return '' }
  }

  copyFrom(chat: Chat, task: Task): Partial<Parameters<typeof createWorktree>[0]> {
    return this.each((p) => p.copyFrom?.(chat, task, this.jobs.of(chat.id))) ?? {}
  }

  mayCopy(chat: Chat, task: Task): boolean {
    return !!this.each((p) => p.mayCopy?.(chat, task))
  }

  /** A copy of a folder without git. Words, or nothing: there is none. */
  async ownCopy(chat: Chat, task: Task): Promise<TaskWorktree | string | undefined> {
    return this.each((p) => p.ownCopy?.(chat, task))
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

  /** A failed reply that is tried again by itself, and when. */
  failed(session: AgentSession, pending: Pending, ev: TurnEnd): { at: number; why: string } | undefined {
    return this.each((p) => p.failed?.(session, pending, ev, this.jobs.of(session.chat.id)))
  }

  /** The chat waits for something that comes by itself: a goal in it is not adrift. */
  waits(chatId: string): boolean {
    const on = this.jobOf(chatId)?.waiting?.on
    return !!on && on !== 'person'
  }

  shell(session: AgentSession, call: { command: string; background: boolean; timeoutMs?: number }): string | undefined {
    return this.each((p) => p.shell?.(session, call))
  }

  /** The chat's own limit of agents, or what the computer has room for when that is less. */
  agents(chat: Chat, cap: number): number {
    return Math.min(cap, this.each((p) => p.agents?.(chat)) ?? cap)
  }

  /**
   * Whether the computer has to stay awake: something is being done, or the person handed it over and it goes on within
   * the night. Waiting for days, or for the person, is no reason.
   */
  get awake(): boolean {
    if (!this.on) return false
    const soon = Date.now() + 12 * 3600e3
    return this.jobs.list().some((j) => j.state === 'working' || (j.state === 'waiting' && !!j.away && j.waiting?.on !== 'person' && (j.waiting?.until || 0) < soon)) || !!this.each((p) => p.awake?.())
  }

  tools(session: AgentSession): TeamTool[] {
    // Without its part `run` would be a shell the guard does not know: not in a chat nobody is watching.
    if (!this.on || session.account.spawned?.parallel || session.account.provider === 'operator' || this.host.gate({ chatId: session.chat.id, agentId: session.account.id })) return []
    const has = { run: !!this.runs && this.runs.offered?.(session) !== false, job: !!this.proof }
    return jobTools(this, session).filter((t) => (t.name === 'job' ? has.job : has.run))
  }

  // ───────────── the window ─────────────

  readonly api: JobApi = {
    jobOf: async (chatId) => {
      const job = this.on ? this.jobs.lastOf(String(chatId)) : null
      return job && this.view(job)
    },
    jobCheck: async (chatId) => (this.on && (await this.away?.check(String(chatId)))) || [],
    jobHandOver: (id, until) => {
      const job = this.on ? this.jobs.get(String(id)) ?? this.jobFor(String(id)) : null
      return this.press(job?.id ?? id, (j) => this.away?.handOver(j, typeof until === 'number' && until > Date.now() ? until : null))
    },
    jobHandBack: (id) => this.press(id, (job) => this.away?.handBack(job)),
    jobResume: (id) => this.press(id, (job) => this.away?.resume(job)),
    jobPause: (id) => this.press(id, (job) => this.away?.pause(job)),
    jobAskOther: (id) => this.press(id, (job) => this.away?.askOther(job)),
    jobStop: (id) =>
      this.press(id, async (job) => {
        if (job.state === 'taken') return { ok: false, why: 'This job is taken. Nothing changes it any more.' }
        this.jobs.stop(job.id, 'You stopped it.')
        this.all((p) => p.stopped?.(this.jobs.get(job.id)!))
        await this.jobs.sure(job.id)
        return { ok: true, value: undefined }
      }),
    jobTake: (id) =>
      this.press(id, async (job) => {
        // A wish was worked on in a copy: it goes into the project the way that copy does.
        const own = await this.host.take?.(job.chatId)
        if (own) return own
        if (this.join && job.result) return this.join.take(job)
        // Nothing to bring in: the work was done where the person works.
        const r = this.jobs.go(job.id, 'taken', 'person')
        return r.ok ? { ok: true, value: undefined } : r
      }),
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
    return { ok: true, value: this.view(this.jobs.get(job.id) ?? job) }
  }
}

const WAIT = { ok: false as const, why: 'This is not ready yet.' }
