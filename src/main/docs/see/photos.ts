// The pictures of one folder and the scanned pages of its PDFs: which are still to be read, in what order and at what
// pace, and what is kept of them. Their words go where the words of the other documents are, so they are found like
// those; where each word stands on the picture is kept beside them (`seen`), for the mark.
import type { Store } from '../store'
import type { Eyes, NoWords } from './eyes'
import { Tongues, type Lack } from './langs'
import { pageText, placeIn, type Word } from './rows'

/** Pictures known of one folder: the newest. Scanned pages of one PDF. */
export const PHOTOS_MAX = 3000, PAGES_MAX = 300
/** Read in one minute while nobody waits. */
const A_MINUTE = 90
/** Smaller than this it is an icon. */
const TINY = 2500
/** Pages of one PDF that come before other pictures. */
const FIRST = 20
/** Named by a camera, not by a person: those come last. */
const CAMERA = /(?:^|\/)(?:img|dscn?|dscf|pxl|mvi|gopr|dji|p\d{3}|sam|photo|image|\d{8})[-_ ]?\d[^/]*$/i

export interface PhotoState {
  /** Pictures and scanned pages, how many of them are read, and how many pictures have words. */
  all: number
  read: number
  words: number
  /** Not on this computer but in the cloud: left there. */
  away: number
  /** This computer has no text recognition. */
  none?: true
  /** Why it is not going on at the moment. */
  rests?: 'battery' | 'busy'
  lack?: Lack
}
export interface Pic { p: string; size: number; time: number }
interface Todo extends Pic { note?: number; page?: number; rank: number; again?: true }

const TABLE = 'create table if not exists seen(note_id integer not null, page integer not null, w integer not null, h integer not null, words text not null, at blob not null, primary key(note_id, page)) without rowid'
const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms) })
const keyOf = (t: Todo): string => `${t.p}|${t.page || 0}|${t.size}|${t.time}`

export interface PhotoOptions { busy?(): number; battery?(): boolean; tell?(): void; /** Only for checks. */ perMinute?: number; stepMs?: number }

export class Photos {
  private queue: Todo[] = []
  private going: Promise<void> | null = null
  private now = ''
  private away = new Set<string>()
  private fell = new Set<string>()
  private minute = { at: 0, n: 0 }
  private tongues = new Tongues()
  private known = false
  state: PhotoState = { all: 0, read: 0, words: 0, away: 0 }

  constructor(private store: Store, private eyes: Eyes, private o: PhotoOptions) {}

  static ready(db: Store['db']): void { db.exec(TABLE) }
  /** Everything read of pictures goes: what is kept of them has changed. */
  static clear(db: Store['db']): void { db.exec('delete from seen') }

  /** Which of the folder's pictures it goes by. */
  static pick(all: Pic[]): Pic[] { return all.length > PHOTOS_MAX ? all.sort((a, b) => b.time - a.time).slice(0, PHOTOS_MAX) : all }

  get langs(): string[] { return this.eyes.langs }
  /** Being read, or waiting to be. */
  get left(): number { return this.state.none ? 0 : this.queue.length + (this.now ? 1 : 0) }

  /** What there is now, after a look at the folder. */
  gather(pics: Pic[]): void {
    const { db } = this.store
    const have = new Map(db.prepare<[], { path: string; size: number; mtime: number }>("select path, size, mtime from notes where json_extract(props, '$.photo') = 1").all().map((r) => [r.path, r]))
    const todo: Todo[] = pics.filter((f) => { const r = have.get(f.p); return (!r || r.size !== f.size || r.mtime !== f.time) && !this.away.has(f.p) }).map((f) => ({ ...f, rank: CAMERA.test(f.p) ? 2 : 1 }))
    let pages = 0
    for (const r of db.prepare<[], { id: number; path: string; size: number; mtime: number; blank: string; scan: number }>("select id, path, size, mtime, json_extract(props, '$.blank') as blank, json_extract(props, '$.scan') as scan from notes where json_extract(props, '$.scan') is not null").all()) {
      pages += r.scan
      const blank = JSON.parse(r.blank || '[]') as number[]
      if (!this.away.has(r.path)) blank.forEach((page, i) => todo.push({ p: r.path, size: r.size, time: r.mtime, note: r.id, page, rank: r.scan - blank.length + i < FIRST ? 1 : 3 }))
    }
    this.queue = todo.filter((t) => keyOf(t) !== this.now).sort((a, b) => a.rank - b.rank || b.time - a.time || (a.p < b.p ? -1 : a.p > b.p ? 1 : (a.page || 0) - (b.page || 0)))
    this.state = { ...this.state, all: pics.length + pages, away: pics.filter((f) => this.away.has(f.p)).length }
    this.count()
  }

  private count(): void {
    const words = Number(this.store.db.prepare("select count(*) from notes where json_extract(props, '$.photo') = 1 and json_extract(props, '$.not') is null").pluck().get()) || 0
    this.state = { ...this.state, words, read: Math.max(0, this.state.all - this.left - this.state.away) }
  }

  /** One of them before all others: the person has opened it. */
  async first(rel: string, page: number | undefined, ms: number): Promise<void> {
    const i = this.queue.findIndex((t) => t.p.toLowerCase() === rel.toLowerCase() && t.page === page)
    if (i < 0) return
    const [t] = this.queue.splice(i, 1), key = keyOf(t), until = Date.now() + ms
    this.queue.unshift(t)
    this.store.hurry++
    try { void this.run(); while (Date.now() < until && !this.store.closed && !this.state.none && (this.now === key || this.queue.some((x) => keyOf(x) === key && !x.again))) await wait(30) } finally { this.store.hurry-- }
  }

  /** Reads what is left. Several askers share one run. */
  run(): Promise<void> {
    if (!this.queue.length || this.state.none) return this.going ?? Promise.resolve()
    return (this.going ??= this.go().finally(() => { this.going = null; this.now = '' }))
  }

  private async go(): Promise<void> {
    if (!(await this.eyes.open())) {
      if (!this.eyes.able && !this.store.closed) this.state = { ...this.state, none: true }
      return
    }
    if (!this.known) {
      this.known = true
      for (const w of this.store.db.prepare<[], string>('select words from seen order by note_id desc limit 400').pluck().all()) this.tongues.hear(w)
    }
    let told = 0
    while (!this.store.closed) {
      await this.quiet()
      const t = this.queue.shift()
      if (!t || this.store.closed) break
      this.now = keyOf(t)
      const small = !t.page && t.size < TINY
      const a = small ? { w: 0, h: 0, words: [] } : await this.eyes.read(this.store.full(t.p), t.page)
      if (this.store.closed) return
      if (a.no) {
        if (a.no === 'none') { this.queue.unshift(t); this.now = ''; this.state = { ...this.state, none: true }; return }
        if (a.no === 'away') { this.away.add(t.p); this.queue = this.queue.filter((x) => x.p !== t.p); this.state.away++ }
        // It took the helper with it: once more at the end, and then no more.
        else if (a.no === 'broken' && !this.fell.has(this.now)) { this.fell.add(this.now); this.queue.push({ ...t, again: true }) }
        else this.keep(t, null, a.no)
      } else this.keep(t, a, undefined)
      this.now = ''
      this.minute.n++
      this.count()
      if (Date.now() - told > 500 || !this.queue.length) { told = Date.now(); this.state = { ...this.state, lack: this.tongues.lack(this.eyes.langs) }; this.o.tell?.() }
    }
  }

  /** Nobody waits: then it goes gently, not on battery, and not while the computer is busy. */
  private async quiet(): Promise<void> {
    const step = this.o.stepMs ?? 1000
    for (let n = 0; !this.store.closed && !this.store.hurry; n++) {
      const now = Date.now()
      if (now - this.minute.at > 60_000) this.minute = { at: now, n: 0 }
      const rests = this.o.battery?.() ? 'battery' as const : (this.o.busy?.() ?? 0) > 0.85 && n * step < 120_000 ? 'busy' as const : undefined
      if (rests !== this.state.rests) { this.state = { ...this.state, rests }; this.o.tell?.() }
      if (!rests && this.minute.n < (this.o.perMinute ?? A_MINUTE)) return
      await wait(step)
    }
    if (this.state.rests) this.state = { ...this.state, rests: undefined }
  }

  private keep(t: Todo, seen: { w: number; h: number; words: Word[] } | null, not?: NoWords): void {
    const page = seen?.words.length ? pageText(seen.words, seen.w, seen.h) : null
    const said = page && /[\p{L}\p{N}]{2}/u.test(page.text) ? { page, w: seen!.w, h: seen!.h } : null
    if (said) this.tongues.hear(said.page.words.map((w) => w.t).join(' '))
    this.store.keepSeen(t, said, not === 'none' || not === 'away' ? undefined : not)
  }
}

// ───────────── the words with their places, as they are kept ─────────────

/** The words of a page: a space between them, a line end between its rows. What was blanked in the text is blanked here. */
export function pack(words: Word[], ends: number[], text: string, quiet: string): { words: string; at: Buffer } {
  const at = Buffer.alloc(words.length * 16), last = new Set(ends)
  let from = 0, out = ''
  words.forEach((w, i) => {
    w.q.forEach((x, k) => at.writeUInt16LE(Math.round(Math.max(0, Math.min(1, x)) * 65535), i * 16 + k * 2))
    const p = text.indexOf(w.t, from)
    if (p >= 0) from = p + w.t.length
    const t = p >= 0 && quiet.slice(p, from) !== w.t ? '·' : w.t
    out += t.replace(/\s+/g, '') + (last.has(i) ? '\n' : ' ')
  })
  return { words: out, at }
}

export function unpack(words: string, at: Uint8Array): { words: Word[]; ends: number[] } {
  const b = Buffer.from(at.buffer, at.byteOffset, at.byteLength), out: Word[] = [], ends: number[] = []
  words.split('\n').forEach((row, l) => {
    const all = row.split(' ').filter(Boolean)
    for (const t of all) { const i = out.length; if (i * 16 + 16 > b.length) return; out.push({ t, l, q: Array.from({ length: 8 }, (_, k) => b.readUInt16LE(i * 16 + k * 2) / 65535) }) }
    if (all.length) ends.push(out.length - 1)
  })
  return { words: out, ends }
}

/** Where some words stand on a picture or page: corners in shares of it, one box for each row they run over. */
export function marksOn(store: Pick<Store, 'db'>, rel: string, page: number, words: string): { w: number; h: number; quads: number[][] } | null {
  const r = store.db.prepare<[string, string, number], { w: number; h: number; words: string; at: Uint8Array }>('select s.w, s.h, s.words, s.at from seen s join notes n on n.id = s.note_id where (n.path = ? or n.lpath = ?) and s.page = ? limit 1').get(rel, rel.toLowerCase(), page)
  if (!r) return null
  const p = unpack(r.words, r.at)
  return { w: r.w, h: r.h, quads: words.trim() ? placeIn(p.words, p.ends, words) : [] }
}
