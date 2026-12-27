// What everything cost, at the top of the full page of What it cost. One call, usageSpend(), answers it (investors'
// report, src/shared/spend.ts); this file only lays it out:
//  - the two-second answer: this month, the month at this pace, all time, and the plans against the same work on the API;
//  - over time, by account (with each plan's price, which the person can correct), by model (every kind of token,
//    the price per million and where it was read), what has no list price, and where the numbers come from.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Download, History, Info, Pencil } from 'lucide-react'
import type { ChartBlock } from '@shared/iui'
import type { SpendAccount, SpendModel, SpendReport } from '@shared/spend-types'
import { splitWords } from '@shared/billing'
import { useStore } from '@/store'
import { api, cn, prettyModel } from '@/lib/util'
import { Button, inputClass, Segmented, Tip } from '../ui'
import { Chart } from '../iui/Chart'
import { Card } from '../iui/kit'
import { Budget } from './Budget'
import { bars, host, plansSentence, priceLine, ratio, tokens, usd, type Grain } from './spendModel'

export type Range = 7 | 30 | 90 | 'all'
const RANGE_KEY = 'ensemble.spend.range'
const GRAIN_KEY = 'ensemble.spend.grain'

/** The report for the range, read when the page opens and again while it is open (and while history is being read, faster). */
function useSpend(range: Range): { all: SpendReport | null; ranged: SpendReport | null; reload(): void; failed: boolean } {
  const [all, setAll] = useState<SpendReport | null>(null)
  const [ranged, setRanged] = useState<SpendReport | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    void Promise.all([api.usageSpend({ days: 'all' }), range === 'all' ? Promise.resolve(null) : api.usageSpend({ days: range })]).then(
      ([a, r]) => {
        setAll(a)
        setRanged(r ?? a)
        setFailed(false)
      },
      () => setFailed(true),
    )
  }, [range])
  const reading = all?.history.state === 'reading'
  useEffect(() => {
    load()
    const t = setInterval(load, reading ? 1500 : 15_000)
    return () => clearInterval(t)
  }, [load, reading])
  return { all, ranged, reload: load, failed }
}

function Figure({ label, value, sub, quiet }: { label: string; value: string; sub?: string; quiet?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] text-ink-3">{label}</div>
      <div className={cn('tabular mt-0.5 truncate text-[28px] leading-tight font-semibold tracking-[-0.025em]', quiet && 'text-ink-3')}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{sub}</div>}
    </div>
  )
}

/** The plan's price a month, which the person can correct (seats, yearly billing, a tier the account does not name). */
function PlanPrice({ a, onChanged }: { a: SpendAccount; onChanged(): void }) {
  const prices = useStore((s) => s.settings.planPrices)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const start = (): void => {
    setText(a.planUsd !== null ? String(a.planUsd) : '')
    setEditing(true)
  }
  const save = (v: number | null): void => {
    const next = { ...(prices || {}) }
    if (v === null) delete next[a.id]
    else next[a.id] = v
    void api.updateSettings({ planPrices: next }).then(onChanged, onChanged)
    setEditing(false)
  }
  if (editing) {
    const n = Number(text.replace(',', '.'))
    const valid = text.trim() !== '' && Number.isFinite(n) && n >= 0
    return (
      <form className="flex items-center gap-1.5" onSubmit={(e) => (e.preventDefault(), valid && save(Math.round(n * 100) / 100))}>
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[12px] text-ink-3">$</span>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} inputMode="decimal" aria-label={`What ${a.name}'s plan costs a month, in US dollars`} className={cn(inputClass, 'h-7 w-[84px] pl-5 text-[12px]')} />
        </span>
        <Button size="sm" type="submit" disabled={!valid}>Save</Button>
        {a.planOverride && <Button size="sm" variant="ghost" type="button" onClick={() => save(null)}>Use the list price</Button>}
      </form>
    )
  }
  const label = a.planUsd !== null ? `${usd(a.planUsd)} a month` : 'Set the plan’s price'
  const tip = a.planOverride ? `Your figure. The list price${a.planListUsd !== null ? ` is ${usd(a.planListUsd)}` : ' is not known'}.` : a.planSource ? `${a.planLabel ?? 'Plan'}: ${a.planListUsd !== null ? usd(a.planListUsd) + ' a month' : 'no figure on the page'} on ${host(a.planSource)}, read ${a.planRead}.${a.planNote ? ' ' + a.planNote : ''}` : 'The plan this account reports is not in the price table. Set what you pay.'
  return (
    <Tip label={<span className="block max-w-[300px] leading-snug">{tip}</span>}>
      <button onClick={start} className={cn('group/p inline-flex items-center gap-1 rounded-[6px] px-1 py-0.5 text-[12px] tabular hover:bg-hover', a.planUsd === null ? 'text-link' : 'text-ink-2')}>
        {label}
        {a.planOverride && <span className="text-[10.5px] text-ink-3">(yours)</span>}
        <Pencil className="size-3 text-ink-4 opacity-0 transition-opacity group-hover/p:opacity-100" />
      </button>
    </Tip>
  )
}

/** Who pays for an account's dollars: what its turns recorded, else only how it signs in now. */
const accountPays = (a: SpendAccount): string => {
  const p = a.paid
  if (p && p.extra >= 0.005) return `an estimate, on its plan and up to ${usd(p.extra)} of extra usage`
  const all = (kind: 'plan' | 'api'): boolean => !!p && a.usd > 0 && p[kind] - (p.today?.[kind] || 0) >= a.usd - 0.005
  if (all('plan')) return 'an estimate, on its plan'
  if (all('api')) return 'charged by use, to your API account'
  if (a.pays === 'api') return 'it is charged by use now'
  return a.pays === 'plan' ? 'an estimate; it is on a plan now' : 'billing not known'
}

function AccountRow({ a, max, onChanged }: { a: SpendAccount; max: number; onChanged(): void }) {
  const pct = max > 0 && a.usd > 0 ? Math.max(2, Math.round((a.usd / max) * 100)) : 0
  const vs = a.planUsd ? ratio(a.usd, a.planUsd) : null
  return (
    <li className="py-2.5">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={a.name}>{a.name}</span>
        <span className={cn('tabular shrink-0 text-[13px]', a.usd > 0 ? 'text-ink' : 'text-ink-3')}>{a.usd > 0 ? usd(a.usd) : a.unpricedTokens ? 'no list price' : a.provider === 'gemini' ? 'not reported' : '$0'}</span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-hover">{pct > 0 && <div className="h-full rounded-full bg-link/70" style={{ width: `${pct}%` }} />}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-3">
        <span>{a.provider === 'claude' ? 'Claude' : a.provider === 'chatgpt' ? 'ChatGPT' : a.provider === 'gemini' ? 'Gemini' : a.provider === 'grok' ? 'Grok' : 'Other'}{a.plan ? ` · ${a.plan.replace(/^(chatgpt|claude)\s+/i, '')}` : ''}</span>
        {a.known && a.pays !== 'api' && <PlanPrice a={a} onChanged={onChanged} />}
        {a.usd > 0 && <span>· {accountPays(a)}</span>}
        {a.provider === 'gemini' && !a.tokenCount ? <span className="tabular">· {a.turns} {a.turns === 1 ? 'reply' : 'replies'}. Google does not report tokens or cost to apps</span> : <span className="tabular">· {tokens(a.tokenCount)} tokens{a.unpricedTokens ? `, ${tokens(a.unpricedTokens)} without a list price` : ''}</span>}
        {vs && <span className="tabular">· {vs} the plan’s price</span>}
      </div>
    </li>
  )
}

function ModelRow({ m }: { m: SpendModel }) {
  const t = m.tokens
  const cell = 'tabular text-right text-[12.5px] text-ink-2'
  const name = (
    <span className="min-w-0 truncate text-[13px] font-medium">
      {m.label === m.model || m.provider === 'chatgpt' ? prettyModel(m.label) : m.label}
      {!m.price && <span className="ml-1.5 text-[11px] font-normal text-ink-3">no list price</span>}
    </span>
  )
  return (
    <tr className="border-t border-line">
      <td className="max-w-[260px] py-2 pr-3">
        {m.price ? (
          <Tip side="right" label={<span className="block max-w-[320px] leading-snug">{priceLine(m.price)}.{m.price.over ? ` Over ${tokens(m.price.over.tokens)} tokens of prompt: in ${'$' + m.price.over.input}, out ${'$' + m.price.over.output}.` : ''} {host(m.price.source)}, read {m.price.read}.</span>}>
            <span className="flex cursor-default">{name}</span>
          </Tip>
        ) : (
          <span className="flex">{name}</span>
        )}
        <span className="block text-[11px] text-ink-3">{m.provider === 'claude' ? 'Claude' : m.provider === 'chatgpt' ? 'ChatGPT' : 'Other'}</span>
      </td>
      <td className={cell}>{tokens(t.input)}</td>
      <td className={cell}>{tokens(t.cacheWrite + t.cacheWriteLong)}</td>
      <td className={cell}>{tokens(t.cacheRead)}</td>
      <td className={cell}>
        {tokens(t.output)}
        {t.reasoning > 0 && <span className="block text-[11px] text-ink-3">{tokens(t.reasoning)} reasoning</span>}
      </td>
      <td className={cn(cell, 'pl-3 font-medium', m.price ? 'text-ink' : 'text-ink-3')}>{m.price ? usd(m.usd) : '—'}</td>
    </tr>
  )
}

/** Where the numbers come from: what Ensemble recorded itself, and earlier work read from the programs' own files. */
function Sources({ all, reload, recordedFrom }: { all: SpendReport; reload(): void; recordedFrom: number | null }) {
  const h = all.history
  const [busy, setBusy] = useState(false)
  const act = (a: 'read' | 'cancel'): void => {
    setBusy(true)
    void api.usageSpendHistory(a).finally(() => {
      setBusy(false)
      reload()
    })
  }
  const date = (ts: number): string => new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
  const found = h.sources.reduce((t, s) => t + s.requests, 0)
  return (
    <Card title="Where these numbers come from">
      <ul className="m-0 list-none divide-y divide-line p-0 text-[12.5px]">
        <li className="flex items-baseline gap-3 py-2">
          <span className="min-w-0 flex-1 text-ink-2">Recorded by Ensemble{recordedFrom !== null ? ` since ${date(recordedFrom)}` : ''}</span>
          <span className="tabular text-ink-3">{all.allTime.turns.toLocaleString()} turns</span>
        </li>
        <li className="flex flex-wrap items-baseline gap-3 py-2">
          <span className="min-w-0 flex-1 text-ink-2">
            Earlier work, read from the session files Claude Code and Codex keep on this computer
            {h.state === 'done' && h.at ? <span className="text-ink-3"> · read {date(h.at)}</span> : null}
          </span>
          {h.state === 'reading' ? (
            <span className="flex items-center gap-2 text-ink-3">
              <span className="tabular">{h.progress && h.progress.total ? `${Math.round((h.progress.done / h.progress.total) * 100)}%` : 'Reading…'}</span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('cancel')}>Stop</Button>
            </span>
          ) : h.state === 'done' ? (
            <span className="tabular text-ink-3">{found > all.allTime.requests ? `${all.allTime.requests.toLocaleString()} of ${found.toLocaleString()} requests counted` : `${all.allTime.requests.toLocaleString()} requests`}</span>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => act('read')}>
              <History className="size-3.5" /> {h.state === 'failed' ? 'Try again' : 'Read earlier work'}
            </Button>
          )}
        </li>
      </ul>
      {h.state === 'failed' && h.error && <p className="mt-2 text-[12px] text-bad">{h.error}</p>}
      {h.state === 'never' && <p className="mt-2 text-[12px] leading-relaxed text-ink-3">Only reads, on this computer. Nothing is sent anywhere. Requests the app already recorded are never counted twice.</p>}
      {h.state === 'done' && found > all.allTime.requests && <p className="mt-2 text-[12px] leading-relaxed text-ink-3">The rest happened after Ensemble began recording those accounts, so those requests are already in the turns above.</p>}
    </Card>
  )
}

/** The Spend section. `range` picks the period below the top figures, which always cover this month and all time. */
export function Spend({ range, recordedFrom }: { range: Range; recordedFrom: number | null }) {
  const { all, ranged, reload, failed } = useSpend(range)
  const [grain, setGrainState] = useState<Grain>(() => (sessionStorage.getItem(GRAIN_KEY) as Grain) || 'day')
  const setGrain = (g: Grain): void => {
    sessionStorage.setItem(GRAIN_KEY, g)
    setGrainState(g)
  }
  const [notesOpen, setNotesOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const toast = useStore((s) => s.toast)
  const budget = useStore((s) => s.settings.monthlyBudgetUsd ?? null)

  if (failed && !all) return <div className="mt-6 text-[13px] text-ink-3">The spend report could not be read. It is tried again in a moment.</div>
  if (!all || !ranged) return <div className="mt-6 text-[13px] text-ink-3">Adding up what everything cost…</div>

  const m = all.thisMonth
  const monthName = new Date(m.start).toLocaleDateString([], { month: 'long' })
  const since = all.accounts.reduce<number | null>((t, a) => (a.from !== undefined && (t === null || a.from < t) ? a.from : t), null)
  const sentence = plansSentence(all)
  const r = ranged
  const team = r.accounts.filter((a) => a.known)
  const others = r.accounts.filter((a) => !a.known && (a.usd > 0 || a.tokenCount > 0))
  const unpriced = r.models.filter((x) => !x.price && x.tokenCount > 0)
  const rangeWords = range === 'all' ? 'all time' : `the last ${range} days`
  const b = bars(r, range === 'all' && grain === 'day' && r.perDay.length > 120 ? 'week' : grain)
  const dayChart = grain === 'day' && b.some((x) => x.byAccount)
  const chart: ChartBlock = {
    type: 'chart',
    kind: 'bar',
    title: `${grain === 'day' ? 'Per day' : grain === 'week' ? 'Per week' : 'Per month'}, ${rangeWords}`,
    x: b.map((x) => x.label),
    stacked: true,
    format: 'money',
    series: dayChart
      ? team.filter((a) => a.usd > 0).map((a) => ({ name: a.name, data: b.map((x) => Math.round(((x.byAccount || {})[a.id] || 0) * 100) / 100) })).concat(others.some((a) => a.usd > 0) ? [{ name: 'Not on the team now', data: b.map((x) => Math.round(others.reduce((t, a) => t + ((x.byAccount || {})[a.id] || 0), 0) * 100) / 100) }] : [])
      : [
          { name: 'Recorded', data: b.map((x) => Math.round((x.usd - x.historyUsd) * 100) / 100) },
          ...(b.some((x) => x.historyUsd > 0) ? [{ name: 'Earlier work, from the programs’ files', data: b.map((x) => Math.round(x.historyUsd * 100) / 100) }] : []),
        ],
    note: r.total.unpricedTokens ? `${tokens(r.total.unpricedTokens)} tokens of models with no list price are not in these bars.` : undefined,
  }
  if (!chart.series.length) chart.series = [{ name: 'At list price', data: b.map((x) => Math.round(x.usd * 100) / 100) }]

  const exportCsv = (): void => {
    setExporting(true)
    void api
      .usageSpendSave({ days: range })
      .then((p) => p && toast(`Saved ${p.path.split(/[\\/]/).pop()}.`, 'info'), () => toast('The CSV could not be saved.', 'error'))
      .finally(() => setExporting(false))
  }

  return (
    <div>
      {/* The two-second answer. */}
      <section aria-label="API price estimates" className="mt-4 rounded-[14px] bg-surface px-5 py-4.5 shadow-card">
        <h2 className="text-[14px] font-semibold">Estimated value at API prices</h2>
        <p className="mt-1 mb-4 text-[13px] leading-relaxed text-ink-2" data-not-a-bill>
          <b className="font-semibold text-ink">An estimate, not a bill.</b> {splitWords(m.usd, m.paid, usd)}
        </p>
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
          <Figure label={`${monthName} so far`} value={usd(m.usd)} sub={m.unpricedTokens ? `and ${tokens(m.unpricedTokens)} tokens with no list price` : `${m.turns.toLocaleString()} turns${m.requests ? `, ${m.requests.toLocaleString()} earlier requests` : ''}`} />
          <Figure label="Month end, at this pace" value={m.projectedUsd !== null ? usd(m.projectedUsd) : 'Too early'} sub={m.projectedUsd !== null ? `average so far × ${m.daysInMonth} days` : 'needs three days of the month'} quiet={m.projectedUsd === null} />
          <Figure label="All time" value={usd(all.allTime.usd)} sub={since ? `since ${new Date(since).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}` : undefined} />
        </div>
        <p className="mt-4 mb-0 border-t border-line pt-3.5 text-[13.5px] leading-relaxed text-ink-2">
          Your plans are listed at <b className="tabular font-semibold text-ink">{sentence.plans}</b>. The API estimate for this work is <b className="tabular font-semibold text-ink">{sentence.api}</b>
          {sentence.ratio ? <>, {sentence.ratio} the plans.</> : '.'}
          {sentence.unknown && <span className="ml-1.5 text-[12px] text-ink-3">({sentence.unknown}: set it below.)</span>}
        </p>
        <div className="mt-2 flex items-start gap-1.5 text-[12px] text-ink-3">
          <Info className="mt-px size-3.5 shrink-0" />
          <span>
            API prices checked {all.prices.read}. Your provider’s billing page has the actual charges, including extra usage or credits.{' '}
            <button className="text-link hover:underline" onClick={() => setNotesOpen((v) => !v)}>{notesOpen ? 'Less' : 'What these numbers cannot say'}</button>
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <Budget budget={budget} set={(v) => void api.updateSettings({ monthlyBudgetUsd: v })} />
          {budget !== null && (
            <span className="tabular text-[12px] text-ink-3">
              {usd(Math.max(0, budget - m.usd))} left of {usd(budget)}
            </span>
          )}
        </div>
        {budget !== null && (m.usd > budget || (m.projectedUsd !== null && m.projectedUsd > budget)) && (
          <div className={cn('mt-2.5 flex items-start gap-2 rounded-[10px] px-3 py-2 text-[12.5px]', m.usd > budget ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>
            <AlertTriangle className="mt-px size-3.5 shrink-0" />
            <span>{m.usd > budget ? `This month is past the ${usd(budget)} budget, counted at API prices.` : `At this pace the month ends at about ${usd(m.projectedUsd as number)} at API prices, past the ${usd(budget)} budget.`}</span>
          </div>
        )}
        {notesOpen && (
          <ul className="mt-2 ml-5 list-disc space-y-1 text-[12px] leading-relaxed text-ink-2">
            {all.notes.map((x) => <li key={x}>{x}</li>)}
          </ul>
        )}
      </section>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Segmented<'day' | 'week' | 'month'> value={grain} onChange={setGrain} options={[{ value: 'day', label: 'Days' }, { value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }]} />
        <span className="flex-1" />
        <Button size="sm" disabled={exporting} onClick={exportCsv}>
          <Download className="size-3.5" /> Export CSV
        </Button>
      </div>

      <Chart block={chart} />

      <Card title={`By account, ${rangeWords}`} aside={<span className="tabular text-[12.5px] text-ink-2">{usd(r.total.usd)} · {tokens(r.total.tokenCount)} tokens</span>}>
        <ul className="m-0 list-none divide-y divide-line p-0">
          {team.map((a) => <AccountRow key={a.id} a={a} max={team[0]?.usd || 0} onChanged={reload} />)}
        </ul>
        {others.length > 0 && (
          <>
            <div className="mt-3 text-[11.5px] font-medium text-ink-3">Not on the team now</div>
            <ul className="m-0 list-none divide-y divide-line p-0">{others.map((a) => <AccountRow key={a.id} a={a} max={team[0]?.usd || 0} onChanged={reload} />)}</ul>
          </>
        )}
      </Card>

      <Card title={`By model, ${rangeWords}`} aside={<span className="text-[11.5px] text-ink-3">Hover a model for its price per million</span>}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-[11px] text-ink-3">
                <th className="py-1 pr-3 text-left font-medium">Model</th>
                <th className="py-1 text-right font-medium">Fresh input</th>
                <th className="py-1 text-right font-medium">Cache writes</th>
                <th className="py-1 text-right font-medium">Cache reads</th>
                <th className="py-1 text-right font-medium">Output</th>
                <th className="py-1 pl-3 text-right font-medium">At list price</th>
              </tr>
            </thead>
            <tbody>
              {r.models.map((x) => <ModelRow key={x.model} m={x} />)}
              <tr className="border-t border-line-2">
                <td className="py-2 pr-3 text-[12.5px] font-semibold">All models</td>
                <td className="tabular text-right text-[12.5px]">{tokens(r.total.tokens.input)}</td>
                <td className="tabular text-right text-[12.5px]">{tokens(r.total.tokens.cacheWrite + r.total.tokens.cacheWriteLong)}</td>
                <td className="tabular text-right text-[12.5px]">{tokens(r.total.tokens.cacheRead)}</td>
                <td className="tabular text-right text-[12.5px]">{tokens(r.total.tokens.output)}</td>
                <td className="tabular pl-3 text-right text-[12.5px] font-semibold">{usd(r.total.usd)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {unpriced.length > 0 && (
          <p className="mt-3 rounded-[10px] bg-surface-2 px-3 py-2 text-[12px] leading-relaxed text-ink-2">
            <b className="font-semibold">Not in the dollars:</b> {unpriced.map((x) => `${x.label} (${tokens(x.tokenCount)} tokens)`).join(', ')}. {unpriced.length === 1 ? 'This model has' : 'These models have'} no official list price, so {unpriced.length === 1 ? 'it is' : 'they are'} counted in tokens, never as $0.
          </p>
        )}
      </Card>

      <Sources all={all} reload={reload} recordedFrom={recordedFrom} />
    </div>
  )
}

export const readRange = (): Range => {
  const v = sessionStorage.getItem(RANGE_KEY)
  return v === 'all' ? 'all' : v === '7' || v === '30' || v === '90' ? (Number(v) as Range) : 30
}
export const saveRange = (r: Range): void => sessionStorage.setItem(RANGE_KEY, String(r))
