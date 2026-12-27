// The one result that is open for a phone, in the window. The engine holds the door itself (src/main/preview/phone.ts).
import { create } from 'zustand'
import type { PhoneEnd, PhoneState } from '@shared/phone'
import { api } from '@/lib/util'

export interface Asked { chatId: string; shownId: string; title: string }

export const usePhone = create<{
  phone: PhoneState | null
  /** What the panel is open for. */
  asked: Asked | null
  /** It ended without the person stopping it: said until they have read it. */
  ended: { title: string; why: PhoneEnd } | null
}>(() => ({ phone: null, asked: null, ended: null }))

let started = false
export function startPhone(): void {
  if (started) return
  started = true
  api.onEvent((ev) => {
    if (ev.type !== 'phone') return
    const was = usePhone.getState().phone
    const told = ev.ended && !['stop', 'other', 'app'].includes(ev.ended.why) && was ? { title: was.title, why: ev.ended.why } : null
    usePhone.setState((s) => ({ phone: ev.phone, ended: ev.phone ? null : told || s.ended }))
  })
  // A window that was loaded again finds what is still on.
  void api.phoneNow().then((phone) => usePhone.setState({ phone }), () => undefined)
}

export const askPhone = (asked: Asked | null): void => usePhone.setState({ asked, ended: null })

export const WHY: Record<PhoneEnd, string> = {
  stop: 'It was stopped.',
  other: 'Another result took its place.',
  app: 'Ensemble was closed.',
  idle: 'Nobody looked at it for an hour.',
  long: 'It was open for twelve hours.',
  guessed: 'Somebody in this network tried to guess the address, so it was closed.',
  network: 'This computer left the network it was open in.',
  gone: 'It is no longer on show.',
}
