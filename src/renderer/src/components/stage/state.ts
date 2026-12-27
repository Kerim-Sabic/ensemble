import { create } from 'zustand'
import type { View } from '@/store'

// How the window is shared between the chat and the stage beside it, and what the person did with it in each chat.

interface StageUi {
  /** Both are on screen now. */
  both: boolean
  /** There is room for both, whatever is on screen. */
  room: boolean
  /** The stage has the whole window, as the person asked. */
  full: boolean
  /** Work goes on and the bench says who does what: the rest of the window steps back until it is pointed at. */
  calm: boolean
  /** Versions stand side by side and need the room: the chat is as narrow as it goes, unless the person set its width. */
  wide: boolean
  /** The chat's width as the person dragged it. */
  width: number | null
  /** What the person did with the stage in each chat, until they send the next request there. */
  held: Record<string, 'closed' | 'picked'>
  /** The request (by its start time) for which Live has had its one turn in each chat. */
  opened: Record<string, number>
  /** Up to when the person has seen each chat's result. */
  seen: Record<string, number>
  /** What stood beside each chat when it was left, so coming back finds it as it was. */
  last: Record<string, View>
  set(patch: Partial<Omit<StageUi, 'set'>>): void
}

const WIDTH = 'ensemble.stage.chat'
const saved = (): number | null => {
  try {
    const n = Number(localStorage.getItem(WIDTH))
    return n >= 300 && n <= 2000 ? n : null
  } catch {
    return null
  }
}

export const useStage = create<StageUi>((set) => ({
  both: false,
  room: false,
  full: false,
  calm: false,
  wide: false,
  width: typeof localStorage === 'undefined' ? null : saved(),
  held: {},
  opened: {},
  seen: {},
  last: {},
  set: (patch) => {
    if ('width' in patch) {
      try {
        if (patch.width) localStorage.setItem(WIDTH, String(patch.width))
        else localStorage.removeItem(WIDTH)
      } catch {
        /* this window only */
      }
    }
    set(patch)
  },
}))
