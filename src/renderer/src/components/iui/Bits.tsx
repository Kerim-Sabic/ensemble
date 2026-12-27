// The quieter blocks: stats, steps, checklist and tabs.
import { useContext, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowDownRight, ArrowUpRight, Check } from 'lucide-react'
import type { ChecklistBlock, StatsBlock, StepsBlock, TabsBlock } from '@shared/iui'
import { cn } from '@/lib/util'
import { Markdown } from '../Markdown'
import { ticksAlong } from '@shared/iui-live'
import { useWidth } from './Chart'
import { Foot, PlaceContext, Sheet, useGoesAlong, useKeepKey, useKept, Writing } from './kit'

const StillWriting = ({ kind }: { kind: string }) => (
  <Foot>
    <span role="status">
      <Writing kind={kind} />
    </span>
  </Foot>
)

// ───────────── stats ─────────────

const Delta = ({ it }: { it: StatsBlock['items'][number] }) => (
  <span className={cn('tabular inline-flex items-center gap-0.5 font-medium', it.tone === 'good' ? 'text-ok' : it.tone === 'bad' ? 'text-bad' : 'text-ink-2')}>
    {it.tone === 'flat' ? null : /^\s*[-−–▼↓]/.test(it.delta!) ? <ArrowDownRight className="size-3.5" aria-hidden /> : <ArrowUpRight className="size-3.5" aria-hidden />}
    {it.tone === 'flat' && /^[+-]?0(\.0+)?%?$/.test(it.delta!.trim()) ? 'No change' : it.delta!.replace(/^[▲▼↑↓]\s*/, '')}
    <span className="sr-only">{it.tone === 'good' ? ' (good)' : it.tone === 'bad' ? ' (bad)' : ''}</span>
  </span>
)

export function Stats({ block, arriving }: { block: StatsBlock; arriving?: boolean }) {
  const [box, wide] = useWidth<HTMLDivElement>()
  // One figure is a sentence, not a dashboard.
  if (block.items.length === 1 && !arriving) {
    const it = block.items[0]
    return (
      <p className="iui my-3 text-[14.5px] leading-relaxed text-ink" data-one>
        {it.label}: <span className="tabular font-semibold">{it.value}</span>
        {it.delta && <> <Delta it={it} /></>}
        {it.hint && <span className="text-ink-3"> {it.hint}</span>}
      </p>
    )
  }
  const least = block.items.some((i) => i.value.length > 11) ? 180 : 138
  // As many beside each other as there is room for, but never one alone on the last row.
  const n = block.items.length
  const room = Math.max(1, Math.floor((wide + 28) / (least + 28)))
  const cols = !arriving && n > room && room > 2 && n % room === 1 ? room - 1 : room
  return (
    <Sheet title={block.title} label="Key figures">
      {/* Fixed places: a figure that arrives later never moves the ones before it. */}
      <div ref={box} className="grid gap-x-7 gap-y-4 pb-1" style={{ gridTemplateColumns: wide ? `repeat(${cols}, minmax(0, 1fr))` : `repeat(auto-fill, minmax(${least}px, 1fr))` }}>
        {block.items.map((it, i) => (
          <div key={i} className="min-w-0">
            <div className="text-[12.5px] leading-snug text-ink-3">{it.label}</div>
            <div className="tabular mt-1 text-[25px] leading-[1.15] font-semibold tracking-[-0.028em] break-words text-ink">{it.value}</div>
            {(it.delta || it.hint) && (
              <div className="mt-1 text-[12.5px] leading-snug text-ink-3">
                {it.delta && <Delta it={it} />}
                {it.delta && it.hint && ' '}
                {it.hint}
              </div>
            )}
          </div>
        ))}
      </div>
      {arriving && <StillWriting kind="stats" />}
    </Sheet>
  )
}

// ───────────── steps ─────────────

export function Steps({ block, arriving }: { block: StepsBlock; arriving?: boolean }) {
  const done = block.items.filter((s) => s.status === 'done').length
  return (
    <Sheet title={block.title} label="Steps" aside={!arriving && done > 0 && <span className="tabular pt-1 pr-1.5 text-[12.5px] text-ink-3">{done === block.items.length ? 'All done' : `${done} of ${block.items.length} done`}</span>}>
      <ol className="m-0 list-none p-0">
        {block.items.map((s, i) => {
          const last = i === block.items.length - 1
          return (
            <li key={i} className="relative flex gap-3 pb-3.5 last:pb-1" aria-current={s.status === 'doing' ? 'step' : undefined}>
              {!last && <span className={cn('absolute top-[22px] bottom-[2px] left-[9px] w-px', s.status === 'done' ? 'bg-ink-4' : 'bg-line-2')} aria-hidden />}
              <span className="relative mt-[1px] flex size-[19px] shrink-0 items-center justify-center" aria-hidden>
                {s.status === 'done' ? (
                  <span className="flex size-[19px] items-center justify-center rounded-full bg-ink text-inverse">
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                ) : s.status === 'doing' ? (
                  <>
                    <span className="plan-doing absolute inset-0 rounded-full" />
                    <span className="size-[7px] rounded-full bg-ink" />
                  </>
                ) : (
                  <span className="tabular flex size-[19px] items-center justify-center rounded-full text-[10.5px] font-semibold text-ink-3 shadow-[inset_0_0_0_1.25px_var(--line-2)]">{i + 1}</span>
                )}
              </span>
              <div className="min-w-0 flex-1 pt-px">
                <div className={cn('text-[14px] leading-snug font-medium', s.status === 'todo' ? 'text-ink-2' : 'text-ink')}>
                  {s.title}
                  <span className="sr-only">{s.status === 'done' ? ' (done)' : s.status === 'doing' ? ' (in progress)' : ' (to do)'}</span>
                </div>
                {s.detail && <div className="mt-0.5 text-[13px] leading-snug text-ink-3">{s.detail}</div>}
              </div>
            </li>
          )
        })}
      </ol>
      {arriving && <StillWriting kind="steps" />}
    </Sheet>
  )
}

// ───────────── checklist ─────────────

export function Checklist({ block, source, arriving }: { block: ChecklistBlock; source: string; arriving?: boolean }) {
  const key = useKeepKey('check', source)
  const [kept, keepTicks] = useKept<boolean[] | null>(key, null)
  const along = useGoesAlong(key)
  const setTicks = (t: boolean[]): void => {
    keepTicks(t)
    along(ticksAlong(block.title, block.items, t))
  }
  const ticks = kept?.length === block.items.length ? kept : block.items.map((i) => i.done)
  const done = ticks.filter(Boolean).length
  return (
    <Sheet title={block.title} label="Checklist" aside={!arriving && <span className="tabular pt-1 pr-1.5 text-[12.5px] text-ink-3" aria-live="polite">{done === block.items.length ? 'All done' : `${done} of ${block.items.length}`}</span>}>
      <ul className="list-none p-0" style={{ margin: '0 -0.375rem' }}>
        {block.items.map((it, i) => {
          const on = !!ticks[i]
          return (
            <li key={i}>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-[8px] px-1.5 py-[5px] hover:bg-hover">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={on}
                  disabled={arriving}
                  onChange={() => setTicks(ticks.map((x, j) => (j === i ? !x : x)))}
                />
                <span
                  aria-hidden
                  className={cn(
                    'mt-[2px] flex size-4 shrink-0 items-center justify-center rounded-[5px] transition-colors peer-focus-visible:shadow-[0_0_0_3px_color-mix(in_oklab,var(--link)_30%,transparent)]',
                    on ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)]',
                  )}
                >
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className={cn('min-w-0 flex-1 text-[14px] leading-snug transition-colors', on ? 'text-ink-3 line-through decoration-ink-4' : 'text-ink')}>{it.label}</span>
              </label>
            </li>
          )
        })}
      </ul>
      {arriving && <StillWriting kind="checklist" />}
    </Sheet>
  )
}

// ───────────── tabs ─────────────

export function Tabs({ block, compact }: { block: TabsBlock; compact?: boolean }) {
  const [on, setOn] = useState(0)
  const place = useContext(PlaceContext)
  const id = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent): void => {
    const n = block.tabs.length
    let next = on
    if (e.key === 'ArrowRight') next = (on + 1) % n
    else if (e.key === 'ArrowLeft') next = (on - 1 + n) % n
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else return
    e.preventDefault()
    setOn(next)
    refs.current[next]?.focus()
  }
  return (
    <Sheet label="Tabs">
      <div role="tablist" aria-orientation="horizontal" onKeyDown={onKey} className="flex gap-0.5 overflow-x-auto border-b border-line">
        {block.tabs.map((t, i) => (
          <button
            key={i}
            ref={(el) => {
              refs.current[i] = el
            }}
            role="tab"
            id={`${id}-t${i}`}
            aria-selected={on === i}
            aria-controls={`${id}-p${i}`}
            tabIndex={on === i ? 0 : -1}
            onClick={() => setOn(i)}
            className={cn(
              'relative h-8 shrink-0 rounded-t-[7px] px-3 text-[13px] first:-ml-3 font-medium whitespace-nowrap transition-colors',
              on === i ? 'text-ink' : 'text-ink-3 hover:text-ink-2',
            )}
          >
            {t.label}
            {on === i && <span className="absolute inset-x-3 -bottom-px h-[2px] rounded-full bg-ink" aria-hidden />}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-p${on}`} aria-labelledby={`${id}-t${on}`} className="py-3">
        <PlaceContext.Provider value={`${place}t${on}`}>
          <Markdown key={on} text={block.tabs[on].content} compact={compact ?? true} />
        </PlaceContext.Provider>
      </div>
    </Sheet>
  )
}
