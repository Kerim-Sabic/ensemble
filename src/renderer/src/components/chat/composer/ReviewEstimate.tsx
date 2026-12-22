import { useEffect, useState } from 'react'
import { Calculator, ChevronRight, Clock3, Film, Volume2, VolumeX } from 'lucide-react'
import { api, cn } from '@/lib/util'
import { Modal, Spinner } from '../../ui'
import {
  EXAMPLE_FRAMES, EXAMPLE_SOUND, PLAN_CLIPS, REPLY_PAGES, reviewWork,
  type ClipTiming, type ClipTimingResult
} from '@shared/review-estimate'

type FileEntry = { path: string; label: string }
const number = new Intl.NumberFormat('en-US')
const fmt = (n: number) => number.format(n)

function time(seconds: number, precise = false): string {
  const ms = Math.round(seconds * 1000)
  const part = (n: number) => String(n).padStart(2, '0')
  const hour = Math.floor(ms / 3_600_000)
  const m = Math.floor(ms / 60_000) % 60
  const s = Math.floor(ms / 1000) % 60
  return (hour ? hour + ':' : '') + part(m) + ':' + part(s) +
    (precise || ms < 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '')
}

const range = (a: number, b: number) => a === b ? fmt(a) : fmt(a) + '–' + fmt(b)
const issueText = {
  local: 'Choose a local MP4 or WebM.',
  unavailable: 'Timing unavailable. Check that the file opens.',
  probe: 'Install ffprobe with FFmpeg to read timing locally.',
  timeout: 'Time limit reached. Try a smaller group.',
  'too many': 'Try this clip in a smaller group.'
}

function TrackEnd({ facts }: { facts: ClipTiming }) {
  const exact = (value?: number) => value ? time(value, true) : 'unknown'
  return <span>Picture end {exact(facts.videoEnd)} · Sound end {facts.hasAudio ? exact(facts.audioEnd) : 'no track'}</span>
}

function Estimate({ rows, files }: { rows: ClipTimingResult[]; files: FileEntry[] }) {
  const [perPage, changeSize] = useState(EXAMPLE_FRAMES)
  const w = reviewWork(rows, perPage)
  const missing = files.length - w.known
  const seconds = rows.reduce((n, row, i) => n + ('facts' in row && w.clips[i] ? row.facts.duration : 0), 0)
  const over = w.sharedLimit === 'over'
  const close = w.splitLimit !== 'below'
  const title = over ? 'Plan for multiple replies' : close ? 'This could reach the reply limit'
    : missing ? 'Some timings are missing' : 'Within the example limits'
  const noProbe = rows.length > 0 && rows.every(r => 'issue' in r && r.issue === 'probe')
  if (noProbe) return <p role="status" className="py-4 text-[13px] text-ink-2">{issueText.probe} Reopen this estimate when it’s available.</p>
  return <>
    <div role="status" data-estimate-summary className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        <span className={cn('text-[12px]', missing ? 'text-warn' : 'text-ink-2')}>{w.known} of {files.length} timed</span>
      </div>
      {w.known > 0 && <>
        <div className="mt-3 grid grid-cols-[1fr_1.1fr_1.3fr] gap-2 text-[12px] leading-tight text-ink-2 tabular-nums">
          {[
            ['Run time', time(seconds)], ['Pictures', fmt(w.frames)],
            ['Estimated pages', range(w.together, w.separate)]
          ].map(([label, value]) => <div key={label}>{label}
            <div className="mt-1 break-words text-[17px] font-semibold tracking-tight text-ink">{value}</div>
          </div>)}
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div style={{ width: Math.min(100, w.together / REPLY_PAGES * 100) + '%' }}
            className="h-full rounded-full bg-[var(--link)]" />
        </div>
        <p className="mt-2 text-[12px] text-ink-2">
          {fmt(REPLY_PAGES)} pages per reply, with a separate limit per clip.
          {missing > 0 && ' Totals exclude clips without estimates.'}
          {w.approximate && ' Some counts use average frame rates or recording length.'}
        </p>
      </>}
      <p className="mt-2 text-[13px] leading-relaxed text-ink">
        {over || close ? 'For full detail, start with one clip and resume from its last confirmed time. Quick review samples key moments.'
          : w.known ? 'Extra checks or smaller pages can still require another reply.' : 'Check the files below. No timing data was available.'}
      </p>
    </div>
    {w.known > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <label htmlFor="estimate-frames" className="text-[13px] font-medium">Pictures per page</label>
      <div id="estimate-frames" role="group" aria-label="Example pictures per page" className="flex gap-1 rounded-lg bg-surface p-1">
        {[6, 12, 24].map(n => <button key={n} type="button" aria-pressed={perPage === n} onClick={() => changeSize(n)}
          className={cn('min-w-12 rounded-md px-3 py-1 text-[12px] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--link)]',
            n === perPage ? 'bg-raised font-semibold text-ink shadow-sm' : 'text-ink-2 hover:bg-hover')}>{n}</button>)}
      </div>
    </div>}
    {w.known > 0 && <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
      A page is one connector response. The range allows up to {EXAMPLE_SOUND} seconds of sound with the pictures or separately.
      This example starts from zero. Actual page sizes vary.
    </p>}
    <ol className="mt-2 divide-y divide-line">
      {rows.map((row, i) => {
        const item = w.clips[i]
        const facts = 'facts' in row ? row.facts : undefined
        const big = item && item.separate >= item.limit
        return <li key={i} className="py-3" data-estimate-row={i}>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 w-4 shrink-0 text-[12px] text-ink-3 tabular-nums">{i+1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap justify-between gap-x-2 gap-y-1 text-[13px]">
                <span className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{files[i].label}</span>
                {item && <span className={cn('tabular-nums', big && 'text-warn')}>
                  {range(item.together, item.separate)} {item.separate === 1 ? 'page' : 'pages'}
                </span>}
              </div>
              {item && facts ? <>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-2">
                  <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" aria-hidden />{time(facts.duration, true)}</span>
                  <span className="inline-flex items-center gap-1"><Film className="size-3.5" aria-hidden />
                    {facts.fps > 0 ? Number(facts.fps.toFixed(3)) + ' fps' : 'Unknown fps'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {facts.hasAudio ? <Volume2 className="size-3.5" aria-hidden /> : <VolumeX className="size-3.5" aria-hidden />}
                    {facts.hasAudio ? 'Sound' : 'Silent'}
                  </span>
                  {big && <span className="font-medium text-warn">Clip limit {fmt(item.limit)}</span>}
                </div>
                <details className="mt-1 text-[12px] leading-relaxed text-ink-2">
                  <summary className="group flex w-fit cursor-pointer list-none items-center gap-1 text-link hover:underline">
                    <ChevronRight className="size-3 group-open:rotate-90" aria-hidden />Timing details
                  </summary>
                  <div><TrackEnd facts={facts} /></div>
                  <div>{fmt(item.frames)} {facts.frames ? 'listed' : 'estimated'} pictures · {fmt(item.pictures)} picture pages · {fmt(item.sound)} sound pages · {fmt(item.limit)} page limit</div>
                </details>
              </> : <p className="mt-1 text-[12px] text-warn">{'issue' in row ? issueText[row.issue] : 'No reliable frame rate or count.'}</p>}
            </div>
          </div>
        </li>
      })}
    </ol>
    {files.length > PLAN_CLIPS && <p className="text-[12px] text-warn">Only the first {PLAN_CLIPS} clips were checked. Try smaller groups.</p>}
  </>
}

function LocalPlan({ files, close }: { files: FileEntry[]; close(): void }) {
  const [rows, set] = useState<ClipTimingResult[]>()
  useEffect(() => {
    const id = crypto.randomUUID()
    let active = true
    void api.estimateClips(id, files.slice(0, PLAN_CLIPS).map(f => f.path)).then(
      value => { if (active) set(value) },
      () => { if (active) set([]) }
    )
    return () => {
      active = false
      void api.cancelEstimate(id).catch(() => undefined)
    }
  }, [files])
  return <Modal open title="Full review estimate" width={560} onClose={close}
    description="Local MP4 and WebM timing only. This sends nothing and leaves approvals unchanged.">
    <div className="min-h-0 overflow-y-auto px-6 pt-3 pb-4" data-review-estimate>
      {!rows ? <p role="status" className="flex items-center gap-2 py-4 text-[13px] text-ink-2"><Spinner className="size-4" />Reading local timing…</p>
        : rows.length ? <Estimate rows={rows} files={files} />
          : <p role="status" className="text-[13px] text-warn">Couldn’t get timings. Close this window and try again.</p>}
    </div>
  </Modal>
}

export function ReviewEstimate({ files }: { files: FileEntry[] }) {
  // Freeze exactly the displayed list until the draft or target changes and this button remounts.
  const [selected, open] = useState<FileEntry[]>()
  if (!files.length) return null
  return <>
    <button type="button" className="inline-flex shrink-0 items-center gap-1 font-medium text-link hover:underline" data-estimate-review
      onClick={() => open(files)} title="Estimate full review size locally. No upload or allowance used.">
      <Calculator className="size-3.5" aria-hidden />Estimate review
    </button>
    {selected && <LocalPlan files={selected} close={() => open(undefined)} />}
  </>
}
