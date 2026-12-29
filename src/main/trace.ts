// Writes a chat's execution trace (chats/<id>/trace.jsonl) from what the hub already knows: every
// event the window is told, and each turn as it starts. Nothing here may slow a turn or fail one:
// writes are queued per chat, errors are swallowed and counted, and text is clipped and cleaned of
// anything that looks like a secret before it reaches the disk.

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Account, Chat, HubEvent, Item, Task } from '@shared/types'
import { heldStep } from '@shared/command-times'
import { commandOf, evidenceOf, inputLine, pathsOf, ran, redact, replyBound, replySpan, runOf, runPassed, runSummary, traceReview, urlOf, NO_EVIDENCE, type Evidence, type EvidenceRef, type ReviewNow, type TraceRecord, type TraceReview } from '@shared/trace'
import { approves } from '@shared/review-verdict'
import { hasReviewVersion, reportDigests } from './review-version'

/** A trace file is started afresh past this size; the one before it is kept, so a chat holds at most twice this. */
export const TRACE_MAX_BYTES = 4 * 1024 * 1024
/**
 * How many full files a chat keeps besides the one being written (trace.1.jsonl is the newest of
 * them): 4 MB each, so 20 MB in all, which holds the start of all but the very largest runs.
 */
export const TRACE_KEEP_FILES = 4
/** Files larger than this are not hashed. */
const HASH_MAX_BYTES = 4 * 1024 * 1024
/**
 * A reviewed file up to this size is read again every time its approval is shown: its content decides,
 * never its date or size. A larger one (a video) is read again only when its size or either of its
 * dates changed since it was last read.
 */
const REVIEW_REREAD_BYTES = 8 * 1024 * 1024

/** Whether a path lies inside a folder (not the folder itself). */
function within(root: string, full: string): boolean {
  const rel = path.relative(root, full)
  return !!rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}
/**
 * At most this much of a chat's trace is read for Work (the window's panel and a message that carries on
 * with the job), newest first. A long job past it is read from its latest part and marked partial.
 */
export const WORK_READ_BYTES = 2 * 1024 * 1024

/**
 * A chat's trace read backwards for Work: newest file first, each from its end, until the records reach
 * `from` or the byte budget is spent. A file cut by the budget starts at its first whole line. A file that
 * is missing (never written, or rotated away meanwhile) is passed over; one that rotated while being read
 * would be read twice, so records an older file repeats are dropped.
 */
class ReadBack {
  private chunks: TraceRecord[][] = []
  reached = false
  cut = false
  left: number
  constructor(readonly from: number, budget: number) {
    this.left = budget
  }
  get done(): boolean {
    return this.reached || this.cut || this.left <= 0
  }
  /** How much of a file of `size` bytes to read: its last `take` bytes. */
  take(size: number): number {
    return Math.max(0, Math.min(size, this.left))
  }
  add(buf: Buffer, size: number): void {
    const take = buf.length
    this.left -= take
    let text = buf.toString('utf8')
    // Cut by the budget: the first line is only the end of one. Spent exactly: older files are not read either.
    if (take < size) text = text.slice(text.indexOf('\n') + 1)
    if (take < size || this.left <= 0) this.cut = true
    let recs: TraceRecord[] = []
    for (const line of text.split('\n')) {
      if (!line) continue
      try {
        recs.push(JSON.parse(line) as TraceRecord)
      } catch {
        /* a line cut short by a crash */
      }
    }
    const newer = this.chunks[0]?.[0]?.ts
    if (newer !== undefined && recs.length && recs[recs.length - 1].ts > newer) recs = recs.filter((r) => r.ts < newer)
    this.chunks.unshift(recs)
    if (recs.length && recs[0].ts <= this.from) this.reached = true
  }
  records(): TraceRecord[] {
    return this.chunks.flat()
  }
}

/** What the tracer asks the hub for. */
export interface TraceHost {
  dataDir: string
  /** E.g. the owning chat was deleted while a worker was closing. */
  accepts?(chatId: string): boolean
  chat(id: string): Chat | undefined
  /** An account, or an agent started in a chat, by id. */
  who(id: string): Account | undefined
  /** The rows of one agent in a chat, to find what it said last. */
  items(chatId: string, accountId: string): Item[]
  tasks(chatId: string): Task[]
}

export interface TurnStart {
  chatId: string
  agent: Account
  depth: number
  kind: Extract<TraceRecord, { t: 'turn-start' }>['kind']
  taskId?: string
  /** The person's messages this turn runs for. */
  cause?: string[]
  model?: string | null
  effort?: string | null
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// ----- the chain -----
// Every record carries `h`: a hash over the link of the record before it and its own text. Change,
// remove, add or reorder a line and the links stop adding up from that line on, which `verifyTrace`
// reports. It shows that a trace was edited; it does not stop someone who can write the file from
// rewriting all of it, or from cutting records off its end (there is no key, and nothing is kept
// anywhere else).

const LINK = /,"h":"([0-9a-f]{32})"\}$/
const sha32 = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 32)

/** A record's line with its link to the one before it. */
function link(body: string, tip: string): string {
  return `${body.slice(0, -1)},"h":"${sha32(`${tip}\n${body}`)}"}`
}

/** What the next record is chained to: this line's link, or for a line written before there were links, a hash of it. */
function tipOf(line: string): string {
  return LINK.exec(line)?.[1] ?? sha32(line)
}

/** The last line of a file. `open` when the file does not end with a line break (a write cut short). */
function lastLine(file: string): { line: string; open: boolean } | null {
  let fd: number
  try {
    fd = fs.openSync(file, 'r')
  } catch {
    return null
  }
  try {
    const size = fs.fstatSync(fd).size
    if (!size) return null
    for (let span = 64 * 1024; ; span *= 8) {
      const from = Math.max(0, size - span)
      const buf = Buffer.alloc(size - from)
      fs.readSync(fd, buf, 0, buf.length, from)
      const text = buf.toString('utf8')
      const open = !text.endsWith('\n')
      const body = open ? text : text.slice(0, -1)
      const at = body.lastIndexOf('\n')
      if (at >= 0 || from === 0) return { line: body.slice(at + 1), open }
    }
  } catch {
    return null
  } finally {
    fs.closeSync(fd)
  }
}

const fileTips = new Map<string, string>()

/** Appends one chained record to a file of its own (the guard's record of what belongs to no chat). */
export function appendChained(file: string, rec: Record<string, unknown>): void {
  let tip = fileTips.get(file)
  let glue = ''
  if (tip === undefined) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const end = lastLine(file)
    tip = end ? tipOf(end.line) : ''
    if (end?.open) glue = '\n'
  }
  const line = link(JSON.stringify(rec), tip)
  try {
    fs.appendFileSync(file, `${glue}${line}\n`)
    fileTips.set(file, tipOf(line))
  } catch (e) {
    fileTips.delete(file)
    throw e
  }
}

export interface ChainReport {
  /** False when a link does not add up. */
  ok: boolean
  /** Records read, and how many of them carry a link. */
  records: number
  linked: number
  /** The first record that does not fit: its file and line (counted from 1). */
  file?: string
  line?: number
  why?: string
}

/**
 * Checks the chain over one file or several in the order they were written (oldest first). Files
 * that are not there are passed over. `whole` says the first file is where the record began, so
 * its first record must be the start of the chain; without it the start is taken on trust (older
 * records may have been rotated away). Records written before there were links are counted, not
 * failed: a linked record after them still vouches for the text before it.
 */
export function verifyTrace(files: string | string[], opts: { whole?: boolean } = {}): ChainReport {
  let tip: string | null = opts.whole ? '' : null
  let records = 0
  let linked = 0
  for (const file of Array.isArray(files) ? files : [files]) {
    let text: string
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      continue
    }
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (!line) continue
      records++
      const m = LINK.exec(line)
      if (!m) {
        if (linked) {
          // After the chain began every record is linked, bar a last line cut short by a crash.
          const last = lines.slice(i + 1).every((l) => !l)
          if (!last) return { ok: false, records, linked, file, line: i + 1, why: 'This record has no link, though the records around it do: it was added or changed after it was written.' }
        }
        tip = sha32(line)
        continue
      }
      linked++
      const body = `${line.slice(0, m.index)}}`
      if (tip !== null && m[1] !== sha32(`${tip}\n${body}`)) {
        return { ok: false, records, linked, file, line: i + 1, why: 'This record does not fit the one before it: it was changed, or records before it were removed, added or reordered.' }
      }
      tip = m[1]
    }
  }
  return { ok: true, records, linked }
}

export class Tracer {
  /** One line of writes per chat, so records land in the order they happened. */
  private lines = new Map<string, Promise<void>>()
  private sizes = new Map<string, number>()
  /** The link of the last record written for each chat: the next one is chained to it. */
  private tips = new Map<string, string>()
  /** Steps under way: what they were called with, until they end. */
  private open = new Map<string, { chatId: string; agent: string; name: string; input: unknown; ts: number; wrote?: number }>()
  /** The last status written for each task, so only changes are written. */
  private taskSeen = new Map<string, string>()
  /** Writes that failed, for the checks and the log. Tracing never throws. */
  failures = 0
  /** Set in checks to make every write fail. */
  breakWrites = false

  constructor(
    private host: TraceHost,
    /** The size a trace file may reach before it is started afresh. Smaller in checks. */
    private maxBytes = TRACE_MAX_BYTES,
  ) {}

  /** The file being written, or (`old`: 1 = the newest kept, up to TRACE_KEEP_FILES; true means 1) a kept older one. */
  file(chatId: string, old: boolean | number = false): string {
    const n = old === true ? 1 : old || 0
    return path.join(this.host.dataDir, 'chats', chatId, n ? `trace.${n}.jsonl` : 'trace.jsonl')
  }

  /** A decision of the guard about an unattended run: what was allowed, asked, refused, approved or stopped. */
  guard(chatId: string, rec: Omit<Extract<TraceRecord, { t: 'guard' }>, 't'>): void {
    try {
      this.write(chatId, { ...rec, t: 'guard', why: rec.why ? clip(redact(rec.why), 400) : undefined, summary: rec.summary ? clip(redact(rec.summary), 300) : undefined })
    } catch {
      this.failures++
    }
  }

  /** A message moved to another chat, with the parts that were handed out for it. */
  moved(chatId: string, agent: string, of: string[], parts: string[]): void {
    try {
      this.write(chatId, { t: 'moved', ts: Date.now(), agent, of, parts })
    } catch {
      this.failures++
    }
  }

  /** Whether a chat's trace is still what was written: every record is linked to the one before it. */
  async verify(chatId: string): Promise<ChainReport> {
    await this.flush(chatId)
    return verifyTrace([...Array.from({ length: TRACE_KEEP_FILES }, (_, i) => this.file(chatId, TRACE_KEEP_FILES - i)), this.file(chatId)], { whole: !fs.existsSync(this.file(chatId, TRACE_KEEP_FILES)) })
  }

  private write(chatId: string, rec: TraceRecord): void {
    if (this.host.accepts?.(chatId) === false) return
    let body: string
    try {
      body = JSON.stringify(rec)
    } catch {
      this.failures++
      return
    }
    const prev = this.lines.get(chatId) || Promise.resolve()
    const next = prev
      .then(async () => {
        if (this.host.accepts?.(chatId) === false) return
        if (this.breakWrites) throw new Error('trace writes are switched off')
        const file = this.file(chatId)
        let size = this.sizes.get(chatId)
        let tip = this.tips.get(chatId)
        let glue = ''
        if (size === undefined || tip === undefined) {
          await fs.promises.mkdir(path.dirname(file), { recursive: true })
          size = await fs.promises.stat(file).then(
            (s) => s.size,
            () => 0,
          )
          // Where the chain stands: the last record on disk, in this file or the one kept before it.
          const here = lastLine(file)
          const end = here ?? lastLine(this.file(chatId, 1))
          tip = end ? tipOf(end.line) : ''
          // A line cut short by a crash stays a line of its own.
          if (here?.open) glue = '\n'
        }
        const linked = link(body, tip)
        if (size + linked.length + 1 > this.maxBytes) glue = ''
        const line = `${glue}${linked}\n`
        this.tips.set(chatId, tipOf(linked))
        if (size + line.length > this.maxBytes) {
          // The full file joins the kept ones (newest as trace.1); only the oldest beyond TRACE_KEEP_FILES goes.
          await fs.promises.rm(this.file(chatId, TRACE_KEEP_FILES), { force: true }).catch(() => undefined)
          for (let n = TRACE_KEEP_FILES - 1; n >= 1; n--) await fs.promises.rename(this.file(chatId, n), this.file(chatId, n + 1)).catch(() => undefined)
          await fs.promises.rename(file, this.file(chatId, 1)).catch(() => fs.promises.rm(file, { force: true }))
          size = 0
        }
        await fs.promises.appendFile(file, line)
        this.sizes.set(chatId, size + Buffer.byteLength(line))
      })
      .catch((e) => {
        // The record did not land: the chain is read from the disk again before the next one.
        this.tips.delete(chatId)
        this.failures++
        if (this.failures <= 3) console.error('[trace]', (e as Error).message)
      })
    this.lines.set(chatId, next)
  }

  /** Everything queued for a chat (or every chat) is on disk. For closing the app, and for checks. */
  async flush(chatId?: string): Promise<void> {
    if (chatId) await this.lines.get(chatId)
    else await Promise.all([...this.lines.values()])
  }

  forget(chatId: string): void {
    this.lines.delete(chatId)
    this.sizes.delete(chatId)
    this.tips.delete(chatId)
    for (const [id, o] of this.open) if (o.chatId === chatId) this.open.delete(id)
    for (const k of this.taskSeen.keys()) if (k.startsWith(`${chatId}\u0000`)) this.taskSeen.delete(k)
  }

  // ----- what the hub tells -----

  turnStart(t: TurnStart): void {
    try {
      const chat = this.host.chat(t.chatId)
      if (!chat) return
      const a = t.agent
      this.write(t.chatId, {
        t: 'turn-start',
        ts: Date.now(),
        agent: a.id,
        name: a.name,
        by: a.spawned?.by,
        depth: t.depth,
        kind: t.kind,
        task: t.taskId,
        cause: t.cause?.length ? t.cause : undefined,
        model: t.model || a.model || undefined,
        effort: t.effort || a.effort || undefined,
        permission: chat.permission,
        session: chat.sessions?.[a.id]?.providerSessionId,
        provider: a.provider,
      })
    } catch {
      this.failures++
    }
  }

  /** Every event the hub sends the window passes through here; most are not the trace's business. */
  hubEvent(ev: HubEvent): void {
    try {
      if (ev.type === 'item') this.item(ev.chatId, ev.accountId, ev.item)
      else if (ev.type === 'item-patch') this.patch(ev.chatId, ev.accountId, ev.id, ev.patch)
      else if (ev.type === 'task') this.task(ev.task)
      else if (ev.type === 'chat-removed') this.forget(ev.chatId)
    } catch {
      this.failures++
    }
  }

  private item(chatId: string, agent: string, it: Item): void {
    switch (it.kind) {
      case 'tool':
        if (it.status === 'running') this.open.set(it.id, { chatId, agent, name: it.name, input: it.input, ts: it.ts })
        else this.tool(chatId, agent, it.id, it.name, it.input, it.status === 'done', it.durationMs, it.output, it.ts, it.wroteMs)
        return
      case 'turn': {
        // What it said last, from the rows of this reply.
        const rows = this.host.items(chatId, agent)
        let said = ''
        // A turn that ended with an error: the line the app showed the person about it.
        let error = ''
        for (let i = rows.length - 1; i >= 0 && i >= rows.length - 60; i--) {
          const r = rows[i]
          if (r.kind === 'turn' && r.id !== it.id) break
          if (it.status === 'error' && !error && r.kind === 'notice' && r.level === 'error') error = r.text
          if (r.kind === 'assistant' && r.text.trim() && !said) said = r.text
          if (said && (error || it.status !== 'error')) break
        }
        // The session adds joined reports to inputIds only after delivery. A report merely
        // queued during this reply says nothing about what the agent has read.
        const inputs = new Set(it.inputIds)
        const reports = inputs.size ? rows.flatMap(r => r.kind === 'peer' && r.tag === 'result' && r.taskId && inputs.has(r.id) ? [r.taskId] : []) : []
        this.write(chatId, { t: 'turn-end', ts: Date.now(), agent, item: it.id, reports: reports.length ? reports : undefined, status: it.status, ms: it.durationMs, steps: it.steps, tokens: it.tokens, usage: it.usage, model: it.model, said: said ? clip(redact(said), 1600) : undefined, error: error ? clip(redact(error), 300) : undefined })
        return
      }
      case 'auto': {
        // Who judged a goal's check goes with it: only a fresh checker's "met" is somebody else's word.
        const goal = it.of === 'goal' ? this.host.chat(chatId)?.goal : undefined
        const cause = goal && goal.id === it.ref ? goal.cause?.length ? goal.cause : [goal.id] : undefined
        this.write(chatId, { t: 'auto', ts: it.ts, agent, of: it.of, ref: it.ref, cause, event: it.event, title: clip(it.title, 200), text: it.text ? clip(redact(it.text), 600) : undefined, round: it.round, max: it.max, goalSource: it.of === 'goal' ? it.goalSource : undefined })
        return
      }
      case 'image':
        this.write(chatId, { t: 'made', ts: it.ts, agent, path: it.path, media: it.media })
        return
      case 'permission':
        this.write(chatId, { t: 'ask', ts: it.ts, agent, what: 'permission', title: clip(redact(`${it.title}${it.detail ? `: ${it.detail}` : ''}`), 300) })
        return
    }
  }

  private patch(chatId: string, agent: string, id: string, patch: Record<string, unknown>): void {
    if (patch.input !== undefined) {
      const o = this.open.get(id)
      if (o) o.input = patch.input
      if (o && typeof patch.wroteMs === 'number') o.wrote = patch.wroteMs
    }
    const status = patch.status
    if (status === 'done' || status === 'error') {
      const o = this.open.get(id)
      if (o) {
        this.open.delete(id)
        this.tool(chatId, agent, id, o.name, o.input, status === 'done', typeof patch.durationMs === 'number' ? patch.durationMs : undefined, typeof patch.output === 'string' ? patch.output : undefined, o.ts, o.wrote)
      }
    } else if (status === 'allowed' || status === 'always' || status === 'denied' || status === 'expired') {
      this.write(chatId, { t: 'ask', ts: Date.now(), agent, what: 'permission', title: id, answer: String(status) })
    }
  }

  /** Which library a note is being saved to. The step's own input does not say, and another library can hold a note of the same name. */
  savedTo(chatId: string, note: string, library: string): void {
    if (this.libraries.size > 500) this.libraries.clear()
    this.libraries.set(`${chatId}\u0000${note}`, library)
  }
  private libraries = new Map<string, string>()

  private tool(chatId: string, agent: string, id: string, name: string, input: unknown, ok: boolean, ms: number | undefined, output: string | undefined, ts: number, wrote?: number): void {
    const command = commandOf(name, input)
    const paths = pathsOf(name, input)
    const what = command ? runOf(command) : null
    const rec: Extract<TraceRecord, { t: 'tool' }> = { t: 'tool', ts: ts + (ms || 0), agent, id, name, input: inputLine(name, input), ok, ms: ran(ms, wrote) }
    if (wrote && wrote >= 1000) rec.wrote = wrote
    if (command) rec.command = command
    if (ok && /vault_save$/.test(name)) {
      const key = `${chatId}\u0000${String((input as { path?: unknown } | undefined)?.path || '')}`
      rec.library = this.libraries.get(key)
      this.libraries.delete(key)
    }
    if (paths.length) {
      rec.paths = paths
      if (ok) rec.hashes = paths.map((p) => this.hash(chatId, p))
    }
    // A command held back with a warning did not run: it is no failed check.
    if (what && command && !(!ok && heldStep(output))) {
      const summary = output ? runSummary(output) : undefined
      rec.run = { what, passed: runPassed(ok, summary, command), summary }
    }
    const url = urlOf(name, input)
    if (url) rec.url = url
    if (!ok && output) rec.tail = clip(redact(output.slice(-600)).replace(/\s+/g, ' ').trim(), 400)
    this.write(chatId, rec)
  }

  /** A short hash of a file as it stands now. null when it is not there, too large or cannot be read. */
  private hash(chatId: string, p: string): string | null {
    try {
      const cwd = this.host.chat(chatId)?.cwd || ''
      const full = path.isAbsolute(p) ? p : path.resolve(cwd, p)
      const st = fs.statSync(full)
      if (!st.isFile() || st.size > HASH_MAX_BYTES) return null
      return createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 16)
    } catch {
      return null
    }
  }

  private task(t: Task): void {
    const rv = t.review
    // A review's verdict, its independence and whether the work is still the reviewed version can change after
    // the task ended (it is found stale, or checked again): each such change is a row of its own. So is a hold.
    const state = `${rv ? `|${rv.verdict || ''}|${rv.stale ? 'stale' : ''}|${rv.independent ?? ''}|${rv.version?.digest || ''}` : ''}${t.held ? `|held:${t.held.by}:${t.held.why}` : ''}`
    const reportHash = t.result ? createHash('sha256').update(t.result).digest('hex') : ''
    const key = `${t.status}|${(t.waitingOn || []).join(',')}|${t.to}|${t.ranOn || ''}|${reportHash}${state}`
    // Task ids start again at t1 in every chat: the chat is part of what identifies one.
    const seen = `${t.chatId}\u0000${t.id}`
    if (this.taskSeen.get(seen) === key) return
    this.taskSeen.set(seen, key)
    // The task it was handed out under, as the hub noted it then (Task.parentTaskId): the same on every row of
    // the task, whatever else its hander has taken on since. Evidence about one task is read along these.
    const parent = t.parentTaskId || undefined
    const over = t.status === 'done' || t.status === 'failed'
    // A finished task keeps what its owner reported: a reviewer's findings are evidence of their own.
    const result = over && t.result ? clip(redact(t.result), 1600) : undefined
    // A review's verdict, what it found and what it left open are taken from the whole report, so that a
    // rejection behind the 1,600th character is not lost with the rest.
    const review = traceReview(rv, over ? t.result : undefined, { cut: t.resultCut, whole: !t.resultChars || t.resultChars <= (t.result?.length || 0) })
    const held = t.status === 'queued' && t.held ? { by: t.held.by, why: t.held.why } : undefined
    this.write(t.chatId, { t: 'task', ts: Date.now(), id: t.id, from: t.from, to: t.to, title: clip(t.title, 200), status: t.status, waitingOn: t.waitingOn?.length ? t.waitingOn : undefined, model: t.ranOn || t.model, effort: t.effort, retried: t.retried || undefined, parent, cause: t.cause?.length ? t.cause.slice(0, 20) : undefined, result, reportHash: result ? reportHash : undefined, stopped: (t.status === 'failed' && t.stopped) || undefined, review, held })
  }

  // ----- where a review stands now -----

  /**
   * Each review of a chat as the hub holds its task now. A stale mark, a new verdict or a review taken up
   * again counts from the moment the hub knows it, whether or not a row was written for it.
   */
  private reviewsNow(chatId: string): Map<string, ReviewNow> {
    const out = new Map<string, ReviewNow>()
    const tasks = this.host.tasks(chatId)
    for (const t of tasks) {
      const r = traceReview(t.review)
      if (!r) continue
      const state: ReviewNow = { done: t.status === 'done', verdict: r.verdict, independent: r.independent, stale: r.stale }
      // The stored reports of the tasks under review are part of the version it accepted (Hub.recheck). One
      // that was replaced since makes the approval stale, whether or not the hub has looked again yet.
      if (approves(state) && (!t.review || !hasReviewVersion(t.review))) {
        out.set(t.id, { ...state, verdict: 'unverified', unavailable: true })
        continue
      }
      const replaced = approves(state) ? this.replacedReport(t, tasks) : undefined
      out.set(t.id, replaced ? { ...state, stale: true, report: replaced } : state)
    }
    return out
  }

  /**
   * The first task under a review whose report, as the hub holds it now, is not the one the review's version
   * has (ReviewVersion.reports, changedSince): by its title. Read without trusting the stored shape.
   */
  private replacedReport(review: Task, tasks: Task[]): string | undefined {
    const kept: unknown = (review.review?.version as { reports?: unknown } | undefined)?.reports
    if (!Array.isArray(kept) || !kept.length) return undefined
    const of = Array.isArray(review.review?.of) ? review.review.of : []
    const now = reportDigests(of.map((id) => tasks.find((x) => x.id === id)).filter((x): x is Task => !!x))
    for (const k of kept as { task?: unknown; sha256?: unknown }[]) {
      if (!k || typeof k.task !== 'string' || typeof k.sha256 !== 'string') continue
      if (now.find((x) => x.task === k.task)?.sha256 !== k.sha256) return clip(tasks.find((x) => x.id === k.task)?.title || k.task, 200)
    }
    return undefined
  }

  /**
   * The same, with the files of every approval that still stands read again: one that is gone, or is no
   * longer what was accepted, makes the review stale whatever its row says. The hub takes its own digests
   * whenever it relies on an approval; this is for the moments in between, when the evidence is only shown.
   * Only files inside the chat's folder or the worktree of one of its tasks are read.
   */
  private async reviewsChecked(chatId: string, recs: TraceRecord[]): Promise<Map<string, ReviewNow>> {
    const now = this.reviewsNow(chatId)
    const rows = new Map<string, Extract<TraceRecord, { t: 'task' }>>()
    for (const r of recs) if (r.t === 'task' && r.review) rows.set(r.id, r)
    if (!rows.size) return now
    let roots: string[] | undefined
    for (const [id, row] of rows) {
      const rv = row.review
      if (!rv) continue
      const state: ReviewNow = now.get(id) || { done: row.status === 'done', verdict: rv.verdict, independent: rv.independent, stale: rv.stale }
      if (!approves(state)) continue
      if (!now.has(id)) {
        now.set(id, { ...state, verdict: 'unverified', unavailable: true })
        continue
      }
      if (!rv.version?.length) continue
      roots ??= await this.reviewRoots(chatId)
      const changed = await this.changedFile(rv.version, roots)
      if (changed === null) now.set(id, { ...state, verdict: 'unverified', unavailable: true })
      else if (changed) now.set(id, { ...state, stale: true, changed })
    }
    return now
  }

  /** Where a chat's reviewed files may lie: its folder, and the worktrees of its tasks. */
  private async reviewRoots(chatId: string): Promise<string[]> {
    const named = [this.host.chat(chatId)?.cwd, ...this.host.tasks(chatId).map((t) => t.worktree?.path)].filter((p): p is string => !!p)
    const out: string[] = []
    for (const p of new Set(named)) out.push(await fs.promises.realpath(p).catch(() => path.resolve(p)))
    return out
  }

  /** Return a changed path, null for unverifiable files or undefined for a complete match. */
  private async changedFile(files: NonNullable<TraceReview['version']>, roots: string[]): Promise<string | null | undefined> {
    let unavailable = false
    for (const f of files.slice(0, 40)) {
      if (!path.isAbsolute(f.path)) return null
      try {
        const full = await fs.promises.realpath(f.path)
        if (!roots.some((root) => within(root, full))) return null
        const st = await fs.promises.stat(full)
        if (!st.isFile() || (f.bytes >= 0 && st.size !== f.bytes)) return f.path
        const sha256 = await this.digest(full, st)
        if (!sha256) unavailable = true
        else if (sha256 !== f.sha256) return f.path
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') return f.path
        unavailable = true
      }
    }
    return unavailable ? null : undefined
  }

  private digests = new Map<string, { size: number; mtimeMs: number; ctimeMs: number; sha256: string }>()

  /** The sha256 of a file's content, as the hub takes it when a review starts. null when it cannot be read. */
  private async digest(full: string, st: fs.Stats): Promise<string | null> {
    const large = st.size > REVIEW_REREAD_BYTES
    const kept = large ? this.digests.get(full) : undefined
    if (kept && kept.size === st.size && kept.mtimeMs === st.mtimeMs && kept.ctimeMs === st.ctimeMs) return kept.sha256
    try {
      const hash = createHash('sha256')
      for await (const chunk of fs.createReadStream(full)) hash.update(chunk as Buffer)
      const sha256 = hash.digest('hex')
      if (large) {
        if (this.digests.size > 200) this.digests.clear()
        this.digests.set(full, { size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, sha256 })
      }
      return sha256
    } catch {
      return null
    }
  }

  // ----- reading it back -----

  /** A chat's records, oldest first, with the kept older file in front. Damaged lines are skipped. */
  async read(chatId: string, q: { agent?: string; since?: number; until?: number; limit?: number } = {}): Promise<TraceRecord[]> {
    await this.flush(chatId)
    const out: TraceRecord[] = []
    // The kept older files first, oldest first, then the one being written.
    const files = [...Array.from({ length: TRACE_KEEP_FILES }, (_, i) => this.file(chatId, TRACE_KEEP_FILES - i)), this.file(chatId)]
    for (const f of files) {
      let text = ''
      try {
        text = await fs.promises.readFile(f, 'utf8')
      } catch {
        continue
      }
      for (const line of text.split('\n')) {
        if (!line) continue
        try {
          const r = JSON.parse(line) as TraceRecord
          if (q.since && r.ts < q.since) continue
          if (q.until && r.ts > q.until) continue
          if (q.agent && 'agent' in r && r.agent !== q.agent) continue
          out.push(r)
        } catch {
          /* a line cut short by a crash */
        }
      }
    }
    return q.limit && out.length > q.limit ? out.slice(-q.limit) : out
  }

  /** Everything the team did since a moment (Work: since the person's request), marked partial when the records read do not reach back to it. */
  private since(recs: TraceRecord[], from: number, partial: boolean, reviews: Map<string, ReviewNow>): Evidence {
    const nameOf = (id: string): string => this.host.who(id)?.name || id
    const e = evidenceOf(recs, from, Date.now(), nameOf, undefined, { reviews })
    return partial ? { ...e, partial: true } : e
  }

  /**
   * What the team did since `from`, read now, for a message being sent (Work's record goes with it): newest
   * first, only as far back as `from`, and never more than `budget` bytes (ReadBack). Writes still on their
   * way are not in it.
   */
  evidenceSinceNow(chatId: string, from: number, budget = WORK_READ_BYTES): Evidence {
    const back = new ReadBack(from, budget)
    for (let n = 0; n <= TRACE_KEEP_FILES && !back.done; n++) {
      let fd: number | undefined
      try {
        fd = fs.openSync(n ? this.file(chatId, n) : this.file(chatId), 'r')
        const size = fs.fstatSync(fd).size
        const buf = Buffer.alloc(back.take(size))
        const got = buf.length ? fs.readSync(fd, buf, 0, buf.length, size - buf.length) : 0
        back.add(buf.subarray(0, got), size)
      } catch {
        /* not there (never written, or rotated away meanwhile) */
      } finally {
        if (fd !== undefined) fs.closeSync(fd)
      }
    }
    return this.sinceOf(chatId, back)
  }

  /** The same for the window, without holding up the main process: read with promises, after the writes queued so far. */
  private async evidenceSince(chatId: string, from: number, budget = WORK_READ_BYTES): Promise<Evidence> {
    const back = await this.back(chatId, from, budget)
    return this.sinceOf(chatId, back, await this.reviewsChecked(chatId, back.records()))
  }

  /** A chat's records since a moment, newest file first and never more than `budget` bytes; `partial` when older ones were left out. */
  async recent(chatId: string, from: number, budget = WORK_READ_BYTES): Promise<{ recs: TraceRecord[]; partial: boolean }> {
    const back = await this.back(chatId, from, budget)
    return { recs: back.records(), partial: !back.reached && (back.cut || fs.existsSync(this.file(chatId, TRACE_KEEP_FILES))) }
  }

  /** When this chat's record was last written to, 0 when it has none. */
  async writtenAt(chatId: string): Promise<number> {
    await this.flush(chatId)
    return fs.promises.stat(this.file(chatId)).then((s) => s.mtimeMs, () => 0)
  }

  private async back(chatId: string, from: number, budget: number): Promise<ReadBack> {
    await this.flush(chatId)
    const back = new ReadBack(from, budget)
    for (let n = 0; n <= TRACE_KEEP_FILES && !back.done; n++) {
      let fh: fs.promises.FileHandle | undefined
      try {
        fh = await fs.promises.open(n ? this.file(chatId, n) : this.file(chatId), 'r')
        const size = (await fh.stat()).size
        const buf = Buffer.alloc(back.take(size))
        const got = buf.length ? (await fh.read(buf, 0, buf.length, size - buf.length)).bytesRead : 0
        back.add(buf.subarray(0, got), size)
      } catch {
        /* not there */
      } finally {
        await fh?.close().catch(() => undefined)
      }
    }
    return back
  }

  /**
   * Evidence from a read back: partial when it does not reach `from` and older records exist (trimmed, or past the budget).
   * `reviews`: where each review stands now; without it, as the hub holds the tasks (no file is read again).
   */
  private sinceOf(chatId: string, back: ReadBack, reviews?: Map<string, ReviewNow>): Evidence {
    const recs = back.records()
    const partial = !back.reached && (back.cut || fs.existsSync(this.file(chatId, TRACE_KEEP_FILES)))
    if (!recs.length) return { ...NO_EVIDENCE, from: back.from, partial: partial || undefined }
    return this.since(recs, back.from, partial, reviews || this.reviewsNow(chatId))
  }

  /** An agent and whoever it started (and they started) in a stretch of the trace. */
  private family(recs: TraceRecord[], owner: string, from: number, to: number): Set<string> {
    const agents = new Set<string>([owner])
    for (let grew = true; grew; ) {
      grew = false
      for (const r of recs) {
        if (r.t === 'turn-start' && r.by && agents.has(r.by) && !agents.has(r.agent) && r.ts >= from && r.ts <= to) {
          agents.add(r.agent)
          grew = true
        }
      }
    }
    return agents
  }

  /** What changed, what ran, what passed and what is still uncertain, for a reply, a task or the chat's goal. */
  async evidence(chatId: string, ref: EvidenceRef): Promise<Evidence> {
    if (ref.kind === 'since') return this.evidenceSince(chatId, ref.from)
    const recs = await this.read(chatId)
    if (!recs.length) return NO_EVIDENCE
    const nameOf = (id: string): string => this.host.who(id)?.name || id
    // Where each review stands now: an approval is shown only while it still holds.
    const reviews = await this.reviewsChecked(chatId, recs)
    if (ref.kind === 'turn') {
      const span = replySpan(recs, ref.accountId, ref.itemId)
      if (!span) return NO_EVIDENCE
      // What follows a lead's reply until the lead's next turn belongs to it: the work it handed
      // out, the goal's check that judges it, and a Stop that cut that work short. A teammate's
      // reply ends where it ends, apart from a goal's check.
      const at = recs.findIndex((r) => r.t === 'turn-end' && r.agent === ref.accountId && r.item === ref.itemId)
      let next = -1
      for (let i = at + 1; i < recs.length; i++) {
        const r = recs[i]
        if (r.t === 'turn-start' && r.agent === ref.accountId) {
          next = i
          break
        }
        if (span.own && r.t === 'auto' && r.of === 'goal' && (r.event === 'met' || r.event === 'check')) {
          span.to = r.ts
          break
        }
      }
      if (!span.own) span.to = next >= 0 ? recs[next].ts - 1 : Math.max(span.to, recs[recs.length - 1].ts)
      // The lead's reply stands for the whole team's work on the messages it answers; a teammate's stands for its own
      // task: what it and its helpers did for it, and reviews of it. What only fell into the same stretch (a review of
      // someone else's task, work left from an earlier request) is neither proof nor doubt here.
      const about = replyBound(recs, ref.accountId, ref.itemId)
      const bound = span.own ? about : { request: about.request }
      return evidenceOf(recs, span.from, span.to, nameOf, span.own ? this.family(recs, ref.accountId, span.from, span.to) : undefined, { reply: ref.itemId, reviews, bound })
    }
    if (ref.kind === 'task') {
      const mine = recs.filter((r) => r.t === 'task' && r.id === ref.taskId) as Extract<TraceRecord, { t: 'task' }>[]
      if (!mine.length) return NO_EVIDENCE
      // The turn that works on it starts a moment before the task is marked as running.
      const began = recs.find((r) => r.t === 'turn-start' && r.task === ref.taskId)?.ts
      const start = Math.min(began ?? Infinity, mine.find((r) => r.status === 'running')?.ts ?? mine[0].ts)
      // Where its last run ended. A row written again afterwards (a review found stale, a new verdict) tells
      // the same ending anew: it must not stretch the task over what its owner went on to do.
      const over = (r: (typeof mine)[number]): boolean => r.status === 'done' || r.status === 'failed' || r.status === 'cancelled' || r.status === 'interrupted'
      const ranAt = mine.map((r) => r.status).lastIndexOf('running')
      const end = (mine.slice(ranAt + 1).find(over) ?? [...mine].reverse().find(over))?.ts ?? Date.now()
      // The owner, and whoever it started while the task ran; of the tasks in that stretch, this one, what was
      // handed out under it and reviews of those.
      return evidenceOf(recs, start, end, nameOf, this.family(recs, mine[mine.length - 1].to, start, end), { reviews, bound: { task: ref.taskId } })
    }
    // The goal: from the last time one was set.
    let from = 0
    for (const r of recs) if (r.t === 'auto' && r.of === 'goal' && r.event === 'set') from = r.ts
    if (!from) return NO_EVIDENCE
    const over = recs.find((r) => r.t === 'auto' && r.of === 'goal' && r.ts > from && (r.event === 'met' || r.event === 'stopped'))
    return evidenceOf(recs, from, over ? over.ts : Date.now(), nameOf, undefined, { reviews })
  }
}
