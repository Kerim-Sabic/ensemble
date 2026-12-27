import { createHash, randomBytes } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  budgetOf, cleanedWords, DESK_DAYS, driveName, floorOf, goesFirst, homeIn, levelOf, movedWords, nextLook, fullNoteWords, heldWords, noRoomWords, stillFullWords, thingsWords, tidyName, tightAt, tightWords, trueUntil, waitsWords,
  type Freed, type Jump, type Kept, type Level, type PlaceAsk, type Placed, type Promised, type Room, type RoomAsk,
} from '@shared/storage'
import type { Writer } from '@shared/disk-map'
import { finish, keyOf, there, warmKeys, within } from '../copy-base'
import { sizeWords } from '@shared/work-copies'
import { believe, countTime, isBelieved, isCounted, surely, type Believed, type Counted } from '../sure-time'
import { readJson, saveIo, writeJson } from '../util'
import { Needs } from '../worktree-clean'
import { carry, carryFile, recoverCarry, recoverFile, type Carried, type Carry, type FileCarry } from './carry'
import { clearFolder, clearLeft, leftIn, lostIn, makeFolder, NOTE, openArea, putRight, wellFormed, wrapperOf } from './desk'
import { systemDrives, Watch, type DriveIo, type Space } from './drives'
import { see } from './guard'
import { clearPart, closeTemp, makeTemp, partsOf, rightPart, seePart, tempArea, tempId, TEMP_NAME, type Part } from './temp'
import { HOLD_MS } from './hold'
import { existing, inStyle, projectsAmong, projectsHome } from './projects'
import { Reserve } from './reserve'

// Room on the drives, looked after: who asks for room gets it, or is told in one sentence why not, before anything is
// written. When a drive is short the app's own things that are finished with go first, by rules that do not change
// because it is short; then new big things go to a drive with more room. The design is in the plan (Storage.md); what
// others build on is the note "Storage contract".

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Nobody waits longer than this for room to be made. */
const PATIENCE_MS = MINUTE
/** A promise nobody took back. */
const PROMISE_MS = 2 * HOUR
const TOTALS_MS = 5 * MINUTE
/** What programs leave in the temp folder of a chat that is still there. Agents go back to what they put there. */
const TEMP_DAYS = 14

export type Owner =
  /** Its task or chat is at work. */
  | 'working'
  /** The chat is there and may go on. */
  | 'open'
  /** The task is over, or the chat is gone. */
  | 'ended'

export interface StorageHost {
  dataDir: string
  /** The scripted team: cleans up nothing but its own desk. */
  demo: boolean
  owner(of: { chatId?: string; taskId?: string }): Owner
  /** Folders something of the app works in, as they are this moment. */
  uses(): { dir: string; why: string }[]
  /** Every project folder and work copy the app knows of, the most recent first. */
  folders(): string[]
  busy(): boolean
  toast(level: 'info' | 'warn', text: string): void
  /** The clean-up of finished work copies, by its own rules, until there is enough. */
  copies?(enough: (freed: number) => boolean): Promise<{ removed: number; bytes: number }>
  io?: DriveIo
  /** Who writes most this moment (writers.ts). */
  writer?(): Promise<Writer | null>
  /** After each look at the drives. `short`: one of them is. */
  after?(short: boolean): Promise<void>
  /** A drive got short, or is not any more. */
  changed?(): void
  temp?: string
  /** The person's home folder; checks put one of their own here. */
  home?: string
  reserveBytes?: number
}

export interface Keeper {
  id: string
  /** In plain words, for the person: 'copies for undo'. */
  what: string
  list(): Promise<Kept[]>
  /** Deletes one now. True only when it is really gone. */
  drop(key: string): Promise<boolean>
}

export interface Keeping {
  ask(bytes: number, o: { at?: string; again: Kept['again'] }): Promise<Room>
  /** The part of the app is closed. */
  end(): void
}

interface Entry { id: string; dir: string; name: string; kind: 'temporary' | 'big' | 'temp'; chatId?: string; taskId?: string; at: number; days: number; bytes?: number; /** What lies in the temp folder of a chat's commands. */ parts?: Part[]; mark?: string; /** Why it stays although its time is over. */ why?: string; aged?: number; trusted?: number; step?: 'aside' | 'deleting' }
interface Left { dir: string; mark: string; aged?: number; trusted?: number }
/** An empty project folder somebody may still write to. */
interface Begun { dir: string; at: number; aged?: number; trusted?: number }
/** What a clean-up of its own came to. */
export interface Did { at: number; bytes: number; words: string }
interface Saved { did?: Did[]; v: 1; clock?: Counted; date?: Believed; jumps?: Jump[]; desk: Entry[]; left: Left[]; moves: Carry[]; files?: FileCarry[]; begun?: Begun[]; areas: string[] }

const list = <T>(x: unknown, ok: (v: T) => boolean): T[] => (Array.isArray(x) ? (x as T[]).filter((v) => !!v && ok(v)) : [])
/** The answer, or null once it is late: what goes on by itself is not waited for. */
const soon = async <T>(work: Promise<T>, late: () => boolean): Promise<T | null> => {
  let timer: ReturnType<typeof setInterval> | undefined
  const over = new Promise<null>((r) => (timer = setInterval(() => late() && r(null), 1000)))
  return Promise.race([work, over]).finally(() => clearInterval(timer))
}
const nothing = (): Freed => ({ bytes: 0, folders: 0, copies: 0, kept: 0, left: [] })

export class Storage {
  private saved: Saved
  private readonly io: DriveIo
  readonly reserve: Reserve
  private readonly owner: string
  private readonly watch = new Watch()
  private readonly levels = new Map<string, Level>()
  /** By drive: what stays there only because of its promised days, as last seen. */
  private readonly staying = new Map<string, Promised[]>()
  /** Which drive the root of a path is, as last seen. */
  private readonly roots = new Map<string, string>()
  private readonly listeners = new Set<(level: Level, drive: string) => void>()
  private readonly promises = new Set<{ id: string; bytes: number; at: number }>()
  private readonly keepers = new Map<string, Keeper>()
  private copiesAt = -Infinity
  private total: { bytes: number; at: number } | null = null
  private last: Promise<unknown> = Promise.resolve()
  private cleaning: Promise<Freed> | null = null
  private ready: Promise<void> | null = null
  private timer?: ReturnType<typeof setTimeout>
  private closed = false
  /** Tests stand between two steps here. */
  between?: (step: string, at: string) => void | Promise<void>
  now = (): number => Date.now()
  /** Milliseconds since the computer started. Nobody sets this one. */
  up = (): number => os.uptime() * 1000

  constructor(private readonly host: StorageHost) {
    this.io = host.io ?? systemDrives
    this.reserve = new Reserve(host.dataDir, host.reserveBytes)
    this.owner = createHash('sha256').update(finish(path.resolve(host.dataDir))).digest('hex').slice(0, 12)
    const raw = readJson<Partial<Saved>>(this.file, {} as Partial<Saved>)
    this.saved = {
      v: 1, clock: isCounted(raw.clock) ? raw.clock : undefined, date: isBelieved(raw.date) ? raw.date : undefined,
      desk: list<Entry>(raw.desk, (e) => typeof e.id === 'string' && typeof e.dir === 'string'),
      left: list<Left>(raw.left, (e) => typeof e.dir === 'string' && typeof e.mark === 'string'),
      moves: list<Carry>(raw.moves, (m) => [m.key, m.from, m.to].every((x) => typeof x === 'string')),
      areas: list<string>(raw.areas, (a) => typeof a === 'string'),
      did: list<Did>(raw.did, (d) => [d.at, d.bytes].every(Number.isFinite) && typeof d.words === 'string'),
      begun: list<Begun>(raw.begun, (b) => typeof b.dir === 'string' && Number.isFinite(b.at)),
      jumps: list<Jump>(raw.jumps, (j) => [j.from, j.to].every(Number.isFinite)),
      files: list<FileCarry>(raw.files, (m) => [m.key, m.from, m.to].every((x) => typeof x === 'string')),
    }
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'storage.json')
  }
  private save(): boolean {
    return writeJson(this.file, this.saved)
  }
  private get area(): string {
    return path.join(path.resolve(this.host.dataDir), 'work')
  }
  private areas(): string[] {
    return [this.area, tempArea(this.host.temp), ...this.saved.areas]
  }
  /** Where agents' temporary things lie: deleting there reaches nobody else's files. */
  get temporary(): string[] {
    return this.areas()
  }
  /** Cleaning, moving and putting right: one at a time. */
  private alone<T>(f: () => Promise<T>): Promise<T> {
    const mine = this.last.then(f, f)
    this.last = mine.catch(() => undefined)
    return mine
  }

  // ───────────── what the drives say ─────────────

  private async space(at: string): Promise<Space | null> {
    const s = await this.io.space(at)
    if (!s) return null
    this.roots.set(finish(path.parse(path.resolve(at)).root), s.id)
    this.watch.add(at, s, this.up())
    const level = levelOf(s.free, s.size, this.watch.rate(s.id, this.up()))
    if ((this.levels.get(s.id) ?? 'ok') !== level) {
      this.levels.set(s.id, level)
      if (level === 'ok' || level === 'soon') this.saidFull.delete(s.id)
      for (const f of this.listeners) f(level, driveName(at))
      this.host.changed?.()
    }
    return s
  }

  level(at: string): Level {
    return this.levels.get(this.roots.get(finish(path.parse(path.resolve(at)).root)) ?? '') ?? 'ok'
  }

  onLevel(f: (level: Level, drive: string) => void): () => void {
    this.listeners.add(f)
    return () => void this.listeners.delete(f)
  }

  private promised(id: string): number {
    const now = this.up()
    let n = 0
    for (const p of this.promises) {
      if (now - p.at > PROMISE_MS || now < p.at) this.promises.delete(p)
      else if (p.id === id) n += p.bytes
    }
    return n
  }

  /** Looks and promises in one go, so two jobs never get the same room. */
  private take(s: Space, bytes: number, keep: number): (() => void) | null {
    if (s.free - this.promised(s.id) - bytes < keep) return null
    const p = { id: s.id, bytes, at: this.up() }
    this.promises.add(p)
    return () => void this.promises.delete(p)
  }

  // ───────────── is there room? ─────────────

  async room(ask: RoomAsk): Promise<Room> {
    try {
      return await this.roomNow(ask)
    } catch (e) {
      // A question that could not be answered never stops the work: the write itself will say so.
      console.error('[storage]', (e as Error).message)
      return { ok: true, at: ask.at, free: 0, done: () => undefined }
    }
  }

  private async roomNow({ at, bytes, what, elsewhere }: RoomAsk): Promise<Room> {
    let s = await this.space(at)
    if (!s) return { ok: true, at, free: 0, done: () => undefined }
    const need = Number.isFinite(bytes) ? Math.max(0, bytes) : 0
    let done = this.take(s, need, floorOf(s.size))
    if (done) return { ok: true, at, free: s.free, done }
    const { id, size } = s
    const f = await this.make(id, need + floorOf(size))
    s = (await this.space(at)) ?? s
    done = this.take(s, need, floorOf(size))
    if (done) return { ok: true, at, free: s.free, said: f.bytes > 0 ? cleanedWords(at, f) : undefined, done }
    if (elsewhere) {
      const other = await this.roomier(id, need)
      if (other) return { ok: true, at: path.join(other.root, 'Ensemble', elsewhere), moved: true, free: other.free, said: movedWords(at, other.root, what, other.free), done: other.done }
    }
    return { ok: false, why: noRoomWords(at, Math.max(0, s.free - this.promised(id)), need, what), free: s.free }
  }

  /** Full, or full within the next minutes at the speed of the last hour. */
  private filling(s: Space, spare = 1): boolean {
    const left = s.free - this.promised(s.id) - floorOf(s.size) * spare
    const rate = this.watch.rate(s.id, this.up())
    return left < 0 || (rate > 0 && left / rate < 3 / 60)
  }

  /**
   * Answers at once when these places have room. When a drive is full its clean-up runs first; if that is not enough the
   * caller waits here until somebody made room, or is told in words after hours. Never fails: a question that cannot be
   * answered does not hold up work.
   */
  async untilRoom(places: readonly string[], o: { signal?: AbortSignal; say?: (words: string) => void; every?: number; most?: number } = {}): Promise<string | undefined> {
    if (this.host.demo && !this.host.io) return undefined
    const begun = this.up()
    let spare = 1
    for (;;) {
      const full = await this.firstFull(places, spare)
      if (!full || this.closed || o.signal?.aborted) return undefined
      if (this.up() - begun > (o.most ?? HOLD_MS)) return stillFullWords(full.at, full.s.free)
      o.say?.(waitsWords(full.at, full.s.free))
      // One sentence for the person, however many commands wait.
      if (!this.saidFull.has(full.s.id)) {
        this.saidFull.add(full.s.id)
        this.host.toast('warn', heldWords(full.at, full.s.free, await this.waiting(full.s.id)))
      }
      // A little more than the least, so it does not stop again at the next write.
      spare = 1.2
      await new Promise<void>((next) => {
        const go = (): void => {
          clearTimeout(timer)
          o.signal?.removeEventListener('abort', go)
          next()
        }
        const timer = setTimeout(go, o.every ?? 10_000)
        o.signal?.addEventListener('abort', go, { once: true })
      })
    }
  }
  /** The first of these places without room, once its drive's own clean-up has had its try. */
  private async firstFull(places: readonly string[], spare: number): Promise<{ at: string; s: Space } | null> {
    try {
      for (const at of places) {
        let s = await this.space(at)
        if (!s || !this.filling(s, spare)) continue
        if (this.up() - (this.triedAt.get(s.id) ?? -Infinity) > 10 * MINUTE) {
          this.triedAt.set(s.id, this.up())
          const f = await this.make(s.id, floorOf(s.size) * 1.25)
          if (f.bytes > 0) this.host.toast('info', cleanedWords(at, f))
          s = (await this.space(at)) ?? s
        }
        if (this.filling(s, spare)) return { at, s }
      }
    } catch {
      /* a drive that cannot be asked holds nothing up */
    }
    return null
  }
  /** What to tell an agent whose program cannot be made to wait; nothing while there is room. */
  async fullNote(places: readonly string[]): Promise<string | undefined> {
    if (this.host.demo && !this.host.io) return undefined
    const full = await this.firstFull(places, 1)
    return full ? fullNoteWords(full.at, full.s.free, floorOf(full.s.size) * 1.2) : undefined
  }
  private readonly triedAt = new Map<string, number>()
  private readonly saidFull = new Set<string>()

  /** The temp folder of a chat, when it has one. */
  tempOf(chatId: string): string[] {
    return this.temps().filter((e) => e.chatId === chatId).map((e) => e.dir)
  }

  /** The built-in drive with the most room, when it stays comfortable with this on it. A fast one before a slow one. */
  private async roomier(not: string, bytes: number): Promise<{ root: string; free: number; done: () => void } | null> {
    // The scripted team leaves no folder on a real drive.
    if (this.host.demo && !this.host.io) return null
    const all = await Promise.all((await this.io.drives()).map(async (d) => ({ ...d, s: await this.space(d.root) })))
    const good = all.filter((d) => d.s && d.s.id !== not).sort((a, b) => Number(b.ssd) - Number(a.ssd) || b.s!.free - a.s!.free)
    for (const d of good) {
      const done = this.take(d.s!, bytes, tightAt(d.s!.size))
      if (!done) continue
      try {
        await fsp.mkdir(path.join(d.root, 'Ensemble'), { recursive: true })
        return { root: d.root, free: d.s!.free, done }
      } catch {
        done()
      }
    }
    return null
  }

  // ───────────── making room, from the app's own ─────────────

  /** Everyone who waits for room waits for the same clean-up. */
  private make(id: string, want: number): Promise<Freed> {
    const until = performance.now() + PATIENCE_MS
    const next = async (): Promise<Freed> => {
      while (this.cleaning) await this.cleaning.catch(() => undefined)
      return this.make(id, want)
    }
    if (this.cleaning) return next()
    return (this.cleaning = this.alone(async () => {
      await this.recoverNow()
      return this.free(id, want, true, () => performance.now() > until)
    }).finally(() => (this.cleaning = null)))
  }

  /** `want`: stop when the drive has this much free, next to what is promised. */
  private async free(id: string | null, want: number, tight: boolean, late: () => boolean): Promise<Freed> {
    const out = nothing()
    this.count()
    const at = id ? this.watch.all().find((d) => d.id === id)?.at : undefined
    const before = await this.freeNow()
    let short = Infinity
    const asked = async (): Promise<boolean> => {
      if (this.closed || late()) return true
      const s = at ? await this.io.space(at) : null
      if (s) short = want - (s.free - this.promised(s.id))
      return short <= 0
    }
    let deleted = 0
    const steps: (() => Promise<number>)[] = [
      () => (this.host.demo ? Promise.resolve(0) : this.leftovers(tight, out)),
      () => (tight ? this.shed(id, ['yes'], asked, out) : Promise.resolve(0)),
      () => this.tidy(id, asked, out),
      () => this.tidyTemps(id, tight, asked, out),
      () => (tight ? this.shed(id, ['costly', 'no'], asked, out) : Promise.resolve(0)),
      async () => {
        // Every copy is looked at for it: not again within the hour when there was nothing to take away.
        if (!tight || !this.host.copies || this.host.demo || Math.abs(this.up() - this.copiesAt) < HOUR) return 0
        this.copiesAt = this.up()
        const r = await soon(this.host.copies((freed) => freed >= short || this.closed || late()), late)
        out.copies += r?.removed ?? 0
        if (r?.removed) this.copiesAt = -Infinity
        return r?.bytes ?? 0
      },
    ]
    for (const step of steps) {
      if (await asked()) break
      deleted += await step().catch((e: Error) => {
        out.left.push({ dir: '', why: e.message })
        return 0
      })
    }
    // Only what the drives show, and never more than what was deleted: others write and delete at the same time.
    const after = await this.freeNow()
    let shown = 0
    for (const [drive, free] of after) shown += Math.max(0, free - (before.get(drive) ?? free))
    out.bytes = Math.min(deleted, shown)
    if (deleted) for (const drive of after.keys()) this.watch.anew(drive)
    if (out.bytes > 0) this.wrote(out.bytes, thingsWords(out))
    this.save()
    return out
  }

  /** What was cleaned, for the person to read later. */
  wrote(bytes: number, words: string): void {
    this.saved.did = [{ at: this.now(), bytes, words: words[0].toUpperCase() + words.slice(1) }, ...(this.saved.did || [])].slice(0, 50)
    this.save()
  }

  /** Where the app keeps things besides its own folder. */
  places(): string[] {
    return this.areas().slice(1)
  }
  async drives(): Promise<string[]> {
    return (await this.io.drives()).map((d) => d.root)
  }
  async freeAt(at: string): Promise<number> {
    return (await this.io.space(at))?.free ?? 0
  }
  /** Reads the drives these places are on, so `view` has them. */
  async glance(places: readonly string[]): Promise<void> {
    const roots = new Map(places.filter((x) => x && !/^[\\/]{2}/.test(x)).map((x) => [finish(path.parse(path.resolve(x)).root), x]))
    for (const at of roots.values()) await this.space(at)
  }
  /** Built-in drives with room to spare that hold neither this computer's system nor the fullest of its work. */
  async roomyDrives(): Promise<{ root: string; free: number }[]> {
    const own = (await this.io.space(this.host.home ?? os.homedir()))?.id
    const out: { root: string; free: number }[] = []
    for (const d of await this.io.drives()) {
      const s = await this.io.space(d.root)
      if (s && s.id !== own && s.free > tightAt(s.size) * 1.5) out.push({ root: d.root, free: s.free })
    }
    return out.sort((a, b) => b.free - a.free)
  }

  /** One file to another drive: copied, compared, and only then taken away from its old place. */
  moveFile(from: string, to: string): Promise<Carried> {
    return this.alone(async () => {
      await fsp.mkdir(path.dirname(to), { recursive: true })
      let mine: FileCarry | null = null
      return carryFile(from, to, {
        journal: (j) => {
          const was = this.saved.files || []
          this.saved.files = [...was.filter((x) => x !== mine), ...(j ? [j] : [])]
          if (this.save()) {
            mine = j
            return true
          }
          this.saved.files = was
          return false
        },
        room: async (at) => {
          const s = await this.space(at)
          return s ? s.free - this.promised(s.id) - tightAt(s.size) : 0
        },
        still: () => (this.closed ? 'The app is closing.' : this.useOf(from)),
        stop: () => this.closed,
        between: this.between,
      })
    })
  }

  private async freeNow(): Promise<Map<string, number>> {
    const out = new Map<string, number>()
    for (const d of this.watch.all()) {
      const s = await this.io.space(d.at)
      if (s) out.set(s.id, s.free)
    }
    return out
  }

  /** a1: what the app itself left in the system's temp folder. A day of use without a change, whatever the drive says. */
  private async leftovers(_tight: boolean, out: Freed): Promise<number> {
    const found = await leftIn(this.host.temp ?? os.tmpdir())
    const was = new Map(this.saved.left.map((l) => [l.dir, l]))
    this.saved.left = found.map(({ dir, seen }) => (was.get(dir)?.mark === seen.mark ? was.get(dir)! : { dir, mark: seen.mark, aged: 0 }))
    let n = 0
    for (const l of [...this.saved.left]) {
      if (this.closed || !surely(l, DAY)) continue
      const why = await clearLeft(l.dir, l.mark).catch((e: Error) => e.message)
      if (why) continue
      this.saved.left = this.saved.left.filter((x) => x !== l)
      n += found.find((x) => x.dir === l.dir)?.seen.bytes ?? 0
      out.folders++
    }
    return n
  }

  /** How long nothing may have changed in it before it can go: what was said when it was made, on a tight drive too. Null: it cannot. */
  private quiet(e: Entry): number | null {
    return this.host.owner(e) === 'working' ? null : e.days * DAY
  }

  /** What only its days hold back, the largest first. A person can let it go sooner; the app does not. */
  private async waiting(id: string): Promise<Promised[]> {
    const out: Promised[] = []
    for (const e of this.saved.desk) {
      const ms = e.kind === 'temp' || e.step || e.why || !e.mark ? null : this.quiet(e)
      if (ms === null || surely(e, ms) || (await this.io.space(e.dir))?.id !== id || !(await there(e.dir))) continue
      out.push({ id: e.id, dir: e.dir, name: e.name, bytes: e.bytes || 0, days: Math.max(1, Math.ceil((ms - (e.aged || 0) + (e.trusted || 0)) / DAY)) })
    }
    out.sort((a, b) => b.bytes - a.bytes)
    this.staying.set(id, out)
    return out
  }

  /** The person lets one of them go before its time: into the bin, never for good. */
  toBin(id: string, trash: (at: string) => Promise<void>): Promise<{ ok: boolean; words: string }> {
    return this.alone(async () => {
      const no = (words: string): { ok: false; words: string } => ({ ok: false, words })
      const e = this.saved.desk.find((x) => x.id === id && x.kind !== 'temp' && !x.step)
      if (!e || !wellFormed(e.dir, this.areas()) || !(await there(e.dir))) return no('It is not there any more.')
      await warmKeys(this.host.uses().map((u) => u.dir))
      const busy = (): string | null => (this.host.owner(e) === 'working' ? 'somebody works with it' : this.useOf(e.dir))
      const why = busy() ?? (!(await this.note(e)) ? 'something in it changed just now' : e.why) ?? (await this.usedBy(e, this.needs())) ?? busy()
      this.save()
      if (why) return no(`It stays: ${why}.`)
      try {
        await trash(e.dir)
      } catch {
        return no('It was left where it is: the recycle bin could not take it. A program may have it open, or it is too large for the bin.')
      }
      if (await there(e.dir)) return no('It is still there: the recycle bin did not take it.')
      const wrapper = wrapperOf(e.dir)
      await fsp.unlink(path.join(wrapper, NOTE)).then(() => fsp.rmdir(wrapper)).catch(() => undefined)
      this.forget(e)
      this.total = null
      for (const [drive, list] of this.staying) this.staying.set(drive, list.filter((x) => x.id !== id))
      this.host.changed?.()
      return { ok: true, words: `“${e.name}” is in the recycle bin. The ${sizeWords(e.bytes || 0)} are free once you empty it.` }
    })
  }

  private useOf(dir: string): string | null {
    const at = finish(path.resolve(dir))
    const real = keyOf(dir)
    const u = this.host.uses().find((x) => x.dir && (within(finish(path.resolve(x.dir)), at) || within(keyOf(x.dir), real)))
    return u ? `it is in use by ${u.why}` : null
  }

  /** Takes note of how a folder looks. False: it changed, and its time starts again. */
  private async note(e: Entry): Promise<boolean> {
    const seen = await see(e.dir, () => this.closed)
    const same = e.mark === seen.mark
    if (!same) Object.assign(e, { aged: 0, trusted: 0 })
    Object.assign(e, { mark: seen.mark, bytes: seen.bytes, why: seen.why ?? undefined })
    return same
  }

  /** a2: the desk. */
  private async tidy(id: string | null, enough: () => Promise<boolean>, out: Freed): Promise<number> {
    let n = 0
    await warmKeys(this.host.uses().map((u) => u.dir))
    const may = (e: Entry): boolean => {
      const ms = this.quiet(e)
      return ms !== null && !!e.mark && surely(e, ms)
    }
    const ripe = this.saved.desk.filter((e) => !e.step && may(e)).sort((a, b) => (b.bytes || 0) - (a.bytes || 0))
    if (!ripe.length) return 0
    // Something else may lead into one of them: a project that borrows its installed packages.
    const needs = this.needs()
    for (const e of ripe) {
      if (await enough()) break
      if (id && (await this.io.space(e.dir))?.id !== id) continue
      const why = await this.clear(e, () => (may(e) ? null : 'somebody works with it again'), needs).catch((x: Error) => x.message)
      if (why) {
        e.why = why
        out.left.push({ dir: e.dir, why })
        continue
      }
      n += e.bytes || 0
      out.folders++
      // The promise of its size has nothing to do with it any more.
      this.total = null
    }
    return n
  }

  private needs(): Needs {
    return new Needs({ main: '', common: '', worktrees: [] }, { tasks: [], uses: this.host.uses(), folders: this.host.folders(), days: 0, now: 0 }, this.saved.desk.map((e) => e.dir))
  }
  /** Something else that leads into it: a project that borrows its installed packages. */
  private async usedBy(e: Entry, needs: Needs): Promise<string | null> {
    const at = { path: e.dir } as Parameters<Needs['of']>[0]
    const slow = new Promise<string>((r) => setTimeout(() => r('it could not be found out in time whether something else uses it'), 20_000).unref())
    return Promise.race([needs.of(at).then(async (x) => x ?? (await needs.now(at))).then((x) => (x ? `${x} uses files in it` : null)), slow])
  }

  private async clear(e: Entry, may: () => string | null, needs: Needs): Promise<string | null> {
    if (!wellFormed(e.dir, this.areas())) return 'it is not a folder of the desk'
    if (!(await there(e.dir))) {
      if (await there(path.dirname(wrapperOf(e.dir)))) this.forget(e)
      return 'it is not there'
    }
    if (!(await this.note(e))) return 'something in it changed, so its days start again'
    if (e.why) return e.why
    const by = await this.usedBy(e, needs)
    if (by) return by
    const r = await clearFolder(e.dir, this.owner, e.mark!, {
      still: () => (this.closed ? 'the app is closing' : (may() ?? this.useOf(e.dir))),
      journal: (step) => {
        const was = e.step
        e.step = step ?? undefined
        if (this.save()) return true
        e.step = was
        return false
      },
      stop: () => this.closed,
      between: this.between,
    })
    if (r?.changed) Object.assign(e, { aged: 0, trusted: 0, mark: undefined })
    if (r) return r.why
    this.forget(e)
    return null
  }

  // ───────────── the temp folders of the chats' commands ─────────────

  /** Where the commands of a chat put their temporary files; there when it returns. Nothing: they use the computer's own. */
  tempFor(chatId: string): string | undefined {
    if (this.closed || (this.host.demo && !this.host.temp)) return undefined
    const id = tempId(this.owner, chatId)
    const about = { v: 1 as const, owner: this.owner, id, name: TEMP_NAME, kind: 'temp' as const, chatId, days: TEMP_DAYS, at: this.now() }
    const dir = makeTemp(tempArea(this.host.temp), about)
    if (!dir) return undefined
    if (!this.saved.desk.some((e) => e.id === id)) {
      this.saved.desk.push({ id, dir, name: TEMP_NAME, kind: 'temp', chatId, at: about.at, days: TEMP_DAYS, parts: [] })
      // Should the app end before this is saved, the note beside the folder says it all.
      setTimeout(() => !this.closed && this.save(), 1000).unref?.()
    }
    return dir
  }

  private temps(): Entry[] {
    return this.saved.desk.filter((e) => e.kind === 'temp' && wellFormed(e.dir, this.areas()))
  }

  /** How long nothing may have changed in it. */
  private tempQuiet(e: Entry, tight: boolean): number {
    if (this.host.owner(e) === 'ended') return tight ? HOUR : DAY
    return (tight ? 3 : e.days) * DAY
  }

  private readonly tempsAt = new Map<string, number>()
  /** How what is in them looks: once an hour, names and sizes only. */
  private async lookTemps(stop: () => boolean, every = HOUR): Promise<void> {
    for (const e of this.temps()) {
      if (stop()) return
      if (this.up() - (this.tempsAt.get(e.id) ?? -Infinity) < every) continue
      this.tempsAt.set(e.id, this.up())
      const was = new Map((e.parts || []).map((p) => [p.rel, p]))
      const parts: Part[] = (e.parts || []).filter((p) => p.step)
      for (const rel of (await there(e.dir)) ? await partsOf(e.dir) : []) {
        if (stop()) return
        const p = was.get(rel) ?? { rel, aged: 0 }
        if (p.step) continue
        const seen = await seePart(path.join(e.dir, rel), stop).catch(() => null)
        if (!seen) continue
        if (p.mark !== seen.mark) Object.assign(p, { aged: 0, trusted: 0 })
        parts.push(Object.assign(p, { mark: seen.mark, bytes: seen.bytes, why: seen.why ?? undefined }))
      }
      e.parts = parts
      e.bytes = parts.reduce((n, p) => n + (p.bytes || 0), 0)
      if (!parts.length && this.host.owner(e) === 'ended' && (!(await there(path.dirname(e.dir))) || (await closeTemp(e.dir, this.owner)))) this.forget(e)
    }
    this.save()
  }

  private async tidyTemps(id: string | null, tight: boolean, enough: () => Promise<boolean>, out: Freed): Promise<number> {
    const ripe = this.temps().flatMap((e) => (e.parts || []).filter((p) => !p.step && !p.why && p.mark && surely(p, this.tempQuiet(e, tight))).map((p) => ({ e, p }))).sort((a, b) => (b.p.bytes || 0) - (a.p.bytes || 0))
    if (!ripe.length) return 0
    let n = 0
    const needs = this.needs()
    for (const { e, p } of ripe) {
      if (await enough()) break
      if (id && (await this.io.space(e.dir))?.id !== id) continue
      const at = path.join(e.dir, p.rel)
      if (!(await there(at))) {
        e.parts = e.parts!.filter((x) => x !== p)
        continue
      }
      // A link goes as an entry; who uses what it leads to does not matter.
      const by = p.mark!.startsWith('l:') ? null : (await needs.now({ path: at } as Parameters<Needs['of']>[0])) ?? (await needs.of({ path: at } as Parameters<Needs['of']>[0]))
      const r = by ? { why: `${by} uses files in it`, changed: false } : await clearPart(e.dir, p, this.owner, {
        still: () => (this.closed ? 'the app is closing' : surely(p, this.tempQuiet(e, tight)) ? this.useOf(at) : 'somebody works with it again'),
        journal: (step) => {
          const was = p.step
          p.step = step ?? undefined
          if (this.save()) return true
          p.step = was
          return false
        },
        stop: () => this.closed,
        between: this.between,
      }).catch((x: Error) => ({ why: x.message, changed: false }))
      if (r) {
        if (r.changed) Object.assign(p, { aged: 0, trusted: 0, mark: undefined })
        out.left.push({ dir: at, why: r.why })
        continue
      }
      e.parts = e.parts!.filter((x) => x !== p)
      n += p.bytes || 0
      out.folders++
      this.total = null
    }
    return n
  }

  private forget(e: Entry): void {
    this.saved.desk = this.saved.desk.filter((x) => x !== e)
    this.save()
  }

  // ───────────── what other parts of the app keep ─────────────

  keeper(k: Keeper): Keeping {
    this.keepers.set(k.id, k)
    this.total = null
    return {
      ask: (bytes, o) => this.askFor(k, bytes, o),
      end: () => {
        if (this.keepers.get(k.id) === k) this.keepers.delete(k.id)
      },
    }
  }

  private async held(): Promise<(Kept & { by: Keeper })[]> {
    const all = await Promise.all([...this.keepers.values()].map((k) => k.list().then((l) => l.filter((x) => x && Number.isFinite(x.bytes)).map((x) => ({ ...x, by: k })), () => [])))
    return all.flat()
  }

  private async kept(): Promise<number> {
    const now = performance.now()
    if (!this.total || now - this.total.at > TOTALS_MS) this.total = { at: now, bytes: (await this.held()).reduce((n, x) => n + x.bytes, 0) + this.saved.desk.reduce((n, e) => n + (e.bytes || 0), 0) }
    return this.total.bytes
  }

  private async askFor(k: Keeper, bytes: number, o: { at?: string; again: Kept['again'] }): Promise<Room> {
    const at = o.at ?? this.host.dataDir
    try {
      if (o.again !== 'no') {
        const s = await this.space(at)
        const over = async (): Promise<number> => (await this.kept()) + bytes - budgetOf(s!.free, await this.kept())
        let much = s ? await over() : 0
        if (much > 0) {
          await this.alone(() => this.shedBytes(null, ['yes', 'costly', 'no'], much))
          much = await over()
        }
        if (much > 0) return { ok: false, why: `Ensemble keeps as much as it allows itself on ${driveName(at)}, so ${k.what} are not kept for now.`, free: s!.free }
      }
    } catch (e) {
      console.error('[storage]', (e as Error).message)
    }
    const r = await this.room({ at, bytes, what: k.what })
    if (!r.ok) return r
    let open = true
    return {
      ...r,
      done: () => {
        if (open && this.total) this.total.bytes += bytes
        open = false
        r.done()
      },
    }
  }

  private shed(id: string | null, again: Kept['again'][], enough: () => Promise<boolean>, out: Freed): Promise<number> {
    return this.shedWhile(id, again, async () => !(await enough()), out)
  }
  private shedBytes(id: string | null, again: Kept['again'][], bytes: number): Promise<number> {
    let left = bytes
    return this.shedWhile(id, again, async (n) => (left -= n) > 0, nothing())
  }

  /** `more` is told what the last one freed. The part that keeps a thing deletes it, or says that it is in use. */
  private async shedWhile(id: string | null, again: Kept['again'][], more: (freed: number) => Promise<boolean>, out: Freed): Promise<number> {
    let n = 0
    let last = 0
    this.count()
    const jumps = this.saved.jumps || []
    for (const x of goesFirst((await this.held()).map((k) => ({ ...k, until: trueUntil(k, jumps) })), this.saved.date?.now ?? 0)) {
      if (!again.includes(x.again)) continue
      if (this.closed || !(await more(last))) break
      last = 0
      if (id && (await this.io.space(x.at))?.id !== id) continue
      if (!(await x.by.drop(x.key).catch(() => false))) continue
      last = x.bytes
      n += x.bytes
      out.kept++
      this.total = null
    }
    return n
  }

  // ───────────── where does this go? ─────────────

  homeOf(name: string): string | null {
    const home = finish(os.homedir())
    return homeIn(name, this.host.folders().filter((f) => finish(path.resolve(f)) !== home && !this.areas().some((a) => within(finish(path.resolve(f)), finish(a)))))
  }

  /** Where the person's projects are. */
  projectsAt(): Promise<string> {
    return projectsHome(this.projects(), this.host.home)
  }
  private projects(): string[] {
    const home = finish(this.host.home ?? os.homedir())
    return projectsAmong(this.host.folders(), (f) => {
      const at = finish(path.resolve(f))
      return at === home || within(at, finish(path.resolve(this.host.dataDir))) || this.areas().some((a) => within(at, finish(a))) || /[\\/]ensemble[\\/](?:copies|work)(?:[\\/]|$)/i.test(f)
    })
  }

  /** The folder of a project: the one it has, or a new one beside the person's others. Never a second. */
  /** `look`: only say which folder it would be. `draft`: nothing is in it yet; should nobody ever use it, it goes again. */
  project(ask: { name: string; bytes?: number; look?: boolean; draft?: boolean }): Promise<{ ok: true; dir: string; existed: boolean } | { ok: false; why: string }> {
    // One at a time: two that ask for the same project get the same folder.
    const mine = this.making.then(async () => {
      try {
        const known = this.projects()
        const home = await projectsHome(known, this.host.home)
        const have = await existing(ask.name, known, home)
        if (have) return { ok: true as const, dir: have, existed: true }
        const dir = path.join(home, await inStyle(ask.name, home))
        if (ask.look) return { ok: true as const, dir, existed: false }
        const room = await this.room({ at: home, bytes: ask.bytes || 0, what: `the project “${ask.name.slice(0, 60)}”` })
        if (!room.ok) return room
        room.done()
        await fsp.mkdir(home, { recursive: true })
        await fsp.mkdir(dir)
        if (ask.draft) {
          this.count()
          this.saved.begun = [...(this.saved.begun || []), { dir, at: this.now(), aged: 0 }].slice(-50)
          this.save()
        }
        return { ok: true as const, dir, existed: false }
      } catch (e) {
        return { ok: false as const, why: `No folder could be made for it: ${(e as Error).message}` }
      }
    })
    this.making = mine.catch(() => undefined)
    return mine
  }
  private making: Promise<unknown> = Promise.resolve()
  /** Project folders that were made for a message nobody sent: gone after a day, and only when nothing is in them. */
  private async unused(): Promise<void> {
    const begun = this.saved.begun || []
    if (!begun.length) return
    const used = new Set(this.host.folders().map((f) => finish(path.resolve(f))))
    const left = []
    for (const b of begun) {
      if (used.has(finish(b.dir))) continue
      if (!surely(b, DAY)) {
        left.push(b)
        continue
      }
      // Removes an empty folder and nothing else.
      const st = await fsp.lstat(b.dir).catch(() => null)
      if (st?.isDirectory() && !st.isSymbolicLink()) await fsp.rmdir(b.dir).catch(() => undefined)
    }
    if (left.length !== begun.length) {
      this.saved.begun = left
      this.save()
    }
  }

  async place(ask: PlaceAsk): Promise<Placed> {
    const bytes = Math.max(0, ask.bytes || 0)
    const days = Math.min(30, Math.max(1, Math.round(ask.days ?? DESK_DAYS)))
    let area = this.area
    let done: () => void = () => undefined
    let said: string | undefined
    try {
      const own = await this.space(this.area)
      let from = own
      if (ask.kind === 'big' && ask.project) {
        // Beside the work it belongs to, on the same drive, unless that is C: anyway.
        const p = await this.space(ask.project)
        const d = p && p.id !== own?.id ? (await this.sorted()).find((x) => x.id === p.id) : undefined
        if (d) {
          area = path.join(d.root, 'Ensemble', 'work')
          from = p
        }
      }
      if (from) {
        const got = this.take(from, bytes, bytes ? tightAt(from.size) : floorOf(from.size))
        if (got) done = got
        else {
          const other = await this.roomier(from.id, bytes)
          if (other) {
            area = path.join(other.root, 'Ensemble', 'work')
            done = other.done
            said = movedWords(this.area, other.root, `“${tidyName(ask.name)}”`, other.free)
          } else {
            const r = await this.room({ at: area, bytes, what: `“${tidyName(ask.name)}”` })
            if (!r.ok) return r
            done = r.done
            said = r.said
          }
        }
      }
      // What was cut off is put right first: it must not take a folder made just now for one of those.
      await this.recover()
      await openArea(area)
      {
        const id = randomBytes(5).toString('hex')
        const name = tidyName(ask.name)
        const e: Entry = { id, dir: path.join(area, id, name), name, kind: ask.kind, chatId: ask.chatId, taskId: ask.taskId, at: this.now(), days, aged: 0 }
        // Time is counted up to this moment first: none of it is this one's.
        this.count()
        this.saved.desk.push(e)
        if (area !== this.area && !this.saved.areas.includes(area)) this.saved.areas.push(area)
        if (!this.save()) {
          this.saved.desk.pop()
          return { ok: false, why: 'Nothing can be written to disk.' }
        }
        try {
          await makeFolder(area, { v: 1, owner: this.owner, id, name, kind: ask.kind, chatId: ask.chatId, taskId: ask.taskId, days, at: e.at })
        } catch (x) {
          this.forget(e)
          throw x
        }
        return { ok: true, id, dir: e.dir, days, said }
      }
    } catch (e) {
      return { ok: false, why: `No folder could be made for it: ${(e as Error).message}` }
    } finally {
      // Written from now on by whoever asked: how much is seen on the drive itself.
      done()
    }
  }

  private async sorted(): Promise<{ root: string; id: string }[]> {
    const out: { root: string; id: string }[] = []
    for (const d of await this.io.drives()) {
      const s = await this.space(d.root)
      if (s) out.push({ root: d.root, id: s.id })
    }
    return out
  }

  // ───────────── to another drive ─────────────

  /** Moves a folder: copied, compared, and only then taken away from its old place. */
  move(from: string, to: string): Promise<Carried> {
    return this.alone(async () => {
      let mine: Carry | null = null
      await warmKeys([from, ...this.host.uses().map((u) => u.dir)])
      return carry(from, to, {
        journal: (j) => {
          const was = this.saved.moves
          this.saved.moves = [...was.filter((x) => x !== mine), ...(j ? [{ ...j }] : [])]
          if (this.save()) {
            mine = j ? this.saved.moves[this.saved.moves.length - 1] : null
            return true
          }
          this.saved.moves = was
          return false
        },
        room: async (at) => {
          const s = await this.space(at)
          return s ? s.free - this.promised(s.id) - floorOf(s.size) : Infinity
        },
        still: () => (this.closed ? 'The app is closing.' : this.useOf(from)),
        stop: () => this.closed,
        between: this.between,
      })
    })
  }

  // ───────────── time, and after a crash ─────────────

  private count(): void {
    const [wall, up] = [this.now(), this.up()]
    this.saved.clock = countTime(this.saved.clock, wall, up, [...this.saved.desk, ...this.saved.desk.flatMap((e) => e.parts || []), ...this.saved.left, ...(this.saved.begun || [])])
    const was = this.saved.date
    this.saved.date = believe(was, wall, up)
    // The clock had been behind and is believed again: what was kept under the old date keeps all of its time.
    if (was && up >= was.up && this.saved.date.now - was.now > up - was.up + HOUR) this.saved.jumps = [...(this.saved.jumps || []), { from: was.now + (up - was.up), to: this.saved.date.now }].slice(-20)
  }

  recover(): Promise<void> {
    return (this.ready ??= this.alone(() => this.recoverNow(true)))
  }

  private async recoverNow(first = false): Promise<void> {
    for (const e of this.saved.desk.filter((x) => x.step)) {
      if (this.closed || !wellFormed(e.dir, this.areas())) continue
      const r = await putRight(e.dir, e.step!, this.owner, () => this.closed)
      if ('why' in r) e.why = r.why
      else if (r.gone) this.forget(e)
      else {
        Object.assign(e, { step: undefined, mark: undefined, aged: 0, trusted: 0 })
        this.save()
      }
    }
    for (const e of this.temps()) {
      for (const p of (e.parts || []).filter((x) => x.step)) {
        const r = await rightPart(e.dir, p, this.owner, () => this.closed)
        if ('why' in r) p.why = r.why
        else if (r.gone) e.parts = e.parts!.filter((x) => x !== p)
        else Object.assign(p, { step: undefined, mark: undefined, aged: 0, trusted: 0 })
        this.save()
      }
    }
    for (const m of [...this.saved.moves]) {
      if (this.closed) return
      const r = await recoverCarry(m, () => this.closed)
      if (r.done) {
        this.saved.moves = this.saved.moves.filter((x) => x !== m)
        this.save()
      }
      if (r.why && first) this.host.toast('warn', `Moving “${path.basename(m.from)}” was cut off. ${r.why}`)
    }
    for (const m of [...(this.saved.files || [])]) {
      if (this.closed) return
      const r = await recoverFile(m)
      if (r.done) {
        this.saved.files = this.saved.files!.filter((x) => x !== m)
        this.save()
      }
      if (r.why && first) this.host.toast('warn', `Moving “${path.basename(m.from)}” was cut off. ${r.why}`)
    }
    if (!first) return
    // Made just before the app ended, or lost from the list with it.
    for (const e of [...this.saved.desk]) if (!e.step && e.kind !== 'temp' && wellFormed(e.dir, this.areas()) && (await there(path.dirname(wrapperOf(e.dir)))) && !(await there(wrapperOf(e.dir)))) this.forget(e)
    const known = new Set(this.saved.desk.map((e) => e.id))
    for (const area of this.areas()) {
      for (const { about: a, dir } of await lostIn(area, this.owner, known)) {
        if (this.saved.desk.some((e) => e.id === a.id)) continue
        this.count()
        this.saved.desk.push({ id: a.id, dir, name: a.name, kind: a.kind, chatId: a.chatId, taskId: a.taskId, at: a.at, days: a.days, aged: 0 })
        this.save()
      }
    }
  }

  // ───────────── by itself ─────────────

  private readonly full = (): boolean => this.reserve.give()

  start(): void {
    this.count()
    saveIo.full = this.full
    void this.recover().catch(() => undefined)
    if (this.host.demo) return
    const next = (ms: number): void => {
      if (this.closed) return
      this.timer = setTimeout(() => void this.tick().catch(() => 10 * MINUTE).then(next), ms)
      this.timer.unref?.()
    }
    next(2 * MINUTE)
  }

  /** One look at the drives, and what follows from it. Returns when the next one is due. */
  async tick(): Promise<number> {
    await this.recover()
    this.count()
    const busy = this.host.busy()
    let wait = 10 * MINUTE
    const roots = new Map([this.host.dataDir, ...this.areas(), ...this.host.folders().slice(0, 40)].filter((x) => !/^[\\/]{2}/.test(x)).map((x) => [finish(path.parse(path.resolve(x)).root), x]))
    for (const at of roots.values()) {
      const was = this.level(at)
      const s = await this.space(at)
      if (!s) continue
      const rate = this.watch.rate(s.id, this.up())
      if (busy) wait = Math.min(wait, nextLook(s.free, s.size, rate))
      const is = this.level(at)
      if (is === 'ok') {
        this.staying.delete(s.id)
        continue
      }
      const f = await this.make(s.id, tightAt(s.size) + rate)
      if (f.bytes > 0) this.host.toast('info', cleanedWords(at, f))
      const after = await this.space(at)
      await this.waiting(s.id)
      // Said once, when it gets that far, not at every look.
      if (after && ['tight', 'full'].includes(this.level(at)) && was !== is && !(was === 'full' && is === 'tight')) this.host.toast('warn', tightWords(at, after.free, rate, after.size, await this.waiting(s.id)) + (await this.writerWords()))
    }
    await this.alone(() => this.endTemps())
    await this.unused()
    if (!busy) await this.alone(() => this.look())
    if (this.level(this.host.dataDir) === 'ok' && !this.host.demo) await this.reserve.make()
    await this.host.after?.([...this.levels.values()].some((l) => l === 'tight' || l === 'full'))
    return wait
  }

  private async writerWords(): Promise<string> {
    const w = await this.host.writer?.().catch(() => null)
    return w ? ` Right now “${w.name}” writes the most${w.folder ? `, into ${w.folder}` : ''}.` : ''
  }

  /** Whether somebody works or not: some chats work for days. */
  private async endTemps(): Promise<void> {
    if (this.host.demo && !this.host.temp) return
    await this.lookTemps(() => this.closed)
    if (this.temps().some((e) => (e.parts || []).some((p) => !p.step && !p.why && surely(p, this.tempQuiet(e, false))))) await this.free(null, Infinity, false, () => this.closed)
  }

  /** While nobody works: how each folder of the desk looks, and the ones whose days are over go. */
  private async look(): Promise<void> {
    const stop = (): boolean => this.closed || this.host.busy()
    for (const e of this.saved.desk) {
      if (stop()) return
      if (!e.step && e.kind !== 'temp' && this.host.owner(e) !== 'working' && wellFormed(e.dir, this.areas())) await this.note(e).catch(() => undefined)
    }
    this.save()
    await this.free(null, Infinity, false, stop)
  }

  /** For the window and for checks. */
  view(): { did: readonly Did[]; desk: readonly Entry[]; moves: readonly Carry[]; drives: { at: string; name: string; free: number; size: number; level: Level; perHour: number; kept: readonly Promised[] }[] } {
    return { did: this.saved.did || [], desk: this.saved.desk, moves: this.saved.moves, drives: this.watch.all().map((d) => ({ at: d.at, name: driveName(d.at), free: d.free, size: d.size, level: this.levels.get(d.id) ?? 'ok', perHour: this.watch.rate(d.id, this.up()), kept: this.staying.get(d.id) ?? [] })) }
  }

  async dispose(): Promise<void> {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    if (saveIo.full === this.full) saveIo.full = () => false
    await Promise.race([this.last.catch(() => undefined), new Promise((r) => setTimeout(r, 3000).unref())])
  }
}
