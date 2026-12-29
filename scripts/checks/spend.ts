// What everything cost: the price table, the sums, the reader of earlier history and the main side.
// Every account, folder and session file here is invented (Northwind, Harbor Audio, Ada); nothing of
// a real person's is read. Dates are local, so the checks hold in any time zone.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { MODEL_PRICES, PLAN_PRICES, PRICES_READ, costOf, planPrice, priceFor, providerOfModel } from '../../src/shared/prices'
import { listPrice, spendCsv, spendReport, spendRows, type SpendAccountInfo, type SpendInput } from '../../src/shared/spend'
import { ownShare, type LedgerRow } from '../../src/shared/usage-report'

import { emptyHistory, findConfigFolders, folderId, loadSeen, saveSeen, scanHistory } from '../../src/main/spend-history'
import { demoSpendHistory, Spend, spendOptions } from '../../src/main/spend'
import { UsageLedger } from '../../src/main/ledger'
import { usageDelta } from '../../src/shared/usage'

const M = 1_000_000
const NOW = new Date(2026, 11, 15, 12, 0).getTime()
const at = (daysAgo: number, hour = 10): number => new Date(2026, 11, 15 - daysAgo, hour, 0).getTime()
const cents = (v: number | null): number | null => (v === null ? null : Math.round(v * 100) / 100)
const usage = (u: Partial<LedgerRow['usage']>): LedgerRow['usage'] => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, ...u })

export default async function checks(c: Ctx): Promise<void> {
  const { check, same, until } = c

  // ------------------------------------------------------------------ the price table
  {
    const name = (id: string): string | null => priceFor(id)?.label ?? null
    same(
      'prices: a model id finds its row, whatever is around the name',
      ['claude-fable-5-2', 'claude-opus-5-5', 'claude-opus-5-5[1m]', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'claude-opus-4-1-20250805', 'claude-opus-4-20250514', 'claude-sonnet-4-5-20250929', 'claude-sonnet-5', 'claude-opus-5', 'Claude-Opus-4-8'].map(name),
      ['Claude Fable 5.2', 'Claude Opus 5.5', 'Claude Opus 5.5', 'Claude Sonnet 5.5', 'Claude Haiku 5.5', 'Claude Haiku 4.5', 'Claude Opus 4.1', 'Claude Opus 4', 'Claude Sonnet 4.5', 'Claude Sonnet 5', 'Claude Opus 5', 'Claude Opus 4.8'],
    )
    same('prices: an OpenAI id is matched whole (gpt-5 is not gpt-5-mini, gpt-5.4 is not gpt-5.4-mini)', ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5', 'gpt-5-mini', 'gpt-5.5-pro', 'gpt-6-luna'].map(name), ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5', 'gpt-5-mini', 'gpt-5.5-pro', 'gpt-6-luna'])
    same('prices: a model that is on no price page has no list price', ['claude-3-5-haiku-20241022', 'gpt-6.2-experimental', 'gpt-5-codex', 'some-local-model', '', undefined].map((m) => priceFor(m)), [null, null, null, null, null, null])
    same('prices: each kind of token at its own price (Claude Opus 5.5, per million)', [costOf(usage({ input: M }), 'claude-opus-5-5'), costOf(usage({ cacheWrite: M }), 'claude-opus-5-5'), costOf(usage({ cacheWrite: M, cacheWrite1h: M }), 'claude-opus-5-5'), costOf(usage({ cacheRead: M }), 'claude-opus-5-5'), costOf(usage({ output: M }), 'claude-opus-5-5')], [4, 5, 8, 0.2, 20])
    same('prices: a cache write is split between the short and the long price', costOf(usage({ cacheWrite: 2 * M, cacheWrite1h: M }), 'claude-fable-5-2'), 26)
    same('prices: a turn adds up', costOf(usage({ input: 1000, cacheWrite: 20_000, cacheWrite1h: 20_000, cacheRead: 400_000, output: 3000 }), 'claude-sonnet-5-5'), 0.152)
    same('prices: Claude Haiku 5.5 costs more for a prompt over 100,000 tokens', [costOf(usage({ input: M, output: M }), 'claude-haiku-5-5'), costOf(usage({ input: M, output: M }), 'claude-haiku-5-5', { over: true })], [0.6, 3])
    same('prices: OpenAI over 272,000 input tokens', [costOf(usage({ input: M, cacheRead: M, output: M }), 'gpt-6.2-sol'), costOf(usage({ input: M, cacheRead: M, output: M }), 'gpt-6.2-sol', { over: true })], [12.1, 19.2])
    same('prices: cached input with no cached price on the page is priced as fresh', costOf(usage({ cacheRead: M }), 'gpt-5.5-pro'), 30)
    same('prices: fast mode where the page lists it, and nowhere else', [costOf(usage({ input: M, cacheRead: M, output: M }), 'claude-opus-5-5', { fast: true }), costOf(usage({ input: M }), 'claude-sonnet-5-5', { fast: true })], [48.4, 2])
    same('prices: no list price is null, never zero', costOf(usage({ input: M }), 'claude-3-5-haiku-20241022'), null)
    check('prices: every row names an official page over https and the day it was read', MODEL_PRICES.every((m) => /^https:\/\/(platform\.claude\.com|developers\.openai\.com)\//.test(m.source) && /^\d{4}-\d{2}-\d{2}$/.test(m.read)) && /^\d{4}-\d{2}-\d{2}$/.test(PRICES_READ))
    check('prices: no two rows have the same key', new Set(MODEL_PRICES.map((m) => m.key)).size === MODEL_PRICES.length)
    same('prices: no row is hidden behind an earlier one', MODEL_PRICES.filter((m) => priceFor(m.key) !== m).map((m) => m.key), [])
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9
    same(
      'prices: Claude rows keep the page’s own multipliers (write 1.25x and 2x of input; a cache hit 0.1x, 0.05x or 0.025x)',
      MODEL_PRICES.filter((m) => m.provider === 'claude')
        .flatMap((m) => [m.price, ...(m.over ? [m.over.price] : [])].map((p) => ({ m, p })))
        .filter(({ p }) => !(near(p.cacheWrite as number, p.input * 1.25) && near(p.cacheWriteLong as number, p.input * 2) && [0.1, 0.05, 0.025].some((k) => near(p.cacheRead as number, p.input * k))))
        .map(({ m }) => m.key),
      [],
    )
    check('prices: every price is a positive number, and output costs more than input', MODEL_PRICES.every((m) => m.price.input > 0 && m.price.output > m.price.input && (!m.over || (m.over.price.input > m.price.input && m.over.tokens > 0))))
    same('prices: which vendor a model is, from its name', ['claude-opus-5-5', 'gpt-6.2-sol', 'gpt-6-luna', 'something-else'].map(providerOfModel), ['claude', 'chatgpt', 'chatgpt', undefined])
    const plan = (p: string, n: string): number | null | undefined => planPrice(p, n)?.usd
    same('plans: what each plan costs a month', [plan('claude', 'Max'), plan('claude', 'Max 20x'), plan('claude', 'Team'), plan('claude', 'Pro'), plan('claude', 'Free'), plan('chatgpt', 'Plus'), plan('chatgpt', 'Pro Lite'), plan('chatgpt', 'Go'), plan('chatgpt', 'Free')], [100, 200, 25, 20, 0, 20, 100, 6, 0])
    same('plans: a plan with several prices has no figure until the person gives one', [plan('chatgpt', 'Pro'), plan('chatgpt', 'Business')], [null, null])
    same('plans: an unknown plan, no plan and another kind of account have none', [planPrice('claude', 'Galaxy'), planPrice('claude', ''), planPrice('operator', 'Max')], [null, null, null])
    check('plans: every row names its page and the day it was read', PLAN_PRICES.every((p) => /^https:\/\//.test(p.source) && /^\d{4}-\d{2}-\d{2}$/.test(p.read)))
  }

  // ------------------------------------------------------------------ the sums
  const accounts: SpendAccountInfo[] = [
    { id: 'northwind', name: 'Northwind', provider: 'claude', plan: 'Max', folder: 'folder:c:/users/x/.claude-northwind' },
    { id: 'harbor', name: 'Harbor Audio', provider: 'chatgpt', plan: 'Plus', folder: 'folder:c:/users/x/.codex-harbor' },
    { id: 'ada', name: 'Ada', provider: 'claude', plan: 'Team' },
    { id: 'scout-1a2b3c', name: 'Scout', provider: 'claude', base: 'northwind' },
    { id: 'operator', name: 'Operator', provider: 'operator' },
  ]
  const row = (daysAgo: number, accountId: string, account: string, model: string, u: Partial<LedgerRow['usage']>, extra: Partial<LedgerRow> = {}): LedgerRow => ({ ts: at(daysAgo), chatId: 'c1', chat: 'Launch', accountId, account, model, usage: usage(u), ...extra })
  const hour = (daysAgo: number, h: number, folder: string, model: string, u: Partial<LedgerRow['usage']>, requests: number, extra: Partial<LedgerRow> = {}): LedgerRow => ({ ts: at(daysAgo, h), chatId: '', chat: '', accountId: folder, account: '', model, usage: usage(u), src: 'history', requests, ...extra })
  const ledger: LedgerRow[] = [
    row(1, 'northwind', 'Northwind', 'claude-opus-5-5', { input: M, usd: 5 }),
    row(2, 'scout-1a2b3c', 'Scout', 'claude-sonnet-5-5', { output: M, reasoning: 400_000 }),
    row(2, 'harbor', 'Harbor Audio', 'gpt-6.2-sol', { input: M, cacheRead: 10 * M, output: 100_000, reasoning: 30_000 }),
    row(3, 'ada', 'Ada', 'claude-3-5-haiku-20241022', { input: 100_000, cacheRead: 400_000 }),
    row(4, 'gone-9f9f9f', 'Verifier', 'claude-sonnet-5-5', { cacheWrite: M, cacheWrite1h: 600_000 }, { base: 'northwind' }),
    row(20, 'old', 'Old account', 'claude-sonnet-5-5', { input: M }),
  ]
  const history: LedgerRow[] = [
    hour(10, 9, 'folder:c:/users/x/.claude-northwind', 'claude-opus-5-5', { cacheRead: 10 * M, output: 100_000 }, 40),
    // The hour in which Northwind's first recorded turn falls, and one after it: the ledger has those.
    hour(4, 10, 'folder:c:/users/x/.claude-northwind', 'claude-opus-5-5', { cacheRead: 50 * M }, 99),
    hour(3, 9, 'folder:c:/users/x/.claude-northwind', 'claude-opus-5-5', { cacheRead: 50 * M }, 99),
    hour(40, 9, 'folder:c:/users/x/.codex-harbor', 'gpt-6.2-sol', { input: 2 * M }, 12),
    hour(40, 9, 'folder:c:/users/x/.codex-harbor', 'gpt-6.2-sol', { input: 2 * M }, 3, { over: true }),
    hour(33, 9, 'folder:c:/users/x/.claude-left', 'claude-haiku-5-5', { input: M }, 5),
  ]
  const input: SpendInput = { ledger, history, accounts, now: NOW }
  {
    const rows = spendRows(input)
    same('spend: an hour of history counts only before the ledger’s first turn for that account', rows.filter((r) => r.history).map((r) => [r.account, r.requests]), [
      ['Harbor Audio', 12],
      ['Harbor Audio', 3],
      ['Folder .claude-left', 5],
      ['Northwind', 40],
    ])
    const r = spendReport(input)
    // Northwind: $4 (its turn) + $10 (Scout) + $1 + $2.40 (the agent that is gone: 0.4M short and 0.6M long cache writes) + history $2 + $2 = $21.40
    same('spend: an agent started in a chat counts on the account it ran on, also when it is gone', cents(r.accounts.find((a) => a.id === 'northwind')!.usd), 21.4)
    same('spend: history from an account’s own folder is that account’s', [r.accounts.find((a) => a.id === 'northwind')!.requests, cents(r.accounts.find((a) => a.id === 'northwind')!.historyUsd)], [40, 4])
    same('spend: ChatGPT is priced at list prices like Claude (history over the long-prompt line at its own price)', cents(r.accounts.find((a) => a.id === 'harbor')!.usd), 4 + 4 + 8)
    same('spend: everything, all accounts together', [cents(r.allTime.usd), r.allTime.turns, r.allTime.requests], [21.4 + 16 + 2 + 0.1, 6, 60])
    same('spend: every kind of token on its own', r.allTime.tokens, { input: M + M + 100_000 + M + 4 * M + M, cacheWrite: 400_000, cacheWriteLong: 600_000, cacheRead: 10 * M + 400_000 + 10 * M, output: M + 100_000 + 100_000, reasoning: 430_000 })
    same('spend: reasoning is a part of output, never added on top', r.allTime.tokenCount, r.allTime.tokens.input + r.allTime.tokens.cacheWrite + r.allTime.tokens.cacheWriteLong + r.allTime.tokens.cacheRead + r.allTime.tokens.output)
    same('spend: tokens of a model with no list price are counted, never priced', [r.allTime.unpricedTokens, cents(r.accounts.find((a) => a.id === 'ada')!.usd), r.models.find((m) => m.model === 'claude-3-5-haiku-20241022')!.price], [500_000, 0, null])
    same('spend: what is earlier history and what the app recorded', [cents(r.allTime.historyUsd), r.allTime.historyTokens], [4 + 4 + 8 + 0.1, 10 * M + 100_000 + 4 * M + M])
    same('spend: the program’s own estimate beside the list price of the same turns', [r.allTime.sdkUsd, r.allTime.sdkListUsd, r.accounts.find((a) => a.id === 'harbor')!.sdkUsd], [5, 4, null])
    same('spend: accounts, most spent first; the team’s accounts are there even with nothing', r.accounts.map((a) => [a.name, a.known, a.provider]), [
      ['Northwind', true, 'claude'],
      ['Harbor Audio', true, 'chatgpt'],
      ['Old account', false, 'claude'],
      ['Folder .claude-left', false, 'claude'],
      ['Ada', true, 'claude'],
    ])
    check('spend: another kind of teammate (the Operator) is not an account with a plan', !r.accounts.some((a) => a.id === 'operator'))
    same('spend: models with their price row, its page and the day it was read', r.models.slice(0, 2).map((m) => [m.label, m.provider, m.price?.input, m.price?.output, m.price?.source, m.price?.read]), [
      ['gpt-6.2-sol', 'chatgpt', 2, 10, 'https://developers.openai.com/api/docs/pricing', PRICES_READ],
      ['Claude Sonnet 5.5', 'claude', 2, 10, 'https://platform.claude.com/docs/en/about-claude/pricing', PRICES_READ],
    ])
    check('spend: a model priced by prompt length says where the line is', r.models.find((m) => m.model === 'claude-haiku-5-5')?.price?.over?.tokens === 100_000)

    const week = spendReport(input, { days: 7 })
    same('spend: seven days are seven days, today last, and only what fell in them', [week.perDay.length, week.perDay[6].day === new Date(2026, 11, 15).getTime(), cents(week.total.usd), week.total.turns], [7, true, 4 + 10 + 4 + 3.4, 5])
    same('spend: a day by provider and by account', [cents(week.perDay[4].usd), week.perDay[4].byProvider, week.perDay[4].byAccount], [14, { claude: 10, chatgpt: 4, other: 0 }, { northwind: 10, harbor: 4 }])
    same('spend: the range all starts at the first day with anything', [r.perDay.length, r.perDay[0].day === new Date(2026, 10, 5).getTime(), r.days], [41, true, 'all'])
    same('spend: by calendar month and by week', [r.perMonth.map((m) => [m.label, cents(m.usd)]), r.perWeek[0].label, r.perWeek.length], [[['Nov 2026', 8 + 4 + 2 + 0.1], ['Dec 2026', 21.4 + 4]], 'Week of 2 Nov', 6])
    same('spend: this month, the month at this pace, and last month', [cents(r.thisMonth.usd), r.thisMonth.daysInMonth, r.thisMonth.elapsed, r.thisMonth.projectedUsd, cents(r.lastMonth?.usd ?? null)], [25.4, 31, 14.5, Math.round((25.4 / 14.5) * 31 * 100) / 100, 14.1])
    same('spend: no projection in a month’s first three days', spendReport({ ...input, now: new Date(2026, 11, 2, 9, 0).getTime() }).thisMonth.projectedUsd, null)

    // Plans against the API.
    same('plans: what the team’s plans cost a month together', [r.plans.monthlyUsd, r.plans.unknown], [100 + 20 + 25, []])
    const na = r.accounts.find((a) => a.id === 'northwind')!
    same('plans: an account carries its plan, the table’s figure, its page and day', [na.plan, na.planLabel, na.planUsd, na.planListUsd, na.planOverride, na.planSource, na.planRead], ['Max', 'Claude Max 5x', 100, 100, false, 'https://claude.com/pricing', PRICES_READ])
    const own = spendReport({ ...input, planPrices: { northwind: 200, ada: null, harbor: 0 } })
    same('plans: the person’s own figure replaces the table’s (zero is a figure, null is not)', [own.plans.monthlyUsd, own.accounts.find((a) => a.id === 'northwind')!.planOverride, own.accounts.find((a) => a.id === 'harbor')!.planUsd, own.accounts.find((a) => a.id === 'ada')!.planOverride], [200 + 0 + 25, true, 0, false])
    const noPlan = spendReport({ ...input, accounts: accounts.map((a) => (a.id === 'ada' ? { ...a, plan: undefined } : a.id === 'harbor' ? { ...a, plan: 'Pro' } : a)) })
    same('plans: an account whose plan price is not known is named, and left out of the sum', [noPlan.plans.monthlyUsd, noPlan.plans.unknown], [100, ['Harbor Audio', 'Ada']])
    const months = (NOW - at(40, 9)) / 86_400_000 / 30.4375
    same('plans: over everything counted, the plans against the same work at list prices', [r.plans.months, r.plans.paidUsd, cents(r.plans.apiUsd), r.plans.savedUsd, cents(r.plans.thisMonthApiUsd), cents(r.plans.lastMonthApiUsd)], [Math.round(months * 100) / 100, Math.round(145 * months * 100) / 100, 39.5, Math.round((39.5 - Math.round(145 * months * 100) / 100) * 100) / 100, 25.4, 14.1])

    // What the numbers cannot say.
    check('spend: the notes say the dollars are list prices and not a bill, and never that nothing is charged', /list prices/.test(r.notes[0]) && /not a bill/.test(r.notes[0]) && !/not charged|free/.test(r.notes[0]) && r.notes[0].includes(PRICES_READ))
    check('spend: they say tokens with no list price are not dollars, and where earlier history comes from', r.notes.some((n) => /500,000 tokens/.test(n) && /never as dollars/.test(n)) && r.notes.some((n) => /session files/.test(n) && /already deleted/.test(n)))
    same('spend: the pages the prices came from', r.prices, { read: PRICES_READ, sources: ['https://platform.claude.com/docs/en/about-claude/pricing', 'https://developers.openai.com/api/docs/pricing', 'https://claude.com/pricing', 'https://help.openai.com/en/articles/9793128', 'https://chatgpt.com/business/', 'https://chatgpt.com/pricing'] })
    same('spend: with nothing at all, everything is zero and nothing is invented', [spendReport({ ledger: [], history: [], accounts: [], now: NOW }).allTime.usd, spendReport({ ledger: [], history: [], accounts: [], now: NOW }).plans.months, spendReport({ ledger: [], history: [], accounts: [], now: NOW }).perDay.length, spendReport({ ledger: [], history: [], accounts: [], now: NOW }).history.state], [0, 0, 1, 'never'])

    // The price of a recorded turn on a model priced by prompt length.
    const haiku = (extra: Partial<LedgerRow>, usd?: number): number | null => listPrice(row(1, 'ada', 'Ada', 'claude-haiku-5-5', { cacheRead: 3 * M, ...(usd === undefined ? {} : { usd }) }, extra))
    same('spend: a turn’s long-prompt price is decided by the average prompt of its steps, else by the program’s own figure, else the lower price', [haiku({ steps: 10 }), haiku({ steps: 100 }), haiku({}, 0.14), haiku({}, 0.04), haiku({})], [0.15, 0.03, 0.15, 0.03, 0.03])

    // CSV.
    const csv = spendCsv({ ...input, accounts: accounts.map((a) => (a.id === 'ada' ? { ...a, name: '=SUM(A1), "Ada"' } : a)) })
    const lines = csv.trim().split('\n')
    same('csv: a header, then a line per day, account, model and kind of record', [lines[0].split(',').length, lines.length, lines[0].startsWith('date,account,provider,model,record,turns,requests,fresh input tokens')], [15, 10, true])
    check('csv: a recorded turn and an hour of history are told apart', lines.some((l) => l.startsWith('2026-12-14,Northwind,claude,claude-opus-5-5,recorded,1,0,1000000,0,0,0,0,0,4.0000,yes')) && lines.some((l) => l.startsWith('2026-12-05,Northwind,claude,claude-opus-5-5,earlier history,0,40,')))
    check('csv: no list price is an empty cell, not a zero', lines.some((l) => l.endsWith(',400000,0,0,,no list price')))
    check('csv: a name that a spreadsheet would run is written as text, and quotes are doubled', lines.some((l) => l.includes(`"'=SUM(A1), ""Ada"""`)))
    same('csv: the range is honoured', spendCsv(input, { days: 7 }).trim().split('\n').length, 1 + 5)
  }

  // ------------------------------------------------------------------ Codex reports a running total, not a turn's own usage
  {
    const t = (inputTokens: number, cacheRead: number, output: number, extra: Partial<LedgerRow['usage']> = {}): LedgerRow['usage'] => usage({ input: inputTokens, cacheRead, output, ...extra })
    same('running total: a turn’s own usage is what was added since the total kept before', usageDelta(t(500, 9000, 70, { reasoning: 30 }), t(200, 4000, 20, { reasoning: 10 })), { input: 300, cacheWrite: 0, cacheRead: 5000, output: 50, reasoning: 20 })
    same('running total: a new conversation starts from nothing, so its first turn is its whole total', usageDelta(t(500, 9000, 70), usage({})), t(500, 9000, 70))
    same('running total: with no total kept the turn’s share cannot be told', usageDelta(t(500, 9000, 70), undefined) === undefined, true)
    same('running total: a total that went down is a conversation that started over, and is the turn’s own', usageDelta(t(100, 50, 7), t(200, 4000, 20)), t(100, 50, 7))
    const gpt = (minute: number, chatId: string, u: LedgerRow['usage'], extra: Partial<LedgerRow> = {}): LedgerRow => ({ ts: at(2) + minute * 60_000, chatId, chat: 'Launch', accountId: 'harbor', account: 'Harbor Audio', model: 'gpt-6.2-sol', usage: u, ...extra })
    const fixed = ownShare([
      gpt(3, 'c1', t(320, 5600, 45)),
      gpt(1, 'c1', t(100, 1000, 10)),
      gpt(2, 'c1', t(300, 5000, 40)),
      gpt(4, 'c1', t(50, 0, 5)),
      gpt(5, 'c2', t(900, 90_000, 80)),
      gpt(6, 'c1', t(70, 400, 9), { provider: 'chatgpt' }),
      { ...gpt(7, 'c1', t(1, 2, 3)), accountId: 'northwind', model: 'claude-opus-5-5' },
    ])
    same('old ChatGPT lines: each gets its own share back (the first of a conversation is not known; one that started over keeps its own)', fixed.map((r) => [r.chatId, r.usage.input, r.usage.cacheRead, r.usage.output]), [
      ['c1', 0, 0, 0],
      ['c1', 200, 4000, 30],
      ['c1', 20, 600, 5],
      ['c1', 50, 0, 5],
      ['c2', 0, 0, 0],
      ['c1', 70, 400, 9],
      ['c1', 1, 2, 3],
    ])
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-ledger-'))
    const book = new UsageLedger(dir)
    for (const r of [gpt(1, 'c1', t(100, 1000, 10)), gpt(2, 'c1', t(300, 5000, 40))]) book.add({ ...r, ts: Date.now() - 100 * 86_400_000 + r.ts - at(2) })
    book.add({ ...gpt(3, 'c1', t(320, 5600, 45)), ts: Date.now() - 1000 })
    same('old ChatGPT lines: the ledger gives the share back before it cuts to the days asked for', book.read(7).map((r) => [r.usage.input, r.usage.cacheRead, r.usage.output]), [[20, 600, 5]])
    fs.rmSync(dir, { recursive: true, force: true })
  }

  // ------------------------------------------------------------------ the reader of earlier history (invented session files)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-spend-'))
  const claudeDir = path.join(home, '.claude-northwind')
  const codexDir = path.join(home, '.codex-harbor')
  const s1 = path.join(claudeDir, 'projects', 'C--work-northwind', 'session-one.jsonl')
  const s2 = path.join(claudeDir, 'projects', 'C--work-northwind', 'session-one', 'subagents', 'agent-a.jsonl')
  const rollout = path.join(codexDir, 'sessions', '2026', '11', '20', 'rollout-2026-11-20T09-00-00-abc.jsonl')
  for (const f of [s1, s2, rollout]) fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.mkdirSync(path.join(home, '.claudette', 'projects'), { recursive: true })
  fs.mkdirSync(path.join(home, '.codex-empty'), { recursive: true })
  const SECRET = 'harbor-secret-phrase'
  const reply = (id: string, when: string, model: string, u: Record<string, unknown>): string => JSON.stringify({ parentUuid: 'p', isSidechain: false, type: 'assistant', timestamp: when, sessionId: 's', message: { id, model, role: 'assistant', content: [{ type: 'text', text: `About ${SECRET}` }], usage: u } })
  const cu = (input: number, write: number, long: number, read: number, output: number, thinking = 0, speed = 'standard'): Record<string, unknown> => ({ input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: output, output_tokens_details: { thinking_tokens: thinking }, cache_creation: { ephemeral_1h_input_tokens: long, ephemeral_5m_input_tokens: write - long }, speed })
  fs.writeFileSync(
    s1,
    [
      JSON.stringify({ type: 'user', timestamp: '2026-11-20T09:00:00.000Z', message: { role: 'user', content: `What is "usage":{ doing in ${SECRET}?` } }),
      reply('msg_one', '2026-11-20T09:05:00.000Z', 'claude-opus-5-5', cu(2, 1000, 1000, 5000, 10)),
      // The same reply again, as its later part: the final count is the larger one.
      reply('msg_one', '2026-11-20T09:05:01.000Z', 'claude-opus-5-5', cu(2, 1000, 1000, 5000, 300, 120)),
      reply('msg_two', '2026-11-20T09:40:00.000Z', 'claude-opus-5-5', cu(3, 0, 0, 9000, 200)),
      reply('msg_synthetic', '2026-11-20T09:41:00.000Z', '<synthetic>', cu(0, 0, 0, 0, 0)),
      reply('msg_three', '2026-11-20T11:10:00.000Z', 'claude-haiku-5-5', cu(10, 0, 0, 150_000, 50)),
      reply('msg_four', '2026-11-20T11:20:00.000Z', 'claude-haiku-5-5', cu(10, 500, 0, 20_000, 60)),
      reply('msg_five', '2026-11-20T11:30:00.000Z', 'claude-opus-5-5', cu(1, 0, 0, 1000, 20, 0, 'fast')),
      'not json at all "usage":{',
      '',
    ].join('\n'),
  )
  fs.writeFileSync(s2, [reply('msg_one', '2026-11-20T09:05:01.000Z', 'claude-opus-5-5', cu(2, 1000, 1000, 5000, 300, 120)), reply('msg_helper', '2026-11-20T09:50:00.000Z', 'claude-sonnet-5-5', cu(5, 200, 0, 700, 40)), ''].join('\n'))
  const count = (when: string, total: number[], last?: number[]): string => {
    const u = (v: number[]): Record<string, number> => ({ input_tokens: v[0], cached_input_tokens: v[1], cache_write_input_tokens: v[2], output_tokens: v[3], reasoning_output_tokens: v[4], total_tokens: v[0] + v[3] })
    return JSON.stringify({ timestamp: when, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: u(total), last_token_usage: u(last || total) }, rate_limits: null } })
  }
  fs.writeFileSync(
    rollout,
    [
      JSON.stringify({ timestamp: '2026-11-20T09:00:00.000Z', type: 'session_meta', payload: { id: 'abc', cwd: `/work/${SECRET}` } }),
      count('2026-11-20T09:00:30.000Z', [50, 0, 0, 5, 0]),
      JSON.stringify({ timestamp: '2026-11-20T09:01:00.000Z', type: 'turn_context', payload: { model: 'gpt-6.2-sol', cwd: `/work/${SECRET}` } }),
      count('2026-11-20T09:02:00.000Z', [1050, 600, 0, 55, 20]),
      count('2026-11-20T09:03:00.000Z', [3050, 2600, 100, 125, 50]),
      // The same count again (the program repeats it with its limits): nothing is added.
      count('2026-11-20T09:03:05.000Z', [3050, 2600, 100, 125, 50]),
      count('2026-11-20T10:15:00.000Z', [303_050, 2600, 100, 225, 50]),
      // The session started over: its total went down, so the last request is what was added.
      count('2026-11-20T10:30:00.000Z', [800, 0, 0, 30, 10], [800, 0, 0, 30, 10]),
      '',
    ].join('\n'),
  )
  {
    same('history: the programs’ config folders in a home folder, and only those that hold sessions', findConfigFolders(home).map((f) => [path.basename(f.dir), f.provider]).sort(), [
      ['.claude-northwind', 'claude'],
      ['.codex-harbor', 'chatgpt'],
    ])
    const sources = findConfigFolders(home)
    const progress: number[] = []
    const first = await scanHistory(sources, { onProgress: (p) => progress.push(p.total) })
    const rows = (first?.cache.rows || []).map((r) => [path.basename(r.accountId), new Date(r.ts).toISOString().slice(11, 13), r.model, r.requests, r.usage.input, r.usage.cacheWrite, r.usage.cacheWrite1h || 0, r.usage.cacheRead, r.usage.output, r.usage.reasoning || 0, !!r.over, !!r.fast])
    same('history: Claude Code’s requests by hour and model, each reply once with its final count', rows.filter((r) => r[0] === '.claude-northwind'), [
      ['.claude-northwind', '09', 'claude-opus-5-5', 2, 5, 1000, 1000, 14_000, 500, 120, false, false],
      ['.claude-northwind', '09', 'claude-sonnet-5-5', 1, 5, 200, 0, 700, 40, 0, false, false],
      ['.claude-northwind', '11', 'claude-haiku-5-5', 1, 10, 0, 0, 150_000, 50, 0, true, false],
      ['.claude-northwind', '11', 'claude-haiku-5-5', 1, 10, 500, 0, 20_000, 60, 0, false, false],
      ['.claude-northwind', '11', 'claude-opus-5-5', 1, 1, 0, 0, 1000, 20, 0, false, true],
    ])
    same('history: Codex’s running total, taken as what each count added (cached input and reasoning are inside the totals)', rows.filter((r) => r[0] === '.codex-harbor'), [
      ['.codex-harbor', '09', 'gpt-6.2-sol', 2, 400, 100, 0, 2600, 120, 50, false, false],
      ['.codex-harbor', '10', 'gpt-6.2-sol', 1, 300_000, 0, 0, 0, 100, 0, true, false],
      ['.codex-harbor', '10', 'gpt-6.2-sol', 1, 800, 0, 0, 0, 30, 10, false, false],
    ])
    same('history: what was found per folder', first?.cache.sources.map((s) => [path.basename(s.dir), s.files, s.requests, new Date(s.from || 0).toISOString().slice(0, 16), new Date(s.to || 0).toISOString().slice(0, 16)]), [
      ['.claude-northwind', 2, 6, '2026-11-20T09:05', '2026-11-20T11:30'],
      ['.codex-harbor', 1, 4, '2026-11-20T09:02', '2026-11-20T10:30'],
    ])
    check('history: only sums are kept: no message, no folder of a project', !JSON.stringify(first?.cache.rows).includes(SECRET) && !JSON.stringify(first?.cache.sources).includes(SECRET) && !JSON.stringify(first?.cache.rows).includes('C--work'))
    check('history: it says how much there is to read', progress.length > 0 && progress[0] === fs.statSync(s1).size + fs.statSync(s2).size + fs.statSync(rollout).size)

    // Read again with nothing new: nothing is read, nothing changes.
    const again = await scanHistory(sources, { earlier: first!.cache, seen: first!.seen, onProgress: (p) => progress.push(-p.total) })
    same('history: a second read with nothing new reads nothing and finds the same', [JSON.stringify(again?.cache.rows) === JSON.stringify(first?.cache.rows), again?.cache.sources.map((s) => s.requests)], [true, [6, 4]])

    // More is written to the files: only that is read.
    fs.appendFileSync(s1, `${reply('msg_six', '2026-11-21T08:00:00.000Z', 'claude-opus-5-5', cu(4, 0, 0, 2000, 70))}\n${reply('msg_two', '2026-11-20T09:40:00.000Z', 'claude-opus-5-5', cu(3, 0, 0, 9000, 200))}\n${reply('msg_half', '2026-11-21T08:05:00.000Z', 'claude-opus-5-5', cu(9, 0, 0, 9, 9)).slice(0, 80)}`)
    fs.appendFileSync(rollout, `${count('2026-11-21T08:10:00.000Z', [1800, 500, 0, 90, 30])}\n`)
    const added: number[] = []
    const more = await scanHistory(sources, { earlier: again!.cache, seen: again!.seen, onProgress: (p) => added.push(p.total) })
    same('history: after the files grew, only what was added is read and counted (a reply already counted is not counted again)', [more?.cache.sources.map((s) => s.requests), added[0] < 3000 && added[0] < fs.statSync(s1).size, more?.cache.rows.filter((r) => new Date(r.ts).toISOString().startsWith('2026-11-21')).map((r) => [r.model, r.requests, r.usage.cacheRead, r.usage.output])], [
      [7, 5],
      true,
      [
        ['claude-opus-5-5', 1, 2000, 70],
        ['gpt-6.2-sol', 1, 500, 60],
      ],
    ])
    // The line that was only half written is read once it is whole.
    fs.appendFileSync(s1, `${reply('msg_half', '2026-11-21T08:05:00.000Z', 'claude-opus-5-5', cu(9, 0, 0, 9, 9)).slice(80)}\n`)
    const whole = await scanHistory(sources, { earlier: more!.cache, seen: more!.seen })
    same('history: a line still being written is read when it is whole, once', whole?.cache.sources.map((s) => s.requests), [8, 5])

    // What a read leaves behind survives being saved; without the ids of the counted replies everything is read again.
    const idsFile = path.join(home, 'ids.bin')
    saveSeen(idsFile, whole!.seen)
    same('history: the ids of the counted replies are kept as they were', [loadSeen(idsFile)?.size, [...(loadSeen(idsFile) || [])].every((k) => whole!.seen.has(k)), loadSeen(path.join(home, 'none.bin'))], [whole!.seen.size, true, null])
    const fresh = await scanHistory(sources, { earlier: whole!.cache })
    same('history: with the ids lost, it starts over and finds the same, not double', fresh?.cache.sources.map((s) => s.requests), [8, 5])
    // A file that got shorter was replaced: everything is read again.
    fs.writeFileSync(s2, `${reply('msg_helper', '2026-11-20T09:50:00.000Z', 'claude-sonnet-5-5', cu(5, 200, 0, 700, 40))}\n`)
    const replaced = await scanHistory(sources, { earlier: whole!.cache, seen: new Set(whole!.seen) })
    same('history: a file that was replaced makes it start over', replaced?.cache.sources.map((s) => s.requests), [8, 5])
    const stop = new AbortController()
    stop.abort()
    same('history: a read that is stopped leaves nothing half done', await scanHistory(sources, { signal: stop.signal }), null)
    same('history: nothing to read is nothing found', (await scanHistory([{ provider: 'claude', dir: path.join(home, 'nowhere') }]))?.cache.rows, [])
    check('history: the session files are only read', fs.readFileSync(rollout, 'utf8').includes(SECRET) && fs.readdirSync(path.dirname(s1)).sort().join() === 'session-one,session-one.jsonl')
    same('history: an empty record', [emptyHistory().rows.length, folderId('C:\\Users\\X\\.claude') === folderId('c:/users/x/.claude')], [0, true])
  }

  // ------------------------------------------------------------------ the main side
  {
    const dataDir = path.join(home, 'data')
    const team = [
      { id: 'northwind', name: 'Northwind', provider: 'claude', plan: 'Max', configDir: claudeDir },
      { id: 'harbor', name: 'Harbor Audio', provider: 'chatgpt', plan: 'Plus', configDir: codexDir },
    ]
    const turns: LedgerRow[] = [{ ts: Date.now() - 3_600_000, chatId: 'c1', chat: 'Launch', accountId: 'northwind', account: 'Northwind', model: 'claude-opus-5-5', usage: usage({ input: M }) }]
    const make = (): Spend => new Spend({ dataDir, ledger: () => turns, accounts: () => team, planPrices: () => ({ harbor: 30 }), home })
    const spend = make()
    const before = spend.report()
    check('main: the first report answers at once and starts reading the history by itself', before.history.state === 'reading' && before.allTime.turns === 1 && before.allTime.requests === 0, before.history.state)
    await until('the history to be read', () => spend.report().history.state !== 'reading', 30_000)
    const r = spend.report()
    same('main: once read, the history is in the totals, under the accounts whose folders it came from', [r.history.state, r.allTime.requests, r.accounts.map((a) => [a.name, a.requests, a.turns]), r.history.sources.map((s) => [s.label, s.accountId, s.requests])], [
      'done',
      13,
      [
        ['Northwind', 8, 1],
        ['Harbor Audio', 5, 0],
      ],
      [
        ['Northwind', 'northwind', 8],
        ['Harbor Audio', 'harbor', 5],
      ],
    ])
    same('main: the person’s own plan price is used', [r.accounts.find((a) => a.id === 'harbor')?.planUsd, r.plans.monthlyUsd], [30, 130])
    check('main: what was read is kept in the data folder, as sums only', fs.existsSync(path.join(dataDir, 'usage-history.json')) && fs.existsSync(path.join(dataDir, 'usage-history.ids')) && !fs.readFileSync(path.join(dataDir, 'usage-history.json'), 'utf8').includes(SECRET))
    const reopened = make().report()
    same('main: the next start of the app has it at once, without reading again', [reopened.history.state, reopened.allTime.requests, cents(reopened.allTime.usd) === cents(r.allTime.usd)], ['done', 13, true])
    check('main: the CSV is the same figures', spend.csv().includes('earlier history') && spend.csv().split('\n')[0].startsWith('date,account'))
    same('main: asking to read again, and to stop, answer the state', [spend.history('read').state === 'reading' || spend.history('read').state === 'done', typeof spend.history('cancel').state], [true, 'string'])
    await until('the second read to end', () => spend.report().history.state !== 'reading', 30_000)
    same('main: what the window sends as a range is made safe', [spendOptions({ days: 30 }), spendOptions({ days: 'all' }), spendOptions({ days: '7; drop' }), spendOptions(null), spendOptions({ days: 99999 }), spendOptions({ days: -1 })], [{ days: 30 }, { days: 'all' }, { days: 'all' }, { days: 'all' }, { days: 400 }, { days: 'all' }])
    const quiet = new Spend({ dataDir: path.join(home, 'data2'), ledger: () => turns, accounts: () => team, planPrices: () => undefined, home: null })
    same('main: with no home folder to look in, nothing is read', [quiet.report().history.state, quiet.history('read').state, fs.existsSync(path.join(home, 'data2', 'usage-history.json'))], ['never', 'never', false])
  }

  // ------------------------------------------------------------------ the demo team
  {
    const demo = demoSpendHistory([
      { id: 'a', provider: 'claude' },
      { id: 'b', provider: 'chatgpt' },
      { id: 'op', provider: 'operator' },
    ])
    check('demo: invented history is the same every time, ends before yesterday, and has a model with no list price', JSON.stringify(demo) === JSON.stringify(demoSpendHistory([{ id: 'a', provider: 'claude' }, { id: 'b', provider: 'chatgpt' }, { id: 'op', provider: 'operator' }])) && demo.length > 60 && demo.every((r) => r.src === 'history' && r.ts < Date.now() - 86_400_000 && r.accountId !== 'op') && demo.some((r) => !priceFor(r.model)))
    // Each parallel worker starts with an empty ledger. Record a real demo turn in our own
    // hub so that these assertions are independent of which sections ran before this one.
    const { hub, dataDir } = await c.freshHub('spend-turn')
    try {
      const lead = hub.lead()!
      // Use a model in the price table. Other demo models may only have a token count.
      lead.model = 'fable'
      const leadId = lead.id
      const chat = hub.createChat({ cwd: c.work })
      hub.send({ chatId: chat.id, to: leadId, text: 'Describe this project.', mode: 'quick' })
      await until('a scripted turn in the spend ledger', () => hub.usageLedger(7).some((x) => x.accountId === leadId))
      const r = hub.spend.report()
      check('demo: the scripted team’s spend report has recorded turns and earlier history, in dollars at list prices', r.history.state === 'done' && r.allTime.turns > 0 && r.allTime.historyUsd > 0 && r.allTime.usd > r.allTime.historyUsd && r.allTime.unpricedTokens > 0, JSON.stringify([r.history.state, r.allTime.turns, r.allTime.historyUsd, r.allTime.usd, hub.usageLedger(7).map((x) => x.model)]))
      check('demo: every account of the team is there, agents folded into the account they ran on', r.accounts.length >= hub.accounts.accounts.filter((a) => a.provider === 'claude' || a.provider === 'chatgpt').length && r.accounts.every((a) => !hub.accounts.get(a.id)?.spawned))
      check('demo: the ChatGPT teammate’s turns have a price now', r.accounts.some((a) => a.provider === 'chatgpt' && a.usd > 0))
      const last = hub.usageLedger(7).filter((x) => x.accountId === leadId).pop()
      check('demo: a recorded turn says which provider it ran on and how many steps it took', !!last && last.provider === 'claude' && last.steps === 4, JSON.stringify(last && [last.provider, last.steps]))
      check('demo: the demo team never reads anyone’s session files', !fs.existsSync(path.join(dataDir, 'usage-history.json')) && hub.spend.history('read').state === 'done')
      check('demo: seven days and everything are different ranges of the same report', hub.spend.report({ days: 7 }).perDay.length === 7 && r.perDay.length > 30 && r.perMonth.length >= 2)
    } finally {
      await hub.dispose()
    }
  }
  fs.rmSync(home, { recursive: true, force: true })
}
