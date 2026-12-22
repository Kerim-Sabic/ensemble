import { useEffect, useState } from 'react'
import type { Task } from '@shared/types'
import { taskEstimates, taskUsageLine, type Group } from '@shared/usage-report'
import { useStore } from '@/store'
import { api } from '@/lib/util'

/** Use the same local ledger as Mission control. Never contact a provider to explain a number. */
export function TaskEstimateDetails({ task }: { task: Task }) {
  const accounts = useStore(s => s.accounts)
  const [open, expand] = useState(false)
  const [sources, setSources] = useState<Group[] | null>()
  useEffect(() => {
    if (!open) return
    let alive = true
    void api.usageLedger(400).then(rows => {
      if (alive) setSources(taskEstimates(rows, task.chatId, task.id, accounts))
    }, () => { if (alive) setSources(null) })
    return () => { alive = false }
  }, [open, task.id, task.chatId, accounts, task.usage?.turns])
  const found = sources?.reduce((sum,g) => sum + g.total.turns, 0)
  const total = task.usage?.turns
  const mismatch = found !== total || Math.abs((sources?.reduce((sum,g) => sum + g.total.usd, 0) || 0) - (task.usage?.usd || 0)) > 0.00001
  return <details className="mt-1.5" onToggle={e => expand(e.currentTarget.open)} data-estimate-details>
    <summary className="w-fit cursor-pointer text-link">Which accounts were used?</summary>
    {open && <div className="mt-2 rounded-xl bg-surface-2 px-3 py-2.5 leading-relaxed text-ink-2">
      <p>These dollars are estimates at API prices, not a bill. On a plan they show what the same work would have cost through the API. Your provider’s billing page has the real charges.</p>
      {sources === undefined ? <p>Reading the local usage log…</p> : sources === null ? <p>The local usage log is unavailable.</p> :
        <>
          <ul className="divide-y divide-line">
            {sources.map(g => <li key={g.key} className="py-2 [overflow-wrap:anywhere]">
              <p className="font-medium text-ink">{g.label}</p>
              <p className="tabular text-ink-2">{taskUsageLine(g.total)}</p>
            </li>)}
          </ul>
          {mismatch && <p className="mt-1">The usage log and task totals differ. The log holds up to 400 days of recorded turns.</p>}
        </>}
      <p className="text-ink-3">“Billing not known” means the app was not told who pays: the provider does not say, the plan’s allowance was used up, or the work is from before the app kept this. Every attempt counts, including retries.</p>
    </div>}
  </details>
}
