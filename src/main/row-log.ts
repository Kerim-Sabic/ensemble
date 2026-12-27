import { createHash } from 'node:crypto'
import fs from 'node:fs'

// What changed in a transcript since it was last written whole.
//
// A long transcript is tens of MB and changes a little at a time, all day. So `x.json` stays the ordinary,
// whole file every version reads, and is written less often; beside it `x.json.log` holds the rows that came
// or changed since, one save per line. A save is on disk exactly when it was before: only what is written differs.
//
//   {"v":1,"base":<SHA-256 of the whole file these lines belong to>,"from":<that of the one before it>}
//   <16 hex of the SHA-256 of base and line> {"seq":4,"add":[rows],"set":[rows],"del":[ids],"more":[rows]}
//
// Every line holds whole rows, so it can be applied twice or over an older file without harm. A line that was cut
// off by a crash fails its checksum and is passed over, and so is one from a save that was overtaken and landed in
// the log of the next whole file. Lines that belong to another whole file are never applied. When the whole file is replaced, its log becomes `x.json.bak.log`: with `x.json.bak` it is still the
// complete state, should the new file turn out damaged.

export interface Row { id: string }
interface Line { seq: number; add?: Row[]; set?: Row[]; del?: string[]; more?: Row[] }
interface Log { base: string; from?: string; lines: Line[] }

export const logOf = (file: string): string => `${file}.log`
export const oldLogOf = (file: string): string => `${file}.bak.log`

const mark = (base: string, json: string): string => createHash('sha256').update(base).update(json).digest('hex').slice(0, 16)
export const head = (base: string, from?: string): string => JSON.stringify({ v: 1, base, from })
/** A line of its own even when the one before it was cut off. */
export const pack = (base: string, json: string): string => `\n${mark(base, json)} ${json}\n`

export function readLog(p: string): Log | null {
  let text: string
  try {
    text = fs.readFileSync(p, 'utf8')
  } catch {
    return null
  }
  const [first, ...rest] = text.split('\n')
  try {
    const h = JSON.parse(first) as { v?: number; base?: string; from?: string }
    if (h.v !== 1 || typeof h.base !== 'string') return null
    const lines: Line[] = []
    let last = 0
    for (const l of rest) {
      const json = l.slice(17)
      if (!json || l.slice(0, 16) !== mark(h.base, json)) continue
      const line = JSON.parse(json) as Line
      // A save that was overtaken by a newer one, which holds its rows too.
      if (line.seq <= last) continue
      last = line.seq
      lines.push(line)
    }
    return { base: h.base, from: h.from, lines }
  } catch {
    return null
  }
}

function apply(rows: Row[], lines: Line[]): Row[] {
  let out = rows
  const at = new Map<string, number>()
  const index = (): void => {
    at.clear()
    out.forEach((r, i) => at.set(r.id, i))
  }
  index()
  let more: string[] = []
  for (const l of lines) {
    const del = new Set([...(l.del || []), ...more])
    if (del.size && out.some((r) => del.has(r.id))) {
      out = out.filter((r) => !del.has(r.id))
      index()
    }
    for (const r of [...(l.add || []), ...(l.set || []), ...(l.more || [])]) {
      const i = at.get(r.id)
      if (i === undefined) at.set(r.id, out.push(r) - 1)
      else out[i] = r
    }
    more = (l.more || []).map((r) => r.id)
  }
  return out
}

/**
 * The state a whole file stands for once the lines written after it are added; null when there are none for it.
 * `hash` is the checksum of the copy that was read, so lines can never land on a file they were not written for.
 */
export function withLog(file: string, hash: string, value: unknown): unknown {
  if (!Array.isArray(value)) return null
  let rows: Row[] | null = null
  for (const p of [oldLogOf(file), logOf(file)]) {
    const log = readLog(p)
    if (log?.lines.length && (log.base === hash || log.from === hash)) rows = apply(rows || [...(value as Row[])], log.lines)
  }
  return rows
}

/** The whole file was just replaced by one with this checksum. Its log goes with the last-good copy, or away when there is none. */
export function turnLog(file: string, hash?: string): void {
  try {
    // The new file is the same as one these lines were written for: they are over, and would be put on top of it again.
    const log = hash ? readLog(logOf(file)) : null
    if (log && (log.base === hash || log.from === hash)) fs.rmSync(logOf(file), { force: true })
    if (fs.existsSync(logOf(file)) && fs.existsSync(`${file}.bak`)) fs.renameSync(logOf(file), oldLogOf(file))
    else for (const p of [logOf(file), oldLogOf(file)]) fs.rmSync(p, { force: true })
  } catch {
    /* held by another program: its lines name another file, so no reader applies them */
  }
}

/** Where a transcript's rows are read from, at the moment of a save. */
export interface Rows {
  list(): Row[]
  /** Rows that stand in the saved file only, until the next save (a checkpoint). */
  more(): Row[]
}

/**
 * Keeps count of which rows changed since the last save, for one transcript. `before` has to be called before
 * a row changes: a whole file is made in slices, and must hold every row as it stood at one moment.
 */
export class RowLog {
  private fresh = new Set<Row>()
  private changed = new Set<Row>()
  private gone = new Set<string>()
  /** On its way to disk. A save that overtakes it writes these again. */
  private flight: { fresh: Set<Row>; changed: Set<Row>; gone: Set<string>; extra: string[] } | null = null
  private extra: string[] = []
  private seq = 0
  private count = 0
  private base: { hash: string; from?: string; size: number; mtimeMs: number; begun: boolean } | null = null
  private slices: { early: Map<Row, string> } | null = null
  /** What the log holds, and since when the whole file is as it is. */
  bytes = 0
  wholeAt = 0

  constructor(private rows: Rows) {}

  added(row: Row): void {
    this.fresh.add(row)
  }
  before(row: Row): void {
    if (this.slices && !this.slices.early.has(row)) this.slices.early.set(row, JSON.stringify(row))
    if (!this.fresh.has(row)) this.changed.add(row)
  }
  removed(row: Row): void {
    this.before(row)
    this.changed.delete(row)
    if (!this.fresh.delete(row)) this.gone.add(row.id)
  }
  /** Something the counting cannot follow: the next save is a whole one. */
  lose(): void {
    this.base = null
  }
  /** The size of the whole file the log belongs to, or null when the next save has to be a whole one. */
  get size(): number | null {
    return this.base?.size ?? null
  }
  /** Whether the whole file is still the very one the log belongs to (nothing else wrote there meanwhile). */
  holds(file: string): boolean {
    try {
      const st = fs.statSync(file)
      return !!this.base && st.size === this.base.size && st.mtimeMs === this.base.mtimeMs
    } catch {
      return false
    }
  }

  /** The next line, or '' when nothing changed. Null: it does not add up, write the whole file. */
  take(): string | null {
    if (!this.base) return null
    if (this.flight) {
      const { fresh, changed, gone, extra } = this.flight
      // Checkpoints it was to take out are still there if it never lands.
      this.extra = [...new Set([...extra, ...this.extra])]
      this.fresh = new Set([...fresh, ...this.fresh])
      for (const r of changed) if (!this.gone.has(r.id)) this.changed.add(r)
      for (const id of gone) this.gone.add(id)
      // A row that was new in that save and was removed since.
      for (const r of fresh) if (this.gone.has(r.id)) this.fresh.delete(r)
      this.count -= fresh.size - gone.size
    }
    const more = this.rows.more()
    const wrote = this.flight
    this.flight = { fresh: this.fresh, changed: this.changed, gone: this.gone, extra: this.extra }
    const { fresh, changed, gone } = this.flight
    this.fresh = new Set()
    this.changed = new Set()
    this.gone = new Set()
    if (!wrote && !fresh.size && !changed.size && !gone.size && !more.length && !this.extra.length) {
      this.flight = null
      return ''
    }
    this.count += fresh.size - gone.size
    if (this.count !== this.rows.list().length) {
      this.lose()
      return null
    }
    const line: Line = { seq: ++this.seq }
    if (fresh.size) line.add = [...fresh]
    if (changed.size) line.set = [...changed].filter((r) => !fresh.has(r))
    if (gone.size || this.extra.length) line.del = [...gone, ...this.extra]
    if (more.length) line.more = more
    this.extra = more.map((r) => r.id)
    return pack(this.base.hash, JSON.stringify(line))
  }
  /** Makes sure there is a log for this whole file. Done at once, so a save that overtakes another only ever adds to it. */
  open(file: string): void {
    if (!this.base || this.base.begun) return
    fs.writeFileSync(logOf(file), head(this.base.hash, this.base.from) + '\n')
    this.base.begun = true
  }
  /** The line is on disk. */
  landed(bytes: number): void {
    this.flight = null
    this.bytes += bytes
  }

  /** Begins a whole file: its rows as they stand now, however long the writing takes. */
  begin(): { rows: Row[]; text: (row: Row) => string } {
    const early = new Map<Row, string>()
    this.slices = { early }
    const more = this.rows.more()
    const list = [...this.rows.list()]
    // From here on every change is one the whole file does not have.
    this.fresh.clear()
    this.changed.clear()
    this.gone.clear()
    this.flight = null
    this.base = null
    this.next = { count: list.length, extra: more.map((r) => r.id) }
    return { rows: [...list, ...more], text: (row) => early.get(row) ?? JSON.stringify(row) }
  }
  private next = { count: 0, extra: [] as string[] }
  /** The whole file is in place. */
  whole(hash: string, from: string | undefined, size: number, mtimeMs: number): void {
    this.slices = null
    this.base = { hash, from, size, mtimeMs, begun: false }
    this.count = this.next.count
    this.extra = this.next.extra
    this.bytes = 0
    this.seq = 0
    this.wholeAt = Date.now()
  }
  /** It was given up: what changed is only in memory again. */
  dropped(): void {
    this.slices = null
  }
}
