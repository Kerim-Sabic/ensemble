import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, FileText, Images, Pin, PinOff } from 'lucide-react'
import type { CortexLibraryInfo, CortexNote, CortexNoteRow, CortexSaveResult, CortexGraphNode, ReviewItem } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Kbd, Segmented, Spinner } from '../ui'
import { takeWhere, useCortex } from './cortexStore'
import { current } from './tabsState'
import { TabStrip } from './Tabs'
import { FindBar } from './FindBar'
import type { EditorFind } from './Editor'
import { Rendered, assetUrl, slug } from './Reader'
import { splitTarget } from './readerText'
import { niceTitle } from './plain'
import { PeekCard } from './Peek'
import { EditorSlot } from './EditorSlot'

import { LibraryList } from './LibraryList'
import { Today } from './Today'
import { NoteRail } from './NoteRail'
import { TumorBanner, useOpenTumors } from './Tumors'

import { PropertiesFields } from './PropertiesFields'

// Ctrl+W closes a tab in Cortex, so anywhere in Cortex (the graph, a dialog over the notes, the last tab) it must
// never reach the window menu's Close instead. The notes' own handler acts on it first; this only stops the rest.
// Registered once for the whole window (this file loads with the app), on the bubbling side, after the page's handlers.
const W = window as unknown as { __cortexCloseKey?: boolean }
if (typeof window !== 'undefined' && !W.__cortexCloseKey) {
  W.__cortexCloseKey = true
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'w' && useStore.getState().view === 'memory') e.preventDefault()
  })
}

type Save = { state:'saved' | 'saving' | 'dirty' | 'error' | 'conflict'; message?: string; theirs?: { hash: string; text: string } }

/** What the side rail needs from the pane in focus. */
interface RailFor {
  note: CortexNote
  editing: boolean
  jump(id: string): void
  reload(): void
}

interface PaneProps {
  info: CortexLibraryInfo
  /** Which pane this is (0, or 1 for the one on the right), whether it has the focus, and whether there are two. */
  pane: number
  focused: boolean
  split: boolean
  recent: CortexNoteRow[]
  nodes: CortexGraphNode[]
  review: ReviewItem[]
  tumors: ReturnType<typeof useOpenTumors>
  onRail(pane: number, rail: RailFor | null): void
}

/** The Notes page: the library list, one or two panes of tabs (tabsState.ts), and the side rail of the note in focus. */
export function Notes({ info }: { info: CortexLibraryInfo }) {
  const rev = useCortex((s) => s.rev)
  const panes = useCortex((s) => s.layout.panes.length)
  const focus = useCortex((s) => s.layout.focus)
  const [review, setReview] = useState<ReviewItem[]>([])
  const [recent, setRecent] = useState<CortexNoteRow[]>([])
  const [nodes, setNodes] = useState<CortexGraphNode[]>([])
  const [rails, setRails] = useState<(RailFor | null)[]>([null, null])
  const tumors = useOpenTumors()
  const marked = useMemo(() => new Set(tumors.map(t => t.path)), [tumors])
  // Tabs are kept per library.
  useEffect(() => useCortex.getState().setLibrary(info.path), [info.path])
  useEffect(() => {
    let live = true
    void api.cortexRecent().then(r => live && setRecent(r))
    void api.cortexReview().then(r => live && setReview(r))
    void api.cortexGraph({ orphans: true, max: info.notes }).then(g => live && setNodes(g.nodes))
    return () => { live = false }
  }, [info.path, info.indexedAt, info.notes, rev])
  const onRail = useCallback((pane: number, rail: RailFor | null) => setRails((r) => (r[pane] === rail ? r : r.map((x, i) => (i === pane ? rail : x)))), [])

  // Tabs from the keyboard: Ctrl+W closes the tab in front, Ctrl+Tab and Ctrl+Shift+Tab go round them, Ctrl+T opens
  // the note again in a new tab, Ctrl+\ opens it to the right.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || useStore.getState().view !== 'memory' || useStore.getState().modal) return
      const c = useCortex.getState()
      if (c.tab !== 'notes' || c.searchOpen || c.switcher) return
      const k = e.key.toLowerCase()
      if (k === 'tab') c.cycleTab(e.shiftKey ? -1 : 1)
      else if (e.shiftKey) return
      else if (k === 'w') c.closeTab()
      else if (k === 't' && c.note) c.open(c.note, { where: 'tab' })
      else if (k === '\\' && c.note) c.open(c.note, { where: 'right' })
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const rail = rails[Math.min(focus, panes - 1)]
  return (
    <div className="flex h-full min-h-0">
      <LibraryList key={info.path} info={info} nodes={nodes} recent={recent} marked={marked} />
      {Array.from({ length: panes }, (_, i) => (
        <NotePane key={i} info={info} pane={i} focused={i === focus} split={panes > 1} recent={recent} nodes={nodes} review={review} tumors={tumors} onRail={onRail} />
      ))}
      {rail && <NoteRail key={rail.note.path} note={rail.note} review={review} onJump={rail.jump} editing={rail.editing} reload={rail.reload} />}
      <PeekCard />
    </div>
  )
}

/** One pane: its tab strip, and the note of the tab in front as a full reader and editor. */
function NotePane({ info, pane, focused, split, recent, nodes, review, tumors, onRail }: PaneProps) {
  const tab = useCortex((s) => current(s.layout, pane))
  const notePath = tab.note
  const edit = tab.edit
  const line = tab.line
  const trailLen = tab.trail.length
  const store = useCortex.getState()
  const { togglePin, bump, setSearch } = store
  const open = useCallback((path: string, o?: Parameters<typeof store.open>[1]) => useCortex.getState().open(path, { ...o, pane }), [pane])
  const setEdit = useCallback((on: boolean) => useCortex.getState().setEdit(on, pane), [pane])
  const back = useCallback(() => useCortex.getState().back(pane), [pane])
  const pinned = useCortex((s) => (notePath ? s.pins.includes(notePath) : false))
  const toast = useStore((s) => s.toast)
  const [note, setNote] = useState<CortexNote | null | undefined>(undefined)
  const [draft, setDraft] = useState<string>('')
  const [save, setSave] = useState<Save>({ state: 'saved' })
  const [properties, setProperties] = useState(() => localStorage.getItem('cortex.properties') === 'open')
  const hash = useRef<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // What this pane shows now, for answers that arrive after the tab has moved on.
  const tabCount = useCortex((s) => s.layout.panes[pane]?.tabs.length ?? 1)
  const pathRef = useRef(notePath)
  pathRef.current = notePath
  const editRef = useRef(edit)
  editRef.current = edit
  // The edit that has not reached the disk yet: written out before the pane turns to another note or tab.
  const unsaved = useRef<{ path: string; text: string } | null>(null)
  // Find in this note (Ctrl+F) and find and replace (Ctrl+H): the bar belongs to the pane in focus.
  const find = useCortex((s) => (focused ? s.find : null))
  const [finder, setFinder] = useState<EditorFind | null>(null)

  const load = useCallback(async (p: string, keepDraft = false): Promise<void> => {
    const n = await api.cortexRead(p).catch(() => null)
    if (pathRef.current !== p) return
    setNote(n)
    if (n) {
      hash.current = n.hash
      if (!keepDraft) {
        // What is on disk replaces the draft, so there is no edit left waiting to be written when the pane moves on.
        unsaved.current = null
        if (timer.current) clearTimeout(timer.current)
        timer.current = null
        setDraft(n.content)
      }
    }
  }, [])

  useEffect(() => {
    if (!notePath) {
      setNote(undefined)
      return
    }
    setNote(undefined)
    setSave({ state: 'saved' })
    const top = current(useCortex.getState().layout, pane).scroll
    void load(notePath).then(() => requestAnimationFrame(() => scroller.current?.scrollTo({ top })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notePath, tab.id, load])
  // Leaving a note (another tab, another note, the pane closing) writes out an edit that was still waiting.
  useEffect(
    () => () => {
      const left = unsaved.current
      unsaved.current = null
      if (timer.current) clearTimeout(timer.current)
      if (left) void api.cortexSave(left.path, left.text, hash.current).then(() => useCortex.getState().bump(), () => undefined)
    },
    [notePath, tab.id],
  )
  // Each tab remembers how far it was scrolled.
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onScroll = (): void => {
    const id = tab.id
    if (scrollTimer.current) clearTimeout(scrollTimer.current)
    scrollTimer.current = setTimeout(() => useCortex.getState().setScroll(id, scroller.current?.scrollTop || 0), 250)
  }
  useEffect(() => () => void (scrollTimer.current && clearTimeout(scrollTimer.current)), [])

  // When something else rewrote the file (an agent, Obsidian), a read-only view follows it.
  useEffect(() => {
    if (!notePath || edit) return
    const t = setInterval(() => void api.cortexRead(notePath).then((n) => { if (pathRef.current === notePath && !editRef.current && n && hash.current && n.hash !== hash.current) { hash.current = n.hash; setNote(n); setDraft(n.content) } }), 4000)
    return () => clearInterval(t)
  }, [notePath, edit])

  // `retryHash` is the hash of the newer file: "Keep mine" after a conflict passes it, and the save goes through
  // in the same moment, when this function still sees the conflict.
  const flush = useCallback(async (retryHash?: string): Promise<boolean> => {
    if (!note || save.state === 'saved' || (save.state === 'conflict' && !retryHash)) return save.state === 'saved'
    setSave({ state: 'saving' })
    const r: CortexSaveResult = await api.cortexSave(note.path, draft, retryHash ?? hash.current).catch(() => ({ ok: false as const, error: 'The note could not be saved.' }))
    if (r.ok) {
      hash.current = r.hash
      if (unsaved.current?.path === note.path && unsaved.current.text === draft) unsaved.current = null
      setSave({ state: 'saved' })
      bump()
      return true
    }
    if (r.conflict) setSave({ state: 'conflict', theirs: { hash: r.theirsHash, text: r.theirs } })
    else setSave({ state: 'error', message: r.error })
    return false
  }, [note, draft, save.state, bump])

  const onChange = (v: string): void => {
    setDraft(v)
    if (note) unsaved.current = { path: note.path, text: v }
    setSave((s) => (s.state === 'conflict' ? s : { state: 'dirty' }))
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => saveRef.current(), 1200)
  }
  const saveRef = useRef<() => void>(() => undefined)
  saveRef.current = () => void flush()
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const leaveEdit = async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current)
    const ok = await flush()
    if (ok || save.state === 'saved') {
      setEdit(false)
      if (notePath) await load(notePath)
    }
  }

  // Esc leaves editing; Ctrl+E toggles it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!focused || useStore.getState().view !== 'memory' || useCortex.getState().searchOpen) return
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
      if (mod && notePath && !useStore.getState().modal && !useCortex.getState().switcher && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h')) {
        e.preventDefault()
        e.stopPropagation()
        // Replacing changes the note, so Ctrl+H opens it for editing first.
        if (e.key.toLowerCase() === 'h' && !edit) setEdit(true)
        useCortex.getState().setFind(e.key.toLowerCase() === 'h' ? 'replace' : 'find')
        return
      }
      // Esc closes the find bar before it does anything else.
      if (e.key === 'Escape' && useCortex.getState().find && !useStore.getState().modal) {
        e.preventDefault()
        useCortex.getState().setFind(null)
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e' && notePath) {
        e.preventDefault()
        if (edit) void leaveEdit()
        else setEdit(true)
      } else if (e.key === 'Escape' && edit && !useStore.getState().modal) void leaveEdit()
      else if (e.altKey && e.key === 'ArrowLeft') back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // A [[link]] opens exactly the note it names (the way Obsidian resolves it), and lands on its #heading. A link to a
  // note that does not exist yet opens the switcher with the name filled in, so Enter makes it.
  const onNote = useCallback(
    (target: string): void => {
      const { name, heading } = splitTarget(target)
      // Ctrl+click opens the link in a new tab, Alt+click to the right: asked now, while the click is still the last thing that happened.
      const where = takeWhere()
      if (!name) {
        if (heading) scroller.current?.querySelector(`#${CSS.escape(slug(heading))}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
      void api.cortexRead(name).then((n) => {
        if (n) {
          useCortex.setState({ heading })
          open(n.path, { where })
        } else {
          toast(`There is no note called ${name.split('/').pop()} yet. Press Enter to make it.`, 'info')
          useCortex.getState().setSwitcher({ mode: 'notes', query: name.split('/').pop(), make: true })
        }
      }, () => toast('That note could not be opened.', 'error'))
    },
    [open, toast],
  )
  const jump = (id: string): void => scroller.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  // A heading to land on, from a [[note#heading]] link.
  const heading = useCortex((s) => s.heading)
  useEffect(() => {
    if (!focused || !heading || !note || edit || note.path !== notePath) return
    const t = setTimeout(() => {
      const h = note.outline.find((o) => o.text.toLowerCase() === heading.toLowerCase()) || note.outline.find((o) => slug(o.text) === slug(heading))
      if (h) jump(slug(h.text))
      useCortex.setState({ heading: null })
    }, 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heading, note])

  // A line to land on (from review or search).
  useEffect(() => {
    if (line === null || !note || edit) return
    const t = setTimeout(() => {
      const h = [...note.outline].reverse().find((o) => o.line <= line)
      if (h) jump(slug(h.text))
    }, 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, note])

  const reload = useCallback(() => void (pathRef.current && load(pathRef.current)), [load])
  useEffect(() => {
    onRail(pane, note ? { note, editing: edit, jump, reload } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, edit, pane])
  useEffect(() => () => onRail(pane, null), [pane, onRail])

  const suggest = useCallback((q: string) => api.cortexSearch(q, { limit: 8 }).then((h) => h.map((x) => ({ title: x.title, path: x.path, folder: x.folder }))), [])
  const asset = useCallback((ref: string) => assetUrl(ref, notePath || ''), [notePath])
  const media = useMemo(() => (note?.media || []).filter((m) => m.kind === 'image' && m.path), [note])

  return (
      <div
        className={cn('relative flex min-w-0 flex-1 basis-0 flex-col bg-surface', split && pane === 1 && 'border-l border-line')}
        data-pane={pane}
        onPointerDownCapture={() => useCortex.getState().focusPane(pane)}
        onFocusCapture={() => useCortex.getState().focusPane(pane)}
      >
        {(notePath || split || tabCount > 1) && <TabStrip pane={pane} focused={focused} split={split} dirty={save.state !== 'saved'} />}
        {find && note && (
          <FindBar mode={find} editing={edit} page={scroller.current} editor={edit ? finder : null} stamp={`${note.path}\n${note.hash}\n${edit}`} onMode={(m) => useCortex.getState().setFind(m)} onClose={() => useCortex.getState().setFind(null)} />
        )}
        {!notePath ? (
          <Today nodes={nodes} recent={recent} review={review} tumors={tumors} />
        ) : note === undefined ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Opening the note…</div>
        ) : note === null ? (
          <div className="flex h-full flex-col items-center justify-center px-10 text-center">
            <FileText className="size-7 text-ink-4" strokeWidth={1.4} />
            <div className="mt-3 text-[14px] font-medium">That note could not be opened</div>
            <p className="mt-1 max-w-[380px] text-[12.5px] leading-relaxed text-ink-3">It may have been moved or renamed. Search for it by name.</p>
            <Button className="mt-4" onClick={() => setSearch(true)}>Search the notes</Button>
          </div>
        ) : (
          <>
            <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto max-w-[810px] px-[clamp(20px,2vw,44px)] pt-7 pb-14">
                <div className="flex items-center gap-2">
                  {trailLen > 0 && (
                    <IconButton label="Back" kbd="Alt ←" onClick={back} className="mt-0.5 -ml-2">
                      <ArrowLeft className="size-[15px]" />
                    </IconButton>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-[12px] text-ink-3">{note.folder ? note.folder.replace(/\//g, ' › ') : info.name}</div>
                  </div>
                  <div className="flex h-[29px] shrink-0 items-center gap-1">
                    <Segmented<'read' | 'edit'> value={edit ? 'edit' : 'read'} onChange={(v) => (v === 'edit' ? setEdit(true) : void leaveEdit())} options={[{ value: 'read', label: 'Read' }, { value: 'edit', label: 'Edit' }]} />
                    <IconButton label={pinned ? 'Unpin' : 'Pin to the sidebar'} onClick={() => togglePin(note.path)}>
                      {pinned ? <PinOff className="size-[15px]" /> : <Pin className="size-[15px]" />}
                    </IconButton>
                    <IconButton label="Open in Obsidian" onClick={() => void api.vaultOpen(note.path)}>
                      <ExternalLink className="size-[15px]" />
                    </IconButton>
                  </div>
                </div>
                {!edit && <h1 id={slug(note.title)} className="selectable mt-4 text-[clamp(22px,1.55vw,28px)] leading-tight font-semibold tracking-[-0.025em]">{niceTitle(note.title)}</h1>}
                <PropertiesFields key={note.path + (edit ? '/edit' : '/read')} note={note} draft={edit ? draft : undefined}
                  onDraft={onChange} expanded={properties}
                  onToggle={() => { localStorage.setItem('cortex.properties', properties ? 'closed' : 'open'); setProperties(!properties) }}
                  onSaved={updated => {
                    if (pathRef.current !== updated.path || editRef.current) return
                    hash.current = updated.hash
                    setNote(updated)
                    setDraft(updated.content)
                  }} />
                {!edit && tumors.filter(t => t.path === note.path).map(t => <TumorBanner key={t.id} tumor={t} />)}
                {save.state === 'conflict' && <Conflict theirs={save.theirs!} onMine={() => void flush(save.theirs!.hash)} onTheirs={async () => { if (notePath) { await load(notePath); setSave({ state: 'saved' }) } }} />}
                {edit ? (
                  <div className={cn("mt-6", properties && "[&_.cm-props]:hidden")}>
                    <EditorSlot value={draft} onChange={onChange} onSave={() => void flush()} onOpenLink={onNote} suggest={suggest} asset={asset} onFind={setFinder} />
                  </div>
                ) : (
                  <div className="mt-6">
                    <Rendered note={note} onNote={onNote} />
                    {note.truncated && <p className="mt-4 text-[12px] text-ink-3">This note is long, so only the first part is shown.</p>}
                    {media.length > 0 && (
                      <div className="mt-8 border-t border-line pt-5">
                        <div className="mb-3 flex items-center gap-1.5 text-[12px] font-medium text-ink-3"><Images className="size-3.5" /> Pictures in this note <span className="text-ink-3">{media.length}</span></div>
                        <div className="flex flex-wrap gap-4">{media.slice(0, 8).map((m) => <MediaCard key={m.ref} from={note.path} m={m} />)}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            {edit && <EditBar save={save} words={note.words} narrow={split} onDone={() => void leaveEdit()} />}
          </>
        )}
      </div>
  )
}

function MediaCard({ m, from }: { m: CortexNote['media'][number]; from: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => void assetUrl(m.ref, from).then(setUrl), [m.ref, from])
  return (
    <div className="w-[176px] shrink-0">
      <div className="h-[104px] overflow-hidden rounded-[10px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">{url ? <img src={url} alt={m.name} className="h-full w-full object-cover object-top" /> : <div className="flex h-full items-center justify-center text-ink-4"><Images className="size-5" /></div>}</div>
      <div className="mt-1.5 truncate text-[12px] font-medium">{m.name}</div>
      <div className="text-[11px] text-ink-3">{m.bytes ? `${m.bytes > 1e6 ? (m.bytes / 1e6).toFixed(1) + ' MB' : Math.round(m.bytes / 1024) + ' KB'}` : ''}</div>
    </div>
  )
}

function EditBar({ save, words, narrow, onDone }: { save: Save; words: number; narrow?: boolean; onDone(): void }) {
  const label = save.state === 'saved' ? 'Saved' : save.state === 'saving' ? 'Saving…' : save.state === 'dirty' ? 'Unsaved changes' : save.state === 'conflict' ? 'Changed on disk' : save.message || 'Not saved'
  return (
    <div className="flex h-9 shrink-0 items-center gap-3 overflow-hidden border-t border-line px-4 text-[11.5px] whitespace-nowrap text-ink-3">
      <span className="flex items-center gap-1.5"><span className={cn('size-1.5 rounded-full', save.state === 'saved' ? 'bg-ok' : save.state === 'error' || save.state === 'conflict' ? 'bg-bad' : 'bg-warn')} />{label}</span>
      {!narrow && <span>Markdown, Obsidian-compatible</span>}
      <span className="flex-1" />
      <span className="tabular">{words.toLocaleString()} words</span>
      <button onClick={onDone} className="flex items-center gap-1.5 hover:text-ink"><Kbd>Esc</Kbd> back to reading</button>
    </div>
  )
}

function Conflict({ theirs, onMine, onTheirs }: { theirs: { hash: string; text: string }; onMine(): void; onTheirs(): void }) {
  return (
    <div className="mt-4 rounded-[12px] bg-warn-soft p-3.5 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
      <div className="text-[13px] font-semibold">This note changed on disk while you were editing</div>
      <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">Someone or something else saved it ({theirs.text.length.toLocaleString()} characters now). Keep what you wrote, or take their version. Nothing is lost until you choose.</p>
      <div className="mt-2.5 flex gap-2">
        <Button size="sm" variant="primary" onClick={onMine}>Keep mine</Button>
        <Button size="sm" onClick={onTheirs}>Use theirs</Button>
      </div>
    </div>
  )
}

