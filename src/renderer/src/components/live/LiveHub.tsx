import { useCallback, type ReactNode } from 'react'
import { useStore } from '@/store'
import { rendered } from '@/lib/perf'
import { Segmented } from '../ui'
import { TeamView } from '../TeamView'
import { TeamFlow } from '../TeamFlow'
import { TeamWays } from '../team/Ways'
import { LiveView } from '../screen/LiveView'
import { useOperatorErrand } from '../operator/state'
import { WatchView } from './WatchView'
import { useLiveUi, type LiveTab } from './ui'
import { useStage } from '../stage/state'
import { NeedLine } from './Answer'
import { Composer } from '../chat/Composer'
import './live.css'

// "Live": the work as it happens, the team that does it (as a map, a list or side by side), the screens agents use, and
// what came of it. One place to watch. The addresses 'flow' and 'team' are its page Team.

type Tab = LiveTab | 'team'

/** `beside`: the chat stands next to it. Told, not looked up: a draw too late there would be two message boxes, and the second takes the cursor with it. */
export function LiveHub({ beside }: { beside: boolean }) {
  rendered('LiveHub')
  const chatId = useStore((s) => s.chatId)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const picked = useLiveUi((s) => s.tab)
  const set = useLiveUi((s) => s.set)
  const hands = useStore((s) => s.env.canBrowse || s.env.canControl)
  const open = useStore((s) => (s.chatId ? Object.values(s.screens).filter((x) => x.chatId === s.chatId).length : 0))
  const active = useStore((s) => Object.values(s.screens).some((x) => x.chatId === s.chatId && x.active))
  const operator = !!useOperatorErrand(chatId)
  // With no chat beside it, the message box stands under Live: there is only ever one on screen.
  const screens = hands || operator || open > 0
  const tabs = useCallback(
    (now: Tab): ReactNode => (
      <Segmented<Tab>
        value={now}
        className="shrink-0"
        onChange={(t) => {
          if (t !== 'team') set({ tab: t, ...(t === 'summary' ? { at: null, playing: false } : {}) })
          // Side by side has the whole window; the other pages stand beside the chat.
          if (useStore.getState().view === 'team') useStage.getState().set({ full: false })
          setView(t === 'team' ? 'flow' : 'live')
        }}
        options={[
          { value: 'work', label: 'Work' },
          { value: 'team', label: 'Team' },
          ...(screens ? [{ value: 'screens' as const, label: <>{active && <span className="size-1.5 rounded-full bg-link" />}Screens</>, badge: open || undefined }] : []),
          { value: 'summary', label: 'Summary' },
        ]}
      />
    ),
    [screens, active, open, set, setView],
  )
  if (!chatId) return null
  const page = view === 'team' || view === 'flow' ? 'team' : picked === 'screens' && screens ? 'screens' : null
  return (
    <div className="lv-hub">
      {page ? (
        <div className="lv">
          <div className="lv-line">{tabs(page)}{page === 'team' && <TeamWays />}</div>
          {view !== 'team' && <NeedLine chatId={chatId} />}
          <div className="min-h-0 flex-1" data-team-page={page === 'team' || undefined}>{page === 'screens' ? <LiveView /> : view === 'team' ? <TeamView /> : <TeamFlow />}</div>
        </div>
      ) : (
        <WatchView chatId={chatId} tabs={tabs} />
      )}
      {!beside && page !== 'team' && <div className="lv-box"><Composer /></div>}
    </div>
  )
}
