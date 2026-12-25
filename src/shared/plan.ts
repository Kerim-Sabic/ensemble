// The checklist an agent keeps, worked out from its plan steps.
import type { Item } from './types'

export interface PlanStep {
  text: string
  status: 'pending' | 'in_progress' | 'completed'
  /** Present-tense wording for the step while it is under way. */
  active?: string
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const STATUS = new Set(['pending', 'in_progress', 'completed'])
const status = (v: unknown): PlanStep['status'] => (STATUS.has(str(v)) ? (v as PlanStep['status']) : 'pending')

/**
 * The checklist an agent is keeping, read from its plan tools. Agents either
 * rewrite the whole list each time or add and tick off steps one by one.
 */
export function planFrom(items: Item[]): PlanStep[] {
  let list: PlanStep[] = []
  let byId = new Map<string, PlanStep>()
  let seq = 0
  let lastAt = -1
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.kind !== 'tool') continue
    const inp = (it.input && typeof it.input === 'object' ? it.input : {}) as Record<string, unknown>
    if ((it.name === 'TodoWrite' || it.name === 'Todo') && Array.isArray(inp.todos)) {
      list = (inp.todos as Record<string, unknown>[]).map((t) => ({ text: str(t.content), status: status(t.status), active: str(t.activeForm) || undefined })).filter((t) => t.text)
      byId = new Map()
      lastAt = i
    } else if (it.name === 'TaskCreate' && str(inp.subject)) {
      const id = /#(\d+)/.exec(it.output || '')?.[1] || String(++seq)
      const step: PlanStep = { text: str(inp.subject), status: 'pending', active: str(inp.activeForm) || undefined }
      byId.set(id, step)
      list = [...list, step]
      lastAt = i
    } else if (it.name === 'TaskUpdate' && str(inp.taskId)) {
      const step = byId.get(str(inp.taskId))
      if (!step) continue
      if (inp.status === 'deleted') list = list.filter((x) => x !== step)
      else if (inp.status) step.status = status(inp.status)
      if (str(inp.subject)) step.text = str(inp.subject)
      lastAt = i
    }
  }
  // A finished plan from an earlier request is history, not the plan.
  if (list.length && list.every((s) => s.status === 'completed')) {
    for (let i = lastAt + 1; i < items.length; i++) if (items[i].kind === 'user') return []
  }
  return list
}
