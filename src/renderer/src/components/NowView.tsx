import { PROVIDER_NAMES } from '@shared/types'
import { ActivityLabel } from './ActivityLabel'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, MoonStar, ArrowUpRight, Check, CircleDashed, CornerDownRight, FolderOpen, GitMerge, ListChecks, Maximize2, MessageSquareText, Pause, Play, Repeat, RotateCcw, Search, ShieldQuestion, Sparkles, Square, SquarePen, Target, TriangleAlert, X } from 'lucide-react'
import { countdown, goalLine, goalOpen, liveLoops, loopLine } from '@shared/auto'
import type { Account, AgentState, Chat, Item, Task } from '@shared/types'
import { adviseModel, budgetOf, hoursLabel, modelForTier, type WindowBudget } from '@shared/budget'
import { agentKey, isBusy, leadOf, teamOf, useAccounts, useStore, type Step } from '@/store'
import { accentVars, api, cn, duration, folderLabel, prettyModel, relative } from '@/lib/util'
import { compactNumber, planFrom } from '@/lib/derive'
import { Button, IconButton, Kbd, Segmented, Tip } from './ui'
import { UsageView } from './UsageView'
import { Orb, OrbStack, PaceChip } from './Orb'
import { useElapsed } from './chat/Cards'
import { useNow } from './auto/shared'
import { plain } from './auto/plain'
import { NeuralNetwork, cardHeight, useNeural } from './ultra/neural/Neural'
import { Bench, NeuralNumbers, openNetwork } from './ultra/neural/NetworkView'
import { UltraGlyph, UltraWord } from './ultra/Ultra'
import { groupAgents, type AgentGroup } from './ultra/groups'
import { isOperator } from '@shared/operator-ui'
import { OperatorCard } from './operator/OperatorCard'
import { NeedsYouList } from './NeedsYou'
import { openAway } from './away/state'
import { goWant, onWaitingAsk, takeWaitingAsk, useWants } from '@/lib/goto'
import { blocking, wantDetail, type Want } from '@/lib/travel'
import { boardOf, findChats, pruneQuiet, RECENT_MS } from '@/lib/board'

const EMPTY: Item[] = []
const NO_TASKS: Task[] = []
const NO_STEPS: Step[] = []

/** How one account's allowance stands, and what the app is running on it because of that. */
function AllowanceCard({ account, lead }: { account: Account; lead: boolean }) {
  const usage = useStore((s) => s.usage[account.id])
  const status = useStore((s) => s.statuses[account.id])
  const smart = useStore((s) => s.settings.smartModels)
  const setModal = useStore((s) => s.setModal)
  // Everything running on this account's sign-in, in any chat.
  const working = useStore((s) => Object.values(s.agents).filter((a) => isBusy(a) && (a.accountId === account.id || s.members[a.accountId]?.spawned?.base === account.id)).length)
  const budget = useMemo(() => budgetOf(usage), [usage])
  const advice = smart && account.provider === 'claude' && !account.model ? adviseModel(budget, lead ? 'lead' : 'worker') : null
  const out = status?.state === 'signed-out'
  const bar = (label: string, w: WindowBudget | undefined, resets = true) => (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="min-w-0 truncate text-ink-3">
          {label}
          {w && w.hours !== null && resets && <span className="text-ink-4"> · refills in {hoursLabel(w.hours)}</span>}
        </span>
        <span className="tabular shrink-0 text-ink-2">{w ? `${Math.round(w.left * 100)}% left` : 'Not known'}</span>
      </div>
      <div className="mt-1 h-[4px] overflow-hidden rounded-full bg-line">
        {w && (
          <div
            className={cn('h-full rounded-full transition-[width] duration-700 ease-out', w.pace === 'spend' ? 'bg-ok' : w.pace === 'save' ? 'bg-warn' : w.pace === 'out' ? 'bg-bad' : 'bg-ink-3')}
            style={{ width: `${Math.max(w.left * 100, 2)}%` }}
          />
        )}
      </div>
    </div>
  )
  // The model that advice comes to on this account, by name.
  const tier = advice ? modelForTier(status?.models || [], advice.tier)?.label || (advice.tier === 'top' ? budget.top?.label || 'its strongest model' : advice.tier === 'strong' ? 'the next model down' : 'its everyday model') : null
  return (
    <button
      onClick={() => setModal({ kind: 'account', id: account.id })}
      style={accentVars(account.accent)}
      className="flex min-w-0 flex-col rounded-[14px] bg-surface px-3.5 py-3 text-left shadow-card transition-shadow hover:shadow-float"
    >
      <div className="flex items-center gap-2">
        <Orb account={account} size={20} live={working > 0} off={out} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{account.name}</span>
        {lead && <span className="text-[10.5px] text-ink-3">Lead</span>}
        {working > 0 && <span className="tabular rounded-full bg-[var(--a-soft)] px-1.5 py-px text-[10.5px] font-medium text-[var(--a2)]">{working} working</span>}
      </div>
      {out ? (
        <div className="mt-3 text-[12px] text-warn">Signed out</div>
      ) : (
        <>
          <div className="mt-2.5 space-y-2">
            {bar('This session', budget.session)}
            {bar('This week', budget.weekly)}
            {/* It comes back with the week, whose time is on the line above. */}
            {budget.top && bar(`${budget.top.label} this week`, budget.top, budget.top.hours !== budget.weekly?.hours)}
          </div>
          <div className="mt-2.5 flex min-h-[18px] items-center gap-1.5 text-[11px]">
            {budget.weekly && <PaceChip pace={budget.top && budget.top.pace !== 'steady' ? budget.top.pace : budget.weekly.pace} />}
            {tier ? (
              <Tip side="bottom" label={`${advice?.why}.`}>
                <span className="flex min-w-0 items-center gap-1 text-ink-3">
                  <Sparkles className="size-3 shrink-0" strokeWidth={1.9} />
                  <span className="truncate">
                    Runs {tier}
                    {advice?.effort ? ', high effort' : ''}
                  </span>
                </span>
              </Tip>
            ) : account.model ? (
              <span className="truncate text-ink-3">Set to {status?.models?.find((m) => m.value === account.model)?.label || account.model}</span>
            ) : null}
          </div>
        </>
      )}
    </button>
  )
}

/** One agent at work: what it is doing now, the last few things it did, and what it was asked. */
const AgentCard = memo(function AgentCard({ chatId, account, lead, by, onOpen }: { chatId: string; account: Account; lead: boolean; by?: Account; onOpen(accountId: string): void }) {
  const k = agentKey(chatId, account.id)
  const st = useStore((s): AgentState | undefined => s.agents[k])
  const trail = useStore((s) => s.trail[k] ?? NO_STEPS)
  const task = useStore((s) => (st?.taskId ? (s.tasks[chatId] ?? NO_TASKS).find((t) => t.id === st.taskId) : undefined))
  const busy = isBusy(st)
  const waiting = st?.phase === 'waiting'
  const elapsed = useElapsed(busy ? st?.turnStartedAt : undefined)
  const earlier = trail.slice(0, -1).slice(-3)
  return (
    <button
      onClick={() => onOpen(account.id)}
      style={accentVars(account.accent)}
      className={cn(
        'group/a flex min-w-0 flex-col rounded-[13px] bg-surface-2 px-3 py-2.5 text-left transition-shadow',
        busy ? 'shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--a2)_38%,var(--line))]' : 'shadow-[inset_0_0_0_1px_var(--line)]',
        waiting && 'bg-warn-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_35%,transparent)]',
      )}
    >
      <div className="flex w-full items-center gap-2">
        <Orb account={account} size={account.spawned ? 18 : 22} phase={st?.phase} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="truncate text-[12.5px] font-semibold">{account.name}</span>
            {lead && <span className="text-[10.5px] text-ink-3">Lead</span>}
            {by && (
              <span className="flex min-w-0 items-center gap-0.5 text-[10.5px] text-ink-4">
                <CornerDownRight className="size-2.5 shrink-0" />
                <span className="truncate">{by.name}</span>
              </span>
            )}
          </span>
        </span>
        {busy && !waiting && elapsed >= 1000 && <span className="tabular shrink-0 text-[10.5px] text-ink-4">{duration(elapsed)}</span>}
        <ArrowUpRight className="size-3 shrink-0 text-ink-4 opacity-0 transition-opacity group-hover/a:opacity-100" />
      </div>
      {(task || account.spawned) && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-ink-2">
          <ListChecks className="size-3 shrink-0 text-ink-4" strokeWidth={1.9} />
          <span className="truncate">{task ? task.title : account.role}</span>
        </div>
      )}
      <div className="mt-1.5 min-h-[17px] text-[12px] leading-[17px]">
        {waiting ? (
          <span className="flex items-center gap-1 font-medium text-warn">
            <ShieldQuestion className="size-3.5" /> {st?.activity || 'Needs your OK'}
          </span>
        ) : busy ? (
          <ActivityLabel state={st} className="block truncate" />
        ) : st?.phase === 'error' ? (
          <span className="text-bad">Stopped with a problem</span>
        ) : (
          <span className="text-ink-4">Idle</span>
        )}
      </div>
      {busy && earlier.length > 0 && (
        <ol className="mt-1 space-y-px border-l border-line-2 pl-2">
          {earlier.map((s, i) => (
            <li key={`${s.ts}-${i}`} className="flex items-center gap-1.5 text-[11px] leading-[16px] text-ink-3">
              <Check className="size-2.5 shrink-0 text-ink-4" strokeWidth={3} />
              <span className="truncate">{s.text}</span>
            </li>
          ))}
        </ol>
      )}
      {busy && (
        <div className="mt-2 flex items-center gap-2 text-[10.5px] text-ink-4">
          <span className="min-w-0 flex-1 truncate">{prettyModel(st?.model) || PROVIDER_NAMES[account.provider]}</span>
          {!!st?.steps && (
            <span className="tabular shrink-0">
              {st.steps} {st.steps === 1 ? 'step' : 'steps'}
            </span>
          )}
          {st?.context && <span className="tabular shrink-0">{compactNumber(st.context.used)} in memory</span>}
        </div>
      )}
    </button>
  )
})

const MAX_CARDS = 8

/** Several agents of one kind at work, as one card: their faces, how many, and what each is doing. */
function GroupCard({ chatId, group, onOpen }: { chatId: string; group: AgentGroup; onOpen(accountId: string): void }) {
  const lines = useStore((s) => group.members.map((a) => s.agents[agentKey(chatId, a.id)]?.activity || 'Working').join('\n'))
  const acts = lines.split('\n')
  const shown = group.members.slice(0, 4)
  return (
    <div className="flex min-w-0 flex-col rounded-[13px] bg-surface-2 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex w-full items-center gap-2">
        <OrbStack accounts={group.members.map((a) => ({ ...a, live: false }))} size={18} max={4} />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{group.label}</span>
        <span className="tabular shrink-0 text-[11px] text-ink-3">{group.members.length} working</span>
      </div>
      <ul className="mt-1.5 space-y-px">
        {shown.map((a, i) => (
          <li key={a.id}>
            <button onClick={() => onOpen(a.id)} className="flex w-full items-center gap-1.5 rounded-[6px] text-left text-[11.5px] leading-[18px] hover:bg-hover">
              <Orb account={a} size={11} />
              <span className="w-[60px] shrink-0 truncate font-medium text-ink-2">{a.name}</span>
              <span className="shimmer-text min-w-0 flex-1 truncate">{acts[i]}</span>
            </button>
          </li>
        ))}
      </ul>
      {group.members.length > shown.length && <div className="mt-1 text-[11px] text-ink-4">and {group.members.length - shown.length} more</div>}
    </div>
  )
}

/** The team of one chat as a small network, with its numbers and a way into the full view. */
function NetworkCard({ chatId, ultra, onOpen }: { chatId: string; ultra: boolean; onOpen(id: string): void }) {
  const { net } = useNeural(chatId)
  return (
    <div className={cn('group/net relative mt-3 overflow-hidden rounded-[13px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]', ultra && 'ux-ultra-frame')}>
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <NeuralNumbers chatId={chatId} className="flex-1 text-[11.5px]" />
        <button
          onClick={() => openNetwork(chatId)}
          className="flex h-6 shrink-0 items-center gap-1 rounded-[7px] px-2 text-[11.5px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
        >
          <Maximize2 className="size-3" /> See the whole team
        </button>
      </div>
      <NeuralNetwork chatId={chatId} variant="card" height={cardHeight(net)} bg={ultra ? 'var(--surface)' : 'var(--surface-2)'} onOpen={onOpen} />
      <Bench chatId={chatId} onOpen={onOpen} className="px-3 pb-2" />
    </div>
  )
}

/** A chat the team is working in: its plan, and everyone who is busy there. */
function ChatCard({ chat, accounts, leadId, want }: { chat: Chat; accounts: Account[]; leadId: string | undefined; want?: Want }) {
  const openChat = useStore((s) => s.openChat)
  const setView = useStore((s) => s.setView)
  const ensureLoaded = useStore((s) => s.ensureLoaded)
  const home = useStore((s) => s.env.home)
  const folder = useStore((s) => s.folders.find((f) => f.id === chat.folderId)?.name)
  const lead = chat.leadId || leadId
  const team = useMemo(() => teamOf(accounts, lead, chat.agents), [accounts, lead, chat.agents])
  // Who is busy here, as a string, so the card redraws when that changes and not on every word.
  const sig = useStore((s) => team.map((a) => (isBusy(s.agents[agentKey(chat.id, a.id)]) ? a.id : '')).join('|'))
  const tasks = useStore((s) => s.tasks[chat.id] ?? NO_TASKS)
  const leadItems = useStore((s) => (lead ? s.items[agentKey(chat.id, lead)] : undefined) ?? EMPTY)
  // When the longest-running reply here began; 0 when nobody is at work.
  const started = useStore((s) => {
    let first = 0
    for (const a of team) {
      const st = s.agents[agentKey(chat.id, a.id)]
      if (isBusy(st) && st?.turnStartedAt && (!first || st.turnStartedAt < first)) first = st.turnStartedAt
    }
    return first
  })
  const elapsed = useElapsed(started || undefined)

  // The plan and the tasks live in the chat's own records: read them without opening the chat.
  useEffect(() => {
    void ensureLoaded(chat.id).catch(() => undefined)
  }, [chat.id, ensureLoaded])

  const working = useMemo(() => {
    const on = new Set(sig.split('|').filter(Boolean))
    return team.filter((a) => on.has(a.id))
  }, [sig, team])
  const plan = useMemo(() => planFrom(leadItems), [leadItems])
  const done = plan.filter((p) => p.status === 'completed').length
  const current = plan.find((p) => p.status === 'in_progress')
  const open = tasks.filter((t) => t.status === 'running' || t.status === 'queued')
  const finished = tasks.filter((t) => t.status === 'done').length
  const byId = useMemo(() => new Map(team.map((a) => [a.id, a])), [team])
  // Three or more of a kind at work share one card; past eight cards the rest wait behind a button.
  const [all, setAll] = useState(false)
  const cards = useMemo(() => {
    const { groups } = groupAgents(working, new Set(lead ? [lead] : []))
    const big = groups.filter((g) => g.members.length >= 3)
    const firstOf = new Map(big.map((g) => [g.members[0].id, g]))
    const inBig = new Set(big.flatMap((g) => g.members.map((a) => a.id)))
    const out: { a: Account; group?: AgentGroup }[] = []
    for (const a of working) {
      const g = firstOf.get(a.id)
      if (g) out.push({ a, group: g })
      else if (!inBig.has(a.id)) out.push({ a })
    }
    return out
  }, [working, lead])

  const go = (accountId?: string, view: 'chat' | 'flow' = 'chat'): void => {
    // The teammate who waits for an OK opens with that very question in view.
    if (view === 'chat' && want?.kind === 'chat' && want.why === 'ok' && want.accountId === accountId) return goWant(want)
    void openChat(chat.id, accountId).then(() => setView(view))
  }

  return (
    <section className="flex min-w-0 flex-col rounded-[18px] bg-surface p-3.5 shadow-card">
      <header className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <button onClick={() => go()} className="block min-w-0 truncate text-left text-[14px] font-semibold tracking-[-0.01em] hover:underline">
              {chat.title}
            </button>
            {chat.ultra && (
              <span className="ux-ultra-pill flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px]">
                <UltraGlyph size={11} />
                <UltraWord />
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-ink-3">
            <FolderOpen className="size-3 shrink-0" />
            <span className="truncate">
              {folder ? `${folder} · ` : ''}
              {folderLabel(chat.cwd, home)}
            </span>
            {working.length > 0 && started > 0 && elapsed >= 1000 && <span className="tabular shrink-0 text-ink-4">· {duration(elapsed)}</span>}
          </div>
        </div>
        <Tip label="Who is doing what in this chat" side="top">
          <button onClick={() => go(undefined, 'flow')} className="flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
            Team
          </button>
        </Tip>
        {working.length > 0 && (
          <Tip label="Stop everyone in this chat" side="top">
            <button onClick={() => void api.stop(chat.id)} aria-label="Stop everyone in this chat" className="flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink">
              <Square className="size-2.5 fill-current" strokeWidth={0} />
            </button>
          </Tip>
        )}
      </header>

      {want && !(want.kind === 'chat' && want.why === 'ok' && working.some((a) => a.id === want.accountId)) && <NextStep want={want} />}

      {(chat.ultra || tasks.length > 0 || (chat.agents?.length ?? 0) > 0) && (
        // The team as a network: who works with whom, and the work under way between them.
        <NetworkCard chatId={chat.id} ultra={!!chat.ultra} onOpen={(id) => go(id)} />
      )}

      {plan.length > 0 && (
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-3 text-[11.5px]">
            <span className={cn('min-w-0 truncate', current ? 'text-ink-2' : 'text-ink-3')}>{current ? current.active || current.text : done === plan.length ? 'Plan finished' : 'Plan'}</span>
            <span className="tabular shrink-0 text-ink-3">
              {done} of {plan.length} steps
            </span>
          </div>
          <div className="mt-1.5 flex gap-[3px]">
            {plan.map((p, i) => (
              <span key={i} className={cn('h-[5px] flex-1 rounded-full', p.status === 'completed' ? 'bg-ok' : p.status === 'in_progress' ? 'animate-pulse-soft bg-ink-2' : 'bg-line-2')} />
            ))}
          </div>
        </div>
      )}

      {tasks.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-3">
          {open.length > 0 && (
            <span className="flex items-center gap-1">
              <CircleDashed className="size-3" /> {open.length} {open.length === 1 ? 'task' : 'tasks'} out
            </span>
          )}
          {finished > 0 && (
            <span className="flex items-center gap-1">
              <Check className="size-3 text-ok" strokeWidth={2.75} /> {finished} done
            </span>
          )}
        </div>
      )}

      <div className={cn('mt-3 grid gap-2', working.length > 1 ? 'grid-cols-[repeat(auto-fill,minmax(210px,1fr))]' : 'grid-cols-1')}>
        {cards.slice(0, all ? cards.length : MAX_CARDS).map((c) =>
          c.group ? (
            <GroupCard key={c.group.key} chatId={chat.id} group={c.group} onOpen={(id) => go(id)} />
          ) : (
            <AgentCard key={c.a.id} chatId={chat.id} account={c.a} lead={c.a.id === lead} by={c.a.spawned ? byId.get(c.a.spawned.by) : undefined} onOpen={(id) => go(id)} />
          ),
        )}
        {cards.length > MAX_CARDS && (
          <button
            onClick={() => setAll((x) => !x)}
            className="flex min-h-[44px] items-center justify-center rounded-[13px] text-[12px] font-medium text-ink-3 shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:bg-hover hover:text-ink"
          >
            {all ? 'Show fewer' : `${cards.length - MAX_CARDS} more at work`}
          </button>
        )}
        {!working.length && (
          <button onClick={() => go()} className="flex items-center gap-2 rounded-[11px] px-2.5 py-2 text-left text-[12px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover hover:text-ink">
            <span className="min-w-0 flex-1 truncate">{chat.snippet ? plain(chat.snippet) : 'Nobody is working here right now.'}</span>
            <span className="tabular shrink-0 text-[11px] text-ink-4">{relative(chat.updatedAt)}</span>
          </button>
        )}
      </div>
    </section>
  )
}

const WHY_ICON = { ok: ShieldQuestion, asked: ShieldQuestion, goal: Target, resume: RotateCcw, failed: TriangleAlert, review: GitMerge, reply: MessageSquareText }

/** What this chat waits on from the user, as the first thing in its card: one click opens it at the very row. */
function NextStep({ want }: { want: Want }) {
  const who = useStore((s) => (want.kind === 'chat' && want.accountId ? s.members[want.accountId]?.name : undefined))
  if (want.kind !== 'chat') return null
  const d = wantDetail(want, who)
  const Icon = WHY_ICON[want.why]
  return (
    <button
      type="button"
      onClick={() => goWant(want)}
      className={cn(
        'mt-2.5 flex w-full items-center gap-2 rounded-[11px] px-2.5 py-2 text-left text-[12px] transition-colors',
        d.tone === 'warn' ? 'bg-warn-soft text-warn hover:brightness-[0.98]' : d.tone === 'bad' ? 'bg-bad-soft text-bad hover:brightness-[0.98]' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover',
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
      <span className="min-w-0 flex-1 truncate font-medium">{d.reason}</span>
      <span className="flex shrink-0 items-center gap-1 font-semibold">
        {d.action}
        <ArrowUpRight aria-hidden className="size-3" />
      </span>
    </button>
  )
}

/** One chat in a search: where it is, how it stands, when it last changed. Read from the chat list only: no transcript is opened. */
function ChatRow({ chat, want, working }: { chat: Chat; want?: Want; working: number }) {
  const openChat = useStore((s) => s.openChat)
  const home = useStore((s) => s.env.home)
  const folder = useStore((s) => s.folders.find((f) => f.id === chat.folderId)?.name)
  const who = useStore((s) => (want?.kind === 'chat' && want.accountId ? s.members[want.accountId]?.name : undefined))
  const d = want ? wantDetail(want, who) : null
  const state = d ? d.reason : working ? `${working} ${working === 1 ? 'agent' : 'agents'} working` : chat.snippet ? plain(chat.snippet) : ''
  return (
    <button
      type="button"
      data-found-row={chat.id}
      onClick={() => (want ? goWant(want) : void openChat(chat.id).then(() => useStore.getState().setView('chat')))}
      className="group/row grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)]"
    >
      <span className="min-w-0">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[13px] font-medium">{chat.title}</span>
          <span className="hidden min-w-0 shrink truncate text-[11.5px] text-ink-3 sm:inline">{[folder, folderLabel(chat.cwd, home)].filter(Boolean).join(' · ')}</span>
        </span>
        <span className={cn('block truncate text-[12px]', d?.tone === 'warn' ? 'text-warn' : d?.tone === 'bad' ? 'text-bad' : working ? 'shimmer-text' : 'text-ink-3')}>{state || 'No messages yet'}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-ink-4">
        <span className="tabular">{relative(chat.updatedAt)}</span>
        <ArrowUpRight aria-hidden className="size-3.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100" />
      </span>
    </button>
  )
}

/** The clock Mission control judges "recent" against: once a minute is enough, and nothing redraws in between. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** The tab Mission control was left on, for this window. Storage that cannot be used simply forgets it. */
const TAB_KEY = 'ensemble.now.tab'
function readTab(): 'now' | 'usage' {
  try {
    return sessionStorage.getItem(TAB_KEY) === 'usage' ? 'usage' : 'now'
  } catch {
    return 'now'
  }
}
function writeTab(tab: 'now' | 'usage'): void {
  try {
    sessionStorage.setItem(TAB_KEY, tab)
  } catch {
    /* Remembered only while the page is open. */
  }
}

const FOUND_MAX = 40

/** One chat that is working towards a goal or running loops by itself, with a quick pause. */
function AutopilotRow({ chat, now }: { chat: Chat; now: number }) {
  const openChat = useStore((s) => s.openChat)
  const setView = useStore((s) => s.setView)
  const run = useStore((s) => s.run)
  const [busy, setBusy] = useState(false)
  const goal = goalOpen(chat.goal) ? chat.goal : null
  const loops = liveLoops(chat.loops)
  // Paused means nothing here would go on by itself; one click starts it all again.
  const running = (goal && goal.status === 'active') || loops.some((l) => l.status === 'active')
  const toggle = async (): Promise<void> => {
    setBusy(true)
    const jobs: Promise<unknown>[] = []
    if (goal && running && goal.status === 'active') jobs.push(api.goalAction(chat.id, 'pause'))
    if (goal && !running && (goal.status === 'paused' || goal.status === 'blocked')) jobs.push(api.goalAction(chat.id, 'resume'))
    for (const l of loops) {
      if (running && l.status === 'active') jobs.push(api.updateLoop(chat.id, l.id, { status: 'paused' }))
      if (!running && l.status === 'paused') jobs.push(api.updateLoop(chat.id, l.id, { status: 'active' }))
    }
    await run(Promise.all(jobs))
    setBusy(false)
  }
  const first = loops[0]
  const next = loops
    .filter((l) => l.status === 'active' && l.nextAt)
    .map((l) => l.nextAt as number)
    .sort((a, b) => a - b)[0]
  const blocked = goal?.status === 'blocked'
  const Icon = goal ? Target : Repeat
  // A chat is often named after its goal or loop: then the title already says it.
  const same = (t: string): boolean => t.trim().toLowerCase() === chat.title.trim().toLowerCase()
  return (
    <div className={cn('group/ap flex items-center gap-3 py-2.5 pr-2.5 pl-3.5 transition-colors hover:bg-hover', blocked && 'bg-warn-soft')}>
      <Icon className={cn('size-4 shrink-0', blocked ? 'text-warn' : running ? 'text-ink' : 'text-ink-3', goal?.checking && 'animate-pulse-soft')} strokeWidth={2} />
      <button onClick={() => void openChat(chat.id).then(() => setView('chat'))} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold">{chat.title}</span>
          <ArrowUpRight className="size-3 shrink-0 text-ink-4 opacity-0 transition-opacity group-hover/ap:opacity-100" />
        </span>
        <span className="mt-px flex min-w-0 items-center gap-1.5 text-[12px] text-ink-3">
          {goal ? (
            <>
              {!same(goal.text) && (
                <>
                  <span className="min-w-0 truncate text-ink-2">{goal.text}</span>
                  <span className="shrink-0">·</span>
                </>
              )}
              <span className={cn('tabular shrink-0', blocked ? 'font-medium text-warn' : goal.checking && 'shimmer-text')}>{goalLine(goal)}</span>
              {loops.length > 0 && (
                <span className="tabular shrink-0">
                  · {loops.length === 1 ? '1 loop' : `${loops.length} loops`}
                  {next ? `, next in ${countdown(next, now)}` : ''}
                </span>
              )}
            </>
          ) : first ? (
            <>
              {(loops.length > 1 || !same(first.prompt)) && (
                <>
                  <span className="min-w-0 truncate text-ink-2">{loops.length > 1 ? `${loops.length} loops: ${first.prompt}` : first.prompt}</span>
                  <span className="shrink-0">·</span>
                </>
              )}
              <span className="tabular shrink-0">{loops.length > 1 ? (next ? `Next run in ${countdown(next, now)}` : loopLine(first, now)) : loopLine(first, now)}</span>
            </>
          ) : null}
        </span>
      </button>
      <IconButton label={running ? 'Pause everything that runs by itself here' : blocked ? 'Carry on: send the lead back to it' : 'Resume'} side="left" disabled={busy || (!running && !(goal?.status === 'paused' || blocked || loops.some((l) => l.status === 'paused')))} onClick={() => void toggle()}>
        {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </IconButton>
    </div>
  )
}

/** Chats that carry on by themselves: an open goal, or loops that are not over. Hidden when there are none. */
function Autopilot({ chats }: { chats: Chat[] }) {
  const list = useMemo(() => chats.filter((c) => goalOpen(c.goal) || liveLoops(c.loops).length > 0), [chats])
  const ticking = list.some((c) => liveLoops(c.loops).some((l) => l.status === 'active' && !!l.nextAt))
  const now = useNow(ticking)
  if (!list.length) return null
  return (
    <>
      <div className="mt-6 mb-2 flex items-center gap-2 text-[12px] font-medium text-ink-3">
        <Repeat className="size-3.5" strokeWidth={1.9} /> On autopilot
        <span className="tabular font-normal text-ink-4">{list.length}</span>
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-[14px] bg-surface shadow-card">
        {list.map((c) => (
          <AutopilotRow key={c.id} chat={c} now={now} />
        ))}
      </div>
    </>
  )
}

/** Mission control: what waits for you, every chat the team is working in right now, and how each account's allowance stands. */
export function NowView() {
  const chats = useStore((s) => s.chats)
  const folders = useStore((s) => s.folders)
  const accounts = useStore((s) => s.accounts)
  const team = useAccounts()
  const leadId = useStore((s) => leadOf(s, null, true)?.id)
  const newChat = useStore((s) => s.newChat)
  // Who is at work in which chat, as a string: the page redraws when that changes, not with each word written.
  const workSig = useStore((s) => {
    const by: Record<string, number> = {}
    for (const a of Object.values(s.agents)) if (isBusy(a)) by[a.chatId] = (by[a.chatId] || 0) + 1
    return Object.keys(by)
      .sort()
      .map((id) => `${id}\u0001${by[id]}`)
      .join('\u0002')
  })
  const workingIn = useMemo(() => new Map(workSig ? workSig.split('\u0002').map((row) => [row.split('\u0001')[0], Number(row.split('\u0001')[1])] as const) : []), [workSig])
  const liveIds = useMemo(() => new Set(workingIn.keys()), [workingIn])
  const working = useMemo(() => [...workingIn.values()].reduce((a, b) => a + b, 0), [workingIn])
  const wants = useWants()
  const waiting = blocking(wants)
  const wanted = useMemo(() => wants.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : [])), [wants])
  const wantOf = useMemo(() => new Map(wants.flatMap((w) => (w.kind === 'chat' ? [[w.chatId, w] as const] : []))), [wants])

  // A chat stays on the board for a while after it goes quiet, so a finished one does not vanish from under you:
  // remembered from the moment it stops, and judged against a clock that moves on.
  const now = useMinute()
  const [quietAt, setQuietAt] = useState<Record<string, number>>({})
  const wasLive = useRef<Set<string>>(new Set())
  useEffect(() => {
    const stopped = [...wasLive.current].filter((id) => !liveIds.has(id))
    wasLive.current = liveIds
    if (!stopped.length) return
    const at = Date.now()
    setQuietAt((q) => pruneQuiet({ ...q, ...Object.fromEntries(stopped.map((id) => [id, at])) }, at))
  }, [liveIds])
  const { live, recent } = useMemo(() => boardOf({ chats, live: liveIds, quietAt, now: Math.max(now, Date.now() - RECENT_MS / 2) }, wanted), [chats, liveIds, quietAt, now, wanted])

  // "See all in Mission control" opens Now with everything waiting shown, whatever tab was left open; the tab the
  // person picks themselves is the only one remembered.
  const asked = useRef(takeWaitingAsk())
  const [tab, setTabState] = useState<'now' | 'usage'>(() => (asked.current ? 'now' : readTab()))
  const setTab = (t: 'now' | 'usage'): void => {
    setTabState(t)
    writeTab(t)
  }
  const [allWants, setAllWants] = useState(asked.current)
  const wantsRef = useRef<HTMLElement>(null)
  const [scrollTo, setScrollTo] = useState(asked.current ? 1 : 0)
  useEffect(
    () =>
      onWaitingAsk(() => {
        if (!takeWaitingAsk()) return
        setTabState('now')
        setAllWants(true)
        setQuery('')
        setScrollTo((n) => n + 1)
      }),
    [],
  )
  useEffect(() => {
    if (!scrollTo) return
    const t = requestAnimationFrame(() => wantsRef.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(t)
  }, [scrollTo])

  const [query, setQuery] = useState('')
  const searching = query.trim().length > 0
  const found = useMemo(() => (searching ? findChats(chats, query, { folders, wanted, live: liveIds }) : []), [searching, chats, query, folders, wanted, liveIds])

  return (
    <div className="page-ground h-full overflow-y-auto bg-surface-2">
      <div className="mx-auto w-full max-w-[1240px] px-4 pt-6 pb-10 sm:px-6">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="min-w-[340px] flex-1">
            <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.025em]">
              {tab === 'usage' ? 'What the team has used' : working ? `${working} ${working === 1 ? 'agent is' : 'agents are'} working` : 'Nobody is working right now'}
            </h1>
            <p className="mt-1 text-[13px] text-ink-2">
              {tab === 'usage'
                ? 'Cost and tokens by day, teammate, model and task, with where the month is heading.'
                : working
                  ? `Across ${live.length} ${live.length === 1 ? 'chat' : 'chats'}${waiting ? `. ${waiting} ${waiting === 1 ? 'is' : 'are'} held up until you decide` : ''}. Every chat runs on its own, so you can start another while these carry on.`
                  : waiting
                    ? `${waiting} ${waiting === 1 ? 'chat is' : 'chats are'} held up until you decide.`
                    : 'Start a chat and it shows up here. Several chats can run at the same time, each with its own team.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" onClick={openAway} data-open-away>
              <MoonStar className="size-3.5" /> While you were away
            </Button>
            <Segmented<'now' | 'usage'> value={tab} onChange={setTab} options={[{ value: 'now', label: 'Now' }, { value: 'usage', label: 'Usage' }]} />
            <Button variant="primary" onClick={() => newChat()}>
              <SquarePen className="size-3.5" /> New chat
            </Button>
          </div>
        </div>

        {tab === 'usage' ? (
          <UsageView />
        ) : (
          <>
            {chats.length > 3 && (
              // Within reach at the top: what it finds shows straight under it.
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                <label className="relative flex h-8 min-w-[220px] flex-1 items-center sm:max-w-[420px]">
                  <Search aria-hidden className="pointer-events-none absolute left-2.5 size-3.5 text-ink-4" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.preventDefault()
                        e.stopPropagation()
                        setQuery('')
                      }
                    }}
                    placeholder="Find a chat by name, project or folder"
                    aria-label="Find a chat by name, project or folder"
                    aria-controls={searching ? 'now-found' : undefined}
                    className="selectable h-8 w-full rounded-[9px] bg-surface pr-8 pl-8 text-[12.5px] shadow-[inset_0_0_0_1px_var(--line-2)] outline-none placeholder:text-ink-4 focus:shadow-[inset_0_0_0_1.5px_var(--link)] [&::-webkit-search-cancel-button]:hidden"
                  />
                  {query && (
                    <button type="button" aria-label="Clear the search" onClick={() => setQuery('')} className="absolute right-1.5 flex size-5 items-center justify-center rounded-[5px] text-ink-4 hover:bg-hover hover:text-ink">
                      <X className="size-3" />
                    </button>
                  )}
                </label>
                <span className="tabular text-[12px] text-ink-3" aria-live="polite">
                  {searching ? `${found.length} of ${chats.length} chats · Esc clears` : `${live.length} at work · ${recent.length} recent · ${chats.length} in all`}
                </span>
              </div>
            )}

            {searching ? (
              <div id="now-found" data-found className="mt-3 rounded-[14px] bg-surface p-1.5 shadow-card">
                {found.length ? (
                  <ul aria-label="Chats found">
                    {found.slice(0, FOUND_MAX).map((c) => (
                      <li key={c.id}>
                        <ChatRow chat={c} want={wantOf.get(c.id)} working={workingIn.get(c.id) || 0} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-3 py-3 text-[12.5px] text-ink-3">No chat matches “{query.trim()}”.</p>
                )}
                {found.length > FOUND_MAX && <p className="px-3 pt-1 pb-2 text-[12px] text-ink-4">Showing the first {FOUND_MAX}. Add a word to narrow it down.</p>}
              </div>
            ) : (
              <>
                {wants.length > 0 && (
                  <section ref={wantsRef} aria-labelledby="now-wants" data-waiting className="mt-5 scroll-mt-4">
                    <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-ink-3">
                      <ShieldQuestion aria-hidden className="size-3.5" strokeWidth={1.9} />
                      <h2 id="now-wants">Waiting for you</h2>
                      <span className="tabular font-normal text-ink-4">{wants.length}</span>
                      <span className="ml-auto hidden items-center gap-1 font-normal text-ink-4 sm:flex">
                        <Kbd>Alt</Kbd>
                        <Kbd>J</Kbd> goes to the next one
                      </span>
                    </div>
                    <div className="rounded-[14px] bg-surface p-1.5 shadow-card">
                      <NeedsYouList wants={wants} limit={allWants ? undefined : 6} more={{ label: `Show all ${wants.length}`, onClick: () => setAllWants(true) }} />
                      {allWants && wants.length > 6 && (
                        <button type="button" onClick={() => setAllWants(false)} className="mt-1 ml-[34px] h-7 rounded-[7px] px-1.5 text-[12px] font-medium text-ink-3 hover:bg-hover hover:text-ink">
                          Show fewer
                        </button>
                      )}
                    </div>
                  </section>
                )}

                <div className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2.5">
                  {team.map((a) => (isOperator(a) ? <OperatorCard key={a.id} account={a} /> : <AllowanceCard key={a.id} account={a} lead={a.id === leadId} />))}
                </div>

                <Autopilot chats={chats} />

                {live.length > 0 && (
                  <div className={cn('mt-6 grid gap-3', live.length > 1 ? 'xl:grid-cols-2' : 'grid-cols-1')}>
                    {live.map((c) => (
                      <ChatCard key={c.id} chat={c} accounts={accounts} leadId={leadId} want={wantOf.get(c.id)} />
                    ))}
                  </div>
                )}

                {recent.length > 0 && (
                  <>
                    <div className="mt-7 mb-2 flex items-center gap-2 text-[12px] font-medium text-ink-3">
                      <Activity className="size-3.5" strokeWidth={1.9} /> Recently
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                      {recent.map((c) => (
                        <ChatCard key={c.id} chat={c} accounts={accounts} leadId={leadId} want={wantOf.get(c.id)} />
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
