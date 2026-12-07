// Deterministic synthetic vault graph for stress tests: folders, types, tags, dates, hubs and ghosts.
// Same seed, same graph, so benchmark runs compare like with like.

import type { GraphData, GraphEdge, GraphNode } from './types'

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FOLDERS = ['Projects', 'Knowledge', 'Journal', 'Meetings', 'Clients', 'Research', 'Ideas', 'Archive', 'Design', 'Ops']
const TYPES = ['note', 'source', 'project', 'decision', 'log', 'person']
const TAGS = ['ai', 'pricing', 'design', 'health', 'sales', 'writing', 'infra', 'hiring', 'ux', 'data', 'legal', 'music']
// Two thirds of the synthetic notes carry a brain region, as in a tagged vault.
const SYN_REGIONS = ['Prefrontal cortex', 'Motor cortex', 'Temporal lobe', 'Visual cortex', 'Parietal lobe', 'Cerebellum', 'Hippocampus', 'Limbic system', 'Sensory cortex', 'Language areas', 'Basal ganglia', 'Brainstem']
const DAY = 86_400_000
const START = Date.UTC(2023, 0, 1)

export function generateSynthetic(n: number, seed = 42, ghostRatio = 0.03): GraphData {
  const rnd = mulberry32(seed)
  const nodes: GraphNode[] = []
  for (let i = 0; i < n; i++) {
    const folder = FOLDERS[Math.floor(Math.pow(rnd(), 1.4) * FOLDERS.length)]
    const sub = rnd() < 0.3 ? `/${folder.toLowerCase()}-${Math.floor(rnd() * 12)}` : ''
    const id = `${folder}${sub}/note-${i}.md`
    const created = START + Math.floor(rnd() * 1000) * DAY
    const tags: string[] = []
    const tagCount = Math.floor(rnd() * 3)
    for (let t = 0; t < tagCount; t++) tags.push(TAGS[Math.floor(rnd() * TAGS.length)])
    nodes.push({
      id,
      title: `Note ${i}`,
      path: id,
      folder,
      type: TYPES[Math.floor(rnd() * TYPES.length)],
      tags: [...new Set(tags)],
      created,
      updated: created + Math.floor(rnd() * 300) * DAY,
      region: i % 3 === 2 ? undefined : SYN_REGIONS[(i * 7) % SYN_REGIONS.length],
    })
  }
  const edges: GraphEdge[] = []
  // Preferential attachment: link targets are drawn from a pool that grows with each link.
  const pool: number[] = []
  for (let i = 0; i < n; i++) {
    const out = 1 + Math.floor(rnd() * 4)
    for (let k = 0; k < out && i > 0; k++) {
      const j = pool.length && rnd() < 0.7 ? pool[Math.floor(rnd() * pool.length)] : Math.floor(rnd() * i)
      if (j === i) continue
      edges.push({ source: nodes[i].id, target: nodes[j].id, kind: 'link' })
      pool.push(j, i)
    }
  }
  const ghosts = Math.floor(n * ghostRatio)
  for (let g = 0; g < ghosts; g++) {
    const ghostId = `ghost:Missing topic ${g}`
    nodes.push({ id: ghostId, title: `Missing topic ${g}`, path: '', folder: '', tags: [], ghost: true })
    const from = nodes[Math.floor(rnd() * n)].id
    edges.push({ source: from, target: ghostId, kind: 'link' })
  }
  return { libraryId: `synthetic-${n}-${seed}`, nodes, edges }
}
