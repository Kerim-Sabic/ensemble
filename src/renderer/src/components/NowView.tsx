import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, MoonStar, ArrowUpRight, CheckCheck, ChevronRight, FolderOpen, Pause, Play, Plus, Repeat, Search, ShieldQuestion, Square, SquarePen, Target, X } from 'lucide-react'
import { countdown, goalLine, goalOpen, liveLoops, loopLine } from '@shared/auto'
import type { Account, AgentState, Chat, Item, Task } from '@shared/types'
import { adviseModel, budgetOf, hoursLabel, modelForTier, type WindowBudget } from '@shared/budget'
import { agentKey, isBusy, leadOf, teamOf, useAccounts, useStore } from '@/store'
import { accentVars, api, cn, duration, folderLabel, relative } from '@/lib/util'
import { planFrom } from '@/lib/derive'
import { ActivityLabel } from './ActivityLabel'
import { Button, IconButton, Kbd, Segmented, Tip } from './ui'
import { UsageView } from './UsageView'
import { Orb, PaceChip } from './Orb'
import { useElapsed } from './chat/Cards'
import { useNow } from './auto/shared'
import { plain } from './auto/plain'
import { UltraGlyph, UltraWord } from './ultra/Ultra'
import { isOperator } from '@shared/operator-ui'
import { OperatorCard } from './operator/OperatorCard'
import { NeedsYouList, wantKey } from './NeedsYou'
import { TimeLeft } from './live/TimeLeft'
import { PaceLeft } from './pace/PaceLeft'
import { openAway } from './away/state'
import { InboxList, markAllDone } from './watches/InboxList'
import { WatchList } from './watches/WatchList'
import { ApprovedForYou } from './watches/ApprovedForYou'
import { groupInbox, inboxCount } from './watches/words'
import { openWatchEditor, startWatches, useWatches } from './watches/state'
import { useRepo } from './watches/WatchEditor'
import { goWant, onWaitingAsk, takeWaitingAsk } from '@/lib/goto'
import { useNeeds } from './home/needs'
import { blocking, wantDetail, type Want } from '@/lib/travel'
import { boardOf, findChats, pruneQuiet, RECENT_MS } from '@/lib/board'

// Mission control (9.0): the one place for everything going on. Four tabs: Now (what waits for you, each chat at
// work, the accounts), Inbox and Watches (what the watches found, and the watches themselves), Usage. "While you
// were away" opens from here. The views 'now' and 'inbox' are both this page, on the tab the address names.
//
// Nothing is said twice on Now: what waits for you is in one list at the top and not again in a chat's card; a chat
// at work has one card (who does what, how far the plan is, how much time is left); a chat that went quiet is one
// row; an account is one line with the allowance that is closest to running out, and its details open on a click.
// The drawing of the network lives in the Team view.

const EMPTY: Item[] = []
const NO_TASKS: Task[] = []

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
    if (budget.top) list.push({ label: `of ${budget.top.label} this week`, w: budget.top })
    return list.sort((a, b) => a.w.left - b.w.left)[0]
  }, [budget])
  const tier = advice ? modelForTier(status?.models || [], advice.tier)?.label || (advice.tier === 'top' ? budget.top?.label || 'its strongest model' : advice.tier === 'strong' ? 'the next model down' : 'its everyday model') : null
  const runs = tier ? `Runs ${tier}${advice?.effort ? ', high effort' : ''}: ${advice?.why}.` : account.model ? `Set to ${status?.models?.find((m) => m.value === account.model)?.label || account.model}.` : ''
  const pct = tight ? Math.round(tight.w.left * 100) : 0
  return (
    <button
      type="button"
      data-account={account.id}
      onClick={() => setModal({ kind: 'account', id: account.id })}
      style={accentVars(account.accent)}
      title={runs || undefined}
      aria-label={`${account.name}${lead ? ', lead' : ''}. ${out ? 'Signed out' : tight ? `${pct}% left ${tight.label}` : 'Allowance not known'}. Open its details`}
      className="group/acc grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)] sm:grid-cols-[minmax(0,210px)_minmax(0,1fr)_auto]"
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
            <span className="block h-[4px] w-[96px] shrink-0 overflow-hidden rounded-full bg-line" aria-hidden>
              <span className={cn('block h-full rounded-full', tight.w.pace === 'save' ? 'bg-warn' : tight.w.pace === 'out' ? 'bg-bad' : 'bg-ink-3')} style={{ width: `${Math.max(pct, 2)}%` }} />
            </span>
            <span className="min-w-0 truncate text-[12px] text-ink-3">
              <span className="tabular font-medium text-ink-2">{pct}% left</span> {tight.label}
              {tight.w.hours !== null && <span className="text-ink-4"> · refills in {hoursLabel(tight.w.hours)}</span>}
            </span>
          </>
        ) : (
          <span className="text-[12px] text-ink-4">Allowance not known yet</span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-ink-3">
        {working > 0 && <span className="tabular">{working} working</span>}
        {!out && tight && (tight.w.pace === 'save' || tight.w.pace === 'out') && <PaceChip pace={tight.w.pace} />}
        <ChevronRight aria-hidden className="size-3.5 text-ink-4 opacity-0 transition-opacity group-hover/acc:opacity-100 group-focus-visible/acc:opacity-100" />
      </span>
    </button>
  )
}

/** One agent at work, in a line: who, on what, and what it is doing this moment. */
const AgentLine = memo(function AgentLine({ chatId, account, lead, onOpen }: { chatId: string; account: Account; lead: boolean; onOpen(accountId: string): void }) {
  const k = agentKey(chatId, account.id)
  const st = useStore((s): AgentState | undefined => s.agents[k])
  const task = useStore((s) => (st?.taskId ? (s.tasks[chatId] ?? NO_TASKS).find((t) => t.id === st.taskId) : undefined))
  const waiting = st?.phase === 'waiting'
  const elapsed = useElapsed(isBusy(st) ? st?.turnStartedAt : undefined)
  return (
    <button
      type="button"
      onClick={() => onOpen(account.id)}
      style={accentVars(account.accent)}
      className="grid w-full grid-cols-[minmax(0,150px)_minmax(0,1fr)_auto] items-center gap-x-3 rounded-[9px] px-2 py-1.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)]"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Orb account={account} size={account.spawned ? 16 : 18} phase={st?.phase} />
        <span className="min-w-0 truncate text-[12.5px] font-medium text-ink">{account.name}</span>
        {lead && <span className="shrink-0 text-[10.5px] text-ink-3">Lead</span>}
      </span>
      <span className="flex min-w-0 items-baseline gap-2 text-[12px]">
        {(task || account.spawned) && <span className="max-w-[46%] shrink-0 truncate text-ink-2">{task ? task.title : account.role}</span>}
        {waiting ? (
          <span className="flex min-w-0 items-center gap-1 font-medium text-warn">
            <ShieldQuestion className="size-3.5 shrink-0" /> <span className="truncate">{st?.activity || 'Needs your OK'}</span>
          </span>
        ) : (
          <ActivityLabel state={st} className="block min-w-0 truncate text-ink-3" />
        )}
      </span>
      <span className="tabular shrink-0 text-[11px] text-ink-4">{!waiting && elapsed >= 1000 ? duration(elapsed) : ''}</span>
    </button>
  )
})

/** Past this many agents in one chat, the rest wait behind a button. */
const MAX_LINES = 6

/** One chat at work, said once: who does what, how far the plan is, and how much time is left. */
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
  const open = tasks.filter((t) => t.status === 'running' || t.status === 'queued').length
  const finished = tasks.filter((t) => t.status === 'done').length
  const [all, setAll] = useState(false)
  // How far: the plan's steps when there is a plan, otherwise the tasks handed out.
  const far = plan.length ? { done, of: plan.length, what: 'steps' } : tasks.length ? { done: finished, of: tasks.length, what: 'tasks' } : null

  const go = (accountId?: string, view: 'chat' | 'flow' = 'chat'): void => {
    // The teammate who waits for an OK opens with that very question in view.
    if (view === 'chat' && want?.kind === 'chat' && want.why === 'ok' && want.accountId === accountId) return goWant(want)
    void openChat(chat.id, accountId).then(() => setView(view))
  }

  return (
    <section data-chat-card={chat.id} className="flex min-w-0 flex-col rounded-[16px] bg-surface px-3.5 pt-3 pb-2.5 shadow-card">
      <header className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <button onClick={() => go()} className="block min-w-0 truncate rounded-[4px] text-left text-[14px] font-semibold tracking-[-0.01em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--link)]">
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
        <TimeLeft chatId={chat.id} />
        <span className="flex h-7 shrink-0 items-center text-[12px] empty:hidden"><PaceLeft chatId={chat.id} /></span>
        <Tip label="Who is doing what in this chat, as a drawing" side="top">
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

      {far && (
        <div className="mt-2.5 flex items-center gap-3 text-[12px]" data-far>
          <span className="block h-[4px] w-[88px] shrink-0 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className="block h-full rounded-full bg-ok transition-[width] duration-500 ease-out" style={{ width: `${(100 * far.done) / Math.max(1, far.of)}%` }} />
          </span>
          <span className="tabular shrink-0 text-ink-2">
            {far.done} of {far.of} {far.what}
          </span>
          {current && <span className="min-w-0 truncate text-ink-3">{current.active || current.text}</span>}
          {plan.length > 0 && open > 0 && (
            <span className="tabular ml-auto shrink-0 text-ink-4">
              {open} {open === 1 ? 'task' : 'tasks'} out
            </span>
          )}
        </div>
      )}

      <div className="-mx-1.5 mt-2">
        {working.slice(0, all ? working.length : MAX_LINES).map((a) => (
          <AgentLine key={a.id} chatId={chat.id} account={a} lead={a.id === lead} onOpen={(id) => go(id)} />
        ))}
        {working.length > MAX_LINES && (
          <button onClick={() => setAll((x) => !x)} className="ml-2 h-7 rounded-[7px] px-1.5 text-[12px] font-medium text-ink-3 hover:bg-hover hover:text-ink">
            {all ? 'Show fewer' : `${working.length - MAX_LINES} more at work`}
          </button>
        )}
        {want && <WaitsLine want={want} />}
        {!working.length && !want && (
          <button onClick={() => go()} className="flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left text-[12px] text-ink-3 hover:bg-hover hover:text-ink">
            <span className="min-w-0 flex-1 truncate">{chat.snippet ? plain(chat.snippet) : 'Nobody is working here right now.'}</span>
            <span className="tabular shrink-0 text-[11px] text-ink-4">{relative(chat.updatedAt)}</span>
          </button>
        )}
      </div>
    </section>
  )
}

/** What a chat at work waits for from you, in its own card: the chat is on the page once, with everything about it. */
function WaitsLine({ want }: { want: Want }) {
  const who = useStore((s) => (want.kind === 'chat' && want.accountId ? s.members[want.accountId]?.name : undefined))
  if (want.kind !== 'chat') return null
  const d = wantDetail(want, who)
  return (
    <button type="button" data-want={wantKey(want)} onClick={() => goWant(want)} className="flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left text-[12px] hover:bg-hover focus-visible:bg-hover">
      <ShieldQuestion aria-hidden className={cn('size-3.5 shrink-0', d.tone === 'bad' ? 'text-bad' : d.tone === 'warn' ? 'text-warn' : 'text-ink-3')} strokeWidth={1.9} />
      <span className={cn('min-w-0 flex-1 truncate font-medium', d.tone === 'bad' ? 'text-bad' : d.tone === 'warn' ? 'text-warn' : 'text-ink-2')}>{d.reason}</span>
      <span className="flex shrink-0 items-center gap-1 font-medium text-ink">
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

/** Mission control's tabs. Now and Usage live at the address 'now', Inbox and Watches at 'inbox'. */
type Tab = 'now' | 'inbox' | 'watches' | 'usage'
type Here = 'now' | 'inbox'
/** The tab each address was left on, for this window. Storage that cannot be used simply forgets it. */
const TAB_KEY = 'ensemble.now.tab'
const INBOX_KEY = 'ensemble.inbox.tab'
function readTab(at: Here): Tab {
  try {
    if (at === 'inbox') return sessionStorage.getItem(INBOX_KEY) === 'watches' ? 'watches' : 'inbox'
    return sessionStorage.getItem(TAB_KEY) === 'usage' ? 'usage' : 'now'
  } catch {
    return at
  }
}
function writeTab(tab: Tab): void {
  try {
    if (tab === 'inbox' || tab === 'watches') sessionStorage.setItem(INBOX_KEY, tab)
    else sessionStorage.setItem(TAB_KEY, tab)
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

/** Whether the inbox holds anything that can be marked done. */
function useInboxOpen(): boolean {
  const items = useWatches((s) => s.inbox)
  return useMemo(() => {
    if (!items) return false
    const g = groupInbox(items)
    return g.found.length + g.failed.length + g.needsYou.filter((i) => !i.approval && !i.confirmWatch).length > 0
  }, [items])
}

/** The Inbox and the Watches, as tabs of Mission control. They read their own small store. */
function InboxTab({ tab }: { tab: 'inbox' | 'watches' }) {
  const now = useMinute()
  const watches = useWatches((s) => s.watches)
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd || s.settings.defaultCwd)
  const repo = useRepo(cwd, tab === 'watches' && !!watches && !watches.length)
  return (
    <div className="mx-auto mt-5 w-full max-w-[760px]" data-inbox-tab={tab}>
      {tab === 'inbox' ? (
        <>
          <InboxList now={now} />
          <ApprovedForYou />
        </>
      ) : (
        <WatchList now={now} cwd={cwd} repo={repo} />
      )}
    </div>
  )
}

/** Mission control: what waits for you, every chat the team is working in right now, the watches, and how each account's allowance stands. */
export function MissionControl({ at }: { at: Here }) {
  useEffect(startWatches, [])
  const chats = useStore((s) => s.chats)
  const folders = useStore((s) => s.folders)
  const accounts = useStore((s) => s.accounts)
  const team = useAccounts()
  const leadId = useStore((s) => leadOf(s, null, true)?.id)
  const newChat = useStore((s) => s.newChat)
  const setView = useStore((s) => s.setView)
  // Who is at work in which chat, as a string: the page redraws when that changes, not with each word written.
  // A chat in which everyone waits for an answer is not at work: it is in the list of what waits for you, and only there.
  const workSig = useStore((s) => {
    const by: Record<string, number> = {}
    for (const a of Object.values(s.agents)) if (isBusy(a) && a.phase !== 'waiting') by[a.chatId] = (by[a.chatId] || 0) + 1
    return Object.keys(by)
      .sort()
      .map((id) => `${id}\u0001${by[id]}`)
      .join('\u0002')
  })
  const workingIn = useMemo(() => new Map(workSig ? workSig.split('\u0002').map((row) => [row.split('\u0001')[0], Number(row.split('\u0001')[1])] as const) : []), [workSig])
  const liveIds = useMemo(() => new Set(workingIn.keys()), [workingIn])
  const working = useMemo(() => [...workingIn.values()].reduce((a, b) => a + b, 0), [workingIn])
  const wants = useNeeds()
  const inboxOpen = useInboxOpen()
  const inboxItems = useWatches((s) => s.inbox)
  const waiting = blocking(wants)
  const wanted = useMemo(() => wants.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : [])), [wants])
  const wantOf = useMemo(() => new Map(wants.flatMap((w) => (w.kind === 'chat' ? [[w.chatId, w] as const] : []))), [wants])
  // What a chat at work waits for is said in that chat's card; the list at the top holds the rest.
  const listed = useMemo(() => wants.filter((w) => w.kind !== 'chat' || !liveIds.has(w.chatId)), [wants, liveIds])
  const inboxNeeds = useWatches((s) => (s.inbox ? inboxCount(s.inbox).needs : 0))
  const activeWatches = useWatches((s) => s.watches?.filter((w) => w.status === 'active').length || 0)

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
  // A chat nobody has written in yet never went quiet: it is left off the board, so it takes no place from one that did.
  const begun = useMemo(() => chats.filter((c) => !!c.snippet || liveIds.has(c.id) || !!quietAt[c.id]), [chats, liveIds, quietAt])
  const { live, recent } = useMemo(() => boardOf({ chats: begun, live: liveIds, quietAt, now: Math.max(now, Date.now() - RECENT_MS / 2) }, wanted), [begun, liveIds, quietAt, now, wanted])
  // A chat that waits for you is in the list at the top: not again among the ones that went quiet.
  const quiet = useMemo(() => recent.filter((c) => !wantOf.has(c.id)), [recent, wantOf])

  // "See all in Mission control" opens Now with everything waiting shown, whatever tab was left open; the tab the
  // person picks themselves is the only one remembered.
  const asked = useRef(at === 'now' && takeWaitingAsk())
  const [tab, setTabState] = useState<Tab>(() => (asked.current ? 'now' : readTab(at)))
  const setTab = (t: Tab): void => {
    writeTab(t)
    const to: Here = t === 'inbox' || t === 'watches' ? 'inbox' : 'now'
    // The other address is this same page on that tab.
    if (to !== at) return setView(to)
    setTabState(t)
  }
  const [allWants, setAllWants] = useState(asked.current)
  const wantsRef = useRef<HTMLElement>(null)
  const [scrollTo, setScrollTo] = useState(asked.current ? 1 : 0)
  useEffect(
    () =>
      onWaitingAsk(() => {
        if (at !== 'now' || !takeWaitingAsk()) return
        setTabState('now')
        setAllWants(true)
        setQuery('')
        setScrollTo((n) => n + 1)
      }),
    [at],
  )
  useEffect(() => {
    if (!scrollTo) return
    const t = requestAnimationFrame(() => wantsRef.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(t)
  }, [scrollTo])

  const [query, setQuery] = useState('')
  const searching = query.trim().length > 0
  const found = useMemo(() => (searching ? findChats(chats, query, { folders, wanted, live: liveIds }) : []), [searching, chats, query, folders, wanted, liveIds])
  const operators = team.filter(isOperator)
  const people = team.filter((a) => !isOperator(a))

  const title =
    tab === 'usage' ? 'What the team has used' : tab === 'inbox' ? 'Inbox' : tab === 'watches' ? 'Watches' : working ? `${working} ${working === 1 ? 'agent is' : 'agents are'} working` : 'Nobody is working right now'
  const says =
    tab === 'usage'
      ? 'Cost and tokens by day, teammate, model and task, with where the month is heading.'
      : tab === 'inbox'
        ? 'What the watches found, and what needs a word from you.'
        : tab === 'watches'
          ? 'What the team keeps an eye on for you, and tells you about when it changes.'
          : working
            ? `In ${live.length} ${live.length === 1 ? 'chat' : 'chats'}${waiting ? `. ${waiting} ${waiting === 1 ? 'thing is' : 'things are'} held up until you decide` : '. Each runs on its own, so you can start another'}.`
            : waiting
              ? `${waiting} ${waiting === 1 ? 'thing is' : 'things are'} held up until you decide.`
              : 'Start a chat and it shows up here. Several can run at the same time.'

  return (
    <div className="page-ground h-full overflow-y-auto bg-surface-2" data-mission={tab}>
      {/* One width for every tab, so the tabs stay where they are when you move between them. */}
      <div className="mx-auto w-full max-w-[1080px] px-4 pt-5 pb-10 sm:px-6">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'now', label: 'Now' },
              { value: 'inbox', label: 'Inbox', badge: inboxNeeds || undefined },
              { value: 'watches', label: 'Watches', badge: activeWatches || undefined },
              { value: 'usage', label: 'Usage' },
            ]}
          />
          <span className="flex-1" />
          <Button variant="ghost" onClick={openAway} data-open-away>
            <MoonStar className="size-3.5" /> While you were away
          </Button>
          <Button variant="primary" onClick={() => newChat()}>
            <SquarePen className="size-3.5" /> New chat
          </Button>
        </header>
        <div className="mt-6 flex min-h-[50px] items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[22px] leading-tight font-semibold tracking-[-0.025em]">{title}</h1>
            <p className="mt-1 truncate text-[13px] text-ink-2">{says}</p>
          </div>
          {tab === 'inbox' && inboxOpen && (
            <Button size="sm" variant="ghost" onClick={() => inboxItems && void markAllDone(inboxItems)}>
              <CheckCheck className="size-3.5" /> Mark all done
            </Button>
          )}
          {tab === 'watches' && (
            <Button size="sm" variant="secondary" onClick={() => openWatchEditor()}>
              <Plus className="size-3.5" /> New watch
            </Button>
          )}
        </div>

        {tab === 'usage' ? (
          <UsageView />
        ) : tab === 'inbox' || tab === 'watches' ? (
          <InboxTab tab={tab} />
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
                  {searching ? `${found.length} of ${chats.length} chats · Esc clears` : `${live.length} at work · ${quiet.length} recent · ${chats.length} in all`}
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
                {listed.length > 0 && (
                  <section ref={wantsRef} aria-labelledby="now-wants" data-waiting className="mt-5 scroll-mt-4">
                    <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-ink-3">
                      <ShieldQuestion aria-hidden className="size-3.5" strokeWidth={1.9} />
                      <h2 id="now-wants">Waiting for you</h2>
                      <span className="tabular font-normal text-ink-4">{listed.length}</span>
                      <span className="ml-auto hidden items-center gap-1 font-normal text-ink-4 sm:flex">
                        <Kbd>Alt</Kbd>
                        <Kbd>J</Kbd> goes to the next one
                      </span>
                    </div>
                    <div className="rounded-[14px] bg-surface p-1.5 shadow-card">
                      <NeedsYouList wants={listed} limit={allWants ? undefined : 6} more={{ label: `Show all ${listed.length}`, onClick: () => setAllWants(true) }} />
                      {allWants && listed.length > 6 && (
                        <button type="button" onClick={() => setAllWants(false)} className="mt-1 ml-[34px] h-7 rounded-[7px] px-1.5 text-[12px] font-medium text-ink-3 hover:bg-hover hover:text-ink">
                          Show fewer
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {live.length > 0 && (
                  <section aria-labelledby="now-live" className="mt-6">
                    <h2 id="now-live" className="mb-2 flex items-center gap-2 text-[12px] font-medium text-ink-3">
                      <Activity aria-hidden className="size-3.5" strokeWidth={1.9} /> At work <span className="tabular font-normal text-ink-4">{live.length}</span>
                    </h2>
                    <div className="grid gap-2.5">
                      {live.map((c) => (
                        <ChatCard key={c.id} chat={c} accounts={accounts} leadId={leadId} want={wantOf.get(c.id)} />
                      ))}
                    </div>
                  </section>
                )}

                <Autopilot chats={chats} />

                {quiet.length > 0 && (
                  <section aria-labelledby="now-quiet" className="mt-6">
                    <h2 id="now-quiet" className="mb-2 text-[12px] font-medium text-ink-3">Recent</h2>
                    <ul className="rounded-[14px] bg-surface p-1.5 shadow-card">
                      {quiet.map((c) => (
                        <li key={c.id}>
                          <ChatRow chat={c} working={0} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {team.length > 0 && (
                  <section aria-labelledby="now-accounts" className="mt-6" data-accounts>
                    <h2 id="now-accounts" className="mb-2 text-[12px] font-medium text-ink-3">Accounts</h2>
                    {people.length > 0 && (
                      <div className="rounded-[14px] bg-surface p-1.5 shadow-card">
                        {people.map((a) => (
                          <AccountLine key={a.id} account={a} lead={a.id === leadId} />
                        ))}
                      </div>
                    )}
                    {operators.length > 0 && (
                      <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2.5">
                        {operators.map((a) => (
                          <OperatorCard key={a.id} account={a} />
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** The address 'now': Mission control on Now or Usage. */
export function NowView() {
  return <MissionControl at="now" />
}
