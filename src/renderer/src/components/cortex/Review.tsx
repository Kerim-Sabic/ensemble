import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, CircleCheck, FileQuestion, Flag, GitCompareArrows, Hourglass, Moon, Pencil, Unlink, Unlink2, X } from 'lucide-react'
import type { CortexNote, ReviewItem, ReviewKind } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { Button, Kbd, Segmented, Spinner } from '../ui'
import { useCortex } from './cortexStore'
import { SourceBadge } from './Reader'
import { plainLine } from './plain'

type Filter = 'all' | 'conflicts' | 'sources' | 'stale' | 'links'
const GROUP: Record<ReviewKind, Filter> = { conflict: 'conflicts', superseded: 'conflicts', unsourced: 'sources', stale: 'stale', expiring: 'stale', orphans: 'links', missing: 'links' }
const KIND: Record<ReviewKind, { label: string; icon: typeof Flag; tone: string }> = {
  conflict: { label: 'Conflict', icon: GitCompareArrows, tone: 'text-bad' },
  superseded: { label: 'Superseded', icon: Flag, tone: 'text-warn' },
  unsourced: { label: 'Needs a source', icon: FileQuestion, tone: 'text-warn' },
  stale: { label: 'Stale', icon: Hourglass, tone: 'text-ink-2' },
  expiring: { label: 'Expiring', icon: Hourglass, tone: 'text-warn' },
  orphans: { label: 'Orphans', icon: Unlink, tone: 'text-ink-3' },
  missing: { label: 'Missing notes', icon: Unlink2, tone: 'text-ink-3' },
}
const age = (at: number): string => {
  const d = Math.round((Date.now() - at) / 86400e3)
  return d < 1 ? 'today' : d === 1 ? '1 d' : d < 60 ? `${d} d` : `${Math.round(d / 30)} mo`
}

/** The review queue: what the index found that a person should decide. Nothing changes until someone says so. */
export function Review() {
  const rev = useCortex((s) => s.rev)
  const open = useCortex((s) => s.open)
  const setTab = useCortex((s) => s.setTab)
  const bump = useCortex((s) => s.bump)
  const [items, setItems] = useState<ReviewItem[] | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [sel, setSel] = useState<string | null>(null)

  const load = useCallback(() => void api.cortexReview().then(setItems, () => setItems([])), [])
  useEffect(load, [load, rev])

  const openItems = useMemo(() => (items || []).filter((i) => i.state === 'open'), [items])
  const shown = useMemo(() => openItems.filter((i) => filter === 'all' || GROUP[i.kind] === filter), [openItems, filter])
  const cur = shown.find((i) => i.id === sel) || shown[0]
  const count = (f: Filter): number => openItems.filter((i) => f === 'all' || GROUP[i.kind] === f).length

  const decide = useCallback(
    async (i: ReviewItem, state: ReviewItem['state']): Promise<void> => {
      const at = shown.findIndex((x) => x.id === i.id)
      await api.cortexDecide(i.id, state, 7)
      setItems((all) => (all || []).map((x) => (x.id === i.id ? { ...x, state } : x)))
      const next = shown[at + 1] || shown[at - 1]
      setSel(next && next.id !== i.id ? next.id : null)
      bump()
    },
    [shown, bump],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (t && /^(input|textarea|select)$/i.test(t.tagName)) return
      if (e.ctrlKey || e.metaKey || e.altKey || !cur) return
      const k = e.key.toLowerCase()
      const i = shown.findIndex((x) => x.id === cur.id)
      if (k === 'j' || k === 'arrowdown') (e.preventDefault(), setSel(shown[Math.min(shown.length - 1, i + 1)]?.id ?? null))
      else if (k === 'k' || k === 'arrowup') (e.preventDefault(), setSel(shown[Math.max(0, i - 1)]?.id ?? null))
      else if (k === 'a') void decide(cur, 'accepted')
      else if (k === 's') void decide(cur, 'snoozed')
      else if (k === 'd') void decide(cur, 'dismissed')
      else if (k === 'e' && cur.path) open(cur.path, { edit: true, line: cur.line })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cur, shown, decide, open])

  if (items === null) return <div className="flex h-full items-center justify-center gap-2 bg-surface text-[13px] text-ink-3"><Spinner /> Looking for things that need a person…</div>

  return (
    <div className="flex h-full min-h-0">
      <div className="flex h-full w-[340px] shrink-0 flex-col border-r border-line">
        <div className="shrink-0 p-3 pb-2">
          <Segmented<Filter>
            className="w-full"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All', badge: count('all') || undefined },
              { value: 'conflicts', label: 'Conflicts', badge: count('conflicts') || undefined },
              { value: 'sources', label: 'Sources', badge: count('sources') || undefined },
              { value: 'stale', label: 'Stale', badge: count('stale') || undefined },
              { value: 'links', label: 'Links', badge: count('links') || undefined },
            ]}
          />
          <div className="px-1 pt-2.5 text-[11px] font-medium text-ink-3">Agents flag, you decide. Nothing changes until you accept.</div>
        </div>
        <div className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-3">
          {shown.map((i) => {
            const k = KIND[i.kind]
            return (
              <button key={i.id} onClick={() => setSel(i.id)} className={cn('block w-full rounded-[10px] px-2.5 py-2 text-left transition-colors', cur?.id === i.id ? 'bg-active' : 'hover:bg-hover')}>
                <div className={cn('flex items-center gap-1.5 text-[11px] font-medium', k.tone)}>
                  <k.icon className="size-3" strokeWidth={2.1} />
                  {k.label}
                  <span className="tabular ml-auto font-normal text-ink-3">{age(i.at)}</span>
                </div>
                <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug font-medium">{i.title}</div>
                <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{i.path ? i.path.replace(/\.md$/, '').split('/').pop() : `${i.group?.length ?? 0} notes`} · {i.by}</div>
              </button>
            )
          })}
          {!shown.length && <p className="px-2.5 pt-3 text-[12.5px] leading-relaxed text-ink-3">{openItems.length ? 'Nothing here. Try another filter.' : 'Nothing needs a look.'}</p>}
          {items.length > openItems.length && <p className="px-2.5 pt-3 text-[11.5px] text-ink-3">{items.length - openItems.length} decided or snoozed</p>}
        </div>
      </div>
      <div className="min-w-0 flex-1 bg-surface">
        {cur ? <Detail item={cur} index={shown.findIndex((x) => x.id === cur.id) + 1} total={shown.length} onDecide={decide} onGraph={() => setTab('graph')} /> : <Empty />}
      </div>
    </div>
  )
}

function Empty() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-10 text-center">
      <CircleCheck className="size-7 text-ok" strokeWidth={1.5} />
      <div className="mt-3 text-[14px] font-medium">Nothing needs a person</div>
      <p className="mt-1 max-w-[380px] text-[12.5px] leading-relaxed text-ink-3">Cortex checks for conflicting facts, missing sources, stale notes and notes nothing links to. New findings land here.</p>
    </div>
  )
}

function Detail({ item, index, total, onDecide, onGraph }: { item: ReviewItem; index: number; total: number; onDecide(i: ReviewItem, s: ReviewItem['state']): void; onGraph(): void }) {
  const open = useCortex((s) => s.open)
  const [note, setNote] = useState<CortexNote | null>(null)
  useEffect(() => {
    setNote(null)
    if (item.path) void api.cortexRead(item.path).then(setNote, () => setNote(null))
  }, [item.id, item.path])
  const k = KIND[item.kind]
  const quote = useMemo(() => {
    if (!note || item.line === undefined) return null
    const lines = note.content.split(/\r?\n/)
    const from = Math.max(0, item.line - 1)
    return lines.slice(from, from + 3).map((l) => plainLine(l).slice(0, 420)).filter(Boolean).join('\n')
  }, [note, item.line])
  const sources = note?.sources.filter((s) => item.line === undefined || Math.abs(s.line - item.line) <= 2).slice(0, 3) ?? []

  return (
    <div className="mx-auto flex h-full max-w-[720px] flex-col overflow-y-auto px-9 pt-7 pb-5">
      <div className="flex items-center gap-2 text-[12px] text-ink-3">
        <span className={cn('flex items-center gap-1.5 font-medium', k.tone)}>
          <k.icon className="size-3.5" strokeWidth={2.1} />
          {k.label}
        </span>
        <span className="text-ink-4">·</span>
        <span className="min-w-0 truncate">{item.path ? item.path.replace(/\.md$/, '').replace(/\//g, ' › ') : 'The whole library'}</span>
        <span className="text-ink-4">·</span>
        <span className="shrink-0 whitespace-nowrap">found by {item.by}, {age(item.at)}</span>
      </div>
      <h2 className="selectable mt-2 text-[20px] leading-snug font-semibold tracking-[-0.02em]">{item.title}</h2>
      <p className="mt-2 max-w-[60ch] text-[13px] leading-relaxed text-ink-2">{item.why}</p>
      {quote && (
        <div className="mt-5 rounded-[12px] bg-surface-2 p-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
          <div className="text-[11px] font-medium text-ink-3">In the note</div>
          <p className="selectable my-2 text-[13.5px] leading-[1.55] whitespace-pre-line">{quote}</p>
          <div className="flex flex-wrap gap-x-3">{sources.map((s, i) => <SourceBadge key={i} s={s} />)}</div>
        </div>
      )}
      {item.evidence?.map((e, i) => (
        <div key={i} className="mt-3 rounded-[12px] bg-surface-2 p-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
          <div className="text-[11px] font-medium text-ink-3">{e.label}</div>
          <p className="my-2 text-[13.5px] leading-[1.55]">{e.text}</p>
          {e.source && <SourceBadge s={e.source} />}
        </div>
      ))}
      {item.change && (
        <>
          <div className="mt-5 text-[11px] font-medium text-ink-3">Proposed change</div>
          <div className="mt-1.5 overflow-hidden rounded-[10px] font-mono text-[12px] leading-[1.6] shadow-[inset_0_0_0_1px_var(--line)]">
            <div className="bg-bad-soft/50 px-3 py-1.5 text-bad"><span className="mr-2 select-none">−</span>{item.change.from}</div>
            <div className="bg-ok-soft/50 px-3 py-1.5 text-ok"><span className="mr-2 select-none">+</span>{item.change.to}</div>
          </div>
        </>
      )}
      {item.group && (
        <div className="mt-5">
          <div className="text-[11px] font-medium text-ink-3">{item.group.length >= 200 ? 'The first 200' : `${item.group.length}`} involved</div>
          <div className="mt-1.5 grid max-h-[260px] grid-cols-2 gap-x-4 overflow-y-auto">
            {item.group.slice(0, 80).map((g) => (
              <button key={g} onClick={() => /\.md$/.test(g) && open(g)} className="truncate rounded-[8px] px-2 py-1 text-left text-[12.5px] text-ink-2 hover:bg-hover hover:text-ink" title={g}>{g.replace(/\.md$/, '').split('/').pop()}</button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-5 text-[11px] font-medium text-ink-3">What Cortex suggests</div>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{item.suggest}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
        {item.path ? (
          <Button variant="primary" onClick={() => open(item.path!, { line: item.line })}>Open note</Button>
        ) : (
          <Button variant="primary" onClick={onGraph}>Show in the graph</Button>
        )}
        {item.path && (
          <Button onClick={() => open(item.path!, { edit: true, line: item.line })}>
            <Pencil className="size-3.5" /> Edit <Kbd className="ml-1">E</Kbd>
          </Button>
        )}
        <Button onClick={() => onDecide(item, 'accepted')}>
          <Check className="size-3.5" /> {item.change ? 'Accept' : 'Mark checked'} <Kbd className="ml-1">A</Kbd>
        </Button>
        <Button variant="ghost" onClick={() => onDecide(item, 'snoozed')}>
          <Moon className="size-3.5" /> Snooze <Kbd className="ml-1">S</Kbd>
        </Button>
        <Button variant="ghost" onClick={() => onDecide(item, 'dismissed')}>
          <X className="size-3.5" /> Dismiss <Kbd className="ml-1">D</Kbd>
        </Button>
        <span className="flex-1" />
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
          {index} of {total} <Kbd>J</Kbd> <Kbd>K</Kbd>
        </span>
      </div>
    </div>
  )
}
