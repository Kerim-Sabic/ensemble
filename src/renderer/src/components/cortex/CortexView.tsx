import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowUpRight, FolderInput, LibraryBig, Search, SquarePen } from 'lucide-react'
import type { CortexLibraryInfo } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Kbd, Segmented } from '../ui'
import { MemoryView } from '../MemoryView'
import { memoryPage } from '@/lib/places'
import { openSettingsAt } from '../settings/at'
import { useCortex, type CortexTab } from './cortexStore'
import { Notes } from './Notes'
import { Review } from './Review'
import { GraphTab } from './GraphTab'
import { NewNote } from './NewNote'
import { Switcher } from './Switcher'
import { LearningNow } from './LearningNow'

const Studies = lazy(() => import('./Studies'))

/**
 * Memory (10.0; Cortex before): what the team remembers of you and your work, your notes, and the map of both. Its three
 * pages stand in the title bar (lib/places.ts); the tabs it had are the pages' own parts, under the same names.
 */
export function CortexView() {
  const vault = useStore((s) => s.vault)
  const tab = useCortex((s) => s.tab)
  const setTab = useCortex((s) => s.setTab)
  const rev = useCortex((s) => s.rev)
  const setSearch = useCortex((s) => s.setSearch)
  const setImport = useCortex((s) => s.setImport)
  const [info, setInfo] = useState<CortexLibraryInfo | null | undefined>(undefined)
  const [open, setOpen] = useState(0)
  const [naming, setNaming] = useState(false)
  const [obsidian, setObsidian] = useState(false)
  const [hidden, setHidden] = useState(() => localStorage.getItem('cortex.bringDismissed') === '1')

  useEffect(() => {
    let live = true
    void api.cortexLibrary().then((i) => live && setInfo(i), () => live && setInfo(null))
    return () => {
      live = false
    }
  }, [vault?.path, rev])

  // The library is still an Obsidian vault itself: offer to bring it into Cortex, once, quietly.
  useEffect(() => {
    if (!info || hidden) return
    let live = true
    void api.cortexImportDetect().then((v) => live && setObsidian(v.some((x) => x.path.toLowerCase() === info.path.toLowerCase())), () => undefined)
    return () => {
      live = false
    }
  }, [info?.path, hidden])

  // How many findings are waiting, for the tab's badge.
  useEffect(() => {
    if (!info) return
    let live = true
    const t = setTimeout(() => {
      void Promise.all([api.cortexReview(), api.cortexTumors()]).then(([review, tumors]) => {
        if (live) setOpen(review.filter(r => r.state === 'open').length + tumors.filter(t => t.state === 'open').length)
      }, () => undefined)
    }, 400)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [info?.path, info?.indexedAt, rev])

  // Ctrl+K inside Cortex searches Cortex; pressed again it goes on to the search for everything (Search.tsx), as does Ctrl+Shift+K.
  // Ctrl+O opens a note by name (Obsidian's quick switcher), Ctrl+P runs a command (Obsidian's command palette).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || useStore.getState().view !== 'memory' || useStore.getState().modal) return
      const k = e.key.toLowerCase()
      if (k === 'k') {
        if (useCortex.getState().searchOpen) return
        e.preventDefault()
        e.stopImmediatePropagation()
        useCortex.getState().setSwitcher(null)
        setSearch(true)
      } else if (k === 'o' || k === 'p') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setSearch(false)
        const cur = useCortex.getState().switcher
        const mode = k === 'o' ? 'notes' : 'commands'
        useCortex.getState().setSwitcher(cur?.mode === mode ? null : { mode })
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [setSearch])

  if (info === undefined) return <div className="page-ground h-full bg-surface-2" />
  const page = memoryPage(tab)
  // Notes and their map need a folder of notes; what is remembered and what was studied do not.
  const none = !info && (tab === 'notes' || tab === 'review' || tab === 'graph')

  return (
    <div className="page-ground flex h-full flex-col bg-surface-2" data-memory-page={page}>
      {page !== 'remembered' && (info || page === 'map') && (
      <div className="cortex-tabs flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2 [container:cortex-tabs/inline-size]">
        {page === 'map' ? (
          <Segmented<CortexTab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'graph', label: 'Notes', tip: { label: 'How the notes hang together' } },
              { value: 'studies', label: 'Studies', tip: { label: 'What the team studied, step by step' } },
            ]}
          />
        ) : (open > 0 || tab === 'review') && (
          <Segmented<CortexTab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'notes', label: 'All notes' },
              { value: 'review', label: 'To review', badge: open || undefined, tip: { label: 'What the notes disagree on, and what is missing' } },
            ]}
          />
        )}
        {info && <>
        <span className="min-w-0 flex-1 truncate text-[12px] text-ink-3" title={info.path} data-cortex-library>
          {info.name} · {info.notes.toLocaleString()} notes · checked {ago(info.indexedAt)}
        </span>
        {/* The map has its own field to find a note on it: two on one page are one too many. Ctrl K works all the same. */}
        {!(page === 'map' && tab === 'graph') && <button data-cortex-search-button aria-label="Search the notes"
          onClick={() => setSearch(true)}
          className="no-drag flex h-8 w-[280px] max-w-[34%] items-center gap-2 rounded-[10px] bg-surface px-3 text-[13px] text-ink-3 shadow-card transition-colors hover:text-ink-2"
        >
          <Search className="size-[15px]" />
          <span className="flex-1 text-left">Search the notes</span>
          <Kbd>Ctrl K</Kbd>
        </button>}
        <IconButton label="Bring in notes from Obsidian" onClick={() => setImport(true)}>
          <FolderInput className="size-[15px]" />
        </IconButton>
        <div className="relative">
          <IconButton label="New note" kbd="Ctrl N" onClick={() => setNaming(true)}>
            <SquarePen className="size-[15px]" />
          </IconButton>
          {naming && <NewNote onClose={() => setNaming(false)} />}
        </div>
        </>}
      </div>
      )}
      <LearningNow />
      {info && obsidian && !hidden && tab === 'notes' && (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-2 text-[12.5px] text-ink-2">
          <LibraryBig className="size-4 shrink-0 text-ink-3" strokeWidth={1.7} />
          <span className="min-w-0 flex-1">These notes are read straight from your Obsidian vault. Bring them in to work on a copy of their own, checked file by file. The vault stays as it is.</span>
          <Button size="sm" variant="primary" onClick={() => setImport(true)}>Bring them in</Button>
          <Button size="sm" variant="ghost" onClick={() => { localStorage.setItem('cortex.bringDismissed', '1'); setHidden(true) }}>Not now</Button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        {none && <NoLibrary onBring={() => setImport(true)} />}
        {tab === 'notes' && info && <Notes info={info} />}
        {tab === 'review' && info && <Review />}
        {tab === 'graph' && info && <GraphTab />}
        {tab === 'learned' && <MemoryView />}
        {tab === 'studies' && <Suspense fallback={<div className="p-6 text-[13px] text-ink-2">Opening what was studied…</div>}><Studies library={info?.path} /></Suspense>}
      </div>
      <Switcher />
    </div>
  )
}

const ago = (t: number): string => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  return s < 5 ? 'just now' : s < 90 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

function NoLibrary({ onBring }: { onBring(): void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-surface-2 px-10 text-center">
      <LibraryBig className="size-7 text-ink-4" strokeWidth={1.4} />
      <div className="mt-3 text-[15px] font-semibold">No notes yet</div>
      <p className="mt-1.5 max-w-[440px] text-[13px] leading-relaxed text-ink-2">
        This is where the team looks before it researches or builds, and where it writes down what it learns. Bring your notes in from Obsidian, or point Ensemble at a folder of Markdown.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button variant="primary" onClick={onBring}>
          Bring your knowledge <ArrowUpRight className="size-3.5" />
        </Button>
        <Button onClick={() => openSettingsAt('Knowledge')}>Choose a folder</Button>
      </div>
    </div>
  )
}
