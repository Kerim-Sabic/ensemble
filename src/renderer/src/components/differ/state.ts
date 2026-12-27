// "4 things changed": what is different in the thing on show, against the moment before or one the person chose. Found
// by the main process (src/main/differ) or, for a note, from how it is drawn here. Quiet: nothing to see, nothing said.
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import type { Shown } from '@shared/preview'
import type { Differs } from '@shared/differ/shown'
import { api } from '@/lib/util'
import { showMoment, useTimeUi } from '../time/state'

interface DifferUi { /** The marks are on the thing. */ on: boolean; /** The other moment, chosen by the person. */ against: { chatId: string; id: string } | null }
export const useDifferUi = create<DifferUi>(() => ({ on: false, against: null }))
export const useAgainst = (chatId: string): string | null => useDifferUi((s) => (s.against?.chatId === chatId ? s.against.id : null))

/** Shift and a press on another moment: the later of the two is on show, held against the earlier. */
export function holdAgainst(chatId: string, id: string): void {
  const t = useTimeUi.getState(), line = t.lines[chatId], at = (t.chatId === chatId && t.at) || line?.here
  if (!line || !at) return
  const place = (x: string): number => line.moments.findIndex((m) => m.id === x)
  if (id === at) return useDifferUi.setState({ against: null })
  if (place(id) > place(at)) showMoment(chatId, id)
  useDifferUi.setState({ against: { chatId, id: place(id) > place(at) ? at : id }, on: true })
}

/** With Shift and an arrow key: the moment one further. */
export function stepAgainst(chatId: string, by: number): void {
  const t = useTimeUi.getState(), line = t.lines[chatId], u = useDifferUi.getState().against
  if (!line) return
  const on = line.moments.findIndex((m) => m.id === ((t.chatId === chatId && t.at) || line.here)), was = u?.chatId === chatId ? line.moments.findIndex((m) => m.id === u.id) : on
  const m = line.moments[Math.max(0, Math.min(on - 1, was + by))]
  if (m) holdAgainst(chatId, m.id)
}

export interface Difference { key: string; /** Null: the two could not be held against each other. */ found: Differs | null; /** The person chose the other moment. */ chosen: boolean; title: string }

const kept = new Map<string, Differs>()
const keep = (k: string, d: Differs | null): Differs | null => { if (d) kept.set(k, d); while (kept.size > 16) kept.delete(kept.keys().next().value!); return d }
/** Moving along the line or drawing the window larger asks once, at the end. */
const CALM = 350

/** Null while there is nothing to say yet. */
export function useDifference(chatId: string, shown: Shown | null, at: string | null, size: { w: number; h: number }, quiet: boolean): Difference | null {
  const line = useTimeUi((s) => s.lines[chatId])
  const against = useAgainst(chatId)
  const [got, setGot] = useState<Difference | null>(null)
  const page = shown?.kind === 'page'
  const can = !quiet && !!shown?.full && (page || shown.kind === 'document' || shown.kind === 'table') && size.w > 0 && !!line && line.moments.length > 1
  const key = can ? [chatId, shown.id, shown.version, shown.at, at || '', against || '', line.here, line.moments.length, Math.round(size.w), page ? Math.round(size.h) : ''].join('|') : ''
  const of = useRef({ line, shown, size })
  of.current = { line, shown, size }
  useEffect(() => {
    const { line, shown, size } = of.current
    if (!key || !line || !shown) return setGot(null)
    let live = true
    const on = line.moments.findIndex((m) => m.id === (at || line.here))
    const before = against ? [against] : line.moments.slice(0, Math.max(0, on)).filter((m) => !m.aside).map((m) => m.id).reverse()
    const say = (found: Differs | null): void => { if (live) setGot({ key, found, chosen: !!against, title: line.moments.find((m) => m.id === (found?.then || against))?.title || '' }) }
    if (kept.has(key)) return say(kept.get(key)!)
    setGot(null)
    if (!before.length) return
    const t = setTimeout(() => void (async () => {
      let d = await api.timeDiffer(chatId, before, at || '', shown.id, size).catch(() => null)
      if (d?.texts && live) { const things = await (await import('./note')).compareNotes(d.texts, size.w).catch(() => []); d = { ...d, things } }
      if (live) say(keep(key, d))
    })(), CALM)
    return () => { live = false; clearTimeout(t) }
  }, [key])
  // Another thing starts without marks, and another moment is held against the one before it again.
  const was = useRef({ id: shown?.id, at })
  useEffect(() => {
    const w = was.current, u = useDifferUi.getState()
    was.current = { id: shown?.id, at }
    if (w.id !== shown?.id) useDifferUi.setState({ on: false, against: null })
    else if (w.at !== at && u.against && u.against.id !== w.at && u.against.id !== (w.at || line?.here)) useDifferUi.setState({ against: null })
  }, [shown?.id, at])
  return got && got.key === key ? got : null
}
