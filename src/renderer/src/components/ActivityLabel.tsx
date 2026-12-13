import type { AgentState } from '@shared/types'
import { runActivity } from '@shared/run-activity'
import { cn } from '@/lib/util'

/** Parent rows already own an elapsed timer. Keep the short label consistent across views. */
export function ActivityLabel({ state, className }: { state: AgentState | undefined; className?: string }) {
  if (!state) return null
  const info = runActivity(state, Date.now())
  const warning = info.waiting
  return <span className={cn(className, warning ? 'font-medium text-warn' : 'text-ink-2')}
    title={info.label + ' · ' + info.detail}>{info.quiet || info.toolAlive ? info.summary : info.label}</span>
}
