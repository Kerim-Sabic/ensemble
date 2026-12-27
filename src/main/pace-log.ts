// How long work took, for saying how long work like it will take (src/shared/pace.ts). One small line for each request
// and each handed-out task, written when it ends: numbers and fixed words only. Every line goes through cleanLine, on
// its way in and on its way out, so no message, title, name or path can end up in the file whatever is handed to it.
import { createHmac, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { taskProfile, type TaskProfile } from '@shared/taskfit'
import { PACE_EFFORTS, PACE_FAMILIES, cleanFeatures, cleanLine, guessFor, readsAsWork, wordStep, type Expect, type Guess, type PaceFeatures, type PaceLine } from '@shared/pace'
import type { Account, AgentState, Attachment, Chat, Pace, Task, WorkMode } from '@shared/types'
import { familyOf } from './learning'

/** The most lines kept. Once there, the oldest tenth goes, so the file is not written anew each time. */
export const MOST_LINES = 2000
const AFTER_CUT = 1800

export class PaceLog {
  private lines: PaceLine[] = []
  private key: Buffer | null = null
  /** The file does not end in a full line: the next one starts on its own. */
  private torn = false
  private work: Promise<void>
  private readonly file: string
  private readonly keyFile: string
  /** `made`: a made-up history for the demo, given the hash of a folder. It is never written down. */
  constructor(dataDir: string, private readonly made?: (place: string) => PaceLine[]) {
    this.file = path.join(dataDir, 'pace.jsonl')
    this.keyFile = path.join(dataDir, 'pace.key')
    this.work = this.load()
  }

  private async load(): Promise<void> {
    const text = await fs.promises.readFile(this.file, 'utf8').catch(() => '')
    if (!text) return
    this.torn = !text.endsWith('\n')
    const read: PaceLine[] = []
    for (const row of text.split('\n')) {
      if (!row.trim() || row.length > 2000) continue
      try {
        const line = cleanLine(JSON.parse(row))
        if (line) read.push(line)
      } catch {
        /* half a line from a crash, or somebody's edit */
      }
    }
    this.lines = [...read, ...this.lines].slice(-MOST_LINES)
  }

  /** The folder as a hash only this computer can make: the key stays here and goes with a reset. */
  place(cwd: string | undefined): string {
    if (!cwd) return ''
    if (!this.key) {
      try {
        const kept = Buffer.from(fs.readFileSync(this.keyFile, 'utf8').trim(), 'hex')
        if (kept.length === 32) this.key = kept
      } catch {
        /* the first time */
      }
      if (!this.key) {
        this.key = randomBytes(32)
        try {
          fs.mkdirSync(path.dirname(this.keyFile), { recursive: true })
          fs.writeFileSync(this.keyFile, this.key.toString('hex'), { mode: 0o600 })
        } catch {
          /* good for as long as the app runs */
        }
      }
    }
    const full = path.resolve(cwd)
    return createHmac('sha256', this.key).update(process.platform === 'win32' ? full.toLowerCase() : full).digest('hex').slice(0, 16)
  }

  /** What is known, oldest first. The scripted team is done in seconds: in the demo only the made-up work counts. */
  all(place = ''): PaceLine[] {
    return this.made ? this.made(place) : this.lines
  }

  get count(): number {
    return this.lines.length
  }

  add(raw: PaceLine): void {
    const line = cleanLine(raw)
    if (!line) return
    this.then(async () => {
      this.lines.push(line)
      if (this.lines.length > MOST_LINES) {
        this.lines = this.lines.slice(-AFTER_CUT)
        const temp = `${this.file}.tmp`
        await fs.promises.writeFile(temp, this.lines.map((l) => `${JSON.stringify(l)}\n`).join(''), 'utf8')
        await fs.promises.rename(temp, this.file)
      } else await fs.promises.appendFile(this.file, `${this.torn ? '\n' : ''}${JSON.stringify(line)}\n`, 'utf8')
      this.torn = false
    })
  }

  /** "Start over" in Settings: the lines go, and so does the key that told one folder from another. */
  reset(): Promise<void> {
    return this.then(async () => {
      this.lines = []
      this.key = null
      this.torn = false
      await Promise.all([this.file, `${this.file}.tmp`, this.keyFile].map((f) => fs.promises.rm(f, { force: true })))
    })
  }

  /** Once everything so far is read and written. */
  settled(): Promise<void> {
    return this.work
  }

  /** One thing after the other, in the order asked. A failed write loses a line, and nothing else. */
  private then(job: () => Promise<void>): Promise<void> {
    this.work = this.work.then(job).catch(() => undefined)
    return this.work
  }
}

// ───────────── what is known when it begins ─────────────

const upTo3 = (n: number): number => Math.min(3, n)

export interface Asked {
  text: string
  /** The reading of it, when there is one already. */
  fit?: Pick<TaskProfile, 'kind' | 'size' | 'parts'>
  way?: WorkMode
  files?: Pick<Attachment, 'kind'>[]
  account: Account
  /** What may name the model, the surest first. */
  models?: (string | null | undefined)[]
  effort?: string | null
  speed?: Pace
  team: number
  later: boolean
  box: boolean
  place: string
}

export function featuresOf(a: Asked, log: PaceLog): PaceFeatures {
  const fit = a.fit ?? taskProfile(a.text.slice(0, 20_000))
  const pictures = (a.files || []).filter((f) => f.kind === 'image').length
  const family = (a.models || []).map((m) => familyOf(m)?.name).find(Boolean)
  const effort = a.effort || a.account.effort
  return {
    // "Looks great" is nothing to learn a length from.
    kind: fit.kind === 'other' && a.text && !readsAsWork('other', a.text) ? 'talk' : fit.kind, size: fit.size, parts: fit.parts,
    way: a.way || 'chat',
    words: wordStep(a.text),
    files: upTo3((a.files || []).length - pictures), pictures: upTo3(pictures),
    provider: a.account.provider,
    family: PACE_FAMILIES.find((f) => f === family) || 'other',
    effort: PACE_EFFORTS.find((e) => e === effort) || 'usual',
    team: Math.min(9, Math.max(1, a.team)),
    known: !!a.place && log.all(a.place).some((l) => l.place === a.place),
    later: a.later,
    speed: a.speed === 'fastest' ? 2 : a.speed === 'fast' ? 1 : 0,
    box: a.box,
    place: a.place,
  }
}

// ───────────── from a request to its end ─────────────

export interface WatchHost {
  tasks(chatId: string): Task[]
  /** The states of everyone in a chat. */
  states(chatId: string): AgentState[]
  leads(chat: Chat, accountId: string): boolean
  /** Anything under way or waiting besides this agent's own reply: tasks, teammates at work, unread reports. */
  out(chat: Chat, accountId: string): boolean
  /** The person's message still waits in the line. */
  waits(chat: Chat, accountId: string, itemId: string): boolean
  changed(chat: Chat): void
  /** A request and all it set off are over. */
  over?(chat: Chat, ms: number, waited: number, more: number, cut: boolean): void
}

interface Run {
  chat: Chat
  owner: string
  e: Expect
  more: number
  /** When it began, on a clock nobody can set. */
  mono: number
  /** The owner has answered; what else it set off may still run. */
  answered?: boolean
}

interface Wait {
  phase: string
  since?: number
  ms: number
}

const AT_WORK = new Set(['starting', 'thinking', 'responding', 'tool'])

/** Follows each request from the reply it begins to the end of everything it set off, and writes down how long that was. */
export class PaceWatch {
  now: () => number = () => Date.now()
  mono: () => number = () => performance.now()
  private readonly runs = new Map<string, Run>()
  /** Sent, but no reply has begun on it: by its row. */
  private readonly asked = new Map<string, { chat: Chat; owner: string; like: PaceFeatures }>()
  private readonly waitOf = new Map<string, Wait>()
  private readonly tasksAt = new Map<string, { like: PaceFeatures; from: number; mono: number; waited: number; slept: number }>()
  /** What each account last ran on, for one that leaves the choice to its program. */
  readonly modelOf = new Map<string, string>()
  private lastSleep = 0
  private slept = 0
  constructor(readonly log: PaceLog, private readonly host: WatchHost) {}

  /** How long this usually takes. Null: not enough is known, or it is nothing that takes time. */
  guess(like: PaceFeatures): Guess | null {
    return like.kind === 'talk' ? null : guessFor(like, this.log.all(like.place), this.now())
  }

  /** A message of the person's was accepted. */
  sent(chat: Chat, owner: string, itemId: string, raw: PaceFeatures): Guess | null {
    const like = cleanFeatures(raw)
    if (!like || like.kind === 'talk') return null
    this.asked.set(itemId, { chat, owner, like })
    return this.guess(like)
  }

  /** A reply begins: on a message of the person's, unless it only goes on with something. */
  turnStart(chat: Chat, accountId: string, itemIds: string[]): void {
    const run = this.runs.get(chat.id)
    if (run && accountId === run.owner) run.answered = false
    for (const id of itemIds) {
      const a = this.asked.get(id)
      if (!a || a.chat.id !== chat.id) continue
      this.asked.delete(id)
      const open = this.runs.get(chat.id)
      if (open) {
        open.more++
        open.answered = open.answered && accountId !== open.owner
        continue
      }
      const guess = this.guess(a.like)
      const e: Expect = { itemId: id, from: this.now(), waited: 0, like: a.like, ...(guess ? { guess } : {}) }
      this.runs.set(chat.id, { chat, owner: accountId, e, more: 0, mono: this.mono() })
      chat.expect = e
      this.host.changed(chat)
    }
  }

  /** A reply ended, and everything that follows from that is done. */
  turnEnd(chat: Chat, accountId: string, status: 'done' | 'interrupted' | 'error', goesOn: boolean): void {
    const run = this.runs.get(chat.id)
    // Messages the reply took in on its way never begin one of their own.
    for (const [id, a] of this.asked) if (a.chat.id === chat.id && !this.host.waits(chat, a.owner, id)) {
      this.asked.delete(id)
      if (run) run.more++
    }
    if (!run) return
    if (accountId === run.owner || this.host.leads(chat, accountId)) {
      if (status !== 'done') return this.end(run, true)
      run.answered = !goesOn
    }
    // Rounds towards a goal are no length anyone can learn from: they end where the person set the limit.
    if (chat.goal?.status === 'active') return this.end(run, null)
    if (run.answered && !this.host.out(chat, run.owner)) this.end(run, false)
  }

  /** Stop, for the whole chat. */
  stopped(chatId: string): void {
    const run = this.runs.get(chatId)
    if (run) this.end(run, true)
  }

  forget(chatId: string): void {
    this.runs.delete(chatId)
    for (const [id, a] of this.asked) if (a.chat.id === chatId) this.asked.delete(id)
    for (const key of [...this.waitOf.keys(), ...this.tasksAt.keys()]) if (key.startsWith(`${chatId}:`)) {
      this.waitOf.delete(key)
      this.tasksAt.delete(key)
    }
  }

  /** After a start of the app: what was under way when it closed took at least until then. */
  resume(chats: Iterable<Chat>): void {
    for (const chat of chats) {
      const e = chat.expect
      if (!e) continue
      delete chat.expect
      const like = cleanFeatures(e.like)
      const ms = Math.max(chat.updatedAt, e.hold || 0) - e.from
      if (like && ms > 0) this.log.add({ ...like, of: 'request', at: e.from + ms, ms, waited: Math.max(0, e.waited || 0), out: this.outSince(chat.id, e.from), more: 0, cut: true })
      this.host.changed(chat)
    }
  }

  private outSince(chatId: string, from: number): number {
    return this.host.tasks(chatId).filter((t) => t.createdAt >= from).length
  }

  /** Time by the clock on the wall, unless that was set meanwhile. */
  private span(from: number, mono: number, slept: number): number {
    const wall = this.now() - from
    const ran = this.mono() - mono
    const off = wall - ran
    // Some computers stop the second clock while they sleep: that is no change of the first one.
    return Math.abs(off) < 30_000 || (slept > 0 && Math.abs(off - slept) < 30_000) ? wall : ran
  }

  private end(run: Run, cut: boolean | null): void {
    const { chat, e } = run
    this.release(run)
    this.runs.delete(chat.id)
    delete chat.expect
    if (cut !== null) {
      const ms = this.span(e.from, run.mono, e.waited)
      this.log.add({ ...e.like, of: 'request', at: this.now(), ms, waited: Math.min(ms, e.waited), out: this.outSince(chat.id, e.from), more: run.more, cut })
      this.host.over?.(chat, ms, Math.min(ms, e.waited), run.more, cut)
    }
    this.host.changed(chat)
  }

  /** What an agent is doing changed. Everyone waits for the person once someone does and nobody else is at work. */
  state(s: AgentState): void {
    if (s.model) this.modelOf.set(s.accountId, s.model)
    const key = `${s.chatId}:${s.accountId}`
    const w = this.waitOf.get(key) || { phase: '', ms: 0 }
    if (w.phase === s.phase) return
    this.waitOf.set(key, w)
    const now = this.now()
    if (w.since !== undefined) w.ms += Math.max(0, now - w.since)
    w.since = s.phase === 'waiting' ? now : undefined
    w.phase = s.phase
    const run = this.runs.get(s.chatId)
    if (!run) return
    const phases = this.host.states(s.chatId).map((x) => (x.accountId === s.accountId ? s.phase : x.phase))
    const held = phases.includes('waiting') && !phases.some((p) => AT_WORK.has(p))
    if (held === !!run.e.hold) return
    if (held) run.e = run.chat.expect = { ...run.e, hold: now }
    else this.release(run)
    this.host.changed(run.chat)
  }

  private release(run: Run): void {
    const { hold, ...e } = run.e
    if (hold) run.e = run.chat.expect = { ...e, waited: e.waited + Math.max(0, this.now() - hold) }
  }

  /** The computer slept. Told again and again; counted once. */
  sleep(s: { from: number; to: number } | undefined): void {
    if (!s || s.from <= this.lastSleep || s.to <= s.from) return
    this.lastSleep = s.from
    this.slept += s.to - s.from
    for (const run of this.runs.values()) {
      const ms = s.to - Math.max(s.from, run.e.from)
      // Asleep while it waited for the person is waited already.
      if (ms <= 0 || (run.e.hold && run.e.hold <= s.from)) continue
      run.e = run.chat.expect = { ...run.e, waited: run.e.waited + ms }
      this.host.changed(run.chat)
    }
  }

  taskStart(task: Task, like: PaceFeatures): void {
    this.tasksAt.set(`${task.chatId}:${task.id}`, { like, from: this.now(), mono: this.mono(), waited: this.waitedBy(task), slept: this.slept })
  }

  private waitedBy(task: Task): number {
    const w = this.waitOf.get(`${task.chatId}:${task.to}`)
    return w ? w.ms + (w.since === undefined ? 0 : Math.max(0, this.now() - w.since)) : 0
  }

  taskEnd(task: Task): void {
    const key = `${task.chatId}:${task.id}`
    const t = this.tasksAt.get(key)
    if (!t) return
    this.tasksAt.delete(key)
    const slept = this.slept - t.slept
    const ms = this.span(t.from, t.mono, slept)
    const like = cleanFeatures(t.like)
    if (like) this.log.add({ ...like, of: 'task', at: this.now(), ms, waited: Math.min(ms, Math.max(0, this.waitedBy(task) - t.waited) + slept), out: 0, more: 0, cut: task.status !== 'done' })
  }
}

// ───────────── the demo ─────────────

/** What the demo team is made to have done before: the same every time, and only in memory. As quick as the demo is, so that what it says comes true. */
export function demoPace(place: string): PaceLine[] {
  const now = Date.now()
  const out: PaceLine[] = []
  const add = (kind: PaceFeatures['kind'], size: PaceFeatures['size'], way: WorkMode, minutes: number[], more: Partial<PaceLine> = {}): void => {
    minutes.forEach((m, i) => out.push({
      of: 'request', kind, size, parts: size === 'large' ? 3 : 1, way, words: size === 'large' ? 2 : 1, files: 0, pictures: 0, provider: 'claude', family: 'Opus', effort: 'usual',
      team: 5, known: true, later: i % 2 === 0, speed: 0, box: false, place, at: now - (minutes.length - i) * 5 * 3_600_000, ms: m * 60_000, waited: 0, out: size === 'small' ? 0 : 2, more: 0, cut: false, ...more,
    }))
  }
  for (const way of ['chat', 'ultra'] as const) {
    const x = way === 'ultra' ? 1.4 : 1
    for (const kind of ['build', 'design', 'other', 'research', 'technical'] as const) {
      add(kind, 'small', way, [0.6, 1.1, 0.8, 1.4, 1.2, 0.9].map((m) => m * x))
      add(kind, 'medium', way, [1.1, 0.9, 1.9, 1.3, 2.4, 1, 2.1, 2.2].map((m) => m * x))
      add(kind, 'large', way, [1.8, 2.6, 1.5, 3.1, 2.3, 2, 2.8].map((m) => m * x))
    }
    add('bug', 'small', way, [0.6, 1, 0.8, 1.4, 1.1, 0.8].map((m) => m * x))
    add('bug', 'medium', way, [1.1, 1.8, 0.9, 2.3, 1.5, 1.3].map((m) => m * x))
  }
  add('build', 'medium', 'chat', [0.5, 0.8, 0.4, 0.6, 0.9, 0.7, 0.5], { of: 'task', out: 0 })
  return out.sort((a, b) => a.at - b.at)
}
