// The accounts of the team, a line each: who, the allowance closest to running out, and whether anything runs on it. Its
// details open on a click. It stands in Settings, Team and usage (in Mission control until 10.0).
import { useMemo } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import type { Account } from '@shared/types'
import { adviseModel, budgetOf, hoursLabel, modelForTier, type WindowBudget } from '@shared/budget'
import { isOperator } from '@shared/operator-ui'
import { isBusy, leadOf, useStore } from '@/store'
import { accentVars, cn } from '@/lib/util'
import { Button } from '../ui'
import { Orb, PaceChip } from '../Orb'

/** One account in a line: who, the allowance closest to running out, and whether anything runs on it. Details on a click. */
function AccountLine({ account, lead }: { account: Account; lead: boolean }) {
  const usage = useStore((s) => s.usage[account.id])
  const status = useStore((s) => s.statuses[account.id])
  const smart = useStore((s) => s.settings.smartModels)
  const setModal = useStore((s) => s.setModal)
  // Everything running on this account's sign-in, in any chat.
  const working = useStore((s) => Object.values(s.agents).filter((a) => isBusy(a) && (a.accountId === account.id || s.members[a.accountId]?.spawned?.base === account.id)).length)
  const budget = useMemo(() => budgetOf(usage), [usage])
  const advice = smart && account.provider === 'claude' && !account.model ? adviseModel(budget, lead ? 'lead' : 'worker') : null
  const out = status?.state === 'signed-out'
  // The allowance that matters: the one with the least left.
  const tight = useMemo(() => {
    const list: { label: string; w: WindowBudget }[] = []
    if (budget.session) list.push({ label: 'of this session', w: budget.session })
    if (budget.weekly) list.push({ label: 'of this week', w: budget.weekly })
    if (budget.top) list.push({ label: budget.top.label === 'Month' ? 'of this month' : `of ${budget.top.label} this week`, w: budget.top })
    return list.sort((a, b) => a.w.left - b.w.left)[0]
  }, [budget])
  const tier = advice ? modelForTier(status?.models || [], advice.tier)?.label || (advice.tier === 'top' ? budget.top?.label || 'its strongest model' : advice.tier === 'strong' ? 'the next model down' : 'its everyday model') : null
  const runs = tier ? `Runs ${tier}${advice?.effort ? ', high effort' : ''}: ${advice?.why}.` : account.model ? `Set to ${status?.models?.find((m) => m.value === account.model)?.label || account.model}.` : ''
  // The strongest model's own allowance is gone and the others go on: no reason for red.
  const spent = tight && tight.w === budget.top && tight.w.pace === 'out' ? budget.top.label : undefined
  const pct = tight ? Math.round(tight.w.left * 100) : 0
  // The sidebar shows this session: where another limit is the tight one, both are said, so no figure seems to be wrong.
  const now = tight && budget.session && tight.w !== budget.session ? Math.round(budget.session.left * 100) : null
  return (
    <button
      type="button"
      data-account={account.id}
      onClick={() => setModal({ kind: 'account', id: account.id })}
      style={accentVars(account.accent)}
      title={runs || undefined}
      aria-label={`${account.name}${lead ? ', lead' : ''}. ${out ? 'Signed out' : tight ? `${pct}% left ${tight.label}${now !== null ? `, ${now}% this session` : ''}` : 'Allowance not known'}. Open its details`}
      className="group/acc relative grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)] sm:grid-cols-[minmax(0,122px)_minmax(0,1fr)_auto]"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Orb account={account} size={18} live={working > 0} off={out} />
        <span className="min-w-0 truncate text-[13px] font-medium text-ink">{account.name}</span>
        {lead && <span className="shrink-0 text-[11px] text-ink-3">Lead</span>}
      </span>
      <span className="hidden min-w-0 items-center gap-3 sm:flex">
        {out ? (
          <span className="text-[12px] text-warn">Signed out</span>
        ) : tight ? (
          <>
            <span className="block h-[4px] w-[56px] shrink-0 overflow-hidden rounded-full bg-line" aria-hidden>
              <span className={cn('block h-full rounded-full', tight.w.pace === 'save' ? 'bg-warn' : tight.w.pace === 'out' && !spent ? 'bg-bad' : 'bg-ink-3')} style={{ width: `${Math.max(pct, 2)}%` }} />
            </span>
            {/* When it refills stands beside it whole, or not at all: with no room it falls onto a line that is not shown. */}
            <span className="flex h-[18px] min-w-0 flex-wrap gap-x-1 overflow-hidden text-[12px] leading-[18px] text-ink-3">
              <span className="max-w-full truncate"><span className="tabular font-medium text-ink-2">{pct}% left</span> {tight.label}</span>
              {now !== null && <span className="whitespace-nowrap">· <span className="tabular">{now}%</span> this session</span>}
              {tight.w.hours !== null && <span className="whitespace-nowrap text-ink-4">· refills in {hoursLabel(tight.w.hours)}</span>}
            </span>
          </>
        ) : (
          <span className="text-[12px] text-ink-4">Allowance not known yet</span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-ink-3">
        {/* An account with nothing left does no work: its agents wait until it refills. */}
        {working > 0 && !(tight && tight.w.pace === 'out' && !spent) && <span className="tabular">{working} working</span>}
        {!out && tight && (tight.w.pace === 'save' || tight.w.pace === 'out') && <PaceChip pace={tight.w.pace} model={spent} />}
        <ChevronRight aria-hidden className="absolute top-1/2 -right-1.5 size-3.5 -translate-y-1/2 text-ink-4 opacity-0 transition-opacity group-hover/acc:opacity-100 group-focus-visible/acc:opacity-100" />
      </span>
    </button>
  )
}

export function AccountsList() {
  const accounts = useStore((s) => s.accounts)
  const leadId = useStore((s) => leadOf(s, null, true)?.id)
  const setModal = useStore((s) => s.setModal)
  const people = accounts.filter((a) => !isOperator(a))
  return (
    <div data-accounts>
      {people.length > 0 && (
        <div className="-mx-2.5">
          {people.map((a) => (
            <AccountLine key={a.id} account={a} lead={a.id === leadId} />
          ))}
        </div>
      )}
      <Button className="mt-2" onClick={() => setModal({ kind: 'add-account' })}>
        <Plus className="size-3.5" /> Add an account
      </Button>
    </div>
  )
}
