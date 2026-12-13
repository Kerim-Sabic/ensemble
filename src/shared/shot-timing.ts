// The planned shots against a measured cut: where the plan puts each cut, where the scan found one, how
// far apart they are, which planned cuts are missing and which measured cuts the plan never asked for.
// Measurements only: nothing here judges the film, and a stretch the scan did not cover is said to be
// unmeasured, never missing. Pure and deterministic; scripts/checks/studio63.ts holds it.

import type { FilmScan } from './film-scan'

/** A shot as the plan has it: frames from and to, its name, and how it is entered. */
export interface PlanShot {
  from: number
  to: number
  name: string
  cut: { kind: 'fade' | 'open' | 'cut' | 'match' | 'carried' | 'dissolve'; frames: number }
}

export interface PlannedCut {
  /** Seconds from the start. */
  at: number
  /** The shot this cut leads into, counted from 1. */
  shot: number
  name: string
  /** A hard cut a scan can see; a dissolve or a carried move may not register as a cut at all. */
  hard: boolean
}

export type CutStatus = 'on' | 'early' | 'late' | 'missed' | 'soft' | 'unmeasured'

export interface CutMatch {
  planned: PlannedCut
  /** The measured cut matched to it, in seconds. */
  actual?: number
  /** actual − planned, in seconds. */
  drift?: number
  status: CutStatus
}

export interface ShotTiming {
  matches: CutMatch[]
  /** Measured cuts the plan has no cut for, in seconds. */
  extra: number[]
  /** How far the measurements reach: the whole cut, or less when the scan was partial or its list cut short. */
  measuredUntil: number
  partial: boolean
  /** Planned length against measured length, in seconds (positive: the cut runs longer). */
  lengthDrift: number
  /** Within this, a cut is on time: two frames of the plan's rate, at least 0.05 s. */
  tolerance: number
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const r2 = (x: number): number => Math.round(x * 100) / 100

/** The cuts the plan asks for: one into every shot after the first. */
export function plannedCuts(shots: PlanShot[], fps: number): PlannedCut[] {
  if (!(fps > 0)) return []
  return shots.slice(1).map((s, i) => ({ at: r2(s.from / fps), shot: i + 2, name: s.name, hard: s.cut.kind === 'cut' || s.cut.kind === 'match' }))
}

/**
 * Each planned cut takes the nearest measured cut, in order, within a window that never reaches halfway
 * into a neighbouring planned cut (and at most a second). What is left over on the measured side is extra.
 */
export function shotTiming(shots: PlanShot[], fps: number, scan: Pick<FilmScan, 'duration' | 'moments' | 'cuts' | 'partial'>): ShotTiming {
  const planned = plannedCuts(shots, fps)
  const tolerance = Math.max(0.05, r2(2 / (fps > 0 ? fps : 30)))
  const measured = (Array.isArray(scan.moments) ? scan.moments : []).filter((m) => m?.kind === 'cut' && finite(m.at) && m.at >= 0).map((m) => m.at).sort((a, b) => a - b)
  const duration = finite(scan.duration) && scan.duration > 0 ? scan.duration : 0
  // The list of cuts may stop short of the file (a partial scan, or more cuts than it kept): beyond its last
  // measured moment nothing can be said.
  const truncated = !!scan.partial || (finite(scan.cuts) && scan.cuts > measured.length)
  const lastMoment = Math.max(0, ...(Array.isArray(scan.moments) ? scan.moments : []).map((m) => (finite(m?.end) ? m.end : finite(m?.at) ? m.at : 0)))
  const measuredUntil = truncated ? Math.min(duration || lastMoment, lastMoment) : duration
  const planLength = shots.length && fps > 0 ? shots[shots.length - 1].to / fps : 0
  const used = new Set<number>()
  let floor = -1
  const matches: CutMatch[] = planned.map((p, i) => {
    const prev = planned[i - 1]?.at ?? 0
    const next = planned[i + 1]?.at ?? (planLength || p.at + 2)
    const window = Math.min(1, (p.at - prev) / 2, (next - p.at) / 2)
    let best = -1
    for (let k = 0; k < measured.length; k++) {
      if (used.has(k) || k <= floor) continue
      const d = Math.abs(measured[k] - p.at)
      if (d <= window + 1e-9 && (best < 0 || d < Math.abs(measured[best] - p.at))) best = k
    }
    if (best >= 0) {
      used.add(best)
      floor = best
      const drift = r2(measured[best] - p.at)
      return { planned: p, actual: measured[best], drift, status: Math.abs(drift) <= tolerance ? 'on' : drift < 0 ? 'early' : 'late' }
    }
    if (p.at > measuredUntil + 1e-9) return { planned: p, status: 'unmeasured' }
    return { planned: p, status: p.hard ? 'missed' : 'soft' }
  })
  const extra = measured.filter((_, k) => !used.has(k))
  return { matches, extra, measuredUntil: r2(measuredUntil), partial: truncated, lengthDrift: planLength && duration ? r2(duration - planLength) : 0, tolerance }
}

/** mm:ss.s, the way an editor reads a timeline. */
export function clock(t: number): string {
  const s = Math.round(Math.max(0, t) * 10) / 10
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`
}

const secs = (x: number): string => `${Math.abs(x).toFixed(2)} s`

/** One line per finding, for the list and the draft. */
export function findingLine(m: CutMatch): string {
  const into = `the cut into shot ${m.planned.shot} (${m.planned.name})`
  switch (m.status) {
    case 'early':
      return `${clock(m.actual!)}: ${into} comes ${secs(m.drift!)} early; the plan has it at ${clock(m.planned.at)}.`
    case 'late':
      return `${clock(m.actual!)}: ${into} comes ${secs(m.drift!)} late; the plan has it at ${clock(m.planned.at)}.`
    case 'missed':
      return `${clock(m.planned.at)}: no cut was measured where the plan cuts into shot ${m.planned.shot} (${m.planned.name}).`
    default:
      return ''
  }
}
export const extraLine = (at: number): string => `${clock(at)}: a cut the plan does not have.`

/** The counts in one line: "4 of 5 cuts on time · 1 late · 1 extra". */
export function timingLine(t: ShotTiming): string {
  const n = (s: CutStatus): number => t.matches.filter((m) => m.status === s).length
  const judged = t.matches.filter((m) => m.status !== 'unmeasured' && m.status !== 'soft').length
  const parts = [judged ? `${n('on')} of ${judged} cuts on time` : 'No planned cuts to compare']
  if (n('early')) parts.push(`${n('early')} early`)
  if (n('late')) parts.push(`${n('late')} late`)
  if (n('missed')) parts.push(`${n('missed')} undetected`)
  if (t.extra.length) parts.push(`${t.extra.length} extra`)
  if (n('unmeasured')) parts.push(`${n('unmeasured')} not measured`)
  return parts.join(' · ')
}

/** The findings worth fixing, in time order: off-time, missed and extra cuts. Soft transitions are not findings. */
export function findings(t: ShotTiming): { at: number; line: string; kind: 'early' | 'late' | 'missed' | 'extra' }[] {
  const out: { at: number; line: string; kind: 'early' | 'late' | 'missed' | 'extra' }[] = []
  for (const m of t.matches) if (m.status === 'early' || m.status === 'late' || m.status === 'missed') out.push({ at: m.actual ?? m.planned.at, line: findingLine(m), kind: m.status })
  for (const at of t.extra) if (at <= t.measuredUntil + 1e-9) out.push({ at, line: extraLine(at), kind: 'extra' })
  return out.sort((a, b) => a.at - b.at)
}

/** A short draft from the measured findings only, capped; empty when nothing needs fixing. */
export function timingDraft(t: ShotTiming, max = 8): string {
  const f = findings(t)
  if (!f.length) return ''
  const lines = f.slice(0, max).map((x) => '- ' + x.line)
  if (f.length > max) lines.push(`- And ${f.length - max} more timing findings.`)
  const tail = t.partial ? [`Only the first ${clock(t.measuredUntil)} was measured; check the rest by eye.`] : []
  return ['Align the cuts with the shot plan, in a copy. Verify each finding against playback first. Leave intentional transitions and everything else as they are.', ...lines, ...tail].join('\n')
}
