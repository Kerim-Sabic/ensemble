// The scale under the live view's timeline. Pure, so scripts/checks/ can check it.

import type { Rest } from '@shared/worktime'

const S = 1000
const M = 60 * S
const H = 60 * M

/** Round lengths, each at most a quarter longer than the one before. */
const ROUND = [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8]
const ENDS = [20 * S, 25 * S, 30 * S, 35 * S, 40 * S, 50 * S, ...ROUND.map((r) => r * M), ...ROUND.slice(1).map((r) => r * 8 * M).filter((ms) => ms < H), ...ROUND.map((r) => r * H), 10 * H, 12 * H, 14 * H, 16 * H, 20 * H, 24 * H]
const STEPS = [5 * S, 10 * S, 15 * S, 30 * S, M, 2 * M, 5 * M, 10 * M, 15 * M, 30 * M, H, 2 * H, 4 * H, 6 * H, 12 * H, 24 * H]

/** How long the scale is while work is still going on: a little longer than so far, and the same for a while, so it does not creep. */
export function roomFor(elapsed: number): number {
  const need = elapsed * 1.03 + S
  return ENDS.find((e) => e >= need) ?? Math.ceil(need / (6 * H)) * 6 * H
}

/** "0:42", "12:05", "1:03:20". */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const two = (n: number): string => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** How long a rest was, short enough for the little room under it. */
export function restWords(ms: number): string {
  if (ms < 60 * S) return `${Math.round(ms / S)} s`
  if (ms < 99.5 * M) return `${Math.round(ms / M)} min`
  return ms < 48 * H ? `${Math.round(ms / H)} h` : `${Math.round(ms / (24 * H))} days`
}

export interface Piece {
  from: number
  to: number
  x0: number
  x1: number
  /** Nobody worked here: a narrow strip, however long it was. */
  rest?: Rest
}

export interface Scale {
  from: number
  to: number
  width: number
  pieces: Piece[]
  /** Pixels to a millisecond of work. */
  k: number
  x(ts: number): number
  at(x: number): number
}

const FOLD = 46

/** Time laid out over a width. Long stretches in which nobody worked are folded, so the room goes to the work. */
export function scaleOf(from: number, to: number, width: number, rests: Rest[] = []): Scale {
  const span = Math.max(1, to - from)
  const long = rests.map((r) => ({ ...r, from: Math.max(from, r.from), to: Math.min(to, r.to) })).filter((r) => r.to > r.from)
  let folded: Rest[] = []
  let fold = FOLD
  let k = width / span
  // A rest that is folded leaves more room for everything else, in which another may turn out to be too long.
  for (;;) {
    const more = long.filter((r) => (r.to - r.from) * k > fold * 1.6)
    if (more.length <= folded.length) break
    const left = span - more.reduce((ms, r) => ms + r.to - r.from, 0)
    if (left < span * 0.001) break
    folded = more
    fold = Math.min(FOLD, (0.4 * width) / folded.length)
    k = (width - folded.length * fold) / left
  }
  const pieces: Piece[] = []
  let at = from
  let px = 0
  const add = (end: number, w: number, rest?: Rest): void => {
    if (end <= at) return
    pieces.push({ from: at, to: end, x0: px, x1: px + w, ...(rest ? { rest } : {}) })
    at = end
    px += w
  }
  for (const r of folded) {
    add(r.from, (r.from - at) * k)
    add(r.to, fold, r)
  }
  add(to > from ? to : from + 1, (from + span - at) * k)
  const find = (test: (p: Piece) => boolean): Piece => pieces.find(test) || pieces[pieces.length - 1]
  return {
    from, to, width, pieces, k,
    x: (ts) => {
      const p = find((q) => ts < q.to)
      return p.x0 + ((ts - p.from) / (p.to - p.from)) * (p.x1 - p.x0)
    },
    at: (x) => {
      const p = find((q) => x < q.x1)
      return p.x1 > p.x0 ? p.from + ((x - p.x0) / (p.x1 - p.x0)) * (p.to - p.from) : p.from
    },
  }
}

/** The same while the work goes on: up to a little after now. */
export function liveScale(from: number, now: number, width: number, rests: Rest[] = []): Scale {
  const worked = Math.max(0, now - from - rests.reduce((ms, r) => ms + r.to - r.from, 0))
  return scaleOf(from, now + roomFor(worked) - worked, width, rests)
}

/** Moments worth a mark, at least `apart` pixels from one another, and none where the length of a rest is written. */
export function marksOf(scale: Scale, apart = 84): { t: number; x: number }[] {
  if (scale.to <= scale.from || scale.width <= 0) return []
  const step = STEPS.find((s) => s * scale.k >= apart) ?? STEPS[STEPS.length - 1]
  const out: { t: number; x: number }[] = []
  const folds = scale.pieces.filter((p) => p.rest).map((p) => (p.x0 + p.x1) / 2)
  for (const p of scale.pieces) {
    if (p.rest) continue
    for (let t = Math.ceil((p.from - scale.from) / step) * step; t <= p.to - scale.from; t += step) {
      const x = scale.x(scale.from + t)
      if (folds.some((f) => Math.abs(f - x) < 44) || (out.length && x - out[out.length - 1].x < apart * 0.7)) continue
      out.push({ t, x })
    }
  }
  return out
}
