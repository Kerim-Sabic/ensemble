import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, CircleCheck, FileQuestion, Flag, GitCompareArrows, Hourglass, Moon, Pencil, Unlink, Unlink2, X } from 'lucide-react'
import type { CortexNote, CortexTumor, ReviewItem, ReviewKind } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { Button, Kbd, Spinner } from '../ui'
import { useCortex } from './cortexStore'
import { SourceBadge } from './Reader'
import { plainLine } from './plain'

import { groupsByKind } from './noteLists'
import { useOpenTumors } from './Tumors'
import { useStore } from '@/store'

const KIND: Record<ReviewKind, { label: string; icon: typeof Flag; tone: string }> = {
  conflict: { label: 'Conflict', icon: GitCompareArrows, tone: 'text-bad' },
  superseded: { label: 'Superseded', icon: Flag, tone: 'text-warn' },
  unsourced: { label: 'Needs a source', icon: FileQuestion, tone: 'text-warn' },
  stale: { label: 'Stale', icon: Hourglass, tone: 'text-ink-2' },
  expiring: { label: 'Expiring', icon: Hourglass, tone: 'text-warn' },
  orphans: { label: 'Notes without links', icon: Unlink, tone: 'text-ink-3' },
  missing: { label: 'Missing notes', icon: Unlink2, tone: 'text-ink-3' },
}
const age = (at: number): string => {
  const d = Math.round((Date.now() - at) / 86400e3)
  return d < 1 ? 'today' : d === 1 ? '1 d' : d < 60 ? `${d} d` : `${Math.round(d / 30)} mo`
}

export function Review() {
  const { open, bump, showInGraph, setTab } = useCortex.getState()
  const rev = useCortex(s => s.rev)
  const focus = useCortex(s => s.reviewFocus)
  const toast = useStore(s => s.toast)
  const [items, setItems] = useState<ReviewItem[] | null>(null)
  const [filter, setFilter] = useState('all')
  const [sel, setSel] = useState<string | null>(focus)
  const [bulk, setBulk] = useState<ReviewKind | null>(null)
  const [busy, setBusy] = useState(false)
  const tumors = useOpenTumors()
  useEffect(() => {
    if (focus) { setSel(focus); useCortex.setState({ reviewFocus: null }) }
  }, [focus])
  useEffect(() => {
    let live = true
    void api.cortexReview().then(r => live && setItems(r), () => live && setItems([]))
    return () => { live = false }
  }, [rev])
  const openItems = useMemo(() => (items || []).filter(i => i.state === 'open'), [items])
  const groups = useMemo(() => groupsByKind(openItems), [openItems])
  const ordinary = [...groups].filter(([kind]) => filter === 'all' || kind === filter)
  const suspects = filter === 'all' || filter === 'tumor' ? tumors : []
  const shown = [...suspects, ...ordinary.flatMap(([, rows]) => rows)]
  const cur = shown.find(i => i.id === sel) || shown[0]
  useEffect(() => { if (cur) document.getElementById('review-' + cur.id)?.scrollIntoView({ block: 'nearest' }) }, [cur?.id])

  async function decideMany(rows: ReviewItem[], state: ReviewItem['state']) {
    if (busy) return
    setBusy(true)
    try { for (const i of rows) await api.cortexDecide(i.id, state, 7) }
    catch { toast('Could not update all selected findings.', 'error') }
    finally { setBusy(false); setBulk(null); bump() }
  }
  async function dismiss(t: CortexTumor) {
    setBusy(true)
    try {
      const result = await api.cortexTumorAct(t.id, { do: 'dismiss' })
      if (result.refused) toast(result.refused, 'error')
      else bump()
    } catch { toast('Could not dismiss this finding.', 'error') }
    finally { setBusy(false) }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || busy || bulk || !cur || useCortex.getState().searchOpen || useStore.getState().modal || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName)) return
      const key = e.key.toLowerCase(), i = shown.indexOf(cur)
      if (key === 'j' || key === 'arrowdown') { e.preventDefault(); setSel(shown[Math.min(shown.length - 1, i + 1)].id) }
      else if (key === 'k' || key === 'arrowup') { e.preventDefault(); setSel(shown[Math.max(0, i - 1)].id) }
      else if (key === 'e' && cur.path) open(cur.path, { edit: true, line: 'line' in cur ? cur.line : undefined })
      else if ('likelihood' in cur) { if (key === 'd') void dismiss(cur) }
      else if (key === 'a') void decideMany([cur], 'accepted')
      else if (key === 's') void decideMany([cur], 'snoozed')
      else if (key === 'd') void decideMany([cur], 'dismissed')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  function row(item: ReviewItem | CortexTumor) {
    return <button key={item.id} id={'review-' + item.id} onClick={() => setSel(item.id)} aria-pressed={cur?.id === item.id} className={cn('block w-full rounded-md px-2 py-2 text-left', cur?.id === item.id ? 'bg-active' : 'hover:bg-hover')}>
      <span className="block break-words text-[13px] leading-snug">{item.title}</span><span className="mt-0.5 block break-words text-[11.5px] text-ink-3">{'likelihood' in item ? item.confidence + ' · ' + item.kind : item.path || (item.group?.length ?? 0) + ' notes'} · {age(item.at)}</span>
    </button>
  }
  if (!items) return <div className="flex h-full items-center justify-center"><Spinner /></div>
  return <div className="flex h-full min-h-0">
    <aside className="flex h-full w-[clamp(280px,24vw,380px)] shrink-0 flex-col border-r border-line">
      <div className="flex items-center justify-between gap-2 px-4 py-3"><h1 className="text-[17px] font-semibold">Review <span className="text-[12px] font-normal text-ink-3">{openItems.length + tumors.length}</span></h1>
        <select aria-label="Filter findings" value={filter} onChange={e => { setFilter(e.target.value); setBulk(null) }} className="max-w-[155px] rounded-md bg-surface px-2 py-1 text-[12px]"><option value="all">All findings</option>{(tumors.length > 0 || filter === 'tumor') && <option value="tumor">Harmful notes</option>}{Object.entries(KIND).filter(([k]) => groups.has(k as ReviewKind) || k === filter).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {suspects.length > 0 && <section><h2 className="px-2 py-2 text-[12px] font-semibold text-bad">Harmful notes · {suspects.length}</h2>{suspects.map(row)}</section>}
        {ordinary.map(([kind, rows]) => <section key={kind} className="mt-2 border-t border-line">
          <div className="flex items-center gap-2 px-2 py-2"><h2 className="flex-1 text-[12px] font-semibold">{KIND[kind].label} <span className="ml-1 text-ink-3">{rows.length}</span></h2>
            {rows.length > 1 && <button disabled={busy} onClick={() => setBulk(kind)} className="text-[11.5px] text-ink-3 hover:text-link">Snooze group</button>}</div>
          {bulk === kind && <div className="mx-2 mb-2 border-l-2 border-link pl-2 text-[12px]"><p>Snooze all {rows.length} findings for 7 days?</p><div className="mt-1 flex gap-3"><button disabled={busy} onClick={() => void decideMany(rows, 'snoozed')} className="text-link">Snooze for 7 days</button><button disabled={busy} onClick={() => setBulk(null)}>Cancel</button></div></div>}
          {rows.map(row)}
        </section>)}
        {!shown.length && <p className="p-2 text-[13px] text-ink-3">No open findings here.</p>}
      </div>
    </aside>
    <main className="min-w-0 flex-1 bg-surface">
      {cur && 'likelihood' in cur ? <div className="mx-auto h-full max-w-[720px] overflow-y-auto px-9 py-7"><p className="text-[12px] text-bad">Harmful note · {cur.confidence} · {cur.kind}</p>
        <h2 className="mt-2 text-[22px] font-semibold">{cur.title}</h2><p className="mt-3 text-[14px] leading-relaxed">{cur.why}</p>
        {cur.evidence.map((e,i) => <div className="mt-4 border-l-2 border-line pl-3 text-[13px]" key={i}><p>{e.text}</p>{e.quote && <blockquote className="mt-1 text-ink-2">{e.quote}</blockquote>}{e.path && <button className="mt-1 text-link" onClick={() => open(e.path!)}>{e.path}</button>}{e.chatId && <button className="mt-1 text-link" onClick={() => { useStore.getState().setView('chat'); void useStore.getState().openChat(e.chatId!) }}>{e.chatTitle || 'Open chat'}</button>}</div>)}
        <div className="mt-6 flex flex-wrap gap-2"><Button variant="primary" onClick={() => open(cur.path)}>Open note</Button><Button onClick={() => open(cur.path, { edit: true })}>Rewrite <Kbd>E</Kbd></Button><Button onClick={() => showInGraph(cur.path)}>Show on the map</Button><Button disabled={busy} onClick={() => void dismiss(cur)}>Dismiss <Kbd>D</Kbd></Button></div>
      </div> : cur ? <Detail key={cur.id} item={cur} index={shown.indexOf(cur) + 1} total={shown.length} onDecide={(i,s) => void decideMany([i],s)} onGraph={() => setTab('graph')} /> : <Empty />}
    </main>
  </div>
}

function Empty() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-10 text-center">
      <CircleCheck className="size-7 text-ok" strokeWidth={1.5} />
      <div className="mt-3 text-[14px] font-medium">Nothing needs a person</div>
      <p className="mt-1 max-w-[380px] text-[12.5px] leading-relaxed text-ink-3">Ensemble checks for conflicting facts, missing sources, stale notes and notes nothing links to. New findings land here.</p>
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
        <span className="shrink-0 whitespace-nowrap">found by {item.by === 'Cortex' ? 'Ensemble' : item.by}, {age(item.at)}</span>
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
      <div className="mt-5 text-[11px] font-medium text-ink-3">What Ensemble suggests</div>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{item.suggest}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
        {item.path ? (
          <Button variant="primary" onClick={() => open(item.path!, { line: item.line })}>Open note</Button>
        ) : (
          <Button variant="primary" onClick={onGraph}>Show on the map</Button>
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
