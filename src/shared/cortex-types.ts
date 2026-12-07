// Shapes shared by the Cortex window and its main-side service (src/main/cortex).
// Hit and Note follow the contract of the Cortex engine (src/cortex),
// so the engine can replace the stopgap library behind src/main/cortex/library.ts without the window noticing.

export interface CortexLibraryInfo {
  name: string
  path: string
  notes: number
  /** ms since epoch of the last scan. */
  indexedAt: number
}

export interface CortexTreeNode {
  name: string
  /** Folder path relative to the library, forward slashes. '' is the library itself. */
  path: string
  /** Notes in this folder and below. */
  count: number
  children: CortexTreeNode[]
  /** Notes directly in this folder, newest first, only filled when asked for. */
  notes?: CortexNoteRow[]
}

export interface CortexNoteRow {
  path: string
  title: string
  folder: string
  type?: string
  updated?: string
  mtime: number
}

export interface CortexHit {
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
  /** 'chat' hits come from chat search, later. */
  kind: 'note' | 'chat'
}

export interface CortexOutlineItem {
  level: number
  text: string
  line: number
}

/** A fact the note carries with where it came from. */
export interface CortexSourceRef {
  kind: 'primary' | 'secondary' | 'unverified'
  who: string
  date?: string
  /** 0-based line in the note the badge belongs to. */
  line: number
}

export interface CortexFlag {
  kind: 'superseded' | 'expiring' | 'expired' | 'contested' | 'unsourced' | 'stale'
  label: string
  detail?: string
  line?: number
}

export interface CortexNote {
  path: string
  title: string
  folder: string
  content: string
  truncated?: boolean
  mtime: number
  /** Hash of the file as it is on disk now. Pass it back as expectedHash when saving. */
  hash: string
  /** Frontmatter, flat: lists are joined with ", ". */
  props: [string, string][]
  outline: CortexOutlineItem[]
  /** Notes this one links to (resolved paths) and notes that link here. */
  links: { path: string; title: string }[]
  backlinks: { path: string; title: string; snippet: string }[]
  /** Link targets that do not exist yet. */
  missing: string[]
  sources: CortexSourceRef[]
  flags: CortexFlag[]
  /** Pictures and files embedded or linked from the note, resolved against the library. */
  media: CortexMedia[]
  words: number
}

export interface CortexMedia {
  /** As written in the note. */
  ref: string
  /** Relative to the library when found, otherwise null. */
  path: string | null
  name: string
  kind: 'image' | 'audio' | 'video' | 'pdf' | 'file'
  bytes?: number
}

export type CortexSaveResult =
  | { ok: true; hash: string; mtime: number }
  | { ok: false; conflict: true; theirsHash: string; theirs: string }
  | { ok: false; conflict?: false; error: string }

export type ReviewKind = 'conflict' | 'unsourced' | 'stale' | 'superseded' | 'expiring' | 'orphans' | 'missing'

export interface ReviewItem {
  id: string
  kind: ReviewKind
  /** The claim or the finding, in one sentence. */
  title: string
  /** Why it was flagged, in plain words. */
  why: string
  path?: string
  line?: number
  /** For group items (orphans, missing notes): the notes or names involved. */
  group?: string[]
  /** What Cortex suggests doing. */
  suggest: string
  /** Who or what found it. */
  by: string
  /** ms since epoch the finding is about (a note's mtime or updated date). */
  at: number
  /** Quotes with their source, for conflicts and unsourced claims. */
  evidence?: { label: string; text: string; source?: { kind: 'primary' | 'secondary' | 'unverified'; who: string; date?: string } }[]
  /** For a proposed change: the old line and the new one. */
  change?: { from: string; to: string }
  state: 'open' | 'snoozed' | 'dismissed' | 'accepted'
}

export interface CortexGraphNode {
  id: string
  title: string
  folder: string
  type?: string
  tags: string[]
  created?: string
  updated?: string
  links: number
  inlinks: number
  ghost?: boolean
  orphan?: boolean
  /** Frontmatter status, when the note has one. */
  status?: string
  /** Frontmatter brain_region as written, e.g. "Temporal lobe (semantic memory)". The brain view places the note by it. */
  region?: string
}

export interface CortexGraphEdge {
  source: string
  target: string
  suggested?: boolean
  /** 0 to 1, for suggested links. */
  weight?: number
}

/** What an agent read or wrote in the library, for the firing-pulse overlay. */
export interface CortexActivity {
  path: string
  agent: string
  /** A key of the teammate colours (clay, violet, ...). */
  accent: string
  kind: 'read' | 'write'
  at: number
}

/**
 * The contract of the brain component (@ensemble/cortex-graph, built as a standalone package first).
 * The Graph tab mounts it with exactly these props. Until it exists a small placeholder draws the same data.
 */
export interface CortexGraphProps {
  nodes: CortexGraphNode[]
  edges: CortexGraphEdge[]
  activity: CortexActivity[]
  focus?: string
  depth?: 1 | 2 | 3
  mode?: 'local' | 'global'
  colorBy?: 'region' | 'folder' | 'type' | 'tag'
  onOpen(path: string): void
  onAcceptSuggestion?(a: string, b: string): void
}

export interface CortexGraphData {
  nodes: CortexGraphNode[]
  edges: CortexGraphEdge[]
  totals: { notes: number; links: number; missing: number; orphans: number }
}

// ───────────── Bring your knowledge to Cortex (contract on the team board: "Cortex import IPC") ─────────────

// The transfer's shapes have one home: the importer (src/cortex/import/ipc-types.ts).
export type { DetectedVault, CortexImportAttention, CortexImportPreview, CortexImportPhase, CortexImportEvent, CortexImportResult } from '../cortex/import/ipc-types'
import type { CortexImportEvent, CortexImportPreview, CortexImportResult, DetectedVault } from '../cortex/import/ipc-types'
