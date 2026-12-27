// The list of what can wait (src/shared/wishes.ts), as the window knows it: read once, when something on screen first asks
// for it, and kept current by the app's own word. A window that shows no part of it never asks.
import { useEffect } from 'react'
import { saysLater, type WishesView } from '@shared/wishes'
import { useStore, type State } from '@/store'
import { api } from '@/lib/util'

let asked = false
export async function loadWishes(): Promise<WishesView | null> {
  asked = true
  try {
    const wishes = await api.wishes()
    useStore.setState({ wishes })
    return wishes
  } catch {
    asked = false
    return null
  }
}

export function useWishes(): WishesView | null {
  const view = useStore((s) => s.wishes)
  useEffect(() => { if (!asked) void loadWishes() }, [])
  return view
}

/** Whether something can run out here at all: an account with a plan, or one that has not said yet how it pays. */
const hasPlan = (s: Pick<State, 'accounts' | 'statuses'>): boolean => s.accounts.some((a) => a.enabled && (a.provider === 'claude' || a.provider === 'chatgpt') && s.statuses[a.id]?.pays !== 'api')
export const useCanWait = (): boolean => useStore(hasPlan)
export const canWait = (): boolean => hasPlan(useStore.getState())

export const openWishes = (): void => useStore.getState().setModal({ kind: 'wishes' })

/** The project of what is on screen: the chat's, or the one a new chat would be in. The home folder is none. */
export function hereCwd(): string | null {
  const s = useStore.getState()
  const at = s.chats.find((c) => c.id === s.chatId)?.cwd ?? s.draftCwd
  return at && at !== s.env.home ? at : null
}

/** Puts something on the list. The first time, the list opens, with the switch and what it does: off, nothing would ever happen. */
export async function putOff(text: string, o: { cwd?: string | null; chatId?: string | null; files?: number; quiet?: boolean } = {}): Promise<boolean> {
  const { toast } = useStore.getState()
  if (o.files) { toast('Files cannot wait on the list. Name them in your words, or send this now.', 'warn'); return false }
  try {
    const r = await api.addWish({ text, cwd: o.cwd === undefined ? hereCwd() : o.cwd, ...(o.chatId ? { chatId: o.chatId } : {}) })
    if (!r.ok) { toast(r.why, 'warn'); return false }
    const view = await loadWishes()
    if (o.quiet) return true
    if (view && !view.on) openWishes()
    else toast('On your list, for when there is room.', 'info', { label: 'Show the list', run: openWishes })
    return true
  } catch {
    toast('It could not be put on the list. Try again.', 'error')
    return false
  }
}

export { saysLater }
