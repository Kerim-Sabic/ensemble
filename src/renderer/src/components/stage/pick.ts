import { useCallback } from 'react'
import { useStore, type View } from '@/store'
import { onStage } from '@/lib/stage'
import { useStage } from './state'

/** Closes the stage, or opens it, as the person: what the app would do by itself then waits. */
export function useStagePick(): (view: View) => void {
  const chatId = useStore((s) => s.chatId)
  const setView = useStore((s) => s.setView)
  return useCallback(
    (view) => {
      const s = useStage.getState()
      if (chatId) s.set({ held: { ...s.held, [chatId]: onStage(view) ? 'picked' : 'closed' } })
      setView(view)
    },
    [chatId, setView],
  )
}
