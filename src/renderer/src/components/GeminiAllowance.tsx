import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Account, AccountUsage, GeminiAllowance as Allowance } from '@shared/types'
import type { LedgerRow } from '@shared/usage-report'
import { geminiWork } from '@shared/gemini-usage'
import { api, cn, until } from '@/lib/util'
import { UsageBar } from './Orb'

const HOUR = 3_600_000

const spent = (m: number): string => (m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`)
const work = (w: { replies: number; minutes: number }): string => (w.replies ? `${w.replies} ${w.replies === 1 ? 'reply' : 'replies'} · ${spent(w.minutes)}` : 'none')

/**
 * Gemini's allowance. Google does not let apps watch it, but its own program answers "/usage" when asked, so it is asked
 * when somebody opens this card or presses Refresh, and never in the background. Next to it: what Ensemble counted itself.
 */
export function GeminiAllowance({ account, usage }: { account: Account; usage?: AccountUsage }) {
  const [said, setSaid] = useState<Allowance | null>(null)
  const [asking, setAsking] = useState(false)
  const [rows, setRows] = useState<LedgerRow[]>([])
  const ask = useCallback(async (again: boolean) => {
    setAsking(true)
    const answer = await api.geminiAllowance(account.id, again).catch((): Allowance => ({ state: 'failed', at: Date.now() }))
    setSaid(answer)
    setAsking(false)
  }, [account.id])
  useEffect(() => {
    void ask(false)
    void api.usageLedger(8).then(setRows).catch(() => {})
  }, [ask])
  const now = Date.now()
  const live = (w: AccountUsage['session']) => (w && (!w.resetsAt || w.resetsAt > now) ? w : undefined)
  const session = live(usage?.session)
  const weekly = live(usage?.weekly)
  const bars = session || weekly
  const refills = (w: AccountUsage['session']) => (w?.resetsAt ? `refills in ${until(w.resetsAt)}` : undefined)
  const note = asking && !bars ? 'Asking Google…'
    : said?.state === 'words' ? 'Google answered, but not with numbers Ensemble can read for sure. This is what it said:'
    : said?.state === 'not-offered' ? 'This version of Google’s Antigravity CLI does not tell apps how much is left. Type /usage in the CLI to see it.'
    : said?.state === 'failed' ? 'Google did not answer just now. Try Refresh in a moment.' : ''
  return (
    <div className="space-y-3.5 rounded-[12px] px-3.5 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]" data-gemini-usage={said?.state || 'asking'}>
      {bars && <UsageBar label="Five-hour limit" window={session} sub={refills(session)} />}
      {bars && <UsageBar label="This week" window={weekly} sub={refills(weekly)} />}
      {note && <p className="text-[12.5px] leading-relaxed text-ink-2" role="status">{note}</p>}
      {said?.state === 'words' && <pre className="selectable max-h-[180px] overflow-auto rounded-[9px] bg-surface-2 px-2.5 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{said.text}</pre>}
      <dl className={cn('grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[12px]', (bars || note) && 'border-t border-line pt-3')}>
        <dt className="text-ink-3">In Ensemble, last 5 hours</dt>
        <dd className="tabular text-right text-ink-2">{work(geminiWork(rows, account.id, now - 5 * HOUR))}</dd>
        <dt className="text-ink-3">In Ensemble, last 7 days</dt>
        <dd className="tabular text-right text-ink-2">{work(geminiWork(rows, account.id, now - 7 * 24 * HOUR))}</dd>
      </dl>
      <div className="flex items-center justify-between gap-3 pt-0.5 text-[11.5px] text-ink-3">
        <span>Asked only when you open this. It uses no model turn. Google does not report tokens per reply.</span>
        <button className="flex shrink-0 items-center gap-1 font-medium hover:text-ink disabled:opacity-60" disabled={asking} onClick={() => void ask(true)}>
          <RefreshCw className={cn('size-3', asking && 'animate-spin')} /> Refresh
        </button>
      </div>
    </div>
  )
}
