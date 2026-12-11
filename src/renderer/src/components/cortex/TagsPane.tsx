// The Tags pane: a left-sidebar pane that browses a library by its tags (nested a/b, each note counted once),
// searches tags and note titles, and opens notes through the Cortex store.
// Reads only api.cortexPropertyIndex(), which answers from the library's cached index in the main process.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, FileText, Hash, Search, X } from 'lucide-react'
import type { CortexPropertyIndexRow } from '@shared/cortex-types'
import { api, cn } from '../../lib/util'
import { useCortex, titleOf } from './cortexStore'

export interface TagNode {
  name: string
  full: string
  /** Distinct notes that carry this tag or any tag below it. */
  count: number
  children: TagNode[]
}

/** For each tag and each of its parents (a/b counts under a and a/b), the set of notes. A note counts once however often it repeats a tag. */
export function tagNotes(rows: CortexPropertyIndexRow[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const r of rows) {
    for (const tag of r.tags) {
      const parts = tag.split('/').filter(Boolean)
      for (let i = 1; i <= parts.length; i++) {
        const key = parts.slice(0, i).join('/')
        let set = map.get(key)
        if (!set) map.set(key, (set = new Set()))
        set.add(r.path)
      }
    }
  }
  return map
}

/** The tags as a tree, nested by a/b, sorted by name. */
export function tagTree(rows: CortexPropertyIndexRow[]): TagNode[] {
  const counts = tagNotes(rows)
  const root: TagNode = { name: '', full: '', count: 0, children: [] }
  const byFull = new Map<string, TagNode>([['', root]])
  // Sorted keys put every parent ("a") before its children ("a/b"), and every parent exists because tagNotes adds each prefix.
  for (const full of [...counts.keys()].sort()) {
    const cut = full.lastIndexOf('/')
    const parent = byFull.get(cut < 0 ? '' : full.slice(0, cut))!
    const node: TagNode = { name: full.slice(cut + 1), full, count: counts.get(full)!.size, children: [] }
    parent.children.push(node)
    byFull.set(full, node)
  }
  const sortRec = (n: TagNode): void => {
    n.children.sort((a, b) => a.name.localeCompare(b.name))
    n.children.forEach(sortRec)
  }
  sortRec(root)
  return root.children
}

/** Notes that carry the tag, or a tag below it: #a includes a/b. */
export function notesWithTag(rows: CortexPropertyIndexRow[], tag: string): CortexPropertyIndexRow[] {
  return rows.filter((r) => r.tags.some((t) => t === tag || t.startsWith(tag + '/')))
}

function moveFocus(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key) || (e.target as HTMLElement).tagName === 'SELECT') return
  const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])')]
  const at = buttons.indexOf(e.target as HTMLButtonElement)
  const next = buttons[Math.max(0, Math.min(buttons.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]
  if (next) {
    e.preventDefault()
    next.focus()
  }
}

export function TagsPane({ onClose }: { onClose: () => void }) {
  const rev = useCortex((s) => s.rev)
  const note = useCortex((s) => s.note)
  const [rows, setRows] = useState<CortexPropertyIndexRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const seeded = useRef(false)

  useEffect(() => {
    let live = true
    api.cortexPropertyIndex().then(
      (r) => {
        if (!live) return
        setRows(r)
        setError(null)
      },
      () => {
        if (live) setError('Could not read the tags.')
      },
    )
    return () => {
      live = false
    }
  }, [rev])

  const tree = useMemo(() => (rows ? tagTree(rows) : []), [rows])
  const allTags = useMemo(() => (rows ? [...tagNotes(rows)].map(([full, set]) => ({ full, count: set.size })).sort((a, b) => a.full.localeCompare(b.full)) : []), [rows])

  // The first level opens by itself the first time the tags arrive.
  useEffect(() => {
    if (!rows || seeded.current) return
    seeded.current = true
    setOpen(new Set(tree.map((n) => n.full)))
  }, [rows, tree])

  const q = query.trim().toLowerCase()
  const matchTags = q ? allTags.filter((t) => t.full.includes(q)) : []
  const matchNotes = q && rows ? rows.filter((r) => titleOf(r.path).toLowerCase().includes(q) || r.path.toLowerCase().includes(q)).slice(0, 30) : []
  const pickedNotes = picked && rows ? notesWithTag(rows, picked) : []

  function toggle(full: string) {
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(full)) next.delete(full)
      else next.add(full)
      return next
    })
  }

  function noteRow(r: CortexPropertyIndexRow) {
    return (
      <li key={r.path}>
        <button
          title={r.path}
          aria-current={note === r.path ? 'page' : undefined}
          onClick={() => useCortex.getState().open(r.path)}
          className={cn('flex w-full items-start gap-2 rounded-md px-2 py-[5px] text-left text-[12.5px] leading-[1.4]', note === r.path ? 'bg-active font-semibold text-ink' : 'text-ink-2 hover:bg-hover')}
        >
          <FileText className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 break-words">{r.title}</span>
        </button>
      </li>
    )
  }

  function tagBranch(n: TagNode, depth: number): ReactNode {
    const isOpen = open.has(n.full)
    const has = n.children.length > 0
    const selected = picked === n.full
    return (
      <li key={n.full}>
        <div className="flex items-center" style={{ paddingLeft: depth * 12 }}>
          {has ? (
            <button
              aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${n.full}`}
              aria-expanded={isOpen}
              onClick={() => toggle(n.full)}
              onKeyDown={(e) => {
                if ((e.key === 'ArrowRight' && !isOpen) || (e.key === 'ArrowLeft' && isOpen)) {
                  e.preventDefault()
                  toggle(n.full)
                }
              }}
              className="grid size-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-hover"
            >
              {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>
          ) : (
            <span className="size-5 shrink-0" aria-hidden="true" />
          )}
          <button
            title={`#${n.full}`}
            aria-pressed={selected}
            onClick={() => setPicked(selected ? null : n.full)}
            className={cn('flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-[4px] text-left text-[12.5px]', selected ? 'bg-active font-semibold text-ink' : 'text-ink-2 hover:bg-hover')}
          >
            <Hash className="size-3 shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1 break-words">{n.name}</span>
            <span className="tabular text-[11px] text-ink-3">{n.count}</span>
          </button>
        </div>
        {has && isOpen && <ul>{n.children.map((c) => tagBranch(c, depth + 1))}</ul>}
      </li>
    )
  }

  const heading = 'mb-1 mt-3 px-2 text-[11.5px] font-medium text-ink-3'
  const body = (() => {
    if (error) return <p role="alert" className="p-2 text-[12px] text-bad">{error}</p>
    if (!rows) return <p className="p-2 text-[12px] text-ink-3">Reading tags…</p>
    if (q) {
      return (
        <>
          <h3 className={heading}>Tags</h3>
          {matchTags.length ? (
            <ul>
              {matchTags.map((t) => (
                <li key={t.full}>
                  <button onClick={() => setPicked(t.full)} className="flex w-full items-center gap-1.5 rounded-md px-2 py-[4px] text-left text-[12.5px] text-ink-2 hover:bg-hover">
                    <Hash className="size-3 shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1 break-words">{t.full}</span>
                    <span className="tabular text-[11px] text-ink-3">{t.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 text-[12px] text-ink-3">No tag matches.</p>
          )}
          <h3 className={heading}>Notes</h3>
          {matchNotes.length ? <ul>{matchNotes.map(noteRow)}</ul> : <p className="px-2 text-[12px] text-ink-3">No note matches.</p>}
        </>
      )
    }
    return tree.length ? (
      <ul>{tree.map((n) => tagBranch(n, 0))}</ul>
    ) : (
      <p className="p-2 text-[12px] leading-relaxed text-ink-3">No tags yet. Add #tags in a note, or a tags: property in its header.</p>
    )
  })()

  return (
    <nav
      aria-label="Tags"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          if (query) setQuery('')
          else onClose()
          return
        }
        moveFocus(e)
      }}
      className="flex h-full w-[clamp(215px,17vw,310px)] shrink-0 flex-col border-r border-line"
    >
      <header className="flex items-center gap-2 border-b border-line px-2 py-2">
        <button onClick={onClose} className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12.5px] text-ink-2 hover:bg-hover">
          <ArrowLeft className="size-4" />
          Back
        </button>
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold">Tags</h2>
      </header>
      <div className="p-2">
        <label className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-ink-3 focus-within:border-link">
          <Search className="size-3.5 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tags and notes"
            aria-label="Search tags and notes"
            className="h-7 w-full bg-transparent text-[12px] text-ink outline-none"
          />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery('')} className="grid size-5 place-items-center rounded text-ink-3 hover:bg-hover">
              <X className="size-3.5" />
            </button>
          )}
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {body}
        {picked && rows && !q && (
          <section className="mt-3 border-t border-line pt-2" aria-label="Notes with the selected tag">
            <div className="flex items-center gap-2 px-2 pb-1 text-[12px] font-semibold">
              <span className="min-w-0 flex-1 break-words">#{picked}</span>
              <span className="tabular text-[11px] font-normal text-ink-3">{pickedNotes.length}</span>
              <button onClick={() => setPicked(null)} className="text-[11.5px] font-normal text-link">
                Clear
              </button>
            </div>
            {pickedNotes.length ? <ul>{pickedNotes.map(noteRow)}</ul> : <p className="px-2 text-[12px] text-ink-3">No notes.</p>}
          </section>
        )}
      </div>
    </nav>
  )
}
