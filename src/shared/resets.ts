// Limit resets: what an account holds that restores its allowance when the person chooses (apart from the
// refill the clock brings). Pure reading and wording, so the window, the roster the lead reads and the checks
// all use the same code.
//
// Where they come from (checked 2026-12-08):
//  - ChatGPT: the runtime's own app server returns `rateLimitResetCredits` beside the allowance
//    (account/rateLimits/read): a count and, per credit, a title and an expiry. OpenAI's help page
//    "How resets work in Codex": a reset can be used only while at least one allowance it covers has
//    less than 80% left.
//  - Claude: the usage endpoint answers a reset question (`cedar_ember`) for a client like this one with
//    `eligible: false, ineligible_reason: "surface"` and no list, and Anthropic's help page says the Reset
//    button is not offered in Claude Code. So Claude's resets cannot be read here; they are listed at
//    claude.ai/settings/usage (Limit resets). The window says so instead of showing nothing.

import type { AccountResets, AccountUsage, LimitReset } from './types'

export const CLAUDE_RESETS_PAGE = 'https://claude.ai/settings/usage'

/** A Claude account: its resets are not reported to this app. */
export function claudeResets(): AccountResets {
  return { state: 'not-reported', items: [], total: 0, where: CLAUDE_RESETS_PAGE }
}

interface RawCredit {
  title?: string | null
  expiresAt?: number | null
  status?: string
  resetType?: string
}

/**
 * `rateLimitResetCredits` from the ChatGPT runtime. undefined when the runtime did not answer (an older runtime,
 * or none): nothing is claimed either way. A credit that is not available, or has expired, is left out.
 */
export function resetsFromCodex(raw: unknown, now = Date.now()): AccountResets | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as { availableCount?: unknown; credits?: unknown }
  const count = typeof r.availableCount === 'number' && Number.isFinite(r.availableCount) ? Math.max(0, Math.floor(r.availableCount)) : undefined
  const credits = Array.isArray(r.credits) ? (r.credits as RawCredit[]) : null
  if (count === undefined && !credits) return undefined
  const groups = new Map<string, LimitReset>()
  let rows = 0
  for (const c of credits || []) {
    if (!c || typeof c !== 'object') continue
    if (c.status !== undefined && c.status !== 'available') continue
    rows++
    const expiresAt = typeof c.expiresAt === 'number' && Number.isFinite(c.expiresAt) ? c.expiresAt * 1000 : null
    if (expiresAt !== null && expiresAt <= now) continue
    const label = (typeof c.title === 'string' && c.title.trim()) || 'Reset'
    const key = `${label}|${expiresAt ?? ''}`
    const g = groups.get(key)
    if (g) g.count++
    else groups.set(key, { label, count: 1, expiresAt })
  }
  const items = [...groups.values()].sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))
  const listed = items.reduce((t, i) => t + i.count, 0)
  // The list may be capped or withheld: resets the provider counted but did not list still count.
  const total = listed + (count === undefined ? 0 : Math.max(0, count - rows))
  return { state: 'listed', items, total }
}

const DAY = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "26 Dec", local time. */
export const dayWords = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** "in 17 days", "tomorrow", "today": how far off an expiry is. */
export function expiryWords(ms: number, now = Date.now()): string {
  const days = Math.ceil((ms - now) / DAY)
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

/** The earliest expiry among resets that expire, or null. */
export function soonestExpiry(r: AccountResets | undefined): number | null {
  const times = (r?.items || []).map((i) => i.expiresAt).filter((t): t is number => typeof t === 'number')
  return times.length ? Math.min(...times) : null
}

/** One line: "1 reset, expires 26 Dec (in 17 days)", "no resets", "resets are not reported to this app". */
export function resetsLine(r: AccountResets | undefined, now = Date.now()): string {
  if (!r) return ''
  if (r.state === 'not-reported') return 'not reported to apps like this one'
  if (!r.total) return 'none'
  const soon = soonestExpiry(r)
  const n = `${r.total} ${r.total === 1 ? 'reset' : 'resets'}`
  return soon === null ? `${n}, no expiry` : `${n}, ${r.items.length > 1 || r.total > 1 ? 'the first expires' : 'expires'} ${dayWords(soon)} (${expiryWords(soon, now)})`
}

/**
 * Whether a reset would do anything now. OpenAI: a reset can be used only while at least one allowance it covers
 * has less than 80% left, i.e. is more than 20% used. 'unknown' when no window is known.
 */
export function resetWorth(u: Pick<AccountUsage, 'session' | 'weekly'> | undefined, now = Date.now()): 'now' | 'not-yet' | 'unknown' {
  const wins = [u?.session, u?.weekly].filter((w) => w && (!w.resetsAt || w.resetsAt > now))
  if (!wins.length) return 'unknown'
  return wins.some((w) => (w?.utilization ?? 0) > 0.2) ? 'now' : 'not-yet'
}

/** For the roster the lead reads: "1 reset, expires 26 Dec (in 17 days)" or '' when there is nothing to say. */
export function resetsForRoster(r: AccountResets | undefined, now = Date.now()): string {
  if (!r || r.state !== 'listed' || !r.total) return ''
  return `${resetsLine(r, now)}, to use when the person chooses`
}
