// Options side by side, row by row, so each can be held against the others. When the agent says what it
// judged them by, the reader can say how much each of those matters to them, and the order follows.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CornerUpLeft, X } from 'lucide-react'
import type { CompareBlock } from '@shared/iui'
import { blockCsv, prioritiesText, toTsv, WEIGHT_WORDS } from '@shared/iui-live'
import { goText, leadOf, standingOf as standing, totalShown, turnWords, whatTurns } from '@shared/iui-weigh'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { Button } from '../ui'
import { useWidth } from './Chart'
import { copyText, Do, Foot, Notes, PutIn, Sheet, Take, useFollow, useKept, useKeepKey, usePassage, Writing } from './kit'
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
  const [mine, setMine] = useKept<number[] | null>(useKeepKey('compare', source), null)
  const weights = mine && mine.length === crit.length ? mine : start
  const touched = weights.some((w, i) => w !== start[i])
  const [gone, setGone] = useKept<number[]>(useKeepKey('compare-out', source), [])
  const out = useMemo(() => (arriving ? [] : gone.filter((i) => i < block.options.length)), [arriving, gone, block])
  const rank = useMemo(() => standing(block, weights, out), [block, weights, out])
  // One passage in the message for the whole comparison: the option gone with, or the question that is asked.
  const [says, setSays] = useKept<number | 'ask' | null>(useKeepKey('compare-says', source), null)
  const passage = usePassage(source)
  const asks = prioritiesText(block, weights, out)
  const goes = (i: number): string => goText(block, i, touched ? weights : null, out)
  useFollow(passage, says === 'ask' ? asks : says != null && block.options[says] ? goes(says) : passage.said)
  const say = (what: number | 'ask'): void => {
    setSays(what)
    passage.put(what === 'ask' ? asks : goes(what))
  }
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
  const alone = out.length > 0 && n - out.length === 1
  const why = useMemo(() => (arriving ? null : leadOf(block, weights, out)), [arriving, block, weights, out])
  const turn = useMemo(() => (arriving ? null : whatTurns(block, weights, out)), [arriving, block, weights, out])
  // What to do next is offered under the one in front; without scores, under the one the agent recommends.
  const next = arriving ? -1 : alone ? rank.order[0] : rank.best.length === 1 ? rank.best[0] : rank.best.length ? -1 : block.options.findIndex((o, i) => o.pick && !out.includes(i))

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
        <span className={cn('font-semibold', isBest(i) ? 'text-ink' : 'text-ink-2')}>{totalShown(v, scale)}</span> of {scale}
        {isBest(i) && <span className="ml-1.5 font-medium text-ink">{rank.best.length > 1 ? 'Joint highest' : 'Highest'}{touched ? ' for you' : ''}</span>}
        {judged && rank.missing[i] > 0 && <span className="ml-1.5">{rank.missing[i] === 1 ? 'a figure is missing' : `${rank.missing[i]} figures missing`}</span>}
      </span>
    )
  }
  const head = (i: number): ReactNode => {
    const o = block.options[i]
    const off = out.includes(i)
    return (
      <>
        <div className="group/o flex items-start gap-1">
          <div data-name className={cn('min-w-0 flex-1 text-[15px] leading-snug font-semibold tracking-[-0.012em] text-pretty [overflow-wrap:anywhere]', off ? 'text-ink-3 line-through decoration-ink-4' : 'text-ink')}>{o.name}</div>
          {n > 2 && (
            <button
              type="button"
              data-nopic
              onClick={() => setGone(off ? out.filter((x) => x !== i) : [...out, i])}
              disabled={!!arriving || (!off && alone)}
              aria-label={off ? `Bring ${o.name} back` : `Rule out ${o.name}`}
              title={off ? 'Bring it back' : 'Rule it out'}
              className="-mt-px -mr-1 flex size-6 shrink-0 items-center justify-center rounded-[6px] text-ink-3 opacity-55 transition-[opacity,background] group-hover/o:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 disabled:invisible"
            >
              {off ? <CornerUpLeft className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
            </button>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
          {/* The room its total will take, so nothing moves when it comes. */}
          {arriving ? (judged || o.score != null) && <span className="invisible text-[13px]" aria-hidden>0</span> : off ? <span className="text-[13px] text-ink-3">Ruled out</span> : total(i)}
          {o.pick && !off && <span className="text-[12.5px] font-medium text-link">Recommended</span>}
        </div>
        {o.summary && <div className="mt-1 text-[13px] leading-snug [overflow-wrap:anywhere] text-ink-2">{o.summary}</div>}
      </>
    )
  }
  const named = (i: number): string => `Go with ${block.options[i].name.length > 22 ? 'this one' : block.options[i].name}`
  const choose = (i: number): ReactNode =>
    arriving ? (
      <span className="invisible block h-7" aria-hidden />
    ) : (
      <span data-nopic className={cn('flex h-7 items-center', out.includes(i) && 'invisible')}>
        {i === next || (says === i && (passage.there || passage.sent)) ? (
          <PutIn passage={{ ...(says === i ? passage : { ...passage, there: false, edited: false, sent: false }), put: () => say(i) }} text={goes(i)} soft={(!touched && !out.length) || (says !== i && passage.there)}>
            {named(i)}
          </PutIn>
        ) : (
          <Do onClick={() => say(i)} title="Puts this in the message box. You send it.">
            {named(i)}
          </Do>
        )}
      </span>
    )
  const best = crit.map((_, j) => Math.max(...block.options.map((o) => o.scores?.[j] ?? -1)))
  const setWeight = (j: number, v: number): void => setMine(weights.map((w, q) => (q === j ? v : w)))
  const rowOf = 2
  const last = rowOf + crit.length
  const hair = 'border-t border-line pt-2.5'
  const front = (i: number): { 'data-front'?: true } => (isBest(i) ? { 'data-front': true } : {})
  const mineWord = touched ? 'For you ' : ''
  const asked = says === 'ask' && passage.there && passage.said === asks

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
            <div className="iui-weigh grid gap-x-6" style={{ gridTemplateColumns: `${judged ? `${LABEL - 24}px ` : ''}repeat(${n}, minmax(0, 1fr))` }}>
              {judged && (
                <div className={cn('self-end pb-3 text-[12px] leading-snug text-ink-3', arriving && 'invisible')} style={{ gridColumn: 1, gridRow: 1 }}>
                  How much each matters to you
                </div>
              )}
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
                  <div key={`h${i}`} data-opt={`h${i}`} data-end="top" {...front(i)} className="min-w-0 pb-3" style={{ gridColumn: col, gridRow: 1 }}>
                    {head(i)}
                  </div>,
                  ...crit.map((c, j) => (
                    <div key={`${i}-${j}`} data-opt={`${i}-${j}`} {...front(i)} aria-label={`${o.name}, ${c.name}`} className={cn(hair, 'min-w-0')} style={{ gridColumn: col, gridRow: rowOf + j }}>
                      {/* Not written yet is not the same as missing. */}
                      {!(arriving && o.scores?.[j] == null) && (
                        <span className={cn('block transition-opacity', (weights[j] === 0 || out.includes(i)) && 'opacity-35')}>
                          <Score v={o.scores?.[j] ?? null} as={o.as?.[j]} scale={scale} best={!arriving && !out.includes(i) && o.scores?.[j] != null && o.scores[j] === best[j]} lead={isBest(i)} />
                        </span>
                      )}
                    </div>
                  )),
                  <div key={`p${i}`} data-opt={`p${i}`} {...front(i)} className={cn(hair, 'min-w-0')} style={{ gridColumn: col, gridRow: last }}>
                    <div className={cn('space-y-1 transition-opacity', out.includes(i) && 'opacity-50')}>
                      <Points list={o.pros} />
                      <Points list={o.cons} against />
                    </div>
                  </div>,
                  <div key={`g${i}`} data-opt={`g${i}`} data-end="foot" {...front(i)} className="min-w-0 pt-2.5" style={{ gridColumn: col, gridRow: last + 1 }}>
                    {choose(i)}
                  </div>,
                ]
              })}
            </div>
          ) : (
            <div className="iui-weigh">
              {judged && (
                <div className="flex flex-wrap gap-x-6 gap-y-1.5 border-t border-line py-2.5">
                  <div className={cn('w-full text-[12px] text-ink-3', arriving && 'invisible')}>How much each matters to you</div>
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
                  <div key={i} data-opt={`r${i}`} data-end="all" {...front(i)} className="grid gap-x-6 gap-y-2 border-t border-line py-3" style={{ gridTemplateColumns: width >= 520 ? 'minmax(0,1fr) minmax(0,1.15fr)' : 'minmax(0,1fr)' }}>
                    <div className="min-w-0">
                      {head(i)}
                      {judged && !out.includes(i) && (
                        <div className="tabular mt-1.5 flex flex-wrap gap-x-3 text-[12.5px] text-ink-3">
                          {crit.map((c, j) => (
                            <span key={c.name} className={cn(weights[j] === 0 && 'opacity-45')}>
                              {c.name} <span className={cn(o.scores?.[j] != null && o.scores[j] === best[j] ? 'font-semibold text-ink' : 'text-ink-2')}>{o.scores?.[j] ?? (arriving ? '' : o.as?.[j] ? `“${o.as[j]}”` : 'no figure')}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {!out.includes(i) && width >= 520 && <div className="mt-2">{choose(i)}</div>}
                    </div>
                    {!out.includes(i) && (
                      <div className="min-w-0 space-y-1">
                        <Points list={o.pros} />
                        <Points list={o.cons} against />
                        {/* In one column it comes after what speaks for and against it. */}
                        {width < 520 && <div className="pt-1.5">{choose(i)}</div>}
                      </div>
                    )}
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
            long
            action={
              (touched || out.length > 0) && (
                <span data-nopic className="flex items-center gap-4">
                  <Do quiet onClick={() => (setMine(null), setGone([]))} title="Back to how it came">Undo</Do>
                  <Do onClick={() => (asked ? passage.take() : say('ask'))} title={asked ? 'Press again to take it out' : 'Puts your priorities in the message box. You send them.'}>
                    {asked ? 'Asked in your message' : 'Ask with my priorities'}
                  </Do>
                </span>
              )
            }
          >
            <div aria-live="polite" className="text-ink-2">
              {alone ? (
                <>
                  <span className="font-semibold text-ink">{block.options[lead].name}</span> is the only one left.
                </>
              ) : rank.totals[lead] == null ? (
                'Nothing counts at the moment, so the order is the one it was written in.'
              ) : rank.best.length > 1 ? (
                <>
                  {mineWord}<span className="font-semibold text-ink">{rank.best.map((i) => block.options[i].name).join(' and ')}</span> are level at the top.
                </>
              ) : why ? (
                <>
                  {mineWord}<span className="font-semibold text-ink">{block.options[why.first].name}</span> {why.by ? `is ${why.by} ahead of` : 'is just ahead of'} {block.options[why.next].name}, most of all on {why.on.map((k) => crit[k].name).join(' and ')}.
                </>
              ) : !rank.best.length && rank.missing.some((m, i) => m && !out.includes(i)) ? (
                'Figures are missing, so nobody can be called the best.'
              ) : rank.best.length ? (
                <>
                  {mineWord}<span className="font-semibold text-ink">{block.options[lead].name}</span> {canSort ? 'is highest' : 'comes first'}.
                </>
              ) : (
                'They all come out the same.'
              )}
            </div>
            {!alone && rank.best.length === 1 && (
              <div data-nopic className="text-ink-3">
                {turn ? (
                  <>
                    {block.options[turn.first].name} would lead {turnWords(block, weights, turn)}. <Do onClick={() => setWeight(turn.k, turn.to)} title={`Sets ${crit[turn.k].name} to “${WEIGHT_WORDS[turn.to]}”`}>Try it</Do>
                  </>
                ) : (
                  'No single row would turn that.'
                )}
              </div>
            )}
          </Foot>
        )
      )}
      {!arriving && <Notes facts={notes} />}
    </Sheet>
  )
}
