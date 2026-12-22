import { useEffect, useRef } from 'react'
import { api } from '@/lib/util'

/**
 * While the person types, the program their message will go to is started (hub prepare), so Send
 * does not wait for it. Nothing is sent to any model, and the draft stays on this computer.
 */
export function usePrepare(chatId: string | null | undefined, to: string | undefined, text: string,
  /** Where the chat that does not exist yet will be, when the next Send makes one that may be started early. */
  fresh: { cwd: string | null; folderId: string | null } | null = null): void {
  const started = useRef('')
  const isFresh = !chatId && !!fresh
  const cwd = fresh?.cwd ?? null
  const folderId = fresh?.folderId ?? null
  useEffect(() => {
    const draft = text.trim()
    if ((!chatId && !isFresh) || !to || !draft || draft.startsWith('/')) {
      started.current = ''
      return
    }
    const ask = (): void => void api.prepareChat?.(chatId || '', to, draft, chatId ? undefined : { cwd, folderId })?.catch(() => {})
    // A longer draft is work: start at the first sight of it. A short one may turn out to be "hi",
    // which runs differently, so every draft is looked at again when the typing pauses.
    const key = chatId ? `${chatId}:${to}` : `new:${cwd}:${folderId}:${to}`
    if (draft.length >= 16 && started.current !== key) {
      started.current = key
      ask()
    }
    const pause = setTimeout(ask, 300)
    return () => clearTimeout(pause)
  }, [chatId, to, text, isFresh, cwd, folderId])
}
