import { memo, useMemo } from 'react'
import { ChevronRight } from 'lucide-react'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { rendered } from '@/lib/perf'
import { sayDone, type TaskInfo } from './recap'
import type { FoldBlock } from './settle'
import './rows.css'

// Finished work, in one line between the question and the answer. Opens in place to everything that was done.
export const FoldRow = memo(function FoldRow({ b, chatId, onToggle }: { b: FoldBlock; chatId: string; onToggle(key: string, open: boolean): void }) {
  rendered('FoldRow')
  const hasTasks = b.held.facts.some((f) => f.kind === 'task')
  const list = useStore((s) => (hasTasks ? s.tasks[chatId] : undefined))
  const members = useStore((s) => (b.agents.length ? s.members : undefined))
  const done = useMemo(() => {
    const tasks = list ? new Map<string, TaskInfo>(list.map((t) => [t.id, { status: t.status, parentTaskId: t.parentTaskId }])) : undefined
    return sayDone(b.held, tasks, (id) => members?.[id]?.name || 'a teammate')
  }, [b.held, list, members])
  return (
    <button type="button" className="fold" data-fold aria-expanded={b.open} title={b.open ? 'Fold it again' : 'Show everything that was done'} onClick={() => onToggle(b.key, !b.open)}>
      <ChevronRight aria-hidden className={cn('fold-mark', b.open && 'rotate-90')} strokeWidth={2} />
      {/* Where there is less room it says less, whole: what does not fit is left out rather than cut in the middle of a name. */}
      <span className="fold-said">{(done.title || 'What was said along the way').split(/, (?=\p{Ll})/u).map((t, i) => <span key={t}>{i ? `, ${t}` : t}</span>)}</span>
      {done.failed > 0 && <span className="tabular shrink-0 text-bad">{done.failed} failed</span>}
      <span aria-hidden className="fold-line" />
      {done.steps > 0 && <span className="fold-count tabular">{done.steps === 1 ? '1 step' : `${done.steps} steps`}</span>}
    </button>
  )
})
