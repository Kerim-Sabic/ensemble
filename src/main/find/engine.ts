// The search for everything: chats, what was said in them, what was made, notes, documents, files, settings and commands,
// in one order (the sums are in src/shared/find.ts). It reads what the app keeps anyway: the chat index and the notes'
// index of Cortex, the stores of "ask your folder", each chat's list of what it made. Nothing of its own is written but
// the list of things in chats from before 9.0 (made.ts). No model, no request.
//
// It runs in a thread of its own (worker.ts), which starts with the first Ctrl+K and ends when nobody searched for a
// while. The demo and the checks run it where they are.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { docHref } from '@shared/docs'
import { fits, flat, ofSort, readQuery, score, SMALL, weigh, wordsAt, type Ask, type FindAnswer, type FindHit, type FindKind, type OwnDoc, type Word } from '@shared/find'
import type { ShownKind } from '@shared/preview'
import { fold } from '../../cortex/text'
import { placeOf } from '../docs/answer'
import type { Place } from '../docs/store'
import { same as inOffices, stem } from '../docs/words'
import { EVERYDAY } from './everyday'
import { Made, type MadeOne } from './made'

export interface FindChat { id: string; title: string; cwd: string; at: number; begun?: number; snippet?: string }
export interface FindWorld {
  chats: FindChat[]
  /** Names of files, by project. */
  files: { root: string; names: string[] }[]
  own: OwnDoc[]
  /** The folder of the notes' index, when there are notes. */
  notes?: string | null
  /** The folder of the documents' stores. Null: switched off. */
  papers?: string | null
}

// ───────────── words ─────────────

const bits = (w: string): number => { let m = 0; for (let i = 0; i < w.length; i++) m |= 1 << (w.charCodeAt(i) % 31); return m }
const ones = (n: number): number => { let c = 0; for (n = n >>> 0; n; n &= n - 1) c++; return c }

/** How many letters are wrong, missing, too many or swapped with the next one, up to `most`. */
export function wrong(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const now = [i]
    let least = i
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(one[j] + 1, now[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1)
      now.push(v)
      if (v < least) least = v
    }
    if (least > most) return most + 1
    two = one
    one = now
  }
  return one[b.length]
}

let groups: Map<string, string[]> | null = null
/** Other words for the same thing, in both languages. */
function same(root: string): string[] {
  if (!groups) {
    groups = new Map()
    for (const line of EVERYDAY.trim().split('\n')) { const g = line.split(' ').map(flat); for (const w of g) groups.set(stem(w), [...(groups.get(stem(w)) || []), ...g]) }
  }
  return [...new Set([...(groups.get(root) || []), ...inOffices(root)])].filter((w) => stem(w) !== root)
}

/** Every word there is anywhere, with how many places have it. */
class Words {
  readonly list: string[] = []
  readonly count: number[] = []
  private masks: number[] = []
  private at = new Map<string, number>()
  private stems = new Map<string, string>()
  /** The words by their first three letters. */
  private heads = new Map<string, string[]>()
  add(w: string, n = 1): void {
    const i = this.at.get(w)
    if (i !== undefined) { this.count[i] += n; return }
    this.at.set(w, this.list.length)
    this.list.push(w)
    this.count.push(n)
    this.masks.push(bits(w))
    if (w.length < 3) return
    const h = w.slice(0, 3), g = this.heads.get(h)
    if (g) g.push(w); else this.heads.set(h, [w])
  }
  has(w: string): number { const i = this.at.get(w); return i === undefined ? 0 : this.count[i] }
  private stemOf(w: string): string { let s = this.stems.get(w); if (s === undefined) this.stems.set(w, (s = stem(w))); return s }

  /** A word somebody here wrote, or one with a meaning of its own. */
  private known(w: string, open = false): boolean {
    if (w.length < 3 || SMALL.has(w)) return false
    const s = this.stemOf(w)
    return same(s).length > 0 || !!this.heads.get(w.slice(0, 3))?.some((v) => v === w || (open ? v.startsWith(w) : this.stemOf(v) === s))
  }

  /** Two words in one, as German makes them and English often does: "Hundeversicherung", "raincoat". */
  halves(w: string, open: boolean): [string, string] | null {
    if (w.length < 7 || /\d/.test(w)) return null
    let best: [string, string] | null = null, most = 0
    for (let i = 3; i <= w.length - 3; i++) {
      const back = w.slice(i)
      if (!this.known(back, open)) continue
      // "Geburtstag-s-kuchen", "Hund-e-versicherung".
      for (const j of ['', 's', 'n', 'e', 'es', 'en', 'er']) {
        const front = w.slice(0, i - j.length)
        if (!w.slice(0, i).endsWith(j) || !this.known(front)) continue
        const n = Math.min(front.length, back.length) - (j ? 0.5 : 0)
        if (n > most) { most = n; best = [front, back] }
      }
    }
    return best
  }

  /** The words that may be meant by one, each with how surely (1: the word itself). `as`: a word of two halves that are looked for by themselves, or such a half. */
  like(w: string, open: boolean, as?: 'whole' | 'half'): Map<string, number> {
    const out = new Map<string, number>()
    const put = (v: string, q: number): void => { if ((out.get(v) || 0) < q) out.set(v, q) }
    // "Parken" is written beside "Parkausweis" as if it were the same: it is a half of it, and counts as one.
    const part = new Set(as === 'whole' ? this.halves(w, open)?.flatMap((h) => [this.stemOf(h), ...same(this.stemOf(h)).map((x) => this.stemOf(x))]) : [])
    const figure = /\d/.test(w), root = this.stemOf(w), head = root.slice(0, 3)
    const others = figure || w.length < 3 ? [] : same(root).filter((x) => x.length > 2 && !part.has(this.stemOf(x)))
    const near = new Set((groups?.get(root) || []).map((x) => this.stemOf(x)))
    const alike = new Map(others.map((x) => [this.stemOf(x), near.has(this.stemOf(x)) ? 0.8 : 0.74]))
    const heads = new Set([...alike.keys()].map((s) => s.slice(0, 3)))
    for (const v of this.list) {
      if (v === w) { put(v, 1); continue }
      if (SMALL.has(v)) continue
      if (v.startsWith(w)) {
        if (open) put(v, 0.94 - 0.12 * (1 - w.length / v.length))
        else if (!figure && w.length > (as === 'half' ? 3 : 2)) put(v, 0.6 + 0.3 * (w.length / v.length))
      } else if (!figure && w.length > 4 && v.length > w.length && v.includes(w)) put(v, 0.5 + 0.35 * (w.length / v.length))
      else if (!figure && !as && v.length > 3 && w.length > v.length + 2 && (w.startsWith(v) || w.endsWith(v)) && !/\d/.test(v)) put(v, 0.4 + 0.45 * (v.length / w.length))
      if (figure || v.length < 3) continue
      if (v.startsWith(head) && this.stemOf(v) === root) put(v, 0.95)
      if (heads.size && heads.has(v.slice(0, 3))) { const q = alike.get(this.stemOf(v)); if (q) put(v, q) }
    }
    // One half is known, the other is not: what that half means, in the other language too.
    if (!figure && !as && w.length > 8 && ![...out.values()].some((q) => q >= 0.8)) {
      for (let i = 4; i <= w.length - 4; i++) for (const half of [w.slice(0, i), w.slice(i)]) {
        const r = this.stemOf(half), also = SMALL.has(half) ? [] : same(r)
        if (also.length) for (const v of this.list) if (v.length > 2 && also.some((x) => v[0] === x[0] && this.stemOf(v) === this.stemOf(x))) put(v, 0.45 + 0.3 * (half.length / w.length))
      }
    }
    // A word nobody ever wrote is a slip of the finger: the nearest there are.
    let known = 0
    for (const [v, q] of out) if (q >= 0.93) known += this.has(v)
    if (!figure && as !== 'half' && w.length > 3 && known < 3) {
      const most = w.length > 7 ? 2 : 1, mask = bits(w)
      for (let i = 0; i < this.list.length; i++) {
        const v = this.list[i]
        if (SMALL.has(v)) continue
        if (Math.abs(v.length - w.length) <= most && ones(mask ^ this.masks[i]) <= most * 2) {
          const n = wrong(w, v, most)
          if (n && n <= most) put(v, (n === 1 ? 0.82 : 0.66) - (v[0] === w[0] ? 0 : 0.12))
        } else if (open && w.length > 4 && v.length > w.length && v[0] === w[0] && wrong(w, v.slice(0, w.length), 1) === 1) put(v, 0.62)
      }
    }
    return out
  }
}

// ───────────── what is known by its words ─────────────

interface Doc {
  key: string
  kind: FindKind
  title: string
  at?: number
  /** Other moments that are true of it. */
  times?: number[]
  chat?: FindChat
  made?: MadeOne
  root?: string
  path?: string
  /** The words of its title. */
  says?: string[]
}
/** The words of everything but long texts, and which docs have them, how prominently. */
class Shelf {
  readonly docs: Doc[] = []
  private posts = new Map<string, Map<number, number>>()
  constructor(private words: Words) {}
  add(d: Doc, says: [text: string | undefined, weight: number, split?: boolean][]): void {
    const n = this.docs.push(d) - 1
    for (const [text, weight, split] of says) for (const { w } of text ? wordsAt(text, split) : []) {
      let p = this.posts.get(w)
      if (!p) this.posts.set(w, (p = new Map()))
      if (!p.has(n)) this.words.add(w)
      if ((p.get(n) || 0) < weight) p.set(n, weight)
    }
  }
  of(w: string): Map<number, number> | undefined { return this.posts.get(w) }
}

/** Something that fits; what is drawn of it is worked out for the few that are shown. */
interface Found { score: number; at: number; hit?: FindHit; doc?: Doc }

/** The words asked for, by the word they stand as: which ask, how surely. */
type Meant = Map<string, [ask: number, q: number][]>

/** A word of two halves: which ask it is, and at which places its halves are counted. */
interface Pair { of: number; a: number; b: number }
/** Both halves together are nearly the word itself. One alone is only something with an "insurance" in it. */
function pair(met: Float32Array, pairs: readonly Pair[]): void {
  for (const { of, a, b } of pairs) {
    const less = Math.min(met[a], met[b]), more = Math.max(met[a], met[b])
    met[of] = Math.max(met[of], less ? 0.3 * more + 0.65 * less : 0.4 * more)
  }
}

/** Where in a text the words asked for stand closest together, and how much of each there is. */
function closest(words: Word[], meant: Meant, asks: number, weights: number[]): { near: Float32Array; any: Float32Array; from: number } {
  const any = new Float32Array(asks), at: { i: number; q: number; from: number }[] = []
  for (const x of words) for (const [i, q] of meant.get(x.w) || []) {
    if (any[i] < q) any[i] = q
    if (at.length < 400) at.push({ i, q, from: x.from })
  }
  let near = new Float32Array(asks), best = -1, from = 0
  for (let a = 0; a < at.length; a++) {
    const now = new Float32Array(asks)
    let sum = 0
    for (let b = a; b < at.length && at[b].from - at[a].from < 220; b++) {
      const { i, q } = at[b]
      if (q > now[i]) { sum += (q - now[i]) * weights[i]; now[i] = q }
    }
    if (sum > best) { best = sum; near = now; from = at[a].from }
  }
  return { near, any, from }
}

function marked(text: string, meant: Meant): [number, number][] {
  const out: [number, number][] = []
  for (const x of wordsAt(text, true)) {
    if (!meant.get(x.w)?.some(([, q]) => q >= 0.55)) continue
    const last = out.at(-1)
    if (last && x.from <= last[1]) last[1] = Math.max(last[1], x.to)
    else out.push([x.from, x.to])
  }
  return out
}
/** Up to two lines of a text, beginning a little before the place. Markdown's signs are left out. */
function part(text: string, from: number, most = 190): string {
  const line = Math.max(text.lastIndexOf('\n', from) + 1, text.lastIndexOf('. ', from) + 1, 0)
  const start = from - line < 90 ? line : Math.max(0, text.indexOf(' ', from - 60) + 1)
  const all = text.slice(start, start + most * 2).replace(/!?\[\[(?:[^\]|]*\|)?(?:[^\]|]*\/)?([^\]|]*)\]\]/g, '$1').replace(/```\w*|[*`#>|]+|!?\[([^\]]*)\]\([^)]*\)/g, (_m, a?: string) => a ?? ' ').replace(/\s+/g, ' ').trim()
  const cut = all.length > most ? `${all.slice(0, all.lastIndexOf(' ', most) > most / 2 ? all.lastIndexOf(' ', most) : most)}…` : all
  return `${start > 0 ? '…' : ''}${cut}`
}

// ───────────── the indexes there are ─────────────

const RANK = 260
const PER_ASK = 90
const KEPT = 3000
/** Longer than this nobody waits for the lists to be made. */
const SLICE_MS = 6

interface Row { words: Word[]; id: number; text: string; title: string; name?: string; chat?: string; account?: string; item?: string; user?: boolean; at?: number; path?: string; place?: Place; /** Where it begins in a note, from 0. */ line?: number }
/** One of the app's indexes, opened to read. */
class Source {
  readonly db: DatabaseSync
  private match: StatementSync
  private within?: StatementSync
  private row: StatementSync
  root = ''
  size = 0
  private seen = -1
  constructor(readonly kind: 'said' | 'note' | 'doc', readonly file: string) {
    this.db = new DatabaseSync(file, { readOnly: true })
    this.db.exec('pragma busy_timeout = 300')
    const fts = kind === 'said' ? 'msgs_fts' : 'fts'
    this.match = this.db.prepare(`select rowid as id from ${fts} where ${fts} match ? order by bm25(${fts}) limit ?`)
    if (kind === 'said') this.within = this.db.prepare('select m.id as id from msgs m join msgs_fts f on f.rowid = m.id where msgs_fts match ? and m.ts >= ? and m.ts < ? limit ?')
    this.row = this.db.prepare(
      kind === 'said' ? 'select chat_id, account_id, item_id, user, ts, text from msgs where id = ?'
        : kind === 'note' ? 'select c.text, c.heading, c.line, n.title, n.path, n.mtime from chunks c join notes n on n.id = c.note_id where c.id = ?'
          : 'select c.text, c.heading, n.title, n.path, n.mtime, p.place from chunks c join notes n on n.id = c.note_id left join places p on p.id = c.id where c.id = ?',
    )
    if (kind === 'doc') this.root = String((this.db.prepare("select value from meta where key = 'root'").get() as { value?: string } | undefined)?.value || '')
    this.db.exec(`create virtual table temp.all_words using fts5vocab('main', '${fts}', 'row')`)
  }
  /** Something was written since the last look. */
  news(): boolean {
    const now = Number((this.db.prepare('pragma data_version').get() as { data_version: number }).data_version)
    const was = this.seen
    this.seen = now
    return was !== now
  }
  /** All its words. It stops now and then, so that others get their turn; nothing is held open in the index meanwhile. */
  *words(into: Words): Generator<void> {
    const next = this.db.prepare('select term, doc from temp.all_words where term > ? order by term limit 1500')
    for (let last = ''; ;) {
      const some = next.all(last) as { term: string; doc: number }[]
      for (const r of some) if (r.term.length < 40) into.add(r.term, r.doc)
      yield
      if (some.length < 1500) break
      last = some.at(-1)!.term
    }
    this.size = Number((this.db.prepare(`select count(*) as n from ${this.kind === 'said' ? 'msgs' : 'chunks'}`).get() as { n: number }).n)
  }
  find(expr: string, most: number, when?: [number, number]): number[] {
    const rows = when && this.within ? this.within.all(expr, when[0], when[1], most) : this.match.all(expr, most)
    return (rows as { id: number }[]).map((r) => r.id)
  }
  /** The next letter mostly asks for the same rows: they are kept, taken apart into words, until something is written. */
  private rows = new Map<number, Row>()
  read(id: number): Row | null {
    let r = this.rows.get(id) || null
    if (!r && (r = this.fetch(id))) {
      if (this.rows.size >= KEPT) this.rows.clear()
      this.rows.set(id, r)
    }
    return r
  }
  forget(): void { this.rows.clear() }
  private fetch(id: number): Row | null {
    const r = this.row.get(id) as Record<string, string | number> | undefined
    if (!r) return null
    const text = String(r.text).slice(0, 9000), words = wordsAt(text)
    if (this.kind === 'said') return { words, id, text, title: '', chat: String(r.chat_id), account: String(r.account_id), item: String(r.item_id), user: !!r.user, at: Number(r.ts) }
    return { words, id, text, title: String(r.title), name: String(r.heading || ''), path: String(r.path), at: Number(r.mtime), ...(r.place ? { place: JSON.parse(String(r.place)) as Place } : {}), ...(r.line ? { line: Number(r.line) - 1 } : {}) }
  }
  /** The last thing the person asked for before a moment, in one chat. */
  askedBefore(chat: string): { ts: number; text: string }[] {
    return this.db.prepare('select ts, substr(text, 1, 500) as text from msgs where chat_id = ? and user = 1').all(chat) as unknown as { ts: number; text: string }[]
  }
  close(): void { try { this.db.close() } catch { /* closed */ } }
}

const said = (w: string): string => `"${w.replace(/"/g, '')}"`
const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
const folderOf = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('/')))
const flatPath = (p: string): string => { const r = path.resolve(p); return process.platform === 'linux' ? r : r.toLowerCase() }
/** "umsatz-2026-09.csv" is about September. */
const MONTH_NAMES = ['january januar', 'february februar', 'march marz', 'april', 'may mai', 'june juni', 'july juli', 'august', 'september', 'october oktober', 'november', 'december dezember']
const monthsIn = (p: string): string => [...p.matchAll(/(?<!\d)20\d\d[-_.]?(0[1-9]|1[0-2])(?!\d)/g)].map((m) => MONTH_NAMES[+m[1] - 1]).join(' ')

export class Finder {
  private words = new Words()
  private shelf = new Shelf(this.words)
  private sources = new Map<string, Source>()
  private world: FindWorld = { chats: [], files: [], own: [] }
  private byChat = new Map<string, number>()
  private roots = new Map<string, FindChat>()
  private meantBy = new Map<string, Map<string, number>>()
  private made: Made
  private turn = 0
  reading = false

  constructor(private dataDir: string) {
    this.made = new Made(path.join(dataDir, 'chats'), path.join(dataDir, 'cortex', 'made-before.json'))
  }

  /** Takes in what there is now. Called when the search opens; what did not change is not read again. */
  async know(world: FindWorld): Promise<void> {
    const turn = ++this.turn
    this.world = world
    this.seen.clear()
    this.open()
    const { all, left } = await this.made.of(world.chats)
    if (turn !== this.turn) return
    if (!(await this.build(all, turn))) return
    this.reading = left > 0
    if (!left) return
    // Chats from before there were lists: their things join the rest when they are read.
    void this.made.of(world.chats, true, () => turn === this.turn).then(async (r) => {
      if (turn !== this.turn || !(await this.build(r.all, turn))) return
      this.reading = false
    }, () => { this.reading = false })
  }

  private open(): void {
    const want = new Map<string, 'said' | 'note' | 'doc'>([[path.join(this.dataDir, 'cortex', 'chats.sqlite'), 'said']])
    if (this.world.notes) want.set(path.join(this.world.notes, 'index.sqlite'), 'note')
    if (this.world.papers) for (const f of list(this.world.papers)) if (f.endsWith('.sqlite')) want.set(path.join(this.world.papers, f), 'doc')
    for (const [file, s] of this.sources) if (!want.has(file) || !fs.existsSync(file)) { s.close(); this.sources.delete(file) }
    this.roots = new Map()
    for (const c of this.world.chats) { const at = c.cwd && flatPath(c.cwd); if (at && (this.roots.get(at)?.at || 0) < c.at) this.roots.set(at, c) }
    for (const [file, kind] of want) {
      if (this.sources.has(file) || !fs.existsSync(file)) continue
      try {
        const s = new Source(kind, file)
        // A folder no chat works in any more is nobody's to find.
        if (kind === 'doc' && !this.roots.has(flatPath(s.root || '.'))) s.close()
        else this.sources.set(file, s)
      } catch { /* being made, or from another version: next time */ }
    }
  }

  /** In small steps: a letter that comes in between is answered from what was known before. False: something newer took over. */
  private async build(made: Map<string, MadeOne[]>, turn: number): Promise<boolean> {
    const words = new Words(), shelf = new Shelf(words), byChat = new Map<string, number>()
    let since = performance.now()
    const rest = async (): Promise<boolean> => {
      if (performance.now() - since < SLICE_MS) return true
      await new Promise((r) => setImmediate(r))
      since = performance.now()
      return turn === this.turn
    }
    for (const [file, s] of this.sources) try { s.news(); s.forget(); for (const _ of s.words(words)) if (!(await rest())) return false } catch { s.close(); this.sources.delete(file) }
    const talk = [...this.sources.values()].find((s) => s.kind === 'said')
    const seen = new Set<string>()
    for (const c of this.world.chats) {
      if (!(await rest())) return false
      byChat.set(c.id, shelf.docs.length)
      shelf.add({ key: `chat:${c.id}`, kind: 'chat', title: c.title, at: c.at, chat: c, ...(c.begun ? { times: [c.at, c.begun] } : {}) }, [[c.title, 1], [c.snippet, 0.5], [nameOf(c.cwd.replace(/\\/g, '/')), 0.5, true]])
    }
    for (const c of [...this.world.chats].sort((a, b) => b.at - a.at)) {
      const things = made.get(c.id)
      if (!things?.length) continue
      if (!(await rest())) return false
      let asked: { ts: number; text: string }[] = []
      try { asked = talk?.askedBefore(c.id) || [] } catch { /* busy: without */ }
      for (const m of things) {
        const at = m.full ? flatPath(m.full) : `${c.id} ${m.url}`
        if (seen.has(at)) continue
        seen.add(at)
        const p = m.path || (m.full ? path.basename(m.full) : '')
        let ask = ''
        for (let i = 0, last = -1; i < asked.length; i++) if (asked[i].ts <= m.at && asked[i].ts > last) { last = asked[i].ts; ask = asked[i].text }
        shelf.add({ key: `made:${c.id}:${m.id || p}`, kind: 'made', title: m.title, at: m.at, times: m.times, chat: c, made: m }, [
          [m.title, 1], [nameOf(p.replace(/\\/g, '/')), 0.88, true], [folderOf(p.replace(/\\/g, '/')), 0.6, true], [monthsIn(p), 0.85], [m.note, 0.85], [m.notes.join(' '), 0.6], [ask, 0.62], [c.title, 0.6],
        ])
      }
    }
    for (const f of this.world.files) {
      const chat = this.roots.get(flatPath(f.root))
      for (const name of f.names) {
        if (!(shelf.docs.length % 32) && !(await rest())) return false
        if (seen.has(flatPath(path.join(f.root, name)))) continue
        shelf.add({ key: `file:${name}`, kind: 'file', title: nameOf(name), root: f.root, path: name, chat }, [[nameOf(name), 1, true], [folderOf(name), 0.6, true]])
      }
    }
    for (const o of this.world.own) shelf.add({ key: o.key, kind: o.kind, title: o.title }, [[o.title, 1], [o.words, 0.8]])
    if (turn !== this.turn) return false
    this.words = words
    this.shelf = shelf
    this.byChat = byChat
    this.meantBy.clear()
    return true
  }

  private like(a: Ask, as?: 'whole' | 'half'): Map<string, number> {
    const key = `${a.w}${a.open ? '*' : ''}${as || ''}`
    let m = this.meantBy.get(key)
    if (!m) {
      if (this.meantBy.size > 400) this.meantBy.clear()
      this.meantBy.set(key, (m = this.words.like(a.w, !!a.open, as)))
      if (as === 'whole') this.other(a, m)
    }
    return m
  }

  /** The same word in the other language is one word too: "Sauerteig" and "sourdough". */
  private other(a: Ask, into: Map<string, number>): void {
    const h = this.words.halves(a.w, !!a.open)
    if (!h) return
    const [front, back] = h.map((x) => [x, ...same(stem(x))])
    for (const f of front) for (const b of back) for (const j of ['', 's']) if (this.words.has(f + j + b) && (into.get(f + j + b) || 0) < 0.88) into.set(f + j + b, 0.88)
  }

  async find(typed: string, now = Date.now(), most = 40): Promise<FindAnswer> {
    const t0 = performance.now()
    const { asks } = readQuery(typed.slice(0, 300), now)
    if (!asks.length) return { hits: [], ms: 0 }
    const { docs } = this.shelf
    const total = docs.length + [...this.sources.values()].reduce((n, s) => n + s.size, 0)
    // The halves of a word stand behind the asks, as asks of their own that only count together.
    const pairs: Pair[] = [], every: Ask[] = [...asks]
    asks.forEach((a, of) => {
      const h = a.w ? this.words.halves(a.w, !!a.open) : null
      if (!h) return
      pairs.push({ of, a: every.length, b: every.length + 1 })
      every.push({ w: h[0] }, { w: h[1], ...(a.open ? { open: true } : {}) })
    })
    const isPair = new Set(pairs.map((p) => p.of))
    const like = every.map((a, i) => (a.w ? this.like(a, i >= asks.length ? 'half' : isPair.has(i) ? 'whole' : undefined) : new Map((a.when?.words || []).filter((w) => this.words.has(w)).map((w) => [w, 1]))))
    const counts = like.map((m) => {
      let sure = 0, some = 0
      for (const [w, q] of m) { const n = this.words.has(w); if (q >= 0.93) sure += n; else if (q > 0.6) some = Math.max(some, n) }
      return sure || some
    })
    for (const p of pairs) counts[p.of] = Math.max(counts[p.of], Math.min(counts[p.a], counts[p.b]))
    const weights = asks.map((a, i) => weigh(a, counts[i], total))
    // Where the halves stand together is where the word stands.
    const inText = [...weights, ...pairs.flatMap((p) => [weights[p.of] / 2, weights[p.of] / 2])]
    const meant: Meant = new Map()
    like.forEach((m, i) => { for (const [w, q] of m) { const l = meant.get(w); if (l) l.push([i, q]); else meant.set(w, [[i, q]]) } })

    const k = every.length, met = new Float32Array(docs.length * k), found: Found[] = []
    for (const [w, l] of meant) for (const [d, at] of this.shelf.of(w) || []) for (const [i, q] of l) if (met[d * k + i] < q * at) met[d * k + i] = q * at

    /** What the day and the kind asked for say about something. */
    const besides = (into: Float32Array, kind: FindKind, made: ShownKind | undefined, times: readonly number[]): void => {
      asks.forEach((a, i) => {
        if (a.sort) into[i] = Math.max(into[i], ofSort(a.sort, kind, made))
        if (a.when) for (const t of times) into[i] = Math.max(into[i], fits(a.when, t))
      })
    }

    // ----- what was said, the notes and the documents -----
    // One letter stands in nearly every message: until the second one only names are looked at. Of a word that is only
    // beginning, or says next to nothing, a few of the many are enough.
    const light = asks.every((a) => !a.when && (a.w.length < 3 || SMALL.has(a.w))), rows = light ? 60 : RANK, forms = light ? 24 : PER_ASK
    const worded = asks.every((a) => a.w.length < 2 && !a.when) ? [] : asks.map((_, i) => i).filter((i) => like[i].size || isPair.has(i))
    if (worded.length) {
      const any = (i: number): string => [...like[i]].sort((a, b) => b[1] - a[1] || this.words.has(b[0]) - this.words.has(a[0])).slice(0, forms).filter(([w, q]) => q > 0.45 && !SMALL.has(w)).map(([w]) => said(fold(w))).join(' OR ')
      /** One ask for the index. A word of two halves: itself, or both of them (`firm`), or either. */
      const saysOf = (i: number, firm: boolean): string => {
        const p = pairs.find((x) => x.of === i), a = p && any(p.a), b = p && any(p.b)
        const l = [any(i), ...(a && b ? [firm ? `((${a}) AND (${b}))` : `${a} OR ${b}`] : [a || b || ''])].filter(Boolean)
        return l.length ? `(${l.join(' OR ')})` : ''
      }
      const says = worded.map((i) => saysOf(i, false)).filter(Boolean)
      const firm = worded.filter((i) => asks[i].w && !asks[i].sort).map((i) => saysOf(i, true)).filter(Boolean)
      const when = asks.find((a) => a.when)?.when
      for (const s of this.sources.values()) {
        const ids = new Set<number>()
        try {
          if (firm.length) for (const id of s.find(firm.join(' AND '), rows)) ids.add(id)
          if (ids.size < Math.min(80, rows) && says.length) for (const id of s.find(says.join(' OR '), rows)) ids.add(id)
          if (when && s.kind === 'said') for (const id of s.find((firm.length ? firm : says).join(' OR '), RANK, [when.from, when.to])) ids.add(id)
          for (const id of ids) {
            const r = s.read(id)
            const h = r && this.passage(s, r, k, pairs, meant, weights, inText, met, besides, now)
            if (h) found.push({ score: h.score, at: h.at || 0, hit: h })
          }
        } catch { /* being written at this moment: the next letter asks again */ }
      }
    }

    // ----- everything else -----
    const one = new Float32Array(k)
    for (let d = 0; d < docs.length; d++) {
      const doc = docs[d]
      let any = false
      for (let i = 0; i < k; i++) { one[i] = met[d * k + i]; if (one[i]) any = true }
      if (!any && (doc.kind === 'file' || !asks.some((a) => a.when || a.sort))) continue
      pair(one, pairs)
      besides(one, doc.kind, doc.made?.kind, doc.times || (doc.at ? [doc.at] : []))
      const rough = score(doc.kind, one, weights, 1, doc.at, now)
      if (!rough) continue
      found.push({ score: score(doc.kind, one, weights, named((doc.says ??= names(doc.title)), meant), doc.at, now), at: doc.at || 0, doc })
    }

    found.sort((a, b) => b.score - a.score || b.at - a.at)
    // One line of each chat: the best one. Two of a document at most.
    const times = new Map<string, number>()
    const kept: Found[] = []
    for (const f of found) {
      if (kept.length >= most + 12) break
      const h = f.hit
      const of = !h ? '' : h.kind === 'said' ? `said:${h.chatId}` : h.kind === 'note' ? h.key : h.kind === 'doc' ? `doc:${h.root}/${h.path!.split('#')[0]}` : ''
      const n = (times.get(of) || 0) + 1
      if (of) times.set(of, n)
      if (!of || n <= (h!.kind === 'doc' ? 2 : 1)) kept.push(f)
    }
    const there = await Promise.all(kept.map((f) => (f.doc?.made?.full ? this.there(f.doc.made.full) : true)))
    const hits = kept.filter((_, i) => there[i]).slice(0, most).map((f) => f.hit || { ...this.hit(f.doc!, meant), score: f.score })
    return { hits, ms: performance.now() - t0, ...(this.reading ? { reading: true } : {}) }
  }

  /** Looked up once each time the search is opened, not with every letter. */
  private seen = new Map<string, boolean | Promise<boolean>>()
  private there(file: string): boolean | Promise<boolean> {
    let is = this.seen.get(file)
    if (is === undefined) this.seen.set(file, (is = exists(file).then((yes) => { this.seen.set(file, yes); return yes })))
    return is
  }

  private hit(doc: Doc, meant: Meant): FindHit {
    const { made: m, chat: c } = doc
    const text = m?.note
    return {
      key: doc.key, kind: doc.kind, title: doc.title, marks: marked(doc.title, meant), score: 0,
      ...(doc.at ? { at: doc.at } : {}), ...(c ? { chatId: c.id } : {}),
      ...(text ? { text, textMarks: marked(text, meant) } : {}),
      ...(m ? { made: m.kind, where: c?.title, ...(m.id ? { shownId: m.id } : {}), ...(m.full ? { path: m.full } : {}), ...(m.look || m.kind === 'picture' ? { pic: m.look || m.full } : {}) } : {}),
      ...(doc.kind === 'chat' && c?.cwd ? { where: path.basename(c.cwd) } : {}),
      ...(doc.kind === 'file' ? { path: doc.path, root: doc.root, where: [path.basename(doc.root!), ...folderOf(doc.path!).split('/')].filter(Boolean).join(' / ') } : {}),
    }
  }

  /** One message, or one stretch of a note or document. */
  private passage(s: Source, r: Row, k: number, pairs: readonly Pair[], meant: Meant, weights: number[], inText: number[], met: Float32Array, besides: (into: Float32Array, kind: FindKind, made: ShownKind | undefined, times: readonly number[]) => void, now: number): FindHit | null {
    const d = r.chat === undefined ? undefined : this.byChat.get(r.chat)
    if (s.kind === 'said' && d === undefined) return null
    const { text } = r
    const { near, any, from } = closest(r.words, meant, k, inText)
    const all = new Float32Array(k)
    for (let i = 0; i < k; i++) all[i] = Math.max(near[i] * 0.95, any[i] * 0.7)
    if (d !== undefined) {
      // A chat is known by what was said in it, and what was said by the chat it is in.
      for (let i = 0; i < k; i++) {
        const title = met[d * k + i]
        if (met[d * k + i] < all[i] * 0.62) met[d * k + i] = all[i] * 0.62
        all[i] = Math.max(all[i], title * 0.5)
      }
    } else {
      const over = (t: string | undefined, worth: number): void => { for (const x of t ? wordsAt(t, true) : []) for (const [i, q] of meant.get(x.w) || []) all[i] = Math.max(all[i], q * worth) }
      over(r.title, 1)
      over(r.name, 0.92)
      over(r.path, 0.6)
    }
    pair(all, pairs)
    besides(all, s.kind, undefined, r.at ? [r.at] : [])
    const n = score(s.kind, all, weights, r.title ? named(names(r.title), meant) : 0, s.kind === 'doc' ? undefined : r.at, now)
    if (!n) return null
    const words = part(text, from)
    const base = { score: n, text: words, textMarks: marked(words, meant), at: r.at }
    if (s.kind === 'said') {
      const c = this.shelf.docs[d!].chat!
      return { ...base, key: `said:${c.id}:${r.item}`, kind: 'said', title: c.title, marks: marked(c.title, meant), chatId: c.id, accountId: r.account, itemId: r.item, user: r.user }
    }
    if (s.kind === 'note') return { ...base, key: `note:${r.path}`, kind: 'note', title: r.title, marks: marked(r.title, meant), path: r.path, line: (r.line || 0) + text.slice(0, from).split('\n').length - 1, where: [folderOf(r.path!).replace(/\//g, ' › '), r.name].filter(Boolean).join(' › ') }
    const title = nameOf(r.path!), href = docHref(r.path!, r.place ? placeOf(r.place) : {})
    return { ...base, key: `doc:${decoded(href)}`, kind: 'doc', title, marks: marked(title, meant), path: href, root: s.root, chatId: this.roots.get(flatPath(s.root))?.id, where: r.name }
  }

  close(): void {
    this.turn++
    for (const s of this.sources.values()) s.close()
    this.sources.clear()
  }
}

const decoded = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
/** How much of a name was typed. */
function named(all: string[], meant: Meant): number {
  let sum = 0
  for (const w of all) { let best = 0; for (const [, q] of meant.get(w) || []) if (q > best) best = q; sum += best }
  return all.length ? sum / all.length : 0
}
const names = (title: string): string[] => wordsAt(title).map((x) => x.w).filter((w) => w.length > 2)
const list = (dir: string): string[] => { try { return fs.readdirSync(dir) } catch { return [] } }
/** Still there. A drive that takes long to say so is not waited for. */
const exists = (file: string): Promise<boolean> => Promise.race([fs.promises.access(file).then(() => true, () => false), new Promise<boolean>((r) => { setTimeout(() => r(true), 60).unref?.() })])
