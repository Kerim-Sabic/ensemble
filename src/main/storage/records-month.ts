// Claude Code deletes a conversation nobody touched for 30 days (or what the person set there), and a chat that rests
// longer would lose its agent's memory. So the conversations of chats that are still here get a packed copy in the app's
// own folder after two thirds of that time. Nothing of the program's own is changed. In this order, whatever ends the app:
//   1. every file is packed into <data>/records/month/<id>/ and read back   2. <id>.json is written: from here it counts
// The chat goes on: with the program's own record there the copy just goes. Without it every file is made beside its
// place and moved in, the conversation itself last: as long as that one is missing, the copy is what counts.
import fs, { promises as fsp } from 'node:fs'
import path from 'node:path'
import { cannotUnpack, noRoomToUnpack } from '@shared/records'
import { breathe } from '../copy-base'
import { readJson } from '../util'
import { ID, MB, PART, putIndex, sameFile, SPARE, stat, total, type Index, type PartFile, type Rec } from './records-files'
import type { RecordAnswer, RecordJob } from './records-pack'

const DAY = 86_400_000
/** All copies together: at most this, and at most a tenth of what the drive has left for them. */
const MOST = 4096 * MB
/** One quiet minute: at most so many, and at most so much to read. */
const FEW = 40
const MUCH = 512 * MB
/** What packing leaves, until it is known. */
const GUESS = 0.4

export interface MonthHost {
  /** <data>/records/month */
  dir: string
  run(job: RecordJob): Promise<RecordAnswer>
  free(at: string): Promise<number | null>
  now(): number
  /** Checks end the app here. */
  step(step: string, at: string): void
  /** Somebody works, or waits for a conversation: the rest comes later. */
  hurry(): boolean
  /** The person went on with it in the program itself. */
  theirs(id: string): void
}
interface Copy { index: Index; bytes: number; /** The program's own is gone: this is the only one. */ only: boolean }
interface Plan { copies: Copy[]; drop: string[]; make: Rec[]; /** Would need one and gets none. */ out: number }

const mainOf = <F extends { at: string }>(x: { id: string; files: F[] }): F | undefined => x.files.find((f) => path.basename(f.at).toLowerCase() === `${x.id.toLowerCase()}.jsonl`)

export class MonthCopies {
  /** What a conversation really took, once it was packed: one that turned out too large is not tried again and again. */
  private readonly sizes = new Map<string, number>()
  constructor(private readonly host: MonthHost) {}

  private index(id: string): string {
    return path.join(this.host.dir, `${id}.json`)
  }
  has(id: string): boolean {
    return fs.existsSync(this.index(id))
  }
  private async indexes(): Promise<Index[]> {
    const names = (await fsp.readdir(this.host.dir).catch(() => [] as string[])).filter((n) => n.endsWith('.json') && ID.test(n.slice(0, -5)))
    const out: Index[] = []
    for (const [i, n] of names.entries()) {
      if (i % 20 === 19) await breathe()
      const x = readJson<Index | null>(path.join(this.host.dir, n), null)
      if (x && Array.isArray(x.files)) out.push(x)
    }
    return out
  }

  /** `wanted`: conversations chats of today would go on with. `packed`: moved into packed form as a whole, on the person's press. */
  private async plan(found: Rec[], wanted: Set<string>, packed: (id: string) => boolean): Promise<Plan> {
    const now = this.host.now()
    const recs = new Map(found.map((r) => [r.id, r]))
    const copies: Copy[] = []
    const drop: string[] = []
    for (const index of await this.indexes()) {
      const own = recs.get(index.id) && mainOf(recs.get(index.id)!)
      const was = mainOf(index)
      // Its chat is gone or has another conversation by now, or this one went on without needing the copy. No chat known
      // at all says nothing: the list could not be read, and a chat that is deleted takes its copies along by itself.
      if ((wanted.size > 0 && !wanted.has(index.id)) || packed(index.id) || !was || (own && (own.bytes !== was.bytes || own.mtime !== was.mtime))) drop.push(index.id)
      else copies.push({ index, bytes: index.files.reduce((n, f) => n + f.packed, 0), only: !own })
    }
    const have = new Set(copies.map((c) => c.index.id))
    const due = found.filter((r) => r.lasts && wanted.has(r.id) && !have.has(r.id) && !packed(r.id) && mainOf(r) && now - r.mtime > (r.lasts * DAY * 2) / 3)
    const kept = copies.reduce((n, c) => n + c.bytes, 0)
    const free = await this.host.free(path.dirname(path.dirname(this.host.dir)))
    const most = free === null ? MOST : Math.min(MOST, (free + kept) / 10)
    // The oldest and largest are the first to go without. An only copy goes for others, not because the drive fills up.
    const all = [
      ...copies.map((c) => ({ id: c.index.id, bytes: c.bytes, at: mainOf(c.index)!.mtime, most: c.only ? MOST : most, rec: null as Rec | null })),
      ...due.map((r) => ({ id: r.id, bytes: this.sizes.get(r.id) ?? r.bytes * GUESS, at: r.mtime, most, rec: r as Rec | null })),
    ].sort((a, b) => a.bytes * (now - a.at) - b.bytes * (now - b.at))
    const make: Rec[] = []
    let sum = 0, out = 0
    for (const x of all) {
      if (sum + x.bytes <= x.most) {
        sum += x.bytes
        if (x.rec) make.push(x.rec)
        continue
      }
      out++
      if (!x.rec) drop.push(x.id)
    }
    // The next one to be deleted comes first.
    return { copies: copies.filter((c) => !drop.includes(c.index.id)), drop, make: make.sort((a, b) => a.mtime - b.mtime), out }
  }

  async view(found: Rec[], wanted: Set<string>, packed: (id: string) => boolean): Promise<{ n: number; bytes: number; out: number }> {
    const p = await this.plan(found, wanted, packed)
    return { n: p.copies.length, bytes: p.copies.reduce((n, c) => n + c.bytes, 0), out: p.out }
  }

  /** A quiet minute. `short`: a drive is short of room, so nothing new is written. */
  async round(found: Rec[], wanted: Set<string>, packed: (id: string) => boolean, short: boolean): Promise<number> {
    const p = await this.plan(found, wanted, packed)
    for (const id of p.drop) await this.drop(id)
    let n = 0, read = 0
    for (const r of short ? [] : p.make) {
      if (n >= FEW || (n && read + r.bytes > MUCH) || this.host.hurry()) break
      read += r.bytes
      if (await this.copy(r)) n++
    }
    return n + p.drop.length
  }

  private async copy(r: Rec): Promise<boolean> {
    const free = await this.host.free(this.host.dir)
    if (free !== null && free - r.bytes * 0.8 < SPARE) return false
    const folder = path.join(this.host.dir, r.id)
    // What undoing one of its replies needs is deleted with it.
    const all = [...r.files]
    const undo = path.join(path.dirname(path.dirname(path.dirname(mainOf(r)!.at))), 'file-history', r.id)
    for (const n of await fsp.readdir(undo).catch(() => [] as string[])) {
      const s = await stat(path.join(undo, n))
      if (s?.isFile()) all.push({ at: path.join(undo, n), bytes: s.size, mtime: s.mtimeMs, links: s.nlink })
    }
    const files: PartFile[] = []
    const no = async (): Promise<false> => (await fsp.rm(folder, { recursive: true, force: true }).catch(() => undefined), false)
    await fsp.rm(folder, { recursive: true, force: true })
    await fsp.mkdir(folder, { recursive: true })
    for (const f of all) {
      this.host.step('copying', f.at)
      const part = `${files.length}.zst`
      const a = await this.host.run({ do: 'pack', from: f.at, to: path.join(folder, part) })
      if (a.ok && a.packed?.outside) this.host.theirs(r.id)
      if (!a.ok || !a.packed || a.packed.outside || this.host.hurry()) return no()
      files.push({ at: f.at, bytes: a.packed.bytes, mtime: f.mtime, sha: a.packed.sha, part, packed: a.packed.packed })
    }
    // Written to meanwhile: it is not resting any more.
    for (const [i, f] of files.entries()) if (f.bytes !== all[i].bytes || !(await sameFile(f))) return no()
    this.host.step('copied', folder)
    if (!(await putIndex(this.index(r.id), { v: 1, id: r.id, at: this.host.now(), files }))) return no()
    this.host.step('copy counts', folder)
    this.sizes.set(r.id, files.reduce((n, f) => n + f.packed, 0))
    return true
  }

  async drop(id: string): Promise<void> {
    await fsp.rm(this.index(id), { force: true })
    this.host.step('copy off', id)
    await fsp.rm(path.join(this.host.dir, id), { recursive: true, force: true })
  }

  /** Its chat goes on. A sentence for the person when what is missing could not be put back just now. */
  async back(id: string): Promise<string | undefined> {
    const x = readJson<Index | null>(this.index(id), null)
    const main = x && mainOf(x)
    if (!x || !main) return undefined
    const there = !!(await stat(main.at))
    if (!there || (await sameFile(main))) {
      const missing: PartFile[] = []
      for (const f of x.files) if (f !== main && !(await stat(f.at))) missing.push(f)
      if (!there) missing.push(main)
      const need = total(missing)
      const free = missing.length ? await this.host.free(path.dirname(main.at)) : null
      if (free !== null && free - need < Math.min(SPARE, need + MB)) return noRoomToUnpack(need, free)
      for (const f of missing) {
        const beside = f.at + PART
        await fsp.mkdir(path.dirname(f.at), { recursive: true })
        const a = await this.host.run({ do: 'unpack', from: path.join(this.host.dir, id, f.part), to: beside, sha: f.sha })
        if (!a.ok) {
          await fsp.rm(beside, { force: true }).catch(() => undefined)
          if (a.code === 'ENOSPC') return noRoomToUnpack(need, (await this.host.free(path.dirname(f.at))) ?? 0)
          // A moment's trouble is told. A damaged copy helps nobody: the agent starts anew with the app's own record.
          if (/^E(?!NOENT)|^STOPPED/.test(a.code)) return cannotUnpack
          console.error('[records] a copy could not be read:', a.message)
          break
        }
        this.host.step('copy unpacked', f.at)
        // With today's date: this one is about to be used, and has its 30 days again.
        await fsp.rename(beside, f.at)
        this.host.step('copy back', f.at)
      }
    }
    await this.drop(id)
    this.host.step('copy done', id)
    return undefined
  }

  /** After an end in the middle: what no list names was never finished, or has served. */
  async recover(): Promise<void> {
    const all = await this.indexes()
    for (const x of all) for (const f of x.files) await fsp.rm(f.at + PART, { force: true }).catch(() => undefined)
    for (const e of await fsp.readdir(this.host.dir, { withFileTypes: true }).catch(() => [])) {
      if (e.isFile() ? e.name.endsWith('.json.new') : ID.test(e.name) && !this.has(e.name)) await fsp.rm(path.join(this.host.dir, e.name), { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
