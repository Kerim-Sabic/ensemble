import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, ExternalLink, FolderOpen, ImageOff, Maximize2, Minus, Plus, Video, X } from 'lucide-react'
import { mediaKind } from '@shared/tools'
import { useStore } from '@/store'
import { api, baseName, cn } from '@/lib/util'
import { Tip } from './ui'

/**
 * Pictures and videos open here, over the whole window, instead of in another app.
 * A click on the picture or the wheel zooms, drag moves a zoomed picture, a click beside it closes,
 * and ← → step through everything shown alongside it.
 */

/** Where the picture on screen was opened from, so that it can grow out of there. */
let origin: { path: string; rect: DOMRect } | null = null

/** Still pictures the app took of things, by what they show: nobody's files, so there is no folder to lead to. */
const names = new Map<string, string>()
const nameOf = (path: string): string => names.get(path) || baseName(path)

/** The thing somebody points at, large. The other things in sight are an arrow key away. */
export function viewLooks(target: HTMLElement, path: string): void {
  const paths = new Set<string>()
  for (const el of document.querySelectorAll<HTMLElement>('[data-look-thing]')) {
    const p = el.dataset.lookThing
    if (!p) continue
    paths.add(p)
    if (el.dataset.lookName) names.set(p, el.dataset.lookName)
  }
  const all = [...paths]
  origin = { path, rect: target.getBoundingClientRect() }
  useStore.getState().openViewer(all, Math.max(0, all.indexOf(path)))
}

/** Opens the viewer on `path`, with every picture and video in the same part of the window around it. */
export function viewFrom(target: Element | null, path: string): void {
  const scope = target?.closest('[data-view-scope]') || document.querySelector('[data-view-scope]') || document.body
  const seen = new Set<string>()
  const paths: string[] = []
  for (const el of scope.querySelectorAll<HTMLElement>('[data-view-path]')) {
    const p = el.dataset.viewPath || ''
    const k = mediaKind(p)
    if (!p || seen.has(p) || (k !== 'image' && k !== 'video')) continue
    seen.add(p)
    paths.push(p)
  }
  if (!seen.has(path)) paths.push(path)
  origin = target ? { path, rect: target.getBoundingClientRect() } : null
  useStore.getState().openViewer(paths, Math.max(0, paths.indexOf(path)))
}

const MAX = 8
const OUT = 170
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The picture as the page behind the viewer shows it, when it is in view there. */
function behind(path: string): DOMRect | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-view-path], [data-look-thing]')) {
    if (el.dataset.viewPath !== path && el.dataset.lookThing !== path) continue
    const r = el.getBoundingClientRect()
    if (r.width > 8 && r.height > 8 && r.bottom > 60 && r.top < window.innerHeight - 60) return r
  }
  return null
}

export function Viewer() {
  const viewer = useStore((s) => s.viewer)
  if (!viewer) return null
  return <Open paths={viewer.paths} start={viewer.index} />
}

function Open({ paths, start }: { paths: string[]; start: number }) {
  const close = useStore((s) => s.closeViewer)
  const toast = useStore((s) => s.toast)
  const [index, setIndex] = useState(start)
  const [closing, setClosing] = useState(false)
  const path = paths[index] || paths[0]
  const kind = mediaKind(path)
  const many = paths.length > 1

  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [nat, setNat] = useState({ w: 0, h: 0 })
  // Null while the picture is fitted to the window, whatever size that has.
  const [zoom, setZoom] = useState<{ s: number; x: number; y: number } | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [moving, setMoving] = useState(false)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean; on: boolean } | null>(null)

  // The room the bar above, the row of pictures below and the round buttons at the sides leave free.
  const pad = { top: 56, bottom: many ? 92 : 28, side: size.w < 1100 ? 68 : 76 }
  const room = { w: Math.max(80, size.w - pad.side * 2), h: Math.max(80, size.h - pad.top - pad.bottom) }
  const fit = nat.w && size.w ? Math.min(1, room.w / nat.w, room.h / nat.h) : 1
  const view = zoom ?? { s: fit, x: 0, y: 0 }
  const zoomed = view.s > fit * 1.001
  /** Up or down from the middle of the window to the middle of that room. */
  const shift = (pad.top - pad.bottom) / 2

  const place = (v: { s: number; x: number; y: number }): string => `translate(-50%, -50%) translate(${v.x}px, ${v.y + shift}px) scale(${v.s})`
  /** The same picture, laid over a place on the page. */
  const placeOn = (r: DOMRect): string =>
    `translate(-50%, -50%) translate(${r.left + r.width / 2 - size.w / 2}px, ${r.top + r.height / 2 - size.h / 2}px) scale(${Math.max(r.width / nat.w, r.height / nat.h)})`

  const shut = useCallback((): void => {
    if (closing) return
    setClosing(true)
    const to = kind === 'image' && nat.w && !still() ? behind(path) : null
    if (to) img.current?.animate([{ transform: place(view), opacity: 1 }, { transform: placeOn(to), opacity: 0.2 }], { duration: OUT, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
    setTimeout(close, OUT)
    // place and placeOn only read what is listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing, close, kind, path, nat.w, nat.h, size.w, size.h, view.s, view.x, view.y, shift])
  const go = useCallback((d: number): void => setIndex((i) => (i + d + paths.length) % paths.length), [paths.length])

  // The stage's size, kept current as the window changes.
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The keyboard is the viewer's while it is open: what is typed must not land in the message behind it.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus({ preventScroll: true })
    return () => before?.isConnected ? before.focus({ preventScroll: true }) : undefined
  }, [])
  // The window's own buttons step back while a picture fills the window.
  useEffect(() => {
    void api.dimWindowButtons(true).catch(() => undefined)
    return () => void api.dimWindowButtons(false).catch(() => undefined)
  }, [])

  // A new file starts fitted.
  useEffect(() => {
    setLoaded(false)
    setFailed(false)
    setNat({ w: 0, h: 0 })
    setZoom(null)
  }, [path])

  // The first picture grows out of the one that was clicked.
  useLayoutEffect(() => {
    if (!loaded || !nat.w || !size.w) return
    const from = origin
    origin = null
    if (from?.path !== path || from.rect.width < 8 || still()) return
    img.current?.animate([{ transform: placeOn(from.rect), opacity: 0.4 }, { opacity: 1, offset: 0.4 }, { transform: place(view), opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  // The neighbours load ahead, so stepping through is instant.
  useEffect(() => {
    for (const d of [1, -1]) {
      const p = paths[(index + d + paths.length) % paths.length]
      if (p && mediaKind(p) === 'image') new Image().src = api.fileUrl(p)
    }
  }, [index, paths])

  /** A zoomed picture can be moved until its edge is in the free room, never out of sight. */
  const held = useCallback(
    (v: { s: number; x: number; y: number }): { s: number; x: number; y: number } => {
      const mx = Math.max(0, (nat.w * v.s - room.w) / 2)
      const my = Math.max(0, (nat.h * v.s - room.h) / 2)
      return { s: v.s, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) }
    },
    [nat.w, nat.h, room.w, room.h],
  )

  /** Zooms to `next` (or by a function of the current zoom), keeping the point under (cx, cy) where it is. */
  const zoomAt = useCallback(
    (next: number | ((s: number) => number), cx?: number, cy?: number): void => {
      setZoom((z) => {
        const v = z ?? { s: fit, x: 0, y: 0 }
        const s = clamp(typeof next === 'function' ? next(v.s) : next, fit, MAX)
        const r = stage.current?.getBoundingClientRect()
        if (!r || s <= fit * 1.001) return null
        const mid = { x: r.left + r.width / 2, y: r.top + r.height / 2 + shift }
        const px = (cx ?? mid.x) - mid.x
        const py = (cy ?? mid.y) - mid.y
        return held({ s, x: px - ((px - v.x) * s) / v.s, y: py - ((py - v.y) * s) / v.s })
      })
    },
    [fit, shift, held],
  )
  const reset = (): void => setZoom(null)
  /** Full size, or twice as large when the picture is already shown at full size. */
  const closer = fit < 0.95 ? 1 : 2

  const copy = async (): Promise<void> => {
    try {
      await api.copyImage(path)
      toast('Picture copied')
    } catch {
      toast('Could not copy that picture', 'warn')
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const handled = (): void => {
        e.preventDefault()
        e.stopPropagation()
      }
      const mod = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') {
        handled()
        if (zoomed) reset()
        else shut()
      } else if (e.key === ' ' && !mod) {
        // Space put it here and puts it back. A button or a film that is in focus keeps the key.
        if (document.activeElement instanceof HTMLButtonElement || document.activeElement instanceof HTMLVideoElement) return
        handled()
        if (!e.repeat) shut()
      } else if (e.key === 'Tab') {
        // Tab goes round inside the viewer.
        const all = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), video') || [])]
        if (!all.length) return
        const at = all.indexOf(document.activeElement as HTMLElement)
        handled()
        all[(at < 0 ? (e.shiftKey ? all.length - 1 : 0) : at + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus()
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && many && !mod) {
        handled()
        go(e.key === 'ArrowRight' ? 1 : -1)
      } else if ((e.key === 'Home' || e.key === 'End') && many) {
        handled()
        setIndex(e.key === 'Home' ? 0 : paths.length - 1)
      } else if (kind === 'image' && (e.key === '+' || e.key === '=')) {
        handled()
        zoomAt((s) => s * 1.4)
      } else if (kind === 'image' && e.key === '-') {
        handled()
        zoomAt((s) => s / 1.4)
      } else if (kind === 'image' && e.key === '0') {
        handled()
        reset()
      } else if (kind === 'image' && e.key === '1') {
        handled()
        zoomAt(1)
      } else if (kind === 'image' && mod && e.key.toLowerCase() === 'c') {
        handled()
        void copy()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const onWheel = (e: React.WheelEvent): void => {
    if (kind !== 'image' || !loaded) return
    // A trackpad pinch arrives as a wheel with ctrl held, in small steps.
    const step = e.ctrlKey ? Math.exp(-e.deltaY / 100) : Math.exp(-e.deltaY / 400)
    // Applied to the zoom as it is by then, so a fast run of wheel steps adds up.
    zoomAt((s) => s * step, e.clientX, e.clientY)
  }
  const onDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, on: e.target === img.current }
    if (zoomed) {
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        /* a synthetic pointer */
      }
    }
  }
  const onMove = (e: React.PointerEvent): void => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
      d.moved = true
      if (zoomed) setMoving(true)
    }
    if (zoomed && d.moved) setZoom((z) => z && held({ s: z.s, x: d.vx + dx, y: d.vy + dy }))
  }
  const onUp = (e: React.PointerEvent): void => {
    const d = drag.current
    drag.current = null
    setMoving(false)
    if (!d || d.moved || closing) return
    // A click on the picture goes closer and back. A click beside it closes. A drag does neither.
    if (d.on) {
      if (zoomed) reset()
      else zoomAt(closer, e.clientX, e.clientY)
    } else if (e.target === e.currentTarget) shut()
  }

  const pct = Math.round(view.s * 100)
  const see = /\.(png|webp|gif|svg|avif)$/i.test(path)
  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${nameOf(path)}`}
      className={cn('no-drag fixed inset-0 z-[80] overflow-hidden bg-[rgba(11,11,13,0.96)] text-white outline-none backdrop-blur-xl', closing ? 'animate-[viewer-out_170ms_ease-in_forwards]' : 'animate-[viewer-in_180ms_ease-out]')}
    >
      {/* the picture or video */}
      <div
        ref={stage}
        onWheel={onWheel}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          drag.current = null
          setMoving(false)
        }}
        className="absolute inset-0 touch-none overflow-hidden select-none"
      >
        {failed ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-10 text-center">
            <ImageOff className="mb-2 size-7 text-white/40" strokeWidth={1.6} />
            <div className="text-[15px] font-medium">This file can’t be opened</div>
            <div className="max-w-[420px] text-[13px] leading-relaxed text-white/60">It may have been moved, renamed or deleted since it was made.</div>
          </div>
        ) : kind === 'video' ? (
          <div className="pointer-events-none absolute flex items-center justify-center" style={{ inset: `${pad.top}px ${pad.side}px ${pad.bottom}px` }}>
            <video
              key={path}
              src={api.fileUrl(path)}
              controls
              autoPlay
              onLoadedMetadata={(e) => setNat({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
              onError={() => setFailed(true)}
              className="pointer-events-auto max-h-full max-w-full rounded-[10px] shadow-[0_24px_70px_rgba(0,0,0,0.55)]"
            />
          </div>
        ) : (
          <img
            key={path}
            ref={img}
            data-picture
            src={api.fileUrl(path)}
            alt={nameOf(path)}
            draggable={false}
            onLoad={(e) => {
              setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
              setLoaded(true)
            }}
            onError={() => setFailed(true)}
            style={{
              width: nat.w || undefined,
              height: nat.h || undefined,
              transform: place(view),
              transition: moving || !loaded ? 'none' : 'transform 180ms cubic-bezier(.2,.8,.2,1)',
              opacity: loaded ? 1 : 0,
              borderRadius: zoomed ? 0 : 8 / view.s,
              imageRendering: view.s > 4 ? 'pixelated' : undefined,
              // Shows only through a picture that is see-through, so that dark lettering stays readable.
              ...(see && loaded ? { background: `repeating-conic-gradient(#ffffff 0% 25%, #e8e8eb 0% 50%) 50% / ${18 / view.s}px ${18 / view.s}px` } : {}),
            }}
            className={cn('absolute top-1/2 left-1/2 max-w-none origin-center shadow-[0_24px_70px_rgba(0,0,0,0.5)]', zoomed ? (moving ? 'cursor-grabbing' : 'cursor-zoom-out') : 'cursor-zoom-in')}
          />
        )}
      </div>

      {/* what it is, and what can be done with it: in the window's own title bar */}
      <div className="drag absolute inset-x-0 top-0 grid h-[44px] grid-cols-[minmax(146px,1fr)_auto_minmax(146px,1fr)] items-center gap-3 bg-gradient-to-b from-black/45 to-transparent">
        <div className="flex min-w-0 items-baseline gap-2 pl-4">
          {names.has(path)
            ? <span className="min-w-0 truncate text-[13px] font-medium">{nameOf(path)}</span>
            : <span draggable data-drag-path={path} className="no-drag min-w-0 cursor-grab truncate text-[13px] font-medium" title={`${path}\nDrag to take a copy`}>{baseName(path)}</span>}
          <span className="tabular shrink-0 text-[12px] text-white/55">
            {many ? `${index + 1} of ${paths.length}` : ''}
            {nat.w ? `${many ? ' · ' : ''}${nat.w} × ${nat.h}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          {kind === 'image' && !failed && (
            <>
              <Bar label="Zoom out" kbd="−" disabled={!zoomed} onClick={() => zoomAt((s) => s / 1.4)}>
                <Minus className="size-4" />
              </Bar>
              <Tip label={zoomed ? 'Fit to the window' : closer === 1 ? 'Show at full size' : 'Show twice as large'} kbd={zoomed ? '0' : undefined}>
                <button onClick={() => (zoomed ? reset() : zoomAt(closer))} className="tabular no-drag h-8 min-w-[52px] rounded-[8px] px-1.5 text-[12px] font-medium text-white/85 transition-colors hover:bg-white/12 hover:text-white">
                  {pct}%
                </button>
              </Tip>
              <Bar label="Zoom in" kbd="+" disabled={view.s >= MAX} onClick={() => zoomAt((s) => s * 1.4)}>
                <Plus className="size-4" />
              </Bar>
              <span className="mx-1.5 h-4 w-px bg-white/18" />
              <Bar label="Copy picture" kbd="Ctrl C" onClick={() => void copy()}>
                <Copy className="size-[15px]" />
              </Bar>
            </>
          )}
          {!names.has(path) && (
            <Bar label="Show in folder" onClick={() => void api.showInFolder(path)}>
              <FolderOpen className="size-[15px]" />
            </Bar>
          )}
          {!failed && !names.has(path) && (
            <Bar label="Open in another app" onClick={() => void api.openPath(path)}>
              <ExternalLink className="size-[15px]" />
            </Bar>
          )}
        </div>
        {/* On Windows the window's own buttons are drawn here. */}
        <span />
      </div>

      {/* Below the window's own buttons, never under them: closing a picture must not close the app. */}
      <Tip label="Close" kbd="Esc" side="left">
        <button data-viewer-close onClick={shut} aria-label="Close" className={cn(ROUND, 'top-[56px] right-[14px]')}>
          <X className="size-[21px]" strokeWidth={2.1} />
        </button>
      </Tip>

      {many && (
        <>
          <Side side="left" shift={shift} onClick={() => go(-1)} />
          <Side side="right" shift={shift} onClick={() => go(1)} />
          <Strip paths={paths} index={index} onPick={setIndex} />
        </>
      )}
    </div>
  )
}

/** The round buttons over the picture: readable on a white picture and on a black one. */
const ROUND =
  'absolute flex size-[42px] items-center justify-center rounded-full bg-[rgba(38,38,42,0.82)] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16),0_4px_16px_rgba(0,0,0,0.35)] backdrop-blur-md transition-[background,color,transform] duration-150 outline-none hover:bg-white hover:text-[#17171a] focus-visible:shadow-[0_0_0_2px_#fff,0_0_0_4px_rgba(0,0,0,0.6)] active:scale-95'

function Bar({ label, kbd, onClick, disabled, children }: { label: string; kbd?: string; disabled?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <Tip label={label} kbd={kbd}>
      <button onClick={onClick} disabled={disabled} aria-label={label} className="no-drag flex size-8 items-center justify-center rounded-[8px] text-white/80 transition-colors outline-none hover:bg-white/12 hover:text-white focus-visible:shadow-[0_0_0_2px_rgba(255,255,255,0.8)] disabled:pointer-events-none disabled:text-white/30">
        {children}
      </button>
    </Tip>
  )
}

function Side({ side, shift, onClick }: { side: 'left' | 'right'; shift: number; onClick(): void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button onClick={onClick} aria-label={side === 'left' ? 'Previous' : 'Next'} style={{ top: `calc(50% + ${shift - 21}px)` }} className={cn(ROUND, side === 'left' ? 'left-[14px]' : 'right-[14px]')}>
      <Icon className={cn('size-[22px]', side === 'left' ? '-ml-0.5' : '-mr-0.5')} />
    </button>
  )
}

function Strip({ paths, index, onPick }: { paths: string[]; index: number; onPick(i: number): void }) {
  const box = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    row.current?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: still() ? 'auto' : 'smooth' })
  }, [index])
  return (
    <div ref={box} onWheel={(e) => box.current?.scrollBy({ left: e.deltaY + e.deltaX })} className="pointer-events-none absolute inset-x-0 bottom-0 overflow-x-auto overflow-y-hidden px-4 pt-3 pb-4 [scrollbar-width:none]">
      <div ref={row} className="pointer-events-auto mx-auto flex w-max items-center gap-2">
        {paths.map((p, i) => (
          <button
            key={p}
            onClick={() => onPick(i)}
            aria-label={nameOf(p)}
            aria-current={i === index || undefined}
            className={cn(
              'relative size-[52px] shrink-0 overflow-hidden rounded-[9px] bg-white/10 transition-[opacity,box-shadow] duration-150 outline-none focus-visible:opacity-100',
              i === index ? 'opacity-100 shadow-[0_0_0_2px_#0b0b0d,0_0_0_4px_#fff]' : 'opacity-55 hover:opacity-100',
            )}
          >
            {mediaKind(p) === 'video' ? (
              <span className="flex size-full items-center justify-center">
                <Video className="size-5 text-white/80" />
              </span>
            ) : (
              <img src={api.fileUrl(p)} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A small "open large" button for a video playing in place. */
export function ExpandButton({ path, className }: { path: string; className?: string }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        viewFrom(e.currentTarget, path)
      }}
      aria-label="Open large"
      className={cn('flex size-7 items-center justify-center rounded-[8px] bg-black/55 text-white backdrop-blur-sm transition-opacity hover:bg-black/75', className)}
    >
      <Maximize2 className="size-3.5" />
    </button>
  )
}
