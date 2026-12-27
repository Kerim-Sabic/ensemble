// What it cost, in full (Settings, Team and usage): what everything cost (the Spend section, usage/Spend.tsx, from investors'
// usageSpend() report), the plan resets, and the most expensive tasks (src/shared/usage-report.ts).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { usageLine } from '@shared/usage'
import { costFigure } from '@shared/billing'
import { usageReport, type LedgerRow, type TaskGroup } from '@shared/usage-report'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Segmented } from './ui'
import { Card } from './iui/kit'
import { ResetsCard } from './Resets'
import { SavedInUse } from './usage/Saved'
import { Spend, readRange, saveRange, type Range } from './usage/Spend'

/** The ledger, read when the page opens and again while it is open. */
function useLedger(): LedgerRow[] | null {
  const [rows, setRows] = useState<LedgerRow[] | null>(null)
  const load = useCallback(() => {
    api.usageLedger(92).then(
      (r) => setRows(r),
      () => setRows((old) => old || []),
    )
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, 15_000)
    return () => clearInterval(t)
  }, [load])
  return rows
}

function TaskRow({ t, open }: { t: TaskGroup; open(t: TaskGroup): void }) {
  const cost = costFigure(t.total)
  return (
    <li>
      <button onClick={() => open(t)} className="group/t -mx-2 flex w-[calc(100%+16px)] items-start gap-3 rounded-[9px] px-2 py-2 text-left transition-colors hover:bg-hover">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{t.label}</span>
          <span className="block truncate text-[11.5px] text-ink-3">
            {t.chat} · {usageLine(t.total)}
          </span>
        </span>
        <span className="max-w-[42%] shrink-0 text-right">
          <span className={cn('tabular block text-[13px]', t.total.usd > 0 ? 'text-ink' : 'text-ink-3')}>{cost.amount}</span>
          <span className="block text-[11.5px] text-ink-3">{cost.kind}</span>
        </span>
        <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-ink-4 opacity-0 transition-opacity group-hover/t:opacity-100" />
      </button>
    </li>
  )
}

/** The first turn Ensemble recorded itself (the ledger read covers the last 92 days). */
const firstRecorded = (rows: LedgerRow[] | null): number | null => {
  const t = (rows || []).reduce((m, r) => (r.src !== 'history' && r.ts < m ? r.ts : m), Infinity)
  return Number.isFinite(t) ? t : null
}

export function UsageView() {
  const rows = useLedger()
  const openChat = useStore((s) => s.openChat)
  const setModal = useStore((s) => s.setModal)
  // The range the person picked, kept for the session: it sets the chart, the accounts, the models and the tasks.
  // The top figures (this month, the month at this pace, all time) never depend on it.
  const [range, setRange] = useState<Range>(() => readRange())
  const pick = (r: Range): void => {
    saveRange(r)
    setRange(r)
  }
  const days = range === 'all' ? 400 : range
  const report = useMemo(() => usageReport(rows || [], days), [rows, days])
  const open = (t: TaskGroup): void => {
    void openChat(t.chatId).then(() => setModal({ kind: 'task', taskId: t.taskId }))
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<string> value={String(range)} onChange={(v) => pick(v === 'all' ? 'all' : (Number(v) as Range))} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: 'all', label: 'All time' }]} />
        <span className="flex-1" />
        <span className="text-[12px] text-ink-3">Every account and every model</span>
      </div>

      <Spend range={range} recordedFrom={firstRecorded(rows)} />
      <SavedInUse rows={rows} days={days} />

      <ResetsCard />

      <Card title="Highest task estimates, at API prices">
        {rows === null ? (
          <div className="text-[12.5px] text-ink-3">Reading what the team has used…</div>
        ) : report.tasks.length ? (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {report.tasks.map((x) => (
              <TaskRow key={x.key} t={x} open={open} />
            ))}
          </ul>
        ) : (
          <div className="text-[12.5px] text-ink-3">No task in this period used anything yet.</div>
        )}
      </Card>
    </div>
  )
}
