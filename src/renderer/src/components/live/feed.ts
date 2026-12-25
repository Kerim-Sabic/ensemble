import { useCallback, useSyncExternalStore } from 'react'
import type { StepLive } from '@shared/live'
import type { HubEvent } from '@shared/types'

// What running steps are writing or printing right now (src/shared/live.ts). Kept beside the store, not in it: it
// changes several times a second, and only the part of the window that shows an agent should redraw for it, at most
// once per drawn frame.

type LiveEvent = Extract<HubEvent, { type: 'step-live' }>

/** A step that has no row of its own: a brief or a question being written for a teammate. */
export interface HiddenStep {
  id: string
  name: string
}

const now = new Map<string, StepLive>()
/** What a step showed last. A long file's row holds only its start, so its window keeps what was seen being written. */
const kept = new Map<string, StepLive>()
const KEEP = 80
const hidden = new Map<string, HiddenStep>()
const version = new Map<string, number>()
const heard = new Map<string, Set<() => void>>()
const dirty = new Set<string>()
let frame = 0

function tell(): void {
  frame = 0
  const keys = [...dirty]
  dirty.clear()
  for (const k of keys) for (const fn of [...(heard.get(k) || [])]) fn()
}

export function takeLive(ev: LiveEvent): void {
  const key = `${ev.chatId}:${ev.accountId}`
  if (ev.live) {
    now.set(ev.id, ev.live)
    if (ev.name) hidden.set(key, { id: ev.id, name: ev.name })
  } else {
    const last = now.get(ev.id)
    if (!now.delete(ev.id)) return
    if (hidden.get(key)?.id === ev.id) hidden.delete(key)
    else if (last?.kind === 'file') {
      kept.set(ev.id, last)
      if (kept.size > KEEP) kept.delete(kept.keys().next().value as string)
    }
  }
  stir(key)
}

/** Something new to see in an agent's window. Its first words count too, though the words themselves go their own way. */
export function stir(key: string): void {
  version.set(key, (version.get(key) || 0) + 1)
  if (!heard.get(key)?.size) return
  dirty.add(key)
  if (!frame) frame = requestAnimationFrame(tell)
}

/** What a step shows now, or showed last. */
export const liveOf = (id: string): StepLive | undefined => now.get(id) || kept.get(id)
export const hiddenOf = (key: string): HiddenStep | undefined => hidden.get(key)

/**
 * Redraws when anything one agent is writing or printing changes. The key is agentKey(chat, agent).
 * `gap`: at most once in so many milliseconds, for a window too small to need every word.
 */
export function useLiveVersion(key: string, gap = 0): number {
  const listen = useCallback(
    (fn: () => void) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const heed = gap
        ? (): void => {
            timer ||= setTimeout(() => {
              timer = undefined
              fn()
            }, gap)
          }
        : fn
      const set = heard.get(key) || new Set()
      heard.set(key, set.add(heed))
      return () => {
        clearTimeout(timer)
        set.delete(heed)
        if (!set.size && heard.get(key) === set) heard.delete(key)
      }
    },
    [key, gap],
  )
  return useSyncExternalStore(listen, () => version.get(key) || 0)
}
