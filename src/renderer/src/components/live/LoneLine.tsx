import { memo, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Clock3 } from 'lucide-react'
import type { AgentState } from '@shared/types'
import { runActivity } from '@shared/run-activity'
import { agentKey, isBusy, useStore } from '@/store'
import { useLazyStore } from '@/lib/lazy'
import { usePaceLeft } from '@/lib/pace'
import { showsWork } from '@/lib/stage'
import { RunDetails } from '../chat/RunStatus'
import { useStage } from '../stage/state'
import { Since } from '../team/parts'
import { useAlone } from './lone'
import { planLine } from './Status'
import { TimeLeft } from './TimeLeft'
import { MOVE } from '@/lib/motion'
import './live.css'

/** A run that has gone quiet, in a few words. Redraws only when the words change. */
export function useQuiet(run: AgentState | undefined): string {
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

/** The person gave a time, and it still counts. */
const useBoxed = (chatId: string): boolean =>
  useStore((s) => {
    const box = s.chats.find((c) => c.id === chatId)?.timeBox
    return !!box && !box.ended
  })

/** The one time, which opens how everyone is getting on. */
export function Clock({ chatId, runs, begin, align }: { chatId: string; runs: AgentState[]; begin: number; align?: 'start' | 'end' }) {
  const boxed = useBoxed(chatId)
  const left = usePaceLeft(chatId)
  if (boxed) return <TimeLeft chatId={chatId} align={align} />
  return (
    <RunDetails runs={runs} align={align}>
      <button type="button" className="ld-clock" aria-label="Run details" title={left ? left.tip : 'How each of them is getting on'}>
        {left ? left.text : <Since at={begin} />}
      </button>
    </RunDetails>
  )
}

const QUICK_MS = 3000

function Line({ chatId, run, since, said }: { chatId: string; run: AgentState; since: number; said: boolean }) {
  const quiet = useQuiet(run)
  const boxed = useBoxed(chatId)
  const k = agentKey(chatId, run.accountId)
  const [done, total] = useLazyStore((s) => planLine(s.items[k] ?? []), k).split('|')
  // What the row above, or the words being written, already say is not said again.
  const words = quiet || (said ? '' : run.activity || 'Working')
  // Work that is over in a moment never shows a clock.
  const [delay] = useState(() => Math.max(0, QUICK_MS - (Date.now() - since)))
  return (
    <div className="ld-lone" data-lone-line>
      {/* A time that was given has a clock of its own. */}
      {(words || !boxed) && <Clock3 aria-hidden className="size-[15px] shrink-0 text-ink-4" strokeWidth={1.75} style={words ? undefined : { animationDelay: `${delay}ms` }} />}
      {words && <span className={quiet ? 'text-ink-2' : 'shimmer-text'}>{words}</span>}
      <span className="ld-lone-time" style={{ animationDelay: `${delay}ms` }}>
        <Clock chatId={chatId} runs={[run]} begin={since} align="start" />
        {Number(total) > 1 && <span title="Steps of the plan">{done} of {total} steps</span>}
      </span>
    </div>
  )
}

/**
 * The last line of a reply under way, where the finish card will stand: the time, and what the agent is on whenever no
 * row above says it. Only while it is alone at work and nothing beside the chat shows the work (lone.ts).
 */
export const LoneLine = memo(function LoneLine({ chatId, accountId, said }: { chatId: string; accountId: string; said: boolean }) {
  const run = useStore((s) => s.agents[agentKey(chatId, accountId)])
  const { who, since } = useAlone(chatId)
  const view = useStore((s) => s.view)
  const beside = useStage((s) => s.both) && showsWork(view)
  // Over: the finish card takes its place at once.
  if (!isBusy(run)) return null
  return (
    <AnimatePresence initial={false}>
      {who === accountId && since && !beside && (
        <motion.div key={since} exit={{ height: 0, opacity: 0 }} transition={{ duration: MOVE, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
          <Line chatId={chatId} run={run} since={since} said={said} />
        </motion.div>
      )}
    </AnimatePresence>
  )
})
