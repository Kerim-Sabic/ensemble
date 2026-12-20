import type { WorkCurve, WorkUnit } from './parallel-plan'
import type { PermissionLevel } from './types'

/** One check is one deliverable. No votes, hidden judges or shell commands. */
export interface ParallelJob extends WorkUnit {
  title: string
  brief: string
}

export interface ParallelOwner {
  base: string
  name: string
  provider: string
  model: string
  label: string
  effort?: string
  unknown: boolean
}

/** Only these fields cross into the preview. The caller supplies no accounts,
 * grant, filesystem root, price, elapsed time or statement of success. */
export interface ParallelPreview {
  branch: string
  commit: string
  project: string
  jobs: ParallelJob[]
  owners: ParallelOwner[]
  curve: WorkCurve[]
  selected: number
  first: string[]
  expiresAt: number
  held: { name: string; reason: string }[]
  permission: PermissionLevel
}

export interface ParallelClaim {
  batch: string
  repo: string
  job: string
  reads: string[]
  writes: string[]
  check: string
  owner: string
  profile: string
  /** Only this agent in this chat may produce the result. */
  worker: string
}

export interface ParallelInspection {
  check: string
  /** Hash of the two commits, ownership and the review, never a permission. */
  stamp?: string
  reason?: string
}
