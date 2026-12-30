// A calculator: inputs on the left (or on top when narrow), answers that work themselves out again as you type or
// drag, and an optional chart of one answer across one input's range. It keeps what was typed, says what a change
// did, works back from a target, and holds versions side by side (iui-whatif.ts). A number past the end of a slider
// counts as typed: it is remarked on, never changed.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, CornerUpLeft, RotateCcw, Target, X } from 'lucide-react'
import { formatValue, runCalc, whyNoAnswer, type CalcBlock, type CalcInput, type ChartBlock } from '@shared/iui'
import { inputShown } from '@shared/iui-live'
import { moved, numbersOf, numbersText, outside, sameNumbers, startOf, versionName, waysTo, type Aim, type Typed } from '@shared/iui-whatif'
import { cn } from '@/lib/util'
import { inputClass } from '../ui'
import { ChartPlot, cropped, useWidth } from './Chart'
import { Do, Foot, Notes, PutIn, Sheet, useFollow, useKeepKey, useKept, usePassage } from './kit'

const SWEEP = 40
/** Held side by side at most: more than that is a sheet's work. */
const VERSIONS = 5

interface State {
  raw: Typed
  /** The answer aimed at. `from`: the numbers before one of the ways there was tried. */
  aim?: Aim & { from?: Typed }
  versions?: Typed[]
}

/** The last value that stood still for a moment: a remark does not come and go while a number is being typed. */
function useSettled<T>(v: T, ms = 500): T {
  const [held, setHeld] = useState(v)
  useEffect(() => {
    if (Object.is(held, v)) return
    const t = setTimeout(() => setHeld(v), ms)
    return () => clearTimeout(t)
  }, [held, v, ms])
  return held
}

function InputRow({ inp, raw, onChange, onBack, id }: { inp: CalcInput; raw: string; onChange(v: string): void; onBack(): void; id: string }) {
  const n = raw.trim() === '' ? NaN : Number(raw)
  const bad = !Number.isFinite(n)
  const remark = useSettled(outside(inp, n))
  const was = n === inp.default ? null : inputShown(inp, inp.default)
  const back = was != null && (
    <button type="button" onClick={onBack} title="Put it back" aria-label={`${inp.label} was ${was}. Put it back`} className="group/b -my-0.5 -mr-1 flex shrink-0 items-center gap-1 rounded-[6px] px-1 py-0.5 text-[11.5px] leading-[17px] font-normal text-ink-3 transition-colors hover:bg-hover hover:text-ink">
      <CornerUpLeft className="size-3 opacity-0 transition-opacity group-hover/b:opacity-100 group-focus-visible/b:opacity-100" aria-hidden />
      was {was}
    </button>
  )
  if (inp.type === 'select' && inp.options) {
    const short = inp.options.length <= 4 && inp.options.every((o) => o.label.length <= 12)
    return (
      <div>
        <div className="mb-1 flex items-baseline gap-2 text-[12.5px] font-medium text-ink-2">
          <span id={`${id}-l`} className="min-w-0 flex-1 truncate">
            {inp.label}
          </span>
          {back}
        </div>
        {short ? (
          <div role="radiogroup" aria-labelledby={`${id}-l`} className="inline-flex h-8 w-full items-center gap-0.5 rounded-[9px] bg-hover p-0.5">
            {inp.options.map((o) => {
              const on = n === o.value
              return (
                <button
                  key={o.label}
                  role="radio"
                  aria-checked={on}
                  onClick={() => onChange(String(o.value))}
                  className={cn('h-7 flex-1 rounded-[7px] px-2 text-[12.5px] font-medium transition-all', on ? 'bg-surface text-ink shadow-[0_0_0_0.5px_var(--line-2),0_1px_2px_rgba(0,0,0,0.08)]' : 'text-ink-2 hover:text-ink')}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        ) : (
          <select aria-labelledby={`${id}-l`} value={raw} onChange={(e) => onChange(e.target.value)} className={inputClass}>
            {inp.options.map((o) => (
              <option key={o.label} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </div>
    )
  }
  const lo = inp.min ?? 0
  const hi = inp.max ?? 100
  return (
    <div>
      <div className="mb-1 flex items-baseline gap-2 text-[12.5px] font-medium text-ink-2">
        <label htmlFor={id} className="min-w-0 flex-1 truncate">
          {inp.label}
        </label>
        {back}
      </div>
      <div className="flex items-center gap-2.5">
        {inp.type === 'range' && (
          <input
            type="range"
            aria-label={inp.label}
            aria-valuetext={bad ? undefined : inputShown(inp, n)}
            className="iui-range min-w-0 flex-1"
            min={lo}
            max={hi}
            step={inp.step ?? 'any'}
            value={bad ? lo : n}
            onChange={(e) => onChange(e.target.value)}
            style={{ ['--fill' as string]: `${Math.max(0, Math.min(1, ((bad ? lo : n) - lo) / (hi - lo || 1))) * 100}%` }}
          />
        )}
        <div className={cn('relative', inp.type === 'range' ? 'w-[96px] shrink-0' : 'w-full')}>
          <input
            id={id}
            type="number"
            inputMode="decimal"
            value={raw}
            step={inp.step ?? 'any'}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={bad}
            aria-describedby={remark ? `${id}-r` : undefined}
            className={cn(inputClass, 'tabular h-8 text-right', inp.unit && 'pr-9', bad && 'shadow-[inset_0_0_0_1px_var(--bad)]')}
          />
          {inp.unit && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[11.5px] text-ink-3">{inp.unit}</span>}
        </div>
      </div>
      {remark && (
        <div id={`${id}-r`} role="status" className="mt-1 text-[12px] leading-snug text-ink-3">
          {remark}
        </div>
      )}
    </div>
  )
}

/** "What would it take?": one answer is given, and every number says what it would have to be. Pressing one tries it, pressing it again takes that back. */
function Aiming({ block, state, set, opened, onClose }: { block: CalcBlock; state: State; set(next: Partial<State>): void; opened: React.RefObject<boolean>; onClose(): void }) {
  const aim = state.aim!
  const base = aim.from ?? state.raw
  const before = useMemo(() => numbersOf(block, base), [block, base])
  const now = numbersOf(block, state.raw)
  const ways = useMemo(() => waysTo(block, before, aim.at, aim.typed), [block, before, aim.at, aim.typed])
  const out = block.outputs[aim.at]
  const at = runCalc(block, before)[aim.at]
  const target = Number(aim.typed)
  const asked = aim.typed.trim() !== '' && Number.isFinite(target)
  const there = asked && !aim.from && formatValue(at, out.format, out.unit, out.digits) === formatValue(target, out.format, out.unit, out.digits)
  const open = ways.filter((w) => w.to != null && w.to !== before[block.inputs[w.input].name])
  const shut = ways.filter((w) => w.to == null).map((w) => block.inputs[w.input].label)
  const box = useRef<HTMLInputElement>(null)
  // The keyboard goes to it when it was just opened, and not when the chat is come back to.
  useEffect(() => {
    if (opened.current) box.current?.focus({ preventScroll: true })
    opened.current = false
  }, [opened])
  const aimAt = (next: Partial<Aim>): void => set({ aim: { at: aim.at, typed: aim.typed, ...next }, raw: base })
  return (
    <div
      className="mb-2 border-y border-line py-2"
      role="group"
      aria-label="Work back from a target"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="flex items-center gap-2 text-[12.5px] text-ink-2">
        <span className="-mr-1 shrink-0">Make</span>
        {block.outputs.length > 1 ? (
          <select aria-label="Which result" value={aim.at} onChange={(e) => aimAt({ at: Number(e.target.value), typed: '' })} className="h-[26px] max-w-full min-w-0 truncate rounded-[7px] bg-transparent pl-1 text-[12.5px] font-medium text-ink outline-none hover:bg-hover focus-visible:shadow-[0_0_0_3px_color-mix(in_oklab,var(--link)_18%,transparent)]">
            {block.outputs.map((o, i) => (
              <option key={i} value={i}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <span className="min-w-0 truncate font-medium text-ink">{out.label}</span>
        )}
        <span className="flex-1" />
        <span className="relative w-[104px] shrink-0">
          <input ref={box} type="number" step="any" inputMode="decimal" aria-label={`Target for ${out.label}`} value={aim.typed} placeholder={Number.isFinite(at) ? String(Number(at.toFixed(Math.abs(at) >= 100 ? 0 : 2))) : ''} onChange={(e) => aimAt({ typed: e.target.value })} className={cn(inputClass, 'tabular h-8 px-2.5 text-right', (out.unit || out.format === 'percent') && 'pr-8')} />
          {(out.unit || out.format === 'percent') && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[11.5px] text-ink-3">{out.unit || '%'}</span>}
        </span>
        <button type="button" onClick={onClose} aria-label="Close the target" title="Close" className="-mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink">
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      {!asked ? (
        <div className="pt-1.5 text-[12px] text-ink-3">Type what it should come to, and see what that takes.</div>
      ) : there ? (
        <div className="pt-1.5 text-[12px] text-ink-3">It already does.</div>
      ) : (
        <div className="pt-1" aria-live="polite">
          {open.map((w) => {
            const inp = block.inputs[w.input]
            const on = !!aim.from && now[inp.name] === w.to
            return (
              <button
                key={w.input}
                type="button"
                aria-pressed={on}
                onClick={() => set(on ? { raw: base, aim: { at: aim.at, typed: aim.typed } } : { raw: { ...base, [inp.name]: String(w.to) }, aim: { ...aim, from: base } })}
                title={on ? 'Press again to go back' : `Try it with ${inp.label} at ${inputShown(inp, w.to!)}`}
                className="group/w -mx-[6px] flex w-[calc(100%+12px)] items-start gap-2 rounded-[8px] px-[6px] py-1.5 text-left text-[12.5px] leading-[18px] transition-colors hover:bg-hover"
              >
                <span aria-hidden className={cn('mt-[2px] flex size-4 shrink-0 items-center justify-center rounded-full', on ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)] group-hover/w:shadow-[inset_0_0_0_1.5px_var(--ink)]')}>
                  {on && <Check className="size-2.5" strokeWidth={3.5} />}
                </span>
                <span className="min-w-0 flex-1 text-ink-2">
                  {inp.label}
                  {(w.beyond || w.gives != null) && (
                    <span className="block text-[12px] text-ink-3">{[w.beyond ? (inp.type === 'range' ? 'past the slider’s end' : 'outside the range given') : '', w.gives != null ? `comes to ${formatValue(w.gives, out.format, out.unit, out.digits)}` : ''].filter(Boolean).join(', ')}</span>
                  )}
                </span>
                <span className="tabular shrink-0 text-right">
                  <span className="font-semibold text-ink">{inputShown(inp, w.to!)}</span>
                  <span className="text-ink-3"> instead of {inputShown(inp, before[inp.name])}</span>
                </span>
              </button>
            )
          })}
          {(shut.length > 0 || !open.length) && <div className={cn('text-[12px] leading-snug text-ink-3', open.length ? 'pt-0.5 pl-6' : 'pt-1')}>{open.length ? `Not possible with ${shut.length > 1 ? `${shut.slice(0, -1).join(', ')} or ${shut[shut.length - 1]}` : shut[0]} alone.` : 'No single number gets it there. Change one yourself, and see what the others would have to be.'}</div>}
        </div>
      )}
    </div>
  )
}

export function Calc({ block, source, notes }: { block: CalcBlock; source: string; notes?: string[] }) {
  const id = useId()
  const [state, setState] = useKept<State>(useKeepKey('calc', source), { raw: {} })
  const { raw, aim, versions = [] } = state
  const [undo, setUndo] = useState<Typed | null>(null)
  const [ref, width] = useWidth<HTMLDivElement>()
  const side = width >= 620
  const aimer = useRef<HTMLSpanElement>(null)
  const opened = useRef(false)
  const closed = useRef(false)
  // The keyboard goes back to where the target was opened from.
  useEffect(() => {
    if (closed.current && !aim) aimer.current?.querySelector('button')?.focus({ preventScroll: true })
    closed.current = false
  }, [aim])
  const set = (next: Partial<State>): void => {
    setUndo(null)
    setState((was) => ({ ...was, ...next }))
  }
  // Set by hand: whatever was tried for a target is now the person's own.
  const change = (name: string, v: string | null): void => {
    setUndo(null)
    setState((was) => {
      const next = { ...was.raw }
      if (v == null || v === String(block.inputs.find((i) => i.name === name)?.default)) delete next[name]
      else next[name] = v
      return { ...was, raw: next, ...(was.aim ? { aim: { at: was.aim.at, typed: was.aim.typed } } : {}) }
    })
  }
  const start = useMemo(() => startOf(block), [block])
  const values = useMemo(() => numbersOf(block, raw), [block, raw])
  const results = useMemo(() => runCalc(block, values), [block, values])
  const first = useMemo(() => runCalc(block, start), [block, start])
  const changed = !sameNumbers(block, raw, {})
  const target = aim?.typed.trim() ? Number(aim.typed) : NaN

  // The sweep: one answer across the range of one input, the others as they are now. It goes on to where the number is.
  const c = block.chart
  const swept = c && block.inputs.find((i) => i.name === c.x)
  const xs = useMemo<number[]>(() => {
    if (!c || !swept) return []
    if (swept.options) return swept.options.map((o) => o.value)
    const now = values[swept.name]
    const from = Number.isFinite(now) ? Math.min(c.from, now) : c.from
    const to = Number.isFinite(now) ? Math.max(c.to, now) : c.to
    const out: number[] = []
    // On the input's own steps where they are few; or else evenly spaced: the labels round, the sums do not, so the line stays smooth.
    if (swept.step && (to - from) / swept.step <= SWEEP && from === c.from && to === c.to) for (let v = from; v <= to + swept.step / 2 && out.length <= SWEEP + 1; v += swept.step) out.push(Number(v.toPrecision(10)))
    else for (let k = 0; k <= SWEEP; k++) out.push(from + ((to - from) * k) / SWEEP)
    return out
  }, [c, swept, values])
  const chart = useMemo<ChartBlock | null>(() => {
    if (!c || !swept) return null
    const out = block.outputs[c.y]
    const ys = xs.map((x) => {
      const r = runCalc(block, { ...values, [swept.name]: x })[c.y]
      return Number.isFinite(r) ? r : null
    })
    return {
      type: 'chart',
      kind: c.kind,
      x: xs.map((x) => swept.options?.find((o) => o.value === x)?.label || formatValue(x, 'number', swept.unit)),
      series: [{ name: out.label, data: ys }],
      format: out.format,
      unit: out.unit,
      xNum: swept.options ? undefined : { values: xs, unit: swept.unit },
    }
  }, [block, c, swept, values, xs])
  const nowAt = swept ? values[swept.name] : NaN
  const picked = swept?.options ? xs.indexOf(nowAt) : -1
  const here = c && swept && !swept.options && Number.isFinite(nowAt) && Number.isFinite(results[c.y]) ? { i: ((nowAt - xs[0]) / (xs[xs.length - 1] - xs[0] || 1)) * (xs.length - 1), y: results[c.y] } : undefined
  const goTo = (i: number | null): void => {
    if (i == null || !swept) return
    const x = xs[i]
    const on = swept.step && !swept.options ? (swept.min ?? 0) + Math.round((x - (swept.min ?? 0)) / swept.step) * swept.step : x
    change(swept.name, String(Number(on.toPrecision(swept.step ? 10 : 3))))
  }

  const main = block.outputs.findIndex((o) => o.main)
  const why = block.outputs.map((_, i) => whyNoAnswer(block, values, i))
  const diff = (i: number): string | null => (changed ? moved(block.outputs[i], first[i], results[i]) : null)
  const works = results.some(Number.isFinite)
  const words = numbersText(block, raw, versions, aim)
  const passage = usePassage(source)
  useFollow(passage, works ? words : passage.said)

  const isKept = versions.some((v) => sameNumbers(block, v, raw))
  const keepIt = (into: Typed[] = versions): Typed[] => (!changed || !works || into.some((v) => sameNumbers(block, v, raw)) ? into : [...into, raw])
  const rows: { name: string; typed: Typed; at?: number }[] = versions.length ? [{ name: 'As it came', typed: {} }, ...versions.map((typed, at) => ({ name: versionName(block, typed), typed, at }))] : []
  return (
    <Sheet
      title={block.title}
      label="Calculator"
      aside={
        changed || undo ? (
          <button
            onClick={() => {
              const was = raw
              if (changed) set({ raw: {}, ...(aim ? { aim: { at: aim.at, typed: aim.typed } } : {}) })
              else if (undo) set({ raw: undo })
              if (changed) setUndo(was)
            }}
            className="flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] font-medium text-ink-3 hover:bg-hover hover:text-ink"
          >
            {changed ? <RotateCcw className="size-3" aria-hidden /> : <CornerUpLeft className="size-3" aria-hidden />}
            {changed ? 'Reset' : 'Bring my numbers back'}
          </button>
        ) : undefined
      }
    >
      <div ref={ref} className={cn('gap-5', side ? 'grid grid-cols-[minmax(220px,0.9fr)_minmax(0,1.1fr)]' : 'flex flex-col')}>
        <div className="space-y-3" role="group" aria-label="Inputs">
          {block.inputs.map((inp) => (
            <InputRow key={inp.name} id={`${id}-${inp.name}`} inp={inp} raw={raw[inp.name] ?? String(inp.default)} onChange={(v) => change(inp.name, v)} onBack={() => change(inp.name, null)} />
          ))}
        </div>
        <div className="min-w-0">
          <div role="group" aria-label="Results">
            <div className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1 text-[12px] text-ink-3">{block.outputs[main].label}</span>
              {!aim && (
                <span ref={aimer} data-nopic className="-my-1 shrink-0">
                  <Do onClick={() => ((opened.current = true), set({ aim: { at: main, typed: '' } }))} title="Give the result, and see what each number would have to be">
                    <span className="inline-flex items-center gap-1.5">
                      <Target className="size-3.5" strokeWidth={1.9} aria-hidden />
                      Set a target
                    </span>
                  </Do>
                </span>
              )}
            </div>
            <div className="mb-2" aria-live="polite">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="tabular text-[34px] leading-tight font-semibold tracking-[-0.032em] text-ink">{formatValue(results[main], block.outputs[main].format, block.outputs[main].unit, block.outputs[main].digits)}</span>
                {diff(main) && <span className="tabular text-[12.5px] text-ink-2">{diff(main)} than at first</span>}
              </div>
              {why[main] && <div className="text-[12.5px] leading-snug text-ink-2">{why[main]}.</div>}
            </div>
            {aim && <Aiming block={block} state={state} set={set} opened={opened} onClose={() => ((closed.current = true), set({ aim: undefined }))} />}
            <div className="space-y-0" aria-live="polite">
              {block.outputs.map((o, i) =>
                i === main ? null : (
                  <div key={i} className="flex items-baseline gap-3 border-t border-line py-1.5 first:border-t-0">
                    <span className="min-w-0 flex-1 text-[12.5px] text-ink-2">{o.label}</span>
                    {diff(i) && <span className="tabular shrink-0 text-[12px] text-ink-3">{diff(i)}</span>}
                    <span className={cn('tabular text-[13.5px] font-medium', Number.isFinite(results[i]) ? 'text-ink' : 'text-ink-3')}>{why[i] && <span className="mr-1 font-normal text-ink-3">{why[i]}</span>} {formatValue(results[i], o.format, o.unit, o.digits)}</span>
                  </div>
                ),
              )}
            </div>
          </div>
          {chart && c && swept && (
            <div className="mt-3">
              <div className="mb-1 text-[11.5px] text-ink-3">
                {block.outputs[c.y].label} by {swept.label.toLowerCase()}
              </div>
              <ChartPlot block={chart} picked={picked >= 0 ? picked : null} here={here} goal={aim && aim.at === c.y && Number.isFinite(target) ? target : undefined} onPick={goTo} picks={`set ${swept.label}`} />
            </div>
          )}
        </div>
      </div>
      {rows.length > 0 && (
        <div className="iui-versions mt-3 overflow-x-auto border-t border-line pt-1" role="group" aria-label="Versions side by side">
          <table>
            <thead>
              <tr>
                <th>Side by side</th>
                {block.outputs.map((o, i) => (
                  <th key={i} className="text-right!">
                    {o.label}
                  </th>
                ))}
                <th aria-label="What you can do" />
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-semibold">Now</td>
                {block.outputs.map((o, i) => (
                  <td key={i} className="tabular text-right! font-semibold whitespace-nowrap">
                    {formatValue(results[i], o.format, o.unit, o.digits)}
                  </td>
                ))}
                <td />
              </tr>
              {rows.map((v, k) => {
                const r = runCalc(block, numbersOf(block, v.typed))
                const same = sameNumbers(block, v.typed, raw)
                return (
                  <tr key={k}>
                    <td className="min-w-[104px]">{v.name}</td>
                    {block.outputs.map((o, i) => (
                      <td key={i} className="tabular text-right! whitespace-nowrap">
                        {formatValue(r[i], o.format, o.unit, o.digits)}
                      </td>
                    ))}
                    <td className="w-px py-0! whitespace-nowrap">
                      <span className="flex h-[33px] items-center justify-end gap-2">
                        {/* What is on the screen now is kept too when another version takes its place. */}
                        {same ? <span className="text-[12px] text-ink-3">In use</span> : <Do title={`Set the numbers to: ${v.name}`} onClick={() => set({ versions: keepIt(), raw: v.typed, ...(aim ? { aim: { at: aim.at, typed: aim.typed } } : {}) })}>Use</Do>}
                        {v.at != null ? (
                          <button type="button" onClick={() => set({ versions: versions.filter((_, j) => j !== v.at) })} aria-label={`Take out ${v.name}`} title="Take it out" className="-mr-1 flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink">
                            <X className="size-3.5" aria-hidden />
                          </button>
                        ) : (
                          <span className="-mr-1 w-6" aria-hidden />
                        )}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Foot
        action={
          <PutIn passage={passage} text={words} disabled={!works} soft={!changed && !versions.length}>
            Use these numbers
          </PutIn>
        }
      >
        {changed && works && (isKept ? <span>Kept. Change a number to compare another version.</span> : versions.length >= VERSIONS ? <span>{VERSIONS} versions are kept. Take one out to keep this one.</span> : <Do onClick={() => set({ versions: keepIt() })} title="Keeps these numbers in a small table, next to the ones you try after them">Keep to compare</Do>)}
      </Foot>
      <Notes facts={[chart && cropped(chart), ...(notes || [])].map((x) => x || undefined)} />
    </Sheet>
  )
}
