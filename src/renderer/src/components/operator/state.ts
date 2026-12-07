// What the window knows of the Operator: the view main sends (src/main/operator/service.ts) and the
// latest picture of its browser. Kept apart from the main store so the two can change separately.
import { useEffect } from 'react'
import { create } from 'zustand'
import type { OperatorView } from '@shared/operator-ui'
import { api } from '@/lib/util'

interface OperatorState {
  view: OperatorView | null
  frame: { image: string; at: number } | null
}

export const useOperator = create<OperatorState>(() => ({ view: null, frame: null }))

let started = false

/** Listens for the Operator's events once, and asks for its view. Safe to call from any component. */
export function startOperator(): void {
  if (started || !api?.onEvent) return
  started = true
  api.onEvent((ev) => {
    if (ev.type === 'operator') useOperator.setState((s) => ({ view: ev.view, frame: ev.view.errand ? s.frame : null }))
    else if (ev.type === 'operator-frame') useOperator.setState({ frame: { image: ev.image, at: ev.at } })
  })
  void api
    .operatorView()
    .then((view) => useOperator.setState({ view }))
    .catch(() => {})
}

export function useOperatorView(): OperatorView | null {
  useEffect(startOperator, [])
  return useOperator((s) => s.view)
}

/** The errand under way in one chat, or null. */
export function useOperatorErrand(chatId: string | null | undefined) {
  useEffect(startOperator, [])
  return useOperator((s) => (chatId && s.view?.errand?.chatId === chatId ? s.view.errand : null))
}

/** Seconds as "1:42". */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
