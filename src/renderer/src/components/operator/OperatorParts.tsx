// Small pieces the Operator's screens share: the approval card (in the chat and under its browser
// in Live), the icon of each step, and the line under its name in the team list.
import { useState } from 'react'
import { Check, CreditCard, Eye, FileDown, Globe, Hourglass, MessageSquare, MousePointerClick, Search, ShieldQuestion, Sparkles, TextCursorInput, X } from 'lucide-react'
import type { AccountStatus, Item } from '@shared/types'
import { OPERATOR_ID, OPERATOR_TOOL, type OperatorStepKind, type OperatorView } from '@shared/operator-ui'
import { agentKey, useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Button } from '../ui'

type Permission = Extract<Item, { kind: 'permission' }>

export function StepGlyph({ kind, className }: { kind: OperatorStepKind; className?: string }) {
  const p = { className, strokeWidth: 1.8 }
  switch (kind) {
    case 'open':
      return <Globe {...p} />
    case 'search':
      return <Search {...p} />
    case 'read':
      return <Eye {...p} />
    case 'pick':
      return <MousePointerClick {...p} />
    case 'type':
      return <TextCursorInput {...p} />
    case 'pay':
      return <CreditCard {...p} />
    case 'save':
      return <FileDown {...p} />
    case 'tell':
      return <MessageSquare {...p} />
    default:
      return <Sparkles {...p} />
  }
}

/** The exact action and when it lapses, as the runtime put them on the approval. */
function partsOf(item: Pick<Permission, 'input'>): { action: string[]; lapses: string } {
  const input = (item.input && typeof item.input === 'object' ? item.input : {}) as { action?: unknown; lapses?: unknown }
  return {
    action: Array.isArray(input.action) ? input.action.filter((x): x is string => typeof x === 'string') : [],
    lapses: typeof input.lapses === 'string' ? input.lapses : '',
  }
}

/** The Operator's pending approval in a chat, if there is one: answering it is an ordinary respondPermission. */
export function usePendingAsk(chatId: string | null | undefined): Permission | undefined {
  return useStore((s) => {
    if (!chatId) return undefined
    const items = s.items[agentKey(chatId, OPERATOR_ID)] || []
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]
      if (it.kind === 'permission' && it.toolName === OPERATOR_TOOL && it.status === 'pending') return it
    }
    return undefined
  })
}

/**
 * The Operator asks before it pays, sends, signs in or deletes. One card, the same in the chat and
 * in Live: what will happen, where, the exact action, when it lapses. Nothing goes ahead without a
 * person's answer.
 */
export function OperatorAsk({ item, className }: { item: Permission; className?: string }) {
  const [busy, setBusy] = useState(false)
  const { action, lapses } = partsOf(item)
  const answer = (d: 'allow' | 'deny'): void => {
    setBusy(true)
    void api.respondPermission(item.requestId, d)
  }
  if (item.status !== 'pending') {
    const yes = item.status === 'allowed' || item.status === 'always'
    const Icon = yes ? Check : item.status === 'expired' ? Hourglass : X
    return (
      <div className={cn('my-1.5 flex items-center gap-2 text-[13px] text-ink-2', className)}>
        <Icon className={cn('size-[15px] shrink-0', yes ? 'text-ok' : 'text-ink-3')} strokeWidth={2.1} />
        <span className="min-w-0 truncate">
          {yes ? 'You approved' : item.status === 'expired' ? 'It lapsed with no answer, and nothing was done' : 'You declined, and nothing was done'}
          <span className="ml-1.5 text-ink-3">{item.title.replace(/^Operator wants to /, '')}</span>
        </span>
      </div>
    )
  }
  return (
    <div className={cn('animate-rise rounded-[14px] bg-warn-soft p-4 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]', className)}>
      <div className="flex items-start gap-2.5">
        <ShieldQuestion className="mt-px size-[18px] shrink-0 text-warn" strokeWidth={1.9} />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] leading-snug font-semibold">{item.title}</div>
          {item.detail && <div className="mt-0.5 text-[12.5px] leading-snug text-ink-2">{item.detail}</div>}
          {action.length > 0 && (
            <div className="selectable mt-2.5 max-h-36 overflow-auto rounded-[9px] bg-surface px-3 py-2 font-mono text-[12px] leading-[1.6] text-ink shadow-[inset_0_0_0_1px_var(--line)]">
              {action.map((l, i) => (
                <div key={i} className="break-words">
                  {l}
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" disabled={busy} onClick={() => answer('allow')}>
              Approve
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => answer('deny')}>
              Deny
            </Button>
            {lapses && <span className="ml-1 min-w-0 text-[11.5px] leading-snug text-ink-2">{lapses}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}

/** The line under "Operator" in the team list. */
export function operatorLine(view: OperatorView | null, status: AccountStatus | undefined, enabled: boolean): { text: string; tone?: 'warn' | 'bad' | 'live' } {
  if (!enabled) return { text: 'Off · turn it on in Settings' }
  const e = view?.errand
  if (e?.status === 'needs-you') return { text: 'Needs your OK', tone: 'warn' }
  if (e && (e.status === 'working' || e.status === 'starting')) return { text: e.now || 'Working on an errand', tone: 'live' }
  const queued = view?.queue.length || 0
  if (queued) return { text: `${queued} ${queued === 1 ? 'errand' : 'errands'} waiting`, tone: 'live' }
  const st = view?.engine.state
  if (st === 'failed' || status?.state === 'error') return { text: 'Could not start', tone: 'bad' }
  if (st === 'starting' || status?.state === 'checking') return { text: 'Starting…' }
  if (view?.model.checked && !view.model.ready) return { text: 'No model yet', tone: 'warn' }
  return { text: 'Errands on the web' }
}

