// The kept buttons in the window: their own small store, fed by the engine's 'buttons' event, so that nothing else
// draws again while one runs.
import { create } from 'zustand'
import type { ButtonCard } from '@shared/button'
import { api } from '@/lib/util'

interface ButtonsState {
  buttons: ButtonCard[]
  /** The one whose window is open. */
  open: string | null
}

export const useButtons = create<ButtonsState>(() => ({ buttons: [], open: null }))
export const openButton = (id: string | null): void => useButtons.setState({ open: id })

let started = false
export function startButtons(): void {
  if (started) return
  started = true
  api.onEvent((ev) => { if (ev.type === 'buttons') useButtons.setState({ buttons: ev.buttons }) })
  void api.buttons().then((buttons) => useButtons.setState({ buttons })).catch(() => undefined)
}

const flat = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
/** Those of a folder, the last used first. Without a folder: all of them. */
export const ofFolder = (list: ButtonCard[], cwd: string | null | undefined): ButtonCard[] => list.filter((b) => b.state === 'ready' && (!cwd || flat(b.cwd) === flat(cwd)))
