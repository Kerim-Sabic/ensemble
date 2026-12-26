import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// The record of one job on disk, so that the app can be killed at any moment and know afterwards what it had decided.
//
//   steps.log   the truth. First line: the whole record. Then a line per change, on the disk BEFORE the change takes effect:
//                 <16 hex of the SHA-256 of the rest> {"n":12,"at":…,"set":{fields},"del":[fields]}
//               Fields are written whole, so a line can be applied twice. A line cut off by a crash fails its checksum:
//               that change never took effect. The log is folded into its first line when it grows long.
//   job.json    the record as it stands, for every reader: whole, a temp file then a rename, at most once a second.
//               Damaged or behind, it is made again from the log; and it stands in when the log's first line is damaged.
//   stop        64 bytes made with the job. Stop writes over them in place, which needs no room on a full disk and no
//               line that could be cut off. Once it is there, nothing else in the folder can say otherwise.

/** The file calls, replaceable in the checks: a full disk, a stop at any step. `step` does nothing in the app. */
export const journalIo = {
  step: (_what: string): void => {},
  write: (fd: number, text: string): void => fs.writeFileSync(fd, text),
  sync: (fd: number): void => fs.fsyncSync(fd),
  rename: (from: string, to: string): void => fs.renameSync(from, to),
}

const FOLD_BYTES = 256 * 1024
const SAVE_MS = 1000
const STOP_SIZE = 64

const mark = (json: string): string => createHash('sha256').update(json).digest('hex').slice(0, 16)
const line = (value: object): string => {
  const json = JSON.stringify(value)
  // A line of its own even when the one before it was cut off.
  return `\n${mark(json)} ${json}\n`
}
interface Line<T> { n: number; at: number; whole?: T; set?: Partial<T>; del?: (keyof T)[] }

const HELD = new Set(['EPERM', 'EBUSY', 'EACCES'])
/** A scanner or a backup can hold a file for a moment. */
function patiently<R>(what: () => R): R {
  for (let tries = 0; ; tries++) {
    try {
      return what()
    } catch (e) {
      if (tries >= 4 || !HELD.has((e as NodeJS.ErrnoException).code || '')) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
    }
  }
}

function put(file: string, text: string, sure: boolean): void {
  const tmp = `${file}.tmp`
  journalIo.step(`before ${path.basename(tmp)}`)
  const fd = patiently(() => fs.openSync(tmp, 'w'))
  try {
    journalIo.write(fd, text)
    if (sure) journalIo.sync(fd)
  } finally {
    fs.closeSync(fd)
  }
  journalIo.step(`before the rename to ${path.basename(file)}`)
  patiently(() => journalIo.rename(tmp, file))
  journalIo.step(`after the rename to ${path.basename(file)}`)
}

const read = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}
/** What a checksummed line says, or null when it is not whole. */
function parse<V>(text: string): V | null {
  const json = text.slice(17)
  if (!json || text.slice(0, 16) !== mark(json)) return null
  try {
    return JSON.parse(json) as V
  } catch {
    return null
  }
}

/**
 * 'whole': as it was left. 'gap': a change in the middle is lost, what came after it was applied.
 * A last line that was cut off is no loss: what it announced never happened.
 */
export type Found<T extends object> = { what: 'whole' | 'gap'; journal: Journal<T>; stoppedAt?: number } | { what: 'lost' } | { what: 'none' }

export class Journal<T extends object> {
  private timer: NodeJS.Timeout | null = null
  private stale = false

  private constructor(readonly dir: string, private now_: T, private n_: number, private bytes = 0) {}

  /** The record as it stands. Never changed in place. */
  get value(): T {
    return this.now_
  }
  /** How many changes there were. */
  get n(): number {
    return this.n_
  }

  /** Makes the folder and the first record. Throws when it cannot be written; nothing is left then. */
  static create<T extends object>(dir: string, value: T): Journal<T> {
    if (fs.existsSync(path.join(dir, 'steps.log'))) throw new Error('This job exists already.')
    const j = new Journal(dir, value, 0)
    try {
      fs.mkdirSync(dir, { recursive: true })
      put(path.join(dir, 'stop'), '-'.padEnd(STOP_SIZE), false)
      // With this rename the job exists.
      j.fold()
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code) fs.rmSync(dir, { recursive: true, force: true })
      throw e
    }
    j.soon()
    return j
  }

  static open<T extends object>(dir: string): Found<T> {
    const log = read(path.join(dir, 'steps.log'))
    const whole = read(path.join(dir, 'job.json'))
    if (log === null && whole === null) return { what: 'none' }
    let base: { n: number; value: T } | null = null
    const steps = new Map<number, Line<T>>()
    for (const text of (log || '').split('\n')) {
      const l = text ? parse<Line<T>>(text) : null
      if (!l) continue
      if (!l.whole) steps.set(l.n, l)
      else if (!base || l.n > base.n) base = { n: l.n, value: l.whole }
    }
    const saved = whole ? parse<{ n: number; job: T }>(whole.trim()) : null
    if (saved && (!base || saved.n > base.n)) base = { n: saved.n, value: saved.job }
    if (!base) return { what: 'lost' }
    let { n, value } = base
    let gap = false
    for (const l of [...steps.values()].filter((x) => x.n > n).sort((a, b) => a.n - b.n)) {
      if (l.n !== n + 1) gap = true
      value = applied(value, l.set, l.del)
      n = l.n
    }
    const j = new Journal(dir, value, n, Buffer.byteLength(log || ''))
    const stop = read(path.join(dir, 'stop'))
    const stoppedAt = stop && /^\s*s/.test(stop) ? Number(/\d+/.exec(stop)?.[0]) || Date.now() : undefined
    // One whole line again, with nothing damaged beside it. On a full disk it stays as it was, which reads the same.
    if (steps.size || !saved || gap) {
      try {
        j.fold()
        j.save()
      } catch {
        j.soon()
      }
    }
    return { what: gap ? 'gap' : 'whole', journal: j, stoppedAt }
  }

  /**
   * Writes a change down, and only then makes it. Throws when it could not be written: then nothing changed, and
   * whatever was to follow from it must not happen. `undefined` takes a field away.
   */
  change(patch: Partial<T>): T {
    const del = (Object.keys(patch) as (keyof T)[]).filter((k) => patch[k] === undefined)
    const text = line({ n: this.n_ + 1, at: Date.now(), set: patch, ...(del.length ? { del } : {}) } satisfies Line<T>)
    const file = path.join(this.dir, 'steps.log')
    journalIo.step('before the line')
    const fd = patiently(() => fs.openSync(file, 'a'))
    try {
      const size = fs.fstatSync(fd).size
      try {
        journalIo.write(fd, text)
        journalIo.sync(fd)
      } catch (e) {
        // Half a line would do no harm, a whole one would: it says something that was then not done.
        try {
          fs.truncateSync(file, size)
        } catch {
          /* the next line has the same number and replaces it */
        }
        throw e
      }
      this.bytes = size + Buffer.byteLength(text)
    } finally {
      fs.closeSync(fd)
    }
    journalIo.step('after the line')
    this.n_++
    this.now_ = applied(this.now_, patch, del)
    this.soon()
    return this.now_
  }

  /** Stop, before anything else is done about it. Says whether it is on disk. */
  stop(at: number, patch: Partial<T>): boolean {
    let marked = false
    try {
      journalIo.step('before the stop')
      const file = path.join(this.dir, 'stop')
      const fd = patiently(() => fs.openSync(file, fs.existsSync(file) ? 'r+' : 'w'))
      try {
        journalIo.write(fd, `stopped ${at}`.padEnd(STOP_SIZE))
        journalIo.sync(fd)
        marked = true
      } finally {
        fs.closeSync(fd)
      }
      journalIo.step('after the stop')
    } catch (e) {
      if (!(e as NodeJS.ErrnoException).code) throw e
    }
    try {
      this.change(patch)
      this.save()
      return true
    } catch (e) {
      if (!(e as NodeJS.ErrnoException).code) throw e
      this.now_ = applied(this.now_, patch, [])
      return marked
    }
  }

  /** job.json, soon: not more than once a second. */
  private soon(): void {
    this.stale = true
    this.timer ??= setTimeout(() => {
      this.timer = null
      try {
        this.save()
      } catch {
        // The log has it all. It is tried again with the next change, or when the app closes.
      }
    }, SAVE_MS)
    this.timer.unref()
  }

  /** job.json, now. */
  save(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.bytes > FOLD_BYTES) this.fold()
    if (!this.stale && fs.existsSync(path.join(this.dir, 'job.json'))) return
    put(path.join(this.dir, 'job.json'), line({ n: this.n_, job: this.now_ }).trimStart(), false)
    this.stale = false
  }

  /** The log is its first line again. The old one stays until the new one is whole and on the disk. */
  private fold(): void {
    const text = line({ n: this.n_, at: Date.now(), whole: this.now_ } satisfies Line<T>)
    put(path.join(this.dir, 'steps.log'), text, true)
    this.bytes = Buffer.byteLength(text)
  }

  /** Written, and nothing is written after this. */
  close(): void {
    try {
      if (this.stale) this.save()
    } catch {
      /* the log has it all */
    }
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}

function applied<T extends object>(value: T, set: Partial<T> = {}, del: (keyof T)[] = []): T {
  const next = { ...value, ...set }
  for (const k of del) delete next[k]
  return next
}
