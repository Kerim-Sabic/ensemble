// Time travel (see src/shared/cortex-time.ts for the rules): gathers what is stored about when each note was written,
// changed and linked, and where it came from. It reads the notes, the chats' own traces and the studies' records, asks
// no model, opens no page and never writes into the library.
//
// Nothing stored says when a link was added, or that a note was renamed or deleted. So from the first look on, a small
// record beside the app's index (time.json: names, hashes, link targets and moments, never a word of a note) notices
// those. Days before it began are told as what they are: known only from the notes and their files.
import fs from 'node:fs'
import path from 'node:path'
import { dayAt, dayNumber, dayOf, EARLIEST, markBulk, readDate, together, updatedOn, within, writtenOn, type CortexTime, type TimeEvent, type TimeNote, type TimeOrigin } from '../../shared/cortex-time'
import { skillTitle } from '../../shared/study-map'
import type { LiveStudy } from '../../shared/live-study'
import type { Library } from './library'

/** What the app knows about chats, people and studies. Everything is asked for when it is shown, so a deleted chat is gone here too. */
export interface TimeHost {
  /** A chat of this person's list, and whether other people are in it or ever were (`unsure`: nobody kept that). Null: there is none. */
  chat(id: string): { title: string; shared: boolean; unsure?: boolean } | null
  who(id: string): string | undefined
  /** Different whenever a chat was shared, renamed or deleted. Without it no answer is ever given twice. */
  stamp?(): string
  studies(): LiveStudy[]
}

// ───────────── the record kept from now on ─────────────

/**
 * e: changed, a: appeared, o: appeared but older than that, m: moved (x = from), l / u: linked, unlinked (x = target).
 * g: gone (x = the day it was there from; y = the day of a note that came at the same look and may be this one, renamed and edited).
 */
type Mark = 'e' | 'a' | 'o' | 'g' | 'm' | 'l' | 'u'
type Entry = [at: number, mark: Mark, path: string, x?: string, y?: 'you' | (string & {})]
interface Book {
  v: 1
  since: number
  /** The last look. */
  at: number
  /** path → [mtime, hash, link targets as indices into `names`, the earliest time its file ever had, the day it states]. */
  notes: Record<string, [number, string, number[], number?, string?]>
  names: string[]
  events: Entry[]
  /** Since when most of the library has been missing. It may be a drive that is not there. */
  missing?: number
  /**
   * Notes that cannot be found without being known as deleted: their folder is not there, or cannot be read. Since when,
   * and the day of a note that came at the same look and may be this one. They stay in `notes` until it is known.
   */
  away?: Record<string, [since: number, other?: string]>
  /** When it was found damaged: part or all of what it knew before is lost. */
  hurt?: number
  /** It is full: changes up to this moment were dropped. */
  cut?: number
}

export const BOOK_MAX = 20_000
const SOON = 1200
/** Two facts this close together are the same act. */
const SAME = 120_000
/** Most of a library gone at once is believed only after it stayed that way. */
const GONE_AFTER = 10 * 60_000

const MARKS = new Set<unknown>(['e', 'a', 'o', 'g', 'm', 'l', 'u'])
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
/** A moment a file can have had, and a day there is. Anything else in a record is damage. */
const moment = (x: unknown): x is number => num(x) && x > 0 && x < Date.UTC(9999, 0, 1)
const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(dayNumber(x)) && dayAt(dayNumber(x)) === x
const goodEntry = (e: unknown): e is Entry =>
  Array.isArray(e) && moment(e[0]) && MARKS.has(e[1]) && typeof e[2] === 'string' &&
  (e[1] === 'g' ? (e[3] === undefined || isDay(e[3])) && (e[4] === undefined || isDay(e[4])) : (e[3] === undefined || typeof e[3] === 'string') && (e[4] === undefined || e[4] === 'you'))

/**
 * The record from the disk. What of it can still be read is kept, and that something was lost is kept with it.
 * `locked`: it is there and cannot be read now (another program has it, or a newer Ensemble wrote it), so it must not be written over.
 */
export function readBook(file: string, now: number): { book: Book | null; hurt?: boolean; locked?: boolean } {
  let raw: string
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { book: null } : { book: null, locked: true }
  }
  let b: Book
  try {
    b = JSON.parse(raw) as Book
  } catch {
    return { book: null, hurt: true }
  }
  if (b && typeof b === 'object' && num(b.v) && b.v > 1) return { book: null, locked: true }
  if (!b || typeof b !== 'object' || b.v !== 1 || !Array.isArray(b.events) || !moment(b.since)) return { book: null, hurt: true }
  const events = b.events.filter(goodEntry)
  const names = Array.isArray(b.names) ? b.names.map((n) => (typeof n === 'string' ? n : '')) : []
  const notes: Book['notes'] = {}
  const odd = (['missing', 'hurt', 'cut'] as const).filter((k) => b[k] !== undefined && !moment(b[k]))
  let lost = odd.length > 0 || events.length !== b.events.length || !moment(b.at) || !Array.isArray(b.names) || !b.notes || typeof b.notes !== 'object'
  for (const [p, n] of Object.entries(b.notes && typeof b.notes === 'object' ? b.notes : {})) {
    if (Array.isArray(n) && num(n[0]) && typeof n[1] === 'string' && Array.isArray(n[2]) && n[2].every((i) => typeof names[i] === 'string') && (n[3] == null || moment(n[3])) && (n[4] === undefined || isDay(n[4]))) notes[p] = n
    else lost = true
  }
  const away: Book['away'] = {}
  for (const [p, a] of Object.entries(b.away && typeof b.away === 'object' ? b.away : {})) {
    if (notes[p] && Array.isArray(a) && moment(a[0]) && (a[1] == null || isDay(a[1]))) away[p] = a[1] ? [a[0], a[1]] : [a[0]]
    else lost = true
  }
  const whole: Book = { v: 1, since: b.since, at: moment(b.at) ? b.at : now, notes, names, events, ...(moment(b.missing) ? { missing: b.missing } : {}), ...(Object.keys(away).length ? { away } : {}), ...(moment(b.hurt) ? { hurt: b.hurt } : {}), ...(moment(b.cut) ? { cut: b.cut } : {}) }
  return { book: lost ? { ...whole, hurt: now } : whole, hurt: lost || undefined }
}
/** The first day a note of the record is known from. */
const firstDay = (n: Book['notes'][string]): string => n[4] ?? dayOf(n[3] ?? n[0])
const writeWhole = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value))
  fs.renameSync(tmp, file)
}

export class TimeBook {
  private timer: ReturnType<typeof setTimeout> | null = null
  private mine = new Set<string>()
  private dirty = false
  /** The record as it is on disk: the same object until something is added to it. */
  private kept: Book | null | undefined
  /** The one on the disk could not be read at all: the next one begins with that said. */
  private lost = false
  /** Its list of notes was lost: the next look is a first one, not a day on which everything appeared. */
  private blank = false
  private file: string
  constructor(private lib: Library, dir: string, private now: () => number = Date.now) {
    this.file = path.join(dir, 'time.json')
    lib.onNotes = (saved) => {
      if (saved) this.mine.add(saved)
      this.dirty = true
      this.timer ??= setTimeout(() => this.look(), SOON)
      this.timer.unref?.()
    }
  }

  /** Compares the library with the last look and writes down what is different. Never throws. */
  look(): Book | null {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.kept === undefined || this.kept === null) {
      const read = readBook(this.file, this.now())
      if (read.locked) return null
      if (read.hurt) {
        // The damaged one is put aside, not thrown away.
        try {
          fs.copyFileSync(this.file, this.file.replace(/\.json$/, '.damaged.json'))
        } catch {
          /* it is told either way */
        }
        this.dirty = true
      }
      this.kept = read.book
      this.lost = !!read.hurt && !read.book
      this.blank = !!read.hurt && !!read.book && !Object.keys(read.book.notes).length
    }
    const had = this.kept
    // What is missing is looked at again from time to time, also when nothing else changes.
    const due = (since: number | undefined): boolean => since !== undefined && (this.now() < since || this.now() - since >= GONE_AFTER)
    if (!this.dirty && had && !due(had.missing) && !(had.away && due(had.at))) return had
    try {
      if (!fs.existsSync(this.lib.root)) return had
      const next = this.compare(had)
      if (next !== had) writeWhole(this.file, (this.kept = next))
      this.dirty = false
      this.blank = false
      this.mine.clear()
      return next
    } catch {
      return had // a full or read-only disk: the timeline still shows what the notes say
    }
  }

  /**
   * What became of a note that is not found. 'there': it, or a folder on its way, still exists and cannot be read (a drive
   * behind a link, a locked file). 'left': a folder on its way is gone with everything in it. '': only the note is gone.
   */
  private whereabouts(): (p: string) => '' | 'there' | 'left' {
    const abs = (p: string): string => path.join(this.lib.root, p)
    const exists = (p: string): boolean => {
      try {
        return !!fs.lstatSync(abs(p))
      } catch (e) {
        return (e as NodeJS.ErrnoException).code !== 'ENOENT' && (e as NodeJS.ErrnoException).code !== 'ENOTDIR'
      }
    }
    const known = new Map<string, '' | 'there' | 'left'>()
    const folder = (dir: string): '' | 'there' | 'left' => {
      if (!dir || dir === '.') return ''
      let is = known.get(dir)
      if (is === undefined) {
        is = folder(path.posix.dirname(dir))
        if (!is) {
          try {
            fs.readdirSync(abs(dir))
          } catch {
            is = exists(dir) ? 'there' : 'left'
          }
        }
        known.set(dir, is)
      }
      return is
    }
    // On Windows a name written in other capitals is the same file.
    const live = new Set([...this.lib.dated()].map((n) => n.rel.toLowerCase()))
    return (p) => folder(path.posix.dirname(p)) || (!live.has(p.toLowerCase()) && exists(p) ? 'there' : '')
  }

  private compare(had: Book | null): Book {
    const now = this.now()
    const live = [...this.lib.dated()]
    const names: string[] = []
    const index = new Map<string, number>()
    const of = (p: string): number => {
      let i = index.get(p)
      if (i === undefined) index.set(p, (i = names.push(p) - 1))
      return i
    }
    const notes: Book['notes'] = {}
    const earliest = (...times: number[]): number => Math.min(...times.filter((t) => t > 0))
    for (const n of live) {
      const own = writtenOn({ title: n.title, props: n.props, mtime: n.mtime, birth: n.birth }, now)
      notes[n.rel] = [n.mtime, n.hash.slice(0, 16), [...n.resolved].map(of), earliest(n.mtime, n.birth, now)]
      if (own.day && (own.from === 'note' || own.from === 'name')) notes[n.rel][4] = own.day
    }
    if (!had) return { v: 1, since: now, at: now, notes, names, events: [], ...(this.lost ? { hurt: now } : {}) }
    if (this.blank) return { ...had, at: now, notes, names, away: undefined }

    const gone = Object.keys(had.notes).filter((p) => !notes[p])
    if (gone.length >= 20 && gone.length * 2 >= Object.keys(had.notes).length && !(had.missing && now - had.missing >= GONE_AFTER)) return had.missing && had.missing <= now ? had : { ...had, missing: now }

    const events: Entry[] = []
    const add = (at: number, mark: Mark, p: string, x?: string): void => {
      const mine = mark !== 'g' && mark !== 'm' && this.mine.has(p)
      events.push(mine ? [at, mark, p, x ?? '', 'you'] : x === undefined ? [at, mark, p] : [at, mark, p, x])
    }
    /** A file's own time when it lies between the two looks, else the moment it was noticed. */
    const when = (...times: number[]): number => Math.floor(times.find((t) => t > had.at - 2000 && t <= now) ?? now)
    const fresh = live.filter((n) => !had.notes[n.rel])
    const byHash = new Map<string, string[]>()
    for (const p of gone) byHash.set(had.notes[p][1], [...(byHash.get(had.notes[p][1]) || []), p])
    const movedTo = new Map<string, string>()
    const left = new Set(gone)
    const base = (p: string): string => p.slice(p.lastIndexOf('/') + 1).toLowerCase()
    for (const n of fresh) {
      const same = (byHash.get(n.hash.slice(0, 16)) || []).filter((p) => left.has(p))
      // Two empty notes are alike without being the same note: then only the same name in another folder counts.
      const was = same.find((p) => base(p) === base(n.rel)) ?? (same.length === 1 && n.text.trim() ? same[0] : undefined)
      if (was !== undefined) {
        left.delete(was)
        movedTo.set(was, n.rel)
        add(now, 'm', n.rel, was)
      } else if (n.birth > had.at - 2000 && n.mtime > had.at - 2000) {
        const at = when(n.birth, n.mtime)
        add(at, 'a', n.rel)
        // The links it was written with. Of many notes at once only the notes themselves: that is an import.
        if (fresh.length <= 50) for (const t of n.resolved) add(at, 'l', n.rel, t)
      }
      else add(now, 'o', n.rel)
    }
    // One renamed and edited between two looks is gone here and new there. Nobody can tell, so with each note that is gone
    // the day of one that came is kept: the two are then counted as one (timeOf).
    const moved = new Set(movedTo.values())
    const came = fresh.filter((n) => !moved.has(n.rel)).map((n) => firstDay(notes[n.rel])).filter((d) => d < dayOf(now)).sort()
    const went = [...left].map((p) => ({ p, day: firstDay(had.notes[p]), other: undefined as string | undefined })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    const spare = new Map<string, number>()
    for (const d of came) spare.set(d, (spare.get(d) ?? 0) + 1)
    const take = (d: string): string => (spare.get(d) === 1 ? spare.delete(d) : spare.set(d, spare.get(d)! - 1), d)
    for (const w of went) if (spare.has(w.day)) w.other = take(w.day)
    for (const w of went) if (!w.other && spare.size) w.other = take(spare.keys().next().value!)
    // A note that went with its whole folder, or that is there and cannot be read, is not told as deleted, however long it
    // stays that way: a folder that was moved elsewhere or lies on a drive that is away looks the same. It is not found,
    // until it is back. Its folder alone being back says nothing: a sync or a restore makes the folder first and fills it
    // slowly.
    const away: Book['away'] = {}
    const where = went.length ? this.whereabouts() : () => '' as const
    for (const w of went) {
      const [since, other] = had.away?.[w.p] ?? [had.missing ?? now, undefined]
      const at = Math.min(since, now)
      const is = where(w.p)
      const one = other ?? w.other
      if (is || had.away?.[w.p]) {
        const [mtime, hash, links, ...rest] = had.notes[w.p]
        notes[w.p] = [mtime, hash, links.map((i) => of(movedTo.get(had.names[i]) ?? had.names[i])), ...rest]
        away[w.p] = is === 'there' ? [now] : one ? [at, one] : [at]
      } else events.push(one ? [at, 'g', w.p, w.day, one] : [at, 'g', w.p, w.day])
    }
    const wasNamed = new Map([...movedTo].map(([was, to]) => [to, was]))
    for (const n of live) {
      const old = had.notes[n.rel] ?? had.notes[wasNamed.get(n.rel) ?? '']
      // Saving writes the file anew, and with it its times: the earliest one it had is kept here.
      if (old) notes[n.rel][3] = earliest(old[3] ?? old[0], old[0], n.mtime, n.birth)
      if (!old || old[1] === n.hash.slice(0, 16)) continue
      const at = when(n.mtime)
      add(at, 'e', n.rel)
      const before = new Set(old[2].map((i) => movedTo.get(had.names[i]) ?? had.names[i]))
      for (const t of n.resolved) if (!before.has(t)) add(at, 'l', n.rel, t)
      for (const t of before) if (!n.resolved.has(t) && notes[t] && !away[t]) add(at, 'u', n.rel, t)
    }
    let all = [...had.events, ...events]
    let cut = had.cut
    if (all.length > BOOK_MAX) {
      // Plain changes go first: what a note is and where it went is worth more than how often it was edited.
      let spare = all.length - BOOK_MAX
      const drop = (e: Entry): false => ((cut = Math.max(cut ?? 0, e[0])), false)
      all = all.filter((e) => (e[1] === 'e' && spare-- > 0 ? drop(e) : true))
      for (const e of all.slice(0, -BOOK_MAX)) drop(e)
      all = all.slice(-BOOK_MAX)
    }
    return { v: 1, since: had.since, at: now, notes, names, events: all, ...(Object.keys(away).length ? { away } : {}), ...(had.hurt ? { hurt: had.hurt } : {}), ...(cut ? { cut } : {}) }
  }
}

// ───────────── which chat saved which note ─────────────

type Save = [ref: string, at: number, agent: string]
interface Saves {
  /** 3: only whole paths and named libraries count. What an earlier one kept from a path alone is read again. */
  v: 3
  chats: Record<string, { stamp: string; saves: Save[] }>
}
const TRACE = /^trace(\.\d+)?\.jsonl$/
const breathe = (): Promise<void> => new Promise((r) => setImmediate(r))

/** Reads the chats' traces for notes an agent wrote, a slice at a time. A chat read before is read again only after it went on. */
export class ChatSaves {
  private running: Promise<Saves> | null = null
  private mem: Saves | null | undefined
  private file: string
  constructor(private root: string, dir: string) {
    this.file = path.join(dir, 'time-chats.json')
  }
  /** What was found last time: the same object until a chat went on. */
  kept(): Saves | null {
    if (this.mem !== undefined) return this.mem
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Saves
      const good = s?.v === 3 && s.chats && typeof s.chats === 'object' && Object.values(s.chats).every((c) => c && typeof c.stamp === 'string' && Array.isArray(c.saves) && c.saves.every((x) => Array.isArray(x) && typeof x[0] === 'string' && num(x[1]) && typeof x[2] === 'string'))
      return (this.mem = good ? s : null)
    } catch {
      return (this.mem = null)
    }
  }
  read(chatsDir: string): Promise<Saves> {
    return (this.running ??= this.go(chatsDir).finally(() => (this.running = null)))
  }
  private async go(chatsDir: string): Promise<Saves> {
    const had = this.kept()
    const out: Saves = { v: 3, chats: {} }
    const dirs = (await fs.promises.readdir(chatsDir, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory())
    for (const d of dirs) {
      const dir = path.join(chatsDir, d.name)
      const files = (await fs.promises.readdir(dir).catch(() => [] as string[])).filter((f) => TRACE.test(f)).sort()
      let stamp = ''
      for (const f of files) {
        const st = await fs.promises.stat(path.join(dir, f)).catch(() => null)
        if (st) stamp += `${f}:${st.size}:${st.mtimeMs};`
      }
      if (!stamp) continue
      if (had?.chats[d.name]?.stamp === stamp) {
        out.chats[d.name] = had.chats[d.name]
        continue
      }
      const saves: Save[] = []
      for (const f of files) {
        const text = await fs.promises.readFile(path.join(dir, f), 'utf8').catch(() => '')
        let from = 0
        let began = performance.now()
        while (from < text.length) {
          let to = text.indexOf('\n', from)
          if (to < 0) to = text.length
          const line = text.slice(from, to)
          from = to + 1
          if (line.startsWith('{"t":"tool"') && (line.includes('vault_save"') || (line.includes('"paths":[') && line.includes('.md"')))) saves.push(...this.savesIn(line))
          if (performance.now() - began > 6) {
            await breathe()
            began = performance.now()
          }
        }
      }
      out.chats[d.name] = { stamp, saves }
      await breathe()
    }
    if (had && JSON.stringify(had) === JSON.stringify(out)) return had
    this.mem = out
    try {
      writeWhole(this.file, out)
    } catch {
      /* only a cache */
    }
    return out
  }
  private savesIn(line: string): Save[] {
    try {
      const r = JSON.parse(line) as { ts: number; agent?: string; name?: string; input?: string; ok?: boolean; paths?: string[]; library?: string }
      if (!r.ok || !Number.isFinite(r.ts)) return []
      const agent = String(r.agent || '')
      // The trace keeps this tool's input as the path alone, or as "path: …" beside other words.
      if (/vault_save$/.test(r.name || '')) {
        // The path alone could be a note of the same name in another library. Where the trace does not say which, nobody knows.
        if (typeof r.library !== 'string' || safeReal(r.library) !== safeReal(this.root)) return []
        const ref = /(?:^|· )path: ([^·]+)/.exec(r.input || '')?.[1] ?? r.input ?? ''
        return ref.trim() ? [[asRel(ref.trim()), r.ts, agent]] : []
      }
      return (r.paths || []).flatMap((p): Save[] => {
        // A path that is not whole starts from the chat's own folder, which may be another library with a note of that name.
        if (typeof p !== 'string' || !path.isAbsolute(p)) return []
        const rel = path.relative(this.root, path.resolve(p))
        return /\.md$/i.test(rel) && !rel.startsWith('..') && !path.isAbsolute(rel) ? [[asRel(rel), r.ts, agent]] : []
      })
    } catch {
      return [] // a line cut short
    }
  }
}
const asRel = (p: string): string => {
  const c = p.replace(/\\/g, '/').replace(/^\.?\/+/, '')
  return /\.md$/i.test(c) ? c : `${c}.md`
}

// ───────────── links a Rewire wrote, with their day ─────────────

function batches(root: string): { at: number; source: string; target: string }[] {
  const dir = path.join(root, '.cortex', 'link-batches')
  const out: { at: number; source: string; target: string }[] = []
  let files: string[] = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return out
  }
  for (const f of files.slice(-2000)) {
    try {
      const b = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as { at: number; undoneAt?: number; entries: { source: string; targets: string[] }[] }
      if (!b.undoneAt && Number.isFinite(b.at)) for (const e of b.entries) for (const target of e.targets) if (typeof e.source === 'string' && typeof target === 'string') out.push({ at: b.at, source: e.source, target })
    } catch {
      /* one unreadable batch */
    }
  }
  return out
}

// ───────────── all of it together ─────────────

interface Known {
  book: Book | null
  saves: Saves | null
  host?: TimeHost
  now: number
  chats: CortexTime['chats']
}

export function timeOf(lib: Library, k: Known): CortexTime {
  const { now, book, host } = k
  const notes = [...lib.dated()]
  const lower = new Map(notes.map((n) => [n.rel.toLowerCase(), n.rel]))
  // A clock that was set back leaves entries from days that have not come: they wait, and are not today's.
  const soon = now + 60_000
  const marks = (book?.events || []).filter((e) => e[0] <= soon)
  const ends = (book?.events || []).filter((e) => e[1] === 'm' || e[1] === 'g')
  /** The name now of the note that had this one at that moment; null when that note is gone. */
  const nameNow = (p: string, at: number): string | null => {
    let cur = p
    for (const e of ends) {
      if (e[0] < at) continue
      if (e[1] === 'm' && e[3] === cur) cur = e[2]
      else if (e[1] === 'g' && e[2] === cur) return null
    }
    return lower.get(cur.toLowerCase()) ?? null
  }

  /** What a note that is gone was last called. */
  const lastName = (p: string, at: number): string => {
    let cur = p
    for (const e of ends) if (e[0] >= at && e[1] === 'm' && e[3] === cur) cur = e[2]
    return cur
  }

  const chats = new Map<string, ReturnType<TimeHost['chat']>>()
  const chatOf = (id: string) => {
    if (!chats.has(id)) chats.set(id, host?.chat(id) ?? null)
    return chats.get(id)!
  }
  // Where a chat has other people in it, only that much is said: not its name, not who, not which one.
  const fromChat = (id: string, agent?: string): TimeOrigin | undefined => {
    const c = chatOf(id)
    if (!c) return undefined
    return c.shared ? { kind: 'chat', label: '', shared: true } : c.unsure ? { kind: 'chat', label: '', unsure: true } : { kind: 'chat', label: c.title, who: agent ? host?.who(agent) : undefined, chatId: id }
  }

  // What agents saved, by note. A deleted chat has no say any more.
  const saved = new Map<string, { at: number; origin: TimeOrigin }[]>()
  for (const [id, c] of Object.entries(k.saves?.chats || {})) {
    if (!c.saves.length || !chatOf(id)) continue
    for (const [ref, at, agent] of c.saves) {
      if (at > soon) continue
      const p = nameNow(ref, at) ?? (lower.has(ref.toLowerCase()) && !ends.some((e) => e[2] === ref || e[3] === ref) ? lower.get(ref.toLowerCase())! : null)
      if (p) saved.set(p, [...(saved.get(p) || []), { at, origin: fromChat(id, agent)! }])
    }
  }
  for (const list of saved.values()) list.sort((a, b) => a.at - b.at)

  const studied = new Map<string, { at?: number; origin: TimeOrigin }>()
  const root = safeReal(lib.root)
  for (const s of host?.studies() || []) {
    for (const n of s.notes) {
      if (n.undone || !n.made || (safeReal(n.library) !== root)) continue
      const link = s.links.find((l) => l.why === 'saved' && l.ref === n.path)
      const at = s.events.find((e) => e.kind === 'saved' && e.ref === link?.id)?.at
      const p = nameNow(n.path, at ?? 0)
      const c = chatOf(s.chatId)
      if (p) studied.set(p, { at, origin: !c || c.shared ? { kind: 'study', label: '', shared: true } : c.unsure ? { kind: 'study', label: '', unsure: true } : { kind: 'study', label: s.topic, studyId: s.id, chatId: s.chatId } })
    }
  }

  const seen = new Map<string, { at: number; you: boolean }>()
  for (const [at, mark, p, , by] of marks) {
    if (mark !== 'a') continue
    const cur = nameNow(p, at)
    if (cur && !seen.has(cur)) seen.set(cur, { at, you: by === 'you' })
  }
  // Many files that appeared within moments were brought in, whoever was watching.
  const brought = together([...seen.values()].map((s) => s.at))
  // The same for files changed within moments: a script or a sync, not someone writing.
  const swept = together(notes.map((n) => n.mtime))

  const edits = new Map<string, { at: number; you: boolean }[]>()
  for (const [at, mark, p, , by] of marks) {
    const cur = mark === 'e' ? nameNow(p, at) : null
    if (cur) (edits.get(cur) ?? edits.set(cur, []).get(cur)!).push({ at, you: by === 'you' })
  }

  const out: TimeNote[] = []
  const events: TimeEvent[] = []
  const title = new Map(notes.map((n) => [n.rel, n.title]))
  for (const n of notes) {
    const st = studied.get(n.rel)
    const sv = saved.get(n.rel) || []
    const sn = seen.get(n.rel)
    // An agent's save is where the note comes from when the file began at that moment, unless the note gives an earlier
    // day: then the agent added to it. Writing a file anew also makes it begin anew, so only the record, or the day the
    // note gives, proves that the save made it. Without that proof its day is "on or before".
    const began = Math.min(...[n.birth, n.mtime, sn?.at ?? Infinity].filter((t) => t > 0))
    const own = sv[0] && writtenOn({ title: n.title, props: n.props, mtime: n.mtime, birth: n.birth }, now)
    const states = own && (own.from === 'note' || own.from === 'name') ? own.day! : undefined
    const start = sv[0] && Math.abs(sv[0].at - began) <= SAME && !(states && states < dayOf(sv[0].at)) ? sv[0] : undefined
    const made = start && (states === dayOf(start.at) || (sn && Math.abs(sn.at - start.at) <= SAME)) ? start.at : undefined
    const appeared = st?.at ?? made ?? (sn && !within(brought, sn.at) ? sn.at : undefined)
    const skill = n.props.type === 'study' && n.props.ensemble_skill ? n.props.ensemble_skill : ''
    // A study's note says its day in its text.
    const told = skill ? /^Saved on (\d{4}-\d{2}-\d{2}) · /m.exec(n.text)?.[1] : undefined
    const w = writtenOn({ title: n.title, props: told && !readDate(n.props.created) ? { ...n.props, created: told } : n.props, mtime: n.mtime, birth: n.birth, seen: appeared, there: Math.min(sv[0]?.at ?? Infinity, book?.notes[n.rel]?.[3] ?? Infinity) }, now)
    const origin: TimeOrigin | undefined =
      st?.origin ?? (skill ? { kind: 'study', label: skillTitle(skill) } : undefined) ?? start?.origin ?? (sn?.you ? { kind: 'you', label: '' } : n.props.author ? { kind: 'outside', label: '', who: n.props.author.replace(/^\[\[|\]\]$/g, '').slice(0, 60) } : undefined)
    out.push({ path: n.rel, title: n.title, ...w, ...(origin ? { origin } : {}) })

    const changes = new Map<string, TimeEvent>()
    const changed = (day: string, at: number | undefined, from: TimeEvent['from'], o?: TimeOrigin): void => {
      if (w.day && day <= w.day && !(day === w.day && from === 'seen' && at !== undefined && w.at !== undefined && at - w.at > SAME)) return
      const had = changes.get(day)
      if (!had) changes.set(day, { day, at, kind: 'changed', path: n.rel, title: n.title, from, origin: o })
      else if (o && !had.origin) had.origin = o
    }
    for (const s of sv) if (s !== start) changed(dayOf(s.at), s.at, 'seen', s.origin)
    for (const e of edits.get(n.rel) || []) changed(dayOf(e.at), e.at, 'seen', e.you ? { kind: 'you', label: '' } : undefined)
    const said = updatedOn(n.props, now)
    if (said) changed(said.day, said.at, 'note')
    if (n.mtime <= now && !within(swept, n.mtime)) changed(dayOf(n.mtime), n.mtime, 'by')
    events.push(...changes.values())
  }
  const bulk = markBulk(out)

  const linked = new Map(notes.map((n) => [n.rel, n.resolved]))
  const pairs = new Set<string>()
  const plain = (p: string): string => path.posix.basename(p).replace(/\.md$/i, '')
  const link = (kind: 'linked' | 'unlinked', at: number, from: string, to: string, origin?: TimeOrigin): void => {
    const [a, b] = [nameNow(from, at), nameNow(to, at)]
    if (a && b && kind === 'linked') pairs.add(`${a}\n${b}`)
    const source = a ?? lastName(from, at)
    events.push({ day: dayOf(at), at, kind, path: source, title: title.get(source) ?? plain(source), to: b ?? lastName(to, at), from: 'seen', ...(a ? {} : { dead: true }), ...(b ? {} : { toDead: true }), origin })
  }
  // Everything that was seen is told: a link taken out and put back is there from the last time on (time/model.ts).
  for (const [at, mark, p, x, by] of marks) if (mark === 'l' && x) link('linked', at, p, x, by === 'you' ? { kind: 'you', label: '' } : undefined)
  for (const b of batches(lib.root)) {
    const [from, to] = [nameNow(b.source, b.at), nameNow(b.target, b.at)]
    if (b.at <= now && from && to && linked.get(from)?.has(to) && !pairs.has(`${from}\n${to}`)) link('linked', b.at, b.source, b.target, { kind: 'you', label: '' })
  }
  // The days on which notes were there that are gone now. A note that went and came back, under its own name or another
  // one with the same first day, is one note: its days are counted once, and that the two are one is not certain.
  const past: CortexTime['past'] = []
  let mixed = ''
  {
    const dayNow = new Map(out.map((n) => [n.path, n.day]))
    // The record is in the order of the looks, which file times and a clock that was changed are not. A note whose end is
    // dated later than this clock says was there on all the days before.
    const every = book?.events ?? []
    type Arrival = { nr: number; day: string; used?: true }
    const ended = new Map<string, { nr: number; day?: string }[]>()
    every.forEach(([, mark, p, x], nr) => mark === 'g' && (ended.get(p) ?? ended.set(p, []).get(p)!).push({ nr, day: x }))
    const [byPath, byDay] = [new Map<string, Arrival[]>(), new Map<string, Arrival[]>()]
    for (const [nr, [at, mark, p]] of every.entries()) {
      if (mark !== 'a' && mark !== 'o') continue
      const day = (ended.get(lastName(p, at)) ?? []).find((e) => e.nr > nr)?.day ?? dayNow.get(nameNow(p, at) ?? '')
      if (!day) continue
      const a: Arrival = { nr, day }
      ;(byPath.get(p) ?? byPath.set(p, []).get(p)!).push(a)
      ;(byDay.get(day) ?? byDay.set(day, []).get(day)!).push(a)
    }
    for (const [nr, [at, mark, p, x, y]] of every.entries()) {
      if (mark !== 'g' || !x || x < EARLIEST) continue
      const until = dayOf(Math.min(at, now))
      const later = (a: Arrival): boolean => !a.used && a.nr > nr && a.day < until
      const again = y ? undefined : byPath.get(p)?.find(later) ?? byDay.get(x)?.find(later)
      if (again) again.used = true
      const other = y ?? again?.day
      const to = other && other < until ? other : until
      if (x < to) past.push({ from: x, to })
      // Also when both give the same day: a note that went and another that came may simply share it.
      if (other && until > mixed) mixed = until
    }
  }
  // Notes the record holds that are neither here nor known to be deleted: a drive or a folder that is away, most likely.
  // The days before count them all the same.
  const here = new Set(notes.map((n) => n.rel))
  let away = 0
  for (const [p, n] of Object.entries(book?.notes ?? {})) {
    if (here.has(p)) continue
    away++
    const day = firstDay(n)
    // One that may be a note that came meanwhile, in another folder, is counted once.
    const other = book?.away?.[p]?.[1]
    const to = other && other < dayOf(now) ? other : dayOf(now)
    if (day >= EARLIEST && day < to) past.push({ from: day, to })
  }
  // Changes to notes that are gone, once a day each.
  const told = new Set<string>()
  for (const [at, mark, p] of marks) {
    if (mark !== 'e' || nameNow(p, at)) continue
    const was = lastName(p, at)
    const key = `${dayOf(at)}\n${was}`
    if (!told.has(key)) events.push({ day: dayOf(at), at, kind: 'changed', path: was, title: plain(was), from: 'seen', dead: true })
    told.add(key)
  }
  for (const [at, mark, p, x] of marks) {
    if (mark === 'g') {
      events.push({ day: dayOf(at), at, kind: 'gone', path: p, title: plain(p), from: 'seen' })
    } else if (mark === 'm' && x) {
      const cur = nameNow(p, at + 1)
      if (cur) events.push({ day: dayOf(at), at, kind: 'moved', path: cur, title: title.get(cur)!, was: x, from: 'seen' })
    } else if (mark === 'u' && x) link('unlinked', at, p, x)
  }
  events.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.at || 0) - (b.at || 0)))
  const today = dayOf(now)
  let first = today
  for (const n of out) if (n.day && n.day < first) first = n.day
  for (const e of events) if (e.day < first) first = e.day
  for (const p of past) if (p.from < first) first = p.from
  const later = (book?.events.length ?? 0) - marks.length
  return {
    library: lib.name,
    today,
    first,
    since: book ? dayOf(book.since) : null,
    notes: out,
    events,
    bulk,
    past,
    ...(mixed ? { mixed } : {}),
    ...(away ? { away } : {}),
    ...(book?.hurt ? { hurt: dayOf(Math.min(book.hurt, now)) } : {}),
    ...(book?.cut ? { cut: dayOf(Math.min(book.cut, now)) } : {}),
    ...(later ? { later } : {}),
    chats: k.chats,
  }
}
const safeReal = (p: string): string => {
  try {
    return fs.realpathSync(p).toLowerCase()
  } catch {
    return path.resolve(p).toLowerCase()
  }
}

/** Only what one note's story needs. */
export function aroundNote(t: CortexTime, rel: string): CortexTime {
  // What happened to an older note of the same name, deleted since, is not this one's story.
  const events = t.events.filter((e) => (e.path === rel && !e.dead && e.kind !== 'gone') || (e.kind === 'linked' && e.to === rel && !e.toDead))
  const near = new Set([rel, ...events.flatMap((e) => [e.dead ? '' : e.path, e.toDead ? '' : e.to || ''])])
  return { ...t, events, past: [], notes: t.notes.filter((n) => near.has(n.path)) }
}

const books = new WeakMap<Library, { book: TimeBook; saves: ChatSaves }>()
/** Starts keeping the record for a library, once. */
export function keepTime(lib: Library, dir: string): void {
  if (!books.has(lib)) books.set(lib, { book: new TimeBook(lib, dir), saves: new ChatSaves(lib.root, dir) })
}

export function timeApi(ctx: { chatsDir?: string; time?: TimeHost }, lib: () => Library | null) {
  // The last answer, for a few seconds: going from note to note asks for the same days again and again.
  let last: { lib: Library; book: Book | null; saves: Saves | null; stamp: string; now: number; until: number; time: CortexTime } | null = null
  return {
    /**
     * When everything in the library was written, changed and linked. At once with what is known; `chats: true` looks
     * through the chats first, which can take a while the first time. `note`: only what that note's story needs.
     */
    cortexTime: async (opts?: { chats?: boolean; note?: string }): Promise<CortexTime | null> => {
      const l = lib()
      if (!l) return null
      l.refresh()
      const own = books.get(l)
      const saves = opts?.chats && ctx.chatsDir && own ? await own.saves.read(ctx.chatsDir).catch(() => null) : own?.saves.kept() ?? null
      const book = own?.book.look() ?? null
      const now = Date.now()
      const stamp = ctx.time ? ctx.time.stamp?.() : ''
      // For a few seconds by a clock nobody can set back, and never past midnight or a clock that was.
      if (!last || stamp === undefined || now < last.now || dayOf(now) !== last.time.today || last.stamp !== stamp || last.lib !== l || last.book !== book || last.saves !== saves || performance.now() > last.until) {
        last = { lib: l, book, saves, stamp: stamp ?? '', now, until: 0, time: timeOf(l, { book, saves, host: ctx.time, now, chats: 'read' }) }
        last.until = performance.now() + 4000
      }
      last.now = now
      const t: CortexTime = { ...last.time, chats: opts?.chats ? 'read' : 'not yet' }
      if (opts?.note === undefined) return t
      const rel = l.resolve(String(opts.note))
      return rel ? aroundNote(t, rel) : null
    },
  }
}
