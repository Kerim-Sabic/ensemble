// Who is waiting for the person in a chat, and where on screen that is answered. Every surface asks here, so the buttons
// that answer are drawn exactly once (lib/stage.ts, askPlace).

import { useMemo } from 'react'
import type { Item } from '@shared/types'
import { plainAsk } from '@shared/plain-ask'
import { agentKey, focusOf, leadOf, useStore } from '@/store'
import { askPlace, type AskPlace } from '@/lib/stage'
import { revealItem } from '../chat/Transcript'
import { useStage } from '../stage/state'
import { useLiveUi } from './ui'

export type Asked = Extract<Item, { kind: 'permission' | 'question' | 'signin' }>

export interface Ask {
  accountId: string
  name: string
  item: Asked
  /** How many more are waiting behind this one. */
  more: number
}

const waits = (it: Item | undefined): it is Asked => !!it && (it.kind === 'permission' || it.kind === 'question' || it.kind === 'signin') && it.status === 'pending'

/** The one that has waited longest in this chat, the lead first among equals. */
export function useAsk(chatId: string | null | undefined): Ask | undefined {
  // As one string, so streaming text elsewhere draws nothing again.
  const sig = useStore((s) => {
    if (!chatId) return ''
    const lead = leadOf(s, chatId)?.id
    let best: { who: string; id: string; rank: number } | undefined
    let n = 0
    for (const st of Object.values(s.agents)) {
      if (st.chatId !== chatId || st.phase !== 'waiting' || !st.pendingItemId) continue
      const it = s.items[agentKey(chatId, st.accountId)]?.findLast((i) => i.id === st.pendingItemId)
      if (!waits(it)) continue
      n++
      const rank = it.ts - (st.accountId === lead ? 1 : 0)
      if (!best || rank < best.rank) best = { who: st.accountId, id: it.id, rank }
    }
    return best ? `${best.who}\u0001${best.id}\u0001${n}` : ''
  })
  const [who, id, n] = sig.split('\u0001')
  const item = useStore((s) => (chatId && who ? s.items[agentKey(chatId, who)]?.findLast((i) => i.id === id) : undefined))
  const name = useStore((s) => (who ? s.members[who]?.name : undefined))
  return useMemo(() => (waits(item) ? { accountId: who, name: name || 'A teammate', item, more: Math.max(0, Number(n) - 1) } : undefined), [item, who, name, n])
}

/** Where the answer to what this agent asks is given, as the window stands now. */
export function useAskPlace(accountId: string | undefined): AskPlace {
  const view = useStore((s) => s.view)
  const focus = useStore(focusOf)
  const both = useStage((s) => s.both)
  const windows = useLiveUi((s) => s.at === null && s.tab !== 'summary' && s.tab !== 'screens')
  return askPlace({
    // Side by side shows every conversation at once.
    chatShown: view === 'chat' || view === 'team' || both,
    askerShown: view === 'team' || focus === accountId,
    liveShown: view === 'live' && windows,
  })
}

/** What it asks, in a line: what will happen when the app is sure of it, otherwise the command itself; the question; where to sign in. */
export function askLine(it: Asked): string {
  if (it.kind !== 'permission') return it.kind === 'question' ? it.questions[0]?.question || '' : it.site
  if (it.unattended) return it.title
  const ask = plainAsk(it.toolName, it.input)
  return ask.sure ? ask.says : ask.of === 'command' && ask.exact ? ask.exact.replace(/\s+/g, ' ') : it.title
}

/** Takes the person to the card, in the conversation that asked. */
export function goToAsk(chatId: string, ask: Pick<Ask, 'accountId' | 'item'>): void {
  const s = useStore.getState()
  s.setFocus(ask.accountId)
  s.showChat()
  revealItem(chatId, ask.accountId, ask.item.id)
}
