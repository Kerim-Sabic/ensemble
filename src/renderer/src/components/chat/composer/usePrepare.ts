import { useEffect, useRef } from 'react'
import { api } from '@/lib/util'

/**
 * While the person types, the program their message will go to is started (hub prepare), so Send
 * does not wait for it. Nothing is sent to any model, and the draft stays on this computer.
 */
export function usePrepare(chatId: string | null | undefined, to: string | undefined, text: string): void {
  const started = useRef('')
  useEffect(() => {
    const draft = text.trim()
    if (!chatId || !to || !draft || draft.startsWith('/')) {
      started.current = ''
      return
    }
    const ask = (): void => void api.prepareChat?.(chatId, to, draft)?.catch(() => {})
    // A longer draft is work: start at the first sight of it. A short one may turn out to be "hi",
    // which runs differently, so every draft is looked at again when the typing pauses.
    const key = `${chatId}:${to}`
    if (draft.length >= 16 && started.current !== key) {
      started.current = key
      ask()
    }
    const pause = setTimeout(ask, 300)
    return () => clearTimeout(pause)
  }, [chatId, to, text])
}
