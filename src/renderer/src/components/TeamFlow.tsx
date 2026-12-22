import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight, CircleAlert, Hourglass, List, ListChecks, MessageCircleQuestion, Orbit, PanelRightClose, PanelRightOpen, Play, Reply, Square, StickyNote, UserPlus } from 'lucide-react'
import type { Account, AgentState, Item, Task } from '@shared/types'
import { agentKey, leadOf, useStore, useTeam } from '@/store'
import { useLazyStore } from '@/lib/lazy'
import { ACCENT, accentVars, cn, duration, runLabel } from '@/lib/util'
import { YOU, gapLabel, layoutTimeline, teamBeats, turnSpans, type Beat, type BeatKind, type Span } from '@/lib/teamflow'
import { Button, Segmented, Tip } from './ui'
import { Orb } from './Orb'
import { Stage, type Packet } from './team/Stage'
import { TeamList } from './team/TeamBoard'
import { StatusMark } from './team/parts'
import { useFacts, type Fact } from './team/facts'
import { tally, type Tally } from './team/model'
import { useMeasured } from './ultra/fit'
import { useDark } from './ultra/neural/Neural'
import { Markdown } from './Markdown'
import { plain } from './auto/plain'

const EMPTY: Item[] = []
const NO_TASKS: Task[] = []

const WORD: Record<BeatKind, string> = {
  said: 'asked',
  reply: 'answered',
  task: 'handed a task to',
  report: 'reported back to',
  note: 'passed a note to',
  question: 'asked',
  answer: 'answered',
  joined: 'started a new agent,',
}


function KindIcon({ kind, className }: { kind: BeatKind; className?: string }) {
  const p = { className, strokeWidth: 1.9 }
  if (kind === 'joined') return <UserPlus {...p} />
  if (kind === 'task') return <ListChecks {...p} />
  if (kind === 'report') return <Check {...p} strokeWidth={2.5} />
  if (kind === 'note') return <StickyNote {...p} />
  if (kind === 'question') return <MessageCircleQuestion {...p} />
  if (kind === 'answer' || kind === 'reply') return <Reply {...p} />
  return <ArrowRight {...p} />
}

/** The chat's transcripts, tasks and states, re-read only when something that matters to this view changed. */
function useFlow(chatId: string) {
  const team = useTeam(true)
  const leadId = useStore((s) => leadOf(s)?.id)
  const tasks = useLazyStore((s) => s.tasks[chatId] ?? NO_TASKS, chatId)
  const who = `${chatId}|${team.map((a) => a.id).join()}`
  const sig = useLazyStore((s) =>
    team
      .map((a) => {
        const items = s.items[agentKey(chatId, a.id)]
        if (!items?.length) return '0'
        // An answer arrives by changing an earlier row, so count those as well as the rows themselves.
        let answered = 0
        for (let i = items.length - 1, n = 0; i >= 0 && n < 300; i--, n++) if (items[i].kind === 'ask' && (items[i] as { status?: string }).status !== 'waiting') answered++
        return `${items.length}:${items[items.length - 1].id}:${answered}`
      })
      .join('|'),
    who,
  )
  // Who is in the middle of a turn, and since when: a step within a turn changes nothing here.
  const live = useLazyStore((s) => team.map((a) => { const st = s.agents[agentKey(chatId, a.id)]; return st && st.phase !== 'idle' && st.phase !== 'error' ? st.turnStartedAt || 0 : 0 }).join('|'), who)
  const byAccount = useMemo(() => {
    const st = useStore.getState()
    const out: Record<string, Item[]> = {}
    for (const a of team) out[a.id] = st.items[agentKey(chatId, a.id)] || EMPTY
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, chatId, team])
  const beats = useMemo(() => teamBeats(byAccount, leadId), [byAccount, leadId])
  return { team, leadId, tasks, byAccount, beats, live }
}

// ───────────── who worked when ─────────────

/** Everyone's work since the start as thin lines, one above the other: the whole chat in the height of a word. */
const Trace = memo(function Trace({ rows, spans, now }: { rows: Account[]; spans: Span[]; now: number }) {
  const tl = useMemo(() => layoutTimeline(spans, 1000), [spans])
  if (!tl) return null
  const shown = rows.slice(0, 9)
  const step = 20 / shown.length
  return (
    <svg aria-hidden className="h-5 min-w-0 flex-1" viewBox={`0 0 ${tl.width} 20`} preserveAspectRatio="none">
      {shown.flatMap((a, i) => spans.filter((s) => s.accountId === a.id).map((s) => {
        const x = tl.x(s.start)
        return <rect key={s.id} x={x} y={i * step + step * 0.18} width={Math.max(3, tl.x(s.live ? now : s.end) - x)} height={step * 0.64} rx={1} fill={ACCENT[a.accent].to} opacity={s.live ? 1 : 0.62} />
      }))}
    </svg>
  )
})

function Lanes({ team, spans, now, replaying, canReplay, onReplay }: { team: Account[]; spans: Span[]; now: number; replaying: boolean; canReplay: boolean; onReplay(): void }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useRemembered('ensemble.flow.when', false)
  const [room, setRoom] = useState(600)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const fit = (): void => setRoom(el.clientWidth)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [open])
  const tl = useMemo(() => layoutTimeline(spans, room), [spans, room])
  // Keep the newest work in sight.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [tl?.width, spans.length, open])

  const rows = useMemo(() => {
    const ids = new Set(spans.map((s) => s.accountId))
    return team.filter((a) => ids.has(a.id))
  }, [team, spans])
  if (!tl || !rows.length) return null
  const worked = spans.reduce((ms, s) => ms + (s.end - s.start), 0)
  return (
    <div className="shrink-0 border-t border-line bg-surface">
      <div className="flex h-10 items-center gap-1 pr-2 pl-2">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[12px] hover:bg-hover">
          <ChevronDown className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-200', !open && '-rotate-90')} />
          <span className="shrink-0 font-medium text-ink-2">Who worked when</span>
          {!open && <Trace rows={rows} spans={spans} now={now} />}
          <span className={cn('tabular truncate text-ink-3', open ? 'flex-1' : 'max-w-[60%] shrink-0')}>
            {duration(worked)} of work{tl.peak > 1 ? `, up to ${tl.peak} at once` : ''}
          </span>
        </button>
        <Button size="sm" variant="ghost" onClick={onReplay} disabled={!canReplay} aria-label={replaying ? 'Stop the replay' : 'Replay everything that passed between them'}>
          {replaying ? <Square className="size-2.5 fill-current" strokeWidth={0} /> : <Play className="size-3 fill-current" strokeWidth={0} />}
          {replaying ? 'Stop' : 'Replay'}
        </Button>
      </div>
      {open && (
        <div className="flex max-h-[min(26vh,220px)] overflow-y-auto pb-3 [scrollbar-width:thin]">
          <div className="w-[148px] shrink-0 space-y-1 pl-5">
            {rows.map((a) => (
              <div key={a.id} className="flex h-6 items-center gap-2 text-[12px]">
                <Orb account={a} size={14} />
                <span className="truncate">{a.name}</span>
              </div>
            ))}
          </div>
          <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:thin]">
            <div className="relative space-y-1" style={{ width: tl.width > room ? tl.width : '100%' }}>
              {tl.breaks.map((b, i) => (
                <Tip key={i} label={`Nobody was working for ${gapLabel(b.gap)}`} side="top">
                  <span className="absolute top-0 bottom-0 z-[1] w-px border-l border-dashed border-line-2" style={{ left: b.x }} />
                </Tip>
              ))}
              {rows.map((a) => (
                <div key={a.id} className="relative h-6 rounded-[6px] bg-hover" style={accentVars(a.accent)}>
                  {spans
                    .filter((s) => s.accountId === a.id)
                    .map((s) => {
                      const left = tl.x(s.start)
                      const width = Math.max(5, tl.x(s.live ? now : s.end) - left)
                      return (
                        <Tip key={s.id} label={`${s.label} · ${duration((s.live ? now : s.end) - s.start)}`} side="top">
                          <span
                            className={cn('absolute top-[3px] bottom-[3px] rounded-[5px]', s.kind === 'task' ? 'bg-[var(--a2)]' : s.kind === 'you' ? 'bg-[color-mix(in_oklab,var(--a2)_62%,transparent)]' : 'bg-[color-mix(in_oklab,var(--a2)_34%,transparent)]')}
                            style={{ left, width }}
                          />
                        </Tip>
                      )
                    })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ───────────── what they said to each other ─────────────

function Who({ id, accounts }: { id: string; accounts: Account[] }) {
  if (id === YOU) return <span className="font-medium">You</span>
  const a = accounts.find((x) => x.id === id)
  return (
    <span className="inline-flex items-center gap-1.5 font-medium">
      <Orb account={a} size={13} /> {a?.name || 'A teammate'}
    </span>
  )
}

const BeatRow = memo(function BeatRow({ beat, accounts, task, lit, onOpen }: { beat: Beat; accounts: Account[]; task: Task | undefined; lit: boolean; onOpen(home: string): void }) {
  const [open, setOpen] = useState(false)
  const sender = accounts.find((a) => a.id === beat.from)
  const failed = beat.kind === 'report' && beat.status && beat.status !== 'done'
  const long = beat.text.length > 150 || beat.text.includes('\n')
  return (
    <div
      data-beat={beat.id}
      style={accentVars(sender?.accent)}
      className={cn('group/b relative rounded-[12px] px-3 py-2.5 transition-colors duration-300', lit ? 'bg-[var(--a-soft)] shadow-[inset_0_0_0_1px_var(--a-line)]' : 'hover:bg-hover')}
    >
      <div className="flex items-center gap-1.5 text-[12.5px]">
        <span className={cn('flex size-[18px] shrink-0 items-center justify-center rounded-full', beat.from === YOU ? 'bg-hover text-ink-2' : 'bg-[var(--a-soft)] text-[var(--a2)]', failed && 'bg-bad-soft text-bad')}>
          {failed ? <CircleAlert className="size-3" /> : beat.open ? <Hourglass className="size-2.5" /> : <KindIcon kind={beat.kind} className="size-3" />}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <Who id={beat.from} accounts={accounts} /> <span className="text-ink-3">{WORD[beat.kind]}</span> <Who id={beat.to} accounts={accounts} />
        </span>
        <span className="tabular shrink-0 text-[10.5px] text-ink-4">{new Date(beat.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        <Tip label="Open in the chat" side="left">
          <button onClick={() => onOpen(beat.home)} aria-label="Open in the chat" className="flex size-5 shrink-0 items-center justify-center rounded-[5px] text-ink-4 opacity-0 transition-opacity group-hover/b:opacity-100 hover:bg-active hover:text-ink">
            <ArrowUpRight className="size-3" />
          </button>
        </Tip>
      </div>
      {(beat.title || (task && runLabel(task)) || task?.waitingOn?.length) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[24px] text-[12.5px]">
          {beat.title && <span className="font-medium">{beat.title}</span>}
          {beat.kind === 'task' && task && runLabel(task) && <span className="text-[11px] text-ink-3">{runLabel(task)}</span>}
          {beat.kind === 'task' && task?.after?.length ? <span className="text-[11px] text-ink-3">{task.waitingOn?.length ? (task.waitingFor ? `waiting for ${task.waitingFor}` : 'waiting') : task.afterFor ? `after ${task.afterFor}` : 'lined up'}</span> : null}
        </div>
      )}
      <button onClick={() => long && setOpen((o) => !o)} className={cn('mt-0.5 block w-full pl-[24px] text-left', long ? 'cursor-pointer' : 'cursor-default')}>
        {open ? (
          <Markdown text={beat.text} compact className="!text-ink-2" />
        ) : (
          <span className="line-clamp-2 text-[12.5px] leading-snug [overflow-wrap:anywhere] text-ink-2">{plain(beat.text).slice(0, 260)}</span>
        )}
      </button>
      {beat.open && <div className="mt-1 pl-[24px] text-[11.5px] text-ink-3">Waiting for the answer…</div>}
    </div>
  )
})

type Filter = 'all' | 'work' | 'talk'

/** A yes-or-no that is remembered between visits, such as whether a panel is open. */
function useRemembered(key: string, start: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(key)
      return s === null ? start : s === '1'
    } catch {
      return start
    }
  })
  const set = useCallback(
    (next: boolean) => {
      setV(next)
      try {
        localStorage.setItem(key, next ? '1' : '0')
      } catch {
        /* forgotten next time */
      }
    },
    [key],
  )
  return [v, set]
}

/** Work changing hands, as opposed to talk: a task, its report, or a new agent being started. */
const isWork = (b: Beat): boolean => b.kind === 'task' || b.kind === 'report' || b.kind === 'joined'

function Feed({ beats, tasks, accounts, lit, replaying, onHide, over }: { beats: Beat[]; tasks: Task[]; accounts: Account[]; lit: string | null; replaying: boolean; onHide(): void; over?: boolean }) {
  const [filter, setFilter] = useState<Filter>('all')
  const setFocus = useStore((s) => s.setFocus)
  const setView = useStore((s) => s.setView)
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const shown = useMemo(() => (filter === 'all' ? beats : beats.filter((b) => isWork(b) === (filter === 'work'))), [beats, filter])

  useEffect(() => {
    const el = list.current
    if (el && stick.current && !replaying) el.scrollTop = el.scrollHeight
  }, [shown.length, replaying])
  // During a replay, follow whichever exchange is travelling across the stage.
  useEffect(() => {
    if (lit) list.current?.querySelector(`[data-beat="${lit}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [lit])

  const open = useCallback(
    (home: string) => {
      setFocus(home)
      setView('chat')
    },
    [setFocus, setView],
  )
  const work = beats.filter(isWork).length

  return (
    <aside className={cn('flex shrink-0 flex-col bg-surface', over ? 'absolute top-0 right-0 bottom-0 z-40 w-[min(380px,92%)] animate-fade-in shadow-pop' : 'w-[336px] border-l border-line xl:w-[404px]')}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2.5 pl-4">
        <Tip label="Close" side="bottom">
          <button aria-label="Hide the conversation" onClick={onHide} className="-ml-1.5 flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink">
            <PanelRightClose className="size-[15px]" />
          </button>
        </Tip>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">Between them</span>
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', badge: beats.length || undefined },
            { value: 'work', label: 'Handoffs', badge: work || undefined },
            { value: 'talk', label: 'Talk', badge: beats.length - work || undefined },
          ]}
        />
      </div>
      <div
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2"
      >
        {shown.map((b) => (
          <BeatRow key={b.id} beat={b} accounts={accounts} task={b.taskId ? tasks.find((t) => t.id === b.taskId) : undefined} lit={lit === b.id} onOpen={open} />
        ))}
        {!shown.length && <p className="px-3 pt-4 text-[12.5px] leading-relaxed text-ink-3">{beats.length ? 'Nothing of that kind yet.' : 'Every message, task, question and report that passes between you and the team is listed here as it happens.'}</p>}
      </div>
    </aside>
  )
}

// ───────────── the job, and what waits for you ─────────────

function Header({ count, view, setView, beats, feedOpen, beside, onFeed }: { count: Tally; view: View; setView(v: View): void; beats: number; feedOpen: boolean; beside: boolean; onFeed(): void }) {
  const all = count.tasks > 0 && count.done === count.tasks
  const now = ([['working', 'working'], ['queued', 'waiting'], ['problem', 'with a problem']] as const).filter(([k]) => count[k] > 0)
  return (
    <header className="@container shrink-0 border-b border-line">
      <div className="flex h-13 items-center gap-5 pr-3 pl-5">
        {count.tasks > 0 && (
          <div className="flex min-w-0 shrink-0 items-center gap-3">
            <span className="tabular flex items-center gap-1.5 text-[14px] font-semibold tracking-[-0.01em]">
              {all && <Check aria-hidden className="size-3.5 text-ok" strokeWidth={2.8} />}
              {count.done} of {count.tasks} {count.tasks === 1 ? 'task' : 'tasks'} done
              {count.stopped > 0 && <span className="font-normal text-ink-3">· {count.stopped} stopped</span>}
            </span>
            <span role="progressbar" aria-label="Tasks done" aria-valuemin={0} aria-valuemax={count.tasks} aria-valuenow={count.done} className="block h-1.5 w-[clamp(72px,14cqw,208px)] overflow-hidden rounded-full bg-active">
              <span className="block h-full origin-left rounded-full bg-ok transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${count.done / count.tasks})` }} />
            </span>
          </div>
        )}
        {count.tasks === 0 && !now.length && <span className="truncate text-[13px] text-ink-2">No tasks yet</span>}
        <span className="hidden shrink-0 items-center gap-3.5 text-[12px] text-ink-2 @[760px]:flex">
          {now.map(([k, w]) => (
            <span key={k} className="flex items-center gap-1.5"><StatusMark status={k} className="size-[6px]" /><span className="tabular">{count[k]}</span> {w}</span>
          ))}
        </span>
        <span className="min-w-0 flex-1" />
        <Segmented<View>
          value={view}
          onChange={setView}
          options={[
            { value: 'stage', label: <><Orbit className="size-3.5" /> Stage</> },
            { value: 'list', label: <><List className="size-3.5" /> List</> },
          ]}
        />
        {!beside && <button onClick={onFeed} aria-expanded={feedOpen} className={cn('-ml-2 flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] font-medium transition-colors', feedOpen ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink')}>
          <PanelRightOpen className="size-[15px]" /> <span className="hidden @[600px]:inline">Between them</span>
          {beats > 0 && <span className="tabular rounded-full bg-active px-1.5 text-[10.5px] leading-[15px]">{beats}</span>}
        </button>}
      </div>
    </header>
  )
}

/** Whoever waits for your word, always in the same place and one click from the answer. */
function NeedsYou({ who, onOpen }: { who: { account: Account; fact: Fact }[]; onOpen(id: string): void }) {
  const first = who[0]
  return (
    <>
      <div className="sr-only" role="status">{first ? `${first.account.name} needs your OK: ${first.fact.now}${who.length > 1 ? `. ${who.length - 1} more waiting` : ''}` : ''}</div>
      {first && (
        <div className="ts-strip mx-4 mt-3 flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[13px] bg-warn-soft py-2 pr-2 pl-3.5 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_48%,transparent)]" data-needs-you>
          <Orb account={first.account} size={24} />
          <span className="flex min-w-0 flex-1 items-baseline gap-2.5 text-[13px]">
            <span className="shrink-0 font-semibold">{first.account.name} <span className="text-warn">needs your OK</span></span>
            <span className="truncate text-ink-2">{first.fact.now}</span>
          </span>
          {who.slice(1, 4).map(({ account, fact }) => (
            <Tip key={account.id} label={`${account.name}: ${fact.now}`}>
              <button onClick={() => onOpen(account.id)} aria-label={`Review what ${account.name} asks`} className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
                <Orb account={account} size={16} /> {account.name}
              </button>
            </Tip>
          ))}
          {who.length > 4 && <span className="text-[12px] text-ink-2">and {who.length - 4} more</span>}
          <button onClick={() => onOpen(first.account.id)} className="flex h-8 shrink-0 items-center gap-1 rounded-[9px] bg-[#f0ad3a] pr-2.5 pl-3.5 text-[12.5px] font-semibold text-[#2a1b02] shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[filter] hover:brightness-110">
            Review <ChevronRight className="size-3.5" strokeWidth={2.4} />
          </button>
        </div>
      )}
    </>
  )
}

type View = 'stage' | 'list'

/** The team at work: who is on it, what each is doing now, and what passes between them. */
export function TeamFlow() {
  const chatId = useStore((s) => s.chatId) || ''
  const { team, leadId, tasks, byAccount, beats, live } = useFlow(chatId)
  const facts = useFacts(chatId, team, leadId)
  const dark = useDark()
  const loaded = useStore((s) => !!s.loaded[chatId])
  const [packets, setPackets] = useState<Packet[]>([])
  const [lit, setLit] = useState<string | null>(null)
  const [replaying, setReplaying] = useState(false)
  const seen = useRef<Set<string> | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [feed, setFeed] = useRemembered('ensemble.flow.between', false)
  const [listed, setListed] = useRemembered('ensemble.flow.list', false)
  // With little room the conversation slides over the team instead of squeezing it.
  const [frame, frameW] = useMeasured<HTMLDivElement>()
  const narrow = frameW > 0 && frameW < 1060
  const [overlay, setOverlay] = useState(false)
  const setFocus = useStore((s) => s.setFocus)
  const setView = useStore((s) => s.setView)
  const openAgent = useCallback(
    (id: string) => {
      setFocus(id)
      setView('chat')
    },
    [setFocus, setView],
  )

  const launch = useCallback((b: Beat) => {
    const id = `${b.id}:${Math.random().toString(36).slice(2, 7)}`
    setPackets((p) => [...p.slice(-5), { id, from: b.from, to: b.to, kind: b.kind, failed: b.kind === 'report' && !!b.status && b.status !== 'done' }])
    timers.current.push(setTimeout(() => setPackets((p) => p.filter((x) => x.id !== id)), 2000))
  }, [])

  // Before the next effect, which takes what is already there as seen: after it, the first arrival would be lost.
  useEffect(() => {
    // A replay belongs to the chat it was started in.
    for (const t of timers.current) clearTimeout(t)
    timers.current = []
    seen.current = null
    setPackets([])
    setLit(null)
    setReplaying(false)
  }, [chatId])

  // Anything that arrives while you are watching travels its line. What was already there does not.
  useEffect(() => {
    // A chat still being read from disk has no past yet: what it brings is not news.
    if (!loaded) return
    if (!seen.current) {
      seen.current = new Set(beats.map((b) => b.id))
      return
    }
    for (const b of beats) {
      if (seen.current.has(b.id)) continue
      seen.current.add(b.id)
      // Starting an agent and handing it its first task happen in one breath: one light, not two.
      if (!replaying && !(b.kind === 'joined' && beats.some((x) => x.kind === 'task' && x.to === b.to))) launch(b)
    }
  }, [beats, launch, replaying, loaded])

  useEffect(
    () => () => {
      for (const t of timers.current) clearTimeout(t)
    },
    [],
  )

  // The bar of a turn in progress grows while you look at it.
  const anyLive = live.split('|').some((x) => x && x !== '0')
  useEffect(() => {
    if (!anyLive) return
    const t = setInterval(() => setNow(Date.now()), 2000)
    return () => clearInterval(t)
  }, [anyLive])

  const spans = useMemo(() => {
    const st = useStore.getState()
    const states: Record<string, AgentState | undefined> = {}
    for (const a of team) states[a.id] = st.agents[agentKey(chatId, a.id)]
    return turnSpans(byAccount, states, now)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byAccount, live, chatId, team, anyLive ? now : 0])

  const count = useMemo(() => tally(tasks, [...facts.values()].map((f) => f.status)), [tasks, facts])
  const needing = useMemo(() => team.flatMap((account) => { const fact = facts.get(account.id); return fact?.status === 'needs' ? [{ account, fact }] : [] }), [team, facts])
  const latest = useMemo(() => {
    const b = [...beats].reverse().find((x) => x.kind !== 'said' && x.kind !== 'joined' && x.to !== YOU)
    const name = (id: string): string => (id === YOU ? 'you' : team.find((a) => a.id === id)?.name || 'a teammate')
    return b ? `${name(b.from)} ${WORD[b.kind]} ${name(b.to)}${b.title ? `: ${b.title}` : ''}` : ''
  }, [beats, team])

  const replay = (): void => {
    for (const t of timers.current) clearTimeout(t)
    timers.current = []
    setPackets([])
    if (replaying) {
      setReplaying(false)
      setLit(null)
      return
    }
    setReplaying(true)
    setListed(false)
    // Quick enough to watch a whole chat, slow enough to follow each step.
    const step = Math.max(380, Math.min(900, 22000 / Math.max(1, beats.length)))
    beats.forEach((b, i) => {
      timers.current.push(
        setTimeout(() => {
          setLit(b.id)
          launch(b)
        }, 500 + i * step),
      )
    })
    timers.current.push(
      setTimeout(
        () => {
          setReplaying(false)
          setLit(null)
        },
        beats.length * step + 1600,
      ),
    )
  }

  if (!chatId) return null
  if (!team.length) return null

  const beside = feed && !narrow
  const feedOpen = narrow ? overlay : feed
  const setFeedOpen = (v: boolean): void => (narrow ? setOverlay(v) : setFeed(v))

  return (
    <div ref={frame} className="relative flex h-full min-h-0 bg-surface">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Header count={count} view={listed ? 'list' : 'stage'} setView={(v) => setListed(v === 'list')} beats={beats.length} feedOpen={feedOpen} beside={beside} onFeed={() => setFeedOpen(!feedOpen)} />
        <NeedsYou who={needing} onOpen={openAgent} />
        {listed ? <TeamList team={team} leadId={leadId} facts={facts} onOpen={openAgent} /> : <Stage chatId={chatId} team={team} leadId={leadId} tasks={tasks} facts={facts} packets={packets} replaying={replaying} latest={latest} dark={dark} onOpen={openAgent} />}
        <Lanes team={team} spans={spans} now={now} replaying={replaying} canReplay={beats.length > 0} onReplay={replay} />
      </div>
      {feedOpen && (beside || narrow) && <Feed over={narrow} beats={beats} tasks={tasks} accounts={team} lit={lit} replaying={replaying} onHide={() => setFeedOpen(false)} />}
    </div>
  )
}
