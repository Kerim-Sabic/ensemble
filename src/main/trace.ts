// Writes a chat's execution trace (chats/<id>/trace.jsonl) from what the hub already knows: every
// event the window is told, and each turn as it starts. Nothing here may slow a turn or fail one:
// writes are queued per chat, errors are swallowed and counted, and text is clipped and cleaned of
// anything that looks like a secret before it reaches the disk.

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Account, Chat, HubEvent, Item, Task } from '@shared/types'
import type { RunView } from '@shared/job'
import { heldStep } from '@shared/command-times'
import { Disk, atStart, parted } from './disk'
import { below, holds } from './safe/lies'
import { goesTo } from '@shared/check-id'
import { SHELL_TOOLS, commandOf, evidenceOf, mayWrite, changesBeforeCheck, runsAfterCheck, writesAfterCheck, inputLine, pathsOf, ran, redact, replySpan, runOf, runPassed, runSays, runSummary, urlOf, NO_EVIDENCE, type Evidence, type EvidenceRef, type TraceRecord } from '@shared/trace'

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
  /** The last lines of a command the app runs for an agent. */
  output?(runId: string): string
  /** The folder an agent's commands start in; null where nobody is to look at the disk (the scripted team). */
  folder?(chatId: string, agent: string): string | null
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
  /** Commands of the app that are over and written down. */
  private over = new Set<string>()
  private open = new Map<string, { chatId: string; agent: string; name: string; input: unknown; ts: number; wrote?: number }>()
  /** What commands did to the files, by the app's own look. */
  readonly disk = new Disk()
  /** Where each agent's shell stands, and since when its reply has run commands. */
  private shells = new Map<string, { dir: string; since: number }>()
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
    if (chatId) {
      await this.disk.settled(chatId)
      await this.lines.get(chatId)
    } else await Promise.all([...this.lines.values()])
  }

  forget(chatId: string): void {
    this.disk.forget(chatId)
    for (const k of this.shells.keys()) if (k.startsWith(`${chatId}:`)) this.shells.delete(k)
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
      else if (ev.type === 'run') this.commandOver(ev.chatId, ev.run)
      else if (ev.type === 'chat-removed') this.forget(ev.chatId)
    } catch {
      this.failures++
    }
  }

  /** A command the app runs for an agent is over, maybe long after the step that started it: that is when it counts. */
  private commandOver(chatId: string, run: RunView): void {
    // One of the app's own (a check before a join) belongs to nobody's work.
    if (!run.by || run.state !== 'ended' || run.code === undefined || this.over.has(run.id)) return
    this.over.add(run.id)
    const from = run.startedAt || run.endedAt || Date.now()
    this.tool(chatId, run.by, `run-${run.id}`, 'Bash', { command: run.command, description: run.what }, run.code === 0, Math.max(0, (run.endedAt || Date.now()) - from), this.host.output?.(run.id) || '', from)
  }

  private item(chatId: string, agent: string, it: Item): void {
    switch (it.kind) {
      case 'tool':
        if (it.status === 'running') {
          this.open.set(it.id, { chatId, agent, name: it.name, input: it.input, ts: it.ts })
          if (SHELL_TOOLS.has(it.name)) this.shell(chatId, agent)
        } else this.tool(chatId, agent, it.id, it.name, it.input, it.status === 'done', it.durationMs, it.output, it.ts, it.wroteMs)
        return
      case 'turn': {
        this.shellOver(chatId, agent, it.ts)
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
        this.write(chatId, { t: 'turn-end', ts: Date.now(), agent, item: it.id, status: it.status, ms: it.durationMs, steps: it.steps, tokens: it.tokens, usage: it.usage, model: it.model, said: said ? clip(redact(said), 1600) : undefined, error: error ? clip(redact(error), 300) : undefined })
        return
      }
      case 'auto':
        this.write(chatId, { t: 'auto', ts: it.ts, agent, of: it.of, ref: it.ref, event: it.event, title: clip(it.title, 200), text: it.text ? clip(redact(it.text), 600) : undefined, round: it.round, max: it.max })
        return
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
    // A repair is one row that changes as it goes: each change is a line of the record.
    if (patch.of === 'repair') this.write(chatId, { t: 'auto', ts: Date.now(), agent, of: 'repair', ref: String(patch.ref), event: String(patch.event), title: clip(String(patch.title || ''), 200), text: patch.text ? clip(redact(String(patch.text)), 600) : undefined, round: typeof patch.round === 'number' ? patch.round : undefined })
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

  /** A file has one name in the record: below the chat's folder as it was opened, also when the agent names it by where it lies. */
  private named(chatId: string, agent: string, p: string): string {
    const dir = path.isAbsolute(p) ? this.host.folder?.(chatId, agent) : null
    const rel = dir && !holds(dir, p) ? below(dir, p) : null
    return rel ? path.join(dir!, rel) : p
  }

  private tool(chatId: string, agent: string, id: string, name: string, input: unknown, ok: boolean, ms: number | undefined, output: string | undefined, ts: number, wrote?: number): void {
    const command = commandOf(name, input)
    const paths = pathsOf(name, input).map((p) => this.named(chatId, agent, p))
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
      const says = output !== undefined ? runSays(command, output) : undefined
      rec.run = { what, passed: runPassed(ok, summary, command) || (says === 'ok' && !summary), summary, ...(says ? { says } : {}) }
    }
    const url = urlOf(name, input)
    if (url) rec.url = url
    if (!ok && output) rec.tail = clip(redact(output.slice(-600)).replace(/\s+/g, ' ').trim(), 400)
    this.write(chatId, rec)
    if (command) this.ranIn(chatId, agent, id, command, String((input as { command?: unknown }).command), ts, rec.ts, !!rec.run, rec.ts - (rec.ms || 0))
  }

  // ----- what commands did to the files (disk.ts) -----

  /** An agent's first command of a reply begins: how the files stand before it. */
  private shell(chatId: string, agent: string): { dir: string; since: number } | null {
    const key = `${chatId}:${agent}`
    const had = this.shells.get(key)
    if (had) return had
    const dir = this.host.folder?.(chatId, agent)
    if (!dir) return null
    const now = { dir, since: Date.now() }
    this.shells.set(key, now)
    // Others may be at work already: then their look before counts, and this one would hide what they did since.
    if (![...this.shells.keys()].some((k) => k !== key && k.startsWith(`${chatId}:`))) void this.disk.look(chatId, dir, { since: now.since, opening: true })
    return now
  }

  /** A command is over. After a check the files are looked at: that is what it has seen. `raw` as it was given: a folder's name may look like a secret. */
  private ranIn(chatId: string, agent: string, step: string, command: string, raw: string, from: number, ts: number, check: boolean, began: number): void {
    const at = this.shell(chatId, agent)
    if (!at) return
    const to = goesTo(raw.slice(0, 4000), process.platform === 'win32')
    if (to && !/[~$%]/.test(to) && fs.existsSync(path.resolve(at.dir, to))) at.dir = path.resolve(at.dir, to)
    if (!check) return
    const after = writesAfterCheck(command)
    const script = after ? { ahead: changesBeforeCheck(command) } : runsAfterCheck(command)
    void this.disk.look(chatId, at.dir, {
      since: at.since,
      // What a check that writes nothing by its own words left behind (a report, a bundle) is its own.
      notFrom: script || mayWrite(command) ? undefined : from,
      found: (root, files, time) => {
        // A pause parts what was written ahead of the check from what came behind it. The stillness after the last file counts
        // only when the files came at the beginning: a check that ran before them would have taken its time first.
        const two = script?.ahead ? parted(files, time, atStart(files, time, began, ts) ? ts : 0) : null
        const behind = two ? two.behind : after || (script && !script.ahead) ? files : []
        const ahead = files.filter((f) => !behind.includes(f))
        if (ahead.length) this.files(chatId, agent, root, ahead, ts, { step, before: true })
        if (behind.length) this.files(chatId, agent, root, behind, ts, {})
      },
    })
  }

  /** The reply is over: what is different now was in no check. */
  private shellOver(chatId: string, agent: string, ts: number): void {
    const key = `${chatId}:${agent}`
    const at = this.shells.get(key)
    if (!at) return
    this.shells.delete(key)
    for (const dir of new Set([at.dir, ...this.disk.of(chatId)])) void this.disk.look(chatId, dir, { since: at.since, found: (root, files) => this.files(chatId, agent, root, files, ts, {}) })
  }

  private files(chatId: string, agent: string, root: string, files: string[], ts: number, more: { step?: string; before?: boolean }): void {
    this.write(chatId, { t: 'files', ts, agent, paths: files.slice(0, 60).map((f) => path.join(root, f)), ...more })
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
    const key = `${t.status}|${(t.waitingOn || []).join(',')}|${t.to}|${t.ranOn || ''}|${t.result ? t.result.length : 0}`
    // Task ids start again at t1 in every chat: the chat is part of what identifies one.
    const seen = `${t.chatId}\u0000${t.id}`
    if (this.taskSeen.get(seen) === key) return
    this.taskSeen.set(seen, key)
    // A task its owner started for part of its own work: the owner's own task is the parent.
    const parent = this.host.tasks(t.chatId).find((x) => x.to === t.from && x.id !== t.id && (x.status === 'running' || x.status === 'queued'))?.id
    // A finished task keeps what its owner reported: a reviewer's findings are evidence of their own.
    const result = (t.status === 'done' || t.status === 'failed') && t.result ? clip(redact(t.result), 1600) : undefined
    this.write(t.chatId, { t: 'task', ts: Date.now(), id: t.id, from: t.from, to: t.to, title: clip(t.title, 200), status: t.status, waitingOn: t.waitingOn?.length ? t.waitingOn : undefined, model: t.ranOn || t.model, effort: t.effort, retried: t.retried || undefined, parent, result, stopped: (t.status === 'failed' && t.stopped) || undefined })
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
  private since(chatId: string, recs: TraceRecord[], from: number, partial: boolean): Evidence {
    const nameOf = (id: string): string => this.host.who(id)?.name || id
    const e = evidenceOf(recs, from, Date.now(), nameOf, undefined, { cwd: this.host.chat(chatId)?.cwd })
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
    return this.sinceOf(chatId, await this.back(chatId, from, budget))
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

  /** Evidence from a read back: partial when it does not reach `from` and older records exist (trimmed, or past the budget). */
  private sinceOf(chatId: string, back: ReadBack): Evidence {
    const recs = back.records()
    const partial = !back.reached && (back.cut || fs.existsSync(this.file(chatId, TRACE_KEEP_FILES)))
    if (!recs.length) return { ...NO_EVIDENCE, from: back.from, partial: partial || undefined }
    return this.since(chatId, recs, back.from, partial)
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
      // The lead's reply stands for the whole team's work; a teammate's stands for its own and its helpers'.
      return evidenceOf(recs, span.from, span.to, nameOf, span.own ? this.family(recs, ref.accountId, span.from, span.to) : undefined, { reply: ref.itemId, cwd: this.host.chat(chatId)?.cwd })
    }
    if (ref.kind === 'task') {
      const mine = recs.filter((r) => r.t === 'task' && r.id === ref.taskId) as Extract<TraceRecord, { t: 'task' }>[]
      if (!mine.length) return NO_EVIDENCE
      // The turn that works on it starts a moment before the task is marked as running.
      const began = recs.find((r) => r.t === 'turn-start' && r.task === ref.taskId)?.ts
      const start = Math.min(began ?? Infinity, mine.find((r) => r.status === 'running')?.ts ?? mine[0].ts)
      const end = [...mine].reverse().find((r) => r.status === 'done' || r.status === 'failed' || r.status === 'cancelled' || r.status === 'interrupted')?.ts ?? Date.now()
      // The owner, and whoever it started while the task ran.
      return evidenceOf(recs, start, end, nameOf, this.family(recs, mine[mine.length - 1].to, start, end), { cwd: this.host.chat(chatId)?.cwd })
    }
    // The goal: from the last time one was set.
    let from = 0
    for (const r of recs) if (r.t === 'auto' && r.of === 'goal' && r.event === 'set') from = r.ts
    if (!from) return NO_EVIDENCE
    const over = recs.find((r) => r.t === 'auto' && r.of === 'goal' && r.ts > from && (r.event === 'met' || r.event === 'stopped'))
    return evidenceOf(recs, from, over ? over.ts : Date.now(), nameOf, undefined, { cwd: this.host.chat(chatId)?.cwd })
  }
}
