import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, Clock3, Hand, Hourglass } from 'lucide-react'
import type { AgentState, Item, Task } from '@shared/types'
import { activeRuns, runActivity } from '@shared/run-activity'
import { jobWords } from '@shared/own-work'
import { agentKey, focusOf, isBusy, isWaiting, leadOf, useChatAgents, useStore } from '@/store'
import { cn } from '@/lib/util'
import { askWords, offersResult, readyWords, worthShowing } from '@/lib/stage'
import { useLazyStore } from '@/lib/lazy'
import { usePaceLeft } from '@/lib/pace'
import { rendered } from '@/lib/perf'
import { Orb, OrbStack } from '../Orb'
import { IconButton, Tip } from '../ui'
import { Since } from '../team/parts'
import { activityFor, requestStart, taskLabel } from '../ultra/activity'
import { RunDetails } from '../chat/RunStatus'
import { revealItem } from '../chat/Transcript'
import { useStage } from '../stage/state'
import { useStagePick } from '../stage/pick'
import { Tile } from './AgentWindow'
import { AnswerCard } from './Answer'
import { askLine, goToAsk, useAsk, useAskPlace } from './asks'
import { Alone, planLine, Together } from './Status'
import { TimeLeft } from './TimeLeft'
import { openWork } from './open'
import './live.css'

// The one status line of a chat while the stage beside it shows something else, or nothing: who is on what, how far it
// is, and one time. While Live is on the stage its heading says all this, and nothing is left here but the card of an
// agent whose conversation is not the one on screen.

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

/** Stays true for a moment after `on` ends, so handing over from one agent to the next does not close it and open it again. */
function useHeld(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(on)
  useEffect(() => {
    if (on || !ms) {
      setHeld(on)
      return
    }
    const t = setTimeout(() => setHeld(false), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return on || (!!ms && held)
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

/** The one time, which opens how everyone is getting on. */
function Clock({ chatId, runs, begin }: { chatId: string; runs: AgentState[]; begin: number }) {
  const boxed = useStore((s) => {
    const box = s.chats.find((c) => c.id === chatId)?.timeBox
    return !!box && !box.ended
  })
  const left = usePaceLeft(chatId)
  if (boxed) return <TimeLeft chatId={chatId} />
  return (
    <RunDetails runs={runs}>
      <button type="button" className="ld-clock" aria-label="Run details" title={left ? left.tip : 'How each of them is getting on'}>
        {left ? left.text : <Since at={begin} />}
      </button>
    </RunDetails>
  )
}

const pick = (who: string): void => openWork({ who })

/** `rests`: agents whose reply has ended while something they left running goes on. They are named when nobody is at work. */
function Dock({ chatId, runs, rests, slim }: { chatId: string; runs: AgentState[]; rests: AgentState[]; slim?: boolean }) {
  rendered('LiveDock')
  const members = useStore((s) => s.members)
  const lead = useStore((s) => leadOf(s, chatId))
  const tasks = useStore((s) => s.tasks[chatId] ?? NO_TASKS)
  const leadKey = lead ? agentKey(chatId, lead.id) : ''
  const since = useStore((s) => requestStart(s.items[leadKey]))
  const plan = useLazyStore((s) => planLine(s.items[leadKey] ?? NO_ITEMS), leadKey)
  const queuedId = useStore((s) => (runs[0]?.queued ? (s.items[agentKey(chatId, runs[0].accountId)] || []).find((i) => i.kind === 'user' && i.queued)?.id : undefined))
  const setFocus = useStore((s) => s.setFocus)
  const work = useMemo(() => activityFor(tasks, since), [tasks, since])
  const ask = useAsk(chatId)
  const place = useAskPlace(ask?.accountId)
  const view = useStore((s) => s.view)
  const shownResult = useStore((s) => worthShowing(s.results[chatId], since || 0))
  const seenResult = useStage((s) => s.seen[chatId] || 0)
  const stagePick = useStagePick()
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
  const taskOf = (r: AgentState): string | undefined => (r.taskId ? tasks.find((t) => t.id === r.taskId)?.title : undefined)
  const who = first && members[first.accountId]
  const [done, total, step] = plan.split('|')
  const steps = Number(total) || 0
  const begin = (work.visible.some((t) => t.status === 'running' || t.status === 'queued') || first?.accountId === lead?.id) && since ? since : first?.turnStartedAt
  const waiting = work.visible.find((t) => t.status === 'queued' || t.status === 'running')
  const many = shown.length > 1
  const card = place === 'chat' && ask ? ask : undefined
  // One window that belongs to whoever waits for an answer has nothing to show but the question.
  const windows = open && !slim && !card && shown.length > 0 && (many || !ask)
  const names = shown.map((id) => members[id]?.name || 'a teammate')
  const says = ask ? askWords(ask.name, ask.item.kind) : names.length === 2 ? `${names[0]} and ${names[1]}` : many ? `${shown.length} at work` : ''
  const ready = offersResult(view, shownResult, seenResult) ? shownResult : undefined
  return (
    <section className="ld" data-needs={!!ask || undefined} data-many={many || undefined} aria-label="At work now">
      <span role="status" className="sr-only">{says || (who ? `${who.name} is at work` : rest ? `${members[rest.accountId]?.name || 'A teammate'} is waiting for something it started` : '')}</span>
      <div className="ld-head">
        {ask ? (
          <Hand className="size-4 shrink-0 text-warn" strokeWidth={2} />
        ) : !first && !rest ? (
          <Clock3 className="size-4 shrink-0 text-ink-3" strokeWidth={1.9} />
        ) : quiet || rest ? (
          <Hourglass className="size-4 shrink-0 text-ink-3" strokeWidth={1.9} />
        ) : many ? (
          <OrbStack accounts={shown.map((id) => members[id]).filter((a) => !!a)} size={17} max={4} />
        ) : (
          <Orb account={who} size={17} />
        )}
        {/* A part that has no room goes whole to a line out of sight: nothing is cut to a stump. */}
        <div className="ld-now">
          {ask ? (
            <>
              <span className="ld-who">{says}</span>
              {!card && <span className="ld-what" title={askLine(ask.item)}>{askLine(ask.item)}</span>}
              {ask.more > 0 && <span className="shrink-0">{ask.more} more waiting</span>}
            </>
          ) : rest ? (
            <>
              <span className="ld-who">{members[rest.accountId]?.name || 'A teammate'}</span>
              <span className="ld-what">is waiting for {jobWords(rest.waitsFor || [])}</span>
            </>
          ) : !first ? (
            <span className="ld-what">{waiting ? taskLabel(waiting) : 'Nothing under way'}</span>
          ) : many ? (
            <Together names={names} step={step || (work.issues ? work.headline : '')} />
          ) : (
            <Alone chatId={chatId} run={first} account={who} task={taskOf(first)} />
          )}
        </div>
        {quiet && !ask && <span className="ld-quiet">{quiet}</span>}
        {rest && !ask && <span className="ld-quiet">Goes on by itself</span>}
        {ask && !card && (
          <button type="button" className="ld-act" onClick={() => goToAsk(chatId, ask)}>Show</button>
        )}
        {!ask && queuedId && first && (
          <button type="button" className="ld-act ld-part-queued" title="Your waiting message: send it now, change it or take it back" onClick={() => { setFocus(first.accountId); revealItem(first.chatId, first.accountId, queuedId) }}>
            Your message waits
          </button>
        )}
        {ready && !ask && (
          <button type="button" className="ld-act ld-ready" onClick={() => stagePick('result')}>
            {readyWords(ready)}: <b>Show</b>
          </button>
        )}
        {/* While someone waits for an answer, how far and how long can wait too. */}
        {ask ? null : work.count > 1 ? <Progress of="tasks" done={work.done} total={work.count} what={`${work.summary} · tasks handed out`} /> : steps > 1 ? <Progress of="steps" done={Number(done) || 0} total={steps} what="Steps of the plan" /> : null}
        {ask ? null : first && begin ? (
          <Clock chatId={chatId} runs={runs} begin={begin} />
        ) : rest?.waitsFor?.[0] ? (
          <span className="ld-since" title="How long that has been running"><Since at={rest.waitsFor[0].since} /></span>
        ) : null}
        <Tip label="Watch the work" kbd="Ctrl 2" side="top">
          <button type="button" className="ld-act ld-watch" onClick={() => openWork()}>Watch</button>
        </Tip>
        {!slim && !card && shown.length > 0 && (many || !ask) && (
          <IconButton label={open ? 'Hide the windows' : 'Show what they are doing'} side="top" aria-expanded={open} onClick={() => setOpen(!open)} className="ld-fold -ml-0.5 size-6 rounded-[7px] text-ink-3">
            <ChevronDown className={cn('size-3.5 transition-transform duration-200', !open && 'rotate-180')} />
          </IconButton>
        )}
      </div>
      {card && <div key={card.item.id} className="ld-ask"><AnswerCard chatId={chatId} accountId={card.accountId} item={card.item} /></div>}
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

/** Beside Live only this is left of the line: the card of an agent whose conversation is not the one on screen. */
function OnlyTheCard({ chatId }: { chatId: string }) {
  const ask = useAsk(chatId)
  const place = useAskPlace(ask?.accountId)
  if (!ask || place !== 'chat') return null
  return (
    <section className="ld" data-needs aria-label="Waiting for you">
      <div className="ld-head">
        <Hand aria-hidden className="size-4 shrink-0 text-warn" strokeWidth={2} />
        <div className="ld-now">
          <span className="ld-who">{askWords(ask.name, ask.item.kind)}</span>
          {ask.more > 0 && <span className="shrink-0">{ask.more} more waiting</span>}
        </div>
        <button type="button" className="ld-act" title={`Go to ${ask.name}'s chat, with what led up to this`} onClick={() => goToAsk(chatId, ask)}>See why</button>
      </div>
      <div key={ask.item.id} className="ld-ask"><AnswerCard chatId={chatId} accountId={ask.accountId} item={ask.item} /></div>
    </section>
  )
}

/** `slim`: the line alone, while something else on the page already draws the agents. `seen`: the stage beside the chat shows the work, so its heading is the line. */
export const LiveDock = memo(function LiveDock({ chatId, slim, seen }: { chatId: string; slim?: boolean; seen?: boolean }) {
  const states = useChatAgents(chatId)
  const focus = useStore(focusOf)
  const now = useMemo(() => activeRuns(states, focus), [states, focus])
  const rests = useMemo(() => Object.values(states).filter(isWaiting), [states])
  const out = useStore((s) => !!s.tasks[chatId]?.some((t) => t.status === 'running' || t.status === 'queued'))
  const last = useRef(now)
  if (now.length) last.current = now
  const ask = useAsk(chatId)
  const place = useAskPlace(ask?.accountId)
  const on = seen ? !!ask && place === 'chat' : now.length > 0 || rests.length > 0 || out
  // The line stays a moment between one agent and the next; beside Live it goes the moment Live opens.
  const held = useHeld(on, seen ? 0 : 700)
  return (
    <AnimatePresence initial={false}>
      {held && (
        <motion.div
          key={seen ? 'card' : 'dock'}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0, transition: { duration: seen ? 0 : 0.22 } }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="ws-side mx-auto w-full max-w-[820px] shrink-0 overflow-hidden px-7"
        >
          {seen ? <OnlyTheCard chatId={chatId} /> : <Dock chatId={chatId} runs={now.length || rests.length || out ? now : last.current} rests={rests} slim={slim} />}
        </motion.div>
      )}
    </AnimatePresence>
  )
})
