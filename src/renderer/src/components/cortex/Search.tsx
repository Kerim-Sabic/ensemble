import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import { FileText, MessageSquare, Search as SearchIcon } from 'lucide-react'
import type { CortexHit } from '@shared/cortex-types'
import type { SearchHit } from '@shared/types'
import { api, cn } from '@/lib/util'
import { useKeysBack } from '@/lib/keys-back'
import { useStore } from '@/store'
import { Kbd, Segmented } from '../ui'
import { useCortex } from './cortexStore'

import { TumorMark, useOpenTumors } from './Tumors'

type Scope = 'all' | 'notes' | 'chats'
interface Row {
  key: string
  kind: 'note' | 'chat'
  title: string
  where: string
  detail?: string
  snippet: string
  date?: string
  path?: string
  chatId?: string
  accountId?: string
  line?: number
}

const words = (q: string): string[] => q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)
export function highlight(text: string, q: string): ReactNode {
  const ws = words(q)
  if (!ws.length || !text) return text
  const re = new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'giu')
  return text.split(re).map((part, i) =>
    i % 2 ? (
      <mark key={i} className="rounded-[3px] bg-[color-mix(in_oklab,var(--link)_16%,transparent)] px-px text-ink">
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

/** Ctrl+K inside Cortex: notes by words and meaning, and the team's chats, one list. */
export function CortexSearch() {
  const openState = useCortex((s) => s.searchOpen)
  const tumors = useOpenTumors(openState)
  const marked = useMemo(() => new Set(tumors.map(t => t.path)), [tumors])
  const [folder, setFolder] = useState('')
  const setSearch = useCortex((s) => s.setSearch)
  const open = useCortex((s) => s.open)
  const openChat = useStore((s) => s.openChat)
  const setView = useStore((s) => s.setView)
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [notes, setNotes] = useState<CortexHit[] | null>(null)
  const folders = useMemo(() => [...new Set((notes || []).map(n => n.folder))].sort(), [notes])
  const [chats, setChats] = useState<SearchHit[]>([])
  const [sel, setSel] = useState(0)
  const [ms, setMs] = useState<number | null>(null)
  const seq = useRef(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!openState) return
    setQ('')
    setSel(0)
    setScope('all')
    setFolder('')
  }, [openState])

  useEffect(() => {
    if (!openState) return
    const n = ++seq.current
    const t = setTimeout(
      () => {
        const t0 = performance.now()
        void Promise.all([api.cortexSearch(q.trim(), { limit: 20, folder: folder || undefined }).catch(() => []), q.trim().length > 1 ? api.searchChats(q.trim()).catch(() => []) : Promise.resolve([] as SearchHit[])]).then(([a, c]) => {
          if (n !== seq.current) return
          setNotes(folder ? a.filter(n => n.folder === folder || n.folder.startsWith(folder + '/')) : a)
          setChats((c as SearchHit[]).filter((h) => h.accountId).slice(0, 6))
          setMs(Math.max(1, Math.round(performance.now() - t0)))
          setSel(0)
        })
      },
      q ? 60 : 0,
    )
    return () => { clearTimeout(t); seq.current++ }
  }, [q, openState, folder])

  const rows = useMemo<Row[]>(() => {
    const a: Row[] = (notes || []).map((h) => ({ key: 'n:' + h.path, kind: 'note', title: h.title.replace(/^\d{4}-\d{2}-\d{2} /, ''), where: h.folder.replace(/\//g, ' › ') || 'Library', detail: h.heading?.replace(/ > /g, ' › '), snippet: h.snippet, date: h.updated, path: h.path }))
    const c: Row[] = chats.map((h) => ({ key: 'c:' + h.chatId, kind: 'chat', title: h.title, where: 'Chat', snippet: h.snippet, chatId: h.chatId, accountId: h.accountId }))
    return scope === 'notes' ? a : scope === 'chats' ? c : [...a.slice(0, 12), ...c.slice(0, 3)]
  }, [notes, chats, scope])

  useEffect(() => void list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }), [sel])

  const go = (r?: Row): void => {
    if (!r) return
    setSearch(false)
    if (r.kind === 'note' && r.path) open(r.path)
    else if (r.chatId) {
      setView('chat')
      void openChat(r.chatId, r.accountId)
    }
  }
  /** The words typed go along to the search for everything. */
  const everywhere = (): void => {
    setSearch(false)
    useStore.getState().setModal({ kind: 'palette', words: q.trim() })
  }
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.max(0, Math.min(rows.length - 1, s + 1))))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(0, s - 1)))
    else if (e.key === 'Enter') (e.preventDefault(), go(rows[sel]))
  }

  const further = useRef(everywhere)
  further.current = everywhere
  // Ctrl+K once more: from the notes on to everything.
  useEffect(() => {
    if (!openState) return
    const on = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      e.stopImmediatePropagation()
      further.current()
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [openState])

  const back = useKeysBack(openState)
  return (
    <Dialog.Root open={openState} onOpenChange={setSearch}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/22 backdrop-blur-[3px] dark:bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={back}
          className="no-drag fixed top-[11vh] left-1/2 z-[60] w-[660px] max-w-[92vw] -translate-x-1/2 animate-pop overflow-hidden rounded-[18px] bg-raised shadow-pop outline-none"
        >
          <Dialog.Title className="sr-only">Search the notes</Dialog.Title>
          <div className="flex h-[52px] items-center gap-3 border-b border-line px-4">
            <SearchIcon className="size-[17px] text-ink-3" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search notes and chats" className="selectable h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3" />
            <Kbd>Esc</Kbd>
          </div>
          <div className="flex items-center gap-2 border-b border-line px-4 py-2">
            <Segmented<Scope> value={scope} onChange={v => { setScope(v); setFolder(''); setSel(0) }} options={[{ value: 'all', label: 'All', badge: (notes?.length || 0) + chats.length || undefined }, { value: 'notes', label: 'Notes', badge: notes?.length || undefined }, { value: 'chats', label: 'Chats', badge: chats.length || undefined }]} />
            {scope === 'notes' && (folders.filter(Boolean).length > 0 || folder) && <select aria-label="Filter search by folder" className="max-w-[165px] rounded-md bg-surface-2 px-1 py-1 text-[11.5px]" value={folder} onChange={e => setFolder(e.target.value)}><option value="">All folders</option>{[...new Set([folder, ...folders])].filter(Boolean).map(f => <option key={f} value={f}>{f}</option>)}</select>}
            <span className="flex-1" />
            <span className="tabular text-[11.5px] text-ink-3">{notes === null ? 'Searching…' : q.trim() ? `${rows.length} ${rows.length === 1 ? 'result' : 'results'}${ms ? ` · ${ms} ms` : ''}` : 'Changed most recently'}</span>
          </div>
          <div ref={list} className="max-h-[52vh] min-h-[120px] overflow-y-auto p-2">
            {notes !== null && rows.length === 0 && (
              <div className="px-3 py-8 text-center text-[13px] text-ink-3">{q.trim() ? 'Nothing matches that. Try other words, or fewer.' : 'This library has no notes yet.'}</div>
            )}
            {rows.map((r, i) => (
              <button key={r.key} data-i={i} onMouseMove={() => sel !== i && setSel(i)} onClick={() => go(r)} className={cn('flex w-full gap-3 rounded-[10px] px-3 py-2.5 text-left', i === sel && 'bg-hover')}>
                <span className="mt-0.5 text-ink-3">{r.kind === 'chat' ? <MessageSquare className="size-4" /> : <FileText className="size-4" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 break-words text-[13.5px] font-medium">{highlight(r.title, q)}</span>
                    {r.path && marked.has(r.path) && <TumorMark />}
                    <span className="ml-auto shrink-0 text-[11px] text-ink-3">{r.kind === 'chat' ? 'Chat' : 'Note'}</span>
                  </span>
                  <span className="flex gap-2 text-[11.5px] text-ink-3">
                    <span className="min-w-0 flex-1 break-words">{[r.where, r.detail].filter(Boolean).join(' › ')}</span>
                    {r.date && <span className="tabular shrink-0">{r.date}</span>}
                  </span>
                  {r.snippet && <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-ink-2">{highlight(r.snippet, q)}</span>}
                </span>
              </button>
            ))}
          </div>
          <div className="flex h-10 items-center gap-4 border-t border-line px-4 text-[11.5px] text-ink-3">
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
            <span className="flex items-center gap-1.5"><Kbd>Enter</Kbd> open</span>
            <span className="flex items-center gap-1.5"><Kbd>Tab</Kbd> controls</span>
            <span className="min-w-0 flex-1 truncate text-right" title="Searches by words; adds meaning when vectors are available">By words, and by meaning when it can</span>
            <button type="button" data-everything onClick={() => everywhere()} className="flex shrink-0 items-center gap-1.5 rounded-[6px] px-1.5 py-1 whitespace-nowrap text-ink-2 hover:bg-hover">Search everything <Kbd className="whitespace-nowrap">Ctrl K</Kbd></button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
