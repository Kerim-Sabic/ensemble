// The team on a stage: the lead, everyone at work under whoever brought them in, and the lines work
// travels along. Every card, line and light stands for something in the chat's own record.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, CornerDownRight } from 'lucide-react'
import type { Account, Task } from '@shared/types'
import type { BeatKind } from '@/lib/teamflow'
import { ACCENT, accentVars, cn, duration } from '@/lib/util'
import { plain } from '../auto/plain'
import { OrbStack } from '../Orb'
import { LABEL, RANK, isFinished, type Status } from './model'
import { castOf, lengthOf, pathOf, placeOf, planStage, settleIn, wayBetween, type Box, type CardBox, type PanelBox, type Plan, type Size } from './place'
import { useSaid, type Fact } from './facts'
import { Ball, Hover, Since, StatusMark, TONE, speak } from './parts'

/** One thing on its way from someone to someone, for the moment it takes to get there. */
export interface Packet {
  id: string
  from: string
  to: string
  kind: BeatKind
  failed?: boolean
}

interface Ping {
  key: string
  color: string
  after: number
}

const QUIET: Fact = { id: '', status: 'free', now: '', task: '', taskId: '', brief: '', model: '', since: 0, took: 0, carries: 0, carriesBusy: 0, trouble: '' }
const BUSY = (s: Status): boolean => s === 'working' || s === 'needs'
const at = (b: Box): CSSProperties => ({ transform: `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px)`, width: Math.round(b.w), height: Math.round(b.h) })

function PingLight({ ping }: { ping?: Ping }) {
  return ping ? <span key={ping.key} aria-hidden className="ts-ping" style={{ '--ping': ping.color, '--after': `${ping.after}ms` } as CSSProperties} /> : null
}

/** What it is doing now. A new line comes in softly, so a change is noticed without a flash. */
function Now({ fact, className }: { fact: Fact; className?: string }) {
  return (
    <span key={fact.now} title={fact.now} className={cn('ts-said', className, TONE[fact.status] || (fact.status === 'working' ? 'text-ink' : 'text-ink-3'), fact.status === 'needs' && 'font-medium')}>
      {fact.now}
    </span>
  )
}

/** The last sentence or two an agent wrote. */
const lately = (text: string): string => {
  const parts = plain(text).split(/(?<=[.!?])\s+/)
  return parts.slice(text.length >= 420 && parts.length > 2 ? 1 : 0).slice(-3).join(' ')
}

function ReviewButton({ name, onClick, className }: { name: string; onClick(): void; className?: string }) {
  return (
    <button onClick={onClick} aria-label={`Review what ${name} asks`} className={cn('relative z-[2] flex h-7 shrink-0 items-center gap-1 rounded-[8px] bg-[#f0ad3a] pr-2 pl-2.5 text-[12px] font-semibold text-[#2a1b02] shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[filter] hover:brightness-110', className)}>
      Review <ChevronRight className="size-3.5" strokeWidth={2.4} />
    </button>
  )
}

interface NodeProps {
  chatId: string
  account: Account
  fact: Fact
  ping?: Ping
  stop: boolean
  fresh: boolean
  seen: boolean
  onOpen(id: string): void
  onPoint(id: string | null): void
}

const hit = (p: NodeProps, by?: string, lead = false): ReactNode => (
  <Hover chatId={p.chatId} account={p.account} fact={p.fact} lead={lead}>
    <button
      data-agent-card={p.account.id}
      data-team-stop={p.account.id}
      tabIndex={p.stop ? 0 : -1}
      aria-label={speak(p.account, p.fact, lead, by)}
      onClick={() => p.onOpen(p.account.id)}
      onPointerEnter={() => p.onPoint(p.account.id)}
      onPointerLeave={() => p.onPoint(null)}
      onFocus={() => p.onPoint(p.account.id)}
      onBlur={() => p.onPoint(null)}
      className="ts-hit"
    />
  </Hover>
)

const Lead = memo(function Lead(p: NodeProps & { box: Box; size: Size; latest: string }) {
  const { account, fact, box, size } = p
  const said = lately(useSaid(p.chatId, account.id, size !== 'group'))
  const ball = size === 'group' ? 56 : 72
  return (
    <div className="ts-node" style={at(box)} data-stage-box={account.id}>
      <div className="ts-card flex items-center gap-5 px-6" data-lead data-needs={fact.status === 'needs' || undefined} style={accentVars(account.accent)}>
        {hit(p, undefined, true)}
        <Ball account={account} size={ball} live={fact.status === 'working' && p.seen} calm={fact.status === 'off'} />
        <span className="min-w-0 flex-1" data-fit="lead">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-[17px] font-semibold tracking-[-0.015em]">{account.name}</span>
            <span className="shrink-0 text-[12px] text-ink-3">Lead</span>
            <span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-ink-3">{fact.model}</span>
          </span>
          <span className="mt-0.5 flex items-baseline gap-2 text-[14px] leading-[20px]">
            <Now fact={fact} className="min-w-0 flex-1 truncate" />
            {fact.since > 0 && <Since at={fact.since} className="text-[12px] text-ink-3" />}
          </span>
          {size !== 'group' && said && <span className="mt-1 line-clamp-2 text-[12px] leading-[17px] text-ink-3">{said}</span>}
          {(size === 'group' || !said) && p.latest && <span className="mt-1 block truncate text-[12px] leading-[17px] text-ink-3">{p.latest}</span>}
        </span>
        <PingLight ping={p.ping} />
      </div>
    </div>
  )
})

const AgentCard = memo(function AgentCard(p: NodeProps & { box: CardBox; size: Size; by?: string }) {
  const { account, fact, box, size } = p
  const kid = box.kind === 'kid'
  const large = size === 'large' && !kid
  const said = lately(useSaid(p.chatId, account.id, large))
  const calm = !BUSY(fact.status) && fact.status !== 'problem'
  const time = fact.status === 'needs' ? <ReviewButton name={account.name} onClick={() => p.onOpen(account.id)} className="-my-1 !h-6" /> : fact.since > 0 ? <Since at={fact.since} className="text-[11.5px] text-ink-3" /> : fact.status === 'done' ? <Check aria-hidden className="size-3.5 shrink-0 text-ok" strokeWidth={2.6} /> : fact.status === 'queued' || fact.status === 'problem' ? <StatusMark status={fact.status} /> : null
  return (
    <div className="ts-node" style={at(box)} data-stage-box={account.id}>
      <div className={cn('ts-card', p.fresh && 'ts-in', kid && '!rounded-[13px]')} data-calm={calm || undefined} data-needs={fact.status === 'needs' || undefined} style={accentVars(account.accent)}>
        {hit(p, p.by)}
        {kid ? (
          <div className="flex h-full items-center gap-3 pr-3 pl-3" data-fit={account.id}>
            <Ball account={account} size={28} live={fact.status === 'working' && p.seen} calm={calm} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{account.name}</span>
                {time}
              </span>
              <Now fact={fact} className="block truncate text-[12px] leading-[17px]" />
            </span>
          </div>
        ) : (
          <div className={cn('flex h-full flex-col', large ? 'px-4 pt-4 pb-3.5' : 'px-3.5 pt-3.5 pb-3')} data-fit={account.id}>
            <div className="flex items-center gap-3">
              <Ball account={account} size={large ? 46 : 36} live={fact.status === 'working' && p.seen} calm={calm} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={cn('min-w-0 flex-1 truncate font-semibold tracking-[-0.01em]', large ? 'text-[15px]' : 'text-[13.5px]')}>{account.name}</span>
                  {time}
                </span>
                <Now fact={fact} className={cn('block truncate leading-[18px]', large ? 'mt-px text-[13px]' : 'text-[12.5px]')} />
              </span>
              </div>
            {large && <p className="mt-3 line-clamp-3 text-[12.5px] leading-[18px] text-ink-2">{said || fact.brief}</p>}
            <div className="mt-auto flex items-baseline gap-3 text-[11.5px] leading-[16px]">
              <span className="min-w-0 flex-1 truncate text-ink-2">{fact.task}</span>
              <span className="max-w-[46%] shrink-0 truncate text-ink-3">{fact.model}</span>
            </div>
          </div>
        )}
        <PingLight ping={p.ping} />
      </div>
    </div>
  )
})

const Line = memo(function Line(p: NodeProps & { row: PanelBox['rows'][number]; by?: string }) {
  const { account, fact, row } = p
  const calm = !BUSY(fact.status) && fact.status !== 'problem'
  return (
    <div className="ts-row" data-needs={fact.status === 'needs' || undefined} style={{ left: row.x, top: row.y, width: row.w, height: row.h, ...accentVars(account.accent) }}>
      {hit(p, p.by)}
      <div className={cn('flex h-full items-center gap-2.5 pr-2.5', p.fresh && 'ts-in')} style={{ paddingLeft: 8 + row.indent * 18 }}>
        {row.indent > 0 && <CornerDownRight aria-hidden className="-ml-1 size-3 shrink-0 text-ink-4" strokeWidth={1.9} />}
        <Ball account={account} size={24} calm={calm} />
        <span className="min-w-0 flex-1 leading-[16px]">
          <span className="flex items-center gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-[12.5px] font-medium', calm && 'text-ink-2')}>{account.name}</span>
            {fact.since > 0 ? <Since at={fact.since} className="text-[11px] text-ink-3" /> : <StatusMark status={fact.status} className="shrink-0" />}
          </span>
          <Now fact={fact} className="block truncate text-[12px]" />
        </span>
        {fact.status === 'needs' && <ReviewButton name={account.name} onClick={() => p.onOpen(account.id)} className="!h-6" />}
      </div>
      <PingLight ping={p.ping} />
    </div>
  )
})

const WORDS: [Status, string][] = [['needs', 'need you'], ['problem', 'with a problem'], ['working', 'working'], ['queued', 'waiting']]

function PanelHead({ panel, facts }: { panel: PanelBox; facts: Map<string, Fact> }) {
  const n = (s: Status): number => panel.members.filter((id) => facts.get(id)?.status === s).length
  return (
    <div className="flex h-10 items-center gap-2 pr-4 pl-4">
      <h3 className="truncate text-[13px] font-semibold">{panel.label}</h3>
      <span className="tabular text-[12px] text-ink-3">{panel.members.length}</span>
      <span className="ml-auto flex items-center gap-3 text-[11.5px] whitespace-nowrap text-ink-3">
        {WORDS.map(([s, w]) => [s, n(s), w] as const).filter(([, c]) => c).map(([s, c, w]) => (
          <span key={s} className="flex items-center gap-1.5"><StatusMark status={s} className="size-[6px]" /><span className="tabular">{c}</span> {w}</span>
        ))}
        {panel.done > 0 && <span className="flex items-center gap-1.5"><StatusMark status="done" className="size-2.5" /><span className="tabular">{panel.done}</span> finished</span>}
      </span>
    </div>
  )
}

// ───────────── lines ─────────────

/** Someone's colour for a line: the lighter stop on dark, the deeper one on light. */
const hue = (a: Account | undefined, dark: boolean): string => ACCENT[a?.accent || 'slate'][dark ? 'from' : 'to']

const gid = (key: string): string => `ts-${key.replace(/[^\w-]/g, '_')}`

const Lines = memo(function Lines({ plan, facts, byId, lead, pointed, dark, still }: { plan: Plan; facts: Map<string, Fact>; byId: Map<string, Account>; lead: Account; pointed: string | null; dark: boolean; still: boolean }) {
  // All quiet lines are one path, so where they share a lane they do not add up.
  const base = useMemo(() => [...plan.routes.values()].map((r) => pathOf(r)).join(' '), [plan])
  // New lines come in after the cards have found their places; on opening they are simply there.
  const drawn = useRef({ base: '', fresh: false })
  if (drawn.current.base !== base) drawn.current = { base, fresh: !still && !!drawn.current.base }
  const lit = [...plan.routes].flatMap(([key, pts]) => {
    const panel = plan.panels.find((p) => p.key === key)
    const ids = panel ? panel.members : [key]
    const busy = ids.some((id) => BUSY(facts.get(id)?.status || 'free'))
    const near = !!pointed && placeOf(plan, pointed) === key
    if (!busy && !near) return []
    const card = panel ? undefined : byId.get(key)
    const from = plan.cards.find((c) => c.id === key)?.parent || panel?.parent
    return [{ key, d: pathOf(pts), a: pts[0], b: pts[pts.length - 1], from: hue(byId.get(from || lead.id), dark), to: card ? hue(card, dark) : `color-mix(in oklab, ${hue(byId.get(from || lead.id), dark)} 62%, var(--ink-3))`, near, needs: ids.some((id) => facts.get(id)?.status === 'needs') }]
  })
  return (
    <g className="ts-lines" key={base} data-new={drawn.current.fresh || undefined} transform="translate(0.5 0.5)">
      <path d={base} fill="none" strokeWidth={1.25} className="ts-base" />
      <defs>
        {lit.map((l) => (
          <linearGradient key={l.key} id={gid(l.key)} gradientUnits="userSpaceOnUse" x1={l.a.x} y1={l.a.y} x2={l.b.x + (l.a.x === l.b.x ? 0.01 : 0)} y2={l.b.y + 0.01}>
            <stop offset="0" style={{ stopColor: `color-mix(in oklab, ${l.from} 62%, var(--ts-floor))` }} />
            <stop offset="1" style={{ stopColor: l.needs ? 'var(--warn)' : `color-mix(in oklab, ${l.to} 80%, var(--ts-floor))` }} />
          </linearGradient>
        ))}
      </defs>
      {lit.map((l) => <path key={l.key} d={l.d} fill="none" stroke={`url(#${gid(l.key)})`} strokeWidth={l.near ? 2.4 : 1.6} strokeLinecap="round" />)}
      {[...plan.routes].map(([key, pts]) => {
        const l = lit.find((x) => x.key === key)
        const p = pts[pts.length - 1]
        return <circle key={key} cx={p.x} cy={p.y} r={l ? 3.5 : 2.5} style={{ fill: l ? (l.needs ? 'var(--warn)' : l.to) : 'var(--ts-line)' }} />
      })}
    </g>
  )
})

/** The stage's own depth: wide rings around the lead and a little dust, far behind and not scrolling with the cards. */
const Sky = memo(function Sky({ x, y, accent }: { x: number; y: number; accent: Account['accent'] }) {
  const dust = useMemo(() => Array.from({ length: 46 }, (_, i) => ({ x: ((i * 61.8034) % 100).toFixed(2), y: ((i * 38.1966 + (i % 7) * 9.1) % 100).toFixed(2), r: i % 5 === 0 ? 1.3 : 0.8, o: 0.1 + (i % 4) * 0.07 })), [])
  return (
    <div className="ts-sky" aria-hidden style={accentVars(accent)}>
      <i className="ts-pool" style={{ width: 1500, height: 900, transform: `translate(${x - 750}px, ${y - 480}px)`, transition: 'none' }} />
      <svg className="absolute inset-0 size-full">
        {[1, 1.62, 2.4, 3.35].map((k, i) => <ellipse key={k} cx={x} cy={y} rx={390 * k} ry={172 * k} fill="none" style={{ stroke: 'var(--ts-orbit)' }} strokeWidth={1} opacity={1 - i * 0.16} />)}
        {dust.map((d, i) => <circle key={i} className="ts-dust" cx={`${d.x}%`} cy={`${d.y}%`} r={d.r} style={{ fill: 'var(--ink)' }} opacity={d.o} />)}
      </svg>
    </div>
  )
})

// ───────────── below the stage ─────────────

const TILE = 196

/** Rows and height of the finished ones, so the stage knows what room is left. */
function shelfShape(count: number, inner: number, open: boolean, rows: number): { cols: number; shown: number; h: number; folds: boolean } {
  const fit = Math.max(1, Math.floor((inner + 10) / (TILE + 10)))
  const folds = rows === 0 || count > fit * rows
  // Two short rows rather than a full one and a stray.
  const cols = folds ? fit : Math.min(fit, Math.max(Math.min(count, 3), Math.ceil(count / Math.max(1, Math.ceil(count / fit)))))
  const shown = open || !folds ? count : Math.max(0, fit * rows - 1)
  return { cols, shown, folds, h: count ? 40 + (folds && !open ? rows : Math.ceil(count / cols)) * 56 + 8 : 0 }
}

const Tile = memo(function Tile({ chatId, account, fact, ping, stop, onOpen }: { chatId: string; account: Account; fact: Fact; ping?: Ping; stop: boolean; onOpen(id: string): void }) {
  return (
    <div className="ts-card !h-[46px] !rounded-[12px]" data-calm style={accentVars(account.accent)}>
      <Hover chatId={chatId} account={account} fact={fact}>
        <button data-agent-card={account.id} data-team-stop={account.id} tabIndex={stop ? 0 : -1} aria-label={speak(account, fact, false)} onClick={() => onOpen(account.id)} className="ts-hit" />
      </Hover>
      <div className="flex h-full items-center gap-2.5 pr-3 pl-2.5">
        <Ball account={account} size={22} calm />
        <span className="min-w-0 flex-1 leading-[15px]">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[12.5px] font-medium">{account.name}</span>
            <StatusMark status={fact.status} className="ts-tick shrink-0" />
            {fact.took > 0 && <span className="tabular ml-auto shrink-0 text-[11px] text-ink-3">{duration(fact.took)}</span>}
          </span>
          <span className="block truncate text-[11.5px] text-ink-3">{fact.task || LABEL[fact.status]}</span>
        </span>
      </div>
      <PingLight ping={ping} />
    </div>
  )
})

/** Agents that finished keep their finished look for a moment where they stood, then go below the stage. */
function useSettled(chatId: string, facts: Map<string, Fact>, hold: boolean): Set<string> {
  const [settled, setSettled] = useState<{ chatId: string; ids: Set<string> }>({ chatId: '', ids: new Set() })
  const done = useMemo(() => [...facts.values()].filter((f) => isFinished(f.status)).map((f) => f.id), [facts])
  const sig = done.join()
  const first = settled.chatId !== chatId
  const leaving = useRef(0)
  useEffect(() => {
    const next = { chatId, ids: new Set(sig ? sig.split(',') : []) }
    if (first) {
      leaving.current = 0
      return setSettled(next)
    }
    // Several that finish together leave together, so the cards move once. Where somebody is always
    // finishing, the first of them has waited long enough after a while.
    leaving.current ||= Date.now()
    const t = setTimeout(() => {
      leaving.current = 0
      setSettled(next)
    }, settleIn(Date.now() - leaving.current))
    return () => clearTimeout(t)
  }, [sig, chatId, first])
  return useMemo(() => {
    if (hold) return new Set<string>()
    const now = new Set(sig ? sig.split(',') : [])
    return first ? now : new Set([...settled.ids].filter((id) => now.has(id)))
  }, [settled, sig, first, hold])
}

export function Stage({ chatId, team, leadId, tasks, facts, packets, replaying, latest, dark, onOpen }: { chatId: string; team: Account[]; leadId: string | undefined; tasks: Task[]; facts: Map<string, Fact>; packets: Packet[]; replaying: boolean; latest: string; dark: boolean; onOpen(id: string): void }) {
  const frame = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const [view, setView] = useState(0)
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const [stop, setStop] = useState('')
  const [pointed, setPointed] = useState<string | null>(null)
  useEffect(() => {
    setOpened(new Set())
    setStop('')
    setView(0)
    if (frame.current) frame.current.scrollTop = 0
  }, [chatId])
  useLayoutEffect(() => {
    const el = frame.current
    if (!el) return
    const read = (): void => setSize((o) => (o.width === el.clientWidth && o.height === el.clientHeight ? o : { width: el.clientWidth, height: el.clientHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const byId = useMemo(() => new Map(team.map((a) => [a.id, a])), [team])
  const settled = useSettled(chatId, facts, replaying)
  const quiet = !tasks.length && !team.some((a) => a.spawned)
  const engaged = useMemo(() => {
    const out = new Set<string>()
    for (const t of tasks) out.add(t.to).add(t.from)
    for (const a of team) if (!a.spawned && (quiet || !['free', 'off'].includes(facts.get(a.id)?.status || 'free'))) out.add(a.id)
    return out
  }, [tasks, team, facts, quiet])
  const engagedSig = [...engaged].sort().join()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cast = useMemo(() => castOf(team, leadId, settled, engaged), [team, leadId, settled, engagedSig])
  const inner = Math.max(200, Math.min(width - (width < 560 ? 52 : 64), 1560))
  const shelfOpen = opened.has('finished')
  const shelf = shelfShape(cast.finished.length, inner, shelfOpen, cast.onStage.length > 14 ? 0 : 2)
  const benchH = cast.bench.length ? 48 : 0
  const room = Math.max(260, height - shelf.h - benchH - 8)
  const plan = useMemo(() => planStage(cast, { width, height: room, quiet }, opened), [cast, width, room, quiet, opened])

  // Cards glide to a new place, except when the whole stage is drawn anew: then they are simply there.
  const was = useRef<{ chatId: string; width: number; size: Size; ids: Set<string>; at: number } | null>(null)
  const still = !was.current || was.current.chatId !== chatId || was.current.width !== width || was.current.size !== plan.size || performance.now() - was.current.at < 500
  // Whoever joined while you watch comes in once.
  const joined = useRef(new Map<string, number>())
  if (!was.current || was.current.chatId !== chatId) joined.current.clear()
  else if (!still) for (const a of team) if (!was.current.ids.has(a.id) && !joined.current.has(a.id)) joined.current.set(a.id, performance.now())
  const fresh = (id: string): boolean => performance.now() - (joined.current.get(id) ?? -1e6) < 700
  useLayoutEffect(() => {
    if (width) was.current = { chatId, width, size: plan.size, ids: new Set(team.map((a) => a.id)), at: was.current?.chatId === chatId ? was.current.at : performance.now() }
  })

  const lead = cast.lead
  const flights = useMemo(() => {
    if (!lead) return []
    return packets.slice(-6).map((p) => {
      const pts = wayBetween(plan, p.from, p.to, lead.id)
      const len = lengthOf(pts)
      const worker = byId.get(p.kind === 'task' || p.kind === 'joined' ? p.to : p.from) || lead
      return { ...p, d: pathOf(pts), len, ms: Math.round(Math.max(360, Math.min(900, len * 1.1))), color: p.failed ? 'var(--bad)' : hue(worker, dark) }
    })
    // A flight keeps the way it set out on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packets, dark])
  const pings = useMemo(() => new Map(flights.map((f): [string, Ping] => [f.to, { key: f.id, color: f.color, after: f.len ? f.ms * 0.8 : 0 }])), [flights])

  const point = useCallback((id: string | null) => setPointed(id), [])
  const toggle = (key: string): void => setOpened((s) => {
    const n = new Set(s)
    if (!n.delete(key)) n.add(key)
    return n
  })

  /** Arrow keys go to the nearest agent that way; Home goes to the lead. */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!dir && e.key !== 'Home') return
    const here = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-team-stop]')
    if (!here) return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-team-stop]')]
    let best: HTMLElement | undefined = dir ? undefined : all[0]
    if (dir) {
      const a = here.getBoundingClientRect()
      let least = Infinity
      for (const el of all) {
        if (el === here) continue
        const b = el.getBoundingClientRect()
        const dx = b.left + b.width / 2 - (a.left + a.width / 2)
        const dy = b.top + b.height / 2 - (a.top + a.height / 2)
        const along = dx * dir[0] + dy * dir[1]
        const off = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0])
        if (along < (dir[0] ? a.width * 0.4 : a.height * 0.5) || (dir[0] && off > a.height)) continue
        const d = along + off * (dir[0] ? 2 : 0.6)
        if (d < least) [least, best] = [d, el]
      }
    }
    e.preventDefault()
    if (!best) return
    setStop(best.dataset.teamStop || '')
    best.focus({ preventScroll: true })
    best.scrollIntoView({ block: 'nearest' })
  }

  if (!lead) return null
  const stopId = byId.has(stop) ? stop : lead.id
  const inView = (y: number, h: number): boolean => y + h > view - 60 && y < view + height + 220
  const props = (a: Account, y: number, h: number): NodeProps => ({ chatId, account: a, fact: facts.get(a.id) || QUIET, ping: pings.get(a.id), stop: stopId === a.id, fresh: fresh(a.id), seen: inView(y, h), onOpen, onPoint: point })
  const nameOf = (id: string | undefined): string | undefined => (id && id !== lead.id ? byId.get(id)?.name : id ? lead.name : undefined)
  const alone = team.length === 1

  return (
    <div className="ts relative min-h-0 flex-1" data-still={still || undefined}>
    {width > 0 && height > 0 && <Sky x={plan.lead.x + plan.lead.w / 2} y={plan.lead.y + plan.lead.h / 2} accent={lead.accent} />}
    <div ref={frame} data-team-scroll className="absolute inset-0 overflow-x-hidden overflow-y-auto" onScroll={(e) => { const t = Math.floor(e.currentTarget.scrollTop / 160) * 160; if (t !== view) setView(t) }} onKeyDown={onKeyDown}>
      {width > 0 && height > 0 && (
        <>
          <div className="relative flex min-h-full flex-col" data-team-stage role="group" aria-label={`The team on this chat, ${team.length} in all. Arrow keys move between them.`}>
              <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">{plan.cards.map((c) => {
                const a = byId.get(c.id)
                return a && BUSY(facts.get(c.id)?.status || 'free') ? <i key={c.id} className="ts-pool" style={{ width: c.w * 1.7, height: c.h * 2.5, transform: `translate(${c.x - c.w * 0.35}px, ${c.y - c.h * 0.75}px)`, ...accentVars(a.accent) }} /> : null
              })}</div>
            <div className="relative shrink-0" style={{ height: plan.height }}>
              <svg aria-hidden className="pointer-events-none absolute inset-0 overflow-visible" width={width} height={plan.height}>
                <Lines plan={plan} facts={facts} byId={byId} lead={lead} pointed={pointed} dark={dark} still={still} />
                {flights.map((f) => f.d && (
                  <g key={f.id} style={{ '--go': `${f.ms}ms`, stroke: f.color } as CSSProperties} fill="none" strokeLinecap="round">
                    <path d={f.d} className="ts-wake" strokeWidth={2} />
                    <path d={f.d} pathLength={100} className="ts-go" strokeWidth={10} strokeDasharray="14 200" strokeOpacity={0.22} />
                    <path d={f.d} pathLength={100} className="ts-go" strokeWidth={3} strokeDasharray="14 200" />
                    <path d={f.d} pathLength={100} className="ts-go" strokeWidth={8} strokeDasharray="0.1 200" style={{ '--d0': '2', '--d1': '-100', stroke: `color-mix(in oklab, ${f.color} 45%, white)` } as CSSProperties} />
                  </g>
                ))}
              </svg>
              <Lead {...props(lead, plan.lead.y, plan.lead.h)} box={plan.lead} size={plan.size} latest={latest} />
              {plan.cards.map((c) => {
                const a = byId.get(c.id)
                return a && <AgentCard key={c.id} {...props(a, c.y, c.h)} box={c} size={plan.size} by={a.spawned ? nameOf(a.spawned.by) : undefined} />
              })}
              {plan.panels.map((p) => (
                <div key={p.key} className="ts-node" style={at(p)} data-stage-box={p.key} role="group" aria-label={p.label || `Started by ${nameOf(p.parent)}`}>
                  <div className="ts-card ts-panel" style={accentVars(p.parent ? byId.get(p.parent)?.accent : lead.accent)}>
                    {p.label && <PanelHead panel={p} facts={facts} />}
                    {p.rows.map((r) => {
                      const a = byId.get(r.id)
                      return a && <Line key={r.id} {...props(a, p.y + r.y, r.h)} row={r} by={nameOf(a.spawned?.by)} />
                    })}
                    {(p.hidden > 0 || opened.has(p.key)) && (
                      <button onClick={() => toggle(p.key)} aria-expanded={opened.has(p.key)} className="absolute right-3 bottom-1.5 left-3 flex h-7 items-center gap-1.5 rounded-[8px] px-2 text-[12px] text-ink-2 hover:bg-hover hover:text-ink">
                        <ChevronDown className={cn('size-3.5 transition-transform', opened.has(p.key) && 'rotate-180')} />
                        {opened.has(p.key) ? 'Show fewer' : `${p.hidden} more`}
                        {!opened.has(p.key) && <More panel={p} facts={facts} />}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {plan.folds.map((f) => {
                const who = f.ids.map((id) => byId.get(id)).filter((a): a is Account => !!a)
                return (
                  <div key={f.key} className="ts-node flex items-center gap-2 px-1 text-[12px] text-ink-3" style={at(f)} title={who.map((a) => a.name).join(', ')}>
                    <OrbStack accounts={who} size={14} max={4} />
                    <Check aria-hidden className="ts-tick size-3 shrink-0 text-ok" strokeWidth={2.6} />
                    {who.length > 2
                      ? <span className="truncate">{who.length} helpers finished</span>
                      : <span className="truncate">{who.map((a, i) => <span key={a.id}>{i > 0 && ' and '}<button onClick={() => onOpen(a.id)} aria-label={`Open ${a.name}, finished`} className="rounded-[4px] underline-offset-2 hover:text-ink hover:underline">{a.name}</button></span>)} finished</span>}
                  </div>
                )
              })}
            </div>
            {alone && <p className="mx-auto max-w-[440px] px-6 pt-2 text-center text-[13px] leading-relaxed text-ink-2">Only {lead.name} is here. Add another account and it stands beside {lead.name}. Agents {lead.name} starts for a job appear here too, each under whoever started it.</p>}
            {quiet && !alone && <p className="mx-auto max-w-[460px] px-6 pt-2 text-center text-[13px] leading-relaxed text-ink-2">Everyone is ready. Ask {lead.name} for something, and each task and report will travel along these lines.</p>}
            {cast.finished.length > 0 && (
              <section className="mx-auto shrink-0 pb-2" style={{ width: plan.span.w }} aria-label="Finished">
                <h3 className="flex h-10 items-center gap-2 text-[12.5px] font-medium text-ink-2">
                  <Check aria-hidden className="size-3.5 text-ok" strokeWidth={2.6} /> Finished <span className="tabular text-ink-3">{cast.finished.length}</span>
                  {!shelfOpen && !shelf.shown && <button onClick={() => toggle('finished')} aria-expanded={false} aria-label={`Show the ${cast.finished.length} finished agents`} className="flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[12px] text-ink-3 hover:bg-hover hover:text-ink"><OrbStack accounts={cast.finished} size={14} max={6} /> Show</button>}
                  {shelfOpen && shelf.folds && <button onClick={() => toggle('finished')} className="ml-auto rounded-[7px] px-2 py-1 text-[12px] text-ink-3 hover:bg-hover hover:text-ink">Show fewer</button>}
                </h3>
                <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${shelf.cols}, minmax(0, 1fr))` }}>
                  {cast.finished.slice(0, shelf.shown).map((a) => <Tile key={a.id} chatId={chatId} account={a} fact={facts.get(a.id) || QUIET} ping={pings.get(a.id)} stop={stopId === a.id} onOpen={onOpen} />)}
                  {shelf.shown > 0 && shelf.shown < cast.finished.length && (
                    <button onClick={() => toggle('finished')} aria-expanded={false} className="flex h-[46px] items-center gap-2 rounded-[12px] px-3 text-[12.5px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover hover:text-ink">
                      <OrbStack accounts={cast.finished.slice(shelf.shown)} size={14} max={3} /> {cast.finished.length - shelf.shown} more
                    </button>
                  )}
                </div>
              </section>
            )}
            {cast.bench.length > 0 && (
              <div className="mx-auto mt-auto flex shrink-0 flex-wrap items-center gap-1 pt-2 pb-3 text-[12px] text-ink-3" style={{ width: plan.span.w }}>
                <span className="mr-1.5">Also on the team</span>
                {cast.bench.map((a) => {
                  const f = facts.get(a.id) || QUIET
                  return (
                    <Hover key={a.id} chatId={chatId} account={a} fact={f}>
                      <button data-team-stop={a.id} tabIndex={stopId === a.id ? 0 : -1} aria-label={speak(a, f, false)} onClick={() => onOpen(a.id)} className="flex h-7 items-center gap-1.5 rounded-full pr-2.5 pl-1.5 hover:bg-hover hover:text-ink">
                        <Ball account={a} size={16} calm={!f.carriesBusy} />
                        <span className="font-medium text-ink-2">{a.name}</span>
                        {(f.now !== 'Free' || f.trouble) && <span className={cn(f.trouble || f.status === 'off' ? 'text-warn' : '')}>{f.now}</span>}
                      </button>
                    </Hover>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
    </div>
  )
}

/** Of the agents a panel does not show, the ones that matter: nobody who needs you is ever only a number. */
function More({ panel, facts }: { panel: PanelBox; facts: Map<string, Fact> }) {
  const shown = new Set(panel.rows.map((r) => r.id))
  const rest = panel.members.filter((id) => !shown.has(id)).map((id) => facts.get(id)?.status || 'free')
  const top = WORDS.filter(([s]) => rest.includes(s)).sort((a, b) => RANK[a[0]] - RANK[b[0]]).slice(0, 2)
  return <span className="flex items-center gap-2.5 text-ink-3">{top.map(([s, w]) => <span key={s} className="flex items-center gap-1.5"><StatusMark status={s} className="size-[6px]" />{rest.filter((r) => r === s).length} {w}</span>)}</span>
}
