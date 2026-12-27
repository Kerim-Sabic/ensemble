// What a file is made of when two changes to it are joined: rows, the words in a row, and how one version became
// another. Pure and without a model.

export type Kind = 'json' | 'yaml' | 'code' | 'py' | 'css' | 'html' | 'md' | 'csv'

const KINDS: Record<string, Kind> = {
  json: 'json', jsonc: 'json', webmanifest: 'json', yaml: 'yaml', yml: 'yaml', css: 'css', scss: 'css', less: 'css', html: 'html', htm: 'html', py: 'py', pyi: 'py', md: 'md', markdown: 'md', csv: 'csv', tsv: 'csv',
  js: 'code', mjs: 'code', cjs: 'code', jsx: 'code', ts: 'code', mts: 'code', cts: 'code', tsx: 'code',
}
const nameOf = (file: string): string => file.split(/[\\/]/).pop()!.toLowerCase()
/** Null: nothing here can say afterwards whether such a file still reads as what it is. */
export const kindOf = (file: string): Kind | null => KINDS[/\.([a-z]+)$/.exec(nameOf(file))?.[1] || ''] || null
/** Written by a program from another file: two of them are never put together, the program is run again. */
export const isLock = (file: string): boolean => /(^|[.-])lock([.-]|$)|^(npm-shrinkwrap\.json|go\.sum|bun\.lockb)$/.test(nameOf(file))

/** One row. What it says of itself is worked out when it is first asked: most rows of a file never are. */
export class Row {
  private parts?: { ind: string; body: string; sep: string; key: string }
  private deep?: [number, number]
  constructor(readonly raw: string, private kind: Kind) {}
  private get read(): { ind: string; body: string; sep: string; key: string } {
    if (this.parts) return this.parts
    const { raw, kind } = this
    const ind = /^[ \t]*/.exec(raw)![0]
    let body = raw.slice(ind.length).trimEnd()
    let sep = ''
    const end = SEP[kind]?.exec(body)
    if (end?.index) { sep = end[0]; body = body.slice(0, end.index).trimEnd() }
    // The line under a table's head says nothing: its dashes follow the width of the columns.
    const key = kind === 'md' && /^\|?[\s|:-]+\|[\s|:-]*$/.test(body) ? body.replace(/\s+/g, '').replace(/-+/g, '-') : /\s\s|\t/.test(body) ? body.replace(/\s+/g, ' ') : body
    return (this.parts = { ind, body, sep, key })
  }
  get ind(): string { return this.read.ind }
  /** Without what stands before it, and without the comma that only says another one follows. */
  get body(): string { return this.read.body }
  get sep(): string { return this.read.sep }
  /** For telling rows apart: spaces count once. */
  get key(): string { return this.read.key }
  /** Brackets or tags it opens (and does not close), and the lowest it goes. */
  get net(): number { return (this.deep ??= depth(this.raw.trim(), this.kind))[0] }
  get low(): number { return (this.deep ??= depth(this.raw.trim(), this.kind))[1] }
}

const SEP: Partial<Record<Kind, RegExp>> = { json: /,$/, code: /,$/, py: /,$/, css: /;$|\s*(?:\{|(?<!:.*),)$/ }
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|!doctype)$/i

export const strip = (s: string): string => s.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""')
function depth(body: string, kind: Kind): [number, number] {
  let at = 0, low = 0
  if (kind === 'html') {
    for (const m of body.matchAll(/<(\/?)([a-z!][\w:-]*)[^>]*?(\/?)>/gi)) {
      if (VOID.test(m[2]) || m[3]) continue
      at += m[1] ? -1 : 1
      low = Math.min(low, at)
    }
    return [at, low]
  }
  if (kind === 'md' || kind === 'csv' || kind === 'yaml') return [0, 0]
  const bare = strip(body).replace(kind === 'py' ? /#.*$/ : kind === 'code' ? /(^|\s)\/\/.*$/ : /\/\*.*?\*\//g, '')
  for (const c of bare) {
    if (c === '{' || c === '(' || c === '[') at++
    else if (c === '}' || c === ')' || c === ']') low = Math.min(low, --at)
  }
  return [at, low]
}

export const row = (raw: string, kind: Kind): Row => new Row(raw, kind)
/** The same four texts are looked at many times during one join, and most of their rows are the same ones. */
const held = { kind: '' as Kind | '', texts: new Map<string, Row[]>(), rows: new Map<string, Row>(), pairs: new Map<Row[], Map<Row[], Int32Array>>() }
export function letGo(): void { held.kind = ''; held.texts.clear(); held.rows.clear(); held.pairs.clear() }
export function rowsOf(text: string, kind: Kind): Row[] {
  if (held.kind !== kind) { letGo(); held.kind = kind }
  const had = held.texts.get(text)
  if (had) return had
  const all = text.split('\n')
  if (all[all.length - 1] === '') all.pop()
  const out = all.map((r) => {
    let one = held.rows.get(r)
    if (!one) held.rows.set(r, (one = row(r, kind)))
    return one
  })
  held.texts.set(text, out)
  return out
}
export const wide = (ind: string): number => ind.replace(/\t/g, '    ').length
/** More than brackets and dashes. */
export const says = (r: Row): boolean => /[\p{L}\p{N}]{2}|[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(r.key)
export const closes = (r: Row): boolean => /^(?:[}\])]|<\/|end\b|else\b|elif\b|except\b|finally\b|catch\b)/.test(r.body)

// ───────────── how one list became another ─────────────

/**
 * For every element of `a` its place in `b`, or -1. First what stands once in both (so that a bracket is never
 * mistaken for another), then the longest rest in between.
 */
export function match(a: string[], b: string[], weight: (s: string) => number, anchor: (s: string) => boolean): Int32Array {
  const to = new Int32Array(a.length).fill(-1)
  const work: [number, number, number, number][] = [[0, a.length, 0, b.length]]
  while (work.length) {
    let [i, j, p, q] = work.pop()!
    while (i < j && p < q && a[i] === b[p]) to[i++] = p++
    while (i < j && p < q && a[j - 1] === b[q - 1]) to[--j] = --q
    if (i >= j || p >= q) continue
    const seen = new Map<string, { a: number; b: number }>()
    for (let x = i; x < j; x++) if (anchor(a[x])) seen.set(a[x], { a: seen.has(a[x]) ? -2 : x, b: -1 })
    for (let y = p; y < q; y++) { const s = seen.get(b[y]); if (s) s.b = s.b === -1 ? y : -2 }
    const once = [...seen.values()].filter((s) => s.a >= 0 && s.b >= 0).sort((x, y) => x.a - y.a)
    if (once.length) {
      // The longest row of them that stands in the same order on both sides.
      const tails: number[] = [], prev = new Int32Array(once.length).fill(-1)
      once.forEach((s, k) => {
        let lo = 0, hi = tails.length
        while (lo < hi) { const mid = (lo + hi) >> 1; if (once[tails[mid]].b < s.b) lo = mid + 1; else hi = mid }
        if (lo) prev[k] = tails[lo - 1]
        tails[lo] = k
      })
      const line: number[] = []
      for (let k = tails[tails.length - 1]; k >= 0; k = prev[k]) line.unshift(k)
      let [x, y] = [i, p]
      for (const k of line) {
        const s = once[k]
        to[s.a] = s.b
        work.push([x, s.a, y, s.b])
        x = s.a + 1; y = s.b + 1
      }
      work.push([x, j, y, q])
      continue
    }
    const n = j - i, m = q - p
    // Two long stretches without one thing in common that stands once: taken as written anew.
    if (n * m > 4_000_000) continue
    const w = m + 1
    const best = new Float32Array((n + 1) * w)
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) {
      const skip = Math.max(best[(x + 1) * w + y], best[x * w + y + 1])
      best[x * w + y] = a[i + x] === b[p + y] ? Math.max(skip, best[(x + 1) * w + y + 1] + weight(a[i + x])) : skip
    }
    for (let x = 0, y = 0; x < n && y < m;) {
      if (a[i + x] === b[p + y] && best[x * w + y] === Math.fround(best[(x + 1) * w + y + 1] + weight(a[i + x]))) to[i + x++] = p + y++
      else if (best[(x + 1) * w + y] >= best[x * w + y + 1]) x++
      else y++
    }
  }
  return to
}

/** Where a block that was put in begins is often a matter of taste (`}` before or after): the way a person would cut it. */
function slide(to: Int32Array, a: Row[], b: Row[]): void {
  const back = new Int32Array(b.length).fill(-1)
  to.forEach((y, x) => { if (y >= 0) back[y] = x })
  // Once for what is new in b, once for what is gone from a.
  for (const [mine, other, link] of [[b, back, to], [a, to, back]] as const) {
    for (let p = 0; p < mine.length; p++) {
      if (other[p] >= 0) continue
      let q = p
      while (q < mine.length && other[q] < 0) q++
      const len = q - p
      let up = 0, down = 0
      while (p - up > 0 && other[p - up - 1] >= 0 && mine[p - up - 1].key === mine[q - up - 1].key && (up === 0 || other[p - up] === other[p - up - 1] + 1)) up++
      while (q + down < mine.length && other[q + down] >= 0 && mine[q + down].key === mine[p + down].key && (down === 0 || other[q + down] === other[q + down - 1] + 1)) down++
      if (up || down) {
        let best = 0, top = -Infinity
        for (let s = -up; s <= down; s++) {
          const v = fit(mine, p + s, len) 
          if (v >= top) { top = v; best = s }
        }
        for (let s = 0; s < Math.abs(best); s++) {
          const [from, into] = best < 0 ? [p - s - 1, q - s - 1] : [q + s, p + s]
          const x = other[from]
          other[into] = x; other[from] = -1; link[x] = into
        }
        q += Math.max(0, best)
      }
      p = q
    }
  }
}
function fit(rows: Row[], from: number, len: number): number {
  let at = 0, low = 0, least = Infinity, first: Row | undefined, last: Row | undefined
  for (let i = from; i < from + len; i++) {
    const r = rows[i]
    low = Math.min(low, at + r.low)
    at += r.net
    if (!r.key) continue
    first ||= r; last = r
    least = Math.min(least, wide(r.ind))
  }
  if (!first) return 0
  return (low === 0 && at === 0 ? 10 : 0) + (wide(first.ind) === least && !closes(first) ? 4 : 0) + (wide(last!.ind) === least ? 2 : 0) + (rows[from].key ? 0 : 1) + (from + len === rows.length || !rows[from + len].key || !rows[from].key ? 0.5 : 0)
}

const weigh = (s: string): number => (/[\p{L}\p{N}]{2}/u.test(s) ? 4 : s ? 1 : 0.5)
const LONG = 1_000
/**
 * In a long file two versions go on alike soon after a change: ten rows in a line that are the same, some of them with
 * words. Only what lies between such stretches has to be looked at closely; where none is found near, all of the rest.
 */
function gaps(a: Row[], b: Row[], p: number, j: number, l: number, to: Int32Array): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  const alike = (x: number, y: number): boolean => {
    if (x + 10 > j || y + 10 > l) return false
    for (let k = 0; k < 10; k++) if (a[x + k] !== b[y + k]) return false
    return new Set(a.slice(x, x + 10).filter(says)).size > 3
  }
  let x = p, y = p
  while (x < j && y < l) {
    if (a[x] === b[y]) { to[x++] = y++; continue }
    let far = 1, dx = -1
    for (; far <= 80 && dx < 0; far++) for (let k = 0; k <= far; k++) if (alike(x + k, y + far - k)) { dx = k; break }
    if (dx < 0) break
    const dy = far - 1 - dx
    // Rows that only close something may belong to the change as well: a few before it are looked at again.
    let up = 0
    while (up < 5 && x - up > p && to[x - up - 1] === y - up - 1) up++
    for (let k = 1; k <= up; k++) to[x - k] = -1
    out.push([x - up, x + dx, y - up, y + dy])
    x += dx; y += dy
  }
  if (x < j || y < l) out.push([x, j, y, l])
  return out
}
export function matchRows(a: Row[], b: Row[]): Int32Array {
  const had = held.pairs.get(a)?.get(b)
  if (had) return had
  // What stands at the front and at the end as it was needs no second look.
  const to = new Int32Array(a.length).fill(-1)
  let p = 0, q = 0
  while (p < a.length && p < b.length && (a[p] === b[p] || a[p].key === b[p].key)) to[p] = p++
  while (q < a.length - p && q < b.length - p && (a[a.length - 1 - q] === b[b.length - 1 - q] || a[a.length - 1 - q].key === b[b.length - 1 - q].key)) { to[a.length - 1 - q] = b.length - 1 - q; q++ }
  for (const [i, j, k, l] of a.length - q - p > LONG ? gaps(a, b, p, a.length - q, b.length - q, to) : [[p, a.length - q, p, b.length - q]]) {
    const inner = match(a.slice(i, j).map((r) => r.key), b.slice(k, l).map((r) => r.key), weigh, (s) => s.length > 3 && /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(s))
    inner.forEach((y, x) => { if (y >= 0) to[x + i] = y + k })
  }
  slide(to, a, b)
  if (!held.pairs.has(a)) held.pairs.set(a, new Map())
  held.pairs.get(a)!.set(b, to)
  return to
}

// ───────────── words ─────────────

export interface Word {
  s: string
  /** What stands before it. */
  ws: string
}

const CODE = /\/\/.*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|[\p{L}_$@][\p{L}\p{N}_$]*|\d[\w.]*%?|=>|[=!]==?|[<>]=|&&|\|\||\?\?|\?\.|\.\.\.|\+\+|--|[+*/-]=|[^\s]/gu
const PY = /#.*|[rbfu]{0,2}"(?:\\.|[^"\\\n])*"|[rbfu]{0,2}'(?:\\.|[^'\\\n])*'|[\p{L}_@][\p{L}\p{N}_]*|\d[\w.]*|->|\*\*|\/\/|[=!<>:+*/-]=|[^\s]/gu
const CSS = /\/\*[\s\S]*?\*\/|"[^"\n]*"|'[^'\n]*'|[;{}:,]|[^\s;{}:,]+/g
const JSONS = /"(?:\\.|[^"\\])*"|\/\/.*|[{}[\],:]|[^\s{}[\],:]+/g
const PROSE = /[\p{L}\p{N}](?:[\p{L}\p{N}'’_./@-]*[\p{L}\p{N}])?%?|\*\*|__|`[^`]*`|[^\s]/gu
const HTML = /<!--[\s\S]*?-->|<\/?[a-zA-Z][\w:-]*|\/?>|[\w:@-]+(?==)|=|"[^"]*"|'[^']*'/

function cut(text: string, re: RegExp): Word[] {
  const out: Word[] = []
  let end = 0
  for (const m of text.matchAll(re)) {
    out.push({ s: m[0], ws: text.slice(end, m.index) })
    end = m.index + m[0].length
  }
  return out
}
/** A list of classes is a list, not one value. */
function classes(words: Word[]): Word[] {
  return words.flatMap((w, i) => {
    if (!/^["']/.test(w.s) || words[i - 1]?.s !== '=' || !/^(class|className)$/.test(words[i - 2]?.s || '')) return [w]
    const q = w.s[0]
    return [{ s: q, ws: w.ws }, ...cut(w.s.slice(1, -1), /\S+/g), { s: q, ws: '' }]
  })
}
function htmlWords(text: string): Word[] {
  const out: Word[] = []
  let at = 0, open = false, ws = ''
  while (at < text.length) {
    const gap = /^\s+/.exec(text.slice(at))
    if (gap) { ws = gap[0]; at += ws.length; continue }
    const rest = text.slice(at)
    let s: string
    if (open) s = (HTML.exec(rest)?.index === 0 ? HTML.exec(rest)![0] : /^[^\s=>]+|^./.exec(rest)![0])
    else if (rest[0] === '<') s = /^<!--[\s\S]*?-->|^<\/?[a-zA-Z!][\w:-]*|^</.exec(rest)![0]
    else s = new RegExp(PROSE.source, 'u').exec(rest.split('<')[0])?.[0] || rest[0]
    if (!rest.startsWith(s)) s = rest[0]
    if (/^<\/?[a-zA-Z!]/.test(s) && !s.startsWith('<!--')) open = true
    else if (open && /^\/?>$/.test(s)) open = false
    out.push({ s, ws })
    ws = ''; at += s.length
  }
  return classes(out)
}
function yamlWords(text: string): Word[] {
  const m = /^((?:- +)*)((?:"[^"]*"|'[^']*'|[^\s#:'"][^#:\n]*?)\s*:)(?=\s|$)(.*)$/s.exec(text) || /^((?:- +)*)()(.*)$/s.exec(text)!
  const note = /\s+#.*$/.exec(m[3])
  const value = note ? m[3].slice(0, note.index) : m[3]
  const out: Word[] = []
  const add = (t: string): void => { const ws = /^\s*/.exec(t)![0]; if (t.trim()) out.push({ s: t.trim(), ws }) }
  for (const d of m[1].match(/- +/g) || []) add(d)
  if (m[2]) { add(m[2].slice(0, -1)); out.push({ s: ':', ws: '' }) }
  if (/^\s*[[{]/.test(value)) out.push(...cut(value, /"(?:\\.|[^"\\])*"|'[^']*'|[{}[\],:]|[^\s{}[\],:]+/g))
  else if (!m[2] && !m[1]) out.push(...cut(value, PROSE))
  else add(value)
  // Dashes were cut with the space after them.
  for (let i = 1; i < out.length; i++) if (out[i - 1].s === '-') out[i].ws = ' '
  if (note) out.push({ s: note[0].trim(), ws: /^\s*/.exec(note[0])![0] })
  return out
}
export function wordsOf(text: string, kind: Kind): Word[] {
  if (kind === 'html') return htmlWords(text)
  if (kind === 'yaml') return yamlWords(text)
  if (kind === 'code') return classes(cut(text, CODE))
  return cut(text, kind === 'py' ? PY : kind === 'css' ? CSS : kind === 'json' ? JSONS : PROSE)
}
/** What is said when the numbers are left out: `wait(10)` and `wait(20)` are one thing with two values. Null: only numbers and signs. */
export function shape(words: string[]): string | null {
  if (!words.some((w) => /\p{L}/u.test(w) && !VALUE.test(w))) return null
  return words.map((w) => (VALUE.test(w) ? '#' : w)).join(' ')
}
const VALUE = /^-?\d[\d.,]*[a-zA-Z%]{0,4}$|^(true|false|True|False|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/
/** Before a bracket: `pay(` takes its values in an order, `import (` and `in (` do not. */
export const ordered = (before: string): boolean => /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(before) && !/^(import|from|in|of|return|and|or|not|if|for|while|yield|await|typeof|print|class)$/.test(before)
export const textOf = (words: Word[]): string => words.map((w) => w.ws + w.s).join('')
