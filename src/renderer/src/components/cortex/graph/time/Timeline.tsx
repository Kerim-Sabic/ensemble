// The timeline under the brain: a bar for each day (or week) the library grew, a line for the day being looked at, and
// play. Dragging moves two numbers in the graphics card and this bar's own few elements; the rest of the page follows
// once the hand rests.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { Pause, Play } from 'lucide-react'
import { bars, capital, dateOf, dayWords, film, litFor, longDate, midDate, something, spokenDay, stepActive, thereBy, ticks, type TimeModel } from './model'
import type { TimeHandle } from './useTime'
import './time.css'

const SPANS = [
  { id: 'all', text: 'All', days: 0 },
  { id: 'year', text: 'Year', days: 365 },
  { id: 'months', text: '3 months', days: 92 },
] as const
type Span = (typeof SPANS)[number]['id']
const REST = 170
const H = 38

interface Props {
  model: TimeModel | null | undefined
  /** The day the page stands on (its number); null: now. */
  day: number | null
  playing: boolean
  handle: RefObject<TimeHandle | null>
  onDay(d: number | null): void
  onPlaying(on: boolean): void
}

export const Timeline = memo(function Timeline({ model: m, day, playing, handle, onDay, onPlaying }: Props) {
  const still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [span, setSpan] = useState<Span>('all')
  const [width, setWidth] = useState(0)
  /** The day under the line, while it moves; null: now. */
  const [at, setAt] = useState<number | null>(day)
  const [hover, setHover] = useState<{ x: number; d: number } | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const lit = useRef<HTMLCanvasElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null)
  const atRef = useRef(at)
  atRef.current = at
  const told = useRef(day)

  const days = m?.days ?? 1
  const len = SPANS.find((s) => s.id === span)!.days
  const last = days
  const first = len && days > len ? days - len + 1 : 1
  const empty = !m || m.active.length === 0
  const oneDay = !empty && days === 1

  // ── moving ──
  const px = useCallback((pos: number) => ((pos - first) / (last - first + 1)) * width, [first, last, width])
  const draw = useCallback(
    (pos: number | null) => {
      const x = pos === null ? width : Math.min(width, Math.max(0, px(pos)))
      if (line.current) line.current.style.transform = `translateX(${x}px)`
      if (lit.current) lit.current.style.clipPath = `inset(0 ${Math.max(0, width - x)}px 0 0)`
    },
    [px, width],
  )
  const settle = useCallback(
    (d: number | null) => {
      if (rest.current) clearTimeout(rest.current)
      rest.current = null
      if (told.current === d) return
      told.current = d
      onDay(d)
    },
    [onDay],
  )
  const go = useCallback(
    (d: number | null, now = false) => {
      if (!m) return
      const to = d === null ? null : Math.min(m.days, Math.max(1, d))
      if (to !== atRef.current) {
        const p = to === null ? undefined : m.per[to]
        const links = to === null ? 0 : m.linksBy[to] - m.linksBy[to - 1]
        handle.current?.travel(to === null ? null : to + 1, { instant: still, lit: litFor(p?.fresh ?? 0), litLinks: litFor(links * 2.5) })
        atRef.current = to
        setAt(to)
      }
      // The line stands in the middle of the day it is on.
      draw(to === null ? null : to + 0.5)
      if (rest.current) clearTimeout(rest.current)
      if (now) settle(to)
      else rest.current = setTimeout(() => settle(to), REST)
    },
    [m, handle, still, draw, settle],
  )
  // Sent to a day from outside (the arrows of the day's list, a note's story, Escape).
  useEffect(() => {
    if (playing || !m || day === told.current) return
    told.current = day
    if (day !== null && (day < first || day > last)) setSpan('all')
    go(day, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, m])
  useEffect(() => () => void (rest.current && clearTimeout(rest.current)), [])

  // ── the film ──
  useEffect(() => {
    if (!playing || !m || empty) return
    const start = atRef.current !== null && atRef.current >= first && atRef.current < last ? atRef.current : first
    let raf = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let shownAt = 0
    const end = (): void => {
      onPlaying(false)
      go(null, true)
    }
    const show = (d: number, t: number): void => {
      if (d !== atRef.current) {
        atRef.current = d
        setAt(d)
      }
      // The lists beside it follow a few times a second, on days that have something to say.
      if (something(m.per[d]) && t - shownAt > 320 && told.current !== d) {
        shownAt = t
        told.current = d
        onDay(d)
      }
    }
    if (still) {
      // Without motion: up to two dozen busy days, one after the other.
      const list = m.active.filter((d) => d >= start)
      const every = Math.max(1, Math.ceil(list.length / 24))
      const stops = list.filter((_, i) => i % every === 0)
      const step = (i: number): void => {
        if (i >= stops.length) return end()
        go(stops[i], true)
        timer = setTimeout(() => step(i + 1), 900)
      }
      step(0)
    } else {
      const f = film(m, first, last)
      const t0 = performance.now() - f.when(start) * 1000
      const tick = (t: number): void => {
        const s = (t - t0) / 1000
        if (s >= f.seconds) return end()
        const pos = f.at(s)
        handle.current?.travel(pos, { playing: true })
        draw(pos)
        show(Math.min(last, Math.floor(pos)), t)
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    return () => {
      cancelAnimationFrame(raf)
      if (timer) clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, m, first, last])
  const toggle = (): void => {
    if (playing) {
      onPlaying(false)
      const d = atRef.current
      atRef.current = -1 // so the brain is told to stand still on it
      go(d, true)
    } else onPlaying(true)
  }

  // ── drawing the bars, once per size ──
  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const read = (): void => setWidth(el.clientWidth)
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [empty, oneDay])
  const all = useMemo(() => (m && width ? bars(m, first, last, Math.floor(width / 4)) : []), [m, first, last, width])
  const top = useMemo(() => Math.max(3, ...all.map((b) => b.fresh)), [all])
  useLayoutEffect(() => {
    if (!width) return
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    for (const c of [base.current, lit.current]) {
      if (!c) continue
      c.width = Math.round(width * dpr)
      c.height = Math.round(H * dpr)
      // Kept in main memory: small, drawn once, and never lost when the window changes size.
      const g = c.getContext('2d', { willReadFrequently: true })
      if (!g) continue
      g.scale(dpr, dpr)
      g.clearRect(0, 0, width, H)
      const day = width / (last - first + 1)
      for (const b of all) {
        const x = (b.from - first) * day
        const w = Math.max(1.5, Math.min(14, (b.to - b.from + 1) * day - 1.5))
        const mid = x + ((b.to - b.from + 1) * day - w) / 2
        const up = b.fresh ? Math.max(3, (H - 7) * Math.sqrt(b.fresh / top)) : 0
        if (b.bulk) {
          // An import: outlined and hatched, as high as the strip whatever its size, so it is seen and not compared.
          g.save()
          g.beginPath()
          const bw = Math.max(5, w)
          const bx = Math.min(width - bw, Math.max(0, x + ((b.to - b.from + 1) * day) / 2 - bw / 2))
          g.rect(bx, 5, bw, H - 5)
          g.fillStyle = 'rgba(200, 208, 228, 0.10)'
          g.fill()
          g.clip()
          g.strokeStyle = 'rgba(200, 208, 228, 0.5)'
          g.lineWidth = 1
          for (let y = -bw; y < H + bw; y += 4) {
            g.beginPath()
            g.moveTo(bx, y + bw)
            g.lineTo(bx + bw, y)
            g.stroke()
          }
          g.restore()
        }
        if (b.touched) {
          g.fillStyle = 'rgba(255, 178, 102, 0.62)'
          const t = Math.max(2, Math.min(H - 7, 3.2 * Math.sqrt(b.touched)))
          g.fillRect(mid, H - up - t - (up ? 1 : 0), w, t)
        }
        if (up) {
          g.fillStyle = '#8fb0ff'
          g.beginPath()
          g.roundRect(mid, H - up, w, up, [Math.min(2, w / 2), Math.min(2, w / 2), 0, 0])
          g.fill()
        }
      }
    }
    draw(atRef.current === null ? null : atRef.current + 0.5)
  }, [all, top, width, first, last, draw])
  const marks = useMemo(() => (m && width ? ticks(m, first, last, width) : []), [m, first, last, width])
  const peaks = useMemo(() => (m ? m.busiest.filter((d) => d >= first) : []), [m, first])

  // ── hands and keys ──
  const dayAtX = (e: ReactPointerEvent): number => {
    const r = track.current!.getBoundingClientRect()
    return Math.min(last, Math.max(first, first + Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * (last - first + 1))))
  }
  const down = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (playing) onPlaying(false)
    atRef.current = -1
    go(near(dayAtX(e), e))
  }
  /** Bars are thin: a click beside a day with something in it means that day. */
  const near = (d: number, e: ReactPointerEvent): number => {
    if (!m || something(m.per[d]) || e.type === 'pointermove') return d
    const reach = Math.ceil((4 * (last - first + 1)) / Math.max(1, width))
    for (let k = 1; k <= reach; k++) for (const x of [d - k, d + k]) if (x >= first && x <= last && something(m.per[x])) return x
    return d
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dayAtX(e)
    setHover((h) => (h?.d === d ? h : { x: px(d + 0.5), d }))
    if (e.currentTarget.hasPointerCapture(e.pointerId)) go(d)
  }
  const up = (): void => {
    if (rest.current) settle(atRef.current)
  }
  const keys = (e: ReactKeyboardEvent): void => {
    if (!m || empty) return
    const cur = at ?? last
    const far = e.shiftKey || e.ctrlKey || e.metaKey
    const to =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? (far ? stepActive(m, cur, -1) : at === null && something(m.per[last]) ? last : cur - 1)
      : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? (cur >= last ? null : far ? stepActive(m, cur, 1) : cur + 1)
      : e.key === 'PageUp' ? cur - 30
      : e.key === 'PageDown' ? (cur + 30 > last ? null : cur + 30)
      : e.key === 'Home' ? first
      : e.key === 'End' || e.key === 'Escape' ? null
      : undefined
    if (e.key === ' ' || e.key === 'Enter') toggle()
    else if (to === undefined || (e.key === 'Escape' && at === null)) return
    else {
      if (playing) onPlaying(false)
      go(to, e.key === 'Escape')
    }
    e.preventDefault()
    e.stopPropagation()
  }

  // ── what it says ──
  if (m === undefined) return <div className="ct-dock" aria-busy="true"><span className="ct-say">Reading the days…</span></div>
  if (!m || empty) {
    return (
      <div className="ct-dock">
        <span className="ct-say">
          <b>{m?.time.notes.length ? 'No usable dates yet' : 'Your timeline starts with your first note'}</b>
          {m?.time.notes.length ? 'None of these notes has a day that can be trusted. New notes and changes are dated from now on.' : 'Write one with the pencil at the top right, or type /learn and a topic in a chat. Every day you add something shows here.'}
        </span>
      </div>
    )
  }
  const notes = at === null ? m.time.notes.length : m.notesBy[at]
  const said = at === null ? null : dayWords(m.per[at])
  const words = (at === null || at === days) && m.time.away ? `${notes.toLocaleString('en-US')} here, ${m.time.away.toLocaleString('en-US')} not found` : at === null || at === days ? `${notes.toLocaleString('en-US')} ${notes === 1 ? 'note' : 'notes'} · ${m.linksBy[days].toLocaleString('en-US')} links` : capital(thereBy(m, at))
  if (oneDay) {
    return (
      <div className="ct-dock">
        <span className="ct-say ct-grow">
          <b>{m.time.notes.length === 1 ? 'Your first note is from today' : `Your first ${m.time.notes.length.toLocaleString('en-US')} notes are from today`}</b>
          From tomorrow on you can travel between days here.
        </span>
        <button className="cp-btn" aria-pressed={at !== null} onClick={() => go(at === null ? 1 : null, true)}>{at === null ? 'See what is new' : 'Close the list'}</button>
      </div>
    )
  }
  return (
    <div className="ct-dock" data-on={at !== null || undefined}>
      <button className="ct-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play how it grew'} title={playing ? 'Pause' : 'Play how it grew'}>{playing ? <Pause /> : <Play />}</button>
      <div className="ct-now">
        <b className="tabular">{at === null ? 'Today' : midDate(dateOf(m, at))}</b>
        <span className="tabular">{words}</span>
      </div>
      <div className="ct-lane">
        <div
          ref={track}
          className="ct-track"
          role="slider"
          tabIndex={0}
          aria-label="Timeline of your notes. Left and right move by a day, with Shift to the next day something happened, Space plays, Escape goes back to today."
          aria-valuemin={first}
          aria-valuemax={last}
          aria-valuenow={at ?? last}
          aria-valuetext={at === null ? `Today. ${words}` : spokenDay(m, at)}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={() => setHover(null)}
          onKeyDown={keys}
        >
          <canvas ref={base} className="ct-bars ct-dim" aria-hidden="true" />
          <canvas ref={lit} className="ct-bars" aria-hidden="true" />
          {peaks.map((d) => <i key={d} className="ct-peak" style={{ left: px(d + 0.5) }} />)}
          <div ref={line} className="ct-line" data-now={at === null || undefined}><i /></div>
        </div>
        <div className="ct-ticks" aria-hidden="true">
          {marks.map((t) => <span key={t.day} data-strong={t.strong || undefined} style={{ left: px(t.day) }}>{t.text}</span>)}
        </div>
        {hover && !playing && (
          <div className="ct-tip" style={{ left: Math.min(width - 96, Math.max(96, hover.x)) }} aria-hidden="true">
            <b>{longDate(dateOf(m, hover.d))}</b>
            <span>{dayWords(m.per[hover.d]) || 'Nothing recorded'}{m.busiest[0] === hover.d ? ' · your busiest day' : ''}</span>
          </div>
        )}
      </div>
      <div className="ct-end">
        {days > 120 && (
          <div className="cg-seg" role="group" aria-label="How far back the timeline goes">
            {SPANS.filter((s) => !s.days || s.days < days).map((s) => <button key={s.id} aria-pressed={span === s.id} onClick={() => setSpan(s.id)}>{s.text}</button>)}
          </div>
        )}
        <button className="cp-btn sm" disabled={at === null} onClick={() => { if (playing) onPlaying(false); go(null, true) }}>Today</button>
      </div>
      <span className="cp-sr" aria-live="polite">{playing ? 'Playing' : at !== null && day === at ? said || 'Nothing recorded on this day' : ''}</span>
    </div>
  )
})
