// What the window sees of "Bring your knowledge to Cortex". The first six types are the contract Designer
// posted on the team board ("Cortex import IPC"); they live with the importer (src/cortex/import/ipc-types.ts)
// and are re-exported here, type only.
export type * from '../cortex/import/ipc-types'
import type { DetectedVault } from '../cortex/import/ipc-types'

/** A Cortex library this app knows about: made by a transfer that finished and verified. */
export interface CortexLibraryRecord {
  /** The library folder. */
  path: string
  name: string
  /** The Obsidian vault it was copied from. */
  source: string
  importedAt: number
  /** Last time a transfer or update into it ended with every file verified. */
  verifiedAt: number
  notes: number
  attachments: number
  bytes: number
  /** The plain-text report (.cortex/import-report.txt). */
  reportPath: string
}

/** Should the app offer to bring Obsidian knowledge into Cortex? */
export interface CortexImportAsk {
  ask: boolean
  /** Obsidian vaults found that have not been transferred and whose prompt was not dismissed. */
  vaults: DetectedVault[]
}
