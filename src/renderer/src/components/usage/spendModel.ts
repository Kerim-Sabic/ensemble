// Words and figures for the Spend page. The sums themselves are investors' (src/shared/spend.ts, the
// usageSpend() report); this file only says them calmly, the same way everywhere on the page.
import type { SpendModelPrice, SpendPeriod, SpendReport } from '@shared/spend-types'

/** $1,234 · $123 · $12.40 · $0.42 · under $0.01 · $0. No cents once a figure is in the hundreds. */
export function usd(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '$0'
  if (v < 0.01) return 'under $0.01'
  if (v >= 100) return '$' + Math.round(v).toLocaleString('en-US')
  return '$' + v.toFixed(2).replace(/\.00$/, '')
}

/** 1.2B · 3.4M · 56k · 789. */
export function tokens(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0'
  if (v >= 1e9) return (v / 1e9).toFixed(v >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B'
  if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
  if (v >= 1e3) return Math.round(v / 1e3) + 'k'
  return String(Math.round(v))
}

/** A price per million tokens: $0.20 · $15 · $0.01 · — when the page lists none. */
export const perMillion = (v: number | undefined): string => (v === undefined ? '—' : '$' + (v >= 10 || Number.isInteger(v) ? String(v) : v < 0.1 ? v.toFixed(3).replace(/0$/, '') : v.toFixed(2)))

/** "4.4×", or null when either side is unknown or zero. */
export function ratio(api: number | null | undefined, plans: number | null | undefined): string | null {
  if (!api || !plans || !(api > 0) || !(plans > 0)) return null
  const r = api / plans
  return r >= 10 ? `${Math.round(r)}×` : `${r.toFixed(1).replace(/\.0$/, '')}×`
}

/** A model's list price in one line: "In $4 · cache write $5 (1 h $8) · cache read $0.20 · out $20 per million". */
export function priceLine(p: SpendModelPrice): string {
  const parts = [`in ${perMillion(p.input)}`]
  if (p.cacheWrite !== undefined) parts.push(`cache write ${perMillion(p.cacheWrite)}${p.cacheWriteLong !== undefined ? ` (1 h ${perMillion(p.cacheWriteLong)})` : ''}`)
  if (p.cacheRead !== undefined) parts.push(`cache read ${perMillion(p.cacheRead)}`)
  parts.push(`out ${perMillion(p.output)}`)
  return parts.join(' · ') + ' per million tokens'
}

/** "platform.claude.com" from a page address, for "source, read 2026-12-10". */
export const host = (url: string): string => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

export type Grain = 'day' | 'week' | 'month'

/** The bars for the chart at the chosen grain: label, dollars, and the part that is earlier history. */
export function bars(report: SpendReport, grain: Grain): { label: string; usd: number; historyUsd: number; byAccount?: Record<string, number>; start: number }[] {
  if (grain === 'day') {
    const many = report.perDay.length > 10
    return report.perDay.map((d) => ({ start: d.day, label: new Date(d.day).toLocaleDateString([], many ? { month: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric' }), usd: d.usd, historyUsd: d.historyUsd, byAccount: d.byAccount }))
  }
  const list: SpendPeriod[] = grain === 'week' ? report.perWeek : report.perMonth
  return list.map((p) => ({ start: p.start, label: grain === 'week' ? p.label.replace(/^Week of /, '') : p.label, usd: p.usd, historyUsd: p.historyUsd }))
}

/** The one sentence at the top: what the plans cost against the same work on the API. */
export function plansSentence(r: SpendReport): { plans: string; api: string; ratio: string | null; unknown: string | null } {
  const p = r.plans
  const apiMonth = p.projectedApiUsd ?? p.thisMonthApiUsd
  const unknown = p.unknown.length ? `${p.unknown.length === 1 ? p.unknown[0] + ' has' : `${p.unknown.length} accounts have`} no plan price yet` : null
  return {
    plans: p.monthlyUsd > 0 ? `${usd(p.monthlyUsd)} a month` : 'not known yet',
    api: `${usd(apiMonth)} ${p.projectedApiUsd !== null ? 'this month at this pace' : 'this month so far'}`,
    ratio: ratio(apiMonth, p.monthlyUsd),
    unknown,
  }
}
