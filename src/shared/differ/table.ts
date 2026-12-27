// Two versions of a table: which rows and columns are the same ones, and what is different in them. A row that went
// somewhere else was moved, a list that was sorted is one thing, and so is a whole column of figures. What is only
// worked out from something else (a total) belongs to the thing it follows from.
import { align, nearest, rising, share } from './align'
import type { Place, Thing } from './things'

export interface Grid { name?: string; rows: string[][]; /** The number of each row in the file, when it counts them. */ n?: number[]; /** Cells a formula works out: "row,column". */ calc?: Set<string> }

const FIGURE = /^[-+−(]?\s*[€$£¥]?\s*[-+−]?\d[\d.,' \u00a0]*\s*(?:[%€$£¥)]|EUR|USD|GBP|CHF|x|[kmcdµn]?[glmstWV]|km\/h|kWh|min|h|pcs)?$/i
const same = (s = ''): string => s.replace(/\s+/g, ' ').trim()
const filled = (r: string[]): number => r.reduce((n, c) => n + (c ? 1 : 0), 0)
/** What a figure is worth, however it is written. Null: it is none. */
export function worth(s: string): number | null {
  if (!s || !FIGURE.test(s)) return null
  let t = s.replace(/[^\d.,\-−]/g, '').replace('−', '-')
  const d = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','))
  if (d >= 0) {
    const [dot, comma] = [t.split('.').length - 1, t.split(',').length - 1]
    // "1.200" and "1,200" are a thousand and more; "1,20" is a price.
    const whole = (dot && comma ? false : dot + comma > 1 || (t.length - d === 4 && comma === 1 && !/^-?0/.test(t)))
    t = whole ? t.replace(/[.,]/g, '') : t.slice(0, d).replace(/[.,]/g, '') + '.' + t.slice(d + 1)
  }
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

/** A table written as text, all of it. */
export function gridOf(text: string): Grid {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const head = t.slice(0, 2000).split(/\r?\n/, 1)[0] || ''
  const n = (ch: string): number => head.split(ch).length - 1
  const sep = n('\t') > n(',') && n('\t') >= n(';') ? '\t' : n(';') > n(',') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], from = 0
  const cell = (to: number): void => { row.push(same(t.slice(from, to))) }
  for (let i = 0; i <= t.length; i++) {
    const ch = t[i]
    if (ch === '"' && i === from) {
      let s = ''
      for (i++; i < t.length; i++) { if (t[i] !== '"') s += t[i]; else if (t[i + 1] === '"') { s += '"'; i++ } else break }
      const end = i + 1
      while (i + 1 < t.length && t[i + 1] !== sep && t[i + 1] !== '\n' && t[i + 1] !== '\r') i++
      row.push(same(s + t.slice(end, i + 1)))
      i++
      if (t[i] === sep) { from = i + 1; continue }
    } else if (ch === sep) { cell(i); from = i + 1; continue } else if (ch === '\n' || ch === '\r' || i >= t.length) cell(i)
    else continue
    if (t[i] === '\r' && t[i + 1] === '\n') i++
    from = i + 1
    if (row.some(Boolean)) rows.push(row)
    row = []
  }
  return { rows }
}

/** What may stand over a column: words, a year, a day. */
const label = (c: string): boolean => worth(c) === null || /^(?:19|20)\d\d$/.test(c)
/** The row that names the columns: the first at the top with several words and no figures. */
export const headOf = (g: Grid): number => g.rows.slice(0, 12).findIndex((r) => filled(r) > 1 && r.every((c, k) => !c || (k === 0 ? worth(c) === null : label(c))) && new Set(r.filter(Boolean)).size === filled(r))

interface Cols { to: number[]; from: number[] }
function columns(a: Grid, b: Grid, ha: number, hb: number): Cols {
  const wide = (g: Grid): number => g.rows.reduce((m, r) => { let n = r.length; while (n > 0 && !r[n - 1]) n--; return Math.max(m, n) }, 0)
  const n = wide(a), m = wide(b), to = new Array<number>(n).fill(-1), from = new Array<number>(m).fill(-1)
  const tie = (i: number, j: number): void => { to[i] = j; from[j] = i }
  const name = (g: Grid, h: number, c: number): string => (h < 0 ? '' : (g.rows[h][c] || '').toLowerCase())
  const once = (g: Grid, h: number, k: number): Map<string, number> => { const o = new Map<string, number>(); for (let c = 0; c < k; c++) { const s = name(g, h, c); if (s) o.set(s, o.has(s) ? -1 : c) } return o }
  const x = once(a, ha, n), y = once(b, hb, m)
  for (const [s, i] of x) { const j = y.get(s); if (i >= 0 && j !== undefined && j >= 0) tie(i, j) }
  // Then by what is in them.
  const bags = (g: Grid, h: number, c: number): Map<string, number> => { const o = new Map<string, number>(); g.rows.forEach((r, i) => { if (i > h && r[c]) o.set(r[c], (o.get(r[c]) || 0) + 1) }); return o }
  const left = to.flatMap((v, i) => (v < 0 ? [{ i, bag: bags(a, ha, i) }] : [])), right = from.flatMap((v, j) => (v < 0 ? [{ j, bag: bags(b, hb, j) }] : []))
  const marks: [number, number, number][] = []
  for (const l of left) for (const r of right) {
    let both = 0, all = 0
    for (const [s, c] of l.bag) { both += Math.min(c, r.bag.get(s) || 0); all += c }
    for (const c of r.bag.values()) all += c
    const like = all ? (2 * both) / all : l.i === r.j ? 1 : 0
    if (like >= 0.5 || (ha < 0 && l.i === r.j && like >= 0.2)) marks.push([like + (l.i === r.j ? 0.05 : 0), l.i, r.j])
  }
  for (const [, i, j] of marks.sort((p, q) => q[0] - p[0])) if (to[i] < 0 && from[j] < 0) tie(i, j)
  // One left on each side at the same spot, with the same kind of thing in it and a name that is near.
  const kind = (bag: Map<string, number>): boolean => { let f = 0; for (const s of bag.keys()) if (worth(s) !== null) f++; return f > bag.size / 2 }
  for (const l of left) for (const r of right) if (to[l.i] < 0 && from[r.j] < 0 && (l.i ? to[l.i - 1] : -1) === r.j - 1 && kind(l.bag) === kind(r.bag) && (n === m || share(name(a, ha, l.i), name(b, hb, r.j)) >= 0.5)) tie(l.i, r.j)
  return { to, from }
}

/** Which row is which. */
function rowsOf(a: Grid, b: Grid, ha: number, hb: number, cols: Cols): Int32Array {
  const pairs = cols.to.flatMap((j, i) => (j >= 0 ? [[i, j] as const] : []))
  const A = a.rows, B = b.rows
  const key = (r: string[], side: 0 | 1, but = -1): string => { let s = ''; for (let k = 0; k < pairs.length; k++) if (k !== but) s += `${r[pairs[k][side]] || ''}\u0001`; return s }
  const to = align(A.map((r, i) => (i === ha ? '\u0002head' : key(r, 0))), B.map((r, j) => (j === hb ? '\u0002head' : key(r, 1))))
  const from = new Int32Array(B.length).fill(-1)
  to.forEach((j, i) => { if (j >= 0) from[j] = i })
  const tie = (i: number, j: number): void => { to[i] = j; from[j] = i }
  const free = (): [number[], number[]] => [A.flatMap((_, i) => (to[i] < 0 ? [i] : [])), B.flatMap((_, j) => (from[j] < 0 ? [j] : []))]
  /** Those of a kind there is one of on each side. */
  const only = (ka: (r: string[]) => string, kb: (r: string[]) => string): [number, number][] => {
    const [l, r] = free(), m = new Map<string, [number, number]>()
    for (const i of l) { const s = ka(A[i]); if (s) m.set(s, m.has(s) ? [-1, -1] : [i, -1]) }
    for (const j of r) { const s = kb(B[j]), h = s ? m.get(s) : undefined; if (h && h[0] >= 0) h[1] = h[1] === -1 ? j : -2 }
    return [...m.values()].filter(([i, j]) => i >= 0 && j >= 0)
  }
  const bare = (s: string): string => (s.replace(/\u0001/g, '') ? s : '')
  for (const [i, j] of only((r) => bare(key(r, 0)), (r) => bare(key(r, 1)))) tie(i, j)
  // By the column that names each row, if there is one: every entry in it is there once.
  const naming = pairs.map(([i, j], k) => {
    const count = (R: string[][], c: number, h: number): [Set<string>, number] => { const s = new Set<string>(); let n = 0; R.forEach((r, x) => { if (x > h && r[c]) { s.add(r[c]); n++ } }); return [s, n] }
    const [x, n] = count(A, i, ha), [y, m] = count(B, j, hb)
    let both = 0
    for (const s of x) if (y.has(s)) both++
    const words = [...x].slice(0, 50).filter((s) => worth(s) === null).length > Math.min(50, x.size) / 2
    return { k, sure: n > 1 && x.size >= n * 0.97 && y.size >= m * 0.97 && n >= (A.length - ha - 1) * 0.8 && both >= Math.min(x.size, y.size) * 0.6 ? both / Math.max(x.size, y.size) + (words ? 0.5 : 0) - k * 0.01 : 0 }
  }).filter((x) => x.sure > 0).sort((x, y) => y.sure - x.sure)
  for (const { k } of naming.slice(0, 2)) for (const [i, j] of only((r) => r[pairs[k][0]] || '', (r) => r[pairs[k][1]] || '')) tie(i, j)
  // A column in which everything changed hides that the rows are the same.
  if (free()[0].length > 8) {
    const [l, r] = free()
    let best: [number, number][] = []
    for (let k = 0; k < pairs.length; k++) {
      const got: [number, number][] = []
      align(l.map((i) => bare(key(A[i], 0, k)) || `\u0003${i}`), r.map((j) => bare(key(B[j], 1, k)) || `\u0004${j}`)).forEach((y, x) => { if (y >= 0) got.push([l[x], r[y]]) })
      if (got.length > best.length) best = got
    }
    for (const [i, j] of best) tie(i, j)
  }
  // What is left, by likeness and in order.
  const like = (r: string[], s: string[]): number => {
    let hit = 0, all = 0
    for (const [i, j] of pairs) { const x = r[i] || '', y = s[j] || ''; if (!x && !y) continue; const w = worth(x) === null && x.length > 2 ? 1.5 : 1; all += w; hit += x === y ? w : x && y && worth(x) === null ? w * 0.7 * share(x, y) : 0 }
    return all ? hit / all : 0
  }
  for (let i = 0, j = 0; i <= A.length; i++) {
    if (i < A.length && to[i] < 0) continue
    if (i < A.length && to[i] < j) continue
    const end = i < A.length ? to[i] : B.length
    const l: number[] = [], r: number[] = []
    for (let k = i - 1; k >= 0 && to[k] < 0; k--) l.unshift(k)
    for (let k = j; k < end; k++) if (from[k] < 0) r.push(k)
    // A row that is named by one column is another row when it is called otherwise and says other things.
    for (const [x, y] of nearest(l.length, r.length, (x, y) => like(A[l[x]], B[r[y]]), 0.5)) tie(l[x], r[y])
    j = end + 1
  }
  return to
}

interface Cell { i: number; j: number; c: number; d: number; was: string; is: string; by: number | null; calc: boolean }

/** Which sheet, row and column of then is which of now, for whoever draws both in one. */
export interface Tied { rows: Int32Array; cols: number[] }

function sheet(a: Grid, b: Grid, at: { then: number; now: number }, tell?: (t: Tied) => void): Thing[] {
  const ha = headOf(a), hb = headOf(b), cols = columns(a, b, ha, hb), to = rowsOf(a, b, ha, hb, cols)
  tell?.({ rows: to, cols: cols.to })
  const A = a.rows, B = b.rows, from = new Int32Array(B.length).fill(-1), out: (Thing & { at: number })[] = []
  to.forEach((j, i) => { if (j >= 0) from[j] = i })
  const say = (t: Thing, row: number): void => void out.push({ ...t, places: t.places.map((p) => ({ sheet: at, ...p })), at: row })
  const words = (r: string[]): string => r.filter(Boolean).join(' · ').slice(0, 240)
  // ----- columns -----
  cols.from.forEach((i, j) => {
    const name = hb < 0 ? '' : B[hb][j] || ''
    if (i < 0) { if (B.some((r) => r[j])) say({ how: ['new'], of: 'column', places: [{ col: { now: j }, is: name }] }, 0) } else if (ha >= 0 && hb >= 0 && (A[ha][i] || '') !== name) say({ how: ['reads'], of: 'column', places: [{ row: { then: ha, now: hb }, col: { then: i, now: j }, was: A[ha][i] || '', is: name }] }, 0)
  })
  cols.to.forEach((j, i) => { if (j < 0 && A.some((r) => r[i])) say({ how: ['gone'], of: 'column', places: [{ col: { then: i }, by: String(cols.to.slice(0, i).findLast((x) => x >= 0) ?? -1), was: ha < 0 ? '' : A[ha][i] || '' }] }, 0) })
  const kept = cols.to.flatMap((j, i) => (j >= 0 ? [[i, j] as [number, number]] : [])), run = new Set(rising(kept).map(([i]) => i))
  for (const [i, j] of kept) if (!run.has(i)) say({ how: ['moved'], of: 'column', places: [{ col: { then: i, now: j }, is: hb < 0 ? '' : B[hb][j] || '' }] }, 0)
  // ----- rows in another order -----
  const ties: [number, number][] = []
  to.forEach((j, i) => { if (j >= 0) ties.push([i, j]) })
  const still = new Set(rising(ties).map(([i]) => i)), moved = ties.filter(([i]) => !still.has(i)).sort((x, y) => x[1] - y[1])
  const blocks: [number, number][][] = []
  for (const m of moved) { const l = blocks[blocks.length - 1]?.at(-1); if (l && l[1] + 1 === m[1] && l[0] + 1 === m[0]) blocks[blocks.length - 1].push(m); else blocks.push([m]) }
  if (blocks.length > 3 || moved.length > Math.max(3, ties.length * 0.3)) {
    // Sorted: by the column that rises or falls now, and did not before.
    const runs = (R: string[][], c: number, h: number): number => {
      let up = 0, down = 0, n = 0
      for (let k = h + 2; k < R.length; k++) { const p = R[k - 1][c] || '', q = R[k][c] || ''; if (!p || !q) continue; const [v, w] = [worth(p), worth(q)], d = v !== null && w !== null ? w - v : p.localeCompare(q) * -1; n++; if (d >= 0) up++; if (d <= 0) down++ }
      return n ? Math.max(up, down) / n : 0
    }
    const by = cols.to.flatMap((j, i) => (j >= 0 ? [{ i, j, now: runs(B, j, hb), then: runs(A, i, ha) }] : [])).filter((x) => x.now > 0.94 && x.then < 0.94).sort((x, y) => y.now - x.now)[0]
    say({ how: ['moved'], of: 'order', places: [{ ...(by ? { col: { then: by.i, now: by.j }, is: hb < 0 ? '' : B[hb][by.j] || '' } : {}) }] }, 0)
  } else for (const m of blocks) say({ how: ['moved'], of: 'row', places: m.map(([i, j]) => ({ row: { then: i, now: j }, is: words(B[j]) })) }, m[0][1])
  // ----- rows that came and went -----
  const stood = (i: number): number => { for (let k = i - 1; k >= 0; k--) if (to[k] >= 0 && still.has(k)) return to[k]; return -1 }
  const strip = (R: string[][], miss: (k: number) => boolean, f: (list: number[]) => void): void => { for (let k = 0; k < R.length; k++) { if (!miss(k)) continue; const l: number[] = []; while (k < R.length && miss(k)) l.push(k++); f(l) } }
  strip(B, (j) => from[j] < 0, (l) => say({ how: ['new'], of: 'row', places: l.map((j) => ({ row: { now: j }, is: words(B[j]) })) }, l[0]))
  strip(A, (i) => to[i] < 0, (l) => say({ how: ['gone'], of: 'row', places: l.map((i) => ({ row: { then: i }, by: String(stood(l[0])), was: words(A[i]) })) }, stood(l[0]) + 0.5))
  // ----- cells -----
  const by = new Map<number, Cell[]>()
  for (const [i, j] of ties) {
    if (i === ha) continue
    for (const [c, d] of kept) {
      const was = A[i][c] || '', is = B[j][d] || ''
      if (was === is) continue
      const [v, w] = [worth(was), worth(is)]
      const one: Cell = { i, j, c, d, was, is, by: v !== null && w !== null ? w - v : null, calc: !!(a.calc?.has(`${i},${c}`) && b.calc?.has(`${j},${d}`)) }
      const l = by.get(d)
      if (l) l.push(one); else by.set(d, [one])
    }
  }
  // A total that moved by what the others moved by follows from them.
  const follow: Cell[] = []
  for (const [d, l] of by) {
    const c = cols.from[d]
    const came = B.reduce((n, r, j) => n + (from[j] < 0 ? worth(r[d] || '') || 0 : 0), 0) - A.reduce((n, r, i) => n + (to[i] < 0 ? worth(r[c] || '') || 0 : 0), 0)
    const sum = l.reduce((n, x) => n + (x.by || 0), came)
    for (const x of [...l]) {
      const rest = sum - (x.by || 0), others = l.length - 1 + (came ? 1 : 0)
      if (x.calc || (x.by !== null && others > 0 && Math.abs(x.by) > 1e-9 && Math.abs(rest - x.by) < 0.006 * (others + 1) && (l.length !== 2 || came || x.j === Math.max(...l.map((y) => y.j))))) { l.splice(l.indexOf(x), 1); follow.push(x) }
    }
    if (!l.length) by.delete(d)
  }
  const place = (x: Cell): Place => ({ row: { then: x.i, now: x.j }, col: { then: x.c, now: x.d }, was: x.was, is: x.is })
  const single = new Map<number, Cell[]>()
  for (const [d, l] of by) {
    if (l.length >= 4 && l.length >= (ties.length - 1) * 0.6) say({ how: ['reads'], of: 'column', places: [{ col: { then: cols.from[d], now: d }, was: l[0].was, is: l[0].is }] }, l[0].j)
    else if (l.length >= 4) say({ how: ['reads'], of: 'cell', places: l.map(place) }, l[0].j)
    else for (const x of l) single.set(x.j, [...(single.get(x.j) || []), x])
  }
  for (const [j, l] of single) say({ how: ['reads'], of: 'cell', places: l.sort((x, y) => x.d - y.d).map(place) }, j)
  if (follow.length) {
    const near = (x: Cell): (typeof out)[number] | undefined => out.find((t) => t.places.some((p) => p.row?.now === x.j && p.col)) || out.find((t) => t.places.some((p) => p.col?.now === x.d && t.how.includes('reads'))) || out.find((t) => t.of !== 'order' && !(t.of === 'column' && t.how[0] !== 'reads'))
    for (const x of follow) { const t = near(x); if (t) t.places.push({ sheet: at, ...place(x) }); else say({ how: ['reads'], of: 'cell', places: [place(x)] }, x.j) }
  }
  return out.sort((x, y) => x.at - y.at).map(({ at: _, ...t }) => t)
}

/** Every sheet of a file against its own earlier self. */
export function tables(then: Grid[], now: Grid[], tell?: (sheet: number, was: number, t: Tied) => void): Thing[] {
  const to = then.map((g) => now.findIndex((h) => h.name === g.name)), taken = new Set(to), out: Thing[] = []
  const full = (g: Grid): Set<string> => new Set(g.rows.slice(0, 2000).map((r) => r.join('\u0001')))
  then.forEach((g, i) => {
    if (to[i] >= 0) return
    const mine = full(g)
    const best = now.map((h, j) => { let n = 0; if (!taken.has(j)) for (const s of full(h)) if (mine.has(s)) n++; return [n / Math.max(1, mine.size), j] as const }).filter(([, j]) => !taken.has(j)).sort((x, y) => y[0] - x[0])[0]
    if (best && best[0] >= 0.5) { to[i] = best[1]; taken.add(best[1]) }
  })
  now.forEach((h, j) => {
    const i = to.indexOf(j)
    if (i < 0) { if (h.rows.length) out.push({ how: ['new'], of: 'sheet', places: [{ sheet: { now: j }, is: h.name }] }); return }
    if ((then[i].name || '') !== (h.name || '') && then.length + now.length > 2) out.push({ how: ['reads'], of: 'sheet', places: [{ sheet: { then: i, now: j }, was: then[i].name, is: h.name }] })
    out.push(...sheet(then[i], h, { then: i, now: j }, tell && ((t) => tell(j, i, t))))
  })
  then.forEach((g, i) => { if (to[i] < 0 && g.rows.length) out.push({ how: ['gone'], of: 'sheet', places: [{ sheet: { then: i }, was: g.name }] }) })
  return out
}
