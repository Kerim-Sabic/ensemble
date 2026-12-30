// Blocks that answer the agent: choices and form. They send only with their Send button (or Enter in the form), as
// an ordinary message from the user, then show what was sent. What was typed is kept through a restart, and an
// answer can be changed after it was sent: only what changed goes out, again on a click.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Send } from 'lucide-react'
import type { ChoicesBlock, FormBlock, FormField } from '@shared/iui'
import { answersText, changesText, formProblem, formShown, formStart, type FormValues } from '@shared/iui-live'
import { cn } from '@/lib/util'
import { Button, Spinner, inputClass } from '../ui'
import { useWidth } from './Chart'
import { tooLong } from './keep'
import { Do, Foot, SentTo, Sheet, useAnswer, useKeepKey, useKept, Writing } from './kit'

const StillWriting = ({ kind }: { kind: string }): ReactNode => (
  <Foot>
    <span role="status">
      <Writing kind={kind} />
    </span>
  </Foot>
)

// ───────────── choices ─────────────

/** `picked`: chosen but not sent yet. */
type Chosen = { sent: string[] | null; again?: boolean; picked?: string[] }

export function Choices({ block, source, arriving }: { block: ChoicesBlock; source: string; arriving?: boolean }) {
  const { send, to, name } = useAnswer()
  const [kept, setKept] = useKept<Chosen>(useKeepKey('choices', source), { sent: null })
  const sent = kept.sent
  const locked = !!sent && !kept.again
  const picked = kept.picked || []
  const [busy, setBusy] = useState(false)
  const pick = (label: string): void =>
    setKept((k) => {
      const was = k.picked || []
      return { ...k, picked: !block.multiple ? [label] : was.includes(label) ? was.filter((x) => x !== label) : [...was, label] }
    })
  const go = async (labels: string[]): Promise<void> => {
    if (!labels.length || locked || busy || arriving) return
    // The same answer again says nothing new.
    if (sent && sent.join() === labels.join()) return setKept({ sent })
    setBusy(true)
    setKept({ sent: labels })
    const ok = await send(sent ? `Changed my choice: ${labels.join(', ')}, not ${sent.join(', ')}` : `Chose: ${labels.join(', ')}`)
    setBusy(false)
    if (!ok) setKept(sent ? { sent, again: true, picked: labels } : { sent: null, picked: labels })
  }
  const chosen = locked ? sent! : picked
  return (
    <Sheet title={block.prompt} label="Choices">
      <div role={block.multiple ? 'group' : 'radiogroup'} aria-label={block.prompt || 'Choices'}>
        {block.options.map((o, i) => {
          const on = chosen.includes(o.label)
          const reach = block.multiple || (chosen.length ? on : i === 0)
          return (
            <button
              key={o.label}
              type="button"
              role={block.multiple ? 'checkbox' : 'radio'}
              aria-checked={on}
              tabIndex={reach ? 0 : -1}
              disabled={locked || busy || arriving}
              // A click, Space or an arrow only picks. Nothing leaves before Send.
              onClick={() => pick(o.label)}
              onKeyDown={(e) => {
                const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
                if (!d) return
                e.preventDefault()
                const to = (i + d + block.options.length) % block.options.length
                if (!block.multiple) pick(block.options[to].label)
                ;(e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus()
              }}
              className={cn(
                'group/o relative -mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-[8px] px-2 py-2.5 text-left transition-[background,opacity] disabled:cursor-default',
                'enabled:hover:bg-hover',
                locked && !on && 'opacity-45',
              )}
            >
              {i > 0 && <span className="absolute inset-x-2 top-0 h-px bg-line" aria-hidden />}
              <span
                aria-hidden
                className={cn(
                  'mt-[2px] flex size-4 shrink-0 items-center justify-center transition-colors',
                  block.multiple ? 'rounded-[5px]' : 'rounded-full',
                  on ? 'bg-ink' : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)] group-enabled/o:group-hover/o:shadow-[inset_0_0_0_1.5px_var(--ink)]',
                )}
              >
                {on && <Check className="size-2.5 text-inverse" strokeWidth={3.5} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] leading-snug font-medium [overflow-wrap:anywhere] text-ink">{o.label}</span>
                {o.detail && <span className="mt-0.5 block text-[13px] leading-snug text-ink-3">{o.detail}</span>}
              </span>
              {busy && on && <Spinner />}
            </button>
          )
        })}
      </div>
      {arriving ? (
        <StillWriting kind="choices" />
      ) : locked ? (
        <Foot action={!busy && <Do onClick={() => setKept({ sent, again: true, picked: sent! })}>Change</Do>}>
          <SentTo to={to} name={name} />
        </Foot>
      ) : (
        <Foot
          action={
            <span className="flex items-center gap-3">
              {kept.again && <Do onClick={() => setKept({ sent })}>Keep it</Do>}
              <Button size="sm" variant="primary" disabled={!picked.length || busy} onClick={() => void go(picked)}>
                <Send className="size-3.5" />
                {kept.again ? 'Send the change' : 'Send'}
              </Button>
            </span>
          }
        >
          {!picked.length ? (block.multiple ? 'Pick any that apply, then send' : 'Pick one, then send') : block.multiple && picked.length > 1 ? `${picked.length} picked` : name ? `Goes to ${name}` : 'Picked, not sent yet'}
        </Foot>
      )}
    </Sheet>
  )
}

// ───────────── form ─────────────

/** A short list is shown whole, so picking takes one click and nothing is hidden. */
const chips = (f: FormField): boolean => f.type === 'select' && !!f.options && f.options.length <= 5 && f.options.every((o) => o.label.length <= 28) && f.options.reduce((t, o) => t + o.label.length, 0) <= 84

const day = (v: string): string => {
  const d = new Date(`${v}T12:00:00`)
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

/** `tooLong`: the fields whose answers were too long to be kept through a restart (keep.ts). */
type FormState = { typed?: FormValues; sent?: FormValues; editing?: boolean; tooLong?: string[] }

/** Which field had the cursor, so a form drawn again while someone types (the reply around it finished) gives it back. */
let cursor: { key: string; field: string; at: number } | null = null

export function Form({ block, source, arriving }: { block: FormBlock; source: string; arriving?: boolean }) {
  const { send, to, name } = useAnswer()
  const id = useId()
  const key = useKeepKey('form', source)
  const [ref, width] = useWidth<HTMLDivElement>()
  const [state, setState] = useKept<FormState>(key, {})
  const [tried, setTried] = useState(false)
  // Fields that were filled in and left: what does not fit in them is said then, not only when the form is sent.
  const [left, setLeft] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const start = formStart(block.fields)
  const sent = state.sent
  const locked = !!sent && !state.editing
  const lost = state.tooLong || []
  // What the storage has no room for would be gone after a restart: said while it can still be helped.
  const long = tooLong(state).filter((n) => !lost.includes(n))
  // Answers kept from before are laid over the form's own defaults, so a field they do not know still has one.
  const values: FormValues = { ...start, ...(state.typed || sent || {}) }
  const problems = Object.fromEntries(block.fields.map((f) => [f.name, formProblem(f, values[f.name])]))
  const open = block.fields.filter((f) => problems[f.name])
  const blank = (f: FormField): boolean => (f.type === 'checkbox' ? !values[f.name] : !String(values[f.name] ?? '').trim())
  const needed = open.filter(blank)
  const goTo = (f: FormField): void => {
    const el = document.getElementById(`${id}-${f.name}`)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'nearest' })
  }
  const changed = sent ? changesText(block.fields, sent, values) : ''
  const optional = block.fields.some((f) => f.required)
  const side = width >= 520

  const mounted = useRef(false)
  useEffect(() => {
    if (mounted.current) return
    mounted.current = true
    if (cursor?.key === key && Date.now() - cursor.at < 4000 && document.activeElement === document.body) document.getElementById(`${id}-${cursor.field}`)?.focus({ preventScroll: true })
  }, [id, key])

  const submit = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if (locked || busy || arriving) return
    setTried(true)
    if (open.length) {
      document.getElementById(`${id}-${open[0].name}`)?.focus()
      return
    }
    if (sent && !changed) return setState({ sent, tooLong: state.tooLong })
    setBusy(true)
    setState({ sent: values })
    const ok = await send(sent ? changed : answersText(block.fields, values))
    setBusy(false)
    if (!ok) setState(sent ? { sent, typed: values, editing: true } : { typed: values })
    else setTried(false)
  }
  const set = (k: string, v: string | boolean): void => {
    cursor = { key, field: k, at: Date.now() }
    setState((p) => ({ ...p, typed: { ...start, ...(p.typed || p.sent || {}), [k]: v }, tooLong: p.tooLong?.filter((n) => n !== k) }))
  }
  // While an answer is still needed, Enter goes on to it. With all of them given it sends, as in any form.
  const onEnter = (e: KeyboardEvent<HTMLFormElement>): void => {
    const at = e.target as HTMLElement
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing || !(at instanceof HTMLInputElement) || !open.length || locked) return
    const here = block.fields.findIndex((f) => at.id === `${id}-${f.name}`)
    const next = open.find((f) => block.fields.indexOf(f) > here) || open[0]
    e.preventDefault()
    if (block.fields.indexOf(next) === here) return setLeft((l) => [...l, next.name])
    goTo(next)
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void submit()
    }
  }

  const control = (f: FormField, fid: string, describedBy: string | undefined, err: string | null): ReactNode => {
    const v = values[f.name]
    const ring = err ? '!shadow-[inset_0_0_0_1.25px_var(--bad)]' : ''
    const aria = { 'aria-describedby': describedBy, 'aria-invalid': !!err, 'aria-required': f.required }
    if (f.type === 'checkbox')
      return (
        <label htmlFor={fid} className="flex cursor-pointer items-start gap-2.5 py-[7px]">
          <input id={fid} type="checkbox" checked={!!v} onChange={(e) => set(f.name, e.target.checked)} className="peer sr-only" {...aria} />
          <span aria-hidden className={cn('mt-[2px] flex size-4 shrink-0 items-center justify-center rounded-[5px] transition-colors peer-focus-visible:shadow-[0_0_0_3px_color-mix(in_oklab,var(--link)_35%,transparent)]', v ? 'bg-ink text-inverse' : err ? 'shadow-[inset_0_0_0_1.25px_var(--bad)]' : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)]')}>
            {v && <Check className="size-3" strokeWidth={3} />}
          </span>
          <span className="text-[13.5px] leading-snug text-ink">{side ? 'Yes' : f.label}</span>
        </label>
      )
    if (chips(f))
      return (
        <div role="radiogroup" aria-labelledby={`${fid}-l`} aria-describedby={describedBy} className="flex flex-wrap gap-1.5 py-[3px]">
          {f.options!.map((o, i) => {
            const on = v === o.value
            const reach = v ? on : i === 0
            return (
              <button
                key={o.value}
                id={reach ? fid : undefined}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={reach ? 0 : -1}
                onClick={() => set(f.name, on && !f.required ? '' : o.value)}
                onKeyDown={(e) => {
                  const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
                  if (!d) return
                  e.preventDefault()
                  const list = f.options!
                  const to = (i + d + list.length) % list.length
                  set(f.name, list[to].value)
                  ;(e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus()
                }}
                className={cn('min-h-[30px] rounded-[8px] px-3 py-1 text-[13px] font-medium transition-colors', on ? 'bg-ink text-inverse' : cn('text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink', ring))}
              >
                {o.label}
              </button>
            )
          })}
        </div>
      )
    if (f.type === 'textarea')
      return <textarea id={fid} value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} onKeyDown={onKey} rows={2} placeholder={f.placeholder} {...aria} className={cn(inputClass, 'block h-auto min-h-[60px] resize-y py-2 leading-snug', ring)} />
    if (f.type === 'select')
      return (
        <select id={fid} value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} {...aria} className={cn(inputClass, ring, !v && 'text-ink-3')}>
          {!f.default && <option value="">Choose…</option>}
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )
    if (f.type === 'range')
      return (
        <div className="flex h-9 items-center gap-3">
          <input id={fid} type="range" className="iui-range" min={f.min ?? 0} max={f.max ?? 100} step={f.step ?? 1} value={String(v)} onChange={(e) => set(f.name, e.target.value)} style={{ ['--fill' as string]: `${((Number(v) - (f.min ?? 0)) / ((f.max ?? 100) - (f.min ?? 0) || 1)) * 100}%` }} aria-describedby={describedBy} />
          <span className="tabular min-w-8 text-right text-[13.5px] font-semibold text-ink">{String(v)}</span>
        </div>
      )
    return (
      <input
        id={fid}
        type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
        inputMode={f.type === 'number' ? 'decimal' : undefined}
        min={f.min}
        max={f.max}
        step={f.step ?? (f.type === 'number' ? 'any' : undefined)}
        value={String(v ?? '')}
        onChange={(e) => set(f.name, e.target.value)}
        placeholder={f.placeholder}
        {...aria}
        className={cn(inputClass, ring, (f.type === 'number' || f.type === 'date') && 'tabular max-w-[190px]')}
      />
    )
  }

  return (
    <Sheet title={block.title} label="Form">
      <form ref={ref as never} onSubmit={(e) => void submit(e)} onKeyDown={onEnter} noValidate>
        <fieldset disabled={busy || arriving} className="m-0 block min-w-0 border-0 p-0">
          {block.fields.map((f) => {
            const fid = `${id}-${f.name}`
            const err = !locked && (tried || (left.includes(f.name) && !blank(f))) ? problems[f.name] : null
            // What fits is said beforehand, where the form itself does not explain the field, and once: not next to what is wrong.
            const hint = f.hint || (!err && f.type === 'number' && f.min != null && f.max != null ? `${f.min} to ${f.max}` : undefined)
            const describedBy = [hint && `${fid}-h`, err && `${fid}-e`].filter(Boolean).join(' ') || undefined
            const said = formShown(f, (sent || values)[f.name])
            const tick = f.type === 'checkbox' && !side && !locked
            return (
              <div key={f.name} className={cn('grid min-w-0 gap-x-6 border-t border-line first:border-t-0', locked ? 'py-2' : 'py-2.5', !side && 'gap-y-1')} style={{ gridTemplateColumns: side ? 'minmax(0, 0.62fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
                {!tick && (
                  <label id={`${fid}-l`} htmlFor={locked || chips(f) ? undefined : fid} className={cn('min-w-0 text-[13.5px] leading-snug text-ink-2', side && !locked && 'pt-[8px]')}>
                    {f.label}
                    {optional && !f.required && !locked && <span className="text-ink-3"> (optional)</span>}
                  </label>
                )}
                <div className="min-w-0" onBlur={() => !locked && problems[f.name] && !blank(f) && setLeft((l) => (l.includes(f.name) ? l : [...l, f.name]))}>
                  {locked ? (
                    <div className={cn('text-[13.5px] leading-snug font-medium break-words whitespace-pre-wrap', said ? 'text-ink' : 'text-ink-3')}>{said ? (f.type === 'date' ? day(said) : f.type === 'checkbox' ? (said === 'yes' ? 'Yes' : 'No') : said) : lost.includes(f.name) ? 'Too long to keep here. All of it is in the message you sent.' : 'Not answered'}</div>
                  ) : (
                    control(f, fid, describedBy, err)
                  )}
                  {hint && !locked && (
                    <div id={`${fid}-h`} className="mt-1 text-[12px] leading-snug text-ink-3">
                      {hint}
                    </div>
                  )}
                  {!locked && lost.includes(f.name) && (
                    <div className="mt-1 text-[12px] leading-snug text-warn">What you wrote here was too long to keep. Write or paste it again.</div>
                  )}
                  {err && (
                    <div id={`${fid}-e`} className="mt-1 text-[12px] text-bad" role="alert">
                      {err}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </fieldset>
        {arriving ? (
          <StillWriting kind="form" />
        ) : locked ? (
          <Foot action={!busy && <Do onClick={() => setState({ sent, typed: sent, editing: true, tooLong: state.tooLong })}>Change answers</Do>}>
            <SentTo to={to} name={name} />
          </Foot>
        ) : (
          <Foot
            className="mt-1"
            action={
              <span className="flex items-center gap-3.5">
                {sent && <Do onClick={() => (setTried(false), setState({ sent, tooLong: state.tooLong }))}>Keep as sent</Do>}
                <Button type="submit" size="sm" variant="primary" disabled={busy || (!!sent && !changed)}>
                  {busy ? <Spinner className="text-inverse" /> : <Send className="size-3.5" />}
                  {sent ? 'Send the change' : block.submit}
                </Button>
              </span>
            }
          >
            {needed.length && (tried || state.typed) ? (
              needed.length > 3 ? (
                <>
                  {needed.length} answers are still needed. <Do onClick={() => goTo(needed[0])}>Go to the first</Do>
                </>
              ) : (
                <span className="flex flex-wrap items-center gap-x-3">
                  Still needed:
                  {needed.map((f) => (
                    <Do key={f.name} onClick={() => goTo(f)}>
                      {f.label}
                    </Do>
                  ))}
                </span>
              )
            ) : open.length && (tried || open.some((f) => left.includes(f.name))) ? (
              <>
                {open[0].label}: {problems[open[0].name]!.replace(/^./, (x) => x.toLowerCase())}. <Do onClick={() => goTo(open[0])}>Go there</Do>
              </>
            ) : sent ? 'Only what you change is sent' : state.typed ? `Kept here until you send it${name ? ` to ${name}` : ''}${long.length ? `, except ${long.map((n) => `“${block.fields.find((f) => f.name === n)?.label || n}”`).join(' and ')}: too long to keep if you close the app` : ''}` : name ? `Goes to ${name}` : ''}
          </Foot>
        )}
      </form>
    </Sheet>
  )
}
