// What is in the safe, by name: read when it is first shown and again whenever the app says that something changed.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeysView } from '@shared/keys'
import { useStore } from '@/store'
import { api, errorText } from '@/lib/util'

export interface Keys {
  /** null: not read yet. */
  view: KeysView | null
  /** Why it could not be read. */
  failed: string
  /** An answer that came with a view of its own. */
  take(view: KeysView): void
  /** Reads it again now, for whoever cannot wait for word of a change. */
  again(): Promise<void>
}

export function useKeys(): Keys {
  const tick = useStore((s) => s.keysTick)
  const [view, setView] = useState<KeysView | null>(null)
  const [failed, setFailed] = useState('')
  const turn = useRef(0)
  // The last one asked for counts, whichever comes back last.
  const again = useCallback(async (): Promise<void> => {
    const mine = ++turn.current
    try {
      const v = await api.keysView()
      if (mine !== turn.current) return
      setView(v)
      setFailed('')
    } catch (e) {
      if (mine === turn.current) setFailed(errorText(e))
    }
  }, [])
  const take = useCallback((v: KeysView): void => {
    turn.current++
    setView(v)
    setFailed('')
  }, [])
  useEffect(() => {
    void again()
    return () => void turn.current++
  }, [tick, again])
  return { view, failed, take, again }
}

/** What locks the safe, as people call it. */
export const lockedBy = (platform: string): string => (platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'your Mac' : 'your keyring')
