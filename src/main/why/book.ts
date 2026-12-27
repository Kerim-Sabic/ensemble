// The book of reasons: for each folder, which request every line of the files it changed is from. It is fed from the
// copies the app keeps for going back (src/main/undo) as each request closes, and lies apart from them: when those are
// cleared after their days, this stays. It holds no line of any file, only numbers for them, and what each request was called.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { madeByMachine, wanted } from '../code/skip'
import { realPath } from '../guard'
import { below, FOLDS } from '../safe/lies'
import type { LineRec } from '../undo/line'
import type { RecFile } from '../undo/record'
import { sha, Store } from '../undo/store'
import type { Reason, WhyAnswer, Wish } from '@shared/why'
import { type Changed, follow, type Is, type Lost, type Mark, marksOf, settle, type Unit, unitsOf, type Was } from './lines'

/** A request, as the book has it. */
interface Origin extends Reason { rec?: string; /** A command ran at that time, and names no file: it was most likely that. */ soft?: true; /** Lines it took out of a file on purpose, by their number. */ out?: Record<string, number[]> }
/** One file, and the marks of its lines. They are read out of the book when somebody asks for this file. */
class FileState {
  private raw?: { bytes: Buffer; runs: number[] }
  private list?: Mark[]
  /** `id`: the name of the bytes it was last known by. `by`: the record that left it so. */
  constructor(readonly id: string, marks: Mark[] | { bytes: Buffer; runs: number[] }, readonly by?: string) {
    if (Array.isArray(marks)) this.list = marks
    else this.raw = marks
  }
  get marks(): Mark[] {
    if (!this.list) { this.list = readMarks(this.raw!.bytes, this.raw!.runs); this.raw = undefined }
    return this.list
  }
  /** As it lies on the disk, when nobody has read it: it can go back as it is. */
  get packed(): { bytes: Buffer; runs: number[] } | undefined { return this.raw }
  get size(): number { return this.list ? this.list.length : this.raw!.runs.reduce((n, x, i) => (i % 4 ? n : n + x), 0) }
  /** Which of these lines are in it, without reading the rest out. */
  holds(some: ReadonlySet<number>, found: (k: number) => void): void {
    if (this.list) { for (const m of this.list) if (some.has(m.k)) found(m.k); return }
    const { bytes, runs } = this.raw!
    let at = 0
    for (let i = 0; i < runs.length; i += 4) {
      const step = runs[i + 1] || runs[i + 2] ? 14 : 6
      for (let j = 0; j < runs[i]; j++, at += step) { const k = bytes.readUIntLE(at, 6); if (some.has(k)) found(k) }
    }
  }
}
interface Root { root: string; files: Map<string, FileState>; origins: Origin[]; gone: Map<number, Mark>; seen: Map<string, number>; used: number; dirty?: boolean; /** What requests still under way took away, by whose it was. */ took: Map<string, Lost[]> }
const whose = (o: { chatId: string; row?: string }): string => `${o.chatId}|${o.row || ''}`
/** An edit seen as it was made, while its request is not over. */
interface Seen { chat: string; root: Root; file: string; from?: string | null; to: string | null; text: string | null; by: Origin; words?: string[]; sure: boolean; at: number }

export interface Asked { row?: string; title: string; at: number }
export interface StepIn { chatId: string; root: string; agent: string; asked: Asked; files: { path: string; from?: string | null; to?: string | null; sure: boolean; /** The words the step put in, where it says so. */ words?: string[] }[] }
type UndoRec = LineRec & { root: string; chatId: string }

const MAX_TEXT = 1024 * 1024
/** Lines that went, for when they come back. */
const MOST_GONE = 20_000
const MOST_SEEN = 400
/** Of one folder: about 15 MB at the very most. Beyond it the files nobody changed for longest are forgotten. */
const MOST_LINES = 1_500_000
/** A request that put more lines than this into one file did more than follow a small wish there. */
const MOST_WISH = 30
/** A line shorter than this many letters stands in many places: that it is there again says nothing. */
const SAYS = 8
/** Asked for in the same chat a moment ago: the agent has it before its eyes. */
const FRESH_MS = 6 * 3600e3
/** For looking only: a request that is in no book. */
const NOBODY = 1e9
/** Folders held in memory at a time. */
const HELD = 4
const low = (p: string): string => (FOLDS ? p.toLowerCase() : p)
const slashed = (p: string): string => p.split(path.sep).join('/')
/** Tables too: a row has its reason like any line. */
const known = (file: string): boolean => wanted(file) || wanted(file.replace(/\.(?:csv|tsv|svg|tex|adoc)$/i, '.txt'))
const fine = (file: string, text: string): boolean => text.length <= MAX_TEXT && !text.slice(0, 8000).includes('\0') && !madeByMachine(file, text)

export class Book {
  private roots = new Map<string, Root>()
  private queue: Seen[] = []
  private index: { root: string; name: string }[] | null = null
  /** When commands ran that do not say what they write, by chat. */
  private runs = new Map<string, [number, number][]>()

  constructor(readonly dir: string, private undo: Store) {}

  // ───────────── the files of the book ─────────────

  private list(): { root: string; name: string }[] {
    if (this.index) return this.index
    try { this.index = JSON.parse(fs.readFileSync(path.join(this.dir, 'folders.json'), 'utf8')) as { root: string; name: string }[] } catch { this.index = [] }
    return this.index
  }

  private put(name: string, bytes: Buffer | string): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = path.join(this.dir, `${name}.${process.pid}.tmp`)
    fs.writeFileSync(tmp, bytes)
    fs.renameSync(tmp, path.join(this.dir, name))
  }

  private drop(name: string): void { try { fs.unlinkSync(path.join(this.dir, name)) } catch { /* not there */ } }

  private load(root: string, name: string): Root {
    const had = this.roots.get(low(root))
    if (had) { had.used = Date.now(); return had }
    let r: Root
    try { r = unpack(root, fs.readFileSync(path.join(this.dir, name))) } catch { r = { root, files: new Map(), origins: [], gone: new Map(), seen: new Map(), used: 0, took: new Map() } }
    r.used = Date.now()
    this.roots.set(low(root), r)
    if (this.roots.size > HELD) for (const [k, x] of [...this.roots].sort((a, b) => a[1].used - b[1].used)) if (this.roots.size > HELD && x !== r && !x.dirty && !this.queue.some((s) => s.root === x)) this.roots.delete(k)
    return r
  }

  save(): void {
    for (const r of this.roots.values()) {
      if (!r.dirty) continue
      r.dirty = undefined
      let all = 0
      for (const f of r.files.values()) all += f.size
      for (const [name, f] of r.files) { if (all <= MOST_LINES) break; all -= f.size; r.files.delete(name) }
      this.put(this.nameOf(r.root), pack(r))
    }
  }

  private nameOf(root: string): string {
    const all = this.list()
    let e = all.find((x) => low(x.root) === low(root))
    if (!e) {
      e = { root, name: `${sha(Buffer.from(low(root))).slice(0, 20)}.why` }
      all.push(e)
      this.put('folders.json', JSON.stringify(all))
    }
    return e.name
  }

  /** The book of the folder a file or a chat is in, and what stands before its names there. `make`: begin one. */
  private at(given: string, make: boolean): { r: Root; under: string } | null {
    const dir = realPath(given)
    for (const e of this.list()) {
      const rel = below(e.root, dir)
      if (rel !== null) return { r: this.load(e.root, e.name), under: rel ? `${slashed(rel)}/` : '' }
    }
    if (!make) return null
    const r = this.load(dir, this.nameOf(dir))
    // A chat in a folder above others: one book from now on, or a line would have two histories.
    for (const e of [...this.list()]) {
      const rel = low(e.root) === low(dir) ? null : below(dir, e.root)
      if (rel === null) continue
      const sub = this.load(e.root, e.name)
      const base = r.origins.length
      const moved = (m: Mark): Mark => ({ ...m, o: m.o && m.o + base, p: m.p && m.p + base })
      r.origins.push(...sub.origins)
      for (const [f, s] of sub.files) r.files.set(`${slashed(rel)}/${f}`, new FileState(s.id, s.marks.map(moved), s.by))
      for (const [k, m] of sub.gone) r.gone.set(k, moved(m))
      for (const [k, n] of sub.seen) r.seen.set(k, n)
      for (const s of this.queue) if (s.root === sub) { s.root = r; s.file = `${slashed(rel)}/${s.file}` }
      this.roots.delete(low(e.root))
      this.index = this.list().filter((x) => x !== e)
      this.put('folders.json', JSON.stringify(this.index))
      this.drop(e.name)
      r.dirty = true
    }
    return { r, under: '' }
  }

  // ───────────── what comes in ─────────────

  private origin(r: Root, o: Origin): number {
    const same = (x: Origin): boolean => x.chatId === o.chatId && !!x.soft === !!o.soft && (o.row ? x.row === o.row : !!o.rec && x.rec === o.rec)
    let i = r.origins.findIndex(same)
    if (i < 0) { r.origins.push({ ...o }); i = r.origins.length - 1 } else {
      const x = r.origins[i]
      if (o.title) x.title = o.title
      if (o.rec) x.rec = o.rec
      x.by = [...new Set([...x.by, ...o.by])]
    }
    return i + 1
  }

  private text(id: string | undefined | null, file: string): string | null {
    if (!id) return null
    const b = this.undo.get(id)
    if (!b || b.length > MAX_TEXT) return null
    const s = b.toString('utf8')
    return fine(file, s) ? s : null
  }

  private disk(r: Root, file: string): string | null {
    try {
      const full = path.join(r.root, file)
      const st = fs.lstatSync(full)
      if (!st.isFile() || st.size > MAX_TEXT) return null
      const s = fs.readFileSync(full, 'utf8')
      return fine(file, s) ? s : null
    } catch { return null }
  }

  private isThere(r: Root, file: string): boolean { try { return fs.lstatSync(path.join(r.root, file)).isFile() } catch { return false } }

  private lose(r: Root, lost: Lost[]): void {
    for (const { mark } of lost) {
      if (!mark.k) continue
      r.gone.delete(mark.k)
      r.gone.set(mark.k, mark)
    }
    while (r.gone.size > MOST_GONE) r.gone.delete(r.gone.keys().next().value!)
  }

  /** Lines cut from a file nobody has looked at since: found by their number, where they no longer stand. */
  private elsewhere(r: Root, but: ReadonlySet<string>, wanted: ReadonlySet<number>): (k: number) => Mark | undefined {
    let where: Map<number, string[]> | undefined
    const now = new Map<string, Set<number>>()
    return (k) => {
      if (!where) {
        where = new Map()
        for (const [f, s] of r.files) if (!but.has(f)) s.holds(wanted, (x) => { const l = where!.get(x); if (!l) where!.set(x, [f]); else if (l.length < 8 && l.at(-1) !== f) l.push(f) })
      }
      for (const f of where.get(k) || []) {
        let there = now.get(f)
        if (!there) { const t = this.disk(r, f); now.set(f, (there = new Set(t === null ? [] : unitsOf(f, t).map((u) => u.k)))) }
        const m = there.has(k) ? undefined : r.files.get(f)!.marks.find((x) => x.k === k)
        if (m) return m
      }
      return undefined
    }
  }

  /** Files of the book that are gone and share lines with these new ones. */
  private newNames(r: Root, files: Map<string, FileState>, todo: { file: string; text: string }[]): [string, FileState][] {
    const probes = todo.filter((t) => !files.has(t.file)).flatMap((t) => {
      const u = unitsOf(t.file, t.text).filter((x) => x.text.trim().length > 14)
      return [0, 0.2, 0.4, 0.6, 0.8, 0.99].flatMap((at) => (u.length ? [u[Math.floor(at * u.length)].k] : []))
    })
    if (!probes.length) return []
    const some = new Set(probes)
    return [...files].filter(([f, s]) => { let hit = false; if (!todo.some((t) => t.file === f)) s.holds(some, () => { hit = true }); return hit && !this.isThere(r, f) })
  }

  /** From how each file was last known to how it is given here, by nobody known. A file under a new name is found by its lines. */
  private byHand(r: Root, is: { file: string; id: string; text: string }[], keep = true, view?: Map<string, FileState>): Map<string, FileState> {
    const files = view || r.files
    const out = new Map<string, FileState>()
    const todo = is.filter((f) => files.get(f.file)?.id !== f.id)
    for (const f of is) if (!todo.includes(f)) out.set(f.file, files.get(f.file)!)
    if (!todo.length) return out
    const was: Was[] = todo.flatMap((f) => { const s = files.get(f.file); return s ? [{ path: f.file, marks: s.marks, text: this.text(s.id, f.file) }] : [] })
    const missing = was.length < todo.length ? this.newNames(r, files, todo) : []
    for (const [f, s] of missing) was.push({ path: f, marks: s.marks, text: this.text(s.id, f) })
    const names = new Set(was.map((w) => w.path))
    const ch = follow({ was, is: todo.map((f) => ({ path: f.file, text: f.text })), by: 0, gone: (k) => r.gone.get(k), elsewhere: this.elsewhere(r, names, new Set(todo.flatMap((f) => unitsOf(f.file, f.text).map((u) => u.k)))) })
    for (const f of todo) {
      const s = new FileState(f.id, ch.files.get(f.file)!)
      out.set(f.file, s)
      if (keep) files.set(f.file, s)
    }
    if (keep) {
      for (const [old] of ch.renamed) r.files.delete(old)
      this.lose(r, ch.lost.filter((l) => todo.some((t) => t.file === l.path) || ch.renamed.has(l.path)))
      r.dirty = true
    }
    return out
  }

  /** A step is over: how it left the files it names is read now, before anybody else changes them. */
  step(s: StepIn): void {
    const at = this.at(s.root, true)
    if (!at) return
    const by: Origin = { chatId: s.chatId, ...(s.asked.row ? { row: s.asked.row } : {}), title: s.asked.title, at: s.asked.at, by: [s.agent] }
    for (const f of s.files) {
      const rel = below(at.r.root, realPath(path.resolve(s.root, f.path)))
      if (!rel || f.to === undefined || !known(slashed(rel))) continue
      const file = slashed(rel)
      const text = f.to === null ? null : this.disk(at.r, file)
      if (f.to !== null && (text === null || sha(fs.readFileSync(path.join(at.r.root, file))) !== f.to)) continue
      this.queue.push({ chat: s.chatId, root: at.r, file, from: f.from, to: f.to, text, by, words: f.words, sure: f.sure, at: Date.now() })
    }
    if (this.queue.length > MOST_SEEN) this.queue.splice(0, this.queue.length - MOST_SEEN)
  }

  ran(chatId: string, from: number, to: number): void { this.runs.set(chatId, [...(this.runs.get(chatId) || []), [from, to] as [number, number]].slice(-200)) }

  /** Written while such a command of the chat ran, and as the request left it. Shortly after is not enough: that can be the person. */
  private during(r: Root, file: string, f: RecFile, chatId: string): boolean {
    try {
      const full = path.join(r.root, file)
      const at = fs.lstatSync(full).mtimeMs
      return !!this.runs.get(chatId)?.some(([from, to]) => at >= from && at <= to) && sha(fs.readFileSync(full)) === f.a?.id
    } catch { return false }
  }

  /** The edits seen of one file, one after another, each by whoever made it. */
  private replay(r: Root, file: string, steps: Seen[], view: Map<string, FileState>, took?: Map<string, Lost[]>): void {
    for (let i = 0; i < steps.length; i++) {
      // What one request did to it in one go is looked at as one change.
      let e = i
      while (e + 1 < steps.length && whose(steps[e + 1].by) === whose(steps[i].by) && steps[e + 1].from === steps[e].to && steps[e + 1].sure) e++
      const [first, last] = [steps[i], steps[e]]
      i = e
      let s = view.get(file)
      if (!s && first.from) { const t = this.text(first.from, file); if (t !== null) view.set(file, (s = new FileState(first.from, marksOf(unitsOf(file, t), 0)))) }
      if (!s && first.from === null) s = new FileState('', [])
      if (!s) continue
      const mine = (l: Lost[]): void => { if (took) took.set(whose(first.by), [...(took.get(whose(first.by)) || []), ...l]) }
      if (last.text === null) { mine(s.marks.map((mark, n) => ({ path: file, line: n + 1, mark }))); view.delete(file); continue }
      let only: Set<number> | undefined
      if (first.from !== undefined && first.from !== null && s.id !== first.from) {
        const t = this.text(first.from, file)
        if (t !== null) s = this.byHand(r, [{ file, id: first.from, text: t }], false, view).get(file)!
        else only = said(file, last.text, steps.slice(steps.indexOf(first), e + 1))
      } else if (!first.sure) only = said(file, last.text, steps.slice(steps.indexOf(first), e + 1))
      const ch = follow({ was: [{ path: file, marks: s.marks, text: s.id ? steps.find((x) => x.to === s!.id)?.text ?? this.text(s.id, file) : '' }], is: [{ path: file, text: last.text }], by: this.origin(r, first.by), only, gone: (k) => r.gone.get(k) })
      mine(ch.lost)
      view.set(file, new FileState(last.to!, ch.files.get(file)!))
    }
  }

  /** A chat's requests were closed: what is new in its records is written into the book. Says which tasks it has no name for yet. */
  closed(chatId: string, titles: Record<string, string>): string[] {
    const name = chatId.replace(/[^\w.-]/g, '_')
    const recs = this.undo.read<UndoRec[]>(`chats/${name}.json`, [])
    for (const rec of recs.sort((a, b) => a.endedAt - b.endedAt)) {
      if (rec.why || !rec.files.length) continue
      const at = this.at(rec.root, true)
      if (!at || (at.r.seen.get(rec.id) || 0) >= rec.endedAt) continue
      this.record(at.r, at.under, rec, titles[rec.id] || '')
      at.r.seen.set(rec.id, rec.endedAt)
      at.r.dirty = true
    }
    // Its request is over; what is left of its steps was in files somebody else had a hand in, and is in the book.
    this.queue = this.queue.filter((s) => s.chat !== chatId)
    this.runs.delete(chatId)
    this.save()
    return [...new Set([...this.roots.values()].flatMap((r) => r.origins.flatMap((o) => (o.chatId === chatId && o.task && !o.title ? [o.task] : []))))]
  }

  /** Whether another chat was at work in this folder at the same time: what a command changed could be its doing. */
  private shared(rec: UndoRec): boolean {
    for (const n of this.undo.names('chats')) {
      if (n.endsWith('.before.json')) {
        const o = this.undo.read<{ reqId: string; root: string; startedAt: number; closed?: boolean } | null>(`chats/${n}`, null)
        if (o && !o.closed && n !== `${rec.chatId.replace(/[^\w.-]/g, '_')}.before.json` && o.startedAt < rec.endedAt && meets(o.root, rec.root)) return true
      } else if (n.endsWith('.json')) {
        for (const o of this.undo.read<UndoRec[]>(`chats/${n}`, [])) if (o.chatId !== rec.chatId && o.startedAt < rec.endedAt && o.endedAt > rec.startedAt && meets(o.root, rec.root)) return true
      }
    }
    return false
  }

  private record(r: Root, under: string, rec: UndoRec, title: string): void {
    const key = (f: RecFile): string => slashed(under + f.path)
    const base: Origin = { chatId: rec.chatId, ...(rec.row ? { row: rec.row } : {}), ...(rec.task ? { task: rec.task } : {}), title, at: rec.startedAt, by: [], rec: rec.id }
    let shared: boolean | undefined
    const clean = rec.files.filter((f) => !f.unsure && !f.notKept && known(key(f)) && (!f.doubt || rec.back || (f.doubt === 'command' && !(shared ??= this.shared(rec)) && this.during(r, key(f), f, rec.chatId))))
    const texts = new Map<string, string | null>()
    // Files more than one had a hand in: only what was seen edit by edit is anybody's.
    for (const f of rec.files) {
      if (clean.includes(f) || f.unsure || f.notKept || rec.back) continue
      const file = key(f)
      const its = this.queue.filter((s) => s.root === r && s.file === file)
      const last = its.map((s) => s.chat).lastIndexOf(rec.chatId)
      if (last < 0) continue
      const now = its.slice(0, last + 1)
      const s = r.files.get(file)
      const b = this.text(f.b?.id, file)
      if (b !== null && s && s.id !== f.b!.id && s.by !== rec.id && !now.some((x) => x.to === s.id)) this.byHand(r, [{ file, id: f.b!.id, text: b }])
      else if (b !== null && !s) r.files.set(file, new FileState(f.b!.id, marksOf(unitsOf(file, b), 0)))
      this.replay(r, file, now, r.files, r.took)
      texts.set(file, now.at(-1)!.text)
      this.queue = this.queue.filter((x) => !now.includes(x))
      r.dirty = true
    }
    if (clean.length) this.clean(r, rec, clean, key, base, texts)
    const lost = r.took.get(whose(base)) || []
    r.took.delete(whose(base))
    this.lose(r, lost)
    if (rec.back || !lost.length) return
    const all = [...texts].flatMap(([f, text]) => { const s = r.files.get(f); const units = s && text !== null ? unitsOf(f, text) : []; return s && units.length === s.marks.length ? [{ units, marks: s.marks }] : [] })
    for (const soft of [false, true]) {
      const by = r.origins.findIndex((o) => whose(o) === whose(base) && !!o.soft === soft) + 1
      if (by) settle(all, lost, by)
    }
  }

  /** The files nobody else had a hand in: from before the request to after it, all at once. */
  private clean(r: Root, rec: UndoRec, clean: RecFile[], key: (f: RecFile) => string, base: Origin, texts: Map<string, string | null>): void {
    // How they were before it, with what changed since the last request that knew them.
    const mine = (f: RecFile): boolean => { const s = r.files.get(key(f)); return !!s && s.by === rec.id }
    const before = clean.flatMap((f) => { const text = mine(f) ? null : this.text(f.b?.id, key(f)); return text === null ? [] : [{ file: key(f), id: f.b!.id, text }] })
    const held = before.filter((b) => r.files.has(b.file))
    const away = before.length > held.length && this.newNames(r, r.files, before).some(([f]) => !clean.some((c) => key(c) === f))
    if (away) this.byHand(r, before)
    else {
      this.byHand(r, held)
      for (const b of before) if (!r.files.has(b.file)) r.files.set(b.file, new FileState(b.id, marksOf(unitsOf(b.file, b.text), 0)))
    }
    const was: Was[] = []
    const is: Is[] = []
    for (const f of clean) {
      const file = key(f)
      const s = r.files.get(file)
      if (s) was.push({ path: file, marks: s.marks, text: this.text(s.id, file) })
      is.push({ path: file, text: f.a ? this.text(f.a.id, file) : null })
    }
    const by = rec.back ? 0 : this.origin(r, { ...base, by: [...new Set(clean.filter((f) => !f.doubt).flatMap((f) => f.by))] })
    const ch: Changed = follow({ was, is, by, gone: (k) => r.gone.get(k) })
    r.took.set(whose(base), [...(r.took.get(whose(base)) || []), ...ch.lost])
    if (by) this.takenOut(r, r.origins[by - 1], ch, was)
    for (const f of clean) {
      const file = key(f)
      texts.set(file, is.find((x) => x.path === file)!.text)
      const marks = ch.files.get(file)
      if (!marks || !f.a) { r.files.delete(file); continue }
      if (f.doubt && by) {
        const soft = this.origin(r, { ...base, soft: true })
        for (const m of marks) if (m.o === by) m.o = soft
      }
      // The one changed last stands last: when a book grows too large, the first ones go.
      r.files.delete(file)
      r.files.set(file, new FileState(f.a.id, marks, rec.id))
    }
    this.queue = this.queue.filter((s) => s.root !== r || s.chat !== rec.chatId || !clean.some((f) => key(f) === s.file))
  }

  /** Leaving something out is a wish as well: a few lines that went and became nothing else. What stands there again is nobody's omission any more. */
  private takenOut(r: Root, by: Origin, ch: Changed, was: Was[]): void {
    for (const [file, marks] of ch.files) {
      const here = new Set(marks.map((m) => m.k))
      for (const o of r.origins) if (o.out?.[file]) { o.out[file] = o.out[file].filter((k) => !here.has(k)); if (!o.out[file].length) delete o.out[file] }
      const text = was.find((w) => w.path === file)?.text
      if (typeof text !== 'string') continue
      const words = new Map(unitsOf(file, text).map((u) => [u.k, u.text]))
      const out = ch.lost.filter((l) => l.path === file && l.became === undefined && l.mark.k && !here.has(l.mark.k)).map((l) => l.mark.k)
      if (!out.length || out.length > MOST_WISH) continue
      const kept = out.filter((k) => (words.get(k)?.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= SAYS)
      if (kept.length) by.out = { ...by.out, [file]: [...new Set([...(by.out?.[file] || []), ...kept])].slice(-MOST_WISH) }
    }
  }

  // ───────────── what is asked ─────────────

  /** A file as it is this moment: the edits under way, and whatever was done to it by hand since. Nothing is written. `text`: as it is in a copy of the project. */
  private now(r: Root, file: string, before?: string | null): { units: Unit[]; marks: Mark[] } | null {
    const text = before === undefined ? this.disk(r, file) : before
    if (text === null) return null
    const id = sha(Buffer.from(text))
    const view = new Map(r.files)
    const steps = this.queue.filter((s) => s.root === r && s.file === file)
    if (steps.length) this.replay(r, file, steps, view)
    const units = unitsOf(file, text)
    const marks = this.byHand(r, [{ file, id, text }], false, view).get(file)?.marks
    return marks?.length === units.length ? { units, marks } : null
  }

  private find(full: string): { r: Root; file: string } | null {
    const real = realPath(full)
    const at = this.at(real, false)
    const rel = at && below(at.r.root, real)
    return at && rel ? { r: at.r, file: slashed(rel) } : null
  }

  private answer(r: Root, m: Mark | undefined): WhyAnswer | null {
    const o = m?.o ? r.origins[m.o - 1] : undefined
    if (!o || !o.title) return null
    const p = m!.p && m!.p !== m!.o ? r.origins[m!.p - 1] : undefined
    const { rec: _r, soft, ...reason } = o
    return { ...reason, changed: m!.c, ...(soft ? { soft } : {}), ...(p?.title ? { before: { title: p.title, at: p.at } } : {}) }
  }

  /** Which request this line is from. `col`: which sentence of a long one. */
  why(full: string, line: number, col = 0): WhyAnswer | null {
    const at = this.find(full)
    const n = at && this.now(at.r, at.file)
    if (!n) return null
    const its = n.units.map((u, i) => ({ u, i })).filter((x) => x.u.line === line)
    const hit = its.filter((x) => x.u.col <= col).at(-1) || its[0]
    return hit ? this.answer(at.r, n.marks[hit.i]) : null
  }

  /** The same for every line of a file: one answer for each stretch that has the same. */
  all(full: string): { from: number; to: number; why: WhyAnswer }[] {
    const at = this.find(full)
    const n = at && this.now(at.r, at.file)
    if (!n) return []
    const out: { from: number; to: number; why: WhyAnswer; key: string }[] = []
    n.units.forEach((u, i) => {
      const m = n.marks[i]
      const last = out.at(-1)
      if (!m.o) return
      const key = `${m.o},${m.p},${m.c}`
      if (last && last.key === key && last.to >= u.line - 1) { last.to = u.line; return }
      const why = this.answer(at.r, m)
      if (why) out.push({ from: u.line, to: u.line, why, key })
    })
    return out.map(({ key: _k, ...x }) => x)
  }

  /**
   * Whether these lines were a wish: a request of the person's put them, a few among many others, into a file that was
   * there. What came with the whole file says no more than that it was made.
   */
  private wish(r: Root, file: string): (m: Mark) => Origin | null {
    const marks = r.files.get(file)?.marks || []
    const count = new Map<number, number>()
    let all = 0
    for (const m of marks) if (m.k) { all++; if (m.o) count.set(m.o, (count.get(m.o) || 0) + 1) }
    return (m) => {
      const o = m.o ? r.origins[m.o - 1] : undefined
      const n = count.get(m.o) || 0
      return o?.row && o.title && n <= MOST_WISH && n * 2 <= all ? o : null
    }
  }

  /**
   * What a step has just taken away or changed that an earlier request had put there. `root`: the chat's folder, `at`:
   * where the files are, which is a copy of it on some tasks. Nothing of the request under way, and nothing the same
   * chat has asked for a moment ago.
   */
  undid(chatId: string, row: string | undefined, root: string, at: string, files: string[]): Wish[] {
    const out: (Wish & { key: string; n: number })[] = []
    for (const f of files) {
      const rel = below(realPath(at), realPath(path.resolve(at, f)))
      const got = rel && this.find(path.join(root, rel))
      if (!got) continue
      const { r, file } = got
      const s = r.files.get(file)
      if (!s) continue
      const text = this.disk({ ...r, root: realPath(at) }, slashed(rel))
      const view = new Map(r.files)
      const steps = this.queue.filter((q) => q.root === r && q.file === file && !(q.chat === chatId && q.by.row === row))
      if (steps.length) this.replay(r, file, steps, view)
      const now = view.get(file)
      if (!now) continue
      const was = steps.find((q) => q.to === now.id)?.text ?? this.text(now.id, file)
      // Words that stand in another file now were moved, not lost.
      const ch = follow({ was: [{ path: file, marks: now.marks, text: was }], is: [{ path: file, text }], by: NOBODY })
      const wish = this.wish(r, file)
      const others = files.length > 1 ? new Set(files.filter((o) => o !== f).flatMap((o) => { const t = this.disk({ ...r, root: realPath(at) }, slashed(below(realPath(at), realPath(path.resolve(at, o))) || '')); return t === null ? [] : unitsOf(o, t).map((u) => u.k) })) : undefined
      for (const l of ch.lost) {
        const o = wish(l.mark)
        if (!o || (o.chatId === chatId && (o.row === row || Date.now() - o.at < FRESH_MS)) || others?.has(l.mark.k)) continue
        const key = `${o.chatId}|${o.row}`
        const had = out.find((x) => x.key === key)
        if (had) had.n++
        else out.push({ key, n: 1, file, line: l.line, title: o.title, at: o.at })
      }
      const had = new Set(now.marks.map((m) => m.k))
      const come = new Set(ch.files.get(file)?.map((m) => m.k).filter((k) => k && !had.has(k)))
      for (const o of come.size ? r.origins : []) {
        const n = o.out?.[file]?.filter((k) => come.has(k)).length
        const key = `${o.chatId}|${o.row}`
        if (!n || !o.row || !o.title || (o.chatId === chatId && (o.row === row || Date.now() - o.at < FRESH_MS)) || out.some((x) => x.key === key)) continue
        out.push({ key, n, file, line: 1, title: o.title, at: o.at, back: true })
      }
    }
    return out.sort((a, b) => b.n - a.n)
  }

  /** The wishes in these passages, the ones with the fewest lines first: they are the easiest to overlook. */
  within(root: string, at: string, passages: { file: string; from: number; to: number }[]): Wish[] {
    const out: (Wish & { key: string; n: number })[] = []
    for (const p of passages.slice(0, 12)) {
      const got = this.find(path.join(root, p.file))
      const n = got && this.now(got.r, got.file, this.disk({ ...got.r, root: realPath(at) }, p.file))
      if (!n) continue
      const wish = this.wish(got.r, got.file)
      n.units.forEach((u, i) => {
        if (u.line < p.from || u.line > p.to || !u.k) return
        const o = wish(n.marks[i])
        if (!o) return
        const key = `${o.chatId}|${o.row}`
        const had = out.find((x) => x.key === key)
        if (had) had.n++
        else out.push({ key, n: 1, file: p.file, line: u.line, title: o.title, at: o.at })
      })
    }
    return out.sort((a, b) => a.n - b.n)
  }

  forget(chatId: string): void {
    for (const e of [...this.list()]) {
      const r = this.load(e.root, e.name)
      const its = new Set(r.origins.flatMap((o, i) => (o.chatId === chatId ? [i + 1] : [])))
      if (!its.size) continue
      for (const i of its) delete r.origins[i - 1].out
      const clear = (m: Mark): void => { if (its.has(m.o)) { m.o = 0; m.p = 0; m.c = 0 } else if (its.has(m.p)) m.p = 0 }
      for (const s of r.files.values()) s.marks.forEach(clear)
      for (const m of r.gone.values()) clear(m)
      r.dirty = true
    }
    this.queue = this.queue.filter((s) => s.chat !== chatId)
    this.save()
  }

  /** Words of the chat changed or went: its requests are called what they are called now. */
  renamed(chatId: string, titles: Record<string, string>): void {
    for (const e of this.list()) {
      const r = this.load(e.root, e.name)
      for (const o of r.origins) {
        const now = o.chatId === chatId ? titles[o.row || o.task || ''] : undefined
        if (now !== undefined && o.title !== now) { o.title = now; r.dirty = true }
      }
    }
    this.save()
  }

  /** The rows this chat is remembered by, for asking what they are called now. */
  rows(chatId: string): string[] {
    return [...new Set(this.list().flatMap((e) => this.load(e.root, e.name).origins.flatMap((o) => (o.chatId === chatId && o.row ? [o.row] : []))))]
  }

  wipe(): void {
    this.roots.clear()
    this.queue = []
    this.index = null
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 })
  }

  busy(): boolean { return this.queue.length > 0 }
  size(): number { return this.list().reduce((n, e) => { try { return n + fs.statSync(path.join(this.dir, e.name)).size } catch { return n } }, 0) }
}

const meets = (a: string, b: string): boolean => below(realPath(a), realPath(b)) !== null || below(realPath(b), realPath(a)) !== null

/** The lines of a text that these edits say they wrote. */
function said(file: string, text: string, steps: Seen[]): Set<number> {
  const out = new Set<number>()
  const units = unitsOf(file, text)
  const flat = text.replace(/\r\n/g, '\n')
  const starts = [0]
  for (let i = flat.indexOf('\n'); i >= 0; i = flat.indexOf('\n', i + 1)) starts.push(i + 1)
  for (const s of steps) for (const w of s.words || []) {
    const word = w.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '')
    const at = word ? flat.indexOf(word) : -1
    if (at < 0 || flat.indexOf(word, at + 1) >= 0) continue
    for (const u of units) { const from = starts[u.line - 1] + u.col; if (from < at + word.length && from + u.text.length > at) out.add(u.k) }
  }
  return out
}

// ───────────── on the disk ─────────────

const VERSION = 1
/** 6 bytes for each line, and 8 more for its fingerprint when a request made it. The rest is in runs. */
function pack(r: Root): Buffer {
  const used = new Map<number, number>()
  const origins: Origin[] = []
  const num = (o: number): number => {
    if (!o) return 0
    let n = used.get(o)
    if (!n) { origins.push(r.origins[o - 1]); used.set(o, (n = origins.length)) }
    return n
  }
  const parts: Buffer[] = []
  const write = (marks: Mark[]): number[] => {
    const { bytes, runs } = writeMarks(marks)
    parts.push(bytes)
    return renumbered(runs)
  }
  const renumbered = (runs: number[]): number[] => runs.map((x, i) => (i % 4 === 1 || i % 4 === 2 ? num(x) : x))
  r.origins.forEach((o, i) => { if (o.out && Object.keys(o.out).length) num(i + 1) })
  const files = [...r.files].map(([f, s]) => {
    if (s.packed) { parts.push(s.packed.bytes); return [f, s.id, s.by || '', renumbered(s.packed.runs)] }
    return [f, s.id, s.by || '', write(s.marks)]
  })
  const gone = write([...r.gone.values()])
  const head = Buffer.from(JSON.stringify({ v: VERSION, root: r.root, files, gone, origins, seen: [...r.seen].slice(-500) }))
  const size = Buffer.allocUnsafe(4)
  size.writeUInt32LE(head.length)
  return zlib.deflateSync(Buffer.concat([size, head, ...parts]))
}

function unpack(root: string, bytes: Buffer): Root {
  const all = zlib.inflateSync(bytes)
  const n = all.readUInt32LE(0)
  const head = JSON.parse(all.toString('utf8', 4, 4 + n)) as { v: number; files: [string, string, string, number[]][]; gone: number[]; origins: Origin[]; seen: [string, number][] }
  if (head.v !== VERSION) throw new Error('Another version.')
  let at = 4 + n
  const cut = (runs: number[]): Buffer => {
    let size = 0
    for (let i = 0; i < runs.length; i += 4) size += runs[i] * (runs[i + 1] || runs[i + 2] ? 14 : 6)
    at += size
    return all.subarray(at - size, at)
  }
  const files = new Map(head.files.map(([f, id, by, runs]): [string, FileState] => [f, new FileState(id, { bytes: cut(runs), runs }, by || undefined)]))
  return { root, files, origins: head.origins, gone: new Map(readMarks(cut(head.gone), head.gone).map((m) => [m.k, m])), seen: new Map(head.seen), used: 0, took: new Map() }
}

function writeMarks(marks: Mark[]): { bytes: Buffer; runs: number[] } {
  const runs: number[] = []
  let size = 0
  for (const m of marks) size += m.o || m.p ? 14 : 6
  const bytes = Buffer.allocUnsafe(size)
  let at = 0
  let last: Mark | undefined
  for (const m of marks) {
    if (last && last.o === m.o && last.p === m.p && last.c === m.c) runs[runs.length - 4]++
    else runs.push(1, m.o, m.p, m.c)
    last = m
    at = bytes.writeUIntLE(m.k, at, 6)
    if (m.o || m.p) at = bytes.writeBigUInt64LE(m.s, at)
  }
  return { bytes, runs }
}

function readMarks(bytes: Buffer, runs: number[]): Mark[] {
  const out: Mark[] = []
  let at = 0
  for (let i = 0; i < runs.length; i += 4) for (let j = 0; j < runs[i]; j++) {
    const [o, p, c] = [runs[i + 1], runs[i + 2], runs[i + 3]]
    const k = bytes.readUIntLE(at, 6)
    at += 6
    let s = 0n
    if (o || p) { s = bytes.readBigUInt64LE(at); at += 8 }
    out.push({ k, s, o, p, c })
  }
  return out
}
