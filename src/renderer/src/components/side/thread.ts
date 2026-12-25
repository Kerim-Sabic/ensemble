// The questions a person asks on the side of a chat, as the window holds them. Kept out of the main store on
// purpose: words of an answer arrive many times a second, and only the side view looks at them.

import { create } from 'zustand'
import { openTurn, type SideEvent, type SideTurn } from '@shared/side'
import { api, errorText } from '@/lib/util'
import { useStore } from '@/store'

interface SideState {
  threads: Record<string, SideTurn[]>
  /** What is typed and not asked yet, so closing the view loses nothing. */
  drafts: Record<string, string>
  /** Goes up when something wants the cursor in the box. */
  wants: number
}

export const useSide = create<SideState>(() => ({ threads: {}, drafts: {}, wants: 0 }))

const put = (chatId: string, turns: SideTurn[]): void => useSide.setState((s) => ({ threads: { ...s.threads, [chatId]: turns } }))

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

/** One event from the app. A chat nobody has opened the side of yet is read when it is. */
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
  // Some words were missed (the view was opened in the middle of them): the whole of it is read again.
  if (!t || t.answer.length < ev.at) void loadSide(ev.chatId)
  else if (t.answer.length < ev.at + ev.text.length) put(ev.chatId, turns.map((x) => (x.id === ev.id ? { ...x, answer: x.answer.slice(0, ev.at) + ev.text } : x)))
}

export const setSideDraft = (chatId: string, text: string): void => useSide.setState((s) => ({ drafts: { ...s.drafts, [chatId]: text } }))

/** Opens the side of the chat, with words in its box when given. */
export function openSide(chatId: string, draft?: string): void {
  if (draft) setSideDraft(chatId, draft)
  useStore.getState().setView('side')
  useSide.setState((s) => ({ wants: s.wants + 1 }))
}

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
