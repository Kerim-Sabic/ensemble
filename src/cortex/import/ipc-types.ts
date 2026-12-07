// The shapes the Ensemble UI calls ("Cortex import IPC" on the team board). Copied verbatim from
// src/shared/cortex-types.ts on Ensemble's cortex-ui branch; do not rename them here.

export interface DetectedVault {
  path: string
  name: string
  lastOpened?: number
  open?: boolean
}

export interface CortexImportAttention {
  kind: 'unresolved' | 'orphans' | 'large' | 'bases' | 'other'
  title: string
  detail: string
}

export interface CortexImportPreview {
  path: string
  name: string
  notes: number
  attachments: number
  bytes: number
  links: number
  unresolvedLinks: number
  unresolvedTargets: number
  orphans: number
  largeNotes: number
  largestBytes: number
  bases: number
  canvases: number
  tags: number
  attention: CortexImportAttention[]
  scannedMs: number
}

export type CortexImportPhase = 'read' | 'copy' | 'check' | 'links' | 'index' | 'done' | 'error' | 'cancelled'

export interface CortexImportEvent {
  id: string
  phase: CortexImportPhase
  done: number
  total: number
  file?: string
  etaMs?: number
  message?: string
}

export interface CortexImportResult {
  id: string
  destination: string
  notes: { copied: number; checked: number; total: number }
  attachments: { copied: number; checked: number; total: number }
  linksKept: number
  linksRewritten: number
  sourceUntouched: boolean
  elapsedMs: number
  review: number
  reportPath: string
}

// ---- Added by the importer (not in Designer's first contract) ----

/** What is at a destination for a vault. */
export interface CortexImportStatus {
  /** none: nothing there. interrupted: a transfer stopped part way; starting again resumes it. complete: finished; use update to bring over later changes. */
  state: 'none' | 'interrupted' | 'complete'
  destination: string
  startedAt?: number
  finishedAt?: number
}

export interface CortexImportVerify {
  /** Every file in the vault is in the library with the same SHA-1, and links resolve the same way. */
  ok: boolean
  checked: number
  identical: number
  bytes: number
  missing: number
  /** Changed in the vault after the transfer: run an update. */
  sourceChanged: number
  /** Different in the library from what the transfer wrote (edited in Cortex, or damaged). */
  damaged: number
  notImported: number
  madeInCortex: number
  linksIdentical: boolean | null
  durationMs: number
  examples: string[]
}
