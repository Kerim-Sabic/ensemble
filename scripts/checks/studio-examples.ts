// Studio creative examples: kept per project only when the person turns them on, changed only with an
// undo that touches nothing else, offered on a later edit with the reason, and added to a revision draft
// only as names, times and the person's own words. Pure: no window, storage, files or network.

import type { Ctx } from './ctx'
import { CRITERIA } from '../../src/renderer/src/components/studio/compare'
import {
  ACTIVE_MAX,
  KEEP_MAX,
  LESSON_MAX,
  MOMENT_MAX,
  canRevert,
  checkDraft,
  draftWords,
  editHolds,
  editOf,
  exampleBlock,
  exampleLine,
  selection,
  examplesKey,
  fileName,
  forgetAll,
  inUse,
  keep,
  momentAround,
  noteDrafted,
  pairLine,
  readExamples,
  recall,
  refused,
  reject,
  remove,
  restore,
  retire,
  revert,
  seriesWords,
  turnOff,
  turnOn,
  whyShown,
  wonOn,
  wordsOf,
  writeExamples,
  type Changed,
  type CreativeExample,
  type ExampleDraft,
  type ExampleStore,
  type Refused,
} from '../../src/renderer/src/components/studio/examples'
import { NO_FOLDER_BLOCK, ROOT_BLOCK, SHARED_BLOCK, exampleProject, nestedProjects } from '../../src/renderer/src/components/studio/example-project'
import { revisionDraft } from '../../src/renderer/src/components/studio/revision-draft'

const P = 'd:/samples/orchid'
const A = 'D:\\Samples\\Orchid\\cuts\\orchid-ep12-final-v3.mp4'
const B = 'D:\\Samples\\Orchid\\cuts\\orchid-ep12-v2.mp4'

function ok(r: Changed | Refused): Changed {
  if (refused(r)) throw new Error('refused: ' + r.error)
  return r
}
const error = (r: Changed | Refused): string => (refused(r) ? r.error : 'kept')
const base = (): ExampleDraft => ({
  lesson: 'Keep the awkward pause, because the reaction is the joke.',
  won: { path: A, side: 'A', start: 4, end: 7, duration: 42 },
  lost: { path: B, side: 'B', start: 4, end: 7, duration: 40 },
  criteria: ['opening', 'sound'],
  from: { chatId: 'chat-1', comparisonId: 'cmp-1' },
})
const draftOf = (over: Partial<ExampleDraft> = {}): ExampleDraft => ({ ...base(), ...over })
const at = (s: number, e: number): Pick<ExampleDraft, 'won' | 'lost'> => ({ won: { ...base().won, start: s, end: e }, lost: { ...base().lost, start: s, end: e } })
const find = (s: ExampleStore, id: string): CreativeExample => {
  const e = s.examples.find((x) => x.id === id)
  if (!e) throw new Error('missing ' + id)
  return e
}

export default async function studioExamples(c: Ctx): Promise<void> {
  // ── which project, and its key ──
  const name = (f: string): string => fileName(f)
  c.same('examples: one key per project', examplesKey(P), 'ensemble.studio.examples.v1."d:/samples/orchid"')
  c.check('examples: other projects have other keys', examplesKey(P) !== examplesKey('d:/samples/orchids') && examplesKey(P) !== examplesKey('d:/samples'))
  c.same('project: the chat folder, as notes scope it', exampleProject({ cwd: 'D:\\Samples\\Orchid\\' }, [], name), { project: P, blocked: '', name: 'Orchid' })
  c.same('project: a subfolder is its own project by default', exampleProject({ cwd: 'D:\\Samples\\Orchid\\ep12' }, [], name).project, 'd:/samples/orchid/ep12')
  c.same('project: a sibling with the same prefix stays apart', exampleProject({ cwd: 'D:\\Samples\\Orchids' }, [], name).project, 'd:/samples/orchids')
  c.same('project: an opted-in root shares with its subfolders, named as spelled', exampleProject({ cwd: 'D:\\Samples\\Orchid\\ep12' }, [{ root: 'D:/Samples/Orchid' }], name), { project: P, blocked: '', name: 'Orchid' })
  c.same('project: a root with chosen subfolders keeps the others apart', exampleProject({ cwd: 'D:\\Samples\\Orchid\\ep13' }, [{ root: 'D:/Samples/Orchid', include: ['ep12'] }], name).project, 'd:/samples/orchid/ep13')
  c.same('project: a shared project never keeps examples', exampleProject({ cwd: 'D:\\Samples\\Orchid', shared: { projectId: 'p' } }, [], name), { project: '', blocked: SHARED_BLOCK, name: '' })
  c.same('project: no folder, no examples', [exampleProject({ cwd: '' }, [], name).blocked, exampleProject(undefined, [], name).blocked, exampleProject({ cwd: 'cuts' }, [], name).blocked], [NO_FOLDER_BLOCK, NO_FOLDER_BLOCK, NO_FOLDER_BLOCK])
  c.same('project: the top of a drive is not a project', [exampleProject({ cwd: 'C:\\' }, [], name).blocked, exampleProject({ cwd: '\\\\server\\share' }, [], name).blocked], [ROOT_BLOCK, ROOT_BLOCK])
  c.same('project: named the way the window names folders', exampleProject({ cwd: 'C:\\Users\\me' }, [], () => 'Home folder').name, 'Home folder')
  c.same('project: the same rules on macOS and Linux paths, which keep their case', exampleProject({ cwd: '/home/me/Orchid/ep12' }, ['/home/me/Orchid'], name), { project: '/home/me/Orchid', blocked: '', name: 'Orchid' })
  c.check('project: on macOS and Linux, folders differing in case stay apart', exampleProject({ cwd: '/home/me/orchid' }, [], name).project !== exampleProject({ cwd: '/home/me/Orchid' }, [], name).project)

  // ── opt-in, and what can be kept ──
  const empty = readExamples(null, P)
  c.same('read: nothing kept is off and empty', empty, { project: P, on: false, examples: [] })
  c.same('keep: refused until examples are on', error(keep(empty, base(), 1, 'x')), 'Turn on examples for this project first.')
  c.same('keep: refused without a project', error(keep(readExamples(null, ''), base(), 1, 'x')), NO_FOLDER_BLOCK)
  const on = ok(turnOn(empty)).store
  const why = (d: Partial<ExampleDraft>): string | null => checkDraft(on, draftOf(d))
  c.same('keep: a good draft passes', why({}), null)
  c.same('keep: needs a reason', why({ lesson: '   ' }), 'Say what the team should learn from this choice.')
  c.same('keep: the reason has a limit', why({ lesson: 'x'.repeat(LESSON_MAX + 1) }), `Keep the reason under ${LESSON_MAX} characters.`)
  c.same('keep: needs two different cuts', why({ lost: { ...base().lost, path: A.toLowerCase() } }), 'An example needs the preferred cut and the other cut.')
  c.same('keep: needs both sides', why({ lost: { ...base().lost, side: 'A' } }), 'An example needs the preferred cut and the other cut.')
  c.same('keep: comes from a comparison', why({ from: { chatId: 'chat-1', comparisonId: '' } }), 'An example comes from a blind comparison.')
  c.same('keep: needs numbers', why({ won: { ...base().won, start: Number.NaN } }), 'The preferred cut: set a start and an end.')
  c.same('keep: the end comes after the start', why({ won: { ...base().won, start: 7, end: 7 } }), 'The preferred cut: the end must come after the start.')
  c.same('keep: not before the beginning', why({ lost: { ...base().lost, start: -1 } }), 'The other cut: the start is before the beginning.')
  c.same('keep: a moment, not the whole film', why({ won: { ...base().won, start: 0, end: MOMENT_MAX + 1, duration: 9999 } }), `The preferred cut: keep the moment under ${MOMENT_MAX / 60} minutes.`)
  c.same('keep: not past the end of the cut', why({ lost: { ...base().lost, start: 38, end: 41 } }), 'The other cut: the end is past the end of the cut.')

  const one = ok(keep(on, base(), 1000, 'e1'))
  const e1 = find(one.store, 'e1')
  c.same(
    'keep: kept as the person marked it',
    { id: e1.id, project: e1.project, status: e1.status, lesson: e1.lesson, won: e1.won, lost: e1.lost, criteria: e1.criteria, from: e1.from, createdAt: e1.createdAt },
    {
      id: 'e1',
      project: P,
      status: 'active',
      lesson: 'Keep the awkward pause, because the reaction is the joke.',
      won: { name: 'orchid-ep12-final-v3.mp4', path: A, side: 'A', start: 4, end: 7 },
      lost: { name: 'orchid-ep12-v2.mp4', path: B, side: 'B', start: 4, end: 7 },
      criteria: ['opening', 'sound'],
      from: { chatId: 'chat-1', comparisonId: 'cmp-1' },
      createdAt: 1000,
    },
  )
  const fine = find(ok(keep(on, draftOf({ won: { ...base().won, start: 1.23456, end: 4.5678 } }), 1, 'fine')).store, 'fine')
  c.same('keep: times to the millisecond', [fine.won.start, fine.won.end], [1.235, 4.568])
  c.same('keep: undo removes just it', [one.undo.label, revert(one.store, one.undo).examples], ['Example kept', []])
  c.same('keep: the same moments of the same comparison are kept once', error(keep(one.store, base(), 2000, 'e1b')), 'These moments are already kept from this comparison.')
  c.same('keep: an id is used once', error(keep(one.store, draftOf(at(5, 8)), 2000, 'e1')), 'Could not keep it. Try again.')

  // ── replace, reject, retire, restore, delete: each with its undo ──
  const two = ok(keep(one.store, draftOf({ lesson: 'Hold on the reaction a beat longer.', ...at(5, 9), from: { chatId: 'chat-2', comparisonId: 'cmp-2' }, replaces: 'e1' }), 3000, 'e2'))
  const old = find(two.store, 'e1')
  const e2 = find(two.store, 'e2')
  c.same('replace: the old one is replaced and points at the new', [old.status, old.supersededBy, e2.status, e2.supersedes, two.undo.label], ['superseded', 'e2', 'active', 'e1', 'Example replaced'])
  c.same('replace: undo puts the old one back in use and drops the new', revert(two.store, two.undo).examples, [e1])
  c.same('replace: only an example in use can be replaced', checkDraft(two.store, draftOf({ from: { chatId: 'c', comparisonId: 'cmp-3' }, replaces: 'e1' })), 'The example it was to replace is no longer in use.')

  const rej = ok(reject(two.store, 'e2', 4000, '  The joke needs the cut, not the pause.  '))
  const r2 = find(rej.store, 'e2')
  c.same('reject: out of use, with the note', [r2.status, r2.note, r2.updatedAt], ['rejected', 'The joke needs the cut, not the pause.', 4000])
  c.same('reject: only one in use', error(reject(rej.store, 'e2', 4001)), 'That example is not in use.')
  c.same('reject: unknown example', error(reject(two.store, 'nope', 1)), 'That example is no longer kept.')
  c.same('reject: undo puts it back as it was', find(revert(rej.store, rej.undo), 'e2'), e2)
  c.same('retire: out of use', find(ok(retire(two.store, 'e2', 4000)).store, 'e2').status, 'retired')
  const again = find(ok(restore(rej.store, 'e2', 5000)).store, 'e2')
  c.same('restore: back in use without the note', [again.status, again.note, again.updatedAt], ['active', undefined, 5000])
  const was = find(ok(restore(two.store, 'e1', 5000)).store, 'e1')
  c.same('restore: a replaced one stops pointing at its replacement', [was.status, was.supersededBy], ['active', undefined])
  c.same('restore: one in use already', error(restore(two.store, 'e2', 1)), 'That example is already in use.')

  const del = ok(remove(two.store, 'e1'))
  c.same('delete: gone, and back with undo', [del.store.examples.map((e) => e.id), revert(del.store, del.undo).examples.map((e) => e.id).sort()], [['e2'], ['e1', 'e2']])
  const off = ok(turnOff(two.store))
  c.same('off: what is kept stays, unused', [off.store.on, off.store.examples.length, recall(off.store, { names: [], text: 'pause reaction' }).length, inUse(off.store).length], [false, 2, 0, 0])
  c.same('off: undo turns it back on', revert(off.store, off.undo).on, true)
  c.same('on: undo turns it off again', revert(on, ok(turnOn(empty)).undo).on, false)
  const gone = ok(forgetAll(two.store))
  const back = revert(gone.store, gone.undo)
  c.same('delete all: nothing kept, and off; undo brings all back, on', [gone.store.on, gone.store.examples.length, back.on, back.examples.length], [false, 0, true, 2])

  // ── an undo never undoes a later change ──
  c.check('undo: allowed while nothing it touched changed', canRevert(two.store, two.undo))
  c.check('undo: refused once what it touched changed since', !canRevert(ok(reject(two.store, 'e2', 6000)).store, two.undo))
  const other = ok(keep(two.store, draftOf({ ...at(10, 12), from: { chatId: 'c', comparisonId: 'cmp-9' } }), 7000, 'e9')).store
  c.check('undo: a change to another example does not block it', canRevert(other, two.undo))
  c.same('undo: puts back only what it touched', revert(other, two.undo).examples.map((e) => e.id).sort(), ['e1', 'e9'])
  const drafted = noteDrafted(two.store, ['e2'], 8000)
  c.same('drafted: counted, nothing else changes', [find(drafted.store, 'e2').drafted, find(drafted.store, 'e2').updatedAt, find(drafted.store, 'e2').status], [{ count: 1, at: 8000 }, 3000, 'active'])
  c.check('drafted: does not block an undo', canRevert(drafted.store, two.undo))
  c.same('drafted: counted again', find(noteDrafted(drafted.store, ['e2'], 9000).store, 'e2').drafted, { count: 2, at: 9000 })
  const rejected = ok(reject(drafted.store, 'e2', 8500))
  const twice = noteDrafted(rejected.store, ['e2'], 8600).store
  c.same('drafted: an undo keeps the drafts counted since', find(revert(twice, rejected.undo), 'e2').drafted, { count: 2, at: 8600 })

  // ── limits ──
  const rec = (i: number, status: CreativeExample['status'], t: number): CreativeExample => ({ ...e1, id: `r${i}`, status, createdAt: t, updatedAt: t, from: { chatId: 'c', comparisonId: `cmp-r${i}` } })
  const fresh = draftOf({ from: { chatId: 'c', comparisonId: 'cmp-new' } })
  const full: ExampleStore = { project: P, on: true, examples: Array.from({ length: ACTIVE_MAX }, (_, i) => rec(i, 'active', i)) }
  c.same('limits: no more than this many in use', error(keep(full, fresh, 1e6, 'n')), `This project already has ${ACTIVE_MAX} examples in use. Retire some first.`)
  c.same('limits: replacing one at the limit is allowed', error(keep(full, { ...fresh, replaces: 'r0' }, 1e6, 'n')), 'kept')
  const crowded: ExampleStore = {
    project: P,
    on: true,
    examples: [...Array.from({ length: ACTIVE_MAX - 1 }, (_, i) => rec(i, 'active', 100 + i)), ...Array.from({ length: KEEP_MAX - ACTIVE_MAX + 1 }, (_, i) => rec(100 + i, 'rejected', i))],
  }
  const pruned = ok(keep(crowded, fresh, 1e6, 'n'))
  c.same(
    'limits: the oldest record not in use goes first, none in use',
    [pruned.store.examples.length, pruned.store.examples.some((e) => e.id === 'r100'), pruned.store.examples.filter((e) => e.status === 'active').length],
    [KEEP_MAX, false, ACTIVE_MAX],
  )
  const unpruned = revert(pruned.store, pruned.undo)
  c.same('limits: undo brings the dropped one back', [unpruned.examples.length, unpruned.examples.some((e) => e.id === 'r100'), unpruned.examples.some((e) => e.id === 'n')], [KEEP_MAX, true, false])

  // ── reading what was kept ──
  const raw = JSON.stringify({
    v: 1,
    project: P,
    on: true,
    examples: [
      { ...e1, criteria: ['opening', 'vibes'], supersedes: 'gone' },
      { ...e1, lesson: 'the same id twice' },
      { ...e1, id: 'e2', project: 'd:/samples/other' },
      { ...e1, id: 'e3', status: 'maybe' },
      { ...e1, id: 'e4', lost: { ...e1.lost, path: e1.won.path.toUpperCase() } },
      { ...e1, id: 'e5', won: { ...e1.won, end: e1.won.start } },
      'nonsense',
      null,
    ],
  })
  const read = readExamples(raw, P, CRITERIA)
  c.same('read: damaged, foreign and repeated records are left out', read.examples.map((e) => e.id), ['e1'])
  c.same('read: unknown criteria and links to records that are gone are dropped', [read.examples[0].criteria, read.examples[0].supersedes], [['opening'], undefined])
  c.same('read: damaged storage is off and empty', readExamples('{not json', P), empty)
  const named = readExamples(JSON.stringify({ v: 1, project: P, on: true, examples: [{ ...e1, won: { ...e1.won, name: 'C:\\Users\\me\\secret\\ep1-a.mp4' } }] }), P, CRITERIA)
  c.same('read: a stored name is only ever a file’s own name', [named.examples[0].won.name, pairLine(named.examples[0]).includes('secret')], ['ep1-a.mp4', false])
  c.same(
    'stores inside: found under an opted-in root, never siblings, parents or other keys',
    nestedProjects([examplesKey('d:/samples/orchid/ep1'), examplesKey('d:/samples/orchid/ep2/b'), examplesKey(P), examplesKey('d:/samples/orchids'), examplesKey('d:/samples'), 'ensemble.studio.compare.v1."x"', 'ensemble.studio.examples.v1.{bad'], P, [P]),
    ['d:/samples/orchid/ep1', 'd:/samples/orchid/ep2/b'],
  )
  c.same('stores inside: none without a project', nestedProjects([examplesKey('d:/samples/orchid/ep1')], ''), [])
  const inside = P + '/blue'
  const keys = [examplesKey(inside), examplesKey(inside + '/episode')]
  c.same('a parent without an explicit grouping cannot act on a child project', nestedProjects(keys, P), [])
  c.same('a selected sibling does not expose other folders', nestedProjects(keys, P, [{ root: P, include: ['red'] }]), [])
  c.same('a deeper project root owns its own examples', nestedProjects(keys, P, [P, inside]), [])
  c.same('only absorbed folders with no independent root can be cleaned up', nestedProjects(keys, P, [{ root: P, include: ['blue'] }, inside + '/episode']), [inside])
  c.same('read: only an explicit yes turns examples on', readExamples(JSON.stringify({ v: 1, project: P, on: 'yes', examples: [] }), P).on, false)
  c.same('read: another project’s store is not read as this one', readExamples(writeExamples({ ...two.store, project: 'd:/samples/other' }), P), empty)

  // ── offered again on a later edit ──
  let lib = on
  lib = ok(keep(lib, base(), 1000, 'pause')).store
  lib = ok(
    keep(
      lib,
      draftOf({
        lesson: 'Louder music under the title card.',
        criteria: ['legibility'],
        won: { path: 'D:\\Other\\promo-a.mp4', side: 'B', start: 1, end: 3 },
        lost: { path: 'D:\\Other\\promo-b.mp4', side: 'A', start: 1, end: 3 },
        from: { chatId: 'c', comparisonId: 'cmp-music' },
      }),
      2000,
      'music',
    ),
  ).store
  lib = ok(keep(lib, draftOf({ lesson: 'The pause lands only with a reaction shot.', ...at(20, 23), from: { chatId: 'c', comparisonId: 'cmp-now' } }), 3000, 'own')).store
  lib = ok(keep(lib, draftOf({ lesson: 'Cut the pause before the reaction.', ...at(30, 33), from: { chatId: 'c', comparisonId: 'cmp-old' } }), 4000, 'wrong')).store
  lib = ok(reject(lib, 'wrong', 5000)).store
  const now = { names: ['orchid-ep13-v1.mp4', 'orchid-ep13-v2.mp4'], text: 'The pause before the reaction feels too short.', criteria: ['opening'], comparisonId: 'cmp-now' }
  const got = recall(lib, now)
  c.same('recall: the example that fits, with why', got.map((r) => [r.example.id, r.criteria, r.words, r.series, r.score]), [['pause', ['opening'], ['pause', 'reaction'], true, 6]])
  c.same('recall: show all lists every one in use, best first', recall(lib, now, 10, 0).map((r) => r.example.id), ['pause', 'music'])
  c.same('recall: not offered back to its own comparison, nor when rejected', inUse(lib, 'cmp-now').map((e) => e.id).sort(), ['music', 'pause'])
  c.same('recall: nothing while examples are off', recall(ok(turnOff(lib)).store, now), [])
  c.same('recall: a word in common is enough, a criterion alone is not', [recall(lib, { names: [], text: 'awkward' }).map((r) => r.example.id), recall(lib, { names: [], text: '', criteria: ['sound'] }).length], [['pause'], 0])
  const rated = ok(keep(on, draftOf({ lesson: 'Brighter grade on the product shot.', criteria: ['opening', 'clarity', 'motion'], won: { path: 'D:\\Other\\spot-1.mp4', side: 'A', start: 1, end: 3 }, lost: { path: 'D:\\Other\\spot-2.mp4', side: 'B', start: 1, end: 3 } }), 1, 'rated')).store
  const sameRatings = { names: ['orchid-ep13-v1.mp4'], text: 'The pause before the reaction.', criteria: ['opening', 'clarity', 'motion'] }
  c.same('recall: criteria alone are not enough to offer one unasked, but show all lists it', [recall(rated, sameRatings).length, recall(rated, sameRatings, 10, 0).map((r) => r.example.id)], [0, ['rated']])
  c.same('recall: another project reads none of them', readExamples(writeExamples(lib), 'd:/samples/orchids').examples, [])
  c.same('why: said in words', whyShown(got[0], (k) => (k === 'opening' ? 'Opening' : k)), 'Shown because both choices won on Opening · both mention “pause”, “reaction” · files of the same series')
  c.same('why: nothing in common', whyShown({ ...got[0], criteria: [], words: [], series: false }), 'Not matched to this edit')
  c.same('words: plurals dropped, short, common and number words left out', wordsOf('Pauses! The 2 glass reactions, ok? 1080'), ['pause', 'glass', 'reaction'])
  c.same('series: versions and kinds left out', seriesWords('D:\\cuts\\Orchid-EP12_final-v3.mp4'), ['orchid', 'ep12'])
  c.same('won on: the criteria the preferred cut won', [wonOn({ opening: 'A', clarity: 'B', sound: 'same', ending: 'A' }, 'A'), wonOn({ opening: 'A' }, null)], [['opening', 'ending'], []])

  // ── what a draft says ──
  const pause = find(lib, 'pause')
  const block = exampleBlock([pause])
  c.same(
    'draft: one example, names and times only',
    block,
    [
      'An example from this project, chosen by me in an earlier blind comparison (the files are not attached):',
      '- Prefer "orchid-ep12-final-v3.mp4" 00:04.000–00:07.000 over "orchid-ep12-v2.mp4" 00:04.000–00:07.000: Keep the awkward pause, because the reaction is the joke.',
      'Apply it where it fits this cut, and tell me if it does not apply.',
    ].join('\n'),
  )
  c.same('draft: the pair line is what the screen shows', pairLine(pause), 'Prefer "orchid-ep12-final-v3.mp4" 00:04.000–00:07.000 over "orchid-ep12-v2.mp4" 00:04.000–00:07.000')
  const both = exampleBlock([pause, find(lib, 'music')])
  c.check(
    'draft: several examples',
    both.startsWith('Examples from this project, chosen by me in earlier blind comparisons (the files are not attached):\n- Prefer') && both.endsWith('Apply them where they fit this cut, and tell me which do not apply.'),
    both,
  )
  c.check('draft: never a path', !both.includes('\\') && !both.includes('D:') && !both.includes('Samples'), both)
  c.same('draft: nothing for no examples', exampleBlock([]), '')
  c.same('draft: a lesson stays on one line', exampleLine({ ...pause, lesson: 'Hold\n\nthe   beat' }).endsWith(': Hold the beat'), true)
  const before = (chosen: string, other: string, reason: string, measured: string): string =>
    ['Preferred file: ' + JSON.stringify(chosen), 'Comparison only: ' + JSON.stringify(other), reason.trim() && 'Viewer note: ' + JSON.stringify(reason.trim()), measured].filter(Boolean).join('\n')
  for (const [reason, measured] of [['', 'Opening: clearer.'], ['  Clearer opening ', 'A\nB'], ['x', '']]) {
    c.same(`draft: unchanged without examples (${JSON.stringify(reason)})`, revisionDraft(A, B, reason, measured), before(A, B, reason, measured))
  }
  c.same('draft: unchanged when the example text is blank', revisionDraft(A, B, 'r', 'm', '  \n '), before(A, B, 'r', 'm'))
  c.same('draft: examples come last, as the person left them', revisionDraft(A, B, 'r', 'm', block), before(A, B, 'r', 'm') + '\n\n' + block)

  // ── an edit of the drafted words never outlives what it was written over ──
  let pair = on
  pair = ok(keep(pair, draftOf({ lesson: 'Use a horn on the reveal.', ...at(10, 12), from: { chatId: 'c', comparisonId: 'cmp-horn' } }), 100, 'horn')).store
  pair = ok(keep(pair, draftOf({ lesson: 'Hold on the reaction a beat longer.', ...at(14, 16), from: { chatId: 'c', comparisonId: 'cmp-hold' } }), 200, 'hold')).store
  const ticks = { project: P, comparisonId: 'cmp-now', ids: ['horn', 'hold'] }
  const sel = selection(pair, ticks, 'cmp-now')
  const typed = sel.block.replace('Use a horn on the reveal.', 'Use a loud horn on the reveal, always.')
  const edit = editOf(typed, sel)
  c.same('edit: two ticked and edited, the edit is what is drafted', [sel.ids, editHolds(sel, edit), draftWords(sel, edit)], [['horn', 'hold'], true, typed])
  // The keeper, another part of the window, replaces the horn with a choice from this comparison.
  const replaced = ok(keep(pair, draftOf({ lesson: 'Use a cymbal instead.', ...at(18, 20), from: { chatId: 'c', comparisonId: 'cmp-now' }, replaces: 'horn' }), 300, 'cymbal')).store
  const after = selection(replaced, ticks, 'cmp-now')
  const words = draftWords(after, edit)
  const sent = revisionDraft(A, B, 'r', 'm', words)
  c.same(
    'edit: one of two replaced elsewhere, only the other is drafted, in its own words',
    [after.ids, editHolds(after, edit), words, sent.includes('horn'), sent.includes('Hold on the reaction a beat longer.'), sent.includes('cymbal')],
    [['hold'], false, exampleBlock([find(replaced, 'hold')]), false, true, false],
  )
  c.same('edit: one of two retired elsewhere, the edit goes too', draftWords(selection(ok(retire(pair, 'hold', 400)).store, ticks, 'cmp-now'), edit), exampleBlock([find(pair, 'horn')]))
  c.same('edit: the same examples in another order are another selection', draftWords(selection(pair, { ...ticks, ids: ['hold', 'horn'] }, 'cmp-now'), edit), exampleBlock([find(pair, 'hold'), find(pair, 'horn')]))
  c.same('edit: other words under the same examples drop it', draftWords({ ...sel, block: sel.block + '!' }, edit), sel.block + '!')
  c.same('edit: never carried into another project or comparison', [draftWords({ ...sel, project: 'd:/samples/other' }, edit), draftWords({ ...sel, comparisonId: 'cmp-later' }, edit)], [sel.block, sel.block])
  c.same(
    'ticks: never carried into another project or comparison, nor while examples are off',
    [selection({ ...pair, project: 'd:/samples/other' }, ticks, 'cmp-now').ids, selection(pair, ticks, 'cmp-later').ids, selection(ok(turnOff(pair)).store, ticks, 'cmp-now').ids],
    [[], [], []],
  )
  c.same('ticks: none ticked adds nothing, whatever was typed', draftWords(selection(pair, { ...ticks, ids: [] }, 'cmp-now'), edit), '')

  // ── moments and storage ──
  c.same('moment: three seconds around the playhead, inside the cut', [momentAround(5, 10), momentAround(0.5, 10), momentAround(9.9, 10), momentAround(1, 2), momentAround(3, 0)], [
    { start: 3.5, end: 6.5 },
    { start: 0, end: 3 },
    { start: 7, end: 10 },
    { start: 0, end: 2 },
    { start: 0, end: 0 },
  ])
  c.same('names: the file’s own name on any system', [fileName('/home/me/cut.mp4'), fileName('C:\\cuts\\cut b.mp4\\'), fileName('cut.mp4')], ['cut.mp4', 'cut b.mp4', 'cut.mp4'])
  c.same('storage: what is written reads back the same', readExamples(writeExamples(lib), P, CRITERIA), lib)
}
