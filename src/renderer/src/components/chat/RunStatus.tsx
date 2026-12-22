import { memo, useEffect, useState } from 'react'
import { Activity, ArrowUpRight, Check, ChevronUp, Clock3, Hourglass, MessageCircleQuestion, Monitor, RefreshCw, X } from 'lucide-react'
import { Popover } from 'radix-ui'
import type { AgentState } from '@shared/types'
import { activeRuns, canRefreshActivity, compareActivity, runActivity, runClock, sinceEvent, type LocalCheck } from '@shared/run-activity'
import { agentKey, focusOf, useChatAgents, useStore } from '@/store'
import { api, cn, effortLabel, prettyModel } from '@/lib/util'
import { Orb } from '../Orb'
import { revealItem } from './Transcript'
import './run-status.css'

const answers: Record<LocalCheck, string> = {
  open: 'Ensemble has this run open',
  ended: 'This run has ended on this computer',
  changed: 'A different run is open now',
  unavailable: 'Ensemble did not respond to the check',
}

/** Only mounted when a person opens details. Never ping a provider or retry a prompt. */
function LocalStatus({ state }: { state: AgentState }) {
  const [attempt, setAttempt] = useState({ refresh: false })
  const [result, setResult] = useState<{ status: LocalCheck; time: string }>()
  const { chatId, accountId, runId } = state
  const refresh = result?.status === 'ended' || result?.status === 'changed'
  useEffect(() => {
    let pending = true
    const finish = (status: LocalCheck): void => {
      if (!pending) return
      pending = false
      clearTimeout(timeout)
      setResult({ status, time: new Date().toLocaleTimeString() })
    }
    const timeout = setTimeout(() => finish('unavailable'), 4000)
    api.checkActivity(chatId, accountId, attempt.refresh).then(
      current => {
        if (!pending) return
        if (!attempt.refresh) return finish(compareActivity(state, current))
        if (!current) return finish('unavailable')
        const k = agentKey(chatId, accountId)
        useStore.setState(s => s.chatId === chatId && canRefreshActivity(s.agents[k], state, current)
          ? { agents: { ...s.agents, [k]: current } } : s)
        finish(compareActivity(state, current))
      },
      () => finish('unavailable'),
    )
    return () => { pending = false; clearTimeout(timeout) }
  }, [chatId, accountId, runId, attempt])
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 text-[12px]" role="status" data-run-check={result?.status || 'checking'}>
          <div className="flex items-center gap-1.5 font-medium">
            {result?.status === 'open' && <Monitor aria-hidden className="size-3.5 shrink-0 text-ink-2" />}
            {result ? answers[result.status] : 'Checking this computer…'}
          </div>
          <div className="mt-0.5 text-[11.5px] text-ink-3">{result ? 'Checked at ' + result.time : 'Local check'}</div>
        </div>
        <button type="button" disabled={!result} onClick={() => { setResult(undefined); setAttempt({ refresh }) }}
          className="run-action shrink-0" aria-label={refresh ? 'Refresh displayed status' : 'Check local run again'}>
          <RefreshCw className={cn('size-3', !result && 'motion-safe:animate-spin')} /> {refresh ? 'Refresh status' : 'Check again'}
        </button>
      </div>
      <p className="mt-2 text-[11.5px] leading-[1.5] text-ink-3">
        This only checks Ensemble. It uses no allowance and can’t confirm what the remote model is doing.
      </p>
    </div>
  )
}

function latestLabel(at: number | undefined) {
  if (at === undefined || !Number.isFinite(at) || at < 0) return 'No label'
  const ms = Math.floor(at * 1000 + 1e-6)
  return runClock(ms) + '.' + String(ms % 1000).padStart(3, '0')
}

function ReviewTimes({ step }: { step: NonNullable<AgentState['reviewActivity']> }) {
  return <div data-review-times className="mt-2.5 border-t border-line pt-2.5 text-[12px]">
    <p className="flex items-center justify-between gap-2">
      <span className="font-medium text-ink">Clip {step.clip} of {step.total}</span>
      <span className="text-ink-3">{step.pages} {step.pages === 1 ? 'page' : 'pages'} returned</span>
    </p>
    <dl className="mt-1 grid grid-cols-2 gap-x-2 text-ink-2">
      <div><dt>Last picture</dt><dd className="text-[14px] font-medium text-ink tabular-nums">{latestLabel(step.picture)}</dd></div>
      <div><dt>Last sound end</dt><dd className="text-[14px] font-medium text-ink tabular-nums">{step.silent ? 'No audio track' : latestLabel(step.sound)}</dd></div>
    </dl>
    <p className="mt-1 leading-snug text-ink-3">{step.shortened ? 'Some records were shortened. ' : ''}Time labels can have gaps. The next chat save includes a restart point.</p>
  </div>
}

function Details({ selected, all, now, choose, show }: {
  selected: AgentState; all: AgentState[]; now: number; choose(id: string): void; show(st: AgentState): void
}) {
  const members = useStore(s => s.members)
  const trail = useStore(s => s.trail[agentKey(selected.chatId, selected.accountId)])
  const info = runActivity(selected, now)
  const account = members[selected.accountId]
  const model = prettyModel(selected.model || selected.requestedModel).replace(/^GPT-([\d.]+)-astra$/i, 'Astra $1')
  const previous = trail?.filter(step => step.ts >= (selected.turnStartedAt || 0) && step.text !== info.label).slice(-2) || []
  return (
    <>
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-[14px] font-semibold">Run details</h2>
        <Popover.Close aria-label="Close run details" className="rounded-lg p-1 text-ink-3 hover:bg-hover hover:text-ink"><X className="size-4" /></Popover.Close>
      </div>
      {all.length > 1 && <div className="my-2 max-h-[142px] overflow-y-auto rounded-[10px] bg-surface-2 p-1" aria-label="Active teammates">
        {all.map(st => {
          const person = members[st.accountId]
          const other = runActivity(st, now)
          return <button type="button" key={st.accountId} onClick={() => choose(st.accountId)} aria-pressed={selected.accountId === st.accountId}
            className={cn('flex h-8 w-full items-center gap-2 rounded-[7px] px-2 text-left text-[12px] hover:bg-hover',
              selected.accountId === st.accountId && 'bg-raised shadow-sm')}>
            <Check aria-hidden className={cn('size-3.5 shrink-0 text-link', selected.accountId !== st.accountId && 'invisible')} />
            {person && <Orb account={person} size={16} />}
            <span className="min-w-0 flex-1 truncate font-medium">{person?.name || 'Teammate'}</span>
            <span className={cn('truncate text-ink-3', other.waiting && 'text-warn')}>{other.summary}</span>
            <span className="tabular-nums">{other.clock}</span>
          </button>
        })}
      </div>}
      <div className="mt-2 flex items-center gap-2.5">
        {account && <Orb account={account} size={28} />}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{account?.name || 'Teammate'}</div>
          {(model || selected.requestedEffort) && <div title="Model and reasoning effort requested for this run" className="truncate text-[12px] text-ink-3">
            {[model, effortLabel(selected.requestedEffort)].filter(Boolean).join(' · ')}
          </div>}
        </div>
        <div className="text-right"><div className="text-[16px] font-medium tabular-nums">{info.clock}</div><div className="text-[11px] text-ink-3">Elapsed</div></div>
      </div>
      <div className="mt-3 rounded-[11px] bg-surface-2 px-3 py-2.5">
        <p className="font-medium [overflow-wrap:anywhere]">{info.label}</p>
        <p className="mt-0.5 text-[12px] text-ink-2">{info.detail}</p>
        {!!selected.toolHeartbeatAt && <p className="mt-0.5 text-[12px] text-ink-2">Tool checked in {sinceEvent(now - selected.toolHeartbeatAt)} ago</p>}
        {info.quiet && !info.waiting && <p className="mt-2 text-[12px] leading-[1.5] text-ink-2">
          {info.toolAlive ? 'The tool is checking in while you wait for output.' : 'Long reasoning and commands can go quiet. You can keep working while you wait.'}
        </p>}
        {selected.reviewActivity && <ReviewTimes step={selected.reviewActivity} />}
        {previous.length > 0 && !selected.reviewActivity && <div className="mt-2 border-t border-line pt-1.5 text-[12px] text-ink-3">
          {previous.map((step, i) => <div className="flex items-baseline gap-2" key={i}>
            <span className="shrink-0 tabular-nums">{runClock(step.ts - (selected.turnStartedAt || step.ts))}</span>
            <span className="truncate" title={step.text}>{step.text}</span>
          </div>)}
        </div>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-[12px]">
        <span className="text-ink-3">{selected.steps || 0} tool {selected.steps === 1 ? 'step' : 'steps'}{selected.queued ? ' · ' + selected.queued + ' queued' : ''}</span>
        <button type="button" className="run-action" onClick={() => show(selected)}>
          {info.waiting ? 'Review request' : 'View conversation'} <ArrowUpRight className="size-3.5" />
        </button>
      </div>
      <LocalStatus key={selected.runId || selected.accountId} state={selected} />
    </>
  )
}

function ActivityBar({ runs }: { runs: AgentState[] }) {
  const [now, setNow] = useState(Date.now)
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState<string>()
  const first = runs[0]
  const person = useStore(s => s.members[first.accountId])
  const queuedId = useStore(s => first.queued ? (s.items[agentKey(first.chatId, first.accountId)] || []).find(i => i.kind === 'user' && i.queued)?.id : undefined)
  const setFocus = useStore(s => s.setFocus)
  useEffect(() => {
    const tick = (): void => setNow(Date.now())
    const timer = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  const info = runActivity(first, now)
  const quiet = info.quiet && !info.toolAlive
  const needs = runs.filter(st => st.phase === 'waiting').length
  const show = (st: AgentState): void => {
    setOpen(false)
    setFocus(st.accountId)
    if (st.pendingItemId) revealItem(st.chatId, st.accountId, st.pendingItemId)
  }
  const selected = runs.find(st => st.accountId === choice) || first
  const Icon = info.waiting ? MessageCircleQuestion : quiet ? Hourglass : !first.lastSignalAt ? Clock3 : Activity
  const who = person?.name || 'Teammate'
  const others = runs.length - 1
  return (
    <div className="run-wrap mx-auto flex w-full max-w-[820px] shrink-0 items-center gap-1 px-7 pb-1.5" data-run-status={info.waiting ? 'waiting' : quiet ? 'quiet' : 'active'}>
      <span role="status" className="sr-only">{who}{info.waiting ? ' needs your attention' : quiet ? ' has had no updates for a minute' : ' has an active run'}</span>
      <Popover.Root open={open} onOpenChange={value => { setOpen(value); setChoice(undefined) }}>
        <Popover.Trigger asChild>
          <button type="button" aria-label={'Run details for ' + who + (others ? ' and ' + others + ' more' : '')} className="run-trigger" title="See run details and check this computer">
            <Icon aria-hidden className={cn('size-4 shrink-0', info.waiting ? 'text-warn' : quiet ? 'text-ink-2' : 'text-link')} />
            <span className="run-person truncate font-medium text-ink">{who}</span>
            {others > 0 && <span className="run-count">+{others}</span>}
            <span className="min-w-0 flex-1 truncate text-ink-2" title={info.label}>{first.reviewActivity && !info.waiting && <span data-review-step>Clip {first.reviewActivity.clip}/{first.reviewActivity.total} &middot; </span>}{info.label}</span>
            {!!first.queued && <span className="run-queue shrink-0">{first.queued} queued</span>}
            <span className={cn('run-freshness shrink-0', info.waiting ? 'font-medium text-warn' : quiet && 'font-medium text-ink-2')}>
              {needs > 1 ? needs + ' need you' : info.summary}
            </span>
            <span role="timer" aria-label="Total elapsed time" className="run-clock shrink-0 font-medium tabular-nums text-ink-2">{info.clock}</span>
            <ChevronUp aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-180')} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content aria-label="Run details" side="top" align="end" sideOffset={6} collisionPadding={14}
            className="run-details no-drag z-[70] w-[386px] max-w-[92vw] overflow-y-auto rounded-[16px] bg-raised p-4 text-[13px] text-ink shadow-pop outline-none">
            <Details selected={selected} all={runs} now={now} choose={setChoice} show={show} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {info.waiting && <button type="button" className="run-action shrink-0 text-warn" onClick={() => show(first)}>Review <ArrowUpRight className="size-3.5" /></button>}
      {/* A message waiting behind a quiet run: straight to it, where Send now, Edit and Take back are. */}
      {!info.waiting && queuedId && (
        <button type="button" className="run-action shrink-0" title="Your waiting message: send it now, change it or take it back"
          onClick={() => { setFocus(first.accountId); revealItem(first.chatId, first.accountId, queuedId) }}>
          Waiting message <ArrowUpRight className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/** Kept out of the scrolling transcript. Even long replies and quiet tools retain a visible clock. */
export const RunStatus = memo(function RunStatus({ chatId }: { chatId: string }) {
  const states = useChatAgents(chatId)
  const focus = useStore(focusOf)
  const runs = activeRuns(states, focus)
  return runs.length ? <ActivityBar key={chatId} runs={runs} /> : null
})
