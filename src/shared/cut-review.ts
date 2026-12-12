// Comparing two measured cuts of a film after a person chose one blind. From the measurements alone
// (src/shared/film-scan.ts), it gives short, ranked technical observations and a timestamped brief
// an editing agent can work from. It never judges creative quality: the person's choice stands, and
// the brief fixes measured problems in the chosen cut without undoing what was chosen.
//
// Pure and deterministic: the same two scans always give the same words. Nothing from the files'
// names, paths or the scanner's warning texts is repeated; only numbers and fixed sentences.
import type { FilmMoment, FilmScan } from './film-scan'

export interface CutReview {
  observations: string[]
  draft: string
}

/** Bounds on what comes out. */
export const MAX_OBSERVATIONS = 10
export const MAX_FIXES = 8
export const MAX_DRAFT = 2600
const MAX_MOMENTS = 500
/** Timing differences smaller than this are noise. */
const TIME_NOISE = 0.1
/** A black stretch this short is a flash frame. */
const FLASH = 0.12
/** At or above this sample peak the sound is clipping; above the second it has too little headroom. */
const CLIP_DB = -0.1
const HEADROOM_DB = -1

type Kind = FilmMoment['kind']
interface Span {
  kind: Kind
  at: number
  end: number
}

const finite = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const pos = (v: unknown): number => Math.max(0, finite(v) ?? 0)
const r2 = (x: number): number => Math.round(x * 100) / 100

/** mm:ss.s, the way an editor reads a timeline. */
export function clock(t: number): string {
  const s = Math.max(0, t)
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  return `${String(m).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`
}
const span = (s: Span): string => (s.end - s.at >= TIME_NOISE ? `${clock(s.at)}–${clock(s.end)} (${r2(s.end - s.at)} s)` : clock(s.at))
const list = (xs: Span[], n = 3): string => xs.slice(0, n).map(span).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '')

/** A scan with every number made safe: no NaN, no negative times, moments sorted and bounded. */
interface Clean {
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  peakDb?: number
  loudnessLufs?: number
  partial: boolean
  cuts: number[]
  spans: Span[]
}

function clean(s: FilmScan): Clean {
  const duration = pos(s?.duration)
  const moments = (Array.isArray(s?.moments) ? s.moments : []).slice(0, MAX_MOMENTS)
  const spans: Span[] = []
  const cuts: number[] = []
  for (const m of moments) {
    const at = finite(m?.at)
    if (at === undefined || at < 0 || !['cut', 'black', 'freeze', 'silence'].includes(m?.kind)) continue
    if (m.kind === 'cut') {
      cuts.push(at)
      continue
    }
    const end = Math.max(at, finite(m.end) ?? at)
    spans.push({ kind: m.kind, at, end: duration ? Math.min(end, duration) : end })
  }
  cuts.sort((a, b) => a - b)
  spans.sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind))
  return {
    duration,
    width: Math.round(pos(s?.width)),
    height: Math.round(pos(s?.height)),
    fps: pos(s?.fps),
    hasAudio: s?.hasAudio === true,
    peakDb: finite(s?.peakDb),
    loudnessLufs: finite(s?.loudnessLufs),
    // A capped moment list is incomplete too.
    partial: s?.partial === true || (finite(s?.cuts) ?? 0) > cuts.length || moments.length < (Array.isArray(s?.moments) ? s.moments.length : 0),
    cuts,
    spans,
  }
}

/** Whether a span lies within the film, not at its very start or end (fades in and out are left alone). */
const inner = (x: Span, d: number): boolean => x.at > 0.25 && (!d || x.end < d - 0.25)

/** Problems the measurements show in one cut, each as a span of time. */
function problems(c: Clean): { flashes: Span[]; blacks: Span[]; freezes: Span[]; silences: Span[] } {
  const d = c.duration
  return {
    flashes: c.spans.filter((x) => x.kind === 'black' && x.end - x.at <= FLASH && inner(x, d)),
    blacks: c.spans.filter((x) => x.kind === 'black' && x.end - x.at > FLASH && inner(x, d) && x.end - x.at >= 0.4),
    freezes: c.spans.filter((x) => x.kind === 'freeze' && x.end - x.at >= 1 && inner(x, d)),
    silences: c.spans.filter((x) => x.kind === 'silence' && x.end - x.at >= 0.5 && inner(x, d)),
  }
}

/** A problem the other cut does not have at about the same point of the film: new in this one. */
function isNew(x: Span, other: Span[], a: Clean, b: Clean): boolean {
  // Compare by place in the film when the lengths differ, so a cut that is a little longer still lines up.
  const scale = a.duration && b.duration ? b.duration / a.duration : 1
  const tol = Math.max(0.5, 0.02 * Math.max(a.duration, b.duration))
  return !other.some((y) => y.kind === x.kind && Math.abs(y.at - x.at * scale) <= tol)
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((p, q) => p - q)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0
}
/** Shot lengths from the cuts: the gaps between them, the film's start and end included. */
const shots = (c: Clean): number[] => {
  const pts = [0, ...c.cuts.filter((t) => t > TIME_NOISE && (!c.duration || t < c.duration - TIME_NOISE)), c.duration].filter((t, i, a) => i === 0 || t - a[i - 1] > TIME_NOISE)
  return pts.slice(1).map((t, i) => t - pts[i])
}
const orient = (c: Clean): string => (!c.width || !c.height ? 'unknown' : c.width > c.height ? 'landscape' : c.width < c.height ? 'portrait' : 'square')

interface Item {
  rank: number
  note: string
  fix?: string
}

/**
 * Observations about the chosen cut against the other one, most important first, and a brief for
 * an editing agent to make a better version of the chosen cut. Measurements only.
 */
export function reviewCuts(preferred: FilmScan, other: FilmScan): CutReview {
  const p = clean(preferred)
  const o = clean(other)
  const pp = problems(p)
  const op = problems(o)
  const items: Item[] = []
  const add = (rank: number, note: string, fix?: string): void => void items.push({ rank, note, fix })
  const newer = (xs: Span[], ys: Span[]): Span[] => xs.filter((x) => isNew(x, ys, p, o))
  const tag = (xs: Span[], ys: Span[]): string => {
    const n = newer(xs, ys).length
    return n === xs.length ? ' The other cut does not have this.' : n ? ` ${n} of these are not in the other cut.` : ' The other cut has the same.'
  }

  if (!p.duration || (!p.width && !p.height)) add(0, 'The chosen cut could not be measured fully (no length or picture size), so these notes are limited.')
  if (p.partial || o.partial) add(0, `Measurements are incomplete for ${p.partial && o.partial ? 'both cuts' : p.partial ? 'the chosen cut' : 'the other cut'}: what follows may miss problems later in the film.`)

  // Sound first: it is the problem a viewer notices fastest.
  if (!p.hasAudio && o.hasAudio) add(1, 'The chosen cut has no sound track; the other cut has one.', 'Add the sound track: the chosen cut has none. Use the same mix the other cut uses unless the brief says otherwise, and keep it in sync with the picture.')
  else if (!p.hasAudio) add(3, 'Neither cut has a sound track.')
  if (p.hasAudio && p.peakDb !== undefined && p.peakDb >= CLIP_DB) add(1, `The sound peaks at ${r2(p.peakDb)} dB: check for clipping.${o.peakDb !== undefined && o.peakDb < CLIP_DB ? ` The other cut peaks at ${r2(o.peakDb)} dB.` : ''}`, `Bring the sound's peak to ${HEADROOM_DB} dB or lower without changing the mix balance; it now peaks at ${r2(p.peakDb)} dB.`)
  else if (p.hasAudio && p.peakDb !== undefined && p.peakDb > HEADROOM_DB) add(4, `The sound peaks at ${r2(p.peakDb)} dB: less than 1 dB of headroom.`, `Leave at least 1 dB of headroom: the peak is ${r2(p.peakDb)} dB.`)
  if (pp.silences.length) add(2, `Silence inside the chosen cut: ${list(pp.silences)}.${tag(pp.silences, op.silences)}`, `Fill or tighten the silence at ${list(pp.silences, MAX_FIXES)}: if it is not meant as a pause, carry music or room tone through it, or close the gap.`)

  // Picture.
  if (pp.flashes.length) add(2, `Single black flash frames: ${list(pp.flashes)}.${tag(pp.flashes, op.flashes)}`, `Check the black flash frames at ${list(pp.flashes, MAX_FIXES)}. Close accidental gaps and preserve intentional flashes.`)
  if (pp.blacks.length) add(3, `Black inside the chosen cut: ${list(pp.blacks)}.${tag(pp.blacks, op.blacks)}`, `Check the black at ${list(pp.blacks, MAX_FIXES)}: keep it only if it is a deliberate beat; otherwise close the gap.`)
  if (pp.freezes.length) add(3, `The picture is still for a second or more: ${list(pp.freezes)}.${tag(pp.freezes, op.freezes)}`, `Check the still picture at ${list(pp.freezes, MAX_FIXES)}: a held frame is fine if intended; if not, add motion or cut it shorter.`)
  if (p.width && o.width && orient(p) !== orient(o)) add(2, `The chosen cut is ${orient(p)} (${p.width}×${p.height}); the other is ${orient(o)} (${o.width}×${o.height}).`)
  else if (p.width && o.width && p.width * p.height < o.width * o.height * 0.9) add(3, `The chosen cut is smaller: ${p.width}×${p.height} against ${o.width}×${o.height}.`, `Export at the size the brief asks for; the chosen cut is ${p.width}×${p.height}, the other ${o.width}×${o.height}.`)
  if (p.fps && o.fps && Math.abs(p.fps - o.fps) > 0.5) add(4, `Frame rates differ: ${r2(p.fps)} fps in the chosen cut, ${r2(o.fps)} fps in the other.`)

  // Length and rhythm: stated as measurements, never as better or worse.
  const dd = p.duration - o.duration
  if (p.duration && o.duration && Math.abs(dd) > Math.max(0.5, 0.03 * o.duration)) add(4, `The chosen cut is ${r2(Math.abs(dd))} s ${dd > 0 ? 'longer' : 'shorter'} (${r2(p.duration)} s against ${r2(o.duration)} s).`)
  const ps = shots(p)
  const os = shots(o)
  if (p.cuts.length || o.cuts.length) add(5, `Cuts: ${p.cuts.length} in the chosen cut (median shot ${r2(median(ps))} s), ${o.cuts.length} in the other (median shot ${r2(median(os))} s).`)
  if (p.hasAudio && o.hasAudio && p.loudnessLufs !== undefined && o.loudnessLufs !== undefined && Math.abs(p.loudnessLufs - o.loudnessLufs) >= 2) add(5, `Loudness differs: ${r2(p.loudnessLufs)} LUFS in the chosen cut, ${r2(o.loudnessLufs)} LUFS in the other. If the brief names a loudness target, match it.`)

  // What the chosen cut already does better: keep it.
  const keep: string[] = []
  if (!p.partial && op.flashes.length && !pp.flashes.length) keep.push('no black flash frames')
  if (!p.partial && op.silences.length > pp.silences.length) keep.push('fewer silent gaps')
  if (o.hasAudio && o.peakDb !== undefined && o.peakDb >= CLIP_DB && p.hasAudio && p.peakDb !== undefined && p.peakDb < CLIP_DB && !p.partial) keep.push('more peak headroom')
  if (!p.partial && op.freezes.length > pp.freezes.length) keep.push('fewer still stretches')
  if (keep.length) add(6, `Keep: the chosen cut has ${keep.join(', ')}, where the other cut does not.`)
  if (!p.partial && p.width && p.duration && !items.some((i) => i.fix)) add(7, 'No technical problem was measured in the chosen cut.')

  items.sort((a, b) => a.rank - b.rank)
  const observations = items.slice(0, MAX_OBSERVATIONS).map((i) => (i.note.length > 220 ? `${i.note.slice(0, 219)}…` : i.note))
  const fixes = items.filter((i) => i.fix).slice(0, MAX_FIXES)

  const lines = [
    'Revise the chosen cut. The viewer preferred it in a blind comparison: keep its story, order, pacing and look, and change only what the fixes below need.',
    'Rules: leave both original files unchanged; make the new version as a separate file. When done, scan the new version, compare it with the chosen cut and check it against the original brief. If it does not measurably fix these points without new problems (silence, clipping, black frames, still pictures, a changed length or size), keep the chosen cut and say so.',
  ]
  if (p.partial || o.partial) lines.push('The measurements were incomplete: scan the whole new version before trusting it.')
  if (fixes.length) {
    lines.push('Fix, most important first:')
    fixes.forEach((f, i) => lines.push(`${i + 1}. ${f.fix}`))
  } else if (p.partial || !p.width || !p.duration) lines.push('Complete the scan before deciding what needs revision.')
  else lines.push('No measured problem needs fixing. Make no change unless the brief asks for one, and say so.')
  if (keep.length) lines.push(`Keep what already works: ${keep.join(', ')}.`)
  lines.push('Report: what you changed at which timestamps, the new measurements, and anything you could not fix. Do not describe the result as better than the measurements show.')
  let draft = lines.join('\n')
  if (draft.length > MAX_DRAFT) draft = `${draft.slice(0, MAX_DRAFT - 1)}…`
  return { observations, draft }
}
