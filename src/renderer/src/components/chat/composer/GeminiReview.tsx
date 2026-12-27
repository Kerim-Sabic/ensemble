import { useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import type { Account, Attachment } from '@shared/types'
import { baseOf } from '@shared/types'
import type { ConnectorView } from '@shared/connectors'
import { MAX_REVIEW_SOURCES, reviewSources, type GeminiReview, type ReviewSource } from '@shared/gemini-review'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { GeminiMark } from '../../Accounts'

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
  const [grant, setGrant] = useState<{ sig: string; keys: string[] }>({ sig: '', keys: [] })
  // Any change drops the choice for good: putting the same links back does not bring it back.
  useEffect(() => {
    setGrant((g) => (g.sig === sig ? g : { sig: '', keys: [] }))
  }, [sig])
  const why = (s: ReviewSource): Why => (!s.local && !browserOn ? 'browser' : s.local && s.path && taken.includes(s.path) ? 'taken' : '')
  const usable = sources.filter((s) => !why(s))
  const picked = grant.sig === sig ? grant.keys.filter((k) => usable.some((s) => s.key === k)) : []
  const live = !!connector && allowed && !offline
  useEffect(() => {
    if (!live) setGrant({ sig: '', keys: [] })
  }, [live])

  return {
    sources,
    connector,
    configured: ours.length > 0,
    picked: live ? picked : [],
    why,
    toggle: (key) =>
      setGrant(() => {
        const has = picked.includes(key)
        if (!has && picked.length >= MAX_REVIEW_SOURCES) return { sig, keys: picked }
        return { sig, keys: has ? picked.filter((k) => k !== key) : [...picked, key] }
      }),
    all: () => setGrant({ sig, keys: usable.slice(0, MAX_REVIEW_SOURCES).map((s) => s.key) }),
    clear: () => setGrant({ sig: '', keys: [] }),
    request: () => (live && connector && target && picked.length ? { accountId: target.id, connectorId: connector.id, sources: [...picked] } : undefined),
  }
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
  if (!connector) return frame(<>Gemini media review isn’t ready for {who}. Check it in Settings › Connected apps.</>, setup('Open Connected apps'))
  if (!allowed) return frame('Gemini review needs a single chat message on an available account.')

  const list = n > 1 && (
    <div role="group" aria-label="Sources for Gemini review" className="flex max-h-28 w-full flex-wrap gap-1.5 overflow-y-auto pt-0.5">
      {sources.map((s) => {
        const reason = g.why(s)
        const on = picked.includes(s.key)
        const full = !on && picked.length >= MAX_REVIEW_SOURCES
        return (
          <label
            key={s.key}
            title={reason === 'browser' ? 'Turn on the browser in Settings to send links' : reason === 'taken' ? 'Already approved for native review on this message' : full ? `Up to ${MAX_REVIEW_SOURCES} sources per message` : s.label}
            className={cn(
              'flex h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-[8px] px-2 shadow-[inset_0_0_0_1px_var(--line)]',
              on ? 'bg-[color-mix(in_oklab,#3b82f6_10%,transparent)] text-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,#3b82f6_40%,transparent)]' : 'bg-surface-2',
              (reason || full) && 'cursor-not-allowed opacity-50',
            )}
          >
            <input type="checkbox" className="accent-[var(--link)]" checked={on} disabled={!!reason || full} aria-label={`Review ${s.label} with Gemini`} onChange={() => g.toggle(s.key)} />
            <span className="truncate">{s.label}</span>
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
        {usable.length > 0 && 'Pick what Google may receive for this message. API charges may apply.'}
        {n === 1 && usable.length > 0 && <span className="block truncate text-ink-3" title={sources[0].label}>{sources[0].label}</span>}
      </>,
      <>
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
      Google gets your selection. {who} gets timestamped notes. API charges may apply. Google may use free-tier content to improve products, depending on your region.
      {busy && ' It starts after the reply under way.'}
      {n === 1 && <span className="block truncate text-ink-3" title={sources[0].label}>{sources[0].label}</span>}
      <span className="block text-ink-3">
        {pickedSources.some(s => s.kind === 'youtube') && 'Public YouTube only. '}
        {pickedSources.some(s => s.kind === 'youtube' && !s.end) && 'Reviews through the end. Long videos can cost more. '}
        {pickedSources.some(s => s.kind !== 'youtube' && !s.local) && 'Direct links up to 15 MB each. '}
        {pickedSources.some(s => s.local) && 'Attached media up to 64 MiB in total.'}
      </span>
    </>,
    <>
      <button type="button" className="shrink-0 font-medium text-ink-3 hover:text-ink" onClick={g.clear}>
        Don’t use Gemini
      </button>
      {list}
    </>,
  )
}
