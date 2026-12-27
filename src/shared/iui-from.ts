// Figures that stay tied to where they come from. An agent names the file, the columns and what to do with them;
// the app reads the file and works the figures out, so nobody types them over and they can be brought up to date.
// Pure: src/main/figures.ts reads the file, scripts/checks/answers100.ts holds the sums.
import { readNumbers, type Block } from './iui'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')

export const DOES = ['sum', 'mean', 'count', 'min', 'max', 'first', 'last', 'median'] as const
export type Does = (typeof DOES)[number]
const DO_WORDS: Record<string, Does> = { total: 'sum', add: 'sum', avg: 'mean', average: 'mean', number: 'count', rows: 'count', lowest: 'min', highest: 'max', latest: 'last', earliest: 'first', newest: 'last' }

export interface From {
  /** A csv, tsv or json file in the chat's folder. */
  file?: string
  /** The command the figures came from. Shown, never run by the app. */
  run?: string
  url?: string
  x?: string
  y?: string[]
  by?: string
  do?: Does
  where?: Record<string, string>
  top?: number
  /** Where in a json file the rows are: "report.rows". */
  at?: string
}

/** What a block says about where its figures come from; undefined when it says nothing that can be used. */
export function readFrom(v: unknown): From | undefined {
  if (typeof v === 'string') return /^https?:\/\//i.test(v) ? { url: v.slice(0, 2000) } : /\.(csv|tsv|json|jsonl)$/i.test(v) ? { file: v } : undefined
  if (!isObj(v)) return undefined
  const cols = (c: unknown): string[] => (Array.isArray(c) ? c : [c]).map((q) => str(isObj(q) ? q.column ?? q.name ?? q.field : q, 120)).filter(Boolean)
  const does = str(v.do ?? v.agg ?? v.aggregate, 20).toLowerCase()
  const f: From = {
    file: str(v.file ?? v.path ?? v.csv, 500) || undefined,
    run: str(v.run ?? v.command ?? v.cmd, 300) || undefined,
    url: /^https?:\/\//i.test(str(v.url, 2000)) ? str(v.url, 2000) : undefined,
  }
  if (!f.file && !f.run && !f.url) return undefined
  if (f.file) {
    const y = cols(v.y ?? v.columns ?? v.values)
    const top = Number(v.top ?? v.limit)
    Object.assign(f, {
      x: cols(v.x ?? v.group)[0], y: y.length ? y : undefined, by: cols(v.by ?? v.split)[0],
      do: (DOES as readonly string[]).includes(does) ? does : DO_WORDS[does],
      where: isObj(v.where) ? Object.fromEntries(Object.entries(v.where).slice(0, 6).map(([k, x]) => [k, str(x)])) : undefined,
      top: Number.isInteger(top) && top > 0 ? Math.min(top, 200) : undefined, at: str(v.at ?? v.rows, 200) || undefined,
    })
    for (const k of Object.keys(f) as (keyof From)[]) if (f[k] === undefined) delete f[k]
  }
  return f
}

// ───────────── the rows of a file ─────────────

export interface Rows {
  cols: string[]
  rows: unknown[][]
}
/** A file that cannot be used says why, in words for the person. */
export class NoFigures extends Error {}

/** The most rows that are read. A file with more is worked out over these, and says so. */
export const MAX_ROWS = 200_000

function csv(text: string): Rows {
  const s = text.replace(/^﻿/, '')
  const first = s.slice(0, s.search(/\r?\n|$/))
  const sep = ['\t', ';', ',', '|'].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let i = 0
  const n = s.length
  while (i < n && rows.length <= MAX_ROWS) {
    let cell = ''
    if (s[i] === '"') {
      i++
      for (; i < n; i++) {
        if (s[i] !== '"') cell += s[i]
        else if (s[i + 1] === '"') { cell += '"'; i++ } else break
      }
      i++
      while (i < n && s[i] !== sep && s[i] !== '\n') i++
    } else {
      let end = i
      while (end < n && s[end] !== sep && s[end] !== '\n') end++
      cell = s.slice(i, end).trim()
      i = end
    }
    row.push(cell)
    if (i >= n || s[i] === '\n') {
      if (row.length > 1 || row[0]) rows.push(row)
      row = []
    } else if (i === n - 1) row.push('')
    i++
  }
  if (row.length) rows.push(row)
  if (rows.length < 2) throw new NoFigures('it holds no rows')
  return { cols: rows[0].map((c, j) => c || `Column ${j + 1}`), rows: rows.slice(1) }
}

function json(text: string, at?: string): Rows {
  let v: unknown
  const t = text.replace(/^﻿/, '').trim()
  try {
    v = JSON.parse(t)
  } catch {
    // One object on each line.
    try {
      v = t.split(/\r?\n/).filter(Boolean).slice(0, MAX_ROWS).map((l) => JSON.parse(l) as unknown)
    } catch {
      throw new NoFigures('it is not readable JSON')
    }
  }
  for (const k of (at || '').split('.').filter(Boolean)) v = isObj(v) || Array.isArray(v) ? (v as Obj)[k] : undefined
  if (v === undefined) throw new NoFigures(`it has nothing at "${at}"`)
  if (isObj(v) && !Object.values(v).every((x) => typeof x === 'number')) {
    const lists = Object.values(v).filter((x) => Array.isArray(x) && x.length && x.every(isObj))
    v = lists.length === 1 ? lists[0] : [v]
  }
  // { "vendor.js": 412, … }
  if (isObj(v)) return { cols: ['name', 'value'], rows: Object.entries(v) }
  const list = (Array.isArray(v) ? v : []).slice(0, MAX_ROWS)
  if (list.length && list.every(Array.isArray)) return { cols: (list[0] as unknown[]).map(String), rows: list.slice(1) as unknown[][] }
  const objs = list.filter(isObj)
  if (!objs.length) throw new NoFigures('it holds no rows')
  const cols = [...new Set(objs.slice(0, 500).flatMap((o) => Object.keys(o)))]
  return { cols, rows: objs.map((o) => cols.map((c) => (isObj(o[c]) || Array.isArray(o[c]) ? JSON.stringify(o[c]) : o[c]))) }
}

export const readRows = (text: string, name: string, at?: string): Rows => (/\.jsonl?$/i.test(name) ? json(text, at) : csv(text))

// ───────────── the figures a block asked for ─────────────

const flat = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
function column(t: Rows, name: string): number {
  const at = [t.cols.indexOf(name), t.cols.findIndex((c) => c.toLowerCase() === name.toLowerCase()), t.cols.findIndex((c) => flat(c) === flat(name))].find((i) => i >= 0)
  if (at === undefined) throw new NoFigures(`it has no column “${name}”. It has ${t.cols.slice(0, 8).join(', ')}${t.cols.length > 8 ? ` and ${t.cols.length - 8} more` : ''}`)
  return at
}

function work(vals: number[], how: Does): number | null {
  if (how === 'count') return vals.length
  if (!vals.length) return null
  if (how === 'min' || how === 'max') return vals.reduce((a, b) => (how === 'min' ? Math.min(a, b) : Math.max(a, b)))
  if (how === 'first') return vals[0]
  if (how === 'last') return vals[vals.length - 1]
  if (how === 'median') {
    const s = [...vals].sort((a, b) => a - b)
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
  }
  const sum = vals.reduce((a, b) => a + b, 0)
  // Sums of cents do not end in 0.30000000000000004.
  return Number((how === 'mean' ? sum / vals.length : sum).toPrecision(12))
}

const cell = (v: unknown): string => (v == null ? '' : String(v).trim())

/** The rows that count, by `where`. */
function only(t: Rows, where?: Record<string, string>): unknown[][] {
  if (!where) return t.rows
  const by = Object.entries(where).map(([k, v]) => [column(t, k), v.toLowerCase()] as const)
  return t.rows.filter((r) => by.every(([i, v]) => cell(r[i]).toLowerCase() === v))
}

/** The numbers of one column, one per row; a column that is not certain is refused, not guessed. */
function numbers(rows: unknown[][], i: number, name: string): (number | null)[] {
  const r = readNumbers(rows.map((q) => (q[i] === '' ? null : q[i])))
  if (r.mixed) throw new NoFigures(`“${name}” mixes ${r.mixed.join(' and ')}, which cannot be added up`)
  if (r.unsure.some(Boolean)) throw new NoFigures(`the numbers in “${name}” can be read two ways, for example ${r.as.find((_, k) => r.unsure[k])}`)
  if (rows.length && r.n.every((v) => v == null)) throw new NoFigures(`“${name}” holds no numbers`)
  return r.n
}

interface Grid {
  x: string[]
  series: { name: string; data: (number | null)[] }[]
  /** How many places there were before only the highest were kept. */
  of?: number
}

function group(t: Rows, f: From): Grid {
  const rows = only(t, f.where)
  if (!rows.length) throw new NoFigures(f.where ? 'no row fits what was asked for' : 'it holds no rows')
  const xi = f.x ? column(t, f.x) : 0
  let ys = f.y || []
  const how = f.do
  if (!ys.length && how !== 'count') {
    ys = t.cols.filter((c, i) => i !== xi && c !== f.by && rows.slice(0, 50).every((r) => cell(r[i]) === '' || readNumbers([r[i]]).n[0] != null)).slice(0, 1)
    if (!ys.length) throw new NoFigures('it has no column of numbers')
  }
  const x: string[] = []
  const place = new Map<string, number>()
  const at = rows.map((r) => {
    const k = cell(r[xi]) || '(empty)'
    let i = place.get(k)
    if (i === undefined) {
      place.set(k, (i = x.length))
      x.push(k)
    }
    return i
  })
  const bi = f.by ? column(t, f.by) : -1
  const names = bi >= 0 ? [...new Set(rows.map((r) => cell(r[bi]) || '(empty)'))] : how === 'count' && !ys.length ? ['Count'] : ys
  const read = new Map(ys.map((y) => [y, numbers(rows, column(t, y), y)]))
  const series = names.map((name) => {
    const boxes: number[][] = x.map(() => [])
    const vals = ys.length ? read.get(bi >= 0 ? ys[0] : name)! : rows.map(() => 1)
    rows.forEach((r, i) => {
      if (bi >= 0 && (cell(r[bi]) || '(empty)') !== name) return
      const v = vals[i]
      if (v != null) boxes[at[i]].push(v)
    })
    return { name, data: boxes.map((b) => work(b, how || 'sum')) }
  })
  if (!f.top || x.length <= f.top) return f.top ? order({ x, series }, x.length) : { x, series }
  return { ...order({ x, series }, f.top), of: x.length }
}
/** The highest first, by all series together. */
function order(g: Grid, top: number): Grid {
  const sum = g.x.map((_, i) => g.series.reduce((t, s) => t + (s.data[i] ?? 0), 0))
  const keep = g.x.map((_, i) => i).sort((a, b) => sum[b] - sum[a] || a - b).slice(0, top)
  return { x: keep.map((i) => g.x[i]), series: g.series.map((s) => ({ name: s.name, data: keep.map((i) => s.data[i]) })) }
}

/** One figure: what `y` and `do` come to over the rows that count. */
function single(t: Rows, y: string | undefined, how: Does | undefined, where?: Record<string, string>): number | null {
  const rows = only(t, where)
  if (how === 'count' && !y) return rows.length
  if (!y) throw new NoFigures('it is not said which column to use')
  if (how === 'count') return rows.filter((r) => cell(r[column(t, y)]) !== '').length
  return work(numbers(rows, column(t, y), y).filter((v): v is number => v != null), how || 'sum')
}

const label = (s: string, unit?: string): string => {
  // "p95_ms" in a chart that is in ms says it twice.
  const own = unit && s.length > unit.length + 1 && s.toLowerCase().endsWith(`_${unit.toLowerCase()}`) ? s.slice(0, -unit.length - 1) : s
  if (/^[a-z]\d+$/.test(own)) return own
  return /[_]/.test(own) || /^[a-z]/.test(own) ? own.replace(/_+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : own
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Days and months as a file writes them (2026-12-12), in order and as people read them: 12 Dec, with the year when there is more than one. */
function dated(g: Grid, sort: boolean): Grid {
  const read = g.x.map((x) => /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ]00:00(?::00(?:\.0+)?)?Z?)?$/.exec(x))
  if (g.x.length < 2 || !read.every((m) => m && +m[2] >= 1 && +m[2] <= 12)) return g
  const years = new Set(read.map((m) => m![1])).size > 1
  const said = read.map((m) => `${m![3] ? `${+m![3]} ` : ''}${MONTHS[+m![2] - 1]}${years ? ` ${m![1]}` : ''}`)
  if (new Set(said).size < said.length) return g
  const at = g.x.map((_, i) => i)
  if (sort) at.sort((a, b) => (g.x[a] < g.x[b] ? -1 : 1))
  return { ...g, x: at.map((i) => said[i]), series: g.series.map((s) => ({ name: s.name, data: at.map((i) => s.data[i]) })) }
}

/**
 * The block with its figures from the rows, ready for the reader (parseBlock). What the agent wrote itself (a title,
 * a unit, labels) stays; figures it wrote give way to the file's.
 */
export function fill(o: Obj, type: Block['type'], f: From, t: Rows): Obj {
  const out: Obj = { ...o, type }
  if (type === 'stats' || type === 'calc') {
    const key = type === 'stats' ? 'items' : 'inputs'
    const given = Array.isArray(o[key]) ? (o[key] as unknown[]) : []
    const items: unknown[] = given.length ? given : (f.y || []).map((y) => ({ label: label(y), y }))
    out[key] = items.map((it) => {
      if (!isObj(it)) return it
      const own = readFrom({ ...it, file: 'f' })!
      const y = own.y?.[0] || (typeof it.of === 'string' ? it.of : undefined)
      if (!y && own.do !== 'count' && !(items.length === 1 && f.y)) return it
      const v = single(t, y || f.y?.[0], own.do || f.do, { ...f.where, ...own.where })
      const { y: _y, do: _do, where: _w, of: _of, ...rest } = it
      return type === 'stats' ? { ...rest, value: v ?? 'n/a', format: rest.format, unit: rest.unit ?? o.unit } : { ...rest, default: v ?? rest.default }
    })
    return out
  }
  if (type === 'table' && !f.x && !f.do && !f.by) {
    const rows = only(t, f.where)
    const want = f.y?.length ? f.y : Array.isArray(o.columns) ? (o.columns as unknown[]).map((c) => str(isObj(c) ? c.key ?? c.name ?? c.label : c)).filter(Boolean) : t.cols
    const idx = want.map((c) => column(t, c))
    const asked = Array.isArray(o.columns) && !f.y ? (o.columns as unknown[]) : want.map((c) => ({ key: c, label: label(c) }))
    out.columns = asked
    out.rows = rows.slice(0, f.top || 501).map((r) => idx.map((i) => plainCell(r[i])))
    return out
  }
  if (type === 'chart' && /scatter/.test(str(o.kind)) && f.x && f.y?.length) {
    const rows = only(t, f.where)
    const xs = numbers(rows, column(t, f.x), f.x)
    out.series = f.y.map((y) => ({ name: label(y), data: numbers(rows, column(t, y), y).map((v, i) => [xs[i], v]).filter((p) => p[0] != null && p[1] != null) }))
    out.x = undefined
    return out
  }
  const g = dated(group(t, f), !f.top)
  const unit = str(o.unit, 20)
  // Names the agent gave its series stay, when it gave as many as there are.
  const mine = (Array.isArray(o.series) ? o.series : []).map((s) => (isObj(s) ? str(s.name ?? s.label) : '')).filter(Boolean)
  const names = mine.length === g.series.length && !f.by ? mine : g.series.map((s) => (f.by ? s.name : label(s.name, unit)))
  const kept = g.of ? `The highest ${g.x.length} of ${g.of}` : ''
  if (type === 'table') {
    out.columns = [{ key: 'x', label: label(f.x || t.cols[0]) }, ...names.map((n, i) => ({ key: `s${i}`, label: n, unit: o.unit, format: o.format ?? (o.unit ? undefined : 'number') }))]
    out.rows = g.x.map((x, j) => ({ x, ...Object.fromEntries(g.series.map((s, i) => [`s${i}`, s.data[j]])) }))
  } else {
    out.x = g.x
    out.series = g.series.map((s, i) => ({ name: names[i], data: s.data }))
    delete out.data
    if (kept) out.note = [str(o.note, 400), kept].filter(Boolean).join('. ')
  }
  return out
}
const plainCell = (v: unknown): unknown => {
  if (typeof v !== 'string') return v ?? null
  // A plain number is one; anything that could be read another way stays as written.
  return /^-?\d+(\.\d+)?$/.test(v) && !/^0\d/.test(v) && v.length < 16 ? Number(v) : v
}

// ───────────── how old, and what changed ─────────────

/** "just now", "4 min ago", "3 h ago", "yesterday", "12 Dec". */
export function ago(at: number, now: number): string {
  const s = Math.max(0, now - at) / 1000
  if (s < 50) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`
  if (s < 172_800) return 'yesterday'
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} days ago`
  const d = new Date(at)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}

const figures = (b: Block): Map<string, string> => {
  const m = new Map<string, string>()
  if (b.type === 'chart') b.series.forEach((s) => (s.points ? s.points.forEach((p, i) => m.set(`${s.name} ${i}`, p.join())) : b.x.forEach((x, i) => m.set(b.series.length > 1 ? `${s.name}, ${x}` : x, String(s.data[i])))))
  else if (b.type === 'stats') b.items.forEach((i) => m.set(i.label, i.value))
  else if (b.type === 'table') b.rows.forEach((r, i) => b.columns.forEach((c, j) => j && m.set(`${r[b.columns[0].key] ?? i}, ${c.label}`, String(r[c.key]))))
  else if (b.type === 'calc') b.inputs.forEach((i) => m.set(i.label, String(i.default)))
  return m
}
/** What bringing it up to date changed, in a few words. */
export function changedWords(a: Block, b: Block): string {
  const was = figures(a)
  const now = figures(b)
  const moved = [...now].filter(([k, v]) => was.has(k) && was.get(k) !== v).map(([k]) => k)
  const added = [...now.keys()].filter((k) => !was.has(k))
  const gone = [...was.keys()].filter((k) => !now.has(k))
  const say = (l: string[], one: string): string => (!l.length ? '' : l.length <= 2 ? `${l.join(' and ')} ${one}` : `${l.length} figures ${one}`)
  return [say(moved, 'changed'), say(added, 'new'), say(gone, 'gone')].filter(Boolean).join(', ') || 'Nothing in it changed'
}

/** The file, command or address, short enough for a line. */
export function sourceName(f: From): string {
  if (f.file) return f.file.replace(/\\/g, '/').split('/').pop()!
  if (f.run) return f.run.length > 48 ? `${f.run.slice(0, 47)}…` : f.run
  try {
    return new URL(f.url!).hostname.replace(/^www\./, '')
  } catch {
    return 'a page'
  }
}

/** The message that asks for fresh figures. It never repeats a command or an address an agent wrote. */
export const freshText = (title: string | undefined): string => `Please bring the figures${title ? ` in “${title}”` : ' in your last answer'} up to date, from the same source.`
