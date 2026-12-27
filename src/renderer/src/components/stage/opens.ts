import { useEffect, useMemo, useState } from 'react'
import { atWork, leadOf, agentKey, useStore } from '@/store'
import { nextStage, PATIENCE, ROOM_FOR_BOTH, unnamed, worthShowing } from '@/lib/stage'
import { requestStart } from '../ultra/activity'
import { cites } from '@shared/sources'
import { citesOf, webCount } from '../sources/cites'
import { useAsk } from '../live/asks'
import { freshLook, useLiveUi } from '../live/ui'
import { useStage } from './state'
import { useWays } from '../ways/state'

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
      if (/^(?:Write|Edit|MultiEdit|NotebookEdit|FileChange|mcp__team__change_files|apply_patch|TodoWrite|update_plan|Plan)$/i.test(it.name)) return true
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
      if (it.ts < START || !cites(it.text)) return false
      return (citesOf(chatId, it.id, it.text)?.list || []).filter((c) => c.source?.visits.length).length >= 2
    }
    return false
  }, [over, chatId, version])
}

/** A moment with nobody at work between two turns is not the end. */
const SETTLE = 1200

/** Whether anything is under way in this chat, and stays so through the short gaps between one agent and the next. */
export function useWorking(chatId: string | null): boolean {
  const busy = useStore((s) => !!chatId && Object.values(s.agents).some((st) => st.chatId === chatId && atWork(st)))
  const out = useStore((s) => !!(chatId && s.tasks[chatId]?.some((t) => t.status === 'running' || t.status === 'queued')))
  const ask = useAsk(chatId)
  const now = out || !!ask || busy
  const [was, setWas] = useState<string | null>(null)
  useEffect(() => {
    if (now) return setWas(chatId)
    const t = setTimeout(() => setWas(null), SETTLE)
    return () => clearTimeout(t)
  }, [now, chatId])
  return now || (!!chatId && was === chatId)
}

/** What was just made has no name yet: for a moment the stage stays as it was. */
export function useUnnamed(chatId: string): boolean {
  const newest = useStore((s) => worthShowing(s.results[chatId])?.at || 0)
  const thing = useStore((s) => s.things[chatId])
  const [, look] = useState(0)
  const on = unnamed(newest, thing, Date.now())
  useEffect(() => {
    if (!on) return
    const t = setTimeout(() => look((n) => n + 1), Math.max(0, newest + PATIENCE - Date.now()) + 20)
    return () => clearTimeout(t)
  }, [on, newest])
  return on
}

/**
 * Opens the bench when work starts, and turns it to what came of it when the work has ended. The rules are nextStage's
 * (lib/stage.ts); this only gathers what they ask about. While the work goes on, nothing here moves the view.
 */
export function useOpensItself(chatId: string | null, area: number): void {
  const on = useStore((s) => s.settings.autoStage !== false)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const working = useWorking(chatId)
  const worth = useWorthWatching(chatId)
  const result = useStore((s) => (chatId ? s.results[chatId] : undefined))
  const since = useStore((s) => {
    const lead = chatId ? leadOf(s, chatId) : undefined
    return lead && chatId ? requestStart(s.items[agentKey(chatId, lead.id)]) || 0 : 0
  })
  const held = useStage((s) => (chatId ? s.held[chatId] : undefined))
  const seen = useStage((s) => (chatId ? s.seen[chatId] || 0 : 0))
  const opened = useStage((s) => !!chatId && s.opened[chatId] === since)
  const full = useStage((s) => s.full)
  const set = useStage((s) => s.set)
  const screen = useStore((s) => Object.values(s.screens).some((x) => x.chatId === chatId && x.active))
  const looking = useLiveUi((s) => s.at !== null || s.who !== null || s.tab !== null)
  // What the job made, as the engine says (shared/thing.ts): also a document, a table, or what changed. Of this request, and finished.
  const thing = useStore((s) => (chatId ? s.things[chatId] : undefined))
  const made = thing && thing.state !== 'growing' && thing.at >= since && since > 0 ? thing : undefined
  const found = worthShowing(result, since)
  const ways = useWays(chatId)?.item.ways?.at || 0
  const shown = useMemo(() => {
    const last = made && made.kind !== 'answer' ? { at: made.at } : found
    return ways > (last?.at || 0) ? { at: ways } : last
  }, [made, found, ways])
  const sourced = useSourced(chatId, on && !working && !shown && (view === 'live' || (view === 'result' && opened)))

  // Looking at the result is seeing it.
  useEffect(() => {
    if (view === 'result' && chatId && shown && shown.at > seen) set({ seen: { ...useStage.getState().seen, [chatId]: shown.at } })
  }, [view, chatId, shown, seen, set])

  // Someone with the mouse or the caret on the stage is not moved away from what they are looking at.
  const [free, setFree] = useState(0)
  useEffect(() => {
    if (!on || !chatId) return
    const had = (): void => set({ opened: { ...useStage.getState().opened, [chatId]: since } })
    // Live or the bench is on screen while they work, so the stage has had its turn for this request.
    if (working && (view === 'live' || view === 'result') && !opened) return had()
    const facts = {
      view,
      both: area >= ROOM_FOR_BOTH && !full,
      held: held ?? null,
      working,
      worth,
      opened,
      screen,
      result: shown && shown.at > START ? shown : undefined,
      seen,
      sourced,
      answered: made?.kind === 'answer' && !shown && made.at > START,
      looking,
    }
    const touching = !!document.querySelector('.ws-stage:hover, .ws-stage:focus-within')
    const next = nextStage({ ...facts, touching })
    if (working && next) {
      // Live opens on what is being done now, not on the page someone last read there.
      if (next === 'live') useLiveUi.getState().set(freshLook)
      had()
    }
    if (next) return setView(next)
    // Held back only by their being on the stage: looked at again in a moment.
    if (!touching || !nextStage({ ...facts, touching: false })) return
    const t = setTimeout(() => setFree((n) => n + 1), 2500)
    return () => clearTimeout(t)
  }, [on, chatId, view, area, full, held, working, worth, screen, opened, looking, since, shown, made, seen, sourced, setView, set, free])
}
