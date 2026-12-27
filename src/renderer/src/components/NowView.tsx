import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CheckCheck, ChevronRight, FolderOpen, History, Pause, Play, Plus, Repeat, Search, ShieldQuestion, Square, Target, X } from 'lucide-react'
import { countdown, goalLine, goalOpen, liveLoops, loopLine } from '@shared/auto'
import type { Account, AgentState, Chat, Item, Task } from '@shared/types'
import { agentKey, isBusy, leadOf, teamOf, useAccounts, useStore } from '@/store'
import { accentVars, api, cn, duration, folderLabel, relative } from '@/lib/util'
import { planFrom } from '@/lib/derive'
import { ActivityLabel } from './ActivityLabel'
import { Button, IconButton, Tip } from './ui'
import { Orb } from './Orb'
import { useElapsed } from './chat/Cards'
import { useNow } from './auto/shared'
import { plain } from './auto/plain'
import { UltraGlyph, UltraWord } from './ultra/Ultra'
import { isOperator } from '@shared/operator-ui'
import { OperatorCard } from './operator/OperatorCard'
import { NeedsLine, NeedsYouList } from './NeedsYou'
import { TimeLeft } from './live/TimeLeft'
import { useStanding } from '@/lib/standing'
import { farShort, farWords } from '@shared/standing'
import { openAway } from './away/state'
import { InboxList, markAllDone } from './watches/InboxList'
import { WatchList } from './watches/WatchList'
import { ApprovedForYou } from './watches/ApprovedForYou'
import { groupInbox } from './watches/words'
import { openWatchEditor, startWatches, useWatches } from './watches/state'
import { useRepo } from './watches/WatchEditor'
import { goWant, onInboxAsk } from '@/lib/goto'
import { useNeeds, useReady } from './home/needs'
import { needCount, wantDetail, type Want } from '@/lib/travel'
import { stopEverything } from '@/lib/stop-all'
import { boardOf, findChats, pruneQuiet, RECENT_MS } from '@/lib/board'

// Running (10.0), a page of Home: every chat at work, what goes on by itself (goals, loops, watches), and what went quiet
// a moment ago. It was Mission control in 9.0, with an Inbox and Watches beside it: the addresses 'now' and 'inbox' both
// lead here. What each account has left and what it all cost stand in Settings, Team and usage.
//
// Nothing is said twice: what needs you is one line that leads to the one list on Home, and is not said again in a chat's
// card; a chat at work has one card (who does what, how far the plan is, what it waits for); a chat that went quiet is
// one row.

const EMPTY: Item[] = []
const NO_TASKS: Task[] = []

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

/** One chat at work, said once: who does what, how far the plan is, and what it waits for. */
function ChatCard({ chat, accounts, leadId, want, only }: { chat: Chat; accounts: Account[]; leadId: string | undefined; want?: Want; /** The one chat at work: its Stop is the page's. */ only: boolean }) {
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
  const standing = useStanding(chat.id)
  const far = standing?.far
  const open = tasks.filter((t) => t.status === 'running' || t.status === 'queued').length
  const [all, setAll] = useState(false)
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
        <Tip label="Who is doing what in this chat, as a drawing" side="top">
          <button onClick={() => go(undefined, 'flow')} className="flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
            Team
          </button>
        </Tip>
        {working.length > 0 && (
          <Tip label="Stop everyone in this chat" side="top">
            <button onClick={() => void api.stop(chat.id)} aria-label="Stop everyone in this chat" className={cn('flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[8px] text-[12px] font-medium hover:bg-hover hover:text-ink', only ? 'px-2 text-ink-2' : 'w-7 text-ink-3')}>
              <Square className="size-2.5 fill-current" strokeWidth={0} />
              {only && 'Stop'}
            </button>
          </Tip>
        )}
      </header>

      {standing?.wait && <p className="mt-2 text-[12.5px] leading-snug text-ink-2" data-waits>{standing.wait.says}</p>}

      {far && (
        <div className="mt-2.5 flex items-center gap-3 text-[12px]" data-far>
          <span className="block h-[4px] w-[88px] shrink-0 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className="block h-full rounded-full bg-ok transition-[width] duration-500 ease-out" style={{ width: `${(100 * far.done) / far.total}%` }} />
          </span>
          <span className="tabular shrink-0 text-ink-2" title={farWords(far)}>
            {farShort(far)}
          </span>
          {far.now && <span className="min-w-0 truncate text-ink-3">{far.now}</span>}
          {far.of === 'steps' && open > 0 && (
            <span className="tabular ml-auto shrink-0 text-ink-4">
              {open} {open === 1 ? 'task' : 'tasks'} handed out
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
        {!working.length && !want && (
          <button onClick={() => go()} className="flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left text-[12px] text-ink-3 hover:bg-hover hover:text-ink">
            <span className="min-w-0 flex-1 truncate">{(chat.snippet && plain(chat.snippet)) || 'Nobody is working here right now.'}</span>
            <span className="tabular shrink-0 text-[11px] text-ink-4">{relative(chat.updatedAt)}</span>
          </button>
        )}
      </div>
    </section>
  )
}

/** One chat in a search: where it is, how it stands, when it last changed. Read from the chat list only: no transcript is opened. */
function ChatRow({ chat, want, working }: { chat: Chat; want?: Want; working: number }) {
  const openChat = useStore((s) => s.openChat)
  const stopped = useStore((s) => s.things[chat.id]?.state === 'stopped')
  const home = useStore((s) => s.env.home)
  const folder = useStore((s) => s.folders.find((f) => f.id === chat.folderId)?.name)
  const who = useStore((s) => (want?.kind === 'chat' && want.accountId ? s.members[want.accountId]?.name : undefined))
  const d = want ? wantDetail(want, who) : null
  const state = d ? d.reason : working ? `${working} ${working === 1 ? 'agent' : 'agents'} working` : stopped ? 'Stopped before it was finished' : chat.snippet ? plain(chat.snippet) || 'Open it to see the answer' : ''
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
        <span className={cn('block truncate text-[12px]', d?.tone === 'warn' ? 'text-warn' : d?.tone === 'bad' ? 'text-bad' : working ? 'text-ink-2' : 'text-ink-3')}>{state || 'No messages yet'}</span>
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

const FOUND_MAX = 40
/** Replies that are ready to read: past these, the rest waits behind a button. */
const MOST_READY = 4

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

/** Whether anything the watches found can be marked done. */
function useFoundOpen(): boolean {
  const items = useWatches((s) => s.inbox)
  return useMemo(() => {
    if (!items) return false
    const g = groupInbox(items)
    return g.found.length + g.failed.length + g.needsYou.filter((i) => !i.approval && !i.confirmWatch).length > 0
  }, [items])
}

/** What the team keeps an eye on by itself: what it found, each watch with when it looks next, and the limits of it. */
function Watches({ now }: { now: number }) {
  const watches = useWatches((s) => s.watches)
  const items = useWatches((s) => s.inbox)
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd || s.settings.defaultCwd)
  const repo = useRepo(cwd, !!watches && !watches.length)
  const open = useFoundOpen()
  return (
    <section aria-labelledby="now-watches" className="mt-7 scroll-mt-4" data-watches>
      <div className="mb-2 flex h-7 items-center gap-1">
        <h2 id="now-watches" className="flex-1 text-[12px] font-medium text-ink-3">Watches</h2>
        {open && (
          <Button size="sm" variant="ghost" onClick={() => items && void markAllDone(items)}>
            <CheckCheck className="size-3.5" /> Mark all done
          </Button>
        )}
        {!!watches?.length && (
          <Button size="sm" variant="ghost" onClick={() => openWatchEditor()}>
            <Plus className="size-3.5" /> New watch
          </Button>
        )}
      </div>
      <InboxList now={now} />
      <WatchList now={now} cwd={cwd} repo={repo} />
    </section>
  )
}

/** Finds a chat by its name, project or folder; what it finds takes the place of the recent ones. */
function FindChat({ query, setQuery, found, all }: { query: string; setQuery(q: string): void; found: number; all: number }) {
  const searching = query.trim().length > 0
  return (
    <span className="flex flex-1 items-center justify-end gap-3" data-find-chat>
      <span className="tabular text-[12px] text-ink-3" aria-live="polite">{searching ? `${found} of ${all} chats` : ''}</span>
      <label className="relative flex h-7 w-[min(300px,60%)] items-center">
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
          placeholder="Find a chat, project or folder"
          aria-label="Find a chat by name, project or folder"
          aria-controls={searching ? 'now-found' : undefined}
          className="selectable h-7 w-full rounded-[9px] bg-surface pr-8 pl-8 text-[12.5px] shadow-[inset_0_0_0_1px_var(--line-2)] outline-none placeholder:text-ink-3 focus:shadow-[inset_0_0_0_1.5px_var(--link)] [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" aria-label="Clear the search" onClick={() => setQuery('')} className="absolute right-1.5 flex size-5 items-center justify-center rounded-[5px] text-ink-4 hover:bg-hover hover:text-ink">
            <X className="size-3" />
          </button>
        )}
      </label>
    </span>
  )
}

/**
 * Running: every chat at work, what goes on by itself, and what went quiet a moment ago. `at` is the address that led
 * here: 'inbox' (the Inbox and Watches of 9.0) opens it at the watches.
 */
export function NowView({ at = 'now' }: { at?: 'now' | 'inbox' }) {
  useEffect(startWatches, [])
  const page = useRef<HTMLDivElement>(null)
  const chats = useStore((s) => s.chats)
  const folders = useStore((s) => s.folders)
  const accounts = useStore((s) => s.accounts)
  const team = useAccounts()
  const leadId = useStore((s) => leadOf(s, null, true)?.id)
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
  const ready = useReady()
  const needs = needCount(wants)
  const wanted = useMemo(() => wants.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : [])), [wants])
  const wantOf = useMemo(() => new Map(wants.flatMap((w) => (w.kind === 'chat' ? [[w.chatId, w] as const] : []))), [wants])

  // Asked for by its old address: at the watches, once they are drawn, and again each time it is asked for.
  const drawn = useWatches((s) => !!s.watches)
  useEffect(() => {
    if (at !== 'inbox' || !drawn) return
    const show = (): void => page.current?.querySelector('[data-watches]')?.scrollIntoView({ block: 'start' })
    show()
    return onInboxAsk(show)
  }, [at, drawn])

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
  // A chat that needs you, or has a reply to read, is in the lists at the top: not again among the ones that went quiet.
  const quiet = useMemo(() => recent.filter((c) => !wantOf.has(c.id) && !ready.some((w) => w.chatId === c.id)), [recent, wantOf, ready])

  const [query, setQuery] = useState('')
  const searching = query.trim().length > 0
  const hits = useMemo(() => (searching ? findChats(chats, query, { folders, wanted, live: liveIds }) : []), [searching, chats, query, folders, wanted, liveIds])
  const operators = team.filter(isOperator)

  const chatsAt = `${live.length} ${live.length === 1 ? 'chat is' : 'chats are'} at work`
  const title = live.length ? chatsAt : 'Nobody is at work'
  const says = live.length
    ? `${working === 1 ? 'One agent is' : `${working} agents are`} on it${needs ? '' : ', and nothing needs you'}.`
    : needs ? 'The team waits for you.' : 'Nothing needs you either.'

  return (
    <div ref={page} className="page-ground h-full overflow-y-auto bg-surface-2">
      <div className="mx-auto w-full max-w-[1080px] px-4 pt-6 pb-10 sm:px-6" data-mission={at}>
        <header className="flex min-h-[50px] items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[22px] leading-tight font-semibold tracking-[-0.025em]">{title}</h1>
            <p className="mt-1 truncate text-[13px] text-ink-2">{says}</p>
          </div>
          <Button variant="ghost" onClick={openAway} data-open-away>
            <History className="size-3.5" /> While you were away
          </Button>
        </header>

        {(wants.length > 0 || ready.length > 0) && (
          <div data-waiting className="mt-5 space-y-5">
            <NeedsLine count={needs} />
            {ready.length > 0 && (
              <section aria-labelledby="now-ready">
                <h2 id="now-ready" className="mb-2 text-[12px] font-medium text-ink-3">Ready to read</h2>
                <div className="rounded-[14px] bg-surface p-1.5 shadow-card">
                  <NeedsYouList wants={ready} limit={MOST_READY} />
                </div>
              </section>
            )}
          </div>
        )}

        {live.length > 0 && (
          <section aria-labelledby="now-live" className="mt-6">
            <div className="mb-2 flex h-7 items-center">
              <h2 id="now-live" className="flex-1 text-[12px] font-medium text-ink-3">At work</h2>
              {liveIds.size > 1 && (
                <Button size="sm" variant="ghost" onClick={stopEverything} data-stop-everything>
                  <Square className="size-2.5 fill-current" strokeWidth={0} /> Stop everything
                </Button>
              )}
            </div>
            <div className="grid gap-2.5">
              {live.map((c) => (
                <ChatCard key={c.id} chat={c} accounts={accounts} leadId={leadId} want={wantOf.get(c.id)} only={liveIds.size < 2} />
              ))}
            </div>
          </section>
        )}

        {operators.length > 0 && (
          <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2.5">
            {operators.map((a) => (
              <OperatorCard key={a.id} account={a} />
            ))}
          </div>
        )}

        <Autopilot chats={chats} />

        {(quiet.length > 0 || chats.length > 3) && (
          <section aria-labelledby="now-quiet" className="mt-7">
            <div className="mb-2 flex h-7 items-center gap-3">
              <h2 id="now-quiet" className="text-[12px] font-medium text-ink-3">{searching ? 'Chats found' : 'Recent'}</h2>
              {chats.length > 3 && <FindChat query={query} setQuery={setQuery} found={hits.length} all={chats.length} />}
            </div>
            {searching ? (
              <div id="now-found" data-found className="rounded-[14px] bg-surface p-1.5 shadow-card">
                {hits.length ? (
                  <ul aria-label="Chats found">
                    {hits.slice(0, FOUND_MAX).map((c) => (
                      <li key={c.id}>
                        <ChatRow chat={c} want={wantOf.get(c.id)} working={workingIn.get(c.id) || 0} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-3 py-3 text-[12.5px] text-ink-3">No chat matches “{query.trim()}”.</p>
                )}
                {hits.length > FOUND_MAX && <p className="px-3 pt-1 pb-2 text-[12px] text-ink-4">Showing the first {FOUND_MAX}. Add a word to narrow it down.</p>}
              </div>
            ) : quiet.length > 0 ? (
              <ul className="rounded-[14px] bg-surface p-1.5 shadow-card">
                {quiet.map((c) => (
                  <li key={c.id}>
                    <ChatRow chat={c} working={0} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-1 text-[12.5px] text-ink-3">Nothing else was worked on in the last 45 minutes.</p>
            )}
          </section>
        )}

        <Watches now={now} />
        <ApprovedForYou />
      </div>
    </div>
  )
}
