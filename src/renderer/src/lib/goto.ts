// The keyboard's moves between chats, run against the window's live state. The sums are in travel.ts.
import { useEffect, useMemo } from 'react'
import { agentKey, isGlobalView, leadOf, useStore, type State } from '@/store'
import { revealItem } from '@/components/chat/Transcript'
import { startWatches, useWatches } from '@/components/watches/state'
import { awaitsReview } from '@shared/work-copies'
import { chatOrder, nextWant, stepChat, wantSignature, wantWords, wants, type Want, type WantInput } from './travel'

/** The next (1) or previous (-1) chat, in the order the sidebar shows them. */
export function goStep(dir: 1 | -1): void {
  const s = useStore.getState()
  const to = stepChat(chatOrder(s.chats, s.folders), s.chatId, dir)
  if (to && (to !== s.chatId || isGlobalView(s.view))) void s.openChat(to)
}

/**
 * Who leads each chat, worked out once for all of them: the chat's own lead when that account can still be used,
 * otherwise the team's usual lead (as leadOf decides for one chat). Linear in the chats, so a team with hundreds of
 * them pays little on each change to the window's state.
 */
export function leadsOf(s: Pick<State, 'accounts' | 'settings' | 'chats' | 'chatId' | 'draftLead'>): Map<string, string | undefined> {
  const usable = new Set(s.accounts.filter((a) => a.enabled).map((a) => a.id))
  const usual = leadOf(s, null, true)?.id
  return new Map(s.chats.map((c) => [c.id, c.leadId && usable.has(c.leadId) ? c.leadId : usual]))
}

/** What the attention list depends on (travel.ts wantSignature), read from the window's state. */
export const wantSignatureOf = (s: State): string => {
  const leads = leadsOf(s)
  return wantSignature(s, (id) => leads.get(id))
}

/** The input to `wants` from the window's state. */
export function wantInput(s: State, inbox: WantInput['inbox']): WantInput {
  const leads: Record<string, string | undefined> = {}
  const unread = new Set<string>()
  const byChat = leadsOf(s)
  for (const c of s.chats) {
    const lead = byChat.get(c.id)
    leads[c.id] = lead
    if (lead && (s.unread[agentKey(c.id, lead)] || 0) > 0) unread.add(c.id)
  }
  return { order: chatOrder(s.chats, s.folders), agents: s.agents, inbox, unread, chats: s.chats, leads }
}

/**
 * Everywhere the user is wanted, kept current: the one list the new-chat screen, Mission control and Alt+J share.
 * Redraws only when the list itself changes.
 */
export function useWants(): Want[] {
  useEffect(() => startWatches(), [])
  const sig = useStore(wantSignatureOf)
  const folders = useStore((s) => s.folders)
  const inbox = useWatches((w) => w.inbox)
  // Every input is read from the store when the signature or the inbox changes, not on every store change.
  return useMemo(() => wants(wantInput(useStore.getState(), inbox)), [sig, folders, inbox])
}

/** Opens where the user is wanted: the chat, on the teammate concerned, with the exact row in view when it is known. Never answers anything. */
export function goWant(w: Want): void {
  const s = useStore.getState()
  if (w.kind === 'inbox') {
    s.setView('inbox')
    return
  }
  // On to the next place: a review left open belongs to the one before.
  if (s.modal?.kind === 'review') s.setModal(null)
  void s.openChat(w.chatId, w.accountId).then(() => {
    const now = useStore.getState()
    if (now.chatId !== w.chatId || isGlobalView(now.view)) return
    if (now.view !== 'chat') now.setView('chat')
    if (w.why === 'review') return openReviews(w.chatId)
    const who = w.accountId || leadOf(now, w.chatId)?.id
    if (!who) return
    if (w.itemId) return revealItem(w.chatId, who, w.itemId)
    // The offer to continue, or the notice that says what went wrong: the newest one still open.
    const items = now.items[agentKey(w.chatId, who)] || []
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]
      if (it.kind !== 'notice') continue
      if (w.why === 'resume' && it.action?.kind === 'resume' && !it.action.done) return revealItem(w.chatId, who, it.id)
      if (w.why === 'failed' && it.level === 'error') return revealItem(w.chatId, who, it.id)
    }
  })
}

/** The changes of a chat that wait for the person, the first of them; the window leads on to the others. */
export function openReviews(chatId: string): void {
  const s = useStore.getState()
  const first = s.tasks[chatId]?.find(awaitsReview)
  if (first) s.setModal({ kind: 'review', chatId, taskId: first.id })
}

// Reading a reply immediately removes it from the list. Keep the next destination by id
// so that the shortcut can pass a run of unread replies without jumping back to the top.
let afterRead: { from: string; to: string } | undefined

/** Where the user is wanted: a teammate waiting for an OK, the Inbox, a reply not yet read. Repeat to move on to the next. */
export function goNeedsMe(): void {
  startWatches()
  const s = useStore.getState()
  const list = wants(wantInput(s, useWatches.getState().inbox))
  const next = s.view === 'chat' && afterRead?.from === s.chatId ? afterRead?.to : undefined
  const w = (next && list.find((item) => item.kind === 'chat' && item.chatId === next)) || nextWant(list, s)
  afterRead = undefined
  if (!w) {
    s.toast(list.length ? 'That is the only thing waiting for you.' : 'Nothing is waiting for you right now.')
    return
  }
  if (w.kind === 'chat' && (w.why === 'reply' || w.why === 'failed')) {
    const following = list[list.indexOf(w) + 1]
    if (following?.kind === 'chat') afterRead = { from: w.chatId, to: following.chatId }
  }
  goWant(w)
  s.toast(wantWords(w))
}

export type { Want }

/**
 * "See all in Mission control": Mission control opens on Now (whatever tab it was left on), with every waiting item
 * shown and scrolled into view. A one-time request: the tab the person chose themselves is not changed or forgotten.
 */
let waitingAsked = 0
const waitingBus = new EventTarget()
export function openWaiting(): void {
  waitingAsked = Date.now()
  useStore.getState().setView('now')
  waitingBus.dispatchEvent(new Event('ask'))
}
/** Takes a pending "show everything waiting" request, if one was made in the last few seconds. */
export function takeWaitingAsk(): boolean {
  const fresh = waitingAsked > 0 && Date.now() - waitingAsked < 5000
  waitingAsked = 0
  return fresh
}
export function onWaitingAsk(fn: () => void): () => void {
  waitingBus.addEventListener('ask', fn)
  return () => waitingBus.removeEventListener('ask', fn)
}
