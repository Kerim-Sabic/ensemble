// Part D, proof: a job is done when its points are proven, and a point is proven by something the app saw itself. An
// agent's word only makes it "claimed". When every point of a larger job is proven, somebody who did none of the work
// opens and uses the product once. Asked by the repairs (src/main/repair.ts), after nothing is left failed.

import fs from 'node:fs'
import path from 'node:path'
import { mayStart, type Job, type JobCall, type JobReply, type Point } from '@shared/job'
import { addPoints, checkerBrief, isOpen, LARGER, pointLines, pointsNote, readChecker, TRIES } from '@shared/points'
import { checkKey, checkId } from '@shared/check-id'
import { codeFile, type Evidence } from '@shared/trace'
import type { Chat, Task } from '@shared/types'
import type { AgentSession } from '../session'
import type { Engine } from './index'
import type { ProofPart } from './part'

export interface CheckerHost {
  /** Starts somebody who did none of the work, in the folder itself. The task's id, or null when there is no room. */
  checker(chat: Chat, brief: string): string | null
  /** What the person asked for, in their words. */
  request(chat: Chat, cause: string[]): string
}

type Seen = { ok: true; ref: string } | { ok: false; why: string }

export class Points implements ProofPart {
  /** How often a point was not proven, by job and point. */
  private tries = new Map<string, number>()
  /** The checker at work, by job. */
  private checking = new Map<string, string>()
  /** When something was last joined, by job. A join is no step of an agent, so the record of the chat does not show it. */
  private joins = new Map<string, number>()
  private born = Date.now()

  constructor(private engine: Engine, private more: CheckerHost) {}

  async job(session: AgentSession, call: JobCall): Promise<string> {
    const chatId = session.chat.id
    const chat = this.engine.host.chat(chatId)
    if (!chat) return 'There is no such chat.'
    if (call.do === 'points') {
      if (!call.points?.length) return 'Write down what has to be true at the end: 3 to 10 points, each one thing that can be checked, in the words of the person.'
      const job = this.engine.jobFor(chatId, session.cause)
      if (!job) return 'This chat has no job.'
      const { points, said } = addPoints(job.points, call.points, 'agent')
      const r = this.engine.jobs.set(job.id, { points })
      return r.ok ? `${said}\n${pointLines(points)}` : r.why
    }
    const job = this.engine.jobOf(chatId)
    if (!job) return 'This chat has no job yet. Write its points down first when the work is larger.'
    if (call.do === 'read') return `${job.title}\n${job.points.length ? pointLines(job.points) : 'No points yet.'}`
    if (call.do === 'blocked') {
      const why = String(call.why || '').trim()
      if (!why) return 'Say exactly what only the person can give.'
      const r = this.engine.jobs.go(job.id, 'waiting', 'engine', { waiting: { on: 'person', what: why.slice(0, 300) } })
      return r.ok ? 'Noted. Say it in your reply too, and end it.' : r.why
    }
    const p = job.points.find((x) => x.id === call.prove?.point)
    if (!p || !call.prove) return `Name the point: ${job.points.map((x) => x.id).join(', ') || 'there are none yet'}.`
    if (call.prove.kind === 'person') return 'Only the person can say yes to a point. Ask them in your reply.'
    const seen = await this.look(chat, job, call.prove)
    const now = this.engine.jobs.get(job.id)
    if (!now) return 'This job is over.'
    const r = this.put(now, p.id, seen.ok ? { state: 'proven', note: undefined, proof: { kind: call.prove.kind, ref: seen.ref, at: Date.now() } } : { state: 'claimed', note: seen.why, proof: undefined })
    if (!r.ok) return r.why
    return seen.ok ? `${p.id} is proven.` : `${p.id} is not proven: ${seen.why}`
  }

  setPoint(job: Job, point: { id?: string; text?: string; proven?: boolean }): JobReply {
    if (!point.id) {
      const { points } = addPoints(job.points, [{ text: String(point.text || '') }], 'person')
      if (points.length === job.points.length) return { ok: false, why: 'Say what has to be true.' }
      return this.saved(job.id, points)
    }
    const old = job.points.find((p) => p.id === point.id)
    if (!old) return { ok: false, why: 'There is no such point.' }
    if (point.proven) return this.put(job, old.id, { state: 'proven', note: undefined, proof: { kind: 'person', ref: 'you', at: Date.now() } })
    if (point.text === '') return this.saved(job.id, job.points.filter((p) => p !== old))
    // Other words are another point to prove.
    return typeof point.text === 'string' ? this.put(job, old.id, { text: point.text.trim().slice(0, 240), by: 'person', state: 'open', proof: undefined, checker: undefined, note: undefined }) : { ok: false, why: 'Nothing to change.' }
  }

  /** Something was joined: what it may have touched has to be proven again. */
  joined(job: Job, _taskId: string, files: string[] | null): void {
    if (files && !files.length) return
    this.joins.set(job.id, Date.now())
    const slash = (s: string): string => s.replace(/\\/g, '/')
    const points = job.points.map((p) => (p.state === 'proven' && p.proof?.kind !== 'person' && !(files && p.proof?.kind === 'file' && !files.some((f) => slash(p.proof!.ref).endsWith(slash(f)))) ? { ...p, state: 'open' as const, checker: undefined, note: 'something was added since' } : p))
    this.saved(job.id, points)
  }

  /** What was seen before this moment says nothing about the work as it is. After a restart the time of a join is not known: then all of it is seen again. */
  private counts(job: Job): number {
    return Math.max(job.createdAt, this.joins.get(job.id) ?? (job.parts.some((p) => p.state === 'joined') ? this.born : 0))
  }

  forget(chatId: string): void {
    for (const j of this.engine.jobs.list()) if (j.chatId === chatId) for (const m of [this.checking, this.joins]) m.delete(j.id)
  }

  /** Whether the chat's work is held to points that are not all settled. */
  open(chatId: string): boolean {
    const job = this.engine.jobOf(chatId)
    return !!job && mayStart(job.state) && job.waiting?.on !== 'person' && job.points.length > 0 && (job.points.some(isOpen) || this.checking.has(job.id) || this.wantsChecker(job))
  }

  private wantsChecker(job: Job): boolean {
    return job.points.length >= LARGER && job.points.some((p) => p.state === 'proven' && p.proof?.kind !== 'person' && !p.checker)
  }

  /**
   * The work is quiet and nothing in it fails. A sentence for the lead: it goes back with that. 'wait': the checker is
   * at it. null: every point is settled.
   */
  async next(chat: Chat): Promise<{ send: string } | 'wait' | null> {
    let job = this.engine.jobOf(chat.id)
    if (!job || !this.open(chat.id)) return null
    const task = this.checking.get(job.id)
    if (task) {
      const t = this.engine.host.tasks(chat.id).find((x) => x.id === task)
      if (t && (t.status === 'running' || t.status === 'queued')) return 'wait'
      this.checking.delete(job.id)
      if (t) await this.heard(job, t)
    }
    await this.again(chat, this.engine.jobs.get(job.id)!)
    job = this.engine.jobs.get(job.id)!
    // A point that could not be proven for the third time stays as it is, with the reason.
    for (const p of job.points.filter(isOpen)) {
      const key = `${job.id}|${p.id}`
      const n = (this.tries.get(key) || 0) + 1
      this.tries.set(key, n)
      if (n > TRIES) this.put(this.engine.jobs.get(job.id)!, p.id, { state: 'unchecked', note: p.note || 'nothing the app could see for itself' })
    }
    job = this.engine.jobs.get(job.id)!
    if (typeof this.engine.may(job.id) === 'string') return null
    if (job.points.some(isOpen)) return { send: pointsNote(job.points) }
    if (this.wantsChecker(job)) {
      const id = this.more.checker(chat, checkerBrief(job.points.filter((p) => p.state === 'proven' && p.proof?.kind !== 'person'), this.more.request(chat, job.cause), job.result?.copy || chat.cwd))
      if (id) {
        this.checking.set(job.id, id)
        return 'wait'
      }
    }
    return null
  }

  /** What changed after its proof was seen is open again. */
  private async again(chat: Chat, job: Job): Promise<void> {
    for (const p of job.points) {
      if (p.state !== 'proven' || !p.proof || p.proof.kind === 'person' || p.proof.kind === 'source') continue
      const seen = await this.look(chat, job, { point: p.id, kind: p.proof.kind, ref: p.proof.ref })
      if (!seen.ok) this.put(this.engine.jobs.get(job.id)!, p.id, { state: 'open', proof: undefined, checker: undefined, note: seen.why })
    }
  }

  /** What the checker found. Its word counts only when the app saw it use something. */
  private async heard(job: Job, t: Task): Promise<void> {
    const ev = await this.engine.host.evidence(job.chatId, { kind: 'task', taskId: t.id })
    const who = this.engine.host.account(t.to)?.name || 'The checker'
    const used = ev.ran.length > 0 || this.engine.host.rows({ chatId: job.chatId, agentId: t.to }).some((i) => (i.kind === 'screen' && i.status === 'done') || (i.kind === 'tool' && i.status === 'done' && /browser|open|preview|look|Read$/i.test(i.name)))
    const found = t.status === 'done' ? readChecker(t.result || '') : []
    for (const p of job.points) {
      if (p.state !== 'proven' || p.proof?.kind === 'person') continue
      const f = found.find((x) => x.id === p.id)
      const now = this.engine.jobs.get(job.id)!
      if (used && f?.how === 'fails') this.put(now, p.id, { state: 'failed', proof: undefined, note: `${who}: ${f.note}` })
      else this.put(now, p.id, { checker: used && f?.how === 'holds' ? who : 'nobody', note: used && f?.how === 'holds' ? undefined : f?.note || 'nobody else could check it' })
    }
  }

  // ───────────── what the app sees itself ─────────────

  private async look(chat: Chat, job: Job, prove: NonNullable<JobCall['prove']>): Promise<Seen> {
    const ref = String(prove.ref || '').trim()
    if (!ref) return { ok: false, why: 'say which one it is' }
    if (prove.kind === 'run') {
      // A command of the app is as old as its own end, also when its result was handed out again later (`reused`).
      const own = this.engine.runs?.get(ref)
      if (own?.state === 'ended' && own.code === 0) {
        const ended = own.endedAt || 0
        if (ended < job.createdAt) return { ok: false, why: 'it ran before this work began: run it again' }
        if (ended < this.counts(job)) return { ok: false, why: 'something was added since: run it again' }
        const since = await this.engine.host.evidence(job.chatId, { kind: 'since', from: ended + 1 })
        if (since.changed.some((c) => codeFile(c.path))) return { ok: false, why: 'files changed after it: run it again' }
      }
    }
    if (prove.kind === 'run') return this.run(ref, await this.engine.host.evidence(job.chatId, { kind: 'since', from: this.counts(job) }))
    if (prove.kind === 'page') return this.page(job.chatId, ref)
    if (prove.kind === 'file') {
      // Finished parts are joined in a folder of their own until the person takes them.
      const joined = job.result && (await this.file(job.result.copy, ref))
      return joined?.ok ? joined : this.file(chat.cwd, ref)
    }
    return { ok: false, why: 'the app does not open sources itself: show it with a run, a page or a file' }
  }

  private run(ref: string, ev: Evidence): Seen {
    const own = this.engine.runs?.get(ref)
    if (own && !(own.state === 'ended' && own.code === 0)) return { ok: false, why: own.state === 'running' || own.state === 'queued' ? 'it has not ended yet' : 'it did not end well' }
    const said = own ? own.command : ref
    const key = checkKey(checkId(said.split(/\s+/), said))
    const last = (ev.runs || []).findLast((r) => r.command === said) || (ev.runs || []).findLast((r) => !!r.command && checkKey(checkId(r.command.split(/\s+/), r.command)) === key)
    // The app ran it and it ended well, though it is no check with a result of its own.
    if (!last && own) return { ok: true, ref }
    if (!last) return { ok: false, why: ev.ran.some((r) => r.command === ref) ? 'that run is no check: it says nothing about the result' : 'the app has not seen that command run' }
    if (last.state === 'passed') return { ok: true, ref: own ? ref : last.command || ref }
    return { ok: false, why: last.state === 'failed' ? 'it failed' : last.state === 'stale' ? 'files changed after it: run it again' : 'it showed no clear result' }
  }

  private async page(chatId: string, ref: string): Promise<Seen> {
    const results = this.engine.host.results()
    await results.upToDate(chatId)
    const base = ref.replace(/\\/g, '/').replace(/^file:\/+/, '')
    const find = async () => (await results.state(chatId)).shown.find((s) => (s.kind === 'page' || s.kind === 'app') && (s.url === ref || s.id === ref || [s.full, s.path].some((f) => f && f.replace(/\\/g, '/').toLowerCase() === base.toLowerCase())))
    let s = await find()
    if (!s) return { ok: false, why: 'it is not on show: show it first' }
    if (!s.versions?.at(-1)?.looked) {
      await results.broken(chatId, s.versions?.at(-1)?.at || 0)
      s = await find()
    }
    const v = s?.versions?.at(-1)
    if (!v?.looked) return { ok: false, why: 'the app could not open it' }
    return v.found && !v.found.length ? { ok: true, ref } : { ok: false, why: v.found?.length ? 'it does not open right yet' : 'the app could not be sure how it opens' }
  }

  private async file(folder: string, ref: string): Promise<Seen> {
    const full = path.resolve(folder, ref)
    const rel = path.relative(path.resolve(folder), full)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, why: 'it is not in the folder of this chat' }
    try {
      const fh = await fs.promises.open(full, 'r')
      try {
        const size = (await fh.stat()).size
        if (!size) return { ok: false, why: 'the file is empty' }
        const head = Buffer.alloc(Math.min(size, 8))
        await fh.read(head, 0, head.length, 0)
        const wrong = await unlike(full, head, size)
        return wrong ? { ok: false, why: wrong } : { ok: true, ref }
      } finally {
        await fh.close()
      }
    } catch {
      return { ok: false, why: 'the file is not there' }
    }
  }

  private put(job: Job, id: string, change: Partial<Point>): JobReply {
    return this.saved(job.id, job.points.map((p) => (p.id === id ? { ...p, ...change } : p)))
  }

  private saved(jobId: string, points: Point[]): JobReply {
    const r = this.engine.jobs.set(jobId, { points })
    return r.ok ? { ok: true, value: undefined } : { ok: false, why: r.why }
  }
}

/** What the first bytes of a file say about its name. A sentence when it is not what it says. */
async function unlike(full: string, head: Buffer, size: number): Promise<string | null> {
  const starts = (...b: number[]): boolean => b.every((x, i) => head[i] === x)
  const ext = path.extname(full).toLowerCase()
  const bad = (what: string): string => `it does not open as ${what}`
  if (ext === '.png') return starts(0x89, 0x50, 0x4e, 0x47) ? null : bad('a picture')
  if (ext === '.jpg' || ext === '.jpeg') return starts(0xff, 0xd8) ? null : bad('a picture')
  if (ext === '.pdf') return starts(0x25, 0x50, 0x44, 0x46) ? null : bad('a PDF')
  if (/^\.(?:docx|xlsx|pptx|zip)$/.test(ext)) return starts(0x50, 0x4b) ? null : bad('a document')
  if (ext === '.json' && size < 5_000_000) {
    try {
      JSON.parse(await fs.promises.readFile(full, 'utf8'))
    } catch {
      return bad('JSON')
    }
  }
  return null
}
