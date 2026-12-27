// Everything that lies over the window only once it is asked for: dialogs, sheets, the command palette, toasts. None of
// it is part of the first picture, and together it is a third of a megabyte of code and some thirty parts to set up, so
// it comes when the window can already be used (App.tsx), or at once when one of them is opened before that.
import type { ReactElement } from 'react'
import { useStore } from '@/store'
import { AccountSheet, AddAccountDialog } from './Accounts'
import { BrowserSetupDialog } from './BrowserSetup'
import { ButtonWindow } from './buttons/ButtonWindow'
import { MoveDialog } from './chat/MoveMessage'
import { HistoryDialog } from './chat/HistoryDialog'
import { BringKnowledge } from './cortex/BringKnowledge'
import { useCortex } from './cortex/cortexStore'
import { CortexSearch } from './cortex/Search'
import { DeliverablesDialog } from './DeliverablesDialog'
import { ConfirmDialog, SettingsDialog, ShortcutsDialog, Toasts } from './Dialogs'
import { Palette } from './find/Palette'
import { FolderDialog } from './FolderDialog'
import { GrokBotDialog } from './GrokBotDialog'
import { ImportDialog } from './ImportDialog'
import { DiffDialog, TaskDialog } from './Inspector'
import { JoinedDialog } from './job/Joined'
import { ReviewDialog } from './ReviewDialog'
import { OutTray } from './safe/OutTray'
import { WishList } from './wishes/WishList'
import { FilmPlanner } from './studio/FilmPlanner'
import { StudioDialog } from './studio/StudioDialog'
import { WatchEditor } from './watches/WatchEditor'
import { WhatsNewDialog } from './WhatsNew'

export default function Later(): ReactElement | null {
  return (
    <>
      <AddAccountDialog />
      <AccountSheet />
      <GrokBotDialog />
      <SettingsDialog />
      <ShortcutsDialog />
      <WhatsNewDialog />
      <ImportDialog />
      <OutTray />
      <WishList />
      <CortexSearch />
      <CortexImportPage />
      <WatchEditor />
      <ButtonWindow />
      <FolderDialog />
      <BrowserSetupDialog />
      <TaskDialog />
      <DiffDialog />
      <JoinedDialog />
      <ReviewDialog />
      <ConfirmDialog />
      <MoveDialog />
      <HistoryDialog />
      <DeliverablesDialog />
      <StudioDialog director={(chatId, path) => useStore.getState().setModal({ kind: 'director', chatId, path })} />
      <FilmPlanner />
      <Palette />
      <Toasts />
    </>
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
