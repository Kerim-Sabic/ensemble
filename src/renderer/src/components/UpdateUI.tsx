import { ArrowUpRight, CircleAlert, Download, RotateCcw, Sparkles } from 'lucide-react'
import { cn } from '@/lib/util'
import { Button, Spinner } from './ui'
import { useUpdate } from './updateControls'
import type { UpdateView } from './updateView'
import { markLabel } from './updateView'
import './update.css'

export { markLabel }

/**
 * The Ensemble logo with the update's state on it: a thin ring that fills with the download (or turns
 * while the size is unknown), a green dot when the new version is ready, an amber one when it failed.
 */
export function UpdateMark({ view, size, children }: { view: UpdateView; size: number; children: React.ReactNode }) {
  const r = size / 2 + 3
  const c = 2 * Math.PI * r
  const box = size + 10
  return (
    <span className="relative inline-flex" style={{ width: size, height: size }}>
      {children}
      {view.mark === 'ring' && (
        <svg aria-hidden className={cn('pointer-events-none absolute -inset-[5px]', typeof view.percent !== 'number' && 'animate-spin [animation-duration:1.6s]')} width={box} height={box} viewBox={`0 0 ${box} ${box}`}>
          <circle cx={box / 2} cy={box / 2} r={r} fill="none" stroke="var(--line-2)" strokeWidth="2" />
          <circle
            cx={box / 2}
            cy={box / 2}
            r={r}
            fill="none"
            stroke="var(--action)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={typeof view.percent === 'number' ? c * (1 - view.percent / 100) : c * 0.72}
            transform={`rotate(-90 ${box / 2} ${box / 2})`}
            style={{ transition: 'stroke-dashoffset 0.4s ease' }}
          />
        </svg>
      )}
      {(view.mark === 'ready' || view.mark === 'problem') && (
        <span aria-hidden className={cn('absolute -top-0.5 -right-0.5 size-2.5 rounded-full shadow-[0_0_0_2px_var(--surface)]', view.mark === 'ready' ? 'bg-ok' : 'bg-warn')} />
      )}
    </span>
  )
}

function Bar({ percent }: { percent: number | null | undefined }) {
  if (percent === undefined) return null
  return typeof percent === 'number' ? (
    <div className="mt-2 h-1 overflow-hidden rounded-full bg-active" role="progressbar" aria-label="Download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-[var(--action)] transition-[width] duration-500 ease-out" style={{ width: `${Math.max(2, percent)}%` }} />
    </div>
  ) : (
    <div className="update-indeterminate mt-2 h-1 overflow-hidden rounded-full bg-active" role="progressbar" aria-label="Working" />
  )
}

/** The sidebar's update card: only when there is something to know or choose. */
export function UpdateCard() {
  const { view, run, labelOf } = useUpdate()
  if (!view.card) return null
  const Icon = view.tone === 'ready' ? Sparkles : view.tone === 'problem' ? CircleAlert : null
  return (
    <section aria-label="Software update" className={cn('mt-1.5 rounded-[12px] px-3 py-2.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]', view.tone === 'ready' ? 'bg-surface' : view.tone === 'problem' ? 'bg-warn-soft/60' : 'bg-surface-2/60')}>
      <div className="flex items-center gap-2">
        {Icon ? <Icon className={cn('size-3.5 shrink-0', view.tone === 'ready' ? 'text-ok' : 'text-warn')} /> : view.percent === null ? <Spinner className="size-3 shrink-0" /> : <Download className="size-3.5 shrink-0 text-ink-3" />}
        <span role="status" className="min-w-0 flex-1 truncate font-medium text-ink">
          {view.title}
        </span>
        {typeof view.percent === 'number' && <span className="tabular shrink-0 text-ink-3">{view.percent}%</span>}
      </div>
      <Bar percent={view.percent} />
      {view.detail && <p className="mt-1.5 leading-snug text-ink-3">{view.detail}</p>}
      {view.actions.length > 0 && (
        <div className={cn('mt-2 flex flex-wrap items-center gap-1', view.actions[0] === 'quiet' && '[&>div+button]:-ml-2')}>
          {/* The long first choice has a line of its own, the others stand under it with their words in line. */}
          {view.actions[0] === 'quiet' && <div className="basis-full"><Button size="sm" variant="primary" onClick={() => run('quiet')}>{labelOf('quiet')}</Button></div>}
          {view.actions.map((a, i) =>
            a === 'quiet' ? null : a === 'releases' ? (
              <button key={a} onClick={() => run(a)} className="ml-auto flex items-center gap-0.5 rounded px-1 text-[11.5px] text-ink-3 hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">
                {view.tone === 'problem' ? 'Download page' : 'What’s new'} <ArrowUpRight className="size-3" />
              </button>
            ) : (
              <Button key={a} size="sm" variant={i === 0 ? (view.tone === 'ready' ? 'primary' : 'secondary') : 'ghost'} onClick={() => run(a)}>
                {a === 'check' && <RotateCcw className="size-3" />}
                {labelOf(a)}
              </Button>
            ),
          )}
        </div>
      )}
    </section>
  )
}

/** The Settings row's right side: the same state, in a line, with its choices. */
export function UpdateRowControls() {
  const { view, run, labelOf } = useUpdate()
  return (
    <div className="flex min-w-[220px] flex-col items-end gap-1.5">
      {view.tone === 'busy' ? (
        <div className="w-[220px]">
          <div className="flex items-center justify-between text-[12px]">
            <span role="status" className="truncate text-ink-2">{view.title}</span>
            {typeof view.percent === 'number' && <span className="tabular text-ink-3">{view.percent}%</span>}
          </div>
          <Bar percent={view.percent} />
        </div>
      ) : (
        <div className="flex flex-wrap justify-end gap-1">
          {view.actions.map((a, i) => (
            <Button key={a} size="sm" variant={i === 0 ? (view.tone === 'ready' ? 'primary' : 'secondary') : 'ghost'} onClick={() => run(a)}>
              {labelOf(a)}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

/** The same in two words, for beside the version. Nothing where this build cannot know. */
export function useUpdateWord(): string {
  const { view } = useUpdate()
  if (view.tone === 'quiet') return view.actions[0] === 'releases' ? '' : 'Up to date'
  return view.tone === 'busy' ? 'Updating' : view.tone === 'ready' ? 'An update is ready' : 'The update stopped'
}

/** The Settings row's line under its label. */
export function useUpdateHint(version?: string): string {
  const { view } = useUpdate()
  if (view.tone === 'quiet') return view.actions[0] === 'releases' ? view.detail : `Ensemble ${version || ''} · ${view.title.replace('Ensemble ', '')}`.replace(' · is up', ' is up')
  if (view.tone === 'busy') return view.detail
  return `${view.title}. ${view.detail}`
}
