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

/** One note in the property index: its tags (inline #tags and YAML tags, lower case, nested as a/b) and its frontmatter property names. */
export interface CortexPropertyIndexRow {
  path: string
  title: string
  folder: string
  tags: string[]
  propertyNames: string[]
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
  /**
   * Where the last Re-sort put a note that has no region of its own (derived, kept in <library>/.cortex/resort.json,
   * the note is not changed). The frontmatter region always wins. Same vocabulary as `region`.
   */
  sortedRegion?: string
  /** The topic group the last Re-sort put the note in (an id of CortexResortReport.topics). */
  topic?: string
  /** Set when the last diagnosis marked this note as a suspect (a "tumor"): drawn red on the brain. Open ones only. */
  tumor?: { id: string; likelihood: number; kind: CortexTumorKind }
}

export interface CortexGraphEdge {
  source: string
  target: string
  suggested?: boolean
  /** 0 to 1, for suggested links. */
  weight?: number
}

/** What an agent read or wrote in the library, for the firing-pulse overlay. */
/** Obsidian's Daily notes and Templates settings for this library (.obsidian/daily-notes.json and templates.json,
 *  or the copies an import keeps in .cortex/obsidian-settings/). Empty when the library has none. */
export interface CortexNoteSettings {
  daily?: { folder?: string; format?: string; template?: string }
  templates?: { folder?: string; dateFormat?: string; timeFormat?: string }
}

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

// ───────────── Re-sort: go through every note, place it, find better connections (contract on the team board: "Cortex re-sort") ─────────────
//
// Re-sort never edits a note by itself. It computes a layout and proposals and keeps them in <library>/.cortex/resort.json.
// The only thing that writes into notes is accepting a suggested link (append-only, with the note's hash, so a change made
// meanwhile is refused, not lost), and only after the person confirms.

export interface CortexResortOptions {
  /** Keep the result (<library>/.cortex/resort.json) so the graph and the reader use it. Default true. false = a preview only. */
  keep?: boolean
  /** The weakest similarity (0 to 1) a suggested link may have. Default 0.62 on meaning, 0.35 on words. */
  minScore?: number
  /** At most this many suggested links in the report, strongest first. Default 200. */
  maxSuggestions?: number
}

/** One of the lobes a note is placed in. `region` is a brain_region-style name the brain view already understands. */
export interface CortexResortRegion {
  /** e.g. "Prefrontal cortex (plans, decisions and projects)": the name the brain view places by (see graph/brain/anatomy.ts). */
  region: string
  /** What goes in this lobe, in plain words, for the legend. */
  meaning: string
  notes: number
  /** Hex colour of the lobe, the same in light and dark. */
  color: string
}

/** A group of notes about the same thing, found from meaning and links. Colours the graph when "Topic" is chosen. */
export interface CortexResortTopic {
  id: string
  /** Two to four words from the notes themselves, e.g. "Pricing and plans". */
  name: string
  notes: number
  /** The lobe most of its notes are in. */
  region: string
  /** Hex colour, stable for this topic across re-sorts when it still holds the same notes. */
  color: string
  /** The words that name it. */
  terms: string[]
}

export interface CortexResortPlacement {
  path: string
  /** The lobe. For a note with its own brain_region this is that region and `source` is 'note'. */
  region: string
  /** 0 to 1. */
  confidence: number
  source: 'note' | 'links' | 'meaning' | 'words'
  topic: string
}

export interface CortexResortSuggestion {
  source: string
  target: string
  /** 0 to 1. */
  score: number
  /** One plain sentence: "Both are about pricing; they share: yearly, tiers". */
  why: string
}

export interface CortexResortReport {
  /** epoch ms */
  at: number
  elapsedMs: number
  notes: number
  /** 'meaning' = placed and linked by the embedding model; 'words' = the model is not ready, so word overlap was used. */
  mode: 'meaning' | 'words'
  placed: {
    total: number
    /** Notes that had no region before and have one now. */
    wasUnplaced: number
    byNote: number
    byLinks: number
    byMeaning: number
  }
  regions: CortexResortRegion[]
  topics: CortexResortTopic[]
  placements: CortexResortPlacement[]
  /** Links the notes do not have yet, strongest first. Not written until accepted. */
  suggestions: CortexResortSuggestion[]
  /** Notes nothing links to or from, each with the best links to give it. */
  orphans: { path: string; best: CortexResortSuggestion[] }[]
  /** Notes that look like the same note twice. */
  duplicates: { a: string; b: string; score: number }[]
  /** Link targets that match no note, most linked first: notes worth creating. */
  missing: { target: string; from: string[] }[]
}

export interface CortexResortProgress {
  phase: 'reading' | 'placing' | 'linking' | 'naming' | 'done' | 'error'
  done: number
  total: number
  message?: string
}

export interface CortexAcceptResult {
  /** The batch these links were written in: cortexUndoLinks(batch) takes exactly those lines back out. */
  batch: string
  written: number
  /** Pairs that were not written, with why (the note changed meanwhile, it cannot be edited, the link is already there). */
  refused: { source: string; target: string; reason: string }[]
}

/** A note close in meaning to another, for the reader's "Related" list. */
export interface CortexRelated {
  path: string
  title: string
  folder: string
  /** 0 to 1. */
  score: number
  /** True when the notes already link to each other. */
  linked: boolean
}

// ───────────── Diagnose: say what is going wrong, and Cortex finds the notes behind it ("tumors") ─────────────
//
// The person describes a symptom in their own words ("my models make bad animations"). Cortex looks at what actually
// happened (the chats where that went wrong, which notes the agents read in them), at the notes about the subject
// (stale, contradicting, thin, duplicated) and at the links that steer what gets found, then names the notes that
// are likely behind it, with evidence, and marks them as tumors. It can say the cause is NOT in Cortex.
// The person then rewrites, rewires or removes each one. Nothing changes without their yes; removing moves the
// note to <library>/.cortex/removed/ (restorable), it never deletes.

export type CortexTumorKind = 'misleading' | 'outdated' | 'contradicts' | 'duplicate' | 'bad-link' | 'thin' | 'noise'

export interface CortexLinkPair {
  source: string
  target: string
}

export interface CortexEvidence {
  kind: 'read-in-bad-chat' | 'contradiction' | 'stale' | 'duplicate' | 'link' | 'quote'
  /** One plain sentence: "Read by 4 of the 6 chats where the animations came out wrong". */
  text: string
  chatId?: string
  chatTitle?: string
  /** epoch ms */
  at?: number
  /** The other note involved: the one it contradicts, duplicates, or links to. */
  path?: string
  /** An exact line from the suspect note that shows the problem. */
  quote?: string
}

export interface CortexTumor {
  /** Stable: the same note and kind keep their id across diagnoses. */
  id: string
  path: string
  title: string
  kind: CortexTumorKind
  /** 0 to 1: how likely this note is behind the symptom. */
  likelihood: number
  /** 'likely' from 0.65 up, otherwise 'possible'. Said plainly in the window; never shown as certain. */
  confidence: 'likely' | 'possible'
  /** One short paragraph, plain words: what is wrong, and how it leads to the symptom. */
  why: string
  evidence: CortexEvidence[]
  /** What rewriting would change, in one sentence. */
  rewriteHint: string
  /** Links to cut and to add, ready to apply, when the problem is in the wiring. */
  rewire?: { cut: CortexLinkPair[]; add: (CortexLinkPair & { why: string })[] }
  state: 'open' | 'rewritten' | 'rewired' | 'removed' | 'dismissed'
  diagnosisId: string
  at: number
}

export interface CortexDiagnosis {
  id: string
  symptom: string
  at: number
  elapsedMs: number
  /** How it was looked into. judged: a model read the evidence and wrote the reasons; false = evidence only. */
  looked: { chats: number; chatsWithSymptom: number; notes: number; judged: boolean }
  /** In plain words: what was found. May say the cause is not in Cortex. */
  verdict: string
  inCortex: 'yes' | 'maybe' | 'no'
  tumors: CortexTumor[]
}

export interface CortexDiagnoseProgress {
  phase: 'chats' | 'notes' | 'judging' | 'done' | 'error'
  done: number
  total: number
  message?: string
}

export type CortexTumorAction =
  /** Ask for a rewritten version of the note (nothing is saved). Answers with `proposal`. */
  | { do: 'propose-rewrite' }
  /** Save the text the person chose (their edit of the proposal, or the proposal). `hash` is the note's hash from the proposal: a change made meanwhile is refused. */
  | { do: 'apply-rewrite'; text: string; hash: string }
  /** Cut and add links. Cutting removes the [[link]] from the source note's text; adding appends one. */
  | { do: 'apply-rewire'; cut: CortexLinkPair[]; add: CortexLinkPair[] }
  /** Move the note to <library>/.cortex/removed/. */
  | { do: 'remove' }
  | { do: 'restore' }
  | { do: 'dismiss' }

export interface CortexTumorResult {
  tumor: CortexTumor
  proposal?: { before: string; after: string; summary: string; hash: string }
  /** Why nothing was done (the note changed meanwhile, it cannot be edited, a model is not available). */
  refused?: string
}

/** What taking a batch of written links back out did: a note that changed since is left alone and listed. */
export interface CortexUndoResult {
  undone: number
  refused: { source: string; reason: string }[]
}

// ───────────── Cortex in Claude Code and Claude Desktop (src/main/cortex/connect.ts) ─────────────

export type CortexConnectTarget = 'claude-code' | 'claude-desktop'

/** Whether Cortex is registered with one Claude app, read from its own config file. */
export interface CortexConnectStatus {
  target: CortexConnectTarget
  /** The config file that holds the entry. */
  file: string
  /** The app's folders are on this computer. */
  installed: boolean
  /** A "cortex" server is in the file. */
  connected: boolean
  /** It is Ensemble's and points at this copy of Ensemble. */
  current: boolean
  /** A "cortex" server that is not Ensemble's is there. */
  foreign: boolean
  error?: string
}

/** Exactly what connecting changes, shown before anything is written. */
export interface CortexConnectPlan {
  target: CortexConnectTarget
  file: string
  /** The file does not exist yet and will be made. */
  creates: boolean
  /** A different "cortex" entry is replaced. */
  replaces: boolean
  /** Other servers in the file, kept as they are. */
  keeps: string[]
  /** The entry added, as JSON. */
  add: string
  /** The same, as a Claude Code command a person could run instead. */
  command?: string
  /** What to do for the app to load it. */
  restart: string
  /** Claude Code only: the optional skill that tells Claude when to use Cortex (allowed: not there, or Ensemble's own). */
  skill?: { file: string; text: string; allowed: boolean; exists: boolean }
  error?: string
}

export interface CortexConnectResult {
  ok: boolean
  /** The copy of the file made before it was changed. */
  backup?: string | null
  /** The skill file written, when one was. */
  skill?: string
  error?: string
  status: CortexConnectStatus
}
