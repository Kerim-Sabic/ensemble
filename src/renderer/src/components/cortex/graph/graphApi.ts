// The Graph tab's door to the app's API. Visual checks and the demo fixtures can stand in for single calls
// (window.__cortexGraphApi, like the __cortex handle the other scripted checks use); in normal use it is the real API.
import type { EnsembleApi } from '@shared/types'
import { api } from '@/lib/util'

type Over = Partial<EnsembleApi>
let over: Over = {}

/** One method of the app's API, or its stand-in. */
export function G<K extends keyof EnsembleApi>(k: K): EnsembleApi[K] {
  return ((over[k] as EnsembleApi[K] | undefined) ?? api[k]) as EnsembleApi[K]
}

export function setGraphApi(o: Over): void {
  over = o
}

if (typeof window !== 'undefined') {
  // The demo calls are loaded only when a check asks for them; real use never loads them.
  ;(window as unknown as { __cortexGraphApi?: unknown }).__cortexGraphApi = {
    set: setGraphApi,
    demo: async (opts?: Record<string, unknown>) => (await import('./demoFixtures')).installDemo(opts as never),
    clear: () => setGraphApi({}),
  }
}
