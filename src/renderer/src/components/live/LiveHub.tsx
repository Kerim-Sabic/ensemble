import { useCallback, type ReactNode } from 'react'
import { useStore } from '@/store'
import { rendered } from '@/lib/perf'
import { Segmented } from '../ui'
import { TeamView } from '../TeamView'
import { LiveView } from '../screen/LiveView'
import { useOperatorErrand } from '../operator/state'
import { WatchView } from './WatchView'
import { useLiveUi, type LiveTab } from './ui'
import { useStage } from '../stage/state'
import { NeedLine } from './Answer'
import { Composer } from '../chat/Composer'
import './live.css'

// "Live": the work as it happens, what came of it, the screens agents use, and their transcripts side by side. One
// place to watch.

type Tab = LiveTab | 'transcripts'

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
          if (t !== 'transcripts') set({ tab: t, ...(t === 'summary' ? { at: null, playing: false } : {}) })
          // Everyone's transcript, the lead's among them, needs the whole window.
          if ((t === 'transcripts') !== (now === 'transcripts')) useStage.getState().set({ full: t === 'transcripts' })
          setView(t === 'transcripts' ? 'team' : 'live')
        }}
        options={[
          { value: 'work', label: 'Work' },
          { value: 'summary', label: 'Summary' },
          ...(screens ? [{ value: 'screens' as const, label: <>{active && <span className="size-1.5 rounded-full bg-link" />}Screens</>, badge: open || undefined }] : []),
          { value: 'transcripts', label: 'Side by side' },
        ]}
      />
    ),
    [screens, active, open, set, setView],
  )
  if (!chatId) return null
  const page = view === 'team' ? 'transcripts' : picked === 'screens' && screens ? 'screens' : null
  return (
    <div className="lv-hub">
      {page ? (
        <div className="lv">
          <div className="lv-line">{tabs(page)}</div>
          {page === 'screens' && <NeedLine chatId={chatId} />}
          <div className="min-h-0 flex-1">{page === 'screens' ? <LiveView /> : <TeamView />}</div>
        </div>
      ) : (
        <WatchView chatId={chatId} tabs={tabs} />
      )}
      {!beside && page !== 'transcripts' && <div className="lv-box"><Composer /></div>}
    </div>
  )
}
