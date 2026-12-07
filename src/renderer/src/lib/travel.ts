// Moving between chats from the keyboard. Pure sums over what the window already holds, so they can be checked
// without a window: the order the sidebar draws the chats in, the next or previous one, and "what needs me".
import type { AgentState, Chat, Folder } from '@shared/types'
import type { InboxItem } from '@shared/watches'
import type { View } from '@/store'

/**
 * The chats in the order the sidebar shows them: pinned first, then each folder's chats in the folders' order,
 * then the rest. (A folder that is folded shut still counts: the keys should not skip a chat because its folder is closed.)
 */
export function chatOrder(chats: Chat[], folders: Folder[]): string[] {
  const known = new Set(folders.map((f) => f.id))
  const pinned: string[] = []
  const loose: string[] = []
  const filed = new Map<string, string[]>()
  for (const c of chats) {
    if (c.pinned) pinned.push(c.id)
    else if (c.folderId && known.has(c.folderId)) filed.set(c.folderId, [...(filed.get(c.folderId) || []), c.id])
    else loose.push(c.id)
  }
  return [...pinned, ...folders.flatMap((f) => filed.get(f.id) || []), ...loose]
}

/** The chat one step on (1) or back (-1) from the open one, wrapping round. With none open, the first or the last. */
export function stepChat(order: string[], chatId: string | null, dir: 1 | -1): string | null {
  if (!order.length) return null
  const at = chatId ? order.indexOf(chatId) : -1
  if (at < 0) return dir === 1 ? order[0] : order[order.length - 1]
  return order[(at + dir + order.length) % order.length]
}

/** Somewhere the user is wanted. */
export type Want = { kind: 'chat'; chatId: string; accountId?: string; why: 'ok' | 'asked' | 'reply' } | { kind: 'inbox' }

export interface WantInput {
  order: string[]
  agents: Record<string, Pick<AgentState, 'chatId' | 'accountId' | 'phase'>>
  inbox: InboxItem[] | null
  /** Chats whose lead has replied while the user was elsewhere. */
  unread: Set<string>
  now?: number
}

/**
 * Everywhere the user is wanted, most pressing first: a teammate waiting for an OK, then what the Inbox holds for the
 * user (an approval, a goal with a question), then a chat with a reply not yet seen. One entry per chat.
 */
export function wants(i: WantInput): Want[] {
  const now = i.now ?? Date.now()
  const rank = (id: string): number => {
    const at = i.order.indexOf(id)
    return at < 0 ? i.order.length : at
  }
  const out: Want[] = []
  const seen = new Set<string>()
  const add = (w: Want): void => {
    if (w.kind === 'chat') {
      if (seen.has(w.chatId)) return
      seen.add(w.chatId)
    } else if (out.some((x) => x.kind === 'inbox')) return
    out.push(w)
  }
  const waiting = Object.values(i.agents)
    .filter((a) => a.phase === 'waiting')
    .sort((a, b) => rank(a.chatId) - rank(b.chatId))
  for (const a of waiting) add({ kind: 'chat', chatId: a.chatId, accountId: a.accountId, why: 'ok' })
  const open = (i.inbox || []).filter((x) => !x.done && x.kind === 'needs-you' && !(x.approval?.expiresAt && x.approval.expiresAt <= now))
  // The soonest to lapse first, as the Inbox lists them.
  open.sort((a, b) => (a.approval?.expiresAt ?? Infinity) - (b.approval?.expiresAt ?? Infinity) || b.at - a.at)
  for (const x of open) {
    const chatId = x.approval?.chatId || x.chatId
    add(chatId ? { kind: 'chat', chatId, why: 'asked' } : { kind: 'inbox' })
  }
  for (const id of [...i.unread].sort((a, b) => rank(a) - rank(b))) add({ kind: 'chat', chatId: id, why: 'reply' })
  return out
}

/** Where "go to what needs me" goes: the first place that is not where the user already is, or null. */
export function nextWant(list: Want[], here: { chatId: string | null; view: View }): Want | null {
  return (
    list.find((w) => (w.kind === 'chat' ? !(w.chatId === here.chatId && !isOtherView(here.view)) : here.view !== 'inbox')) ||
    null
  )
}

/** A view that is not the chat itself: "already here" only holds when the chat is what is on screen. */
const isOtherView = (v: View): boolean => v === 'memory' || v === 'library' || v === 'now' || v === 'inbox'

export function wantWords(w: Want): string {
  if (w.kind === 'inbox') return 'The Inbox has something for you.'
  return w.why === 'ok' ? 'A teammate here is waiting for your OK.' : w.why === 'asked' ? 'This chat has something for you in the Inbox.' : 'A reply here is waiting for you.'
}
