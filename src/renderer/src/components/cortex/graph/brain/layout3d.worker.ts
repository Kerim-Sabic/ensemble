// Anatomical layout in a Web Worker, on typed arrays. Each note lives inside its region's ellipsoid,
// placed where that region sits in a real brain (see anatomy.ts); notes without a region lie on the
// hemisphere surface, as a cortical shell. Inside those bounds, axons are springs (weakened at hubs) and
// notes repel others of the same group (sampled, so a tick is linear in the number of notes). The result
// is a brain: the shape comes from anatomy, the detail from the links.

export interface LayoutRequest {
  type: 'run'
  n: number
  /** Pairs of node indices: a, b, a, b, ... */
  links: Int32Array
  /** Per node: centre x, y, z and radii x, y, z of its ellipsoid. */
  place: Float32Array
  /** Per node: 1 = keep on the ellipsoid surface (cortical shell), 0 = fill the ellipsoid. */
  shell: Uint8Array
  /** Per node: repulsion group (region and hemisphere). */
  group: Int32Array
  /** Optional starting positions (x, y, z per node), e.g. from the cache. */
  start?: Float32Array
  budgetMs: number
}

function rand(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

self.onmessage = (ev: MessageEvent<LayoutRequest>) => {
  const req = ev.data
  if (req.type !== 'run') return
  const t0 = performance.now()
  const n = req.n
  const E = req.links.length / 2
  const P = req.place
  const rnd = rand(1234567)

  const X = new Float64Array(n)
  const Y = new Float64Array(n)
  const Z = new Float64Array(n)
  const VX = new Float64Array(n)
  const VY = new Float64Array(n)
  const VZ = new Float64Array(n)

  // Start: a random point in the ellipsoid (on its surface for the shell), unless a start is given.
  for (let i = 0; i < n; i++) {
    if (req.start) {
      X[i] = req.start[3 * i]
      Y[i] = req.start[3 * i + 1]
      Z[i] = req.start[3 * i + 2]
      continue
    }
    let ux = 0
    let uy = 0
    let uz = 0
    let d = 2
    while (d > 1 || d < 1e-6) {
      ux = rnd() * 2 - 1
      uy = rnd() * 2 - 1
      uz = rnd() * 2 - 1
      d = Math.hypot(ux, uy, uz)
    }
    const r = req.shell[i] ? 1 / d : Math.cbrt(rnd()) / d
    X[i] = P[6 * i] + ux * r * P[6 * i + 3]
    Y[i] = P[6 * i + 1] + uy * r * P[6 * i + 4]
    Z[i] = P[6 * i + 2] + uz * r * P[6 * i + 5]
  }

  // Groups as contiguous index ranges, for sampling repulsion partners from the same group.
  const order = new Int32Array(n)
  for (let i = 0; i < n; i++) order[i] = i
  order.sort((a, b) => req.group[a] - req.group[b] || a - b)
  const gStart = new Int32Array(n)
  const gLen = new Int32Array(n)
  for (let k = 0; k < n; ) {
    let m = k
    while (m < n && req.group[order[m]] === req.group[order[k]]) m++
    for (let j = k; j < m; j++) {
      gStart[order[j]] = k
      gLen[order[j]] = m - k
    }
    k = m
  }

  const A = new Int32Array(E)
  const B = new Int32Array(E)
  const deg = new Float64Array(n)
  for (let e = 0; e < E; e++) {
    A[e] = req.links[2 * e]
    B[e] = req.links[2 * e + 1]
    deg[A[e]]++
    deg[B[e]]++
  }
  // A spring counts for less the more links its ends have: a hub must not drag a whole region.
  const W = new Float64Array(E)
  for (let e = 0; e < E; e++) W[e] = 1 / Math.sqrt(Math.max(deg[A[e]], deg[B[e]]) + 1)

  const rest = 4
  const kSpring = 0.08
  const kRepel = 18
  const SAMPLES = n > 50000 ? 6 : 12
  const damping = 0.6

  const finish = (): Float32Array => {
    const out = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      out[3 * i] = X[i]
      out[3 * i + 1] = Y[i]
      out[3 * i + 2] = Z[i]
    }
    return out
  }

  let tick = 0
  let lastPost = t0
  const deadline = t0 + req.budgetMs
  let alpha = 1
  while (alpha > 0.02 && performance.now() < deadline) {
    for (let e = 0; e < E; e++) {
      const a = A[e]
      const b = B[e]
      const dx = X[b] - X[a]
      const dy = Y[b] - Y[a]
      const dz = Z[b] - Z[a]
      const L = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6
      const f = ((L - rest) / L) * kSpring * W[e] * alpha
      VX[a] += dx * f
      VY[a] += dy * f
      VZ[a] += dz * f
      VX[b] -= dx * f
      VY[b] -= dy * f
      VZ[b] -= dz * f
    }
    for (let i = 0; i < n; i++) {
      const len = gLen[i]
      if (len < 2) continue
      const base = gStart[i]
      for (let s = 0; s < SAMPLES; s++) {
        const j = order[base + ((rnd() * len) | 0)]
        if (j === i) continue
        const dx = X[i] - X[j]
        const dy = Y[i] - Y[j]
        const dz = Z[i] - Z[j]
        const d2 = dx * dx + dy * dy + dz * dz + 0.5
        const f = (kRepel * alpha) / (d2 * Math.sqrt(d2))
        VX[i] += dx * f
        VY[i] += dy * f
        VZ[i] += dz * f
      }
    }
    for (let i = 0; i < n; i++) {
      VX[i] *= damping
      VY[i] *= damping
      VZ[i] *= damping
      X[i] += VX[i]
      Y[i] += VY[i]
      Z[i] += VZ[i]
      // Keep the note inside its ellipsoid (or on the shell band). Normalised coordinates: u = (p - c) / r.
      const cx = P[6 * i]
      const cy = P[6 * i + 1]
      const cz = P[6 * i + 2]
      const rx = P[6 * i + 3]
      const ry = P[6 * i + 4]
      const rz = P[6 * i + 5]
      const ux = (X[i] - cx) / rx
      const uy = (Y[i] - cy) / ry
      const uz = (Z[i] - cz) / rz
      const d = Math.sqrt(ux * ux + uy * uy + uz * uz) + 1e-9
      const lo = req.shell[i] ? 0.94 : 0
      const hi = req.shell[i] ? 1.03 : 1
      if (d > hi || d < lo) {
        const q = (d > hi ? hi : lo) / d
        X[i] = cx + ux * q * rx
        Y[i] = cy + uy * q * ry
        Z[i] = cz + uz * q * rz
      }
    }
    alpha *= 0.985
    tick++
    if (performance.now() - lastPost > 250) {
      lastPost = performance.now()
      const p = finish()
      ;(self as unknown as Worker).postMessage({ type: 'progress', positions: p }, [p.buffer])
    }
  }
  const final = finish()
  ;(self as unknown as Worker).postMessage({ type: 'done', positions: final, ticks: tick, ms: performance.now() - t0 }, [final.buffer])
}
