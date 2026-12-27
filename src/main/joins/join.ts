// Two changes to one file, joined where nothing contradicts. No model: the file is looked at as rows and words, what
// each of the two did is told apart (put in, taken out, changed, moved, indented, wrapped anew), and where both did
// something to the same thing it is left alone. What comes out is checked by a second pair of eyes (check.ts), which
// knows nothing of how it was made.
import { checkJoin } from './check'
import { closes, isLock, kindOf, match, matchRows, letGo, ordered, row, rowsOf, says, shape, textOf, wide, wordsOf, type Kind, type Row } from './rows'
import { joinCells, joinWords } from './words'

export interface JoinIn { base: string; mine: string; theirs: string; file: string }
export type Joined = { ok: true; text: string } | { ok: false; why: string }

const LIMIT = 2_000_000
class Apart extends Error {}
const apart = (why: string): never => { throw new Apart(why) }

export async function joinTexts(o: JoinIn): Promise<Joined> {
  const kind = kindOf(o.file)
  if (isLock(o.file)) return { ok: false, why: 'a program writes this file' }
  if (!kind) return { ok: false, why: 'it could not be checked afterwards' }
  const texts = [o.base, o.mine, o.theirs]
  if (texts.some((t) => t.length > LIMIT || t.includes('\0') || /^(<{7}|>{7}) /m.test(t))) return { ok: false, why: 'it is no plain text to join' }
  // Line ends and the mark at the front are no change of the content: whoever changed them has it their way.
  const three = <T>(b: T, m: T, t: T): T => (m !== b ? m : t)
  const crlf = texts.map((t) => (t.match(/\r\n/g)?.length || 0) * 2 > (t.match(/\n/g)?.length || 0))
  const bom = texts.map((t) => t.startsWith('\ufeff'))
  const [b, m, t] = texts.map((x) => x.replace(/^\ufeff/, '').replace(/\r\n/g, '\n'))
  if ([b, m, t].some((x) => longest(x) > 20_000)) return { ok: false, why: 'a program writes this file' }
  let text: string
  if (m === t || t === b) text = m
  else if (m === b) text = t
  else {
    try {
      text = together(b, m, t, kind)
    } catch (e) {
      letGo()
      if (e instanceof Apart) return { ok: false, why: e.message }
      throw e
    }
    const wrong = await checkJoin({ base: b, mine: m, theirs: t, out: text, kind, file: o.file })
    letGo()
    if (wrong) return { ok: false, why: wrong }
  }
  if (three(crlf[0], crlf[1], crlf[2])) text = text.replace(/\n/g, '\r\n')
  return { ok: true, text: (three(bom[0], bom[1], bom[2]) ? '\ufeff' : '') + text }
}

const longest = (x: string): number => { let most = 0, at = 0; for (let i = x.indexOf('\n'); i >= 0; i = x.indexOf('\n', at)) { most = Math.max(most, i - at); at = i + 1 } return Math.max(most, x.length - at) }

function together(base: string, mine: string, theirs: string, kind: Kind): string {
  let [b, m, t] = [base, mine, theirs].map((x) => rowsOf(x, kind))
  // What one of them moved or wrapped is moved and wrapped in the other two as well; then only the rest is left to join.
  for (let i = 0; i < 24; i++) {
    const next = wrapped(b, m, t, kind) || wrapped(b, t, m, kind)?.swap() || moved(b, m, t, kind) || moved(b, t, m, kind)?.swap()
    if (!next) break
    ;[b, m, t] = next.rows
  }
  const out = rowsJoined(b, m, t, kind)
  const ends = [base, mine, theirs].map((x) => x.endsWith('\n') || !x)
  return out.join('\n') + ((ends[1] !== ends[0] ? ends[1] : ends[2]) || ends[1] ? '\n' : '')
}
interface Three { rows: [Row[], Row[], Row[]]; swap(): Three }
const three = (b: Row[], m: Row[], t: Row[]): Three => ({ rows: [b, m, t], swap: () => three(b, t, m) })

// ───────────── what one side did ─────────────

interface Side {
  /** For each row of the base its row here: the same one, or the one it became. -1: gone. */
  to: Int32Array
  /** What was put in before each row of the base (and at the end). */
  ins: Map<number, Row[]>
  /** Where the first of those stands here. */
  at: Map<number, number>
}

const words = new WeakMap<Row, string[]>()
const wordsIn = (r: Row, kind: Kind): string[] => {
  let w = words.get(r)
  if (!w) words.set(r, (w = wordsOf(r.body, kind).map((x) => x.s)))
  return w
}
/** The name a row stands for: a key, a function, a property, the first cell. */
export function called(r: Row, kind: Kind): string {
  const s = r.body
  const g = (re: RegExp): string => re.exec(s)?.slice(1).find(Boolean) || ''
  if (kind === 'json') return g(/^("(?:\\.|[^"\\])*")\s*:/)
  if (kind === 'yaml') return g(/^(?:- +)*([^\s#:][^#:]*?)\s*:(?:\s|$)/)
  if (kind === 'csv') return s.split(/[,\t]/)[0].trim()
  if (kind === 'css') return g(/^([\w-]+)\s*:(?!.*\{)/) || (r.sep.includes('{') ? s : '')
  if (kind === 'md') return s.startsWith('|') ? s.split('|')[1]?.trim() || '' : ''
  if (kind === 'py') return g(/^(?:async\s+)?((?:def|class)\s+\w+)/) || g(/^([\w.]+|["'][^"']*["'])\s*(?::[^=]+)?(?:=(?!=)|:\s)/)
  if (kind === 'code') return g(/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|const|let|var|namespace)\s+([\w$]+)/) || g(/^(?:(?:public|private|protected|static|readonly|async|get|set|override)\s+)*([\w$]+|["'][^"']*["'])\??\s*(?::|=(?![=>])|\([^)]*\)\s*(?::[^{]+)?\{$)/)
  return ''
}
function alike(a: Row, b: Row, kind: Kind): number {
  if (!says(a) || !says(b)) return 0
  const [x, y] = [wordsIn(a, kind), wordsIn(b, kind)]
  const left = new Map<string, number>()
  for (const w of x) left.set(w, (left.get(w) || 0) + 1)
  let both = 0, all = 0
  const size = (w: string): number => (/[\p{L}\p{N}]/u.test(w) ? 3 : 1)
  for (const w of x) all += size(w)
  for (const w of y) { all += size(w); const n = left.get(w) || 0; if (n) { both += 2 * size(w); left.set(w, n - 1) } }
  // A row that only got more is still that row, also beside a new one that looks much like it did before.
  const grew = x.length > 4 && y.length > x.length && [...left.values()].every((n) => n === 0)
  const same = Math.max(both / all, grew ? 0.95 : 0)
  const [p, q] = [called(a, kind), called(b, kind)]
  if (p && p === q) return 0.7 + same * 0.3
  if (p && q && (kind === 'csv' || same < 0.6)) return kind === 'csv' && same >= 0.6 ? same : 0
  return same
}

function sideOf(b: Row[], s: Row[], kind: Kind): Side {
  const raw = matchRows(b, s)
  const to = raw.slice()
  // Between two rows that stayed: which row became which.
  for (let x = 0, y = 0; x <= b.length; x++) {
    if (x < b.length && raw[x] < 0) continue
    const end = x < b.length ? raw[x] : s.length
    let i = x
    while (i > 0 && raw[i - 1] < 0) i--
    const n = x - i, k = end - y
    if (n && k && n * k <= 250_000) {
      const w = k + 1
      const best = new Float32Array((n + 1) * w), pair = new Uint8Array(n * k)
      for (let p = n - 1; p >= 0; p--) for (let q = k - 1; q >= 0; q--) {
        let top = Math.max(best[(p + 1) * w + q], best[p * w + q + 1])
        const like = alike(b[i + p], s[y + q], kind)
        if (like >= 0.5 && like + best[(p + 1) * w + q + 1] > top + 1e-6) { top = like + best[(p + 1) * w + q + 1]; pair[p * k + q] = 1 }
        best[p * w + q] = top
      }
      for (let p = 0, q = 0; p < n && q < k;) {
        if (pair[p * k + q]) to[i + p++] = y + q++
        else if (best[(p + 1) * w + q] >= best[p * w + q + 1]) p++
        else q++
      }
    }
    y = end + 1
  }
  const ins = new Map<number, Row[]>()
  const at = new Map<number, number>()
  let g = 0
  // What was put in stands before the row that follows it; where rows went at the same place, before the first of them.
  const back = new Int32Array(s.length).fill(-1)
  to.forEach((y, x) => { if (y >= 0) back[y] = x })
  for (let y = 0; y < s.length; y++) {
    if (back[y] >= 0) g = back[y] + 1
    else if (ins.has(g)) ins.get(g)!.push(s[y])
    else { ins.set(g, [s[y]]); at.set(g, y) }
  }
  return { to, ins, at }
}

// ───────────── the join itself ─────────────

const blank = (r: Row): boolean => !r.key
const full = (rows: Row[]): Row[] => rows.filter((r) => r.key)
const tilt = (rows: Row[]): number => rows.reduce((k, r) => k + r.net, 0)
const level = (rows: Row[]): boolean => { let at = 0; for (const r of rows) { if (at + r.low < 0) return false; at += r.net } return at === 0 }
const shift = (r: Row, from: string, to: string, kind: Kind): Row => {
  if (from === to || !r.key) return r
  if (to.startsWith(from) && r.ind.startsWith(from)) return row(to + r.ind.slice(from.length) + r.raw.slice(r.ind.length), kind)
  if (from.startsWith(to) && r.ind.startsWith(from)) return row(to + r.ind.slice(from.length) + r.raw.slice(r.ind.length), kind)
  return apart('the two are indented in different ways')
}
/** Entries, functions, rules: rows that only mean something together. */
function things(rows: Row[], kind: Kind): Row[][] {
  const out: Row[][] = []
  const all = full(rows)
  const least = Math.min(...all.map((r) => wide(r.ind)))
  let at = 0, lead = false, fence = false
  for (const r of rows) {
    const starts = r.key && wide(r.ind) === least && at === 0 && !closes(r) && !lead && !fence
    if (starts || !out.length) out.push([])
    out[out.length - 1].push(r)
    if (kind === 'md' && /^(```|~~~)/.test(r.body)) fence = !fence
    at += r.net
    if (r.key) lead = kind === 'py' || kind === 'code' ? /^(@[\w.]+(\(.*\))?$|#|\/\/|\/\*|\*)/.test(r.body) : /^(\/\*|<!--|#(?=\s).*$)/.test(r.body) && kind !== 'md' && !/\*\/\s*\S|-->\s*\S/.test(r.body)
  }
  return out
}
/** Whole pieces of one sort on one depth: that one is gone says nothing about the other. */
function beside(added: Row[], gone: Row[], kind: Kind): boolean {
  const sort = (r: Row): string => (kind === 'md' ? /^([-*+]|\d+[.)]|\|)/.exec(r.body)?.[1].replace(/\d+/, '1') || 'x' : kind === 'yaml' ? String(/^- /.test(r.body)) : '')
  const note = (r: Row): boolean => kind !== 'md' && /^(#(?!\w)|\/\/|\/\*|<!--)/.test(r.body)
  const top = (rows: Row[]): Row[] | null => (level(rows) && !note(rows[rows.length - 1]) && !closes(rows[0]) && rows.every((r) => wide(r.ind) >= wide(rows[0].ind)) ? rows.filter((r) => r.ind === rows[0].ind && !closes(r)) : null)
  const [p, q] = [top(added), top(gone)]
  if (!p || !q || p[0].ind !== q[0].ind) return false
  if (kind === 'md' && sort(p[0]) === 'x') return false
  return [...p, ...q].every((r) => sort(r) === sort(p[0]))
}
const sayAll = (rows: Row[]): string => full(rows).map((r) => r.key).join('\n')

function rowsJoined(b: Row[], m: Row[], t: Row[], kind: Kind): string[] {
  const x = sideOf(b, m, kind), y = sideOf(b, t, kind)
  const out: Row[] = []
  const n = b.length
  const rowAt = (rows: Row[], s: Side, i: number): Row | null => (i >= 0 && i < n && s.to[i] >= 0 ? rows[s.to[i]] : null)
  /** How far one side pushed the rows around a gap in. Null: not the same on both ends, so nobody can say what a new row there belongs to. */
  const pushed = (rows: Row[], s: Side, g: number): { from: string; to: string } | null => {
    const near: { from: string; to: string }[] = []
    for (let i = g - 1; i >= 0; i--) if (!blank(b[i])) { const r = rowAt(rows, s, i); if (r) near.push({ from: b[i].ind, to: r.ind }); break }
    for (let i = g; i < n; i++) if (!blank(b[i])) { const r = rowAt(rows, s, i); if (r) near.push({ from: b[i].ind, to: r.ind }); break }
    const by = near.map((d) => wide(d.to) - wide(d.from))
    if (by.length === 2 && by[0] !== by[1]) return null
    return near[0] || { from: '', to: '' }
  }
  for (let g = 0; g <= n; g++) {
    // Most of a file: nothing new here, and the row is as it was.
    if (g < n && !x.ins.has(g) && !y.ins.has(g) && x.to[g] >= 0 && y.to[g] >= 0 && m[x.to[g]] === b[g] && t[y.to[g]] === b[g]) { out.push(b[g]); continue }
    let M = x.ins.get(g) || [], T = y.ins.get(g) || []
    for (const [rows, s, own, other] of [[m, x, M, T], [t, y, T, M]] as const) {
      if (!full(other).length) continue
      // The other one put something where this one took away: only among plain entries is that no question.
      const gone = [g - 1, g].filter((i) => i >= 0 && i < n && s.to[i] < 0 && !blank(b[i]))
      if (gone.length) {
        const around = [g - 1, g].filter((i) => i >= 0 && i < n && !blank(b[i]))
        // All that went there, not only its edge: a whole section that is gone takes its entries with it.
        const went: Row[] = []
        for (let i = g - 1; i >= 0 && (s.to[i] < 0 || blank(b[i])); i--) if (!blank(b[i])) went.unshift(b[i])
        for (let i = g; i < n && (s.to[i] < 0 || blank(b[i])); i++) if (!blank(b[i])) went.push(b[i])
        if (gone.length === around.length || !beside(full(other), went, kind)) apart('one took away what the other added to')
      }
      const by = pushed(rows, s, g)
      if (!by) apart('one put a frame around the place where the other added something')
      // `.a {` that became `.a,` and `.b {` is one selector more, no frame.
      const before = g ? rowAt(rows, s, g - 1) : null
      if (full(own).length && !level(own) && !(before && before.net !== b[g - 1].net && tilt(own) + before.net - b[g - 1].net === 0)) apart('one put a frame around the place where the other added something')
      if (by!.from !== by!.to) {
        const moved_ = other.map((r) => shift(r, by!.from, by!.to, kind))
        if (other === T) T = moved_; else M = moved_
      }
    }
    if (full(M).length && full(T).length) {
      if ((!level(M) || !level(T)) && !(level(T) && g && m[x.to[g - 1]]?.net !== b[g - 1].net)) apart('the two overlap')
      const had = new Set(things(M, kind).map(sayAll))
      const rest = things(T, kind).filter((e) => !(had.has(sayAll(e)) && full(e).length && (says(full(e)[0]) || full(e).length > 1)))
      // One thing with two values, as long as the file has no such rows already: then it is a list of them.
      const said = (e: Row[]): string | null => (kind === 'csv' || full(e)[0]?.body.startsWith('|') ? null : shape(full(e).flatMap((r) => wordsIn(r, kind))))
      const mineSay = new Set(things(M, kind).map(said))
      for (const e of rest) { const s = said(e); if (s !== null && mineSay.has(s) && !b.some((r) => said([r]) === s)) apart('both added the same thing with another value') }
      if (rest.some((e) => full(e).length) && inCall(b, g, kind) && !(kind === 'py' && full([...M, ...T]).every((r) => !r.body || /^\w+\s*=(?!=)|^[)\]}]/.test(r.body)))) apart('both added something that has its order')
      T = rest.flat()
      M = [...M]
      if (full(T).length) {
        // The last of mine is not the last any more.
        const l = M.findLastIndex((r) => r.key)
        let before = y.at.get(g)! + y.ins.get(g)!.findIndex((r) => r.key) - 1
        while (before >= 0 && blank(t[before])) before--
        const sep = t[before]?.sep || ''
        if (!M[l].sep && (kind === 'css' ? sep === ';' && !M[l].net && !M[l].low : sep) && (before < 0 || t[before].ind === M[l].ind || M[l].ind === full(T)[0].ind) && !/[{([]$/.test(M[l].body)) M[l] = row(`${M[l].ind}${M[l].body}${sep}`, kind)
        T = numbered(M, T, kind, b[g])
      }
    } else if (!full(M).length && full(T).length) M = []
    else if (!full(T).length && (full(M).length || M.length)) T = []
    out.push(...M, ...T)
    if (g === n) break
    const [p, q] = [rowAt(m, x, g), rowAt(t, y, g)]
    const was = b[g]
    if (!p || !q) {
      const left = p || q
      if (left && left.key !== was.key) apart('one took away what the other changed')
      continue
    }
    out.push(oneRow(was, p, q, kind))
  }
  return tidy(out, [b, m, t], kind)
}

/** Whether a place lies between the brackets of a call or of what a function takes, one below the other. */
function inCall(b: Row[], g: number, kind: Kind): boolean {
  if (kind !== 'code' && kind !== 'py') return false
  let at = 0
  for (let i = g - 1; i >= 0 && i > g - 400; i--) {
    if (at + b[i].net <= 0) { at += b[i].net; continue }
    const open: number[] = [], w = wordsIn(b[i], kind)
    w.forEach((s, k) => { if (/^[([{]$/.test(s)) open.push(k); else if (/^[)\]}]$/.test(s)) open.pop() })
    const k = open[open.length - 1]
    return k > 0 && w[k] === '(' && ordered(w[k - 1])
  }
  return false
}
/** The next number in a list both added to. */
function numbered(M: Row[], T: Row[], kind: Kind, after: Row | undefined): Row[] {
  if (kind !== 'md' || (after && /^\d+[.)]\s/.test(after.body))) return T
  const no = (r: Row): number => Number(/^(\d+)[.)]\s/.exec(r.body)?.[1] || NaN)
  const last = full(M).filter((r) => !isNaN(no(r)) && r.ind === M.find((k) => k.key)!.ind).pop()
  const first = full(T).find((r) => !isNaN(no(r)))
  if (!last || !first || no(first) > no(last) || no(first) <= 1) return T
  const by = no(last) + 1 - no(first)
  return T.map((r) => (isNaN(no(r)) || r.ind !== first.ind ? r : row(r.raw.replace(/\d+/, String(no(r) + by)), kind)))
}

function oneRow(b: Row, m: Row, t: Row, kind: Kind): Row {
  if (m.raw === t.raw || t.raw === b.raw) return m
  if (m.raw === b.raw) return t
  if (!b.key) return m
  const pick = (x: string, y: string, z: string, what: string): string => (y === x ? z : z === x || y === z ? y : apart(what))
  const ind = pick(b.ind, m.ind, t.ind, 'the two are indented in different ways')
  const sep = pick(b.sep, m.sep, t.sep, 'the two overlap')
  let body: string | null = m.body === b.body ? t.body : t.body === b.body || m.body === t.body ? m.body : null
  if (body === null && m.key === b.key) body = t.body
  if (body === null && t.key === b.key) body = m.body
  if (body === null) {
    if (kind === 'csv' || (kind === 'md' && b.body.startsWith('|'))) body = joinCells(b.body, m.body, t.body, kind)
    else {
      const w = joinWords(wordsOf(b.body, kind), wordsOf(m.body, kind), wordsOf(t.body, kind), kind)
      body = w && textOf(w)
    }
  }
  if (body === null) apart('both changed the same thing')
  return row(ind + body + sep, kind)
}

function tidy(out: Row[], from: Row[][], kind: Kind): string[] {
  let most = 0
  for (const rows of from) { let k = 0; for (const r of rows) { k = r.key ? 0 : k + 1; most = Math.max(most, k) } }
  let k = 0
  const rows = out.filter((r) => { k = r.key ? 0 : k + 1; return k <= Math.max(1, most) })
  if (kind === 'json' && !out.some((r) => /^\/[/*]/.test(r.body))) {
    // In JSON the comma says one thing only: another one follows.
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (!r.key) continue
      let j = i + 1
      while (j < rows.length && !rows[j].key) j++
      const sep = j >= rows.length || /[{[,:]$/.test(r.body) || /^[}\]]/.test(rows[j].body) || /^:/.test(rows[j].body) ? '' : ','
      if (sep !== r.sep) rows[i] = row(r.ind + r.body + sep, kind)
    }
  }
  return rows.map((r) => r.raw)
}

// ───────────── moved ─────────────

/** `s` moved a stretch in which `o` changed something: base and `o` with the stretch where `s` has it now. */
function moved(b: Row[], s: Row[], o: Row[], kind: Kind): Three | null {
  const to = matchRows(b, s), there = matchRows(b, o)
  const back = new Int32Array(s.length).fill(-1)
  to.forEach((y, x) => { if (y >= 0) back[y] = x })
  // Where in s a row stands that is new there.
  const fresh = new Map<string, number[]>()
  s.forEach((r, y) => { if (back[y] < 0 && says(r)) fresh.set(r.key, [...(fresh.get(r.key) || []), y]) })
  if (!fresh.size) return null
  for (let i = 0; i < b.length; i++) {
    if (to[i] >= 0 || !b[i].key) continue
    let j = i
    while (j < b.length && to[j] < 0) j++
    let [f, l] = [i, j]
    while (!b[l - 1].key) l--
    i = j
    const gone = b.slice(f, l)
    const hits = gone.filter((r) => fresh.has(r.key))
    if (!hits.length) continue
    // The new stretch in s that holds most of them.
    const starts = new Map<number, number>()
    for (const r of hits) for (const y of fresh.get(r.key)!) { let p = y; while (p > 0 && back[p - 1] < 0) p--; starts.set(p, (starts.get(p) || 0) + 1) }
    const [p0] = [...starts].sort((a, c) => c[1] - a[1])[0]
    let q = p0
    while (q < s.length && back[q] < 0) q++
    // Only the part of both that belongs together.
    const inner = match(gone.map((r) => r.key), s.slice(p0, q).map((r) => r.key), (k) => (k.length > 3 ? 4 : 1), (k) => k.length > 3)
    const has = [...inner].map((y, x) => (y >= 0 ? x : -1)).filter((x) => x >= 0)
    const [a, z] = [has[0], has[has.length - 1] + 1]
    f += a; l = i - (i - f) + (z - a)
    const block = b.slice(f, l)
    const weight = (rows: Row[]): number => rows.reduce((k, r) => k + (says(r) ? 4 : r.key ? 1 : 0), 0)
    const same = has.reduce((k, x) => k + (says(gone[x]) ? 4 : gone[x].key ? 1 : 0), 0)
    if (same < weight(block) * 0.6 || same < 4 || !level(block)) continue
    if (block.length === 1 && b.filter((r) => r.key === block[0].key).length > 1) continue
    // What the other one made of it.
    const at = Array.from(there.subarray(f, l))
    const [first, last] = [at.find((y) => y >= 0), at.findLast((y) => y >= 0)]
    const near = (g: number): number => { for (let x = g; x < b.length; x++) if (there[x] >= 0) return there[x]; return o.length }
    let from = first ?? -1, till = (last ?? -2) + 1
    if (first === undefined) {
      // Nothing of it is there as it was. In its place may stand what it became.
      from = f ? (there[f - 1] >= 0 ? there[f - 1] + 1 : -1) : 0
      till = near(l)
      if (from < 0 || till <= from || !o.slice(from, till).some((r) => block.some((w) => alike(w, r, kind) >= 0.5))) {
        if (from >= 0 && matchesSomewhere(block, o)) { if (sameMove(b, s, o, f, l)) continue; apart('both moved the same thing') }
        apart('one took away what the other moved')
      }
    } else {
      // Its edges may have been changed as well.
      if (there[f] < 0) from = f && there[f - 1] >= 0 ? there[f - 1] + 1 : first
      if (there[l - 1] < 0) till = l < b.length && there[l] >= 0 ? there[l] : last! + 1
    }
    const changed = till - from !== l - f || at.some((y) => y < 0)
    if (!changed) continue
    // To where s has it: before the row of the base that follows there.
    let g = b.length
    for (let y = q; y < s.length; y++) if (back[y] >= 0) { g = back[y]; break }
    if (g > f && g < l) continue
    const goal = g < b.length ? (there[g] >= 0 ? there[g] : -1) : o.length
    let target = goal
    if (goal < 0) { let x = g - 1; while (x >= 0 && there[x] < 0) x--; if (x >= f && x < l) return null; target = x < 0 ? 0 : there[x] + 1; if (x !== g - 1) apart('one took away the place the other moved something to') }
    if (target > from && target < till) return null
    const lift = <T>(rows: T[], x: number, y: number, into: T[], dest: number): T[] => (dest <= x ? [...rows.slice(0, dest), ...into, ...rows.slice(dest, x), ...rows.slice(y)] : [...rows.slice(0, x), ...rows.slice(y, dest), ...into, ...rows.slice(dest)])
    // The comma goes with the place, not with the entry.
    return three(lift(b, f, l, block, g), s, lift(o, from, till, o.slice(from, till), target))
  }
  return null
}
const matchesSomewhere = (block: Row[], o: Row[]): boolean => { const k = new Set(o.map((r) => r.key)); const w = block.filter(says); return w.filter((r) => k.has(r.key)).length >= w.length / 2 }
function sameMove(b: Row[], s: Row[], o: Row[], f: number, l: number): boolean {
  const k = b.slice(f, l).filter(says)[0]?.key
  const around = (rows: Row[]): string => { const i = rows.findIndex((r) => r.key === k); return `${full(rows.slice(0, i)).pop()?.key}\n${full(rows.slice(i + full(b.slice(f, l)).length))[0]?.key}` }
  return !!k && around(s) === around(o)
}

// ───────────── wrapped anew ─────────────

/** `s` only set the lines of a stretch anew, and `o` changed a word in it: both with the lines as `s` has them. */
function wrapped(b: Row[], s: Row[], o: Row[], kind: Kind): Three | null {
  if (kind === 'csv' || kind === 'yaml') return null
  const to = matchRows(b, s), there = matchRows(b, o)
  const text = (rows: Row[]): string => rows.map((r) => r.raw.replace(/[ \t]+$/, '')).join('\n')
  const bare = (rows: Row[]): string => rows.map((r) => r.raw).join('').replace(/\s+/g, '').replace(/[,;](?=[}\])])/g, '').replace(/[,;]$/, '')
  // Stretches of s that are not as they were, those close together also as one.
  const runs: [number, number, number, number][] = []
  for (let x = 0, y = 0; x <= b.length; x++) {
    if (x < b.length && to[x] < 0) continue
    const end = x < b.length ? to[x] : s.length
    let i = x
    while (i > 0 && to[i - 1] < 0) i--
    if (i < x || end > y) runs.push([i, x, y, end])
    y = end + 1
  }
  for (let r = 0; r < runs.length; r++) {
    for (let e = r; e < Math.min(runs.length, r + 6); e++) {
      const [i, , p] = runs[r], [, j, , q] = runs[e]
      if (e > r && runs[e][0] - runs[e - 1][1] > 3) break
      if (i === j || p === q || j - i > 400 || q - p > 400) continue
      if (j - i === q - p && b.slice(i, j).every((k, n) => k.key === s[p + n].key)) continue
      if (bare(b.slice(i, j)) !== bare(s.slice(p, q))) continue
      // What the other one has there, in whole rows.
      if (there.subarray(i, j).every((y, k) => y >= 0 && (k === 0 || y === there[i + k - 1] + 1))) break
      let [f, l] = [i, j]
      while (f > 0 && there[f - 1] < 0) f--
      while (l < b.length && there[l] < 0) l++
      if (f !== i || l !== j) break
      const from = f ? there[f - 1] + 1 : 0, till = l < b.length ? there[l] : o.length
      const [x, y, z] = [b.slice(i, j), s.slice(p, q), o.slice(from, till)].map((k) => wordsOf(text(k), kind))
      const made = joinWords(x, y, z, kind)
      if (!made) apart('both changed the same thing')
      const rows = textOf(made!).split('\n').map((k) => row(k, kind))
      return three([...b.slice(0, i), ...s.slice(p, q), ...b.slice(j)], s, [...o.slice(0, from), ...rows, ...o.slice(till)])
    }
  }
  return null
}
