// The questions a person asks on the side of a chat, as the window holds them. Kept out of the main store on
// purpose: words of an answer arrive many times a second, and only the side sheet looks at them.

import { create } from 'zustand'
import { openTurn, type SideEvent, type SideTurn } from '@shared/side'
import { api, errorText } from '@/lib/util'
import { isGlobalView, useStore, type View } from '@/store'
import { giveKeys, keysAt } from '@/lib/keys-back'

interface SideState {
  threads: Record<string, SideTurn[]>
  /** What is typed and not asked yet, so closing the sheet loses nothing. */
  drafts: Record<string, string>
  /** Goes up when something wants the cursor in the box. */
  wants: number
  /** The chat whose sheet is open. */
  open: string | null
  /** The last answer the person has seen in each chat ('' where there was none), so a newer one can say so. */
  seen: Record<string, string>
  /** An answer taken into the chat: it stands in the message box and goes with the next message. */
  taken: Record<string, SideTurn>
}

export const useSide = create<SideState>(() => ({ threads: {}, drafts: {}, wants: 0, open: null, seen: {}, taken: {} }))

const lastDone = (turns: SideTurn[]): string => turns.findLast((t) => !openTurn(t))?.id || ''

const put = (chatId: string, turns: SideTurn[]): void =>
  useSide.setState((s) => ({
    threads: { ...s.threads, [chatId]: turns },
    // What was there when the chat was opened is not news, and neither is what arrives while the sheet is open.
    ...(s.open === chatId || s.seen[chatId] === undefined ? { seen: { ...s.seen, [chatId]: lastDone(turns) } } : {}),
  }))

/** Asked before each read, so a slow answer to an older read never replaces a newer one. */
const reads = new Map<string, number>()

export async function loadSide(chatId: string): Promise<void> {
  const n = (reads.get(chatId) || 0) + 1
  reads.set(chatId, n)
  try {
    const turns = await api.side(chatId)
    if (reads.get(chatId) === n) put(chatId, turns)
  } catch (e) {
    useStore.getState().toast(errorText(e), 'warn')
  }
}

/** One event from the app. A chat nobody has opened yet is read when it is. */
export function takeSide(ev: SideEvent): void {
  const turns = useSide.getState().threads[ev.chatId]
  if (ev.type === 'side-cleared') {
    reads.set(ev.chatId, (reads.get(ev.chatId) || 0) + 1)
    if (turns) put(ev.chatId, [])
    return
  }
  if (!turns) return
  if (ev.type === 'side') {
    const i = turns.findIndex((t) => t.id === ev.turn.id)
    put(ev.chatId, i < 0 ? [...turns, ev.turn] : turns.map((t) => (t.id === ev.turn.id ? ev.turn : t)))
    return
  }
  const t = turns.find((x) => x.id === ev.id)
  // Some words were missed (the sheet was opened in the middle of them): the whole of it is read again.
  if (!t || t.answer.length < ev.at) void loadSide(ev.chatId)
  else if (t.answer.length < ev.at + ev.text.length) put(ev.chatId, turns.map((x) => (x.id === ev.id ? { ...x, answer: x.answer.slice(0, ev.at) + ev.text } : x)))
}

export const setSideDraft = (chatId: string, text: string): void => useSide.setState((s) => ({ drafts: { ...s.drafts, [chatId]: text } }))

/** Whether the sheet can lie over what is on the screen: an open chat, alone or with the stage beside it. */
export const sideFits = (s: { chatId: string | null; view: View }): boolean => !!s.chatId && !isGlobalView(s.view)

/** Opens the sheet over the chat, with words in its box when given. The one way in: Alt+Enter, "?", /side, the chip under the box. */
export function openSide(chatId: string, draft?: string): void {
  if (draft) setSideDraft(chatId, draft)
  if (!sideFits(useStore.getState())) useStore.getState().setView('chat')
  if (!useSide.getState().open) before = keysAt()
  useSide.setState((s) => ({ open: chatId, wants: s.wants + 1, ...(s.threads[chatId] ? { seen: { ...s.seen, [chatId]: lastDone(s.threads[chatId]) } } : {}) }))
}

/** Where the keys were when the sheet opened. */
let before: HTMLElement | null = null

/** Puts the sheet away; what was asked stays with the chat. The keys go back to where they were, or to the message box. */
export function closeSide(back: boolean | 'box' = true): void {
  if (!useSide.getState().open) return
  useSide.setState({ open: null })
  const to = back === 'box' ? null : before
  before = null
  // Once the boxes the sheet stood in for are there again.
  if (back) setTimeout(() => !useSide.getState().open && giveKeys(to))
}

/** An answer (or null: none) that goes with the next message of this chat. */
export const takeIntoChat = (chatId: string, turn: SideTurn | null): void =>
  useSide.setState((s) => {
    const { [chatId]: _, ...rest } = s.taken
    return { taken: turn ? { ...rest, [chatId]: turn } : rest }
  })

/** Asks on the side. Never touches the work. False when it could not be asked, and then nothing typed is lost. */
export async function askSide(chatId: string, question: string): Promise<boolean> {
  try {
    if (!useSide.getState().threads[chatId]) await loadSide(chatId)
    await api.sideAsk(chatId, question)
    return true
  } catch (e) {
    useStore.getState().toast(errorText(e), 'warn')
    return false
  }
}

const NONE: SideTurn[] = []
export const useThread = (chatId: string): SideTurn[] => useSide((s) => s.threads[chatId]) || NONE
export const answering = (turns: SideTurn[]): SideTurn | undefined => turns.findLast(openTurn)
