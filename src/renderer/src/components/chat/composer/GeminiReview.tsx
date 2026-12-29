import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import type { Account, Attachment } from '@shared/types'
import { baseOf } from '@shared/types'
import type { ConnectorView } from '@shared/connectors'
import {
  MAX_REVIEW_QUESTION, MAX_REVIEW_SOURCES, reviewClock, reviewSources, reviewTime, validReviewQuestion, validReviewRange, withReviewRange,
  type GeminiReview, type ReviewFocus, type ReviewRange, type ReviewSource,
} from '@shared/gemini-review'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { GeminiMark } from '../../Accounts'
import { Button, Modal } from '../../ui'

/** Why a source cannot go to Gemini on this message, or '' when it can. */
type Why = '' | 'browser' | 'taken'

export interface GeminiReviewState {
  sources: ReviewSource[]
  /** The Gemini media review connector this account may use, set up, on and checked. */
  connector?: ConnectorView
  /** A Gemini media review connector exists at all (so the hint points at fixing it, not adding it). */
  configured: boolean
  /** Sources picked for this message: exact keys, valid for this box, account and connector only. */
  picked: string[]
  focus: ReviewFocus
  editing: boolean
  edit(): void
  cancel(): void
  apply(focus: ReviewFocus): void
  why(s: ReviewSource): Why
  toggle(key: string): void
  all(): void
  clear(): void
  /** What goes with Send, or nothing. Only ever built from a person's own choices in this box. */
  request(): GeminiReview | undefined
}

/**
 * Gemini media review for one message: which pasted links and attached clips or sound files could go to Google's
 * Gemini API, and which the person picked. Nothing is picked by default. A choice belongs to one box, one account,
 * one connector and the exact set of sources; any change drops it, and it is never kept in a draft.
 */
export function useGeminiReview({ text, attachments, target, model, slot, allowed, offline, taken }: {
  text: string
  attachments: Attachment[]
  target?: Account
  /** The model this account would answer with now (its own choice, or the account's default). */
  model?: string
  slot: string
  /** A plain message the person writes: no command, goal, loop or control. */
  allowed: boolean
  /** The chat or the message keeps media on this computer. */
  offline: boolean
  /** Files already approved for another native route on this message (OpenAI video, hearing). */
  taken: string[]
}): GeminiReviewState {
  const browserOn = useStore((s) => s.settings.browser)
  const tick = useStore((s) => s.connectorsTick)
  // Closing Connectors re-reads the list too, so an edit made there is never missed.
  const managing = useStore((s) => s.modal?.kind === 'connectors')
  const sources = useMemo(() => reviewSources(text, attachments), [text, attachments])
  const [list, setList] = useState<ConnectorView[] | null>(null)
  const wanted = sources.length > 0
  useEffect(() => {
    if (!wanted) return
    let live = true
    void api.connectors().then((l) => live && setList(l), () => live && setList([]))
    return () => {
      live = false
    }
  }, [wanted, tick, managing])
  // Screenshot runs in the demo hand in a pretend connector: no key, no service, nothing sent anywhere.
  const demo = useStore((s) => s.env.demo)
  const fixture = demo ? (window as unknown as { __demoConnectors?: ConnectorView[] }).__demoConnectors : undefined
  const ours = (fixture || list || []).filter((c) => c.catalogId === 'gemini-review')
  const base = target ? baseOf(target) : ''
  const connector = target ? ours.find((c) => c.enabled && c.test?.ok && (c.accounts === 'all' || c.accounts.includes(base))) : undefined

  // The choice is only good for what it was made on: this box, this account and its model, this connector exactly as
  // it stands (on, checked, who may use it), the browser and offline switches, and these sources.
  const rev = connector ? [connector.id, connector.enabled, connector.accounts, connector.test?.ok, connector.test?.at, connector.saved] : null
  const sig = JSON.stringify([slot, target?.id, target?.model, model, rev, tick, managing, browserOn, offline, allowed, sources.map((s) => s.key)])
  const [grant, setGrant] = useState<{ sig: string; attachments: Attachment[]; keys: string[]; focus: ReviewFocus; editing?: boolean }>()
  const clear = useCallback(() => setGrant(undefined), [])
  const here = connector && allowed && !offline && grant?.sig === sig && grant.attachments === attachments ? grant : undefined
  // Replacing a draft, even with the same files, cannot bring the choice or question back.
  useEffect(() => { if (grant && !here) clear() }, [grant, here, clear])
  const why = (s: ReviewSource): Why => (!s.local && !browserOn ? 'browser' : s.local && s.path && taken.includes(s.path) ? 'taken' : '')
  const usable = sources.filter((s) => !why(s))
  const picked = here?.keys.filter((k) => usable.some((s) => s.key === k)) ?? []
  const focus = here?.focus ?? {}
  const choose = (keys: string[]) => setGrant({ sig, attachments, keys, focus })

  return {
    sources,
    connector,
    configured: ours.length > 0,
    picked, focus, editing: !!here?.editing,
    edit: () => setGrant({ sig, attachments, keys: picked, focus, editing: true }),
    cancel: () => choose(picked),
    // Applying a different brief is never itself permission to send.
    apply: (next) => setGrant({ sig, attachments, keys: [], focus: next }),
    why,
    toggle: (key) => {
      if (picked.includes(key)) choose(picked.filter(k => k !== key))
      else if (picked.length < MAX_REVIEW_SOURCES) choose([...picked, key])
    },
    all: () => choose(usable.slice(0, MAX_REVIEW_SOURCES).map(s => s.key)),
    clear,
    request: () => {
      if (!here || here.editing || !connector || !target || !picked.length) return
      const ranges = focus.ranges?.filter(r => picked.includes(r.key))
      return { accountId: target.id, connectorId: connector.id, sources: picked,
        ...(focus.question ? { question: focus.question } : {}), ...(ranges?.length ? { ranges } : {}) }
    },
  }
}

function FocusPicker({ g, sources, destination }: { g: GeminiReviewState; sources: ReviewSource[]; destination: string }) {
  const [question, setQuestion] = useState(g.focus.question ?? '')
  const [times, setTimes] = useState<Record<string, { start: string; end: string }>>(() =>
    Object.fromEntries((g.focus.ranges ?? []).map(r => [r.key, { start: String(r.start), end: String(r.end) }])))
  const ranges: ReviewRange[] = []
  const invalid = new Set<string>()
  for (const s of sources) {
    const t = times[s.key]
    if (!t || (!t.start.trim() && !t.end.trim())) continue
    const range = { key: s.key, start: reviewTime(t.start) ?? NaN, end: reviewTime(t.end) ?? NaN }
    if (validReviewRange(s, range)) ranges.push(range)
    else invalid.add(s.key)
  }
  const input = 'min-w-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-link aria-invalid:border-warn'
  const valid = validReviewQuestion(question)
  return (
    <Modal open onClose={g.cancel} title="Question and time ranges" width={536}
      description={destination + ' receives your selection on Send. Choose the media after applying these details. Your chat text stays out of this review.'}>
      <div className="min-h-0 overflow-y-auto px-6 py-3 text-[12.5px] text-ink-2">
        <label className="flex flex-col gap-1.5 font-medium text-ink">
          Question for Gemini · optional
          <input className={input} autoComplete="off" maxLength={MAX_REVIEW_QUESTION} value={question} aria-invalid={!valid}
            placeholder="Did the whistle come before the jump?" onChange={e => setQuestion(e.target.value)} />
        </label>
        {!valid && <p role="alert" className="mt-1 text-warn">Check for private or offline instructions and hidden characters. Leave this empty for general notes.</p>}
        <p className="mt-3">Enter both times in seconds or m:ss.sss, or leave both blank to keep the original range.</p>
        {sources.some(s => s.local || s.kind === 'audio') && <p className="mt-1 font-medium">
          {sources.some(s => s.local) && 'Google receives the whole attached file even for a short range. '}
          {sources.some(s => s.kind === 'audio') && 'For audio files, times guide the notes only.'}
        </p>}
        {sources.map(s => {
          const value = times[s.key] ?? { start: '', end: '' }
          return <fieldset key={s.key} className="mt-3 min-w-0 border-t border-line pt-1.5">
            <legend className="max-w-full break-words pr-2 font-medium text-ink">{s.id} · {s.label}</legend>
            <div className="flex gap-3">
              {(['start', 'end'] as const).map(k => (
                <label key={k} className="flex min-w-0 flex-1 items-center gap-2">
                  {k === 'start' ? 'From' : 'To'}
                  <input className={cn(input, 'w-full tabular-nums')} value={value[k]} autoComplete="off" maxLength={20}
                    placeholder={k === 'start' ? reviewClock(s.start ?? 0) : s.end ? reviewClock(s.end) : 'End'}
                    aria-invalid={invalid.has(s.key)} onChange={e => setTimes({ ...times, [s.key]: { ...value, [k]: e.target.value } })} />
                </label>
              ))}
            </div>
            {invalid.has(s.key) && <p role="alert" className="mt-1 text-warn">Enter a start and a later end within this source’s range, up to 24 hours.</p>}
          </fieldset>
        })}
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 py-3">
        <Button variant="ghost" onClick={g.cancel}>Cancel</Button>
        <Button variant="primary" disabled={!valid || !!invalid.size} onClick={() => g.apply({ question: question.trim(), ranges })}>
          {g.picked.length ? 'Apply and reselect media' : 'Apply to this message'}
        </Button>
      </div>
    </Modal>
  )
}

/** The compact line under the box: set up, pick, or what will happen on Send. Never in the way of the clip row above it. */
export function GeminiReviewRow({ g, allowed, offline, busy, who }: { g: GeminiReviewState; allowed: boolean; offline: boolean; busy: boolean; who: string }) {
  const setModal = useStore((s) => s.setModal)
  const { sources, connector, configured, picked } = g
  if (!sources.length) return null
  const n = sources.length
  const usable = sources.filter((s) => !g.why(s))
  const setup = (label: string) => (
    <button type="button" className="shrink-0 font-medium text-link hover:underline" onClick={() => setModal({ kind: 'connectors' })}>
      {label}
    </button>
  )
  const frame = (children: React.ReactNode, extra?: React.ReactNode) => (
    <div data-gemini-review className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 pt-2 text-[12px] leading-relaxed text-ink-2">
      <p role="status" className="flex min-w-0 flex-[1_1_260px] items-start gap-1.5">
        <GeminiMark size={13} className="mt-[3px] shrink-0" />
        <span className="min-w-0">{children}</span>
      </p>
      {extra}
    </div>
  )
  const what = n === 1 ? (sources[0].kind === 'audio' ? 'this recording' : 'this video') : `these ${n} sources`
  const pickedSources = sources.filter(s => picked.includes(s.key))

  // Kept on this computer: only worth a word when the person has Gemini set up and might expect it.
  if (offline) return configured ? frame('Gemini review is off. No new media will be sent for review.') : null
  if (!configured) return allowed && usable.length > 0 ? frame(
    <>Get timestamped notes on {what} with the Gemini API. Charges may apply.</>, setup('Set up Gemini media review')) : null
  if (!connector) return frame(<>Gemini media review isn’t ready for {who}. Check it in Connectors.</>, setup('Open Connectors'))
  if (!allowed) return frame('Gemini review needs a single chat message on an available account.')

  const destination = 'Google’s Gemini API' + (connector.name === 'Gemini media review' ? '' : ' (' + connector.name + ')')
  const rangeOf = (s: ReviewSource) => g.focus.ranges?.find(r => r.key === s.key)
  const label = (s: ReviewSource) => {
    const range = rangeOf(s)
    return s.id + ' · ' + (range ? withReviewRange(s, range).label : s.label)
  }
  const focus = usable.length > 0 && (
    <>
      <button type="button" className="shrink-0 font-medium text-link hover:underline" aria-haspopup="dialog" onClick={g.edit}>
        {g.focus.question || g.focus.ranges?.length ? 'Edit question or range' : 'Add question or range'}
      </button>
      {g.editing && <FocusPicker g={g} sources={usable} destination={destination} />}
    </>
  )
  const preview = usable.length > 0 && (
    <>
      {!picked.length && 'If you opt in, '}{destination} gets the selected links or full files{g.focus.question ? ' and the question below' : ''}.{' '}
      This review excludes chat text. {who} gets the notes. API charges may apply.
      {g.focus.question && <span className="block break-words font-medium text-ink">“{g.focus.question}”</span>}
      {n === 1 && <span className="block max-h-16 overflow-y-auto break-words tabular-nums text-ink-2">{label(sources[0])}</span>}
    </>
  )
  const list = n > 1 && (
    <div role="group" aria-label="Sources for Gemini review" className="flex max-h-28 w-full flex-wrap gap-1.5 overflow-y-auto pt-0.5">
      {sources.map((s) => {
        const reason = g.why(s)
        const on = picked.includes(s.key)
        const full = !on && picked.length >= MAX_REVIEW_SOURCES
        return (
          <label
            key={s.key}
            title={reason === 'browser' ? 'Turn on the browser in Settings to send links' : reason === 'taken' ? 'Already approved for native review on this message' : full ? `Up to ${MAX_REVIEW_SOURCES} sources per message` : label(s)}
            className={cn(
              'flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-[8px] px-2 py-1 shadow-[inset_0_0_0_1px_var(--line)]',
              on ? 'bg-[color-mix(in_oklab,#3b82f6_10%,transparent)] text-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,#3b82f6_40%,transparent)]' : 'bg-surface-2',
              (reason || full) && 'cursor-not-allowed opacity-50',
            )}
          >
            <input type="checkbox" className="shrink-0 accent-[var(--link)]" checked={on} disabled={!!reason || full} aria-label={`Review ${label(s)} with Gemini`} onChange={() => g.toggle(s.key)} />
            <span className="min-w-0 break-words tabular-nums">{label(s)}</span>
            {s.local ? null : <span className="shrink-0 text-ink-3">link</span>}
          </label>
        )
      })}
    </div>
  )

  if (!picked.length) {
    const blocked = sources.length - usable.length
    return frame(
      <>
        Gemini review is off.{' '}
        {blocked > 0 && sources.some((s) => g.why(s) === 'browser') ? 'Links need the browser turned on in Settings. ' : ''}
        {preview}
      </>,
      <>
        {focus}
        {usable.length > 0 && (
          <button type="button" className="shrink-0 font-medium text-link hover:underline" onClick={g.all}>
            {usable.length === 1 ? 'Review with Gemini' : `Review all ${Math.min(usable.length, MAX_REVIEW_SOURCES)} with Gemini`}
          </button>
        )}
        {list}
      </>,
    )
  }
  return frame(
    <>
      <span className="font-medium text-ink">
        <Check className="mr-1 inline size-3 align-[-1px] text-ok" strokeWidth={2.5} />
        Gemini reviews {picked.length === n && n > 1 ? `all ${n}` : n > 1 ? `${picked.length} of ${n}` : what} on Send.{' '}
      </span>
      {preview}
      {' '}Google may use free-tier content to improve products, depending on your region.
      {busy && ' It starts after the reply under way.'}
      <span className="block text-ink-3">
        {pickedSources.some(s => s.kind === 'youtube') && 'Public YouTube only. '}
        {pickedSources.some(s => s.kind === 'youtube' && !s.end && !rangeOf(s)) && 'Reviews through the end. Long videos can cost more. '}
        {pickedSources.some(s => s.kind !== 'youtube' && !s.local) && 'Direct links up to 15 MB each. '}
        {pickedSources.some(s => s.kind === 'audio' && rangeOf(s)) && 'Audio times guide the notes only. '}
        {pickedSources.some(s => s.local) && 'Attached media up to 64 MiB in total.'}
      </span>
    </>,
    <>
      {focus}
      <button type="button" className="shrink-0 font-medium text-ink-3 hover:text-ink" onClick={g.clear}>
        Don’t use Gemini
      </button>
      {list}
    </>,
  )
}
