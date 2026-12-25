// The spend report: what the window reads to answer "what has all of this cost?".
// One call, `usageSpend({ days })`, answers a SpendReport. Types only; the sums are in spend.ts.
//
// Dollars are always at the vendors' official API list prices (src/shared/prices.ts), for Claude and
// ChatGPT alike. On a plan nobody is charged these: they are what the same work would cost on the API.
// Tokens of a model with no list price are counted as tokens and never as dollars.

/** Tokens by kind. Every kind is billed at its own price. */
export interface SpendTokens {
  /** Fresh input: neither read from nor written to the prompt cache. */
  input: number
  /** Written to the cache for the short time (Claude: 5 minutes; OpenAI: 30 minutes). */
  cacheWrite: number
  /** Written to the cache for the long time (Claude: 1 hour), where the provider says which. */
  cacheWriteLong: number
  /** Read from the cache. */
  cacheRead: number
  /** All output, reasoning included. */
  output: number
  /** The part of `output` that was reasoning (thinking), where the provider says. Billed as output; shown, never added on top. */
  reasoning: number
}

export interface SpendTotal {
  tokens: SpendTokens
  /** All tokens of every kind (reasoning is inside output, not added again). */
  tokenCount: number
  /** US dollars at list price, for the tokens that have one. */
  usd: number
  /** Tokens of models with no official list price: counted here, never in `usd`. */
  unpricedTokens: number
  /** Turns the app recorded itself, and requests read from the programs' own session files. */
  turns: number
  requests: number
  /** The part of `usd` and of `tokenCount` that is earlier history read from session files (not turns the app recorded). */
  historyUsd: number
  historyTokens: number
  /**
   * For comparison only: the cost the Claude program itself estimated for the turns the app recorded,
   * and the list price of exactly those turns. Null when no row had such a figure. The two differ
   * because the program's figure also covers helpers a turn started, whose tokens are not in the
   * turn's own count (see `notes`).
   */
  sdkUsd: number | null
  sdkListUsd: number | null
  /** The part of `usd` whose way of paying is known, by that way. The rest is not known. */
  paid?: import('./billing').PaidSplit
}

export interface SpendAccount extends SpendTotal {
  /** The account the work ran on. An agent started inside a chat counts on the account it used. */
  id: string
  name: string
  provider: 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'other'
  /** False for work that belongs to no account on the team now: a removed account, or a config folder found on this computer. */
  known: boolean
  /** The plan as the account reports it ("Max", "Team", "Plus"), and the row of the price table it matched. */
  plan?: string
  planLabel?: string
  /** How its sign-in pays, when it says so. */
  pays?: import('./billing').Pays
  /** What the plan costs a month, in effect: the person's own figure when set, else the table's. Null: not known. */
  planUsd: number | null
  /** The table's figure, its page and the day it was read. */
  planListUsd: number | null
  planSource?: string
  planRead?: string
  planNote?: string
  /** True when `planUsd` is the person's own figure (settings.planPrices[id]). */
  planOverride: boolean
  /** First and last moment with usage, epoch ms. */
  from?: number
  to?: number
}

export interface SpendModelPrice {
  /** The model's name on the vendor's page. */
  label: string
  /** US dollars per million tokens. Absent kinds are not listed on the page. */
  input: number
  cacheWrite?: number
  cacheWriteLong?: number
  cacheRead?: number
  output: number
  /** A higher price for a request whose prompt is over `tokens`. */
  over?: { tokens: number; input: number; cacheWrite?: number; cacheWriteLong?: number; cacheRead?: number; output: number }
  /** The page the figures were read from and the day they were read (YYYY-MM-DD). */
  source: string
  read: string
  note?: string
}

export interface SpendModel extends SpendTotal {
  /** The model id as the programs report it. */
  model: string
  /** The vendor's name for it when the price table knows it, else the id. */
  label: string
  provider: 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'other'
  /** Null: no official list price. Show tokens and say "no list price". */
  price: SpendModelPrice | null
}

/** One day, for a chart. */
export interface SpendDay {
  /** Local midnight. */
  day: number
  usd: number
  tokenCount: number
  /** The part of `usd` that is earlier history. */
  historyUsd: number
  /** `usd` by provider, and by account id (the same ids as `accounts`). */
  byProvider: { claude: number; chatgpt: number; other: number }
  byAccount: Record<string, number>
}

/** A week or a calendar month. */
export interface SpendPeriod extends SpendTotal {
  /** Local midnight of its first day. */
  start: number
  /** "Dec 2026", "Week of 7 Dec". */
  label: string
}

export interface SpendPlans {
  /** What the plans of the team's accounts cost a month together (accounts whose plan price is known). */
  monthlyUsd: number
  /** Accounts whose plan price is not known: their names. The person can set a figure for each. */
  unknown: string[]
  /** This month so far at list prices, the month at this pace (null in its first three days), and last calendar month. */
  thisMonthApiUsd: number
  projectedApiUsd: number | null
  lastMonthApiUsd: number | null
  /**
   * Over everything counted: how many months it spans, what the plans cost over that time at
   * today's monthly figure, what the same work costs at list prices, and the difference
   * (positive: the plans were cheaper). An estimate: plans may have changed over the time.
   */
  months: number
  paidUsd: number
  apiUsd: number
  savedUsd: number
}

export interface SpendHistory {
  /** 'never': earlier history has not been read. 'reading': being read now. 'done': read. 'failed': it stopped with an error. */
  state: 'never' | 'reading' | 'done' | 'failed'
  /** When it was last read. */
  at?: number
  /** While reading: bytes read, bytes to read, and whose files. */
  progress?: { done: number; total: number; label: string }
  /** What was found, per source. `counted` is how many of its requests are in the totals (the rest fall where the ledger already has that account's turns). */
  sources: { label: string; provider: 'claude' | 'chatgpt'; accountId?: string; files: number; bytes: number; requests: number; from?: number; to?: number }[]
  error?: string
}

export interface SpendOptions {
  /** The last N days (today included), or 'all' for everything counted. Default 'all'. */
  days?: number | 'all'
}

export interface SpendReport {
  /** When the report was made, and the range it covers (local midnights; `to` is exclusive). */
  now: number
  days: number | 'all'
  from: number
  to: number
  /** Everything in the range. */
  total: SpendTotal
  /** Whatever the range: everything counted, this calendar month, and the one before (null when it has nothing). */
  allTime: SpendTotal
  thisMonth: SpendTotal & { start: number; daysInMonth: number; elapsed: number; projectedUsd: number | null }
  lastMonth: (SpendTotal & { start: number }) | null
  /** In the range, most spent first. */
  accounts: SpendAccount[]
  models: SpendModel[]
  /** One entry per day of the range, oldest first (for 'all': from the first day with usage, at most 400 days). */
  perDay: SpendDay[]
  /** The range by week (Monday first) and by calendar month, oldest first. */
  perWeek: SpendPeriod[]
  perMonth: SpendPeriod[]
  plans: SpendPlans
  history: SpendHistory
  /** The day the price table was read and the pages it came from. */
  prices: { read: string; sources: string[] }
  /** Plain sentences about what these numbers cannot say. Show them near the totals. */
  notes: string[]
}
