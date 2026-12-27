// The document that is open beside a chat: one for each chat, until it is closed or something newer was made.
import { create } from 'zustand'
import { docAt } from '@shared/docs'
import { useStage } from '@/components/stage/state'
import { useStore, type View } from '@/store'

export interface DocOpen { href: string; /** The words to mark. */ words: string; at: number; /** What was on screen before. */ from: View }

export const useDoc = create<{ open: Record<string, DocOpen> }>(() => ({ open: {} }))

/** A link to a place in a document of the chat's folder: the window opens those itself. */
export const opensHere = (href: string, folder: string | null | undefined): boolean => {
  const at = docAt(href)
  if (!at?.exact || !folder) return false
  const flat = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return !/^(?:[a-z]:|\/|~)/i.test(at.path) || flat(at.path).startsWith(`${flat(folder)}/`)
}

export function showDoc(chatId: string, href: string, words: string): void {
  const s = useStore.getState(), stage = useStage.getState(), was = useDoc.getState().open[chatId]
  useDoc.setState((d) => ({ open: { ...d.open, [chatId]: { href, words, at: Date.now(), from: s.view === 'result' && was ? was.from : s.view } } }))
  // Asked for by the person: the stage stays here until their next request.
  stage.set({ held: { ...stage.held, [chatId]: 'picked' } })
  s.setView('result')
}

export function closeDoc(chatId: string, back = true): void {
  const was = useDoc.getState().open[chatId]
  if (!was) return
  useDoc.setState((d) => { const { [chatId]: _, ...open } = d.open; return { open } })
  if (back && was.from !== 'result' && useStore.getState().view === 'result') useStore.getState().setView(was.from)
}
