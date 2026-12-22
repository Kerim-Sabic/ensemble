import { ArrowRight, Brain } from 'lucide-react'
import { count, running, studyLine } from '@shared/live-study'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '@/store'
import { useCortex } from './cortexStore'

/** At the top of Cortex while a study runs that is not the one on screen. */
export function LearningNow() {
  const now = useStore(useShallow((s) => s.studies.filter(running)))
  const watching = useCortex((s) => (s.tab === 'studies' ? s.liveId : null))
  const tab = useCortex((s) => s.tab)
  const others = now.filter((s) => s.id !== watching)
  // The learning map opens the running study by itself.
  if (!others.length || (tab === 'studies' && !watching && now.length === 1)) return null
  const { rest } = studyLine(others[0])
  return (
    <button type="button" data-learning-now className="flex w-full shrink-0 items-center gap-2.5 border-b border-line bg-surface px-4 py-2 text-left text-[12.5px] text-ink-2 hover:bg-hover" onClick={() => useCortex.getState().watch(others[0].id)}>
      <Brain size={15} className="shrink-0 text-link" />
      <span className="min-w-0 flex-1 truncate"><span className="font-medium text-ink">Learning now: {others[0].topic}</span> · {rest}{others.length > 1 ? ` · and ${count(others.length - 1, 'other study', 'other studies')}` : ''}</span>
      <span className="flex shrink-0 items-center gap-1 font-medium text-link">Watch<ArrowRight size={13} /></span>
    </button>
  )
}
