import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { UsageLedger } from '../../src/main/ledger'
import { addDays, changeWords, costWords, dayStart, defaultDays, monthForecast, taskUsageLine, tokensOf, trimChat, usageReport, type LedgerRow } from '../../src/shared/usage-report'
import { emptyTotal } from '../../src/shared/usage'
import { usedLine } from '../../src/shared/billing'
import { taskEstimates } from '../../src/shared/usage-report'
import spendChecks from './spendview'

// Cost over time: the sums behind the usage page. All dates are local midnights, so the checks hold in any time zone.
const NOW = new Date(2026, 11, 15, 12, 0).getTime()
const at = (daysAgo: number, hour = 10): number => new Date(2026, 11, 15 - daysAgo, hour, 0).getTime()
const row = (daysAgo: number, account: string, usd: number | undefined, extra: Partial<LedgerRow> = {}): LedgerRow => ({
  ts: at(daysAgo),
  chatId: 'c1',
  chat: 'Launch',
  accountId: account,
  account: account.toUpperCase(),
  model: account === 'x' ? 'gpt-6-luna' : 'opus-5.5',
  usage: { input: 1000, cacheWrite: 0, cacheRead: 9000, output: 500, ...(usd === undefined ? {} : { usd }) },
  ...extra,
})
const cents = (v: number): number => Math.round(v * 100) / 100

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const rows: LedgerRow[] = [
    row(0, 'a', 1.0, { taskId: 't1', task: 'Build the page' }),
    row(0, 'a', 0.5, { taskId: 't1', task: 'Build the page' }),
    row(0, 'x', undefined, { taskId: 't2', task: 'Hero picture' }),
    row(1, 'b', 2.0, { taskId: 't3', task: 'Research' }),
    row(6, 'a', 0.25),
    row(7, 'a', 9.0),
    row(8, 'b', 4.0),
    row(20, 'a', 3.0),
    row(70, 'b', 5.0),
  ]
  const r7 = usageReport(rows, 7, NOW)
  same('usage: seven days are seven buckets, today last', [r7.perDay.length, r7.perDay[6].day === dayStart(NOW), r7.perDay[0].day === addDays(NOW, -6)], [7, true, true])
  same('usage: the cost of the week adds up (the day seven days ago is outside it)', cents(r7.total.usd), 3.75)
  same('usage: a turn with no price is counted as unpriced, never as $0', [r7.total.unpriced, r7.total.turns], [1, 5])
  same('usage: each day holds its own turns', [r7.perDay[6].total.turns, r7.perDay[6].total.usd, r7.perDay[5].total.usd, r7.perDay[4].total.turns], [3, 1.5, 2, 0])
  same('usage: a day is split by teammate', [r7.perDay[6].usdBy.a, r7.perDay[5].usdBy.b, r7.perDay[6].usdBy.x], [1.5, 2, undefined])
  same('usage: the same length of time before is kept for comparison', cents(r7.previous.usd), 13)
  same('usage: by teammate, most spent first', r7.byAccount.map((g) => `${g.key}:${g.total.usd}`), ['b:2', 'a:1.75', 'x:0'])
  same('usage: by model, with tokens-only models last and still listed', r7.byModel.map((g) => `${g.label}:${g.total.usd}:${g.total.unpriced}`), ['opus-5.5:3.75:0', 'gpt-6-luna:0:1'])
  same('usage: the dearest tasks first, a turn outside any task left out', r7.tasks.map((t) => `${t.taskId}:${t.total.usd}`), ['t3:2', 't1:1.5', 't2:0'])
  same('usage: a task keeps its chat and its name for the link', [r7.tasks[1].chatId, r7.tasks[1].label, r7.tasks[1].total.turns], ['c1', 'Build the page', 2])
  const r30 = usageReport(rows, 30, NOW)
  same('usage: thirty days takes in the older turns', [cents(r30.total.usd), r30.perDay.length], [19.75, 30])
  const r90 = usageReport(rows, 90, NOW)
  same('usage: ninety days takes in all of them', cents(r90.total.usd), 24.75)
  check('usage: tokens count input of every kind and output', tokensOf(r7.total) === 5 * 10500, String(tokensOf(r7.total)))
  const twins = usageReport(
    [
      row(0, 's1', 1.0, { account: 'Scout', chat: 'Launch plan' }),
      row(0, 's2', 0.5, { account: 'Scout', chat: 'Pricing page' }),
      row(0, 's3', 0.2, { account: 'Scout', chat: 'Pricing page' }),
      row(0, 'm', 0.1, { account: 'Main', chat: 'Launch plan' }),
    ],
    7,
    NOW,
  )
  same('usage: teammates who share a name are told apart by their chat, then by a number', twins.byAccount.map((g) => g.label), ['Scout · Launch plan', 'Scout · Pricing page', 'Scout · Pricing page 2', 'Main'])
  // A long chat name is cut for the legend at a word, and the whole name stays in `full`.
  const long = 'Plan a two-week launch for a new mobile app: pricing, onboarding and the store page'
  const longs = usageReport(
    [
      row(0, 's1', 1.0, { account: 'Scout', chat: long }),
      row(0, 's2', 0.5, { account: 'Scout', chat: 'Pricing page' }),
      row(0, 's3', 0.2, { account: 'Scout', chat: 'Two-week launch plan for the app store' }),
      row(0, 'm', 0.1, { account: 'Main', chat: long }),
    ],
    7,
    NOW,
  )
  same('usage: a long chat name is trimmed at a word in the legend', longs.byAccount.map((g) => g.label), ['Scout · Plan a two-week launch…', 'Scout · Pricing page', 'Scout · Two-week launch plan for…', 'Main'])
  check('usage: every legend entry stays short enough for one line', longs.byAccount.every((g) => g.label.length <= 'Scout · '.length + 25), longs.byAccount.map((g) => g.label.length).join(','))
  same('usage: the whole name is kept for tooltips and the list', longs.byAccount.map((g) => g.full), ['Scout · ' + long, undefined, 'Scout · Two-week launch plan for the app store', undefined])
  same('usage: trimming leaves short names alone and cuts a single long word where it stands', [trimChat('Pricing page'), trimChat('x'.repeat(40)), trimChat('Plan a two-week launch for, a new app')], ['Pricing page', 'x'.repeat(24) + '…', 'Plan a two-week launch…'])
  const same24 = usageReport(
    [
      row(0, 's1', 1.0, { account: 'Scout', chat: 'Plan a two-week launch for app one' }),
      row(0, 's2', 0.5, { account: 'Scout', chat: 'Plan a two-week launch for app two' }),
    ],
    7,
    NOW,
  )
  same('usage: names that are the same once trimmed are still told apart by a number', same24.byAccount.map((g) => g.label), ['Scout · Plan a two-week launch…', 'Scout · Plan a two-week launch… 2'])

  // The range the page opens on: 7 days for a ledger under a week old, otherwise 30.
  same('usage: a ledger under a week old opens on 7 days', [defaultDays([row(2, 'a', 1)], NOW), defaultDays([row(6, 'a', 1), row(0, 'a', 1)], NOW), defaultDays([], NOW)], [7, 7, 7])
  same('usage: a ledger a week or more old keeps the 30-day default', [defaultDays([row(8, 'a', 1), row(0, 'a', 1)], NOW), defaultDays(rows, NOW)], [30, 30])
  const none = usageReport([], 7, NOW)
  same('usage: a ledger with nothing in it is all zeros', [none.total.turns, none.tasks.length, none.perDay.length], [0, 0, 7])

  // The month: 15 December, noon, so 14.5 days have passed of 31. Turns up to 8 days back are in December; the one 20 days back is in November.
  const m = monthForecast(rows, null, NOW)
  same('usage: the month so far starts on the 1st', [m.daysInMonth, Math.round(m.elapsed * 10) / 10, cents(m.spent.usd)], [31, 14.5, 16.75])
  same('usage: the projection carries the month average to the end of the month', m.projected, cents((m.spent.usd / m.elapsed) * 31))
  same('usage: with no budget there is nothing to warn about', m.state, 'none')
  same('usage: in the first three days there is no projection (it would say nothing)', monthForecast(rows, 10, new Date(2026, 11, 2, 12, 0).getTime()).projected, null)
  const spent = m.spent.usd
  same('usage: spent past the budget is "over"', monthForecast(rows, spent - 1, NOW).state, 'over')
  same('usage: on pace to pass it is said before it happens', monthForecast(rows, spent + 1, NOW).state, 'pace')
  same('usage: a budget the pace stays under is "ok"', monthForecast(rows, Math.ceil(m.projected as number) + 1, NOW).state, 'ok')
  same('usage: 80% of the budget spent early in the month is "near"', monthForecast([row(0, 'a', 9.0)], 10, new Date(2026, 11, 1, 18, 0).getTime()).state, 'near')
  same('usage: a budget of 0 or less is no budget', [monthForecast(rows, 0, NOW).state, monthForecast(rows, -5, NOW).state, monthForecast(rows, null, NOW).budget], ['none', 'none', null])
  const other = monthForecast([row(70, 'a', 1.0)], 5, NOW)
  same('usage: an earlier month does not count in this one', [other.spent.turns, other.state], [0, 'ok'])

  // The words.
  const t = (x: Partial<ReturnType<typeof emptyTotal>>) => ({ ...emptyTotal(), ...x })
  same('usage: costs in words', [costWords(emptyTotal()), costWords(t({ turns: 2, usd: 1.2 })), costWords(t({ turns: 2, usd: 1.2, unpriced: 1 })), costWords(t({ turns: 2, unpriced: 2 })), costWords(t({ turns: 1 }))], ['$0', '$1.20', '$1.20 + 1 unpriced', 'unpriced', '$0'])
  same('usage: the line for a task labels dollar estimates', taskUsageLine(t({ turns: 3, input: 1000, cacheWrite: 4000, cacheRead: 36000, output: 2000, usd: 0.42 })), '3 turns, 41k in (88% cached), 2k out · About $0.42 at API prices, billing not known')
  const amounts = taskEstimates([
    row(0, 'a', 2.13, { taskId: 't1', provider: 'claude' }),
    row(0, 'helper', 0.12, { taskId: 't1', provider: 'claude', base: 'a' }),
    row(0, 'x', undefined, { taskId: 't1', provider: 'chatgpt' }),
    row(0, 'ignore', 0.24, { taskId: 't1', chatId: 'other' }),
    row(0, 'ignore', 0.32, { taskId: 't1', src: 'history' }),
    row(0, 'ignore', 0.35, { taskId: 't2' }),
  ], 'c1', 't1', [{ id: 'a', name: 'North' }])
  same('usage: handoff includes the first sign-in and the second, combining helpers, never another chat or account history', amounts.map(g => [g.label,g.total.turns,g.total.usd,g.total.unpriced]), [['North · Claude · opus-5.5',2,2.25,0],['X · ChatGPT · gpt-6-luna',1,0,1]])
  check('usage: cost in a team report is explicitly an estimate, never proof of a debit', usedLine(amounts[0].total).endsWith('Cost estimate, not a bill: About $2.25 at API prices, billing not known'))
  same('usage: a task that ran only on Codex says there is no figure, not $0', taskUsageLine(t({ turns: 1, input: 1000, output: 100, unpriced: 1 })), '1 turn, 1k in (0% cached), 100 out · No dollar figure, billing not known')
  same('usage: a task with no turns has no line', taskUsageLine(undefined), '')
  same('usage: up or down on the period before', [changeWords(15, 10), changeWords(5, 10), changeWords(10, 10), changeWords(3, 0)], [{ text: '+50% on the period before', up: true }, { text: '-50% on the period before', up: false }, { text: 'same as before', up: false }, null])

  // The ledger file: appended per turn, read back, tolerant of a half line, and bounded by age.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-ledger-'))
  const ledger = new UsageLedger(dir)
  ledger.add(row(0, 'a', 1.0, { ts: Date.now() }))
  ledger.add(row(0, 'b', 2.0, { ts: Date.now() - 200 * 86_400_000 }))
  fs.appendFileSync(path.join(dir, 'usage.jsonl'), '{"ts": 1, "usage": {"inp')
  same('usage ledger: a turn is read back, a half line from a crash is skipped', [ledger.read(90).length, ledger.read(90)[0].accountId], [1, 'a'])
  same('usage ledger: the days asked for bound what is read', [ledger.read(30).length, ledger.read(400).length], [1, 2])
  same('usage ledger: no file, no rows', new UsageLedger(path.join(dir, 'none')).read(), [])

  // And through the app: the scripted team's turns are in the ledger, and they add up to what the chats and tasks hold.
  // By itself, or beside other sections in another process, there are no turns yet: the scripted team does a piece of work first.
  if (!c.hub.usageLedger(7).some((r) => r.taskId)) {
    const chat = c.hub.createChat({ cwd: c.work })
    c.hub.send({ chatId: chat.id, to: c.leadId, text: 'Add a pricing page' })
    await c.until('the scripted team is done', () => c.hub.usageLedger(7).some((r) => r.taskId) && c.idle(chat) && c.hub.tasksOf(chat.id).every((t) => t.status !== 'running' && t.status !== 'queued'), 120_000)
  }
  const rowsNow = c.hub.usageLedger(7)
  const chatsUsd = [...c.hub.chats.values()].reduce((t, ch) => t + (ch.usage?.usd || 0), 0)
  // The ledger is history: it keeps the turns of chats that were deleted since (other checks delete
  // theirs), so the sum is taken over the chats that are still there.
  const ledgerUsd = rowsNow.filter((r) => c.hub.chats.has(r.chatId)).reduce((t, r) => t + (r.usage.usd || 0), 0)
  check('usage ledger: the app records each turn it counts', rowsNow.length > 0 && rowsNow.every((r) => r.chatId && r.accountId && r.account && r.ts > Date.now() - 86_400_000 * 2), String(rowsNow.length))
  check('usage ledger: it adds up to what the chats hold', Math.abs(ledgerUsd - chatsUsd) < 0.0001 && chatsUsd > 0, `${ledgerUsd} vs ${chatsUsd}`)
  check('usage ledger: turns of a task carry the task and its title', rowsNow.some((r) => r.taskId && r.task), JSON.stringify(rowsNow.slice(0, 2)))

  // The Spend page (scripts/checks/spendview.ts).
  await spendChecks(c)
}
