// The Graph tab's data (CortexGraphData, from the cortexGraph IPC) as the brain view's GraphData.
import type { CortexActivity, CortexGraphEdge, CortexGraphNode } from '@shared/cortex-types'
import { parseDate, splitRegion } from './adapter'
import type { AgentEvent, GraphData, GraphEdge, GraphNode } from './types'

const topFolder = (path: string): string => {
  const i = path.indexOf('/')
  return i < 0 ? '(root)' : path.slice(0, i)
}

export function fromCortexGraph(nodes: CortexGraphNode[], edges: CortexGraphEdge[], libraryId = 'cortex'): GraphData {
  const out: GraphNode[] = []
  const known = new Set<string>()
  for (const n of nodes) {
    known.add(n.id)
    if (n.ghost) {
      out.push({ id: n.id.startsWith('ghost:') ? n.id : `ghost:${n.id}`, title: n.title, path: '', folder: '', tags: [], ghost: true })
      continue
    }
    // brain_region as written ("Temporal lobe (semantic memory)"); notes without one are placed by the view's own inference.
    // A note's own region always wins; one without takes the lobe the last Rewire gave it (the note is not changed).
    const { region, detail } = splitRegion(n.region ?? n.sortedRegion)
    out.push({
      id: n.id,
      path: n.id,
      title: n.title,
      folder: topFolder(n.id),
      type: n.type,
      status: n.status,
      tags: (n.tags || []).map((t) => t.toLowerCase()),
      created: parseDate(n.created),
      updated: parseDate(n.updated),
      region,
      regionDetail: detail,
      regionSorted: !n.region && !!n.sortedRegion ? true : undefined,
      topic: n.topic,
    })
  }
  const ghostId = (id: string): string => (known.has(id) && nodes.find((x) => x.id === id)?.ghost && !id.startsWith('ghost:') ? `ghost:${id}` : id)
  const seen = new Set<string>()
  const es: GraphEdge[] = []
  for (const e of edges) {
    if (!known.has(e.source) || !known.has(e.target) || e.source === e.target) continue
    const kind = e.suggested ? 'suggested' : 'link'
    const key = `${kind}\u0000${e.source}\u0000${e.target}`
    if (seen.has(key)) continue
    seen.add(key)
    es.push({ source: e.source, target: ghostId(e.target), kind, score: e.suggested ? e.weight : undefined })
  }
  return { libraryId, nodes: out, edges: es }
}

export function agentEventsOf(activity: CortexActivity[]): AgentEvent[] {
  return activity.map((a) => ({ path: a.path, agent: a.agent, action: a.kind === 'write' ? 'wrote' : 'read', time: a.at }))
}
