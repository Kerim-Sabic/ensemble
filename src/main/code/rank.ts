// The places in a project a request is about. Plain word weights (BM25) over what a file declares, uses, shows, notes
// and is called, and over the words of the commits that changed it; then what imports it, what changed together with
// it, and what changed lately. Everything is on this computer and no model is asked.
import { linksByName, Paths } from './graph'
import type { Facts, Sym } from './scan'
import { countIn, NOTE, SHOWN, SYM, USE } from './scan'
import type { FileKind } from './skip'
import { kindOf } from './skip'
import { isStop, isSyntax, Lexicon, parts, stem, terms } from './words'

export interface Commit { id: string; at: number; subject: string; files: string[] }

/** Tuned on one half of this repository's own past commits (scripts/bench/code-find.mjs), reported on the other half. */
export const WEIGHTS = {
  /** Declared, used, shown, comments: each adds up by itself, up to its own weight. */
  field: [0.6, 1, 0.8, 0.35],
  k: [0.6, 2, 1.2, 1.2],
  b: [0.5, 0.75, 0.6, 0.6],
  /** Called so: the file's name, less for its folders. */
  name: 2,
  history: 0.5,
  historyB: 0.6,
  /** A file named outright, a name declared here, quoted words shown here. */
  named: 3,
  declared: 0.4,
  shown: 0.8,
  neighbour: 0.06,
  together: 0.4,
  recent: 0.2,
  kind: { code: 1, test: 1, style: 0.8, notes: 0.35, data: 0.5 } as Record<FileKind, number>,
}
export type Weights = typeof WEIGHTS

interface Doc {
  path: string
  facts: Facts
  kind: FileKind
  alive: boolean
  /** Word -> weight in the path: the file's own name counts whole, its folders less. */
  name: Map<number, number>
}

export type Why = 'named' | 'declares' | 'shows' | 'words' | 'history' | 'imports' | 'used' | 'together'

export interface Place {
  path: string
  score: number
  why: Why[]
  kind: FileKind
  /** Lines the request itself named, from a stack trace. */
  at?: number[]
}

export interface Asked {
  /** Word number -> how much it counts in the question. */
  words: Map<number, number>
  /** Names written as names: camelCase, `quoted`, snake_case. */
  names: string[]
  /** Paths and file names, with a line when one was given. */
  files: { text: string; line?: number }[]
  phrases: string[]
  /** All words of the question that mean something, also those no file has. */
  told: number
}

export interface Answer {
  places: Place[]
  /** Files tied to the places without matching much themselves. */
  near: Place[]
  tests: Place[]
  /** 0 to 1: how clearly the first places answer to the words. */
  sure: number
  asked: Asked
}

const PATHISH = /(?:[A-Za-z]:)?[\w@.()[\]$+~-]*(?:[\\/][\w@.()[\]$+~-]+)*\.[A-Za-z]\w{0,7}(?::(\d{1,6}))?(?::\d{1,5})?|(?:[\w@.()[\]$+~-]+[\\/]){1,}[\w@.()[\]$+~-]+/g
const QUOTED = /`([^`\n]{2,120})`|"([^"\n]{2,120})"|“([^”\n]{2,120})”|„([^“”\n]{2,120})[“”]|‘([^’\n]{2,120})’|(?:^|[\s(])'([^'\n]{2,120})'(?=[\s).,:;!?]|$)/g
const NAMEISH = /[A-Za-z_$][\w$]*/g

/** What a request asks for, cut into what can be looked up. */
export function read(text: string, lex: Lexicon): Asked {
  // A long paste: its start says what is wanted and its end is what was asked last.
  const all = text.length > 9000 ? text.slice(0, 6000) + '\n' + text.slice(-3000) : text
  const asked: Asked = { words: new Map(), names: [], files: [], phrases: [], told: 0 }
  const names = new Set<string>()
  for (const m of all.matchAll(PATHISH)) {
    const raw = m[0].replace(/[.,;:)\]]+$/, '')
    if (raw.length > 200 || /^\d|^\.+$/.test(raw) || asked.files.length >= 30) continue
    const line = m[1] ? Number(m[1]) : /^\((\d{1,6})[,)]/.exec(all.slice(m.index + m[0].length))?.[1]
    asked.files.push({ text: raw.replace(/:\d+(?::\d+)?$/, '').replace(/\\/g, '/').replace(/^(?:\.\/|[A-Za-z]:\/)/, ''), line: line ? Number(line) : undefined })
  }
  for (const m of all.matchAll(QUOTED)) {
    const q = (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || '').trim()
    if (/^[A-Za-z_$][\w$]*(?:(?:\.|::|->|#)[A-Za-z_$][\w$]*)*(?:\(\))?$/.test(q)) {
      for (const n of q.match(NAMEISH) || []) if (n.length > 2 && !isSyntax(n)) names.add(n)
    } else if (q.includes(' ') && asked.phrases.length < 10) asked.phrases.push(q)
  }
  for (const n of all.match(NAMEISH) || []) if (n.length > 3 && /[a-z][A-Z]|\w_\w|^[A-Z]+[a-z]+[A-Z]/.test(n)) names.add(n)
  asked.names = [...names].slice(0, 40)
  // The first line names the subject; what follows explains it.
  const cutAt = Math.min(240, Math.max(40, all.indexOf('\n') < 0 ? all.length : all.indexOf('\n')))
  const tally = new Map<string, number>()
  const take = (s: string, by: number): void => {
    for (const w of s.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) || []) {
      if (isStop(w.toLowerCase())) continue
      for (const t of terms(w)) {
        // One plain word also stands for a name that is that word alone; it need not be told twice.
        if (t[0] === '=' && parts(w).length === 1) continue
        if (t.length < 2 || isStop(t)) continue
        tally.set(t, (tally.get(t) || 0) + by)
      }
    }
  }
  take(all.slice(0, cutAt), 1.6)
  take(all.slice(cutAt), 1)
  for (const [w, n] of tally) {
    asked.told++
    const id = lex.find(w)
    if (id !== undefined) asked.words.set(id, 1 + Math.log(n))
  }
  return asked
}

export class CodeIndex {
  private docs: Doc[] = []
  private at = new Map<string, number>()
  private post: (number[] | null)[] = []
  private names: (number[] | null)[] = []
  private df: number[] = []
  private sum = [0, 0, 0, 0]
  private dead = 0
  private live = 0
  private linked: { uses: number[][]; usedBy: number[][] } | null = null
  /** Whole names -> the files that declare them. */
  private owner: Map<number, number[]> | null = null
  private commits: Commit[] = []
  private touched = new Map<string, number[]>()
  private told = new Map<number, Map<string, number>>()
  private toldLen = new Map<string, number>()
  private toldAll = 0

  constructor(readonly lex: Lexicon = new Lexicon(), public w: Weights = WEIGHTS) {}

  get size(): number {
    return this.live
  }

  has(path: string): boolean {
    return this.at.has(path)
  }

  paths(): string[] {
    return [...this.at.keys()]
  }

  facts(path: string): Facts | undefined {
    const i = this.at.get(path)
    return i === undefined ? undefined : this.docs[i]!.facts
  }

  put(path: string, facts: Facts): void {
    this.remove(path)
    const i = this.docs.length
    const name = new Map<number, number>()
    const slash = path.lastIndexOf('/')
    for (const t of terms(path.slice(slash + 1).replace(/\.\w+$/, '')).concat(terms(path.slice(slash + 1).replace(/(?:\.\w+)+$/, '')))) name.set(this.lex.id(t), 1)
    for (const dir of slash < 0 ? [] : path.slice(0, slash).split('/')) for (const t of terms(dir)) if (!name.has(this.lex.id(t))) name.set(this.lex.id(t), 0.4)
    this.docs.push({ path, facts, kind: kindOf(path), alive: true, name })
    this.at.set(path, i)
    // Kept without gaps: a list with holes is many times slower.
    for (let n = this.post.length; n < this.lex.words.length; n++) { this.post.push(null); this.names.push(null); this.df.push(0) }
    const { post, len } = facts
    for (let k = 0; k < post.length; k += 2) {
      const id = post[k]!
      const list = this.post[id]
      if (list) list.push(i, post[k + 1]!)
      else this.post[id] = [i, post[k + 1]!]
      this.df[id]!++
    }
    for (const [id, by] of name) { const list = this.names[id]; if (list) list.push(i, by); else this.names[id] = [i, by] }
    for (let f = 0; f < 4; f++) this.sum[f]! += len[f]!
    this.live++
    this.linked = this.owner = null
  }

  remove(path: string): void {
    const i = this.at.get(path)
    if (i === undefined) return
    const d = this.docs[i]!
    d.alive = false
    this.at.delete(path)
    for (let k = 0; k < d.facts.post.length; k += 2) this.df[d.facts.post[k]!]!--
    for (let f = 0; f < 4; f++) this.sum[f]! -= d.facts.len[f]!
    this.live--
    this.dead++
    this.linked = this.owner = null
    if (this.dead > 400 && this.dead > this.live / 2) this.tidy()
  }

  /** Files that are gone still stand in the lists. Now and then they are written anew. */
  private tidy(): void {
    const keep = this.docs.filter((d) => d.alive)
    this.docs = []
    this.at.clear()
    this.post = []
    this.names = []
    this.df = []
    this.sum = [0, 0, 0, 0]
    this.live = this.dead = 0
    for (const d of keep) this.put(d.path, d.facts)
  }

  /** The project's history, newest first. A commit that touched very many files says nothing about any of them. */
  setHistory(commits: Commit[]): void {
    this.commits = commits
    this.touched.clear()
    this.told.clear()
    this.toldLen.clear()
    this.toldAll = 0
    for (let c = 0; c < commits.length; c++) {
      const { files, subject } = commits[c]!
      if (!files.length || files.length > 40) continue
      const words = new Set<number>()
      for (const w of subject.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) || []) if (!isStop(w.toLowerCase())) for (const t of terms(w)) if (!isStop(t)) words.add(this.lex.id(t))
      const by = 1 / Math.sqrt(Math.max(1, files.length / 4))
      for (const f of files) {
        const list = this.touched.get(f)
        if (list) list.push(c)
        else this.touched.set(f, [c])
        for (const w of words) {
          let m = this.told.get(w)
          if (!m) this.told.set(w, (m = new Map()))
          m.set(f, (m.get(f) || 0) + by)
        }
        this.toldLen.set(f, (this.toldLen.get(f) || 0) + words.size * by)
        this.toldAll += words.size * by
      }
    }
  }

  private idf(id: number): number {
    let df = this.df[id] || 0
    if (!df) df = (this.names[id]?.length || 0) / 2
    return Math.log(1 + (this.live - df + 0.5) / (df + 0.5))
  }

  /** Works out what the first question would otherwise have to wait for. */
  prepare(): void {
    this.links()
  }

  private links(): { uses: number[][]; usedBy: number[][] } {
    if (this.linked) return this.linked
    const uses: number[][] = [], usedBy: number[][] = []
    const add = (a: number, b: number): void => {
      if (a === b || uses[a]?.includes(b)) return
      ;(uses[a] ||= []).push(b)
      ;(usedBy[b] ||= []).push(a)
    }
    const paths = new Paths(this.at.keys())
    for (const [path, i] of this.at) {
      const { imports, lang } = this.docs[i]!.facts
      for (const spec of imports) for (const to of paths.resolve(path, spec, lang)) {
        const j = this.at.get(to)
        if (j !== undefined) add(i, j)
      }
    }
    // Where a language does not say which file: a longer name only one file declares ties its users to it.
    for (const [id, docs] of this.owners()) {
      if (docs.length !== 1 || !linksByName(this.docs[docs[0]!]!.facts)) continue
      const word = this.lex.words[id]!
      const list = this.post[id]
      if (word[0] !== '=' || word.length < 7 || !list || list.length > 90) continue
      for (let k = 0; k < list.length; k += 2) {
        const j = list[k]!
        if (this.docs[j]!.alive && countIn(list[k + 1]!, USE) && this.docs[j]!.facts.lang === this.docs[docs[0]!]!.facts.lang) add(j, docs[0]!)
      }
    }
    return (this.linked = { uses, usedBy })
  }

  /** Whole names -> the files that declare them. */
  private owners(): Map<number, number[]> {
    if (this.owner) return this.owner
    const own = new Map<number, number[]>()
    for (const i of this.at.values()) {
      const d = this.docs[i]!
      if (d.kind === 'notes') continue
      const seen = new Set<number>()
      for (const s of d.facts.syms) {
        const id = this.lex.find('=' + s.n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
        if (id === undefined || seen.has(id)) continue
        seen.add(id)
        const list = own.get(id)
        if (list) list.push(i)
        else own.set(id, [i])
      }
    }
    return (this.owner = own)
  }

  /** Files that declare a name, best first: exported ones, and program files before tests. */
  declaring(name: string): { path: string; sym: Sym }[] {
    const id = this.lex.find('=' + name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    const out: { path: string; sym: Sym; rank: number }[] = []
    for (const i of (id !== undefined && this.owners().get(id)) || []) {
      const d = this.docs[i]!
      const same = d.facts.syms.filter((s) => s.n === name)
      const sym = same.find((s) => s.x) || same[0] || d.facts.syms.find((s) => s.n.toLowerCase() === name.toLowerCase())
      if (sym) out.push({ path: d.path, sym, rank: (same.length ? 4 : 0) + (sym.x ? 2 : 0) + (d.kind === 'code' ? 1 : 0) - (sym.k === 'method' ? 0.5 : 0) })
    }
    return out.sort((a, b) => b.rank - a.rank)
  }

  uses(path: string): string[] {
    const i = this.at.get(path)
    return i === undefined ? [] : (this.links().uses[i] || []).map((j) => this.docs[j]!.path)
  }

  usedBy(path: string): string[] {
    const i = this.at.get(path)
    return i === undefined ? [] : (this.links().usedBy[i] || []).map((j) => this.docs[j]!.path)
  }

  /** Files whose text holds a whole name. */
  mentioning(name: string): string[] {
    const id = this.lex.find('=' + name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    const list = id === undefined ? undefined : this.post[id]
    const out: { p: string; n: number }[] = []
    for (let k = 0; list && k < list.length; k += 2) if (this.docs[list[k]!]!.alive) out.push({ p: this.docs[list[k]!]!.path, n: countIn(list[k + 1]!, USE) + countIn(list[k + 1]!, SHOWN) })
    return out.sort((a, b) => b.n - a.n).map((x) => x.p)
  }

  /** Files that changed in the same commits, most often first. */
  together(path: string): { path: string; share: number }[] {
    const mine = this.touched.get(path)
    if (!mine || mine.length < 2) return []
    const n = new Map<string, number>()
    for (const c of mine) {
      const { files } = this.commits[c]!
      const by = 1 / Math.log2(1 + files.length)
      for (const f of files) if (f !== path && this.at.has(f)) n.set(f, (n.get(f) || 0) + by)
    }
    return [...n].map(([p, by]) => ({ path: p, share: by / (mine.length + 2) })).sort((a, b) => b.share - a.share)
  }

  /** Files changed in the newest commits, newest first. */
  latest(max: number): string[] {
    const out = new Set<string>()
    for (const c of this.commits.slice(0, 40)) {
      if (c.files.length > 40) continue
      for (const f of c.files) if (this.at.has(f) && out.size < max) out.add(f)
    }
    return [...out]
  }

  testsOf(path: string): string[] {
    const i = this.at.get(path)
    if (i === undefined) return []
    const n = new Map<string, number>()
    for (const j of this.links().usedBy[i] || []) if (this.docs[j]!.kind === 'test') n.set(this.docs[j]!.path, 2)
    const own = stemOf(path)
    for (const [p, j] of this.at) if (this.docs[j]!.kind === 'test' && own.length > 2 && stemOf(p) === own) n.set(p, (n.get(p) || 0) + 3)
    for (const t of this.together(path).slice(0, 12)) if (n.has(t.path) || (t.share > 0.12 && kindOf(t.path) === 'test')) n.set(t.path, (n.get(t.path) || 0) + 4 * t.share)
    return [...n].sort((a, b) => b[1] - a[1]).map(([p]) => p)
  }

  ask(text: string, opts: { places?: number; near?: number } = {}): Answer {
    const { w } = this
    const asked = read(text, this.lex)
    const score = new Map<number, number>()
    const why = new Map<number, Set<Why>>()
    const lines = new Map<number, number[]>()
    const mark = (i: number, y: Why): void => void (why.get(i) || why.set(i, new Set()).get(i)!).add(y)
    const mean = this.sum.map((s) => Math.max(1, s / Math.max(1, this.live)))
    // The words that tell files apart most, so that a long request costs no more than a short one.
    const words = [...asked.words].map(([id, q]) => ({ id, q, idf: this.idf(id) })).filter((x) => x.idf > 0.05).sort((a, b) => b.q * b.idf - a.q * a.idf).slice(0, 60)
    const acc = new Float64Array(this.docs.length)
    for (const { id, q, idf } of words) {
      const by = Math.min(q, 2.5) * idf
      const list = this.post[id] || []
      for (let k = 0; k < list.length; k += 2) {
        const i = list[k]!
        const d = this.docs[i]!
        if (!d.alive) continue
        const p = list[k + 1]!
        for (const f of [SYM, USE, SHOWN, NOTE]) {
          const n = countIn(p, f)
          if (n) acc[i]! += (by * w.field[f]! * n) / (n + w.k[f]! * (1 - w.b[f]! + (w.b[f]! * d.facts.len[f]!) / mean[f]!))
        }
      }
      const named = this.names[id] || []
      for (let k = 0; k < named.length; k += 2) if (this.docs[named[k]!]!.alive) acc[named[k]!]! += by * w.name * named[k + 1]!
    }
    // What was said when a file was changed before: the words people use for it, which the code may not hold.
    if (this.toldAll) {
      const avg = this.toldAll / Math.max(1, this.toldLen.size)
      for (const { id, q, idf } of words) {
        const m = this.told.get(id)
        if (!m) continue
        const h = Math.log(1 + (this.toldLen.size - m.size + 0.5) / (m.size + 0.5))
        for (const [p, n] of m) {
          const i = this.at.get(p)
          if (i === undefined) continue
          const s = w.history * Math.min(q, 2.5) * Math.min(h, idf + 1) * n / (0.8 + n * 0.2 + w.historyB * (this.toldLen.get(p)! / avg))
          acc[i]! += s
          if (s > 1.2) mark(i, 'history')
        }
      }
    }
    let top = 0
    for (let i = 0; i < acc.length; i++) {
      if (!acc[i]) continue
      acc[i]! *= w.kind[this.docs[i]!.kind]
      if (acc[i]! > top) top = acc[i]!
    }
    const unit = top || 1
    for (let i = 0; i < acc.length; i++) if (acc[i]! > unit * 0.12) { score.set(i, acc[i]! / unit); mark(i, 'words') }
    const boost = (i: number, by: number, y: Why): void => { score.set(i, (score.get(i) || 0) + by); mark(i, y) }
    // Named outright: a path, a file name, a line of a stack trace.
    let named = 0
    for (const f of asked.files) {
      for (const i of this.meant(f.text)) {
        boost(i, w.named / (1 + named * 0.05), 'named')
        named++
        if (f.line && f.line <= this.docs[i]!.facts.lines) lines.set(i, [...(lines.get(i) || []), f.line].slice(0, 6))
      }
    }
    for (const n of asked.names) {
      const found = this.declaring(n).filter((d) => d.sym.n === n || d.sym.n.length > 5)
      if (!found.length || found.length > 8) continue
      for (const d of found.slice(0, 4)) boost(this.at.get(d.path)!, (w.declared * (kindOf(d.path) === 'test' ? 0.5 : 1)) / Math.sqrt(found.length), 'declares')
    }
    // Words in quotes that a file shows, all of them: that is where they are on the screen.
    for (const phrase of asked.phrases) {
      const ids = (phrase.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) || []).filter((x) => !isStop(x.toLowerCase())).map((x) => this.lex.find(stem(x.toLowerCase())))
      if (ids.length < 2 || ids.includes(undefined)) continue
      let left: Set<number> | null = null
      for (const id of ids) {
        const list = this.post[id!] || []
        const here = new Set<number>()
        for (let k = 0; k < list.length; k += 2) if (countIn(list[k + 1]!, SHOWN) && this.docs[list[k]!]!.alive && (!left || left.has(list[k]!))) here.add(list[k]!)
        left = here
      }
      if (left?.size && left.size <= 8) for (const i of left) boost(i, (w.shown * w.kind[this.docs[i]!.kind]) / Math.sqrt(left.size), 'shows')
    }
    // What is tied to the best of them, by import and by having changed together.
    const first = [...score].sort((a, b) => b[1] - a[1]).slice(0, 15)
    const links = this.links()
    const lift = new Map<number, number>()
    const raise = (i: number, by: number, y: Why): void => {
      if (by < 0.004) return
      lift.set(i, (lift.get(i) || 0) + by)
      if (by > 0.02) mark(i, y)
    }
    for (const [i, s] of first) {
      for (const [list, back, y] of [[links.uses[i], links.usedBy, 'used'], [links.usedBy[i], links.uses, 'imports']] as const) {
        if (!list) continue
        for (const j of list) raise(j, (w.neighbour * Math.min(s, 1.5)) / Math.sqrt(1 + (back[j]?.length || 0) * 0.2 + list.length * 0.1), y)
      }
      for (const t of this.together(this.docs[i]!.path).slice(0, 25)) raise(this.at.get(t.path)!, w.together * Math.min(s, 1.5) * t.share, 'together')
    }
    for (const [i, by] of lift) score.set(i, (score.get(i) || 0) + by * w.kind[this.docs[i]!.kind])
    for (const [i, s] of score) {
      const list = this.touched.get(this.docs[i]!.path)
      if (!list) continue
      let r = 0
      for (const c of list.slice(0, 30)) r += Math.exp(-c / 40)
      if (r > 0.01) score.set(i, s * (1 + w.recent * Math.log1p(r)))
    }
    const ranked = [...score].sort((a, b) => b[1] - a[1] || (this.docs[a[0]]!.path < this.docs[b[0]]!.path ? -1 : 1))
    const place = ([i, s]: [number, number]): Place => ({ path: this.docs[i]!.path, score: s, why: [...(why.get(i) || [])], kind: this.docs[i]!.kind, at: lines.get(i) })
    const places = ranked.slice(0, opts.places ?? 8).map(place)
    const taken = new Set(places.map((p) => p.path))
    const near = ranked.slice(places.length, places.length + (opts.near ?? 6)).map(place)
    for (const p of near) taken.add(p.path)
    const tests: Place[] = []
        // How much of what was asked one of the best places answers to, weighed by how telling the words are. One or two
    // everyday words say little, whatever they meet; a name declared here or a line shown here says a lot.
    let all = (asked.told - asked.words.size) * Math.log(1 + this.live) * 0.7
    for (const { q, idf } of words) all += q * idf
    let sure = named ? 1 : 0
    for (const [i] of all && !named ? ranked.slice(0, 3) : []) {
      let have = 0, met = why.get(i)?.has('declares') || why.get(i)?.has('shows') ? 2 : 0
      for (const { id, q, idf } of words) if (this.holds(i, id)) { have += q * idf; if (this.lex.words[id]![0] !== '=') met += Math.min(1, idf / 1.5) }
      sure = Math.max(sure, (have / all) * Math.min(1, met / 3) ** 2)
    }
    return { places, near, tests, sure, asked }
  }

  private holds(i: number, id: number): boolean {
    const d = this.docs[i]!
    if (d.name.has(id) || this.told.get(id)?.has(d.path)) return true
    const { post } = d.facts
    for (let k = 0; k < post.length; k += 2) if (post[k] === id) return true
    return false
  }

  /** The files a path or a file name in a request means. Several of one name: too vague to count. */
  private meant(text: string): number[] {
    const p = text.replace(/^\/+/, '')
    const own = this.at.get(p)
    if (own !== undefined) return [own]
    const low = p.toLowerCase()
    const out: number[] = []
    const bits = low.split('/')
    for (const [path, i] of this.at) {
      const l = path.toLowerCase()
      if (l === low || l.endsWith('/' + low) || (bits.length > 1 && low.endsWith('/' + l))) out.push(i)
      if (out.length > 3) return []
    }
    return out
  }

  /** The names in a file that answer to the question, with their lines; what it exports when none does. */
  symbols(path: string, asked: Asked, max = 6): Sym[] {
    const facts = this.facts(path)
    if (!facts) return []
    const wanted = new Set(asked.names)
    const list = facts.syms.map((s, at) => {
      let by = wanted.has(s.n) ? 12 : 0
      const seen = new Set<string>()
      for (const p of parts(s.n)) {
        const t = stem(p.toLowerCase())
        if (seen.has(t)) continue
        seen.add(t)
        const id = this.lex.find(t)
        const q = id === undefined ? undefined : asked.words.get(id)
        if (q) by += q * this.idf(id!)
      }
      return { s, at, by: by ? by / Math.sqrt(seen.size) + (s.x ? 0.5 : 0) : 0 }
    })
    return list.filter((x) => x.by > 0).sort((a, b) => b.by - a.by || a.at - b.at).slice(0, max).map((x) => x.s)
  }

  /** How telling a word is, for finding the lines of a file that answer. */
  weigh(asked: Asked): Map<number, number> {
    const out = new Map<number, number>()
    for (const [id, q] of asked.words) out.set(id, q * this.idf(id))
    return out
  }
}

const stemOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1).replace(/\.\w+$/, '').replace(/^test_|(?:[._-](?:test|spec|tests|e2e)|_test|Tests?|Spec)$/g, '').toLowerCase()
