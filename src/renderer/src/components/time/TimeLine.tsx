import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Check, ChevronUp, Columns2, X } from 'lucide-react'
import type { Moment, Timeline } from '@shared/time'
import { useStore, workingIn } from '@/store'
import { cn } from '@/lib/util'
import { Tip } from '../ui'
import { GoBack } from './GoBack'
import { holdAgainst, stepAgainst, useAgainst } from '../differ/state'
import { goTo, showMoment, useLine, useTime, useTimeUi, whenWords } from './state'
import './time.css'

// The one line of time under what a chat made. Each notch is a moment a person remembers; moving along it shows the
// thing as it was then, and "Go back to here" brings all of it back. Opened wider, the same line shows who did what.

/** Narrower than this, a notch has no room for its name: only the one on show says it. */
const NAMED = 92
const LEAST = 14

const said = (m: Moment, line: Timeline): string =>
  [m.title, whenWords(m.at), m.gap ? 'its changes were not kept' : m.aside ? 'gone back on, and kept' : m.id === line.here ? 'now' : ''].filter(Boolean).join(', ')

export function TimeLine({ chatId, wide = false, onWide, tools, note, onPick, children }: {
  chatId: string
  /** The team's work is on show above the line. */
  wide?: boolean
  onWide?(wide: boolean): void
  /** Beside the line's own controls. */
  tools?: ReactNode
  /** Something the thing on show has to say about this moment. */
  note?: string
  /** A moment was chosen here. */
  onPick?(): void
  /** Who did what, drawn while it is wide. */
  children?: ReactNode
}) {
  const line = useLine(chatId)
  const { at, beside } = useTime(chatId)
  const has = !!line && line.moments.length > 1
  if (!has && !onWide) return null
  const moment = (at && line?.moments.find((m) => m.id === at)) || null
  return (
    <section className="tm" aria-label="Moments" data-time={has ? '' : 'none'}>
      {moment && line && <Acts key={chatId} chatId={chatId} line={line} moment={moment} beside={beside} note={note} />}
      {!moment && line && <Done chatId={chatId} line={line} />}
      {wide && <div className="tm-wide">{children}</div>}
      <div className="tm-strip">
        {has ? <Track chatId={chatId} line={line} at={at} onPick={onPick} /> : <span className="flex-1" />}
        {tools}
        {onWide && (
          <Tip label={wide ? 'Hide who did what' : 'Who did what, and when'} side="top">
            <button type="button" className="tm-more" aria-expanded={wide} aria-label="The team’s work" data-time-wide onClick={() => onWide(!wide)}>
              <span className="tm-more-word">The team’s work</span>
              <ChevronUp className={cn('size-3.5 transition-transform duration-200', wide && 'rotate-180')} />
            </button>
          </Tip>
        )}
      </div>
    </section>
  )
}

function Track({ chatId, line, at, onPick }: { chatId: string; line: Timeline; at: string | null; onPick?(): void }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [over, setOver] = useState<number | null>(null)
  const working = useStore((s) => workingIn(s, chatId) > 0)
  const against = useAgainst(chatId)
  const { moments, here } = line
  const cells = moments.length + (working ? 1 : 0)
  const cell = Math.max(LEAST, width / cells)
  const named = cell >= NAMED
  const now = moments.findIndex((m) => m.id === here)
  const on = at ? moments.findIndex((m) => m.id === at) : now
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = (): void => setWidth(el.clientWidth)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // More moments than there is room for: the one on show stays in sight.
  useEffect(() => {
    const el = box.current
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (on + 0.5) * cell - el.clientWidth / 2
  }, [on, cell, cells])

  const pick = (i: number): void => {
    const m = moments[Math.max(0, Math.min(moments.length - 1, i))]
    if (!m || m.id === at || (!at && m.id === here)) return
    showMoment(chatId, m.id)
    onPick?.()
  }
  const under = (e: PointerEvent<HTMLDivElement>): number => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.floor((e.clientX - r.left + e.currentTarget.scrollLeft) / cell)
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) stepAgainst(chatId, e.key === 'ArrowLeft' ? -1 : 1)
    else if (e.key === 'ArrowLeft') pick(on - 1)
    else if (e.key === 'ArrowRight') pick(on + 1)
    else if (e.key === 'Home') pick(0)
    else if (e.key === 'End') showMoment(chatId, null)
    else if ((e.key === 'Enter' || e.key === ' ') && at) showMoment(chatId, at, { asking: true })
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const tip = named || over === null || !moments[over] ? null : moments[over]
  return (
    <div className="tm-box">
      <div
        ref={box}
        className="tm-track"
        role="slider"
        tabIndex={0}
        aria-label="Moment on show"
        aria-valuemin={1}
        aria-valuemax={moments.length}
        aria-valuenow={on + 1}
        aria-valuetext={moments[on] ? said(moments[on], line) : 'Now'}
        data-named={named || undefined}
        onKeyDown={keys}
        onPointerDown={(e) => {
          if (e.button) return
          try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer that is already gone */ }
          const i = under(e)
          if (e.shiftKey && moments[i]) return holdAgainst(chatId, moments[i].id)
          if (i >= moments.length) showMoment(chatId, null)
          else pick(i)
        }}
        onPointerMove={(e) => {
          const i = under(e)
          setOver(i)
          if (e.buttons & 1 && !e.shiftKey) pick(i)
        }}
        onPointerLeave={() => setOver(null)}
      >
        <div className="tm-cells" style={{ width: cell * cells }}>
          {moments.map((m, i) => (
            <span
              key={m.id} className="tm-cell" style={{ width: cell }} data-moment={m.id} data-kind={m.kind}
              data-aside={m.aside || undefined} data-gap={m.gap ? '' : undefined} data-here={i === now || undefined} data-on={i === on || undefined} data-over={i === over || undefined} data-against={m.id === against || undefined}
              title={named ? said(m, line) : undefined}
            >
              <i className="tm-notch" />
              {named && <span className="tm-name">{m.title}</span>}
            </span>
          ))}
          {working && <span className="tm-cell" style={{ width: cell }} data-live><i className="tm-notch" />{named && <span className="tm-name">At work</span>}</span>}
        </div>
      </div>
      {!named && moments[on] && !tip && <span className="tm-one" style={{ left: `clamp(80px, ${(on + 0.5) * cell - (box.current?.scrollLeft || 0)}px, calc(100% - 80px))` }}>{moments[on].title}</span>}
      {tip && <span className="tm-one" data-over style={{ left: `clamp(80px, ${(over! + 0.5) * cell - (box.current?.scrollLeft || 0)}px, calc(100% - 80px))` }}>{tip.title}</span>}
    </div>
  )
}

/** What came of going back, with the way back from there. On the line rather than in a message over it. */
function Done({ chatId, line }: { chatId: string; line: Timeline }) {
  const done = useTimeUi((s) => (s.done?.chatId === chatId ? s.done : null))
  const working = useStore((s) => workingIn(s, chatId) > 0)
  const close = (): void => useTimeUi.getState().set({ done: null })
  useEffect(() => {
    if (done && working) close()
  }, [done, working])
  if (!done) return null
  const from = line.moments.find((m) => m.id === done.from)
  const takeBack = (): void => {
    if (from) void goTo(chatId, from.id, from.title).then((e) => e && useStore.getState().toast(e, 'warn'))
  }
  return (
    <div className="tm-acts" data-time-done>
      <Check className="tm-check" aria-hidden />
      <span className="tm-what" role="status">
        <b>{done.title}</b>
        <span className={cn('tm-about', done.left && 'tm-not')}>{done.left || 'Everything is as it was then.'}</span>
      </span>
      {from && <button type="button" className="tm-beside" data-time-again onClick={takeBack}>Take that back</button>}
      <button type="button" aria-label="Close" className="tm-close" onClick={close}><X className="size-4" /></button>
    </div>
  )
}

/** What is on show, and what can be done with it. Over the thing itself, so the line under it stands still. */
function Acts({ chatId, line, moment, beside, note }: { chatId: string; line: Timeline; moment: Moment; beside: boolean; note?: string }) {
  const first = moment.id === line.moments[0].id && !!line.thinned
  useEffect(() => {
    const down = (e: globalThis.KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[data-differ-marks], [data-differ-view]') || useStore.getState().modal || t?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('[data-radix-popper-content-wrapper]')) return
      e.preventDefault()
      showMoment(chatId, null)
    }
    // Before the views under it, which have an Escape of their own.
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [chatId])
  const about = note || (moment.gap ? (/drive was full/.test(moment.gap) ? 'The drive was full, so what this changed was not kept.' : 'What this changed was not kept.') : first ? (line.thinned!.why === 'room' ? 'Older moments were cleared to make room.' : 'Older moments were cleared after two weeks.') : moment.aside ? 'You went back on this. It is kept.' : '')
  return (
    <div className="tm-acts" data-time-acts>
      <span className="tm-what" role="status">
        <b>{moment.title}</b>
        <span className="tm-when tabular">{whenWords(moment.at)}</span>
        {about ? <span className="tm-about">{about}</span> : moment.both && <button type="button" className="tm-about tm-both" title={`${moment.both.words} Look at them.`} data-time-joined onClick={() => useStore.getState().setModal({ kind: 'joined', chatId, id: moment.both!.id })}>{moment.both.words}</button>}
      </span>
      <Tip label="Then on the left, now on the right" side="top">
        <button type="button" className="tm-beside" aria-pressed={beside} aria-label="Beside now" data-time-beside onClick={() => useTimeUi.getState().set({ beside: !beside })}>
          <Columns2 className="size-3.5" /> <span>Beside now</span>
        </button>
      </Tip>
      <GoBack key={moment.id} chatId={chatId} line={line} moment={moment} />
      <Tip label="Back to now" kbd="Esc" side="top">
        <button type="button" aria-label="Back to now" className="tm-close" data-time-now onClick={() => showMoment(chatId, null)}><X className="size-4" /></button>
      </Tip>
    </div>
  )
}

