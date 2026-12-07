import type { Ctx } from './ctx'
import type { Chat, Folder } from '../../src/shared/types'
import type { InboxItem } from '../../src/shared/watches'
import { chatOrder, nextWant, stepChat, wants, type Want } from '../../src/renderer/src/lib/travel'

// Keyboard travel between chats: the order, the steps, and "what needs me". Sums only; the keys are in App.tsx.
const chat = (id: string, extra: Partial<Chat> = {}): Chat => ({ id, title: id, cwd: 'C:/x', createdAt: 0, updatedAt: 0, permission: 'ask', ...extra }) as Chat
const folder = (id: string, order: number): Folder => ({ id, name: id, order })
const item = (id: string, extra: Partial<InboxItem> = {}): InboxItem => ({ id, kind: 'needs-you', title: id, body: '', at: 1, read: false, done: false, ...extra }) as InboxItem

export default async function checks(c: Ctx): Promise<void> {
  const chats = [chat('a'), chat('b', { folderId: 'f2' }), chat('c', { pinned: true }), chat('d', { folderId: 'f1' }), chat('e', { folderId: 'gone' }), chat('f', { folderId: 'f1' })]
  const folders = [folder('f1', 0), folder('f2', 1)]
  const order = chatOrder(chats, folders)
  c.same('travel: the order is the sidebar\'s: pinned, each folder in turn, then the rest', order, ['c', 'd', 'f', 'b', 'a', 'e'])
  c.same('travel: next goes one on', stepChat(order, 'd', 1), 'f')
  c.same('travel: previous goes one back', stepChat(order, 'd', -1), 'c')
  c.same('travel: next wraps round from the last chat', stepChat(order, 'e', 1), 'c')
  c.same('travel: previous wraps round from the first chat', stepChat(order, 'c', -1), 'e')
  c.same('travel: with no chat open, next is the first and previous the last', [stepChat(order, null, 1), stepChat(order, null, -1)], ['c', 'e'])
  c.same('travel: a chat that is gone counts as none open', stepChat(order, 'zz', 1), 'c')
  c.same('travel: no chats, nowhere to go', stepChat([], null, 1), null)

  const agents = {
    'a:x': { chatId: 'a', accountId: 'x', phase: 'waiting' as const },
    'b:x': { chatId: 'b', accountId: 'x', phase: 'thinking' as const },
    'd:y': { chatId: 'd', accountId: 'y', phase: 'waiting' as const },
  }
  const inbox = [
    item('late', { approval: { chatId: 'f', requestId: 'r1', expiresAt: 5_000_000 } }),
    item('soon', { approval: { chatId: 'c', requestId: 'r2', expiresAt: 2_000_000 } }),
    item('lapsed', { approval: { chatId: 'e', requestId: 'r3', expiresAt: 500 } }),
    item('nochat'),
    item('done', { done: true, chatId: 'b' }),
    item('found', { kind: 'found', chatId: 'b' }),
  ]
  const now = 1_000_000
  const list = wants({ order, agents, inbox, unread: new Set(['e', 'a', 'b']), now })
  const show = (l: Want[]): string[] => l.map((w) => (w.kind === 'inbox' ? 'inbox' : `${w.chatId}:${w.why}`))
  c.same(
    'travel: what needs me, most pressing first: a waiting teammate, then the inbox, then unseen replies, one entry per chat',
    show(list),
    ['d:ok', 'a:ok', 'c:asked', 'f:asked', 'inbox', 'b:reply', 'e:reply'],
  )
  c.same('travel: a waiting teammate is opened on the one who waits', list[0].kind === 'chat' && list[0].accountId, 'y')
  c.check('travel: a lapsed approval, a finished item and a plain finding do not call', !show(list).includes('e:asked') && !show(list).includes('b:asked'))
  c.same('travel: nothing waiting, nothing listed', wants({ order, agents: {}, inbox: null, unread: new Set(), now }), [])

  c.same('travel: from the chat that waits, the next place is the one after it', show([nextWant(list, { chatId: 'd', view: 'chat' })!]), ['a:ok'])
  c.same('travel: from a library page, the waiting chat itself is still where to go', show([nextWant(list, { chatId: 'd', view: 'library' })!]), ['d:ok'])
  c.same('travel: from the inbox, the inbox is not the answer', show([nextWant([{ kind: 'inbox' }, { kind: 'chat', chatId: 'a', why: 'reply' }], { chatId: null, view: 'inbox' })!]), ['a:reply'])
  c.same('travel: only this chat waits: nowhere else to go', nextWant([{ kind: 'chat', chatId: 'a', why: 'ok' }], { chatId: 'a', view: 'chat' }), null)
}
