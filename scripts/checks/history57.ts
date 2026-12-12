import fs from 'node:fs'
import path from 'node:path'
import { foldersOverlap, RestoreGuard } from '../../src/main/restore'
import { filterHistory, historyOf } from '../../src/renderer/src/components/chat/history'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

export default async function history57(c: Ctx): Promise<void> {
  const dir = fs.mkdtempSync(path.join(c.work, 'preview-'))
  const file = path.join(dir, 'northwind.md')
  fs.writeFileSync(file, 'draft')
  const guard = new RestoreGuard()
  let calls = 0, free = true, ok = true, files = ['northwind.md']
  const act = (write = false, id?: string, turn = 't1') => guard.run(turn, dir, write, id, async apply => {
    if (apply) calls++
    return { ok, files, added: 1, removed: 2 }
  }, () => free)
  const preview = async () => (await act()).previewId
  c.check('restore requires an explicit preview', !(await act(true)).ok)
  let id = await preview()
  c.check('preview returns an id and leaves the file alone', !!id && !calls && fs.readFileSync(file, 'utf8') === 'draft')
  c.check('another turn cannot consume the token', !(await act(true, id, 't2')).ok)
  id = await preview()
  await preview()
  c.check('a newer preview invalidates the first', !(await act(true, id)).ok)
  id = await preview()
  guard['pending']!.at -= 301000
  c.check('an old preview expires', !(await act(true, id)).ok)
  id = await preview()
  fs.appendFileSync(file, ' edited')
  c.check('edits after preview require another preview', !(await act(true, id)).ok)
  id = await preview()
  files = ['other.md']
  c.check('a provider cannot substitute a different path', !(await act(true, id)).ok)
  id = await preview()
  fs.writeFileSync(path.join(dir, files[0]), 'new')
  c.check('even a new file at a previously absent path cancels restore', !(await act(true, id)).ok)
  id = await preview()
  free = false
  c.check('a project becoming busy cancels restore', !(await act(true, id)).ok)
  free = true
  id = await preview()
  ok = false
  c.check('a failed dry run cancels restore', !(await act(true, id)).ok)
  ok = true
  files = []
  c.check('nothing to change means no token', !(await preview()))
  c.same('all refused restores have left the provider untouched', calls, 0)
  files = ['northwind.md']
  id = await preview()
  c.same('only the first confirmation writes', [(await act(true, id)).ok, (await act(true, id)).ok, calls], [true, false, 1])

  const turn = { kind: 'turn', status: 'done', durationMs: 5, ts: 8 } as const
  const items: Item[] = [
    { kind: 'user', text: 'Discarded', id: 'u', ts: 1, withdrawn: true },
    { kind: 'tool', id: 'f', name: 'Edit', input: { file_path: 'bad' }, status: 'error', ts: 2 },
    { ...turn, id: 'read' },
    { kind: 'peer', tag: 'task', title: 'Stock levels', text: 'Check', from: 'owner', ts: 9, id: 'p' },
    { kind: 'tool', id: 'g', name: 'Edit', input: { file_path: 'inventory.sql' }, status: 'done', ts: 10 },
    { ...turn, id: 'a', checkpoint: 'one', ts: 11 },
    { ...turn, id: 'b', checkpoint: 'two', undone: true, ts: 12 },
    { ...turn, id: 'c', status: 'interrupted', ts: 13 },
  ]
  const rows = historyOf('one', 'Ada', items)
  c.same('failed edits never appear', rows.map(r => r.turn.id), ['a', 'b', 'c'])
  c.same('search covers agent, title and file', filterHistory(rows, 'ADA stock SQL', 'all').map(r => r.at), ['p'])
  c.same('restored changes stay visible but cannot be restored again', filterHistory(rows, '', 'restore').map(r => r.turn.id), ['a'])
  c.same('unfinished replies stay discoverable even without an edit', filterHistory(rows, '', 'unfinished').map(r => r.turn.id), ['c'])
  const queued = historyOf('one', 'Ada', [
    { kind: 'user', id: 'first', ts: 1, text: 'First' },
    { kind: 'user', id: 'next', ts: 2, text: 'Second' },
    { ...turn, id: 'one', checkpoint: 'a', inputIds: ['first'] },
    { ...turn, id: 'two', checkpoint: 'b', inputIds: ['next'] },
  ])
  c.same('queued requests label the correct replies', queued.map(r => r.title), ['First', 'Second'])

  const { hub } = await c.freshHub('restore-overlap')
  try {
    const child = path.join(dir, 'web')
    fs.mkdirSync(child)
    c.check('only nested or identical folders overlap', foldersOverlap(child, dir) && foldersOverlap(dir, child) &&
      foldersOverlap(dir, dir) && !foldersOverlap(child, child + '-two'))
    const lead = hub.lead()!
    const owner = hub['session'](hub.createChat({ cwd: dir }), lead)
    const nested = hub['session'](hub.createChat({ cwd: child }), lead)
    owner.add({ ...turn, id: 'check', checkpoint: 'checkpoint' })
    const runtime = hub.buildRuntime(owner)
    let release!: () => void
    const writing = new Promise<void>(resolve => { release = resolve })
    let writes = 0
    runtime.rewind = async (_key, write) => {
      if (write) { writes++; await writing }
      return { ok: true, files: [file], added: 0, removed: 1 }
    }
    hub.buildRuntime = () => runtime
    const confirm = (id?: string) => hub.rewind(owner.chat.id, lead.id, 'check', !!id, id)
    const token = (await confirm()).previewId
    c.check('provider supplies the initial preview', !!token)
    const applying = confirm(token)
    await c.until('provider writer started', () => writes > 0, 2000)
    try {
      c.check('overlapping restore cannot start', !(await confirm()).ok)
      c.check('sibling projects can continue', !hub.deferForRestore(dir + '-two', () => {}))
      nested.enqueue({ kind: 'user', text: 'Review changes', origin: { kind: 'human' }, itemIds: [] })
      c.same('work arriving during a write stays queued', [nested.busy, nested.state.queued], [false, 1])
    } finally {
      release()
    }
    c.check('confirmed write completed', (await applying).ok)
    c.same('queued work starts on release and the restore runs just once', [nested.busy, nested.state.queued, writes], [true, 0, 1])
  } finally {
    await hub.dispose()
  }
}
