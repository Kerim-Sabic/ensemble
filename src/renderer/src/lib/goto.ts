// The keyboard's moves between chats, run against the window's live state. The sums are in travel.ts.
import { isGlobalView, leadOf, useStore } from '@/store'
import { startWatches, useWatches } from '@/components/watches/state'
import { chatOrder, nextWant, stepChat, wantWords, wants } from './travel'

/** The next (1) or previous (-1) chat, in the order the sidebar shows them. */
export function goStep(dir: 1 | -1): void {
  const s = useStore.getState()
  const to = stepChat(chatOrder(s.chats, s.folders), s.chatId, dir)
  if (to && (to !== s.chatId || isGlobalView(s.view))) void s.openChat(to)
}

/** Where the user is wanted: a teammate waiting for an OK, the Inbox, a reply not yet read. Repeat to move on to the next. */
export function goNeedsMe(): void {
  startWatches()
  const s = useStore.getState()
  const order = chatOrder(s.chats, s.folders)
  const unread = new Set<string>()
  for (const c of s.chats) {
    if (c.id !== s.chatId && (s.unread[`${c.id}:${leadOf(s, c.id)?.id}`] || 0) > 0) unread.add(c.id)
  }
  const list = wants({ order, agents: s.agents, inbox: useWatches.getState().inbox, unread })
  const w = nextWant(list, { chatId: s.chatId, view: s.view })
  if (!w) {
    s.toast(list.length ? 'That is the only thing waiting for you.' : 'Nothing is waiting for you right now.')
    return
  }
  if (w.kind === 'inbox') s.setView('inbox')
  else void s.openChat(w.chatId, w.accountId)
  s.toast(wantWords(w))
}
