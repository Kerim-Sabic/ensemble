import { useMemo } from 'react'
import { isBusy, useStore } from '@/store'
import { useWants } from '@/lib/goto'
import type { Want } from '@/lib/travel'
import { needing } from './order'

// What needs the person, as the start page, Mission control and the sidebar say it: the one list everything shares
// (lib/goto.ts), without the replies of chats that are still at work (order.ts). Alt+J still walks the whole list.

/** The chats in which somebody is at work and not merely waiting for an answer, as text that changes only when the set does. */
const atWork = (s: ReturnType<typeof useStore.getState>): string => {
  const ids = new Set<string>()
  for (const a of Object.values(s.agents)) if (isBusy(a) && a.phase !== 'waiting') ids.add(a.chatId)
  return [...ids].sort().join('\u0001')
}

export function useNeeds(): Want[] {
  const wants = useWants()
  const sig = useStore(atWork)
  return useMemo(() => needing(wants, new Set(sig ? sig.split('\u0001') : [])), [wants, sig])
}
