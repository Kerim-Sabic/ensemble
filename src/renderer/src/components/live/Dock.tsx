import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUpRight, ChevronDown, Clock3, Hand, Hourglass } from 'lucide-react'
import type { Account, AgentState, Item, Task } from '@shared/types'
import { activeRuns, runActivity } from '@shared/run-activity'
import { jobWords } from '@shared/own-work'
import { agentKey, focusOf, isBusy, isWaiting, leadOf, useChatAgents, useStore } from '@/store'
import { accentVars, cn } from '@/lib/util'
import { planFrom } from '@/lib/derive'
import { labelOf, type Scene } from '@/lib/scene'
import { useLazyStore } from '@/lib/lazy'
import { rendered } from '@/lib/perf'
import { Orb, OrbStack } from '../Orb'
import { IconButton, Tip } from '../ui'
import { Since } from '../team/parts'
import { activityFor, requestStart, taskLabel } from '../ultra/activity'
import { RunDetails } from '../chat/RunStatus'
import { revealItem } from '../chat/Transcript'
import { Counts, Tile, useScene } from './AgentWindow'
import { SceneView } from './SceneView'
import { TimeLeft } from './TimeLeft'
import { PaceLeft } from '../pace/PaceLeft'
import { openWork } from './open'
import './live.css'

// Above the message box while anyone is at work: who is on what, how far it is, and a small live window for each of
// them. The one place in a chat that says so; the transcript keeps what was said and what came of it.

type Asked = Extract<Scene, { kind: 'need' }>['item']

const NO_TASKS: Task[] = []
const NO_ITEMS: Item[] = []
const FEW = 4
const OPEN = 'ensemble.dock.open'

const readOpen = (): boolean => {
  try {
    return localStorage.getItem(OPEN) !== '0'
  } catch {
    return true
  }
}

/** The steps of the present plan as "done|all|the step under way", or nothing. Read from the last request on. */
function planLine(items: Item[]): string {
  let from = Math.max(0, items.length - 800)
  for (let i = items.length - 1; i >= from; i--) {
    const it = items[i]
    if (it.kind === 'user' && !it.steered && !it.queued && !it.withdrawn) from = i
  }
  const plan = planFrom(items.slice(from))
  if (plan.length < 2) return ''
  const now = plan.find((s) => s.status === 'in_progress')
  return `${plan.filter((s) => s.status === 'completed').length}|${plan.length}|${now ? now.active || now.text : ''}`
}

/** Stays true for a moment after `on` ends, so handing over from one agent to the next does not close it and open it again. */
function useHeld(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(on)
  useEffect(() => {
    if (on) {
      setHeld(true)
      return
    }
    const t = setTimeout(() => setHeld(false), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return on || held
}

/** A run that has gone quiet, in a few words. Redraws only when the words change. */
function useQuiet(run: AgentState | undefined): string {
  const [text, setText] = useState('')
  useEffect(() => {
    if (!run) return setText('')
    const look = (): void => {
      const info = runActivity(run, Date.now())
      setText(info.quiet && !info.toolAlive ? info.summary : '')
    }
    look()
    const t = setInterval(look, 1000)
    return () => clearInterval(t)
  }, [run])
  return text
}

function Progress({ done, total, of, what }: { done: number; total: number; of: 'tasks' | 'steps'; what: string }) {
  return (
    <span className="ld-progress" title={what}>
      <span className="ld-track" aria-hidden><i style={{ width: `${(100 * done) / Math.max(1, total)}%` }} /></span>
      <span className="tabular">{done} of {total} {of}</span>
    </span>
  )
}

/** The question itself, answered here: whoever asks is in another part of the chat, and nobody should have to go and look. */
const AskHere = memo(function AskHere({ chatId, accountId, item }: { chatId: string; accountId: string; item: Asked }) {
  const account = useStore((s) => s.members[accountId])
  const scene = useMemo(() => ({ kind: 'need' as const, id: item.id, item }), [item])
  return (
    <div className="ld-ask" style={accentVars(account?.accent)}>
      <SceneView scene={scene} chatId={chatId} accountId={accountId} now />
    </div>
  )
})

/** The request itself, in a line: what it wants to run, what it asks, where to sign in. */
const askLine = (it: Asked): string => (it.kind === 'permission' ? it.title : it.kind === 'question' ? it.questions[0]?.question || '' : it.site)

const ASKS: Record<Asked['kind'], string> = { permission: 'needs your OK', question: 'has a question for you', signin: 'needs you to sign in' }

/** "Build the pricing page · Writing Pricing.tsx +42" for a lone agent: its task, and what it is on, from its window where that knows more than its last word. */
function Now({ chatId, run, account, task }: { chatId: string; run: AgentState; account: Account | undefined; task?: string }) {
  const { scene } = useScene(chatId, run.accountId, null, true, true)
  const cwd = useStore((s) => s.chats.find((c) => c.id === chatId)?.cwd)
  const label = scene?.kind === 'code' && scene.writing ? labelOf(scene, cwd) : null
  return (
    <>
      <span className="shrink-0 font-medium text-ink">{account?.name || 'Teammate'}</span>
      {task && <span className="ld-task" title={task}>{task}</span>}
      <span className={cn('min-w-0 truncate', run.phase !== 'waiting' && 'shimmer-text')}>{label ? `${label.word} ${label.title}` : run.activity || 'Working'}</span>
      {label && <Counts plus={label.plus} minus={label.minus} className="text-[11.5px]" />}
    </>
  )
}

const pick = (who: string): void => openWork({ who })

/** `rests`: agents whose reply has ended while something they left running goes on. They are named when nobody is at work. */
function Dock({ chatId, runs, rests, slim }: { chatId: string; runs: AgentState[]; rests: AgentState[]; slim?: boolean }) {
  rendered('LiveDock')
  const members = useStore((s) => s.members)
  const lead = useStore((s) => leadOf(s, chatId))
  const focus = useStore(focusOf)
  const setFocus = useStore((s) => s.setFocus)
  const tasks = useStore((s) => s.tasks[chatId] ?? NO_TASKS)
  const leadKey = lead ? agentKey(chatId, lead.id) : ''
  const since = useStore((s) => requestStart(s.items[leadKey]))
  const plan = useLazyStore((s) => planLine(s.items[leadKey] ?? NO_ITEMS), leadKey)
  const queuedId = useStore((s) => (runs[0]?.queued ? (s.items[agentKey(chatId, runs[0].accountId)] || []).find((i) => i.kind === 'user' && i.queued)?.id : undefined))
  const work = useMemo(() => activityFor(tasks, since), [tasks, since])
  const [open, setOpenNow] = useState(readOpen)
  const setOpen = (v: boolean): void => {
    setOpenNow(v)
    try {
      localStorage.setItem(OPEN, v ? '1' : '0')
    } catch {
      /* this window only */
    }
  }

  // Windows keep their places: whoever came first stays first, however the talk moves between them.
  const order = useRef<string[]>([])
  const busy = runs.filter(isBusy)
  const ids = busy.map((r) => r.accountId)
  order.current = [...order.current.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.current.includes(id))]
  const shown = order.current

  const first = runs[0]
  const rest = first ? undefined : rests[0]
  const quiet = useQuiet(busy.length === 1 ? first : undefined)
  const needs = runs.filter((r) => r.phase === 'waiting')
  const asks = needs[0]
  const asked = useStore((s) => {
    const it = asks?.pendingItemId ? s.items[agentKey(chatId, asks.accountId)]?.find((i) => i.id === asks.pendingItemId) : undefined
    return it && (it.kind === 'permission' || it.kind === 'question' || it.kind === 'signin') && it.status === 'pending' ? it : undefined
  })
  // In the chat that is open the question is right above; one from another agent is put here.
  const here = !slim && asks && asked && asks.accountId !== focus ? asked : undefined
  const taskOf = (r: AgentState): string | undefined => (r.taskId ? tasks.find((t) => t.id === r.taskId)?.title : undefined)
  const who = first && members[first.accountId]
  const [done, total, step] = plan.split('|')
  const steps = Number(total) || 0
  const begin = (work.visible.some((t) => t.status === 'running' || t.status === 'queued') || first?.accountId === lead?.id) && since ? since : first?.turnStartedAt
  const waiting = work.visible.find((t) => t.status === 'queued' || t.status === 'running')
  const show = (r: AgentState): void => {
    setFocus(r.accountId)
    if (r.pendingItemId) revealItem(r.chatId, r.accountId, r.pendingItemId)
  }
  const many = shown.length > 1
  // One window that belongs to whoever waits for an answer has nothing to show but the question.
  const windows = open && !slim && !here && shown.length > 0 && (many || !needs.length)
  const names = shown.map((id) => members[id]?.name || 'a teammate')
  const says = asks ? `${members[asks.accountId]?.name || 'A teammate'} ${asked ? ASKS[asked.kind] : 'needs your OK'}` : names.length === 2 ? `${names[0]} and ${names[1]}` : many ? `${shown.length} at work` : ''
  return (
    <section className="ld" data-needs={needs.length > 0 || undefined} data-many={many || undefined} aria-label="At work now">
      <span role="status" className="sr-only">{says || (who ? `${who.name} is at work` : rest ? `${members[rest.accountId]?.name || 'A teammate'} is waiting for something it started` : '')}</span>
      <div className="ld-head">
        {needs.length > 0 ? (
          <Hand className="size-4 shrink-0 text-warn" strokeWidth={2} />
        ) : !first && !rest ? (
          <Clock3 className="size-4 shrink-0 text-ink-3" strokeWidth={1.9} />
        ) : quiet || rest ? (
          <Hourglass className="size-4 shrink-0 text-ink-3" strokeWidth={1.9} />
        ) : many ? (
          <OrbStack accounts={shown.map((id) => members[id]).filter((a) => !!a).map((a) => ({ ...a, live: true }))} size={17} max={4} />
        ) : (
          <Orb account={who} size={17} live />
        )}
        <div className="ld-now">
          {needs.length > 0 ? (
            <>
              <span className="shrink-0 font-medium text-ink">{says}</span>
              {!here && <span className="min-w-0 truncate">{asked ? askLine(asked) : asks.activity}</span>}
              {needs.length > 1 && <span className="shrink-0">{needs.length - 1} more waiting</span>}
            </>
          ) : rest ? (
            <>
              <span className="shrink-0 font-medium text-ink">{members[rest.accountId]?.name || 'A teammate'}</span>
              <span className="min-w-0 truncate">is waiting for {jobWords(rest.waitsFor || [])}</span>
            </>
          ) : !first ? (
            <span className="truncate">{waiting ? taskLabel(waiting) : 'Nothing under way'}</span>
          ) : many ? (
            <>
              <span className="shrink-0 font-medium text-ink" title={names.length > 2 ? names.join(', ') : undefined}>{says}</span>
              {/* The plan's step is what they are all there for. What each of them is on is in its own window. */}
              <span className="min-w-0 truncate">{step || (work.issues ? work.headline : '')}</span>
            </>
          ) : (
            <Now chatId={chatId} run={first} account={who} task={taskOf(first)} />
          )}
        </div>
        {quiet && !needs.length && <span className="ld-quiet">{quiet}</span>}
        {rest && <span className="ld-quiet">Goes on by itself</span>}
        {asks && (here ? (
          <button type="button" className="ld-act" title={`Go to ${members[asks.accountId]?.name || 'its'} chat, with what led up to this`} onClick={() => show(asks)}>
            See why <ArrowUpRight className="size-3.5" />
          </button>
        ) : (
          <button type="button" className="ld-act ld-act-first" onClick={() => show(asks)}>
            Answer <ArrowUpRight className="size-3.5" />
          </button>
        ))}
        {!needs.length && queuedId && first && (
          <button type="button" className="ld-act" title="Your waiting message: send it now, change it or take it back" onClick={() => { setFocus(first.accountId); revealItem(first.chatId, first.accountId, queuedId) }}>
            Your message waits
          </button>
        )}
        {/* While someone waits for an answer, how far and how long can wait too. */}
        {asks ? null : work.count > 1 ? <Progress of="tasks" done={work.done} total={work.count} what={`${work.summary} · tasks handed out`} /> : steps > 1 ? <Progress of="steps" done={Number(done) || 0} total={steps} what="Steps of the plan" /> : null}
        {!asks && <TimeLeft chatId={chatId} />}
        {!asks && <PaceLeft chatId={chatId} />}
        {asks ? null : first && begin ? (
          <RunDetails runs={runs}>
            <button type="button" className="ld-clock" aria-label="Run details" title="How each of them is getting on">
              <Since at={begin} />
            </button>
          </RunDetails>
        ) : rest?.waitsFor?.[0] ? (
          <span className="ld-since" title="How long that has been running"><Since at={rest.waitsFor[0].since} /></span>
        ) : null}
        <Tip label="Watch the work" kbd="Ctrl 2" side="top">
          <button type="button" className="ld-act ld-watch" onClick={() => openWork()}>
            <i aria-hidden />
            Live
          </button>
        </Tip>
        {!slim && !here && shown.length > 0 && (many || !needs.length) && (
          <IconButton label={open ? 'Hide the windows' : 'Show what they are doing'} side="top" aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-0.5 size-6 rounded-[7px] text-ink-3">
            <ChevronDown className={cn('size-3.5 transition-transform duration-200', !open && 'rotate-180')} />
          </IconButton>
        )}
      </div>
      {here && <AskHere key={here.id} chatId={chatId} accountId={asks!.accountId} item={here} />}
      {/* The same windows for one as for many: whoever is there stays in place as others come and go. */}
      {windows && (
        <div className="ld-windows">
          {shown.slice(0, FEW).map((id) => {
            const a = members[id]
            const run = busy.find((r) => r.accountId === id)
            return a ? <Tile key={id} chatId={chatId} account={a} lead={id === lead?.id} task={run && taskOf(run)} doing={run?.activity || 'Thinking'} alone={!many} at={null} onPick={pick} /> : null
          })}
        </div>
      )}
    </section>
  )
}

/** `slim`: the line alone, while something else on the page already draws the agents. `seen`: the stage beside the chat shows the work, so this speaks up only for what needs the person. */
export const LiveDock = memo(function LiveDock({ chatId, slim, seen }: { chatId: string; slim?: boolean; seen?: boolean }) {
  const states = useChatAgents(chatId)
  const focus = useStore(focusOf)
  const now = useMemo(() => activeRuns(states, focus), [states, focus])
  const rests = useMemo(() => Object.values(states).filter(isWaiting), [states])
  const out = useStore((s) => !!s.tasks[chatId]?.some((t) => t.status === 'running' || t.status === 'queued'))
  const last = useRef(now)
  if (now.length) last.current = now
  const asks = now.some((r) => r.phase === 'waiting' || r.queued)
  const on = (now.length > 0 || rests.length > 0 || out) && (!seen || asks)
  const held = useHeld(on, 700)
  return (
    <AnimatePresence initial={false}>
      {held && (
        <motion.div
          key="dock"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="ws-side mx-auto w-full max-w-[820px] shrink-0 overflow-hidden px-7"
        >
          <Dock chatId={chatId} runs={now.length || rests.length || out ? now : last.current} rests={rests} slim={slim || seen} />
        </motion.div>
      )}
    </AnimatePresence>
  )
})
