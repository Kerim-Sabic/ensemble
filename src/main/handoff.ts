import { createHash } from 'node:crypto'
import type { Task } from '../shared/types'

export interface Assignment {
  to: string
  title: string
  brief: string
  model?: string
  effort?: string
  after?: string[] | string
  worktree?: boolean
  requestKey?: string
  /** Makes the task an independent review of finished tasks or of files (src/shared/task-contract.ts). */
  review?: { of?: string[] | string; files?: string[]; replaces?: string }
  /** Reviews whose acceptance the task needs before it starts. `after` only waits for a task to finish. */
  afterApproval?: string[] | string
  /** What whoever takes the task must be able to do (src/shared/task-needs.ts). */
  needs?: string[]
}

const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const ids = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value : String(value || '').split(/[\s,]+/)).map(x => String(x).trim().toLowerCase()).filter(Boolean))].sort()

/**
 * What a request says beyond the fields a signature always covered: that it is a review, the
 * approvals it waits for, and what its owner must be able to do. Undefined when it says none of
 * these, so every request from before they existed keeps the signature it had. With them bound, a
 * repeated key cannot acknowledge a task that was handed out without the review or the approval.
 */
function contractOf(input: Assignment): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {}
  const review = input.review
  if (review !== undefined && review !== null) {
    const r = typeof review === 'object' ? review : {}
    const files = [...new Set((Array.isArray(r.files) ? r.files : []).map(x => String(x).trim()).filter(Boolean))].sort()
    out.review = { of: ids(r.of), files, replaces: String(r.replaces || '').trim().toLowerCase() }
  }
  const approvals = ids(input.afterApproval)
  if (approvals.length) out.afterApproval = approvals
  const needs = (Array.isArray(input.needs) ? input.needs : []).map(x => String(x).trim().toLowerCase()).filter(Boolean).sort()
  if (needs.length) out.needs = needs
  return Object.keys(out).length ? out : undefined
}

/**
 * A request key names the operation, not a specific send attempt. A different caller
 * may use the same key. The caller cannot fetch someone else's result by guessing it.
 * The signature binds the original request, before automatic owner or model choices.
 */
export function admitAssignment(input: Assignment, from: string, tasks: Task[]): string | NonNullable<Task['handoff']> {
  const provided = input.requestKey !== undefined
  if (provided && (typeof input.requestKey !== 'string' || !/^[a-zA-Z0-9_.:-]{1,96}$/.test(input.requestKey))) {
    return 'Use a stable request key of up to 96 letters, digits, periods, underscores, hyphens or colons.'
  }
  const key = provided ? digest([from, input.requestKey]) : undefined
  const after = Array.isArray(input.after) ? input.after : String(input.after || '').split(/[\s,]+/)
  const fields: unknown[] = [input.to.trim().toLowerCase(), input.title.trim(), input.brief.trim(),
    input.model, input.effort, input.worktree, [...new Set(after.map(x => String(x).trim().toLowerCase()).filter(Boolean))].sort()]
  const contract = contractOf(input)
  const signature = digest(contract ? [...fields, contract] : fields)
  const previous = tasks.find(t => t.from === from && t.handoff && (key ? t.handoff.key === key :
    !t.handoff.key && t.handoff.signature === signature && ['queued','running','interrupted'].includes(t.status)))
  if (previous) {
    if (previous.handoff!.signature !== signature) return 'This request key already belongs to a different assignment. Check the existing task ' + previous.id + '.'
    return 'Task ' + previous.id + ' is already recorded (' + previous.status + '). This request started no additional work.'
  }
  return { key, signature, attempt: 0 }
}
