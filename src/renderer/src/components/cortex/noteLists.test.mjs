import assert from 'node:assert/strict'
import test from 'node:test'
import { folderNotes, groupsByKind, todayLists } from './noteLists.ts'

const rows = ['Room tone', 'Room acoustics', 'Mix notes'].map((title, i) => ({ title, path: title + '.md', folder: '', mtime: i + 1 }))
const degrees = new Map([[rows[0].path, 4], [rows[1].path, 2]])
test('folder sorting and filtering preserve the source order and full titles', () => {
  const titles = (sort, query = '') => folderNotes(rows, query, sort, degrees).map(n => n.title)
  assert.deepEqual(titles('name', '  ROOM '), ['Room acoustics', 'Room tone'])
  assert.deepEqual(titles('changed'), ['Mix notes', 'Room acoustics', 'Room tone'])
  assert.deepEqual(titles('links'), ['Room tone', 'Room acoustics', 'Mix notes'])
  assert.equal(rows[0].title, 'Room tone')
})
test('review grouping keeps every item with its kind', () => {
  const groups = groupsByKind([{ kind: 'missing', id: 1 }, { kind: 'stale', id: 2 }, { kind: 'missing', id: 3 }])
  assert.deepEqual(groups.get('missing')?.map(i => i.id), [1, 3])
  assert.equal(groups.get('stale')?.length, 1)
})
test('Today counts live findings, excludes ghosts and respects computed placements', () => {
  const nodes = rows.map(n => ({ id: n.path, title: n.title, folder: '', tags: [], links: 0, inlinks: 0 }))
  nodes[0].sortedRegion = 'Temporal'
  nodes[1].ghost = true
  nodes[2].inlinks = 1
  const state = todayLists(nodes, rows, [{ state: 'open' }, { state: 'snoozed' }], [{ state: 'open' }, { state: 'dismissed' }])
  assert.equal(state.waiting, 2)
  assert.equal(state.unplaced, 1)
  assert.deepEqual(state.orphans.map(n => n.id), [rows[0].path])
  assert.equal(state.changed[0].title, rows[2].title)
})
