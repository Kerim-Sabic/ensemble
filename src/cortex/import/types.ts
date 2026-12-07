import type { LinkExample, LinkStats, SyntaxStats } from './analyze'
import type { NameProblem } from './names'
import type { PluginInfo } from './obsidian'
import type { SkippedEntry } from './scan'

export type { LinkExample, LinkStats, SyntaxStats, NameProblem, PluginInfo, SkippedEntry }

export interface VaultCandidate {
  path: string
  name: string
  /** ISO time Obsidian last opened it, when the registry says. */
  lastOpened?: string
  /** Obsidian has this vault open right now. */
  open?: boolean
  exists: boolean
  /** "registry": listed by Obsidian's own vault list. "scan": found by looking for a .obsidian folder. */
  source: 'registry' | 'scan'
  /** The registry file it came from. */
  registry?: string
}

export type AttentionLevel = 'info' | 'warn' | 'error'

export interface AttentionItem {
  level: AttentionLevel
  code: string
  message: string
  count?: number
  examples?: string[]
}

export interface TypeCount {
  count: number
  bytes: number
}

export interface ImportPreview {
  src: string
  name: string
  durationMs: number
  counts: {
    notes: number
    attachments: number
    canvases: number
    bases: number
    folders: number
    /** Everything an import copies, settings files included. */
    files: number
    skipped: number
  }
  totalBytes: number
  noteBytes: number
  /** Notes with no link to or from another note. */
  orphans: number
  /** Different tags in use. */
  tags: number
  /** Notes over 256 KB, which slow most editors down. */
  largeNotes: number
  largestNoteBytes: number
  attachmentsByType: Record<string, TypeCount>
  topExtensions: { ext: string; count: number; bytes: number }[]
  largestFiles: { rel: string; bytes: number }[]
  skipped: Record<string, number>
  skippedExamples: SkippedEntry[]
  dataview: SyntaxStats['dataview']
  templater: SyntaxStats['templater']
  otherSyntax: { tasksBlocks: number; queryBlocks: number; baseBlocks: number; excalidrawNotes: number; kanbanNotes: number }
  plugins: { community: PluginInfo[]; core: string[] }
  attachmentPolicy: { mode: string; folder?: string }
  linkFormat: { format: 'wikilink' | 'markdown'; relative: boolean }
  links: LinkStats
  filenames: {
    problems: NameProblem[]
    caseClashes: string[][]
    maxPathLength: number
    longPaths: number
  }
  unclosedFrontmatter: string[]
  notesNotRead: string[]
  estimate: { seconds: number; basis: string }
  attention: AttentionItem[]
}

export interface ImportProgress {
  phase: 'scan' | 'analyze' | 'copy' | 'verify' | 'links' | 'finalize' | 'done'
  filesDone: number
  filesTotal: number
  bytesDone: number
  bytesTotal: number
  current?: string
  elapsedMs: number
}

export interface RenamedFile {
  path: string
  dest: string
  reasons: string[]
}

export interface Failure {
  path: string
  error: string
}

export interface ImportOptions {
  mode?: 'new' | 'update'
  signal?: AbortSignal
  onProgress?: (p: ImportProgress) => void
  /** Files copied at once. Default 8. */
  concurrency?: number
  /** Check every file in the library by hash ("all", the default for a new import) or only the ones copied in this run. */
  verify?: 'all' | 'changed'
  /** Compare link resolution before and after. On by default. */
  linkParity?: boolean
  /** Also copy a .git folder. */
  includeGit?: boolean
  /** Treat the destination as Windows or as case-insensitive instead of detecting it. For tests. */
  destPlatform?: { windows: boolean; caseInsensitive: boolean }
  /** Read and write in pieces of this size. Default 1 MiB. */
  chunkBytes?: number
}

export interface LinkParity {
  src: Pick<LinkStats, 'total' | 'toNotes' | 'toFiles' | 'unresolved' | 'digest'>
  dest: Pick<LinkStats, 'total' | 'toNotes' | 'toFiles' | 'unresolved' | 'digest'>
  identical: boolean
}

export interface Tally {
  total: number
  copied: number
  checked: number
}

export interface ImportReport {
  version: 1
  generatedAt: string
  source: { path: string; name: string }
  dest: string
  mode: 'new' | 'update'
  status: 'complete' | 'cancelled' | 'failed'
  ok: boolean
  durationMs: number
  peakRssBytes: number
  counts: {
    files: number
    bytes: number
    copied: number
    bytesCopied: number
    unchanged: number
    dirs: number
    settingsFiles: number
    removedInSource: number
  }
  verification: { mode: 'all' | 'changed'; checked: number; ok: number; failed: string[] }
  linkParity?: LinkParity
  skipped: Record<string, number>
  skippedExamples: SkippedEntry[]
  renamed: RenamedFile[]
  failures: Failure[]
  conflicts: string[]
  warnings: string[]
  /** Notes and attachments told apart: how many there are, how many this run copied, how many were read back and matched. */
  breakdown: { notes: Tally; attachments: Tally; /** Canvas and Base files. */ boards: Tally }
  /** The vault's files, sizes and times were the same before and after the run. */
  sourceUntouched: boolean
  preview: Omit<ImportPreview, 'attention' | 'durationMs' | 'estimate'>
  attention: AttentionItem[]
  summary: string
}

export interface ImportResult {
  status: 'complete' | 'cancelled' | 'failed'
  /** Every file copied and hash-verified, no failures, link resolution identical. */
  ok: boolean
  mode: 'new' | 'update'
  src: string
  dest: string
  report: ImportReport
  reportPath: string
  summary: string
}

export interface VerifyOptions {
  signal?: AbortSignal
  onProgress?: (p: ImportProgress) => void
  concurrency?: number
  /** Skip hashing the source: compare the library to the manifest and the source's size and time only. */
  quick?: boolean
  linkParity?: boolean
}

export interface VerifyResult {
  /** Every file in the source is in the library with the same SHA-1, and links resolve the same way. */
  ok: boolean
  checked: number
  identical: number
  bytes: number
  missingInDest: string[]
  /** Changed in the source after the import. Run an update. */
  sourceChanged: string[]
  /** Different in the library from what the import wrote: edited in Cortex or damaged. */
  destModified: string[]
  /** Source files the manifest has never seen. */
  notImported: string[]
  /** Files in the library the import did not put there (made in Cortex). Not an error. */
  extraInDest: number
  linkParity?: LinkParity
  durationMs: number
}
