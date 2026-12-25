// "What's new" as a tour (9.0): when it comes first, what each button does, and that it promises only what the notes say.
import fs from 'node:fs'
import path from 'node:path'
import { newSince, notesFor, opensWith, releases, type Release } from '../../src/shared/changelog'
import type { Item } from '../../src/shared/types'
import type { Shown } from '../../src/shared/preview'
import { addChat, CHAPTERS, complete, stepTo, textOf, tryOf, type ChapterId, type Facts } from '../../src/renderer/src/components/whatsnew/tries'
import type { Ctx } from './ctx'

export default async function checks(c: Ctx): Promise<void> {
  // ---- what the window opens with ----
  c.same('tour: first when its version is among those since the last one', [['9.0.0', '8.7.0'], ['9.0.1', '8.7.0'], ['9.4.0', '8.0.1'], ['9.0.0', undefined]].map(([now, was]) => opensWith(now!, was)), ['tour', 'tour', 'tour', 'tour'])
  c.same('tour: the notes first for a small update after it, and always before it', [['9.0.1', '9.0.0'], ['9.1.0', '9.0.3'], ['9.0.1', undefined], ['8.7.0', '8.6.0'], ['8.7.0', undefined]].map(([now, was]) => opensWith(now!, was)), ['notes', 'notes', 'notes', 'notes', 'notes'])
  const all: Release[] = ['9.0.2', '9.0.1', '9.0.0', '8.7.0'].map((version) => ({ version, body: version }))
  const v = (l: Release[]): string[] => l.map((r) => r.version)
  c.same('tour: the notes always hold 9.0.0, so the tour can be taken from them', [v(notesFor(all, '9.0.2', '9.0.1')), v(notesFor(all, '9.0.1')), v(notesFor(all, '9.0.0', '8.7.0'))], [['9.0.2', '9.0.0'], ['9.0.1', '9.0.0'], ['9.0.0']])
  c.same('tour: before it nothing about it is listed', v(notesFor(all, '8.7.0')), ['8.7.0'])
  c.same('tour: the older rule for what is new stays', v(newSince(all, '9.0.2', '9.0.1')), ['9.0.2'])

  // ---- what there is to try ----
  const turn = (id: string, more: object = {}): Item => ({ id, ts: 1, kind: 'turn', status: 'done', durationMs: 1, steps: 3, ...more }) as Item
  const tool = { id: 't', ts: 1, kind: 'tool', name: 'Write', status: 'done' } as unknown as Item
  const page = (id: string, more: Partial<Shown> = {}): Shown => ({ id, chatId: 'a', kind: 'page', title: id, at: 1, from: 'found', version: 1, ...more })
  const none: Facts = { looking: false }
  const ids = CHAPTERS.map((x) => x.id)
  const kind = (id: ChapterId, f: Facts): string => { const t = tryOf(id, f); return !t ? 'none' : 'hint' in t ? 'hint' : t.act.kind }
  c.same('tour: seven chapters, in this order', ids, ['watch', 'point', 'card', 'side', 'undo', 'quick', 'less'])
  c.same('tour: with nothing to try yet a line says when it comes, and only the bar opens', ids.map((id) => kind(id, none)), ['hint', 'hint', 'hint', 'hint', 'hint', 'quick', 'none'])
  c.same('tour: while it is still looking it says neither', ids.map((id) => kind(id, { looking: true })), ['none', 'none', 'none', 'none', 'none', 'quick', 'none'])
  const f = addChat({ looking: false, chat: 'open' }, { id: 'a', lead: 'L', rows: { L: [tool, turn('one', { checkpoint: 'x' }), turn('two')] }, shown: [page('found'), page('shown', { from: 'shown' }), page('pic', { kind: 'picture', from: 'shown' })] })
  c.same('tour: with work, each button leads to its own place', ids.map((id) => { const t = tryOf(id, f); return t && 'act' in t ? t.act : null }), [
    { kind: 'live', chatId: 'a' }, { kind: 'point', chatId: 'a', shownId: 'shown' }, { kind: 'reveal', at: { chatId: 'a', accountId: 'L', itemId: 'two' } }, { kind: 'side', chatId: 'open' },
    { kind: 'reveal', at: { chatId: 'a', accountId: 'L', itemId: 'one' } }, { kind: 'quick' }, null,
  ])
  c.check('tour: everything found ends the looking', complete(f) && !complete(none))
  const older = addChat(f, { id: 'b', lead: 'L', rows: { L: [tool, turn('old', { checkpoint: 'x' })] }, shown: [page('old', { from: 'shown' })] })
  c.same('tour: an older chat never takes the place of a newer one', older, f)
  c.same('tour: plain talk, a stopped reply and a picture are nothing to try', addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('talk', { steps: 0 }), turn('cut', { status: 'interrupted' })] }, shown: [page('p', { kind: 'picture' })] }), none)
  const undo = (undos: { turnId?: string; files: number; state: string }[]): string | undefined => addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('one'), turn('two', { undone: true, checkpoint: 'x' })] }, undos }).undo?.itemId
  c.same('tour: only changes that can still be taken back', [undo([{ turnId: 'one', files: 2, state: 'done' }]), undo([{ turnId: 'one', files: 2, state: 'undone' }]), undo([{ turnId: 'one', files: 0, state: 'done' }]), undo([{ turnId: 'gone', files: 2, state: 'done' }]), undo([])], ['one', undefined, undefined, undefined, undefined])
  const covered = addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('one', { checkpoint: 'x' })] }, undos: [{ turnId: 'one', turnIds: ['one'], files: 2, state: 'undone' }] })
  c.check('tour: a request taken back already is not offered again by its reply', !covered.undo)
  const off = tryOf('undo', { looking: false, noUndo: true })
  c.check('tour: with no way back kept, the line says where to turn it on', !!off && 'hint' in off && /Keep a way back/.test(off.hint))
  c.same('tour: the arrow keys stop at both ends', [stepTo(0, -1), stepTo(0, 1), stepTo(6, 1), stepTo(6, -1)], [0, 1, 6, 5])

  // ---- the words ----
  const quick = CHAPTERS.find((x) => x.id === 'quick')!
  c.check('tour: the keys of this computer, and the truth when the key is off', textOf(quick, { mac: false, quickKey: true }).startsWith('Alt+Shift+Space') && textOf(quick, { mac: true, quickKey: true }).startsWith('Option+Shift+Space') && /off/.test(textOf(quick, { mac: false, quickKey: false })))
  const words = CHAPTERS.flatMap((x) => [x.title, x.text, x.scene]).join(' ')
  c.check('tour: short, and without words from the workshop', CHAPTERS.every((x) => x.text.length <= 110) && !/worktree|checkpoint|trace|session|token/i.test(words))
  const root = fs.existsSync('CHANGELOG.md') ? '.' : path.resolve(import.meta.dirname, '../..')
  const nine = releases(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')).find((r) => r.version === '9.0.0')?.body || ''
  c.check('tour: its numbers are those of the 9.0.0 notes', nine.includes('0.05 seconds instead of 0.57') && words.includes('0.05 seconds instead of 0.57'))
}
