// Earlier history for the spend page: what Claude Code and Codex themselves wrote down, read once.
//
// The usage ledger (ledger.ts) only knows turns since it was added. Both programs keep a file per
// session on this computer, and each request in it says which model answered and how many tokens of
// each kind it used. This reads those files, only reads them, and adds the requests up by folder,
// model and hour. Nothing else is taken from them: no message, no tool call, no path of a project.
//
//   Claude Code   <config folder>/projects/**/*.jsonl   an "assistant" line carries message.usage
//   Codex         <config folder>/sessions/**/*.jsonl   a "token_count" event carries the running total
//
// A session file only ever grows, so what was read is remembered per file (how far, and for Codex
// the running total there): the next read takes only what was added since. A reply that was copied
// into another session file (a session carried on in a copy) is counted once, by its id.
//
// The page counts an hour of history only where the ledger has nothing yet for that account
// (src/shared/spend.ts), so a turn is never counted twice.
import fs from 'node:fs'
import path from 'node:path'
import { priceFor } from '@shared/prices'
import type { LedgerRow } from '@shared/usage-report'

export interface HistorySource {
  provider: 'claude' | 'chatgpt'
  /** The program's config folder (the one that holds `projects` or `sessions`). */
  dir: string
}

export interface HistorySourceResult extends HistorySource {
  files: number
  bytes: number
  requests: number
  /** The first and last request found, epoch ms. */
  from?: number
  to?: number
}

/** What a read of the session files left behind: the hours found, and how far each file was read. */
export interface HistoryCache {
  version: 1
  /** When the files were last read, and how long that took. */
  at: number
  ms: number
  sources: HistorySourceResult[]
  /** Hours of requests. `accountId` is `folder:<config folder>`; who that is, is decided when the report is made. */
  rows: LedgerRow[]
  /** Per session file: bytes read (to the end of a whole line), and for Codex the running total and model there. */
  files: Record<string, { read: number; total?: Record<string, number>; model?: string }>
}

export interface HistoryProgress {
  /** Bytes read and bytes to read. */
  done: number
  total: number
  /** The folder being read. */
  dir: string
}

export const emptyHistory = (): HistoryCache => ({ version: 1, at: 0, ms: 0, sources: [], rows: [], files: {} })
export const folderId = (dir: string): string => `folder:${path.resolve(dir).replaceAll('\\', '/').toLowerCase()}`

const HOUR = 3_600_000
/** A line longer than this is not one that carries usage (it is a pasted file or a picture): it is skipped unread. */
const LONGEST_LINE = 48 * 1024 * 1024

function filesUnder(root: string, out: { file: string; bytes: number }[] = [], depth = 0): { file: string; bytes: number }[] {
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const full = path.join(root, e.name)
    if (e.isDirectory() && depth < 8) filesUnder(full, out, depth + 1)
    else if (e.isFile() && e.name.endsWith('.jsonl')) {
      try {
        out.push({ file: full, bytes: fs.statSync(full).size })
      } catch {
        /* gone since it was listed */
      }
    }
  }
  return out
}

/**
 * Hands `onLine` every whole line of a file from byte `start` on that contains one of `needles`,
 * without turning the rest into text. Answers the byte after the last whole line read.
 */
async function matchingLines(file: string, start: number, needles: Buffer[], onLine: (line: string) => void, onBytes: (n: number) => void, signal?: AbortSignal): Promise<number> {
  const stream = fs.createReadStream(file, { start, highWaterMark: 4 * 1024 * 1024 })
  let carry: Buffer[] = []
  let carried = 0
  let skipping = false
  let at = start
  let end = start
  const take = (line: Buffer): void => {
    if (needles.some((n) => line.includes(n))) onLine(line.toString('utf8'))
  }
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      if (signal?.aborted) return end
      onBytes(chunk.length)
      let from = 0
      for (;;) {
        const nl = chunk.indexOf(10, from)
        if (nl < 0) break
        const part = chunk.subarray(from, nl)
        if (skipping) skipping = false
        else if (carried) take(Buffer.concat([...carry, part], carried + part.length))
        else take(part)
        carry = []
        carried = 0
        from = nl + 1
        end = at + from
      }
      if (from < chunk.length && !skipping) {
        const rest = chunk.subarray(from)
        if (carried + rest.length > LONGEST_LINE) {
          carry = []
          carried = 0
          skipping = true
        } else {
          // A copy: a slice would keep the whole 4 MB chunk alive.
          carry.push(Buffer.from(rest))
          carried += rest.length
        }
      }
      at += chunk.length
    }
  } catch {
    /* a file that cannot be read to its end gives what it gave */
  } finally {
    stream.destroy()
  }
  // A last line with no line end yet is still being written: it is read next time.
  return end
}

type Kinds = { input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number; reasoning: number }

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** The hours of one folder, added to as requests are read. Starts from what an earlier read found. */
class Hours {
  private map = new Map<string, LedgerRow>()
  requests = 0
  from: number | undefined
  to: number | undefined
  constructor(
    private source: HistorySource,
    earlier: LedgerRow[],
    was?: HistorySourceResult,
  ) {
    for (const r of earlier) this.map.set(`${r.ts}|${r.model}|${r.over ? 1 : 0}|${r.fast ? 1 : 0}`, { ...r, usage: { ...r.usage } })
    this.requests = was?.requests || 0
    this.from = was?.from
    this.to = was?.to
  }
  add(ts: number, model: string, u: Kinds, fast: boolean): void {
    if (!Number.isFinite(ts) || !(u.input || u.cacheWrite || u.cacheRead || u.output)) return
    // Which price a request pays depends on its own prompt, so the two kinds are kept apart.
    const line = priceFor(model)?.over?.tokens
    const over = !!line && u.input + u.cacheWrite + u.cacheRead > line
    const hour = Math.floor(ts / HOUR) * HOUR
    const key = `${hour}|${model}|${over ? 1 : 0}|${fast ? 1 : 0}`
    let r = this.map.get(key)
    if (!r) {
      r = { ts: hour, chatId: '', chat: '', accountId: folderId(this.source.dir), account: '', model, usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }, src: 'history', provider: this.source.provider, requests: 0, ...(over ? { over: true } : {}), ...(fast ? { fast: true } : {}) }
      this.map.set(key, r)
    }
    r.requests = (r.requests || 0) + 1
    r.usage.input += u.input
    r.usage.cacheWrite += u.cacheWrite
    r.usage.cacheRead += u.cacheRead
    r.usage.output += u.output
    if (u.cacheWrite1h) r.usage.cacheWrite1h = (r.usage.cacheWrite1h || 0) + u.cacheWrite1h
    if (u.reasoning) r.usage.reasoning = (r.usage.reasoning || 0) + u.reasoning
    this.requests++
    if (this.from === undefined || ts < this.from) this.from = ts
    if (this.to === undefined || ts > this.to) this.to = ts
  }
  rows(): LedgerRow[] {
    return [...this.map.values()].sort((a, b) => a.ts - b.ts || (a.model || '').localeCompare(b.model || ''))
  }
}

/** A reply's id as a number that fits a set of millions (two 32-bit hashes; a clash would drop one request in 10^15). */
function idKey(id: string): number {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b + c, 0x85ebca6b) ^ (b >>> 13)
  }
  return (a >>> 0) * 0x200000 + ((b >>> 0) & 0x1fffff)
}

/** Claude Code: every request once (a reply is written as several lines with one id, and a copied session repeats ids). */
async function readClaude(file: string, start: number, into: Hours, seen: Set<number>, onBytes: (n: number) => void, signal?: AbortSignal): Promise<number> {
  // The reply being read: its lines come one after another, the last with the final count.
  let current: { key: number; id: string; ts: number; model: string; fast: boolean; u: Kinds } | null = null
  const commit = (): void => {
    if (current && !seen.has(current.key)) {
      seen.add(current.key)
      into.add(current.ts, current.model, current.u, current.fast)
    }
    current = null
  }
  const end = await matchingLines(
    file,
    start,
    [Buffer.from('"usage":{')],
    (line) => {
      if (!line.includes('"type":"assistant"')) return
      let o: { type?: string; timestamp?: string; message?: { id?: string; model?: string; usage?: Record<string, unknown> } }
      try {
        o = JSON.parse(line)
      } catch {
        return
      }
      const m = o.message
      if (o.type !== 'assistant' || !m?.usage || !m.id || !m.model || m.model.startsWith('<')) return
      const usage = m.usage
      const split = (usage.cache_creation || {}) as Record<string, unknown>
      const details = (usage.output_tokens_details || {}) as Record<string, unknown>
      const u: Kinds = {
        input: num(usage.input_tokens),
        cacheWrite: num(usage.cache_creation_input_tokens),
        cacheWrite1h: Math.min(num(split.ephemeral_1h_input_tokens), num(usage.cache_creation_input_tokens)),
        cacheRead: num(usage.cache_read_input_tokens),
        output: num(usage.output_tokens),
        reasoning: Math.min(num(details.thinking_tokens), num(usage.output_tokens)),
      }
      if (current && current.id === m.id) {
        // The same reply again: the larger output count is the later one.
        if (u.output >= current.u.output) current.u = u
        return
      }
      commit()
      const key = idKey(m.id)
      if (seen.has(key)) return
      current = { key, id: m.id, ts: Date.parse(o.timestamp || ''), model: m.model, fast: usage.speed === 'fast', u }
    },
    onBytes,
    signal,
  )
  commit()
  return end
}

const CODEX_KINDS = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens'] as const

/** Codex: the running total of a session, taken as the difference from one count to the next. */
async function readCodex(file: string, state: { read: number; total?: Record<string, number>; model?: string }, into: Hours, onBytes: (n: number) => void, signal?: AbortSignal): Promise<void> {
  let model = state.model || ''
  let prev: Record<string, number> | null = state.total || null
  state.read = await matchingLines(
    file,
    state.read,
    [Buffer.from('"token_count"'), Buffer.from('"turn_context"')],
    (line) => {
      let o: { type?: string; timestamp?: string; payload?: { type?: string; model?: string; info?: { total_token_usage?: Record<string, unknown>; last_token_usage?: Record<string, unknown> } | null } }
      try {
        o = JSON.parse(line)
      } catch {
        return
      }
      if (o.type === 'turn_context' && typeof o.payload?.model === 'string') {
        model = o.payload.model
        return
      }
      if (o.type !== 'event_msg' || o.payload?.type !== 'token_count') return
      const total = o.payload.info?.total_token_usage
      if (!total) return
      const now: Record<string, number> = {}
      for (const k of CODEX_KINDS) now[k] = num(total[k])
      // A total that went down is a session that started over: its last request is then the whole difference.
      const last = o.payload.info?.last_token_usage || {}
      const d: Record<string, number> = {}
      let back = false
      for (const k of CODEX_KINDS) {
        d[k] = now[k] - (prev ? prev[k] : 0)
        if (d[k] < 0) back = true
      }
      if (back) for (const k of CODEX_KINDS) d[k] = num(last[k])
      prev = now
      if (!model) return
      const cacheRead = d.cached_input_tokens
      const cacheWrite = d.cache_write_input_tokens
      // OpenAI counts cached input inside input_tokens, and reasoning inside output_tokens. One count is one
      // request, so what it added to the input is that request's prompt, which decides its price tier.
      into.add(Date.parse(o.timestamp || ''), model, { input: Math.max(0, d.input_tokens - cacheRead - cacheWrite), cacheWrite, cacheWrite1h: 0, cacheRead, output: d.output_tokens, reasoning: Math.min(d.reasoning_output_tokens, d.output_tokens) }, false)
    },
    onBytes,
    signal,
  )
  if (prev) state.total = prev
  if (model) state.model = model
}

/**
 * Reads the session files of the folders: all of a file the first time, afterwards only what was
 * added. `earlier` and `seen` are what the last read left (absent: read everything). Read-only.
 * Answers null when it was stopped: what was read so far is then not kept.
 */
export async function scanHistory(
  sources: HistorySource[],
  options: { earlier?: HistoryCache; seen?: Set<number>; onProgress?(p: HistoryProgress): void; signal?: AbortSignal } = {},
): Promise<{ cache: HistoryCache; seen: Set<number> } | null> {
  const began = Date.now()
  let earlier = options.earlier && options.earlier.version === 1 ? options.earlier : emptyHistory()
  let seen = options.seen ?? new Set<number>()
  const listed = sources.map((s) => ({ source: s, files: filesUnder(path.join(s.dir, s.provider === 'claude' ? 'projects' : 'sessions')) }))
  // A file that got shorter was replaced, not added to: nothing remembered about any file can be trusted then.
  if (listed.some((l) => l.files.some((f) => (earlier.files[f.file]?.read || 0) > f.bytes))) {
    earlier = emptyHistory()
    seen = new Set<number>()
  }
  // Replies are told apart by id only while the ids of the earlier read are at hand; without them, start over.
  if (earlier.rows.length && !options.seen) {
    earlier = emptyHistory()
    seen = new Set<number>()
  }
  const total = listed.reduce((t, l) => t + l.files.reduce((a, f) => a + Math.max(0, f.bytes - (earlier.files[f.file]?.read || 0)), 0), 0)
  let done = 0
  let told = -1
  const files: HistoryCache['files'] = {}
  const rows: LedgerRow[] = []
  const results: HistorySourceResult[] = []
  for (const l of listed) {
    const id = folderId(l.source.dir)
    const hours = new Hours(
      l.source,
      earlier.rows.filter((r) => r.accountId === id),
      earlier.sources.find((s) => folderId(s.dir) === id),
    )
    const onBytes = (n: number): void => {
      done += n
      if (told < 0 || done - told > 32 * 1024 * 1024) {
        told = done
        options.onProgress?.({ done, total, dir: l.source.dir })
      }
    }
    for (const f of l.files) {
      if (options.signal?.aborted) return null
      const state = { ...(earlier.files[f.file] || { read: 0 }) }
      if (state.read < f.bytes) {
        if (l.source.provider === 'claude') state.read = await readClaude(f.file, state.read, hours, seen, onBytes, options.signal)
        else await readCodex(f.file, state, hours, onBytes, options.signal)
      }
      files[f.file] = state
    }
    rows.push(...hours.rows())
    results.push({ ...l.source, files: l.files.length, bytes: l.files.reduce((a, f) => a + f.bytes, 0), requests: hours.requests, from: hours.from, to: hours.to })
  }
  if (options.signal?.aborted) return null
  // Folders read before that were not asked for this time keep what was found in them.
  const asked = new Set(sources.map((s) => folderId(s.dir)))
  for (const s of earlier.sources) {
    if (asked.has(folderId(s.dir))) continue
    results.push(s)
    rows.push(...earlier.rows.filter((r) => r.accountId === folderId(s.dir)))
  }
  // So does a file that is not there now: one that was packed (storage/records.ts) comes back and is not counted twice.
  for (const [file, state] of Object.entries(earlier.files)) if (!(file in files)) files[file] = state
  return { cache: { version: 1, at: Date.now(), ms: Date.now() - began, sources: results, rows, files }, seen }
}

/** The ids of replies already counted, as a file: eight bytes each. */
export function saveSeen(file: string, seen: Set<number>): void {
  const out = Buffer.allocUnsafe(seen.size * 8)
  let i = 0
  for (const k of seen) out.writeDoubleLE(k, i++ * 8)
  fs.writeFileSync(file, out)
}

export function loadSeen(file: string): Set<number> | null {
  try {
    const b = fs.readFileSync(file)
    const seen = new Set<number>()
    for (let i = 0; i + 8 <= b.length; i += 8) seen.add(b.readDoubleLE(i))
    return seen
  } catch {
    return null
  }
}

/** Config folders of the two programs in a home folder: `.claude`, `.claude-*`, `.codex`, `.codex-*` that hold sessions. */
export function findConfigFolders(home: string): HistorySource[] {
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(home, { withFileTypes: true })
  } catch {
    return []
  }
  const out: HistorySource[] = []
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const claude = /^\.claude(?:-[\w.-]+)?$/.test(e.name)
    const codex = /^\.codex(?:-[\w.-]+)?$/.test(e.name)
    if (!claude && !codex) continue
    const dir = path.join(home, e.name)
    if (fs.existsSync(path.join(dir, claude ? 'projects' : 'sessions'))) out.push({ provider: claude ? 'claude' : 'chatgpt', dir })
  }
  return out
}
