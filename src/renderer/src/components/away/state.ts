// What the window holds about "While you were away": the offer, the page's contents, and which stretch it shows.
import { create } from 'zustand'
import type { AwayDigest, AwayOffer } from '@shared/away'
import { agentKey, isGlobalView, leadOf, useStore } from '@/store'
import { revealItem } from '@/components/chat/Transcript'
import { api } from '@/lib/util'

export type AwayScope = 'last' | 'day'

interface AwayState {
  offer: AwayOffer | null
  scope: AwayScope
  digest: AwayDigest | null
  /** Said on the page when the record could not be read. */
  problem: string | null
  setOffer(offer: AwayOffer | null): void
  load(scope?: AwayScope): Promise<void>
}

let asked = 0

export const useAway = create<AwayState>((set, get) => ({
  offer: null,
  scope: 'last',
  digest: null,
  problem: null,
  setOffer: (offer) => set({ offer }),
  async load(scope = get().scope) {
    const mine = ++asked
    // Another stretch starts empty; the same one is brought up to date in place.
    if (scope !== get().scope) set({ scope, digest: null })
    try {
      const digest = await api.awayDigest(scope)
      if (mine === asked) set({ digest, problem: null })
    } catch (e) {
      if (mine === asked) set({ problem: e instanceof Error ? e.message : String(e) })
    }
  },
}))

// Reachable from the page's console in the scripted demo, for scripts/visual/away85.mjs.
if (typeof window !== 'undefined' && window.ensemble) (window as unknown as { __away: typeof useAway }).__away = useAway

/** The page, on the last absence. Opening it answers the offer. */
export function openAway(): void {
  const { offer } = useAway.getState()
  if (offer) dismissAway()
  useAway.setState({ scope: 'last' })
  useStore.getState().setView('away')
}

export function dismissAway(): void {
  const { offer, setOffer } = useAway.getState()
  if (!offer) return
  setOffer(null)
  void api.awayAnswered(offer.id).catch(() => undefined)
}

/** Opens a chat on the agent concerned, with the exact row in view when it is known. */
export function openAt(chatId: string, accountId?: string, itemId?: string): void {
  const s = useStore.getState()
  void s.openChat(chatId, accountId).then(() => {
    const now = useStore.getState()
    if (now.chatId !== chatId || isGlobalView(now.view)) return
    if (now.view !== 'chat') now.setView('chat')
    const who = accountId || leadOf(now, chatId)?.id
    if (who && itemId && now.items[agentKey(chatId, who)]?.some((i) => i.id === itemId)) revealItem(chatId, who, itemId)
  })
}
