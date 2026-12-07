// Turns the engine's graph export (vault.graph()) into GraphData. Pure: no engine import, so this
// package stays independent of the engine build. The shapes below match @ensemble/cortex's Graph.

import type { GraphData, GraphEdge, GraphNode } from './types'

/** One node of vault.graph(). */
export interface EngineNode {
  path: string
  title: string
  folder: string
  type?: string
  status?: string
  tags: string[]
  created?: string
  updated?: string
  links: number
  inlinks: number
  /** All frontmatter as written (lowercase keys), when the engine provides it. */
  props?: Record<string, string | string[]>
}

/** One link of vault.graph(). `target` is absent when the link does not resolve to a note. */
export interface EngineEdge {
  source: string
  target?: string
  targetRaw: string
  embed: boolean
  line: number
}

export interface EngineGraphLike {
  nodes: EngineNode[]
  edges: EngineEdge[]
}

/** Frontmatter reader, for fields vault.graph() does not carry (brain_region). Vault.properties fits. */
export interface PropertiesReader {
  properties(rel: string): Record<string, string | string[]> | null
}

const ATTACHMENT = /\.(png|jpe?g|gif|webp|svg|pdf|mp3|mp4|mov|wav|m4a|webm|heic)$/i

export function parseDate(v: string | string[] | undefined): number | undefined {
  const s = Array.isArray(v) ? v[0] : v
  if (!s) return undefined
  const t = Date.parse(s.trim().replace(/^\[\[|\]\]$/g, ''))
  return Number.isNaN(t) ? undefined : t
}

export function tagsOf(v: string | string[] | undefined): string[] {
  if (!v) return []
  const raw = Array.isArray(v) ? v : v.split(/[,\s]+/)
  return [...new Set(raw.map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))]
}

export function folderOf(path: string): string {
  const i = path.indexOf('/')
  return i < 0 ? '(root)' : path.slice(0, i)
}

export function titleOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

/**
 * Splits a brain_region value such as "Temporal lobe (semantic memory)" into the lobe
 * ("Temporal lobe") and the detail in brackets ("semantic memory"). Quotes are removed.
 */
export function splitRegion(raw: string | string[] | undefined): { region?: string; detail?: string } {
  const s = (Array.isArray(raw) ? raw[0] : raw)?.replace(/^["']|["']$/g, '').trim()
  if (!s) return {}
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(s)
  if (m) return { region: m[1].trim() || s, detail: m[2].trim() || undefined }
  return { region: s }
}

export function fromEngineGraph(g: EngineGraphLike, libraryId: string, props?: PropertiesReader): GraphData {
  const nodes: GraphNode[] = []
  const known = new Set<string>()
  for (const n of g.nodes) {
    known.add(n.path)
    const p = n.props ?? props?.properties(n.path) ?? undefined
    const { region, detail } = splitRegion(p?.brain_region)
    nodes.push({
      id: n.path,
      path: n.path,
      title: (Array.isArray(p?.title) ? p?.title[0] : p?.title) || n.title,
      folder: n.folder || '(root)',
      type: n.type,
      status: n.status,
      tags: n.tags.map((t) => t.toLowerCase()),
      created: parseDate(n.created),
      updated: parseDate(n.updated),
      region,
      regionDetail: detail,
    })
  }

  const edges: GraphEdge[] = []
  const seen = new Set<string>()
  const ghosts = new Map<string, GraphNode>()
  for (const e of g.edges) {
    if (!known.has(e.source)) continue
    if (e.target !== undefined) {
      if (e.target === e.source || !known.has(e.target)) continue
      const key = `${e.source}\u0000${e.target}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ source: e.source, target: e.target, kind: 'link' })
      continue
    }
    // Unresolved. Images, PDFs and other attachments are not notes, so they are neither ghosts nor edges.
    const raw = e.targetRaw.trim()
    if (!raw || ATTACHMENT.test(raw)) continue
    const gid = `ghost:${raw.toLowerCase()}`
    if (!ghosts.has(gid)) ghosts.set(gid, { id: gid, title: raw, path: '', folder: '', tags: [], ghost: true })
    const key = `${e.source}\u0000${gid}`
    if (seen.has(key)) continue
    seen.add(key)
    edges.push({ source: e.source, target: gid, kind: 'link' })
  }
  return { libraryId, nodes: [...nodes, ...ghosts.values()], edges }
}
