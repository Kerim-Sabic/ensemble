// A size check loads the page fresh at each viewport, in one temporary locked frame at a time, and
// keeps only the numbers the page reports through the preview's private port. The frame keeps its
// true CSS size and is scaled to fit, so what is shown is the layout that was measured.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, CircleCheck, CircleDashed, RotateCw, TriangleAlert, X } from 'lucide-react'
import { cn } from '@/lib/util'
import { PagePreview } from './iui/AppFrame'
import { Button, IconButton, Spinner } from './ui'
import { sizeCount, sizeFix, sizeLine, sizeReading, sizeVerdict, tooWide, type Reading, type Viewport } from './versions'

const SILENT = 6000 // No numbers at all by now: the page cannot be measured.
const VAGUE = 1500 // Only numbers for some other width by now: this size is not measured.
const QUIET = 700 // No new numbers for this long: the layout has settled.
const CAP = 4000 // Still changing after this long: say so, with the widest overflow seen.

type Run = { id: number; readings: (Reading | null)[]; shown: number }

export function SizeCheck({ html, sizes, file, source, blocked, onNote, onDraft, onClose }: {
  html: string; sizes: Viewport[]; file: string; source: string
  /** Set while a request cannot be drafted, with the reason when there is one to give. */
  blocked?: string
  onNote(text: string): void; onDraft(request: string): void; onClose(): void
}) {
  const [run, setRun] = useState<Run>({ id: 0, readings: [], shown: 0 })
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [actual, setActual] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const live = useRef('')
  const hear = useRef<((raw: unknown) => void) | undefined>(undefined)
  const at = run.readings.length
  const busy = at < sizes.length
  const index = busy ? at : run.shown
  const view = sizes[index]
  const fit = Math.max(0.05, Math.min(1, box.width / view.width, box.height / view.height))
  const scale = actual ? 1 : fit

  useEffect(() => {
    if (at >= sizes.length) return
    const id = run.id
    const width = sizes[at].width
    let last: Reading | undefined
    let most = 0
    let vague: ReturnType<typeof setTimeout> | undefined
    let quiet: ReturnType<typeof setTimeout> | undefined
    let cap: ReturnType<typeof setTimeout> | undefined
    const done = (reading: Reading | null, stop = false) => setRun(now => {
      if (now.id !== id || now.readings.length !== at) return now
      const readings = [...now.readings, reading]
      while (stop && readings.length < sizes.length) readings.push(null)
      if (readings.length < sizes.length) return { ...now, readings }
      const wide = readings.findIndex(r => tooWide(r))
      return { ...now, readings, shown: wide < 0 ? at : wide }
    })
    // A page that never answers will not answer at the next size either.
    const silent = setTimeout(() => done(null, true), SILENT)
    live.current = id + ':' + at
    hear.current = raw => {
      clearTimeout(silent)
      const reading = sizeReading(width, raw)
      if (!reading) {
        // Numbers that cannot be this viewport's. Another size may still be measurable.
        if (!last) vague ??= setTimeout(() => done(null), VAGUE)
        return
      }
      clearTimeout(vague)
      most = Math.max(most, reading.over)
      if (!last) cap = setTimeout(() => done({ ...reading, ...last, over: most, moving: true }), CAP)
      last = reading
      clearTimeout(quiet)
      quiet = setTimeout(() => done(reading), QUIET)
    }
    return () => {
      hear.current = undefined
      clearTimeout(silent)
      clearTimeout(vague)
      clearTimeout(quiet)
      clearTimeout(cap)
    }
  }, [run.id, at, sizes])

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = () => setBox(was => was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const results = sizes.map((size, i) => ({ ...size, reading: run.readings[i] ?? null }))
  const verdict = sizeVerdict(results)
  const request = busy ? undefined : sizeFix(file, results)
  const [images, alt, ids] = (['images', 'alt', 'ids'] as const).map(key => sizeCount(results, key))
  const upTo = (n: { most: number; same: boolean }) => (n.same ? '' : 'Up to ') + n.most
  // The frame that loaded hears only for its own run and size, whatever is on screen by then.
  const key = run.id + ':' + index
  const listen = busy ? (raw: unknown) => { if (live.current === key) hear.current?.(raw) } : undefined

  return (
    <section data-size-check aria-label="Size check" className="absolute inset-0 z-10 flex animate-fade-in bg-surface">
      <div className="flex w-[292px] shrink-0 flex-col border-r border-line">
        <header className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4">
          <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">Size check <span className="font-normal text-ink-3">· {source}</span></h3>
          <IconButton label="Close size check" onClick={onClose}><X className="size-4" /></IconButton>
        </header>
        <ul className="flex shrink-0 flex-col gap-0.5 px-2">
          {results.map((size, i) => {
            const waiting = i > at
            const now = i === at
            const wide = tooWide(size.reading)
            return <li key={size.width}>
              <button type="button" data-size={size.width} aria-pressed={!busy && i === run.shown} aria-disabled={busy}
                onClick={() => !busy && setRun(was => ({ ...was, shown: i }))}
                className={cn('flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-[7px] text-left outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-[var(--action)]',
                  i === index ? 'bg-surface-2 shadow-card' : busy ? '' : 'hover:bg-hover', busy && 'cursor-default')}>
                <span className="grid size-5 shrink-0 place-items-center">
                  {now ? <Spinner /> : waiting ? <span className="size-1.5 rounded-full bg-line-2" />
                    : wide ? <TriangleAlert className="size-4 text-warn" aria-hidden />
                    : size.reading && !size.reading.moving ? <CircleCheck className="size-4 text-ok" aria-hidden />
                    : <CircleDashed className="size-4 text-ink-4" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-ink">{size.name}</span>
                    <span className="tabular shrink-0 text-[11.5px] text-ink-3">{size.width} × {size.height}</span>
                  </span>
                  <span className={cn('block truncate text-[12px]', now || waiting ? 'text-ink-3' : wide ? 'text-warn' : 'text-ink-2')}>
                    {now ? 'Measuring…' : waiting ? 'Waiting' : sizeLine(size.reading)}
                  </span>
                </span>
              </button>
            </li>
          })}
        </ul>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-3 text-[12px] leading-[1.5] text-ink-2">
          <p role="status" className={cn('font-medium', busy ? 'text-ink-2' : verdict.tone === 'warn' ? 'text-warn' : verdict.tone === 'ok' ? 'text-ok' : 'text-ink')}>
            {busy ? 'Measuring ' + (at + 1) + ' of ' + sizes.length + '…' : verdict.text}
          </p>
          {!busy && alt.most > 0 && <p>{upTo(alt)} {alt.most === 1 ? 'image has' : 'images have'} no alt attribute.</p>}
          {!busy && ids.most > 0 && <p>{upTo(ids)} repeated element {ids.most === 1 ? 'ID' : 'IDs'}.</p>}
          {!busy && images.most > 0 && <p>{upTo(images)} {images.most === 1 ? 'image' : 'images'} did not load in this offline preview and may be fine in a browser.</p>}
          {!busy && !results.some(r => r.reading) && <p>No usable numbers came back from the page. You can still look at it at each size.</p>}
        </div>
        <footer className="flex shrink-0 flex-col gap-1.5 border-t border-line px-3 pt-2.5 pb-3">
          {request && blocked && <p className="px-1 text-[12px] leading-[1.4] text-ink-3">{blocked}</p>}
          {request && <Button variant="primary" disabled={blocked !== undefined} onClick={() => onDraft(request)}>Draft fix request <ArrowUpRight className="size-4" /></Button>}
          {busy ? <Button onClick={onClose}>Cancel</Button>
            : <Button variant={request ? 'ghost' : 'secondary'} onClick={() => setRun(was => ({ id: was.id + 1, readings: [], shown: 0 }))}><RotateCw className="size-3.5" /> Check again</Button>}
        </footer>
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-surface-2">
        <div className="min-h-0 flex-1 px-5 pt-4 pb-1.5">
          <div ref={stage} className={cn('grid size-full', actual && fit < 1 ? 'overflow-auto [place-items:safe_center]' : 'place-items-center')}>
            {box.width > 0 && box.height > 0 && <div className="overflow-hidden rounded-[10px] bg-surface shadow-float"
              style={{ width: Math.round(view.width * scale), height: Math.round(view.height * scale) }}>
              <div style={{ width: view.width, height: view.height, transform: 'scale(' + scale + ')', transformOrigin: '0 0' }}>
                <PagePreview key={key} html={html} onNote={onNote} onChecks={listen} />
              </div>
            </div>}
          </div>
        </div>
        <div className="shrink-0 px-5 pb-2.5 text-center text-[11.5px] leading-[1.45] text-ink-3">
          <p className="flex h-6 items-center justify-center gap-1.5">
            <span data-size-shown className="tabular truncate text-ink-2">{view.name} · {view.width} × {view.height} px viewport · shown at {Math.round(scale * 100)}%</span>
            {fit < 1 && <button type="button" onClick={() => setActual(!actual)}
              className="shrink-0 rounded-[6px] bg-hover px-1.5 py-0.5 font-medium text-ink-2 outline-none transition-colors duration-150 hover:bg-active hover:text-ink focus-visible:ring-1 focus-visible:ring-[var(--action)]">
              {actual ? 'Fit' : 'Actual size'}</button>}
          </p>
          <p>Only width is measured, in a fresh offline load at each size. Not a device or browser test.</p>
        </div>
      </div>
    </section>
  )
}
