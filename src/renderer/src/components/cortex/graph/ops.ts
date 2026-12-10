// Pure graph operations: filters, colour, degree, local neighbourhoods, shortest path, search,
// time range, keyboard direction. No rendering here, so all of it is unit-tested.

import type { ColorBy, GraphData, GraphEdge, GraphNode } from './types'

/** Teammate colours from the design spec, in assignment order (the last slot is "other"). */
export const PALETTE = ['#DE5B36', '#6A4AE8', '#0C988C', '#2B68F2', '#E58E09', '#DE2360', '#15A04A', '#62728A'] as const
export const OTHER_COLOR = '#62728A'

export interface Indexes {
  byId: Map<string, GraphNode>
  /** Undirected neighbours over resolved links only (suggestions are not links). */
  adj: Map<string, Set<string>>
  degree: Map<string, number>
  inDegree: Map<string, number>
}

/** Lookup tables, built once per GraphData. */
export function indexGraph(data: GraphData): Indexes {
  const byId = new Map<string, GraphNode>()
  for (const n of data.nodes) byId.set(n.id, n)
  const adj = new Map<string, Set<string>>()
  const degree = new Map<string, number>()
  const inDegree = new Map<string, number>()
  const add = (a: string, b: string) => {
    let s = adj.get(a)
    if (!s) adj.set(a, (s = new Set()))
    s.add(b)
  }
  for (const e of data.edges) {
    if (e.kind !== 'link') continue
    if (!byId.has(e.source) || !byId.has(e.target)) continue
    add(e.source, e.target)
    add(e.target, e.source)
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1)
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1)
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1)
  }
  return { byId, adj, degree, inDegree }
}

/** Orphans: notes with no link in or out. Ghosts are never orphans. */
export function isOrphan(idx: Indexes, n: GraphNode): boolean {
  return !n.ghost && (idx.adj.get(n.id)?.size ?? 0) === 0
}

/** Node radius at zoom 1, from the design spec: clamp(3.5, 3 + 1.9 * sqrt(links), 15). */
export function radiusFor(degree: number): number {
  return Math.min(15, Math.max(3.5, 3 + 1.9 * Math.sqrt(degree)))
}

export function colorKey(n: GraphNode, by: ColorBy): string {
  if (by === 'folder') return n.folder || '(root)'
  if (by === 'type') return n.ghost ? 'ghost' : n.type || 'note'
  if (by === 'region') return n.ghost ? 'ghost' : n.region || '(no region)'
  if (by === 'topic') return n.ghost ? 'ghost' : n.topic || '(no topic)'
  return n.tags[0] || '(untagged)'
}

/** Category to colour. The most frequent keys get the palette first; everything past the seventh is slate. */
export function colorMap(nodes: GraphNode[], by: ColorBy): Map<string, string> {
  const counts = new Map<string, number>()
  for (const n of nodes) {
    const k = colorKey(n, by)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const keys = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k)
  const map = new Map<string, string>()
  keys.forEach((k, i) => map.set(k, i < PALETTE.length - 1 ? PALETTE[i] : OTHER_COLOR))
  return map
}

export interface Filters {
  /** Show only these folders / types / tags (empty = all). */
  folders?: string[]
  types?: string[]
  tags?: string[]
  /** Hide ghost nodes. */
  hideGhosts?: boolean
  /** Show only orphans. */
  onlyOrphans?: boolean
  /** Time window, epoch ms, inclusive. Notes with no date are hidden while a window is set. */
  time?: { from?: number; to?: number; by: 'created' | 'updated' }
}

export function passes(idx: Indexes, n: GraphNode, f: Filters): boolean {
  if (n.ghost) {
    if (f.hideGhosts || f.onlyOrphans) return false
    // Ghosts have no folder, type, tag or date, so any of those filters hides them.
    return !f.folders?.length && !f.types?.length && !f.tags?.length && !f.time
  }
  if (f.onlyOrphans && !isOrphan(idx, n)) return false
  if (f.folders?.length && !f.folders.includes(n.folder)) return false
  if (f.types?.length && !f.types.includes(n.type || 'note')) return false
  if (f.tags?.length && !f.tags.some((t) => n.tags.includes(t))) return false
  if (f.time) {
    const d = f.time.by === 'created' ? n.created : n.updated
    if (d === undefined) return false
    if (f.time.from !== undefined && d < f.time.from) return false
    if (f.time.to !== undefined && d > f.time.to) return false
  }
  return true
}

/** Ids of the nodes visible under the filters. */
export function visibleIds(idx: Indexes, data: GraphData, f: Filters): Set<string> {
  const out = new Set<string>()
  for (const n of data.nodes) if (passes(idx, n, f)) out.add(n.id)
  return out
}

/** Notes within `depth` hops of `center`, following links both ways. Depth is clamped to 1..3. */
export function localSubgraph(idx: Indexes, center: string, depth: number): Set<string> {
  const d = Math.max(1, Math.min(3, Math.floor(depth)))
  const seen = new Set<string>([center])
  let frontier = [center]
  for (let level = 0; level < d && frontier.length; level++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const m of idx.adj.get(id) ?? []) {
        if (!seen.has(m)) {
          seen.add(m)
          next.push(m)
        }
      }
    }
    frontier = next
  }
  return seen
}

/** Shortest path by hops over links (BFS). Node ids from a to b, or null when they are not connected. */
export function shortestPath(idx: Indexes, a: string, b: string): string[] | null {
  if (a === b) return [a]
  if (!idx.byId.has(a) || !idx.byId.has(b)) return null
  const prev = new Map<string, string>([[a, a]])
  let frontier = [a]
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier) {
      for (const m of idx.adj.get(id) ?? []) {
        if (prev.has(m)) continue
        prev.set(m, id)
        if (m === b) {
          const path = [b]
          let cur = b
          while (cur !== a) {
            cur = prev.get(cur)!
            path.push(cur)
          }
          return path.reverse()
        }
        next.push(m)
      }
    }
    frontier = next
  }
  return null
}

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/**
 * Search: every query term must appear in the title, path, tags or type (case and accent
 * insensitive). Ranked: title starts with the first term, then title contains it, then the rest.
 */
export function searchNodes(data: GraphData, query: string, limit = 200): string[] {
  const terms = fold(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const scored: [string, number][] = []
  for (const n of data.nodes) {
    const hay = fold(`${n.title} ${n.path} ${n.tags.join(' ')} ${n.type ?? ''}`)
    if (!terms.every((t) => hay.includes(t))) continue
    const title = fold(n.title)
    const score = title === terms.join(' ') ? 4 : title.startsWith(terms[0]) ? 3 : title.includes(terms[0]) ? 2 : 1
    scored.push([n.id, score])
  }
  return scored.sort((x, y) => y[1] - x[1]).slice(0, limit).map(([id]) => id)
}

/** Edges whose both ends are visible. */
export function visibleEdges(data: GraphData, visible: Set<string>): GraphEdge[] {
  return data.edges.filter((e) => visible.has(e.source) && visible.has(e.target))
}

/**
 * Keyboard navigation: the nearest candidate in a direction. A candidate counts when it lies in the
 * 90-degree cone ahead of the origin; nearer ones win, and a straight-ahead one beats a slanted one.
 */
export function nearestInDirection(
  from: { x: number; y: number },
  dir: 'up' | 'down' | 'left' | 'right',
  candidates: { id: string; x: number; y: number }[],
): string | null {
  let best: string | null = null
  let bestScore = Infinity
  for (const c of candidates) {
    const dx = c.x - from.x
    const dy = c.y - from.y
    const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx)
    if (along <= 0 || across > along) continue
    const score = Math.hypot(dx, dy) + across * 0.5
    if (score < bestScore) {
      bestScore = score
      best = c.id
    }
  }
  return best
}
