// What live answers can do beyond being drawn: be read while they are still being written, be put in
// another order by what matters to the reader, be asked about, and be taken along as data. Pure
// functions only, checked by scripts/checks/iui85.ts. Text from an agent stays text throughout.
import { BLOCK_TYPES, formatValue, looseJson, parseBlock, text, TYPE_ALIASES, KIND_ALIASES, type Block, type BlockType, type Cell, type ChartBlock, type CompareBlock, type FormField, type TableBlock } from './iui'

// ───────────── a block that is still being written ─────────────

const CLOSE: Record<string, string> = { '"': '"', "'": "'", '“': '”', '‘': '’' }

/**
 * The part of a half-written JSON text that has fully arrived, closed off so it can be read: a number or a
 * text cut in the middle is left out, never guessed. `whole`: an entry of a list that is not finished is left
 * out as well (a figure whose value has not come yet must not be shown without it).
 */
export function settledJson(src: string, whole = false): { text: string; done: boolean } | null {
  const stack: { close: string; start: number; entry: boolean; key: boolean }[] = []
  let cut = -1
  let depth: string[] = []
  const mark = (at: number): void => {
    cut = at
    depth = stack.map((f) => f.close)
  }
  let i = 0
  const n = src.length
  const inKey = (): boolean => !!stack.length && stack[stack.length - 1].close === '}' && stack[stack.length - 1].key
  while (i < n) {
    const c = src[i]
    if (/\s/.test(c) || c === '﻿') i++
    else if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end < 0 ? n : end + 2
    } else if (c === '{' || c === '[') {
      if (inKey()) return null
      stack.push({ close: c === '{' ? '}' : ']', start: i, entry: stack[stack.length - 1]?.close === ']', key: c === '{' })
      mark(++i)
    } else if (c === '}' || c === ']') {
      if (stack.pop()?.close !== c) return null
      mark(++i)
      if (!stack.length) return { text: src.slice(0, i), done: true }
    } else if (c === ',' || c === ';') {
      if (stack.length) stack[stack.length - 1].key = stack[stack.length - 1].close === '}'
      i++
    } else if (c === ':' || c === '=') {
      if (stack.length) stack[stack.length - 1].key = false
      i++
    } else {
      const key = inKey()
      if (CLOSE[c]) {
        const close = CLOSE[c]
        i++
        while (i < n && src[i] !== close && !(close === '"' && src[i] === '”')) i += src[i] === '\\' ? 2 : 1
        if (i >= n) break
        i++
      } else {
        while (i < n && !/[\s,;:=\[\]{}"']/.test(src[i])) i++
        // It may go on: "12" can still become "120".
        if (i >= n) break
      }
      if (!stack.length) {
        // The word json on a line of its own before the block.
        continue
      }
      if (!key) mark(i)
    }
  }
  if (cut < 0) return null
  if (whole) {
    const open = stack.findIndex((f) => f.entry)
    if (open >= 0 && stack[open].start < cut) {
      cut = stack[open].start
      depth = stack.slice(0, open).map((f) => f.close)
    }
  }
  return { text: src.slice(0, cut).replace(/[,\s]+$/, '') + depth.reverse().join(''), done: false }
}

/** What is known of a block so far. `block` only holds what has fully arrived, and only when that much can be shown truthfully. */
export interface Arriving {
  type?: BlockType
  title?: string
  block?: Block
}

/** Blocks that mean nothing until they are whole: a formula, a drawing whose layout every part moves, a page of text. */
const HOLD = new Set<BlockType>(['calc', 'diagram', 'tabs'])
/** Blocks whose entries may be shown while they are being filled in. */
const PARTS = new Set<BlockType>(['chart', 'compare'])

export function readArriving(src: string): Arriving {
  const read = (whole: boolean): Record<string, unknown> | null => {
    const s = settledJson(src, whole)
    if (!s) return null
    try {
      const v = looseJson(s.text)
      const o = Array.isArray(v) ? v[0] : v
      return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  const o = read(false)
  if (!o) return {}
  const t = text(o.type ?? o.block ?? o.kind).toLowerCase()
  const type = (BLOCK_TYPES as string[]).includes(t) ? (t as BlockType) : TYPE_ALIASES[t] || (KIND_ALIASES[t] ? 'chart' : undefined)
  const title = text(o.title ?? o.prompt ?? o.question, 300) || undefined
  if (!type || HOLD.has(type)) return { type, title }
  // Without its labels a chart does not know how many places it has: it would shift with every value.
  if (type === 'chart' && !o.x && !o.labels && !o.categories && text(o.kind) !== 'scatter') return { type, title }
  const body = PARTS.has(type) ? o : read(true)
  if (!body) return { type, title }
  const r = parseBlock(JSON.stringify(body))
  return { type, title, block: r.ok ? r.block : undefined }
}

const PLAIN: Record<string, string> = { x: 'labels', y: 'values', data: 'figures', pros: 'for', cons: 'against' }

/** What did arrive of a block that cannot be drawn, as lines a person can read. */
export function outline(src: string, max = 60): { depth: number; label?: string; value?: string }[] {
  const out: { depth: number; label?: string; value?: string }[] = []
  const s = settledJson(src)
  if (!s) return out
  let v: unknown
  try {
    v = looseJson(s.text)
  } catch {
    return out
  }
  const words = (k: string): string => {
    const w = PLAIN[k] || k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
    return w.charAt(0).toUpperCase() + w.slice(1)
  }
  const flat = (x: unknown): boolean => x == null || typeof x !== 'object'
  const walk = (x: unknown, depth: number, label?: string): void => {
    if (out.length >= max || depth > 6) return
    if (flat(x)) {
      const value = x == null ? '' : String(x).slice(0, 400)
      if (value || label) out.push({ depth, label, value })
    } else if (Array.isArray(x)) {
      if (x.every(flat)) {
        if (x.length) out.push({ depth, label, value: x.map((q) => (q == null ? 'none' : String(q))).join(', ').slice(0, 600) })
        return
      }
      if (label) out.push({ depth, label })
      for (const q of x) walk(q, depth + (label ? 1 : 0))
    } else {
      const o = x as Record<string, unknown>
      const name = text(o.title ?? o.name ?? o.label, 200)
      const head = label || name
      if (head) out.push({ depth, label: label, value: label ? undefined : name })
      for (const [k, q] of Object.entries(o)) {
        if ((!label && ['title', 'name', 'label'].includes(k)) || (depth === 0 && ['type', 'kind', 'format', 'stacked'].includes(k))) continue
        walk(q, depth + (head && depth > 0 ? 1 : 0), words(k))
      }
    }
  }
  walk(v, 0)
  return out.filter((l) => l.value || l.label).slice(0, max)
}

// ───────────── a comparison, by what matters to the reader ─────────────

/** How much a criterion matters: not at all, a little, matters, matters most. */
export const WEIGHT_WORDS = ['Ignore', 'A little', 'Matters', 'Most'] as const

export interface Ranking {
  /** The options, best first. Options with no figures at all keep to the end. */
  order: number[]
  /** Each option's weighted average, on the comparison's own scale. */
  totals: (number | null)[]
  /** How many criteria that count have no figure for the option: its total rests on less. */
  missing: number[]
}

export function rankCompare(b: CompareBlock, weights: readonly number[]): Ranking {
  const missing = b.options.map(() => 0)
  const totals = b.options.map((o, i) => {
    let sum = 0
    let by = 0
    b.criteria?.forEach((c, j) => {
      const w = weights[j] ?? 0
      if (w <= 0) return
      const s = o.scores?.[j]
      if (s == null) missing[i]++
      else {
        sum += s * w
        by += w
      }
    })
    return by ? sum / by : null
  })
  const order = b.options.map((_, i) => i).sort((x, y) => {
    const a = totals[x]
    const c = totals[y]
    if (a == null || c == null) return a === c ? x - y : a == null ? 1 : -1
    return Math.abs(c - a) < 1e-9 ? x - y : c - a
  })
  return { order, totals, missing }
}

/** The message offered after someone set their own priorities. */
export function prioritiesText(b: CompareBlock, weights: readonly number[]): string {
  const { order, totals } = rankCompare(b, weights)
  const named = (w: number): string[] => (b.criteria || []).filter((_, j) => weights[j] === w).map((c) => c.name)
  const parts = [
    named(3).length ? `most: ${named(3).join(', ')}` : '',
    named(2).length ? `also: ${named(2).join(', ')}` : '',
    named(1).length ? `a little: ${named(1).join(', ')}` : '',
    named(0).length ? `not at all: ${named(0).join(', ')}` : '',
  ].filter(Boolean)
  const first = order[0]
  const said = b.options.find((o) => o.pick)
  const lead = totals[first] == null ? '' : ` That puts ${b.options[first].name} first${said && said !== b.options[first] ? `, not ${said.name}` : ''}.`
  return `What matters to me${b.title ? ` for "${b.title}"` : ''}: ${parts.join('; ')}.${lead} Do you agree?`
}

// ───────────── a chart: what it says, honestly ─────────────

/** Amounts of money that are all whole are written whole: €383, not €383.00. */
export function chartDigits(b: ChartBlock): number | undefined {
  if (b.format !== 'money') return undefined
  return b.series.every((s) => (s.points ? s.points.map((p) => p[1]) : s.data).every((v) => v == null || Number.isInteger(v))) ? 0 : undefined
}

/** One figure of a chart, written out in full. */
export const chartValue = (b: ChartBlock, v: number | null | undefined, digits = chartDigits(b)): string => (v == null ? 'no figure' : formatValue(v, b.format || 'number', b.unit, digits))

/** Where a chart is silent: values that are missing between or beside others, counted by label. */
export function missingAt(b: ChartBlock): string[] {
  if (b.kind === 'scatter') return []
  return b.x.filter((_, i) => b.series.some((s) => s.data[i] == null))
}

/** In plain words, and whose figures they are; nothing when every value is there. */
export function missingWords(b: ChartBlock): string | undefined {
  const at = missingAt(b)
  if (!at.length) return undefined
  const names = at.slice(0, 3).join(', ')
  const where = at.length <= 3 ? names : `${at.length} of ${b.x.length}: ${names} and others`
  const whose = b.series.filter((s) => s.data.some((v) => v == null)).map((s) => s.name)
  if (b.series.length > 1 && whose.length < b.series.length && whose.length <= 2) return `${whose.join(' and ')} ${whose.length > 1 ? 'have' : 'has'} no figure for ${where}`
  return `${b.series.length > 1 && whose.length < b.series.length ? 'Some figures are missing' : 'No figure'} for ${where}`
}

const ORDERED = /^((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(\s+'?\d{2,4})?|q[1-4](\s+'?\d{2,4})?|(19|20)\d{2}([-/]\d{1,2}([-/]\d{1,2})?)?|w(eek)?\s?\d{1,2}|day\s?\d+|(mon|tue|wed|thu|fri|sat|sun)[a-z]*|h[12](\s+\d{2,4})?|\d{1,2}:\d{2}|\d+)$/i
/** Whether the labels follow one another (time, or a line drawn through them), so "since the one before" means something. */
export const isOrdered = (b: ChartBlock): boolean => b.kind === 'line' || b.kind === 'area' || (b.x.length > 1 && b.x.every((x) => ORDERED.test(x.trim())))

const nth = (n: number): string => (n === 1 ? 'highest' : `${n}${n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : n % 10 === 1 && n % 100 !== 11 ? 'st' : 'th'} highest`)

export interface PointFacts {
  name: string
  /** The figure itself, or each series' figure. */
  value: string
  /** One comparison worked out from the chart's own numbers. */
  more?: string
}

/** What can be said about one label of a chart from its own figures, and nothing else. */
export function pointFacts(b: ChartBlock, i: number): PointFacts {
  const percent = b.format === 'percent'
  const digits = chartDigits(b)
  const show = (v: number | null): string => chartValue(b, v, digits)
  const name = b.x[i]
  const many = b.series.length > 1
  const summed = b.kind === 'pie' || b.kind === 'donut'
  const total = (k: number): number | null => {
    const vals = b.series.map((s) => s.data[k])
    return vals.some((v) => v == null) ? null : vals.reduce<number>((t, v) => t + (v as number), 0)
  }
  if (many && !b.stacked) return { name, value: b.series.map((s) => `${s.name} ${show(s.data[i])}`).join(', ') }
  const at = (k: number): number | null => (many ? total(k) : b.series[0].data[k])
  const v = at(i)
  if (v == null) return { name, value: many ? b.series.map((s) => `${s.name} ${show(s.data[i])}`).join(', ') : 'no figure' }
  const value = show(v)
  if (summed) {
    const all = b.series[0].data.reduce<number>((t, x) => t + Math.max(0, x ?? 0), 0)
    return { name, value, more: all ? `${formatValue((v / all) * 100, 'percent')} of ${show(all)}` : undefined }
  }
  if (isOrdered(b) && i > 0) {
    const was = at(i - 1)
    if (was == null) return { name, value, more: `no figure for ${b.x[i - 1]} to compare with` }
    const d = v - was
    if (Math.abs(d) < 1e-9) return { name, value, more: `the same as ${b.x[i - 1]}` }
    const size = percent ? `${formatValue(Math.abs(d), 'number')} points` : show(Math.abs(d))
    const pct = !percent && was > 0 && v >= 0 ? ` (${d > 0 ? '+' : '-'}${formatValue((Math.abs(d) / was) * 100, 'percent')})` : ''
    return { name, value, more: `${size} ${d > 0 ? 'more' : 'less'} than ${b.x[i - 1]}${pct}` }
  }
  const known = b.x.map((_, k) => at(k)).filter((x): x is number => x != null)
  if (known.length < 2) return { name, value }
  const rank = known.filter((x) => x > v).length + 1
  return { name, value, more: rank === known.length && known.filter((x) => x === v).length === 1 ? `lowest of ${known.length}` : `${nth(rank)} of ${known.length}` }
}

/** The message offered when someone asks about a label: what the chart says there, then an open question to finish. */
export function askAboutPoint(b: ChartBlock, i: number): string {
  const p = pointFacts(b, i)
  const where = b.title ? `In "${b.title}", ` : 'In the chart, '
  const parts = b.series.length > 1 && b.stacked && p.value !== 'no figure' ? ` (${b.series.map((s) => `${s.name} ${chartValue(b, s.data[i])}`).join(', ')})` : ''
  if (/no figure/.test(p.value) && b.series.length === 1) return `${where}there is no figure for ${p.name}. Do you know why?`
  return `${where}${p.name} is ${p.value}${parts}${p.more ? `, ${p.more}` : ''}. What is behind that?`
}

// ───────────── taking the data along ─────────────

/** One cell of a CSV. A text that a spreadsheet would run as a formula is made harmless: it came from an agent. */
export function csvCell(v: Cell | undefined): string {
  if (v == null) return ''
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  const s = /^[=+\-@\t\r]/.test(v) && !/^[-+]?[\d.,]+%?$/.test(v) ? `'${v}` : v
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const line = (cells: (Cell | undefined)[]): string => cells.map(csvCell).join(',')

/** A block's data as CSV, for the kinds that hold data. Missing values stay empty. */
export function blockCsv(b: Block): string | null {
  if (b.type === 'chart') {
    const unit = b.unit ? ` (${b.unit})` : b.format === 'percent' ? ' (%)' : ''
    if (b.kind === 'scatter') return [line(['Series', b.xLabel || 'x', `${b.yLabel || 'y'}${unit}`]), ...b.series.flatMap((s) => (s.points || []).map((p) => line([s.name, p[0], p[1]])))].join('\r\n')
    return [line([b.xLabel || '', ...b.series.map((s) => s.name + unit)]), ...b.x.map((x, i) => line([x, ...b.series.map((s) => s.data[i])]))].join('\r\n')
  }
  if (b.type === 'table') return tableCsv(b, b.rows)
  if (b.type === 'compare') {
    const crit = b.criteria || []
    return [line(['Option', ...crit.map((c) => c.name), 'For', 'Against']), ...b.options.map((o) => line([o.name, ...crit.map((_, j) => o.scores?.[j] ?? null), o.pros.join('; '), o.cons.join('; ')]))].join('\r\n')
  }
  return null
}

export const tableCsv = (b: TableBlock, rows: TableBlock['rows']): string => [line(b.columns.map((c) => (c.unit ? `${c.label} (${c.unit})` : c.label))), ...rows.map((r) => line(b.columns.map((c) => r[c.key])))].join('\r\n')

/** A name for a saved file, from a title an agent wrote: letters, digits and dashes only. */
export const fileName = (title: string | undefined, ext: string): string => `${(title || 'live-answer').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'live-answer'}.${ext}`

/** A chart in one line, from its own figures: where it starts and ends, or its highest and lowest. Empty when a line would not help. */
export function chartReading(b: ChartBlock): string {
  if (b.kind === 'scatter' || b.x.length < 2) return ''
  const digits = chartDigits(b)
  const show = (v: number): string => chartValue(b, v, digits)
  const sums = b.x.map((_, i) => (b.series.some((s) => s.data[i] == null) ? null : b.series.reduce((t, s) => t + (s.data[i] as number), 0)))
  if (b.kind === 'pie' || b.kind === 'donut') {
    const all = sums.reduce<number>((t, v) => t + Math.max(0, v ?? 0), 0)
    const top = sums.reduce<number>((k, v, i) => ((v ?? -1) > (sums[k] ?? -1) ? i : k), 0)
    return all && sums[top] != null ? `Largest: ${b.x[top]}, ${formatValue(((sums[top] as number) / all) * 100, 'percent')} of ${show(all)}` : ''
  }
  const ends = (vals: (number | null)[]): string => {
    const known = vals.map((v, i) => [v, i] as const).filter((p): p is readonly [number, number] => p[0] != null)
    return known.length > 1 ? `${show(known[0][0])} to ${show(known[known.length - 1][0])}` : ''
  }
  if (b.series.length > 1 && !b.stacked) {
    if (!isOrdered(b) || b.series.length > 3) return ''
    const parts = b.series.map((s) => [s.name, ends(s.data)]).filter((p) => p[1])
    return parts.length === b.series.length ? `${b.x[0]} to ${b.x[b.x.length - 1]}: ${parts.map((p) => p.join(' ')).join(', ')}` : ''
  }
  if (isOrdered(b)) {
    const e = ends(sums)
    return e && sums[0] != null && sums[sums.length - 1] != null ? `${b.x[0]} to ${b.x[b.x.length - 1]}: ${e}` : ''
  }
  let hi = -1
  let lo = -1
  sums.forEach((v, i) => {
    if (v == null) return
    if (hi < 0 || v > (sums[hi] as number)) hi = i
    if (lo < 0 || v < (sums[lo] as number)) lo = i
  })
  return hi >= 0 && hi !== lo ? `Highest: ${b.x[hi]}, ${show(sums[hi] as number)}. Lowest: ${b.x[lo]}, ${show(sums[lo] as number)}` : ''
}

/** Tab-separated, which is what a spreadsheet takes from the clipboard. */
export const toTsv = (csv: string): string => {
  let out = ''
  let quoted = false
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') out += csv[++i]
      else quoted = !quoted
    } else if (quoted) out += /[\t\r\n]/.test(c) ? ' ' : c
    else out += c === ',' ? '\t' : c === '\r' ? '' : c
  }
  return out
}

// ───────────── a form: what it starts with, what is wrong, and the words it sends ─────────────

export type FormValues = Record<string, string | boolean>

export function formStart(fields: FormField[]): FormValues {
  const v: FormValues = {}
  for (const f of fields) {
    if (f.type === 'checkbox') v[f.name] = f.default === true || f.default === 'true'
    else if (f.type === 'range') v[f.name] = String(f.default ?? f.min ?? 0)
    else v[f.name] = f.default != null ? String(f.default) : ''
  }
  return v
}

export function formProblem(f: FormField, v: string | boolean): string | null {
  if (f.type === 'checkbox') return f.required && !v ? 'Needs to be ticked' : null
  const s = String(v ?? '').trim()
  if (!s) return f.required ? 'Needed' : null
  if (f.type === 'number' || f.type === 'range') {
    const n = Number(s)
    if (!Number.isFinite(n)) return 'Should be a number'
    if (f.min != null && n < f.min) return `At least ${f.min}`
    if (f.max != null && n > f.max) return `At most ${f.max}`
  }
  if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'Should be a date'
  return null
}

/** One answer as words. */
export function formShown(f: FormField, v: string | boolean): string {
  if (f.type === 'checkbox') return v ? 'yes' : 'no'
  const s = String(v ?? '').trim()
  return f.type === 'select' ? f.options?.find((o) => o.value === s)?.label || s : s
}

/** "Rooms: Shared twins"; a question keeps its question mark. */
const said = (label: string, value: string): string => `${label.replace(/:\s*$/, '')}${/\?\s*$/.test(label) ? '' : ':'} ${value}`
const under = (s: string): string => s.replace(/\n/g, '\n  ')

/** The answers, worded for a person: one or two short ones on a line, more as a list. */
export function answersText(fields: FormField[], values: FormValues): string {
  const parts = fields.map((f) => ({ label: f.label, value: formShown(f, values[f.name]) })).filter((p) => p.value !== '').map((p) => said(p.label, p.value))
  if (!parts.length) return 'Answers: (none)'
  if (parts.length <= 2 && parts.every((p) => p.length <= 60 && !p.includes('\n'))) return parts.join(', ')
  return `Answers:\n${parts.map((p) => `- ${under(p)}`).join('\n')}`
}

/** What changed since the answers were sent, for a person: the new answer and the one it replaces. */
export function changesText(fields: FormField[], was: FormValues, now: FormValues): string {
  const parts = fields
    .filter((f) => formShown(f, was[f.name]) !== formShown(f, now[f.name]))
    .map((f) => {
      const from = formShown(f, was[f.name])
      return `${said(f.label, formShown(f, now[f.name]) || 'no answer')}${from ? ` (was ${from.length > 60 ? `${from.slice(0, 60)}…` : from})` : ''}`
    })
  if (!parts.length) return ''
  return parts.length === 1 && !parts[0].includes('\n') ? `Changed answer. ${parts[0]}` : `Changed answers:\n${parts.map((p) => `- ${under(p)}`).join('\n')}`
}
