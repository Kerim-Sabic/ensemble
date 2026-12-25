import { useId, useState } from 'react'
import { Check, ChevronRight, CircleAlert, Clock3, Minus, Radio } from 'lucide-react'
import { reportWords } from '@shared/outcome'
import type { Task } from '@shared/types'
import { agentKey, useStore } from '@/store'
import { cn } from '@/lib/util'
import { Markdown } from '../Markdown'
import { EvidenceBlock } from '../evidence/Evidence'
import { ongoing, taskLabel } from './activity'

function ActivityRow({ task, group, onOpen }: { task: Task; group: string; onOpen?(id: string): void }) {
  const [expanded, setExpanded] = useState(false)
  const owner = useStore(s => s.members[task.to])
  const activity = useStore(s => {
    const state = s.agents[agentKey(task.chatId, task.to)]
    return task.status === 'running' && state?.taskId === task.id ? state.activity : undefined
  })
  const problem = task.status === 'failed' || task.status === 'interrupted'
  const status = activity && !task.holding ? activity : taskLabel(task)
  const Icon = problem ? CircleAlert : task.status === 'done' ? Check : task.status === 'cancelled' ? Minus : task.status === 'queued' || task.holding ? Clock3 : Radio
  return (
    <details name={group} className="group/task rounded-lg open:bg-hover"
      onKeyDown={event => {
        if (event.key !== 'Escape' || !event.currentTarget.open || event.defaultPrevented) return
        event.stopPropagation()
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }}
      onToggle={event => {
        const row = event.currentTarget
        setExpanded(row.open)
        if (row.open) requestAnimationFrame(() => {
          if (row.open && row.parentElement) row.parentElement.scrollTop += row.getBoundingClientRect().top - row.parentElement.getBoundingClientRect().top - 4
        })
      }}>
      <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] hover:bg-hover">
        <Icon className={cn('size-3.5 shrink-0', problem ? 'text-warn' : task.status === 'done' ? 'text-ok' : task.status === 'running' && !task.holding ? 'text-link' : 'text-ink-3')} />
        <span className="min-w-0 flex-1 font-medium leading-snug text-ink [overflow-wrap:anywhere]">{task.title}</span>
        {expanded && ongoing(task) ? null : task.status === 'done' ? <span className="sr-only">Done</span> :
          <span title={status} className={cn('max-w-[34%] truncate text-[12px]', problem ? 'text-warn' : 'text-ink-3')}>{status}</span>}
        <span className="w-[15%] text-right break-words text-ink-2">{owner?.name}</span>
        <ChevronRight className="size-3.5 shrink-0 text-ink-3 group-open/task:rotate-90" />
      </summary>
      {expanded && <>
        {ongoing(task) && <p className="px-8 pb-1.5 text-[12px] text-ink-2 [overflow-wrap:anywhere]">{status}</p>}
        <ActivityDetail task={task} canOpen={!!owner && !owner.spawned?.gone} onOpen={onOpen} />
      </>}
    </details>
  )
}

function ActivityDetail({ task, canOpen, onOpen }: { task: Task; canOpen: boolean; onOpen?(id: string): void }) {
  return (
    <div className="pr-4 pb-3 pl-8 text-[12.5px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
      <Markdown text={task.result ? reportWords(task.result) : task.brief} compact replyTo={task.result ? task.to : undefined} msg={task.id} />
      {task.modelWhy && <details className="mt-1.5 text-ink-3"><summary className="cursor-pointer text-[12px] hover:text-ink">Why this model?</summary>{task.modelWhy}</details>}
      {canOpen && onOpen && <button className="mt-1 font-medium text-link hover:underline" onClick={() => onOpen(task.to)}>Open conversation</button>}
      {!ongoing(task) && <EvidenceBlock chatId={task.chatId} evidenceRef={{kind: 'task', taskId: task.id}} stamp={String(task.finishedAt)} className="mt-2" />}
    </div>
  )
}

export function ActivityList({ tasks, onOpen }: { tasks: Task[]; onOpen?(id: string): void }) {
  const group = useId()
  return (
    <div className="mx-1 max-h-[min(29vh,270px)] overflow-y-auto overscroll-contain border-t border-line py-1">
      {tasks.map(task => <ActivityRow key={task.id} task={task} group={group} onOpen={onOpen} />)}
    </div>
  )
}
