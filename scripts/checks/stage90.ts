// The room beside the chat (9.0): how it is shared, what opens there by itself and when it leaves the person alone.
import { chatWidth, GAP, nextStage, onStage, ROOM_FOR_BOTH, showsWork, worthShowing, type StageFacts } from '../../src/renderer/src/lib/stage'
import type { ResultState, Shown } from '../../src/shared/preview'
import type { Ctx } from './ctx'

export default function checks(c: Ctx): void {
  // ---- the room ----
  c.same('stage: what is about the open chat goes on it, what is about everything does not', (['chat', 'live', 'team', 'flow', 'result', 'sources', 'side', 'memory', 'library', 'now', 'inbox', 'away'] as const).filter(onStage), ['live', 'team', 'flow', 'result', 'sources', 'side'])
  c.same('stage: these draw who is at work, so the strip above the message box rests', (['live', 'team', 'flow', 'result', 'sources', 'side', null] as const).map(showsWork), [true, true, true, false, false, false, false])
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

  // ---- when it opens ----
  const f = (more: Partial<StageFacts> = {}): StageFacts => ({ view: 'chat', both: true, held: null, working: false, result: undefined, seen: 0, sourced: false, touching: false, ...more })
  c.same('stage: a quick answer leaves the chat alone, work opens beside it, a result takes its place', [nextStage(f()), nextStage(f({ working: true })), nextStage(f({ view: 'live', working: true, result: thing('a') })), nextStage(f({ result: thing('a') }))], [null, 'live', 'result', 'result'])
  c.same('stage: once seen, the same result does not come back', nextStage(f({ view: 'live', result: thing('a'), seen: at })), null)
  c.same('stage: closed or chosen by the person, it stays as they left it', [nextStage(f({ held: 'closed', working: true, result: thing('a') })), nextStage(f({ view: 'live', held: 'picked', result: thing('a') }))], [null, null])
  c.same('stage: nothing moves under a mouse or a caret, or where there is no room', [nextStage(f({ touching: true, working: true })), nextStage(f({ both: false, working: true, result: thing('a') }))], [null, null])
  c.same('stage: research ends on the pages its answer stands on, unless something was made or the person chose', [nextStage(f({ view: 'live', sourced: true })), nextStage(f({ view: 'live', sourced: true, result: thing('a') })), nextStage(f({ sourced: true })), nextStage(f({ view: 'live', sourced: true, held: 'picked' })), nextStage(f({ view: 'live', sourced: true, touching: true }))], ['sources', 'result', null, null, null])
  c.same('stage: the next request takes the place of the sources, and only then', [nextStage(f({ view: 'sources' })), nextStage(f({ view: 'sources', working: true })), nextStage(f({ view: 'sources', working: true, result: thing('a') })), nextStage(f({ view: 'sources', working: true, held: 'picked' }))], [null, 'live', 'result', null])
  c.same('stage: from the team or a question on the side it never turns by itself', (['flow', 'team', 'side', 'result', 'now', 'memory'] as const).map((view) => nextStage(f({ view, working: true, result: thing('a') }))), [null, null, null, null, null, null])
}
