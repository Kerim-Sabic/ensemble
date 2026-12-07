import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ArrowLeft, ExternalLink, FileText, Flag, Folder, FolderOpen, Hourglass, Images, Pin, PinOff } from 'lucide-react'
import type { CortexLibraryInfo, CortexNote, CortexNoteRow, CortexSaveResult, CortexTreeNode, ReviewItem } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Kbd, Segmented, Spinner } from '../ui'
import { useCortex, folderOf, titleOf } from './cortexStore'
import { Rendered, assetUrl, slug } from './Reader'
import { niceTitle } from './plain'
import { PeekCard } from './Peek'
import { EditorSlot } from './EditorSlot'

const PROP_LABEL: Record<string, string> = { type: 'Type', status: 'Status', updated: 'Updated', created: 'Created', area: 'Area', author: 'Author', tags: 'Tags', source: 'Source', valid_until: 'Valid until', superseded_by: 'Superseded by', brain_region: 'Region' }

// ───────────── library sidebar ─────────────

function Tree({ info }: { info: CortexLibraryInfo }) {
  const rev = useCortex((s) => s.rev)
  const note = useCortex((s) => s.note)
  const pins = useCortex((s) => s.pins)
  const open = useCortex((s) => s.open)
  const [root, setRoot] = useState<CortexTreeNode | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [rows, setRows] = useState<Record<string, CortexNoteRow[]>>({})
  const [recent, setRecent] = useState<CortexNoteRow[]>([])

  useEffect(() => {
    let live = true
    void api.cortexTree().then((t) => live && setRoot(t))
    void api.cortexRecent().then((r) => live && setRecent(r.slice(0, 6)))
    return () => {
      live = false
    }
  }, [info.path, info.indexedAt, rev])

  // The folder the open note is in stays open.
  useEffect(() => {
    if (!note) return
    const parts = folderOf(note).split('/').filter(Boolean)
    setExpanded((e) => {
      const n = new Set(e)
      let acc = ''
      for (const p of parts) n.add((acc = acc ? `${acc}/${p}` : p))
      return n
    })
  }, [note])

  useEffect(() => {
    for (const f of expanded) if (!rows[f]) void api.cortexList(f).then((r) => setRows((x) => ({ ...x, [f]: r })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, rev])
  useEffect(() => setRows({}), [rev, info.path])

  const toggle = (p: string): void => setExpanded((e) => { const n = new Set(e); if (n.has(p)) n.delete(p); else n.add(p); return n })

  const folder = (f: CortexTreeNode, depth: number): React.JSX.Element => {
    const on = expanded.has(f.path)
    const list = rows[f.path] || []
    return (
      <div key={f.path}>
        <button onClick={() => toggle(f.path)} className="flex h-7 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-hover hover:text-ink" style={{ paddingLeft: 8 + depth * 14 }}>
          {on ? <FolderOpen className="size-[15px] shrink-0 text-ink-3" strokeWidth={1.8} /> : <Folder className="size-[15px] shrink-0 text-ink-3" strokeWidth={1.8} />}
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="tabular text-[11px] text-ink-3">{f.count.toLocaleString()}</span>
        </button>
        {on && (
          <>
            {f.children.map((c) => folder(c, depth + 1))}
            {list.slice(0, 60).map((n) => (
              <NoteRow key={n.path} n={n} depth={depth + 1} active={note === n.path} onOpen={() => open(n.path)} />
            ))}
            {list.length > 60 && <div className="px-3 py-1 text-[11.5px] text-ink-3" style={{ paddingLeft: 8 + (depth + 1) * 14 }}>and {list.length - 60} more, in search</div>}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full w-[224px] shrink-0 flex-col border-r border-line">
      <div className="flex h-10 shrink-0 items-center gap-2 px-3">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{info.name}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-2">
        {pins.length > 0 && (
          <>
            <div className="px-2 pt-1 pb-1 text-[11px] font-medium text-ink-3">Pinned</div>
            {pins.map((p) => (
              <button key={p} onClick={() => open(p)} className={cn('flex h-7 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[13px] transition-colors', note === p ? 'bg-active font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink')}>
                <Pin className="size-[14px] shrink-0 text-ink-3" strokeWidth={1.8} />
                <span className="min-w-0 flex-1 truncate">{niceTitle(titleOf(p))}</span>
              </button>
            ))}
          </>
        )}
        {!note && recent.length > 0 && !pins.length && (
          <>
            <div className="px-2 pt-1 pb-1 text-[11px] font-medium text-ink-3">Changed most recently</div>
            {recent.map((n) => <NoteRow key={n.path} n={n} depth={0} active={false} onOpen={() => open(n.path)} />)}
          </>
        )}
        <div className="px-2 pt-3 pb-1 text-[11px] font-medium text-ink-3">Folders</div>
        {root?.children.map((c) => folder(c, 0))}
        {root && root.count - root.children.reduce((a, c) => a + c.count, 0) > 0 && <RootNotes active={note} onOpen={open} rev={rev} />}
        {!root && <div className="flex items-center gap-2 px-2 py-3 text-[12px] text-ink-3"><Spinner /> Reading the library…</div>}
      </div>
      <div className="flex h-9 shrink-0 items-center gap-2 border-t border-line px-3 text-[11.5px] text-ink-3">
        <span className="size-1.5 rounded-full bg-ok" />
        {info.notes.toLocaleString()} notes
      </div>
    </div>
  )
}

function RootNotes({ active, onOpen, rev }: { active: string | null; onOpen(p: string): void; rev: number }) {
  const [rows, setRows] = useState<CortexNoteRow[]>([])
  useEffect(() => void api.cortexList('').then(setRows), [rev])
  return <>{rows.slice(0, 40).map((n) => <NoteRow key={n.path} n={n} depth={0} active={active === n.path} onOpen={() => onOpen(n.path)} />)}</>
}

function NoteRow({ n, depth, active, onOpen }: { n: CortexNoteRow; depth: number; active: boolean; onOpen(): void }) {
  return (
    <button onClick={onOpen} title={n.path} className={cn('flex h-7 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[12.5px] transition-colors', active ? 'bg-active font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink')} style={{ paddingLeft: 8 + depth * 14 + 14 }}>
      <FileText className="size-3.5 shrink-0 text-ink-4" strokeWidth={1.8} />
      <span className="min-w-0 flex-1 truncate">{n.title.replace(/^\d{4}-\d{2}-\d{2} /, '')}</span>
    </button>
  )
}

// ───────────── the right rail ─────────────

function Rail({ note, review, onJump }: { note: CortexNote; review: ReviewItem[]; onJump(id: string): void }) {
  const open = useCortex((s) => s.open)
  const setTab = useCortex((s) => s.setTab)
  const mine = review.filter((r) => r.path === note.path && r.state === 'open')
  const flags = note.flags
  return (
    <div className="flex h-full w-[248px] shrink-0 flex-col overflow-y-auto border-l border-line bg-surface">
      {note.outline.length > 0 && (
        <section>
          <Head title="On this page" count={note.outline.length} />
          <div className="space-y-px px-2 pb-2 text-[12.5px]">
            {note.outline.slice(0, 40).map((h, i) => (
              <button key={i} onClick={() => onJump(slug(h.text))} className="flex h-7 w-full items-center rounded-[8px] px-2 text-left text-ink-2 transition-colors hover:bg-hover hover:text-ink" style={{ paddingLeft: 8 + Math.max(0, h.level - 1) * 10 }}>
                <span className="truncate">{h.text}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="border-t border-line">
        <Head title="Linked from" count={note.backlinks.length} />
        {note.backlinks.length ? (
          <div className="space-y-px px-2 pb-2">
            {note.backlinks.slice(0, 12).map((b) => (
              <button key={b.path} onClick={() => open(b.path)} title={b.snippet} className="block w-full rounded-[8px] px-2 py-1 text-left transition-colors hover:bg-hover">
                <div className="truncate text-[12.5px] font-medium">{niceTitle(b.title)}</div>
                <div className="truncate text-[11px] text-ink-3">{folderOf(b.path).replace(/\//g, ' › ') || 'Library'}</div>
              </button>
            ))}
          </div>
        ) : (
          <p className="px-3 pb-3 text-[12px] leading-snug text-ink-3">Nothing links here yet. Link to this note with [[{note.title}]] from another note.</p>
        )}
      </section>
      {(mine.length > 0 || flags.length > 0 || note.missing.length > 0) && (
        <section className="border-t border-line">
          <Head title="Needs a look" count={mine.length + note.missing.length ? mine.length + (note.missing.length ? 1 : 0) : flags.length} />
          <div className="space-y-px px-2 pb-2">
            {mine.map((r) => (
              <button key={r.id} onClick={() => setTab('review')} className="flex min-h-7 w-full items-start gap-2 rounded-[8px] px-2 py-1 text-left text-[12.5px] text-ink-2 transition-colors hover:bg-hover hover:text-ink">
                {r.kind === 'expiring' ? <Hourglass className="mt-0.5 size-3.5 shrink-0 text-warn" strokeWidth={2} /> : <Flag className="mt-0.5 size-3.5 shrink-0 text-warn" strokeWidth={2} />}
                <span className="line-clamp-2">{r.title}</span>
              </button>
            ))}
            {note.missing.length > 0 && <div className="px-2 py-1 text-[12px] text-ink-3">{note.missing.length} {note.missing.length === 1 ? 'link points' : 'links point'} to notes that do not exist yet: {note.missing.slice(0, 2).join(', ')}{note.missing.length > 2 ? '…' : ''}</div>}
          </div>
        </section>
      )}
    </div>
  )
}

function Head({ title, count }: { title: string; count?: number }) {
  return (
    <div className="flex h-9 items-center gap-1.5 px-3 text-[12px] font-medium text-ink-3">
      <ChevronDown className="size-3.5" />
      <span>{title}</span>
      {count !== undefined && <span className="tabular ml-auto text-[11.5px] font-normal">{count}</span>}
    </div>
  )
}

// ───────────── the note ─────────────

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
  const hash = useRef<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async (p: string, keepDraft = false): Promise<void> => {
    const n = await api.cortexRead(p).catch(() => null)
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
  useEffect(() => void api.cortexReview().then(setReview, () => undefined), [rev, notePath])

  // When something else rewrote the file (an agent, Obsidian), a read-only view follows it.
  useEffect(() => {
    if (!notePath || edit) return
    const t = setInterval(() => void api.cortexRead(notePath).then((n) => { if (n && hash.current && n.hash !== hash.current) { hash.current = n.hash; setNote(n); setDraft(n.content) } }), 4000)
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

  const onNote = useCallback(
    (target: string): void => {
      void api.cortexSearch(target, { limit: 1 }).then((h) => (h[0] ? open(h[0].path) : toast(`There is no note called ${target} yet.`, 'info')))
    },
    [open, toast],
  )
  const jump = (id: string): void => scroller.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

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
      <Tree info={info} />
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        {!notePath ? (
          <Welcome info={info} />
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
              <div className="mx-auto max-w-[760px] px-8 pt-7 pb-14">
                <div className="flex items-start gap-3">
                  {trailLen > 0 && (
                    <IconButton label="Back" kbd="Alt ←" onClick={back} className="mt-0.5 -ml-2">
                      <ArrowLeft className="size-[15px]" />
                    </IconButton>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] text-ink-3">{note.folder ? note.folder.replace(/\//g, ' › ') : info.name}</div>
                    {!edit && <h1 className="selectable mt-0.5 text-[24px] leading-tight font-semibold tracking-[-0.022em] text-balance">{niceTitle(note.title)}</h1>}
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
                {!edit && note.props.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {note.props.map(([k, v]) => (
                      <span key={k} className="flex h-6 max-w-full items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-[11.5px] shadow-[inset_0_0_0_1px_var(--line)]">
                        <span className="text-ink-3">{PROP_LABEL[k] || k}</span>
                        <span className="truncate text-ink-2">{v}</span>
                      </span>
                    ))}
                  </div>
                )}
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
      {note && <Rail note={note} review={review} onJump={jump} />}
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

function Welcome({ info }: { info: CortexLibraryInfo }) {
  const rev = useCortex((s) => s.rev)
  const open = useCortex((s) => s.open)
  const setSearch = useCortex((s) => s.setSearch)
  const [rows, setRows] = useState<CortexNoteRow[]>([])
  useEffect(() => void api.cortexRecent().then(setRows), [rev])
  return (
    <div className="mx-auto flex h-full w-full max-w-[560px] flex-col justify-center px-8">
      <FileText className="size-7 text-ink-4" strokeWidth={1.4} />
      <div className="mt-3 text-[15px] font-semibold">{info.name}</div>
      <p className="mt-1 max-w-[440px] text-[12.5px] leading-relaxed text-ink-3">
        {info.notes.toLocaleString()} notes. The team searches here before it researches or builds, and writes what it learns back. Pick a note, or search.
      </p>
      <div className="mt-4"><Button onClick={() => setSearch(true)}>Search Cortex <Kbd className="ml-1">Ctrl K</Kbd></Button></div>
      {rows.length > 0 && (
        <div className="mt-6">
          <div className="mb-1 text-[11px] font-medium text-ink-3">Changed most recently</div>
          {rows.slice(0, 6).map((n) => (
            <button key={n.path} onClick={() => open(n.path)} className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[13px] transition-colors hover:bg-hover">
              <span className="min-w-0 flex-1 truncate font-medium">{n.title.replace(/^\d{4}-\d{2}-\d{2} /, '')}</span>
              <span className="truncate text-[11.5px] text-ink-3">{n.folder.replace(/\//g, ' › ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

