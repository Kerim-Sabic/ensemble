import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronRight, FileText, LibraryBig, Network, Pause, RotateCcw, Undo2, X } from 'lucide-react'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { blindSpots, count, eventText, hostOf, latestDrafts, pageCounts, pagesOf, pagesText, phaseAt, running, sourceLabel, standing, summary, type LiveEvent, type LiveStudy } from '@shared/live-study'
import { skillTitle } from '@shared/study-map'
import { Button, IconButton, Spinner } from '../ui'
import { useCortex } from './cortexStore'
import { AgentOrb, LiveNetwork, Words, liveGlyph } from './LiveNetwork'
import { liveFrame, neighbours, type LiveNode } from './liveFrame'
import './live-study.css'

const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
const time = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The record of a study: pushed while it runs, read once otherwise. */
function useRecord(id: string): LiveStudy | null | undefined {
  const record = useStore((s) => s.studyRecords[id])
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    setMissing(false)
    if (useStore.getState().studyRecords[id]) return
    let alive = true
    void api.liveStudy(id).then((r) => {
      if (!alive) return
      if (!r) setMissing(true)
      // A newer one may have arrived while this was on its way.
      else useStore.setState((s) => (s.studyRecords[id] ? s : { studyRecords: { ...s.studyRecords, [id]: r } }))
    }, () => alive && setMissing(true))
    return () => { alive = false }
  }, [id])
  return record || (missing ? null : undefined)
}

export function LiveStudyView({ id, back }: { id: string; back(): void }) {
  const study = useRecord(id)
  if (study === undefined) return <div className="p-8"><Spinner /></div>
  if (!study) return <div className="p-8 text-[13px] text-ink-2">This study is no longer here. <Button size="sm" onClick={back}>All studies</Button></div>
  return <Watching key={study.id} study={study} back={back} />
}

function Watching({ study, back }: { study: LiveStudy; back(): void }) {
  const live = running(study)
  const [selected, select] = useState<string | null>(null)
  // Null: as it stands now. A number: watched again, up to that event of the real order.
  const [at, setAt] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const events = study.events
  const replaying = at !== null
  const seq = replaying ? events[at]?.seq ?? 0 : study.seq
  const phase = phaseAt(study, seq)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [live])
  useEffect(() => {
    if (!playing || at === null) return
    if (at >= events.length - 1) { setPlaying(false); setAt(null); return }
    // The real pauses, shortened: a long read is still longer than a quick one, and a long study still fits in under a minute.
    const pace = Math.min(1, 90 / events.length)
    const gap = Math.min(1500, Math.max(320, (events[at + 1].at - events[at].at) / 5)) * pace
    const t = setTimeout(() => setAt(at + 1), gap)
    return () => clearTimeout(t)
  }, [playing, at, events])
  const again = (): void => {
    if (playing) { setPlaying(false); return }
    select(null)
    if (at === null || at >= events.length - 1) setAt(0)
    setPlaying(true)
  }
  const stop = (): void => { setPlaying(false); setAt(null) }

  const frame = useMemo(() => liveFrame(study, seq), [study, seq])
  const node = selected ? frame.nodes.find((n) => n.id === selected) || listedNode(study, frame.draft, selected, seq) : undefined
  useEffect(() => { if (selected && !node) select(null) }, [selected, node])

  const pages = pageCounts(study, seq)
  const named = !replaying && study.state === 'finished' ? summary(study).learned : undefined
  const people = study.people.filter((p) => p.seq <= seq).length
  const state = replaying ? 'Watching again' : study.state === 'running' ? 'Learning now' : study.state === 'waiting' ? 'Paused' : study.state === 'finished' ? 'Learned' : study.state === 'stopped' ? 'Stopped' : 'Not learned'
  const span = replaying ? (events[at]?.at ?? study.startedAt) - study.startedAt : (live ? now : study.endedAt || study.startedAt) - study.startedAt
  const side = useClear(node?.id)
  const lists = frame.nodes.length + frame.hidden.sources + frame.hidden.lines + frame.hidden.links

  return (
    <div className="live-study" data-live-study={study.state} data-replay={replaying || undefined}>
      <header className="live-head">
        <IconButton label="All studies" onClick={back}><ArrowLeft size={16} /></IconButton>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] leading-tight font-semibold tracking-tight" title={named ? undefined : study.topic}>
            <span data-live-state className={cn('live-state', live && !replaying && 'is-live', study.state === 'finished' && !replaying && 'is-ok')}>{state}:</span> {named ? named.join(', ') : study.topic}
          </h2>
          <p className="tabular mt-0.5 truncate text-[12px] text-ink-3" data-live-counts>
            {named && `Asked for as “${study.topic}” · `}{pagesText(pages)} · {count(people, 'agent')} · {clock(span)}
          </p>
        </div>
        {!live && <div className="live-replay">
          <Button size="sm" variant="soft" data-live-again onClick={again}>{playing ? <Pause size={14} /> : <RotateCcw size={14} />}{playing ? 'Pause' : replaying ? 'Carry on' : 'Watch again'}</Button>
          {replaying && <>
            <input type="range" min={0} max={events.length - 1} value={at} aria-label="Moment in the study" aria-valuetext={eventText(study, events[at])} onChange={(e) => { setPlaying(false); setAt(Number(e.target.value)) }} />
            <Button size="sm" variant="ghost" onClick={stop}>End</Button>
          </>}
        </div>}
      </header>
      <Announce study={study} seq={seq} live={live} />
      <div className="live-grid">
        <div className="live-main">
          <LiveNetwork study={study} seq={seq} phase={phase} live={live} selected={selected} select={select} />
        </div>
        <aside ref={side.ref} data-at={side.at} className={cn('live-side', node && 'has-node')}>
          {node ? <Evidence study={study} node={node} seq={seq} around={neighbours(frame, node.id)} select={select} /> : <>
            {!replaying && <Outcome study={study} />}
            <Timeline study={study} seq={seq} at={replaying ? at : null} live={live} select={select} known={(ref) => frame.nodes.some((n) => n.id === ref)} />
          </>}
        </aside>
      </div>
      {lists > 1 && <Lists study={study} seq={seq} select={select} />}
    </div>
  )
}

/**
 * In a narrow window the evidence lies over the picture. It takes the half its neuron is not in, and the picture is
 * scrolled when that is not enough: what is described stays in sight. In a wide one it has its own column.
 */
function useClear(id: string | undefined): { ref: React.RefObject<HTMLElement | null>; at: 'top' | 'bottom' } {
  const ref = useRef<HTMLElement>(null)
  const [at, setAt] = useState<'top' | 'bottom'>('bottom')
  const spot = (): { host: HTMLElement; dot: DOMRect; view: DOMRect } | null => {
    const host = ref.current?.closest<HTMLElement>('.live-study')
    const el = id && host?.querySelector<HTMLElement>(`[data-live-node="${CSS.escape(id)}"]`)
    return host && el ? { host, dot: el.getBoundingClientRect(), view: host.getBoundingClientRect() } : null
  }
  useLayoutEffect(() => {
    const s = spot()
    if (s) setAt((s.dot.top + s.dot.bottom) / 2 > (s.view.top + s.view.bottom) / 2 ? 'top' : 'bottom')
  }, [id])
  useLayoutEffect(() => {
    const s = spot()
    const card = ref.current?.querySelector('.live-card')?.getBoundingClientRect()
    if (!s || !card || getComputedStyle(ref.current!).position !== 'sticky') return
    const room = at === 'top' ? [card.bottom + 14, s.view.bottom - 60] : [s.view.top + 14, card.top - 60]
    if (s.dot.top < room[0]) s.host.scrollTop -= room[0] - s.dot.top
    else if (s.dot.bottom > room[1]) s.host.scrollTop += s.dot.bottom - room[1]
  }, [id, at])
  return { ref, at }
}

/** Something in the lists that has no place in the picture still has its evidence. */
function listedNode(study: LiveStudy, draft: ReturnType<typeof liveFrame>['draft'], id: string, seq: number): LiveNode | undefined {
  const base = { id, x: 0, y: 0, side: 'below' as const, born: 0 }
  const source = study.sources.find((s) => s.id === id && s.seq <= seq)
  if (source) return { ...base, kind: 'source', label: sourceLabel(source), source, unopened: standing(source, seq) === 'listed', asked: standing(source, seq) === 'requested' }
  const line = draft?.lines.find((l) => l.id === id)
  if (line) return { ...base, kind: 'line', label: line.text, line, bad: !!line.bad && !!draft?.check && !draft.check.ok && draft.check.seq <= seq, firm: !!draft?.check?.ok && draft.check.seq <= seq }
  const link = study.links.find((l) => l.id === id && l.seq <= seq)
  return link && { ...base, kind: link.kind, label: link.title, link, saved: link.why === 'saved' }
}

/** Said to a screen reader when the study turns a corner, and at most every few seconds while it only reads. */
function Announce({ study, seq, live }: { study: LiveStudy; seq: number; live: boolean }) {
  const [words, say] = useState('')
  const last = useRef({ at: 0, seq })
  useEffect(() => {
    if (seq <= last.current.seq) { last.current.seq = seq; return }
    const fresh = study.events.filter((e) => e.seq > last.current.seq && e.seq <= seq)
    const big = fresh.filter((e) => /^(?:join|propose|check|saved|unsaved|end|pause|resume)$/.test(e.kind))
    const reads = fresh.filter((e) => e.kind === 'open' || e.kind === 'request').length
    last.current.seq = seq
    if (big.length) say(big.map((e) => eventText(study, e)).join('. '))
    else if (reads && live && Date.now() - last.current.at > 8000) { last.current.at = Date.now(); say(pagesText(pageCounts(study))) }
  }, [study, seq, live])
  return <div role="status" aria-live="polite" className="sr-only">{words}</div>
}

// ───────────── what happened, in order ─────────────

const TONE: Partial<Record<LiveEvent['kind'], string>> = { open: 'source', request: 'asked', propose: 'line', join: 'agent', start: 'study', link: 'note', read: 'note', saved: 'note', missed: 'none', search: 'none', unnamed: 'none' }

/** One moment. A busy study adds many: the ones already there are not drawn again. */
const Row = memo(function Row({ text, tone, at, from, fresh, target, select }: { text: string; tone: string; at: number; from: number; fresh: boolean; target: string | null; select(id: string): void }) {
  const body = <>
    <i className={cn('live-mark', tone)} aria-hidden />
    <span className="min-w-0 flex-1 [overflow-wrap:break-word]"><Words>{text}</Words></span>
    <time className="tabular shrink-0 text-ink-3" title={time(at)} dateTime={new Date(at).toISOString()}>{clock(at - from)}</time>
  </>
  return <li className={cn(fresh && 'is-new')}>{target ? <button type="button" onClick={() => select(target)}>{body}</button> : <div>{body}</div>}</li>
})

function Timeline({ study, seq, at, live, select, known }: { study: LiveStudy; seq: number; at: number | null; live: boolean; select(id: string): void; known(ref: string): boolean }) {
  const shown = useMemo(() => study.events.filter((e) => e.seq <= seq).reverse(), [study, seq])
  const [first] = useState(study.seq)
  return (
    <section className="live-timeline" aria-label="What happened, newest first">
      <h3 className="live-side-title">{live ? 'Happening now' : at !== null ? 'As it happened' : 'What happened'}</h3>
      <ol>
        {shown.map((e) => {
          const target = e.ref && known(e.ref) ? e.ref : e.kind === 'join' && e.by && known('a:' + e.by) ? 'a:' + e.by : null
          return <Row key={e.seq} text={eventText(study, e)} at={e.at} from={study.startedAt} fresh={e.seq > first} target={target} select={select}
            tone={'live-' + (TONE[e.kind] || 'none') + (e.kind === 'check' ? (e.text === 'passed' ? ' is-ok' : ' is-bad') : '')} />
        })}
      </ol>
      {study.over.events > 0 && <p className="px-2 pt-2 text-[12px] text-ink-3">{study.over.events} more small steps happened and are not listed.</p>}
      {blindSpots(study).map((b) => <p key={b} className="px-2 pt-2 text-[12px] leading-relaxed text-ink-3">{b}</p>)}
    </section>
  )
}

// ───────────── how it ended ─────────────

function Outcome({ study }: { study: LiveStudy }) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const note = [...study.notes].reverse().find((n) => !n.undone)
  const good = study.drafts.filter((d) => d.check?.ok && !d.aside)
  const last = latestDrafts(study).pop()
  const live = running(study)
  const act = async (what: () => Promise<{ ok: boolean; error?: string }>): Promise<void> => {
    setBusy(true)
    setIssue('')
    try {
      const r = await what()
      if (!r.ok) setIssue(r.error || 'That did not work.')
      useCortex.getState().bump()
    } catch {
      setIssue('That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }
  if (live && !good.length) {
    // The one thing worth a card while it runs: what the check said, while the team is putting it right.
    if (!last?.check || last.check.ok) return null
    return <section className="live-card is-bad" data-live-outcome="revising"><h3>Sent back by the check</h3><p>{last.check.said}</p>{last.check.fix.map((f, i) => <p key={i} className="text-ink-3">{f}</p>)}</section>
  }
  if (!good.length) {
    return <section className="live-card" data-live-outcome={study.state}>
      <h3>{study.state === 'stopped' ? 'Stopped' : 'Not learned'}</h3>
      <p>{study.why}</p>
      {last?.check && !last.check.ok && <p className="text-ink-3">{last.check.said}</p>}
      {study.cut && <p className="text-ink-3">Continue the chat to carry it on.</p>}
    </section>
  }
  const names = [...new Set(good.map((d) => d.name))]
  const check = good[good.length - 1].check!
  return (
    <section className="live-card is-ok" data-live-outcome="learned">
      <h3><Check size={15} /> Learned</h3>
      {study.why && <p>{study.why}</p>}
      <p>{check.said}</p>
      <p className="text-ink-3">{check.by} · read the method, not the pages.</p>
      {note && <p className="live-note-line"><FileText size={14} /><span className="min-w-0 [overflow-wrap:anywhere]">Saved in Cortex as <strong>{note.path.replace(/\.md$/i, '')}</strong></span></p>}
      {!note && study.offer === 'library' && <p>There is no library yet. Ensemble can make one, a folder of plain notes in your Documents, and the team keeps notes there from then on.</p>}
      {!note && study.offer === 'save' && study.events.some((e) => e.kind === 'unsaved') && <p>{[...study.events].reverse().find((e) => e.kind === 'unsaved')?.text}</p>}
      {issue && <p role="alert" className="text-bad">{issue}</p>}
      <div className="flex flex-wrap gap-1.5 pt-1">
        {note && <>
          <Button size="sm" variant="primary" data-live-open-note onClick={() => useCortex.getState().open(note.path)}>Open note</Button>
          <Button size="sm" data-live-graph onClick={() => useCortex.getState().showInGraph(note.path)}><Network size={14} />Show in graph</Button>
          {note.made && <Button size="sm" variant="ghost" data-live-undo disabled={busy} title="Removes this note, if it is unchanged. The skill stays." onClick={() => void act(() => api.liveStudyUndo(study.id))}><Undo2 size={14} />Undo</Button>}
        </>}
        {!note && study.offer === 'save' && <Button size="sm" variant="primary" data-live-save disabled={busy} onClick={() => void act(() => api.liveStudySave(study.id))}><FileText size={14} />Save as a note</Button>}
        {!note && study.offer === 'library' && <Button size="sm" variant="primary" data-live-library disabled={busy} onClick={() => void act(() => api.liveStudySave(study.id, true))}><LibraryBig size={14} />Make a library and save</Button>}
        {!live && names.map((n) => <Button key={n} size="sm" variant={note || study.offer ? 'ghost' : 'primary'} data-live-map={n} onClick={() => useCortex.getState().study(n)}>{names.length > 1 ? skillTitle(n) : 'See the finished map'}<ArrowRight size={14} /></Button>)}
      </div>
    </section>
  )
}

// ───────────── the evidence behind a neuron ─────────────

function Evidence({ study, node, seq, around, select }: { study: LiveStudy; node: LiveNode; seq: number; around: LiveNode[]; select(id: string | null): void }) {
  const Icon = node.asked ? ArrowUpRight : liveGlyph[node.kind]
  const name = (id?: string): string => study.people.find((p) => p.id === id)?.name || 'An agent'
  const s = node.source
  const body: ReactNode[] = []
  let title = ''
  const agent = node.person
  const draft = latestDrafts(study, seq).pop()
  if (node.kind === 'study') {
    title = 'The study'
    body.push(<p key="a">Asked for at {time(study.startedAt)}. {name(study.lead)} leads it.</p>)
    if (draft) body.push(<p key="b">{draft.description}</p>)
    body.push(...blindSpots(study).map((b) => <p key={b} className="text-ink-3">{b}</p>))
  } else if (agent) {
    title = agent.id === study.lead ? 'Leads the study' : 'Agent'
    const sites = new Map<string, number>()
    for (const x of study.sources) if (standing(x, seq) !== 'listed' && (x.by.includes(agent.id) || x.asked?.includes(agent.id))) sites.set(hostOf(x.url), (sites.get(hostOf(x.url)) || 0) + 1)
    if (agent.angle) body.push(<p key="a">{agent.angle}</p>)
    body.push(<p key="b" className="text-ink-3">{count(agent.searches, 'search', 'searches')} · {pagesText(pagesOf(study, agent.id))}</p>)
    if (sites.size > 1) body.push(<ul key="s" className="live-sites">{[...sites].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([site, n]) => <li key={site}><span>{site}</span><span className="tabular">{n}</span></li>)}{sites.size > 8 && <li><span>{count(sites.size - 8, 'more site')}</span></li>}</ul>)
  } else if (node.kind === 'site') {
    title = 'Site'
    body.push(<p key="a" className="text-ink-3">{count(node.size || 0, 'page')} of this study {node.size === 1 ? 'is' : 'are'} from here.</p>)
  } else if (s) {
    title = node.unopened ? 'Listed, not opened' : node.asked ? 'Requested page' : s.how === 'video' ? 'Sampled video' : 'Opened source'
    if (s.url) body.push(<p key="u" className="selectable text-[12px] text-ink-3 [overflow-wrap:break-word]"><Words>{s.url}</Words></p>)
    if (s.own) body.push(<p key="w">It was open in your own browser, so only the site is kept.</p>)
    else if (s.mark) body.push(<p key="w" className="text-ink-3">Part of this address could be private and is not kept.</p>)
    if (node.unopened) body.push(<p key="a">The skill lists this source. Nobody was seen opening it in this study.</p>)
    else if (node.asked) {
      const first = study.events.find((e) => e.seq === s.requested)
      body.push(<p key="b">{(s.asked || []).map(name).join(', ')} asked for this page{first ? ` at ${time(first.at)}` : ''}. The program does not say whether it loaded, so it is not counted as opened.</p>)
    } else {
      const first = study.events.find((e) => e.seq === s.opened)
      const others = s.by.slice(1).map(name)
      body.push(<p key="b">{s.how === 'video' ? 'Sampled' : 'Opened'} by {name(s.by[0])}{first ? ` at ${time(first.at)}` : ''}{others.length ? `, and by ${others.join(', ')}` : ''}.{s.asked?.length ? ` Also requested by ${s.asked.map(name).join(', ')}.` : ''}</p>)
      body.push(<p key="c" className="text-ink-3">{s.how === 'video'
        ? `Muted · ${first?.text || 'Caption status unknown'}${s.opens > 1 ? ' on the first sample' : ''}. Only still frames were sampled. Motion between them and sound were not checked.`
        : 'Opened does not mean checked: nobody confirmed what the page says.'}</p>)
    }
    if (s.url && !s.mark) body.push(<Button key="o" size="sm" onClick={() => void api.openExternal(s.url!)}>Open {hostOf(s.url)}<ArrowUpRight size={13} /></Button>)
  } else if (node.line) {
    title = node.bad ? 'Sent back by the check' : node.firm ? 'Method' : 'Method, proposed'
    if (node.bad && draft?.check) body.push(...(draft.check.fix.length ? draft.check.fix : [draft.check.said]).map((f, i) => <p key={'f' + i} className="text-bad">{f}</p>))
    body.push(<p key="a" className="text-ink-3">{node.line.section} · line {node.line.line}{node.line.refs.length ? '' : ' · cites no source'}</p>)
  } else if (node.link) {
    const l = node.link
    title = node.saved ? 'The study’s note' : l.kind === 'note' ? 'Note' : 'Skill'
    if (l.why === 'saved') body.push(<p key="s">Written to your library when the check passed. It never replaces a note.</p>)
    if (l.why === 'read') body.push(<p key="a">{name(l.by)} read it for this study.</p>)
    if (l.sources?.length) body.push(<p key="b">It cites {l.sources.length === 1 ? 'a source' : `${l.sources.length} sources`} this skill lists, by the same address.</p>)
    body.push(<div key="o" className="flex flex-wrap gap-1.5">{l.kind === 'note'
      ? <><Button size="sm" onClick={() => useCortex.getState().open(l.ref)}>Open note<ArrowRight size={13} /></Button><Button size="sm" variant="ghost" onClick={() => useCortex.getState().showInGraph(l.ref)}><Network size={14} />Show in graph</Button></>
      : <Button size="sm" onClick={() => useCortex.getState().study(l.ref)}>Open study<ArrowRight size={13} /></Button>}</div>)
  }
  return (
    <section key={node.id} className={cn('live-card live-evidence', 'live-' + node.kind, node.asked && 'live-asked', node.bad && 'is-bad')} data-live-evidence={node.id}>
      <h3>{agent ? <AgentOrb person={agent} size={26} /> : <span className="live-evidence-icon"><Icon size={14} /></span>}<span className="flex-1">{title}</span><IconButton label="Back to what happened" onClick={() => select(null)}><X size={14} /></IconButton></h3>
      <p className="text-[14px] leading-snug font-medium text-ink [overflow-wrap:break-word]"><Words>{node.label}</Words></p>
      {body}
      {around.length > 0 && <div className="live-around">
        <h4>Connected to · {around.length}</h4>
        {around.slice(0, 60).map((n) => {
          const Mark = n.asked ? ArrowUpRight : liveGlyph[n.kind]
          return <button key={n.id} type="button" onClick={() => select(n.id)}>{n.person ? <span className="mt-px flex shrink-0"><AgentOrb person={n.person} size={14} /></span> : <Mark size={13} className="mt-0.5 shrink-0 text-ink-3" />}<span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:break-word]">{n.label}</span><ChevronRight size={13} className="mt-0.5 shrink-0 text-ink-3" /></button>
        })}
      </div>}
    </section>
  )
}

/** Everything in the picture, and what has no room in it, as plain lists. */
function Lists({ study, seq, select }: { study: LiveStudy; seq: number; select(id: string): void }) {
  const [open, setOpen] = useState<string[]>([])
  const draft = latestDrafts(study, seq).pop()
  const frame = useMemo(() => liveFrame(study, seq), [study, seq])
  const drawn = new Map(frame.nodes.filter((n) => n.line).map((n) => [n.line, n.id]))
  const listed = new Set(draft?.listed.map((l) => l.source))
  const sources = study.sources.filter((s) => s.seq <= seq && (standing(s, seq) !== 'listed' || listed.has(s.id)))
  const groups: [string, { id: string; text: string; note?: string }[]][] = [
    ['Sources', sources.map((s) => ({ id: s.id, text: sourceLabel(s), note: standing(s, seq) === 'opened' ? hostOf(s.url) : standing(s, seq) === 'requested' ? 'requested' : 'listed, not opened' }))],
    ['Method', (draft?.lines || []).map((l) => ({ id: drawn.get(l) || l.id, text: l.text, note: l.section }))],
    ['In your library', study.links.filter((l) => l.seq <= seq && !(l.gone && l.gone <= seq)).map((l) => ({ id: l.id, text: l.title, note: l.kind }))],
  ]
  return (
    <div className="live-lists" data-live-lists>
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <details key={title} open={open.includes(title)} onToggle={(e) => { const on = e.currentTarget.open; setOpen((was) => (on ? [...new Set([...was, title])] : was.filter((x) => x !== title))) }}>
          <summary>{title} · {list.length}</summary>
          <ul>{open.includes(title) && list.map((x) => <li key={x.id}><button type="button" onClick={() => select(x.id)}><span className="min-w-0 flex-1 [overflow-wrap:break-word]">{x.text}</span>{x.note && <span className="shrink-0 text-ink-3">{x.note}</span>}</button></li>)}</ul>
        </details>
      ))}
    </div>
  )
}
