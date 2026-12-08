import type { Ctx } from './ctx'
import { CLAUDE_RESETS_PAGE, claudeResets, dayWords, expiryWords, resetWorth, resetsForRoster, resetsFromCodex, resetsLine, soonestExpiry } from '../../src/shared/resets'
import type { AccountResets } from '../../src/shared/types'

const DAY = 86_400_000

// Limit resets an account holds: read from what ChatGPT reports, worded, and kept with the allowance.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c

  // The answer a real ChatGPT Plus account gave (ids shortened), the day it was checked.
  const real = {
    availableCount: 1,
    credits: [{ id: 'RateLimitResetCredit_x', resetType: 'codexRateLimits', status: 'available', grantedAt: 1795668364, expiresAt: 1798260364, title: 'Full reset (Weekly + 5 hr)', description: "Thanks for using Codex! You've been granted one free rate limit reset." }],
  }
  const NOW = 1798260364 * 1000 - 17 * DAY + 3_600_000
  const r = resetsFromCodex(real, NOW) as AccountResets
  same('resets: a real ChatGPT answer is read as one reset with its title and expiry', [r.state, r.total, r.items.length, r.items[0].label, r.items[0].count, r.items[0].expiresAt], ['listed', 1, 1, 'Full reset (Weekly + 5 hr)', 1, 1798260364 * 1000])
  check('resets: it reads as "1 reset, expires <day> (in 17 days)"', resetsLine(r, NOW) === `1 reset, expires ${dayWords(1798260364 * 1000)} (in 17 days)`, resetsLine(r, NOW))
  same('resets: an expiry is worded by days', [expiryWords(NOW + 1, NOW + 1 - 1), expiryWords(NOW + DAY, NOW), expiryWords(NOW + 5 * DAY, NOW), expiryWords(NOW - 1, NOW)], ['tomorrow', 'tomorrow', 'in 5 days', 'today'])
  same('resets: the soonest expiry', soonestExpiry(r), 1798260364 * 1000)

  // What is left out, and what is not claimed.
  same('resets: a credit that has expired is not counted', resetsFromCodex(real, 1798260364 * 1000 + 1)?.total, 0)
  same('resets: a credit that is not available (used, or being used) is not counted', resetsFromCodex({ availableCount: 0, credits: [{ ...real.credits[0], status: 'redeemed' }] }, NOW)?.total, 0)
  same('resets: none held is "none", not unknown', [resetsFromCodex({ availableCount: 0, credits: [] }, NOW)?.state, resetsLine(resetsFromCodex({ availableCount: 0, credits: [] }, NOW), NOW)], ['listed', 'none'])
  same('resets: no answer, a broken answer and an old runtime claim nothing', [resetsFromCodex(undefined), resetsFromCodex(null), resetsFromCodex('x'), resetsFromCodex({}), resetsFromCodex({ availableCount: 'two' })], [undefined, undefined, undefined, undefined, undefined])
  same('resets: only the count is known (no rows) and it is kept', [resetsFromCodex({ availableCount: 2, credits: null }, NOW)?.total, resetsFromCodex({ availableCount: 2, credits: null }, NOW)?.items.length], [2, 0])
  same('resets: a capped list (3 counted, 2 shown) still counts 3', resetsFromCodex({ availableCount: 3, credits: [real.credits[0], { ...real.credits[0], id: 'b', title: 'Other' }] }, NOW)?.total, 3)
  const two = resetsFromCodex({ availableCount: 3, credits: [{ ...real.credits[0], expiresAt: 1798260364 + 5 * 86400 }, real.credits[0], { ...real.credits[0], id: 'c' }] }, NOW) as AccountResets
  same('resets: the same kind with the same expiry is one row of 2, earliest first', [two.items.map((i) => i.count), two.total, two.items[0].expiresAt && two.items[0].expiresAt < (two.items[1].expiresAt as number)], [[2, 1], 3, true])
  same('resets: a credit with no title is "Reset", one with no expiry does not expire', [resetsFromCodex({ availableCount: 1, credits: [{ status: 'available', expiresAt: null }] }, NOW)?.items[0]], [{ label: 'Reset', count: 1, expiresAt: null }])
  check('resets: one that does not expire says so', resetsLine(resetsFromCodex({ availableCount: 1, credits: [{ status: 'available', expiresAt: null }] }, NOW), NOW) === '1 reset, no expiry')

  // Claude: not reported to apps like this one, and the person is sent where they are listed.
  const cl = claudeResets()
  same('resets: Claude is "not reported", with the page to look at', [cl.state, cl.total, cl.where], ['not-reported', 0, CLAUDE_RESETS_PAGE])
  check('resets: that page is Claude\'s own usage settings', CLAUDE_RESETS_PAGE === 'https://claude.ai/settings/usage')
  same('resets: the lead is told of resets held, and of nothing else', [resetsForRoster(cl), resetsForRoster(undefined), resetsForRoster(resetsFromCodex({ availableCount: 0, credits: [] }, NOW))], ['', '', ''])
  check('resets: the roster line says it is the person\'s to use', resetsForRoster(r, NOW).includes('to use when the person chooses') && resetsForRoster(r, NOW).startsWith('1 reset, expires'), resetsForRoster(r, NOW))

  // OpenAI: a reset can be used only while an allowance it covers has less than 80% left (more than 20% used).
  const win = (utilization: number) => ({ utilization, resetsAt: NOW + 3 * DAY })
  same('resets: with the week 80% used a reset is worth using', resetWorth({ weekly: win(0.8) }, NOW), 'now')
  same('resets: with the session used and the week not, one window is enough', resetWorth({ session: win(0.5), weekly: win(0.01) }, NOW), 'now')
  same('resets: at 1% used it is not needed yet', resetWorth({ weekly: win(0.01) }, NOW), 'not-yet')
  same('resets: exactly 20% used is not enough (80% left is not less than 80%)', resetWorth({ weekly: win(0.2) }, NOW), 'not-yet')
  same('resets: a window that has already refilled does not count', resetWorth({ weekly: { utilization: 0.9, resetsAt: NOW - 1 } }, NOW), 'unknown')
  same('resets: with no window known, nothing is said', resetWorth(undefined, NOW), 'unknown')

  // In the app: Claude accounts are marked not reported, ChatGPT's are kept when the windows are re-read.
  const accts = c.hub.accounts
  const claude = accts.accounts.find((a) => a.provider === 'claude' && accts.usage.has(a.id))
  const gpt = accts.accounts.find((a) => a.provider === 'chatgpt' && accts.usage.has(a.id))
  check('resets: a Claude account is marked as not reported', !!claude && accts.usage.get(claude.id)?.resets?.state === 'not-reported', JSON.stringify(claude && accts.usage.get(claude.id)?.resets))
  check('resets: the demo ChatGPT account holds one reset', !!gpt && accts.usage.get(gpt.id)?.resets?.total === 1, JSON.stringify(gpt && accts.usage.get(gpt.id)?.resets))
  if (gpt) {
    accts.setUsage(gpt.id, { session: { utilization: 0.33, resetsAt: Date.now() + 3_600_000 } })
    check('resets: re-reading only the windows keeps the resets', accts.usage.get(gpt.id)?.resets?.total === 1 && accts.usage.get(gpt.id)?.session?.utilization === 0.33)
    accts.setUsage(gpt.id, { resets: { state: 'listed', items: [], total: 0 } })
    check('resets: a re-read that says none replaces what was held', accts.usage.get(gpt.id)?.resets?.total === 0 && accts.usage.get(gpt.id)?.session?.utilization === 0.33)
  }
  const brief = c.hub.accounts.usage.get(gpt?.id || '')
  check('resets: usage with resets is what the window is sent', brief === undefined || 'resets' in brief)
}
