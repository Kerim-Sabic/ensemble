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

const clock = (at: number): string => new Date(at).toLocaleString([], new Date(at).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * Gemini's allowance. Google does not let apps watch it, but its own program answers "/usage" when asked, so it is asked
 * when somebody opens this card or presses Refresh, and after a reply when the last answer is ten minutes old. Next to it: what Ensemble counted itself.
 *
 * What is shown is always one answer, with its time: an older one only while a new one is awaited or did not come.
 */
export function GeminiAllowance({ account, usage }: { account: Account; usage?: AccountUsage }) {
  const [said, setSaid] = useState<Allowance | null>(null)
  const [asking, setAsking] = useState(true)
  const [rows, setRows] = useState<LedgerRow[] | null>(null)
  const ask = useCallback(async (again: boolean) => {
    setAsking(true)
    const answer = await api.geminiAllowance(account.id, again).catch((): Allowance => ({ state: 'failed', at: Date.now() }))
    // No answer does not take away the last one.
    setSaid((last) => (answer.state === 'failed' && last?.state === 'read' ? { ...last, state: 'failed' } : answer))
    setAsking(false)
  }, [account.id])
  useEffect(() => {
    void ask(false)
    void api.usageLedger(8).then(setRows).catch(() => {})
  }, [ask])
  // Asked meanwhile, after a reply: that answer is shown here too.
  const newer = usage?.updatedAt || 0
  useEffect(() => {
    if (said?.state === 'read' && newer > said.at + 1000) void ask(false)
  }, [newer, said, ask])
  const now = Date.now()
  const live = (w: AccountUsage['session']) => (w && (!w.resetsAt || w.resetsAt > now) ? w : undefined)
  const named = (from: { session?: AccountUsage['session']; weekly?: AccountUsage['session'] }, at: number) => {
    const [session, weekly] = [live(from.session), live(from.weekly)]
    return session || weekly ? { session, weekly, at } : null
  }
  const mine = said?.state === 'read' || said?.state === 'failed' ? named(said, said.at) : null
  const shown = mine || (!said || said.state === 'failed' ? usage && named(usage, usage.updatedAt) : null)
  const refills = (w: AccountUsage['session']) => (w?.resetsAt ? `refills in ${until(w.resetsAt)}` : undefined)
  const note = asking && !shown ? 'Asking Google…'
    : said?.state === 'read' && !shown ? 'The limits in Google’s last answer have refilled since. Press Refresh to ask again.'
    : said?.state === 'words' ? 'Google answered, but not with numbers Ensemble can read for sure. This is what it said:'
    : said?.state === 'not-offered' ? 'This version of Google’s Antigravity CLI does not tell apps how much is left. Type /usage in the CLI to see it.'
    : said?.state === 'failed' ? `Google did not answer just now. Try Refresh in a moment.${shown ? ' These are its last numbers.' : ''}` : ''
  const counted = (from: number): string => (rows ? work(geminiWork(rows, account.id, from)) : '…')
  return (
    <div className="space-y-3.5 rounded-[12px] px-3.5 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]" data-gemini-usage={said?.state || 'asking'}>
      {shown && <p className="text-[11.5px] text-ink-3" data-gemini-as-of>What Google said at {clock(shown.at)}</p>}
      {shown?.session && <UsageBar label="Five-hour limit" window={shown.session} sub={refills(shown.session)} />}
      {shown?.weekly && <UsageBar label="This week" window={shown.weekly} sub={refills(shown.weekly)} />}
      {note && <p className="text-[12.5px] leading-relaxed text-ink-2" role="status">{note}</p>}
      {said?.state === 'words' && <pre className="selectable max-h-[180px] overflow-auto rounded-[9px] bg-surface-2 px-2.5 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{said.text}</pre>}
      <dl className={cn('grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[12px]', (shown || note) && 'border-t border-line pt-3')}>
        <dt className="text-ink-3">In Ensemble, last 5 hours</dt>
        <dd className="tabular text-right text-ink-2">{counted(now - 5 * HOUR)}</dd>
        <dt className="text-ink-3">In Ensemble, last 7 days</dt>
        <dd className="tabular text-right text-ink-2">{counted(now - 7 * 24 * HOUR)}</dd>
      </dl>
      <div className="flex items-center justify-between gap-3 pt-0.5 text-[11.5px] text-ink-3">
        <span>Asked when you open this and now and then after a reply. It uses no model turn. Google does not report tokens per reply.</span>
        <button className="flex shrink-0 items-center gap-1 font-medium hover:text-ink disabled:opacity-60" disabled={asking} onClick={() => void ask(true)}>
          <RefreshCw className={cn('size-3', asking && 'animate-spin')} /> Refresh
        </button>
      </div>
    </div>
  )
}
