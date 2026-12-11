import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import type { CortexNote, CortexNoteRow } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { useCortex } from './cortexStore'
import { PropertyCell, saveProperty } from './PropertiesFields'
import { readProperties, type Property, type PropertyValue } from './propertyYaml'

// A folder as a table: one row per note directly in it, one column per property the notes carry.
// Cells are edited through the same PropertyCell and saveProperty the note's own panel uses. Each save is
// checked against the hash of the note as it is on disk now (the latest snapshot, not one captured when the
// cell opened), and a conflict is settled by the cell's own choice UI. A note Cortex cannot read whole
// (truncated) is shown and never edited.

type ChooseConflict = Parameters<typeof saveProperty>[3]
interface Loaded { note: CortexNote; typed: Property[] }
interface Sort { key: 'title' | 'updated' | `prop:${string}`; dir: 'asc' | 'desc' }

const READ_AT_ONCE = 6

// The header may be malformed; a note whose properties cannot be read still shows its title and plain values.
function typedOf(note: CortexNote): Property[] {
  try { return readProperties(note.content) } catch { return [] }
}

// A value shown without a cell editor (note not read yet, or no such property): the same box, size and colour as a PropertyCell's value, so rows line up.
function PlainValue({ text }: { text: string }) {
  return (
    <div className="flex min-h-7 items-center px-1.5 text-[12.5px]">
      {text ? <span className="text-ink">{text}</span> : <span aria-label="empty" className="text-ink-3">—</span>}
    </div>
  )
}

export function TableView({ folder, onClose }: { folder: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef(onClose)
  // The latest snapshot of every loaded note. Writes go through put(), so a save always starts from what is displayed.
  const loadedRef = useRef<Map<string, Loaded>>(new Map())
  const [rows, setRows] = useState<CortexNoteRow[] | null>(null)
  const [loaded, setLoaded] = useState<Map<string, Loaded>>(() => new Map())
  const [unreadable, setUnreadable] = useState<Set<string>>(() => new Set())
  const [listError, setListError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'title', dir: 'asc' })
  const [busy, setBusy] = useState(false)

  useEffect(() => { closeRef.current = onClose }, [onClose])

  function put(path: string, entry: Loaded) {
    loadedRef.current = new Map(loadedRef.current).set(path, entry)
    setLoaded(loadedRef.current)
  }

  // Native dialog: opened on mount; Escape, the close button and a click on the backdrop all close it;
  // focus goes back to whatever opened it.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog.open) dialog.showModal()
    const handleClose = () => closeRef.current()
    dialog.addEventListener('close', handleClose)
    return () => {
      dialog.removeEventListener('close', handleClose)
      if (dialog.open) dialog.close()
      returnFocus?.focus()
    }
  }, [])

  // The notes directly in this folder (cortexList returns exactly those, the root as '').
  useEffect(() => {
    let live = true
    loadedRef.current = new Map()
    setRows(null); setLoaded(loadedRef.current); setUnreadable(new Set()); setListError(null)
    api.cortexList(folder).then(items => {
      if (live) setRows(items)
    }, () => {
      if (live) { setListError('This folder could not be listed.'); setRows([]) }
    })
    return () => { live = false }
  }, [folder])

  // Each note read whole (for its properties), a few at a time.
  useEffect(() => {
    if (!rows || rows.length === 0) return
    let live = true
    let at = 0
    const worker = async () => {
      while (live && at < rows.length) {
        const path = rows[at++].path
        const note = await api.cortexRead(path).catch(() => null)
        if (!live) return
        if (!note) { setUnreadable(s => new Set(s).add(path)); continue }
        put(path, { note, typed: typedOf(note) })
      }
    }
    void Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, rows.length) }, worker))
    return () => { live = false }
    // put only touches refs and state set in this component, so it is stable for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  const columns = useMemo(() => {
    const names: string[] = []
    const seen = new Set<string>()
    for (const r of rows ?? []) {
      for (const property of loaded.get(r.path)?.typed ?? []) {
        const k = property.name
        if (k !== 'updated' && !seen.has(k)) { seen.add(k); names.push(k) }
      }
    }
    return names
  }, [rows, loaded])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const propOf = (path: string, name: string) => {
      const value = loaded.get(path)?.typed.find(p => p.name === name)?.value
      return Array.isArray(value) ? value.join(', ') : String(value ?? '')
    }
    const updatedOf = (r: CortexNoteRow) =>
      propOf(r.path, 'updated') || r.updated || (Number.isFinite(r.mtime) ? new Date(r.mtime).toISOString().slice(0, 10) : '')
    const valueOf = (r: CortexNoteRow) =>
      sort.key === 'title' ? r.title
        : sort.key === 'updated' ? updatedOf(r)
          : propOf(r.path, sort.key.slice(5))
    const matches = (r: CortexNoteRow) =>
      !q || r.title.toLowerCase().includes(q) || (loaded.get(r.path)?.typed ?? []).some(p => propOf(r.path, p.name).toLowerCase().includes(q))
    const dir = sort.dir === 'asc' ? 1 : -1
    return (rows ?? []).filter(matches).sort((a, b) => {
      const x = valueOf(a)
      const y = valueOf(b)
      if (!x !== !y) return x ? -1 : 1 // blanks always last
      return x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) * dir
    })
  }, [rows, loaded, query, sort])

  function sortBy(key: Sort['key']) {
    setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))
  }

  function ariaSort(key: Sort['key']): 'ascending' | 'descending' | 'none' {
    if (sort.key !== key) return 'none'
    return sort.dir === 'asc' ? 'ascending' : 'descending'
  }

  // One save at a time: every cell is disabled while one is in flight. The note is taken from the latest snapshot
  // at the moment of the save, so its hash is the file's current one. On failure the row is re-read from disk and
  // the error is rethrown, so PropertyCell shows it inline.
  async function save(path: string, name: string, value: PropertyValue, choose: ChooseConflict) {
    const current = loadedRef.current.get(path)?.note
    if (!current) throw new Error('The note is not loaded yet.')
    setBusy(true)
    try {
      const updated = await saveProperty(current, name, value, choose)
      put(path, { note: updated, typed: typedOf(updated) })
    } catch (err) {
      const fresh = await api.cortexRead(path).catch(() => null)
      if (fresh) put(path, { note: fresh, typed: typedOf(fresh) })
      throw err
    } finally {
      setBusy(false)
    }
  }

  function openNote(path: string) {
    useCortex.getState().open(path)
    dialogRef.current?.close()
  }

  function onDialogClick(e: MouseEvent<HTMLDialogElement>) {
    if (e.target === e.currentTarget) e.currentTarget.close()
  }

  const heading = folder || 'Library'
  const total = rows?.length ?? 0
  const readCount = loaded.size + unreadable.size
  const sortHead = (key: Sort['key'], label: string) => (
    <th scope="col" aria-sort={ariaSort(key)} className="sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-2 text-left font-medium">
      <button type="button" onClick={() => sortBy(key)} className="flex items-center gap-1 whitespace-nowrap text-ink-2 hover:text-ink">
        {label}
        {sort.key === key && (sort.dir === 'asc' ? <ArrowUp aria-hidden className="size-3" /> : <ArrowDown aria-hidden className="size-3" />)}
      </button>
    </th>
  )

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="table-view-title"
      aria-describedby="table-view-count"
      onClick={onDialogClick}
      className="m-auto h-[min(86vh,900px)] max-h-[86vh] w-[min(96vw,1240px)] max-w-none overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink shadow-card backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="table-view-title" className="truncate text-[15px] font-semibold">Table: {heading}</h2>
            <p id="table-view-count" aria-live="polite" className="text-[12px] text-ink-3">
              {rows === null
                ? 'Loading notes…'
                : `${shown.length} of ${total} ${total === 1 ? 'note' : 'notes'}${readCount < total ? ` · reading ${readCount} of ${total}` : ''}`}
            </p>
          </div>
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="Filter notes"
            placeholder="Filter by title or property"
            className="h-8 w-full min-w-[12rem] max-w-xs flex-1 rounded-md border border-line bg-surface-2 px-2.5 text-[12.5px] text-ink outline-none placeholder:text-ink-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-3"
          />
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close table"
            title="Close (Esc)"
            className="grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-3"
          >
            <X aria-hidden className="size-4" />
          </button>
        </header>

        {listError && <p role="alert" className="border-b border-line bg-warn-soft px-4 py-2 text-[12.5px] text-warn">{listError}</p>}

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[12.5px]">
            <caption className="sr-only">One row per note directly in {heading}. Columns are the notes' properties; select a heading to sort.</caption>
            <thead>
              <tr>
                {sortHead('title', 'Title')}
                {sortHead('updated', 'Updated')}
                {columns.map(name => sortHead(`prop:${name}`, name))}
              </tr>
            </thead>
            <tbody>
              {rows === null && (
                <tr><td colSpan={columns.length + 2} className="px-4 py-8 text-center text-ink-3">Loading notes…</td></tr>
              )}
              {rows !== null && rows.length === 0 && (
                <tr><td colSpan={columns.length + 2} className="px-4 py-8 text-center text-ink-3">{listError ?? 'No notes are directly in this folder yet.'}</td></tr>
              )}
              {rows !== null && rows.length > 0 && shown.length === 0 && (
                <tr><td colSpan={columns.length + 2} className="px-4 py-8 text-center text-ink-3">No note matches “{query}”.</td></tr>
              )}
              {shown.map(r => {
                const l = loaded.get(r.path)
                const updated = l?.typed.find(p => p.name === 'updated')
                const updatedText = updated
                  ? (Array.isArray(updated.value) ? updated.value.join(', ') : String(updated.value ?? ''))
                  : r.updated || (Number.isFinite(r.mtime) ? new Date(r.mtime).toISOString().slice(0, 10) : '')
                return (
                  <tr key={r.path} className="align-top hover:bg-hover">
                    <td className="max-w-[32ch] border-b border-line px-3 py-2">
                      <button type="button" title={r.path} onClick={() => openNote(r.path)} className="break-words text-left font-medium text-ink hover:underline">
                        {r.title}
                      </button>
                      {l?.note.truncated && <p className="mt-0.5 text-[11.5px] text-ink-4">Too long to edit here</p>}
                      {unreadable.has(r.path) && <p className="mt-0.5 text-[11.5px] text-warn">Could not read this note</p>}
                    </td>
                    <td className="whitespace-nowrap border-b border-line px-3 py-2 font-sans tabular-nums">
                      {l && updated
                        ? <PropertyCell property={updated} label={`updated of ${r.title}`} disabled={busy || l.note.truncated === true} onSave={(value, choose) => save(r.path, 'updated', value, choose)} />
                        : <PlainValue text={updatedText} />}
                    </td>
                    {columns.map(name => {
                      const prop = l?.typed.find(p => p.name === name)
                      const text = prop ? (Array.isArray(prop.value) ? prop.value.join(', ') : String(prop.value ?? '')) : ''
                      return (
                        <td key={name} className="min-w-[10rem] border-b border-line px-3 py-2">
                          {l && prop
                            ? <PropertyCell property={prop} label={`${name} of ${r.title}`} disabled={busy || l.note.truncated === true} onSave={(value, choose) => save(r.path, name, value, choose)} />
                            : <PlainValue text={text} />}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </dialog>
  )
}
