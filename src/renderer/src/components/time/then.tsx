import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { OpenPreview, Shown } from '@shared/preview'
import type { TimePlan, TimeThing, Timeline } from '@shared/time'
import type { UndoDiff } from '@shared/undo'
import { api, baseName, cn } from '@/lib/util'
import { AudioPlayer, claim } from '../Media'
import { Markdown } from '../Markdown'
import { Button, Spinner } from '../ui'
import { parseTable, type Area } from '../result/logic'
import { Divider, KIND_ICON, Sides } from '../result/Views'
import { Files } from './GoBack'
import { blocksOf } from './blocks'
import { usePins } from '../result/engine'
import { useTimeUi } from './state'

// What a chat made, as it was at a moment: a page opens with the files it had, a picture stands in its place, and a
// document is read as it was, with what is different marked in it when now stands beside it.

export interface Then {
  moment: string
  title: string
  /** Undefined while it is looked up. */
  thing?: TimeThing
  /** How it looked, when nothing else of it was kept. */
  picture?: string
}

/** The moments before now, nearest first. */
const earlier = (line: Timeline | undefined): string[] => {
  if (!line) return []
  const i = line.moments.findIndex((m) => m.id === line.here)
  return line.moments.slice(0, Math.max(0, i)).filter((m) => !m.aside).map((m) => m.id).reverse()
}

/** The thing on show as it was at a moment. `peek`: at the last moment it was another one. */
export function useThen(chatId: string, shown: Shown | null, at: string | null, peek: boolean): Then | null {
  const line = useTimeUi((s) => s.lines[chatId])
  const [then, setThen] = useState<Then | null>(null)
  const key = shown && (at || peek) ? `${shown.id}|${at || 'peek'}|${at ? '' : line?.here || ''}` : ''
  const of = useRef({ shown, line })
  of.current = { shown, line }
  useEffect(() => {
    const { shown, line } = of.current
    if (!key || !shown) return setThen(null)
    let live = true
    const opened: OpenPreview[] = []
    const name = (id: string): string => line?.moments.find((m) => m.id === id)?.title || 'Then'
    const picture = (id: string): string | undefined => {
      const ts = line?.moments.find((m) => m.id === id)?.at || 0
      const v = shown.versions?.findLast((x) => x.at <= ts + 1500)
      // A program that runs has no files to open again: a picture of it was taken while it was on show.
      return v?.look || usePins.getState().shots[shown.id]?.find((x) => x.version === v?.v)?.path
    }
    // The one before stays in sight until this one is there: moving along the line does not flicker.
    void (async () => {
      for (const id of at ? [at] : earlier(line).slice(0, 6)) {
        const thing = await api.timeThing(chatId, id, shown.id).catch((): TimeThing => ({}))
        if (thing.open) opened.push(thing.open)
        if (!live) return void opened.forEach((o) => void api.previewClose(o.id).catch(() => undefined))
        if (!at && thing.same) continue
        return setThen({ moment: id, title: name(id), thing, picture: picture(id) })
      }
      if (live) setThen(null)
    })()
    return () => { live = false; for (const o of opened) void api.previewClose(o.id).catch(() => undefined) }
  }, [chatId, key])
  return key ? then : null
}

export const noteOf = (then: Then | null): string | undefined =>
  !then?.thing ? undefined : then.thing.none ? 'It was not there yet.' : then.thing.same ? 'It was the same then.' : undefined

const None = ({ text }: { text: string }) => <div className="grid h-full place-items-center bg-surface-2 px-6 text-center text-[13px] text-ink-3">{text}</div>

/** Everything that is not a page. */
export function FileThen({ chatId, shown, then, beside, stage }: { chatId: string; shown: Shown; then: Then; beside: boolean; stage: Area }) {
  const { thing } = then
  const file = thing?.file || then.picture
  const text = /\.(md|markdown|txt|csv|tsv)$/i.test(shown.path || '')
  const body = !thing ? null
    : thing.none ? <None text="This was not there yet." />
    : shown.kind === 'picture' && file ? <PictureThen shown={shown} title={then.title} file={file} beside={beside} stage={stage} />
    : text && thing.file ? <TextThen key={then.moment} chatId={chatId} shown={shown} moment={then.moment} beside={beside} />
    : shown.kind === 'video' && thing.file ? <div className="grid h-full place-items-center bg-surface-2 p-5"><video src={api.fileUrl(thing.file)} controls preload="metadata" onPlay={(e) => claim(e.currentTarget)} className="max-h-full max-w-full rounded-[10px] bg-black shadow-float" /></div>
    : shown.kind === 'audio' && thing.file ? <div className="grid h-full place-items-center px-6"><div className="w-full max-w-[380px]"><AudioPlayer path={thing.file} compact /></div></div>
    : thing.file ? <Opens shown={shown} file={thing.file} />
    : file ? <div className="grid h-full place-items-center bg-surface-2 p-5"><img src={api.fileUrl(file)} alt={`${shown.title}, ${then.title}`} className="max-h-full max-w-full rounded-[8px] object-contain shadow-float" /></div>
    : <None text="How this looked then was not kept." />
  return <div className="h-full" data-rv-then={then.moment}>{body}</div>
}

function Opens({ shown, file }: { shown: Shown; file: string }) {
  const Icon = KIND_ICON[shown.kind]
  return (
    <div className="grid h-full place-items-center bg-surface-2 px-6">
      <div className="flex max-w-[360px] flex-col items-center gap-3 text-center">
        <span className="grid size-11 place-items-center rounded-[12px] bg-surface text-ink-3 shadow-card"><Icon className="size-5" strokeWidth={1.75} /></span>
        <p className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{baseName(shown.path || shown.title)}, as it was</p>
        <Button size="sm" variant="primary" onClick={() => void api.openPath(file)}><ExternalLink className="size-3.5" /> Open a copy of it</Button>
      </div>
    </div>
  )
}

function PictureThen({ shown, title, file, beside, stage }: { shown: Shown; title: string; file: string; beside: boolean; stage: Area }) {
  const img = useRef<HTMLImageElement>(null)
  const [at, setAt] = useState(0.5)
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const measure = (): void => { const el = img.current; if (el) setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight }) }
  useEffect(measure, [stage.w, stage.h, beside])
  // On its own it stands in its own shape; beside now, both stand in the same place.
  return (
    <div className="relative grid h-full place-items-center overflow-hidden bg-surface-2 p-5">
      <img ref={img} src={beside ? `${api.fileUrl(shown.full!)}?v=${shown.at}` : api.fileUrl(file)} alt={beside ? shown.title : `${shown.title}, ${title}`} draggable={false} onLoad={measure} className="max-h-full max-w-full rounded-[8px] object-contain shadow-float" />
      {beside && box && (
        <>
          <div className="pointer-events-none absolute overflow-hidden rounded-[8px]" style={box}>
            <img src={api.fileUrl(file)} alt={title} className="absolute inset-0 size-full bg-surface-2 object-contain" style={{ clipPath: `inset(0 ${(1 - at) * 100}% 0 0)` }} />
            <Sides at={at} before={title} />
          </div>
          <Divider at={at} onMove={setAt} style={box} />
        </>
      )}
    </div>
  )
}

function TextThen({ chatId, shown, moment, beside }: { chatId: string; shown: Shown; moment: string; beside: boolean }) {
  const [diff, setDiff] = useState<UndoDiff | null>(null)
  useEffect(() => {
    let live = true
    void api.timeText(chatId, moment, shown.path!).then((d) => live && setDiff(d), () => live && setDiff({ ok: false, before: '', after: '' }))
    return () => { live = false }
  }, [chatId, moment, shown.path, shown.at])
  const table = shown.kind === 'table'
  const parts = useMemo(() => (!diff?.ok ? [] : !beside ? [{ is: 'same' as const, text: diff.before }] : blocksOf(diff.before, diff.after, table)), [diff, beside, table])
  if (!diff) return <div className="grid h-full place-items-center"><Spinner /></div>
  if (!diff.ok || diff.binary) return <None text="How this read then was not kept." />
  const mark = (is: string): string => cn(is === 'gone' && 'tm-gone', is === 'new' && 'tm-new')
  if (table) {
    return (
      <div className="h-full overflow-auto">
        <table className="selectable w-max min-w-full border-separate border-spacing-0 text-left text-[12.5px]">
          <tbody>
            {parts.flatMap((p, i) => parseTable(p.text).rows.map((r, k) => (
              <tr key={`${i}.${k}`} className={mark(p.is)}>{r.map((c, j) => <td key={j} className="max-w-[320px] truncate border-b border-line px-3 py-1.5 text-ink-2">{c}</td>)}</tr>
            )))}
          </tbody>
        </table>
      </div>
    )
  }
  const md = /\.(md|markdown)$/i.test(shown.path!)
  return (
    <div className="h-full overflow-y-auto">
      <article className="selectable mx-auto max-w-[720px] px-7 py-7 pb-20 [overflow-wrap:anywhere]">
        {parts.map((p, i) => {
          const body = md ? <Markdown text={p.text} /> : <pre className="text-[13px] leading-relaxed whitespace-pre-wrap">{p.text}</pre>
          return p.is === 'gone' ? <del key={i} className="tm-gone" aria-label="Then, not now">{body}</del> : p.is === 'new' ? <ins key={i} className="tm-new" aria-label="Now, not then">{body}</ins> : <div key={i}>{body}</div>
        })}
      </article>
    </div>
  )
}

/** Where nothing can be looked at, such as a program's code: which files were different, by name, each with its text. */
export function CodeThen({ chatId, moment }: { chatId: string; moment: string }) {
  const [plan, setPlan] = useState<TimePlan | null>(null)
  const title = useTimeUi((s) => s.lines[chatId]?.moments.find((m) => m.id === moment)?.title)
  useEffect(() => {
    let live = true
    void api.timePlan(chatId, moment).then((p) => live && setPlan(p), () => live && setPlan(null))
    return () => { live = false }
  }, [chatId, moment])
  const n = plan?.files.length || 0
  return (
    <div className="tm-code" data-time-code>
      <h2>{title}</h2>
      {!plan ? <p className="tm-quiet"><Spinner /></p>
        : !plan.ok ? <p>{plan.error}</p>
        : !n ? <p>Every file was then as it is now.</p>
        : <><p>{n === 1 ? 'One file has changed' : `${n} files have changed`} since then. Red was there then, green is there now.</p><Files key={plan.id} chatId={chatId} moment={plan.id} files={plan.files} /></>}
    </div>
  )
}
