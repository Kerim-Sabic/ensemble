import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ArrowLeft, ExternalLink, FileText, Images, Pin, PinOff } from 'lucide-react'
import type { CortexLibraryInfo, CortexNote, CortexNoteRow, CortexSaveResult, CortexGraphNode, ReviewItem } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Kbd, Segmented, Spinner } from '../ui'
import { useCortex } from './cortexStore'
import { Rendered, assetUrl, slug } from './Reader'
import { splitTarget } from './readerText'
import { niceTitle } from './plain'
import { PeekCard } from './Peek'
import { EditorSlot } from './EditorSlot'

import { LibraryList } from './LibraryList'
import { Today } from './Today'
import { NoteRail } from './NoteRail'
import { TumorBanner, useOpenTumors } from './Tumors'

const PROP_LABEL: Record<string, string> = { type: 'Type', status: 'Status', updated: 'Updated', created: 'Created', area: 'Area', author: 'Author', tags: 'Tags', source: 'Source', valid_until: 'Valid until', superseded_by: 'Superseded by', brain_region: 'Region' }

type Save = { state: 'saved' | 'saving' | 'dirty' | 'error' | 'conflict'; message?: string; theirs?: { hash: string; text: string } }

export function Notes({ info }: { info: CortexLibraryInfo }) {
  const notePath = useCortex((s) => s.note)
  const edit = useCortex((s) => s.edit)
  const line = useCortex((s) => s.line)
  const rev = useCortex((s) => s.rev)
  const { open, setEdit, back, togglePin, bump, setSearch } = useCortex.getState()
  const trailLen = useCortex((s) => s.trail.length)
  const pinned = useCortex((s) => (notePath ? s.pins.includes(notePath) : false))
  const toast = useStore((s) => s.toast)
  const [note, setNote] = useState<CortexNote | null | undefined>(undefined)
  const [review, setReview] = useState<ReviewItem[]>([])
  const [draft, setDraft] = useState<string>('')
  const [save, setSave] = useState<Save>({ state: 'saved' })
  const [recent, setRecent] = useState<CortexNoteRow[]>([])
  const [nodes, setNodes] = useState<CortexGraphNode[]>([])
  const tumors = useOpenTumors()
  const marked = useMemo(() => new Set(tumors.map(t => t.path)), [tumors])
  const [properties, setProperties] = useState(() => localStorage.getItem('cortex.properties') === 'open')
  const hash = useRef<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async (p: string, keepDraft = false): Promise<void> => {
    const n = await api.cortexRead(p).catch(() => null)
    if (useCortex.getState().note !== p) return
    setNote(n)
    if (n) {
      hash.current = n.hash
      if (!keepDraft) setDraft(n.content)
    }
  }, [])

  useEffect(() => {
    if (!notePath) {
      setNote(undefined)
      return
    }
    setNote(undefined)
    setSave({ state: 'saved' })
    void load(notePath).then(() => scroller.current?.scrollTo({ top: 0 }))
  }, [notePath, load])
  useEffect(() => {
    let live = true
    void api.cortexRecent().then(r => live && setRecent(r))
    void api.cortexReview().then(r => live && setReview(r))
    void api.cortexGraph({ orphans: true, max: info.notes }).then(g => live && setNodes(g.nodes))
    return () => { live = false }
  }, [info.path, info.indexedAt, info.notes, rev])

  // When something else rewrote the file (an agent, Obsidian), a read-only view follows it.
  useEffect(() => {
    if (!notePath || edit) return
    const t = setInterval(() => void api.cortexRead(notePath).then((n) => { if (useCortex.getState().note === notePath && !useCortex.getState().edit && n && hash.current && n.hash !== hash.current) { hash.current = n.hash; setNote(n); setDraft(n.content) } }), 4000)
    return () => clearInterval(t)
  }, [notePath, edit])

  const flush = useCallback(async (): Promise<boolean> => {
    if (!note || save.state === 'saved' || save.state === 'conflict') return save.state === 'saved'
    setSave({ state: 'saving' })
    const r: CortexSaveResult = await api.cortexSave(note.path, draft, hash.current).catch(() => ({ ok: false as const, error: 'The note could not be saved.' }))
    if (r.ok) {
      hash.current = r.hash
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
      if (useStore.getState().view !== 'memory' || useCortex.getState().searchOpen) return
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
      if (!name) {
        if (heading) scroller.current?.querySelector(`#${CSS.escape(slug(heading))}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
      void api.cortexRead(name).then((n) => {
        if (n) {
          useCortex.setState({ heading })
          open(n.path)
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
    if (!heading || !note || edit || note.path !== notePath) return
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

  const suggest = useCallback((q: string) => api.cortexSearch(q, { limit: 8 }).then((h) => h.map((x) => ({ title: x.title, path: x.path, folder: x.folder }))), [])
  const asset = useCallback((ref: string) => assetUrl(ref, notePath || ''), [notePath])
  const media = useMemo(() => (note?.media || []).filter((m) => m.kind === 'image' && m.path), [note])

  return (
    <div className="flex h-full min-h-0">
      <LibraryList key={info.path} info={info} nodes={nodes} recent={recent} marked={marked} />
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        {!notePath ? (
          <Today nodes={nodes} recent={recent} review={review} tumors={tumors} />
        ) : note === undefined ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Opening the note…</div>
        ) : note === null ? (
          <div className="flex h-full flex-col items-center justify-center px-10 text-center">
            <FileText className="size-7 text-ink-4" strokeWidth={1.4} />
            <div className="mt-3 text-[14px] font-medium">That note could not be opened</div>
            <p className="mt-1 max-w-[380px] text-[12.5px] leading-relaxed text-ink-3">It may have been moved or renamed. Search for it by name.</p>
            <Button className="mt-4" onClick={() => setSearch(true)}>Search Cortex</Button>
          </div>
        ) : (
          <>
            <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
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
                {!edit && note.props.length > 0 && <div className="mt-2 text-[12px] text-ink-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {note.props.some(([k]) => k === 'updated') && <span>Updated {note.props.find(([k]) => k === 'updated')?.[1]}</span>}
                    <button aria-expanded={properties} onClick={() => { localStorage.setItem('cortex.properties', properties ? 'closed' : 'open'); setProperties(!properties) }} className="inline-flex items-center gap-1 hover:text-ink">Properties <ChevronDown className={cn('size-3', properties && 'rotate-180')} /></button>
                  </div>
                  {properties && <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-l border-line pl-3">{note.props.map(([k,v]) => <div className="contents" key={k}><dt>{PROP_LABEL[k] || k}</dt><dd className="break-words text-ink-2">{v}</dd></div>)}</dl>}
                </div>}
                {!edit && tumors.filter(t => t.path === note.path).map(t => <TumorBanner key={t.id} tumor={t} />)}
                {save.state === 'conflict' && <Conflict theirs={save.theirs!} onMine={async () => { hash.current = save.theirs!.hash; setSave({ state: 'dirty' }); await flush() }} onTheirs={async () => { if (notePath) { await load(notePath); setSave({ state: 'saved' }) } }} />}
                {edit ? (
                  <div className="mt-6">
                    <EditorSlot value={draft} onChange={onChange} onSave={() => void flush()} onOpenLink={onNote} suggest={suggest} asset={asset} />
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
            {edit && <EditBar save={save} words={note.words} onDone={() => void leaveEdit()} />}
          </>
        )}
      </div>
      {note && <NoteRail key={note.path} note={note} review={review} onJump={jump} editing={edit} reload={() => void load(note.path)} />}
      <PeekCard />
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

function EditBar({ save, words, onDone }: { save: Save; words: number; onDone(): void }) {
  const label = save.state === 'saved' ? 'Saved' : save.state === 'saving' ? 'Saving…' : save.state === 'dirty' ? 'Unsaved changes' : save.state === 'conflict' ? 'Changed on disk' : save.message || 'Not saved'
  return (
    <div className="flex h-9 shrink-0 items-center gap-3 border-t border-line px-4 text-[11.5px] text-ink-3">
      <span className="flex items-center gap-1.5"><span className={cn('size-1.5 rounded-full', save.state === 'saved' ? 'bg-ok' : save.state === 'error' || save.state === 'conflict' ? 'bg-bad' : 'bg-warn')} />{label}</span>
      <span>Markdown, Obsidian-compatible</span>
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

