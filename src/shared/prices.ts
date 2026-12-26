// Official API list prices, and what the plans cost. Every figure here was read from the vendor's own
// page on the date in `read`, and carries the page it came from. Nothing is estimated: a model that is
// not on those pages has no list price here, and the app then shows its tokens and says "no list price".
//
// To update: read the pages again, change the figures and the dates, run `pnpm auto-test` (the spend
// section checks the table against itself). Never add a price that is not on an official page.
//
// What list prices cannot say (the app says so where it matters):
//  - On a plan nobody pays these. They are what the same work would cost through the API.
//  - Prices that depend on the size of one request (Claude Haiku 5.5 over 100,000 prompt tokens, OpenAI
//    over 272,000 input tokens) need the request's size. History read from the programs' own session
//    files has it for every request; a turn in the ledger is several requests added up, so its tier is
//    taken from the average prompt of its steps, or the lower price where that is not known.
//  - Batch, fast, priority, regional and data-residency prices are not used: the programs run on the
//    standard tier (a Claude request that says it ran in fast mode is priced at the fast price).
import type { TurnUsage } from './usage'

/** US dollars per million tokens. */
export interface TokenPrice {
  /** Fresh input. */
  input: number
  /** Written to the cache for the short time (Claude: 5 minutes, OpenAI: 30 minutes). */
  cacheWrite?: number
  /** Written to the cache for the long time (Claude: 1 hour, OpenAI: 12 hours). */
  cacheWriteLong?: number
  /** Read from the cache. Absent where the page gives no cached price: such input is then priced as fresh. */
  cacheRead?: number
  /** Output, reasoning included (both vendors bill reasoning as output). */
  output: number
}

export interface ModelPrice {
  /** A stable key, also the name shown when the model id says no more. */
  key: string
  /** As the vendor's page names it. */
  label: string
  provider: 'claude' | 'chatgpt'
  /** Matches a model id as the programs report it, lower-cased. First match in the table wins. */
  match: RegExp
  price: TokenPrice
  /** A higher price for a request whose prompt is over `tokens` (all input, cached or not). */
  over?: { tokens: number; price: TokenPrice }
  /** Fast mode, where the page lists it: input and output only, the cache multipliers stay. */
  fast?: { input: number; output: number }
  source: string
  /** The day the page was read, YYYY-MM-DD. */
  read: string
  note?: string
}

const ANTHROPIC = 'https://platform.claude.com/docs/en/about-claude/pricing'
const OPENAI = 'https://developers.openai.com/api/docs/pricing'
export const PRICES_READ = '2026-12-10'

/** A Claude row: the page gives base input, 5-minute write, 1-hour write, cache hit and output. */
const claude = (key: string, label: string, match: RegExp, p: [number, number, number, number, number], extra: Partial<ModelPrice> = {}): ModelPrice => ({
  key,
  label,
  provider: 'claude',
  match,
  price: { input: p[0], cacheWrite: p[1], cacheWriteLong: p[2], cacheRead: p[3], output: p[4] },
  source: ANTHROPIC,
  read: PRICES_READ,
  ...extra,
})

/** An OpenAI row: input, cached input, output, and the 30-minute and 12-hour cache writes where the page lists them; then the same over 272,000 input tokens. */
const openai = (key: string, match: RegExp, short: [number, number | null, number, number?, number?], long?: [number, number | null, number, number?, number?], note?: string): ModelPrice => {
  const price = (p: [number, number | null, number, number?, number?]): TokenPrice => ({
    input: p[0],
    ...(p[1] === null ? {} : { cacheRead: p[1] }),
    output: p[2],
    ...(p[3] === undefined ? {} : { cacheWrite: p[3] }),
    ...(p[4] === undefined ? {} : { cacheWriteLong: p[4] }),
  })
  return { key, label: key, provider: 'chatgpt', match, price: price(short), ...(long ? { over: { tokens: 272_000, price: price(long) } } : {}), source: OPENAI, read: PRICES_READ, ...(note ? { note } : {}) }
}

/** `claude-opus-4-8`, `claude-opus-4.8-20260301`, `opus-4-8[1m]`: the family and version, whatever is around them. */
const c = (family: string, version: string): RegExp => new RegExp(`${family}-${version.replace('.', '[-.]')}(?![-.]?\\d(?!\\d{5}))`)
/** A whole OpenAI model id, with nothing after it but a date or a snapshot tag. */
const g = (id: string): RegExp => new RegExp(`^${id.replace(/\./g, '\\.')}(?:-\\d{4}-\\d{2}-\\d{2}|-latest|-preview)?$`)

/**
 * The table. Order matters where one id is the start of another (5.5 before 5).
 * Claude: platform.claude.com/docs/en/about-claude/pricing, read 2026-12-10 (the page carries no date of its own).
 * OpenAI: developers.openai.com/api/docs/pricing (platform.openai.com/docs/pricing redirects there), read 2026-12-10, Standard tier.
 */
export const MODEL_PRICES: ModelPrice[] = [
  // ----- Claude -----
  claude('claude-fable-5-2', 'Claude Fable 5.2', c('fable', '5.2'), [8, 10, 16, 0.2, 40], { fast: { input: 16, output: 80 } }),
  claude('claude-mythos-5-2', 'Claude Mythos 5.2', c('mythos', '5.2'), [8, 10, 16, 0.2, 40], { fast: { input: 16, output: 80 } }),
  claude('claude-fable-5-1', 'Claude Fable 5.1', c('fable', '5.1'), [10, 12.5, 20, 0.25, 50]),
  claude('claude-mythos-5-1', 'Claude Mythos 5.1', c('mythos', '5.1'), [10, 12.5, 20, 0.25, 50]),
  claude('claude-fable-5', 'Claude Fable 5', /fable-5(?![-.]?\d(?!\d{5}))/, [10, 12.5, 20, 1, 50]),
  claude('claude-mythos-5', 'Claude Mythos 5', /mythos-5(?![-.]?\d(?!\d{5}))/, [10, 12.5, 20, 1, 50]),
  // The two 5.6 rows were read on 2026-12-27.
  claude('claude-opus-5-6', 'Claude Opus 5.6', c('opus', '5.6'), [4, 5, 8, 0.2, 20], { fast: { input: 8, output: 40 }, read: '2026-12-27' }),
  claude('claude-opus-5-5', 'Claude Opus 5.5', c('opus', '5.5'), [4, 5, 8, 0.2, 20], { fast: { input: 8, output: 40 } }),
  claude('claude-opus-5', 'Claude Opus 5', /opus-5(?![-.]?\d(?!\d{5}))/, [5, 6.25, 10, 0.5, 25], { fast: { input: 10, output: 50 } }),
  claude('claude-opus-4-8', 'Claude Opus 4.8', c('opus', '4.8'), [5, 6.25, 10, 0.5, 25]),
  claude('claude-opus-4-7', 'Claude Opus 4.7', c('opus', '4.7'), [5, 6.25, 10, 0.5, 25]),
  claude('claude-opus-4-6', 'Claude Opus 4.6', c('opus', '4.6'), [5, 6.25, 10, 0.5, 25]),
  claude('claude-opus-4-5', 'Claude Opus 4.5', c('opus', '4.5'), [5, 6.25, 10, 0.5, 25]),
  claude('claude-opus-4-1', 'Claude Opus 4.1', c('opus', '4.1'), [15, 18.75, 30, 1.5, 75]),
  claude('claude-opus-4', 'Claude Opus 4', /opus-4(?![-.]?\d(?!\d{5}))/, [15, 18.75, 30, 1.5, 75]),
  claude('claude-sonnet-5-6', 'Claude Sonnet 5.6', c('sonnet', '5.6'), [2, 2.5, 4, 0.1, 10], { read: '2026-12-27' }),
  claude('claude-sonnet-5-5', 'Claude Sonnet 5.5', c('sonnet', '5.5'), [2, 2.5, 4, 0.1, 10]),
  claude('claude-sonnet-5', 'Claude Sonnet 5', /sonnet-5(?![-.]?\d(?!\d{5}))/, [2, 2.5, 4, 0.2, 10]),
  claude('claude-sonnet-4-6', 'Claude Sonnet 4.6', c('sonnet', '4.6'), [3, 3.75, 6, 0.3, 15]),
  claude('claude-sonnet-4-5', 'Claude Sonnet 4.5', c('sonnet', '4.5'), [3, 3.75, 6, 0.3, 15]),
  claude('claude-sonnet-4', 'Claude Sonnet 4', /sonnet-4(?![-.]?\d(?!\d{5}))/, [3, 3.75, 6, 0.3, 15]),
  claude('claude-haiku-5-5', 'Claude Haiku 5.5', c('haiku', '5.5'), [0.1, 0.125, 0.2, 0.01, 0.5], {
    over: { tokens: 100_000, price: { input: 0.5, cacheWrite: 0.625, cacheWriteLong: 1, cacheRead: 0.05, output: 2.5 } },
    note: 'Priced by prompt length: a request whose prompt is over 100,000 tokens pays the higher prices.',
  }),
  claude('claude-haiku-4-5', 'Claude Haiku 4.5', c('haiku', '4.5'), [1, 1.25, 2, 0.1, 5]),

  // ----- OpenAI (Standard tier; short context up to 272,000 input tokens, long context above) -----
  openai('gpt-6.2-astra', g('gpt-6.2-astra'), [8, 0.4, 40, 10, 20], [16, 0.8, 60, 20, 40]),
  openai('gpt-6.2-sol', g('gpt-6.2-sol'), [2, 0.1, 10, 2.5, 5], [4, 0.2, 15, 5, 10]),
  openai('gpt-6.1-sol', g('gpt-6.1-sol'), [2, 0.1, 10, 2.5, 5], [4, 0.2, 15, 5, 10]),
  openai('gpt-6.1-terra', g('gpt-6.1-terra'), [1, 0.05, 5, 1.25, 2.5], [2, 0.1, 7.5, 2.5, 5]),
  openai('gpt-6-astra', g('gpt-6-astra'), [10, 1, 50, 12.5, 25], [20, 2, 75, 25, 50]),
  openai('gpt-6-sol', g('gpt-6-sol'), [2, 0.2, 10, 2.5, 5], [4, 0.4, 15, 5, 10]),
  openai('gpt-6-luna', g('gpt-6-luna'), [0.1, 0.01, 0.5, 0.125, 0.25], [0.2, 0.02, 0.75, 0.25, 0.5]),
  openai('gpt-5.6-sol', g('gpt-5.6-sol'), [5, 0.5, 30, 6.25, 12.5], [10, 1, 45, 12.5, 25]),
  openai('gpt-5.6-terra', g('gpt-5.6-terra'), [2, 0.2, 12, 2.5, 5], [4, 0.4, 18, 5, 10]),
  openai('gpt-5.6-luna', g('gpt-5.6-luna'), [0.2, 0.02, 1.2, 0.25, 0.5], [0.4, 0.04, 1.8, 0.5, 1]),
  openai('gpt-5.5-pro', g('gpt-5.5-pro'), [30, null, 180], [60, null, 270]),
  openai('gpt-5.5', g('gpt-5.5'), [5, 0.5, 30], [10, 1, 45]),
  openai('gpt-5.4-pro', g('gpt-5.4-pro'), [30, null, 180], [60, null, 270]),
  openai('gpt-5.4-mini', g('gpt-5.4-mini'), [0.75, 0.075, 4.5]),
  openai('gpt-5.4-nano', g('gpt-5.4-nano'), [0.2, 0.02, 1.25]),
  openai('gpt-5.4', g('gpt-5.4'), [2.5, 0.25, 15], [5, 0.5, 22.5]),
  openai('gpt-5.3-codex', g('gpt-5.3-codex'), [1.75, 0.175, 14]),
  openai('gpt-5.2-pro', g('gpt-5.2-pro'), [21, null, 168]),
  openai('gpt-5.2', g('gpt-5.2'), [1.75, 0.175, 14]),
  openai('gpt-5.1', g('gpt-5.1'), [1.25, 0.125, 10]),
  openai('gpt-5-pro', g('gpt-5-pro'), [15, null, 120]),
  openai('gpt-5-mini', g('gpt-5-mini'), [0.25, 0.025, 2]),
  openai('gpt-5-nano', g('gpt-5-nano'), [0.05, 0.005, 0.4]),
  openai('gpt-5', g('gpt-5'), [1.25, 0.125, 10]),
]

/** A model id as the programs write it, reduced to what the table matches on. */
export const modelKey = (model: string | undefined | null): string =>
  (model || '')
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/^(?:anthropic|openai)[/.:]/, '')

/** The list price of a model, or null when the vendor's page has none for it. */
export function priceFor(model: string | undefined | null): ModelPrice | null {
  const id = modelKey(model)
  if (!id) return null
  return MODEL_PRICES.find((m) => m.match.test(id)) || null
}

/** Which vendor a model id belongs to, from its name alone; undefined when it does not say. */
export function providerOfModel(model: string | undefined | null): 'claude' | 'chatgpt' | undefined {
  const id = modelKey(model)
  if (/claude|fable|mythos|opus|sonnet|haiku/.test(id)) return 'claude'
  if (/^gpt|^o\d|codex|astra|terra|luna|(^|[^a-z])sol([^a-z]|$)/.test(id)) return 'chatgpt'
  return undefined
}

export interface CostOptions {
  /** The requests were over the model's prompt-length line (see ModelPrice.over). */
  over?: boolean
  /** The requests ran in fast mode. */
  fast?: boolean
}

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/**
 * What these tokens cost at the list price, in US dollars, or null when the model has no list price.
 * `cacheWrite` is all tokens written to the cache; `cacheWrite1h` says how many of them were written
 * for the long time (the rest at the short-time price). Cached input with no cached price on the page
 * is priced as fresh input, and a cache write with no write price as fresh input too.
 */
export function costOf(usage: Pick<TurnUsage, 'input' | 'cacheWrite' | 'cacheRead' | 'output'> & { cacheWrite1h?: number }, model: string | undefined | null, options: CostOptions = {}): number | null {
  const m = priceFor(model)
  if (!m) return null
  const base = options.over && m.over ? m.over.price : m.price
  const p = options.fast && m.fast ? scaled(base, m) : base
  const long = Math.min(n(usage.cacheWrite1h), n(usage.cacheWrite))
  const short = n(usage.cacheWrite) - long
  const usd =
    (n(usage.input) * p.input + short * (p.cacheWrite ?? p.input) + long * (p.cacheWriteLong ?? p.cacheWrite ?? p.input) + n(usage.cacheRead) * (p.cacheRead ?? p.input) + n(usage.output) * p.output) / 1_000_000
  return Math.round(usd * 1e6) / 1e6
}

/** Fast mode's price: the page gives input and output; the cache prices keep their multipliers of the input price. */
function scaled(base: TokenPrice, m: ModelPrice): TokenPrice {
  const fast = m.fast!
  const k = fast.input / m.price.input
  return {
    input: base.input * k,
    output: base.output * (fast.output / m.price.output),
    ...(base.cacheWrite === undefined ? {} : { cacheWrite: base.cacheWrite * k }),
    ...(base.cacheWriteLong === undefined ? {} : { cacheWriteLong: base.cacheWriteLong * k }),
    ...(base.cacheRead === undefined ? {} : { cacheRead: base.cacheRead * k }),
  }
}

// ───────────── plans ─────────────

export interface PlanPrice {
  key: string
  label: string
  provider: 'claude' | 'chatgpt'
  /** Matches the plan's name as the account reports it, lower-cased. First match wins. */
  match: RegExp
  /** US dollars a month, billed monthly, before tax. Null when the vendor's page gives no figure. */
  usd: number | null
  source: string
  read: string
  note?: string
}

const CLAUDE_PLANS = 'https://claude.com/pricing'
const CHATGPT_PRO = 'https://help.openai.com/en/articles/9793128'
const CHATGPT_BUSINESS = 'https://chatgpt.com/business/'
const CHATGPT_PLANS = 'https://chatgpt.com/pricing'

/**
 * What a plan costs a month. Read 2026-12-10. A person can set their own figure per account (seats,
 * regions, tax and yearly billing differ), and that figure then replaces this one.
 */
export const PLAN_PRICES: PlanPrice[] = [
  // Claude (claude.com/pricing). The $200 tier is named "Ultra" on the page; accounts still report it as Max 20x.
  { key: 'claude-max-20x', label: 'Claude Max 20x (Ultra)', provider: 'claude', match: /max.*20|20x|ultra/, usd: 200, source: CLAUDE_PLANS, read: PRICES_READ },
  { key: 'claude-max-5x', label: 'Claude Max 5x', provider: 'claude', match: /max/, usd: 100, source: CLAUDE_PLANS, read: PRICES_READ, note: 'An account that says only "Max" is taken as the $100 tier; set the price yourself if it is the $200 one.' },
  { key: 'claude-team-premium', label: 'Claude Team, premium seat', provider: 'claude', match: /team.*premium|premium.*team/, usd: 125, source: CLAUDE_PLANS, read: PRICES_READ, note: '$100 a seat a month when billed yearly.' },
  { key: 'claude-team', label: 'Claude Team, standard seat', provider: 'claude', match: /team/, usd: 25, source: CLAUDE_PLANS, read: PRICES_READ, note: '$20 a seat a month when billed yearly. A premium seat is $125 ($100 yearly): set the price yourself if this seat is one.' },
  { key: 'claude-enterprise', label: 'Claude Enterprise', provider: 'claude', match: /enterprise/, usd: 20, source: CLAUDE_PLANS, read: PRICES_READ, note: '$20 a seat a month billed yearly, and usage is billed on top at API rates.' },
  { key: 'claude-pro', label: 'Claude Pro', provider: 'claude', match: /pro/, usd: 20, source: CLAUDE_PLANS, read: PRICES_READ, note: '$17 a month when billed yearly.' },
  { key: 'claude-free', label: 'Claude Free', provider: 'claude', match: /free/, usd: 0, source: CLAUDE_PLANS, read: PRICES_READ },
  // ChatGPT. Free, Go and Plus as the plans page showed them in a browser (the page prices by country); Pro's three tiers are in the help article, Business on its own page.
  { key: 'chatgpt-pro-500', label: 'ChatGPT Pro 500', provider: 'chatgpt', match: /pro.*500/, usd: 500, source: CHATGPT_PRO, read: PRICES_READ },
  { key: 'chatgpt-pro-200', label: 'ChatGPT Pro 200', provider: 'chatgpt', match: /pro.*200/, usd: 200, source: CHATGPT_PRO, read: PRICES_READ },
  { key: 'chatgpt-pro-100', label: 'ChatGPT Pro 100', provider: 'chatgpt', match: /pro.*100|pro.*lite|prolite/, usd: 100, source: CHATGPT_PRO, read: PRICES_READ, note: 'Accounts report this tier as "Pro Lite".' },
  { key: 'chatgpt-pro', label: 'ChatGPT Pro', provider: 'chatgpt', match: /pro/, usd: null, source: CHATGPT_PRO, read: PRICES_READ, note: 'Pro has three tiers ($100, $200, $500 a month) and the account does not say which: set the price yourself.' },
  { key: 'chatgpt-business', label: 'ChatGPT Business, standard seat', provider: 'chatgpt', match: /business|team/, usd: null, source: CHATGPT_BUSINESS, read: PRICES_READ, note: '$20 a seat a month billed yearly ($100 for a premium seat); the page gives no figure for monthly billing. Set the price yourself.' },
  { key: 'chatgpt-plus', label: 'ChatGPT Plus', provider: 'chatgpt', match: /plus/, usd: 20, source: CHATGPT_PLANS, read: PRICES_READ, note: 'As the plans page showed it on the day it was read; the page prices by country.' },
  { key: 'chatgpt-go', label: 'ChatGPT Go', provider: 'chatgpt', match: /\bgo\b/, usd: 6, source: CHATGPT_PLANS, read: PRICES_READ, note: 'As the plans page showed it on the day it was read; the page prices by country, so set your own figure if yours differs.' },
  { key: 'chatgpt-free', label: 'ChatGPT Free', provider: 'chatgpt', match: /free/, usd: 0, source: CHATGPT_PLANS, read: PRICES_READ },
]

/** The plan an account reports, matched to the table; null for a plan the table does not know (an API key, an unknown name). */
export function planPrice(provider: string | undefined, plan: string | undefined | null): PlanPrice | null {
  const name = (plan || '').trim().toLowerCase()
  if (!name || (provider !== 'claude' && provider !== 'chatgpt')) return null
  return PLAN_PRICES.find((p) => p.provider === provider && p.match.test(name)) || null
}
