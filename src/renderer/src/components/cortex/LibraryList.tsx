import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, CalendarDays, FileText, Folder, Hash, Pin, Search, Table2 } from 'lucide-react'
import type { CortexGraphNode, CortexLibraryInfo, CortexNoteRow, CortexTreeNode } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { useCortex, folderOf, titleOf } from './cortexStore'
import { folderNotes, type NoteSort } from './noteLists'
import { TableView } from './TableView'
import { TagsPane } from './TagsPane'
import { TumorMark } from './Tumors'

function moveFocus(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key) || (e.target as HTMLElement).tagName === 'SELECT') return
  const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])')]
  const at = buttons.indexOf(e.target as HTMLButtonElement)
  const next = buttons[Math.max(0, Math.min(buttons.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]
  if (next) { e.preventDefault(); next.focus() }
}

function findFolder(root: CortexTreeNode | null, path: string): CortexTreeNode | null {
  if (!root || root.path === path) return root
  const child = root.children.find(f => path === f.path || path.startsWith(f.path + '/'))
  return child ? findFolder(child, path) : null
}

export function LibraryList({ info, recent, nodes, marked }: { info: CortexLibraryInfo; recent: CortexNoteRow[]; nodes: CortexGraphNode[]; marked: Set<string> }) {
  const note = useCortex(s => s.note)
  const pins = useCortex(s => s.pins)
  const rev = useCortex(s => s.rev)
  const { open, today } = useCortex.getState()
  const [table, setTable] = useState<string | null>(null)
  const [tagsOpen, setTagsOpen] = useState(false)
  const [folder, setFolder] = useState(folderOf(note || ''))
  const [root, setRoot] = useState<CortexTreeNode | null>(null)
  const [rows, setRows] = useState<CortexNoteRow[]>([])
  const [sort, setSort] = useState<NoteSort>('name')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(40)
  useEffect(() => { if (note) setFolder(folderOf(note)) }, [note])
  useEffect(() => {
    let live = true
    void api.cortexTree().then(tree => live && setRoot(tree))
    return () => { live = false }
  }, [info.path, info.indexedAt, rev])
  useEffect(() => {
    let live = true
    setRows([]); setQuery(''); setLimit(40)
    void api.cortexList(folder).then(items => live && setRows(items))
    return () => { live = false }
  }, [folder, info.path, info.indexedAt, rev])
  const index = useMemo(() => new Map(nodes.filter(n => !n.ghost).map(n => [n.id, n])), [nodes])
  const degrees = useMemo(() => new Map(nodes.map(n => [n.id, n.links + n.inlinks])), [nodes])
  const listed = useMemo(() => folderNotes(rows, query, sort, degrees), [rows, query, sort, degrees])
  const recentRows = recent.filter(n => !pins.includes(n.path)).slice(0, 3)
  const current = findFolder(root, folder)
  const heading = 'mb-1 mt-3 px-2 text-[11.5px] font-medium text-ink-3'
  function row(path: string, title: string, pinned = false) {
    const Icon = pinned ? Pin : FileText
    return <button key={path} title={path} aria-current={note === path ? 'page' : undefined} onClick={() => open(path)} className={cn('flex w-full items-start gap-2 rounded-md px-2 py-[5px] text-left text-[12.5px] leading-[1.4]', note === path ? 'bg-active font-semibold text-ink' : 'text-ink-2 hover:bg-hover')}>
      <Icon className="mt-0.5 size-3.5 shrink-0 text-ink-3" /><span className="min-w-0 flex-1 break-words">{title}</span>{marked.has(path) && <TumorMark />}
    </button>
  }
  if (tagsOpen) return <TagsPane onClose={() => setTagsOpen(false)} />
  function tableButton(path: string) {
    return <button type="button" aria-label={'Show ' + (path || info.name) + ' as a table'} title="Show as a table" onClick={() => setTable(path)} className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"><Table2 className="size-3.5" /></button>
  }
  return <><nav aria-label="Library notes" onKeyDown={moveFocus} className="flex h-full w-[clamp(215px,17vw,310px)] shrink-0 flex-col border-r border-line">
    <div className="min-h-0 flex-1 overflow-y-auto p-2">
      <button onClick={today} aria-current={!note ? 'page' : undefined} className={cn('flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-medium hover:bg-hover', !note && 'bg-active')}><CalendarDays className="size-4" />Today</button>
      <button onClick={() => setTagsOpen(true)} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-medium text-ink-2 hover:bg-hover"><Hash className="size-4" />Tags</button>
      {pins.some(p => index.has(p)) && <><h2 className={heading}>Pinned</h2>{pins.filter(p => index.has(p)).map(p => row(p, index.get(p)?.title || titleOf(p), true))}</>}
      {recentRows.length > 0 && <><h2 className={heading}>Recent</h2>{recentRows.map(n => row(n.path, n.title))}</>}
      <div className="mt-3 border-t border-line px-2 pt-3">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold">{folder && <button title="Parent folder" aria-label="Parent folder" onClick={() => setFolder(folderOf(folder))}><ArrowLeft className="size-4" /></button>}<span className="min-w-0 flex-1 break-words">{folder ? folder.replaceAll('/', ' › ') : info.name}</span><span className="tabular text-[11px] font-normal text-ink-3">{current?.count}</span>{tableButton(folder)}</div>
        <label className="my-2 flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-ink-3 focus-within:border-link"><Search className="size-3.5 shrink-0" /><input value={query} onChange={e => { setQuery(e.target.value); setLimit(40) }} placeholder="Filter this folder" aria-label="Filter this folder" className="h-7 w-full bg-transparent text-[12px] text-ink outline-none" /></label>
        <label className="mb-2 flex items-center justify-between text-[11.5px] text-ink-3">Sort<select aria-label="Sort notes" value={sort} onChange={e => setSort(e.target.value as NoteSort)} className="h-7 max-w-full rounded-[7px] pl-2 text-ink-2 hover:bg-hover hover:text-ink"><option value="name">Name</option><option value="changed">Recently changed</option><option value="links">Most linked</option></select></label>
      </div>
      {current?.children.filter(f => f.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(f => <div key={f.path} className="flex items-center gap-0.5">
        <button className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-ink-2 hover:bg-hover" onClick={() => setFolder(f.path)}><Folder className="size-3.5 shrink-0 text-ink-3" /><span className="min-w-0 flex-1 break-words">{f.name}</span><span className="tabular text-[11px] text-ink-3">{f.count}</span></button>
        {tableButton(f.path)}
      </div>)}
      {listed.slice(0, limit).map(n => row(n.path, n.title))}
      {query && !listed.length && !current?.children.some(f => f.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) && <p className="p-2 text-[12px] text-ink-3">No matches in this folder.</p>}
      {listed.length > limit && <button className="px-2 py-2 text-[12px] text-link" onClick={() => setLimit(n => n + 40)}>Show more ({listed.length - limit})</button>}
    </div>
  </nav>{table !== null && <TableView key={table} folder={table} onClose={() => setTable(null)} />}</>
}
