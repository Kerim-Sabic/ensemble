import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Pointer } from 'react'
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, Pause, Play } from 'lucide-react'
import { stretchAt, WORK_KINDS, WORK_NAMES, type Rest, type Run, type Stretch, type WorkKind } from '@shared/worktime'
import { useStore } from '@/store'
import { accentVars, cn, duration, relative } from '@/lib/util'
import type { Beat } from '@/lib/teamflow'
import { clockOf, liveScale, marksOf, restWords, scaleOf, type Scale } from '@/lib/timescale'
import { Orb } from '../Orb'
import { Button, IconButton, Menu, MenuItem, MenuLabel } from '../ui'
import type { Lane } from './useWork'

// Who did what when: a lane for each agent, a colour for each kind of work, and a line you can take hold of to go
// back to any moment. Long stretches in which nobody worked are folded, with their length under them. Drawn on one
// canvas, because hours of work are thousands of little pieces.

const LANE = 22
const BAR = 11
const NAMES = 116
const FEW = 6

const SHORT: Record<WorkKind, string> = { write: 'Writing', run: 'Running', look: 'Looking up', screen: 'Screens', think: 'Thinking', wait: 'Waiting' }

export const KindMark = ({ kind, className }: { kind: WorkKind; className?: string }) => <i className={cn('lr-kind', className)} data-kind={kind} />

function paint(canvas: HTMLCanvasElement, lanes: Lane[], active: string | null, beats: Beat[], scale: Scale, lit: WorkKind | null): void {
  const dpr = window.devicePixelRatio || 1
  const { x, width } = scale
  const height = lanes.length * LANE
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
  }
  const c = canvas.getContext('2d')
  if (!c) return
  const css = getComputedStyle(canvas)
  const colour = Object.fromEntries(WORK_KINDS.map((k) => [k, css.getPropertyValue(`--wk-${k}`).trim()])) as Record<WorkKind, string>
  const track = css.getPropertyValue('--wk-track').trim()
  const thread = css.getPropertyValue('--wk-thread').trim()
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, width, height)
  c.fillStyle = track
  c.strokeStyle = track
  c.lineWidth = 1
  for (const p of scale.pieces) {
    if (!p.rest) {
      lanes.forEach(({ account }, i) => {
        c.globalAlpha = active === account.id ? 1 : 0.55
        c.fillRect(p.x0, i * LANE + (LANE - 1) / 2, p.x1 - p.x0, 1)
      })
      c.globalAlpha = 1
      continue
    }
    // Time that is folded away: a hatched strip across all lanes.
    c.save()
    c.beginPath()
    c.rect(p.x0 + 3, 2, Math.max(0, p.x1 - p.x0 - 6), height - 4)
    c.clip()
    c.beginPath()
    for (let d = p.x0 - height; d < p.x1; d += 6) {
      c.moveTo(d, height)
      c.lineTo(d + height, 0)
    }
    c.stroke()
    c.restore()
  }
  // Who handed what to whom: a thread between two lanes, behind the work.
  const row = new Map(lanes.map((l, i) => [l.account.id, i]))
  c.strokeStyle = thread
  c.fillStyle = thread
  c.lineWidth = 1
  for (const b of beats) {
    const a = row.get(b.from)
    const z = row.get(b.to)
    if (a === undefined || z === undefined || a === z) continue
    const px = Math.round(x(b.ts)) + 0.5
    if (px < 0 || px > width) continue
    const y0 = a * LANE + LANE / 2
    const y1 = z * LANE + LANE / 2
    const s = Math.sign(y1 - y0)
    c.beginPath()
    c.moveTo(px, y0 + s * (BAR / 2 + 1))
    c.lineTo(px, y1 - s * (BAR / 2 + 2))
    c.stroke()
    c.beginPath()
    c.arc(px, y1 - s * (BAR / 2 + 2), 1.8, 0, 7)
    c.fill()
  }
  lanes.forEach(({ lane }, i) => {
    const y = i * LANE + (LANE - BAR) / 2
    let done = -1
    for (const s of lane) {
      const x1 = Math.min(width, x(s.to))
      let x0 = Math.max(0, x(s.from), done)
      if (x1 <= x0 && x1 - done < 0.4) continue
      const w = Math.max(1, x1 - x0)
      done = x0 + w
      c.fillStyle = colour[s.kind]
      // Pointing at a word of the key leaves only its own pieces in full colour.
      c.globalAlpha = lit && lit !== s.kind ? 0.16 : 1
      if (s.kind === 'wait') {
        // Waiting is a rest, not work: a thin line.
        c.fillRect(x0, y + BAR / 2 - 1, w, 2)
        continue
      }
      // Two pixels of air between pieces wide enough to spare them.
      const gap = w > 5 ? 1 : 0
      x0 += gap
      const r = w > 6 ? 2.5 : 0
      c.beginPath()
      c.roundRect(x0, y, w - gap * 2, BAR, r)
      c.fill()
    }
    c.globalAlpha = 1
  })
}

interface Seen {
  x: number
  y: number
  who: string
  s: Stretch | null
  ts: number
}

export const Ribbon = memo(function Ribbon({
  lanes, rests, run, runs, now, at, playing, beats, active, leadId, folded, onAt, onWho, onPlay, onRun, onFold,
}: {
  lanes: Lane[]
  /** Where nobody worked. */
  rests: Rest[]
  run: Run
  runs: Run[]
  now: number
  at: number | null
  playing: boolean
  beats: Beat[]
  active: string | null
  leadId?: string
  /** Only its first line. Given together with `onFold`, where there is a page above it to read. */
  folded?: boolean
  onAt(at: number | null): void
  onWho(id: string): void
  onPlay(): void
  onRun(id: string): void
  onFold?(folded: boolean): void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const plot = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [all, setAll] = useState(false)
  const [seen, setSeen] = useState<Seen | null>(null)
  const [lit, setLit] = useState<WorkKind | null>(null)
  const dark = useStore((s) => s.dark)
  const from = run.from
  const end = run.live ? now : run.to
  const scale = useMemo(() => (run.live ? liveScale(from, now, width, rests) : scaleOf(from, Math.max(from + 1000, run.to), width, rests)), [run.live, run.to, from, now, width, rests])
  const { x } = scale
  const head = at ?? end
  // With many agents: the lead, whoever is in the large window, those at work at this moment, and then who did most.
  const about = Math.round(head / 4000)
  const shown = useMemo(() => {
    if (all || lanes.length <= FEW) return lanes
    const t = about * 4000
    const rank = ({ account, lane }: Lane): number => {
      if (account.id === leadId) return -3
      if (account.id === active) return -2
      const s = stretchAt(lane, t)
      return s && s.to >= t - 6000 ? -1 : 1 / (1 + lane.reduce((ms, l) => ms + l.to - l.from, 0))
    }
    const keep = new Set([...lanes].sort((a, b) => rank(a) - rank(b)).slice(0, FEW))
    return lanes.filter((l) => keep.has(l))
  }, [all, lanes, about, leadId, active])

  useLayoutEffect(() => {
    const el = plot.current
    if (!el) return
    const fit = (): void => setWidth(el.clientWidth)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [folded])
  useLayoutEffect(() => {
    if (canvas.current && width) paint(canvas.current, shown, active, beats, scale, lit)
  }, [shown, active, beats, scale, width, dark, lit])

  const look = (e: Pointer): Seen | null => {
    const box = plot.current?.getBoundingClientRect()
    if (!box) return null
    const px = Math.min(box.width, Math.max(0, e.clientX - box.left))
    const ts = Math.min(end, scale.at(px))
    const i = Math.floor((e.clientY - box.top) / LANE)
    const l = shown[i]
    if (!l) return { x: px, y: e.clientY - box.top, who: '', s: null, ts }
    // A piece can be a pixel wide: look a few pixels to each side for one.
    const s = [ts, scale.at(px - 3), Math.min(end, scale.at(px + 3))].map((t) => ({ t, v: stretchAt(l.lane, t) })).find(({ t, v }) => v && v.to >= t)?.v || null
    return { x: px, y: i * LANE, who: l.account.id, s, ts }
  }
  const held = useRef(false)
  const down = (e: Pointer<HTMLDivElement>): void => {
    if (e.button) return
    const l = look(e)
    if (!l) return
    held.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    onAt(l.ts)
    if (l.who) onWho(l.who)
  }
  const move = (e: Pointer<HTMLDivElement>): void => {
    const l = look(e)
    setSeen(l)
    if (held.current && l) onAt(l.ts)
  }
  const up = (e: Pointer<HTMLDivElement>): void => {
    if (!held.current) return
    held.current = false
    e.currentTarget.releasePointerCapture(e.pointerId)
    // Let go at the very end of work that is still going on: back to now.
    const l = look(e)
    if (run.live && l && l.x >= x(end) - 4) onAt(null)
  }

  const lane = lanes.find((l) => l.account.id === active) || lanes[0]
  const step = (by: 1 | -1): void => {
    if (!lane) return
    const t = at ?? end
    const edge = by > 0 ? lane.lane.find((s) => s.from > t + 1) : [...lane.lane].reverse().find((s) => s.from < t - 400)
    if (edge) onAt(edge.from + Math.min(400, (edge.to - edge.from) / 2))
    else if (by > 0) onAt(run.live ? null : end)
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') step(e.key === 'ArrowRight' ? 1 : -1)
    else if (e.key === 'Home') onAt(from)
    else if (e.key === 'End') onAt(run.live ? null : end)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const kinds = useMemo(() => {
    const has = new Set(lanes.flatMap((l) => l.lane.map((s) => s.kind)))
    return WORK_KINDS.filter((k) => has.has(k))
  }, [lanes])
  const name = seen?.who ? lanes.find((l) => l.account.id === seen.who)?.account.name : ''
  const rest = seen && scale.pieces.find((p) => p.rest && seen.x >= p.x0 && seen.x < p.x1)?.rest
  const marks = useMemo(() => marksOf(scale), [scale])
  return (
    <section className="lr" aria-label="Timeline">
      <header className="lr-head">
        <Button size="sm" variant="ghost" onClick={onPlay} aria-label={playing ? 'Pause the replay' : 'Replay the work'} className="lr-play">
          {playing ? <Pause className="size-3 fill-current" strokeWidth={0} /> : <Play className="size-3 fill-current" strokeWidth={0} />}
          {playing ? 'Pause' : 'Replay'}
        </Button>
        {runs.length > 1 ? (
          <Menu
            width={320}
            trigger={
              <button type="button" className="lr-pick" aria-label={`This piece of work: ${run.title || 'untitled'}. Choose another`}>
                <span className="truncate">{run.title || 'Work'}</span>
                <ChevronDown className="size-3 shrink-0 text-ink-4" />
              </button>
            }
          >
            <MenuLabel>Work in this chat</MenuLabel>
            {runs.slice(-20).reverse().map((r) => (
              <MenuItem key={r.id} checked={r.id === run.id} hint={`${r.live ? 'Under way' : relative(r.to) === 'now' ? 'Just now' : `${relative(r.to)} ago`} · ${duration((r.live ? now : r.to) - r.from)}`} onSelect={() => onRun(r.id)}>
                {r.title || 'Work'}
              </MenuItem>
            ))}
          </Menu>
        ) : null}
        {folded ? <span className="min-w-2 flex-1" /> : (
          // The colours in their own words, right where they are drawn. A narrow window leaves out whole words.
          <span className="lr-legend" aria-label="What the colours mean">
            {kinds.map((k) => (
              <span key={k} onPointerEnter={() => setLit(k)} onPointerLeave={() => setLit(null)}>
                <KindMark kind={k} />
                {SHORT[k]}
              </span>
            ))}
          </span>
        )}
        {onFold && (
          <Button size="sm" variant="ghost" aria-expanded={!folded} onClick={() => onFold(!folded)}>
            {folded ? 'Timeline' : 'Hide'}
            <ChevronDown className={cn('size-3.5 text-ink-3 transition-transform duration-200', folded && 'rotate-180')} />
          </Button>
        )}
        {!folded && lanes.length > FEW && (          <IconButton label={all ? 'Show fewer' : `Show all ${lanes.length}`} side="top" onClick={() => setAll(!all)}>
            {all ? <ChevronsDownUp className="size-3.5" /> : <ChevronsUpDown className="size-3.5" />}
          </IconButton>
        )}
      </header>
      {!folded && <><div className="lr-area" style={{ maxHeight: all ? 'min(38vh, 330px)' : undefined }}>
        <div className="lr-names" style={{ width: NAMES }}>
          {shown.map(({ account }) => (
            <button key={account.id} type="button" onClick={() => onWho(account.id)} data-on={account.id === active || undefined} style={{ height: LANE, ...accentVars(account.accent) }} title={`${account.name}${account.id === leadId ? ', the lead' : ''}`}>
              <Orb account={account} size={13} live={false} />
              <span className="truncate">{account.name}</span>
            </button>
          ))}
        </div>
        <div
          ref={plot}
          className="lr-plot"
          style={{ height: shown.length * LANE }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => setSeen(null)}
          onKeyDown={keys}
          role="slider"
          tabIndex={0}
          aria-label="Moment"
          aria-valuemin={0}
          aria-valuemax={Math.round((end - from) / 1000)}
          aria-valuenow={Math.round((head - from) / 1000)}
          aria-valuetext={`${clockOf(head - from)}${lane ? `, ${lane.account.name}: ${stretchAt(lane.lane, head)?.text || 'nothing yet'}` : ''}`}
        >
          <canvas ref={canvas} style={{ width, height: shown.length * LANE }} aria-hidden />
          {seen && !held.current && <span className="lr-ghost" style={{ transform: `translateX(${seen.x}px)` }} />}
        </div>
      </div>
      <div className="lr-axis" style={{ marginLeft: NAMES }}>
        {marks.filter((m) => Math.abs(m.x - x(head)) > 40).map((m) => (
          <span key={m.t} style={{ left: m.x }} data-first={m.t === 0 || undefined} data-ahead={run.live && from + m.t > now ? true : undefined}>{clockOf(m.t)}</span>
        ))}
        {scale.pieces.map((p) => p.rest && p.x1 - p.x0 > 34 && Math.abs((p.x0 + p.x1) / 2 - x(head)) > 42 && (
          <span key={`rest-${p.from}`} className="lr-rest" style={{ left: (p.x0 + p.x1) / 2 }}>{restWords(p.to - p.from)}</span>
        ))}
        <span className="lr-now" data-live={at === null && run.live ? true : undefined} style={{ left: x(head) }}>
          <b>{clockOf(head - from)}</b>
        </span>
      </div>
      <div className="lr-over" style={{ left: NAMES, height: shown.length * LANE }}>
        <span className="lr-line" data-live={at === null && run.live ? true : undefined} style={{ transform: `translateX(${x(head)}px)` }} />
      </div>
      </>}
      {seen && !folded && (
        <div className="lr-tip" style={{ left: NAMES + Math.min(Math.max(seen.x, 60), Math.max(60, width - 118)), top: Math.max(0, Math.min(seen.y, FEW * LANE)) }} role="presentation">
          {seen.s ? (
            <>
              <span className="lr-tip-text"><b>{duration(seen.s.to - seen.s.from)}</b> {seen.s.text}</span>
              <span className="lr-tip-sub"><KindMark kind={seen.s.kind} />{name} · {WORK_NAMES[seen.s.kind]} · at {clockOf(seen.ts - from)}</span>
            </>
          ) : rest ? (
            <>
              <span className="lr-tip-text"><b>{duration(rest.to - rest.from)}</b> with nobody at work</span>
              <span className="lr-tip-sub">{rest.why ? `${rest.why} · ` : ''}at {clockOf(rest.from - from)}</span>
            </>
          ) : (
            <span className="lr-tip-sub">{name ? `${name} · ` : ''}{clockOf(seen.ts - from)}</span>
          )}
        </div>
      )}
    </section>
  )
})

/** Whether an element takes typed keys for itself. */
export const takesKeys = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || !!el.closest?.('[role=menu],[role=dialog]'))
}

/** Plays a stretch of time without its rests: calls back with each moment, about twenty times a second, and once more at the end. */
export function usePlay(on: boolean, from: number, to: number, rests: Rest[], start: number | null, give: (at: number) => void, done: () => void): void {
  const state = useRef({ give, done, start, rests })
  state.current = { give, done, start, rests }
  useEffect(() => {
    if (!on || to <= from) return
    // The whole of it in forty seconds, and never slower than it was.
    const speed = Math.max(1, (to - from - state.current.rests.reduce((ms, r) => ms + r.to - r.from, 0)) / 40_000)
    let at = state.current.start !== null && state.current.start < to - 50 ? state.current.start : from
    let last = performance.now()
    let shown = 0
    let frame = requestAnimationFrame(function tick(t: number) {
      at += (t - last) * speed
      last = t
      // Nothing happens while nobody works: on to where they went on.
      for (const r of state.current.rests) if (at > r.from + 600 && at < r.to) at = r.to
      if (at >= to) {
        state.current.give(to)
        state.current.done()
        return
      }
      if (t - shown >= 50) {
        shown = t
        state.current.give(at)
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [on, from, to])
}
