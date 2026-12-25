import { useEffect, useMemo, useState } from 'react'
import { isBusy, leadOf, agentKey, useChatAgents, useStore } from '@/store'
import { nextStage, ROOM_FOR_BOTH, worthShowing } from '@/lib/stage'
import { requestStart } from '../ultra/activity'
import { citesOf, webCount } from '../sources/cites'
import { freshLook, useLiveUi } from '../live/ui'
import { useStage } from './state'

/** Steps after which work is worth watching even when nothing was written or handed out. */
const MANY = 5
/** What came out before this window was there is not news. */
const START = Date.now()

/** Whether the lead's present request has grown into work that is worth watching: something written, run on a screen, planned or handed out. */
function useWorthWatching(chatId: string | null): boolean {
  return useStore((s) => {
    if (!chatId) return false
    if (s.tasks[chatId]?.some((t) => t.status === 'running' || t.status === 'queued')) return true
    if (Object.values(s.screens).some((x) => x.chatId === chatId && x.active)) return true
    const lead = leadOf(s, chatId)
    const rows = lead && s.items[agentKey(chatId, lead.id)]
    if (!rows) return false
    let steps = 0
    for (let i = rows.length - 1; i >= 0 && i > rows.length - 60; i--) {
      const it = rows[i]
      if (it.kind === 'user' && !it.steered && !it.queued) break
      if (it.kind !== 'tool') continue
      if (/^(?:Write|Edit|MultiEdit|NotebookEdit|FileChange|apply_patch|TodoWrite|update_plan|Plan)$/i.test(it.name)) return true
      if (++steps >= MANY) return true
    }
    return false
  })
}

/** Whether the answer the lead has just finished cites at least two pages that somebody opened. Asked only once the work is over. */
function useSourced(chatId: string | null, over: boolean): boolean {
  const version = useStore((s) => (over && chatId ? webCount(s, chatId) : 0))
  return useMemo(() => {
    if (!over || !chatId) return false
    const s = useStore.getState()
    const lead = leadOf(s, chatId)
    const rows = (lead && s.items[agentKey(chatId, lead.id)]) || []
    for (let i = rows.length - 1; i >= 0; i--) {
      const it = rows[i]
      if (it.kind === 'user' && !it.steered && !it.queued) return false
      if (it.kind !== 'assistant' || !it.text) continue
      if (it.ts < START || !it.text.includes('http')) return false
      return (citesOf(chatId, it.id, it.text)?.list || []).filter((c) => c.source?.visits.length).length >= 2
    }
    return false
  }, [over, chatId, version])
}

/** Opens the stage when there is work to watch, and turns it to the result when there is one. Never over what the person is doing. */
export function useOpensItself(chatId: string | null, area: number): void {
  const on = useStore((s) => s.settings.autoStage !== false)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const states = useChatAgents(chatId)
  const busy = useMemo(() => Object.values(states).some(isBusy), [states])
  const worth = useWorthWatching(chatId)
  const result = useStore((s) => (chatId ? s.results[chatId] : undefined))
  const since = useStore((s) => {
    const lead = chatId ? leadOf(s, chatId) : undefined
    return lead && chatId ? requestStart(s.items[agentKey(chatId, lead.id)]) || 0 : 0
  })
  const held = useStage((s) => (chatId ? s.held[chatId] : undefined))
  const seen = useStage((s) => (chatId ? s.seen[chatId] || 0 : 0))
  const full = useStage((s) => s.full)
  const set = useStage((s) => s.set)
  const shown = worthShowing(result, since)
  const sourced = useSourced(chatId, on && !busy && !shown && view === 'live')

  // Looking at the result is seeing it.
  useEffect(() => {
    if (view === 'result' && chatId && shown && shown.at > seen) set({ seen: { ...useStage.getState().seen, [chatId]: shown.at } })
  }, [view, chatId, shown, seen, set])

  // Someone with the mouse or the caret on the stage is not moved away from what they are looking at.
  const [free, setFree] = useState(0)
  useEffect(() => {
    if (!on || !chatId) return
    const touching = (): boolean => !!document.querySelector('.ws-stage:hover, .ws-stage:focus-within')
    const next = nextStage({
      view,
      both: area >= ROOM_FOR_BOTH && !full,
      held: held ?? null,
      working: busy && worth,
      result: shown && shown.at > START ? shown : undefined,
      seen,
      sourced,
      touching: touching(),
    })
    // It opens on what is being done now, not on the page someone last read there.
    if (next === 'live') useLiveUi.getState().set(freshLook)
    if (next) return setView(next)
    if ((!busy && !sourced) || !touching()) return
    const t = setTimeout(() => setFree((n) => n + 1), 2500)
    return () => clearTimeout(t)
  }, [on, chatId, view, area, full, held, busy, worth, since, shown, seen, sourced, setView, free])
}
