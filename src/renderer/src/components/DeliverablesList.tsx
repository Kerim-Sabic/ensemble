import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AppWindow, Clapperboard, ExternalLink, FileCode2, FileDiff, FileText, FolderOpen, Image as ImageIcon, Search, Settings2, Table2, X } from 'lucide-react'
import type { Account } from '@shared/types'
import { SHOW_ONLY } from '@shared/links'
import { VIDEO_EXT } from '@shared/tools'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Tip } from './ui'
import { OrbStack } from './Orb'
import { viewFrom } from './Viewer'
import { GROUPS, filterDeliverables, groupCounts, type Deliverable, type DeliverableGroup } from './deliverables'

const ICON: Record<DeliverableGroup, typeof FileText> = { pages: AppWindow, docs: FileText, data: Table2, media: ImageIcon, code: FileCode2, config: Settings2 }
const SHORT: Record<DeliverableGroup, string> = { pages: 'Pages', docs: 'Docs', data: 'Data', media: 'Media', code: 'Code', config: 'Other' }
const STATUS: Record<NonNullable<Deliverable['status']>, { letter: string; tone: string; label: string }> = {
  modified: { letter: 'M', tone: 'text-warn', label: 'Changed' },
  added: { letter: 'A', tone: 'text-ok', label: 'New' },
  untracked: { letter: 'N', tone: 'text-ok', label: 'New' },
  deleted: { letter: 'D', tone: 'text-bad', label: 'Deleted' },
  renamed: { letter: 'R', tone: 'text-link', label: 'Renamed' },
}
/** Rows a group shows before "Show more", when no filter is on. */
const FIRST = 5

/** Up and down move between the rows' main buttons, Home and End to the first and last. */
function moveFocus(e: KeyboardEvent<HTMLElement>): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-deliv]')]
  if (!rows.length) return
  const i = rows.indexOf(document.activeElement as HTMLButtonElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : i < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))
  e.preventDefault()
  rows[next]?.focus()
}

function Row({ d, chatId, who }: { d: Deliverable; chatId: string; who: Account[] }) {
  const setModal = useStore((s) => s.setModal)
  const Icon = ICON[d.group]
  const tag = d.status ? STATUS[d.status] : null
  const deleted = d.status === 'deleted'
  const reveal = SHOW_ONLY.test(d.full)
  const openLocal = () => void api.openLocal(d.full, 'open').catch(() => useStore.getState().toast('Could not find that file. Refresh the file list and try again.', 'warn'))
  const open = (target: Element | null): void => {
    if (d.open === 'viewer') viewFrom(target, d.full)
    else if (d.open === 'preview') setModal({ kind: 'preview', chatId, path: d.path })
    else if (d.open === 'diff') setModal({ kind: 'diff', chatId, path: d.path })
    else openLocal()
  }
  const how = d.open === 'preview' ? 'Preview in Ensemble' : d.open === 'viewer' ? 'Open in Ensemble' : d.open === 'diff' ? 'See what changed' : reveal ? 'Show in folder' : 'Open'
  const action = 'flex size-6 items-center justify-center rounded-[6px] text-ink-3 transition-colors hover:bg-active hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none'
  return (
    <div className="group/d relative flex items-center rounded-[9px] transition-colors hover:bg-hover focus-within:bg-hover" data-view-path={d.open === 'viewer' ? d.full : undefined}>
      <button
        data-deliv
        draggable={!deleted}
        data-drag-path={deleted ? undefined : d.full}
        onClick={(e) => open(e.currentTarget)}
        title={d.path}
        aria-label={`${d.name}${d.where ? `, in ${d.where}` : ''}${tag ? `, ${tag.label.toLowerCase()}` : ''}. ${how}`}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[9px] py-[5px] pr-1 pl-2 text-left outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--a2)]"
      >
        <Icon className={cn('size-[15px] shrink-0', d.lead ? 'text-[var(--action)]' : 'text-ink-3')} strokeWidth={1.7} />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[12.5px] leading-tight', deleted ? 'text-ink-3 line-through' : 'text-ink', d.lead && 'font-medium')}>{d.name}</span>
          {d.where && <span className="mt-px block truncate text-[11px] leading-tight text-ink-4">{d.where}</span>}
        </span>
      </button>
      {/* The extra ways to open it show on hover and keyboard focus; the counts and authors give way to them. */}
      <span className="flex shrink-0 items-center gap-1.5 pr-2 group-focus-within/d:hidden group-hover/d:hidden">
        {(!!d.added || !!d.removed) && (
          <span className="tabular font-mono text-[10.5px]">
            {!!d.added && <span className="text-ok">+{d.added}</span>}
            {!!d.removed && <span className="ml-1 text-bad">−{d.removed}</span>}
          </span>
        )}
        {tag && <span className={cn('w-3 text-center font-mono text-[10.5px] font-semibold', tag.tone)} aria-hidden>{tag.letter}</span>}
        {who.length > 0 && <OrbStack accounts={who} size={12} max={3} />}
      </span>
      <span className="hidden shrink-0 items-center gap-0.5 pr-1.5 group-focus-within/d:flex group-hover/d:flex">
        {!deleted && VIDEO_EXT.test(d.full) && (
          <Tip label="Review in Studio" side="top">
            <button aria-label={`Review ${d.name} in Studio`} className={action} onClick={() => setModal({ kind: 'studio', chatId, path: d.full })}>
              <Clapperboard className="size-3.5" />
            </button>
          </Tip>
        )}
        {d.open !== 'system' && !deleted && !reveal && (
          <Tip label="Open in its app" side="top">
            <button aria-label={`Open ${d.name} in its app`} className={action} onClick={openLocal}>
              <ExternalLink className="size-3.5" />
            </button>
          </Tip>
        )}
        {d.status && d.open !== 'diff' && (
          <Tip label="See what changed" side="top">
            <button aria-label={`See what changed in ${d.name}`} className={action} onClick={() => setModal({ kind: 'diff', chatId, path: d.path })}>
              <FileDiff className="size-3.5" />
            </button>
          </Tip>
        )}
        {!deleted && (
          <Tip label="Show in folder" side="top">
            <button aria-label={`Show ${d.name} in its folder`} className={action} onClick={() => void api.showInFolder(d.full)}>
              <FolderOpen className="size-3.5" />
            </button>
          </Tip>
        )}
      </span>
    </div>
  )
}

/**
 * What the chat made, organised: grouped (pages, documents, data, pictures, code, settings), the front
 * door of each first, filterable when there are many, every row opening the best way it can (Ensemble's
 * viewer for pictures and video, the diff for changed code, the computer's own app for pages and
 * documents) with the other ways one hover or Tab away.
 */
export function DeliverablesList({ list, chatId, whoOf }: { list: Deliverable[]; chatId: string; whoOf(d: Deliverable): Account[] }) {
  const [group, setGroup] = useState<DeliverableGroup | 'all'>('all')
  const [words, setWords] = useState('')
  const [more, setMore] = useState<Set<DeliverableGroup>>(new Set())
  const input = useRef<HTMLInputElement>(null)
  const counts = useMemo(() => groupCounts(list), [list])
  const active = group !== 'all' && !counts.some((c) => c.id === group) ? 'all' : group
  const shown = useMemo(() => filterDeliverables(list, active, words), [list, active, words])
  const filtering = active !== 'all' || !!words.trim()
  const tools = list.length > 6 || counts.length > 2
  return (
    <div>
      {tools && (
        <div className="mb-2 space-y-1.5">
          <label className="flex h-7 items-center gap-1.5 rounded-[8px] bg-surface px-2 text-ink-3 shadow-[inset_0_0_0_1px_var(--line)] focus-within:shadow-[inset_0_0_0_1px_var(--a2)]">
            <Search className="size-3.5 shrink-0" />
            <input
              ref={input}
              value={words}
              onChange={(e) => setWords(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && words) {
                  e.stopPropagation()
                  setWords('')
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  e.currentTarget.closest('[data-deliverables]')?.querySelector<HTMLButtonElement>('button[data-deliv]')?.focus()
                }
              }}
              placeholder={`Filter ${list.length} files`}
              aria-label="Filter the files"
              className="h-full min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-ink-4"
            />
            {words && (
              <button aria-label="Clear the filter" onClick={() => { setWords(''); input.current?.focus() }} className="rounded p-0.5 hover:text-ink">
                <X className="size-3" />
              </button>
            )}
          </label>
          {counts.length > 1 && (
            <div role="group" aria-label="Show a kind of file" className="flex flex-wrap gap-1">
              {[{ id: 'all' as const, count: list.length }, ...counts].map((c) => (
                <button
                  key={c.id}
                  aria-pressed={active === c.id}
                  onClick={() => setGroup(c.id)}
                  className={cn('flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] transition-colors', active === c.id ? 'bg-ink text-inverse' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover hover:text-ink')}
                >
                  {c.id === 'all' ? 'All' : SHORT[c.id]}
                  <span className={cn('tabular', active === c.id ? 'opacity-70' : 'text-ink-4')}>{c.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="py-1 text-[12px] text-ink-3">
          No file matches.{' '}
          <button className="font-medium text-ink-2 hover:text-ink" onClick={() => { setWords(''); setGroup('all') }}>
            Show all
          </button>
        </p>
      ) : (
        <div data-deliverables data-view-scope onKeyDown={moveFocus} className="-mx-2">
          {GROUPS.filter((g) => shown.some((d) => d.group === g.id)).map((g) => {
            const rows = shown.filter((d) => d.group === g.id)
            const open = filtering || more.has(g.id)
            const visible = open ? rows : rows.slice(0, FIRST)
            return (
              <section key={g.id} aria-label={g.label} className="mb-1.5 last:mb-0">
                <h4 className="flex items-center justify-between px-2 pt-1 pb-0.5 text-[10.5px] font-medium tracking-[0.04em] text-ink-4 uppercase">
                  {g.label}
                  <span className="tabular tracking-normal">{rows.length}</span>
                </h4>
                {visible.map((d) => (
                  <Row key={d.path} d={d} chatId={chatId} who={whoOf(d)} />
                ))}
                {rows.length > visible.length && (
                  <button onClick={() => setMore((m) => new Set(m).add(g.id))} className="ml-2 py-1 text-[11.5px] font-medium text-ink-3 hover:text-ink">
                    Show {rows.length - visible.length} more {rows.length - visible.length === 1 ? g.one : g.many}
                  </button>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
