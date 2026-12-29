import type { CutProbe, CutTiming } from '@shared/studio-inspection'
import type { MediaSpan } from '@shared/media-intervals'

export type Cut = Extract<CutProbe, { ok: true }>
export type Range = MediaSpan
export type Playback = { sha256: string; by: string; span: Range; at: number; stoppedAt: number; rate: 1; muted: false; dropped: 0 }
export interface Observation {
  by: string
  at: number
  span: Range
  picture: string
  sound: string
  paired?: { cue: string; playback: Playback }
}
export type Decision = { by: string; at: number; verdict: 'accept' | 'needs changes' | 'unverified'; reason: string }
export type Inspection = { sha256: string; observations: Observation[]; decision?: Decision }

const digest = /^[a-f0-9]{64}$/
const text = (s: unknown, max = 1000): s is string => typeof s === 'string' && s.length <= max && !!s.trim()
const identified = (v: Observation | Decision) => !!v && text(v.by, 80) && Number.isSafeInteger(v.at) && v.at > 0
export const seconds = (t: number): number => Math.round(t * 1e6) / 1e6
export const exactTime = (t: number): string => seconds(t).toFixed(6).replace(/0{1,3}$/, '')
export const rangeLabel = ([start, end]: Range): string => exactTime(start) + '–' + exactTime(end) + ' s'

export function validRange(span: Range, duration: number): boolean {
  return Array.isArray(span) && span.length === 2 && span.every(Number.isFinite) &&
    span[0] >= 0 && seconds(span[0]) < seconds(span[1]) && seconds(span[1]) <= seconds(duration)
}

/** Last source frame beginning at or before t. An interval inside a held frame includes that frame. */
export function frameIndex(frames: Range[], t: number): number {
  let lo = 0, hi = frames.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (frames[mid][0] <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export function frameStep(frames: Range[], t: number, direction: -1 | 1): number | undefined {
  const i = frameIndex(frames, t)
  const n = direction === -1 && i >= 0 && t >= frames[i][1] ? i : i + direction
  const frame = frames[n]
  // Target the interior. Seeking to a boundary rounded by the player can show its predecessor.
  return frame && (frame[0] + frame[1]) / 2
}

export function selectedFrames(frames: Range[], span: Range): { first: number; count: number } | undefined {
  const i = Math.max(0, frameIndex(frames, span[0]))
  const first = frames[i]?.[1] <= span[0] ? i + 1 : i
  const j = frameIndex(frames, span[1])
  const last = frames[j]?.[0] === span[1] ? j - 1 : j
  if (last < first || !validRange(span, Infinity)) return
  return { first: frames[first][0], count: last + 1 - first }
}

export function overlaps(a: Range, b: Range): boolean {
  return a[0] < b[1] && b[0] < a[1]
}

export function tracks(cut: CutTiming | undefined, duration: number) {
  const picture: Range = [cut?.videoStart ?? 0, cut?.videoEnd ?? duration]
  const sound: Range | undefined = cut?.hasAudio === false ? undefined : [cut?.audioStart ?? 0, cut?.audioEnd ?? duration]
  const paired: Range | undefined = sound && overlaps(picture, sound)
    ? [Math.max(picture[0], sound[0]), Math.min(picture[1], sound[1])] : undefined
  return { picture, sound, paired }
}

/** No fps tolerance or rounding outwards. Keep a missing final sample and real holes visible. */
export function uncovered(track: Range | undefined, spans: Range[]): Range[] {
  if (!track) return []
  let at = seconds(track[0])
  const end = seconds(track[1])
  const gaps: Range[] = []
  for (const [a, b] of spans.slice().sort((x, y) => x[0] - y[0])) {
    if (seconds(a) >= end) break
    if (seconds(a) > at) gaps.push([at, seconds(a)])
    at = Math.max(at, seconds(b))
    if (at >= end) break
  }
  if (at < end) gaps.push([at, end])
  return gaps
}

export function sameRange(a: Range, b: Range): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

export function matchesPlayback(pass: Playback | undefined, sha256: string, span: Range, by: string): pass is Playback {
  return !!pass && pass.sha256 === sha256 && text(pass.by, 80) && pass.by === by.trim() &&
    pass.muted === false && pass.rate === 1 && pass.dropped === 0 &&
    Number.isSafeInteger(pass.at) && pass.at > 0 && validRange(pass.span, Infinity) &&
    sameRange(pass.span, span) && Number.isFinite(pass.stoppedAt) && pass.stoppedAt >= span[1]
}

function validObservation(o: Observation, sha256: string): boolean {
  return identified(o) && validRange(o.span, Infinity) && (o.picture === '' || text(o.picture)) &&
    (o.sound === '' || text(o.sound)) && !!(o.picture || o.sound) && (o.paired === undefined ||
      (!!o.picture && !!o.sound && !!o.paired && text(o.paired.cue) && matchesPlayback(o.paired.playback, sha256, o.span, o.by)))
}

function validDecision(d: Decision): boolean {
  return identified(d) && text(d.reason) && ['accept', 'needs changes', 'unverified'].includes(d.verdict)
}

/** Stored beside the original notes under the existing chat + path key. A new export gets a new record. */
export function readInspections(raw: string | null): Inspection[] {
  try {
    const data = JSON.parse(raw || '{}').inspections
    if (!Array.isArray(data)) return []
    return data.filter((r: Inspection) => r && typeof r.sha256 === 'string' && digest.test(r.sha256) &&
      Array.isArray(r.observations) && r.observations.every(o => validObservation(o, r.sha256)) &&
      (r.decision === undefined || validDecision(r.decision)))
  } catch { return [] }
}

export function sameCut(cut: Cut, latest: CutProbe): boolean {
  return latest.ok && digest.test(cut.sha256) && latest.sha256 === cut.sha256 && latest.revision === cut.revision
}

function fits(o: Observation, cut: Cut, duration: number): boolean {
  if (!validObservation(o, cut.sha256) || !validRange(o.span, duration)) return false
  const { picture, sound, paired } = tracks(cut.timing, duration)
  if (o.picture && !overlaps(picture, o.span)) return false
  if (o.sound && (!sound || !overlaps(sound, o.span))) return false
  return !o.paired || (!!cut.timing?.hasAudio && !!paired && overlaps(paired, o.span))
}

export function gaps(record: Inspection, by: string, cut: Cut, duration: number) {
  const ranges = tracks(cut.timing, duration)
  const mine = record.sha256 === cut.sha256 ? record.observations.filter(o =>
    o.by === by.trim() && fits(o, cut, duration)) : []
  const picture = uncovered(ranges.picture, mine.filter(o => o.picture).map(o => o.span))
  const sound = uncovered(ranges.sound, mine.filter(o => o.sound).map(o => o.span))
  const paired = uncovered(ranges.paired, mine.filter(o => o.paired).map(o => o.span))
  const known = !!cut.timing && Number.isFinite(duration) && duration > 0 && validRange(ranges.picture, duration) &&
    (!ranges.sound || validRange(ranges.sound, duration))
  return { picture, sound, paired, complete: known && !!mine.length && !picture.length && !sound.length && !paired.length }
}

/** Recheck even on restore. A technical pass cannot supply an observation, a reviewer or a verdict. */
export function decisionFor(record: Inspection, cut: Cut, duration: number): Decision | undefined {
  const d = record.decision
  if (!d || !validDecision(d) || record.sha256 !== cut.sha256) return
  if (d.verdict === 'accept' && !gaps(record, d.by, cut, duration).complete) return
  return d
}

export function observe(record: Inspection, o: Observation, cut: Cut, duration: number): Inspection | undefined {
  if (record.sha256 !== cut.sha256 || !fits(o, cut, duration)) return
  // A new observation reopens acceptance. Keep an outstanding request for changes visible.
  return { ...record, observations: [...record.observations, o], decision: record.decision?.verdict === 'accept' ? undefined : record.decision }
}
