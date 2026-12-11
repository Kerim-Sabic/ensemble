import { describe, expect, it, vi } from 'vitest'
import type { CortexPropertyIndexRow } from '@shared/cortex-types'
import * as pane from '../TagsPane'

// The pane's util module reads window.ensemble and an alias the test runner does not have; the pure helpers do not need it.
vi.mock('../../../lib/util', () => ({ api: {}, cn: (...v: unknown[]) => v.filter(Boolean).join(' ') }))

const rows: CortexPropertyIndexRow[] = [
  { path: 'Northwind/Plan.md', title: 'Plan', folder: 'Northwind', tags: ['project', 'project/north', 'project/north/q3'], propertyNames: ['status'] },
  { path: 'Northwind/Notes.md', title: 'Notes', folder: 'Northwind', tags: ['project/north'], propertyNames: [] },
  { path: 'Ada/Ideas.md', title: 'Ideas', folder: 'Ada', tags: ['ideas', 'project/ada'], propertyNames: [] },
]

describe('tag counts and nesting', () => {
  it('counts each note once under every parent tag', () => {
    const counts = pane.tagNotes(rows)
    // Plan carries project, project/north and project/north/q3: it counts once under "project", not three times.
    expect(counts.get('project')?.size).toBe(3)
    expect(counts.get('project/north')?.size).toBe(2)
    expect(counts.get('project/north/q3')?.size).toBe(1)
  })

  it('nests a/b under a and sorts by name', () => {
    const tree = pane.tagTree(rows)
    expect(tree.map((n) => n.full)).toEqual(['ideas', 'project'])
    const project = tree.find((n) => n.full === 'project')!
    expect(project.count).toBe(3)
    expect(project.children.map((c) => c.full)).toEqual(['project/ada', 'project/north'])
    const north = project.children.find((c) => c.name === 'north')!
    expect(north.count).toBe(2)
    expect(north.children.map((c) => [c.name, c.count])).toEqual([['q3', 1]])
  })

  it('gives no tree when no note has a tag', () => {
    expect(pane.tagTree([{ path: 'a.md', title: 'a', folder: '', tags: [], propertyNames: [] }])).toEqual([])
  })
})

describe('selecting a tag', () => {
  it('a parent tag selects the notes under it', () => {
    expect(pane.notesWithTag(rows, 'project/north').map((r) => r.path)).toEqual(['Northwind/Plan.md', 'Northwind/Notes.md'])
    expect(pane.notesWithTag(rows, 'project').map((r) => r.path)).toEqual(['Northwind/Plan.md', 'Northwind/Notes.md', 'Ada/Ideas.md'])
  })

  it('does not match a tag that only shares a prefix', () => {
    expect(pane.notesWithTag(rows, 'proj')).toEqual([])
  })
})
