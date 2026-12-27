import { useEffect, useLayoutEffect, useRef } from 'react'
import { Tooltip } from 'radix-ui'
import { useStore } from './store'
import { tabForKey } from './lib/stage'
import { api } from './lib/util'
import { OutTray } from './components/safe/OutTray'
import { ImportDialog } from './components/ImportDialog'
import { FolderDialog } from './components/FolderDialog'
import { BrowserSetupDialog } from './components/BrowserSetup'
import { ConnectorsDialog } from './components/ConnectorsDialog'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { useStagePick } from './components/stage/pick'
import { Workspace } from './components/stage/Workspace'
import { CortexSearch } from './components/cortex/Search'
import { BringKnowledge } from './components/cortex/BringKnowledge'
import { useCortex } from './components/cortex/cortexStore'
import { WatchEditor } from './components/watches/WatchEditor'
import { ButtonWindow } from './components/buttons/ButtonWindow'
import { DiffDialog, TaskDialog } from './components/Inspector'
import { ReviewDialog } from './components/ReviewDialog'
import { AccountSheet, AddAccountDialog } from './components/Accounts'
import { GrokBotDialog } from './components/GrokBotDialog'
import { MoveDialog } from './components/chat/MoveMessage'
import { AwayOffer } from './components/away/AwayOffer'
import { ConfirmDialog, Palette, SettingsDialog, ShortcutsDialog, Toasts } from './components/Dialogs'
import { WhatsNewDialog } from './components/WhatsNew'
import { HistoryDialog } from './components/chat/HistoryDialog'
import { DeliverablesDialog } from './components/DeliverablesDialog'
import { StudioDialog } from './components/studio/StudioDialog'
import { FilmPlanner } from './components/studio/FilmPlanner'
import { First } from './components/first/First'
import { Viewer } from './components/Viewer'
import { DropFiles } from './components/DropFiles'
import { rendered } from '@/lib/perf'
import { goNeedsMe, goStep } from '@/lib/goto'
import { installDragOut } from '@/lib/dragOut'
import { installChimes } from '@/lib/chime'
import { installLook } from './components/thing/look'
import { LaunchScene } from './components/ultra/LaunchScene'
import { SideSheet } from './components/side/SideSheet'

export function App() {
  rendered('App')
  const ready = useStore((s) => s.ready)
  const init = useStore((s) => s.init)
  const dark = useStore((s) => s.dark)
  const mica = useStore((s) => s.env.mica)
  const onboarded = useStore((s) => s.settings.onboarded)
  const pick = useStagePick()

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

  // Any result can be dragged out, to the desktop or into a mail.
  useEffect(() => installDragOut(), [])
  useEffect(() => installChimes(), [])
  // Space shows what one points at large, and puts it back.
  useEffect(() => installLook(), [])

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
      } else if (s.chatId && tabForKey(k)) {
        // The same key again closes what it opened.
        e.preventDefault()
        const to = tabForKey(k)!
        pick(s.view === to ? 'chat' : to)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pick])

  if (!ready) return <div className="drag h-full" />

  return (
    <Tooltip.Provider delayDuration={450} skipDelayDuration={200}>
      {/* Behind the first start nothing is there yet, for the keyboard and a screen reader too. */}
      <div className="flex h-full" inert={!onboarded}>
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TitleBar />
          <Workspace />
        </div>
      </div>
      {!onboarded && <First />}
      <AddAccountDialog />
      <AccountSheet />
      <GrokBotDialog />
      <SettingsDialog />
      <ShortcutsDialog />
      <WhatsNewDialog />
      <ImportDialog />
      <OutTray />
      <CortexSearch />
      <CortexImportPage />
      <WatchEditor />
      <ButtonWindow />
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
      <SideSheet />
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
