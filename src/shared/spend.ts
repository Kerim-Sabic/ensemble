// What everything cost: the sums behind the spend report. Pure functions over the usage ledger's rows
// and the hours of earlier history (src/main/spend-history.ts), so the window, the CSV and the checks
// all use the same code. Types are in spend-types.ts, prices in prices.ts.
//
// Rules that keep the figures honest:
//  - Dollars are list prices for every provider. A model with no list price is counted in tokens only.
//  - An hour of history counts only when it lies wholly before the first turn the ledger has for that
//    account, so nothing is counted twice.
//  - An agent started inside a chat counts on the account whose sign-in it used.
import { MODEL_PRICES, PLAN_PRICES, PRICES_READ, costOf, planPrice, priceFor, providerOfModel } from './prices'
import type { SpendAccount, SpendDay, SpendHistory, SpendModel, SpendOptions, SpendPeriod, SpendPlans, SpendReport, SpendTokens, SpendTotal } from './spend-types'
import { addDays, dayStart, DAY, type LedgerRow } from './usage-report'

import type { PaidSplit, Pays } from './billing'
export * from './spend-types'

/** An account of the team as the report needs it. */
export interface SpendAccountInfo {
  id: string
  name: string
  provider: string
  /** Set on an agent started inside a chat: the account whose sign-in it uses. */
  base?: string
  /** The plan as the account reports it. */
  plan?: string
  /** How its sign-in pays, when it says so. */
  pays?: Pays
  /** The program's config folder, as `folder:<path>` (spend-history.ts folderId), so history read from it finds its account. */
  folder?: string
}

export interface SpendInput {
  /** Turns the app recorded. */
  ledger: LedgerRow[]
  /** Hours of requests read from session files (rows with src: 'history'). */
  history: LedgerRow[]
  accounts: SpendAccountInfo[]
  /** The person's own monthly figure per account id. */
  planPrices?: Record<string, number | null>
  historyState?: SpendHistory
  now?: number
}

const HOUR = 3_600_000
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const cents = (v: number): number => Math.round(v * 1e6) / 1e6

const emptyTokens = (): SpendTokens => ({ input: 0, cacheWrite: 0, cacheWriteLong: 0, cacheRead: 0, output: 0, reasoning: 0 })
export const emptySpend = (): SpendTotal => ({ tokens: emptyTokens(), tokenCount: 0, usd: 0, unpricedTokens: 0, turns: 0, requests: 0, historyUsd: 0, historyTokens: 0, sdkUsd: null, sdkListUsd: null })

/** A row with who it belongs to and what it costs worked out. */
export interface SpendRow {
  ts: number
  /** The account the work ran on. */
  accountId: string
  account: string
  provider: 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'other'
  known: boolean
  model: string
  history: boolean
  turns: number
  requests: number
  tokens: SpendTokens
  /** At list price; null when the model has none. */
  usd: number | null
  /** The program's own estimate, when the row has one. */
  sdkUsd: number | null
  /**
   * How it was paid: what the turn recorded, never a guess from today's sign-in. A row read from a session file
   * has no record, so it carries how the account signs in today (and is counted as that). Absent: not known.
   */
  paid?: 'plan' | 'extra' | 'api' | 'unknown'
}

function tokensOf(r: LedgerRow): SpendTokens {
  const long = Math.min(n(r.usage.cacheWrite1h), n(r.usage.cacheWrite))
  return { input: n(r.usage.input), cacheWrite: n(r.usage.cacheWrite) - long, cacheWriteLong: long, cacheRead: n(r.usage.cacheRead), output: n(r.usage.output), reasoning: Math.min(n(r.usage.reasoning), n(r.usage.output)) }
}

const count = (t: SpendTokens): number => t.input + t.cacheWrite + t.cacheWriteLong + t.cacheRead + t.output

/**
 * The list price of a row. For a model priced by the size of each request, an hour of history says
 * which side of the line its requests were on; a recorded turn is several requests added up, so the
 * average prompt of its steps decides, or, where the steps are not known, whichever price is nearer
 * the program's own estimate, or the lower price.
 */
export function listPrice(r: LedgerRow): number | null {
  const price = priceFor(r.model)
  if (!price) return null
  if (r.src === 'history' || !price.over) return costOf(r.usage, r.model, { over: !!r.over, fast: !!r.fast })
  const prompt = n(r.usage.input) + n(r.usage.cacheWrite) + n(r.usage.cacheRead)
  if (r.steps && r.steps > 0) return costOf(r.usage, r.model, { over: prompt / r.steps > price.over.tokens, fast: !!r.fast })
  const low = costOf(r.usage, r.model, { fast: !!r.fast }) as number
  const high = costOf(r.usage, r.model, { over: true, fast: !!r.fast }) as number
  if (typeof r.usage.usd === 'number' && r.usage.usd > 0) return Math.abs(high - r.usage.usd) < Math.abs(low - r.usage.usd) ? high : low
  return low
}

/** Every row that counts, once, with its account and its price. Oldest first. */
export function spendRows(input: SpendInput): SpendRow[] {
  const byId = new Map(input.accounts.map((a) => [a.id, a]))
  const byFolder = new Map(input.accounts.filter((a) => a.folder && !a.base).map((a) => [a.folder as string, a]))
  const resolve = (r: LedgerRow): { id: string; name: string; provider: SpendRow['provider']; known: boolean; pays?: Pays } => {
    const own = byId.get(r.accountId) || (r.src === 'history' ? byFolder.get(r.accountId) : undefined)
    const base = byId.get(r.base || own?.base || '') || (own && !own.base ? own : undefined)
    const provider = (v: string | undefined): SpendRow['provider'] => (v === 'claude' || v === 'chatgpt' || v === 'gemini' || v === 'grok' ? v : providerOfModel(r.model) || 'other')
    if (base) return { id: base.id, name: base.name, provider: provider(base.provider), known: true, pays: base.pays }
    // Not an account of the team now: a removed account, an agent whose chat is gone, or a folder nobody is signed in with.
    const id = r.base || r.accountId
    const name = r.src === 'history' ? r.account || `Folder ${id.replace(/^folder:/, '').split('/').pop() || ''}`.trim() : r.account || id
    return { id, name, provider: provider(r.provider), known: false }
  }
  const out: SpendRow[] = []
  const first = new Map<string, number>()
  for (const r of input.ledger) {
    if (r.src === 'history') continue
    const who = resolve(r)
    if (!first.has(who.id) || r.ts < (first.get(who.id) as number)) first.set(who.id, r.ts)
    out.push({ ts: r.ts, accountId: who.id, account: who.name, provider: who.provider, known: who.known, model: r.model || 'unknown', history: false, turns: 1, requests: 0, tokens: tokensOf(r), usd: listPrice(r), sdkUsd: typeof r.usage.usd === 'number' && r.usage.usd >= 0 ? r.usage.usd : null, paid: r.usage.paid || 'unknown' })
  }
  for (const r of input.history) {
    const who = resolve(r)
    const cut = first.get(who.id)
    // The hour must end before the ledger's first turn for that account begins.
    if (cut !== undefined && r.ts + HOUR > cut) continue
    out.push({ ts: r.ts, accountId: who.id, account: who.name, provider: who.provider, known: who.known, model: r.model || 'unknown', history: true, turns: 0, requests: n(r.requests), tokens: tokensOf(r), usd: listPrice(r), sdkUsd: null, paid: who.pays })
  }
  return out.sort((a, b) => a.ts - b.ts)
}

function add(t: SpendTotal, r: SpendRow): void {
  const c = count(r.tokens)
  t.tokens.input += r.tokens.input
  t.tokens.cacheWrite += r.tokens.cacheWrite
  t.tokens.cacheWriteLong += r.tokens.cacheWriteLong
  t.tokens.cacheRead += r.tokens.cacheRead
  t.tokens.output += r.tokens.output
  t.tokens.reasoning += r.tokens.reasoning
  t.tokenCount += c
  t.turns += r.turns
  t.requests += r.requests
  if (r.usd === null) t.unpricedTokens += c
  else {
    t.usd = cents(t.usd + r.usd)
    if (r.paid && r.paid !== 'unknown') {
      t.paid = t.paid ? { ...t.paid } : { plan: 0, extra: 0, api: 0 }
      t.paid[r.paid] = cents(t.paid[r.paid] + r.usd)
      if (r.history && r.paid !== 'extra') {
        t.paid.today = { plan: 0, api: 0, ...t.paid.today }
        t.paid.today[r.paid] = cents(t.paid.today[r.paid] + r.usd)
      }
    }
  }
  if (r.history) {
    t.historyTokens += c
    if (r.usd !== null) t.historyUsd = cents(t.historyUsd + r.usd)
  }
  if (r.sdkUsd !== null && r.usd !== null) {
    t.sdkUsd = cents((t.sdkUsd || 0) + r.sdkUsd)
    t.sdkListUsd = cents((t.sdkListUsd || 0) + r.usd)
  }
}

const fold = (rows: SpendRow[]): SpendTotal => {
  const t = emptySpend()
  for (const r of rows) add(t, r)
  return t
}

const bySpend = <T extends SpendTotal>(a: T, b: T): number => b.usd - a.usd || b.tokenCount - a.tokenCount

const monthStart = (ts: number, add = 0): number => {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth() + add, 1).getTime()
}
/** The Monday at or before `ts`, local midnight. */
const weekStart = (ts: number): number => {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthLabel = (ts: number): string => `${MONTHS[new Date(ts).getMonth()]} ${new Date(ts).getFullYear()}`
const weekLabel = (ts: number): string => `Week of ${new Date(ts).getDate()} ${MONTHS[new Date(ts).getMonth()]}`

/** What the plan of an account costs a month: the person's own figure, else the table's. */
export function planOf(a: Pick<SpendAccountInfo, 'id' | 'provider' | 'plan'>, own: Record<string, number | null> | undefined): Pick<SpendAccount, 'plan' | 'planLabel' | 'planUsd' | 'planListUsd' | 'planSource' | 'planRead' | 'planNote' | 'planOverride'> {
  const row = planPrice(a.provider, a.plan)
  const mine = own?.[a.id]
  const override = typeof mine === 'number' && Number.isFinite(mine) && mine >= 0
  return {
    ...(a.plan ? { plan: a.plan } : {}),
    ...(row ? { planLabel: row.label, planSource: row.source, planRead: row.read, ...(row.note ? { planNote: row.note } : {}) } : {}),
    planUsd: override ? (mine as number) : (row?.usd ?? null),
    planListUsd: row?.usd ?? null,
    planOverride: override,
  }
}

const NO_HISTORY: SpendHistory = { state: 'never', sources: [] }

export function spendReport(input: SpendInput, opts: SpendOptions = {}): SpendReport {
  const now = input.now ?? Date.now()
  const all = spendRows(input)
  const days = opts.days === undefined ? 'all' : opts.days === 'all' ? 'all' : Math.min(400, Math.max(1, Math.round(opts.days)))
  const to = addDays(now, 1)
  const earliest = all.length ? all[0].ts : now
  const from = days === 'all' ? Math.max(dayStart(earliest), addDays(now, -399)) : addDays(now, -(days - 1))
  const mine = all.filter((r) => r.ts >= (days === 'all' ? -Infinity : from) && r.ts < to)

  // Accounts: every account of the team that is not an agent, and anything else that has usage.
  const accounts = new Map<string, SpendAccount>()
  const team = input.accounts.filter((a) => !a.base && (a.provider === 'claude' || a.provider === 'chatgpt'))
  for (const a of team) accounts.set(a.id, { ...emptySpend(), id: a.id, name: a.name, provider: a.provider as 'claude' | 'chatgpt', known: true, ...(a.pays ? { pays: a.pays } : {}), ...planOf(a, input.planPrices) })
  for (const r of mine) {
    let a = accounts.get(r.accountId)
    if (!a) accounts.set(r.accountId, (a = { ...emptySpend(), id: r.accountId, name: r.account, provider: r.provider, known: r.known, planUsd: null, planListUsd: null, planOverride: false }))
    add(a, r)
    if (a.from === undefined || r.ts < a.from) a.from = r.ts
    if (a.to === undefined || r.ts > a.to) a.to = r.ts
  }

  const models = new Map<string, SpendModel>()
  for (const r of mine) {
    let m = models.get(r.model)
    if (!m) {
      const p = priceFor(r.model)
      m = {
        ...emptySpend(),
        model: r.model,
        label: p?.label || r.model,
        provider: p?.provider || providerOfModel(r.model) || r.provider,
        price: p ? { label: p.label, ...p.price, ...(p.over ? { over: { tokens: p.over.tokens, ...p.over.price } } : {}), source: p.source, read: p.read, ...(p.note ? { note: p.note } : {}) } : null,
      }
      models.set(r.model, m)
    }
    add(m, r)
  }

  const perDay: SpendDay[] = []
  for (let d = from; d < to; d = addDays(d, 1)) perDay.push({ day: d, usd: 0, tokenCount: 0, historyUsd: 0, byProvider: { claude: 0, chatgpt: 0, other: 0 }, byAccount: {} })
  const dayAt = new Map(perDay.map((d) => [d.day, d]))
  const weeks = new Map<number, SpendPeriod>()
  const months = new Map<number, SpendPeriod>()
  for (const r of mine) {
    const d = dayAt.get(dayStart(r.ts))
    if (d) {
      d.tokenCount += count(r.tokens)
      if (r.usd !== null) {
        d.usd = cents(d.usd + r.usd)
        if (r.history) d.historyUsd = cents(d.historyUsd + r.usd)
        const by = r.provider === 'gemini' || r.provider === 'grok' ? 'other' : r.provider
        d.byProvider[by] = cents(d.byProvider[by] + r.usd)
        d.byAccount[r.accountId] = cents((d.byAccount[r.accountId] || 0) + r.usd)
      }
    }
    const w = weekStart(r.ts)
    if (!weeks.has(w)) weeks.set(w, { ...emptySpend(), start: w, label: weekLabel(w) })
    add(weeks.get(w) as SpendPeriod, r)
    const m = monthStart(r.ts)
    if (!months.has(m)) months.set(m, { ...emptySpend(), start: m, label: monthLabel(m) })
    add(months.get(m) as SpendPeriod, r)
  }

  const thisStart = monthStart(now)
  const nextStart = monthStart(now, 1)
  const lastStart = monthStart(now, -1)
  const daysInMonth = Math.round((nextStart - thisStart) / DAY)
  const elapsed = (now - thisStart) / DAY
  const month = fold(all.filter((r) => r.ts >= thisStart && r.ts < nextStart))
  const projectedUsd = elapsed >= 3 && month.usd > 0 ? Math.round((month.usd / elapsed) * daysInMonth * 100) / 100 : null
  const lastRows = all.filter((r) => r.ts >= lastStart && r.ts < thisStart)
  const allTime = fold(all)

  // Plans against the API, over everything counted.
  const plansOf = team.map((a) => ({ a, p: planOf(a, input.planPrices) }))
  const monthlyUsd = cents(plansOf.reduce((t, x) => t + (x.p.planUsd || 0), 0))
  const span = all.length ? Math.max(1 / 30.4375, (now - earliest) / DAY / 30.4375) : 0
  const paidUsd = Math.round(monthlyUsd * span * 100) / 100
  const plans: SpendPlans = {
    monthlyUsd,
    unknown: plansOf.filter((x) => x.p.planUsd === null && x.a.pays !== 'api').map((x) => x.a.name),
    thisMonthApiUsd: month.usd,
    projectedApiUsd: projectedUsd,
    lastMonthApiUsd: lastRows.length ? fold(lastRows).usd : null,
    months: Math.round(span * 100) / 100,
    paidUsd,
    apiUsd: allTime.usd,
    savedUsd: Math.round((allTime.usd - paidUsd) * 100) / 100,
  }

  const firstLedger = input.ledger.reduce((t, r) => (r.src !== 'history' && r.ts < t ? r.ts : t), Infinity)
  const notes: string[] = [`Dollars are the vendors' official API list prices, read on ${PRICES_READ}. They are an estimate, not a bill: for work covered by a plan they say what the same work would have cost through the API. Extra usage or credits turned on with a provider are charged by the provider, and its billing page has the real amounts.`]
  if (allTime.unpricedTokens) notes.push(`${Math.round(allTime.unpricedTokens).toLocaleString('en-US')} tokens came from models that have no official list price. They are counted as tokens and never as dollars.`)
  if (allTime.historyTokens)
    notes.push(
      `Work from before the app kept its own record${Number.isFinite(firstLedger) ? ` (${new Date(firstLedger).toISOString().slice(0, 10)})` : ''} is read from the session files Claude Code and Codex keep on this computer. Sessions those programs have already deleted are not counted, and neither is work done on another computer.`,
    )
  if (allTime.sdkUsd !== null)
    notes.push(
      'For turns the app recorded, the Claude program also gives its own estimate. It can be higher than the list price of the tokens shown, because it includes helpers a turn started, whose tokens are not in the turn’s own count.',
    )
  if (all.some((r) => !r.history && priceFor(r.model)?.over))
    notes.push('Some models cost more for a request with a very long prompt. A recorded turn is several requests added together, so which price it paid is taken from the average prompt of its steps.')
  notes.push('Fast mode, batch, regional and tax differences are not in these figures, and the plan total uses today’s monthly price for the whole time.')

  return {
    now,
    days,
    from,
    to,
    total: fold(mine),
    allTime,
    thisMonth: { ...month, start: thisStart, daysInMonth, elapsed, projectedUsd },
    lastMonth: lastRows.length ? { ...fold(lastRows), start: lastStart } : null,
    accounts: [...accounts.values()].sort((a, b) => bySpend(a, b) || a.name.localeCompare(b.name)),
    models: [...models.values()].sort((a, b) => bySpend(a, b) || a.label.localeCompare(b.label)),
    perDay,
    perWeek: [...weeks.values()].sort((a, b) => a.start - b.start),
    perMonth: [...months.values()].sort((a, b) => a.start - b.start),
    plans,
    history: input.historyState || NO_HISTORY,
    prices: { read: PRICES_READ, sources: [...new Set([...MODEL_PRICES.map((m) => m.source), ...PLAN_PRICES.map((p) => p.source)])] },
    notes,
  }
}

const csvCell = (v: string | number): string => {
  const s = String(v)
  // A cell that a spreadsheet would run as a formula is written as text.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** The rows of the range as CSV: one line per day, account, model and kind of record. */
export function spendCsv(input: SpendInput, opts: SpendOptions = {}): string {
  const report = spendReport(input, opts)
  const lines = new Map<string, { day: number; account: string; provider: string; model: string; history: boolean; t: SpendTotal }>()
  for (const r of spendRows(input)) {
    if (r.ts < (report.days === 'all' ? -Infinity : report.from) || r.ts >= report.to) continue
    const day = dayStart(r.ts)
    const key = `${day}|${r.accountId}|${r.model}|${r.history ? 1 : 0}`
    let l = lines.get(key)
    if (!l) lines.set(key, (l = { day, account: r.account, provider: r.provider, model: r.model, history: r.history, t: emptySpend() }))
    add(l.t, r)
  }
  const date = (ts: number): string => {
    const d = new Date(ts)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const head = ['date', 'account', 'provider', 'model', 'record', 'turns', 'requests', 'fresh input tokens', 'cache write tokens (short)', 'cache write tokens (long)', 'cache read tokens', 'output tokens', 'of which reasoning', 'usd at list price', 'list price']
  const out = [head.join(',')]
  for (const l of [...lines.values()].sort((a, b) => a.day - b.day || a.account.localeCompare(b.account) || a.model.localeCompare(b.model))) {
    const priced = !l.t.unpricedTokens
    out.push(
      [date(l.day), l.account, l.provider, l.model, l.history ? 'earlier history' : 'recorded', l.t.turns, l.t.requests, l.t.tokens.input, l.t.tokens.cacheWrite, l.t.tokens.cacheWriteLong, l.t.tokens.cacheRead, l.t.tokens.output, l.t.tokens.reasoning, priced ? l.t.usd.toFixed(4) : '', priced ? 'yes' : 'no list price']
        .map(csvCell)
        .join(','),
    )
  }
  return `${out.join('\n')}\n`
}
