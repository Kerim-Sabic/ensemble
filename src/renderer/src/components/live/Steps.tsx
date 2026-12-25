import { memo, useMemo, useState } from 'react'
import { Check, ChevronDown, CircleDashed, X } from 'lucide-react'
import type { Item } from '@shared/types'
import { cn, duration } from '@/lib/util'
import { planFrom, type PlanStep } from '@/lib/derive'
import { trailOf, type Mark } from '@/lib/scene'
import { ICONS } from '../chat/ToolRows'
import { Spinner } from '../ui'
import { liveOf } from './feed'
import { MarkNote } from './AgentWindow'

// Beside the large window while one agent works on its own: its plan, and every step it has taken.

const StepRow = memo(function StepRow({ mark, onLook }: { mark: Mark; onLook(id: string): void }) {
  const Icon = ICONS[mark.icon]
  return (
    <button type="button" className="ls-row" data-state={mark.state} onClick={() => onLook(mark.id)} title={mark.text}>
      {mark.state === 'failed' ? <X className="size-3.5 shrink-0 text-bad" strokeWidth={2.2} /> : <Icon className="size-3.5 shrink-0" strokeWidth={1.8} />}
      <span className={cn('min-w-0 flex-1 truncate', mark.state === 'running' && 'shimmer-text')}>{mark.text}</span>
      {mark.note && <MarkNote text={mark.note} />}
      {mark.ms !== undefined && mark.ms >= 1000 && mark.state !== 'running' && <span className="tabular shrink-0 text-ink-4">{duration(mark.ms)}</span>}
    </button>
  )
})

function Plan({ steps }: { steps: PlanStep[] }) {
  const done = steps.filter((s) => s.status === 'completed').length
  const [open, setOpen] = useState(false)
  const over = done === steps.length
  // The part of a long plan that matters now: a little of what is done, what is under way, and what comes next.
  const at = Math.max(0, steps.findIndex((s) => s.status !== 'completed'))
  const from = steps.length <= 7 ? 0 : Math.min(Math.max(0, at - 2), steps.length - 7)
  // A plan that is done has nothing left to say: one line, and the steps when asked for.
  if (over) {
    return (
      <section className="ls-plan" aria-label="Its plan" data-over>
        <h3>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            Plan
            <span className="tabular">{done} of {steps.length}</span>
            <Check className="size-3 text-ok" strokeWidth={2.8} />
            <ChevronDown className={cn('size-3.5 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
          </button>
        </h3>
        {open && (
          <ol>
            {steps.map((s, i) => (
              <li key={i} data-status={s.status}>
                <Check className="size-3 text-ok" strokeWidth={2.8} />
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    )
  }
  return (
    <section className="ls-plan" aria-label="Its plan">
      <h3>
        Plan
        <span className="ls-bar"><i style={{ width: `${(done / steps.length) * 100}%` }} /></span>
        <span className="tabular">{done} of {steps.length}</span>
      </h3>
      <ol>
        {from > 0 && <li className="ls-more">{from} done before</li>}
        {steps.slice(from, from + 7).map((s, i) => (
          <li key={from + i} data-status={s.status}>
            {s.status === 'completed' ? <Check className="size-3 text-ok" strokeWidth={2.8} /> : s.status === 'in_progress' ? <Spinner className="size-3" /> : <CircleDashed className="size-3" strokeWidth={2} />}
            <span>{s.status === 'in_progress' ? s.active || s.text : s.text}</span>
          </li>
        ))}
        {from + 7 < steps.length && <li className="ls-more">{steps.length - from - 7} more</li>}
      </ol>
    </section>
  )
}

/** `v` changes when what is being written does, so a file gets its name as soon as it has one. */
export const Steps = memo(function Steps({ items, at, v, onLook }: { items: Item[]; at: number | null; v: number; onLook(id: string): void }) {
  const upTo = useMemo(() => (at === null ? items : items.filter((i) => i.ts <= at)), [items, at])
  const plan = useMemo(() => planFrom(upTo), [upTo])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const marks = useMemo(() => trailOf(items, 60, at ?? undefined, liveOf), [items, at, v])
  return (
    <>
      {plan.length > 1 && <Plan steps={plan} />}
      <section className="ls-steps" aria-label="Steps">
        <h3>
          Steps
          {marks.length > 0 && <span className="tabular">{marks.length >= 60 ? 'the last 60' : marks.length}</span>}
        </h3>
        <div className="lc-end ls-scroll">
          <div className="lc-body">
            {marks.map((m) => (
              <StepRow key={m.id} mark={m} onLook={onLook} />
            ))}
            {!marks.length && <p className="px-2 py-1 text-[12px] text-ink-3">Nothing yet. It is thinking.</p>}
          </div>
        </div>
      </section>
    </>
  )
})
