// Notes without a brain_region still belong somewhere: a note takes the region most of its linked
// notes have. The result is marked as inferred, so the view can say so; the note itself is not changed.
// Notes with no tagged neighbour (even after a few rounds) stay unassigned.

import type { GraphData, GraphNode } from '../types'

export function inferRegions(data: GraphData, rounds = 3): GraphData {
  const byId = new Map<string, GraphNode>()
  for (const n of data.nodes) byId.set(n.id, n)
  const adj = new Map<string, string[]>()
  const add = (a: string, b: string) => {
    const l = adj.get(a)
    if (l) l.push(b)
    else adj.set(a, [b])
  }
  for (const e of data.edges) {
    if (e.kind !== 'link' || !byId.has(e.source) || !byId.has(e.target)) continue
    add(e.source, e.target)
    add(e.target, e.source)
  }
  // How common each region is among tagged notes: the tie-breaker.
  const weight = new Map<string, number>()
  for (const n of data.nodes) if (n.region) weight.set(n.region, (weight.get(n.region) ?? 0) + 1)

  const region = new Map<string, string>()
  for (const n of data.nodes) if (n.region) region.set(n.id, n.region)
  const inferred = new Set<string>()
  for (let round = 0; round < rounds; round++) {
    const next: [string, string][] = []
    for (const n of data.nodes) {
      if (n.ghost || region.has(n.id)) continue
      const votes = new Map<string, number>()
      for (const m of adj.get(n.id) ?? []) {
        const r = region.get(m)
        // A tagged neighbour counts double an inferred one.
        if (r) votes.set(r, (votes.get(r) ?? 0) + (inferred.has(m) ? 1 : 2))
      }
      if (!votes.size) continue
      const best = [...votes.entries()].sort((a, b) => b[1] - a[1] || (weight.get(b[0]) ?? 0) - (weight.get(a[0]) ?? 0) || (a[0] < b[0] ? -1 : 1))[0][0]
      next.push([n.id, best])
    }
    if (!next.length) break
    for (const [id, r] of next) {
      region.set(id, r)
      inferred.add(id)
    }
  }
  if (!inferred.size) return data
  return {
    ...data,
    nodes: data.nodes.map((n) => (inferred.has(n.id) ? { ...n, region: region.get(n.id), regionInferred: true } : n)),
  }
}
