// What is kept up to date, in the window: a small store of its own, fed by the engine's 'stays' event.
import { create } from 'zustand'
import type { StayCard } from '@shared/stay'
import { api } from '@/lib/util'

export const useStays = create<{ stays: StayCard[] }>(() => ({ stays: [] }))

let started = false
export function startStays(): void {
  if (started) return
  started = true
  api.onEvent((ev) => { if (ev.type === 'stays') useStays.setState({ stays: ev.stays }) })
  void api.stays().then((stays) => useStays.setState({ stays })).catch(() => undefined)
}

const flat = (p: string): string => p.replace(/\\/g, '/').toLowerCase()
/** The one this file is a result of. */
export const stayOf = (list: StayCard[], full: string | undefined): StayCard | undefined =>
  full ? list.find((c) => c.state !== 'making' && c.state !== 'failed' && c.made.some((m) => flat(`${c.cwd}/${m}`) === flat(full))) : undefined
