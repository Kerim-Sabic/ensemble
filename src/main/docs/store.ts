// The documents of one folder, known: a store of its own beside Cortex's notes and never mixed with them, on the same
// tables (src/cortex/store.ts). It can always be made again from the documents, so it may be dropped at any time.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { openDb, type Db } from '../../cortex/store'
import { fold, hashText, words } from '../../cortex/text'
import { hush } from '../code/hush'
import { Inside } from '../code/disk'
import { documents, secret, type Found } from './list'
import type { Eyes } from './see/eyes'
import { pack, PAGES_MAX, Photos, type PhotoOptions, type PhotoState, type Pic } from './see/photos'
import type { PageText } from './see/rows'
import { BYTES_MAX, read } from './read'
import type { Doc, Piece } from './types'
import { Vocabulary } from './words'

/** Raise it when what is read or kept changes: older stores are then made again. */
const MADE = 2
export const DOCS_MAX = 6000
/** Words kept of one document. A longer one is known by its beginning. */
const WORDS_MAX = 3_000_000
const PIECE = 900
const FRESH_MS = 1500

export interface Place { kind: Piece['kind']; n: number; name?: string; page?: number; row?: number; row2?: number; file?: string }
export interface Passage extends Place { id: number; doc: number; text: string }
export interface Known { id: number; path: string; title: string; of?: number; from?: string; date?: string; pictures?: number; /** A photo, a scan or a screenshot. */ photo?: 1; /** Scanned pages that wait to be read. */ blank?: number[]; not?: Doc['not'] }
export interface State { docs: number; read: number; todo: number; unread: number; pictures: number; cut: boolean; source: number; at: number; ms: number; /** Pictures and scanned pages, where they can be read at all. */ photos?: PhotoState }

/** Words that open something, in the languages the app knows best: `hush` knows the English ones. */
const OPENS = /((?:passwort|kennwort|zugangscode|zugangsdaten|pin|puk|tan|losung)[ \t]{0,4}(?::|=|lautet|ist)[ \t]{0,4})([^\s,;]{3,80})/giu
export const quiet = (s: string): string => hush(s, true).replace(OPENS, (all, a: string, b: string) => a + ' '.repeat(b.length))

/** A text in stretches short enough to quote, cut where a paragraph or a sentence ends. */
export function cut(p: Piece): string[] {
  if (p.kind === 'sheet' || p.text.length <= PIECE * 1.3) return [p.text]
  const out: string[] = []
  let now = ''
  const add = (s: string, by: string): void => { if (now && now.length + s.length > PIECE) { out.push(now); now = s } else now = now ? now + by + s : s }
  for (const para of p.text.split(/\n{2,}/)) {
    if (para.length <= PIECE * 1.3) { add(para, '\n\n'); continue }
    for (const s of para.split(/(?<=[.!?;:])\s+|\n/)) for (let i = 0; i < s.length; i += 1500) add(s.slice(i, i + 1500), ' ')
  }
  if (now) out.push(now)
  // A last scrap says more together with what stands before it.
  if (out.length > 1 && out[out.length - 1].length < 120) out.push(out.splice(-2).join('\n\n'))
  return out
}

/** The bytes of a document, when it still is a plain file of this folder and may be read. */
export function bytesOf(root: string, rel: string): Buffer | null {
  if (secret(rel)) return null
  const st = new Inside(root).look(rel)
  if (!st || st.size > BYTES_MAX) return null
  try { return fs.readFileSync(path.join(root, rel)) } catch { return null }
}

export const idOf = (root: string): string => createHash('sha256').update(process.platform === 'linux' ? root : root.toLowerCase()).digest('hex').slice(0, 24)

const letters = (s: string): number => s.match(/[\p{L}\p{N}]/gu)?.length || 0
const wait = (ms: number): Promise<void> => new Promise((done) => (ms ? setTimeout(done, ms) : setImmediate(done)))

export class Store {
  readonly db: Db
  readonly file: string
  private looked = 0
  private looking: Promise<void> | null = null
  private vocab: Vocabulary | null = null
  private shut = false
  /** Somebody waits for an answer: then it goes on at full pace. */
  hurry = 0
  used = Date.now()
  state: State = { docs: 0, read: 0, todo: 0, unread: 0, pictures: 0, cut: false, source: 0, at: 0, ms: 0 }
  found: Found | null = null
  readonly photos: Photos | null
  /** What was handed over last from a picture or a scanned page, and what of it counts: the window marks that much and not the whole page. */
  private picked = new Map<string, { all: number; marks: string }>()

  constructor(readonly root: string, dir: string, private opts: PhotoOptions & { eyes?: Eyes } = {}) {
    this.file = `${idOf(root)}.sqlite`
    this.db = this.open(dir)
    this.photos = opts.eyes ? new Photos(this, opts.eyes, { ...opts, tell: () => this.tell() }) : null
  }

  get closed(): boolean { return this.shut }
  full(rel: string): string { return path.join(this.root, rel) }
  private tell(): void {
    if (this.photos) this.state = { ...this.state, photos: this.photos.state }
    this.opts.tell?.()
  }

  private open(dir: string): Db {
    try { return this.ready(openDb(dir, undefined, false, this.file)) } catch {
      // Broken, or from another time: the documents are still there.
      for (const end of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, this.file + end), { force: true })
      return this.ready(openDb(dir, undefined, false, this.file))
    }
  }
  private ready(db: Db): Db {
    db.exec("create table if not exists places(id integer primary key, place text not null); create virtual table if not exists vocab using fts5vocab('fts', 'row')")
    Photos.ready(db)
    const get = db.prepare<[string], string>('select value from meta where key = ?').pluck(), set = db.prepare('insert into meta(key, value) values (?, ?) on conflict(key) do update set value = excluded.value')
    if (get.get('made') !== String(MADE)) {
      db.exec('delete from fts; delete from chunks; delete from notes; delete from places')
      Photos.clear(db)
      set.run('made', String(MADE))
    }
    set.run('root', this.root)
    return db
  }

  /** Brings the store up to the folder: new and changed files only. Several askers share one look. */
  look(force = false, listed?: Found | null): Promise<void> {
    if (!force && !this.looking && Date.now() - this.looked < FRESH_MS) return Promise.resolve()
    return (this.looking ??= this.lookNow(listed).finally(() => { this.looking = null }))
  }

  private async lookNow(listed?: Found | null): Promise<void> {
    const start = performance.now()
    const found = listed === undefined ? await documents(this.root) : listed
    if (this.closed) return
    this.found = found
    this.looked = Date.now()
    if (!found) return
    const inside = new Inside(this.root)
    // With a program in it, a folder's notes and pages belong to the program, and are found with the code.
    const names = [...found.papers, ...(found.source ? [] : found.plain)]
    let files = names.flatMap((p) => { const st = inside.look(p); return st ? [{ p, ...st }] : [] })
    const over = files.length > DOCS_MAX
    if (over) files = files.sort((a, b) => b.time - a.time).slice(0, DOCS_MAX)
    const have = new Map(this.db.prepare<[], { id: number; path: string; size: number; mtime: number }>('select id, path, size, mtime from notes').all().map((r) => [r.path, r]))
    const pics = this.photos && !found.source ? Photos.pick(found.pictures.flatMap((p): Pic[] => { const st = inside.look(p); return st ? [{ p, ...st }] : [] })) : []
    const there = new Set([...files, ...pics].map((f) => f.p))
    // Read once and still there: that stays, also when nothing can read them at the moment.
    if (!this.photos && !found.source) for (const p of found.pictures) there.add(p)
    const gone = [...have.values()].filter((r) => !there.has(r.path))
    if (gone.length) this.db.transaction(() => { for (const r of gone) this.drop(r.id) })()
    const todo = files.filter((f) => { const r = have.get(f.p); return !r || r.size !== f.size || r.mtime !== f.time })
    this.state = { ...this.state, docs: files.length, read: files.length - todo.length, todo: todo.length, unread: found.unread.length, cut: found.cut || over, source: found.source }
    this.tell()
    let since = performance.now(), told = since
    for (const f of todo) {
      if (this.closed) return
      this.take(f.p, f.size, f.time)
      this.state = { ...this.state, read: this.state.read + 1, todo: this.state.todo - 1 }
      const now = performance.now()
      if (now - since > 25) {
        // The computer has other things to do: this waits, unless somebody waits for it.
        for (let n = 0; !this.hurry && !this.closed && n < 240 && (this.opts.busy?.() ?? 0) > 0.85; n++) await wait(500)
        await wait(0)
        since = performance.now()
      }
      if (now - told > 500) { told = now; this.tell() }
    }
    if (gone.length || todo.length) this.vocab = null
    if (todo.length > 50) this.db.exec("insert into fts(fts) values ('optimize'); pragma wal_checkpoint(truncate)")
    const n = this.db.prepare<[], { p: number }>("select count(*) as p from notes where json_extract(props, '$.not') = 'picture' and json_extract(props, '$.photo') is null").get()
    this.photos?.gather(pics)
    this.looked = Date.now()
    this.state = { ...this.state, pictures: n?.p || 0, at: Date.now(), ms: Math.round(performance.now() - start) }
    this.tell()
    void this.photos?.run().then(() => { if (!this.shut) this.tell() })
  }

  private drop(id: number): void {
    for (const c of this.db.prepare<[number], number>('select id from chunks where note_id = ?').pluck().all(id)) { this.db.prepare('delete from fts where rowid = ?').run(c); this.db.prepare('delete from places where id = ?').run(c) }
    this.db.prepare('delete from seen where note_id = ?').run(id)
    this.db.prepare('delete from chunks where note_id = ?').run(id)
    this.db.prepare('delete from notes where id = ?').run(id)
  }

  private take(rel: string, size: number, time: number): void {
    const b = size > BYTES_MAX ? null : bytesOf(this.root, rel)
    const d: Doc = size > BYTES_MAX ? { title: '', pieces: [], not: 'large' } : b ? read(rel, b) : { title: '', pieces: [], not: 'broken' }
    const title = quiet(d.title).replace(/\s+/g, ' ').trim().slice(0, 300)
    const blank = d.blank?.slice(0, PAGES_MAX)
    this.db.transaction(() => {
      const id = this.enter(rel, size, time, title, { of: d.of, from: d.from, date: d.date, pictures: d.pictures, not: d.not, ...(blank ? { blank, scan: blank.length } : {}) })
      // A document that cannot be read is still found by its name.
      this.add(id, rel, title, [d.from, d.date].filter(Boolean).join(' '), d.pieces.length ? d.pieces : [{ kind: 'part', n: 0, text: '' }])
    })()
  }

  private enter(rel: string, size: number, time: number, title: string, props: object): number {
    const base = rel.slice(rel.lastIndexOf('/') + 1), stemOf = base.replace(/\.\w+$/, ''), { db } = this
    const old = db.prepare<[string], number>('select id from notes where path = ?').pluck().get(rel)
    if (old !== undefined) this.drop(old)
    return Number(db.prepare('insert into notes(path, lpath, base, title, folder, props, mtime, size, hash) values (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(rel, rel.toLowerCase(), stemOf.toLowerCase(), title, rel.slice(0, Math.max(0, rel.lastIndexOf('/'))), JSON.stringify(props), time, size, '').lastInsertRowid)
  }

  private add(id: number, rel: string, title: string, about: string, pieces: Piece[], ord = 0): void {
    const { db } = this
    const named = fold(rel.replace(/\.\w+$/, '').replace(/[\\/_\-.]+/g, ' ').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))
    let left = WORDS_MAX
    for (const p of pieces) {
      if (left <= 0) break
      const { text: all, ...place } = p
      for (const part of cut({ ...p, text: quiet(all) })) {
        left -= part.length
        const c = Number(db.prepare('insert into chunks(note_id, ord, heading, line, text, thash) values (?, ?, ?, ?, ?, ?)').run(id, ord++, p.name || '', p.n, part, hashText(part)).lastInsertRowid)
        db.prepare('insert into places(id, place) values (?, ?)').run(c, JSON.stringify(place))
        db.prepare('insert into fts(rowid, title, aliases, headings, path, body) values (?, ?, ?, ?, ?, ?)').run(c, fold(title), fold(about), fold([p.name, p.file].filter(Boolean).join(' ')), named, fold(part))
      }
    }
  }

  /** What the text recognition read on a picture, or on one page of a scan. Without words it is only remembered, so that nobody looks at it again. */
  keepSeen(t: Pic & { note?: number; page?: number }, seen: { page: PageText; w: number; h: number } | null, not?: Doc['not']): void {
    const { db } = this
    const title = seen ? quiet(seen.page.title).replace(/\s+/g, ' ').trim().slice(0, 300) : ''
    const keep = (id: number, n: number, piece: Piece, name: string, ord: number): void => {
      const { page, w, h } = seen!
      const p = pack(page.words, page.ends, page.text, quiet(page.text))
      db.prepare('insert or replace into seen(note_id, page, w, h, words, at) values (?, ?, ?, ?, ?, ?)').run(id, n, w, h, p.words, p.at)
      this.add(id, t.p, name, '', [piece], ord)
    }
    db.transaction(() => {
      if (!t.page) {
        const id = this.enter(t.p, t.size, t.time, title, { photo: 1, ...(seen ? {} : { not: not || 'picture' }) })
        if (seen) keep(id, 0, { kind: 'picture', n: 1, text: seen.page.text }, title, 0)
        return
      }
      const r = db.prepare<[string, number, number], { id: number; title: string; props: string }>('select id, title, props from notes where path = ? and size = ? and mtime = ?').get(t.p, t.size, t.time)
      if (!r) return
      const props = JSON.parse(r.props) as Known & { scan: number }
      // A file that opens for nobody is not tried page by page.
      props.blank = not === 'locked' || not === 'large' ? [] : (props.blank || []).filter((n) => n !== t.page)
      if (seen) {
        if (props.not === 'picture') {
          delete props.not
          // Until now it was known by its name alone.
          for (const c of db.prepare<[number], number>("select id from chunks where note_id = ? and text = ''").pluck().all(r.id)) { db.prepare('delete from fts where rowid = ?').run(c); db.prepare('delete from places where id = ?').run(c); db.prepare('delete from chunks where id = ?').run(c) }
        }
        const ord = Number(db.prepare('select coalesce(max(ord), -1) + 1 from chunks where note_id = ?').pluck().get(r.id))
        keep(r.id, t.page, { kind: 'page', n: t.page, text: seen.page.text }, r.title || title, ord)
      }
      db.prepare('update notes set props = ?, title = ? where id = ?').run(JSON.stringify(props), r.title || title, r.id)
    })()
    if (seen) this.vocab = null
  }

  pick(p: Passage & { marks: string[] }, rel: string): void {
    if (p.kind !== 'picture' && p.kind !== 'page') return
    const key = `${rel.toLowerCase()}#${p.kind === 'page' ? p.n : 0}`
    this.picked.delete(key)
    this.picked.set(key, { all: letters(p.text), marks: p.marks.join('\n') })
    if (this.picked.size > 200) this.picked.delete(this.picked.keys().next().value!)
  }
  /** The words to mark there: those that were asked for, or what counts of a whole passage. */
  toMark(rel: string, page: number, words: string): string {
    const p = this.picked.get(`${rel.toLowerCase()}#${page}`), n = letters(words)
    return p && n > letters(p.marks) && n > Math.min(p.all, 900) * 0.6 ? p.marks : words
  }

  words(): Vocabulary {
    return (this.vocab ??= new Vocabulary(this.db.prepare<[], { term: string; doc: number }>('select term, doc from vocab').iterate()))
  }

  known(id: number): Known {
    const r = this.db.prepare<[number], { id: number; path: string; title: string; props: string }>('select id, path, title, props from notes where id = ?').get(id)!
    return { id: r.id, path: r.path, title: r.title, ...(JSON.parse(r.props) as object) }
  }

  /** A page whose words were read off a picture. */
  isScan(doc: number, page: number): boolean { return this.db.prepare<[number, number], number>('select 1 from seen where note_id = ? and page = ?').pluck().get(doc, page) === 1 }

  /** Whether a page of a known PDF is still to be read off its picture. Undefined: the file is not known yet. */
  isScanned(rel: string, page: number): boolean | undefined {
    const r = this.db.prepare<[string], { blank: string | null }>("select json_extract(props, '$.blank') as blank from notes where lpath = ?").get(rel.toLowerCase())
    return r && (JSON.parse(r.blank || '[]') as number[]).includes(page)
  }

  passage(id: number): Passage {
    const r = this.db.prepare<[number], { note_id: number; text: string; place: string }>('select c.note_id, c.text, p.place from chunks c join places p on p.id = c.id where c.id = ?').get(id)!
    return { ...(JSON.parse(r.place) as Place), id, doc: r.note_id, text: r.text }
  }

  /** One document, all of it, in its order. Its path may be written in other capitals. */
  passages(rel: string): { doc: Known; list: Passage[] } | null {
    const id = this.db.prepare<[string, string], number>('select id from notes where path = ? or lpath = ? limit 1').pluck().get(rel, rel.toLowerCase())
    if (id === undefined) return null
    const rows = this.db.prepare<[number], number>('select id from chunks where note_id = ? order by ord').pluck().all(id)
    const doc = this.known(id), list = rows.map((c) => this.passage(c))
    // Scanned pages were read later than the others: they stand where they belong.
    return { doc, list: doc.blank ? list.sort((a, b) => a.n - b.n) : list }
  }

  /** Documents that are there and cannot be read, with why. Pictures without words are no news; scans that wait are counted elsewhere. */
  silent(most = 40): { path: string; not: string }[] {
    return this.db.prepare<[number, number], { path: string; not: string }>("select path, json_extract(props, '$.not') as \"not\" from notes where json_extract(props, '$.not') is not null and not (json_extract(props, '$.not') = 'picture' and (json_extract(props, '$.photo') is not null or (? = 1 and ifnull(json_array_length(props, '$.blank'), 0) > 0))) order by path limit ?").all(this.photos && !this.photos.state.none ? 1 : 0, most)
  }

  close(): void {
    this.shut = true
    try { this.db.close() } catch { /* closed */ }
  }
}

/** Stores of folders nobody has asked about for two months, and the oldest beyond a limit. */
export function prune(dir: string, days = 60, most = 1_500_000_000): void {
  let files: { f: string; at: number; size: number }[] = []
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.sqlite')).map((f) => { const st = fs.statSync(path.join(dir, f)); return { f, at: st.mtimeMs, size: st.size } }) } catch { return }
  let sum = 0
  for (const x of files.sort((a, b) => b.at - a.at)) {
    sum += x.size
    if (sum <= most && Date.now() - x.at < days * 86_400_000) continue
    for (const end of ['', '-wal', '-shm']) try { fs.rmSync(path.join(dir, x.f + end), { force: true }) } catch { /* in use */ }
  }
}
export { words }
