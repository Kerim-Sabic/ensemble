import { createHash } from 'node:crypto'
import fs, { promises as fsp } from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import {
  cannotUnpack, DEFAULT_RECORD_DAYS, noRoomToUnpack, packedWords, RECORD_DAYS, unpackedWords,
  type RecordRow, type RecordsDid, type RecordState, type RecordsView,
} from '@shared/records'
import { breathe } from '../copy-base'
import { readJson, writeJson } from '../util'
import { ID, MB, PART, putIndex, sameFile, SPARE, stat, total, type FileOf, type Index, type PartFile, type Rec } from './records-files'
import { MonthCopies } from './records-month'
import { work, type RecordAnswer, type RecordJob } from './records-pack'

// The conversations the agents' own programs keep (Claude Code: projects/<folder>/<id>.jsonl and a folder of the same
// name with its helpers; Codex: sessions/<day>/rollout-…-<id>.jsonl). They are the programs' files, so this only
// counts them, and packs those of chats that are over when the person presses the button. In this order, and an end
// of the app between any two steps leaves either the conversation or its packed form whole:
//   1. every file is packed into <data>/records/<id>/ and read back   2. <id>.json is written: from here it counts
//   3. the files go, each only if it is still exactly the one packed   4. <id>/done says so (the list itself is written
//   once and never again: whether it is there is what the start of a chat goes by)
// Back: every file is made beside its place, compared and moved in; then <id>.json goes, then the folder.

const HOUR = 3_600_000
const DAY = 24 * HOUR
const ROLLOUT = /^rollout-.*?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i
/** Smaller ones are not worth a step. */
const LEAST = 64 * 1024
/** Its program writes a last line a moment after the chat's own last word. */
const SLACK = HOUR
const DONE = 'done'
/** After how many days without use Claude Code deletes a conversation, where nothing else is set. */
const LASTS = 30
/** The drives are looked through for resting conversations this often, unless some are still waiting. */
const ROUND = 6 * HOUR

export interface RecordChat {
  id: string
  title: string
  /** Its last word. */
  at: number
  ids: string[]
  /** Conversations of another program it goes on from, in a copy. */
  borrowed: string[]
  /** Something is under way or will go on by itself. */
  busy: boolean
}
export interface RecordsHost {
  dataDir: string
  homes(): Promise<{ dir: string; kind: 'claude' | 'codex' }[]>
  chats(): RecordChat[]
  free(at: string): Promise<number | null>
  changed(): void
  /** Somebody works. */
  busy?(): boolean
  /** The built thread; without one the work is done here. */
  worker?: string | null
}

interface Own { id: string; chatId: string; at: number; /** When its chat was deleted. */ gone?: number; /** The person went on with it in the program itself: theirs from then on. */ theirs?: boolean }
interface Saved { v: 1; days: number; own: Own[] }


export function recordsWorker(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['records-worker.js', 'records-worker.mjs'] : []) if (fs.existsSync(path.join(here, name))) return path.join(here, name)
  return null
}

class Stopped extends Error {}

export class Records {
  private readonly dir: string
  private readonly month: MonthCopies
  private rested = -Infinity
  /** The last time nothing was left to copy. */
  private looked = performance.now()
  private readonly saved: Saved
  private found: Rec[] | null = null
  private base = 0
  private scanning: Promise<void> | null = null
  private at = -Infinity
  private last: Promise<unknown> = Promise.resolve()
  private doing: RecordsView['work'] = null
  private thread: Worker | null = null
  /** Chats that wait for theirs: packing makes way. */
  private wanted = 0
  private stop: (() => void) | null = null
  private closed = false
  /** Checks end the app here. */
  between?: (step: string, at: string) => void
  now = (): number => Date.now()

  constructor(private readonly host: RecordsHost) {
    this.dir = path.join(host.dataDir, 'records')
    const raw = readJson<Partial<Saved>>(this.file, {})
    this.saved = {
      v: 1, days: RECORD_DAYS.includes(raw.days as number) ? raw.days! : DEFAULT_RECORD_DAYS,
      own: (Array.isArray(raw.own) ? raw.own : []).filter((o) => o && ID.test(o.id) && typeof o.chatId === 'string' && Number.isFinite(o.at)),
    }
    this.month = new MonthCopies({
      dir: path.join(this.dir, 'month'), run: (job) => this.run(job), free: (at) => host.free(at), now: () => this.now(), step: (step, at) => this.between?.(step, at),
      hurry: () => this.hurry(), theirs: (id) => this.theirs(id),
    })
    void this.alone(() => this.recover())
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'records.json')
  }
  private index(id: string): string {
    return path.join(this.dir, `${id}.json`)
  }
  private alone<T>(f: () => Promise<T>): Promise<T> {
    const mine = this.last.then(f, f)
    this.last = mine.catch(() => undefined)
    return mine
  }
  /** Everything asked for so far is done. */
  async idle(): Promise<void> {
    await this.last
  }

  // ───────────── whose is it? ─────────────

  /** A conversation of ours began. What is not noted here is taken for the person's own, and never touched. */
  note(id: string, chatId: string): void {
    if (!ID.test(id)) return
    const had = this.saved.own.find((o) => o.id === id)
    if (had && had.chatId === chatId && !had.gone) return
    if (had) Object.assign(had, { chatId, at: this.now(), gone: undefined })
    else this.saved.own.push({ id, chatId, at: this.now() })
    writeJson(this.file, this.saved)
  }

  /** The person deletes a chat. `at`: its last word. */
  gone(chatId: string, ids: string[], at: number): void {
    for (const id of ids) if (ID.test(id) && !this.saved.own.some((o) => o.id === id)) this.saved.own.push({ id, chatId, at })
    for (const id of new Set([...ids, ...this.saved.own.filter((o) => o.chatId === chatId).map((o) => o.id)])) if (this.month.has(id)) void this.alone(() => this.month.drop(id)).catch((e: Error) => console.error('[records]', e.message))
    for (const o of this.saved.own) if (o.chatId === chatId && !o.gone) Object.assign(o, { gone: this.now(), at: Math.max(at, o.at) })
    writeJson(this.file, this.saved)
    this.host.changed()
  }

  private theirs(id: string): void {
    const own = this.saved.own.find((o) => o.id === id)
    if (own) own.theirs = true
    else this.saved.own.push({ id, chatId: '', at: this.now(), theirs: true })
    writeJson(this.file, this.saved)
  }

  /** Whose it is and whether it is over. Null: not known to be ours. */
  private stateOf(id: string, chats: RecordChat[]): { state: RecordState; chat?: RecordChat; at: number } | null {
    const own = this.saved.own.find((o) => o.id === id)
    if (own?.theirs) return null
    const of = chats.filter((c) => c.ids.includes(id))
    const lent = chats.some((c) => c.borrowed.includes(id))
    const chat = [...of].sort((a, b) => b.at - a.at)[0] ?? (own ? chats.find((c) => c.id === own.chatId) : undefined)
    if (chat) {
      const over = !lent && [...of, chat].every((c) => !c.busy && this.now() - c.at > this.saved.days * DAY)
      return { state: over ? 'old' : 'open', chat, at: Math.max(chat.at, own?.at ?? 0) }
    }
    if (!own?.gone) return null
    return { state: lent ? 'open' : 'gone', at: own.at }
  }

  /** May be packed now: over, quiet, and nobody but us wrote to it. */
  private ready(r: Rec, chats: RecordChat[]): boolean {
    const s = this.stateOf(r.id, chats)
    if (!s || s.state === 'open' || r.bytes < LEAST || r.files.some((f) => f.links !== 1)) return false
    return r.mtime <= s.at + SLACK && this.now() - r.mtime > SLACK
  }

  // ───────────── what is there ─────────────

  private async below(dir: string, out: FileOf[], depth = 0): Promise<void> {
    for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const at = path.join(dir, e.name)
      if (e.isDirectory() && depth < 8) await this.below(at, out, depth + 1)
      else if (e.isFile()) await this.add(at, out)
    }
  }
  private async add(at: string, out: FileOf[]): Promise<void> {
    const s = await stat(at)
    if (s?.isFile()) out.push({ at, bytes: s.size, mtime: s.mtimeMs, links: s.nlink })
  }

  private async scan(): Promise<void> {
    const recs = new Map<string, FileOf[]>()
    const lasts = new Map<string, number>()
    const of = (id: string): FileOf[] => recs.get(id.toLowerCase()) ?? recs.set(id.toLowerCase(), []).get(id.toLowerCase())!
    const seen = new Set<string>()
    let base = 0
    for (const h of await this.host.homes()) {
      const real = await fsp.realpath(h.dir).catch(() => null)
      if (!real || seen.has(real.toLowerCase())) continue
      seen.add(real.toLowerCase())
      if (h.kind === 'claude') {
        const root = path.join(real, 'projects')
        // Only read, never through readJson: that one mends a damaged file, and this one is the person's.
        const set = Number(/"cleanupPeriodDays"\s*:\s*(\d+)/.exec(await fsp.readFile(path.join(real, 'settings.json'), 'utf8').catch(() => ''))?.[1])
        const days = set > 0 ? set : LASTS
        for (const d of await fsp.readdir(root, { withFileTypes: true }).catch(() => [])) {
          if (!d.isDirectory()) continue
          for (const e of await fsp.readdir(path.join(root, d.name), { withFileTypes: true }).catch(() => [])) {
            const at = path.join(root, d.name, e.name)
            if (e.isFile() && e.name.endsWith('.jsonl') && ID.test(e.name.slice(0, -6))) {
              const id = e.name.slice(0, -6).toLowerCase()
              await this.add(at, of(id))
              lasts.set(id, Math.min(days, lasts.get(id) ?? days))
            }
            else if (e.isDirectory() && ID.test(e.name)) await this.below(at, of(e.name))
          }
        }
      } else {
        const all: FileOf[] = []
        for (const d of ['sessions', 'archived_sessions']) await this.below(path.join(real, d), all)
        for (const f of all) {
          const id = ROLLOUT.exec(path.basename(f.at))?.[1]
          if (id) of(id).push(f)
        }
        for (const e of await fsp.readdir(real, { withFileTypes: true }).catch(() => [])) if (e.isFile() && /\.sqlite(-wal)?$/.test(e.name)) base += (await stat(path.join(real, e.name)))?.size ?? 0
      }
    }
    this.found = [...recs].filter(([, files]) => files.length).map(([id, files]) => ({ id, files, bytes: total(files), mtime: Math.max(...files.map((f) => f.mtime)), lasts: lasts.get(id) }))
    this.base = base
    this.at = performance.now()
  }

  private async indexes(): Promise<Index[]> {
    const out: Index[] = []
    for (const name of await fsp.readdir(this.dir).catch(() => [])) {
      if (!name.endsWith('.json') || !ID.test(name.slice(0, -5))) continue
      const x = readJson<Index | null>(path.join(this.dir, name), null)
      if (x && Array.isArray(x.files)) out.push(x)
    }
    return out
  }

  async view(again = false): Promise<RecordsView> {
    if (again || performance.now() - this.at > 60_000) await (this.scanning ??= this.scan().finally(() => (this.scanning = null)))
    const chats = this.host.chats()
    const rows = new Map<string, RecordRow>()
    const sum = { open: { bytes: 0, n: 0 }, ready: { bytes: 0, n: 0 }, other: { bytes: 0, n: 0 } }
    const put = (k: keyof typeof sum, r: Rec): void => void ((sum[k].bytes += r.bytes), sum[k].n++)
    let i = 0
    for (const r of this.found ?? []) {
      if (++i % 100 === 0) await breathe()
      const s = this.stateOf(r.id, chats)
      if (!s) {
        put('other', r)
        continue
      }
      put(this.ready(r, chats) ? 'ready' : 'open', r)
      const key = s.chat?.id ?? 'gone'
      const row = rows.get(key) ?? rows.set(key, { title: s.chat?.title || (s.chat ? 'A chat without a name' : 'Deleted chats'), bytes: 0, n: 0, state: s.state, used: 0 }).get(key)!
      row.bytes += r.bytes
      row.n++
      row.used = Math.max(row.used, s.at)
    }
    const packed = await this.indexes()
    const month = await this.month.view(this.found ?? [], this.resting(), this.isPacked)
    const all = [...rows.values()].sort((a, b) => b.bytes - a.bytes)
    return {
      days: this.saved.days, chats: all.slice(0, 8), more: Math.max(0, all.length - 8), ...sum, base: this.base, work: this.doing && { ...this.doing }, month,
      packed: { n: packed.length, bytes: packed.reduce((n, x) => n + x.files.reduce((m, f) => m + f.packed, 0), 0), was: packed.reduce((n, x) => n + total(x.files), 0) },
    }
  }

  setDays(days: number): void {
    if (!RECORD_DAYS.includes(days)) return
    this.saved.days = days
    writeJson(this.file, this.saved)
    this.host.changed()
  }

  // ───────────── the thread ─────────────

  private async run(job: RecordJob): Promise<RecordAnswer> {
    if (!this.host.worker) return work(job)
    const w = (this.thread ??= this.start(this.host.worker))
    return new Promise((done) => {
      const end = (a: RecordAnswer): void => {
        w.off('message', end)
        w.off('error', failed)
        w.off('exit', exited)
        this.stop = null
        done(a)
      }
      const lost = (message: string): void => {
        if (this.thread === w) this.thread = null
        end({ ok: false, code: 'STOPPED', message })
      }
      const failed = (e: Error): void => lost(e.message)
      const exited = (): void => lost('ended')
      w.on('message', end)
      w.on('error', failed)
      w.on('exit', exited)
      if (job.do === 'pack') this.stop = () => void w.terminate()
      w.postMessage(job)
    })
  }
  private start(file: string): Worker {
    const w = new Worker(file, { resourceLimits: { maxOldGenerationSizeMb: 512 } })
    w.unref()
    return w
  }

  // ───────────── packing ─────────────

  /** The person pressed: everything that is ready now, one after another. */
  pack(): Promise<RecordsDid> {
    return this.alone(async () => {
      await this.scan()
      const chats = this.host.chats()
      const todo = (this.found ?? []).filter((r) => this.ready(r, chats)).sort((a, b) => a.bytes - b.bytes)
      let n = 0, was = 0, now = 0
      const left: string[] = []
      this.doing = { done: 0, of: total(todo) }
      this.host.changed()
      try {
        for (const r of todo) {
          // A chat that goes on comes first, and its conversation is not packed under its feet.
          if (this.closed) break
          if (this.wanted) {
            left.push('a chat went on meanwhile')
            continue
          }
          const did = await this.packOne(r)
          if (typeof did === 'string') left.push(did)
          else ((n += 1), (was += r.bytes), (now += did))
          this.doing.done += r.bytes
          this.host.changed()
        }
      } finally {
        this.doing = null
        this.at = -Infinity
        this.restThread()
        this.host.changed()
      }
      return { ok: n > 0 || !left.length, words: packedWords(n, was, now, left) }
    })
  }
  private restThread(): void {
    void this.thread?.terminate()
    this.thread = null
  }

  /** The size it has now, or why it stayed. */
  private async packOne(r: Rec): Promise<number | string> {
    if (fs.existsSync(this.index(r.id))) return 'an earlier part of it is packed already'
    const free = await this.host.free(this.host.dataDir)
    if (free !== null && free - r.bytes * 0.8 < SPARE) return 'there is no room to pack it'
    const folder = path.join(this.dir, r.id)
    const files: PartFile[] = []
    try {
      await fsp.rm(folder, { recursive: true, force: true })
      await fsp.mkdir(folder, { recursive: true })
      for (const f of r.files) {
        this.between?.('packing', f.at)
        const part = `${files.length}.zst`
        const a = await this.run({ do: 'pack', from: f.at, to: path.join(folder, part) })
        if (!a.ok || !a.packed) throw Object.assign(new Error(a.ok ? '' : a.message), { code: a.ok ? '' : a.code })
        if (a.packed.outside) {
          this.theirs(r.id)
          return await this.leave(folder, 'you went on with it in Claude Code yourself')
        }
        if (this.wanted) throw new Stopped()
        files.push({ at: f.at, bytes: a.packed.bytes, mtime: f.mtime, sha: a.packed.sha, part, packed: a.packed.packed })
      }
      // Asked again now: packing took its time.
      if (!this.ready(r, this.host.chats())) return await this.leave(folder, 'its chat went on meanwhile')
      for (const [i, f] of files.entries()) if (f.bytes !== r.files[i].bytes || !(await sameFile(f))) return await this.leave(folder, 'something still writes to it')
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      return await this.leave(folder, e instanceof Stopped || code === 'STOPPED' ? 'a chat went on meanwhile' : code === 'ENOSPC' ? 'there is no room to pack it' : 'it could not be read')
    }
    this.between?.('packed', folder)
    const index: Index = { v: 1, id: r.id, at: this.now(), files }
    // The start of a chat looks for exactly this name.
    if (!(await putIndex(this.index(index.id), index))) {
      return await this.leave(folder, 'there is no room to pack it')
    }
    this.between?.('counts', folder)
    for (const f of files) {
      if (!(await sameFile(f)) || !(await fsp.unlink(f.at).then(() => true, () => false))) {
        await this.restore(index)
        return 'something still writes to it'
      }
      this.between?.('taken', f.at)
    }
    await fsp.writeFile(path.join(folder, DONE), '').catch(() => undefined)
    this.between?.('done', folder)
    return files.reduce((n, f) => n + f.packed, 0)
  }
  private async leave(folder: string, why: string): Promise<string> {
    await fsp.rm(folder, { recursive: true, force: true }).catch(() => undefined)
    return why
  }

  // ───────────── copies of what rests for weeks (records-month.ts) ─────────────

  /** Conversations a chat of today would go on with, and which are not the person's. */
  private resting(): Set<string> {
    return new Set(this.host.chats().flatMap((c) => c.ids).filter((id) => !this.saved.own.some((o) => o.id === id && o.theirs)).map((id) => id.toLowerCase()))
  }
  private readonly isPacked = (id: string): boolean => fs.existsSync(this.index(id))
  /** Somebody works or waits for a conversation. Where agents work for days it is done beside them all the same. */
  private hurry(): boolean {
    return this.closed || this.wanted > 0 || (!!this.host.busy?.() && performance.now() - this.looked < 2 * DAY)
  }
  /** A quiet minute: a few conversations their program will delete soon get a copy. */
  keep(short = false): Promise<number> {
    return this.alone(async () => {
      if (this.hurry() || performance.now() - this.rested < ROUND) return 0
      try {
        await this.scan()
        await fsp.mkdir(path.join(this.dir, 'month'), { recursive: true })
        const n = await this.month.round(this.found ?? [], this.resting(), this.isPacked, short)
        if (n) this.host.changed()
        else if (!this.hurry()) this.looked = this.rested = performance.now()
        return n
      } finally {
        this.restThread()
      }
    })
  }

  // ───────────── back ─────────────

  /** A chat goes on: its conversation is put back first. A sentence for the person when it could not be. */
  back(id: string): Promise<string | undefined> {
    this.wanted++
    this.stop?.()
    return this.alone(async () => {
      try {
        const index = readJson<Index | null>(this.index(id), null)
        const no = index ? await this.restore(index) : undefined
        if (no || !this.month.has(id)) return no
        const missed = await this.month.back(id)
        if (!missed) this.mine(id)
        return missed
      } catch (e) {
        console.error('[records]', (e as Error).message)
        return cannotUnpack
      } finally {
        this.wanted--
        this.restThread()
        this.at = -Infinity
      }
    })
  }

  /** Everything back as it was. */
  unpackAll(): Promise<RecordsDid> {
    return this.alone(async () => {
      const all = await this.indexes()
      let n = 0, bytes = 0, no: string | undefined
      this.doing = { back: true, done: 0, of: all.reduce((m, x) => m + total(x.files), 0) }
      this.host.changed()
      try {
        for (const x of all) {
          if (this.closed) break
          no = await this.restore(x)
          if (no) break
          n++
          bytes += total(x.files)
          this.doing.done += total(x.files)
          this.host.changed()
        }
      } finally {
        this.doing = null
        this.at = -Infinity
        this.restThread()
        this.host.changed()
      }
      return { ok: !no, words: no ? `${n ? unpackedWords(n, bytes) + ' ' : ''}${no.replace(/ Make room and send your message again\./, ' Make room and press again.')}` : unpackedWords(n, bytes) }
    })
  }

  private async restore(x: Index): Promise<string | undefined> {
    const folder = path.join(this.dir, x.id)
    const missing: PartFile[] = []
    for (const f of x.files) if (!(await sameFile(f))) missing.push(f)
    const need = total(missing)
    const free = missing.length ? await this.host.free(path.dirname(missing[0].at)) : null
    if (free !== null && free - need < Math.min(SPARE, need + MB)) return noRoomToUnpack(need, free)
    for (const f of missing) {
      const beside = f.at + PART
      await fsp.mkdir(path.dirname(f.at), { recursive: true })
      // Its program went on without it: what it wrote belongs after what is packed.
      const meanwhile = f.at.endsWith('.jsonl') ? await this.newer(f) : (await this.isBack(f)) ? 'back' : null
      if (meanwhile === 'back') continue
      if (!f.at.endsWith('.jsonl') && (await stat(f.at))) await fsp.rename(f.at, `${f.at}.newer`)
      const a = await this.run({ do: 'unpack', from: path.join(folder, f.part), to: beside, sha: f.sha, then: meanwhile ?? undefined })
      if (!a.ok) {
        await fsp.rm(beside, { force: true }).catch(() => undefined)
        return a.code === 'ENOSPC' ? noRoomToUnpack(need, (await this.host.free(path.dirname(f.at))) ?? 0) : cannotUnpack
      }
      this.between?.('unpacked', f.at)
      // With today's date: Claude Code deletes what nobody touched for 30 days, and this one is about to be used.
      await fsp.rename(beside, f.at)
      this.between?.('back', f.at)
    }
    this.mine(x.id)
    this.between?.('all back', folder)
    await fsp.rm(this.index(x.id), { force: true })
    this.between?.('index gone', folder)
    await fsp.rm(folder, { recursive: true, force: true })
    return undefined
  }

  /** Ours still, and written by us just now. */
  private mine(id: string): void {
    const own = this.saved.own.find((o) => o.id === id)
    if (own) own.at = this.now()
    else {
      const chat = this.host.chats().find((c) => c.ids.includes(id))
      if (chat) this.saved.own.push({ id, chatId: chat.id, at: this.now() })
    }
    writeJson(this.file, this.saved)
  }

  /** A file in the place of a packed one: 'back' when it is that one already, its path when it is new, null when there is none. */
  private async newer(f: PartFile): Promise<string | 'back' | null> {
    if (!(await stat(f.at))?.isFile()) return null
    return (await this.isBack(f)) ? 'back' : f.at
  }
  /** It begins with everything that was packed. */
  private async isBack(f: PartFile): Promise<boolean> {
    const s = await stat(f.at)
    if (!s?.isFile() || s.size < f.bytes) return false
    const sum = createHash('sha256')
    if (f.bytes) for await (const b of fs.createReadStream(f.at, { end: f.bytes - 1, highWaterMark: MB })) sum.update(b as Buffer)
    return sum.digest('hex') === f.sha
  }

  // ───────────── after an end in the middle ─────────────

  private async recover(): Promise<void> {
    if (!fs.existsSync(this.dir)) return
    await this.month.recover()
    const all = await this.indexes()
    // Cut off while the files went: everything is put back, the person can press again.
    for (const x of all) if (!fs.existsSync(path.join(this.dir, x.id, DONE))) await this.restore(x).catch((e: Error) => console.error('[records]', e.message))
    const known = new Set((await this.indexes()).map((x) => x.id))
    // A folder no list names was never finished, or is back already.
    for (const e of await fsp.readdir(this.dir, { withFileTypes: true }).catch(() => [])) {
      if (e.isFile() && e.name.endsWith('.json.new')) await fsp.rm(path.join(this.dir, e.name), { force: true }).catch(() => undefined)
      if (e.isDirectory() && ID.test(e.name) && !known.has(e.name) && !fs.existsSync(this.index(e.name))) await fsp.rm(path.join(this.dir, e.name), { recursive: true, force: true }).catch(() => undefined)
    }
    this.restThread()
  }

  async close(): Promise<void> {
    this.closed = true
    await this.thread?.terminate()
    this.thread = null
  }
}
