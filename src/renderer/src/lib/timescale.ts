// The scale under the live view's timeline. Pure, so scripts/checks/ can check it.

const S = 1000
const M = 60 * S
const H = 60 * M

const ENDS = [30 * S, M, 2 * M, 3 * M, 5 * M, 8 * M, 12 * M, 20 * M, 30 * M, 45 * M, H, 1.5 * H, 2 * H, 3 * H, 4 * H, 6 * H, 8 * H, 12 * H, 18 * H, 24 * H, 36 * H, 48 * H]
const STEPS = [5 * S, 10 * S, 15 * S, 30 * S, M, 2 * M, 5 * M, 10 * M, 15 * M, 30 * M, H, 2 * H, 4 * H, 6 * H, 12 * H, 24 * H]

/** How long the scale is while work is still going on: a little longer than so far, and the same for a while, so it does not creep. */
export function roomFor(elapsed: number): number {
  return ENDS.find((e) => e >= elapsed * 1.06) ?? Math.ceil((elapsed * 1.06) / (24 * H)) * 24 * H
}

/** "0:42", "12:05", "1:03:20". */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const two = (n: number): string => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** Moments worth a mark, at least `apart` pixels from one another. */
export function ticksOf(span: number, width: number, apart = 84): number[] {
  if (span <= 0 || width <= 0) return []
  const step = STEPS.find((s) => (s / span) * width >= apart) ?? STEPS[STEPS.length - 1]
  const out: number[] = []
  for (let t = 0; t <= span; t += step) out.push(t)
  return out
}
