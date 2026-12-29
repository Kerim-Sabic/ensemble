/** Timed delivery evidence, separate for picture and sound. Endpoints are exclusive.
 * Use 1 µs resolution for embedded times. Keep the existing millisecond label tolerance
 * only for CFR frame positions, where the provider rounds labels to three places. */
export type MediaSpan = [number, number]
/** Once a frame is matched to a source packet its endpoints are exact. */
export type MediaClock = 'picture' | 'sound' | 'presentation'
const LIMIT = 24
const us = (x: number) => Math.round(x*1e6)/1e6
export const MAX_SPAN_SECONDS = 86400

// At 44.1 kHz a millisecond can hide 44 samples. Only picture labels have a
// millisecond rounding tolerance. Sound spans retain the full packet time.
export function tolerance(kind: MediaClock): number {
  return kind === 'picture' ? 0.001 : 0.0000005
}

export function reachesEnd(kind: MediaClock, through: number, end?: number): boolean {
  return end !== undefined && through > 0 && through >= end - tolerance(kind)
}

export function spanList(raw: unknown): MediaSpan[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > LIMIT) return
  const out: MediaSpan[] = []
  let prev = 0
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 2) return
    const [a,b] = item
    if (!Number.isFinite(a) || !Number.isFinite(b) || !(a >= prev && b > a && b <= MAX_SPAN_SECONDS)) return
    // Only ever shrink a stretch when reading an over-precise persisted number.
    const left = Math.max(0, Math.ceil(a*1e6 - 1e-5)/1e6)
    const right = Math.floor(b*1e6 + 1e-5)/1e6
    if (left >= right) return
    out.push([left,right])
    prev = right
  }
  return out
}

/** Bounded union for the receipt. Dropped sections are flagged and never
 * treated as coverage. Unrelated requests cannot join across a hole. */
export function rangeSummary(spans: MediaSpan[], margin = 0): { ranges?: MediaSpan[]; more?: true } {
  const ranges: MediaSpan[] = []
  for (const [a,b] of spans.slice().sort((x,y)=>x[0]-y[0])) {
    if (!(Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b > a && b <= MAX_SPAN_SECONDS)) continue
    const last = ranges.at(-1)
    if (last && a <= last[1] + margin) last[1] = Math.max(last[1], b)
    else if (ranges.length === LIMIT) return { ranges: spanList(ranges.map(([x,y])=>[us(x),us(y)])), more: true }
    else ranges.push([a,b])
  }
  return { ranges: spanList(ranges.map(([x,y])=>[us(x),us(y)])) }
}

export function islands(timed: MediaSpan[], end: number | undefined, stream: MediaClock, start = 0): { covered: number; after?: MediaSpan[] } {
  const stop = end ?? MAX_SPAN_SECONDS
  const margin = tolerance(stream)
  // The incoming list is typically in order already. Never sort a shared input in place.
  const order = timed.slice().sort((x,y)=>x[0]-y[0])
  let through = start
  const future: MediaSpan[] = []
  for (const [left,right] of order) {
    const at = Math.max(start, left)
    const until = Math.min(stop,right)
    if (!(Number.isFinite(left) && Number.isFinite(until) && left >= 0 && at < until)) continue
    if (at <= through + margin) { through = Math.max(through,until);continue }
    const last=future.at(-1)
    if (last && at <= last[1]+margin) last[1]=Math.max(last[1],until)
    else if(future.length < LIMIT) future.push([at,until])
    else break // never infer a stretch across omitted evidence
  }
  const after=spanList(future.map(([a,b])=>[us(a),us(b)]))
  return { covered: through > start ? us(through) : 0, ...(after ? {after} : {}) }
}

/** Round a join outwards. A tenth can erase the only labels the provider
 * retained at a cut. Preserve the same overlap in either representation. */
export function earlierJoin(seconds: number, fine = false): number {
  const unit = fine ? 1000 : 10
  return Math.max(0, Math.floor((seconds + 1e-9) * unit) / unit)
}

/** Return unplaced windows with a small, outward-only overlap at their joins. Do not
 * manufacture a finite end for a source whose duration the app could not establish.
 * Drop excess evidence rather than issuing a prompt of unbounded length. */
export function missingWindows(covered: number, after: MediaSpan[] | undefined, end: number, overlap: number, fine = false, start = 0): MediaSpan[] {
  if (!Number.isFinite(end) || !(end>0)) return []
  const gaps: MediaSpan[]=[]
  let cursor=Math.max(start,covered)
  const include=(a:number,b:number) => {
    if (b<=a) return
    const begin=Math.max(start, earlierJoin(a-overlap, fine))
    const unit=fine ? 1000 : 10
    const finish=Math.min(end,Math.ceil((b+overlap-1e-9)*unit)/unit)
    const last=gaps.at(-1)
    if (last && last[1]>=begin) last[1]=Math.max(last[1],finish)
    else gaps.push([begin,finish])
  }
  for(const [a,b] of (after || []).slice(0,8)){
    if(a>=end) break
    include(cursor,a)
    cursor=Math.max(cursor,b)
  }
  include(cursor,end)
  return gaps
}
