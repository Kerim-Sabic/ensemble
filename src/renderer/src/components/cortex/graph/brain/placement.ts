// Places notes in the brain: each note goes just beneath the surface of one of its region's parcels
// (or inside the volume of a deep structure), with Poisson-disk-like spacing. Seeded per note, so the
// same note lands in the same place every time; positions that are already known (the cache) are kept
// and new notes are fitted around them. Pure: no three.js.

export interface ParcelGeometry {
  id: string
  /** Triangles in the brain frame: 9 numbers per triangle. */
  tris: Float32Array
  /** A point inside the body this parcel belongs to; surface notes are pushed toward it. */
  anchor: [number, number, number]
  /** Deep structure: fill the volume. Otherwise: lie beneath the surface. */
  deep: boolean
}

export interface PlaceNote {
  id: string
  /** Parcels this note may be placed in. */
  parcels: string[]
  /** Depth beneath the surface, in brain units (mm): [min, max]. Ignored for deep parcels. */
  depth: [number, number]
}

export interface Placement {
  /** x, y, z per note, in input order. */
  positions: Float32Array
  /** Index into the `parcels` array of the parcel each note was placed in (-1 = none). */
  parcelOf: Int32Array
}

export function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Prepared {
  g: ParcelGeometry
  index: number
  cum: Float64Array
  area: number
  centroid: [number, number, number]
}

function prepare(g: ParcelGeometry, index: number): Prepared {
  const n = g.tris.length / 9
  const cum = new Float64Array(n)
  let area = 0
  let cx = 0
  let cy = 0
  let cz = 0
  const t = g.tris
  for (let i = 0; i < n; i++) {
    const o = 9 * i
    const ux = t[o + 3] - t[o]
    const uy = t[o + 4] - t[o + 1]
    const uz = t[o + 5] - t[o + 2]
    const vx = t[o + 6] - t[o]
    const vy = t[o + 7] - t[o + 1]
    const vz = t[o + 8] - t[o + 2]
    const a = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
    area += a
    cum[i] = area
    cx += ((t[o] + t[o + 3] + t[o + 6]) / 3) * a
    cy += ((t[o + 1] + t[o + 4] + t[o + 7]) / 3) * a
    cz += ((t[o + 2] + t[o + 5] + t[o + 8]) / 3) * a
  }
  const k = area > 0 ? 1 / area : 0
  return { g, index, cum, area, centroid: [cx * k, cy * k, cz * k] }
}

function samplePoint(p: Prepared, rnd: () => number, depth: [number, number], out: number[]): void {
  const n = p.cum.length
  // Triangle by area.
  const target = rnd() * p.area
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (p.cum[mid] < target) lo = mid + 1
    else hi = mid
  }
  const t = p.g.tris
  const o = 9 * lo
  let u = rnd()
  let v = rnd()
  if (u + v > 1) {
    u = 1 - u
    v = 1 - v
  }
  const w = 1 - u - v
  const x = t[o] * w + t[o + 3] * u + t[o + 6] * v
  const y = t[o + 1] * w + t[o + 4] * u + t[o + 7] * v
  const z = t[o + 2] * w + t[o + 5] * u + t[o + 8] * v
  if (p.g.deep) {
    // Fill the volume: between the parcel's centroid and its surface.
    const f = 0.9 * Math.cbrt(rnd())
    out[0] = p.centroid[0] + (x - p.centroid[0]) * f
    out[1] = p.centroid[1] + (y - p.centroid[1]) * f
    out[2] = p.centroid[2] + (z - p.centroid[2]) * f
    return
  }
  // Beneath the surface: toward the anchor, by a depth in the given range (never past the anchor).
  const dx = p.g.anchor[0] - x
  const dy = p.g.anchor[1] - y
  const dz = p.g.anchor[2] - z
  const L = Math.hypot(dx, dy, dz) || 1
  const d = Math.min(L * 0.85, depth[0] + (depth[1] - depth[0]) * rnd())
  out[0] = x + (dx / L) * d
  out[1] = y + (dy / L) * d
  out[2] = z + (dz / L) * d
}

/** A spatial hash for "is there a point within r of p". */
class Grid {
  private cells = new Map<number, number[]>()
  constructor(
    private cell: number,
    private pts: number[] = [],
  ) {}
  private key(ix: number, iy: number, iz: number): number {
    return ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512)
  }
  add(x: number, y: number, z: number): void {
    const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell), Math.floor(z / this.cell))
    const list = this.cells.get(k)
    const i = this.pts.length / 3
    this.pts.push(x, y, z)
    if (list) list.push(i)
    else this.cells.set(k, [i])
  }
  /** Squared distance to the nearest stored point within one cell, or Infinity. */
  nearest2(x: number, y: number, z: number): number {
    const ix = Math.floor(x / this.cell)
    const iy = Math.floor(y / this.cell)
    const iz = Math.floor(z / this.cell)
    let best = Infinity
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const list = this.cells.get(this.key(ix + a, iy + b, iz + c))
          if (!list) continue
          for (const i of list) {
            const dx = this.pts[3 * i] - x
            const dy = this.pts[3 * i + 1] - y
            const dz = this.pts[3 * i + 2] - z
            const d = dx * dx + dy * dy + dz * dz
            if (d < best) best = d
          }
        }
    return best
  }
}

/**
 * Places every note. `fixed` holds positions that must not move (from the cache); those notes keep
 * them and still count for spacing.
 */
export function placeNotes(parcels: ParcelGeometry[], notes: PlaceNote[], fixed?: Map<string, [number, number, number]>, seed = 1): Placement {
  const prepared = new Map<string, Prepared>()
  parcels.forEach((g, i) => {
    if (g.tris.length >= 9) prepared.set(g.id, prepare(g, i))
  })
  const positions = new Float32Array(notes.length * 3)
  const parcelOf = new Int32Array(notes.length).fill(-1)

  // Notes that share the same set of parcels are spaced against each other.
  const groups = new Map<string, number[]>()
  notes.forEach((n, i) => {
    const key = n.parcels.join('|')
    const g = groups.get(key)
    if (g) g.push(i)
    else groups.set(key, [i])
  })

  const cand = [0, 0, 0]
  for (const idxs of groups.values()) {
    const ps = notes[idxs[0]].parcels.map((id) => prepared.get(id)).filter((p): p is Prepared => !!p && p.area > 0)
    if (!ps.length) continue
    const total = ps.reduce((s, p) => s + p.area, 0)
    const deep = ps[0].g.deep
    // Spacing from the room available: surface area per note, or (for volumes) a cube-root rule.
    const per = total / idxs.length
    const r = Math.max(0.6, Math.min(9, deep ? 0.55 * Math.cbrt(per * Math.sqrt(per)) : 0.8 * Math.sqrt(per)))
    const grid = new Grid(r)
    const cumArea: number[] = []
    let acc = 0
    for (const p of ps) cumArea.push((acc += p.area))

    // Fixed ones first, in a stable order.
    const order = [...idxs].sort((a, b) => (notes[a].id < notes[b].id ? -1 : 1))
    for (const i of order) {
      const f = fixed?.get(notes[i].id)
      if (!f) continue
      positions.set(f, 3 * i)
      grid.add(f[0], f[1], f[2])
      // Nearest parcel centroid stands in for the parcel of a cached position.
      let best = ps[0]
      let bd = Infinity
      for (const p of ps) {
        const d = Math.hypot(p.centroid[0] - f[0], p.centroid[1] - f[1], p.centroid[2] - f[2])
        if (d < bd) {
          bd = d
          best = p
        }
      }
      parcelOf[i] = best.index
    }
    for (const i of order) {
      if (fixed?.has(notes[i].id)) continue
      const rnd = mulberry(hash32(notes[i].id) ^ seed)
      let bestD = -1
      let bx = 0
      let by = 0
      let bz = 0
      let bp = ps[0]
      for (let k = 0; k < 28; k++) {
        const t = rnd() * total
        let pi = 0
        while (pi < ps.length - 1 && cumArea[pi] < t) pi++
        samplePoint(ps[pi], rnd, notes[i].depth, cand)
        const d2 = grid.nearest2(cand[0], cand[1], cand[2])
        if (d2 > bestD) {
          bestD = d2
          bx = cand[0]
          by = cand[1]
          bz = cand[2]
          bp = ps[pi]
        }
        if (d2 >= r * r) break
      }
      positions[3 * i] = bx
      positions[3 * i + 1] = by
      positions[3 * i + 2] = bz
      parcelOf[i] = bp.index
      grid.add(bx, by, bz)
    }
  }
  return { positions, parcelOf }
}
