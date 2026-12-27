// Which line of a text is which line of the text before it: through moving, indenting, reformatting and renaming.
// Pure, and no words of a file are kept: a line is remembered by a number and a rough fingerprint of its letters.

/** A line of a file, or one sentence of a long line in a document. */
export interface Unit { text: string; line: number; col: number; k: number }
/** What is remembered of a line. `o`: the request it is from, 0 for not known. `p`: the one before that, whose words are partly still in it. `c`: changed so often since, by hand or by a renaming. */
export interface Mark { k: number; s: bigint; o: number; p: number; c: number }

const PROSE = /\.(?:md|mdx|markdown|txt|rst|adoc|text|html?)$/i
const LONG = 90

/** Spaces, the kind of quotes and a comma or semicolon at the end say nothing. */
const norm = (s: string): string => s.replace(/^\uFEFF/, '').replace(/['`‘’“”]/g, '"').replace(/\s+/g, '').replace(/[,;]+$/, '')

const QUOTES = new Set([...'\'`‘’“”'].map((c) => c.charCodeAt(0)))
/** The number of a line, 48 bits of `norm` without making that text: there are very many lines. 0 only for an empty one. */
function keyOf(s: string): number {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  let end = s.length
  const space = (c: number): boolean => c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0xfeff || (c >= 0x2000 && c <= 0x200a) || c === 0x3000
  for (; end; end--) { const c = s.charCodeAt(end - 1); if (!space(c) && c !== 44 && c !== 59) break }
  let any = false
  for (let i = 0; i < end; i++) {
    let ch = s.charCodeAt(i)
    if (space(ch)) continue
    if (QUOTES.has(ch)) ch = 34
    any = true
    a = Math.imul(a ^ ch, 2654435761)
    b = Math.imul(b ^ ch, 1597334677)
  }
  if (!any) return 0
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return ((b >>> 0) & 0xffff) * 4294967296 + (a >>> 0) || 1
}

export function unitsOf(file: string, text: string): Unit[] {
  const out: Unit[] = []
  const prose = PROSE.test(file)
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  lines.forEach((raw, i) => {
    const whole = raw.replace(/\r$/, '')
    let col = 0
    const parts = prose && whole.length > LONG ? whole.split(/(?<=[.!?…]["')\]*_]{0,3})\s+(?=[\p{Lu}\p{N}"'(\[*_])/u) : [whole]
    for (const part of parts) {
      const at = parts.length > 1 ? whole.indexOf(part, col) : 0
      out.push({ text: part, line: i + 1, col: at, k: keyOf(part) })
      col = at + part.length
    }
  })
  return out
}

/** The pairs of letters in it, as 64 bits: two lines that say nearly the same have nearly the same. */
export function sketchOf(text: string): bigint {
  const s = norm(text).toLowerCase()
  let lo = 0
  let hi = 0
  for (let i = 0; i + 1 < s.length; i++) {
    const n = Math.imul(s.charCodeAt(i) * 31 + s.charCodeAt(i + 1), 2654435761) >>> 26
    if (n < 32) lo |= 1 << n
    else hi |= 1 << (n - 32)
  }
  return (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0)
}
const ones = (x: bigint): number => { let n = 0; for (let v = x; v; v &= v - 1n) n++; return n }
export const alike = (a: bigint, b: bigint): number => { const all = ones(a) + ones(b); return all ? (2 * ones(a & b)) / all : 0 }

// ───────────── words ─────────────

interface Token { t: string; w: number; of: number }
const TOKEN = /[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu
/** Brackets, commas and quotes come and go with the layout. */
const LAYOUT = /^["'`‘’“”,;(){}[\]\\]$/
const isWord = (t: string): boolean => /[\p{L}\p{N}_$]/u.test(t)
const weigh = (t: string): number => (isWord(t) ? 1 + Math.min(t.length, 12) / 4 : 0.5)
const tokensOf = (text: string, of: number): Token[] => (text.match(TOKEN) || []).filter((t) => !LAYOUT.test(t)).map((t) => ({ t, w: weigh(t), of }))
/** Enough in it to be told from any other line. */
const telling = (text: string): number => { const n = norm(text); return /[\p{L}\p{N}]/u.test(n) ? n.length : 0 }

/** The longest common run of two lists, the heavier ones first. Pairs of places, in order. Null: too long to try. */
function common(n: number, m: number, same: (i: number, j: number) => number, most = 3_000_000): [number, number][] | null {
  if (!n || !m) return []
  if (n * m > most) return null
  const w = m + 1
  const best = new Float32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const s = same(i, j)
    best[i * w + j] = Math.max(s ? best[(i + 1) * w + j + 1] + s : 0, best[(i + 1) * w + j], best[i * w + j + 1])
  }
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m;) {
    const s = same(i, j)
    if (s && best[i * w + j] === Math.fround(best[(i + 1) * w + j + 1] + s)) { out.push([i, j]); i++; j++ } else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++
    else j++
  }
  return out
}

// ───────────── the same lines ─────────────

/** For each new line the old one it is, or -1. Lines that are there once on both sides hold the rest in place. */
export function align(x: readonly { k: number }[], y: readonly { k: number }[], heavy: (j: number) => number): Int32Array {
  const to = new Int32Array(y.length).fill(-1)
  const work: [number, number, number, number][] = [[0, x.length, 0, y.length]]
  while (work.length) {
    let [a, b, c, d] = work.pop()!
    while (a < b && c < d && x[a].k === y[c].k) to[c++] = a++
    while (a < b && c < d && x[b - 1].k === y[d - 1].k) to[--d] = --b
    if (a >= b || c >= d) continue
    const count = new Map<number, [number, number, number, number]>()
    for (let i = a; i < b; i++) { const e = count.get(x[i].k); if (e) e[0]++; else count.set(x[i].k, [1, i, 0, -1]) }
    for (let j = c; j < d; j++) { const e = count.get(y[j].k); if (e) { e[2]++; e[3] = j } }
    const once = [...count].filter(([k, e]) => k && e[0] === 1 && e[2] === 1).map(([, e]) => [e[1], e[3]] as const).sort((p, q) => p[0] - q[0])
    const chain = rising(once)
    if (chain.length) {
      let [i, j] = [a, c]
      for (const [p, q] of [...chain, [b, d] as const]) {
        work.push([i, p, j, q])
        if (p < b) to[q] = p
        i = p + 1
        j = q + 1
      }
      continue
    }
    for (const [i, j] of common(b - a, d - c, (p, q) => (x[a + p].k === y[c + q].k ? 0.1 + heavy(c + q) : 0)) || []) to[c + j] = a + i
  }
  return to
}

/** The longest part of the pairs in which both sides go up. */
function rising(list: readonly (readonly [number, number])[]): (readonly [number, number])[] {
  const ends: number[] = []
  const before = new Int32Array(list.length).fill(-1)
  list.forEach(([, q], i) => {
    let lo = 0
    let hi = ends.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[ends[mid]][1] < q) lo = mid + 1; else hi = mid }
    before[i] = lo ? ends[lo - 1] : -1
    ends[lo] = i
  })
  const out: (readonly [number, number])[] = []
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]) out.push(list[i])
  return out.reverse()
}

// ───────────── one change ─────────────

/** A file before: what is remembered of it, and its words where a copy is still there. */
export interface Was { path: string; marks: Mark[]; text?: string | null }
/** A file after; null when it is gone. */
export interface Is { path: string; text: string | null }

export interface Change {
  was: Was[]
  is: Is[]
  /** The request that made it. 0: nobody known did, by hand or by another program. */
  by: number
  /** Lines that went away lately, by their number: put back by hand they are what they were. */
  gone?: (k: number) => Mark | undefined
  /** By hand: lines cut from a file that is not among these. */
  elsewhere?: (k: number) => Mark | undefined
  /** Something else may have changed the file as well: only lines with these numbers are surely this request's. */
  only?: ReadonlySet<number>
}
export interface Lost { path: string; line: number; mark: Mark; /** What it became, when it was not taken out. */ became?: string }
export interface Changed { files: Map<string, Mark[]>; lost: Lost[]; /** The new name of a file that was renamed. */ renamed: Map<string, string> }

interface Old { f: number; i: number; mark: Mark; text?: string; line: number; used: boolean }

const ALIKE = 0.6
const SKETCH = 0.76

const markOf = (u: Unit, o: number, p = 0, c = 0): Mark => ({ k: u.k, s: o || p ? sketchOf(u.text) : 0n, o, p, c })
export const marksOf = (units: Unit[], o: number): Mark[] => units.map((u) => markOf(u, o))

export function follow(ch: Change): Changed {
  const { was, is, by } = ch
  const news = is.map((f) => (f.text === null ? null : unitsOf(f.path, f.text)))
  const olds: Old[][] = was.map((f, n) => {
    const words = typeof f.text === 'string' ? unitsOf(f.path, f.text) : undefined
    const fits = words?.length === f.marks.length ? words : undefined
    return f.marks.map((mark, i) => ({ f: n, i, mark, text: fits?.[i].text, line: fits?.[i].line ?? i + 1, used: false }))
  })
  // Which file is which.
  const from = new Map<number, number>()
  const taken = new Set<number>()
  is.forEach((f, n) => { const w = was.findIndex((o) => o.path === f.path); if (w >= 0 && f.text !== null) { from.set(n, w); taken.add(w) } })
  const share = (a: readonly { k: number }[], b: readonly { k: number }[]): number => {
    const have = new Map<number, number>()
    for (const m of a) if (m.k) have.set(m.k, (have.get(m.k) || 0) + 1)
    let n = 0
    for (const m of b) { const h = m.k && have.get(m.k); if (h) { n++; have.set(m.k, h - 1) } }
    return n / Math.max(1, Math.min(a.filter((m) => m.k).length, b.filter((m) => m.k).length))
  }
  const renamed = new Map<string, string>()
  const pairs = is.flatMap((f, n) => (from.has(n) || !news[n] ? [] : was.flatMap((o, w) => {
    if (taken.has(w)) return []
    const s = share(o.marks, news[n]!)
    return s >= 0.5 && Math.min(o.marks.length, news[n]!.length) * 3 >= Math.max(o.marks.length, news[n]!.length) ? [{ n, w, s }] : []
  }))).sort((a, b) => b.s - a.s)
  for (const { n, w } of pairs) if (!from.has(n) && !taken.has(w)) { from.set(n, w); taken.add(w); renamed.set(was[w].path, is[n].path) }

  // The same lines in the same order.
  const match: (Old | undefined)[][] = news.map((units, n) => {
    if (!units) return []
    const w = from.get(n)
    if (w === undefined) return units.map(() => undefined)
    const to = align(olds[w].map((o) => o.mark), units, (j) => Math.min(telling(units[j].text), 40) / 40)
    return units.map((_, j) => { const o = to[j] < 0 ? undefined : olds[w][to[j]]; if (o) o.used = true; return o })
  })
  moves(news, match, olds)

  const files = new Map<string, Mark[]>()
  const lost: Lost[] = []
  const say = (o: Old, became?: string): void => { lost.push({ path: was[o.f].path, line: o.line, mark: o.mark, ...(became ? { became } : {}) }) }
  const swaps = swapsOf(news, match, olds, from, was)
  news.forEach((units, n) => {
    if (!units) return
    const marks: Mark[] = new Array(units.length)
    const fresh = (j: number, o?: Old, sim = 0): void => {
      const u = units[j]
      if (!by || (ch.only && !ch.only.has(u.k))) {
        // By hand. Most of the line is still there: it is the same line, changed.
        const back = telling(u.text) >= 8 ? ch.gone?.(u.k) || ch.elsewhere?.(u.k) : undefined
        if (back) marks[j] = { ...back }
        else if (o && sim >= ALIKE) marks[j] = markOf(u, o.mark.o, o.mark.p, o.mark.o ? Math.min(255, o.mark.c + 1) : 0)
        else marks[j] = markOf(u, 0)
      } else marks[j] = markOf(u, by, o && sim >= 0.34 ? (o.mark.o === by ? o.mark.p : o.mark.o) : 0, o?.mark.o === by && sim >= ALIKE ? o.mark.c : 0)
    }
    for (let j = 0; j < units.length;) {
      if (match[n][j]) { marks[j] = { ...match[n][j]!.mark }; j++; continue }
      let end = j
      while (end < units.length && !match[n][end]) end++
      const gap = gapOf(olds, match[n], j, end, from.get(n))
      const own = pairUp(gap, units.slice(j, end))
      for (let q = j; q < end; q++) {
        const p = own[q - j]
        if (p.old) p.old.used = true
        if (p.old && p.same) marks[q] = { ...markOf(units[q], p.old.mark.o, p.old.mark.p, p.old.mark.c) }
        else if (p.old && p.old.mark.o !== by && swaps(p.old, units[q].text)) marks[q] = markOf(units[q], p.old.mark.o, p.old.mark.p, p.old.mark.o ? Math.min(255, p.old.mark.c + 1) : 0)
        else {
          fresh(q, p.old, p.sim)
          if (p.old) say(p.old, units[q].text)
        }
      }
      j = end
    }
    files.set(is[n].path, marks)
  })
  for (const list of olds) for (const o of list) if (!o.used) say(o)
  return { files, lost, renamed }
}

/**
 * A request over several files and steps, looked at as a whole: lines that one step of it took away and another put
 * somewhere else were moved. `lost`: what it took away, in its order. The marks are put right in place.
 */
export function settle(files: { units: Unit[]; marks: Mark[] }[], lost: Lost[], by: number): void {
  const olds = [...new Set(lost.map((l) => l.path))].map((p, f) => lost.filter((l) => l.path === p && l.mark.o !== by).sort((a, b) => a.line - b.line).map((l, i): Old => ({ f, i, mark: l.mark, line: l.line, used: false })))
  if (!olds.some((o) => o.length)) return
  const held: Old = { f: -1, i: -1, mark: { k: 0, s: 0n, o: 0, p: 0, c: 0 }, line: 0, used: true }
  const match = files.map((f) => f.units.map((_, j): Old | undefined => (f.marks[j].o === by ? undefined : held)))
  moves(files.map((f) => f.units), match, olds)
  files.forEach((f, n) => match[n].forEach((o, j) => { if (o && o !== held) f.marks[j] = { ...o.mark } }))
}

/** Lines that stand somewhere else now, whole stretches first. A lone line has to be one that can be told from others. */
function moves(news: (Unit[] | null)[], match: (Old | undefined)[][], olds: Old[][]): void {
  const pool = new Map<number, Old[]>()
  for (const list of olds) for (const o of list) if (!o.used && o.mark.k) pool.set(o.mark.k, [...(pool.get(o.mark.k) || []), o])
  if (!pool.size) return
  const runs: { n: number; j: number; list: Old[]; w: number }[] = []
  news.forEach((units, n) => {
    if (!units) return
    for (let j = 0; j < units.length; j++) {
      if (match[n][j]) continue
      for (const o of (pool.get(units[j].k) || []).slice(0, 40)) {
        const prev = olds[o.f][o.i - 1]
        // Its beginning is counted already.
        if (j && !match[n][j - 1] && prev && !prev.used && prev.mark.k === units[j - 1].k && units[j - 1].k) continue
        const list: Old[] = []
        let w = 0
        for (let q = 0; j + q < units.length && !match[n][j + q]; q++) {
          const at = olds[o.f][o.i + q]
          if (!at || at.used || at.mark.k !== units[j + q].k) break
          list.push(at)
          w += Math.min(telling(units[j + q].text), 60)
        }
        runs.push({ n, j, list, w })
      }
    }
  })
  const strong = (units: Unit[], j: number, len: number): boolean => {
    let good = 0
    for (let q = j; q < j + len; q++) { const t = telling(units[q].text); if (t >= 18) return true; if (t >= 8) good++ }
    return good >= 2
  }
  for (const r of runs.sort((a, b) => b.w - a.w)) {
    const units = news[r.n]!
    // What is left of it once the longer ones have taken theirs.
    for (let q = 0; q < r.list.length;) {
      let e = q
      while (e < r.list.length && !r.list[e].used && !match[r.n][r.j + e]) e++
      if (e > q && strong(units, r.j + q, e - q)) for (let i = q; i < e; i++) { match[r.n][r.j + i] = r.list[i]; r.list[i].used = true }
      q = Math.max(e, q + 1)
    }
  }
}

/** The old lines that stood where these new ones stand: between the same neighbours. */
function gapOf(olds: Old[][], match: (Old | undefined)[], j: number, end: number, home: number | undefined): Old[] {
  const up = match[j - 1]
  const down = match[end]
  const free = (list: Old[], at: number, by: 1 | -1, stop: number): Old[] => {
    const out: Old[] = []
    for (let i = at; i >= 0 && i < list.length && i !== stop && !list[i].used; i += by) out.push(list[i])
    return by > 0 ? out : out.reverse()
  }
  if (up && down && up.f === down.f && up.i < down.i) return olds[up.f].slice(up.i + 1, down.i).filter((o) => !o.used)
  const after = up ? free(olds[up.f], up.i + 1, 1, -1) : []
  const before = down ? free(olds[down.f], down.i - 1, -1, -1) : []
  const all = [...after, ...before.filter((o) => !after.includes(o))]
  if (all.length || up || down || home === undefined) return all
  return olds[home].filter((o) => !o.used)
}

interface Paired { old?: Old; /** Only the layout is another. */ same?: boolean; sim: number }

/** Which old line each of these is, by the words they share. */
function pairUp(gap: Old[], units: Unit[]): Paired[] {
  const out: Paired[] = units.map(() => ({ sim: 0 }))
  if (!gap.length) return out
  if (gap.some((o) => o.text === undefined)) {
    // No copy is left to compare with: only the fingerprints, in their order.
    const s = units.map((u) => sketchOf(u.text))
    for (const [i, j] of common(gap.length, units.length, (i, j) => { const a = gap[i].mark.s ? alike(gap[i].mark.s, s[j]) : 0; return a >= SKETCH ? a : 0 }, 1_000_000) || []) out[j] = { old: gap[i], sim: ALIKE }
    return out
  }
  const x = gap.flatMap((o, i) => tokensOf(o.text!, i))
  const y = units.flatMap((u, i) => tokensOf(u.text, i))
  const list = common(x.length, y.length, (i, j) => (x[i].t === y[j].t ? x[i].w : 0))
  if (!list) return out
  const all = (t: Token[], n: number): number[] => { const w = new Array<number>(n).fill(0); for (const a of t) w[a.of] += a.w; return w }
  const [wx, wy] = [all(x, gap.length), all(y, units.length)]
  const kept = new Array<number>(gap.length).fill(0)
  const by = units.map(() => new Map<number, number>())
  for (const [i, j] of list) { kept[x[i].of] += x[i].w; const m = by[y[j].of]; m.set(x[i].of, (m.get(x[i].of) || 0) + x[i].w) }
  const whole = (i: number): boolean => wx[i] - kept[i] < 0.01
  units.forEach((u, j) => {
    const [best, got] = [...by[j]].sort((a, b) => b[1] - a[1])[0] || [-1, 0]
    if (best < 0) return
    const sum = [...by[j].values()].reduce((a, b) => a + b, 0)
    const same = wy[j] - sum < 0.01 && [...by[j].keys()].every(whole)
    let sim = (2 * got) / (wx[best] + wy[j])
    // A letter in a word, or a short line: what the letters say.
    if (sim < ALIKE) { const a = alike(sketchOf(gap[best].text!), sketchOf(u.text)); if (a >= SKETCH + 0.06) sim = Math.max(sim, ALIKE) }
    out[j] = { old: gap[best], same, sim }
  })
  // One line cannot have become two different ones: the nearer keeps it, unless it was only broken in two.
  const mine = new Map<Old, number>()
  out.forEach((p, j) => { if (p.old && !p.same) { const o = mine.get(p.old); if (o === undefined || out[o].sim < p.sim) mine.set(p.old, j) } })
  return out.map((p, j) => (p.old && !p.same && mine.get(p.old) !== j ? { sim: 0 } : p))
}

/** Names swapped for another everywhere, in the same way: says whether that is all that happened to a line. */
function swapsOf(news: (Unit[] | null)[], match: (Old | undefined)[][], olds: Old[][], from: Map<number, number>, was: Was[]): (o: Old, now: string) => boolean {
  const left = new Set<string>()
  const seen = new Map<string, number>()
  let read = false
  const all = (): void => {
    read = true
    news.forEach((units) => units?.forEach((u) => { for (const t of u.text.match(TOKEN) || []) left.add(t) }))
    // How many lines each word was in, over all files of this change.
    was.forEach((_, w) => olds[w].forEach((o) => { for (const t of new Set(o.text?.match(TOKEN) || [])) seen.set(t, (seen.get(t) || 0) + 1) }))
  }
  return (o, now) => {
    if (o.text === undefined) return false
    const x = tokensOf(o.text, 0)
    const y = tokensOf(now, 0)
    if (x.length !== y.length) return false
    if (!read) all()
    let n = 0
    for (let i = 0; i < x.length; i++) {
      if (x[i].t === y[i].t) continue
      if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(x[i].t) || !/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(y[i].t)) return false
      if (left.has(x[i].t) || (seen.get(x[i].t) || 0) < 2) return false
      n++
    }
    return n > 0
  }
}
