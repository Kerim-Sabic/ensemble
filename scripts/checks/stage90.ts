// The room beside the chat (9.0): how it is shared, the tabs and their keys, what opens there by itself and when the
// person is left alone, how finished work is named, and where the buttons for an agent that waits are.
import {
  alone, askPlace, askWords, chatWidth, endedWords, ENDINGS, GAP, nextStage, offersResult, onStage, plainPaths, readyWords, replyOf, replyRows, ROOM_FOR_BOTH,
  showsWork, STAGE_TABS, tabForKey, tabOf, worthShowing, type StageFacts,
} from '../../src/renderer/src/lib/stage'
import type { ResultState, Shown } from '../../src/shared/preview'
import type { Item, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

export default function checks(c: Ctx): void {
  // ---- the room ----
  c.same('stage: what is about the open chat goes on it, what is about everything does not', (['chat', 'live', 'team', 'flow', 'result', 'sources', 'memory', 'library', 'now', 'inbox', 'away'] as const).filter(onStage), ['live', 'team', 'flow', 'result', 'sources'])
  c.same('stage: these draw who is at work, so the strip above the message box rests', (['live', 'team', 'flow', 'result', 'sources', null] as const).map(showsWork), [true, true, true, false, false, false])
  c.same('stage: one at a time where there is no room for both', [chatWidth(ROOM_FOR_BOTH - 1, null), chatWidth(600, 420)], [null, null])
  const widths = [900, 1012, 1172, 1440, 1700, 2560]
  c.check('stage: the chat keeps a readable column and the stage gets the larger part, at every size', widths.every((w) => {
    const chat = chatWidth(w, null)!
    return chat >= 400 && chat <= 620 && w - GAP - chat >= 470 && w - GAP - chat >= chat - 30
  }), widths.map((w) => `${w}: ${chatWidth(w, null)}`).join(', '))
  c.same('stage: dragged as far as it goes, neither one is squeezed', [chatWidth(1172, 0), chatWidth(1172, 9999), chatWidth(1172, 500)], [372, 1172 - GAP - 470, 500])
  c.check('stage: a width picked on a large screen still leaves room on a small one', chatWidth(900, 900)! + GAP + 470 <= 900)

  // ---- what is worth showing ----
  const at = 1_800_000_000_000
  const thing = (id: string, more: Partial<Shown> = {}): Shown => ({ id, chatId: 'x', kind: 'page', title: id, at, from: 'found', version: 1, ...more })
  const state = (...shown: Shown[]): ResultState => ({ chatId: 'x', shown, scripts: [] })
  c.same('stage: a page, an app, a picture and a film open by themselves; a file that was merely touched waits to be asked for', [
    worthShowing(state(thing('a')))?.id, worthShowing(state(thing('b', { kind: 'app' })))?.id, worthShowing(state(thing('c', { kind: 'picture' })))?.id, worthShowing(state(thing('d', { kind: 'document' })))?.id, worthShowing(state(thing('e', { kind: 'document', from: 'shown' })))?.id,
  ], ['a', 'b', 'c', undefined, 'e'])
  c.same('stage: the newest one that is worth it, and nothing from before', [worthShowing(state(thing('new', { kind: 'document', at: at + 2 }), thing('page', { at: at + 1 })))?.id, worthShowing(state(thing('old')), at + 1), worthShowing(undefined)], ['page', undefined, undefined])

  // ---- the tabs ----
  c.same('tabs: always these, in this order, each with its key', STAGE_TABS.map((t) => `${t.key} ${t.label} ${t.value}`), ['1 Chat chat', '2 Live live', '3 Result result', '4 Team flow', '5 Sources sources'])
  c.same('tabs: the keys lead to them, other keys lead nowhere, and the team is a page of Live, as a map or side by side', [['1', '2', '3', '4', '5', '6', 'a'].map((k) => tabForKey(k) ?? '-'), tabOf('team'), tabOf('flow')], [['chat', 'live', 'result', 'flow', 'sources', '-', '-'], 'live', 'live'])

  // ---- what opens by itself, and what stays still ----
  const f = (more: Partial<StageFacts> = {}): StageFacts => ({ view: 'chat', both: true, held: null, working: false, worth: false, opened: false, result: undefined, seen: 0, sourced: false, touching: false, looking: false, ...more })
  const work = (more: Partial<StageFacts> = {}): StageFacts => f({ working: true, worth: true, ...more })
  c.same('stage: a quick answer leaves the chat alone', [nextStage(f()), nextStage(f({ working: true }))], [null, null])
  c.same('stage: work of some size opens the bench beside the chat, once', [nextStage(work()), nextStage(work({ view: 'sources' })), nextStage(work({ opened: true })), nextStage(work({ view: 'live', opened: true }))], ['result', 'result', null, null])
  c.same('stage: an agent that uses a screen is watched in Live', nextStage(work({ screen: true })), 'live')
  const views = ['chat', 'live', 'team', 'flow', 'result', 'sources', 'memory', 'now'] as const
  c.same('stage: while the work goes on the view never changes, whatever arrives', views.map((view) => nextStage(work({ view, opened: true, result: thing('a'), sourced: true }))), views.map(() => null))
  c.same('stage: once it has ended, what was made takes the place of the chat or of Live', [nextStage(f({ result: thing('a') })), nextStage(f({ view: 'live', result: thing('a') })), nextStage(f({ view: 'sources', result: thing('a') }))], ['result', 'result', 'result'])
  c.same('stage: once seen, the same result does not come back', nextStage(f({ view: 'live', result: thing('a'), seen: at })), null)
  c.same('stage: from the team or the result it never turns by itself', (['flow', 'team', 'result', 'now', 'memory'] as const).map((view) => nextStage(f({ view, result: thing('a') }))), [null, null, null, null, null])
  c.same('stage: closed or chosen by the person, it stays as they left it', [nextStage(work({ held: 'closed' })), nextStage(work({ held: 'picked' })), nextStage(f({ view: 'live', held: 'picked', result: thing('a') })), nextStage(f({ held: 'closed', result: thing('a') }))], [null, null, null, null])
  c.same('stage: whoever is looking at one agent, one moment or one page of Live stays there when the work ends', [nextStage(f({ view: 'live', result: thing('a'), looking: true })), nextStage(f({ view: 'live', sourced: true, looking: true }))], [null, null])
  c.same('stage: nothing moves under a mouse or a caret, or where there is no room', [nextStage(work({ touching: true })), nextStage(work({ both: false })), nextStage(f({ touching: true, result: thing('a') })), nextStage(f({ both: false, result: thing('a') }))], [null, null, null, null])
  c.same('stage: research ends on the pages its answer stands on, unless something was made or the person chose', [nextStage(f({ view: 'live', sourced: true })), nextStage(f({ view: 'live', sourced: true, result: thing('a') })), nextStage(f({ sourced: true })), nextStage(f({ view: 'live', sourced: true, held: 'picked' }))], ['sources', 'result', null, null])

  c.same('stage: the bench with nothing on it gives its room back to an answer, or to the pages it stands on; a thing on it stays', [nextStage(f({ view: 'result', opened: true, answered: true })), nextStage(f({ view: 'result', opened: true, sourced: true })), nextStage(f({ view: 'result', answered: true })), nextStage(f({ view: 'result', opened: true, answered: true, held: 'picked' })), nextStage(f({ view: 'result', opened: true, result: thing('a') }))], ['chat', 'sources', null, null, null])

  // ---- saying that something is ready ----
  c.same('stage: a result not yet seen is offered in a line only where no chat is on screen, whose card would show it', [offersResult('live', thing('a'), 0, false), offersResult('live', thing('a'), 0, true), offersResult('result', thing('a'), 0, false), offersResult('live', thing('a'), at, false), offersResult('live', undefined, 0, false)], [true, false, false, false, false])
  c.same('stage: and the line names what it is', (['page', 'app', 'picture', 'video', 'document'] as const).map((kind) => readyWords({ kind })), ['The page is ready', 'The app is ready', 'The picture is ready', 'The video is ready', 'The result is ready'])

  // ---- one agent alone says what it is on in its own reply ----
  const solo = (more: Partial<Parameters<typeof alone>[0]> = {}): string | null => alone({ running: ['a'], focus: 'a', handed: false, resting: false, asks: false, joined: false, ...more })
  c.same('stage: the strip above the box stays away while one agent works alone in the chat on screen', solo(), 'a')
  c.same('stage: it comes with a second one, handed-out work, something left running, a question, or when another chat is on screen', [solo({ running: ['a', 'b'] }), solo({ handed: true }), solo({ resting: true }), solo({ asks: true }), solo({ focus: 'b' }), solo({ running: [] })], [null, null, null, null, null, null])
  c.same('stage: once it was there it stays until the work is over', solo({ joined: true }), null)

  // ---- how a piece of work ended, counted as the card under the answer counts it ----
  const asked = (ts: number, more: Record<string, unknown> = {}): Item => ({ id: `u${ts}`, kind: 'user', ts, text: 'go', ...more } as Item)
  const turn = (status: 'done' | 'interrupted' | 'error', ts: number): Item => ({ id: `t${ts}`, kind: 'turn', ts, status, durationMs: 1000 } as Item)
  const task = (status: Task['status'], createdAt: number, finishedAt?: number): Task => ({ status, createdAt, finishedAt } as Task)
  const reply = (rows: Item[], tasks: Task[] = []): ReturnType<typeof replyOf> => replyOf(rows, tasks, at, at + 10_000)
  c.same('ending: timed from the message that asked for it', reply([asked(at), turn('done', at + 8000)]), { ending: 'done', took: 8000 })
  c.same('ending: stopped work is never called done', [reply([asked(at), turn('interrupted', at + 9000)]).ending, reply([asked(at), turn('error', at + 9000)]).ending], ['stopped', 'failed'])
  c.same('ending: a task stopped after the lead’s last word stops it, and the time runs to there', reply([asked(at), turn('done', at + 2000)], [task('cancelled', at + 10, at + 5000)]), { ending: 'stopped', took: 5000 })
  c.same('ending: one the lead answered for did not', reply([asked(at), turn('done', at + 9000)], [task('cancelled', at + 10, at + 500)]), { ending: 'done', took: 9000 })
  c.same('ending: a word said while it worked starts no new count', reply([asked(at), asked(at + 3000, { steered: true }), turn('done', at + 4000)]), { ending: 'done', took: 4000 })
  c.same('ending: stopped before the lead said a word', reply([asked(at)], [task('cancelled', at + 10, at + 500)]), { ending: 'stopped', took: 10_000 })
  c.same('ending: what happened before this piece of work is not part of it', reply([asked(at - 20_000), turn('interrupted', at - 15_000), asked(at), turn('done', at + 6000)]), { ending: 'done', took: 6000 })
  const team = { a: [asked(at - 9000), turn('done', at - 8000)], b: [asked(at), turn('interrupted', at + 4000)] }
  c.same('ending: written to someone else than the lead, it is that one’s reply that counts, also when it was stopped', replyOf(replyRows(team, 'a', at, at + 4000), [], at, at + 4000), { ending: 'stopped', took: 4000 })
  c.same('ending: with the lead in it, the lead’s', replyRows({ ...team, a: [asked(at + 100)] }, 'a', at, at + 4000).length, 1)
  // Since 10.0 a headline is about the work, never about the seconds: they are said beside it.
  c.same('ending: the words', [ENDINGS.done, ENDINGS.stopped, ENDINGS.failed], ['Done', 'Stopped before it was finished', 'Ended with an error'])
  const ran = { from: 1000, to: 9000 }
  const page = { headline: 'Your pricing page is ready', at: 9000, state: 'ready' as const, kind: 'page' as const }
  c.same('ending: the headline is the thing, where this work made one and it did not fail', [endedWords('done', ran, page), endedWords('stopped', ran, { ...page, headline: 'Your pricing page, as far as it got', state: 'stopped' }), endedWords('failed', ran, page), endedWords('done', ran, { ...page, at: 90_000 }), endedWords('done', ran, { ...page, state: 'growing' }), endedWords('done', ran, null)], ['Your pricing page is ready', 'Your pricing page, as far as it got', 'Ended with an error', 'Done', 'Done', 'Done'])

  // ---- no disk paths in words ----
  const cwd = 'C:\\work\\shop'
  c.same('paths: from the chat’s folder on, whichever way the slashes lean', [plainPaths('Wrote C:\\work\\shop\\src\\a.ts', cwd), plainPaths('see c:/work/shop/site/x.css.', cwd), plainPaths('in C:\\work\\shop only', `${cwd}\\`)], ['Wrote src\\a.ts', 'see site/x.css.', 'in the project folder only'])
  c.same('paths: elsewhere only the name, and nothing else is touched', [plainPaths('log at D:\\other\\tmp\\run\\out.log', cwd), plainPaths('read /home/ada/notes/todo.md twice', cwd), plainPaths('src/a.ts and https://example.org/home/x stay', cwd)], ['log at out.log', 'read todo.md twice', 'src/a.ts and https://example.org/home/x stay'])

  // ---- an agent that waits ----
  c.same('ask: said the same way everywhere', [askWords('Main', 'permission'), askWords('Scout', 'question'), askWords('Ada', 'signin')], ['Main waits for your OK', 'Scout has a question', 'Ada needs you to sign in'])
  const places = [true, false].flatMap((chatShown) => [true, false].flatMap((askerShown) => [true, false].map((liveShown) => askPlace({ chatShown, askerShown, liveShown }))))
  c.same('ask: the buttons are in the chat that asked, else above the box, else in Live, else in the status line', places, ['transcript', 'transcript', 'chat', 'chat', 'live', 'line', 'live', 'line'])
}
