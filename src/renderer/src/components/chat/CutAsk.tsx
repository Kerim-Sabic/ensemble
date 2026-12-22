// A request Ensemble closed on, after a restart: what was asked, that nobody waits on it any more, and
// the one way on. It never offers the old answer buttons: the agent that asked is gone, so an answer
// would reach nobody, and an approval must never act later than it was given.
import { memo, useState } from 'react'
import { ArrowUpRight, Hourglass, KeyRound, MessageCircleQuestion, Play, ShieldQuestion } from 'lucide-react'
import { askDetail, askTitle, type AskItem } from '@shared/asks'
import type { AskLeft } from '@shared/types'
import { leadOf, useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Button } from '../ui'
import { Orb } from '../Orb'
import { goWant } from '@/lib/goto'

const ICON = { permission: ShieldQuestion, question: MessageCircleQuestion, signin: KeyRound }

export const CutAskCard = memo(function CutAskCard({ item, chatId, accountId }: { item: AskItem; chatId: string; accountId: string }) {
  const name = useStore((s) => s.accounts.find((a) => a.id === accountId)?.name) || 'This agent'
  const offer = useStore((s) => !!s.chats.find((c) => c.id === chatId)?.recovery && leadOf(s, chatId)?.id !== accountId)
  // The lead's own chat has the offer to continue right below. In a teammate's transcript this card is the only place for it.
  const run = useStore((s) => s.run)
  const [busy, setBusy] = useState(false)
  const Icon = ICON[item.kind]
  const title = askTitle(item)
  const detail = askDetail(item)
  const waiting = item.cut?.when !== 'answered'
  if (item.cut?.done) {
    return (
      <div className="my-1.5 flex items-center gap-2 text-[13px] text-ink-2">
        <Hourglass className="size-[15px] shrink-0 text-ink-3" strokeWidth={2} />
        <span className="min-w-0 truncate" title={detail || title}>
          {waiting ? 'Ensemble closed before you answered' : 'Ensemble closed right after you answered'}
          <span className="ml-1.5 text-ink-3">{title}</span>
        </span>
      </div>
    )
  }
  const answers = item.kind === 'question' && item.answers ? Object.values(item.answers).filter(Boolean).join(', ') : ''
  const what = waiting
    ? `Ensemble closed before you answered. ${item.kind === 'permission' ? 'Nothing was approved, and' : ''} ${name} is no longer waiting.`.replace('  ', ' ')
    : item.kind === 'question'
      ? `You answered “${answers}” just before Ensemble closed. ${name} gets your answer when the work continues.`
      : item.kind === 'signin'
        ? `You said you had signed in just before Ensemble closed. ${name} checks the page when the work continues.`
        : `You said yes just before Ensemble closed. It is not known whether it ran, and ${name} will not repeat it on that yes.`
  return (
    <div data-cut-ask className="my-3 rounded-[14px] bg-surface-2 p-4 text-[13px] shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex items-start gap-2.5">
        <Icon className="mt-px size-[18px] shrink-0 text-ink-3" strokeWidth={1.9} />
        <div className="min-w-0 flex-1">
          {item.kind === 'question' ? (
            <div className="space-y-3">
              {item.questions.map((q) => (
                <div key={q.question}>
                  <div className="selectable leading-snug font-semibold">{q.question}</div>
                  {q.options.length > 0 && (
                    <ul aria-label="The choices were" className="mt-2 flex flex-wrap gap-1.5">
                      {q.options.map((o) => (
                        <li key={o.label} title={o.description} className="rounded-full px-2.5 py-0.5 text-[12px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">{o.label}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="selectable leading-snug font-semibold">{title}</div>
              {detail && (item.kind === 'permission'
                ? <pre className="selectable mt-2 max-h-40 overflow-auto rounded-[9px] bg-surface px-3 py-2 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">{detail}</pre>
                : <div className="selectable mt-0.5 text-[12.5px] leading-snug text-ink-2">{detail}</div>)}
            </>
          )}
          <div className="mt-2.5 flex items-start gap-1.5 text-[12.5px] leading-snug text-ink-2">
            <Hourglass aria-hidden className="mt-[2px] size-3.5 shrink-0 text-warn" strokeWidth={2} />
            <span>{what}</span>
          </div>
          {offer && (
            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <Button variant="primary" size="sm" disabled={busy} onClick={() => {
                setBusy(true)
                void run(api.resumeChat(chatId)).then(() => setBusy(false))
              }}>
                <Play className="size-3" fill="currentColor" /> Continue where they left off
              </Button>
              <span className="text-[12px] text-ink-3">You are asked again if it is still needed.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
})

/** In the offer to continue: what teammates had asked, which stands in their transcripts and not in this one. */
export function CutAskList({ asks, chatId, here }: { asks: AskLeft[]; chatId: string; here?: string }) {
  const accounts = useStore((s) => s.accounts)
  const rest = asks.filter((a) => a.who !== here)
  if (!rest.length) return null
  return (
    <ul className="mt-2.5 space-y-1" aria-label="What teammates had asked">
      {rest.map((a) => {
        const who = accounts.find((x) => x.id === a.who)
        return (
          <li key={a.itemId}>
            <button type="button" onClick={() => goWant({ kind: 'chat', chatId, accountId: a.who, why: 'ok', itemId: a.itemId })}
              className={cn('group flex w-full items-start gap-2 rounded-[10px] bg-surface px-2.5 py-2 text-left shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover')}>
              <Orb account={who} size={16} />
              <span className="min-w-0 flex-1">
                <span className="block leading-snug [overflow-wrap:anywhere]">{a.title}</span>
                {a.detail && <span className={cn('mt-0.5 block truncate text-[12px] text-ink-3', a.ask === 'permission' && 'font-mono text-[11.5px]')}>{a.detail}</span>}
              </span>
              <ArrowUpRight aria-hidden className="mt-0.5 size-3.5 shrink-0 text-ink-3 group-hover:text-ink" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
