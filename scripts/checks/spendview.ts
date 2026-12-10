import type { Ctx } from './ctx'
import type { SpendReport } from '../../src/shared/spend-types'
import { bars, host, perMillion, plansSentence, priceLine, ratio, tokens, usd } from '../../src/renderer/src/components/usage/spendModel'

// The Spend page's words and figures (src/renderer/src/components/usage/spendModel.ts). The sums are
// investors' (src/shared/spend.ts) and have their own checks; these hold what the window says about them.
export default async function spendChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  same('spend window: dollars read calmly', [usd(0), usd(0.004), usd(0.42), usd(12.4), usd(25), usd(123.456), usd(1234.5)], ['$0', 'under $0.01', '$0.42', '$12.40', '$25', '$123', '$1,235'])
  same('spend window: tokens are short', [tokens(0), tokens(789), tokens(56_400), tokens(3_400_000), tokens(12_000_000), tokens(1_200_000_000)], ['0', '789', '56k', '3.4M', '12M', '1.2B'])
  same('spend window: prices per million', [perMillion(0.2), perMillion(15), perMillion(0.01), perMillion(2.5), perMillion(undefined)], ['$0.20', '$15', '$0.01', '$2.50', '—'])
  same('spend window: the plans-vs-API ratio', [ratio(1860, 420), ratio(5000, 400), ratio(0, 100), ratio(100, 0), ratio(100, null)], ['4.4×', '13×', null, null, null])
  same('spend window: a price in one line', priceLine({ label: 'Claude Opus 5.5', input: 4, cacheWrite: 5, cacheWriteLong: 8, cacheRead: 0.2, output: 20, source: 'https://platform.claude.com/docs/en/about-claude/pricing', read: '2026-12-10' }), 'in $4 · cache write $5 (1 h $8) · cache read $0.20 · out $20 per million tokens')
  same('spend window: a source is named by its site', host('https://www.example.com/pricing'), 'example.com')

  const base = { tokens: { input: 0, cacheWrite: 0, cacheWriteLong: 0, cacheRead: 0, output: 0, reasoning: 0 }, tokenCount: 0, usd: 0, unpricedTokens: 0, turns: 0, requests: 0, historyUsd: 0, historyTokens: 0, sdkUsd: null, sdkListUsd: null }
  const report = (plans: Partial<SpendReport['plans']>): SpendReport =>
    ({
      plans: { monthlyUsd: 420, unknown: [], thisMonthApiUsd: 600, projectedApiUsd: 1860, lastMonthApiUsd: null, months: 1, paidUsd: 420, apiUsd: 1860, savedUsd: 1440, ...plans },
      perDay: [{ day: new Date(2026, 11, 14).getTime(), usd: 2, tokenCount: 10, historyUsd: 0, byProvider: { claude: 2, chatgpt: 0, other: 0 }, byAccount: { a: 2 } }],
      perWeek: [{ ...base, start: new Date(2026, 11, 7).getTime(), label: 'Week of 7 Dec', usd: 5, historyUsd: 1 }],
      perMonth: [{ ...base, start: new Date(2026, 11, 1).getTime(), label: 'Dec 2026', usd: 9, historyUsd: 2 }],
    }) as unknown as SpendReport
  const s = plansSentence(report({}))
  check('spend window: the top sentence compares the plans with the month at this pace', s.plans === '$420 a month' && s.api === '$1,860 this month at this pace' && s.ratio === '4.4×' && s.unknown === null, JSON.stringify(s))
  const early = plansSentence(report({ projectedApiUsd: null, unknown: ['Harbor Audio Pro'] }))
  check('spend window: before a projection it says "so far", and names an account with no plan price', early.api === '$600 this month so far' && early.unknown === 'Harbor Audio Pro has no plan price yet', JSON.stringify(early))
  check('spend window: no plans known means no ratio, never a made-up one', plansSentence(report({ monthlyUsd: 0, unknown: ['A', 'B'] })).ratio === null && plansSentence(report({ monthlyUsd: 0, unknown: ['A', 'B'] })).unknown === '2 accounts have no plan price yet')
  const w = bars(report({}), 'week')
  check('spend window: week and month bars keep the history part', w[0].label === '7 Dec' && w[0].historyUsd === 1 && bars(report({}), 'month')[0].label === 'Dec 2026' && bars(report({}), 'day')[0].byAccount?.a === 2)
}
