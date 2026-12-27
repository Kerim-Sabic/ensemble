import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { LINE, readJson, readSum, Saver, writeJson } from './util'
import { head, logOf, pack, readLog } from './row-log'

// A chat's task list on disk: the whole file now and then, and in between only the rows that changed.
//
// tasks.json was written whole at every change of one task (650 KB in a long chat, some 8 MB a minute in a big team).
// Now a save is one synced line in `tasks.json.log`, in the form transcripts have had since 9.0 (row-log.ts), so every
// reader that goes through readJson finds it, and so does 9.0 itself. What a save promises is unchanged: when it
// returns true, that state is on the disk. A line counts whole or not at all; after one that failed, or anything
// this cannot follow (a row taken out, another order, a file somebody else wrote), the whole file is written as before.

interface Row { id: string }
interface Kept {
  /** The whole file the lines belong to. */
  hash: string
  from?: string
  size: number
  mtimeMs: number
  /** Each row as it stands on the disk, whole file and lines together, in order. */
  rows: Map<string, string>
  begun: boolean
  bytes: number
  /** How long the log is, heading and all. */
  logSize: number
  seq: number
}

/** Never folded before the log is this long, however short the list. */
const LOG_LEAST = 1024 * 1024
const print = (text: string): string => createHash('sha1').update(text).digest('base64')

export class TaskLog {
  private kept = new Map<string, Kept>()
  /** Bytes handed to the disk and saves of each sort, for the checks. */
  wrote = { bytes: 0, whole: 0, lines: 0 }
  /** A save failed and may be on the disk all the same: until one succeeds, nothing may be built on the state before. */
  readonly unsure = new Set<string>()

  /** On disk when this returns true. */
  save(file: string, list: readonly Row[]): boolean {
    const texts = list.map((r) => JSON.stringify(r))
    const prints = texts.map(print)
    if (this.line(file, list, texts, prints)) {
      this.unsure.delete(file)
      return true
    }
    this.kept.delete(file)
    const text = `[${texts.join(LINE)}]`
    if (!writeJson(file, list, text)) return false
    this.unsure.delete(file)
    this.wrote.bytes += Buffer.byteLength(text)
    this.wrote.whole++
    if (Saver.logs) this.begin(file, text, list, prints)
    return true
  }

  /** The chat is gone, or its file is read afresh. */
  forget(file: string): void {
    this.kept.delete(file)
    this.unsure.delete(file)
  }

  /** Whether lines are being added to this one's log. */
  open(file: string): boolean {
    return !!this.kept.get(file)?.begun
  }

  /** A protected list whose whole file is damaged while the rows saved after it are there: put together, the two would leave out what stood in between. */
  broken(file: string): boolean {
    const log = readLog(logOf(file))
    if (!log?.lines.length || readSum(file)?.cur !== log.base || !log.lines.some((l) => [...(l.add || []), ...(l.set || [])].some((r) => 'savedHandoffs' in r))) return false
    try {
      return createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== log.base
    } catch {
      return true
    }
  }

  /** The app is closing: one whole file again, for every reader and every version. */
  whole(): void {
    for (const [file, k] of this.kept) if (k.begun) readJson<unknown>(file, null)
    this.kept.clear()
  }

  private begin(file: string, text: string, list: readonly Row[], prints: string[]): void {
    const hash = createHash('sha256').update(text).digest('hex')
    const rows = new Map(list.map((r, i) => [r.id, prints[i]]))
    // Two rows of one name could not be told apart in a line.
    if (rows.size !== list.length || rows.has(undefined as unknown as string)) return
    try {
      const sum = readSum(file)
      // Still waiting beside a file another program holds: the next save has to try the swap again.
      if (sum?.cur !== hash || fs.existsSync(`${file}.pending`)) return
      const st = fs.statSync(file)
      this.kept.set(file, { hash, from: sum.prev, size: st.size, mtimeMs: st.mtimeMs, rows, begun: false, bytes: 0, logSize: 0, seq: 0 })
    } catch {
      /* the next save is a whole one */
    }
  }

  private line(file: string, list: readonly Row[], texts: string[], prints: string[]): boolean {
    const k = this.kept.get(file)
    if (!k || !Saver.logs || list.length < k.rows.size) return false
    const add: string[] = []
    const set: string[] = []
    let i = 0
    for (const [id, was] of k.rows) {
      if (list[i].id !== id) return false
      if (prints[i] !== was) set.push(texts[i])
      i++
    }
    const seen = new Set(k.rows.keys())
    for (; i < list.length; i++) {
      if (!list[i].id || seen.has(list[i].id)) return false
      seen.add(list[i].id)
      add.push(texts[i])
    }
    try {
      const st = fs.statSync(file)
      if (st.size !== k.size || st.mtimeMs !== k.mtimeMs) return false
      // Somebody else made it whole and could not swap it in, or the log is not the one this wrote.
      if (readSum(file)?.cur !== k.hash || fs.existsSync(`${file}.pending`) || (k.begun && fs.statSync(logOf(file)).size !== k.logSize)) return false
      if (!add.length && !set.length) return true
      const line = Buffer.from(pack(k.hash, `{"seq":${k.seq + 1}${add.length ? `,"add":[${add.join(',')}]` : ''}${set.length ? `,"set":[${set.join(',')}]` : ''}}`))
      if (k.bytes + line.length > Math.max(LOG_LEAST, k.size) || line.length > k.size) return false
      const fd = fs.openSync(logOf(file), k.begun ? 'a' : 'w')
      try {
        // The first line and the log's own heading reach the disk together.
        const out = k.begun ? line : Buffer.concat([Buffer.from(head(k.hash, k.from) + '\n'), line])
        try {
          if (fs.writeSync(fd, out) !== out.length) throw new Error('the disk took only a part of it')
          fs.fsyncSync(fd)
        } catch (e) {
          // Taken back, so a save that is refused is not found after a restart.
          this.unsure.add(file)
          fs.truncateSync(logOf(file), k.logSize)
          this.unsure.delete(file)
          throw e
        }
        this.wrote.bytes += out.length
        k.logSize += out.length
      } finally {
        fs.closeSync(fd)
      }
      k.begun = true
      k.bytes += line.length
      k.seq++
      this.wrote.lines++
      list.forEach((r, n) => k.rows.set(r.id, prints[n]))
      return true
    } catch {
      return false
    }
  }
}
