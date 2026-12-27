// Two changes inside one line (or one stretch that was wrapped anew): put together word by word where they do not meet.
import { match, ordered, shape, type Kind, type Word } from './rows'

interface Edit { i: number; j: number; words: Word[]; list: boolean }

const isSep = (s: string | undefined, kind: Kind): boolean => s === ',' || (s === ';' && kind !== 'md' && kind !== 'html') || (s === '|' && kind === 'code')

/** What one side did to the words, as pieces of the base that were replaced. */
function edits(b: Word[], s: Word[], kind: Kind): { list: Edit[]; to: Int32Array } {
  const to = match(b.map((w) => w.s), s.map((w) => w.s), (w) => (/[\p{L}\p{N}]/u.test(w) ? 3 : 1), (w) => /[\p{L}\p{N}]{2}/u.test(w))
  const back = new Int32Array(s.length).fill(-1)
  to.forEach((y, x) => { if (y >= 0) back[y] = x })
  // `, c` after b rather than `b ,` before it.
  for (let p = 0; p < s.length; p++) {
    if (back[p] >= 0) continue
    let q = p
    while (q < s.length && back[q] < 0) q++
    const whole = (at: number): number => {
      const [x, y] = [s[at].s, s[at + q - p - 1].s]
      return isSep(x, kind) && !isSep(y, kind) ? 3 : isSep(y, kind) ? 2 : kind === 'html' && s[at + 1]?.s === '=' ? 1 : 0
    }
    let best = 0, top = whole(p)
    for (let k = 1; p - k >= 0 && back[p - k] >= 0 && s[p - k].s === s[q - k].s && (k === 1 || back[p - k + 1] === back[p - k] + 1); k++) if (whole(p - k) > top) { top = whole(p - k); best = -k }
    for (let k = 1; q + k <= s.length && back[q + k - 1] >= 0 && s[q + k - 1].s === s[p + k - 1].s; k++) if (whole(p + k) > top) { top = whole(p + k); best = k }
    for (let k = 0; k < Math.abs(best); k++) {
      const [from, into] = best < 0 ? [p - k - 1, q - k - 1] : [q + k, p + k]
      back[into] = back[from]; back[from] = -1; to[back[into]] = into
    }
    p = q + Math.max(0, best)
  }
  const out: Edit[] = []
  let y = 0
  for (let x = 0; x <= b.length; x++) {
    if (x < b.length && to[x] >= 0) {
      if (to[x] > y) out.push({ i: x, j: x, words: s.slice(y, to[x]), list: false })
      y = to[x] + 1
      continue
    }
    if (x === b.length) { if (s.length > y) out.push({ i: x, j: x, words: s.slice(y), list: false }); break }
    let j = x
    while (j < b.length && to[j] < 0) j++
    const end = j < b.length ? to[j] : s.length
    out.push({ i: x, j, words: s.slice(y, end), list: false })
    y = end
    x = j - 1
  }
  return { list: out, to }
}

interface Parts { of: Int32Array; prose: boolean[]; quoted: boolean[]; tag: boolean[] }
/** Which words belong together so closely that two people changing them changed one thing. */
function parts(b: Word[], kind: Kind): Parts {
  const n = b.length
  const of = new Int32Array(n), prose = new Array<boolean>(n).fill(false), quoted = new Array<boolean>(n).fill(false), tag = new Array<boolean>(n).fill(false)
  let p = 1
  if (kind === 'html') {
    let open = false, quote = ''
    for (let i = 0; i < n; i++) {
      const s = b[i].s
      if (/^<\/?[a-zA-Z!]/.test(s)) { open = true; of[i] = ++p; p++; tag[i] = true; continue }
      if (open) {
        tag[i] = true
        if (quote) { quoted[i] = s !== quote; if (s === quote) quote = ''; of[i] = p; continue }
        if (/^\/?>$/.test(s)) { open = false; of[i] = ++p; p++; continue }
        if (/^["']$/.test(s)) quote = s
        if (b[i + 1]?.s === '=') p++
        of[i] = p
        continue
      }
      prose[i] = true
      of[i] = p
      if (/^[.!?]$/.test(s) && (i + 1 >= n || b[i + 1].ws || b[i + 1].s[0] === '<')) p++
    }
    return { of, prose, quoted, tag }
  }
  if (kind === 'md' || (kind === 'yaml' && !b.some((w) => w.s === ':'))) {
    let i = 0
    while (i < n && (/^[-*+#>]$/.test(b[i].s) || (i === 0 && /^\d+$/.test(b[i].s) && b[1]?.s === '.') || (i === 1 && b[1].s === '.' && /^\d+$/.test(b[0].s)))) of[i++] = 0
    if (b[i]?.s === '[' && b[i + 2]?.s === ']') { of[i] = of[i + 1] = of[i + 2] = p++; i += 3 }
    else if (b[i]?.s === '[' && b[i + 1]?.s === ']') { of[i] = of[i + 1] = p++; i += 2 }
    for (; i < n; i++) {
      prose[i] = true
      of[i] = p
      if (/^[.!?]$/.test(b[i].s) && (i + 1 >= n || b[i + 1].ws)) p++
    }
    return { of, prose, quoted, tag }
  }
  // A condition, a sum that is returned, a choice of two: one thing. A list, a pair, a call: several.
  let held = 0, depth = 0, choice = false, quote = ''
  for (let i = 0; i < n; i++) {
    const s = b[i].s
    if (quote) { quoted[i] = s !== quote; of[i] = p; if (s === quote) { quote = ''; p++ } continue }
    if (/^["']$/.test(s)) { quote = s; of[i] = ++p; continue }
    if (/^(if|elif|while|switch|assert|return|when)$/.test(s) && !held) { held = depth + 1; of[i] = ++p; choice = s === 'return' || s === 'assert' || kind === 'py'; continue }
    if (/^[([{]$/.test(s)) depth++
    if (/^[)\]}]$/.test(s)) depth--
    if (held) {
      of[i] = p
      if (choice ? (s === ';' || s === '}' || (kind === 'py' && s === ':' && depth < held)) : s === ')' && depth < held) { held = 0; p++; choice = false }
      continue
    }
    if (s === '?') choice = true
    const edge = kind === 'css' ? /^[;{}:]$/ : kind === 'yaml' || kind === 'json' ? /^[,{}[\]:]$/ : choice ? /^[,;{}()[\]=]$/ : /^([,;:{}()[\]=]|=>|->)$/
    if (s === ',' || s === ';') choice = false
    if (edge.test(s) || /^(\/\/|#|\/\*)/.test(s)) { of[i] = ++p; p++ } else of[i] = p
  }
  return { of, prose, quoted, tag }
}

const LITERAL = /^(-?\d[\w.%]*|["'`].*|true|false|True|False|null|None)$/s
function groups(b: Word[]): Int32Array {
  const out = new Int32Array(b.length).fill(-1), stack: number[] = []
  b.forEach((w, i) => {
    if (/^[)\]}]$/.test(w.s)) stack.pop()
    out[i] = stack[stack.length - 1] ?? -1
    if (/^[([{]$/.test(w.s)) stack.push(i)
  })
  return out
}
const near = (a: string, b: string): boolean => {
  if (a.toLowerCase() === b.toLowerCase()) return true
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 4) return false
  // One letter more, less, other or two changed about: a slip of the pen, not another word.
  let i = 0, j = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  const [x, y] = [a.slice(i, a.length - j), b.slice(i, b.length - j)]
  return x.length <= 1 && y.length <= 1 ? true : x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]
}
const slip = (b: Word[], e: Edit): boolean => e.words.length === e.j - e.i && e.words.every((w, k) => w.s === b[e.i + k].s || near(w.s, b[e.i + k].s))
/** Only marks around words that stay: bold, a link's brackets. */
const marks = (b: Word[], e: Edit): boolean => [...e.words, ...b.slice(e.i, e.j)].every((w) => /^(\*\*?|__?|`)$/.test(w.s))
const sentence = (words: Word[]): boolean => /^[.!?]$/.test(words[words.length - 1]?.s || '')

/** `tea, cake and milk` is a list in running text, a half sentence behind a comma is not. */
function counts(b: Word[], e: Edit, p: Parts, kind: Kind): boolean {
  const g = Math.min(e.i, b.length - 1)
  if (!p.prose[g] && !p.prose[e.i - 1]) return true
  const of = p.of[p.prose[e.i - 1] ? e.i - 1 : g]
  let run = 0
  for (const w of e.words) { run = isSep(w.s, kind) ? 0 : run + 1; if (run > 2) return false }
  return b.some((w, i) => p.of[i] === of && isSep(w.s, kind))
}
/** Entries that go to one place: mine, then theirs without what mine has as well. Null: they are no entries. */
function listed(b: Word[], m: Edit, t: Edit, kind: Kind, p: Parts): Word[] | null {
  const g = m.i
  const [x, y] = [m.words, t.words]
  if (p.quoted[g - 1] || p.quoted[g] || (/^["']$/.test(b[g]?.s || '') && p.tag[g])) {
    const had = new Set(x.map((w) => w.s))
    const rest = y.filter((w) => !had.has(w.s))
    // At the very front only the second has a space before it.
    return [...x, ...rest.map((w) => (w.ws ? w : { ...w, ws: ' ' }))]
  }
  if (kind === 'html' && p.tag[g] && !/^</.test(b[g]?.s || '')) {
    const names = (e: Word[]): string[] => e.filter((w, i) => e[i + 1]?.s === '=' || (e[i - 1]?.s !== '=' && /^[\w:@-]+$/.test(w.s) && e[i - 2]?.s !== '=')).map((w) => w.s)
    if (names(x).some((a) => names(y).includes(a)) || !names(x).length || !names(y).length) return null
    return [...x, ...y]
  }
  if ((kind === 'md' || p.prose[g - 1]) && sentence(x) && sentence(y) && (g === 0 || /^[.!?]$/.test(b[g - 1].s))) return shape(x.map((w) => w.s)) === shape(y.map((w) => w.s)) ? null : [...x, ...y]
  if (!counts(b, m, p, kind) || !counts(b, t, p, kind)) return null
  const one = (e: Word[]): boolean => e.length === 1 && isSep(e[0].s, kind)
  if (one(x) && isSep(y[0].s, kind)) return isSep(y[y.length - 1].s, kind) ? y : [...y, ...x]
  if (one(y) && isSep(x[0].s, kind)) return isSep(x[x.length - 1].s, kind) ? x : [...x, ...y]
  const lead = isSep(x[0].s, kind) && isSep(y[0].s, kind)
  const trail = isSep(x[x.length - 1].s, kind) && isSep(y[y.length - 1].s, kind)
  if (!lead && !trail) return null
  const split = (e: Word[]): Word[][] => {
    const out: Word[][] = [[]]
    let d = 0
    e.forEach((w) => {
      if (/^[)\]}]$/.test(w.s)) d--
      if (lead && !d && isSep(w.s, kind) && out[out.length - 1].length) out.push([])
      out[out.length - 1].push(w)
      if (!lead && !d && isSep(w.s, kind)) out.push([])
      if (/^[([{]$/.test(w.s)) d++
    })
    return out.filter((o) => o.length)
  }
  const say = (e: Word[]): string => e.map((w) => w.s).join(' ')
  // `size: 1` twice with other values is one thing said twice.
  const name = (e: Word[]): string => { const c = e.filter((w) => !isSep(w.s, kind)); return /^[:=]$/.test(c[1]?.s || '') ? c[0].s : '' }
  const xs = split(x), had = new Set(xs.map(say)), called = new Set(xs.map(name).filter(Boolean))
  const rest = split(y).filter((e) => !had.has(say(e)))
  if (rest.some((e) => called.has(name(e)))) return null
  const said = (e: Word[]): string | null => shape(e.filter((w) => !isSep(w.s, kind)).map((w) => w.s))
  const shapes = new Set(xs.map(said))
  if (rest.some((e) => said(e) !== null && shapes.has(said(e)))) return null
  // What a call or a function takes has its order: two more of them would be the second and the third.
  const open = g ? (/^[([{]$/.test(b[g - 1].s) ? g - 1 : groups(b)[g - 1]) : -1
  if ((kind === 'code' || kind === 'py') && rest.length && open > 0 && b[open].s === '(' && ordered(b[open - 1].s) && !(kind === 'py' && [...xs, ...rest].every((e) => e.filter((w) => !isSep(w.s, kind))[1]?.s === '='))) return null
  return [...x, ...rest.flat()]
}

/** The two put together, or null where they meet. */
export function joinWords(base: Word[], mine: Word[], theirs: Word[], kind: Kind): Word[] | null {
  const m = edits(base, mine, kind), t = edits(base, theirs, kind)
  const p = parts(base, kind)
  const group = groups(base)
  const touches = (e: Edit): Set<number> => {
    if (e.i < e.j) return new Set(Array.from(p.of.subarray(e.i, e.j)))
    const out = new Set<number>()
    if (e.i > 0) out.add(p.of[e.i - 1])
    if (e.i < base.length) out.add(p.of[e.i])
    // Between two edges it belongs to neither.
    return out
  }
  for (const e of [...m.list, ...t.list]) {
    const g = e.i
    e.list = e.i === e.j && (((isSep(e.words[0].s, kind) || isSep(e.words[e.words.length - 1].s, kind)) && counts(base, e, p, kind)) || (kind === 'html' && p.tag[g] === true && !/^</.test(base[g]?.s || '') && !p.quoted[g] && !p.quoted[g - 1]))
  }
  const same = (x: Edit, y: Edit): boolean => x.i === y.i && x.j === y.j && x.words.length === y.words.length && x.words.every((w, i) => w.s === y.words[i].s)
  const put = new Map<Edit, Word[]>()
  const gone = new Set<Edit>()
  for (const x of m.list) for (const y of t.list) {
    if (same(x, y)) { gone.add(y); continue }
    const bare = (e: Edit): boolean => e.i === e.j
    if (bare(x) && bare(y) && x.i === y.i) {
      const both = listed(base, x, y, kind, p)
      if (!both) return null
      put.set(x, both); gone.add(y)
      continue
    }
    if (x.i < y.j && y.i < x.j) return null
    if (x.list || y.list) continue
    if (x.i === y.j || y.i === x.j) return null
    const [a, c] = [touches(x), touches(y)]
    const meet = [...a].filter((q) => c.has(q))
    if (meet.length) {
      const text = (e: Edit): boolean => p.prose[Math.min(e.i, base.length - 1)] === true
      const apart = x.i < y.i ? y.i - x.j : x.i - y.j
      if (!text(x) || !text(y) || apart < 1) return null
      if (!(slip(base, x) || slip(base, y) || marks(base, x) || marks(base, y))) return null
    }
    const value = (e: Edit): boolean => e.j - e.i === 1 && e.words.length === 1 && LITERAL.test(base[e.i].s) && LITERAL.test(e.words[0].s) && !/^[:=]$/.test(base[e.i - 1]?.s || '')
    if (value(x) && value(y) && group[x.i] >= 0 && group[x.i] === group[y.i] && base[group[x.i]].s !== '{') return null
  }
  const out: Word[] = []
  const at = new Map<number, { e: Edit; from: 'm' | 't' }[]>()
  for (const e of m.list) at.set(e.i, [...(at.get(e.i) || []), { e, from: 'm' }])
  for (const e of t.list) if (!gone.has(e)) at.set(e.i, [...(at.get(e.i) || []), { e, from: 't' }])
  const wraps = [...mine, ...theirs].some((w) => w.ws.includes('\n'))
  const drop = new Set<number>()
  for (let i = 0; i <= base.length; i++) {
    for (const { e, from } of (at.get(i) || []).sort((x, y) => Number(x.e.i !== x.e.j) - Number(y.e.i !== y.e.j))) {
      for (let k = e.i; k < e.j; k++) drop.add(k)
      const words = put.get(e) || e.words
      if (wraps && e.i === e.j && isSep(words[0].s, kind)) {
        // One wrote the list one below the other, the other added to it in one line: it goes below as well.
        const other = from === 'm' ? theirs : mine
        const lead = belowOf(out, other)
        out.push(...words.map((w, k) => (lead && k && isSep(words[k - 1].s, kind) && !w.ws.includes('\n') ? { ...w, ws: lead } : w)))
      } else out.push(...words)
    }
    if (i === base.length || drop.has(i)) continue
    const [bw, mw, tw] = [base[i].ws, m.to[i] >= 0 ? mine[m.to[i]].ws : base[i].ws, t.to[i] >= 0 ? theirs[t.to[i]].ws : base[i].ws]
    if (mw !== bw && tw !== bw && mw !== tw && (mw.includes('\n') || tw.includes('\n')) && !(kind === 'md' || p.prose[i])) return null
    out.push({ s: base[i].s, ws: mw !== bw ? mw : tw })
  }
  return out
}
/** What stands before the first entry of the list the last word is in, when entries stand below each other. */
function belowOf(out: Word[], other: Word[]): string | null {
  let d = 0
  for (let i = out.length - 1; i > 0; i--) {
    if (/^[)\]}]$/.test(out[i].s)) d++
    else if (/^[([{]$/.test(out[i].s) && --d < 0) return out[i + 1]?.ws.includes('\n') && other.some((w) => w.ws === out[i + 1].ws) ? out[i + 1].ws : null
  }
  return null
}

// ───────────── rows made of cells ─────────────

export function cellsOf(body: string, kind: Kind, tab = false): string[] {
  if (kind === 'md') return body.replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/)
  const out: string[] = []
  let at = '', quote = false
  for (const c of body) {
    if (c === '"') quote = !quote
    if (!quote && c === (tab ? '\t' : ',')) { out.push(at); at = '' } else at += c
  }
  return [...out, at]
}
/** One of the two may have a column more; a cell both changed is one value. */
export function joinCells(b: string, m: string, t: string, kind: Kind): string | null {
  const tab = kind === 'csv' && b.includes('\t') && !b.includes(',')
  const [x, y, z] = [cellsOf(b, kind, tab), cellsOf(m, kind, tab), cellsOf(t, kind, tab)]
  const eq = (p: string, q: string): boolean => p.trim() === q.trim()
  const wider = (s: string[]): number | null => {
    // The one place where taking a cell out gives the row that was there.
    if (s.length !== x.length + 1) return null
    const at = s.map((_, k) => k).filter((k) => s.filter((_, i) => i !== k).every((c, i) => eq(c, x[i])))
    return at.length ? at[at.length - 1] : null
  }
  const three = (p: string, q: string, r: string): string | null => (eq(p, q) ? (eq(p, r) ? (q !== p ? q : r) : r) : eq(p, r) || eq(q, r) ? q : null)
  let out: (string | null)[]
  if (y.length === x.length && z.length === x.length) out = x.map((c, i) => three(c, y[i], z[i]))
  else if (z.length === x.length && wider(y) !== null) { const k = wider(y)!; out = y.map((c, i) => (i === k ? c : three(x[i - Number(i > k)], c, z[i - Number(i > k)]))) }
  else if (y.length === x.length && wider(z) !== null) { const k = wider(z)!; out = z.map((c, i) => (i === k ? c : three(x[i - Number(i > k)], y[i - Number(i > k)], c))) }
  else return null
  if (out.some((c) => c === null)) return null
  const s = out.join(kind === 'md' ? '|' : tab ? '\t' : ',')
  return kind === 'md' ? `${b.startsWith('|') ? '|' : ''}${s}${b.endsWith('|') ? '|' : ''}` : s
}

