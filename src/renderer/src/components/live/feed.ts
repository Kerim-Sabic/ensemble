import { useSyncExternalStore } from 'react'
import type { StepLive } from '@shared/live'

// What running steps are writing or printing right now (src/shared/live.ts). Kept beside the store, not in it: it
// changes several times a second, and only the part of the window that shows a step should redraw for it.

const steps = new Map<string, StepLive>()
const heard = new Map<string, Set<() => void>>()

export function takeLive(id: string, live: StepLive | null): void {
  if (live) steps.set(id, live)
  else if (!steps.delete(id)) return
  for (const fn of heard.get(id) || []) fn()
}

export const liveOf = (id: string): StepLive | undefined => steps.get(id)

export function useStepLive(id: string | undefined): StepLive | undefined {
  return useSyncExternalStore(
    (fn) => {
      if (!id) return () => undefined
      const set = heard.get(id) || new Set()
      heard.set(id, set.add(fn))
      return () => {
        set.delete(fn)
        if (!set.size) heard.delete(id)
      }
    },
    () => (id ? steps.get(id) : undefined),
  )
}
