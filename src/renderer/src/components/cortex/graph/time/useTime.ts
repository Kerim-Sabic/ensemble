import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CortexGraphEdge } from '@shared/cortex-types'
import type { CortexTime } from '@shared/cortex-time'
import { G } from '../graphApi'
import { dateOf, dayIndex, timeModel, type TimeModel } from './model'

/** What the timeline tells the brain. Dragging goes through here and not through React, so it never redraws the page. */
export interface TimeHandle {
  /** The brain as it was at `at` (see BrainRenderer.travel); null: as it is now. */
  travel(at: number | null, o?: { playing?: boolean; instant?: boolean; lit?: number; litLinks?: number }): void
  /** Points at a note while the pointer is on its row. */
  point(path: string | null): void
}

const SHOWN = 'cortex.timeline'
const wasShown = (): boolean => {
  try {
    return localStorage.getItem(SHOWN) !== 'off'
  } catch {
    return true
  }
}

/** The library's days: at once from what the notes say, and again when the chats have been looked through. */
export function useTime(edges: CortexGraphEdge[], ready: boolean) {
  const [time, setTime] = useState<CortexTime | null | undefined>(undefined)
  const [day, setDay] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [shown, setShownState] = useState(wasShown)
  const handle = useRef<TimeHandle | null>(null)

  useEffect(() => {
    if (!ready || !shown) return
    let live = true
    const ask = (chats: boolean): Promise<CortexTime | null> => Promise.resolve(G('cortexTime')({ chats })).catch(() => null)
    void ask(false).then(async (quick) => {
      if (!live) return
      setTime(quick)
      if (!quick) return
      const full = await ask(true)
      // The chats seldom change a day: then the picture is left as it is.
      if (live && full) setTime((had) => (had && JSON.stringify({ ...had, chats: '' }) === JSON.stringify({ ...full, chats: '' }) ? { ...had, chats: 'read' } : full))
    })
    return () => {
      live = false
    }
  }, [ready, shown])

  const model = useMemo<TimeModel | null>(() => (time ? timeModel(time, edges) : null), [time, edges])
  const setShown = useCallback((on: boolean) => {
    try {
      localStorage.setItem(SHOWN, on ? 'on' : 'off')
    } catch {
      /* private mode */
    }
    if (!on) {
      setPlaying(false)
      setDay(null)
      handle.current?.travel(null)
    }
    setShownState(on)
  }, [])
  const index = model && day ? dayIndex(model, day) : null
  /** Goes to a day by its number; null is now. */
  const goTo = useCallback((d: number | null) => setDay(d === null || !model ? null : dateOf(model, d)), [model])
  return { time, model, day, setDay, index, goTo, playing, setPlaying, shown, setShown, handle }
}
