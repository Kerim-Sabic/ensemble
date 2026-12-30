// "Help me choose": an ordinary table of options becomes the place where the decision is made. The reader taps what
// matters in the table itself, most important first, and the table says who comes first and why. Nothing is added
// up out of sight: what is best on a row is marked in that row, a range says it is taken at its middle, and where
// nobody can tell which end of a row is better, the reader is asked. It works for any model's reply, and it only
// ever writes words into the message box.
import { useContext, useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Check, CornerUpLeft, Scale, X } from 'lucide-react'
import { choiceText, counts, doubtText, lowIsBetter, putFirst, rankChoice, takenAs, whatSettles, whatWouldChange, whyFirst, type Choice, type Picked, type Ranked } from '@shared/iui-choose'
import { cn } from '@/lib/util'
import { useAskedBefore } from './asked'
import { Do, PutIn, useKeepKey, useKept, usePassage, WholeText, type Passage } from './kit'

type Kept = Picked & { open?: boolean; mine?: number | null }

export interface Choosing {
  c: Choice
  open: boolean
  p: Kept
  r: Ranked
  /** The option the message would name: the reader's own pick, or whoever comes first. */
  chosen: number | null
  passage: Passage
  set(next: Partial<Kept>): void
  toggle(k: number): void
}

/** `source`: what the table is about (its options and what they are held against), so a figure corrected later keeps what was picked. */
export function useChoosing(c: Choice | null, at: string): Choosing | null {
  const source = c ? `${c.options.map((o) => o.name).join('|')}#${c.criteria.map((q) => q.name).join('|')}` : ''
  const [p, setP] = useKept<Kept>(useKeepKey('choose', source, at), { on: [] })
  const passage = usePassage(source, at)
  if (!c) return null
  const r = rankChoice(c, p)
  const mine = p.mine != null && !p.out?.includes(p.mine) ? p.mine : null
  return {
    c,
    open: !!p.open,
    p,
    r,
    chosen: mine ?? (r.first.length === 1 ? r.first[0] : null),
    passage,
    set: (next) => setP((was) => ({ ...was, ...next })),
    toggle: (k) => setP((was) => ({ ...was, on: was.on.includes(k) ? was.on.filter((x) => x !== k) : [...was.on, k] })),
  }
}

const place = (n: number): string => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

/** The name of a row (or column) the options are held against: tap it to say that it matters, and in which order. */
export function CriterionName({ ch, k, children, under }: { ch: Choosing; k: number; children: ReactNode; under?: boolean }) {
  const { c, p } = ch
  const q = c.criteria[k]
  const at = p.on.indexOf(k)
  const on = at >= 0
  const low = lowIsBetter(c, p, k)
  const turn = (v: boolean): void => ch.set({ low: { ...p.low, [k]: v } })
  const end = !on || q.kind === 'words' ? null : low == null ? (
    <span className="inline-flex items-center gap-1 align-baseline whitespace-nowrap" role="group" aria-label={`Which is better for ${q.name}?`}>
      {[true, false].map((v) => (
        <button key={String(v)} type="button" onClick={() => turn(v)} className="rounded-[6px] px-1.5 text-[11.5px] leading-[17px] font-medium text-link shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--link)_40%,transparent)] hover:bg-hover">
          {q.ends[v ? 0 : 1]}
        </button>
      ))}
    </span>
  ) : (
    <button type="button" onClick={() => turn(!low)} title={`Better here: ${q.ends[low ? 0 : 1]}. Press if ${q.ends[low ? 1 : 0]} is better for you.`} aria-label={`${q.name}: ${q.ends[low ? 0 : 1]} is better. Press for ${q.ends[low ? 1 : 0]}`} className="-mx-1 rounded-[5px] px-1 text-[11.5px] leading-[17px] font-normal whitespace-nowrap text-ink-3 decoration-dotted underline-offset-[3px] hover:bg-hover hover:text-ink hover:underline">
      {q.ends[low ? 0 : 1]}
    </button>
  )
  return (
    <span className="relative block pl-[25px]">
      <button
        type="button"
        data-criterion={k}
        aria-pressed={on}
        aria-label={`${q.name}${on ? `, matters ${place(at + 1)}` : ''}`}
        title={on ? `Press again if it does not matter.${p.on.length > 1 ? ' The arrow keys move it up or down.' : ''}` : 'Press if this matters to you'}
        onClick={() => ch.toggle(k)}
        onKeyDown={(e) => {
          // On what already counts, the arrows move it up or down in the order.
          const d = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0
          if (!d || !on || at + d < 0 || at + d >= p.on.length) return
          e.preventDefault()
          const next = [...p.on]
          ;[next[at], next[at + d]] = [next[at + d], next[at]]
          ch.set({ on: next })
        }}
        className={cn('group/k rounded-[6px] text-left align-baseline font-[inherit] text-[length:inherit] leading-[inherit] text-inherit', !under && 'mr-2')}
      >
        <span aria-hidden className={cn('tabular absolute top-[0.22em] left-0 flex size-[17px] items-center justify-center rounded-full text-[10.5px] leading-none font-semibold transition-colors', on ? (counts(c, p, k) ? 'bg-ink text-inverse' : 'text-ink shadow-[inset_0_0_0_1.5px_var(--ink)]') : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)] group-hover/k:shadow-[inset_0_0_0_1.5px_var(--ink)]')}>
          {on ? at + 1 : ''}
        </span>
        {children}
      </button>
      {/* Its room is kept in a heading, so nothing moves when it comes. */}
      {under ? <span className="flex h-[17px] items-center">{end}</span> : end}
    </span>
  )
}

/** An option's name: who comes first is said by it. Press the name to pick it, the cross to rule it out. `aside`: the note stands beside the name, where the options are rows. */
export function OptionName({ ch, i, aside, children }: { ch: Choosing; i: number; aside?: boolean; children: ReactNode }) {
  const { c, p, r } = ch
  const name = c.options[i].name
  const out = !!p.out?.includes(i)
  const mine = p.mine === i && !out
  const first = r.first.includes(i)
  const note = mine ? 'Your pick' : first ? (r.first.length > 1 ? 'Level' : '1st for you') : out ? 'Ruled out' : ''
  return (
    <span className="group/o flex min-w-0 items-start gap-1">
      <span className={cn('flex min-w-0 flex-1', aside ? 'iui-aside items-baseline gap-x-2' : 'flex-col items-start')}>
        <button type="button" disabled={out} aria-pressed={mine} onClick={() => ch.set({ mine: mine ? null : i })} title={out ? undefined : mine ? 'Press again to leave it to what matters to you' : `Pick ${name} yourself`} className={cn('-mx-1 rounded-[6px] px-1 text-left font-[inherit] text-[length:inherit] text-inherit enabled:hover:bg-hover', aside && 'min-w-0', out && 'line-through decoration-ink-4')}>
          {children}
        </button>
        {/* Its room is kept, so nothing moves when it goes from one to another. */}
        <span className={cn('text-[11.5px] leading-[17px] font-medium whitespace-nowrap', aside ? 'min-w-[66px] flex-1' : 'h-[17px]', out ? 'text-ink-3' : 'text-link')}>{note}</span>
      </span>
      <button
        type="button"
        onClick={() => ch.set({ out: out ? (p.out || []).filter((x) => x !== i) : [...(p.out || []), i], ...(mine ? { mine: null } : {}) })}
        disabled={!out && c.options.length - (p.out?.length || 0) <= 1}
        aria-label={out ? `Bring ${name} back` : `Rule out ${name}`}
        title={out ? 'Bring it back' : 'Rule it out'}
        className="-mt-px flex size-6 shrink-0 items-center justify-center rounded-[6px] text-ink-3 opacity-55 transition-[opacity,background] group-hover/o:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 disabled:invisible"
      >
        {out ? <CornerUpLeft className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
      </button>
    </span>
  )
}

/** One cell. In a row of words that matters, the reader taps the ones that suit them. */
export function OptionCell({ ch, i, k, children }: { ch: Choosing; i: number; k: number; children: ReactNode }) {
  const { c, p, r } = ch
  const q = c.criteria[k]
  if (p.out?.includes(i) || !p.on.includes(k)) return <>{children}</>
  if (q.kind !== 'words') return <span className={cn(r.best[k]?.includes(i) && 'font-semibold text-ink')}>{children}</span>
  if (!q.cells[i]) return <>{children}</>
  const like = p.like?.[k] || []
  const on = like.includes(i)
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={`${q.cells[i]}, suits me`} onClick={() => ch.set({ like: { ...p.like, [k]: on ? like.filter((x) => x !== i) : [...like, i] } })} className="group/c -my-0.5 -ml-1 inline-flex items-start gap-1.5 rounded-[7px] px-1 py-0.5 text-left font-[inherit] text-[length:inherit] text-inherit hover:bg-hover">
      <span aria-hidden className={cn('mt-[0.2em] flex size-[15px] shrink-0 items-center justify-center rounded-[5px]', on ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)] group-hover/c:shadow-[inset_0_0_0_1.5px_var(--ink)]')}>
        {on && <Check className="size-2.5" strokeWidth={3.5} />}
      </span>
      <span className={cn('min-w-0', on && 'font-semibold text-ink')}>{children}</span>
    </button>
  )
}

/**
 * The table while it is being chosen from: the same cells in the same places, each for what it is in the choice.
 * `plain`: makes a cell fit to stand in a button. `styleOf`: how a cell was set; `i` is -1 in the heading.
 */
export function ChooseTable({ ch, keys, head, cells, order, plain = (n) => n, styleOf }: { ch: Choosing; keys: ReturnType<typeof useChooseKeys>; head: ReactNode[]; cells: ReactNode[][]; order: number[]; plain?(n: ReactNode): ReactNode; styleOf?(i: number, j: number): CSSProperties | undefined }) {
  const { c, r } = ch
  const down = c.by === 'column'
  const option = (n: number): number => c.options.findIndex((o) => o.at === n)
  const criterion = (n: number): number => c.criteria.findIndex((q) => q.at === n)
  const cell = (i: number, j: number, inner: ReactNode): ReactNode => {
    const o = option(down ? j : i)
    const k = criterion(down ? i : j)
    if (o >= 0 && (down ? i < 0 : j === c.names)) return <OptionName ch={ch} i={o} aside={!down}>{plain(inner)}</OptionName>
    if (k >= 0 && (down ? j === 0 : i < 0)) return <CriterionName ch={ch} k={k} under={!down}>{plain(inner)}</CriterionName>
    return o >= 0 && k >= 0 ? <OptionCell ch={ch} i={o} k={k}>{c.criteria[k].kind === 'words' ? plain(inner) : inner}</OptionCell> : inner
  }
  const mark = (i: number, j: number): { 'data-lead'?: true; 'data-out'?: true } => {
    const o = option(down ? j : i)
    return o < 0 ? {} : ch.p.out?.includes(o) ? { 'data-out': true } : o === ch.chosen || (ch.chosen == null && r.first.includes(o)) ? { 'data-lead': true } : {}
  }
  return (
    <div
      ref={keys.ref}
      role="group"
      aria-label="Choosing from this table. Press what matters to you, most important first"
      className="iui-choose group/t relative my-[0.9em] max-w-full"
      data-by={c.by}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        keys.close()
      }}
    >
      <table>
        <thead>
          <tr>
            {head.map((h, j) => (
              <th key={j} style={down && j > 0 ? styleOf?.(-1, j) : undefined} {...(down ? mark(-1, j) : {})}>
                {cell(-1, j, h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {order.map((i) => (
            <tr key={i}>
              {cells[i].map((d, j) => (
                <td key={j} style={styleOf?.(i, j)} {...mark(i, j)}>
                  {cell(i, j, d)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ChooseFoot ch={ch} onClose={keys.close} />
    </div>
  )
}

const list = (l: string[], and = 'and'): string => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${and} ${l[l.length - 1]}` : l[0] || '')

/** Under the table: who comes first and why, what would change that, and the one thing to do next. */
export function ChooseFoot({ ch, onClose }: { ch: Choosing; onClose(): void }) {
  const { c, p, r, chosen, passage } = ch
  const name = (i: number): string => c.options[i].name
  const crit = (k: number): string => c.criteria[k].name
  const lead = r.first.length === 1 ? r.first[0] : null
  const waiting = p.on.find((k) => !counts(c, p, k))
  const change = lead != null && p.mine == null ? whatWouldChange(c, p) : null
  const settle = r.counted.length && r.first.length !== 1 ? whatSettles(c, p) : null
  const alone = c.options.length - (p.out?.length || 0) === 1
  const lacking = r.order.filter((i) => r.missing[i].length)
  const taken = takenAs(c, r)

  let said: ReactNode
  if (waiting != null) {
    const q = c.criteria[waiting]
    said = q.kind === 'words' ? <>{q.odd ? `${q.odd}. ` : ''}Tap what suits you under <b className="font-semibold text-ink">{q.name}</b>.</> : <>Which is better for <b className="font-semibold text-ink">{q.name}</b>: {q.ends[0]} or {q.ends[1]}?</>
  } else if (!r.counted.length) said = alone ? <><b className="font-semibold text-ink">{name(r.order[0])}</b> is the only one left.</> : <>What matters to you? Tap it in the table, most important first.</>
  else if (lead != null) said = <><b className="font-semibold text-ink">{name(lead)}</b> comes first for you{alone ? ', as the only one left' : (() => { const w = whyFirst(c, r, lead); return w ? `: ${w}` : '' })()}.</>
  else if (r.first.length) said = <><b className="font-semibold text-ink">{list(r.first.map(name))}</b> are level on what you picked.</>
  else if (lacking.length === r.order.length) said = <>None of them has an entry for everything you picked.</>
  else said = <>They are all level on what you picked.</>

  const more: ReactNode[] = []
  if (chosen != null && p.mine != null && chosen !== lead) more.push(<span key="mine">You picked {name(chosen)} yourself.</span>)
  if (r.maybe.length) more.push(<span key="maybe">{list(r.maybe.map(name), 'or')} could be first too: the ranges overlap.</span>)
  if (taken) more.push(<span key="taken">{taken}.</span>)
  if (r.counted.length && lacking.length && lacking.length < r.order.length) more.push(<span key="gap">{lacking.slice(0, 2).map((i) => `Nothing is given for ${name(i)} on ${list(r.missing[i].map(crit))}`).join('. ')}, so {lacking.length > 1 ? 'they stay' : 'it stays'} behind.</span>)
  if (waiting == null && change)
    more.push(
      <span key="change">
        {name(change.to)} would lead if {crit(change.k)} mattered most. <Do onClick={() => ch.set(putFirst(p, change.k))}>Try it</Do>
      </span>,
    )
  else if (waiting == null && settle != null)
    more.push(
      <span key="settle">
        {crit(settle)} would settle it. <Do onClick={() => ch.toggle(settle)}>Add it</Do>
      </span>,
    )
  else if (waiting == null && lead != null && r.counted.length > 0 && !r.maybe.length && !alone && c.criteria.some((q, k) => !p.on.includes(k) && q.kind !== 'words') && p.mine == null) more.push(<span key="firm">No other single row would change that.</span>)

  const go = chosen != null ? choiceText(c, p, chosen) : ''
  const doubt = r.counted.length ? doubtText(c, p) : ''
  const asking = passage.there && passage.said === doubt
  // With the question or another option in the message, the button says what it will put there instead.
  const about = chosen != null && passage.said.startsWith(go.slice(0, go.indexOf(name(chosen)) + name(chosen).length + 1))
  return (
    <div data-choose-foot className="flex flex-wrap items-start gap-x-5 gap-y-2 pt-2.5 text-[13px] leading-[1.5]">
      <div className="min-w-[min(100%,260px)] flex-1 text-ink-2" aria-live="polite">
        <div>{said}</div>
        {more.length > 0 && <div className="mt-0.5 space-y-0.5 text-[12.5px] text-ink-3">{more.map((m, i) => <div key={i}>{m}</div>)}</div>}
        {!r.counted.length && waiting == null && !alone && <div className="mt-0.5 text-[12.5px] text-ink-3">Or press a name to pick it yourself.</div>}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-3.5 pt-px">
        <Do quiet onClick={onClose}>Close</Do>
        {doubt && (
          <Do onClick={() => (asking ? passage.take() : passage.put(doubt))} title={asking ? 'Press again to take it out' : 'Puts the question in your message. You send it.'}>
            {asking ? 'Asked in your message' : lead != null ? 'What speaks against it?' : 'Ask which one'}
          </Do>
        )}
        {chosen != null && (
          <PutIn passage={about ? passage : { ...passage, there: false }} text={go}>
            {`Go with ${name(chosen).length > 24 ? 'this one' : name(chosen)}`}
          </PutIn>
        )}
      </div>
    </div>
  )
}

/** The way in, under a table that holds options. What was chosen before is said there. */
export function ChooseStart({ ch, onOpen }: { ch: Choosing; onOpen(): void }) {
  const { c, p, chosen, passage } = ch
  const begun = p.on.length > 0 || p.mine != null || !!p.out?.length
  return (
    <button type="button" data-choose onClick={onOpen} className="mt-1.5 -ml-1.5 flex min-h-7 max-w-full items-center gap-1.5 rounded-[8px] px-1.5 py-0.5 text-left text-[12.5px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink">
      <Scale className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden />
      <span>{!begun ? 'Help me choose' : chosen == null ? 'Go on choosing' : `${passage.sent && passage.said.includes(c.options[chosen].name) ? 'You went with' : p.mine != null ? 'Your pick:' : 'First for you:'} ${c.options[chosen].name}`}</span>
    </button>
  )
}

/** Whether the words around a table are about choosing: then the way in is there to see, and not only when the table is pointed at. */
export function useAboutChoosing(test: (text: string) => boolean, from: number, to: number, on: boolean): boolean {
  const { text } = useContext(WholeText)
  const asked = useAskedBefore(on)
  // Not what stands in code or in a live answer: those are not words to the reader.
  return on && (test((text.slice(0, from) + ' ' + text.slice(to)).replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1|(?![\s\S]))/gm, ' ')) || test(asked))
}

/** Escape in the table closes the choosing, and the keyboard goes on where it was before. */
export function useChooseKeys(ch: Choosing | null): { ref: React.RefObject<HTMLDivElement | null>; open(): void; close(): void } {
  const ref = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  const open = !!ch?.open
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    ref.current?.querySelector<HTMLElement>(open ? '[data-criterion]' : '[data-choose]')?.focus({ preventScroll: true })
  }, [open])
  return {
    ref,
    open: () => ((moved.current = true), ch?.set({ open: true })),
    close: () => ((moved.current = true), ch?.set({ open: false })),
  }
}
