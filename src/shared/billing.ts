// Who pays for a turn, as far as the app can know, and the words for every dollar figure.
// The dollars themselves are always estimates at API prices (usage.ts, prices.ts); on a plan they
// are what the work would have cost, not a bill. How a turn was paid is written down when it ends
// (TurnUsage.paid). What nobody told the app stays "not known": it never says free or not charged.
import { LOW_AT } from './failover'
import type { Account, AccountUsage } from './types'
import { money, usageLine, type Paid, type TurnUsage, type UsageTotal } from './usage'

/** How an account's sign-in pays: with a plan, or by use through the API. Absent: not told. */
export type Pays = 'plan' | 'api'

const CLOUD = new Set(['bedrock', 'vertex', 'foundry', 'anthropicAws', 'anthropicGoogleCloud', 'mantle'])

/** From what Claude Code says of its own sign-in (`auth status`, the SDK's AccountInfo). */
export function claudePays(a: { subscriptionType?: string | null; apiKeySource?: string | null; apiProvider?: string | null } | null | undefined): Pays | undefined {
  if (!a) return undefined
  if (a.apiProvider && CLOUD.has(a.apiProvider)) return 'api'
  // A company's gateway: only the company knows who pays there.
  if (a.apiProvider === 'gateway') return undefined
  if (a.apiKeySource && a.apiKeySource !== 'none' && a.apiKeySource !== 'oauth') return 'api'
  return a.subscriptionType ? 'plan' : undefined
}

/** From the type of account the ChatGPT runtime is signed in with (`account/read`). */
export const codexPays = (type: string | null | undefined): Pays | undefined => (type === 'chatgpt' ? 'plan' : type === 'apiKey' || type === 'amazonBedrock' ? 'api' : undefined)

/** Whether a ChatGPT account holds credits that pay once its allowance is used (`rateLimits.credits`). Absent: not said. */
export const codexCredits = (c: { hasCredits?: boolean; unlimited?: boolean } | null | undefined): boolean | undefined => (c ? !!(c.hasCredits || c.unlimited) : undefined)

/** Past this share an allowance may run out inside the turn, and credits or extra usage may have taken over. */
const NEARLY_OUT = 0.98

/**
 * How one turn was paid. The provider's own word on the turn wins (extra usage). On a plan whose
 * allowance is used up the app cannot tell what paid, so it says nothing.
 */
export function paidBy(turn: TurnUsage, pays: Pays | undefined, usage: AccountUsage | undefined, model: string | undefined, now = Date.now(), provider?: Account['provider']): Paid | undefined {
  if (turn.paid) return turn.paid
  if (pays !== 'plan') return pays
  const at = (w: { utilization: number; resetsAt: number | null } | undefined, line: number): boolean => !!w && w.utilization >= line && (!w.resetsAt || w.resetsAt > now)
  // ChatGPT credits take over without a word, and the allowance was read before the turn. Unless it was read
  // that the account holds none, running low is already too close to call, and no reading says nothing.
  if (provider === 'chatgpt' && usage?.credits !== false && (!(usage?.session || usage?.weekly) || at(usage.session, LOW_AT.session) || at(usage.weekly, LOW_AT.weekly))) return undefined
  const out = (w: { utilization: number; resetsAt: number | null } | undefined): boolean => at(w, NEARLY_OUT)
  const mine = (usage?.scoped || []).filter((s) => (model || '').toLowerCase().includes(s.label.toLowerCase()))
  return out(usage?.session) || out(usage?.weekly) || mine.some(out) ? undefined : 'plan'
}

/** A total split by how it was paid; `unknown` is what nobody told the app. Only the parts there are. */
export function costParts(t: UsageTotal): { paid: Paid | 'unknown'; usd: number; turns: number }[] {
  const parts = (['plan', 'extra', 'api'] as const).flatMap((paid) => (t.paid?.[paid] ? [{ paid, ...t.paid[paid] }] : []))
  const turns = t.turns - parts.reduce((n, p) => n + p.turns, 0)
  const usd = Math.round((t.usd - parts.reduce((n, p) => n + p.usd, 0)) * 1e6) / 1e6
  return [...parts, ...(turns > 0 ? [{ paid: 'unknown' as const, usd: Math.max(0, usd), turns }] : [])]
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

function partWords(p: { paid: Paid | 'unknown'; usd: number }, whose: string): string {
  const $ = money(p.usd)
  if (p.paid === 'plan') return p.usd > 0 ? `covered by ${whose} plan (about ${$} at API prices)` : `covered by ${whose} plan (no dollar figure given)`
  if (p.paid === 'extra') return p.usd > 0 ? `up to ${$} of extra usage beyond ${whose} plan` : `extra usage beyond ${whose} plan (no amount given)`
  if (p.paid === 'api') return p.usd > 0 ? `about ${$} charged to ${whose} API account` : `charged to ${whose} API account (no amount given)`
  return p.usd > 0 ? `about ${$} at API prices, billing not known` : 'no dollar figure, billing not known'
}

/**
 * What a total cost, and which kind of figure that is: "Covered by your plan (about $0.42 at API
 * prices)", "About $1.20 charged to your API account", "About $0.42 at API prices, billing not known".
 */
export function costLine(t: UsageTotal | undefined, whose = 'your'): string {
  if (!t?.turns) return ''
  const parts = costParts(t)
  const words = parts.map((p) => partWords(p, whose))
  const priced = parts.reduce((n, p) => n + (p.usd > 0 ? 1 : 0), 0)
  // Turns without a figure inside a part that has one: said, or the figure would look complete.
  const missing = t.unpriced && priced ? `, ${t.unpriced} ${t.unpriced === 1 ? 'turn' : 'turns'} without a dollar figure` : ''
  return cap(words.join('; ') + missing)
}

/** What a task used, for the lead's report: it repeats these words to the person, so they say whose bill it is, if any. */
export const usedLine = (t: UsageTotal | undefined): string => (t?.turns ? `${usageLine(t)}. Cost estimate, not a bill: ${costLine(t, 'the user’s')}` : '')

/** The same in a few words, for a sentence that already has the figure: "covered by your plan". */
export function paidWords(t: UsageTotal | undefined): string {
  const kinds = t?.turns ? costParts(t).map((p) => p.paid) : []
  if (!kinds.length) return ''
  if (kinds.length > 1) return kinds.includes('api') || kinds.includes('extra') ? 'part of it charged' : 'billing partly not known'
  return { plan: 'covered by your plan', extra: 'extra usage beyond your plan', api: 'charged to your API account', unknown: 'billing not known' }[kinds[0]]
}

/** A figure for a narrow column: the amount, and what kind of amount it is. */
export function costFigure(t: UsageTotal): { amount: string; kind: string } {
  const words = paidWords(t)
  return { amount: t.usd > 0 ? `${costParts(t).every((p) => p.paid === 'api') ? 'about ' : ''}${money(t.usd)}` : 'No figure', kind: words }
}

/** How the work of a period was paid, as each turn recorded it (the spend page): dollars at list price. */
export interface PaidSplit {
  plan: number
  extra: number
  api: number
  /** The part of `plan` and `api` read from session files: it rests only on how the account signs in today. */
  today?: { plan: number; api: number }
}

/** The first thing the spend page says: these dollars are an estimate, and how much of them was charged as far as the app knows. */
export function splitWords(total: number, s: PaidSplit | undefined, usd: (v: number) => string): string {
  const { plan, extra, api, today } = s || { plan: 0, extra: 0, api: 0 }
  const unknown = Math.max(0, total - plan - extra - api)
  // Session files do not say who paid: for those only today's sign-in can be told, and as that.
  const planNow = Math.min(plan, today?.plan || 0), apiNow = Math.min(api, today?.api || 0)
  const some = (v: number): boolean => v >= 0.005
  if (!some(total)) return ''
  // One group for each way of paying. Where part of a group was recorded as it ran and part is only
  // told by today's sign-in, it is said once, with a word at the end on how that part was told: two
  // near-equal sentences about plans cannot be read apart.
  const both = (all: number, now: number): boolean => some(now) && some(all - now)
  const judged = both(plan, planNow) || both(api, apiNow)
  const kinds = [
    { v: some(plan - planNow) ? plan : 0, all: 'All of this ran on accounts with a plan. The dollars show what the same work would cost at API prices.', part: (d: string) => `${d} ran on accounts with a plan` },
    { v: some(plan - planNow) ? 0 : planNow, all: 'All of this ran on accounts that are on a plan now. The dollars show what the same work would cost at API prices.', part: (d: string) => `${d} ran on accounts that are on a plan now` },
    { v: extra, part: (d: string) => `up to ${d} was extra usage beyond a plan` },
    { v: some(api - apiNow) ? api : 0, all: 'All of this ran on API accounts, which charge by use.', part: (d: string) => `about ${d} was charged to an API account` },
    { v: some(api - apiNow) ? 0 : apiNow, all: 'All of this ran on accounts that are charged by use now.', part: (d: string) => `about ${d} ran on accounts that are charged by use now` },
    { v: unknown, all: 'The app was not told who pays for this work.', part: (d: string) => `for ${d} the app was not told who pays` },
  ].filter((k) => some(k.v))
  const how = judged ? ' Older work is counted by how each account is signed in today.' : ''
  const only = kinds[0]
  if (kinds.length === 1 && only?.all) return only.all + how
  const parts = kinds.map((k) => k.part(usd(k.v)))
  return `Of ${usd(total)}, ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.${how}`
}
