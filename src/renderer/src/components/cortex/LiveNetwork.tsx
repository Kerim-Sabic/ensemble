import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, ArrowUpRight, BookOpen, Brain, Check, FileText, GitFork, Globe, ListTree, Play, Users } from 'lucide-react'
import { cn } from '@/lib/util'
import { useStore } from '@/store'
import type { AccentKey } from '@shared/types'
import { count, type LivePerson, type LivePhase, type LiveStudy } from '@shared/live-study'
import { Orb } from '../Orb'
import { liveFrame, neighbours, type LiveEdge, type LiveFrame, type LiveNode } from './liveFrame'

export const liveGlyph = { study: Brain, source: BookOpen, line: ListTree, note: FileText, skill: GitFork, agent: Users, group: Users, site: Globe }

const ACCENT: Record<LivePerson['provider'], AccentKey> = { operator: 'blue', claude: 'clay', chatgpt: 'green', gemini: 'blue', grok: 'slate' }
/** An agent as everywhere in Ensemble: its own glass sphere. One that has left the team keeps its provider's colour. */
export function AgentOrb({ person, size, live }: { person: Pick<LivePerson, 'id' | 'provider'>; size: number; live?: boolean }) {
  const account = useStore((s) => s.accounts.find((a) => a.id === person.id))
  return <Orb account={account || { accent: ACCENT[person.provider] }} size={size} live={live} />
}

/** Words that may hold an address: a line ends after / ? or &, never inside a word that fits on a line. */
export function Words({ children }: { children: string }): ReactNode {
  return children.split(/(?<=[/?&])(?![/?&])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)
}

const SAY: Record<LivePhase, string> = {
  starting: 'Getting started', reading: 'Reading', checking: 'A separate model is checking the method', revising: 'The check sent the method back',
  learned: 'The check passed', unchecked: 'Never checked', ended: 'Ended without a checked method',
}

/** A curve that leaves and arrives like a nerve: along its longer side, with a slight bend of its own. */
function curve(a: LiveNode, b: LiveNode, w: number, h: number): string {
  const x1 = (a.x * w) / 100, y1 = (a.y * h) / 100, x2 = (b.x * w) / 100, y2 = (b.y * h) / 100
  const dx = x2 - x1, dy = y2 - y1
  // From one note to another: around the topic, not through its name.
  if (a.kind === 'note' && b.kind === 'note') return Math.abs(dy) > Math.abs(dx) ? `M${x1} ${y1}C${x1 + w * 0.085} ${y1 + dy * 0.2} ${x2 + w * 0.085} ${y2 - dy * 0.2} ${x2} ${y2}` : `M${x1} ${y1}C${x1 + dx * 0.25} ${y1 + h * 0.07} ${x2 - dx * 0.25} ${y2 + h * 0.07} ${x2} ${y2}`
  const bend = (((a.x * 7 + b.y * 13) % 10) / 10 - 0.5) * 0.18
  if (Math.abs(dx) > Math.abs(dy) * 0.55) return `M${x1} ${y1}C${x1 + dx * 0.45} ${y1 + dx * bend} ${x2 - dx * 0.4} ${y2} ${x2} ${y2}`
  return `M${x1} ${y1}C${x1 + dy * bend} ${y1 + dy * 0.45} ${x2} ${y2 - dy * 0.4} ${x2} ${y2}`
}

/** Fresh is settled the first time something is drawn: what was already there when the view opened does not arrive again. */
const Edge = memo(function Edge({ d, kind, fine, bad, firm, dim, hot, fresh, delay }: { d: string; kind: LiveEdge['kind']; fine?: boolean; bad?: boolean; firm?: boolean; dim: boolean; hot: boolean; fresh: boolean; delay: number }) {
  const [born] = useState(fresh)
  const [late] = useState(delay)
  return (
    <g className={cn('live-edge', 'live-edge-' + kind, fine && 'is-fine', bad && 'is-bad', firm && 'is-firm', dim && 'is-dim', hot && 'is-hot', born && 'is-new')} style={{ '--late': late + 'ms' } as CSSProperties}>
      <path d={d} className="live-line" />
      {born && <path d={d} pathLength={1} className="live-signal" />}
    </g>
  )
})

const Neuron = memo(function Neuron({ node, label, chosen, dim, tab, fresh, delay, checking, lead, over, pick }: {
  node: LiveNode; lead?: LivePerson; label: boolean; chosen: boolean; dim: boolean; tab: boolean; fresh: boolean; delay: number; checking: boolean
  over(id: string | null): void; pick(id: string): void
}) {
  const [born] = useState(fresh)
  const [late] = useState(delay)
  const Icon = node.bad ? AlertTriangle : node.kind === 'study' && node.firm ? Check : node.source?.how === 'video' ? Play : node.asked ? ArrowUpRight : liveGlyph[node.kind]
  const said = node.kind === 'study' ? 'Topic' : node.kind === 'agent' ? 'Agent' : node.kind === 'group' ? count(node.size || 0, 'page') + ' of' : node.kind === 'site' ? count(node.size || 0, 'page') + ' from' : node.kind === 'source' ? (node.unopened ? 'Listed source, not seen opened' : node.asked ? 'Requested page, not known to have loaded' : 'Opened source') + (node.n ? ', number ' + node.n + ' on the skill’s list' : '')
    : node.kind === 'line' ? (node.bad ? 'Method, sent back by the check' : node.firm ? 'Method, check passed' : 'Method, proposed') : node.saved ? 'The study’s note' : node.kind === 'note' ? 'Note' : 'Skill'
  return (
    <button type="button" data-live-node={node.id} data-kind={node.kind} tabIndex={tab ? 0 : -1} aria-pressed={chosen} aria-label={said + ': ' + node.label + (node.site && node.site !== node.label ? ', ' + node.site : '')} title={label || node.kind === 'group' ? undefined : node.label}
      style={{ left: node.x + '%', top: node.y + '%', '--late': late + 'ms' } as CSSProperties}
      className={cn('live-dot', 'live-' + node.kind, 'live-at-' + node.side, node.small && 'is-small', node.unopened && 'is-listed', node.asked && 'is-asked', node.quiet && 'is-quiet', node.bad && 'is-bad', node.firm && 'is-firm', node.saved && 'is-saved', dim && 'is-dim', born && 'is-new', checking && 'is-checking')}
      onMouseEnter={() => over(node.id)} onMouseLeave={() => over(null)} onFocus={() => over(node.id)} onBlur={() => over(null)} onClick={() => pick(node.id)}>
      {node.kind !== 'group' && <span className="live-core">{node.kind === 'source' && node.n ? node.n : node.kind === 'agent' && node.person ? <AgentOrb person={node.person} size={24} /> : node.small ? null : <Icon size={node.kind === 'study' ? 24 : 13} strokeWidth={1.8} />}</span>}
      {lead && <span className="live-lead" title={lead.name + ' leads it'}><AgentOrb person={lead} size={20} /></span>}
      {label && <span className="live-label"><span>{node.site && node.site !== node.label && <small>{node.site}</small>}<b><Words>{node.label}</Words></b>{node.size ? <small className="tabular">{count(node.size, 'page')}</small> : null}</span></span>}
    </button>
  )
})

/** The same neurons as they were drawn, when nothing about them changed: a busy study redraws only what is new. */
function useSteady(frame: LiveFrame): LiveFrame {
  const last = useRef(new Map<string, { sig: string; node: LiveNode }>())
  return useMemo(() => {
    const next = new Map<string, { sig: string; node: LiveNode }>()
    const nodes = frame.nodes.map((n) => {
      const sig = [n.x, n.y, n.label, n.n, n.unopened, n.asked, n.size, n.quiet, n.bad, n.firm, n.saved, n.small].join('|')
      const had = last.current.get(n.id)
      const node = had?.sig === sig ? had.node : n
      next.set(n.id, { sig, node })
      return node
    })
    last.current = next
    return { ...frame, nodes }
  }, [frame])
}

export function LiveNetwork({ study, seq, phase, live, selected, select }: { study: LiveStudy; seq: number; phase: LivePhase; live: boolean; selected: string | null; select(id: string | null): void }) {
  const plot = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = plot.current
    if (!el) return
    const read = (): void => setSize((was) => (was && Math.abs(was.w - el.clientWidth) < 1 && Math.abs(was.h - el.clientHeight) < 1 ? was : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const tall = !!size && size.w < 640
  const frame = useSteady(useMemo(() => liveFrame(study, seq, tall ? 'tall' : 'wide'), [study, seq, tall]))
  const [over, setOver] = useState<string | null>(null)

  // What arrived since the last picture eases in, one after the other when several came at once.
  const known = useRef<Set<string> | null>(null)
  const delay = useMemo(() => {
    const out = new Map<string, number>()
    if (!known.current) return out
    let i = 0
    const order = { study: 0, agent: 1, group: 2, site: 2, source: 2, line: 3, skill: 4, note: 5 }
    for (const n of [...frame.nodes].sort((a, b) => a.born - b.born || order[a.kind] - order[b.kind] || a.y - b.y)) if (!known.current.has(n.id)) out.set(n.id, Math.min(1100, i++ * 85))
    return out
  }, [frame])
  useEffect(() => {
    if (size) known.current = new Set(frame.nodes.map((n) => n.id))
  }, [frame, size])

  const near = over || selected
  const hot = useMemo(() => (near && near !== 'study' && frame.nodes.some((n) => n.id === near) ? new Set([near, ...neighbours(frame, near).map((n) => n.id)]) : null), [frame, near])
  const group = frame.nodes.find((n) => n.id === near && n.members)
  const touches = (e: LiveEdge): boolean => (group ? !!hot?.has(e.b.id) && group.members!.includes(e.b.id) && (e.kind === 'opened' || e.kind === 'asked') : e.a.id === near || e.b.id === near)
  const lead = study.people.find((p) => p.id === study.lead)
  const sources = frame.nodes.filter((n) => n.kind === 'source')
  const newest = new Set([...sources].sort((a, b) => b.born - a.born).slice(0, tall ? 1 : 2).map((n) => n.id))
  const roomy = sources.length <= (tall ? 8 : 11)
  const labelled = (n: LiveNode): boolean => {
    if (n.kind === 'source') return n.id === near || (!!hot?.has(n.id) && hot.size < 10 && !n.small) || (!hot && !n.small && roomy) || (!hot && !roomy && live && newest.has(n.id) && !n.small)
    if (n.small) return n.id === near
    return true
  }

  const byId = new Map(frame.nodes.map((n) => [n.id, n]))
  const active = selected && byId.has(selected) ? selected : 'study'
  const onKey = (e: KeyboardEvent): void => {
    const from = byId.get((e.target as HTMLElement).dataset.liveNode || '')
    if (!from) return
    if (e.key === 'Escape') { select(null); return }
    const go = e.key === 'ArrowRight' ? [1, 0] : e.key === 'ArrowLeft' ? [-1, 0] : e.key === 'ArrowDown' ? [0, 1] : e.key === 'ArrowUp' ? [0, -1] : null
    let to: LiveNode | undefined
    if (e.key === 'Home') to = byId.get('study')
    else if (go && size) {
      let best = Infinity
      for (const n of frame.nodes) {
        const dx = ((n.x - from.x) * size.w) / 100, dy = ((n.y - from.y) * size.h) / 100
        const along = dx * go[0] + dy * go[1], off = Math.abs(dx * go[1]) + Math.abs(dy * go[0])
        if (along <= 2 || off > along * 2.2) continue
        if (along + off * 2 < best) { best = along + off * 2; to = n }
      }
    }
    if (!to) return
    e.preventDefault()
    plot.current?.querySelector<HTMLElement>(`[data-live-node="${CSS.escape(to.id)}"]`)?.focus()
    select(to.id)
  }

  const bad = frame.nodes.filter((n) => n.bad).length + frame.hidden.badLines
  const more = [
    frame.hidden.sources && `${frame.hidden.sources} more sources`,
    frame.hidden.sites > 0 && `${count(frame.hidden.sites, frame.nodes.some((n) => n.kind === 'site') ? 'more site' : 'site')}`,
    frame.hidden.lines && `${frame.hidden.lines} more ${frame.hidden.lines === 1 ? 'line' : 'lines'}${frame.hidden.badLines ? `, ${frame.hidden.badLines} sent back` : ''}`,
    frame.hidden.links && `${frame.hidden.links} more connections`,
    frame.hidden.agents && `${frame.hidden.agents} more agents`,
  ].filter(Boolean)
  return (
    <div className="live-canvas" data-live-network data-phase={phase} data-live={live || undefined} data-busy={!roomy || undefined}>
      <div ref={plot} className={cn('live-plot', tall && 'is-tall')} role="group" aria-label="The study as a network. Arrow keys move between neurons, Enter shows the evidence." onKeyDown={onKey}>
        {size && (
          <svg aria-hidden="true" width={size.w} height={size.h} className="pointer-events-none absolute inset-0">
            {frame.edges.map((e) => (
              <Edge key={e.id} d={curve(e.a, e.b, size.w, size.h)} kind={e.kind} fine={e.fine} bad={e.bad} firm={e.firm} hot={!!hot && touches(e)} dim={!!hot && !touches(e)}
                fresh={!!known.current} delay={Math.max(delay.get(e.a.id) || 0, delay.get(e.b.id) || 0)} />
            ))}
          </svg>
        )}
        {size && frame.nodes.map((n) => (
          <Neuron key={n.id} node={n} lead={n.kind === 'study' ? lead : undefined} label={labelled(n)} chosen={n.id === selected} tab={n.id === active} dim={!!hot && !hot.has(n.id)} fresh={delay.has(n.id)} delay={delay.get(n.id) || 0}
            checking={n.kind === 'line' && phase === 'checking' && live} over={setOver} pick={select} />
        ))}
        {bad > 0 && <div className="live-verdict" data-live-verdict>Sent back by the check · {bad} {bad === 1 ? 'line' : 'lines'}</div>}
        {frame.check && !frame.check.ok && !bad && <div className="live-verdict" data-live-verdict>Sent back by the check</div>}
      </div>
      <div className="live-foot">
        <span className="flex min-w-0 items-center gap-2" data-live-phase>
          {live && <i className={cn('live-pulse', phase === 'revising' && 'is-bad')} aria-hidden />}
          <span className="truncate">{SAY[phase]}</span>
        </span>
        <span className="live-keys" aria-hidden="true">
          {(!frame.nodes.some((n) => n.asked) || frame.nodes.some((n) => n.kind === 'source' && !n.asked && !n.unopened)) && <span><i className="live-key live-source" />Opened</span>}
          {frame.nodes.some((n) => n.asked) && <span title="The program said it went to the page, but not whether the page loaded."><i className="live-key live-source is-asked" />Requested, not confirmed</span>}
          {frame.nodes.some((n) => n.unopened) && <span><i className="live-key live-source is-listed" />Listed, not opened</span>}
          {frame.draft && <span><i className="live-key live-line-key" />Method</span>}
          {frame.nodes.some((n) => n.link) && <span><i className="live-key live-note" />In your library</span>}
        </span>
        {more.length > 0 && <span className="text-ink-3" data-live-more>{more.join(' · ')}</span>}
      </div>
    </div>
  )
}
