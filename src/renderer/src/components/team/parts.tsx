// Small parts the Team stage and the Team list share.

import './styles'
import { memo, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { HoverCard } from 'radix-ui'
import { Check, Minus } from 'lucide-react'
import type { Account } from '@shared/types'
import { taskUsageLine } from '@shared/usage-report'
import { agentKey, useStore } from '@/store'
import { accentVars, cn, duration } from '@/lib/util'
import { friendlyError } from '@/lib/friendlyError'
import { plain } from '../auto/plain'
import { LABEL, waitsFor, type Status } from './model'
import type { Fact } from './facts'

export function StatusMark({ status, className }: { status: Status; className?: string }) {
  if (status === 'done') return <Check className={cn('size-3 text-ok', className)} strokeWidth={2.6} />
  if (status === 'gone') return <Minus className={cn('size-3 text-ink-4', className)} strokeWidth={2.4} />
  return (
    <span
      className={cn(
        'inline-block size-[7px] shrink-0 rounded-full',
        status === 'working' && 'bg-link',
        status === 'needs' && 'bg-warn shadow-[0_0_0_3px_var(--warn-soft)]',
        status === 'problem' && 'bg-bad',
        status === 'queued' && 'shadow-[inset_0_0_0_1.5px_var(--ink-4)]',
        (status === 'free' || status === 'off') && 'bg-ink-4/60',
        className,
      )}
    />
  )
}

/** An agent's face on the stage. `live` turns a rim of light around it while it works. */
export const Ball = memo(function Ball({ account, size, live, calm, className }: { account: Account; size: number; live?: boolean; calm?: boolean; className?: string }) {
  return <span aria-hidden className={cn('ts-ball', className)} data-live={live || undefined} data-calm={calm || undefined} style={{ width: size, height: size, fontSize: size, ...accentVars(account.accent) } as CSSProperties} />
})

// One clock for every running time on screen, and none at all while nothing is running.
const watchers = new Set<() => void>()
let clock: ReturnType<typeof setInterval> | undefined
let second = 0
const watch = (f: () => void): (() => void) => {
  watchers.add(f)
  clock ||= setInterval(() => {
    second++
    for (const w of watchers) w()
  }, 1000)
  return () => {
    watchers.delete(f)
    if (!watchers.size && clock) {
      clearInterval(clock)
      clock = undefined
    }
  }
}

/** Something that changes with the time, looked at once a second and drawn again only when it reads differently. */
export const useEachSecond = <T extends string | number>(read: () => T): T => useSyncExternalStore(watch, read)

/** How long something has been under way; only this bit of text is drawn again each second. */
export function Since({ at, className }: { at: number; className?: string }) {
  useSyncExternalStore(watch, () => second)
  return <span className={cn('tabular shrink-0', className)}>{duration(Date.now() - at)}</span>
}

export const TONE: Partial<Record<Status, string>> = { needs: 'text-warn', problem: 'text-bad', off: 'text-warn' }

/** What a screen reader hears for an agent. */
export function speak(a: Account, f: Fact, lead: boolean, by?: string): string {
  const now = f.now && f.now !== LABEL[f.status] ? `: ${f.now}` : ''
  return `${a.name}${lead ? ', the lead' : ''}. ${LABEL[f.status]}${now}.${f.task ? ` Task: ${f.task}.` : ''}${by ? ` Started by ${by}.` : ''}`
}

function Details({ chatId, account, fact, lead }: { chatId: string; account: Account; fact: Fact; lead: boolean }) {
  const st = useStore((s) => s.agents[agentKey(chatId, account.id)])
  const tasks = useStore((s) => s.tasks[chatId])
  const task = tasks?.find((t) => t.id === fact.taskId)
  const members = useStore((s) => s.members)
  const nameOf = (id: string | undefined): string | undefined => (id ? members[id]?.name : undefined)
  const after = waitsFor(task, 'after', tasks || [], nameOf)
  const problem = friendlyError(st?.error)
  const row = (k: string, v: ReactNode): ReactNode =>
    v ? (
      <div className="flex gap-3 text-[12px] leading-[17px]">
        <span className="w-[72px] shrink-0 text-ink-3">{k}</span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ink-2">{v}</span>
      </div>
    ) : null
  return (
    <div className="ts w-[312px] space-y-2.5 !bg-transparent">
      <div className="flex items-center gap-2.5">
        <Ball account={account} size={30} calm={fact.status === 'off' || fact.status === 'gone'} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">
            {account.name} {lead && <span className="text-[11px] font-normal text-ink-3">Lead</span>}
          </div>
          <div className="truncate text-[11.5px] text-ink-3">{account.role?.trim() || (account.spawned ? 'Agent' : 'Teammate')}</div>
        </div>
        <span className={cn('flex items-center gap-1.5 text-[11.5px] font-medium', TONE[fact.status] || 'text-ink-2')}>
          <StatusMark status={fact.status} /> {LABEL[fact.status]}
        </span>
      </div>
      <div className="space-y-1.5">
        {row('Now', fact.status === 'done' ? null : fact.now)}
        {row('Task', task?.title)}
        {task?.brief && task.brief !== task.title && row('Brief', <span className="line-clamp-4">{plain(task.brief)}</span>)}
        {row('Lined up after', task?.status === 'queued' && after)}
        {row('Model', fact.model)}
        {row('Started by', account.spawned ? nameOf(account.spawned.by) || 'a teammate' : null)}
        {row('Runs on', account.spawned ? `${nameOf(account.spawned.base) || 'another'} account` : null)}
        {row('Carries', fact.carries ? `${fact.carries} ${fact.carries === 1 ? 'agent' : 'agents'} on this account${fact.carriesBusy ? `, ${fact.carriesBusy} working` : ''}` : null)}
        {row('Usage', fact.trouble)}
        {row('Why this model', st?.modelWhy || task?.modelWhy)}
        {row('Problem', fact.status === 'problem' && problem.details)}
        {row('Took', fact.took > 0 && duration(fact.took))}
        {row('Used', task?.usage?.turns ? taskUsageLine(task.usage) : null)}
      </div>
      <div className="border-t border-line pt-2 text-[11px] text-ink-3">Click to open its chat</div>
    </div>
  )
}

/** Everything about an agent that does not fit on its card, shown when you rest on it. */
export function Hover({ chatId, account, fact, lead = false, children }: { chatId: string; account: Account; fact: Fact; lead?: boolean; children: ReactNode }) {
  return (
    <HoverCard.Root openDelay={520} closeDelay={60}>
      <HoverCard.Trigger asChild>{children}</HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content side="bottom" align="start" sideOffset={8} collisionPadding={12} className="z-[70] animate-fade-in rounded-[14px] bg-raised p-3.5 shadow-pop">
          <Details chatId={chatId} account={account} fact={fact} lead={lead} />
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  )
}
