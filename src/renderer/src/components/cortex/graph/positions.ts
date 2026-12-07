// Node positions, cached per library, so the graph opens already settled the second time.
// A cached entry is reused for the notes it still contains; new notes start next to their neighbours,
// so nothing jumps when a note is added.

import type { GraphData } from './types'

/** Node positions: [x, y] or [x, y, z]. */
export type Positions = Record<string, number[]>

export interface Snapshot {
  /** Fingerprint of the node ids the positions were made for. */
  signature: string
  positions: Positions
  savedAt: number
}

export interface PositionStore {
  get(libraryId: string): Snapshot | null
  set(libraryId: string, snapshot: Snapshot): void
}

export class MemoryPositionStore implements PositionStore {
  private map = new Map<string, Snapshot>()
  get(id: string) {
    return this.map.get(id) ?? null
  }
  set(id: string, s: Snapshot) {
    this.map.set(id, s)
  }
}

/** localStorage-backed store. Falls back to memory where storage is missing or full. */
export class LocalPositionStore implements PositionStore {
  private prefix: string
  private fallback = new MemoryPositionStore()
  constructor(prefix = 'cortex-graph-positions:') {
    this.prefix = prefix
  }
  get(id: string): Snapshot | null {
    try {
      const raw = globalThis.localStorage?.getItem(this.prefix + id)
      return raw ? (JSON.parse(raw) as Snapshot) : this.fallback.get(id)
    } catch {
      return this.fallback.get(id)
    }
  }
  set(id: string, s: Snapshot) {
    this.fallback.set(id, s)
    try {
      globalThis.localStorage?.setItem(this.prefix + id, JSON.stringify(s))
    } catch {
      // Quota exceeded or storage disabled: the memory copy still serves this session.
    }
  }
}

/** FNV-1a over the sorted node ids. Changes when a note is added or removed. */
export function signatureOf(data: GraphData): string {
  const ids = data.nodes.map((n) => n.id).sort()
  let h = 0x811c9dc5
  for (const id of ids) {
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    h ^= 0x0a
    h = Math.imul(h, 0x01000193)
  }
  return `${ids.length}:${(h >>> 0).toString(16)}`
}

/** Positions for every node: cached where known, otherwise the mean of placed neighbours plus jitter. */
export function placeNodes(data: GraphData, previous: Positions | null, rnd: () => number = Math.random): Positions {
  const out: Positions = {}
  const missing: string[] = []
  for (const n of data.nodes) {
    const p = previous?.[n.id]
    if (p) out[n.id] = p
    else missing.push(n.id)
  }
  if (missing.length) {
    const nb = new Map<string, string[]>()
    for (const e of data.edges) {
      if (e.kind !== 'link') continue
      ;(nb.get(e.source) ?? nb.set(e.source, []).get(e.source)!).push(e.target)
      ;(nb.get(e.target) ?? nb.set(e.target, []).get(e.target)!).push(e.source)
    }
    let spread = 1
    if (previous) {
      const xs = Object.values(previous).map((p) => Math.abs(p[0]))
      spread = Math.max(1, Math.max(...xs, 1))
    }
    for (const id of missing) {
      let sx = 0
      let sy = 0
      let k = 0
      for (const m of nb.get(id) ?? []) {
        const p = out[m]
        if (p) {
          sx += p[0]
          sy += p[1]
          k++
        }
      }
      const jitter = () => (rnd() - 0.5) * spread * 0.1
      out[id] = k ? [sx / k + jitter(), sy / k + jitter()] : [(rnd() - 0.5) * spread, (rnd() - 0.5) * spread]
    }
  }
  return out
}
