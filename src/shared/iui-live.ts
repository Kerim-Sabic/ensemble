// What live answers can do beyond being drawn: be read while they are still being written, be put in
// another order by what matters to the reader, be asked about, and be taken along as data. Pure
// functions only, checked by scripts/checks/iui85.ts. Text from an agent stays text throughout.
import { asTyped, BLOCK_TYPES, decimalsOf, digitsFor, formatValue, looseJson, mixedWords, niceTicks, num, openWords, parseBlock, runCalc, strings, text, twoWays, whyNoAnswer, TYPE_ALIASES, KIND_ALIASES, type Block, type BlockType, type CalcBlock, type Cell, type ChartBlock, type CompareBlock, type FormField, type TableBlock } from './iui'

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
  const r = parseBlock(JSON.stringify(body), true)
  if (!r.ok) return { type, title }
  // What may still turn into another form is not shown before that is settled: nothing on the screen changes its kind.
  const b = r.block
  const open = b.type !== type || (b.type === 'chart' && b.kind !== 'scatter' && b.x.length < 3 && b.series.length < 2) || (b.type === 'table' && b.rows.length < 2) || (b.type === 'compare' && b.options.every((p) => !p.pros.length && !p.cons.length && !p.summary && p.score == null && !p.pick && !p.scores))
  return { type, title, block: open ? undefined : b }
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

export interface Standing extends Ranking {
  /** The options nobody else beats, when at least two were scored on everything that counts. Empty when that cannot be said. */
  best: number[]
}

/**
 * The order a comparison is shown in. Scored options go best first, those with a figure missing after the ones
 * that have them all; without scores the agent's own order stands and nothing is called best.
 */
export function standing(b: CompareBlock, weights: readonly number[]): Standing {
  const own = b.options.map((o) => o.score ?? null)
  const r: Ranking = b.criteria?.length ? rankCompare(b, weights) : { order: b.options.map((_, i) => i), totals: own, missing: own.map(() => 0) }
  const known = r.totals.filter((t) => t != null).length
  if (known < 2 || (!b.criteria?.length && known < b.options.length)) return { ...r, order: b.options.map((_, i) => i), best: [] }
  const group = (i: number): number => (r.totals[i] == null ? 2 : r.missing[i] ? 1 : 0)
  const order = b.options.map((_, i) => i).sort((x, y) => {
    if (group(x) !== group(y)) return group(x) - group(y)
    const d = (r.totals[y] ?? 0) - (r.totals[x] ?? 0)
    // As good as each other: the one the agent picked, then the one it named first.
    return Math.abs(d) >= 1e-9 ? d : Number(!!b.options[y].pick) - Number(!!b.options[x].pick) || x - y
  })
  const top = r.totals[order[0]]
  const best = r.missing[order[0]] ? [] : b.options.map((_, i) => i).filter((i) => !r.missing[i] && r.totals[i] != null && Math.abs(r.totals[i]! - top!) < 1e-9)
  // All the same is no best.
  return { ...r, order, best: best.length === b.options.length ? [] : best }
}

/**
 * A calculator as it stands, for the message box: what was put in, as typed, and what came out, as shown, each
 * with its unit. An answer that cannot be worked out says why instead of giving a number.
 */
export function calcText(b: CalcBlock, values: Record<string, number>): string {
  const results = runCalc(b, values)
  const inputs = b.inputs.map((i) => {
    const v = values[i.name]
    return `- ${i.label}: ${i.options?.find((o) => o.value === v)?.label ?? (Number.isFinite(v) ? asTyped(v, i.unit) : 'not filled in')}`
  })
  const outputs = b.outputs.map((o, k) => {
    const why = whyNoAnswer(b, values, k)
    return `- ${o.label}: ${why ? `no answer (${why})` : formatValue(results[k], o.format, o.unit, o.digits)}`
  })
  return [`My numbers${b.title ? ` for “${b.title}”` : ''}:`, ...inputs, '', 'What they come to:', ...outputs].join('\n')
}

/** The message offered after someone set their own priorities. */
export function prioritiesText(b: CompareBlock, weights: readonly number[]): string {
  const { order, totals } = standing(b, weights)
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

/**
 * How many decimals a chart's figures take, when the usual number would hide something. Amounts of money that are
 * all whole are written whole: €383, not €383.00. Values that lie close together get as many decimals as the
 * steps of a scale over them, so 99.91% and 99.99% are not both 100%.
 */
export function chartDigits(b: ChartBlock): number | undefined {
  const vals = b.series.flatMap((s) => (s.points ? s.points.map((p) => p[1]) : s.data)).filter((v): v is number => v != null)
  if (!vals.length) return undefined
  const money = b.format === 'money'
  if (money && vals.every((v) => Number.isInteger(v))) return 0
  // What the values themselves are written with; a worked-out value has more than anyone wrote.
  const own = Math.max(...vals.map((v) => decimalsOf(v, 4)))
  if (!own) return undefined
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const top = Math.max(Math.abs(lo), Math.abs(hi))
  const usual = b.format === 'percent' ? (top >= 10 ? 0 : 1) : money ? (top >= 1000 ? 0 : 2) : digitsFor(top)
  const ticks = lo === hi ? [] : niceTicks(lo, hi, 5)
  const step = ticks.length ? decimalsOf(ticks[1] - ticks[0]) : 1
  const want = Math.min(own, b.format === 'percent' ? Math.max(1, step) : step)
  return want > usual ? (money ? Math.max(2, want) : want) : undefined
}

/** Money or stock going in and out, stacked: what the parts add up to is a net figure, not a total. */
export const isNet = (b: ChartBlock): boolean => !!b.stacked && b.series.length > 1 && b.series.some((s) => s.data.some((v) => v != null && v < 0)) && b.series.some((s) => s.data.some((v) => v != null && v > 0))
export const sumName = (b: ChartBlock): string => (isNet(b) ? 'Net' : 'Total')

/** The words of a value that is not a certain number, as they were written. */
export const asWritten = (b: ChartBlock, j: number, i: number): string | undefined => b.series[j].as?.[i] || undefined

/** One figure of one series, or the words that stand in its place. */
export const shownAt = (b: ChartBlock, j: number, i: number, digits = chartDigits(b)): string => {
  const w = asWritten(b, j, i)
  return b.series[j].data[i] == null && w ? (b.mixed ? w : `“${w}”`) : chartValue(b, b.series[j].data[i], digits)
}

/** Whether a drawing would say something true: not with fewer than two certain values, nor as shares of a whole that is not known. */
export function canDraw(b: ChartBlock): boolean {
  if (b.mixed) return false
  if (b.kind === 'scatter' || !b.series.some((s) => s.as?.some(Boolean))) return true
  if (b.kind === 'pie' || b.kind === 'donut') return false
  return b.series.reduce((t, s) => t + s.data.filter((v) => v != null).length, 0) >= 2
}

const listed = (l: string[], max = 4): string => (l.length > max ? `${l.slice(0, max).join(', ')} and ${l.length - max} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0])

/** Which values were left out of a drawing, as they were written, and why. */
export function leftWords(b: ChartBlock): string | undefined {
  if (b.mixed) return `The values are ${mixedWords(b.mixed)}, so they are shown as written, not drawn, added up or compared`
  const all = b.series.flatMap((s) => (s.as || []).map((w, i) => ({ w, at: `“${w}” for ${b.x[i]}${b.series.length > 1 ? ` (${s.name})` : ''}` })).filter((q) => q.w))
  const open = all.filter((q) => twoWays(q.w!))
  const words = all.filter((q) => !twoWays(q.w!))
  const said: string[] = []
  if (open.length) said.push(`${listed(open.map((q) => q.at))} can be read two ways (${twoWays(open[0].w!)}), so ${canDraw(b) ? `${open.length > 1 ? 'they are' : 'it is'} left out of the drawing` : 'the values are shown as written, not drawn or compared'}`)
  if (words.length) said.push(`${listed(words.map((q) => q.at))} ${words.length > 1 ? 'are not numbers' : 'is not a number'}`)
  return said.length ? said.join('. ') : undefined
}

/** One figure of a chart, written out in full. */
export const chartValue = (b: ChartBlock, v: number | null | undefined, digits = chartDigits(b)): string => (v == null ? 'no figure' : formatValue(v, b.format || 'number', b.unit, digits))

/** Where a chart is silent: values that are missing between or beside others, counted by label. A value left out for how it is written is not missing (leftWords). */
export function missingAt(b: ChartBlock): string[] {
  if (b.kind === 'scatter') return []
  return b.x.filter((_, i) => b.series.some((s) => s.data[i] == null && !s.as?.[i]))
}

/** In plain words, and whose figures they are; nothing when every value is there. */
export function missingWords(b: ChartBlock): string | undefined {
  const at = missingAt(b)
  if (!at.length) return undefined
  const names = at.slice(0, 3).join(', ')
  const where = at.length <= 3 ? names : `${at.length} of ${b.x.length}: ${names} and others`
  const whose = b.series.filter((s) => s.data.some((v, i) => v == null && !s.as?.[i])).map((s) => s.name)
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
  const net = isNet(b)
  const show = (v: number | null): string => chartValue(b, v, digits)
  const name = b.x[i]
  const each = (): string => b.series.map((s, j) => `${s.name} ${shownAt(b, j, i, digits)}`).join(', ')
  const many = b.series.length > 1
  const summed = b.kind === 'pie' || b.kind === 'donut'
  const total = (k: number): number | null => {
    const vals = b.series.map((s) => s.data[k])
    return vals.some((v) => v == null) ? null : vals.reduce<number>((t, v) => t + (v as number), 0)
  }
  if (many && !b.stacked) return { name, value: each() }
  const at = (k: number): number | null => (many ? total(k) : b.series[0].data[k])
  const v = at(i)
  const wrote = many ? undefined : asWritten(b, 0, i)
  if (v == null) return { name, value: many ? each() : shownAt(b, 0, i), more: wrote ? (twoWays(wrote) ? `can be ${twoWays(wrote)}, so it is not compared` : 'not a number') : undefined }
  const value = net ? `net ${show(v)}` : show(v)
  const left = b.series.some((s) => s.as?.some(Boolean))
  if (summed) {
    if (left) return { name, value }
    const all = b.series[0].data.reduce<number>((t, x) => t + Math.max(0, x ?? 0), 0)
    return { name, value, more: all ? `${formatValue((v / all) * 100, 'percent')} of ${show(all)}` : undefined }
  }
  if (isOrdered(b) && i > 0) {
    const was = at(i - 1)
    if (was == null) return { name, value, more: b.series.some((s) => s.as?.[i - 1]) ? `not compared with ${b.x[i - 1]}, which is not a certain number` : `no figure for ${b.x[i - 1]} to compare with` }
    const d = v - was
    if (Math.abs(d) < 1e-9) return { name, value, more: `the same as ${b.x[i - 1]}` }
    const size = percent ? `${formatValue(Math.abs(d), 'number')} points` : show(Math.abs(d))
    const pct = !percent && was > 0 && v >= 0 ? ` (${d > 0 ? '+' : '-'}${formatValue((Math.abs(d) / was) * 100, 'percent')})` : ''
    return { name, value, more: `${size} ${d > 0 ? 'more' : 'less'} than ${b.x[i - 1]}${pct}` }
  }
  const known = b.x.map((_, k) => at(k)).filter((x): x is number => x != null)
  // With a value left out nobody knows the order.
  if (known.length < 2 || left) return { name, value }
  const rank = known.filter((x) => x > v).length + 1
  return { name, value, more: rank === known.length && known.filter((x) => x === v).length === 1 ? `lowest of ${known.length}` : `${nth(rank)} of ${known.length}` }
}

/** The message offered when someone asks about a label: what the chart says there, then an open question to finish. */
export function askAboutPoint(b: ChartBlock, i: number): string {
  const p = pointFacts(b, i)
  const where = b.title ? `In "${b.title}", ` : 'In the chart, '
  const wrote = b.series.length === 1 ? asWritten(b, 0, i) : undefined
  if (wrote && twoWays(wrote)) return `${where}${p.name} is written as “${wrote}”, which can be ${twoWays(wrote)}. Which is it?`
  if (b.mixed) return `${where}the values are ${mixedWords(b.mixed)}. Can you give them all in one, and say which rate you used?`
  if (wrote) return `${where}${p.name} is written as “${wrote}”. Do you have a figure for it?`
  const summedUp = b.series.length > 1 && b.stacked && b.series.every((s) => s.data[i] != null)
  const parts = summedUp ? ` (${b.series.map((s) => `${s.name} ${chartValue(b, s.data[i])}`).join(', ')})` : ''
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
    return [line([b.xLabel || '', ...b.series.map((s) => s.name + unit)]), ...b.x.map((x, i) => line([x, ...b.series.map((s) => s.data[i] ?? s.as?.[i])]))].join('\r\n')
  }
  if (b.type === 'table') return tableCsv(b, b.rows)
  if (b.type === 'compare') {
    const crit = b.criteria || []
    return [line(['Option', ...crit.map((c) => c.name), 'For', 'Against']), ...b.options.map((o) => line([o.name, ...crit.map((_, j) => o.scores?.[j] ?? o.as?.[j] ?? null), o.pros.join('; '), o.cons.join('; ')]))].join('\r\n')
  }
  return null
}

export const tableCsv = (b: TableBlock, rows: TableBlock['rows']): string => [line(b.columns.map((c) => (c.unit && !b.rows.some((r) => typeof r[c.key] === 'string' && num(r[c.key]) != null) ? `${c.label} (${c.unit})` : c.label))), ...rows.map((r) => line(b.columns.map((c) => r[c.key])))].join('\r\n')

/** A name for a saved file, from a title an agent wrote: letters, digits and dashes only. */
export const fileName = (title: string | undefined, ext: string): string => `${(title || 'live-answer').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'live-answer'}.${ext}`

/** A chart in one line, from its own figures: where it starts and ends, or its highest and lowest. Empty when a line would not help. */
export function chartReading(b: ChartBlock): string {
  if (b.kind === 'scatter' || b.x.length < 2) return ''
  const digits = chartDigits(b)
  const show = (v: number): string => `${isNet(b) ? 'net ' : ''}${chartValue(b, v, digits)}`
  const left = b.series.some((s) => s.as?.some(Boolean))
  const sums = b.x.map((_, i) => (b.series.some((s) => s.data[i] == null) ? null : b.series.reduce((t, s) => t + (s.data[i] as number), 0)))
  if (b.kind === 'pie' || b.kind === 'donut') {
    if (left) return ''
    const all = sums.reduce<number>((t, v) => t + Math.max(0, v ?? 0), 0)
    const top = sums.reduce<number>((k, v, i) => ((v ?? -1) > (sums[k] ?? -1) ? i : k), 0)
    return all && sums[top] != null ? `Largest: ${b.x[top]}, ${formatValue(((sums[top] as number) / all) * 100, 'percent')} of ${show(all)}` : ''
  }
  const ends = (vals: (number | null)[]): string => {
    const known = vals.map((v, i) => [v, i] as const).filter((p): p is readonly [number, number] => p[0] != null)
    // Only from the first place to the last: anything else would name the wrong ends.
    return known.length > 1 && vals[0] != null && vals[vals.length - 1] != null ? `${show(known[0][0])} to ${show(known[known.length - 1][0])}` : ''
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
  // The highest of the ones that could be read may not be the highest.
  if (left) return ''
  let hi = -1
  let lo = -1
  sums.forEach((v, i) => {
    if (v == null) return
    if (hi < 0 || v > (sums[hi] as number)) hi = i
    if (lo < 0 || v < (sums[lo] as number)) lo = i
  })
  return hi >= 0 && hi !== lo ? `Highest: ${b.x[hi]}, ${show(sums[hi] as number)}. Lowest: ${b.x[lo]}, ${show(sums[lo] as number)}` : ''
}

// ───────────── a message somebody else wrote, with nothing hidden in it ─────────────

/** A piece of a message: words as they are, or a mark for something the eye would miss. The mark "line" is a line break. */
export interface Sight {
  text?: string
  mark?: string
}

const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200D\u2060-\u2065\u206A-\u206F\u2028\u2029\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\u{E0000}-\u{E0FFF}]/u
const TURNS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/
const EMOJI = /\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}#*0-9]/u
/** Alphabets whose words are written with joiners: there a joiner is spelling, not a hiding place. */
const JOINS = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u0900-\u0DFF\u1000-\u109F\u1780-\u17FF]/
const many = (n: number, one: string): string => (n === 1 ? `1 ${one}` : `${n} ${one}s`)

/**
 * A message as it would be sent, cut into words and marks: every line break, every character that does not show
 * (zero-width, tags, controls), marks that turn the reading direction round, long runs of spaces or empty lines
 * that push the rest out of sight, and letters of another alphabet that pass for Latin ones inside a word.
 */
export function inPlainSight(src: string): Sight[] {
  const out: Sight[] = []
  const say = (t: string): void => {
    const last = out[out.length - 1]
    if (last?.text != null) last.text += t
    else out.push({ text: t })
  }
  const s = [...src.replace(/\r\n?/g, '\n')]
  const latin = /[A-Za-z]/
  const lookalike = /[\u0370-\u03FF\u0400-\u052F]/
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch === '\n') {
      let n = 0
      let j = i
      while (j < s.length && /[\n \t]/.test(s[j])) if (s[j++] === '\n') n++
      // Lines with nothing but spaces count as empty ones.
      const end = s.slice(i, j).lastIndexOf('\n') + i + 1
      if (n > 2) out.push({ mark: 'line' }, { mark: many(n - 1, 'empty line') }, { mark: 'line' })
      else for (let k = 0; k < n; k++) out.push({ mark: 'line' })
      i = end
    } else if (/\s/.test(ch) && !HIDDEN.test(ch)) {
      let j = i
      while (j < s.length && /\s/.test(s[j]) && s[j] !== '\n' && !HIDDEN.test(s[j])) j++
      if (j - i > 8) out.push({ mark: many(j - i, 'space') })
      else say(s.slice(i, j).join(''))
      i = j
    } else if (TURNS.test(ch)) {
      let j = i
      while (j < s.length && TURNS.test(s[j])) j++
      out.push({ mark: j - i > 1 ? `${j - i} marks that turn the reading direction` : 'turns the reading direction' })
      i = j
    } else if (HIDDEN.test(ch)) {
      // What holds an emoji together, or gives it its colours, belongs to it.
      if (/[\u200D\uFE0E\uFE0F]/.test(ch) && i > 0 && (EMOJI.test(s[i - 1]) || /[\uFE0F]/.test(s[i - 1])) && (ch !== '\u200D' || (i + 1 < s.length && EMOJI.test(s[i + 1])))) {
        say(ch)
        i++
        continue
      }
      if (/[\u200C\u200D]/.test(ch) && i > 0 && JOINS.test(s[i - 1]) && i + 1 < s.length && JOINS.test(s[i + 1])) {
        say(ch)
        i++
        continue
      }
      let j = i
      while (j < s.length && HIDDEN.test(s[j]) && s[j] !== '\n') j++
      // Tag characters spell out letters nobody sees.
      const spelt = s.slice(i, j).map((q) => q.codePointAt(0)!).filter((p) => p >= 0xe0020 && p <= 0xe007e).map((p) => String.fromCharCode(p - 0xe0000)).join('')
      out.push({ mark: `${many(j - i, 'hidden character')}${spelt ? `: “${spelt}”` : ''}` })
      i = j
    } else if (/\p{M}/u.test(ch)) {
      let j = i
      while (j < s.length && /\p{M}/u.test(s[j])) j++
      if (j - i > 3) out.push({ mark: many(j - i, 'stacked accent') })
      else say(s.slice(i, j).join(''))
      i = j
    } else if (/\p{L}/u.test(ch)) {
      let j = i
      while (j < s.length && /[\p{L}\p{M}\p{N}]/u.test(s[j]) && !HIDDEN.test(s[j])) j++
      const word = s.slice(i, j)
      const mixed = word.some((q) => latin.test(q)) && word.some((q) => lookalike.test(q))
      let k = i
      while (k < j) {
        if (mixed && lookalike.test(s[k])) out.push({ mark: `${/[\u0400-\u052F]/.test(s[k]) ? 'Cyrillic' : 'Greek'} ${s[k++]}` })
        else if (/\p{M}/u.test(s[k])) break
        else say(s[k++])
      }
      i = Math.max(k, i + 1)
    } else {
      say(ch)
      i++
    }
  }
  return out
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

// ───────────── what goes along with the next message ─────────────

const titled = (t: string | undefined, what: string): string => (t ? `“${t}”` : what)

/** The inputs that were moved, what they were before, and what it comes to now. Null when nothing was. */
export function calcAlong(b: CalcBlock, values: Record<string, number>): string | null {
  const said = (i: CalcBlock['inputs'][number], v: number): string => i.options?.find((o) => o.value === v)?.label ?? (Number.isFinite(v) ? asTyped(v, i.unit) : 'empty')
  const moved = b.inputs.filter((i) => values[i.name] !== i.default)
  if (!moved.length) return null
  const results = runCalc(b, values)
  const main = Math.max(0, b.outputs.findIndex((o) => o.main))
  const o = b.outputs[main]
  const now = Number.isFinite(results[main]) ? `. ${o.label} is then ${formatValue(results[main], o.format, o.unit, o.digits)}` : ''
  return `${titled(b.title, 'The calculator')}: ${moved.map((i) => `${i.label} ${said(i, values[i.name])} (was ${said(i, i.default)})`).join(', ')}${now}`
}

/** What matters to the person in a comparison, and what that puts first. Null when the weights are the agent's own. */
export function weightsAlong(b: CompareBlock, weights: readonly number[]): string | null {
  const crit = b.criteria || []
  if (!crit.some((c, j) => weights[j] !== c.weight)) return null
  const WORDS = ['not at all', 'a little', 'matters', 'matters most']
  const { totals, best } = standing(b, weights)
  const lead = best.filter((i) => totals[i] != null).map((i) => b.options[i].name)
  return `${titled(b.title, 'The comparison')}: ${crit.map((c, j) => `${c.name} ${WORDS[weights[j]] ?? weights[j]}`).join(', ')}${lead.length ? `. Highest then: ${lead.join(' and ')}` : ''}`
}

/** What was ticked and unticked in a list. Null when it is as it was written. */
export function ticksAlong(title: string | undefined, items: readonly { label: string; done: boolean }[], ticks: readonly boolean[]): string | null {
  const named = (on: boolean): string[] => items.filter((i, k) => ticks[k] !== i.done && ticks[k] === on).map((i) => (i.label.length > 60 ? `${i.label.slice(0, 58)}…` : i.label))
  const [yes, no] = [named(true), named(false)]
  if (!yes.length && !no.length) return null
  const some = (l: string[]): string => (l.length > 4 ? `${l.slice(0, 4).join(', ')} and ${l.length - 4} more` : l.join(', '))
  return `${titled(title, 'The checklist')}: ${[yes.length ? `done ${some(yes)}` : '', no.length ? `not done ${some(no)}` : ''].filter(Boolean).join('; ')} (${ticks.filter(Boolean).length} of ${items.length} done)`
}

/** Several blocks written into one fence, each as its own. Null for a single one. */
export function severalBlocks(src: string): string[] | null {
  if (!/^\s*\[/.test(src)) return null
  try {
    const v = looseJson(src)
    if (!Array.isArray(v) || v.length < 2 || v.length > 8 || !v.every((x) => x && typeof x === 'object' && !Array.isArray(x) && 'type' in x)) return null
    return v.map((x) => JSON.stringify(x))
  } catch {
    return null
  }
}

/** Blocks that say something true without their last part. A form or a formula does not. */
const CUT_OK = new Set<BlockType>(['chart', 'table', 'stats', 'compare', 'steps', 'checklist'])
export const cutOff = (reason: string): boolean => /ends too early|never (closed|ends)|Expected ","/.test(reason)
/** What arrived of a block that was cut off, when that much can stand by itself. */
export function readCut(src: string, reason: string): Block | null {
  if (!cutOff(reason)) return null
  const a = readArriving(src)
  return a.block && a.type && CUT_OK.has(a.type) ? a.block : null
}

/** A fence that holds nothing but next steps: they are drawn at the end of the answer, and nothing where it stood. */
export function nextOnly(src: string): boolean {
  try {
    const v = looseJson(src)
    return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => k === 'next' || k === 'type') && 'next' in v
  } catch {
    return false
  }
}

/** What the person may well want to say next, from every live answer in a reply. */
export function nextOf(text: string, most = 4): string[] {
  if (!/\bnext\b/.test(text)) return []
  const out: string[] = []
  for (const m of text.matchAll(/(?:^|\n) {0,3}(`{3,}|~{3,})[ \t]*ui[^\n]*\n([\s\S]*?)\n {0,3}\1/g))
    for (const src of severalBlocks(m[2]) || [m[2]])
      try {
        out.push(...strings((looseJson(src) as { next?: unknown }).next).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 160)).filter(Boolean).slice(0, 3))
      } catch {
        /* a block that cannot be read has nothing to say here */
      }
  return [...new Set(out)].slice(0, most)
}
