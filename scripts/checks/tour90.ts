// "What's new" as a tour (the files keep their 9.0 names; it shows 10.0): when it comes first, what each button
// does, and that it promises only what the notes and the guide say.
import fs from 'node:fs'
import path from 'node:path'
import { newSince, notesFor, opensWith, releases, TOUR, type Release } from '../../src/shared/changelog'
import type { Item } from '../../src/shared/types'
import type { Shown } from '../../src/shared/preview'
import { addChat, CHAPTERS, complete, stepTo, tryOf, type ChapterId, type Facts } from '../../src/renderer/src/components/whatsnew/tries'
import type { Ctx } from './ctx'

export default async function checks(c: Ctx): Promise<void> {
  // ---- what the window opens with ----
  c.same('tour: it is the tour of 10.0', TOUR, '10.0.0')
  c.same('tour: first when its version is among those since the last one', [['10.0.0', '9.0.1'], ['10.0.1', '9.0.0'], ['10.4.0', '8.0.1'], ['10.0.0', undefined]].map(([now, was]) => opensWith(now!, was)), ['tour', 'tour', 'tour', 'tour'])
  c.same('tour: the notes first for a small update after it, and always before it', [['10.0.1', '10.0.0'], ['10.1.0', '10.0.3'], ['10.0.1', undefined], ['9.0.1', '9.0.0'], ['9.0.0', undefined]].map(([now, was]) => opensWith(now!, was)), ['notes', 'notes', 'notes', 'notes', 'notes'])
  const all: Release[] = ['10.0.2', '10.0.1', '10.0.0', '9.0.1'].map((version) => ({ version, body: version }))
  const v = (l: Release[]): string[] => l.map((r) => r.version)
  c.same('tour: the notes always hold 10.0.0, so the tour can be taken from them', [v(notesFor(all, '10.0.2', '10.0.1')), v(notesFor(all, '10.0.1')), v(notesFor(all, '10.0.0', '9.0.1'))], [['10.0.2', '10.0.0'], ['10.0.1', '10.0.0'], ['10.0.0']])
  c.same('tour: before it nothing about it is listed', v(notesFor(all, '9.0.1')), ['9.0.1'])
  c.same('tour: the older rule for what is new stays', v(newSince(all, '10.0.2', '10.0.1')), ['10.0.2'])

  // ---- what there is to try ----
  const turn = (id: string, more: object = {}): Item => ({ id, ts: 1, kind: 'turn', status: 'done', durationMs: 1, steps: 3, ...more }) as Item
  const page = (id: string, more: Partial<Shown> = {}): Shown => ({ id, chatId: 'a', kind: 'page', title: id, at: 1, from: 'found', version: 1, ...more })
  const none: Facts = { looking: false }
  const ids = CHAPTERS.map((x) => x.id)
  const kind = (id: ChapterId, f: Facts): string => { const t = tryOf(id, f); return !t ? 'none' : 'hint' in t ? 'hint' : t.act.kind }
  c.same('tour: five chapters, in this order', ids, ['grow', 'proven', 'undo', 'out', 'room'])
  c.same('tour: with nothing to try yet a line says when it comes, and the two places always open', ids.map((id) => kind(id, none)), ['hint', 'hint', 'hint', 'out', 'room'])
  c.same('tour: while it is still looking it says neither', ids.map((id) => kind(id, { looking: true })), ['none', 'none', 'none', 'out', 'room'])
  const f = addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('one', { checkpoint: 'x' }), turn('two')] }, shown: [page('found'), page('shown', { from: 'shown' }), page('pic', { kind: 'picture', from: 'shown' })] })
  c.same('tour: with work, each button leads to its own place', ids.map((id) => { const t = tryOf(id, f); return t && 'act' in t ? t.act : null }), [
    { kind: 'page', chatId: 'a', shownId: 'shown' }, { kind: 'reveal', at: { chatId: 'a', accountId: 'L', itemId: 'two' } },
    { kind: 'reveal', at: { chatId: 'a', accountId: 'L', itemId: 'one' } }, { kind: 'out' }, { kind: 'room' },
  ])
  c.check('tour: everything found ends the looking', complete(f) && !complete(none))
  const older = addChat(f, { id: 'b', lead: 'L', rows: { L: [turn('old', { checkpoint: 'x' })] }, shown: [page('old', { from: 'shown' })] })
  c.same('tour: an older chat never takes the place of a newer one', older, f)
  c.same('tour: plain talk, a stopped reply and a picture are nothing to try', addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('talk', { steps: 0 }), turn('cut', { status: 'interrupted' })] }, shown: [page('p', { kind: 'picture' })] }), none)
  const undo = (undos: { turnId?: string; files: number; state: string }[]): string | undefined => addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('one'), turn('two', { undone: true, checkpoint: 'x' })] }, undos }).undo?.itemId
  c.same('tour: only changes that can still be taken back', [undo([{ turnId: 'one', files: 2, state: 'done' }]), undo([{ turnId: 'one', files: 2, state: 'undone' }]), undo([{ turnId: 'one', files: 0, state: 'done' }]), undo([{ turnId: 'gone', files: 2, state: 'done' }]), undo([])], ['one', undefined, undefined, undefined, undefined])
  const covered = addChat(none, { id: 'a', lead: 'L', rows: { L: [turn('one', { checkpoint: 'x' })] }, undos: [{ turnId: 'one', turnIds: ['one'], files: 2, state: 'undone' }] })
  c.check('tour: a request taken back already is not offered again by its reply', !covered.undo)
  const off = tryOf('undo', { looking: false, noUndo: true })
  c.check('tour: with no way back kept, the line says where to turn it on', !!off && 'hint' in off && /Keep a way back/.test(off.hint))
  c.same('tour: the arrow keys stop at both ends', [stepTo(0, -1), stepTo(0, 1), stepTo(4, 1), stepTo(4, -1)], [0, 1, 4, 3])

  // ---- the words ----
  const words = CHAPTERS.flatMap((x) => [x.title, x.text, x.scene]).join(' ')
  c.check('tour: short, and without words from the workshop', CHAPTERS.every((x) => x.text.length <= 110) && !/worktree|checkpoint|trace|session|token|engine|orchestrat|fixer/i.test(words))

  // ---- the notes, the guide and the README ----
  const root = fs.existsSync('CHANGELOG.md') ? '.' : path.resolve(import.meta.dirname, '../..')
  const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')
  const ten = releases(read('CHANGELOG.md')).find((r) => r.version === TOUR)?.body || ''
  c.check('tour: its version has notes, and their first line is the one idea', ten.startsWith('You hand something over. It grows in front of you, it does not stop, and it comes back proven.'))
  c.check('tour: a note to the writers is never shown', !/<!--|-->/.test(ten) && releases('## 1.0.0\n\nA\n\n<!-- open: x -->\n\nB')[0]?.body === 'A\n\nB')
  c.check('tour: the notes name ten things, without words from the workshop', (ten.split('### ')[1] || '').split('\n').filter((l) => l.startsWith('- ')).length === 10 && !/worktree|\bengine\b|orchestrat|\bfixer\b/i.test(ten))
  c.check('tour: what is not tried is said', /Grok/.test(ten) && /(Neither has|has not) been tried with a real account/.test(ten))
  c.check('tour: every number it says is in its notes', (words.match(/\d+/g) || []).every((n) => ten.includes(n)))
  // A link into the guide, or a picture it names, that no longer exists is a promise the app cannot keep.
  const guide = read('docs/GUIDE.md')
  const anchors = new Set([
    ...[...guide.matchAll(/^#{1,4} +(.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-')),
    ...[...guide.matchAll(/<a id="([^"]+)"/g)].map((m) => m[1]),
  ])
  const linked = [...guide.matchAll(/\]\(#([a-z0-9-]+)\)/g), ...[read('README.md'), read('docs/media/README.md')].flatMap((t) => [...t.matchAll(/GUIDE\.md#([a-z0-9-]+)/g)])].map((m) => m[1])
  c.same('tour: every link into the guide finds its place', [...new Set(linked.filter((a) => !anchors.has(a)))], [])
  const pictures = (text: string, from: string): string[] => [...text.matchAll(/(?:src|srcset)="((?!https?:)[^"]+\.(?:png|webp))"|\]\(((?!https?:)[^)]+\.png)\)/g)].map((m) => path.join(root, from, m[1] || m[2]))
  c.same('tour: every picture of the guide and the README is there', [...pictures(guide, 'docs'), ...pictures(read('README.md'), '.')].filter((p) => !fs.existsSync(p)), [])
}
