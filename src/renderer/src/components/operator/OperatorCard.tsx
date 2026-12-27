// The card for the Operator in Settings, Team and usage: this month's spend against its limit, the forecast, and
// what it is doing now. It sits with the teammates' allowance cards.
import { Globe } from 'lucide-react'
import type { Account } from '@shared/types'
import { usd } from '@shared/operator-ui'
import { accentVars, cn } from '@/lib/util'
import { useStore } from '@/store'
import { openSettingsAt } from '../settings/at'
import { Orb } from '../Orb'
import { useOperatorView } from './state'

export function OperatorCard({ account }: { account: Account }) {
  const view = useOperatorView()
  const openChat = useStore((s) => s.openChat)
  const setView = useStore((s) => s.setView)
  const setModal = useStore((s) => s.setModal)
  const watch = useStore((s) => s.watch)
  const e = view?.errand
  const spend = view?.spend
  const share = spend?.limit ? Math.min(1, spend.month / spend.limit) : 0
  const ahead = spend?.limit ? spend.forecast > spend.limit : false
  const waiting = e?.status === 'needs-you'
  const working = !!e && (e.status === 'working' || e.status === 'starting')
  const engine = view?.engine.state
  const open = (): void => {
    if (e) {
      void openChat(e.chatId).then(() => {
        watch('operator')
      })
    } else openSettingsAt('Operator')
  }
  const now = waiting
    ? `Waiting for your OK: ${e?.approval?.title.replace(/^Operator wants to /, '') || e?.now}`
    : working
      ? e!.now || 'Working on an errand'
      : view?.queue.length
        ? `${view.queue.length} ${view.queue.length === 1 ? 'errand' : 'errands'} waiting`
        : engine === 'failed'
          ? 'Could not start. See Settings › Team and usage.'
          : engine === 'starting'
            ? 'Starting'
            : view?.model.checked && !view.model.ready
              ? 'No model connected yet'
              : 'Free for an errand'
  return (
    <button
      onClick={open}
      style={accentVars(account.accent)}
      className={cn(
        'flex min-w-0 flex-col rounded-[14px] bg-surface px-3.5 py-3 text-left shadow-card transition-shadow hover:shadow-float',
        waiting && 'bg-warn-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_35%,transparent)]',
      )}
    >
      <div className="flex items-center gap-2">
        <Orb account={account} size={20} live={working} phase={waiting ? 'waiting' : working ? 'tool' : 'idle'} off={engine !== 'ready'} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{account.name}</span>
        {working && <span className="tabular rounded-full bg-[var(--a-soft)] px-1.5 py-px text-[10.5px] font-medium text-[var(--a2)]">on an errand</span>}
        {waiting && <span className="rounded-full bg-warn/15 px-1.5 py-px text-[10.5px] font-medium text-warn">needs you</span>}
      </div>
      <div className="mt-2.5">
        <div className="flex items-baseline justify-between gap-2 text-[11px]">
          <span className="truncate text-ink-3">API cost this month</span>
          <span className="tabular shrink-0 text-ink-2">{spend ? `${usd(spend.month)}${spend.limit !== null ? ` of ${usd(spend.limit)}` : ''}` : '–'}</span>
        </div>
        <div className="mt-1 h-[4px] overflow-hidden rounded-full bg-line">
          {spend && spend.limit !== null && <div className={cn('h-full rounded-full transition-[width] duration-700 ease-out', spend.reached ? 'bg-bad' : ahead ? 'bg-warn' : 'bg-ok')} style={{ width: `${Math.max(share * 100, 2)}%` }} />}
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2 text-[11px]">
          <span className="truncate text-ink-3">Forecast</span>
          <span className={cn('tabular shrink-0', ahead ? 'text-warn' : 'text-ink-2')}>{spend ? `${usd(spend.forecast)}${ahead ? ', over the limit' : ''}` : '–'}</span>
        </div>
      </div>
      <div className="mt-2.5 flex min-h-[18px] items-center gap-1.5 text-[11px]">
        <Globe className="size-3 shrink-0 text-ink-3" strokeWidth={1.9} />
        <span className={cn('truncate', working ? 'shimmer-text' : waiting ? 'font-medium text-warn' : 'text-ink-3')}>{now}</span>
      </div>
    </button>
  )
}
