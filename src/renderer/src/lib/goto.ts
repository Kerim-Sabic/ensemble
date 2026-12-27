// The keyboard's moves between chats, run against the window's live state. The sums are in travel.ts.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { agentKey, chatShown, isGlobalView, leadOf, useStore, type State } from '@/store'
import { revealItem } from '@/components/chat/Transcript'
import { startWatches, useWatches } from '@/components/watches/state'
import { awaitsReview } from '@shared/work-copies'
import { outLine, waitingIn } from '@shared/outbox'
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

// Several places say what needs the person. They ask for the same state one after the other, so it is worked out once
// for all of them, and not at all while only words stream in.
const PARTS = ['agents', 'chats', 'unread', 'accounts', 'settings', 'chatId', 'draftLead', 'outbox'] as const
let read: { of: unknown[]; sig: string } | undefined

/** What the attention list depends on (travel.ts wantSignature), read from the window's state. */
export const wantSignatureOf = (s: State): string => {
  if (read && PARTS.every((k, i) => read!.of[i] === s[k])) return read.sig
  const leads = leadsOf(s)
  const sig = wantSignature(s, (id) => leads.get(id))
  read = { of: PARTS.map((k) => s[k]), sig }
  return sig
}

// A question that can no longer be answered leaves the list at that moment, though nothing else has happened.
let lapses = 0
let lapsing: ReturnType<typeof setTimeout> | undefined
const onLapse = new Set<() => void>()
const subscribeLapse = (f: () => void): (() => void) => {
  onLapse.add(f)
  return () => onLapse.delete(f)
}
function waitForLapse(inbox: WantInput['inbox']): void {
  clearTimeout(lapsing)
  const now = Date.now()
  const next = Math.min(...(inbox || []).flatMap((i) => (!i.done && i.approval?.expiresAt && i.approval.expiresAt > now ? [i.approval.expiresAt] : [])))
  if (!Number.isFinite(next)) return
  lapsing = setTimeout(() => {
    lapses++
    for (const f of onLapse) f()
  }, Math.min(next - now + 5, 2 ** 31 - 1))
}

let listed: { sig: string; folders: State['folders']; inbox: WantInput['inbox']; lapses: number; list: Want[] } | undefined
/** The one list, made once per change however many places show it. */
function wantsNow(sig: string, folders: State['folders'], inbox: WantInput['inbox']): Want[] {
  if (listed?.sig === sig && listed.folders === folders && listed.inbox === inbox && listed.lapses === lapses) return listed.list
  // Every input is read from the store when the signature or the inbox changes, not on every store change.
  const list = wants(wantInput(useStore.getState(), inbox))
  listed = { sig, folders, inbox, lapses, list }
  waitForLapse(inbox)
  return list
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
  const out = waitingIn(s.outbox)
  return { order: chatOrder(s.chats, s.folders), agents: s.agents, inbox, unread, chats: s.chats, leads, ...(out.length ? { out: { n: out.length, text: outLine(out[0]) } } : {}) }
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
  const gone = useSyncExternalStore(subscribeLapse, () => lapses)
  return useMemo(() => wantsNow(sig, folders, inbox), [sig, folders, inbox, gone])
}

/** Opens where the user is wanted: the chat, on the teammate concerned, with the exact row in view when it is known. Never answers anything. */
export function goWant(w: Want): void {
  const s = useStore.getState()
  if (w.kind === 'inbox') return w.of ? s.setModal({ kind: 'outbox' }) : openNeeds()
  // On to the next place: a review left open belongs to the one before.
  if (s.modal?.kind === 'review') s.setModal(null)
  void s.openChat(w.chatId, w.accountId).then(() => {
    const now = useStore.getState()
    if (now.chatId !== w.chatId || isGlobalView(now.view)) return
    now.showChat()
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

/** The one list of what needs the person: on the start page, in view and with the keyboard in it. Everywhere else says its number and leads here. */
export function openNeeds(): void {
  useStore.getState().newChat()
  const look = (tries: number): void => {
    const part = document.querySelector<HTMLElement>('[data-part="needs"]')
    if (part) {
      part.scrollIntoView({ block: 'nearest' })
      return part.focus({ preventScroll: true })
    }
    if (tries) requestAnimationFrame(() => look(tries - 1))
  }
  look(30)
}

/** The changes of a chat that wait for the person, the first of them; the window leads on to the others. */
export function openReviews(chatId: string): void {
  const s = useStore.getState()
  const first = s.tasks[chatId]?.find(awaitsReview)
  if (first) return s.setModal({ kind: 'review', chatId, taskId: first.id })
  // Parts that joined by themselves are no reviews of their own: the person takes the whole, over the message box.
  const look = (tries: number): void => {
    const take = [...document.querySelectorAll<HTMLElement>('[data-job="ready"] button')].find((b) => b.textContent?.trim() === 'Take it')
    if (take) return take.focus()
    if (tries && useStore.getState().chatId === chatId) requestAnimationFrame(() => look(tries - 1))
  }
  look(30)
}

// Reading a reply immediately removes it from the list. Keep the next destination by id
// so that the shortcut can pass a run of unread replies without jumping back to the top.
let afterRead: { from: string; to: string } | undefined

/** Where the user is wanted: a teammate waiting for an OK, the Inbox, a reply not yet read. Repeat to move on to the next. */
export function goNeedsMe(): void {
  startWatches()
  const s = useStore.getState()
  const list = wants(wantInput(s, useWatches.getState().inbox))
  const next = chatShown(s) && afterRead?.from === s.chatId ? afterRead?.to : undefined
  const w = (next && list.find((item) => item.kind === 'chat' && item.chatId === next)) || nextWant(list, s)
  afterRead = undefined
  if (!w) {
    s.toast(list.length ? 'Nothing else needs you.' : 'Nothing needs you right now.')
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
 * Opens the Inbox, which holds everything that needs the person, whatever tab that page was left on. A one-time
 * request: the tab the person chose themselves is not changed or forgotten.
 */
let inboxAsked = 0
const inboxBus = new EventTarget()
export function openInbox(): void {
  inboxAsked = Date.now()
  useStore.getState().setView('inbox')
  inboxBus.dispatchEvent(new Event('ask'))
}
/** Takes a pending request for the Inbox, if one was made in the last few seconds. */
export function takeInboxAsk(): boolean {
  const fresh = inboxAsked > 0 && Date.now() - inboxAsked < 5000
  inboxAsked = 0
  return fresh
}
export function onInboxAsk(fn: () => void): () => void {
  inboxBus.addEventListener('ask', fn)
  return () => inboxBus.removeEventListener('ask', fn)
}
