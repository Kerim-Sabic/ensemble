// Charts, drawn as SVG by hand: bar (grouped, stacked, horizontal), line, area, pie and donut,
// scatter. Quiet hairline grid, round ticks, marks with a 3px rounded data end, a 2px surface gap
// between touching marks, series named at their ends where there is room and in a key under the plot
// where there is not, exact values on hover and from the keyboard, a table view, and a written summary
// for screen readers. A label can be picked to ask about it. While the block is still being written its
// marks are drawn grey and without figures: a shape that is coming, not a claim.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { BarChart3, Table2 } from 'lucide-react'
import { decimalsOf, formatCompact, formatValue, niceTicks, tickLabels as scaleLabels, type ChartBlock, type Format } from '@shared/iui'
import { askAboutPoint, asWritten, blockCsv, canDraw, chartDigits, chartReading, fileName, leftWords, missingWords, pointFacts, shownAt, sumName, toTsv } from '@shared/iui-live'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { Card, copyText, Do, Foot, Notes, offer, saveFile, Sheet, Take, useKeepKey, useLook, Writing } from './kit'
import { pictureOf } from './picture'

export const seriesColor = (i: number): string => `var(--s${(i % 8) + 1})`

// ───────────── measuring text ─────────────

let ctx: CanvasRenderingContext2D | null = null
export function textWidth(s: string, size = 11, weight = 400): number {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return s.length * size * 0.56
  ctx.font = `${weight} ${size}px "Inter Variable", "Segoe UI", sans-serif`
  return ctx.measureText(s).width
}
/** Cut a label to fit a width, with an ellipsis. */
export function fit(s: string, max: number, size = 11): string {
  if (max <= 8) return ''
  if (textWidth(s, size) <= max) return s
  let lo = 0
  let hi = s.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (textWidth(s.slice(0, mid) + '…', size) <= max) lo = mid
    else hi = mid - 1
  }
  return lo ? s.slice(0, lo).trimEnd() + '…' : ''
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  // Measured before the first paint, so a block never shows itself empty for a moment.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** A bar with a rounded data end and a square foot on the baseline. */
function bar(x: number, y: number, w: number, h: number, end: 'up' | 'down' | 'right' | 'left', r = 3): string {
  if (w <= 0 || h <= 0) return ''
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  if (end === 'up') return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
  if (end === 'down') return `M${x},${y}V${y + h - rr}Q${x},${y + h} ${x + rr},${y + h}H${x + w - rr}Q${x + w},${y + h} ${x + w},${y + h - rr}V${y}Z`
  if (end === 'right') return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`
  return `M${x + w},${y}H${x + rr}Q${x},${y} ${x},${y + rr}V${y + h - rr}Q${x},${y + h} ${x + rr},${y + h}H${x + w}Z`
}

type Fmt = { format: Format; unit?: string; big?: boolean; digits?: number }
const full = (v: number | null | undefined, f: Fmt): string => (v == null ? 'no figure' : formatValue(v, f.format, f.unit, f.digits))
const short = (v: number, f: Fmt): string => formatCompact(v, f.format, f.unit, f.big)
const scale = (ticks: number[], f: Fmt): string[] => scaleLabels(ticks, f.format, f.unit, f.big)
/** What the parts of a stack add up to; not known when one of them is not. */
const added = (b: ChartBlock, i: number, f: Fmt): string => (b.series.some((s) => s.data[i] == null) ? 'not known' : full(b.series.reduce((t, s) => t + (s.data[i] as number), 0), f))

/** How a chart's numbers are written. One style per chart: if any value reaches 10,000, thousands are shortened everywhere. */
export function fmtOf(b: ChartBlock): Fmt {
  let top = 0
  for (const s of b.series) {
    for (const v of s.data) if (v != null) top = Math.max(top, Math.abs(v))
    for (const p of s.points || []) top = Math.max(top, Math.abs(p[1]))
  }
  if (b.stacked) for (let i = 0; i < b.x.length; i++) top = Math.max(top, b.series.reduce((t, s) => t + Math.abs(s.data[i] || 0), 0))
  return { format: b.format || 'number', unit: b.unit, big: top >= 1e4, digits: chartDigits(b) }
}

// ───────────── the tooltip ─────────────

function Tip({ x, y, width, title, rows, more }: { x: number; y: number; width: number; title: string; more?: string; rows: { color: string; name: string; value: string; strong?: boolean }[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(160)
  useLayoutEffect(() => {
    if (ref.current) setW(ref.current.offsetWidth)
  })
  const left = x + 14 + w > width ? Math.max(0, x - 14 - w) : x + 14
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute z-10 min-w-[120px] max-w-[260px] rounded-[10px] bg-raised px-3 py-2 text-[12.5px] shadow-pop"
      data-nopic
      style={{ left, top: Math.max(0, y) }}
    >
      <div className="mb-1 truncate font-semibold text-ink">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2 py-px">
          {rows.length > 1 && <span className="size-2 shrink-0 rounded-[2px]" style={{ background: r.color }} />}
          <span className="min-w-0 flex-1 truncate text-ink-2">{r.name}</span>
          <span className={cn('tabular pl-2 text-ink', r.strong ? 'font-semibold' : 'font-medium')}>{r.value}</span>
        </div>
      ))}
      {more && <div className="tabular mt-1 text-[12px] leading-snug text-ink-3">{more}</div>}
    </div>
  )
}

function Legend({ names, onHover, hover }: { names: string[]; onHover(i: number | null): void; hover: number | null }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1" role="list" aria-label="Legend">
      {names.map((n, i) => (
        <span
          key={i}
          role="listitem"
          onPointerEnter={() => onHover(i)}
          onPointerLeave={() => onHover(null)}
          className={cn('inline-flex items-center gap-1.5 text-[12px] text-ink-2 transition-opacity', hover != null && hover !== i && 'opacity-45')}
        >
          <span className="size-2.5 rounded-[2px]" style={{ background: seriesColor(i) }} />
          <span>{n}</span>
        </span>
      ))}
    </div>
  )
}

// ───────────── summary for screen readers ─────────────

export function summarize(b: ChartBlock, f: Fmt): string {
  const kindName = { bar: b.horizontal ? 'Horizontal bar chart' : 'Bar chart', line: 'Line chart', area: 'Area chart', pie: 'Pie chart', donut: 'Donut chart', scatter: 'Scatter chart' }[b.kind]
  const parts = [`${b.stacked && b.kind === 'bar' ? 'Stacked ' + kindName.toLowerCase() : kindName}${b.title ? `: ${b.title}` : ''}.`]
  if (b.kind === 'scatter') {
    for (const s of b.series) parts.push(`${s.name}: ${s.points?.length || 0} points.`)
    return parts.join(' ')
  }
  parts.push(`${b.x.length} ${b.x.length === 1 ? 'value' : 'values'}${b.x.length > 1 ? ` from ${b.x[0]} to ${b.x[b.x.length - 1]}` : ''}.`)
  const left = leftWords(b)
  if (left) parts.push(`${left}.`)
  // With a value left out, the highest of the rest may not be the highest.
  for (const s of left ? [] : b.series) {
    let lo = -1
    let hi = -1
    s.data.forEach((v, i) => {
      if (v == null) return
      if (lo < 0 || v < (s.data[lo] as number)) lo = i
      if (hi < 0 || v > (s.data[hi] as number)) hi = i
    })
    if (hi < 0) continue
    parts.push(`${s.name}: highest ${full(s.data[hi], f)} (${b.x[hi]}), lowest ${full(s.data[lo], f)} (${b.x[lo]}).`)
  }
  return parts.join(' ')
}

function DataTable({ b, f }: { b: ChartBlock; f: Fmt }) {
  if (b.kind === 'scatter') {
    return (
      <div className="max-h-[300px] overflow-auto">
        <table>
          <thead>
            <tr>
              <th>Series</th>
              <th style={{ textAlign: 'right' }}>{b.xLabel || 'x'}</th>
              <th style={{ textAlign: 'right' }}>{b.yLabel || 'y'}</th>
            </tr>
          </thead>
          <tbody>
            {b.series.flatMap((s, si) =>
              (s.points || []).map((p, i) => (
                <tr key={`${si}-${i}`}>
                  <td>{s.name}</td>
                  <td className="tabular" style={{ textAlign: 'right' }}>{formatValue(p[0], 'number')}</td>
                  <td className="tabular" style={{ textAlign: 'right' }}>{full(p[1], f)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    )
  }
  return (
    <div className="max-h-[300px] overflow-auto">
      <table>
        <thead>
          <tr>
            <th />
            {b.series.map((s, i) => (
              <th key={i} style={{ textAlign: 'right' }}>
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.x.map((x, i) => (
            <tr key={i}>
              <td>{x}</td>
              {b.series.map((s, j) => (
                <td key={j} className="tabular" style={{ textAlign: 'right' }}>
                  {s.data[i] == null ? asWritten(b, j, i) ? shownAt(b, j, i) : <span className="text-ink-3">no figure</span> : full(s.data[i], f)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ───────────── cartesian: bar, line, area ─────────────

const AXIS_FONT = 11
const GHOST = 'var(--iui-ghost)'

/** What a plot needs besides its data. `onPick` is left out where there is nobody to ask. */
interface PlotProps {
  b: ChartBlock
  f: Fmt
  width: number
  hoverSeries: number | null
  label: string
  picked: number | null
  onPick?(i: number | null): void
  /** Still being written: marks without colour, scale or figures. */
  arriving?: boolean
  /** Where on a line things stand now, and what is aimed at (a calculator's). `i` may lie between two samples. */
  here?: { i: number; y: number }
  goal?: number
  /** What picking a point does, when it is not to ask about it: "set Price". */
  picks?: string
}

/** Whether the series can be named at their right ends instead of in a key: few, short enough, and all there at the end. */
export function endNames(b: ChartBlock, width: number): number {
  const k = b.series.length
  if (k < 2 || k > 5 || width < 600 || b.horizontal || b.kind === 'pie' || b.kind === 'donut' || b.kind === 'scatter') return 0
  if (b.kind === 'bar' && !b.stacked) return 0
  if (b.series.some((s) => s.data[b.x.length - 1] == null || (b.stacked && (s.data[b.x.length - 1] as number) < 0))) return 0
  const w = Math.max(...b.series.map((s) => textWidth(s.name, 12)))
  return w > 150 ? 0 : Math.ceil(w) + 28
}

/** Heights for names that would overlap, moved apart as little as possible; null when they would end up far from what they name. */
function apart(want: number[], lo: number, hi: number, gap = 16): number[] | null {
  const order = want.map((y, i) => ({ y, i })).sort((a, c) => a.y - c.y)
  const at = order.map((o) => Math.max(lo, Math.min(hi, o.y)))
  for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + gap)
  for (let i = at.length - 1, top = hi; i >= 0; i--) {
    at[i] = Math.min(at[i], top)
    top = at[i] - gap
  }
  if (order.some((o, i) => Math.abs(at[i] - o.y) > 26)) return null
  const out: number[] = []
  order.forEach((o, i) => (out[o.i] = at[i]))
  return out
}

function Cartesian({ b, f, width, hoverSeries, label, picked, onPick, arriving, here, goal, picks }: PlotProps) {
  const n = b.x.length
  const kind = b.kind
  const stacked = !!b.stacked && b.series.length > 1
  const height = width < 520 ? 220 : 260
  const [at, setAt] = useState<number | null>(null)
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  // The range the axis must cover.
  const { lo, hi } = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    if (stacked) {
      for (let i = 0; i < n; i++) {
        let pos = 0
        let neg = 0
        for (const s of b.series) {
          const v = s.data[i]
          if (v == null) continue
          if (v >= 0) pos += v
          else neg += v
        }
        hi = Math.max(hi, pos)
        lo = Math.min(lo, neg)
      }
    } else {
      for (const s of b.series)
        for (const v of s.data) {
          if (v == null) continue
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
        }
    }
    if (!Number.isFinite(lo)) return { lo: 0, hi: 1 }
    // What is aimed at is on the scale too, unless it is so far off that the line would be flattened.
    if (goal != null && goal > lo - (hi - lo) && goal < hi + (hi - lo)) {
      lo = Math.min(lo, goal)
      hi = Math.max(hi, goal)
    }
    // Bars and areas stand on zero. A line may float, unless zero is close anyway.
    if (kind !== 'line' || lo > 0 === false || lo < hi * 0.35) {
      lo = Math.min(0, lo)
      hi = Math.max(0, hi)
    }
    return { lo, hi }
  }, [b, n, stacked, kind, goal])

  const ticks = useMemo(() => niceTicks(lo, hi, height < 240 ? 4 : 5), [lo, hi, height])
  const y0 = ticks[0]
  const y1 = ticks[ticks.length - 1]
  const tickLabels = scale(ticks, f)
  const left = Math.ceil(Math.max(...tickLabels.map((t) => textWidth(t, AXIS_FONT)))) + 10
  const k = b.series.length
  // Totals on stacked bars, values on the bars of a single series: read straight off, not from the scale.
  const sums = b.x.map((_, i) => (stacked ? (b.series.some((s) => s.data[i] == null) ? null : b.series.reduce((t, s) => t + (s.data[i] as number), 0)) : (b.series[0]?.data[i] ?? null)))
  const valued = !arriving && kind === 'bar' && (k === 1 || (stacked && b.series.every((s) => s.data.every((v) => v == null || v >= 0)))) && n <= 16
  const names = arriving ? 0 : endNames(b, width)
  const right = names || 10
  const top = valued ? 20 : 10
  // A value written under a bar that goes below zero needs room above the labels.
  const bottom = valued && sums.some((v) => v != null && v < 0) ? 40 : 26
  const pw = Math.max(40, width - left - right)
  const ph = height - top - bottom
  const sy = (v: number): number => top + ph - ((v - y0) / (y1 - y0 || 1)) * ph
  const isBar = kind === 'bar'
  const band = pw / Math.max(1, n)
  // i may be fractional: a numeric tick between two samples.
  const cx = (i: number): number => (isBar ? left + band * i + band / 2 : n === 1 ? left + pw / 2 : left + (pw * i) / (n - 1))

  // X labels: every one if they fit, otherwise every k-th, each cut to its room.
  const xLabels = useMemo(() => {
    if (b.xNum && n > 1) {
      const vals = b.xNum.values
      const lo0 = vals[0]
      const hi0 = vals[vals.length - 1]
      const ticks = niceTicks(lo0, hi0, Math.max(2, Math.min(8, Math.floor(pw / 80)))).filter((t) => t >= lo0 - 1e-9 && t <= hi0 + 1e-9)
      const said = scaleLabels(ticks, 'number', b.xNum.unit)
      return ticks.map((t, k) => ({ i: ((t - lo0) / (hi0 - lo0 || 1)) * (n - 1), text: said[k] }))
    }
    const widest = Math.max(...b.x.map((x) => textWidth(x, AXIS_FONT)))
    const room = isBar ? band : pw / Math.max(1, n - 1)
    const step = Math.max(1, Math.ceil((Math.min(widest, 120) + 10) / Math.max(1, room)))
    const out: { i: number; text: string }[] = []
    for (let i = 0; i < n; i += step) out.push({ i, text: fit(b.x[i], Math.max(room * step - 8, 24), AXIS_FONT) })
    // Lines: the last label is worth more than a regular rhythm.
    if (!isBar && n > 1 && out[out.length - 1].i !== n - 1) {
      const prev = out[out.length - 1]
      const lastText = fit(b.x[n - 1], 90, AXIS_FONT)
      if (out.length > 1 && cx(n - 1) - cx(prev.i) < (textWidth(prev.text, AXIS_FONT) + textWidth(lastText, AXIS_FONT)) / 2 + 10) out.pop()
      out.push({ i: n - 1, text: fit(b.x[n - 1], 90, AXIS_FONT) })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.x, band, pw, n, isBar])

  const single = stacked || k === 1
  const widest = n <= 4 ? 68 : n <= 8 ? 52 : 40
  const groupW = Math.min(band * (single ? 0.62 : 0.74), single ? widest : k * 34 + (k - 1) * 2)
  const barW = single ? groupW : Math.max(1, (groupW - (k - 1) * 2) / k)
  const on = (i: number, j: number): boolean => (hoverSeries == null || hoverSeries === j) && (picked == null || !isBar || picked === i)
  const paint = (j: number): string => (arriving ? GHOST : seriesColor(j))
  const gap = barW > 4 ? 2 : barW > 2 ? 1 : 0

  const pick = (clientX: number): number | null => {
    const svg = svgRef.current
    if (!svg) return null
    const r = svg.getBoundingClientRect()
    const x = clientX - r.left
    if (isBar) return Math.max(0, Math.min(n - 1, Math.floor((x - left) / band)))
    if (n === 1) return 0
    return Math.max(0, Math.min(n - 1, Math.round(((x - left) / pw) * (n - 1))))
  }
  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const i = pick(e.clientX)
    const r = svgRef.current!.getBoundingClientRect()
    setAt(i)
    setPointer({ x: e.clientX - r.left, y: e.clientY - r.top })
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      setPointer(null)
      setAt((a) => (e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : a == null ? 0 : Math.max(0, Math.min(n - 1, a + (e.key === 'ArrowRight' ? 1 : -1)))))
    } else if ((e.key === 'Enter' || e.key === ' ') && at != null) {
      e.preventDefault()
      onPick?.(picked === at ? null : at)
    } else if (e.key === 'Escape') {
      setAt(null)
      onPick?.(null)
    }
  }

  const zero = sy(Math.max(y0, Math.min(y1, 0)))
  const marks: React.ReactNode[] = []
  const labels: React.ReactNode[] = []

  if (isBar) {
    for (let i = 0; i < n; i++) {
      const gx = cx(i) - (stacked ? barW : groupW) / 2
      if (stacked) {
        let pos = 0
        let neg = 0
        // The last segment drawn on each side wears the rounded end.
        let lastPos = -1
        let lastNeg = -1
        b.series.forEach((s, j) => {
          const v = s.data[i]
          if (v == null || v === 0) return
          if (v > 0) lastPos = j
          else lastNeg = j
        })
        b.series.forEach((s, j) => {
          const v = s.data[i]
          if (v == null || v === 0) return
          const from = v > 0 ? pos : neg
          const to = from + v
          if (v > 0) pos = to
          else neg = to
          const ya = sy(Math.max(from, to))
          const yb = sy(Math.min(from, to))
          const round = j === (v > 0 ? lastPos : lastNeg)
          // The surface gap sits on the side away from the baseline.
          const h = Math.max(0, yb - ya - (from !== 0 ? gap : 0))
          const y = v > 0 ? ya : ya + (from !== 0 ? gap : 0)
          marks.push(<path key={`${i}-${j}`} className="iui-mark" data-on={on(i, j)} d={round ? bar(gx, y, barW, h, v > 0 ? 'up' : 'down') : `M${gx},${y}h${barW}v${h}h${-barW}Z`} fill={paint(j)} />)
        })
      } else {
        b.series.forEach((s, j) => {
          const v = s.data[i]
          if (v == null) return
          const x = gx + j * (barW + gap)
          const ya = sy(Math.max(v, 0))
          const yb = sy(Math.min(v, 0))
          const h = Math.max(v === 0 ? 0 : 1, yb - ya)
          marks.push(<path key={`${i}-${j}`} className="iui-mark" data-on={on(i, j)} d={bar(x, v >= 0 ? zero - h : zero, barW, h, v >= 0 ? 'up' : 'down')} fill={paint(j)} />)
        })
      }
    }
    if (valued) {
      const text = (v: number): string => (Math.max(...sums.map((x) => (x == null ? 0 : textWidth(full(x, f), 12, 560)))) + 8 < band ? full(v, f) : short(v, f))
      const fits = Math.max(...sums.map((v) => (v == null ? 0 : textWidth(text(v), 12, 560)))) + 4 < band
      sums.forEach((v, i) => {
        if (v == null || !fits) return
        labels.push(
          <text key={`v${i}`} x={cx(i)} y={v >= 0 ? sy(v) - 7 : sy(v) + 15} textAnchor="middle" fontSize={12} fontWeight={560} fill="var(--ink)" className="iui-mark" data-on={picked == null || picked === i}>
            {text(v)}
          </text>,
        )
      })
    }
    // A bar that is not there says so, instead of looking like zero.
    if (!arriving)
      b.x.forEach((_, i) => {
        if (b.series.some((s) => s.data[i] != null)) return
        const wrote = k === 1 ? asWritten(b, 0, i) : undefined
        const words = wrote && band > 34 ? fit(`“${wrote}”`, band - 6, 11) : band > 62 ? 'no figure' : band > 16 ? '–' : ''
        if (words) labels.push(<text key={`m${i}`} x={cx(i)} y={zero - 7} textAnchor="middle" fontSize={11} fill="var(--ink-3)">{words}</text>)
      })
  } else {
    // Lines and areas, stacked areas summed from the bottom.
    const base = new Array(n).fill(0) as number[]
    const tops: (number | null)[][] = b.series.map((s) =>
      s.data.map((v, i) => {
        if (v == null) return null
        if (kind === 'area' && stacked) {
          base[i] += v
          return base[i]
        }
        return v
      }),
    )
    const runs = (vals: (number | null)[]): number[][] => {
      const out: number[][] = []
      let cur: number[] = []
      vals.forEach((v, i) => {
        if (v == null) {
          if (cur.length) out.push(cur)
          cur = []
        } else cur.push(i)
      })
      if (cur.length) out.push(cur)
      return out
    }
    // Areas first, lines over them, dots over everything.
    tops.forEach((vals, j) => {
      const shown = hoverSeries == null || hoverSeries === j
      for (const run of runs(vals)) {
        const line = run.map((i, q) => `${q ? 'L' : 'M'}${cx(i).toFixed(1)},${sy(vals[i] as number).toFixed(1)}`).join('')
        if (kind === 'area') {
          const below = stacked && j > 0 ? tops[j - 1] : null
          const back = [...run]
            .reverse()
            .map((i) => `L${cx(i).toFixed(1)},${(below && below[i] != null ? sy(below[i] as number) : zero).toFixed(1)}`)
            .join('')
          marks.push(<path key={`a${j}-${run[0]}`} className="iui-mark" data-on={shown} d={`${line}${back}Z`} fill={paint(j)} fillOpacity={stacked ? 0.22 : 0.1} />)
        }
        marks.push(<path key={`l${j}-${run[0]}`} className="iui-mark" data-on={shown} d={line} fill="none" stroke={paint(j)} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />)
        if (run.length === 1) marks.push(<circle key={`p${j}-${run[0]}`} className="iui-mark" data-on={shown} cx={cx(run[0])} cy={sy(vals[run[0]] as number)} r={3.5} fill={paint(j)} stroke="var(--surface)" strokeWidth={2} />)
      }
      // Few points: each one is shown. Always: the last one.
      const dots = arriving || here ? [] : n <= 14 && kind === 'line' ? vals.map((_, i) => i) : [vals.length - 1]
      for (const i of dots) {
        const v = vals[i]
        if (v == null) continue
        marks.push(<circle key={`d${j}-${i}`} className="iui-mark" data-on={shown} cx={cx(i)} cy={sy(v)} r={n <= 14 && kind === 'line' ? 3.5 : 4} fill={seriesColor(j)} stroke="var(--surface)" strokeWidth={2} />)
      }
    })
  }

  // Each series named beside its last mark, so nobody has to look a colour up.
  if (names) {
    let sum = 0
    const mids = b.series.map((s) => {
      const v = s.data[n - 1] as number
      if (!b.stacked) return sy(v)
      const y = sy(isBar || kind === 'area' ? sum + v / 2 : v)
      sum += v
      return y
    })
    const ys = apart(mids, top + 4, top + ph - 4)
    const x = isBar ? cx(n - 1) + barW / 2 + 10 : left + pw + 12
    if (ys)
      b.series.forEach((s, j) =>
        labels.push(
          <g key={`n${j}`} className="iui-mark" data-on={hoverSeries == null || hoverSeries === j}>
            <rect x={x} y={ys[j] - 4} width={8} height={8} rx={2} fill={seriesColor(j)} />
            <text x={x + 13} y={ys[j]} dy="0.35em" fontSize={12} fill="var(--ink-2)">
              {s.name}
            </text>
          </g>,
        ),
      )
  }

  const hovered = at != null && !arriving
  const tipRows =
    at == null
      ? []
      : b.series.map((s, j) => ({ color: seriesColor(j), name: s.name, value: shownAt(b, j, at, f.digits) }))
  if (at != null && stacked && k > 1) {
    tipRows.push({ color: 'transparent', name: sumName(b), value: added(b, at, f), strong: true } as (typeof tipRows)[number] & { strong: boolean })
  }
  const live = at == null ? '' : `${b.x[at]}: ${tipRows.map((r) => `${r.name} ${r.value}`).join(', ')}`

  return (
    <div className="relative" onPointerLeave={() => (setAt(null), setPointer(null))}>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="img"
        aria-label={label}
        className={cn('block touch-pan-y overflow-visible', onPick && !arriving && 'cursor-pointer')}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onClick={(e) => {
          const i = pick(e.clientX)
          if (!arriving) onPick?.(i === picked ? null : i)
        }}
      >
        {/* The hovered column, quietly. */}
        {hovered && isBar && <rect data-nopic x={left + band * at!} y={top - 6} width={band} height={ph + 6} fill="var(--hover)" rx={6} />}
        {arriving && <line x1={left} x2={left + pw} y1={zero} y2={zero} stroke="var(--axis)" shapeRendering="crispEdges" />}
        {(arriving ? [] : ticks).map((t, i) => (
          <g key={i}>
            <line x1={left} x2={left + pw} y1={sy(t)} y2={sy(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={left - 8} y={sy(t)} dy="0.34em" textAnchor="end" fontSize={AXIS_FONT} fill="var(--ink-3)">
              {tickLabels[i]}
            </text>
          </g>
        ))}
        {xLabels.map(({ i, text }) => (
          <text
            key={i}
            x={Math.min(Math.max(cx(i), textWidth(text, AXIS_FONT) / 2), left + pw - (isBar ? 0 : textWidth(text, AXIS_FONT) / 2) + (isBar ? 0 : right))}
            y={height - 8}
            textAnchor="middle"
            fontSize={picked === i ? 12 : AXIS_FONT + (isBar && n <= 8 ? 1 : 0)}
            fontWeight={picked === i ? 600 : 400}
            fill={picked === i ? 'var(--ink)' : 'var(--ink-3)'}
          >
            {text}
          </text>
        ))}
        {goal != null && goal >= y0 && goal <= y1 && <line x1={left} x2={left + pw} y1={sy(goal)} y2={sy(goal)} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="3 4" shapeRendering="crispEdges" />}
        {marks}
        {labels}
        {here && !arriving && (
          <g pointerEvents="none">
            <line x1={cx(here.i)} x2={cx(here.i)} y1={sy(here.y)} y2={top + ph} stroke="var(--axis)" strokeWidth={1} shapeRendering="crispEdges" />
            <circle cx={cx(here.i)} cy={sy(here.y)} r={5} fill={seriesColor(0)} stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
        {!isBar && !arriving && (at ?? picked) != null && (
          <g pointerEvents="none">
            <line x1={cx((at ?? picked)!)} x2={cx((at ?? picked)!)} y1={top} y2={top + ph} stroke={picked === (at ?? picked) ? 'var(--ink-3)' : 'var(--axis)'} strokeWidth={1} shapeRendering="crispEdges" />
            {b.series.map((s, j) => {
              const q = (at ?? picked)!
              const raw = s.data[q]
              if (raw == null) return null
              let v = raw
              if (kind === 'area' && stacked) v = b.series.slice(0, j + 1).reduce((t, x) => t + (x.data[q] || 0), 0)
              return <circle key={j} cx={cx(q)} cy={sy(v)} r={4.5} fill={seriesColor(j)} stroke="var(--surface)" strokeWidth={2} />
            })}
          </g>
        )}
      </svg>
      {hovered && (
        <Tip
          x={pointer ? pointer.x : cx(at!)}
          y={pointer ? Math.min(pointer.y - 20, height - 40 - tipRows.length * 18) : top}
          width={width}
          title={b.x[at!]}
          rows={tipRows}
          more={k === 1 || stacked ? pointFacts(b, at!).more : undefined}
        />
      )}
      {!arriving && <ChartKeys onKey={onKey} live={live} label={label} ask={!!onPick} picks={picks} />}
    </div>
  )
}

/** Keyboard focus for a chart: arrows walk the values, and each one is read out. */
function ChartKeys({ onKey, live, label, ask, picks }: { onKey(e: KeyboardEvent): void; live: string; label: string; ask?: boolean; picks?: string }) {
  return (
    <>
      <div tabIndex={0} onKeyDown={onKey} role="group" aria-roledescription="chart" aria-label={`${label} Use the arrow keys to read each value.${ask ? ` Press Enter to ${picks || 'pick one to ask about'}.` : ''}`} className="iui-chart absolute inset-0 outline-none" style={{ pointerEvents: 'none' }} />
      <div className="sr-only" aria-live="polite">
        {live}
      </div>
    </>
  )
}

// ───────────── horizontal bars ─────────────

function Horizontal({ b, f, width, hoverSeries, label, picked, onPick, arriving, picks }: PlotProps) {
  const n = b.x.length
  const k = b.series.length
  const stacked = !!b.stacked && k > 1
  const [at, setAt] = useState<number | null>(null)
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null)
  const rowBar = stacked || k === 1 ? 20 : Math.min(18, Math.max(8, 24 / k))
  const rowH = stacked || k === 1 ? 36 : k * (rowBar + 2) + 14
  const labelW = Math.min(Math.max(...b.x.map((x) => textWidth(x, 12.5))) + 16, width * 0.42)
  const on = (i: number, j: number): boolean => (hoverSeries == null || hoverSeries === j) && (picked == null || picked === i)
  const paint = (j: number): string => (arriving ? GHOST : seriesColor(j))
  const total = (i: number): number | null => (b.series.some((s) => s.data[i] == null) ? null : b.series.reduce((t, s) => t + (s.data[i] as number), 0))
  const valued = !arriving && (k === 1 || (stacked && b.series.every((s) => s.data.every((v) => v == null || v >= 0))))
  let lo = 0
  let hi = 0
  for (let i = 0; i < n; i++) {
    if (stacked) {
      let p = 0
      let q = 0
      for (const s of b.series) {
        const v = s.data[i] || 0
        if (v > 0) p += v
        else q += v
      }
      hi = Math.max(hi, p)
      lo = Math.min(lo, q)
    } else
      for (const s of b.series) {
        const v = s.data[i]
        if (v == null) continue
        hi = Math.max(hi, v)
        lo = Math.min(lo, v)
      }
  }
  const ticks = niceTicks(lo, hi, width < 520 ? 3 : 5)
  const x0 = ticks[0]
  const x1 = ticks[ticks.length - 1]
  const valueRoom = valued ? Math.max(...b.x.map((_, i) => (total(i) == null ? textWidth(k === 1 ? shownAt(b, 0, i) : 'no figure', 11) : textWidth(full(total(i), f), 12, 560)))) + 14 : 8
  const pl = labelW
  const pw = Math.max(40, width - pl - valueRoom - 4)
  const top = 4
  // Every bar carries its value: a scale under them would only repeat it.
  const height = top + n * rowH + (valued ? 4 : 22)
  const sx = (v: number): number => pl + ((v - x0) / (x1 - x0 || 1)) * pw
  const zero = sx(Math.max(x0, Math.min(x1, 0)))
  const svgRef = useRef<SVGSVGElement>(null)
  const marks: React.ReactNode[] = []
  for (let i = 0; i < n; i++) {
    const ry = top + i * rowH
    if (stacked) {
      let pos = 0
      let neg = 0
      let lastPos = -1
      b.series.forEach((s, j) => {
        if ((s.data[i] || 0) > 0) lastPos = j
      })
      b.series.forEach((s, j) => {
        const v = s.data[i]
        if (v == null || v === 0) return
        const from = v > 0 ? pos : neg
        const to = from + v
        if (v > 0) pos = to
        else neg = to
        const xa = sx(Math.min(from, to))
        const xb = sx(Math.max(from, to))
        const g = from !== 0 ? 2 : 0
        const x = v > 0 ? xa + g : xa
        const w = Math.max(0, xb - xa - g)
        const y = ry + (rowH - rowBar) / 2
        marks.push(<path key={`${i}-${j}`} className="iui-mark" data-on={on(i, j)} d={j === lastPos && v > 0 ? bar(x, y, w, rowBar, 'right') : `M${x},${y}h${w}v${rowBar}h${-w}Z`} fill={paint(j)} />)
      })
    } else {
      b.series.forEach((s, j) => {
        const v = s.data[i]
        if (v == null) return
        const y = ry + (rowH - (k * rowBar + (k - 1) * 2)) / 2 + j * (rowBar + 2)
        const w = Math.max(v === 0 ? 0 : 1, Math.abs(sx(v) - zero))
        marks.push(<path key={`${i}-${j}`} className="iui-mark" data-on={on(i, j)} d={bar(v >= 0 ? zero : zero - w, y, w, rowBar, v >= 0 ? 'right' : 'left')} fill={paint(j)} />)
      })
    }
    const v = total(i)
    if (valued)
      marks.push(
        <text key={`t${i}`} x={v == null ? zero + 6 : v >= 0 ? sx(v) + 8 : sx(v) - 8} y={ry + rowH / 2} dy="0.35em" textAnchor={v != null && v < 0 ? 'end' : 'start'} fontSize={v == null ? 11 : 12} fontWeight={v == null ? 400 : 560} fill={v == null ? 'var(--ink-3)' : 'var(--ink)'} className="iui-mark" data-on={picked == null || picked === i}>
          {v == null && k === 1 ? shownAt(b, 0, i) : full(v, f)}
        </text>,
      )
  }
  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const r = svgRef.current!.getBoundingClientRect()
    const y = e.clientY - r.top
    const i = Math.floor((y - top) / rowH)
    setAt(i >= 0 && i < n ? i : null)
    setPointer({ x: e.clientX - r.left, y })
  }
  const onKey = (e: KeyboardEvent): void => {
    if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      setPointer(null)
      const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
      setAt((a) => (e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : a == null ? 0 : Math.max(0, Math.min(n - 1, a + d))))
    } else if ((e.key === 'Enter' || e.key === ' ') && at != null) {
      e.preventDefault()
      onPick?.(picked === at ? null : at)
    } else if (e.key === 'Escape') {
      setAt(null)
      onPick?.(null)
    }
  }
  const rows = at == null ? [] : b.series.map((s, j) => ({ color: seriesColor(j), name: s.name, value: shownAt(b, j, at, f.digits) }))
  if (at != null && stacked && k > 1) rows.push({ color: 'transparent', name: sumName(b), value: added(b, at, f) })
  const marksAt = scale(ticks, f)
  return (
    <div className="relative" onPointerLeave={() => (setAt(null), setPointer(null))}>
      <svg ref={svgRef} width={width} height={height} role="img" aria-label={label} className={cn('block touch-pan-y overflow-visible', onPick && !arriving && 'cursor-pointer')} onPointerMove={onMove} onPointerDown={onMove} onClick={() => !arriving && at != null && onPick?.(at === picked ? null : at)}>
        {at != null && !arriving && <rect data-nopic x={-8} y={top + at * rowH} width={width + 8} height={rowH} rx={7} fill="var(--hover)" />}
        {(arriving || valued ? [0] : ticks).map((t, i) => (
          <g key={i}>
            <line x1={sx(t)} x2={sx(t)} y1={top} y2={top + n * rowH} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} shapeRendering="crispEdges" />
            {!arriving && !valued && (
              <text x={sx(t)} y={height - 6} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 && valueRoom < 20 ? 'end' : 'middle'} fontSize={AXIS_FONT} fill="var(--ink-3)">
                {marksAt[ticks.indexOf(t)]}
              </text>
            )}
          </g>
        ))}
        {b.x.map((x, i) => (
          <text key={i} x={0} y={top + i * rowH + rowH / 2} dy="0.35em" fontSize={12.5} fontWeight={picked === i ? 600 : 400} fill={picked === i ? 'var(--ink)' : 'var(--ink-2)'}>
            <title>{x}</title>
            {fit(x, labelW - 12, 12.5)}
          </text>
        ))}
        {marks}
      </svg>
      {at != null && !arriving && (k > 1 || !valued) && <Tip x={pointer ? pointer.x : sx(hi)} y={(pointer ? pointer.y : top + at * rowH) - 10} width={width} title={b.x[at]} rows={rows} />}
      <ChartKeys onKey={onKey} live={at == null ? '' : `${b.x[at]}: ${rows.map((r) => `${r.name} ${r.value}`).join(', ')}`} label={label} ask={!!onPick} picks={picks} />
    </div>
  )
}

// ───────────── pie and donut ─────────────

function Pie({ b, f, width, label, picked, onPick, arriving }: Omit<PlotProps, 'hoverSeries'>) {
  const [over, setAt] = useState<number | null>(null)
  // More than eight slices: the smallest fold into "Other", so no colour is ever made up.
  const slices = useMemo(() => {
    const all = b.x.map((x, i) => ({ name: x, i, value: Math.max(0, b.series[0].data[i] || 0), color: seriesColor(i) })).filter((s) => s.value > 0)
    if (all.length <= 8) return all
    const sorted = [...all].sort((a, c) => c.value - a.value)
    const keep = sorted.slice(0, 7)
    const rest = sorted.slice(7).reduce((t, s) => t + s.value, 0)
    return [...keep.map((s, i) => ({ ...s, color: seriesColor(i) })), { name: `${sorted.length - 7} smaller ones`, i: -1, value: rest, color: 'var(--ink-4)' }]
  }, [b])
  // A slice is picked by its label; the fold of small ones is several labels, so it cannot be.
  const sel = picked == null ? -1 : slices.findIndex((s) => s.i === picked)
  const at = over ?? (sel >= 0 ? sel : null)
  const choose = (k: number | null): void => {
    if (!arriving && k != null && slices[k].i >= 0) onPick?.(slices[k].i === picked ? null : slices[k].i)
  }
  const total = slices.reduce((t, s) => t + s.value, 0)
  const side = width < 460
  const size = Math.min(side ? width : 220, 220)
  const r = size / 2 - 6
  const inner = b.kind === 'donut' ? r * 0.62 : 0
  const c = size / 2
  let a0 = -Math.PI / 2
  const arcs = slices.map((s) => {
    const a = (s.value / (total || 1)) * Math.PI * 2
    const start = a0
    a0 += a
    return { ...s, start, end: a0 }
  })
  const path = (start: number, end: number, ro: number, ri: number): string => {
    if (end - start >= Math.PI * 2 - 1e-6) end = start + Math.PI * 2 - 1e-4
    const large = end - start > Math.PI ? 1 : 0
    const p = (ang: number, rad: number): string => `${(c + Math.cos(ang) * rad).toFixed(2)},${(c + Math.sin(ang) * rad).toFixed(2)}`
    if (ri <= 0) return `M${c},${c}L${p(start, ro)}A${ro},${ro} 0 ${large} 1 ${p(end, ro)}Z`
    return `M${p(start, ro)}A${ro},${ro} 0 ${large} 1 ${p(end, ro)}L${p(end, ri)}A${ri},${ri} 0 ${large} 0 ${p(start, ri)}Z`
  }
  const pct = (v: number): string => {
    const p = (v / (total || 1)) * 100
    const s = p.toFixed(p < 10 ? 1 : 0)
    // Nearly all is not all, and very little is not nothing.
    return s === '100' && v < total ? 'over 99%' : s === '0.0' && v > 0 ? 'under 0.1%' : `${s}%`
  }
  const onKey = (e: KeyboardEvent): void => {
    if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault()
      const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
      setAt((a) => (a == null ? 0 : (a + d + slices.length) % slices.length))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      choose(over)
    } else if (e.key === 'Escape') {
      setAt(null)
      onPick?.(null)
    }
  }
  const focus = at != null ? slices[at] : null
  return (
    <div className={cn('relative flex gap-6', side ? 'flex-col items-center' : 'items-center')} onPointerLeave={() => setAt(null)}>
      <svg width={size} height={size} role="img" aria-label={label} className="block shrink-0 overflow-visible">
        {arcs.map((s, i) => {
          const mid = (s.start + s.end) / 2
          const lift = at === i ? 4 : 0
          return (
            <path
              key={i}
              className="iui-mark"
              d={path(s.start, s.end, r, inner)}
              fill={arriving ? GHOST : s.color}
              stroke="var(--surface)"
              strokeWidth={2}
              strokeLinejoin="round"
              opacity={at == null || at === i ? 1 : 0.4}
              transform={`translate(${Math.cos(mid) * lift} ${Math.sin(mid) * lift})`}
              style={{ transition: 'transform 0.18s var(--ease-out), opacity 0.15s' }}
              onPointerEnter={() => setAt(i)}
              onClick={() => choose(i)}
              cursor={onPick && !arriving ? 'pointer' : undefined}
            />
          )
        })}
        {inner > 0 && !arriving && (
          <g pointerEvents="none">
            <text x={c} y={c - 4} textAnchor="middle" fontSize={focus ? 18 : 20} fontWeight={620} fill="var(--ink)" className="tabular">
              {focus ? pct(focus.value) : f.unit && f.format !== 'money' ? `${short(total, f)} ${f.unit}` : short(total, f)}
            </text>
            <text x={c} y={c + 15} textAnchor="middle" fontSize={11} fill="var(--ink-3)">
              {focus ? fit(focus.name, inner * 1.6, 11) : 'Total'}
            </text>
          </g>
        )}
      </svg>
      <div className="min-w-0 flex-1 self-stretch" role="list" style={side ? { width: '100%' } : { alignSelf: 'center', maxWidth: 380 }}>
        {slices.map((s, i) => (
          <div
            key={i}
            role="listitem"
            onPointerEnter={() => setAt(i)}
            onClick={() => choose(i)}
            className={cn('-mx-2 flex items-center gap-2.5 rounded-[7px] px-2 py-[6px] text-[13px] transition-colors', at === i && 'bg-hover', onPick && !arriving && s.i >= 0 && 'cursor-pointer')}
          >
            <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: arriving ? GHOST : s.color }} />
            <span className="min-w-0 flex-1 truncate text-ink-2">{s.name}</span>
            <span className="tabular text-ink">{full(s.value, f)}</span>
            {!arriving && <span className="tabular w-12 text-right text-ink-3">{pct(s.value)}</span>}
          </div>
        ))}
      </div>
      {!(inner > 0) && focus && (
        <div className="pointer-events-none absolute top-1 left-1 rounded-[9px] bg-raised px-2.5 py-1.5 text-[12px] shadow-pop" aria-hidden data-nopic>
          <span className="text-ink-2">{focus.name}</span> <span className="tabular ml-1 font-medium">{full(focus.value, f)}</span> <span className="tabular ml-1 text-ink-3">{pct(focus.value)}</span>
        </div>
      )}
      <ChartKeys onKey={onKey} live={focus ? `${focus.name}: ${full(focus.value, f)}, ${pct(focus.value)}` : ''} label={label} ask={!!onPick} />
    </div>
  )
}

// ───────────── scatter ─────────────

function Scatter({ b, f, width, hoverSeries, label, arriving }: PlotProps) {
  const height = width < 520 ? 240 : 280
  const pts = b.series.flatMap((s, si) => (s.points || []).map((p) => ({ x: p[0], y: p[1], si })))
  const [at, setAt] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const xt = niceTicks(Math.min(...xs), Math.max(...xs), width < 520 ? 4 : 6)
  const yt = niceTicks(Math.min(...ys), Math.max(...ys), 5)
  const ylabels = scale(yt, f)
  const xlabels = scaleLabels(xt)
  const left = Math.ceil(Math.max(...ylabels.map((t) => textWidth(t, AXIS_FONT)))) + 10
  // The height says what it measures above the scale, level with it, so nobody has to tilt their head.
  const top = b.yLabel ? 26 : 10
  const bottom = b.xLabel ? 40 : 26
  const pw = width - left - 12
  const ph = height - top - bottom
  const sx = (v: number): number => left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * pw
  const sy = (v: number): number => top + ph - ((v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1)) * ph
  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const r = svgRef.current!.getBoundingClientRect()
    const mx = e.clientX - r.left
    const my = e.clientY - r.top
    let best = -1
    let bd = 24 * 24
    pts.forEach((p, i) => {
      const d = (sx(p.x) - mx) ** 2 + (sy(p.y) - my) ** 2
      if (d < bd) {
        bd = d
        best = i
      }
    })
    setAt(best >= 0 ? best : null)
  }
  // Keyboard order: left to right.
  const order = useMemo(() => pts.map((_, i) => i).sort((a, c) => pts[a].x - pts[c].x), [pts])
  const onKey = (e: KeyboardEvent): void => {
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      setAt((a) => {
        const pos = a == null ? -1 : order.indexOf(a)
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : Math.max(0, Math.min(order.length - 1, pos + (e.key === 'ArrowRight' ? 1 : -1)))
        return order[next]
      })
    } else if (e.key === 'Escape') setAt(null)
  }
  const p = at != null ? pts[at] : null
  return (
    <div className="relative" onPointerLeave={() => setAt(null)}>
      <svg ref={svgRef} width={width} height={height} role="img" aria-label={label} className="block touch-pan-y overflow-visible" onPointerMove={onMove} onPointerDown={onMove}>
        {b.yLabel && !arriving && (
          <text x={0} y={11} fontSize={11} fill="var(--ink-3)">
            {b.yLabel}
          </text>
        )}
        {(arriving ? [] : yt).map((t, i) => (
          <g key={`y${i}`}>
            <line x1={left} x2={left + pw} y1={sy(t)} y2={sy(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} shapeRendering="crispEdges" />
            <text x={left - 8} y={sy(t)} dy="0.34em" textAnchor="end" fontSize={AXIS_FONT} fill="var(--ink-3)">
              {ylabels[i]}
            </text>
          </g>
        ))}
        {(arriving ? [] : xt).map((t, i) => (
          <text key={`x${i}`} x={sx(t)} y={top + ph + 17} textAnchor={i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle'} fontSize={AXIS_FONT} fill="var(--ink-3)">
            {xlabels[i]}
          </text>
        ))}
        {b.xLabel && !arriving && (
          <text x={left + pw / 2} y={height - 4} textAnchor="middle" fontSize={11} fill="var(--ink-3)">
            {b.xLabel}
          </text>
        )}
        {pts.map((q, i) => (
          <circle key={i} className="iui-mark" data-on={hoverSeries == null || hoverSeries === q.si} cx={sx(q.x)} cy={sy(q.y)} r={at === i ? 6 : 4.5} fill={arriving ? GHOST : seriesColor(q.si)} fillOpacity={0.85} stroke="var(--surface)" strokeWidth={2} />
        ))}
      </svg>
      {p && !arriving && (
        <Tip
          x={sx(p.x)}
          y={sy(p.y) - 30}
          width={width}
          title={b.series[p.si].name}
          rows={[
            { color: 'transparent', name: b.xLabel || 'x', value: formatValue(p.x, 'number') },
            { color: seriesColor(p.si), name: b.yLabel || 'y', value: full(p.y, f) },
          ]}
        />
      )}
      <ChartKeys onKey={onKey} live={p ? `${b.series[p.si].name}: ${b.xLabel || 'x'} ${formatValue(p.x, 'number')}, ${b.yLabel || 'y'} ${full(p.y, f)}` : ''} label={label} />
    </div>
  )
}

// ───────────── the block ─────────────

/** The drawing alone, without its name and what can be done with it: the calculator uses it for its sweep. */
export const ChartPlot = memo(function ChartPlot({ block, picked = null, onPick, arriving, here, goal, picks }: { block: ChartBlock; picked?: number | null; onPick?(i: number | null): void } & Pick<PlotProps, 'arriving' | 'here' | 'goal' | 'picks'>) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hoverSeries, setHoverSeries] = useState<number | null>(null)
  const f = useMemo(() => fmtOf(block), [block])
  const label = summarize(block, f)
  // Bars whose names are long read better lying down.
  const horizontal = block.kind === 'bar' && (block.horizontal || (block.x.length <= 20 && block.x.some((x) => x.length > 14) && width > 0 && Math.max(...block.x.map((x) => textWidth(x, 12))) > width / Math.max(1, block.x.length) - 8))
  const round = block.kind === 'pie' || block.kind === 'donut'
  const legend = block.series.length > 1 && !round && !arriving && (horizontal || !endNames(block, width))
  const plot = { b: block, f, width, hoverSeries, label, picked, onPick, arriving, here, goal, picks }
  return (
    <div ref={ref} className="iui-plot min-w-0" data-arriving={arriving || undefined}>
      {width > 0 && (round ? <Pie {...plot} /> : block.kind === 'scatter' ? <Scatter {...plot} /> : horizontal ? <Horizontal {...plot} /> : <Cartesian {...plot} />)}
      {legend && <Legend names={block.series.map((s) => s.name)} hover={hoverSeries} onHover={setHoverSeries} />}
    </div>
  )
})

/** One label and one figure is a figure, not a chart. */
const lone = (b: ChartBlock): number | null => (b.x.length === 1 && b.series.length === 1 && b.kind !== 'scatter' ? b.series[0].data[0] : null)

/** Whether the scale leaves zero out, which makes small differences look large: then it is said. */
export function cropped(b: ChartBlock): string | undefined {
  if (b.kind !== 'line') return undefined
  const vals = b.series.flatMap((s) => s.data).filter((v): v is number => v != null)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  if (!vals.length || lo <= 0 || lo < hi * 0.35) return undefined
  const from = niceTicks(lo, hi, 5)[0]
  return from > 0 ? `The scale starts at ${formatValue(from, b.format || 'number', b.unit, decimalsOf(from))}, not at zero` : undefined
}

function TableToggle({ on, onClick, controls }: { on: boolean; onClick(): void; controls: string }) {
  return (
    <button onClick={onClick} aria-pressed={on} aria-controls={controls} className="flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[12px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink">
      {on ? <BarChart3 className="size-3.5" aria-hidden /> : <Table2 className="size-3.5" aria-hidden />}
      {on ? 'Chart' : 'Table'}
    </button>
  )
}

/** A chart in a panel, for the app's own screens. In a reply it is a ChartSheet. */
export function Chart({ block }: { block: ChartBlock }) {
  const [table, setTable] = useState(false)
  const id = useId()
  const toggle = useCallback(() => setTable((t) => !t), [])
  return (
    <Card title={block.title} label="Chart" aside={<TableToggle on={table} onClick={toggle} controls={id} />}>
      <div id={id}>{table ? <DataTable b={block} f={fmtOf(block)} /> : <ChartPlot block={block} />}</div>
      <Notes note={block.note} />
    </Card>
  )
}

/** Room for the plot before its first value: the same height as when it is done, so nothing below it moves. */
const PLOT_ROOM = 260

/** A chart in a reply: named, readable without hovering, and a place to ask about any label in it. */
export function ChartSheet({ block, notes, arriving, title }: { block?: ChartBlock; notes?: string[]; arriving?: boolean; title?: string }) {
  const look = useKeepKey('chart', JSON.stringify([block?.title, block?.x, block?.series.map((s) => s.name)]))
  const [table, setTable] = useLook(`${look}:table`, false)
  const [picked, setPicked] = useLook<number | null>(`${look}:picked`, null)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  if (!block || arriving)
    return (
      <Sheet title={block?.title || title} label="A chart, still being written">
        {block ? <ChartPlot block={block} arriving /> : <div style={{ height: PLOT_ROOM }} />}
        <Foot>
          <span role="status">
            <Writing kind="chart" />
          </span>
        </Foot>
      </Sheet>
    )
  const one = lone(block)
  // Too much of it can be read two ways: the values as written, instead of a drawing that takes sides.
  const drawn = canDraw(block)
  const asTable = table || !drawn
  const f = fmtOf(block)
  const p = picked != null && picked < block.x.length ? pointFacts(block, picked) : null
  // A title that ends in its unit has said it.
  const unit = block.unit && block.format !== 'money' && !/^[$€£¥₹%]$/.test(block.unit) && !/\([^)]+\)\s*$/.test(block.title || '') ? `in ${block.unit}` : undefined
  const csv = (): string => blockCsv(block) || ''
  const picture = async (use: (b: Blob) => void | Promise<void>): Promise<void> => {
    const el = root.current?.closest<HTMLElement>('.iui-sheet')
    if (!el) return
    try {
      await use(await pictureOf(el))
    } catch {
      useStore.getState().toast('The picture could not be made. The numbers can still be copied.', 'error')
    }
  }
  const take = (
    <Take
      what={block.title || 'this chart'}
      items={[
        { label: 'Copy as a picture', run: () => void picture(async (b) => (await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]), useStore.getState().toast('Copied as a picture.'))) },
        { label: 'Copy the numbers', run: () => void copyText(toTsv(csv()), 'Copied. Paste into a sheet or a message.') },
        { label: 'Save as a picture', save: true, run: () => void picture((b) => saveFile(fileName(block.title, 'png'), b)) },
        { label: 'Save the numbers (CSV)', save: true, run: () => saveFile(fileName(block.title, 'csv'), new Blob(['\ufeff' + csv()], { type: 'text/csv' })) },
      ]}
    />
  )
  return (
    <Sheet
      title={block.title}
      unit={one == null ? unit : undefined}
      label="Chart"
      aside={
        <span data-nopic className="flex items-center">
          {one == null && drawn && <TableToggle on={table} onClick={() => setTable((t) => !t)} controls={id} />}
          {take}
        </span>
      }
    >
      <div id={id} ref={root}>
        {one != null ? (
          <div className="flex items-baseline gap-2.5 pb-1">
            <span className="tabular text-[34px] leading-none font-semibold tracking-[-0.03em] text-ink">{full(one, f)}</span>
            <span className="text-[13px] text-ink-2">
              {block.series[0].name !== block.title && block.series[0].name !== 'Value' ? `${block.series[0].name}, ` : ''}
              {block.x[0]}
            </span>
          </div>
        ) : asTable ? (
          <DataTable b={block} f={f} />
        ) : (
          <ChartPlot block={block} picked={picked} onPick={block.kind === 'scatter' ? undefined : setPicked} />
        )}
      </div>
      {one == null && !asTable && block.kind !== 'scatter' && (
        <Foot action={p ? <span data-nopic><Do onClick={() => void offer(askAboutPoint(block, picked!))} title="Puts a question in the message box. You send it.">Ask about {p.name}</Do></span> : undefined}>
          {p ? (
            <span className="tabular">
              <span className="font-semibold text-ink">{p.name}</span> <span className="text-ink">{p.value}</span>
              {p.more && <span className="ml-2">{p.more}</span>}
            </span>
          ) : (
            <span className="tabular">{chartReading(block) || <span data-nopic>Pick a {block.kind === 'bar' ? 'bar' : 'point'} to ask about it</span>}</span>
          )}
        </Foot>
      )}
      <Notes facts={[leftWords(block), missingWords(block), asTable ? undefined : cropped(block), ...(notes || [])]} note={block.note} />
    </Sheet>
  )
}
