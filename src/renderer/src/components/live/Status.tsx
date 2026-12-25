// The one status line's words: who does what, and one time. The line above the message box and the heading of Live
// say it with the same parts, so the two can never tell different stories.

import type { Account, AgentState, Item } from '@shared/types'
import { useStore } from '@/store'
import { planFrom } from '@/lib/derive'
import { cn } from '@/lib/util'
import { labelOf } from '@/lib/scene'
import { usePaceLeft } from '@/lib/pace'
import { Since } from '../team/parts'
import { Counts, useScene } from './AgentWindow'
import { TimeLeft } from './TimeLeft'

/** The steps of the present plan as "done|all|the step under way", or nothing. Read from the last request on. */
export function planLine(items: Item[]): string {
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

/** "Claude 3 · Writing Pricing.tsx +42" for a lone agent: its task, and what it is on, from its window where that knows more than its last word. */
export function Alone({ chatId, run, account, task }: { chatId: string; run: AgentState; account: Account | undefined; task?: string }) {
  const { scene } = useScene(chatId, run.accountId, null, true, true)
  const cwd = useStore((s) => s.chats.find((c) => c.id === chatId)?.cwd)
  const label = scene?.kind === 'code' && scene.writing ? labelOf(scene, cwd) : null
  return (
    <>
      <span className="ld-who">{account?.name || 'Teammate'}</span>
      <span className={cn('ld-what', run.phase !== 'waiting' && 'shimmer-text')} title={task}>{label ? `${label.word} ${label.title}` : run.activity || task || 'Working'}</span>
      {label && <Counts plus={label.plus} minus={label.minus} className="shrink-0 text-[11.5px]" />}
    </>
  )
}

/** "3 at work", with the plan's step they are all there for. What each of them is on is in its own window. */
export function Together({ names, step }: { names: string[]; step: string }) {
  return (
    <>
      <span className="ld-who" title={names.length > 2 ? names.join(', ') : undefined}>{names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.length} at work`}</span>
      {step && <span className="ld-what">{step}</span>}
    </>
  )
}

/**
 * One time and no more: what the person asked for if they gave a time, else about how long is left, else how long it
 * has been. `paused` while everyone waits for the person.
 */
export function OneTime({ chatId, since, paused }: { chatId: string; since?: number; paused?: boolean }) {
  const boxed = useStore((s) => {
    const box = s.chats.find((c) => c.id === chatId)?.timeBox
    return !!box && !box.ended
  })
  const left = usePaceLeft(chatId)
  if (paused) return left && !boxed ? <span className="ld-time" title="The time left stands still while it waits for you">{left.text}, paused</span> : null
  if (boxed) return <TimeLeft chatId={chatId} />
  if (left) return <span className="ld-time pace-left" title={left.tip} tabIndex={0}>{left.text}</span>
  return since ? <span className="ld-time" title="How long this has been going on"><Since at={since} /></span> : null
}
