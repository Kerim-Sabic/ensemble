// Public shapes of the engine. Hit is a superset of Ensemble's VaultHit and
// Note a superset of its VaultNote, so the engine drops in where vault.ts is used today.

export interface Hit {
  /** Relative to the vault, forward slashes. */
  path: string
  title: string
  folder: string
  /** Heading path of the best-matching part of the note, e.g. "Results > Latency". */
  heading?: string
  snippet: string
  score: number
  type?: string
  status?: string
  updated?: string
  /** 1-based line where the best-matching part starts; pass it to read(path, fromLine). */
  line?: number
}

export interface Note {
  path: string
  title: string
  content: string
  truncated?: boolean
  /** Notes this one links to (as written), and notes that link here (paths). */
  links: string[]
  backlinks: string[]
  mtime: number
  /** Hash of the file as it is on disk now. Pass it as expectedHash when writing back. */
  hash: string
  /** Total number of lines in the file. */
  lines: number
}

export type SearchMode = 'auto' | 'lexical' | 'semantic'

export interface SearchOptions {
  limit?: number
  folder?: string
  mode?: SearchMode
  /** Let the reranker reorder the best results when one is loaded. Default true; the order without it is the first stage's. */
  rerank?: boolean
}

export interface WriteOptions {
  mode: 'create' | 'append' | 'section'
  heading?: string
  /** Optimistic lock: the write is refused unless the file on disk still has this hash. */
  expectedHash?: string
}

export interface WriteResult {
  path: string
  created: boolean
  /** Hash of the file after the write. */
  hash: string
}

export interface LinkRef {
  /** The note on the other end, when the link resolves to a note. */
  path?: string
  /** The link target as written, without heading or alias. */
  target: string
  heading?: string
  embed: boolean
  line: number
}

export interface GraphNode {
  path: string
  title: string
  folder: string
  type?: string
  status?: string
  /** Tags from the note's frontmatter ("tags" or "tag"), without a leading #. Inline #tags are not indexed. */
  tags: string[]
  created?: string
  updated?: string
  /** Links written in this note that point to a note that exists. */
  links: number
  /** Links in other notes that point to this one. */
  inlinks: number
  /** All frontmatter properties as written (for example brain_region), lowercase keys. */
  props: Record<string, string | string[]>
}

export interface GraphEdge {
  /** Path of the note the link is written in. */
  source: string
  /** Path of the note it points to; absent when the link does not resolve to a note. */
  target?: string
  /** The link target as written, without heading or alias. */
  targetRaw: string
  embed: boolean
  /** 1-based line of the link in the source note. */
  line: number
}

export interface Graph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface ChangeEvent {
  changed: string[]
  removed: string[]
}

export interface ScanStats {
  added: number
  changed: number
  removed: number
  unchanged: number
  chunks: number
  ms: number
}

/** Turns text into unit-length vectors. Queries and documents may be prepared differently. */
export interface Embedder {
  /** Stable id: vectors are stored under it, and a different id means a different vector space. */
  readonly id: string
  readonly dim: number
  embedQuery(text: string): Promise<Float32Array>
  embedDocuments(texts: string[]): Promise<Float32Array[]>
  dispose?(): Promise<void> | void
}

export class ConflictError extends Error {
  readonly code = 'CONFLICT'
  constructor(
    readonly path: string,
    readonly expectedHash: string,
    readonly currentHash: string,
  ) {
    super(`${path} changed since it was read (expected ${expectedHash}, now ${currentHash}). Read it again, then write.`)
    this.name = 'ConflictError'
  }
}
