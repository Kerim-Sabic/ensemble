import { useStore } from '@/store'
import { freshLook, useLiveUi, type LiveTab } from './ui'

/** Opens the live view: on one agent's window, at one moment, on an earlier piece of work, or on what came of it. */
export function openWork(o: { who?: string | null; at?: number | null; run?: string | null; tab?: LiveTab | null } = {}): void {
  useLiveUi.getState().set({ ...freshLook, who: o.who ?? null, at: o.at ?? null, run: o.run ?? null, tab: o.tab ?? (o.who || o.at ? 'work' : null) })
  useStore.getState().setView('live')
}
