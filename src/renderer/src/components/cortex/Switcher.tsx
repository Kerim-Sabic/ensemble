import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import { ArrowLeft, ArrowLeftRight, CalendarDays, ChevronRight, Columns2, CornerDownLeft, ExternalLink, FilePlus2, FileText, FolderInput, GitFork, House, LayoutTemplate, Lightbulb, Link2, ListChecks, Network, PenLine, Pin, Replace, ScanSearch, SquarePlus, TextSearch, X } from 'lucide-react'
import type { CortexHit, CortexNoteRow } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { useKeysBack } from '@/lib/keys-back'
import { useStore } from '@/store'
import { Kbd } from '../ui'
import { folderOf, openIn, useCortex, type SwitcherMode } from './cortexStore'
import { fuzzy, rankByName } from './notesKit'
import { cleanName, createNote, listTemplates, openToday } from './noteActions'
import { niceTitle } from './plain'

// Ctrl+O and Ctrl+P inside Cortex, one box, the way Obsidian people already work:
//  - Open a note: names first (letters in order, "nwp" finds "Northwind pricing relaunch"), recent notes when empty,
//    then what is written inside other notes (Obsidian's switcher only knows names), then "Make a note called …".
//  - ">" or Ctrl+P: every Cortex command, each with its key.
//  - New note from a template: pick the template, name the note.

interface Command {
  id: string
  label: string
  hint?: string
  kbd?: string
  icon?: ReactNode
  when?: boolean
  run(): void | Promise<unknown>
}

type Row =
  | { kind: 'note'; key: string; path: string; title: string; folder: string; hits: number[]; recent?: boolean }
  | { kind: 'inside'; key: string; path: string; title: string; folder: string; snippet: string }
  | { kind: 'make'; key: string; name: string }
  | { kind: 'command'; key: string; cmd: Command; hits: number[] }
  | { kind: 'template'; key: string; path: string; title: string; hits: number[] }

function Marked({ text, hits }: { text: string; hits: number[] }) {
  if (!hits.length) return <>{text}</>
  const set = new Set(hits)
  return (
    <>
      {[...text].map((ch, i) => (set.has(i) ? <b key={i} className="font-semibold text-ink">{ch}</b> : <span key={i}>{ch}</span>))}
    </>
  )
}

export function Switcher() {
  const state = useCortex((s) => s.switcher)
  const setSwitcher = useCortex((s) => s.setSwitcher)
  const notePath = useCortex((s) => s.note)
  const edit = useCortex((s) => s.edit)
  const pinned = useCortex((s) => (s.note ? s.pins.includes(s.note) : false))
  const rev = useCortex((s) => s.rev)
  const toast = useStore((s) => s.toast)
  const [mode, setMode] = useState<SwitcherMode>('notes')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [all, setAll] = useState<CortexNoteRow[] | null>(null)
  const [recent, setRecent] = useState<string[]>([])
  const [inside, setInside] = useState<CortexHit[]>([])
  const [templates, setTemplates] = useState<{ folder: string | null; rows: CortexNoteRow[] } | null>(null)
  /** Second step of "new note": the name, with the template chosen in the first step (if any). */
  const [naming, setNaming] = useState<{ template: string | null; label: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  const open = !!state

  useEffect(() => {
    if (!state) return
    setMode(state.mode)
    setQ(state.query ?? '')
    setSel(0)
    setNaming(null)
    setInside([])
    setTimeout(() => input.current?.focus(), 0)
  }, [state])

  // Every note's name, once per opening (a 10k-note library is a few hundred KB of names).
  useEffect(() => {
    if (!open) return
    let live = true
    // The graph's node list is the whole library (cortexList lists one folder only).
    void Promise.all([api.cortexGraph({ orphans: true, max: 200000 }), api.cortexRecent()]).then(([g, rec]) => {
      if (!live) return
      setAll(g.nodes.filter((n) => !n.ghost).map((n) => ({ path: n.id, title: n.title, folder: n.folder, mtime: 0 })))
      setRecent(rec.map((r) => r.path))
    }, () => live && setAll([]))
    return () => { live = false }
  }, [open, rev])
  useEffect(() => {
    if (!open || mode !== 'template') return
    let live = true
    void listTemplates().then((t) => live && setTemplates(t))
    return () => { live = false }
  }, [open, mode])

  // What is written inside notes: the same search Ctrl+K uses (words, and meaning once the model is ready).
  useEffect(() => {
    if (!open || mode !== 'notes' || naming || q.trim().length < 2) {
      setInside([])
      return
    }
    const n = ++seq.current
    const t = setTimeout(() => {
      void api.cortexSearch(q.trim(), { limit: 8 }).then((h) => n === seq.current && setInside(h), () => undefined)
    }, 140)
    return () => clearTimeout(t)
  }, [q, open, mode, naming])

  const close = (): void => setSwitcher(null)
  const { open: openNote, setTab, setEdit, togglePin, back, openResort, openDiagnose, showInGraph, setSearch, setImport, today } = useCortex.getState()

  const tabCount = useCortex((s) => s.layout.panes[s.layout.focus]?.tabs.length ?? 1)
  const split = useCortex((s) => s.layout.panes.length > 1)
  const commands = useMemo<Command[]>(() => {
    const here = notePath
    const name = here ? (here.replace(/\.md$/i, '').split('/').pop() || here) : ''
    const c: Command[] = [
      { id: 'open', label: 'Open a note', kbd: 'Ctrl O', icon: <FileText />, run: () => { setMode('notes'); setQ('') } },
      { id: 'today-note', label: 'Open today’s note', hint: 'Makes it from your daily template if it is not there yet', icon: <CalendarDays />, run: () => void openToday() },
      { id: 'new', label: 'New note', icon: <FilePlus2 />, run: () => { setNaming({ template: null, label: 'New note' }); setQ('') } },
      { id: 'template', label: 'New note from a template', icon: <LayoutTemplate />, run: () => { setMode('template'); setQ('') } },
      { id: 'search', label: 'Search notes and chats', kbd: 'Ctrl K', icon: <TextSearch />, run: () => { close(); setSearch(true) } },
      { id: 'edit', label: edit ? 'Back to reading' : 'Edit this note', kbd: 'Ctrl E', icon: <PenLine />, when: !!here, run: () => setEdit(!edit) },
      { id: 'pin', label: pinned ? 'Unpin this note' : 'Pin this note to the side list', icon: <Pin />, when: !!here, run: () => { if (here) togglePin(here) } },
      { id: 'copy', label: 'Copy a link to this note', hint: name ? `[[${name}]]` : undefined, icon: <Link2 />, when: !!here, run: () => void navigator.clipboard.writeText(`[[${name}]]`).then(() => toast('Link copied.', 'info')) },
      { id: 'graph-note', label: 'Show this note in the graph', icon: <Network />, when: !!here, run: () => { if (here) showInGraph(here) } },
      { id: 'back', label: 'Back to the previous note', kbd: 'Alt ←', icon: <ArrowLeft />, when: useCortex.getState().trail.length > 0, run: back },
      { id: 'obsidian', label: 'Open this note in Obsidian', icon: <ExternalLink />, when: !!here, run: () => { if (here) void api.vaultOpen(here) } },
      // Tabs, the split view, and find in a note (tabsState.ts, Tabs.tsx, FindBar.tsx).
      { id: 'tab-new', label: 'Open this note in a new tab', hint: 'Ctrl+click a link or a note does the same', kbd: 'Ctrl T', icon: <SquarePlus />, when: !!here, run: () => { if (here) openNote(here, { where: 'tab' }) } },
      { id: 'tab-right', label: 'Open this note to the right', hint: 'Two notes side by side; Alt+click a link does the same', kbd: 'Ctrl \\', icon: <Columns2 />, when: !!here, run: () => { if (here) openNote(here, { where: 'right' }) } },
      { id: 'tab-close', label: 'Close this tab', kbd: 'Ctrl W', icon: <X />, when: !!here || tabCount > 1 || split, run: () => useCortex.getState().closeTab() },
      { id: 'tab-next', label: 'Go to the next tab', kbd: 'Ctrl Tab', icon: <ArrowLeftRight />, when: tabCount > 1, run: () => useCortex.getState().cycleTab(1) },
      { id: 'tab-prev', label: 'Go to the tab before', kbd: 'Ctrl Shift Tab', icon: <ArrowLeftRight />, when: tabCount > 1, run: () => useCortex.getState().cycleTab(-1) },
      { id: 'split-close', label: 'Close the split view', icon: <X />, when: split, run: () => useCortex.getState().closePane(useCortex.getState().layout.focus) },
      { id: 'find', label: 'Find in this note', kbd: 'Ctrl F', icon: <TextSearch />, when: !!here, run: () => useCortex.getState().setFind('find') },
      { id: 'replace', label: 'Find and replace in this note', kbd: 'Ctrl H', icon: <Replace />, when: !!here, run: () => useCortex.getState().setFind('replace') },
      { id: 'go-today', label: 'Go to Today', icon: <House />, run: today },
      { id: 'go-review', label: 'Go to Review', icon: <ListChecks />, run: () => setTab('review') },
      { id: 'go-graph', label: 'Go to the graph', icon: <Network />, run: () => setTab('graph') },
      { id: 'go-studies', label: 'Open the learning map', icon: <Network />, run: () => setTab('studies') },
      { id: 'go-learned', label: 'Go to What I learned', icon: <Lightbulb />, run: () => setTab('learned') },
      { id: 'rewire', label: 'Rewire the brain', hint: 'Places every note in a lobe and finds the links it should have', icon: <GitFork />, run: openResort },
      { id: 'diagnose', label: 'Diagnose: what is going wrong?', icon: <ScanSearch />, run: () => openDiagnose() },
      { id: 'bring', label: 'Bring in notes from Obsidian', icon: <FolderInput />, run: () => setImport(true) },
    ]
    return c.filter((x) => x.when !== false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notePath, edit, pinned, tabCount, split])

  const rows = useMemo<Row[]>(() => {
    if (naming) return []
    if (mode === 'commands') {
      const out: Row[] = []
      for (const cmd of commands) {
        const f = fuzzy(q, cmd.label)
        if (f) out.push({ kind: 'command', key: cmd.id, cmd, hits: f.hits })
      }
      if (!q.trim()) return out
      // Same rule as note names: once a label contains the words as typed, scattered letters elsewhere are noise.
      const t = q.trim().toLowerCase()
      const labelOf = (r: Row): string => (r as { cmd: Command }).cmd.label
      const hitsOf = (r: Row): number[] => (r as { hits: number[] }).hits
      const kept = out.some((r) => labelOf(r).toLowerCase().includes(t)) ? out.filter((r) => labelOf(r).toLowerCase().includes(t) || hitsOf(r)[hitsOf(r).length - 1] - hitsOf(r)[0] < t.length * 2) : out
      return kept.sort((a, b) => (fuzzy(q, labelOf(b))?.score ?? 0) - (fuzzy(q, labelOf(a))?.score ?? 0))
    }
    if (mode === 'template') {
      return rankByName(templates?.rows ?? [], q, [], 40).map((t) => ({ kind: 'template', key: t.path, path: t.path, title: t.title, hits: t.hits }))
    }
    const names = rankByName(all ?? [], q, recent, q.trim() ? 12 : 10)
    const shown = new Set(names.map((n) => n.path))
    const out: Row[] = names.map((n) => ({ kind: 'note', key: 'n:' + n.path, path: n.path, title: n.title, folder: n.folder, hits: n.hits, recent: !q.trim() }))
    for (const h of inside) if (!shown.has(h.path) && out.length < 22) out.push({ kind: 'inside', key: 'i:' + h.path, path: h.path, title: h.title, folder: h.folder, snippet: h.snippet })
    const clean = cleanName(q)
    if (clean && !(all ?? []).some((n) => n.title.toLowerCase() === clean.toLowerCase())) {
      // Opened from a link to a note that does not exist yet: making it is what the person came for, so it comes first.
      const make: Row = { kind: 'make', key: 'make', name: clean }
      if (state?.make && clean.toLowerCase() === cleanName(state.query || '').toLowerCase()) out.unshift(make)
      else out.push(make)
    }
    return out
  }, [mode, q, all, recent, inside, templates, commands, naming, state])

  useEffect(() => setSel(0), [mode, q, naming])
  useEffect(() => void list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }), [sel])

  const folderHere = notePath ? folderOf(notePath) : ''
  const make = async (name: string, template: string | null): Promise<void> => {
    if (busy) return
    setBusy(true)
    const p = await createNote(name, folderHere, template)
    setBusy(false)
    if (p) close()
  }
  const run = async (r?: Row, force = false): Promise<void> => {
    if (naming) return void make(q, naming.template)
    if (force && mode === 'notes' && cleanName(q)) return void make(q, null)
    if (!r) return
    if (r.kind === 'note' || r.kind === 'inside') {
      close()
      openNote(r.path)
    } else if (r.kind === 'make') void make(r.name, null)
    else if (r.kind === 'template') {
      setNaming({ template: r.path, label: `New note from “${niceTitle(r.title)}”` })
      setQ('')
    } else {
      const keepsOpen = ['open', 'new', 'template'].includes(r.cmd.id)
      if (!keepsOpen) close()
      await r.cmd.run()
    }
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(rows.length - 1, s + 1)))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(0, s - 1)))
    else if (e.key === 'Enter') {
      e.preventDefault()
      // Ctrl+Enter opens the note in a new tab, Alt+Enter to the right.
      if (e.ctrlKey || e.metaKey) openIn('tab')
      else if (e.altKey) openIn('right')
      void run(rows[sel], e.shiftKey)
    }
    else if (e.key === 'Backspace' && !q && (mode !== 'notes' || naming)) {
      e.preventDefault()
      if (naming) setNaming(null)
      else setMode('notes')
    }
  }
  const onChange = (v: string): void => {
    // ">" first, as in Obsidian and VS Code: the commands.
    if (mode === 'notes' && !naming && v.startsWith('>')) {
      setMode('commands')
      setQ(v.slice(1).trimStart())
      return
    }
    setQ(v)
  }

  const placeholder = naming ? 'Name of the new note' : mode === 'commands' ? 'Run a command' : mode === 'template' ? 'Choose a template' : 'Open a note by name, or what it says'
  const crumb = naming ? naming.label : mode === 'commands' ? 'Commands' : mode === 'template' ? 'Templates' : null
  const groupOf = (r: Row): string | null => (r.kind === 'note' ? (r.recent ? 'Recent' : 'Notes') : r.kind === 'inside' ? 'Written inside other notes' : null)

  const keysBack = useKeysBack(open)
  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/22 backdrop-blur-[3px] dark:bg-black/50" />
        <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={keysBack} className="no-drag fixed top-[11vh] left-1/2 z-[60] w-[620px] max-w-[92vw] -translate-x-1/2 animate-pop overflow-hidden rounded-[18px] bg-raised shadow-pop outline-none">
          <Dialog.Title className="sr-only">{mode === 'commands' ? 'Commands' : 'Open a note'}</Dialog.Title>
          <div className="flex h-[52px] items-center gap-2.5 border-b border-line px-4">
            {crumb && (
              <span className="flex shrink-0 items-center gap-1 rounded-[7px] bg-surface-2 px-2 py-0.5 text-[12px] text-ink-2">
                {crumb}
                <ChevronRight className="size-3 text-ink-4" />
              </span>
            )}
            <input ref={input} value={q} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} placeholder={placeholder} aria-label={placeholder} className="selectable h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3" />
            <Kbd>Esc</Kbd>
          </div>
          {naming ? (
            <div className="px-5 py-5 text-[13px] text-ink-2">
              {q.trim() ? (
                <>Makes <b className="font-semibold text-ink">{cleanName(q) || '…'}</b>{folderHere ? <> in {folderHere.replace(/\//g, ' › ')}</> : <> in the library’s top folder</>}{naming.template ? ', filled from the template' : ''}, and opens it for writing.</>
              ) : (
                <span className="text-ink-3">Type a name. {naming.template ? 'The template’s {{title}}, {{date}} and {{time}} are filled in for you.' : ''}</span>
              )}
            </div>
          ) : (
            <div ref={list} role="listbox" aria-label="Results" className="max-h-[52vh] min-h-[96px] overflow-y-auto p-2">
              {mode === 'template' && templates && !templates.folder && (
                <div className="px-3 py-7 text-center text-[13px] leading-relaxed text-ink-3">There are no templates yet. Make a folder called <b className="text-ink-2">Templates</b> and put notes in it; <code>{'{{title}}'}</code>, <code>{'{{date}}'}</code> and <code>{'{{time}}'}</code> are filled in when a note is made from one.</div>
              )}
              {mode === 'template' && templates?.folder && rows.length === 0 && <div className="px-3 py-7 text-center text-[13px] text-ink-3">No template is called that.</div>}
              {mode !== 'template' && rows.length === 0 && all !== null && <div className="px-3 py-7 text-center text-[13px] text-ink-3">{mode === 'commands' ? 'No command is called that.' : 'This library has no notes yet.'}</div>}
              {rows.map((r, i) => {
                const g = groupOf(r)
                const head = g && (i === 0 || groupOf(rows[i - 1]) !== g)
                return (
                  <div key={r.key}>
                    {head && <div className="px-3 pt-2.5 pb-1 text-[11px] font-medium text-ink-3">{g}</div>}
                    <button role="option" aria-selected={i === sel} data-i={i} onMouseMove={() => sel !== i && setSel(i)} onClick={(e) => void run(r, e.shiftKey)} className={cn('flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left', i === sel && 'bg-hover')}>
                      {r.kind === 'command' ? (
                        <>
                          <span className="flex size-4 shrink-0 items-center justify-center text-ink-3 [&>svg]:size-4">{r.cmd.icon ?? <ChevronRight className="size-4" />}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13.5px] text-ink-2"><Marked text={r.cmd.label} hits={r.hits} /></span>
                            {r.cmd.hint && <span className="block truncate text-[11.5px] text-ink-3">{r.cmd.hint}</span>}
                          </span>
                          {r.cmd.kbd && <Kbd>{r.cmd.kbd}</Kbd>}
                        </>
                      ) : r.kind === 'make' ? (
                        <>
                          <FilePlus2 className="size-4 shrink-0 text-ink-3" />
                          <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-2">Make a note called <b className="font-semibold text-ink">{r.name}</b></span>
                          <span className="flex items-center gap-1 text-[11px] text-ink-3"><CornerDownLeft className="size-3" /></span>
                        </>
                      ) : r.kind === 'template' ? (
                        <>
                          <LayoutTemplate className="size-4 shrink-0 text-ink-3" />
                          <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-2"><Marked text={r.title} hits={r.hits} /></span>
                        </>
                      ) : (
                        <>
                          <FileText className="size-4 shrink-0 text-ink-3" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] text-ink-2">{r.kind === 'note' ? <Marked text={r.title} hits={r.hits} /> : r.title}</span>
                            {r.kind === 'inside' && r.snippet && <span className="block truncate text-[11.5px] text-ink-3">{r.snippet}</span>}
                          </span>
                          <span className="max-w-[40%] shrink-0 truncate text-[11.5px] text-ink-3">{r.folder.replace(/\//g, ' › ') || 'Library'}</span>
                        </>
                      )}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          <div className="flex h-10 items-center gap-4 border-t border-line px-4 text-[11.5px] text-ink-3">
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
            <span className="flex items-center gap-1.5"><Kbd>Enter</Kbd> {naming ? 'make it' : mode === 'commands' ? 'run' : mode === 'template' ? 'choose' : 'open'}</span>
            {mode === 'notes' && !naming && <span className="flex items-center gap-1.5"><Kbd>Ctrl Enter</Kbd> in a new tab</span>}
            {mode === 'notes' && !naming && <span className="flex items-center gap-1.5"><Kbd>Shift Enter</Kbd> new note with this name</span>}

            <span className="flex-1" />
            {mode === 'notes' && !naming ? <span><Kbd>&gt;</Kbd> commands</span> : <span><Kbd>⌫</Kbd> back</span>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
