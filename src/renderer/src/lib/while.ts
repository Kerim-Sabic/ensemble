import { useRef } from 'react'
import { useStore } from '@/store'

type State = ReturnType<typeof useStore.getState>

/**
 * Like `useStore(select)`, for a window that is always there but mostly closed: while `on` is false it keeps what it
 * last had and does not redraw. With a full team at work the chats and the statuses change many times a second.
 */
export function useWhile<T>(on: boolean, select: (s: State) => T): T {
  const held = useRef<{ v: T } | null>(null)
  return useStore((s) => {
    if (on || !held.current) held.current = { v: select(s) }
    return held.current.v
  })
}
