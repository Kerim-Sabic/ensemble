// What the stage shows when it is not a page: nothing yet (and how to start the project), a picture, a video, a
// sound, a document or a table. Built from the parts the chat already uses for the same things.
import { useEffect, useRef, useState } from 'react'
import { AppWindow, AudioLines, ExternalLink, FileText, Film, FolderOpen, GripVertical, Image as ImageIcon, MessageSquarePlus, PanelTop, Play, Square, Table2 } from 'lucide-react'
import type { DevRun, ResultState, Shown, ShownKind, ShownVersion } from '@shared/preview'
import { api, baseName, cn } from '@/lib/util'
import { useStore } from '@/store'
import { AudioPlayer, claim } from '../Media'
import { Markdown } from '../Markdown'
import { viewFrom } from '../Viewer'
import { seedComposer } from '../chat/Composer'
import { Button, Spinner } from '../ui'
import { engine } from './engine'
import { fixRequest, parseTable, whyFailed, type Area } from './logic'

export const KIND_ICON: Record<ShownKind, typeof PanelTop> = { page: PanelTop, app: AppWindow, picture: ImageIcon, video: Film, audio: AudioLines, document: FileText, table: Table2 }

// ───────────── nothing yet ─────────────

/**
 * Puts words into the message box for the person to read and send. On a narrow window the result takes the place of
 * the chat, so the chat is shown first and the words follow once its message box is there.
 */
function askInChat(text: string): void {
  const box = (): boolean => !!document.querySelector('.composer textarea')
  const was = box()
  if (was) seedComposer(text)
  useStore.getState().setView('chat')
  if (was) return
  let tries = 0
  const wait = (): void => {
    // One more frame, so the box is listening by then.
    if (box()) requestAnimationFrame(() => seedComposer(text))
    else if (tries++ < 90) requestAnimationFrame(wait)
  }
  requestAnimationFrame(wait)
}

export function Empty({ result, chatId, lead }: { result: ResultState; chatId: string; lead: string }) {
  const [asking, setAsking] = useState('')
  const [error, setError] = useState('')
  const run = result.run
  const script = result.scripts.find((s) => s.name === 'dev') || result.scripts[0]
  const start = (name: string): void => {
    setAsking(name)
    setError('')
    engine().devStart(chatId, name).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))).finally(() => setAsking(''))
  }
  const last = (run?.tail || '').trim().split(/\r?\n/).filter(Boolean).pop() || ''
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-5 overflow-y-auto px-6 py-8 text-center" data-rv-empty>
      <div className="flex max-w-[380px] flex-col items-center gap-1.5">
        <span className="grid size-9 place-items-center rounded-[10px] bg-surface-2 text-ink-3 shadow-card"><PanelTop className="size-[18px]" strokeWidth={1.75} /></span>
        <p className="mt-1.5 text-[14px] font-medium text-ink">Nothing to show yet</p>
        <p className="text-[13px] leading-[1.5] text-ink-3">Pages, pictures and programs the team makes appear here as soon as there is something to look at.</p>
      </div>

      {run && (run.state === 'starting' || run.state === 'running') && (
        <div className="w-full max-w-[420px] rounded-[12px] bg-surface-2 px-3.5 pt-3 pb-2.5 text-left shadow-card" role="status">
          <div className="flex items-center gap-2">
            <Spinner />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{run.state === 'starting' ? 'Starting the project' : run.url ? `Running at ${run.url.replace(/^https?:\/\//, '')}` : 'Running'}</span>
            <Button size="sm" variant="ghost" onClick={() => void engine().devStop(chatId)}><Square className="size-3" /> Stop</Button>
          </div>
          <code className="mt-1 block truncate font-mono text-[12px] text-ink-3">{run.command}</code>
          <div className="rv-progress mt-2.5" />
          <p className="mt-2 h-4 truncate font-mono text-[11.5px] text-ink-3">{last}</p>
        </div>
      )}

      {run?.state === 'failed' && (
        <div className="w-full max-w-[420px] rounded-[12px] bg-surface-2 px-3.5 py-3 text-left shadow-card" role="alert">
          <p className="text-[13px] font-medium text-ink">It did not start</p>
          <p className="mt-1 text-[12.5px] leading-[1.45] text-ink-2 [overflow-wrap:anywhere]">{whyFailed(run.tail)}</p>
          <code className="mt-1.5 block truncate font-mono text-[12px] text-ink-3">{run.command}</code>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" onClick={() => askInChat(fixRequest(run, lead))}>
              <MessageSquarePlus className="size-3.5" /> Ask {lead} to fix it
            </Button>
            <Button size="sm" disabled={!!asking} onClick={() => start(run.script)}>Try again</Button>
          </div>
        </div>
      )}

      {script && (!run || run.state === 'stopped') && (
        <div className="flex w-full max-w-[420px] items-center gap-3 rounded-[12px] bg-surface-2 py-2.5 pr-2.5 pl-3.5 text-left shadow-card">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-ink">This project can be started</span>
            <code className="block truncate font-mono text-[12px] text-ink-3" title={script.command}>{script.command}</code>
          </span>
          <Button variant="primary" size="sm" disabled={!!asking} onClick={() => start(script.name)}>
            {asking ? <Spinner className="text-inverse" /> : <Play className="size-3" />} Run it
          </Button>
        </div>
      )}
      {error && <p role="alert" className="max-w-[420px] text-[12.5px] text-warn">{error}</p>}
    </div>
  )
}

/** A page that could not be opened, or is still opening. */
export function Waiting({ title, error, onAgain }: { title: string; error?: string; onAgain(): void }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (error) return
    const t = setTimeout(() => setSlow(true), 7000)
    return () => clearTimeout(t)
  }, [error])
  return (
    <div className="grid h-full place-items-center px-6 text-center text-[13px] text-ink-3" role={error ? 'alert' : 'status'}>
      {error || slow ? (
        <div className="flex max-w-[320px] flex-col items-center gap-3">
          <span className="leading-[1.5] text-ink-2">{error || 'This is taking longer than a page should. It may still be starting.'}</span>
          <Button size="sm" onClick={() => { setSlow(false); onAgain() }}>Try again</Button>
        </div>
      ) : <span className="flex items-center gap-2"><Spinner /> Opening {title}</span>}
    </div>
  )
}

// ───────────── before and now ─────────────

/** The line between before and now: dragged with the mouse, or moved with the arrow keys. `at` is 0 to 1. */
export function Divider({ at, onMove, className, style }: { at: number; onMove(at: number): void; className?: string; style?: React.CSSProperties }) {
  const clamp = (v: number): number => Math.max(0, Math.min(1, v))
  const from = (e: React.PointerEvent<HTMLDivElement>): number => { const r = e.currentTarget.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width) }
  return (
    <div
      className={cn('pointer-events-auto absolute cursor-ew-resize touch-none', className)}
      style={style}
      onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer that is already gone */ } onMove(from(e)) }}
      onPointerMove={(e) => { if (e.buttons) onMove(from(e)) }}
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label="Then and now"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        aria-valuetext={`${Math.round(at * 100)}% of the older version`}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : e.key === 'Home' ? -1 : e.key === 'End' ? 1 : 0
          if (d) { e.preventDefault(); e.stopPropagation(); onMove(clamp(at + d)) }
        }}
        className="group/d absolute top-0 bottom-0 -ml-3 flex w-6 justify-center outline-none"
        style={{ left: `${at * 100}%` }}
      >
        <span className="h-full w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]" />
        <span className="absolute top-1/2 grid h-9 w-5 -translate-y-1/2 place-items-center rounded-full bg-white text-black shadow-[0_0_0_1px_rgba(0,0,0,0.25),0_2px_8px_rgba(0,0,0,0.3)] group-focus-visible/d:shadow-[0_0_0_2.5px_var(--rv-mark)]">
          <GripVertical className="size-3.5" />
        </span>
      </div>
    </div>
  )
}

export function Sides({ at, before, now }: { at: number; before: number; now: number }) {
  const tag = 'absolute top-2 rounded-[6px] bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white'
  return (
    <>
      {at > 0.14 && <span className={cn(tag, 'left-2')}>Version {before}</span>}
      {at < 0.86 && <span className={cn(tag, 'right-2')}>Now, version {now}</span>}
    </>
  )
}

// ───────────── files ─────────────

function OpenCard({ shown, why }: { shown: Shown; why: string }) {
  const Icon = KIND_ICON[shown.kind]
  return (
    <div className="grid h-full place-items-center px-6">
      <div className="flex max-w-[360px] flex-col items-center gap-3 text-center">
        <span className="grid size-11 place-items-center rounded-[12px] bg-surface-2 text-ink-3 shadow-card"><Icon className="size-5" strokeWidth={1.75} /></span>
        <div>
          <p className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{shown.path ? baseName(shown.path) : shown.title}</p>
          <p className="mt-1 text-[13px] leading-[1.5] text-ink-3">{why}</p>
        </div>
        {shown.full && (
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onClick={() => void api.openPath(shown.full!)}><ExternalLink className="size-3.5" /> Open</Button>
            <Button size="sm" onClick={() => void api.showInFolder(shown.full!)}><FolderOpen className="size-3.5" /> Show in folder</Button>
          </div>
        )}
      </div>
    </div>
  )
}

function Picture({ shown, old, kept, compare, stage }: { shown: Shown; old: ShownVersion | null; kept?: string; compare: boolean; stage: Area }) {
  const img = useRef<HTMLImageElement>(null)
  const [at, setAt] = useState(0.5)
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const then = old && (old.files?.[0] && kept ? `${kept}/${old.files[0].h}` : old.look)
  const measure = (): void => {
    const el = img.current
    const host = el?.parentElement
    if (!el || !host) return
    const r = el.getBoundingClientRect()
    const h = host.getBoundingClientRect()
    setBox({ x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height })
  }
  const both = !!old && compare
  useEffect(measure, [stage.w, stage.h, both])
  const now = `${api.fileUrl(shown.full!)}?v=${shown.at}`
  // An older one on its own stands in its own shape; held against now, both stand in the same place.
  if (old && !compare)
    return (
      <div className="relative grid h-full place-items-center overflow-hidden bg-surface-2 p-5" data-rv-then={old.v}>
        {then ? <img key={then} src={api.fileUrl(then)} alt={`${shown.title}, version ${old.v}`} draggable={false} className="max-h-full max-w-full rounded-[8px] object-contain shadow-float" /> : <p className="text-[13px] text-ink-3">Nothing was kept of this version.</p>}
      </div>
    )
  return (
    <div className="relative grid h-full place-items-center overflow-hidden bg-surface-2 p-5">
      <img
        ref={img}
        key={shown.at}
        src={now}
        alt={shown.title}
        data-view-path={shown.full}
        draggable={false}
        onLoad={measure}
        onClick={(e) => !both && viewFrom(e.currentTarget, shown.full!)}
        className={cn('rv-arrive max-h-full max-w-full rounded-[8px] object-contain shadow-float', !both && 'cursor-zoom-in')}
      />
      {both && box && (
        <>
          <div className="pointer-events-none absolute overflow-hidden rounded-[8px]" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
            {then && <img src={api.fileUrl(then)} alt={`Version ${old.v}`} className="absolute inset-0 size-full bg-surface-2 object-contain" style={{ clipPath: `inset(0 ${(1 - at) * 100}% 0 0)` }} />}
            <Sides at={at} before={old.v} now={shown.version} />
          </div>
          <Divider at={at} onMove={setAt} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
        </>
      )}
    </div>
  )
}

function Reading({ chatId, shown }: { chatId: string; shown: Shown }) {
  const [data, setData] = useState<{ text: string; format: string } | { error: string } | null>(null)
  const table = shown.kind === 'table'
  useEffect(() => {
    let live = true
    setData(null)
    if (!shown.path || !/\.(md|markdown|txt|csv|tsv)$/i.test(shown.path)) return setData({ error: '' })
    api.previewDeliverable(chatId, shown.path).then((r) => live && setData(r), () => live && setData({ error: '' }))
    return () => { live = false }
  }, [chatId, shown.path, shown.at])
  if (!data) return <div className="grid h-full place-items-center"><Spinner /></div>
  if ('error' in data) return <OpenCard shown={shown} why={table ? 'Tables open in the program you use for them.' : 'This kind of document opens in its own program.'} />
  if (table) {
    const { rows, more } = parseTable(data.text)
    const [head, ...body] = rows
    return (
      <div className="h-full overflow-auto">
        <table className="selectable w-max min-w-full border-separate border-spacing-0 text-left text-[12.5px]">
          <thead>
            <tr>{(head || []).map((c, i) => <th key={i} className="sticky top-0 border-b border-line bg-surface-2 px-3 py-2 font-semibold whitespace-nowrap text-ink">{c}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((r, i) => (
              <tr key={i} className="hover:bg-hover">{r.map((c, j) => <td key={j} className={cn('max-w-[320px] truncate border-b border-line px-3 py-1.5 text-ink-2', /^-?[\d.,\s%€$£]+$/.test(c) && 'tabular text-right')}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
        {more && <p className="px-3 py-2 text-[12px] text-ink-3">The first {rows.length - 1} rows. Open the file for the rest.</p>}
      </div>
    )
  }
  return (
    <div className="h-full overflow-y-auto">
      <article className="selectable mx-auto max-w-[720px] px-7 py-7 [overflow-wrap:anywhere]">
        {data.format === 'markdown' ? <Markdown text={data.text} /> : <pre className="text-[13px] leading-relaxed whitespace-pre-wrap">{data.text}</pre>}
      </article>
    </div>
  )
}

/** A document, a table, a film or a sound: how an older one was is known by its picture alone, when there is one. */
function OldFile({ shown, old }: { shown: Shown; old: ShownVersion }) {
  return (
    <div className="grid h-full place-items-center bg-surface-2 p-5" data-rv-then={old.v}>
      {old.look ? <img src={api.fileUrl(old.look)} alt={`${shown.title}, version ${old.v}`} className="max-h-full max-w-full rounded-[8px] object-contain shadow-float" /> : <p className="text-[13px] text-ink-3">Nothing was kept of this version.</p>}
    </div>
  )
}

export function FileStage({ chatId, shown, old, kept, compare, stage }: { chatId: string; shown: Shown; /** An older version in its place, or beside it. */ old: ShownVersion | null; kept?: string; compare: boolean; stage: Area }) {
  if (!shown.full) return <OpenCard shown={shown} why="This file is no longer where it was." />
  if (shown.kind === 'picture') return <Picture shown={shown} old={old} kept={kept} compare={compare} stage={stage} />
  if (old) return <OldFile shown={shown} old={old} />
  if (shown.kind === 'video') {
    return (
      <div className="grid h-full place-items-center bg-surface-2 p-5">
        <video key={shown.at} src={api.fileUrl(shown.full)} controls preload="metadata" onPlay={(e) => claim(e.currentTarget)} className="rv-arrive max-h-full max-w-full rounded-[10px] bg-black shadow-float" />
      </div>
    )
  }
  if (shown.kind === 'audio') {
    return (
      <div className="grid h-full place-items-center px-6">
        <div className="flex w-full max-w-[380px] flex-col items-center gap-4">
          <span className="grid size-11 place-items-center rounded-[12px] bg-surface-2 text-ink-3 shadow-card"><AudioLines className="size-5" strokeWidth={1.75} /></span>
          <p className="text-center text-[14px] font-medium text-ink">{shown.title}</p>
          <AudioPlayer key={shown.at} path={shown.full} compact />
        </div>
      </div>
    )
  }
  return <Reading chatId={chatId} shown={shown} />
}
