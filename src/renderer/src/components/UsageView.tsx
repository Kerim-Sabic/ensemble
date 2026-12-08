// Cost and tokens over time: the page behind "Usage" in Mission control. Built from the same pieces as the rest of
// the window (Stats, Chart, Card, Segmented); the sums are in src/shared/usage-report.ts.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Info } from 'lucide-react'
import type { ChartBlock, StatsBlock } from '@shared/iui'
import { money, cacheShare, inputOf } from '@shared/usage'
import { changeWords, compactTokens, costWords, defaultDays, monthForecast, taskUsageLine, tokensOf, usageReport, type Group, type LedgerRow, type TaskGroup } from '@shared/usage-report'
import { useStore } from '@/store'
import { api, cn, prettyModel } from '@/lib/util'
import { Button, inputClass, Segmented } from './ui'
import { Chart } from './iui/Chart'
import { Stats } from './iui/Bits'
import { Card } from './iui/kit'
import { ResetsCard } from './Resets'

type Days = 7 | 30 | 90
const DAYS_KEY = 'ensemble.usage.days'

const dayLabel = (ts: number, many: boolean): string => new Date(ts).toLocaleDateString([], many ? { month: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric' })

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

function Share({ g, max, sub }: { g: Group; max: number; sub?: string }) {
  const u = g.total
  const pct = max > 0 && u.usd > 0 ? Math.max(3, Math.round((u.usd / max) * 100)) : 0
  const cached = cacheShare(u)
  return (
    <li className="py-2">
      <div className="flex items-baseline gap-3 text-[13px]">
        <span className="min-w-0 flex-1 truncate font-medium" title={sub ?? g.full ?? g.label}>{sub ?? g.full ?? g.label}</span>
        <span className={cn('tabular shrink-0', u.usd > 0 ? 'text-ink' : 'text-ink-3')}>{costWords(u)}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hover">{pct > 0 && <div className="h-full rounded-full bg-link/70" style={{ width: `${pct}%` }} />}</div>
      <div className="tabular mt-1 text-[11.5px] text-ink-3">
        {u.turns} {u.turns === 1 ? 'turn' : 'turns'} · {compactTokens(tokensOf(u))} tokens{cached !== null && inputOf(u) ? ` · ${Math.round(cached * 100)}% of input from the cache` : ''}
      </div>
    </li>
  )
}

function TaskRow({ t, open }: { t: TaskGroup; open(t: TaskGroup): void }) {
  return (
    <li>
      <button onClick={() => open(t)} className="group/t -mx-2 flex w-[calc(100%+16px)] items-start gap-3 rounded-[9px] px-2 py-2 text-left transition-colors hover:bg-hover">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{t.label}</span>
          <span className="block truncate text-[11.5px] text-ink-3">
            {t.chat} · {taskUsageLine(t.total)}
          </span>
        </span>
        <span className={cn('tabular shrink-0 text-[13px]', t.total.usd > 0 ? 'text-ink' : 'text-ink-3')}>{costWords(t.total)}</span>
        <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-ink-4 opacity-0 transition-opacity group-hover/t:opacity-100" />
      </button>
    </li>
  )
}

function Budget({ budget, set }: { budget: number | null; set(v: number | null): void }) {
  const [text, setText] = useState(budget ? String(budget) : '')
  useEffect(() => setText(budget ? String(budget) : ''), [budget])
  const n = Number(text.replace(',', '.'))
  const valid = text.trim() !== '' && Number.isFinite(n) && n > 0
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) set(Math.round(n * 100) / 100)
      }}
    >
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
        Monthly budget
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ink-3">$</span>
          <input value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" placeholder="none" aria-label="Monthly budget in US dollars" className={cn(inputClass, 'h-8 w-24 pl-6 text-[12.5px]')} />
        </span>
      </label>
      <Button size="sm" type="submit" disabled={!valid || n === budget}>
        Set
      </Button>
      {budget !== null && (
        <Button size="sm" variant="ghost" type="button" onClick={() => set(null)}>
          Clear
        </Button>
      )}
    </form>
  )
}

export function UsageView() {
  const rows = useLedger()
  const budget = useStore((s) => s.settings.monthlyBudgetUsd ?? null)
  const openChat = useStore((s) => s.openChat)
  const setModal = useStore((s) => s.setModal)
  // The range the person picked, kept for the session. Until they pick one the page chooses by how much
  // history there is, so a young ledger opens on 7 days instead of a 30-day chart that is mostly empty.
  const [picked, setPicked] = useState<Days | null>(() => {
    const v = Number(sessionStorage.getItem(DAYS_KEY))
    return v === 7 || v === 30 || v === 90 ? v : null
  })
  const days: Days = picked ?? defaultDays(rows || [])
  const pick = (d: Days): void => {
    sessionStorage.setItem(DAYS_KEY, String(d))
    setPicked(d)
  }
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost')

  // The sums are redone when the ledger changes, not on every draw.
  const report = useMemo(() => usageReport(rows || [], days), [rows, days])
  const month = useMemo(() => monthForecast(rows || [], budget), [rows, budget])

  const open = (t: TaskGroup): void => {
    void openChat(t.chatId).then(() => setModal({ kind: 'task', taskId: t.taskId }))
  }

  if (rows === null) return <div className="mt-6 text-[13px] text-ink-3">Reading what the team has used…</div>
  if (!rows.length) {
    return (
      <div className="mt-6 rounded-[14px] bg-surface p-6 shadow-card">
        <div className="text-[14px] font-semibold">Nothing recorded yet</div>
        <p className="mt-1 max-w-[560px] text-[13px] leading-relaxed text-ink-2">Every reply from now on is counted here with what it used: tokens, how much came from the cache, and a cost estimate. Chats from before this was added are not counted.</p>
      </div>
    )
  }

  const t = report.total
  const change = changeWords(t.usd, report.previous.usd)
  const cached = cacheShare(t)
  const many = days > 7
  const labels = report.perDay.map((b) => dayLabel(b.day, many))
  const accounts = report.byAccount.filter((g) => g.total.usd > 0)
  const chart: ChartBlock =
    metric === 'cost'
      ? {
          type: 'chart',
          kind: 'bar',
          title: `Cost per day, last ${days} days`,
          x: labels,
          stacked: true,
          format: 'money',
          series: accounts.length
            ? accounts.map((g) => ({ name: g.label, data: report.perDay.map((b) => Math.round((b.usdBy[g.key] || 0) * 1e4) / 1e4) }))
            : [{ name: 'Cost', data: report.perDay.map(() => 0) }],
          note: t.unpriced ? `${t.unpriced} ${t.unpriced === 1 ? 'turn' : 'turns'} had no price (Codex reports tokens only). They are in the token view, not here.` : undefined,
        }
      : {
          type: 'chart',
          kind: 'bar',
          title: `Tokens per day, last ${days} days`,
          x: labels,
          stacked: true,
          format: 'integer',
          series: [
            { name: 'Read from the cache', data: report.perDay.map((b) => b.total.cacheRead) },
            { name: 'Fresh input and cache writes', data: report.perDay.map((b) => b.total.input + b.total.cacheWrite) },
            { name: 'Output', data: report.perDay.map((b) => b.total.output) },
          ],
        }
  const stats: StatsBlock = {
    type: 'stats',
    items: [
      { label: `Spent, last ${days} days`, value: t.usd > 0 || !t.unpriced ? costWords({ ...t, unpriced: 0 }) : 'unpriced', delta: change && change.text !== 'same as before' ? change.text.replace(' on the period before', '') : undefined, hint: change ? (change.text === 'same as before' ? 'same as the days before' : `on the ${days} days before`) : t.unpriced ? `${t.unpriced} unpriced ${t.unpriced === 1 ? 'turn' : 'turns'}` : undefined },
      { label: 'Tokens', value: compactTokens(tokensOf(t)), hint: `${compactTokens(inputOf(t))} in, ${compactTokens(t.output)} out` },
      { label: 'Read from the cache', value: cached === null ? 'n/a' : `${Math.round(cached * 100)}%`, hint: 'of all input; a cache read costs a fraction of fresh input' },
      { label: 'Turns', value: String(t.turns), hint: t.unpriced && t.usd > 0 ? `${t.unpriced} without a price` : undefined },
    ],
  }

  const m = month
  const spentPct = m.budget ? Math.min(100, (m.spent.usd / m.budget) * 100) : 0
  const projPct = m.budget && m.projected !== null ? Math.min(100, (m.projected / m.budget) * 100) : 0
  const tone = m.state === 'over' ? 'bg-bad' : m.state === 'pace' || m.state === 'near' ? 'bg-warn' : 'bg-ok'
  const monthName = new Date(m.start).toLocaleDateString([], { month: 'long' })
  const warning =
    m.state === 'over'
      ? `This month's cost is past the ${money(m.budget as number)} budget.`
      : m.state === 'pace'
        ? `At this pace the month ends at about ${money(m.projected as number)}, past the ${money(m.budget as number)} budget.`
        : m.state === 'near'
          ? `${Math.round(spentPct)}% of the ${money(m.budget as number)} budget is used.`
          : null

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<string> value={String(days)} onChange={(v) => pick(Number(v) as Days)} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />
        <Segmented<'cost' | 'tokens'> value={metric} onChange={setMetric} options={[{ value: 'cost', label: 'Cost' }, { value: 'tokens', label: 'Tokens' }]} />
        <span className="flex-1" />
        <span className="flex items-center gap-1.5 text-[12px] text-ink-3">
          <Info className="size-3.5" /> Estimated at API prices. On a plan it is what the work would have cost, not what you were charged.
        </span>
      </div>

      <Stats block={stats} />

      <Card title={`${monthName} so far`} aside={<Budget budget={m.budget} set={(v) => void api.updateSettings({ monthlyBudgetUsd: v })} />}>
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
          <div>
            <div className="text-[12px] text-ink-3">Spent</div>
            <div className="tabular text-[22px] leading-tight font-semibold tracking-[-0.02em]">{costWords({ ...m.spent, unpriced: 0 })}</div>
            <div className="mt-0.5 text-[11.5px] text-ink-3">{m.spent.unpriced ? `${m.spent.turns} turns, ${m.spent.unpriced} without a price` : `${m.spent.turns} ${m.spent.turns === 1 ? 'turn' : 'turns'}`}</div>
          </div>
          <div>
            <div className="text-[12px] text-ink-3">Month end, at this pace</div>
            <div className="tabular text-[22px] leading-tight font-semibold tracking-[-0.02em]">{m.projected !== null ? money(m.projected) : 'Too early'}</div>
            <div className="mt-0.5 text-[11.5px] text-ink-3">{m.projected !== null ? `average so far × ${m.daysInMonth} days` : 'needs three days of the month to say'}</div>
          </div>
          <div>
            <div className="text-[12px] text-ink-3">Budget</div>
            <div className="tabular text-[22px] leading-tight font-semibold tracking-[-0.02em]">{m.budget ? money(m.budget) : 'None set'}</div>
            <div className="mt-0.5 text-[11.5px] text-ink-3">{m.budget ? `${money(Math.max(0, m.budget - m.spent.usd))} left` : 'Set one to be told before it is passed'}</div>
          </div>
        </div>
        {m.budget !== null && (
          <div className="mt-4" role="img" aria-label={`${Math.round(spentPct)}% of the budget spent`}>
            <div className="relative h-2 overflow-hidden rounded-full bg-hover">
              {projPct > spentPct && <div className="absolute inset-y-0 left-0 rounded-full bg-ink/10" style={{ width: `${projPct}%` }} />}
              <div className={cn('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.max(spentPct, 1)}%` }} />
            </div>
            {projPct > spentPct && <div className="mt-1 text-[11.5px] text-ink-3">The pale part is where the month ends at this pace.</div>}
          </div>
        )}
        {warning && (
          <div className={cn('mt-3 flex items-start gap-2 rounded-[10px] px-3 py-2 text-[12.5px]', m.state === 'over' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>
            <AlertTriangle className="mt-px size-3.5 shrink-0" /> <span>{warning}</span>
          </div>
        )}
      </Card>

      <Chart block={chart} />

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="By teammate">
          <ul className="m-0 list-none divide-y divide-line p-0">
            {report.byAccount.map((g) => (
              <Share key={g.key} g={g} max={report.byAccount[0].total.usd} />
            ))}
          </ul>
        </Card>
        <Card title="By model">
          <ul className="m-0 list-none divide-y divide-line p-0">
            {report.byModel.map((g) => (
              <Share key={g.key} g={g} max={report.byModel[0].total.usd} sub={g.key === 'unknown' ? g.label : prettyModel(g.label)} />
            ))}
          </ul>
        </Card>
      </div>

      <ResetsCard />

      <Card title="Most expensive tasks">
        {report.tasks.length ? (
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
