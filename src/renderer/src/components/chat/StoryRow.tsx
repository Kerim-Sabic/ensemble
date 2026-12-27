import { memo } from 'react'
import { ChevronRight } from 'lucide-react'
import { agentKey, isBusy, useStore } from '@/store'
import { cn } from '@/lib/util'
import { rendered } from '@/lib/perf'
import { useStanding } from '@/lib/standing'
import { useStage } from '../stage/state'
import { storyWords, type StoryBlock } from './story'
import './rows.css'

// The lead's waiting, in one line that rewrites itself (story.ts): how many parts are back and who is still at it. Opens
// in place to every report, look at the tasks and "still waiting" it stands for.
export const StoryRow = memo(function StoryRow({ b, chatId, accountId, onToggle }: { b: StoryBlock; chatId: string; accountId: string; onToggle(key: string, open: boolean): void }) {
  rendered('StoryRow')
  // One string, so the row is drawn again only when its words change.
  const words = useStore((s) => {
    const mine = new Set(b.tasks)
    const tasks = (s.tasks[chatId] || []).filter((t) => mine.has(t.id) && t.status !== 'cancelled')
    const on = tasks.filter((t) => t.status === 'running')
    const out = (on.length ? on : tasks.filter((t) => t.status === 'queued')).map((t) => s.members[t.to]?.name || 'a teammate')
    return storyWords({ total: tasks.length, back: tasks.filter((t) => t.status === 'done').length, out: [...new Set(out)], over: b.over, lead: isBusy(s.agents[agentKey(chatId, accountId)]) ? s.members[accountId]?.name : undefined })
  })
  // Why nothing moves and what ends it, in the app's one sentence for it, while this wait is the one that lasts. With the
  // work beside the chat it stands there, and is not said twice on one screen.
  const wait = useStanding(chatId)?.wait
  const both = useStage((s) => s.both)
  const there = useStore((s) => s.view === 'live' || (s.view === 'result' && !!s.tasks[chatId]?.some((t) => t.status === 'running' || t.status === 'queued')))
  const says = b.over || (both && there) ? '' : wait?.says || ''
  return (
    <button type="button" className="fold story" data-story-line aria-expanded={b.open} title={b.open ? 'Fold it again' : 'Show every report and step in between'} onClick={() => onToggle(b.key, !b.open)}>
      <ChevronRight aria-hidden className={cn('fold-mark', b.open && 'rotate-90')} strokeWidth={2} />
      <span key={says || words} className="story-words min-w-0" role="status">{says || words}</span>
      <span aria-hidden className="fold-line" />
    </button>
  )
})
