// Finished work that waits for the person (9.0): a chat knows how much there is, says so for a week, and it comes
// before replies nobody read. Made-up tasks and folders only; nothing is merged.
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { awaitsReview, reviewsDue, reviewsIn, reviewWords } from '../../src/shared/work-copies'
import { needCount, wantDetail, wants, wantWords } from '../../src/renderer/src/lib/travel'
import type { Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

export default async function checks(c: Ctx): Promise<void> {
  const DAY = 86_400_000
  const T = 1_800_000_000_000
  const copy = (state: 'active' | 'merged' | 'discarded'): object => ({ worktree: { path: path.join(c.work, 'copy'), branch: 'ensemble/page', base: 'main', baseSha: 'a'.repeat(40), repo: c.work, state } })
  const task = (id: string, more: object = {}): Task => ({ id, chatId: 'x', from: 'l', to: 'm', title: `Piece ${id}`, brief: 'Do it', status: 'done', createdAt: T, finishedAt: T + 1000, ...more }) as unknown as Task

  // ---- what counts ----
  c.same('review: finished in a copy of its own and not merged yet, nothing else', [
    awaitsReview(task('a', copy('active'))), awaitsReview(task('b')), awaitsReview(task('c', copy('merged'))), awaitsReview(task('d', copy('discarded'))), awaitsReview(task('e', { ...copy('active'), status: 'running' })), awaitsReview(undefined),
  ], [true, false, false, false, false, false])
  c.same('review: how many, and since when the last one', reviewsIn([task('a', copy('active')), task('b', { ...copy('active'), finishedAt: T + 9000 }), task('c', copy('merged'))]), { n: 2, at: T + 9000 })
  c.same('review: none is nothing', [reviewsIn([]), reviewsIn([task('a')])], [undefined, undefined])
  c.same('review: a chat calls for it for a week, and then leaves the person alone', [reviewsDue({ toReview: { n: 3, at: T } }, T + DAY), reviewsDue({ toReview: { n: 3, at: T } }, T + 8 * DAY), reviewsDue({}, T)], [3, 0, 0])
  c.same('review: one and several, in words', [reviewWords(1), reviewWords(3)], ['1 change to review', '3 changes to review'])

  // ---- where the person is wanted ----
  const chat = (id: string, more: Partial<Chat> = {}): Chat => ({ id, title: id, updatedAt: T, ...more }) as Chat
  const list = wants({
    order: ['a', 'b', 'c'], agents: { 'c:x': { chatId: 'c', accountId: 'x', phase: 'waiting' } }, inbox: null, unread: new Set(['a', 'b']), now: T + 1000, leads: { a: 'l', b: 'l', c: 'l' },
    chats: [chat('a'), chat('b', { toReview: { n: 2, at: T } }), chat('c', { toReview: { n: 1, at: T } })],
  })
  c.same('review: after a question that waits, before a reply nobody read, and one entry for a chat', list.map((w) => (w.kind === 'chat' ? `${w.chatId}:${w.why}` : 'inbox')), ['c:ok', 'b:review', 'a:reply'])
  c.same('review: it counts as one thing that needs the person, a reply to read does not', needCount(list), 2)
  const want = list[1]
  c.same('review: said in words, with a button that opens it', [wantWords(want), wantDetail(want).reason, wantDetail(want).action], ['This chat has 2 changes to review.', '2 changes to review', 'Review'])

  // ---- the chat keeps count ----
  const { hub, dataDir } = await c.freshHub('review90')
  const mine = hub.createChat({ cwd: c.work, title: 'Northwind' })
  const seen: (number | undefined)[] = []
  const host = (hub as unknown as { host: ConstructorParameters<typeof Hub>[0] }).host
  const emit = host.emit
  host.emit = (e) => {
    if (e.type === 'chat' && e.chat.id === mine.id) seen.push(e.chat.toReview?.n)
    emit(e)
  }
  const inHub = hub as unknown as { tasks: Map<string, Task[]>; commitTask(t: Task): boolean; chats: Map<string, Chat> }
  const now = Date.now()
  const one = task('t1', { ...copy('active'), chatId: mine.id, createdAt: now, finishedAt: now })
  const two = task('t2', { ...copy('active'), chatId: mine.id, createdAt: now, finishedAt: now + 5 })
  inHub.tasks.set(mine.id, [one, two])
  inHub.commitTask(one)
  c.same('review: the chat says how much waits as soon as a task is saved', inHub.chats.get(mine.id)?.toReview, { n: 2, at: now + 5 })
  inHub.commitTask(two)
  c.same('review: and tells the window only when that changes', seen, [2])
  one.worktree!.state = 'merged'
  inHub.commitTask(one)
  two.worktree!.state = 'discarded'
  inHub.commitTask(two)
  c.same('review: merged or thrown away, it waits no longer', [seen, inHub.chats.get(mine.id)?.toReview], [[2, 1, undefined], undefined])
  two.worktree!.state = 'active'
  inHub.commitTask(two)
  hub.dispose()
  const again = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} } as unknown as ConstructorParameters<typeof Hub>[0])
  c.same('review: it is still there after a restart, before the chat is opened', (again as unknown as { chatList(): Chat[] }).chatList().find((x) => x.id === mine.id)?.toReview, { n: 1, at: now + 5 })
  again.dispose()
}
