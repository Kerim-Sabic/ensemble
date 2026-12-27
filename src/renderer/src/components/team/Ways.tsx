import { create } from 'zustand'
import { Columns3, List, Map as MapIcon } from 'lucide-react'
import { useStore } from '@/store'
import { useStage } from '../stage/state'
import { Segmented } from '../ui'

// The three ways to look at the team of a chat: who talks to whom, who does what, and everyone's own conversation.

export type TeamWay = 'map' | 'list' | 'side'
const LISTED = 'ensemble.flow.list'
const was = (): boolean => {
  try {
    return localStorage.getItem(LISTED) === '1'
  } catch {
    return false
  }
}
/** Whether the team was last looked at as a list. Shared: the switch stands in Live's line, the map and the list under it. */
export const useListed = create<{ listed: boolean; setListed(on: boolean): void }>((set) => ({
  listed: was(),
  setListed: (listed) => {
    try {
      localStorage.setItem(LISTED, listed ? '1' : '0')
    } catch {
      /* this window only */
    }
    set({ listed })
  },
}))

export function TeamWays() {
  const side = useStore((s) => s.view === 'team')
  const setView = useStore((s) => s.setView)
  const { listed, setListed } = useListed()
  const way: TeamWay = side ? 'side' : listed ? 'list' : 'map'
  return (
    <span className="ml-auto flex" data-team-way={way}>
      <Segmented<TeamWay>
        value={way}
        onChange={(w) => {
          if (w !== 'side') setListed(w === 'list')
          // Everyone's own conversation, the lead's among them, needs the whole window.
          if (side !== (w === 'side')) useStage.getState().set({ full: w === 'side' })
          setView(w === 'side' ? 'team' : 'flow')
        }}
        options={[
          { value: 'map', label: <><MapIcon className="size-3.5" /> Map</>, tip: { label: 'Who is talking to whom' } },
          { value: 'list', label: <><List className="size-3.5" /> List</>, tip: { label: 'Who does what' } },
          { value: 'side', label: <><Columns3 className="size-3.5" /> Side by side</>, tip: { label: 'Everyone’s own conversation' } },
        ]}
      />
    </span>
  )
}
