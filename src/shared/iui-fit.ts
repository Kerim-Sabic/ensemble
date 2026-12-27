// The right form by itself. An agent's block that is nearly right is put right here: a type left out or called by
// another name, the shapes other charting tools use, names in a formula written another way. And once a block is
// read, the form that says it best is chosen: one figure is a sentence, not a chart; shares that are no shares are
// bars. Only the form changes, never a figure. Pure, checked by scripts/checks/answers100.ts.
import type { Block, BlockType, ChartBlock, StatItem } from './iui'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Other words for a block, without spaces, signs or a "chart" or "block" at the end. */
const SAID: Record<string, BlockType> = {
  proscons: 'compare', prosandcons: 'compare', versus: 'compare', vs: 'compare', decision: 'compare', matrix: 'compare',
  statistics: 'stats', stat: 'stats', metric: 'stats', figures: 'stats', numbers: 'stats', keyfigures: 'stats', summary: 'stats',
  step: 'steps', roadmap: 'steps', stepper: 'steps', milestones: 'steps', gantt: 'steps', phases: 'steps', process: 'steps',
  network: 'diagram', mindmap: 'diagram', org: 'diagram', architecture: 'diagram', mermaid: 'diagram', sequence: 'diagram', flowdiagram: 'diagram',
  check: 'checklist', tasks: 'checklist', tasklist: 'checklist', list: 'checklist', shoppinglist: 'checklist', packinglist: 'checklist',
  select: 'choices', poll: 'choices', picker: 'choices', radio: 'choices', multiplechoice: 'choices', quickreplies: 'choices',
  survey: 'form', questionnaire: 'form', questions: 'form', inputs: 'form', slider: 'calc', simulator: 'calc', estimator: 'calc',
  datatable: 'table', spreadsheet: 'table', tab: 'tabs', accordion: 'tabs', sections: 'tabs',
}
const KIND: [RegExp, Obj][] = [
  [/stacked/, { kind: 'bar', stacked: true }], [/horizontal|hbar/, { kind: 'bar', horizontal: true }], [/line|spline|trend|timeseries/, { kind: 'line' }], [/area/, { kind: 'area' }],
  [/do(ugh)?nut|ring/, { kind: 'donut' }], [/pie/, { kind: 'pie' }], [/scatter|bubble|dots?|points?/, { kind: 'scatter' }], [/bar|column|histogram/, { kind: 'bar' }],
]
const bare = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, '')
/** A chart kind said in other words: "Bar chart", "grouped-bar", "timeSeries". */
export const kindSaid = (s: string): Obj | undefined => (s ? KIND.find(([re]) => re.test(bare(s)))?.[1] : undefined)

const has = (o: Obj, ...keys: string[]): boolean => keys.some((k) => o[k] != null)
const some = (list: unknown[], ...keys: string[]): boolean => list.some((x) => isObj(x) && has(x, ...keys))

/** What a block is, from what it holds, when it does not say so. */
export function typeOf(o: Obj): BlockType | undefined {
  const items = arr(o.items)
  if (has(o, 'outputs', 'formula', 'formulas')) return 'calc'
  if (has(o, 'fields', 'questions')) return 'form'
  if (has(o, 'nodes', 'edges', 'links')) return 'diagram'
  if (Array.isArray(o.tabs)) return 'tabs'
  if (has(o, 'series', 'datasets', 'labels', 'chartType', 'mark') || (Array.isArray(o.x) && has(o, 'y', 'data', 'values'))) return 'chart'
  if (has(o, 'columns', 'rows', 'headers')) return 'table'
  if (has(o, 'steps')) return 'steps'
  if (has(o, 'stats', 'metrics')) return 'stats'
  if (has(o, 'pros', 'cons', 'criteria')) return 'compare'
  if (has(o, 'options', 'choices')) {
    const list = isObj(o.options) ? Object.values(o.options) : arr(o.options ?? o.choices)
    return some(list, 'pros', 'cons', 'scores', 'pick', 'recommended') ? 'compare' : 'choices'
  }
  if (isObj(o.from) && has(o.from, 'x')) return has(o, 'kind') ? 'chart' : 'table'
  if (items.length) {
    if (some(items, 'pros', 'cons', 'scores')) return 'compare'
    if (some(items, 'value', 'delta')) return 'stats'
    if (some(items, 'done', 'checked')) return 'checklist'
    if (some(items, 'status', 'detail', 'description')) return 'steps'
    return 'checklist'
  }
  return undefined
}

/** `{ "Plan A": {…}, "Plan B": {…} }` as a list whose entries carry their name. */
const named = (v: unknown, name: string, value?: string): unknown => (isObj(v) ? Object.entries(v).map(([k, x]) => (isObj(x) ? { [name]: k, ...x } : { [name]: k, [value || 'value']: x })) : v)

const NAMES = ['label', 'name', 'x', 'category', 'date', 'month', 'year', 'day', 'week', 'quarter', 'key', 'title']
const isNumber = (v: unknown): boolean => typeof v === 'number' || (typeof v === 'string' && /^[-+−]?[$€£]?\s?\d[\d.,\s]*\s?(%|[a-z€$£]{1,4})?$/i.test(v.trim()))

/** The shapes other charting tools use, as labels and series. */
function chartShape(o: Obj): Obj {
  let c = { ...o }
  if (isObj(c.data) && has(c.data, 'labels', 'datasets', 'series', 'x')) c = { ...c, ...c.data, data: undefined }
  else if (isObj(c.data) && Array.isArray(c.data.values)) c.data = c.data.values
  // { mark, encoding: { x: { field }, y: { field } }, data }
  const enc = isObj(c.encoding) ? c.encoding : undefined
  const field = (v: unknown): string => (isObj(v) ? str(v.field) : str(v))
  const xKey = field(enc?.x) || str(c.xKey) || str(c.xField) || (typeof c.x === 'string' ? c.x : '')
  const yGiven = enc?.y ?? c.yKey ?? c.yField ?? c.yKeys ?? (typeof c.y === 'string' ? c.y : undefined)
  const yKeys = Array.isArray(yGiven) ? yGiven.map(field).filter(Boolean) : field(yGiven) ? [field(yGiven)] : []
  if (c.mark && !c.kind) c.kind = isObj(c.mark) ? c.mark.type : c.mark
  if (isObj(c.series) && !has(c.series, 'data', 'values')) c.series = named(c.series, 'name', 'data')
  else if (isObj(c.series)) c.series = [c.series]
  // { labels, values } and { x, y }: one series.
  if (!has(c, 'series', 'datasets')) {
    if (Array.isArray(c.y) && c.y.every((v) => !isObj(v))) c.series = [{ name: str(c.yLabel) || str(c.title) || 'Value', data: c.y }]
    else if (Array.isArray(c.values)) c.data = c.values
    if (isObj(c.data) && !c.series) {
      // { "Jan": 3, "Feb": 5 }
      const e = Object.entries(c.data)
      if (e.length && e.every(([, v]) => !isObj(v) && !Array.isArray(v))) [c.x, c.data] = [e.map(([k]) => k), e.map(([, v]) => v)]
      else if (e.length && e.every(([, v]) => Array.isArray(v))) [c.series, c.data] = [e.map(([name, data]) => ({ name, data })), undefined]
    }
    // [{ month: "Jan", revenue: 3 }, …]
    const rows = Array.isArray(c.data) ? c.data : []
    if (rows.length && rows.every(isObj) && !some(rows, 'data') && !(rows as Obj[]).some((r) => Array.isArray(r.values) || Array.isArray(r.points))) {
      const list = rows as Obj[]
      const keys = [...new Set(list.flatMap((r) => Object.keys(r)))]
      const scatter = /scatter|point|bubble/.test(bare(str(c.kind)))
      const x = keys.find((k) => k === xKey) || keys.find((k) => NAMES.includes(k.toLowerCase())) || keys.find((k) => !list.every((r) => r[k] == null || isNumber(r[k])))
      const ys = (yKeys.length ? yKeys : keys.filter((k) => k !== x && list.some((r) => r[k] != null) && list.every((r) => r[k] == null || isNumber(r[k])))).filter((k) => keys.includes(k))
      if (x && ys.length && !scatter) {
        c.x = list.map((r) => r[x])
        c.series = ys.map((k) => ({ name: /^(value|y|count|amount)$/i.test(k) ? str(c.yLabel) || str(c.title) || 'Value' : k, data: list.map((r) => r[k]) }))
        delete c.data
      } else if (scatter) [c.series, c.data] = [[{ name: str(c.title) || 'Points', data: x && ys.length && x !== 'x' ? list.map((r) => [r[x], r[ys[0]]]) : list }], undefined]
    }
  }
  if (typeof c.x === 'string' && !Array.isArray(c.x)) delete c.x
  // The labels may sit in each point: { name, data: [{ x: "Jan", y: 3 }] }.
  if (!has(c, 'x', 'labels', 'categories') && !/scatter|point|bubble/.test(bare(str(c.kind)))) {
    const first = arr(c.series).find(isObj)
    const pts = arr(first?.data ?? first?.values)
    if (pts.length && pts.every((p) => isObj(p) && has(p, 'x', 'label', 'name'))) c.x = pts.map((p) => (p as Obj).x ?? (p as Obj).label ?? (p as Obj).name)
  }
  return c
}

/**
 * A block as the readers want it: its type found, its wrapping taken off, its parts under the names they know.
 * `types`, `aliases` and `kinds` are what the readers already understand.
 */
export function tidy(raw: Obj, types: readonly string[], aliases: Record<string, BlockType>, kinds: Record<string, unknown>): { type?: BlockType; o: Obj } {
  let o = raw
  const known = (v: unknown): BlockType | undefined => {
    const t = str(v).trim().toLowerCase()
    const b = bare(t)
    const short = b.replace(/(chart|block|card|view|widget|component|graph)$/, '')
    return types.includes(t) ? (t as BlockType) : aliases[t] || aliases[b] || SAID[b] || (types.includes(short) ? (short as BlockType) : aliases[short] || SAID[short])
  }
  // { "chart": { … } }, { "type": "ui", "block": { … } }, { "component": "chart", "props": { … } }
  for (let i = 0; i < 3; i++) {
    const inner = ['ui', 'block', 'props', 'config', 'spec'].find((k) => isObj(o[k]))
    const only = Object.keys(o).length <= 2 && !known(o.type) ? Object.keys(o).find((k) => isObj(o[k]) && known(k)) : undefined
    if (only) o = { type: known(only), ...(o[only] as Obj), ...(o.title != null ? { title: o.title } : {}) }
    else if (inner) {
      const { [inner]: held, ...rest } = o
      o = { ...rest, ...(held as Obj), ...(known(rest.type) || known((held as Obj).type) ? { type: known(rest.type) ? rest.type : (held as Obj).type } : {}) }
    } else break
  }
  const said = o.type ?? o.block ?? o.component ?? o.widget ?? (has(o, 'type') ? undefined : o.kind)
  const t = str(said).trim().toLowerCase()
  let type = known(said)
  if (!types.includes(t) && !aliases[t]) {
    // "bar", "Line chart", "groupedBar": a chart of that kind, unless it holds something else entirely.
    const k = kinds[t] ? { kind: t } : kindSaid(t)
    const holds = typeOf(o)
    if (k && (!type || /chart|graph/.test(t)) && (!holds || holds === 'chart' || kinds[t])) {
      type = 'chart'
      o = { ...o, ...k, ...(has(o, 'kind') && o.kind !== said ? { kind: o.kind } : {}) }
    }
    type ||= holds
  }
  if (!type) return { o }
  o = { ...o }
  if (type === 'chart') o = chartShape(o)
  else if (type === 'compare') {
    o.options = named(o.options ?? o.items, 'name', 'summary')
    if (!arr(o.options).length && has(o, 'pros', 'cons')) o.options = [{ name: str(o.name) || str(o.title) || 'This', pros: o.pros, cons: o.cons, summary: o.summary }]
  } else if (type === 'stats') {
    const from = o.items ?? o.stats ?? o.metrics ?? o.figures ?? o.data
    o.items = named(from, 'label')
    if (!arr(o.items).length && has(o, 'value')) o.items = [{ label: o.label ?? o.title, value: o.value, unit: o.unit, format: o.format, delta: o.delta }]
  } else if (type === 'calc') {
    o.inputs = named(o.inputs ?? o.fields ?? o.variables, 'name', 'default')
    o.outputs = named(o.outputs ?? o.results ?? o.formulas ?? (o.formula ? [{ label: o.label ?? o.title ?? 'Result', formula: o.formula, format: o.format, unit: o.unit }] : undefined), 'label', 'formula')
  } else if (type === 'form') {
    const f = named(o.fields ?? o.questions ?? o.inputs ?? o.items, 'name', 'label')
    // A question may come as plain words.
    o.fields = arr(f).map((q, i) => (typeof q === 'string' ? { name: `q${i + 1}`, label: q } : isObj(q) && !has(q, 'label', 'name', 'title') && has(q, 'question', 'prompt') ? { ...q, label: q.question ?? q.prompt } : q))
  } else if (type === 'choices') o.options = named(o.options ?? o.choices ?? o.items ?? o.buttons, 'label', 'detail')
  else if (type === 'steps') o.items = arr(o.items ?? o.steps ?? o.phases ?? o.milestones ?? o.events).map((s) => (isObj(s) && !has(s, 'title', 'label', 'name') ? { ...s, title: s.step ?? s.text ?? s.event ?? s.date, ...(has(s, 'step', 'event') ? {} : { detail: s.detail }) } : s))
  else if (type === 'checklist') o.items = arr(o.items ?? o.tasks ?? o.todos ?? o.list).map((s) => (isObj(s) && !has(s, 'label', 'title', 'text') ? { ...s, label: s.name ?? s.task ?? s.item } : s))
  else if (type === 'table' && !has(o, 'rows', 'data') && Array.isArray(o.items)) o.rows = o.items
  return { type, o }
}

// ───────────── a formula written another way ─────────────

/** A formula in the readers' own words: `= Math.pow(1 + {Rate}/100, years)` becomes `pow(1 + rate/100, years)`. */
export function tidyFormula(f: string, inputs: readonly { name: string; label: string }[]): string {
  let s = f.trim().replace(/^=\s*/, '').replace(/^[A-Za-z_]\w*\s*=(?!=)\s*/, '').replace(/;\s*$/, '')
  s = s.replace(/\bMath\./g, '').replace(/\*\*/g, '^').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\$?\{\s*([^{}]+?)\s*\}/g, '$1').replace(/\b(?:inputs?|values?|this)\.(?=[A-Za-z_])/g, '')
  // Labels, the longest first, so "Rate" does not eat into "Rate after tax".
  for (const i of [...inputs].sort((a, b) => b.label.length - a.label.length)) {
    if (i.label === i.name || i.label.length < 2 || !/[^\w]/.test(i.label)) continue
    const at = i.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    s = s.replace(new RegExp(`(?<![\\w])${at}(?![\\w])`, 'gi'), i.name)
  }
  const flat = (x: string): string => x.toLowerCase().replace(/_/g, '')
  return s.replace(/[A-Za-z_]\w*/g, (w) => (inputs.some((i) => i.name === w) ? w : inputs.find((i) => flat(i.name) === flat(w) || flat(i.label) === flat(w))?.name || w))
}

// ───────────── the form that says it best ─────────────

let calendar: Set<string> | null = null
/** Months and days as people in many countries write them: they follow one another. */
function inCalendar(s: string): boolean {
  if (!calendar) {
    calendar = new Set()
    for (const loc of ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'hr', 'bs', 'sl', 'cs', 'sv', 'tr'])
      for (const style of ['long', 'short', 'narrow'] as const) {
        if (style === 'narrow') continue
        const m = new Intl.DateTimeFormat(loc, { month: style, timeZone: 'UTC' })
        const d = new Intl.DateTimeFormat(loc, { weekday: style, timeZone: 'UTC' })
        for (let i = 0; i < 12; i++) calendar.add(m.format(Date.UTC(2024, i, 5)).toLowerCase().replace(/\./g, ''))
        for (let i = 0; i < 7; i++) calendar.add(d.format(Date.UTC(2024, 0, 1 + i)).toLowerCase().replace(/\./g, ''))
      }
  }
  return calendar.has(s.toLowerCase().replace(/\./g, '').replace(/[\s'’]*\d{2,4}$/, '').trim())
}
const FOLLOWS = /\d|^(start|begin|before|after|now|today|yesterday|tomorrow|morning|noon|midday|afternoon|evening|night|spring|summer|autumn|fall|winter|low|medium|mid|high|small|large|none|never|end|first|second|third|last|then|later|[ivx]+|[a-z])$/i
/** Whether labels can stand on a line: they follow one another. Names of things do not. */
export const follows = (x: readonly string[]): boolean => x.length > 0 && x.some((l) => FOLLOWS.test(l.trim()) || inCalendar(l.trim()))

const amount = (b: ChartBlock, v: number, show: (v: number, b: ChartBlock) => string): string => show(v, b)

/** The best form for what a block holds. `show` writes a figure as the chart would. */
export function bestForm(b: Block, notes: string[], show: (v: number, b: ChartBlock) => string): Block {
  if (b.type === 'chart' && b.kind !== 'scatter' && !b.mixed && !b.series.some((s) => s.as?.some(Boolean))) {
    const one = b.series[0]
    const known = one.data.map((v, i) => ({ v, x: b.x[i] })).filter((p): p is { v: number; x: string } => p.v != null)
    // One or two figures are said, not drawn.
    if (b.series.length === 1 && known.length === b.x.length && known.length <= 2) {
      const label = (x: string): string => (known.length === 1 && (b.title || one.name) && /^\d$/.test(x) ? b.title || one.name : x)
      const items: StatItem[] = known.map((p) => ({ label: label(p.x), value: amount(b, p.v, show) }))
      if (known.length === 2 && follows(b.x) && known[0].v !== known[1].v) {
        const d = known[1].v - known[0].v
        const pct = known[0].v > 0 && known[1].v >= 0 && b.format !== 'percent' ? ` (${Math.round((Math.abs(d) / known[0].v) * 100)}%)` : ''
        items[1].hint = `${b.format === 'percent' ? `${+Math.abs(d).toFixed(1)} points` : amount(b, Math.abs(d), show)} ${d > 0 ? 'more' : 'less'}${pct}`
      }
      return { type: 'stats', title: b.title, items }
    }
    if (b.kind === 'pie' || b.kind === 'donut') {
      const vals = one.data.filter((v): v is number => v != null)
      const sum = vals.reduce((t, v) => t + v, 0)
      const why = vals.some((v) => v < 0) ? 'a circle cannot show figures below zero' : b.format === 'percent' && sum > 101 ? 'the shares come to more than 100%' : ''
      if (why) notes.push(`Drawn as bars: ${why}`)
      if (why || vals.length > 7) return { ...b, kind: 'bar', horizontal: true }
    }
    if ((b.kind === 'line' || b.kind === 'area') && !b.xNum && b.x.length <= 24 && !follows(b.x)) return { ...b, kind: 'bar', stacked: b.kind === 'area' && b.stacked }
    if (b.kind === 'bar' && !b.stacked && !b.horizontal && b.x.length > 31 && follows(b.x)) return { ...b, kind: 'line' }
  }
  // One row of a few short cells is a handful of figures.
  if (b.type === 'table' && b.rows.length === 1 && b.columns.length <= 6 && b.columns.every((c) => !c.mixed && !c.unsure)) {
    const row = b.rows[0]
    if (b.columns.every((c) => row[c.key] != null && String(row[c.key]).length <= 18) && b.columns.some((c) => typeof row[c.key] === 'number'))
      return { type: 'stats', title: b.title, items: b.columns.map((c) => ({ label: c.label, value: typeof row[c.key] === 'number' && c.format !== 'text' ? show(row[c.key] as number, { type: 'chart', kind: 'bar', x: [], series: [], format: c.format, unit: c.unit }) : String(row[c.key]) })) }
  }
  // Options with nothing said about them are there to be picked from.
  if (b.type === 'compare' && b.options.length > 1 && !b.criteria && b.options.every((o) => !o.pros.length && !o.cons.length && !o.summary && o.score == null && !o.pick)) return { type: 'choices', prompt: b.title, options: b.options.map((o) => ({ label: o.name, value: o.name })), multiple: false }
  return b
}

// ───────────── a drawing in another language ─────────────

const clean = (s: string): string => s.replace(/<br\s*\/?>/gi, ' ').replace(/^["'`]+|["'`]+$/g, '').replace(/#quot;/g, '"').replace(/\*\*|__/g, '').trim()

/** A Mermaid drawing as a block, when it is one of the kinds that can be told with ours. */
function mermaid(src: string): Obj | null {
  const lines = src.replace(/^---[\s\S]*?---\s*/, '').split(/\n|;/).map((l) => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  const head = (lines.shift() || '').toLowerCase()
  if (/^pie\b/.test(head)) {
    const title = /title\s+(.+)$/i.exec(head)?.[1] || lines.find((l) => /^title\s/i.test(l))?.replace(/^title\s+/i, '')
    const parts = lines.map((l) => /^"([^"]+)"\s*:\s*([\d.]+)$/.exec(l)).filter((m): m is RegExpExecArray => !!m)
    return parts.length ? { type: 'chart', kind: 'pie', title, x: parts.map((m) => m[1]), series: [{ name: title || 'Share', data: parts.map((m) => Number(m[2])) }] } : null
  }
  const nodes = new Map<string, string>()
  const edges: { from: string; to: string; label?: string }[] = []
  if (/^sequencediagram/.test(head)) {
    const items: Obj[] = []
    const names = new Map<string, string>()
    for (const l of lines) {
      const who = /^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(l)
      if (who) names.set(who[1], clean(who[2] || who[1]))
      const m = /^(.+?)\s*(--?>>?|--?[x)])\s*[+-]?\s*(.+?)\s*:\s*(.+)$/.exec(l)
      if (m) items.push({ title: clean(m[4]), detail: `${names.get(m[1].trim()) || m[1].trim()} to ${names.get(m[3].trim()) || m[3].trim()}` })
    }
    return items.length ? { type: 'steps', items } : null
  }
  if (/^erdiagram/.test(head)) {
    for (const l of lines) {
      const m = /^([\w-]+)\s+[|}o{.-]+\s+([\w-]+)\s*(?::\s*(.+))?$/.exec(l)
      if (m) edges.push({ from: m[1], to: m[2], label: m[3] ? clean(m[3]) : undefined })
    }
    return edges.length ? { type: 'diagram', kind: 'flow', edges } : null
  }
  if (!/^(graph|flowchart)\b/.test(head)) return null
  const NODE = /^([\w.-]+?)\s*(?:(?:\[\[|\[\(|\(\[|\(\(|\{\{|\[\/|\[\\|\[|\(|\{|>)\s*(.+?)\s*(?:\]\]|\)\]|\]\)|\)\)|\}\}|\/\]|\\\]|\]|\)|\}))?(?::::[\w-]+)?$/
  const node = (s: string): string | null => {
    const m = NODE.exec(s.trim())
    if (!m) return null
    if (m[2]) nodes.set(m[1], clean(m[2]))
    else if (!nodes.has(m[1])) nodes.set(m[1], m[1])
    return m[1]
  }
  for (const l of lines) {
    if (/^(subgraph|end|classdef|class|style|linkstyle|direction|click)\b/i.test(l)) continue
    const parts = l.split(/\s*(?:<?(?:--+|==+|-\.+-?)(?:\s*([^-=>|.][^>|]*?)\s*(?:--+|==+|\.+-))?[>xo]?)\s*(?:\|([^|]*)\|)?\s*/)
    // The split leaves: node, words on the line, words between bars, node, …
    let from: string[] | null = null
    for (let i = 0; i < parts.length; i += 3) {
      const here = (parts[i] || '').split(/\s+&\s+/).map(node)
      if (here.some((x) => x == null)) return null
      if (from) for (const a of from) for (const b of here) edges.push({ from: a, to: b!, label: clean(parts[i - 1] || parts[i - 2] || '') || undefined })
      from = here as string[]
    }
  }
  const down = /\b(td|tb|bt)\b/.test(head)
  return nodes.size > 1 ? { type: 'diagram', kind: 'flow', direction: down ? 'down' : 'right', nodes: [...nodes].map(([id, label]) => ({ id, label })), edges } : null
}

/**
 * A fence that is no live answer by name but holds one: a Mermaid drawing, a block under its own name
 * (```chart) or in a json fence. Returns the block's source, or null when it is code and stays code.
 */
export function fenceBlock(lang: string, src: string, types: readonly string[]): string | null {
  if (lang === 'mermaid') {
    const b = mermaid(src)
    return b ? JSON.stringify(b) : null
  }
  if (!/^\s*[[{]/.test(src)) return null
  if (types.includes(lang)) return /["']?type["']?\s*:/.test(src) ? src : src.replace(/^(\s*)\{/, `$1{"type":"${lang}",`).replace(/,\s*\}$/, '}')
  if (lang !== 'json') return null
  const type = /^\s*\{\s*"type"\s*:\s*"([a-z]+)"/.exec(src)?.[1]
  return type && types.includes(type) && /"(series|options|items|fields|inputs|nodes|rows|tabs)"\s*:/.test(src) ? src : null
}
