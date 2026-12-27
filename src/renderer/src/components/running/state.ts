import { useEffect, useState } from 'react'
import type { Running } from '@shared/running'
import { roughTime } from '@shared/command-times'
import { api } from '@/lib/util'
import { clockOf } from '@/lib/timescale'

const NONE: Running[] = []

/** What runs for a chat right now, kept current by the app's own news. Only while somebody looks at it. */
export function useRunning(chatId: string): Running[] {
  const [seen, setSeen] = useState<{ chatId: string; list: Running[] }>({ chatId, list: NONE })
  useEffect(() => {
    let news = false
    let on = true
    const off = api.onEvent((ev) => {
      if (ev.type !== 'running' || ev.chatId !== chatId) return
      news = true
      setSeen({ chatId, list: ev.list })
    })
    // News that came meanwhile is newer than this answer.
    void api.runningOf(chatId).then((list) => { if (on && !news) setSeen({ chatId, list }) }, () => undefined)
    return () => { on = false; off() }
  }, [chatId])
  return seen.chatId === chatId ? seen.list : NONE
}

/** "2:10 of about 5 min", "7:20, usually 5 min", or only the time. */
export function timeWords(r: Running, now: number): string {
  if (r.state === 'queued') return r.why ? `Waits: ${r.why}` : 'Waits for its turn'
  const ms = Math.max(0, now - r.since)
  if (!r.usual) return clockOf(ms)
  const about = roughTime(r.usual.mid)
  if (ms > r.usual.hi) return `${clockOf(ms)}, usually ${r.usual.atLeast ? 'over ' : ''}${about}`
  return `${clockOf(ms)} of ${r.usual.atLeast ? 'over' : 'about'} ${about}`
}
