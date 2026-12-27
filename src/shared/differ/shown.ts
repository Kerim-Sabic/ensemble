// A document or a table with everything that is different marked in it, ready to be drawn: how it is now, with what is
// gone still standing where it was. Of a long table only what is near something different.
import { align } from './align'
import { pathsOf, snapOf, type Block } from './blocks'
import { compare } from './compare'
import { headOf, tables, type Grid, type Tied } from './table'
import type { How, Thing } from './things'

/** `t`: the number of the thing it belongs to. */
export interface Mark { t: number; how: How; /** What it said. */ was?: string }
export interface ShownBlock extends Omit<Block, 'cells'> { m?: Mark; /** Stretches that are other words now: from, to. */ bits?: [number, number][]; cells?: { s: string; m?: Mark }[] }
export interface ShownRow { /** Its number in the file. */ n?: number; head?: true; m?: Mark; c: { s: string; m?: Mark }[]; /** So many rows between are the same. */ skip?: number }
export interface ShownSheet { name?: string; m?: Mark; cols: (Mark | null)[]; rows: ShownRow[]; more?: true }
export type View = { kind: 'words'; blocks: ShownBlock[] } | { kind: 'table'; sheets: ShownSheet[] }

/** Which words of the new text were not in the old. */
export function newWords(was: string, is: string): [number, number][] {
  const cut = (s: string): string[] => s.match(/\s+|[\p{L}\p{M}]+|\p{N}+(?:[.,:]\p{N}+)*|[^\s\p{L}\p{N}]/gu) || []
  const a = cut(was), b = cut(is), to = align(b, a), out: [number, number][] = []
  let at = 0
  b.forEach((w, i) => {
    if (to[i] < 0 && w.trim()) { const last = out[out.length - 1]; if (last && !is.slice(last[1], at).trim()) last[1] = at + w.length; else out.push([at, at + w.length]) }
    at += w.length
  })
  // Nearly all of it: then it is another text, and nothing stands out in it.
  return out.reduce((n, [x, y]) => n + y - x, 0) > is.length * 0.7 ? [] : out
}

export function words(then: Block[], now: Block[]): { things: Thing[]; view: View } {
  const things = compare(snapOf(then), snapOf(now)), pa = pathsOf(then), pb = pathsOf(now)
  const blocks: ShownBlock[] = now.map((b) => ({ ...b, cells: b.cells?.map((s) => ({ s })) }))
  const gone: { after: number; b: ShownBlock }[] = []
  const inside = (p: string, top: string): boolean => p === top || p.startsWith(`${top}.`)
  things.forEach((t, n) => {
    for (const p of t.places) {
      if (p.now !== undefined) {
        const was = p.then === undefined ? undefined : then.filter((_, i) => inside(pa[i], p.then!)).map((b) => b.s).join('\n')
        const m: Mark = { t: n, how: t.how[0], ...(t.how[0] === 'reads' && was ? { was } : {}) }
        pb.forEach((q, j) => {
          if (inside(q, p.now!)) { blocks[j].m ??= m; if (m.was) blocks[j].bits = newWords(m.was, blocks[j].s) } else if (inside(p.now!, q) && blocks[j].cells) { const c = blocks[j].cells![Number(p.now!.slice(q.length + 1)) - 1]; if (c) c.m = { ...m, ...(p.was ? { was: p.was } : {}) } }
        })
      } else {
        const after = p.by === undefined ? -1 : p.side === 'before' ? pb.findIndex((q) => inside(p.by!, q) || inside(q, p.by!)) - 1 : pb.findLastIndex((q) => inside(p.by!, q) || inside(q, p.by!))
        then.forEach((b, i) => { if (inside(pa[i], p.then!)) gone.push({ after, b: { ...b, m: { t: n, how: 'gone' }, cells: b.cells?.map((s) => ({ s })) } }) })
      }
    }
  })
  const out: ShownBlock[] = []
  for (let j = -1; j < blocks.length; j++) { if (j >= 0) out.push(blocks[j]); for (const g of gone) if (g.after === j) out.push(g.b) }
  return { things, view: { kind: 'words', blocks: out } }
}

const NEAR = 2, FULL = 200, MOST = 500
export function table(then: Grid[], now: Grid[]): { things: Thing[]; view: View } {
  const tied = new Map<number, { was: number; t: Tied }>()
  const things = tables(then, now, (j, was, t) => tied.set(j, { was, t }))
  const one = (g: Grid, j: number): ShownSheet => {
    const tie = tied.get(j), a = tie && then[tie.was], h = headOf(g), back = new Map<number, number>()
    tie?.t.rows.forEach((y, x) => { if (y >= 0) back.set(y, x) })
    const wide = g.rows.reduce((m, r) => Math.max(m, r.length), 0), rows: ShownRow[] = g.rows.map((r, k) => ({ n: g.n?.[k] ?? k + 1, ...(k === h ? { head: true as const } : {}), c: Array.from({ length: wide }, (_, c) => ({ s: r[c] || '' })) }))
    const cols: (Mark | null)[] = new Array<Mark | null>(wide).fill(null), near = new Set<number>(), lost: { after: number; r: ShownRow }[] = [], out: { after: number; from: number; m: Mark }[] = []
    let all = false, m: Mark | undefined
    things.forEach((t, n) => {
      for (const p of t.places) {
        const mark: Mark = { t: n, how: t.how[0] }
        if (p.sheet?.now !== j && !(p.sheet?.now === undefined && tie && p.sheet?.then === tie.was)) continue
        if (t.of === 'sheet') { m = { ...mark, was: p.was }; continue }
        if (t.of === 'order' && !p.col) { all = true; m ??= mark; continue }
        const row = p.row?.now, col = p.col?.now
        if (row !== undefined && col !== undefined) { rows[row].c[col].m = { ...mark, was: p.was }; near.add(row) } else if (row !== undefined) { rows[row].m = mark; near.add(row) } else if (col !== undefined) {
          cols[col] = mark; all = true
          const c = p.col!.then
          if (t.how[0] === 'reads' && a && c !== undefined) rows.forEach((r, k) => { const was = back.has(k) ? a.rows[back.get(k)!][c] || '' : undefined; if (was !== undefined && was !== r.c[col].s) r.c[col].m = { ...mark, was } })
        } else if (p.row?.then !== undefined && a) { const x = p.row.then, r: ShownRow = { n: a.n?.[x] ?? x + 1, m: mark, c: Array.from({ length: wide }, () => ({ s: '' })) }; tie!.t.cols.forEach((d, c) => { if (d >= 0) r.c[d] = { s: a.rows[x][c] || '' } }); lost.push({ after: Number(p.by), r }); near.add(Number(p.by)) } else if (p.col?.then !== undefined && a) { out.push({ after: Number(p.by), from: p.col.then, m: mark }); all = true }
      }
    })
    // Rows near something, and the first ones where a whole column or the order is meant.
    const keep = (k: number): boolean => { if (g.rows.length <= FULL || k === h || (all && k < 40)) return true; for (let d = -NEAR; d <= NEAR; d++) if (near.has(k + d)) return true; return false }
    const list: ShownRow[] = []
    let skip = 0, more = false
    const put = (r: ShownRow): void => { if (list.length >= MOST) { more = true; return } if (skip) { list.push({ c: [], skip }); skip = 0 } list.push(r) }
    for (let k = -1; k < rows.length; k++) { if (k >= 0) { if (keep(k)) put(rows[k]); else skip++ } for (const l of lost) if (l.after === k) put(l.r) }
    if (skip) list.push({ c: [], skip })
    // Columns that are gone, from the right so that the places stay true.
    for (const o of out.sort((x, y) => y.after - x.after || y.from - x.from)) {
      cols.splice(o.after + 1, 0, o.m)
      for (const r of list) if (!r.skip) { const x = back.get(rows.indexOf(r)); r.c.splice(o.after + 1, 0, { s: x === undefined ? '' : a!.rows[x][o.from] || '' }) }
    }
    return { name: g.name, ...(m ? { m } : {}), cols, rows: list, ...(more ? { more } : {}) }
  }
  const sheets = now.map(one)
  things.forEach((t, n) => { for (const p of t.places) if (t.of === 'sheet' && p.sheet?.now === undefined) { const g = then[p.sheet!.then!]; sheets.push({ name: g.name, m: { t: n, how: 'gone' }, cols: [], rows: g.rows.slice(0, 12).map((r, k) => ({ n: g.n?.[k] ?? k + 1, m: { t: n, how: 'gone' }, c: r.map((s) => ({ s })) })), ...(g.rows.length > 12 ? { more: true as const } : {}) }) } })
  return { things, view: { kind: 'table', sheets } }
}

/** What the main process answers. Texts: a note the window draws itself, and compares as it is drawn. */
export interface Differs { /** The moment it is held against. */ then: string; things: Thing[]; view?: View; texts?: { then: string; now: string } }
