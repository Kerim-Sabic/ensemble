import { useEffect, useState } from 'react'
import { NEXT_MAX, type HomeFacts } from '@shared/next-steps'
import { api } from '@/lib/util'

// What the engine knows about the chosen folder (src/main/next-steps.ts), asked once when the page opens, when the
// folder changes and when the work in it does. The last answer for a folder is kept, so coming back to the page
// draws it at once; a new answer then takes its place.

const kept = new Map<string, HomeFacts>()

/** How long the parts under the next steps wait for them, so that nothing already drawn has to move. */
export const SETTLE_MS = 300

/**
 * `grow`: whether a later answer may add steps to the page (nothing is drawn under them). An answer that would push
 * what is already there is kept for the next visit instead.
 */
export function useHomeFacts(cwd: string | null, recent: string[], stamp: string, grow: { current: boolean }): { facts: HomeFacts | null; settled: boolean } {
  const key = cwd || ''
  const ids = recent.join('|')
  const [state, setState] = useState(() => ({ key, facts: kept.get(key) || null, settled: kept.has(key) }))
  useEffect(() => {
    let live = true
    let again: ReturnType<typeof setTimeout> | undefined
    let asked = 0
    const had = kept.get(key) || null
    setState((s) => (s.key === key && s.facts === had ? s : { key, facts: had, settled: !!had }))
    const settle = setTimeout(() => live && setState((s) => (s.key === key && !s.settled ? { ...s, settled: true } : s)), SETTLE_MS)
    const ask = (): void => {
      asked++
      const call = (api as Partial<typeof api>).homeFacts
      if (!call) return
      void call(key, ids ? ids.split('|') : []).then(
        (got) => {
          // Git had not answered in time: what it said about this folder before stands until it has.
          const before = kept.get(key)
          const f = got.late && before ? { ...got, steps: [...got.steps, ...before.steps.filter((s) => !s.chatId && !got.steps.some((x) => x.id === s.id))].sort((a, b) => b.score - a.score).slice(0, NEXT_MAX) } : got
          kept.set(key, f)
          if (!live) return
          setState((s) => (s.key === key && s.settled && s.facts && asked > 1 && f.steps.length > s.facts.steps.length && !grow.current ? s : { key, facts: f, settled: true }))
          // Git had not answered in time: one more look, once it has.
          if (f.late && asked < 3) again = setTimeout(ask, 1500)
        },
        () => live && setState((s) => ({ ...s, settled: true })),
      )
    }
    ask()
    const onFocus = (): void => {
      if (document.visibilityState === 'visible') ask()
    }
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      live = false
      clearTimeout(settle)
      if (again) clearTimeout(again)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [key, ids, stamp, grow])
  return state.key === key ? state : { facts: kept.get(key) || null, settled: kept.has(key) }
}

/** After a step was dismissed: it is gone from what is kept as well, so it does not flash back. */
export function forgetStep(cwd: string | null, id: string): void {
  const f = kept.get(cwd || '')
  if (f) kept.set(cwd || '', { ...f, steps: f.steps.filter((s) => s.id !== id) })
}
