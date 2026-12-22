// The shape of a chat's team as a network: who is in it, who started whom, and the work handed
// between them, laid out in layers like a neural network (the lead on the left, the agents it
// started next, their sub-agents after them).

import type { Account, Task } from '@shared/types'

export interface NetNode {
  id: string
  account: Account
  /** 0 for the lead, 1 for whoever the lead works with or started, 2 for their sub-agents. */
  layer: number
  /** Who started it, or the lead for the other accounts. */
  parent?: string
  lead: boolean
}

export interface NetEdge {
  key: string
  from: string
  to: string
  /** Tasks handed along this edge so far. */
  tasks: number
  /** Of those, still queued or under way. */
  live: number
  done: number
  failed: number
  /** No task went along it yet: it only says who started whom. */
  structural: boolean
}

export interface Net {
  nodes: NetNode[]
  edges: NetEdge[]
}

export function buildNet(team: Account[], leadId: string | undefined, tasks: Task[]): Net {
  const ids = new Set(team.map((a) => a.id))
  const lead = leadId && ids.has(leadId) ? leadId : team[0]?.id
  const byId = new Map(team.map((a) => [a.id, a]))
  const layers = new Map<string, number>()
  const parentOf = (a: Account): string | undefined => {
    if (a.id === lead) return undefined
    const by = a.spawned?.by
    return by && ids.has(by) && by !== a.id ? by : lead
  }
  const layerOf = (a: Account, depth = 0): number => {
    const known = layers.get(a.id)
    if (known !== undefined) return known
    const p = parentOf(a)
    const pa = p ? byId.get(p) : undefined
    const l = !pa || depth > 6 ? 0 : layerOf(pa, depth + 1) + 1
    layers.set(a.id, l)
    return l
  }
  const nodes: NetNode[] = team.map((a) => ({ id: a.id, account: a, layer: layerOf(a), parent: parentOf(a), lead: a.id === lead }))

  const edges = new Map<string, NetEdge>()
  for (const t of tasks) {
    if (!ids.has(t.from) || !ids.has(t.to) || t.from === t.to) continue
    const key = `${t.from}>${t.to}`
    const e = edges.get(key) || { key, from: t.from, to: t.to, tasks: 0, live: 0, done: 0, failed: 0, structural: false }
    e.tasks++
    if (t.status === 'queued' || t.status === 'running') e.live++
    else if (t.status === 'done') e.done++
    else if (t.status === 'failed') e.failed++
    edges.set(key, e)
  }
  // Everyone hangs off someone, even before any work went their way.
  const fed = new Set([...edges.values()].map((e) => e.to))
  for (const n of nodes) {
    if (!n.parent || fed.has(n.id)) continue
    const key = `${n.parent}>${n.id}`
    edges.set(key, { key, from: n.parent, to: n.id, tasks: 0, live: 0, done: 0, failed: 0, structural: true })
  }
  return { nodes, edges: [...edges.values()] }
}
