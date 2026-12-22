// What a turn, a task and a chat used: tokens by kind and the provider's own cost estimate.
// Nothing here guesses a price. Claude's Agent SDK reports a cost estimate at API list prices
// (also on a plan, where it is what the work would have cost on the API); Codex reports tokens
// only, so its turns count as unpriced. The split by kind matters because a cache read costs a
// tenth of fresh input or less, and a cache write costs more than fresh input (Anthropic's prompt
// caching docs): the same token count can cost very different amounts.

/** One turn, as the provider reported it. */
export interface TurnUsage {
  /** Fresh input tokens: neither read from nor written to the prompt cache. */
  input: number
  /** Input tokens written to the prompt cache this turn. */
  cacheWrite: number
  /** Input tokens read from the prompt cache this turn. */
  cacheRead: number
  output: number
  /** The provider's cost estimate for this turn in US dollars, at API prices. Absent when it gives none. */
  usd?: number
  /** How many of the `cacheWrite` tokens were written for the long time (Claude: 1 hour), when the provider says. They cost more. */
  cacheWrite1h?: number
  /** How many of the `output` tokens were reasoning (thinking), when the provider says. Billed as output. */
  reasoning?: number
  /** How the turn was paid, as far as the app was told (src/shared/billing.ts). Absent: not known. */
  paid?: Paid
}

/** On a plan's allowance, on extra usage beyond it, or by use through an API account. */
export type Paid = 'plan' | 'extra' | 'api'


/** Turns added up, for a task or a chat. */
export interface UsageTotal {
  turns: number
  input: number
  cacheWrite: number
  cacheRead: number
  output: number
  /** The sum of the turns that had a cost. */
  usd: number
  /** Turns that had tokens but no cost (Codex, or a turn whose cost could not be told apart from earlier ones). */
  unpriced: number
  /** The turns whose way of paying is known, by that way. The rest is not known. */
  paid?: Partial<Record<Paid, { turns: number; usd: number }>>
}

export const emptyTotal = (): UsageTotal => ({ turns: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, usd: 0, unpriced: 0 })

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** A total with one more turn in it. Never mutates `total`. */
export function addUsage(total: UsageTotal | undefined, turn: TurnUsage | undefined): UsageTotal {
  const t = { ...emptyTotal(), ...(total || {}) }
  if (!turn) return t
  t.turns += 1
  t.input += n(turn.input)
  t.cacheWrite += n(turn.cacheWrite)
  t.cacheRead += n(turn.cacheRead)
  t.output += n(turn.output)
  if (typeof turn.usd === 'number' && Number.isFinite(turn.usd) && turn.usd >= 0) t.usd = Math.round((t.usd + turn.usd) * 1e6) / 1e6
  else t.unpriced += 1
  if (turn.paid) {
    const was = t.paid?.[turn.paid]
    t.paid = { ...t.paid, [turn.paid]: { turns: (was?.turns || 0) + 1, usd: Math.round(((was?.usd || 0) + n(turn.usd)) * 1e6) / 1e6 } }
  }
  return t
}

const KINDS = ['input', 'cacheWrite', 'cacheRead', 'output', 'cacheWrite1h', 'reasoning'] as const

/**
 * A turn's own usage from a provider that reports a conversation's RUNNING TOTAL with each turn
 * (Codex does: its numbers only ever grow from one turn to the next), given the total kept from the
 * turn before. `base` undefined means that total is not known (a conversation from before this was
 * kept): the turn's share cannot be told, so nothing is answered. A total that went down in any kind
 * is a conversation that started over, and is then the turn's own.
 */
export function usageDelta(total: TurnUsage, base: TurnUsage | undefined): TurnUsage | undefined {
  if (!base) return undefined
  const v = (u: TurnUsage, k: (typeof KINDS)[number]): number => n(u[k])
  if (KINDS.some((k) => v(total, k) < v(base, k))) return { ...total }
  const out: TurnUsage = { input: v(total, 'input') - v(base, 'input'), cacheWrite: v(total, 'cacheWrite') - v(base, 'cacheWrite'), cacheRead: v(total, 'cacheRead') - v(base, 'cacheRead'), output: v(total, 'output') - v(base, 'output') }
  const long = v(total, 'cacheWrite1h') - v(base, 'cacheWrite1h')
  const reasoning = v(total, 'reasoning') - v(base, 'reasoning')
  if (long > 0) out.cacheWrite1h = long
  if (reasoning > 0) out.reasoning = reasoning
  return out
}

/** All input tokens, wherever they were served from. */

export const inputOf = (u: Pick<TurnUsage, 'input' | 'cacheWrite' | 'cacheRead'>): number => n(u.input) + n(u.cacheWrite) + n(u.cacheRead)

/** The share of input that came from the cache, 0 to 1, or null with no input. */
export function cacheShare(u: Pick<TurnUsage, 'input' | 'cacheWrite' | 'cacheRead'>): number | null {
  const all = inputOf(u)
  return all ? n(u.cacheRead) / all : null
}

const k = (v: number): string => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)))

/** Money as people read it: $0.004, $0.42, $12.30. */
export function money(usd: number): string {
  if (usd <= 0) return '$0'
  if (usd < 0.01) return `$${usd.toFixed(3)}`
  return `$${usd.toFixed(2)}`
}

/** The tokens of a total: "3 turns, 41k in (88% cached), 2k out". What it cost is said by billing.ts. */
export function usageLine(t: UsageTotal | undefined): string {
  if (!t || !t.turns) return ''
  const share = cacheShare(t)
  return [`${t.turns} ${t.turns === 1 ? 'turn' : 'turns'}`, `${k(inputOf(t))} in${share !== null && inputOf(t) ? ` (${Math.round(share * 100)}% cached)` : ''}`, `${k(t.output)} out`].join(', ')
}

/**
 * Claude's SDK reports cost as a running total for the whole conversation (it carries on across a
 * resume), so a turn's cost is the difference from the last total seen. `base` is that last
 * total, or undefined when it is not known (an old conversation, resumed for the first time since
 * this was added): then the turn's cost is unknown rather than counted twice.
 */
export function costDelta(total: number | undefined, base: number | undefined): number | undefined {
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) return undefined
  if (base === undefined) return undefined
  // A smaller running total is not trusted: the SDK says a crashed or failed start can report zeros.
  // A fresh conversation gets a new session id and a base of 0 instead (hub.onSessionId).
  if (total < base) return undefined
  return Math.round((total - base) * 1e6) / 1e6
}

/** The base to keep after a turn: the new running total, unless it went down (see costDelta). */
export function nextBase(total: number | undefined, base: number | undefined): number | undefined {
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return base
  return base === undefined || total >= base ? total : base
}
