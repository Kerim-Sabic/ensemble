// Two lists of names, and which entry of one is which entry of the other, in order. First what is there once in both,
// then what lies between.

export function align(a: string[], b: string[]): Int32Array {
  const to = new Int32Array(a.length).fill(-1)
  part(a, b, 0, a.length, 0, b.length, to, 0)
  return to
}

function part(a: string[], b: string[], a0: number, a1: number, b0: number, b1: number, to: Int32Array, deep: number): void {
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) to[a0++] = b0++
  while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) to[--a1] = --b1
  const n = a1 - a0, m = b1 - b0
  if (!n || !m) return
  if (n * m <= 400_000) return exact(a, b, a0, a1, b0, b1, to)
  const seen = new Map<string, [number, number, number, number]>()
  for (let i = a0; i < a1; i++) { const s = seen.get(a[i]); if (s) s[0]++; else seen.set(a[i], [1, i, 0, 0]) }
  for (let j = b0; j < b1; j++) { const s = seen.get(b[j]); if (s) { s[2]++; s[3] = j } }
  const once: [number, number][] = []
  for (const [c, i, d, j] of seen.values()) if (c === 1 && d === 1) once.push([i, j])
  const way = rising(once.sort((x, y) => x[0] - y[0]))
  if (!way.length || deep > 12) return
  let i = a0, j = b0
  for (const [x, y] of way) { part(a, b, i, x, j, y, to, deep + 1); to[x] = y; i = x + 1; j = y + 1 }
  part(a, b, i, a1, j, b1, to, deep + 1)
}

/** The longest run of pairs that rise on both sides. */
export function rising(pairs: [number, number][]): [number, number][] {
  const ends: number[] = [], back = new Int32Array(pairs.length).fill(-1)
  for (let k = 0; k < pairs.length; k++) {
    let lo = 0, hi = ends.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[ends[mid]][1] < pairs[k][1]) lo = mid + 1; else hi = mid }
    if (lo) back[k] = ends[lo - 1]
    ends[lo] = k
  }
  const out: [number, number][] = []
  for (let k = ends.length ? ends[ends.length - 1] : -1; k >= 0; k = back[k]) out.push(pairs[k])
  return out.reverse()
}

function exact(a: string[], b: string[], a0: number, a1: number, b0: number, b1: number, to: Int32Array): void {
  const n = a1 - a0, w = b1 - b0 + 1, len = new Uint16Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = w - 2; j >= 0; j--) len[i * w + j] = a[a0 + i] === b[b0 + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])
  for (let i = 0, j = 0; i < n && j < w - 1;) {
    if (a[a0 + i] === b[b0 + j] && len[i * w + j] === len[(i + 1) * w + j + 1] + 1) { to[a0 + i] = b0 + j; i++; j++ }
    else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++
    else j++
  }
}

/** The best pairs of what lies between two fixed points, in order: `like` says how near two are, 0 to 1. */
export function nearest(n: number, m: number, like: (i: number, j: number) => number, least: number): [number, number][] {
  if (!n || !m || n * m > 60_000) return []
  const w = m + 1, sum = new Float32Array((n + 1) * w), one = new Float32Array(n * m)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const l = like(i, j)
    one[i * m + j] = l
    sum[i * w + j] = Math.max(sum[(i + 1) * w + j], sum[i * w + j + 1], l >= least ? l + sum[(i + 1) * w + j + 1] : 0)
  }
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m;) {
    const l = one[i * m + j]
    if (l >= least && Math.abs(sum[i * w + j] - (l + sum[(i + 1) * w + j + 1])) < 1e-4) { out.push([i, j]); i++; j++ }
    else if (sum[(i + 1) * w + j] >= sum[i * w + j + 1]) i++
    else j++
  }
  return out
}

const TOKEN = /[\p{L}\p{M}]+|\p{N}+(?:[.,:]\p{N}+)*|[^\s\p{L}\p{N}]/gu
const held = new Map<string, Map<string, number>>()
const bag = (s: string): Map<string, number> => {
  let b = held.get(s)
  if (b) return b
  b = new Map()
  for (const t of s.toLowerCase().match(TOKEN) || []) if (/[\p{L}\p{N}]/u.test(t)) b.set(t, (b.get(t) || 0) + 1)
  if (held.size > 40_000) held.clear()
  held.set(s, b)
  return b
}
/** How many of their words two texts share, 0 to 1. */
export function share(a: string, b: string): number {
  if (a === b) return 1
  const x = bag(a), y = bag(b)
  let n = 0, all = 0
  for (const [t, c] of x) { all += c; n += Math.min(c, y.get(t) || 0) }
  for (const c of y.values()) all += c
  return all ? (2 * n) / all : 0
}
/** The same but for its figures: "$12 / month" and "$14 / month". */
export const mould = (s: string): string => s.replace(/\p{N}+(?:[.,:\u00a0' ]\p{N}+)*/gu, '0')
