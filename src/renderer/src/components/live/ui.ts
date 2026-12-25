import { create } from 'zustand'

// What the live view is showing: which page of it, whose window is large, and which moment. Its own small store, so
// moving through time or picking a window redraws nothing else. It knows nothing of the main store: that one tells it
// when someone is sent to a screen.

/** The windows of everyone at work, what came of it and where the time went, or the screens agents use. */
export type LiveTab = 'work' | 'summary' | 'screens'
export type LiveLayout = 'focus' | 'grid'

interface LiveUi {
  /** Null: whatever suits, which is the windows while there is something to watch and the summary once it is over. */
  tab: LiveTab | null
  /** Whose window is the large one. Null: whoever is at work. */
  who: string | null
  /** The moment being looked at. Null: now. */
  at: number | null
  playing: boolean
  /** An earlier piece of work, by its id. Null: the latest one. */
  run: string | null
  /** The piece of work that was on show when it ended: its last window stays until the person moves on. */
  watched: string | null
  layout: LiveLayout
  set(patch: Partial<Omit<LiveUi, 'set'>>): void
}

const LAYOUT = 'ensemble.live.layout'
const saved = (): LiveLayout => {
  try {
    return localStorage.getItem(LAYOUT) === 'grid' ? 'grid' : 'focus'
  } catch {
    return 'focus'
  }
}

export const useLiveUi = create<LiveUi>((set) => ({
  tab: null,
  who: null,
  at: null,
  playing: false,
  run: null,
  watched: null,
  layout: typeof localStorage === 'undefined' ? 'focus' : saved(),
  set: (patch) => {
    if (patch.layout) {
      try {
        localStorage.setItem(LAYOUT, patch.layout)
      } catch {
        /* forgotten next time */
      }
    }
    set(patch)
  },
}))

/** Another chat, or a fresh look: now, the latest work, and whoever is at it. */
export const freshLook = { tab: null, who: null, at: null, playing: false, run: null, watched: null } as const
