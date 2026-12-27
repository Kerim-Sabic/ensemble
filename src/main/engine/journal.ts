import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { briefly, gently, isHeld } from './held'

// The record of one job on disk, so that the app can be killed at any moment and know afterwards what it had decided.
//
//   steps.log   the truth. First line: the whole record. Then a line per change, written BEFORE the change takes effect:
//                 <16 hex of the SHA-256 of the rest> {"n":12,"at":…,"set":{fields},"del":[fields]}
//               Fields are written whole, so a line can be applied twice. A line cut off by a crash fails its checksum:
//               that change never took effect. The log is folded into its first line when it grows long.
//   job.json    the record as it stands, for every reader: whole, a temp file then a rename, at most once a second.
//               Damaged or behind, it is made again from the log; and it stands in when the log's first line is damaged.
//   steps.more  lines written while something held steps.log. They count like the others, by their number, and go with
//               the next fold.
//   stop        64 bytes made with the job. Stop writes over them in place, which needs no room on a full disk and no
//               line that could be cut off. Once it is there, nothing else in the folder can say otherwise.
//
// Written means: handed to the system, which keeps it when the app dies (0.1 ms). Against a power cut it has to be synced
// to the disk as well, which can take half a second when the drive is busy, so that is done beside the app and never on
// its main thread. What cannot be taken back (a reply, a command, a join) waits for sure() first.
//
// A file somebody else holds is no fault and never throws out of here: the line goes to the second file, and when that is
// held too it stays in memory, in its order, and is written at the next chance. The change counts meanwhile, but
// sure() waits. Held for longer than patience.long, or on a full or missing drive, a change is refused, and `stuck` is
// true until the disk takes something again.

/** The file calls, replaceable in the checks: a full disk, a stop at any step. `step` does nothing in the app. */
export const journalIo = {
  step: (_what: string): void => {},
  write: (fd: number, text: string): void => fs.writeFileSync(fd, text),
  sync: (fd: number): void => fs.fsyncSync(fd),
  /** The same beside the main thread. */
  syncLater: async (file: string): Promise<void> => {
    const h = await fs.promises.open(file, 'r+')
    try {
      await h.sync()
    } finally {
      await h.close()
    }
  },
  rename: (from: string, to: string): void => fs.renameSync(from, to),
  read: (file: string): string => fs.readFileSync(file, 'utf8'),
}

/** How long lines may wait in memory before the job says that it cannot be written down. */
export const patience = { long: 30_000 }

const FOLD_BYTES = 256 * 1024
const LOG = 'steps.log'
const MORE = 'steps.more'
/** What a crash or a held file can leave beside the log. */
const BESIDE = [`${LOG}.tmp`, `${LOG}.new`, MORE]
/** Enough to know that the drive takes a change again. */
const PROBE = 4096
const SAVE_MS = 1000
const STOP_SIZE = 64

const mark = (json: string): string => createHash('sha256').update(json).digest('hex').slice(0, 16)
const line = (value: object): string => {
  const json = JSON.stringify(value)
  // A line of its own even when the one before it was cut off.
  return `\n${mark(json)} ${json}\n`
}
interface Line<T> { n: number; at: number; whole?: T; set?: Partial<T>; del?: (keyof T)[] }

function put(file: string, text: string, sure: boolean): void {
  const tmp = `${file}.tmp`
  journalIo.step(`before ${path.basename(tmp)}`)
  const fd = briefly(() => fs.openSync(tmp, 'w'))
  try {
    journalIo.write(fd, text)
    if (sure) journalIo.sync(fd)
  } finally {
    fs.closeSync(fd)
  }
  journalIo.step(`before the rename to ${path.basename(file)}`)
  try {
    briefly(() => journalIo.rename(tmp, file))
  } catch (e) {
    if (isHeld(e)) drop(tmp)
    throw e
  }
  journalIo.step(`after the rename to ${path.basename(file)}`)
}

/** Takes away what is of no use any more. Held, it stays, and does no harm. */
function drop(file: string): void {
  try {
    fs.rmSync(file, { force: true })
  } catch {
    /* the next fold takes it */
  }
}

/** null: it is not there. Held, it is waited for: this is only read while the app starts, and "not there" would lose a job. */
const read = (file: string): string | null => {
  try {
    return briefly(() => journalIo.read(file), 50, 20)
  } catch (e) {
    if (isHeld(e)) throw e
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
  /** Files written and not synced yet. */
  private loose = new Set<string>()
  private syncing: Promise<void> | null = null
  /** Lines written while the log is being folded beside the app: they go into the new one too. */
  private meanwhile: string[] | null = null
  private saving = false
  private stopping = false
  private closed = false
  /** Lines the disk has not taken yet, in their order. */
  private owed: string[] = []
  /** Since when nothing could be written. */
  private since = 0
  private trying: NodeJS.Timeout | null = null
  private told = false
  /** `stuck` changed. */
  heard: () => void = () => {}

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
      // Neither is there yet, so there is nothing a half one could damage.
      fs.writeFileSync(path.join(dir, 'stop'), '-'.padEnd(STOP_SIZE))
      try {
        // With this rename the job exists.
        j.fold(false)
      } catch (e) {
        if (!isHeld(e)) throw e
        // The new file itself is being looked at by a scanner. Written once more under its own name.
        const text = line({ n: 0, at: Date.now(), whole: value } satisfies Line<T>)
        fs.writeFileSync(path.join(dir, LOG), text)
        j.bytes = Buffer.byteLength(text)
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code) fs.rmSync(dir, { recursive: true, force: true })
      throw e
    }
    j.later('stop')
    j.later('steps.log')
    j.soon()
    return j
  }

  static open<T extends object>(dir: string): Found<T> {
    let log: string | null
    let whole: string | null
    let stop: string | null
    let beside: string[]
    try {
      ;[log, whole, stop] = [LOG, 'job.json', 'stop'].map((f) => read(path.join(dir, f)))
      // Without the log itself the job was never made, whatever a start of it left.
      if (log === null && whole === null) return { what: 'none' }
      beside = BESIDE.flatMap((f) => read(path.join(dir, f)) ?? [])
    } catch {
      return { what: 'lost' }
    }
    let base: { n: number; value: T } | null = null
    const steps = new Map<number, Line<T>>()
    for (const text of [log || '', ...beside].join('\n').split('\n')) {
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
    const stoppedAt = stop && /^\s*s/.test(stop) ? Number(/\d+/.exec(stop)?.[0]) || Date.now() : undefined
    // One whole line again, with nothing damaged beside it. On a full disk it stays as it was, which reads the same.
    if (steps.size || !saved || gap || beside.length) {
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
    return this.commit(patch, false)
  }

  /** `must`: it counts even when the disk does not take it (Stop), and is the first thing written once it does. */
  private commit(patch: Partial<T>, must: boolean): T {
    const del = (Object.keys(patch) as (keyof T)[]).filter((k) => patch[k] === undefined)
    const text = line({ n: this.n_ + 1, at: Date.now(), set: patch, ...(del.length ? { del } : {}) } satisfies Line<T>)
    journalIo.step('before the line')
    try {
      this.append([...this.owed, text].join(''))
      this.owed = []
      this.well()
    } catch (e) {
      if (typeof (e as NodeJS.ErrnoException).code !== 'string') throw e
      this.ill()
      // Held for a moment: it counts, and is written at the next chance. Anything else: it is not done.
      if (!must && (!isHeld(e) || this.stuck)) throw e
      this.owed.push(text)
    }
    journalIo.step('after the line')
    this.n_++
    this.now_ = applied(this.now_, patch, del)
    this.soon()
    return this.now_
  }

  /** At the end of the log, or of the second file while something holds the first. All of it or nothing. */
  private append(text: string, probe = false): void {
    let held: unknown
    for (const name of [LOG, MORE]) {
      const file = path.join(this.dir, name)
      let fd: number
      try {
        fd = briefly(() => fs.openSync(file, 'a'))
      } catch (e) {
        if (!isHeld(e)) throw e
        held ??= e
        continue
      }
      try {
        const size = fs.fstatSync(fd).size
        try {
          journalIo.write(fd, text)
        } catch (e) {
          // Half a line would do no harm, a whole one would: it says something that was then not done.
          this.back(file, size)
          if (!isHeld(e)) throw e
          held ??= e
          continue
        }
        if (probe) this.back(file, size)
        else if (name === LOG) this.bytes = size + Buffer.byteLength(text)
      } finally {
        fs.closeSync(fd)
      }
      if (!probe) {
        this.meanwhile?.push(text)
        this.later(name)
      }
      return
    }
    throw held
  }
  private back(file: string, size: number): void {
    try {
      fs.truncateSync(file, size)
    } catch {
      /* the next line has the same number and replaces it */
    }
  }

  /** The disk has taken nothing for so long that nothing new may be built on it. */
  get stuck(): boolean {
    return this.since > 0 && Date.now() - this.since >= patience.long
  }
  /** All that was decided is written, if not yet synced. */
  get written(): boolean {
    return !this.owed.length
  }

  private ill(): void {
    this.since ||= Date.now()
    this.again(20)
  }
  private well(): void {
    this.since = 0
    if (this.trying) clearTimeout(this.trying)
    this.trying = null
    if (this.told) this.heard()
    this.told = false
  }
  private again(ms: number): void {
    if (this.trying || this.closed) return
    this.trying = setTimeout(() => {
      this.trying = null
      if (this.closed) return
      try {
        this.append(this.owed.join('') || ' '.repeat(PROBE), !this.owed.length)
        this.owed = []
        this.well()
      } catch {
        if (this.stuck && !this.told) {
          this.told = true
          this.heard()
        }
        this.again(Math.min(ms * 2, 1000))
      }
    }, ms)
    this.trying.unref()
  }

  /**
   * Everything decided so far is on the disk itself, whatever happens to the power. False: it cannot be written, so
   * what cannot be taken back must not begin. Never rejects.
   */
  async sure(): Promise<boolean> {
    while (!this.closed && (this.owed.length || this.syncing)) {
      if (!this.owed.length) await this.syncing
      else if (this.stuck) return false
      else await new Promise((r) => setTimeout(r, 15))
    }
    return !this.owed.length
  }

  private later(name: string): void {
    this.loose.add(name)
    this.syncing ??= (async () => {
      // One after the other, and whatever came meanwhile in one go.
      while (this.loose.size && !this.closed) {
        const names = [...this.loose]
        this.loose.clear()
        for (const n of names) {
          try {
            await journalIo.syncLater(path.join(this.dir, n))
          } catch (e) {
            if (!this.closed && (e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[job sync]', (e as Error).message)
          }
        }
      }
    })().finally(() => (this.syncing = null))
  }

  /** Stop, before anything else is done about it. Says whether it is written. */
  stop(at: number, patch: Partial<T>): boolean {
    let marked = false
    try {
      journalIo.step('before the stop')
      const file = path.join(this.dir, 'stop')
      const fd = briefly(() => fs.openSync(file, fs.existsSync(file) ? 'r+' : 'w'), 5)
      try {
        journalIo.write(fd, `stopped ${at}`.padEnd(STOP_SIZE))
        marked = true
      } finally {
        fs.closeSync(fd)
      }
      this.later('stop')
      journalIo.step('after the stop')
    } catch (e) {
      if (!(e as NodeJS.ErrnoException).code) throw e
    }
    // Asked for again while its line still waits: that one is enough.
    if (!this.stopping) this.commit(patch, true)
    this.stopping = true
    return marked || !this.owed.length
  }

  /** job.json, soon: not more than once a second. */
  private soon(): void {
    this.stale = true
    this.timer ??= setTimeout(() => {
      this.timer = null
      // The log has it all. What fails here is tried again with the next change, or when the app closes.
      void this.saveBeside().catch(() => undefined)
    }, SAVE_MS)
    this.timer.unref()
  }

  /** job.json, and a long log made short, beside the app: only the rename is done on its main thread. */
  private async saveBeside(): Promise<void> {
    if (this.saving || this.closed) return
    this.saving = true
    const at = (name: string): string => path.join(this.dir, name)
    const on = (): boolean => !this.closed
    try {
      if (this.bytes > FOLD_BYTES) await this.foldBeside().catch(() => undefined)
      if (this.closed) return
      const n = this.n_
      const text = line({ n, job: this.now_ }).trimStart()
      try {
        await gently(() => fs.promises.writeFile(at('job.json.new'), text), 10_000, on)
        await gently(() => { if (!this.closed) journalIo.rename(at('job.json.new'), at('job.json')) }, 10_000, on)
        if (n === this.n_) this.stale = false
      } finally {
        if (this.closed) drop(at('job.json.new'))
      }
    } finally {
      this.saving = false
      // Changed meanwhile, or still held: once more.
      if (this.stale && !this.closed) this.soon()
    }
  }

  private async foldBeside(): Promise<void> {
    const [log, next] = [LOG, `${LOG}.new`].map((f) => path.join(this.dir, f))
    const text = line({ n: this.n_, at: Date.now(), whole: this.now_ } satisfies Line<T>)
    let size = Buffer.byteLength(text)
    this.meanwhile = []
    try {
      await fs.promises.writeFile(next, text)
      await journalIo.syncLater(next)
      await gently(() => {
        if (this.closed) return
        // Every line that came until this very moment, then the rename, with nothing between them.
        const more = this.meanwhile!.join('')
        if (more) fs.appendFileSync(next, more)
        size += Buffer.byteLength(more)
        this.meanwhile = []
        journalIo.rename(next, log)
        this.bytes = size
        for (const f of BESIDE) drop(path.join(this.dir, f))
        this.later(LOG)
      }, 10_000, () => !this.closed)
    } finally {
      this.meanwhile = null
      drop(next)
    }
  }

  /** job.json, now. */
  save(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    try {
      if (this.bytes > FOLD_BYTES) this.fold()
      if (!this.stale && fs.existsSync(path.join(this.dir, 'job.json'))) return
      put(path.join(this.dir, 'job.json'), line({ n: this.n_, job: this.now_ }).trimStart(), false)
      this.stale = false
    } catch (e) {
      if (!isHeld(e)) throw e
      // The log has it all, so nothing is lost by coming back to it.
      if (!this.closed) this.soon()
    }
  }

  /** The log is its first line again. The old one stays until the new one is whole and on the disk. */
  private fold(sure = true): void {
    const text = line({ n: this.n_, at: Date.now(), whole: this.now_ } satisfies Line<T>)
    put(path.join(this.dir, LOG), text, sure)
    this.bytes = Buffer.byteLength(text)
    // All of it is in the first line now.
    this.owed = []
    if (this.since) this.well()
    for (const f of BESIDE) drop(path.join(this.dir, f))
  }

  /** The last word: nothing is written after this. */
  close(): void {
    this.flush()
    this.closed = true
    if (this.trying) clearTimeout(this.trying)
    this.trying = null
  }

  /** All of it on the disk now: the app is about to be replaced. More can still be written after this. */
  flush(): void {
    if (this.owed.length) {
      try {
        // The last chance, so this once it may take a moment.
        briefly(() => this.append(this.owed.join('')), 15, 20)
        this.owed = []
      } catch {
        /* job.json below may still take it */
      }
    }
    try {
      if (this.stale && !this.meanwhile) this.save()
    } catch {
      /* the log has it all */
    }
    for (const name of [...this.loose, ...(this.syncing ? [LOG, 'stop'] : [])]) {
      try {
        const fd = fs.openSync(path.join(this.dir, name), 'r+')
        try {
          journalIo.sync(fd)
        } finally {
          fs.closeSync(fd)
        }
      } catch {
        /* it is written all the same */
      }
    }
    this.loose.clear()
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}

function applied<T extends object>(value: T, set: Partial<T> = {}, del: (keyof T)[] = []): T {
  const next = { ...value, ...set }
  for (const k of del) delete next[k]
  return next
}
