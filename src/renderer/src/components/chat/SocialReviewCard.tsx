import { useState } from 'react'
import { Check, ChevronDown, FileCheck2, Megaphone, Send, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { SOCIAL_NAMES, socialFields, type SocialReview } from '@shared/social'
import type { Item } from '@shared/types'
import { api, cn } from '@/lib/util'
import { Button } from '../ui'

type Approval = Extract<Item, { kind: 'permission' }>

function outcome(item: Approval, data: SocialReview): string {
  if (item.status === 'expired') return 'Review expired. Nothing sent.'
  if (item.status === 'denied') return 'Declined. Nothing sent.'
  switch (data.result) {
    case 'simulation': return 'Demo approved. Nothing sent.'
    case 'sent': return 'Request sent. Check the service response for delivery.'
    case 'cancelled': return 'The chat or connection changed. Nothing sent.'
    case 'unknown': return 'Result unconfirmed. Check the service before retrying.'
    case 'rejected': return 'The service reported an error. Check it before retrying.'
    default: return 'Approved once. Awaiting confirmation.'
  }
}

type Publishing = { auto: boolean; now?: boolean; text: string }

/** What a Buffer create_post does once approved, from the request's own fields. Draft and reminder never publish
 * by themselves; everything else does, including a mode this app does not know. No channel name or time is made up. */
export function bufferPublishing(params: Record<string, unknown>): Publishing {
  if (params.saveToDraft === true) return { auto: false, text: 'Saves a draft in Buffer. Nothing is published.' }
  if (params.schedulingType === 'notification') return { auto: false, text: 'Buffer reminds you to post this yourself. It is not published automatically.' }
  const due = typeof params.dueAt === 'string' || typeof params.dueAt === 'number' ? String(params.dueAt) : ''
  switch (params.mode) {
    case 'shareNow': return { auto: true, now: true, text: 'Buffer publishes this to the channel right away. There is no further review.' }
    case 'shareNext': return { auto: true, text: 'Buffer publishes this automatically in the channel’s next slot. The time comes from the channel’s schedule in Buffer.' }
    case 'customScheduled': return { auto: true, text: due ? `Buffer publishes this automatically at the time sent (${due}, as written in the request).` : 'Buffer publishes this automatically at a scheduled time. The request shows no time: check it below.' }
    case 'addToQueue': case undefined: case null:
      return { auto: true, text: 'This joins the channel’s Buffer queue and is published automatically. The time comes from the channel’s schedule in Buffer.' }
    default: return { auto: true, text: 'This may publish automatically. Check the exact request below.' }
  }
}

const isBufferPost = (service: SocialReview['service'], tool: string): boolean => service === 'buffer' && tool === 'create_post'

/** The plain word for how a Buffer create_post is published. The fields that decide it (mode, saveToDraft,
 * a reminder) are never hidden: when two of them were sent, or one has an odd value, the row says so as sent. */
export function bufferPublishingLabel(params: Record<string, unknown>): string {
  const mode = params.mode
  const also = typeof mode === 'string' ? ` (mode ${mode} was also sent)` : ''
  const odd = 'saveToDraft' in params && typeof params.saveToDraft !== 'boolean' ? ` · saveToDraft sent as ${JSON.stringify(params.saveToDraft)}` : ''
  if (params.saveToDraft === true) return `Draft${also}`
  if (params.schedulingType === 'notification') return `Reminder only${also}${odd}`
  switch (mode) {
    case 'shareNow': return `Share now${odd}`
    case 'shareNext': return `Next slot${odd}`
    case 'customScheduled': return `Scheduled${odd}`
    case 'addToQueue': return `Add to queue${odd}`
    case undefined: case null: return `Add to queue (no mode sent)${odd}`
    default: return `Unknown: ${typeof mode === 'string' ? mode : JSON.stringify(mode)}${odd}`
  }
}

/** The rows of a review, the deciding ones first. For a Buffer post: where it goes, how it is published, and when,
 * then everything else. Other requests keep the shared order. Values are the request's own, never looked up. */
export function reviewRows(service: SocialReview['service'], tool: string, params: Record<string, unknown>): [string, string][] {
  const rows = socialFields(params)
  if (!isBufferPost(service, tool)) return rows
  const take = (label: string): [string, string] | undefined => {
    const i = rows.findIndex(r => r[0] === label)
    return i < 0 ? undefined : rows.splice(i, 1)[0]
  }
  const channel = take('Channel ID') ?? ['Channel ID', 'Not in the request']
  const due = take('Publish at')
  // The shared list calls schedulingType "Publishing"; here that word is the plain answer, so the raw field gets its own name.
  const rest = rows.map(([label, val]): [string, string] => [label === 'Publishing' ? 'Scheduling type' : label, val])
  return [channel, ['Publishing', bufferPublishingLabel(params)], ...(due ? [due] : []), ...rest]
}

/** True when the request holds fields the rows do not show, so the exact request opens by itself. Only the post's
 * text (shown in full) and, for a Buffer post, mode and saveToDraft (shown as the Publishing row) count as shown. */
export function hasUnshownFields(service: SocialReview['service'], tool: string, params: Record<string, unknown>): boolean {
  const shown = socialFields(params).length + (isBufferPost(service, tool) ? ['mode', 'saveToDraft'].filter(k => k in params).length : 0)
  return Object.keys(params).filter(k => k !== 'text').length > shown
}

/** Whether approving needs the tick box first: any ad change, a repeat of a recent request, and every Buffer post
 * that Buffer will publish by itself (now, next slot, scheduled, queued, or a mode this app does not know). */
export function needsAcknowledgement(data: Pick<SocialReview, 'service' | 'tool' | 'duplicate'>, params: Record<string, unknown> | undefined): boolean {
  if (data.service === 'meta-ads' || data.duplicate) return true
  return !!params && isBufferPost(data.service, data.tool) && bufferPublishing(params).auto
}

export function SocialReviewCard({ item, data }: { item: Approval; data: SocialReview }) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [checked, setChecked] = useState(false)
  const ads = data.service === 'meta-ads'
  const service = SOCIAL_NAMES[data.service]
  const Icon = ads ? Megaphone : data.tool.includes('post') ? Send : FileCheck2
  const pending = item.status === 'pending'
  const decide = async (approve: boolean) => {
    if (!pending || busy || (approve && (!params || (acknowledge && !checked)))) return
    setBusy(true)
    setIssue('')
    try {
      if (!await api.respondSocial(item.requestId, approve)) setIssue('This review is closed. Ask for a new preview if you still want it.')
    } catch {
      setIssue('The app could not confirm your choice. Check the service before trying again.')
    } finally { setBusy(false) }
  }
  const params = (() => {
    try {
      const obj: unknown = JSON.parse(data.payload)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj as Record<string, unknown>
    } catch { /* A damaged saved item must not crash a chat. */ }
    return undefined
  })()
  const rows = params ? reviewRows(data.service, data.tool, params) : []
  const content = params && typeof params.text === 'string' ? params.text : undefined
  const publishing = params && isBufferPost(data.service, data.tool) ? bufferPublishing(params) : undefined
  const publishesNow = !!publishing?.now
  const publishes = !!publishing?.auto
  const channel = params && (typeof params.channelId === 'string' || typeof params.channelId === 'number') ? String(params.channelId) : ''
  const acknowledge = needsAcknowledgement(data, params)
  const extra = !!params && hasUnshownFields(data.service, data.tool, params)
  const exact = (
    <details className="group/social text-[12px]" open={pending && extra}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-ink-3 hover:text-ink">
        <ChevronDown className="size-3.5 -rotate-90 transition-transform group-open/social:rotate-0 motion-reduce:transition-none" />
        Exact request · <span className="break-all font-mono">{data.tool}</span>
      </summary>
      <pre dir="ltr" tabIndex={0} className="selectable mt-2 max-h-44 overflow-auto rounded-[9px] bg-surface-2 px-3 py-2 font-mono text-[12px] leading-relaxed break-all whitespace-pre-wrap">{params ? JSON.stringify(params, null, 2) : 'Request unavailable'}</pre>
    </details>
  )
  if (!pending) {
    const done = data.result === 'simulation' || data.result === 'sent'
    const Mark = done ? Check : item.status === 'allowed' ? TriangleAlert : X
    return (
      <details className="my-2 min-w-0 text-[12.5px] text-ink-2" data-social-result={data.result || item.status}>
        <summary className="flex cursor-pointer list-none items-start gap-2 leading-snug">
          <Mark className={cn('mt-px size-4 shrink-0', done ? 'text-ok' : item.status === 'allowed' ? 'text-warn' : 'text-ink-3')} />
          <span className="min-w-0 break-words"><span className="font-medium">{service}</span> · {outcome(item, data)}</span>
          <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
        </summary>
        <div className="mt-2 ml-6 space-y-1.5">
          <p className="break-words">{item.title} · {data.connection} ({data.slug})</p>
          {exact}
        </div>
      </details>
    )
  }
  return (
    <section aria-label={'Review ' + service + ' request'} data-social-review={data.service}
      className="my-3 min-w-0 space-y-3 rounded-[15px] bg-surface p-4 text-[13px] shadow-card ring-1 ring-[var(--line)]">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-warn-soft text-warn"><Icon size={18} strokeWidth={1.8} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="text-[14px] leading-snug font-semibold break-words">{item.title}</h3>
            {data.demo && <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-2">Simulation</span>}
          </div>
          <p className="mt-0.5 break-words text-ink-3"><bdi>{data.connection}</bdi> · <bdi>{data.slug}</bdi></p>
        </div>
      </div>
      {/* Where it goes, how and when come first and never scroll away; a long post scrolls in its own box below. */}
      {rows.length > 0 && <dl data-social-rows className="selectable grid grid-cols-[minmax(5rem,auto)_1fr] gap-x-4 gap-y-1 rounded-[10px] bg-surface-2 px-3.5 py-2.5 leading-snug">
        {rows.map(([key, val]) => <div className="contents" key={key}>
          <dt className="text-ink-3">{key}</dt>
          <dd dir="auto" className="min-w-0 font-medium break-all text-ink-2">{val}</dd>
        </div>)}
      </dl>}
      {(content || Array.isArray(params?.assets) || !rows.length) && <div data-social-text className="selectable max-h-32 space-y-2.5 overflow-y-auto rounded-[10px] bg-surface-2 px-3.5 py-3">
        {content && <p dir="auto" className="text-[14px] leading-relaxed break-words whitespace-pre-wrap text-ink">{content}</p>}
        {Array.isArray(params?.assets) && <p>{params.assets.length} media attachment(s). Check their URLs in the request.</p>}
        {!content && !rows.length && <p>Check the operation and its exact parameters below.</p>}
      </div>}
      {exact}
      {publishing && <p data-social-publishing={publishing.auto ? 'auto' : 'manual'} className={cn('flex items-start gap-2 text-[12.5px] leading-snug', publishing.auto ? 'text-ink' : 'text-ink-2')}>
        {publishing.auto && <TriangleAlert className="mt-px size-4 shrink-0 text-warn" />}
        <span className="min-w-0 break-words">
          {data.demo && 'Simulation, no live changes. A real request would do this: '}
          {publishing.text}{' '}
          {publishing.auto && (channel ? <>Channel ID <bdi className="font-mono break-all">{channel}</bdi>, as sent.</> : 'The request names no channel ID.')}
        </span>
      </p>}
      {data.duplicate && <p className="text-warn">A matching request was already sent recently. Check for a duplicate.</p>}
      {ads && <p className="text-[12.5px] leading-snug text-ink-2">{data.demo ? 'Real ad changes can affect delivery and spend.' : 'This can change delivery or spend money, including under an existing budget.'} Check amounts in the ad account’s units and currency.</p>}
      {acknowledge && <label className="flex cursor-pointer items-start gap-2 leading-snug text-ink-2">
        <input type="checkbox" className="mt-0.5 shrink-0 accent-[var(--accent)]" checked={checked} onChange={e => setChecked(e.target.checked)} />
        {ads ? 'I checked the ad account, action and spending limits.' : publishesNow
          ? data.duplicate ? 'I want to publish this again now.' : 'I checked the channel and want to publish now.'
          : publishes
            ? data.duplicate ? 'I understand Buffer will publish this again automatically.' : 'I checked the channel and understand Buffer will publish this automatically.'
            : 'I want to send this request again.'}
      </label>}
      {issue && <p role="alert" className="text-warn">{issue}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} variant="ghost" onClick={() => void decide(false)}>Decline</Button>
        <Button disabled={!params || busy || (acknowledge && !checked)}
          onClick={() => void decide(true)}><ShieldCheck size={15} />{data.demo ? 'Approve demo' : 'Approve once'}</Button>
        <span className="text-[11.5px] text-ink-3">{data.demo ? 'No live changes' : 'One request only'}</span>
      </div>
    </section>
  )
}
