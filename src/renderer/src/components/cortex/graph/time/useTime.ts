import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CortexGraphEdge } from '@shared/cortex-types'
import { dayOf, nameless, type CortexTime } from '@shared/cortex-time'
import { flushSync } from 'react-dom'
import { api } from '@/lib/util'
import { useStore } from '@/store'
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

type Chats = ReturnType<typeof useStore.getState>['chats']
const markOf = (c: Chats[number] | undefined): string => (!c ? '' : c.shared ? 's' : c.everShared === undefined ? 'u' : c.everShared ? 'e' : '')
let seenChats: Chats | null = null
let seenKey = ''
const sharingOf = (chats: Chats): string => {
  if (chats !== seenChats) {
    seenChats = chats
    seenKey = chats.map((c) => c.id + markOf(c)).join()
  }
  return seenKey
}
/** Different whenever it changed who a chat is shared with, or a chat came or went. What was read before that is not shown with its names any more. */
export function useSharing(): string {
  const known = useStore((s) => sharingOf(s.chats))
  // The store takes news in with the next frame. That a chat is shared now cannot wait for it: its name goes at once.
  const [news, setNews] = useState('')
  useEffect(() => api.onEvent((ev) => {
    if (ev.type !== 'chat') return
    const mark = markOf(ev.chat)
    if (mark && mark !== markOf(useStore.getState().chats.find((c) => c.id === ev.chat.id))) flushSync(() => setNews(`${ev.chat.id}${mark}${Date.now()}`))
  }), [])
  return news ? `${known}|${news}` : known
}

/** The library's days: at once from what the notes say, and again when the chats have been looked through. */
export function useTime(edges: CortexGraphEdge[], ready: boolean) {
  const sharing = useSharing()
  const [got, setGot] = useState<{ time: CortexTime | null; sharing: string } | undefined>(undefined)
  const time = useMemo(() => (got?.time && got.sharing !== sharing ? nameless(got.time) : got?.time), [got, sharing])
  // At midnight, or when the computer's clock was changed, today is another day.
  const [today, setToday] = useState(() => dayOf(Date.now()))
  useEffect(() => {
    const look = (): void => setToday(dayOf(Date.now()))
    const every = setInterval(look, 20_000)
    window.addEventListener('focus', look)
    return () => (clearInterval(every), window.removeEventListener('focus', look))
  }, [])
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
      setGot({ time: quick, sharing })
      if (!quick) return
      const full = await ask(true)
      // The chats seldom change a day: then the picture is left as it is.
      if (live && full) setGot((had) => ({ sharing, time: had?.time && JSON.stringify({ ...had.time, chats: '' }) === JSON.stringify({ ...full, chats: '' }) ? { ...had.time, chats: 'read' } : full }))
    })
    return () => {
      live = false
    }
  }, [ready, shown, sharing, today])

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
