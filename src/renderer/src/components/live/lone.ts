import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { activeRuns } from '@shared/run-activity'
import { agentKey, focusOf, isWaiting, leadOf, useChatAgents, useStore } from '@/store'
import { alone } from '@/lib/stage'
import { activityFor, requestStart } from '../ultra/activity'
import { useAsk } from './asks'

// While one agent works and its conversation is on screen, its own row there says what it is on. The strip above the
// message box would say it again, so it stays away, and the time stands on a line under that row. The strip comes when
// a second one starts, and then stays until the work is over: it does not come and go with everyone who finishes.

/** The request during which more than one was at work, per chat. */
const useJoined = create<Record<string, number>>(() => ({}))

/** The one agent at work in the chat on screen, or null when the strip has something to say. `since`: when its work began. */
export function useAlone(chatId: string): { who: string | null; since: number | undefined } {
  const states = useChatAgents(chatId)
  const focus = useStore(focusOf)
  const running = useMemo(() => activeRuns(states, focus), [states, focus])
  const resting = useMemo(() => Object.values(states).some(isWaiting), [states])
  const first = running[0]
  const asked = useStore((s) => {
    const lead = leadOf(s, chatId)?.id
    return lead ? requestStart(s.items[agentKey(chatId, lead)]) : undefined
  })
  const byLead = useStore((s) => !!first && leadOf(s, chatId)?.id === first.accountId)
  const since = (byLead && asked) || first?.turnStartedAt
  const handed = useStore((s) => activityFor(s.tasks[chatId] ?? [], since).count > 0)
  const asks = !!useAsk(chatId)
  const joined = useJoined((s) => s[chatId] !== undefined && s[chatId] === (asked || 0))
  const several = running.length > 1
  const over = !running.length && !resting && !handed
  useEffect(() => {
    if (several) useJoined.setState({ [chatId]: asked || 0 })
    // A moment later: one that hands over to the next leaves a gap that is not the end.
    if (!over) return
    const t = setTimeout(() => useJoined.setState(({ [chatId]: _, ...rest }) => rest, true), 1500)
    return () => clearTimeout(t)
  }, [several, over, chatId, asked])
  return { who: alone({ running: running.map((r) => r.accountId), focus, handed, resting, asks, joined }), since }
}
