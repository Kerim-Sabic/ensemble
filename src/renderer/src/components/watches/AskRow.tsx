// One question in the Inbox, with its answers: what it asks, for which chat, and the exact command where that is
// known. What cannot be seen here in full is not answered here; the row leads to the chat instead.
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Eye, ShieldQuestion, Target } from 'lucide-react'
import type { ApprovalCall, InboxItem, Watch } from '@shared/watches'
import { api, cn, relative } from '@/lib/util'
import { Button, Tip } from '../ui'
import { answersOf, headOf, lapseLine } from './words'

/** What a row can do besides answering, given by the page (the same object each time, so a row is not drawn again for it). */
export interface AskActs {
  /** What leads to what the item is about, when something does. */
  openerOf(item: InboxItem, watch?: Watch): (() => void) | null
  done(id: string): Promise<unknown>
  /** Turns a suggested watch on, or not. */
  confirm(watch: Watch, on: boolean): Promise<unknown>
  change(watch: Watch): void
}

export const Meta = ({ parts }: { parts: React.ReactNode[] }) => (
  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-ink-3">
    {parts.filter(Boolean).map((p, i) => (
      <span key={i} className="flex items-center gap-1.5">
        {i > 0 && <span className="text-ink-4">·</span>}
        {p}
      </span>
    ))}
  </div>
)

/** What a request would do, word for word. A long one scrolls, and it is said when there is more than can be seen. */
function Call({ call }: { call: ApprovalCall }) {
  const box = useRef<HTMLPreElement>(null)
  const [more, setMore] = useState(false)
  useLayoutEffect(() => setMore(!!box.current && box.current.scrollHeight > box.current.clientHeight + 2), [call.text])
  const says = call.cut ? `${call.cut.toLocaleString('en-US')} more ${call.cut === 1 ? 'character is' : 'characters are'} not shown here.` : more ? 'It goes on: scroll to read all of it.' : ''
  return (
    <>
      <pre ref={box} data-inbox-call tabIndex={0} aria-label="What it would do" className="selectable m-0 mt-2 max-h-40 overflow-auto rounded-[9px] bg-surface-2 px-3 py-2 font-mono text-[12px] leading-[1.55] break-words whitespace-pre-wrap text-ink shadow-[inset_0_0_0_1px_var(--line)]">
        {call.text}
      </pre>
      {says && <p className="m-0 mt-1.5 text-[12px] leading-snug text-ink-2">{says}</p>}
    </>
  )
}

export const AskRow = memo(function AskRow({ item, chat, watch, now, acts }: { item: InboxItem; /** The name of its chat. */ chat?: string; watch?: Watch; now: number; acts: AskActs }) {
  const [busy, setBusy] = useState<string | null>(null)
  const open = acts.openerOf(item, watch)
  const lapse = lapseLine(item.approval?.expiresAt, now)
  const lapsed = lapse === 'Lapsed'
  const proposed = item.confirmWatch ? watch : undefined
  const act = async (what: string, f: () => Promise<unknown>): Promise<void> => {
    setBusy(what)
    try {
      await f()
      await acts.done(item.id)
    } finally {
      setBusy(null)
    }
  }
  const answer = (d: 'allow' | 'deny'): Promise<void> => act(d, () => api.respondPermission(item.approval!.requestId, d))
  // An approval says what would happen, word for word, or leads to where that can be read.
  const op = item.operator
  const answers = answersOf(item)
  const call = item.approval?.call
  const { head, body } = headOf(item)
  const Icon = item.approval ? ShieldQuestion : item.confirmWatch ? Eye : item.ref?.startsWith('goal:') || /goal/i.test(item.title) ? Target : AlertTriangle
  const kind = item.approval ? 'Needs your OK' : item.confirmWatch ? 'Suggested watch' : item.ref?.startsWith('goal:') ? 'Goal' : null
  const where = chat && open && (
    <button type="button" data-inbox-chat onClick={open} title={`Open “${chat}”`} className="max-w-[320px] min-w-0 truncate rounded-[4px] font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline">
      {chat}
    </button>
  )
  return (
    <div className="flex gap-3 px-4 py-3.5" data-inbox-ask={item.id}>
      <Icon className={cn('mt-[2px] size-4 shrink-0', lapsed ? 'text-ink-4' : 'text-warn')} strokeWidth={1.9} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] leading-snug font-medium text-ink select-text">{head}</div>
        {op ? (
          <>
            {(op.site || op.errand) && (
              <p className="m-0 mt-0.5 truncate text-[12.5px] leading-snug text-ink-2 select-text">
                {op.site}
                {op.site && op.errand && <span className="mx-1.5 text-ink-4">·</span>}
                {op.errand && <>for “{op.errand}”</>}
              </p>
            )}
            {op.action.length > 0 && (
              <div className="selectable mt-2 max-h-36 overflow-auto rounded-[9px] bg-surface-2 px-3 py-2 font-mono text-[12px] leading-[1.6] text-ink shadow-[inset_0_0_0_1px_var(--line)]">
                {op.action.map((l, i) => (
                  <div key={i} className="break-words">
                    {l}
                  </div>
                ))}
              </div>
            )}
            <Meta parts={[where, op.lapses, relative(item.at)]} />
          </>
        ) : (
          <>
            {body && <p className="m-0 mt-0.5 line-clamp-3 text-[12.5px] leading-snug whitespace-pre-line text-ink-2 select-text">{body}</p>}
            <Meta parts={[where, kind, lapse && <span className={cn(lapsed ? 'text-ink-4' : 'font-medium text-warn')}>{lapse}</span>, !proposed && watch?.name, relative(item.at)]} />
            {call && <Call call={call} />}
          </>
        )}
      </div>
      <div className={cn('flex shrink-0 items-start justify-end gap-1.5', item.approval && 'min-w-[138px]')}>
        {answers && !lapsed ? (
          <>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void answer('deny')}>
              {answers.no}
            </Button>
            <Button size="sm" variant="primary" disabled={!!busy} onClick={() => void answer('allow')}>
              {answers.yes}
            </Button>
          </>
        ) : item.approval && !lapsed ? (
          <Button size="sm" variant="secondary" onClick={open || undefined}>
            Open the chat
          </Button>
        ) : proposed ? (
          <>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void act('no', () => acts.confirm(proposed, false))}>
              No
            </Button>
            <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => acts.change(proposed)}>
              Change
            </Button>
            <Button size="sm" variant="primary" disabled={!!busy} onClick={() => void act('yes', () => acts.confirm(proposed, true))}>
              Turn on
            </Button>
          </>
        ) : (
          <>
            {open && (
              <Button size="sm" variant="secondary" onClick={open}>
                Open
              </Button>
            )}
            <DoneButton onClick={() => void acts.done(item.id)} />
          </>
        )}
      </div>
    </div>
  )
})

export function DoneButton({ onClick }: { onClick(): void }) {
  return (
    <Tip label="Done">
      <button onClick={onClick} aria-label="Done" className="flex size-7 items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-hover hover:text-ink">
        <Check className="size-4" strokeWidth={2} />
      </button>
    </Tip>
  )
}
