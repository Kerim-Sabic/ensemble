import type { Item } from '@shared/types'
import { touchedFiles } from '../../lib/derive'

type Turn = Extract<Item, { kind: 'turn' }>
export interface Change {
  accountId: string
  agent: string
  title: string
  at: string
  turn: Turn
  files: string[]
  canRestore: boolean
}

// Only completed transcript segments belong to the timeline. A tool that failed
// or a message that was withdrawn must never count as an edit.
export function historyOf(accountId: string, agent: string, items: Item[]): Change[] {
  const result: Change[] = []
  const byId = new Map(items.map(item => [item.id, item]))
  let start = 0
  for (let i = 0; i < items.length; i++) {
    const turn = items[i]
    if (turn.kind !== 'turn') continue
    const rows = items.slice(start, i)
    start = i + 1
    const files = touchedFiles(rows.filter(r => r.kind === 'tool' && r.status === 'done')).map(f => f.path)
    if (!files.length && !turn.checkpoint && turn.status === 'done') continue
    const inputs = turn.inputIds ? turn.inputIds.map(id => byId.get(id)) : rows
    const task = inputs.find(r => r?.kind === 'peer' && r.tag === 'task')
    const user = inputs.find(r => r?.kind === 'user' && !r.withdrawn && !r.queued)
    const reply = rows.findLast(r => r.kind === 'assistant' && r.text.trim())
    const label = (task?.kind === 'peer' && task.title) || (user?.kind === 'user' && user.text) || (reply?.kind === 'assistant' && reply.text)
    const title = label ? label.trim().split('\n')[0].replace(/[*`#]/g, '').trim() : ''
    result.push({ accountId, agent, title: title || (files.length ? 'File changes' : turn.status === 'done' ? 'File checkpoint' : 'Unfinished reply'),
      turn, files, canRestore: !!turn.checkpoint && !turn.undone, at: reply?.id || task?.id || user?.id || turn.id })
  }
  return result
}

export function filterHistory(rows: Change[], query: string, scope: 'all' | 'restore' | 'unfinished'): Change[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return rows.filter(r => {
    if (scope === 'restore' && !r.canRestore) return false
    if (scope === 'unfinished' && r.turn.status === 'done') return false
    if (!words.length) return true
    const text = [r.title, r.agent, ...r.files].join(' ').toLowerCase()
    return words.every(word => text.includes(word))
  })
}
