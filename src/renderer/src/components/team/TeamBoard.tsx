// The quiet way to read the team: one line for each agent, in the same groups, with nothing moving.
// Lines out of sight are not laid out, so two hundred cost little more than twenty.

import { memo, useMemo, useState } from 'react'
import { ChevronDown, CornerDownRight } from 'lucide-react'
import type { Account } from '@shared/types'
import { accentVars, cn, duration } from '@/lib/util'
import { Orb } from '../Orb'
import { isFinished, sections, LABEL } from './model'
import type { Fact } from './facts'
import { Since, StatusMark, TONE, speak } from './parts'

const COLS = 'grid grid-cols-[minmax(0,1fr)_64px] items-center gap-x-4 px-3 @[720px]:grid-cols-[minmax(120px,168px)_minmax(0,1.3fr)_minmax(0,1fr)_64px] @[940px]:grid-cols-[minmax(130px,190px)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(90px,150px)_64px]'

const Row = memo(function Row({ account, fact, lead, by, onOpen }: { account: Account; fact: Fact; lead?: boolean; by?: string; onOpen(id: string): void }) {
  const busy = fact.status === 'working' || fact.status === 'needs'
  return (
    <button
      data-agent-card={account.id}
      onClick={() => onOpen(account.id)}
      aria-label={speak(account, fact, !!lead, by)}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 44px', ...accentVars(account.accent) }}
      className={cn(COLS, 'min-h-11 w-full rounded-[10px] py-1.5 text-left hover:bg-hover', fact.status === 'needs' && 'bg-warn-soft')}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Orb account={account} size={20} off={fact.status === 'off' || fact.status === 'gone'} />
        <span className="truncate text-[13px] font-medium">{account.name}</span>
        {lead && <span className="text-[11.5px] text-ink-3">Lead</span>}
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-2 pl-[30px] text-[12.5px] @[720px]:col-span-1 @[720px]:pl-0">
        <StatusMark status={fact.status} className="shrink-0" />
        <span className={cn('truncate', TONE[fact.status] || (busy ? 'text-ink' : 'text-ink-3'))}>{fact.now || LABEL[fact.status]}</span>
      </span>
      <span className="hidden truncate text-[12.5px] text-ink-2 @[720px]:block">{fact.task}</span>
      <span className="hidden truncate text-[12px] text-ink-3 @[940px]:block">{fact.model}</span>
      <span className="row-start-1 text-right text-[12px] text-ink-3 @[720px]:row-start-auto @max-[720px]:col-start-2">{fact.since > 0 ? <Since at={fact.since} /> : fact.took > 0 ? <span className="tabular">{duration(fact.took)}</span> : null}</span>
    </button>
  )
})

const NONE: Fact = { id: '', status: 'free', now: '', task: '', taskId: '', brief: '', model: '', since: 0, took: 0, carries: 0, carriesBusy: 0, trouble: '' }

export function TeamList({ team, leadId, facts, onOpen }: { team: Account[]; leadId: string | undefined; facts: Map<string, Fact>; onOpen(id: string): void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const of = (id: string): Fact => facts.get(id) || NONE
  const lead = team.find((a) => a.id === leadId) || team[0]
  const order = team.map((a) => of(a.id).status).join()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => sections(team, lead?.id, (a) => of(a.id).status), [team, lead?.id, order])
  const names = useMemo(() => new Map(team.map((a) => [a.id, a.name])), [team])
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-8 [scrollbar-gutter:stable]">
      <div className="mx-auto max-w-[1240px]">
        {lead && <Row account={lead} fact={of(lead.id)} lead onOpen={onOpen} />}
        {list.map((s) => {
          const live = s.members.filter((m) => !isFinished(of(m.id).status))
          const done = s.members.length - live.length
          const all = !!open[s.key] || !live.length && s.members.length <= 6
          return (
            <section key={s.key} className="mt-4" aria-label={s.label}>
              <h3 className="flex h-8 items-center gap-2 border-b border-line px-3 text-[12.5px] font-semibold">
                {s.parent && <CornerDownRight className="size-3.5 text-ink-4" strokeWidth={1.9} />}
                {s.label} <span className="tabular font-normal text-ink-3">{s.members.length}</span>
              </h3>
              <div className="pt-1">
                {(all ? s.members : live).map((m) => <Row key={m.id} account={m} fact={of(m.id)} by={m.spawned ? names.get(m.spawned.by) : undefined} onOpen={onOpen} />)}
                {done > 0 && (live.length > 0 || s.members.length > 6) && (
                  <button onClick={() => setOpen((o) => ({ ...o, [s.key]: !all }))} aria-expanded={all} className="flex h-8 items-center gap-2 rounded-[8px] px-3 text-[12px] text-ink-3 hover:bg-hover hover:text-ink">
                    <ChevronDown className={cn('size-3.5 transition-transform', !all && '-rotate-90')} />
                    {all ? 'Hide the finished ones' : `${done} finished`}
                  </button>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
