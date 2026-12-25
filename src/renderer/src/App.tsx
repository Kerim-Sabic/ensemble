import { useEffect, useLayoutEffect, useRef } from 'react'
import { Tooltip } from 'radix-ui'
import { isGlobalView, useStore } from './store'
import { api, cn } from './lib/util'
import { NowView } from './components/NowView'
import { ImportDialog } from './components/ImportDialog'
import { FolderDialog } from './components/FolderDialog'
import { BrowserSetupDialog } from './components/BrowserSetup'
import { ConnectorsDialog } from './components/ConnectorsDialog'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { ChatView } from './components/chat/ChatView'
import { TeamFlow } from './components/TeamFlow'
import { CortexView } from './components/cortex/CortexView'
import { CortexSearch } from './components/cortex/Search'
import { BringKnowledge } from './components/cortex/BringKnowledge'
import { useCortex } from './components/cortex/cortexStore'
import { LiveHub } from './components/live/LiveHub'
import { ResultView } from './components/result/ResultView'
import { SourcesView } from './components/sources/SourcesView'
import { SideView } from './components/side/SideView'
import { LibraryView } from './components/LibraryView'
import { InboxView } from './components/watches/InboxView'
import { WatchEditor } from './components/watches/WatchEditor'
import { DiffDialog, TaskDialog } from './components/Inspector'
import { ReviewDialog } from './components/ReviewDialog'
import { AccountSheet, AddAccountDialog } from './components/Accounts'
import { MoveDialog } from './components/chat/MoveMessage'
import { AwayOffer } from './components/away/AwayOffer'
import { AwayView } from './components/away/AwayView'
import { ConfirmDialog, Palette, SettingsDialog, ShortcutsDialog, Toasts } from './components/Dialogs'
import { WhatsNewDialog } from './components/WhatsNew'
import { HistoryDialog } from './components/chat/HistoryDialog'
import { DeliverablesDialog } from './components/DeliverablesDialog'
import { StudioDialog } from './components/studio/StudioDialog'
import { FilmPlanner } from './components/studio/FilmPlanner'
import { Onboarding } from './components/Onboarding'
import { Viewer } from './components/Viewer'
import { DropFiles } from './components/DropFiles'
import { rendered } from '@/lib/perf'
import { goNeedsMe, goStep } from '@/lib/goto'
import { LaunchScene } from './components/ultra/LaunchScene'

export function App() {
  rendered('App')
  const ready = useStore((s) => s.ready)
  const init = useStore((s) => s.init)
  const dark = useStore((s) => s.dark)
  const mica = useStore((s) => s.env.mica)
  const onboarded = useStore((s) => s.settings.onboarded)
  const view = useStore((s) => s.view)
  const chatId = useStore((s) => s.chatId)

  // Bootstrap installs window-lifetime subscriptions. StrictMode can re-run effects.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void init().catch(() => document.getElementById('opening')?.setAttribute('data-failed', ''))
  }, [init])

  // Never hold a ready workspace for the animation. Apply its theme before first paint.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    if (ready) document.getElementById('opening')?.remove()
  }, [dark, ready])
  useEffect(() => {
    document.documentElement.classList.toggle('mica', mica)
  }, [mica])

  // Whether this is the window in use. The few things that have to be painted again and
  // again to look alive rest while it is not, so a team at work behind a game costs little.
  useEffect(() => {
    const mark = (): void => {
      document.documentElement.dataset.away = String(document.hidden || !document.hasFocus())
    }
    mark()
    window.addEventListener('focus', mark)
    window.addEventListener('blur', mark)
    document.addEventListener('visibilitychange', mark)
    return () => {
      window.removeEventListener('focus', mark)
      window.removeEventListener('blur', mark)
      document.removeEventListener('visibilitychange', mark)
    }
  }, [])

  // Between chats: Alt+Down and Alt+Up for the next and previous one, Alt+J for whatever is waiting for you.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return
      const next = e.key === 'ArrowDown'
      const prev = e.key === 'ArrowUp'
      const needs = e.code === 'KeyJ'
      if (!next && !prev && !needs) return
      // Not under a dialog, and not while one is asking for a key of its own.
      if (useStore.getState().modal) return
      e.preventDefault()
      if (needs) goNeedsMe()
      else goStep(next ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod || e.altKey) return
      const s = useStore.getState()
      const k = e.key.toLowerCase()
      // The preview may have unsaved edits. Don't replace it via global navigation.
      if (s.modal?.kind === 'preview') return
      if (k === 'k') {
        e.preventDefault()
        s.setModal(s.modal?.kind === 'palette' ? null : { kind: 'palette' })
      } else if (k === 'n') {
        e.preventDefault()
        s.newChat()
      } else if (k === 'b') {
        e.preventDefault()
        void api.updateSettings({ sidebarCollapsed: !s.settings.sidebarCollapsed })
      } else if (k === 'i' && !e.shiftKey) {
        e.preventDefault()
        s.toggleInspector()
      } else if (k === ',') {
        e.preventDefault()
        s.setModal({ kind: 'settings' })
      } else if (k === '/') {
        e.preventDefault()
        s.setModal({ kind: 'shortcuts' })
      } else if (k === '0') {
        // Mission control: every chat that is being worked on, at once.
        e.preventDefault()
        s.setView(s.view === 'now' ? 'chat' : 'now')
      } else if (s.chatId && (k === '1' || k === '2' || k === '3' || k === '4')) {
        e.preventDefault()
        s.setView(k === '1' ? 'chat' : k === '2' ? 'live' : k === '3' ? 'flow' : 'team')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!ready) return <div className="drag h-full" />

  const effectiveView = isGlobalView(view) || chatId ? view : 'chat'

  return (
    <Tooltip.Provider delayDuration={450} skipDelayDuration={200}>
      <div className="flex h-full">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TitleBar />
          <main className={cn('relative min-h-0 flex-1 overflow-hidden bg-surface shadow-panel', 'mr-1.5 mb-1.5 rounded-[12px]')}>
            <div key={effectiveView === 'team' ? 'live' : effectiveView} className="h-full animate-fade-in">
              {effectiveView === 'chat' && <ChatView />}
              {effectiveView === 'flow' && <TeamFlow />}
              {(effectiveView === 'live' || effectiveView === 'team') && <LiveHub />}
              {effectiveView === 'result' && chatId && <ResultView chatId={chatId} />}
              {effectiveView === 'sources' && chatId && <SourcesView chatId={chatId} />}
              {effectiveView === 'side' && chatId && <SideView chatId={chatId} />}
              {effectiveView === 'memory' && <CortexView />}
              {effectiveView === 'library' && <LibraryView />}
              {effectiveView === 'now' && <NowView />}
              {effectiveView === 'inbox' && <InboxView />}
              {effectiveView === 'away' && <AwayView />}
            </div>
          </main>
        </div>
      </div>
      {!onboarded && <Onboarding />}
      <AddAccountDialog />
      <AccountSheet />
      <SettingsDialog />
      <ShortcutsDialog />
      <WhatsNewDialog />
      <ImportDialog />
      <CortexSearch />
      <CortexImportPage />
      <WatchEditor />
      <FolderDialog />
      <ConnectorsDialog />
      <BrowserSetupDialog />
      <TaskDialog />
      <DiffDialog />
      <ReviewDialog />
      <ConfirmDialog />
      <MoveDialog />
      <HistoryDialog />
      <DeliverablesDialog />
      <StudioDialog director={(chatId, path) => useStore.getState().setModal({ kind: 'director', chatId, path })} />
      <FilmPlanner />
      <Palette />
      <Viewer />
      <DropFiles />
      <AwayOffer />
      <Toasts />
      <LaunchScene />
    </Tooltip.Provider>
  )
}

/** "Bring your knowledge to Cortex": a page over the whole window, opened from Cortex or from first run. */
function CortexImportPage() {
  const on = useCortex((s) => s.importOpen)
  const setImport = useCortex((s) => s.setImport)
  const setView = useStore((s) => s.setView)
  if (!on) return null
  const toCortex = (tab: 'notes' | 'review'): void => {
    setImport(false)
    useCortex.getState().setTab(tab)
    useCortex.getState().bump()
    setView('memory')
  }
  return (
    <div className="fixed inset-0 z-[55] bg-window">
      <BringKnowledge onClose={() => setImport(false)} onOpenCortex={() => toCortex('notes')} onOpenReview={() => toCortex('review')} />
    </div>
  )
}
