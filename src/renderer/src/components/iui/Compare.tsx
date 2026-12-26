// Options side by side, row by row, so each can be held against the others. When the agent says what it
// judged them by, the reader can say how much each of those matters to them, and the order follows.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { CompareBlock } from '@shared/iui'
import { blockCsv, prioritiesText, standing, toTsv, WEIGHT_WORDS, weightsAlong } from '@shared/iui-live'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { Button } from '../ui'
import { useWidth } from './Chart'
import { copyText, Do, Foot, Notes, offer, SentTo, Sheet, Take, useAnswer, useGoesAlong, useKept, useKeepKey, Writing } from './kit'
import { pictureOf } from './picture'

const LABEL = 150

/**
 * Comparisons that were on screen while they were still being written: they keep the order they were read in, also
 * when the reply around them is drawn again, until the reader asks for the best first.
 */
const heldOrder = new Map<string, 'written' | 'best'>()

/** Whether any of it can be seen in the pane it scrolls in. */
function onScreen(el: HTMLElement | null): boolean {
  if (!el) return false
  const r = el.getBoundingClientRect()
  let top = 0
  let bottom = window.innerHeight
  for (let p = el.parentElement; p; p = p.parentElement)
    if (/(auto|scroll|hidden)/.test(getComputedStyle(p).overflowY)) {
      const q = p.getBoundingClientRect()
      top = Math.max(top, q.top)
      bottom = Math.min(bottom, q.bottom)
    }
  return r.height > 0 && r.top < bottom && r.bottom > top
}

/** How much one criterion matters: three marks. Click one, or use the arrow keys. */
function Weight({ name, value, onChange }: { name: string; value: number; onChange(v: number): void }) {
  const onKey = (e: KeyboardEvent): void => {
    const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? value + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? value - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? 3 : null
    if (to == null) return
    e.preventDefault()
    onChange(Math.max(0, Math.min(3, to)))
  }
  return (
    <div role="slider" tabIndex={0} aria-label={`How much ${name} matters to you`} aria-valuemin={0} aria-valuemax={3} aria-valuenow={value} aria-valuetext={WEIGHT_WORDS[value]} onKeyDown={onKey} className="group/w -ml-[5px] inline-flex h-6 items-center rounded-[6px] pr-1.5 pl-0.5 whitespace-nowrap outline-none hover:bg-hover focus-visible:shadow-[0_0_0_2px_color-mix(in_oklab,var(--link)_60%,transparent)]">
      {[1, 2, 3].map((k) => (
        <span key={k} onClick={() => onChange(value === k ? k - 1 : k)} title={WEIGHT_WORDS[value === k ? k - 1 : k]} className="flex h-6 cursor-pointer items-center px-[3px]">
          <span className={cn('h-[5px] w-[18px] rounded-full transition-colors', k <= value ? 'bg-ink' : 'bg-line-2')} />
        </span>
      ))}
      <span className="pl-1 text-[11.5px] text-ink-3">{WEIGHT_WORDS[value]}</span>
    </div>
  )
}

/** One figure: dots where they can be counted, a line where they cannot, and always the number. */
function Score({ v, as, scale, best, lead }: { v: number | null; as?: string | null; scale: number; best: boolean; lead: boolean }) {
  if (v == null) return <span className="text-[12px] [overflow-wrap:anywhere] text-ink-3">{as ? `“${as}”` : 'no figure'}</span>
  const tone = lead ? 'var(--s1)' : 'var(--ink-3)'
  return (
    <span className="inline-flex items-center gap-2">
      {scale <= 10 && scale > 1 ? (
        <span className="inline-flex gap-[3px]" aria-hidden>
          {Array.from({ length: scale }, (_, i) => (
            <span key={i} className={cn('rounded-full', scale > 5 ? 'size-[6px]' : 'size-[7px]')} style={{ background: i < Math.round(v) ? tone : 'var(--line-2)' }} />
          ))}
        </span>
      ) : (
        <span className="h-[5px] w-20 overflow-hidden rounded-full bg-line-2" aria-hidden>
          <span className="block h-full rounded-full" style={{ width: `${Math.min(1, v / scale) * 100}%`, background: tone }} />
        </span>
      )}
      <span className={cn('tabular text-[12.5px]', best ? 'font-semibold text-ink' : 'text-ink-2')}>{Number(v.toFixed(1))}</span>
    </span>
  )
}

const Points = ({ list, against }: { list: string[]; against?: boolean }): ReactNode =>
  list.length > 0 && (
    <ul className="space-y-1">
      {list.map((p, i) => (
        <li key={i} className={cn('flex gap-2 text-[13px] leading-snug', against ? 'text-ink-3' : 'text-ink-2')}>
          <span className={cn('w-2 shrink-0 font-medium', against ? 'text-bad' : 'text-ok')} aria-label={against ? 'Against' : 'For'}>
            {against ? '−' : '+'}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{p}</span>
        </li>
      ))}
    </ul>
  )

export function Compare({ block, source, notes, arriving }: { block: CompareBlock; source: string; notes?: string[]; arriving?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const id = useId()
  const crit = block.criteria || []
  const start = useMemo(() => crit.map((c) => c.weight), [block]) // eslint-disable-line react-hooks/exhaustive-deps
  const mineKey = useKeepKey('compare', source)
  const [mine, keepMine] = useKept<number[] | null>(mineKey, null)
  const along = useGoesAlong(mineKey)
  const setMine = (w: number[] | null): void => {
    keepMine(w)
    along(w && weightsAlong(block, w))
  }
  const { send, to, name: who } = useAnswer()
  const [went, setWent] = useKept<number | null>(useKeepKey('went', source), null)
  const [going, setGoing] = useState(false)
  const goWith = async (i: number): Promise<void> => {
    if (going) return
    setGoing(true)
    if (await send(`${block.title ? `${block.title}: ` : ''}let’s go with ${block.options[i].name}.`)) setWent(i)
    setGoing(false)
  }
  const weights = mine && mine.length === crit.length ? mine : start
  const touched = weights.some((w, i) => w !== start[i])
  const rank = useMemo(() => standing(block, weights), [block, weights])
  // The best comes first, by the agent's own scores until the reader says what matters. Whatever was on screen while
  // it was being written stays where it was read: then the best is marked, and comes first only when asked to.
  const holdKey = useKeepKey('order', '')
  const [, redraw] = useState(0)
  const wasArriving = useRef(false)
  const see = useCallback(() => void (!heldOrder.has(holdKey) && onScreen(ref.current) && heldOrder.set(holdKey, 'written')), [holdKey, ref])
  if (!arriving && wasArriving.current) see()
  useLayoutEffect(() => {
    wasArriving.current = !!arriving
    if (arriving) see()
  })
  useEffect(() => {
    if (!arriving) return
    // Scrolled to between two words of the reply.
    window.addEventListener('scroll', see, { capture: true, passive: true })
    return () => window.removeEventListener('scroll', see, { capture: true })
  }, [arriving, see])
  const written = block.options.map((_, i) => i)
  const held = !!arriving || heldOrder.get(holdKey) === 'written'
  const order = held ? written : rank.order
  const canSort = !arriving && held && rank.order.join() !== written.join()
  const bestFirst = (): void => {
    heldOrder.set(holdKey, 'best')
    redraw((n) => n + 1)
  }
  const isBest = (i: number): boolean => !arriving && rank.best.includes(i)
  const n = block.options.length
  const scale = block.scale || 10
  const columns = width >= (crit.length ? LABEL + n * 146 : n * 176)
  const lead = arriving ? 0 : rank.order[0]
  const judged = crit.length > 0

  // An option that changes place slides there.
  const was = useRef(new Map<string, { x: number; y: number }>())
  const key = order.join()
  useLayoutEffect(() => {
    const now = new Map<string, { x: number; y: number }>()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    ref.current?.querySelectorAll<HTMLElement>('[data-opt]').forEach((el, i) => {
      const k = `${el.dataset.opt}`
      const at = { x: el.offsetLeft, y: el.offsetTop }
      now.set(k, at)
      const old = was.current.get(k)
      if (!still && old && (old.x !== at.x || old.y !== at.y)) el.animate([{ transform: `translate(${old.x - at.x}px, ${old.y - at.y}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', delay: Math.min(i, 3) * 8, fill: 'backwards' })
    })
    was.current = now
  }, [key, width]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = (i: number): ReactNode => {
    const v = judged ? rank.totals[i] : block.options[i].score
    return v == null ? null : (
      <span className="tabular text-[13px] text-ink-3">
        <span className={cn('font-semibold', isBest(i) ? 'text-ink' : 'text-ink-2')}>{v.toFixed(scale > 10 ? 0 : 1)}</span> of {scale}
        {isBest(i) && <span className="ml-1.5 font-medium text-ink">{rank.best.length > 1 ? 'Joint highest' : 'Highest'}{touched ? ' for you' : ''}</span>}
        {judged && rank.missing[i] > 0 && <span className="ml-1.5">{rank.missing[i] === 1 ? 'a figure is missing' : `${rank.missing[i]} figures missing`}</span>}
      </span>
    )
  }
  const head = (i: number): ReactNode => {
    const o = block.options[i]
    return (
      <>
        <div data-name className="text-[15px] leading-snug font-semibold tracking-[-0.012em] text-pretty [overflow-wrap:anywhere] text-ink">{o.name}</div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
          {/* The room its total will take, so nothing moves when it comes. */}
          {arriving ? (judged || o.score != null) && <span className="invisible text-[13px]" aria-hidden>0</span> : total(i)}
          {o.pick && <span className="text-[12.5px] font-medium text-link">Recommended</span>}
        </div>
        {o.summary && <div className="mt-1 text-[13px] leading-snug [overflow-wrap:anywhere] text-ink-2">{o.summary}</div>}
      </>
    )
  }
  const choose = (i: number): ReactNode =>
    arriving ? (
      <span className="invisible block py-1 text-[12.5px]" aria-hidden>Go</span>
    ) : (
      <span data-nopic>
        {went === i ? (
          <span className="block py-1 text-[12.5px]"><SentTo to={to} name={who} /></span>
        ) : (
          <Do onClick={() => void goWith(i)} disabled={going} title={`Sends “let’s go with ${block.options[i].name}”${who ? ` to ${who}` : ''}`}>
            Go with {block.options[i].name.length > 22 ? 'this one' : block.options[i].name}
          </Do>
        )}
      </span>
    )
  const best = crit.map((_, j) => Math.max(...block.options.map((o) => o.scores?.[j] ?? -1)))
  const setWeight = (j: number, v: number): void => setMine(weights.map((w, q) => (q === j ? v : w)))
  const rowOf = 2
  const last = rowOf + crit.length
  const hair = 'border-t border-line pt-2.5'

  const picture = (): void => {
    const el = document.getElementById(id)?.closest<HTMLElement>('.iui-sheet')
    if (el)
      void pictureOf(el)
        .then((b) => navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]))
        .then(() => useStore.getState().toast('Copied as a picture.'), () => useStore.getState().toast('The picture could not be made.', 'error'))
  }

  return (
    <Sheet
      title={block.title || 'Options'}
      label="Options compared"
      aside={
        !arriving && (
          <span data-nopic className="flex items-center gap-1.5">
            {canSort && (
              <Button size="sm" variant="secondary" onClick={bestFirst}>
                Best first
              </Button>
            )}
            <Take what={block.title || 'this comparison'} items={[{ label: 'Copy as a picture', run: picture }, { label: 'Copy as a table', run: () => void copyText(toTsv(blockCsv(block) || ''), 'Copied. Paste into a sheet or a message.') }]} />
          </span>
        )
      }
    >
      <div ref={ref} id={id} className="relative">
        {width > 0 &&
          (columns ? (
            <div className="grid gap-x-6" style={{ gridTemplateColumns: `${judged ? `${LABEL - 24}px ` : ''}repeat(${n}, minmax(0, 1fr))` }}>
              {crit.map((c, j) => (
                <div key={c.name} className={cn(hair, 'pb-2')} style={{ gridColumn: 1, gridRow: rowOf + j }}>
                  <div className="text-[13px] leading-snug [overflow-wrap:anywhere] text-ink">{c.name}</div>
                  {arriving ? <div className="h-6" aria-hidden /> : <Weight name={c.name} value={weights[j]} onChange={(v) => setWeight(j, v)} />}
                </div>
              ))}
              {judged && <div aria-hidden className={hair} style={{ gridColumn: 1, gridRow: last }} />}
              {order.flatMap((i, at) => {
                const o = block.options[i]
                const col = at + (judged ? 2 : 1)
                return [
                  <div key={`h${i}`} data-opt={`h${i}`} className="min-w-0 pb-3" style={{ gridColumn: col, gridRow: 1 }}>
                    {head(i)}
                  </div>,
                  ...crit.map((c, j) => (
                    <div key={`${i}-${j}`} data-opt={`${i}-${j}`} aria-label={`${o.name}, ${c.name}`} className={cn(hair, 'min-w-0 transition-opacity', weights[j] === 0 && 'opacity-35')} style={{ gridColumn: col, gridRow: rowOf + j }}>
                      {/* Not written yet is not the same as missing. */}
                      {!(arriving && o.scores?.[j] == null) && <Score v={o.scores?.[j] ?? null} as={o.as?.[j]} scale={scale} best={!arriving && o.scores?.[j] != null && o.scores[j] === best[j]} lead={isBest(i)} />}
                    </div>
                  )),
                  <div key={`p${i}`} data-opt={`p${i}`} className={cn(hair, 'min-w-0 space-y-1')} style={{ gridColumn: col, gridRow: last }}>
                    <Points list={o.pros} />
                    <Points list={o.cons} against />
                  </div>,
                  <div key={`g${i}`} data-opt={`g${i}`} className="min-w-0 pt-2.5" style={{ gridColumn: col, gridRow: last + 1 }}>
                    {choose(i)}
                  </div>,
                ]
              })}
            </div>
          ) : (
            <div>
              {judged && (
                <div className="flex flex-wrap gap-x-6 gap-y-1.5 border-t border-line py-2.5">
                  {crit.map((c, j) => (
                    <div key={c.name}>
                      <div className="text-[12.5px] text-ink">{c.name}</div>
                      {/* As wide as it will be, so the names around it do not move either. */}
                      <div className={cn(arriving && 'invisible')} inert={arriving}>
                        <Weight name={c.name} value={weights[j]} onChange={(v) => setWeight(j, v)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {order.map((i) => {
                const o = block.options[i]
                return (
                  <div key={i} data-opt={`r${i}`} className="grid gap-x-6 gap-y-2 border-t border-line py-3" style={{ gridTemplateColumns: width >= 520 ? 'minmax(0,1fr) minmax(0,1.15fr)' : 'minmax(0,1fr)' }}>
                    <div className="min-w-0">
                      {head(i)}
                      {judged && (
                        <div className="tabular mt-1.5 flex flex-wrap gap-x-3 text-[12.5px] text-ink-3">
                          {crit.map((c, j) => (
                            <span key={c.name} className={cn(weights[j] === 0 && 'opacity-45')}>
                              {c.name} <span className={cn(o.scores?.[j] != null && o.scores[j] === best[j] ? 'font-semibold text-ink' : 'text-ink-2')}>{o.scores?.[j] ?? (arriving ? '' : o.as?.[j] ? `“${o.as[j]}”` : 'no figure')}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="mt-1">{choose(i)}</div>
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Points list={o.pros} />
                      <Points list={o.cons} against />
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
      </div>
      {arriving ? (
        <Foot>
          <span role="status">
            <Writing kind="compare" />
          </span>
        </Foot>
      ) : (
        judged && (
          <Foot
            action={
              touched && (
                <span data-nopic className="flex items-center gap-4">
                  <Do onClick={() => setMine(null)}>Undo</Do>
                  <Do onClick={() => void offer(prioritiesText(block, weights))} title="Puts your priorities in the message box. You send them.">
                    Ask with my priorities
                  </Do>
                </span>
              )
            }
          >
            <span aria-live="polite">
              {!touched ? (
                <span data-nopic>{canSort ? 'In the order it was written. ' : rank.best.length ? 'Highest first. ' : ''}{judged && `Set how much each ${columns ? 'row' : 'point'} matters to you, and the ${canSort ? 'highest is marked' : 'order follows'}.`}</span>
              ) : rank.totals[lead] == null ? (
                'Nothing counts at the moment, so the order is the one it was written in.'
              ) : rank.best.length > 1 ? (
                <>
                  For you <span className="font-semibold text-ink">{rank.best.map((i) => block.options[i].name).join(' and ')}</span> are level at the top.
                </>
              ) : (
                <>
                  For you <span className="font-semibold text-ink">{block.options[lead].name}</span> {canSort ? 'is highest' : 'comes first'}
                  {rank.missing[lead] ? ', though a figure for it is missing' : ''}.
                </>
              )}
            </span>
          </Foot>
        )
      )}
      {!arriving && <Notes facts={notes} />}
    </Sheet>
  )
}
