import { memo, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowUpRight, Ban, Bot, Check, ChevronRight, CircleAlert, FilePen, FilePlus2, FileText, Globe, Image as ImageIcon,
  ListChecks, MessageCircle, MousePointerClick, NotebookText, Pause, Search, SquareTerminal, UserCheck, UserPlus, Users, Wrench,
} from 'lucide-react'
import { useStore } from '@/store'
import { cn, duration } from '@/lib/util'
import { rendered } from '@/lib/perf'
import { Spinner } from '../ui'
import { present, type FactKind, type Jump, type Line, type Recap, type TaskInfo, type View } from './recap'

// The work recap: a few plain lines of what an agent has got done in this run, drawn after its latest work.
// It updates as work happens and settles to a one-line summary once the run is over. Whether the run is
// stuck is shown elsewhere (the run bar); this says what was done, what happens now and what waits for you.

const KIND_ICON: Record<FactKind | 'failed' | 'paused' | 'cancelled', typeof Check> = {
  read: FileText, search: Search, edit: FilePen, write: FilePlus2, run: SquareTerminal, web: Globe, browser: MousePointerClick,
  computer: MousePointerClick, image: ImageIcon, plan: ListChecks, team: Users, note: NotebookText, helper: Bot, tool: Wrench,
  task: Check, spawn: UserPlus, ask: MessageCircle, message: MessageCircle, failed: CircleAlert, paused: Pause, cancelled: Ban, social: Globe,
}

/** Runs someone opened or folded by hand, by the run's key: scrolling away and back does not undo it. */
const opened = new Map<string, boolean | null>()

const TONE: Record<View['tone'], string> = {
  work: 'text-ink-3',
  ok: 'text-ok',
  warn: 'text-warn',
  bad: 'text-bad',
  muted: 'text-ink-3',
}

function LineIcon({ line }: { line: Line }) {
  // A tick is for what got done. A failure never gets one.
  const Icon = line.tone === 'win' ? Check : KIND_ICON[line.kind]
  return (
    <span
      className={cn(
        'flex size-[18px] shrink-0 items-center justify-center rounded-full',
        line.tone === 'win' && 'bg-ok-soft text-ok',
        line.tone === 'bad' && 'bg-bad-soft text-bad',
        line.tone === 'warn' && 'bg-warn-soft text-warn',
        line.tone === 'info' && 'text-ink-3',
      )}
    >
      <Icon className={line.tone === 'win' ? 'size-[11px]' : 'size-[14px]'} strokeWidth={line.tone === 'win' ? 2.75 : 1.75} />
    </span>
  )
}

function Go({ onClick, children, className, label }: { onClick(): void; children: ReactNode; className?: string; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn('group/l flex min-h-[26px] w-full items-center gap-2 rounded-[7px] px-1.5 py-[3px] text-left text-[12.5px] transition-colors hover:bg-hover', className)}
    >
      {children}
      <ArrowUpRight className="size-3 shrink-0 text-ink-3 transition-colors group-hover/l:text-link group-focus-visible/l:text-link" />
    </button>
  )
}

export const WorkRecap = memo(function WorkRecap({
  recap,
  chatId,
  compact,
  onJump,
  onOpen,
}: {
  recap: Recap
  chatId: string
  compact?: boolean
  /** Scroll to a row of this transcript and flash it. */
  onJump(itemId: string): void
  /** Open a teammate. */
  onOpen(accountId: string): void
}) {
  rendered('WorkRecap')
  const hasTasks = recap.facts.some((f) => f.kind === 'task')
  const taskList = useStore((s) => (hasTasks ? s.tasks[chatId] : undefined))
  const members = useStore((s) => (recap.agents.length ? s.members : undefined))
  const tasks = useMemo(() => (taskList ? new Map<string, TaskInfo>(taskList.map((t) => [t.id, { status: t.status, title: t.title, to: t.to, parentTaskId: t.parentTaskId, holding: t.holding }])) : undefined), [taskList])
  const view = useMemo(() => present(recap, tasks, (id) => members?.[id]?.name || 'a teammate'), [recap, tasks, members])

  const [open, setOpenNow] = useState<boolean | null>(() => opened.get(recap.key) ?? null)
  const [all, setAll] = useState(false)
  const setOpen = (v: boolean): void => {
    if (opened.size >= 500 && !opened.has(recap.key)) opened.delete(opened.keys().next().value!)
    opened.set(recap.key, v)
    setOpenNow(v)
  }
  // Open while it is going on, so the latest work is in view; folded to its summary once it is over, unless held open.
  const expanded = open ?? view.active
  const cap = view.active ? 4 : 10
  const hidden = all ? 0 : Math.max(0, view.lines.length - cap)
  const lines = hidden ? view.lines.slice(-cap) : view.lines
  const go = (j: Jump | undefined): void => {
    if (!j) return
    if ('agent' in j) onOpen(j.agent)
    else onJump(j.item)
  }
  const Lead = view.active ? null : view.tone === 'bad' ? CircleAlert : view.tone === 'warn' ? CircleAlert : view.tone === 'muted' ? Pause : Check
  const meta = view.active
    ? [view.steps ? (view.steps === 1 ? '1 step' : `${view.steps} steps`) : '', view.tasks.total ? `${view.tasks.done} of ${view.tasks.total} tasks` : ''].filter(Boolean).join(' · ')
    : view.durationMs && view.durationMs >= 2000 ? duration(view.durationMs) : ''
  const empty = !view.lines.length && !view.now && !view.needs.length

  return (
    <section
      aria-label="What got done"
      data-recap
      data-state={view.active ? 'active' : recap.state}
      className={cn('my-2.5 min-w-0 animate-rise rounded-[12px] [overflow-wrap:anywhere] bg-surface-2 ring-1 ring-line', view.needs.length > 0 && view.active && 'ring-warn/35')}
    >
      <button
        aria-expanded={expanded}
        title={expanded ? 'Collapse progress' : 'Expand progress'}
        onClick={() => setOpen(!expanded)}
        className={cn('flex w-full items-center gap-2 rounded-[12px] px-3 text-left text-[12.5px] transition-colors hover:bg-hover', compact ? 'min-h-8 py-1' : 'min-h-9 py-1.5')}
      >
        <span className={cn('flex size-[18px] shrink-0 items-center justify-center', TONE[view.tone])}>
          {Lead ? <Lead className="size-[15px]" strokeWidth={2.25} /> : <Spinner className="size-3.5" />}
        </span>
        <span className={cn('min-w-0 flex-1 truncate font-semibold', view.tone === 'bad' ? 'text-bad' : 'text-ink')}>{view.title}</span>
        {view.failed > 0 && <span className="tabular shrink-0 rounded-full bg-bad-soft px-1.5 text-[11px] leading-[18px] font-medium text-bad">{view.failed} failed</span>}
        {meta && <span className="tabular shrink-0 text-[11.5px] text-ink-3">{meta}</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-200', expanded && 'rotate-90')} />
      </button>
      <span aria-live="polite" aria-atomic="true" className="sr-only">{view.active ? [lines.at(-1)?.text, view.needs[0]?.text].filter(Boolean).join('. ') : ''}</span>
      {/* Folding is a change of height, not a jump: the row below slides up. */}
      <div className={cn('grid transition-[grid-template-rows] duration-150 ease-out motion-reduce:transition-none', expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="min-h-0 overflow-hidden" inert={!expanded} aria-hidden={!expanded}>
          {!empty && (
            <div data-progress-lines className={cn('overflow-y-auto border-t border-line px-1.5 pt-1 pb-1.5', compact ? 'max-h-40' : 'max-h-[min(320px,36vh)]')}>
              {hidden > 0 && (
                <button onClick={() => setAll(true)} className="mb-0.5 flex h-6 w-full items-center rounded-[7px] px-1.5 text-left text-[11.5px] text-ink-3 hover:bg-hover hover:text-ink-2">
                  Show {hidden} earlier
                </button>
              )}
              {lines.length > 0 && (
                <ul className="space-y-px">
                  {lines.map((l) => (
                    <li key={l.key} className="animate-rise">
                      <Go onClick={() => go(l.jump)} label={`${l.text}${l.detail ? '. ' + l.detail : ''}. Show it`}>
                        <LineIcon line={l} />
                        <span className="min-w-0 flex-1">
                          <span className={cn('selectable', l.tone === 'bad' ? 'text-bad' : 'text-ink')}>{l.text}</span>
                          {l.detail && <span className="text-ink-3"> · {l.detail}</span>}
                        </span>
                      </Go>
                      {l.sub && (
                        <ul className="mb-0.5 ml-[17px] border-l border-line pl-2.5">
                          {l.sub.map((s, i) => (
                            <li key={i}>
                              <button
                                onClick={() => go(s.jump)}
                                className="flex h-6 w-full items-center rounded-[6px] px-1.5 text-left text-[12px] text-ink-2 hover:bg-hover hover:text-ink"
                              >
                                <span className="truncate">{s.text}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {view.now && (
                <Go onClick={() => go(view.now?.jump)} label={`${view.now.text}. Show it`} className={cn(lines.length > 0 && 'mt-1')}>
                  <span className="flex size-[18px] shrink-0 items-center justify-center"><Spinner className="size-3" /></span>
                  <span className="line-clamp-2 min-w-0 flex-1">
                    <span className="mr-1.5 text-[11px] font-semibold tracking-wide text-ink-4 uppercase">Now</span>
                    <span className="text-ink-2">{view.now.text}</span>
                  </span>
                </Go>
              )}
              {view.needs.map((n) => (
                <Go key={n.text} onClick={() => go(n.jump)} label={`${n.text}. Show it`} className="mt-1 bg-warn-soft text-warn hover:bg-warn-soft">
                  <span className="flex size-[18px] shrink-0 items-center justify-center"><UserCheck className="size-[14px]" strokeWidth={2} /></span>
                  <span className="min-w-0 flex-1 truncate font-medium">{n.text}</span>
                </Go>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
})
