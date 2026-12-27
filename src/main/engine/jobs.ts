import fs from 'node:fs'
import path from 'node:path'
import { isOver, notReady, refusal, type Job, type JobState, type Mover, type Rights, type Waits } from '@shared/job'
import { uid } from '../util'
import { Journal } from './journal'

// All jobs there are, and the only place where one changes. A change is on disk before anybody hears of it.

/** What a job is told in 9.0's words when it is brought over. */
export const FROM_BEFORE = 'From before the update. Press Resume.'
const DAMAGED = 'A part of this job’s record could not be read. Look at what is there, then press Resume.'

export type Moved = { ok: true; job: Job } | { ok: false; why: string }
/** Fields anyone may write. State, rights and what a job belongs to have calls of their own. */
export type JobPatch = Partial<Pick<Job, 'title' | 'cause' | 'away' | 'limits' | 'points' | 'parts' | 'asides' | 'result' | 'starts' | 'did' | 'log' | 'spare'>>

const logged = (job: Job, text: string, look?: string): NonNullable<Job['log']> => [...(job.log || []).slice(-59), { at: Date.now(), text, ...(look ? { look } : {}) }]

const NO_ROOM = 'It could not be written down, so it was not done. Check the free space on this drive.'
const failed = (e: unknown): string => {
  // The checks stop the app in the middle by an error of their own: that is no answer.
  if (!(e as NodeJS.ErrnoException).code) throw e
  console.error('[job]', (e as Error).message)
  return NO_ROOM
}

/** What of 9.0 becomes a job: a goal that is not over, or tasks that were cut short. */
export interface Before {
  chatId: string
  title: string
  goal?: { text: string; doneWhen?: string; cause?: string[]; createdAt: number; deadline?: number | null } | null
  tasks: string[]
  rights: Rights
}

export class Jobs {
  private all = new Map<string, Journal<Job>>()
  /** Stopped, but not on disk yet: tried again until it is. */
  private unsaved = new Set<string>()
  private retry: NodeJS.Timeout | null = null
  /** Folders whose record could not be read at all. They are left as they are. */
  readonly lost: string[] = []
  /** When the last line of all was written, from before anything was read: reading makes every log one line again, and new. */
  lastSign = 0

  constructor(readonly dir: string, private changed: (job: Job) => void = () => {}) {}

  /** Reads what is there. Nothing is started by it. */
  load(): void {
    let names: string[] = []
    try {
      names = fs.readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    } catch {
      return
    }
    for (const id of names) {
      this.lastSign = Math.max(this.lastSign, fs.statSync(path.join(this.dir, id, 'steps.log'), { throwIfNoEntry: false })?.mtimeMs || 0)
      const found = Journal.open<Job>(path.join(this.dir, id))
      if (found.what === 'none') continue
      if (found.what === 'lost' || found.journal.value.id !== id) {
        this.lost.push(id)
        console.error('[job lost]', id)
        continue
      }
      const { journal, stoppedAt } = found
      this.hold(id, journal)
      const { state } = journal.value
      // The stop is the last word, whatever the record got to say after it.
      if (stoppedAt && state !== 'stopped') this.end(id, stoppedAt, journal.value.why)
      else if (found.what === 'gap' && !isOver(state)) {
        try {
          journal.change({ state: 'paused', waiting: undefined, why: DAMAGED })
        } catch (e) {
          failed(e)
          // Never on with half a record.
          this.all.delete(id)
          this.lost.push(id)
        }
      }
    }
  }

  private hold(id: string, journal: Journal<Job>): void {
    this.all.set(id, journal)
    journal.heard = () => this.changed(journal.value)
  }

  /** Its record could not be written for a long time: nothing new starts for it until that works again. */
  stuck(id: string): boolean {
    return !!this.all.get(id)?.stuck
  }
  /** All that was decided about it is written. */
  written(id: string): boolean {
    return this.all.get(id)?.written ?? false
  }

  get(id: string): Job | null {
    return this.all.get(id)?.value ?? null
  }

  list(): Job[] {
    return [...this.all.values()].map((j) => j.value)
  }

  /** The chat's open job. There is never more than one. */
  of(chatId: string): Job | null {
    return this.list().find((j) => j.chatId === chatId && !isOver(j.state)) ?? null
  }

  /** The open one, else the last. */
  lastOf(chatId: string): Job | null {
    return this.of(chatId) ?? this.list().filter((j) => j.chatId === chatId).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
  }

  /** How far a job's record is: two starts at the same step got nowhere in between. */
  stepOf(id: string): number {
    return this.all.get(id)?.n ?? 0
  }

  /** Opens a job for the chat, or gives the one that is open. */
  make(input: { chatId: string; title: string; rights: Rights; cause?: string[] } & Partial<Pick<Job, 'id' | 'state' | 'why' | 'points' | 'tasks' | 'limits' | 'createdAt'>>): Moved {
    const open = this.of(input.chatId)
    if (open) return { ok: true, job: open }
    const job: Job = {
      v: 1, createdAt: Date.now(), state: 'working', limits: {}, tasks: [], points: [], cause: [], ...input,
      id: input.id ?? uid('j'), rights: { ...input.rights, accounts: [...input.rights.accounts] },
      runs: [], parts: [], asides: [], starts: [],
    }
    try {
      this.hold(job.id, Journal.create(path.join(this.dir, job.id), job))
    } catch (e) {
      return { ok: false, why: failed(e) }
    }
    this.changed(job)
    return { ok: true, job }
  }

  private write(id: string, patch: Partial<Job>): Moved {
    const journal = this.all.get(id)
    if (!journal) return { ok: false, why: 'There is no such job.' }
    try {
      const job = journal.change(patch)
      this.changed(job)
      return { ok: true, job }
    } catch (e) {
      return { ok: false, why: failed(e) }
    }
  }

  /**
   * Writes fields that are nobody's decision. A job that is over does not change any more, but for one thing: what
   * still waited for the person when they took it stays theirs to answer.
   */
  set(id: string, patch: JobPatch): Moved {
    const job = this.get(id)
    const answers = job?.state === 'taken' && Object.keys(patch).every((k) => k === 'asides' || k === 'log')
    if (job && isOver(job.state) && !answers) return { ok: false, why: refusal(job.state, 'working', 'engine')! }
    return this.write(id, patch)
  }

  /** Notes that a task or a command belongs to it. Twice is once. */
  add(id: string, what: 'tasks' | 'runs', ref: string): Moved {
    const job = this.get(id)
    if (job?.[what].includes(ref)) return { ok: true, job }
    if (job && isOver(job.state)) return { ok: false, why: refusal(job.state, 'working', 'engine')! }
    return this.write(id, { [what]: [...(job?.[what] || []), ref] })
  }

  /** Every change of state but Stop goes through here. `open`: what is still under way, needed for 'ready'. */
  go(id: string, to: Exclude<JobState, 'stopped'>, who: Mover, more: { why?: string; rest?: true; waiting?: Waits; open?: { tasks: number; runs: number; repairs?: boolean } } = {}): Moved {
    const job = this.get(id)
    if (!job) return { ok: false, why: 'There is no such job.' }
    if (job.state === to && to !== 'waiting') return { ok: true, job }
    const no = refusal(job.state, to, who, job.rest)
    if (no) return { ok: false, why: no }
    if (to === 'waiting' && !more.waiting) return { ok: false, why: 'Say what it waits for.' }
    if (to === 'ready') {
      const left = notReady(job, more.open ?? { tasks: 1, runs: 0 })
      if (left) return { ok: false, why: left }
    }
    return this.write(id, {
      state: to,
      waiting: to === 'waiting' ? more.waiting : undefined,
      why: to === 'paused' ? more.why : undefined,
      rest: to === 'paused' ? more.rest : undefined,
      ...(isOver(to) ? { endedAt: Date.now() } : {}),
    })
  }

  /**
   * Stop. Always wins: from here on the job takes no other change, whether or not the disk took this one. Call it
   * before anything is ended. False: it could not be written yet, and is tried again until it is.
   */
  stop(id: string, why?: string): boolean {
    const job = this.get(id)
    if (!job || job.state === 'taken') return true
    if (job.state === 'stopped') return !this.unsaved.has(id)
    const saved = this.end(id, Date.now(), why)
    this.changed(this.get(id)!)
    return saved
  }

  private end(id: string, at: number, why?: string): boolean {
    const saved = this.all.get(id)!.stop(at, { state: 'stopped', endedAt: at, waiting: undefined, why })
    if (saved) this.unsaved.delete(id)
    else {
      this.unsaved.add(id)
      this.retry ??= setInterval(() => this.again(), 2000)
      this.retry.unref()
    }
    return saved
  }

  private again(): void {
    for (const id of this.unsaved) {
      const job = this.get(id)
      if (!job) this.unsaved.delete(id)
      else this.end(id, job.endedAt || Date.now(), job.why)
    }
    if (this.unsaved.size || !this.retry) return
    clearInterval(this.retry)
    this.retry = null
  }

  /** The rights it began with, made smaller for good. More than they were is not possible here or anywhere. */
  shrink(id: string, rights: Rights): Moved {
    const job = this.get(id)
    if (job && isOver(job.state)) return { ok: true, job }
    return this.write(id, { rights })
  }

  /**
   * The person themselves gave the chat more while the job runs: the one way its rights grow. It is written into its
   * log, and only a press in the window calls this (Engine.raised).
   */
  raise(id: string, rights: Rights, text: string): Moved {
    const job = this.get(id)
    if (!job || isOver(job.state)) return { ok: false, why: 'There is no such job.' }
    return this.write(id, { rights, log: logged(job, text) })
  }

  /** One line of what it came through. */
  note(id: string, text: string, look?: string): Moved {
    const job = this.get(id)
    return job ? this.set(id, { log: logged(job, text, look) }) : { ok: false, why: 'There is no such job.' }
  }

  /**
   * 9.0's goals and cut-short tasks, once: each becomes a paused job that waits for Resume. Nobody agreed in 9.0 to
   * work going on by itself. Nothing of 9.0's own files is changed. A start cut short in the middle of it goes on with
   * the rest the next time: the ids are the chats'.
   */
  moveUp(before: () => Before[]): number {
    const done = path.join(this.dir, 'from-9.json')
    if (fs.existsSync(done)) return 0
    let made = 0
    for (const b of before()) {
      const id = `j9-${b.chatId}`
      if (this.all.has(id) || this.lost.includes(id)) continue
      const r = this.make({
        id, chatId: b.chatId, title: b.goal?.text || b.title, cause: b.goal?.cause, rights: b.rights, tasks: b.tasks, state: 'paused', why: FROM_BEFORE,
        createdAt: b.goal?.createdAt, limits: b.goal?.deadline ? { until: b.goal.deadline } : {},
        points: b.goal?.doneWhen ? [{ id: 'p1', text: b.goal.doneWhen, by: 'person', state: 'open' }] : [],
      })
      // Not written: the next start does it.
      if (!r.ok) return made
      if (r.job.id === id) made++
    }
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      fs.writeFileSync(done, JSON.stringify({ at: Date.now(), jobs: made }))
    } catch (e) {
      failed(e)
    }
    return made
  }

  /** Everything on disk as whole files. */
  flush(): void {
    for (const j of this.all.values()) j.flush()
  }

  /** Resolves once all that was decided about it would outlive a power cut: before anything starts that cannot be taken back. False: it cannot be written, so nothing may start. */
  async sure(id: string): Promise<boolean> {
    return (await this.all.get(id)?.sure()) ?? false
  }

  /** The chat was deleted: its jobs end, and their folders go. */
  async forget(chatId: string): Promise<void> {
    for (const j of this.list()) {
      if (j.chatId !== chatId) continue
      this.stop(j.id)
      this.all.get(j.id)?.close()
      this.all.delete(j.id)
      this.unsaved.delete(j.id)
      try {
        // A command that was just ended can still hold its output for a moment.
        await fs.promises.rm(path.join(this.dir, j.id), { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
      } catch (e) {
        failed(e)
      }
    }
  }

  dispose(): void {
    this.again()
    if (this.retry) clearInterval(this.retry)
    this.retry = null
    for (const j of this.all.values()) j.close()
  }
}
