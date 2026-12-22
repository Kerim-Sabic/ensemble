// Blocks that answer the agent: choices and form. They send only on a real click (or Enter in the form), as
// an ordinary message from the user, then show what was sent. What was typed is kept through a restart, and an
// answer can be changed after it was sent: only what changed goes out, again on a click.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Check, CornerDownLeft, Send } from 'lucide-react'
import type { ChoicesBlock, FormBlock, FormField } from '@shared/iui'
import { cn } from '@/lib/util'
import { Button, Spinner, inputClass } from '../ui'
import { useWidth } from './Chart'
import { Do, Foot, Sheet, useAnswer, useKeepKey, useKept, Writing } from './kit'

const SentNote = ({ name }: { name?: string }): ReactNode => (
  <span className="inline-flex items-center gap-1.5 text-ink-2" role="status">
    <Check className="size-3.5 shrink-0 text-ok" strokeWidth={2.6} aria-hidden />
    Sent{name ? ` to ${name}` : ''}
  </span>
)

const StillWriting = ({ kind }: { kind: string }): ReactNode => (
  <Foot>
    <span role="status">
      <Writing kind={kind} />
    </span>
  </Foot>
)

// ───────────── choices ─────────────

type Chosen = { sent: string[] | null; again?: boolean }

export function Choices({ block, source, arriving }: { block: ChoicesBlock; source: string; arriving?: boolean }) {
  const { send, name } = useAnswer()
  const [kept, setKept] = useKept<Chosen>(useKeepKey('choices', source), { sent: null })
  const sent = kept.sent
  const locked = !!sent && !kept.again
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const go = async (labels: string[]): Promise<void> => {
    if (!labels.length || locked || busy || arriving) return
    // The same answer again says nothing new.
    if (sent && sent.join() === labels.join()) return setKept({ sent })
    setBusy(true)
    setKept({ sent: labels })
    const ok = await send(sent ? `Changed my choice: ${labels.join(', ')}, not ${sent.join(', ')}` : `Chose: ${labels.join(', ')}`)
    setBusy(false)
    if (!ok) setKept(sent ? { sent, again: true } : { sent: null })
  }
  const chosen = locked ? sent! : block.multiple ? picked : sent || []
  return (
    <Sheet title={block.prompt} label="Choices">
      <div role={block.multiple ? 'group' : 'radiogroup'} aria-label={block.prompt || 'Choices'}>
        {block.options.map((o) => {
          const on = chosen.includes(o.label)
          return (
            <button
              key={o.label}
              type="button"
              role={block.multiple ? 'checkbox' : 'radio'}
              aria-checked={on}
              disabled={locked || busy || arriving}
              onClick={() => (block.multiple ? setPicked((p) => (p.includes(o.label) ? p.filter((x) => x !== o.label) : [...p, o.label])) : void go([o.label]))}
              className={cn(
                'group/o relative -mx-2 flex w-[calc(100%+16px)] items-start gap-3 rounded-[8px] border-t border-line px-2 py-2.5 text-left transition-[background,opacity] first:border-t-0 disabled:cursor-default',
                'enabled:hover:bg-hover',
                locked && !on && 'opacity-45',
              )}
            >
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
                <span className="block text-[14px] leading-snug font-medium break-words text-ink">{o.label}</span>
                {o.detail && <span className="mt-0.5 block text-[13px] leading-snug text-ink-3">{o.detail}</span>}
              </span>
              {!block.multiple && !locked && !arriving && !busy && (
                <span className="mt-px flex shrink-0 items-center gap-1.5 text-[12px] text-ink-3 opacity-0 transition-opacity group-hover/o:opacity-100 group-focus-visible/o:opacity-100" aria-hidden>
                  Send <CornerDownLeft className="size-3.5" />
                </span>
              )}
              {busy && on && <Spinner />}
            </button>
          )
        })}
      </div>
      {arriving ? (
        <StillWriting kind="choices" />
      ) : locked ? (
        <Foot action={!busy && <Do onClick={() => (setPicked(sent!), setKept({ sent, again: true }))}>Change</Do>}>
          <SentNote name={name} />
        </Foot>
      ) : block.multiple || kept.again ? (
        <Foot
          action={
            <span className="flex items-center gap-3">
              {kept.again && <Do onClick={() => setKept({ sent })}>Keep it</Do>}
              {block.multiple && (
                <Button size="sm" variant="primary" disabled={!picked.length || busy} onClick={() => void go(picked)}>
                  <Send className="size-3.5" />
                  {kept.again ? 'Send the change' : 'Send'}
                </Button>
              )}
            </span>
          }
        >
          {kept.again ? 'Choose again to send the change' : picked.length ? `${picked.length} picked` : 'Pick any that apply'}
        </Foot>
      ) : null}
    </Sheet>
  )
}

// ───────────── form ─────────────

type Values = Record<string, string | boolean>

function initial(fields: FormField[]): Values {
  const v: Values = {}
  for (const f of fields) {
    if (f.type === 'checkbox') v[f.name] = f.default === true || f.default === 'true'
    else if (f.type === 'range') v[f.name] = String(f.default ?? f.min ?? 0)
    else if (f.type === 'select') v[f.name] = f.default != null ? String(f.default) : ''
    else v[f.name] = f.default != null ? String(f.default) : ''
  }
  return v
}

function problem(f: FormField, v: string | boolean): string | null {
  if (f.type === 'checkbox') return f.required && !v ? 'Needs to be ticked' : null
  const s = String(v ?? '').trim()
  if (!s) return f.required ? 'Needed' : null
  if (f.type === 'number' || f.type === 'range') {
    const n = Number(s)
    if (!Number.isFinite(n)) return 'Should be a number'
    if (f.min != null && n < f.min) return `At least ${f.min}`
    if (f.max != null && n > f.max) return `At most ${f.max}`
  }
  if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'Should be a date'
  return null
}

function shown(f: FormField, v: string | boolean): string {
  if (f.type === 'checkbox') return v ? 'yes' : 'no'
  const s = String(v ?? '').trim()
  if (f.type === 'select') return f.options?.find((o) => o.value === s)?.label || s
  return s
}

/** The answers, worded for a person: short ones on one line, longer ones as a list. */
export function answersText(fields: FormField[], values: Values): string {
  const parts = fields.map((f) => ({ label: f.label, value: shown(f, values[f.name]) })).filter((p) => p.value !== '')
  if (!parts.length) return 'Answers: (none)'
  const short = parts.length <= 4 && parts.every((p) => p.value.length <= 40 && !p.value.includes('\n') && p.label.length <= 30)
  if (short) return `Answers: ${parts.map((p) => `${p.label.replace(/[:?]\s*$/, '')} ${p.value}`).join(', ')}`
  return `Answers:\n${parts.map((p) => `- ${p.label.replace(/[:?]\s*$/, '')}: ${p.value.includes('\n') ? `\n  ${p.value.replace(/\n/g, '\n  ')}` : p.value}`).join('\n')}`
}

/** What changed since the answers were sent, for a person: the new answer and the one it replaces. */
export function changesText(fields: FormField[], was: Values, now: Values): string {
  const parts = fields
    .filter((f) => shown(f, was[f.name]) !== shown(f, now[f.name]))
    .map((f) => {
      const label = f.label.replace(/[:?]\s*$/, '')
      const to = shown(f, now[f.name])
      const from = shown(f, was[f.name])
      return `${label}: ${to || 'no answer'}${from ? ` (was ${from.length > 60 ? `${from.slice(0, 60)}…` : from})` : ''}`
    })
  if (!parts.length) return ''
  return parts.length === 1 && !parts[0].includes('\n') ? `Changed answer. ${parts[0]}` : `Changed answers:\n${parts.map((p) => `- ${p.replace(/\n/g, '\n  ')}`).join('\n')}`
}

/** A short list is shown whole, so picking takes one click and nothing is hidden. */
const chips = (f: FormField): boolean => f.type === 'select' && !!f.options && f.options.length <= 5 && f.options.every((o) => o.label.length <= 28) && f.options.reduce((t, o) => t + o.label.length, 0) <= 84

const day = (v: string): string => {
  const d = new Date(`${v}T12:00:00`)
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

type FormState = { typed?: Values; sent?: Values; editing?: boolean }

/** Which field had the cursor, so a form drawn again while someone types (the reply around it finished) gives it back. */
let cursor: { key: string; field: string; at: number } | null = null

export function Form({ block, source, arriving }: { block: FormBlock; source: string; arriving?: boolean }) {
  const { send, name } = useAnswer()
  const id = useId()
  const key = useKeepKey('form', source)
  const [ref, width] = useWidth<HTMLDivElement>()
  const [state, setState] = useKept<FormState>(key, {})
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const start = initial(block.fields)
  const sent = state.sent
  const locked = !!sent && !state.editing
  // Answers kept from before are laid over the form's own defaults, so a field they do not know still has one.
  const values: Values = { ...start, ...(state.typed || sent || {}) }
  const problems = Object.fromEntries(block.fields.map((f) => [f.name, problem(f, values[f.name])]))
  const open = block.fields.filter((f) => problems[f.name])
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
    if (sent && !changed) return setState({ sent })
    setBusy(true)
    setState({ sent: values })
    const ok = await send(sent ? changed : answersText(block.fields, values))
    setBusy(false)
    if (!ok) setState(sent ? { sent, typed: values, editing: true } : { typed: values })
    else setTried(false)
  }
  const set = (k: string, v: string | boolean): void => {
    cursor = { key, field: k, at: Date.now() }
    setState((p) => ({ ...p, typed: { ...start, ...(p.typed || p.sent || {}), [k]: v } }))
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
      <form ref={ref as never} onSubmit={(e) => void submit(e)} noValidate>
        <fieldset disabled={busy || arriving} className="m-0 block min-w-0 border-0 p-0">
          {block.fields.map((f) => {
            const fid = `${id}-${f.name}`
            const err = tried && !locked ? problems[f.name] : null
            const describedBy = [f.hint && `${fid}-h`, err && `${fid}-e`].filter(Boolean).join(' ') || undefined
            const said = shown(f, (sent || values)[f.name])
            const tick = f.type === 'checkbox' && !side && !locked
            return (
              <div key={f.name} className={cn('grid min-w-0 gap-x-6 border-t border-line first:border-t-0', locked ? 'py-2' : 'py-2.5', !side && 'gap-y-1')} style={{ gridTemplateColumns: side ? 'minmax(0, 0.62fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
                {!tick && (
                  <label id={`${fid}-l`} htmlFor={locked || chips(f) ? undefined : fid} className={cn('min-w-0 text-[13.5px] leading-snug text-ink-2', side && !locked && 'pt-[8px]')}>
                    {f.label}
                    {optional && !f.required && !locked && <span className="text-ink-3"> (optional)</span>}
                  </label>
                )}
                <div className="min-w-0">
                  {locked ? (
                    <div className={cn('text-[13.5px] leading-snug font-medium break-words whitespace-pre-wrap', said ? 'text-ink' : 'text-ink-3')}>{said ? (f.type === 'date' ? day(said) : f.type === 'checkbox' ? (said === 'yes' ? 'Yes' : 'No') : said) : 'Not answered'}</div>
                  ) : (
                    control(f, fid, describedBy, err)
                  )}
                  {f.hint && !locked && (
                    <div id={`${fid}-h`} className="mt-1 text-[12px] leading-snug text-ink-3">
                      {f.hint}
                    </div>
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
          <Foot action={!busy && <Do onClick={() => setState({ sent, typed: sent, editing: true })}>Change answers</Do>}>
            <SentNote name={name} />
          </Foot>
        ) : (
          <Foot
            className="mt-1"
            action={
              <span className="flex items-center gap-3.5">
                {sent && <Do onClick={() => (setTried(false), setState({ sent }))}>Keep as sent</Do>}
                <Button type="submit" size="sm" variant="primary" disabled={busy || (!!sent && !changed)}>
                  {busy ? <Spinner className="text-inverse" /> : <Send className="size-3.5" />}
                  {sent ? 'Send the change' : block.submit}
                </Button>
              </span>
            }
          >
            {tried && open.length ? `${open.length === 1 ? 'One answer still needs' : `${open.length} answers still need`} you` : sent ? 'Only what you change is sent' : state.typed ? `Kept here until you send it${name ? ` to ${name}` : ''}` : name ? `Goes to ${name}` : ''}
          </Foot>
        )}
      </form>
    </Sheet>
  )
}
