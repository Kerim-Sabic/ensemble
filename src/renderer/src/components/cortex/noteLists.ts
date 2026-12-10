import type { CortexGraphNode, CortexNoteRow, CortexTumor, ReviewItem } from '@shared/cortex-types'

export type NoteSort = 'name' | 'changed' | 'links'

export function folderNotes(rows: CortexNoteRow[], query: string, sort: NoteSort, degrees: ReadonlyMap<string, number>) {
  const needle = query.trim().toLocaleLowerCase()
  return rows.filter(row => row.title.toLocaleLowerCase().includes(needle)).sort((a, b) => {
    const difference = sort === 'links' ? (degrees.get(b.path) ?? 0) - (degrees.get(a.path) ?? 0) : sort === 'changed' ? b.mtime - a.mtime : 0
    return difference || a.title.localeCompare(b.title) || a.path.localeCompare(b.path)
  })
}

export function todayLists(nodes: CortexGraphNode[], recent: CortexNoteRow[], review: ReviewItem[], tumors: CortexTumor[]) {
  const notes = nodes.filter(node => !node.ghost)
  return {
    changed: folderNotes(recent, '', 'changed', new Map()).slice(0, 5),
    orphans: notes.filter(node => !node.links && !node.inlinks).sort((a, b) => a.title.localeCompare(b.title)),
    unplaced: notes.filter(node => !node.region && !node.sortedRegion).length,
    waiting: review.filter(item => item.state === 'open').length + tumors.filter(item => item.state === 'open').length,
  }
}

export function groupsByKind<T extends { kind: string }>(items: T[]) {
  const groups = new Map<T['kind'], T[]>()
  for (const item of items) {
    const group = groups.get(item.kind)
    if (group) group.push(item)
    else groups.set(item.kind, [item])
  }
  return groups
}
