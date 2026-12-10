// The graph's data model. The component only ever sees this shape; adapters (the engine, a
// synthetic generator, a JSON export) produce it.

export interface GraphNode {
  /** Stable id. For a note: its vault path. For an unresolved link: "ghost:<target>". */
  id: string
  /** Note title (filename without extension, or the frontmatter title). */
  title: string
  /** Vault-relative path, forward slashes. Empty for ghosts. */
  path: string
  /** Top folder or the containing folder, used for colour-by-folder. */
  folder: string
  /** Frontmatter type, if any (e.g. "source", "decision"). */
  type?: string
  status?: string
  tags: string[]
  /** Epoch ms. Undefined when the note has no date. */
  created?: number
  updated?: number
  /** Brain region (the part of brain_region before the bracket), when the note has one. */
  region?: string
  regionDetail?: string
  /** True when the region was inferred from the note's links (the note has no brain_region of its own). */
  regionInferred?: boolean
  /** True when the region is the one the last Rewire gave the note (the note has no brain_region of its own; the note is not changed). */
  regionSorted?: boolean
  /** The topic group the last Rewire put the note in (an id of the report's topics). */
  topic?: string
  /** True for a link target that matches no note. */
  ghost?: boolean
}

export interface GraphEdge {
  source: string
  target: string
  /** "link": written in the note. "suggested": proposed by a SuggestionProvider, not written yet. */
  kind: 'link' | 'suggested'
  /** For suggested edges: similarity in [0, 1]. */
  score?: number
}

export interface GraphData {
  /** Identifies the library. Positions are cached under it. */
  libraryId: string
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** One thing an agent did to a note. Drives the agent-activity overlay. */
export interface AgentEvent {
  path: string
  agent: string
  action: 'read' | 'wrote' | 'created'
  /** Epoch ms. */
  time: number
}

export interface Suggestion {
  source: string
  target: string
  score: number
}

/** Proposes links the notes do not have yet. The engine's embeddings will implement this later. */
export interface SuggestionProvider {
  readonly id: string
  suggest(data: GraphData, opts?: { limit?: number; minScore?: number }): Suggestion[] | Promise<Suggestion[]>
}

export type ColorBy = 'folder' | 'type' | 'tag' | 'region' | 'topic'
