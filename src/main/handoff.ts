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
}

const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')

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
  const signature = digest([input.to.trim().toLowerCase(), input.title.trim(), input.brief.trim(),
    input.model, input.effort, input.worktree, [...new Set(after.map(x => String(x).trim().toLowerCase()).filter(Boolean))].sort()])
  const previous = tasks.find(t => t.from === from && t.handoff && (key ? t.handoff.key === key :
    !t.handoff.key && t.handoff.signature === signature && ['queued','running','interrupted'].includes(t.status)))
  if (previous) {
    if (previous.handoff!.signature !== signature) return 'This request key already belongs to a different assignment. Check the existing task ' + previous.id + '.'
    return 'Task ' + previous.id + ' is already recorded (' + previous.status + '). This request started no additional work.'
  }
  return { key, signature, attempt: 0 }
}
