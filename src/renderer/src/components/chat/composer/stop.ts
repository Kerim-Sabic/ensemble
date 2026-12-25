import { agentKey, focusOf, isBusy, useStore, workingIn } from '@/store'
import { useSide } from '../../side/thread'

/**
 * One Stop on the screen. The message box has it while only the one it writes to is at work and nothing is handed
 * out; as soon as a team is out, or the box is not there (a side question is open), it is the title bar's.
 */
export function useBoxStops(): boolean {
  const alone = useStore((s) => {
    const who = focusOf(s)
    return !!s.chatId && !!who && isBusy(s.agents[agentKey(s.chatId, who)]) && workingIn(s, s.chatId) === 1
      && !s.tasks[s.chatId]?.some((t) => t.status === 'running' || t.status === 'queued')
  })
  const chatId = useStore((s) => s.chatId)
  const aside = useSide((s) => !!chatId && s.open === chatId)
  return alone && !aside
}
