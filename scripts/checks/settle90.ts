import fs from 'node:fs'
import path from 'node:path'
import { build, keepSame, withCounts, type Block } from '../../src/renderer/src/components/chat/blocks'
import { inOrder, settle, type FoldBlock, type Settled, type ViewBlock } from '../../src/renderer/src/components/chat/settle'
import { apartWords, earlierWords, offersOf, placeFiles, placeWords, reviewLabel } from '../../src/renderer/src/components/chat/finish'
import { restingWords } from '../../src/renderer/src/components/team/model'
import type { Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

// What a transcript looks like once work is over (src/renderer/src/components/chat/settle.ts): what folds, what
// stays, when it may, and where a piece of work ends. Pure: no window, no store. Every name is invented.
export default async function settle90(c: Ctx): Promise<void> {
  const { check, same } = c
  let n = 0
  const T = 1_800_000_000_000
  const row = (rest: object): Item => ({ id: `s${++n}`, ts: T + n * 1000, ...rest }) as Item
  const user = (text = 'Do it', extra: object = {}): Item => row({ kind: 'user', text, ...extra })
  const say = (text = 'All done.'): Item => row({ kind: 'assistant', text })
  const tool = (name = 'Read', status = 'done'): Item => row({ kind: 'tool', name, input: { file_path: `a/${n}.ts` }, status })
  const turn = (inputs: Item[] = [], status = 'done'): Item => row({ kind: 'turn', status, durationMs: 1000, inputIds: inputs.map((i) => i.id) })
  const hand = (taskId: string): Item => row({ kind: 'delegate', taskId, to: 'ada', title: `Job ${taskId}`, brief: '' })
  const report = (taskId: string, queued = false): Item => row({ kind: 'peer', from: 'ada', tag: 'result', taskId, title: `Job ${taskId}`, text: 'ok', status: 'done', queued })
  const picture = (): Item => row({ kind: 'image', path: `C:\\w\\p${n}.png` })
  const blocksOf = (items: Item[]): Block[] => {
    const { blocks, children } = build(inOrder(items))
    withCounts(blocks, children)
    return blocks
  }
  type Opt = Partial<Parameters<typeof settle>[1]>
  const opt = (o: Opt = {}): Parameters<typeof settle>[1] => ({ busy: false, going: new Set(), hand: new Map(), may: new Set(), fresh: true, free: true, prev: new Map(), ...o })
  const show = (items: Item[], o: Opt = {}): Settled => settle(blocksOf(items), opt(o))
  const kinds = (v: ViewBlock[]): string => v.map((b) => (b.type === 'item' ? b.item.kind : b.type)).join(' ')
  const long = 'A long answer. '.repeat(60)

  // ───────────── the card at the end: one first step, and what its number of files means ─────────────
  const offer = (o: Partial<Parameters<typeof offersOf>[0]>): (string | null)[] => Object.values(offersOf({ waiting: 0, canCheck: true, known: true, reviewed: false, ...o }))
  same('card: a review comes first, and a check by someone else is on the card only while nobody made one', [offer({ waiting: 3, reviewed: true }), offer({ waiting: 3 }), offer({}), offer({ reviewed: true })], [['review', 'details'], ['review', 'card'], ['check', 'card'], [null, 'details']])
  same('card: nothing is said of a check until the record is read, or when nobody could make it', [offer({ known: false }), offer({ canCheck: false }), offer({ waiting: 1, known: false })], [[null, null], [null, null], ['review', null]])
  same('card: one change and several', [reviewLabel(1), reviewLabel(3)], ['Review the change', 'Review 3 changes'])
  same('card: "Done" does not mean it is in the project, and that is said', [apartWords(1), apartWords(3)], ['1 change is kept apart until you have looked at it.', '3 changes are kept apart until you have looked at them.'])
  same('card: what is left from before is a line of its own, not the next step', [offer({ waiting: 3, earlier: true }), offer({ waiting: 3, earlier: true, reviewed: true }), earlierWords(1), earlierWords(3)], [['check', 'card'], [null, 'details'], '1 earlier change still to review', '3 earlier changes still to review'])
  const by = (at: string, who = 'Ada'): { path: string; by: string[] } => ({ path: at, by: [who] })
  const undo = { files: 2, names: ['site/page.html', 'site/page.css'] }
  const copies = [{ path: 'C:\\w\\shop-t2', by: 'Ada' }]
  const place = placeFiles([by('C:\\w\\shop\\site\\page.html', 'Lead'), by('C:\\w\\shop-t2\\src\\Page.tsx'), by('C:\\w\\shop-t2\\site\\page.html')], undo, copies, 'C:\\w\\shop')
  same('card: the files in the project are the ones an undo takes back, the rest is in the copies, and a file in both counts in both', place, { total: 4, project: 2, waiting: 2 })
  same('card: said in words', [placeWords(place!), placeWords({ total: 1, project: 0, waiting: 1 })], ['2 in your project, 2 waiting for your review', '1 waiting for your review'])
  same('card: changed and changed back by someone with no copy is in neither', placeFiles([by('C:\\w\\shop\\notes.md', 'Lead'), by('C:\\w\\shop-t2\\a.ts')], undo, copies, 'C:\\w\\shop'), { total: 3, project: 2, waiting: 1 })
  same('card: the plain number stands when a file is somewhere else, nothing waits, or no undo knows', [placeFiles([by('D:\\else\\a.txt'), by('C:\\w\\shop-t2\\a.ts')], undo, copies, 'C:\\w\\shop'), placeFiles([by('C:\\w\\shop\\a.ts')], undo, [], 'C:\\w\\shop'), placeFiles([by('C:\\w\\shop-t2\\a.ts')], undefined, copies, 'C:\\w\\shop')], [null, null, null])

  // ───────────── Live: between the last word and the task being marked done ─────────────
  const mine = { id: 't', status: 'running', createdAt: T, startedAt: T + 1 } as unknown as Task
  const at = (ts: number, rest: object): Item => ({ id: `r${ts}`, ts, ...rest }) as Item
  const finished = at(T + 50, { kind: 'turn', status: 'done', durationMs: 40, inputIds: [] })
  same('live: an agent whose reply is over is done, one that was only handed the task is getting started', [restingWords([at(T + 10, { kind: 'assistant', text: 'Saved.' }), finished], mine), restingWords([], mine), restingWords(undefined, mine)], ['Done', 'Getting started', 'Getting started'])
  same('live: an earlier task’s end is not this one’s, and a stopped reply is not done', [restingWords([at(T - 50, { kind: 'turn', status: 'done', durationMs: 1, inputIds: [] })], mine), restingWords([{ ...finished, status: 'interrupted' } as Item], mine)], ['Getting started', 'Stopped'])

  const source = (f: string): string => fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components', f), 'utf8')
  check('live: the tiles take their words from that', /restingWords\(s\.items\[/.test(source('team/facts.ts')) && !/'Getting started'/.test(source('team/facts.ts')))
  check('card: its buttons follow those rules, a second check only in the details', /offers\.check === 'card' && <CheckButton/.test(source('chat/EndRow.tsx')) && /offers\.check === 'details' && <div[^>]*><CheckButton/.test(source('chat/EndRow.tsx')) && !/canCheck && [^\n]*<CheckButton/.test(source('chat/EndRow.tsx')))

  const review = source('ReviewDialog.tsx')
  check('review page: files are files, and what adds it says so', ["label: 'Files'", "label: 'Checks'", "label: 'Saved steps'", 'Fits your project, nothing clashes', "'Add to my project'", 'Add all {all.length}'].every((x) => review.includes(x)), '')
  check('review page: branch names stand only in the tooltip of its title', review.split('wt.branch').length === 2 && /title=\{wt\.plain \? task\.title : `\$\{task\.title\}\\n\$\{wt\.branch\} → \$\{wt\.base\}`\}/.test(review))

  // ───────────── what folds, and what stays ─────────────
  const u1 = user()
  const job = [u1, tool(), say('Looking.'), tool('Edit'), say('Now the tests.'), tool('Bash'), say('All done.'), turn([u1])]
  same('folds: finished work is one line between the question and the answer', kinds(show(job).blocks), 'user label fold assistant turn')
  same('folds: a short answer, and work of a step or two, stay as they are', [kinds(show([user(), say(), turn()]).blocks), kinds(show([user(), tool(), say('Hm.'), tool(), say(), turn()]).blocks)], ['user label assistant turn', 'user label activity assistant activity assistant turn'])
  const fold = show(job).blocks.find((b): b is FoldBlock => b.type === 'fold')!
  same('folds: the line knows what it stands for', [fold.held.facts.length, fold.ids.length, fold.open], [3, 5, false])
  const wide = show(job, { hand: new Map([[fold.key, true]]) })
  same('folds: opened, everything is back in place under it, with the name said once', kinds(wide.blocks), 'user label fold activity assistant activity assistant activity assistant turn')
  same('folds: opening it moves nothing else and keeps its key', wide.blocks.filter((b) => b.type === 'fold').map((b) => b.key), [fold.key])

  const u2 = user()
  const team = [u2, tool(), hand('t1'), hand('t2'), say('Handed out.'), turn([u2]), report('t1'), report('t2'), tool(), say('Both are in.'), turn()]
  const t = show(team)
  same('folds: a team’s work folds into one line, the turns in between too', kinds(t.blocks), 'user label fold assistant turn')
  same('ends: only the last turn ends the work, measured from the question', [...t.ends.values()], [{ interim: true, from: u2.ts }, { interim: false, from: u2.ts }])
  same('folds: an earlier reply that was an answer in itself stays in view', kinds(show([user(), tool(), tool(), hand('t1'), say('x'), hand('t2'), say(long), turn(), report('t1'), say('That changes nothing.'), turn()]).blocks), 'user label fold assistant turn peer label assistant turn')
  same('folds: an answer in two parts stays whole', kinds(show([user(), tool(), say('a'), tool(), say('b'), tool(), say('First part.'), say('Second part.'), turn()]).blocks), 'user label fold assistant assistant turn')
  same('folds: a turn that ended without a word leaves the last words of the one before', kinds(show([user(), tool(), say('a'), tool(), say('b'), tool(), say('The answer.'), turn(), report('t1'), tool(), turn()]).blocks), 'user label fold assistant turn peer label activity turn')
  same('folds: pictures stay on show, the last four of many', [kinds(show([user(), tool(), say('a'), tool(), say('b'), picture(), tool(), say('Done.'), turn()]).blocks), show([user(), tool(), say('a'), ...Array.from({ length: 7 }, picture), say('b'), tool(), say('Done.'), turn()]).blocks.filter((b) => b.type === 'item' && b.item.kind === 'image').length], ['user label fold image activity assistant turn', 4])
  same('folds: what the person added on the way stays, and the name is said again after it', kinds(show([user(), tool(), say('a'), tool(), say('b'), user('Make it blue', { steered: true }), tool(), say('c'), tool(), say('d'), tool(), say('Blue.'), turn()]).blocks), 'user label fold user label fold assistant turn')
  same('folds: why it ended stays', kinds(show([user(), tool(), say('a'), tool(), say('b'), row({ kind: 'notice', level: 'error', text: 'Out of allowance' }), turn([], 'error')]).blocks), 'user label activity assistant activity assistant notice turn')
  same('folds: a way on that is still open stays, one that was taken folds', [true, false].map((open) => kinds(show([user(), tool(), say('a'), row({ kind: 'notice', level: 'warn', text: 'Closed', action: { kind: 'resume', done: !open } }), tool(), say('b'), tool(), say('c'), tool(), say('Done.'), turn()]).blocks)), ['user label activity assistant notice fold assistant turn', 'user label fold assistant turn'])

  // ───────────── when ─────────────
  const live = show(job.slice(0, -1), { busy: true })
  same('when: never while it is under way', [kinds(live.blocks).includes('fold'), live.ends.size], [false, 0])
  same('when: never while one of its tasks is out, and its turn is not the end yet', (() => { const r = show(team.slice(0, 6), { going: new Set(['t2']) }); return [kinds(r.blocks), [...r.ends.values()][0].interim] })(), ['user label activity delegates assistant turn', true])
  same('when: never while it waits for the person', kinds(show([...job.slice(0, -1), row({ kind: 'question', requestId: 'q', questions: [], status: 'pending' }), job.at(-1)!]).blocks).includes('fold'), false)
  const may = new Set<string>()
  const seen = [show(job.slice(0, -1), { busy: true, may }), show(job, { may, fresh: false })]
  same('when: work that ended while it was watched stays as it was', kinds(seen[1].blocks).includes('fold'), false)
  const sent = new Set<string>()
  show(team.slice(0, 1), { may: sent })
  const later = show([...team.slice(0, 7), say('Still waiting for the other.'), turn()], { may: sent, going: new Set(['t2']), fresh: false })
  // "Still waiting for the other." is the lead's waiting, which one line stands for since 10.0 (story.ts, checked in calm10).
  same('when: a message just sent is not finished work, so the first words stay when the first report comes in', [sent.size, kinds(later.blocks).includes('fold'), later.blocks.filter((b) => b.type === 'item' && b.item.kind === 'assistant').length, later.blocks.filter((b) => b.type === 'story').length], [0, false, 1, 1])
  const u3 = user('And now this')
  const moved = show([...job, u3, say('On it.')], { busy: true, may, fresh: false })
  same('when: it folds once something new begins', kinds(moved.blocks), 'user label fold assistant turn user label assistant')
  const still = new Set<string>()
  same('when: not while someone is reading further up', kinds(show([...job, u3, say('On it.')], { busy: true, may: still, fresh: false, free: false }).blocks).includes('fold'), false)
  same('when: and then as soon as they are back at the end', kinds(show([...job, u3, say('On it.')], { busy: true, may: still, fresh: false, free: true }).blocks).includes('fold'), true)
  const again = show([...team, report('t3'), tool(), say('One more thing.')], { busy: true, may: new Set([u2.id]), fresh: false })
  same('when: a late report opens nothing that was folded, and what is new shows', [kinds(again.blocks), [...again.ends.values()].map((e) => e.interim)], ['user label fold assistant turn peer label activity assistant', [true, true]])

  // ───────────── the order things are read in ─────────────
  const a = user('First')
  const b = user('Second')
  const x = [tool(), tool(), tool(), tool(), say('One.')]
  const ended = turn([a])
  const y = [tool(), say('Two.')]
  const typed = [a, x[0], b, ...x.slice(1), ended, ...y, turn([b])]
  same('order: a message typed during earlier work comes after that work’s answer', inOrder(typed).map((i) => i.id), [a, ...x, ended, b, ...y, typed.at(-1)!].map((i) => i.id))
  same('order: also while it waits, and while it is being answered', [inOrder(typed.slice(0, 8)).at(-1)!.id, inOrder(typed.slice(0, 9)).at(-2)!.id], [b.id, b.id])
  same('order: before the earlier work has ended it stays where it was typed', inOrder(typed.slice(0, 6)).map((i) => i.id), typed.slice(0, 6).map((i) => i.id))
  const joined = user('Blue, please', { steered: true })
  check('order: one that joined the work stays where it was said', (() => { const l = [a, x[0], joined, x[1], ended]; return inOrder(l) === l })())
  check('order: nothing to move, the very same list', inOrder(job) === job)
  const lost = user('Never answered')
  check('order: an old message without an answer is not carried to the end', (() => { const u = user('Later'); const l = [a, lost, x[0], ended, u, say(), turn([u])]; return inOrder(l) === l })())
  const two = show(typed)
  same('ends: each message has its own end, and one that waited is measured from when it was taken up', [...two.ends.values()], [{ interim: false, from: a.ts }, { interim: false, from: ended.ts }])
  same('ends: a turn row comes with nothing before it when the start is not on record', [...show([tool(), say(), turn()]).ends.values()], [{ interim: false, from: 0 }])

  // ───────────── a teammate's own transcript ─────────────
  const task = (id: string): Item => row({ kind: 'peer', from: 'lead', tag: 'task', taskId: id, title: id, text: 'Brief', status: 'running' })
  const k1 = task('k1')
  const q1 = row({ kind: 'peer', from: 'ben', tag: 'question', text: 'Which port?' })
  const mate = show([k1, tool(), say('a'), tool(), say('b'), tool(), say('Report.'), turn([k1]), q1, say('8080.'), turn([q1])])
  same('teammate: a task and a question later on are two pieces of work', [kinds(mate.blocks), [...mate.ends.values()].map((e) => e.interim)], ['peer label fold assistant turn peer label assistant turn', [false, false]])
  const mid = show([k1, tool(), q1, say('8080.'), tool(), say('b'), tool(), say('Report.'), turn([k1])])
  same('teammate: a question in the middle of the work does not cut it in two', [...mid.ends.values()], [{ interim: false, from: k1.ts }])

  // ───────────── drawing, and size ─────────────
  const first = settle(blocksOf(job), opt())
  const second = settle(keepSame(blocksOf(job), blocksOf(job)), opt({ prev: first.kept }))
  check('drawing: nothing changed, the very same line', first.blocks.find((v) => v.type === 'fold') === second.blocks.find((v) => v.type === 'fold'))
  const chat: Item[] = []
  for (let i = 0; i < 1500; i++) {
    const u = user('q' + i)
    chat.push(u, tool(), say('a'), tool(), say('b'), tool(), say('Done.'), turn([u]))
  }
  const list = blocksOf(chat)
  let best = Infinity
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); settle(list, opt()); best = Math.min(best, performance.now() - t0) }
  check('size: a chat of 12,000 rows settles in a moment', best < 60, `${best.toFixed(1)} ms`)
  same('size: and shows a fifth of the rows', settle(list, opt()).blocks.length, 1500 * 5)
}
