// Which versions of a chat stand on the stage (shared/ways.ts), and which one is open whole.
import { useMemo } from 'react'
import { create } from 'zustand'
import { waysOpen } from '@shared/ways'
import type { Item } from '@shared/types'
import { agentKey, leadOf, useStore } from '@/store'
import { api, errorText } from '@/lib/util'

export type WaysItem = Extract<Item, { kind: 'fork' }>

interface WaysUi {
  /** Asked for from the chat, though one is taken already. */
  back: Record<string, string>
  /** The one that is open whole, by its place. */
  whole: Record<string, number | null>
  set(patch: Partial<Omit<WaysUi, 'set'>>): void
}
export const useWaysUi = create<WaysUi>((set) => ({ back: {}, whole: {}, set }))

/** The chat's latest versions. */
export function useWays(chatId: string | null): { item: WaysItem } | null {
  const item = useStore((s) => {
    const lead = chatId ? leadOf(s, chatId) : undefined
    const rows = lead && chatId ? s.items[agentKey(chatId, lead.id)] : undefined
    return rows?.findLast((i): i is WaysItem => i.kind === 'fork' && !!i.ways)
  })
  return useMemo(() => (item ? { item } : null), [item])
}

/** The same, while they are what the stage is for. `since`: when something else was made last. */
export function useWaysOnStage(chatId: string, since: number): { item: WaysItem } | null {
  const latest = useWays(chatId)
  const back = useWaysUi((s) => s.back[chatId])
  const old = useStore((s) => {
    if (!back || back === latest?.item.id) return undefined
    const lead = leadOf(s, chatId)
    return lead ? s.items[agentKey(chatId, lead.id)]?.find((i): i is WaysItem => i.kind === 'fork' && i.id === back) : undefined
  })
  if (old) return { item: old }
  if (!latest) return null
  return back === latest.item.id || (waysOpen(latest.item) && latest.item.ways!.at > since) ? latest : null
}

/** Shows them on the stage: all of them, or one whole. */
export function openWays(chatId: string, item: WaysItem, whole: number | null = null): void {
  const s = useWaysUi.getState()
  s.set({ back: { ...s.back, [chatId]: item.id }, whole: { ...s.whole, [item.id]: whole } })
  useStore.getState().setView('result')
}

/** "Take this one": it goes into the project, and the stage goes on with it as with any result. */
export async function takeWay(chatId: string, item: WaysItem, n: number): Promise<void> {
  try {
    if ((await api.forkPick(chatId, item.id, n)) === 'gone') return useStore.getState().toast('This version is not there any more.', 'warn')
    const s = useWaysUi.getState()
    const { [chatId]: _gone, ...back } = s.back
    s.set({ back, whole: { ...s.whole, [item.id]: null } })
  } catch (e) {
    useStore.getState().toast(errorText(e), 'error')
  }
}

/** What the taken one's heading says, until the next request: the reply under it still asks to take one. */
export function useTakenLine(chatId: string): string | null {
  const latest = useWays(chatId)?.item
  const since = useStore((s) => {
    const lead = leadOf(s, chatId)
    return (lead && s.items[agentKey(chatId, lead.id)]?.findLast((i) => i.kind === 'user')?.ts) || 0
  })
  return latest?.picked != null && !waysOpen(latest) && (latest.pickedAt || 0) > since ? `Version ${latest.picked + 1} of ${latest.options.length}. The others stay in the chat.` : null
}

/** The one in the project now. A mix that came after it is not taken yet. */
export const takenOf = (item: WaysItem): number | null => item.picked ?? null
export const lineOf = (item: WaysItem, n: number): string => item.options[n]?.detail || `Version ${n + 1}`
