import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { isGlobalView, useStore, type View } from '@/store'
import { chatWidth, onStage } from '@/lib/stage'
import { rendered } from '@/lib/perf'
import { useMeasured } from '../ultra/fit'
import { ChatView } from '../chat/ChatView'
import { LiveHub } from '../live/LiveHub'
import { TeamFlow } from '../TeamFlow'
import { ResultView } from '../result/ResultView'
import { SourcesView } from '../sources/SourcesView'
import { SideView } from '../side/SideView'
import { CortexView } from '../cortex/CortexView'
import { LibraryView } from '../LibraryView'
import { NowView } from '../NowView'
import { InboxView } from '../watches/InboxView'
import { AwayView } from '../away/AwayView'
import { useStage } from './state'
import { useOpensItself } from './opens'
import './stage.css'

// The room under the title bar: the chat, and beside it the stage, where the work can be watched and its result seen.
// On a window too small for both they take turns.

function StageView({ view, chatId }: { view: View; chatId: string }): ReactNode {
  switch (view) {
    case 'live':
    case 'team':
      return <LiveHub />
    case 'flow':
      return <TeamFlow />
    case 'result':
      return <ResultView chatId={chatId} />
    case 'sources':
      return <SourcesView chatId={chatId} />
    case 'side':
      return <SideView chatId={chatId} />
    default:
      return null
  }
}

/** The edge between the two: drag it, move it with the arrow keys, or double-click for the usual width. */
function Edge({ width, area }: { width: number; area: number }) {
  const set = useStage((s) => s.set)
  const from = useRef<{ x: number; w: number } | null>(null)
  const frame = useRef(0)
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    const start = from.current
    if (!start) return
    const x = e.clientX
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => set({ width: chatWidth(area, start.w + x - start.x) }))
  }
  const end = (e: PointerEvent<HTMLDivElement>): void => {
    from.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    document.documentElement.classList.remove('ws-dragging')
  }
  const onKey = (e: KeyboardEvent): void => {
    const by = e.key === 'ArrowLeft' ? -24 : e.key === 'ArrowRight' ? 24 : 0
    if (!by) return
    e.preventDefault()
    set({ width: chatWidth(area, width + by) })
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the chat"
      aria-valuenow={width}
      aria-valuemin={chatWidth(area, 0) || 0}
      aria-valuemax={chatWidth(area, area) || 0}
      tabIndex={0}
      className="ws-edge"
      onKeyDown={onKey}
      onDoubleClick={() => set({ width: null })}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        from.current = { x: e.clientX, w: width }
        e.currentTarget.setPointerCapture?.(e.pointerId)
        document.documentElement.classList.add('ws-dragging')
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}

export function Workspace() {
  rendered('Workspace')
  const view = useStore((s) => s.view)
  const chatId = useStore((s) => s.chatId)
  const [measure, area] = useMeasured<HTMLElement>()
  const picked = useStage((s) => s.width)
  const full = useStage((s) => s.full)
  const set = useStage((s) => s.set)

  const now: View = isGlobalView(view) || chatId ? view : 'chat'
  const stage = chatId && onStage(now) ? now : null
  const room = chatWidth(area, picked)
  const width = stage && !full ? room : null
  const both = width !== null
  // Known before anything asks where the chat is.
  useLayoutEffect(() => set({ both, room: room !== null }), [both, room, set])
  // The whole window is for the view it was asked for: closing it, or another chat, goes back to both.
  useEffect(() => {
    if (!stage) set({ full: false })
  }, [stage, chatId, set])

  useOpensItself(chatId, area)

  return (
    <main ref={measure} className="ws" data-both={both || undefined}>
      {(now === 'chat' || both) && (
        <section key="chat" className="ws-panel ws-chat" aria-label="Chat" style={both ? { flex: `0 0 ${width}px` } : undefined}>
          <ChatView beside={both ? stage : null} />
        </section>
      )}
      {both && <Edge key="edge" width={width} area={area} />}
      {stage && chatId && (
        <section key="stage" className="ws-panel ws-stage" aria-label="Stage" data-view={stage}>
          <div key={stage === 'team' ? 'live' : stage} className="h-full animate-fade-in">
            <StageView view={stage} chatId={chatId} />
          </div>
        </section>
      )}
      {isGlobalView(now) && (
        <section key={now} className="ws-panel animate-fade-in">
          {now === 'memory' && <CortexView />}
          {now === 'library' && <LibraryView />}
          {now === 'now' && <NowView />}
          {now === 'inbox' && <InboxView />}
          {now === 'away' && <AwayView />}
        </section>
      )}
    </main>
  )
}

/** Closes the stage, or opens it, as the person: what the app would do by itself then waits. */
export function useStagePick(): (view: View) => void {
  const chatId = useStore((s) => s.chatId)
  const setView = useStore((s) => s.setView)
  return useCallback(
    (view) => {
      const s = useStage.getState()
      if (chatId) s.set({ held: { ...s.held, [chatId]: onStage(view) ? 'picked' : 'closed' } })
      setView(view)
    },
    [chatId, setView],
  )
}
