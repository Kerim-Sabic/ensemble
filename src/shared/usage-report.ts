// What was used over time: the ledger of turns added up by day, teammate, model and task, and the
// month's cost with a projection. Pure sums over rows, so the window and the checks use the same code.
// A turn without a price (Codex reports tokens only) is counted in tokens and as "unpriced"; it is never $0.
import { addUsage, emptyTotal, inputOf, money, usageLine, type TurnUsage, type UsageTotal } from './usage'
import { costLine } from './billing'

/** One finished turn, as the app keeps it (usage.jsonl in the data folder). Titles are copied in, so they outlive a deleted chat. */
export interface LedgerRow {
  ts: number
  chatId: string
  chat: string
  accountId: string
  account: string
  model?: string
  taskId?: string
  task?: string
  usage: TurnUsage
  /** The account whose sign-in and allowance the turn ran on, when it is not `accountId` itself (an agent started inside a chat). */
  base?: string
  provider?: string
  /** How long the turn took. Kept for Gemini, whose CLI reports no tokens per turn: the turn is counted, its tokens are not known. */
  ms?: number
  /** Requests to the model in the turn, when the provider says (the price of some models depends on the size of each). */
  steps?: number
  /** What the turn did to the agent's conversation, when the provider says (src/shared/saver.ts). */
  ctx?: import('./saver').TurnContext
  /**
   * 'history': not a turn the app recorded, but an hour of requests read from the programs' own
   * session files (src/main/spend-history.ts). `requests` says how many. Never counted as a turn.
   */
  src?: 'history'
  requests?: number
  /** These requests were over the model's prompt-length line and pay its higher price (src/shared/prices.ts). */
  over?: boolean
  /** These requests ran in fast mode. */
  fast?: boolean
}


export const DAY = 86_400_000

/**
 * Turns of ChatGPT accounts recorded before the app knew that Codex reports a conversation's running
 * total with every turn: each such line holds everything the conversation had used so far, not the
 * turn's own share (in one chat the numbers only ever grew, from 3.9 to 14.3 million cached tokens
 * over fourteen turns). This gives each of those lines its own share back: the difference from the
 * line before it in the same chat for the same teammate. The first line of each conversation has
 * nothing before it to take away, so its tokens are not known and it is left at none; a line whose
 * numbers went down is a conversation that started over and keeps its own. Lines written since
 * (they say which provider they ran on) are already a turn's own and are left as they are.
 */
export function ownShare(rows: LedgerRow[]): LedgerRow[] {
  const last = new Map<string, TurnUsage>()
  const kinds = ['input', 'cacheWrite', 'cacheRead', 'output'] as const
  return [...rows]
    .sort((a, b) => a.ts - b.ts)
    .map((r) => {
      if (r.provider || r.src === 'history' || !/^gpt|^o\d|codex/i.test(r.model || '')) return r
      const key = `${r.chatId}\n${r.accountId}`
      const before = last.get(key)
      last.set(key, r.usage)
      if (!before) return { ...r, usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 } }
      if (kinds.some((k) => (r.usage[k] || 0) < (before[k] || 0))) return r
      return { ...r, usage: { input: r.usage.input - before.input, cacheWrite: r.usage.cacheWrite - before.cacheWrite, cacheRead: r.usage.cacheRead - before.cacheRead, output: r.usage.output - before.output } }
    })
}


/** Local midnight at or before `ts`. */
export const dayStart = (ts: number): number => {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Local midnight `n` days after the midnight of `ts` (n may be negative), safe across clock changes. */
export const addDays = (ts: number, n: number): number => {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime()
}

export interface DayBucket {
  /** Local midnight. */
  day: number
  total: UsageTotal
  /** Cost by teammate (account id) that day. */
  usdBy: Record<string, number>
}

export interface Group {
  key: string
  label: string
  total: UsageTotal
  /** The whole name when `label` was shortened to fit a legend; absent when the two are the same. */
  full?: string
}

export interface TaskGroup extends Group {
  chatId: string
  chat: string
  taskId: string
  /** When its last turn ended. */
  last: number
}

export interface UsageReport {
  days: number
  from: number
  to: number
  perDay: DayBucket[]
  total: UsageTotal
  /** The same length of time just before, for "up or down from". */
  previous: UsageTotal
  byAccount: Group[]
  byModel: Group[]
  tasks: TaskGroup[]
}

/** Most spent first; groups with no price at all (tokens only) after those with one, by tokens. */
const bySpend = (a: Group, b: Group): number => b.total.usd - a.total.usd || tokensOf(b.total) - tokensOf(a.total) || a.label.localeCompare(b.label)

export const tokensOf = (t: Pick<UsageTotal, 'input' | 'cacheWrite' | 'cacheRead' | 'output'>): number => inputOf(t) + t.output

function fold(rows: LedgerRow[]): UsageTotal {
  let t = emptyTotal()
  for (const r of rows) t = addUsage(t, r.usage)
  return t
}

function groupBy(rows: LedgerRow[], key: (r: LedgerRow) => string, label: (r: LedgerRow) => string): Group[] {
  const map = new Map<string, Group>()
  for (const r of rows) {
    const k = key(r)
    const g = map.get(k) || { key: k, label: label(r), total: emptyTotal() }
    g.total = addUsage(g.total, r.usage)
    // The newest name wins (an account may have been renamed).
    g.label = label(r)
    map.set(k, g)
  }
  return [...map.values()].sort(bySpend)
}

/**
 * The range the usage page opens on. A ledger with under a week of history reads better on 7 days (on 30
 * the bars are a sliver at one end); anything longer opens on 30. An empty ledger has no history, so 7.
 */
export function defaultDays(rows: LedgerRow[], now = Date.now()): 7 | 30 {
  if (!rows.length) return 7
  let first = now
  for (const r of rows) if (r.ts < first) first = r.ts
  return now - first < 7 * DAY ? 7 : 30
}

/** Longest chat name a legend entry carries; the whole name stays in `Group.full`. */
export const LEGEND_CHAT_CHARS = 24

/** A chat name cut to about `max` characters at a word boundary, with an ellipsis; short names pass through. */
export function trimChat(chat: string, max = LEGEND_CHAT_CHARS): string {
  const s = chat.replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const room = s.slice(0, max + 1)
  const at = room.lastIndexOf(' ')
  // Cut at the last space that leaves a real word; one very long word is cut where it stands.
  const cut = (at >= Math.floor(max / 2) ? room.slice(0, at) : s.slice(0, max)).replace(/[\s,;:.\-–—]+$/, '')
  return `${cut}…`
}

/**
 * Agents started in different chats can share a name (a Scout in each): two "Scout" rows, or two "Scout"
 * entries in a chart legend, cannot be told apart. Each name that occurs more than once gets the chat it
 * last worked in (cut short, so the legend stays on one line; the whole name is in `full`), and a number
 * when that still does not tell them apart.
 */
function apart(groups: Group[], rows: LedgerRow[]): Group[] {
  const count = (gs: Group[]): Map<string, number> => gs.reduce((m, g) => m.set(g.label, (m.get(g.label) || 0) + 1), new Map<string, number>())
  const chatOf = new Map<string, string>()
  for (const r of rows) if (r.chat) chatOf.set(r.accountId, r.chat)
  const named = count(groups)
  const out = groups.map((g): Group => {
    const chat = chatOf.get(g.key)
    if ((named.get(g.label) || 0) < 2 || !chat) return g
    const short = `${g.label} · ${trimChat(chat)}`
    const whole = `${g.label} · ${chat}`
    return { ...g, label: short, ...(short === whole ? {} : { full: whole }) }
  })
  const still = count(out)
  const nth = new Map<string, number>()
  return out.map((g) => {
    if ((still.get(g.label) || 0) < 2) return g
    const n = (nth.get(g.label) || 0) + 1
    nth.set(g.label, n)
    return n === 1 ? g : { ...g, label: `${g.label} ${n}`, ...(g.full ? { full: `${g.full} ${n}` } : {}) }
  })
}

/** The last `days` days, today included, with the same length of time before for comparison. */
export function usageReport(rows: LedgerRow[], days: number, now = Date.now(), taskLimit = 8): UsageReport {
  const from = addDays(now, -(days - 1))
  const to = addDays(now, 1)
  const before = addDays(from, -days)
  const mine = rows.filter((r) => r.ts >= from && r.ts < to).sort((a, b) => a.ts - b.ts)
  const prior = rows.filter((r) => r.ts >= before && r.ts < from)
  const perDay: DayBucket[] = []
  for (let i = 0; i < days; i++) perDay.push({ day: addDays(from, i), total: emptyTotal(), usdBy: {} })
  const at = new Map(perDay.map((b) => [b.day, b]))
  for (const r of mine) {
    const b = at.get(dayStart(r.ts))
    if (!b) continue
    b.total = addUsage(b.total, r.usage)
    if (typeof r.usage.usd === 'number' && r.usage.usd > 0) b.usdBy[r.accountId] = (b.usdBy[r.accountId] || 0) + r.usage.usd
  }
  const byTask = new Map<string, TaskGroup>()
  for (const r of mine) {
    if (!r.taskId) continue
    const key = `${r.chatId}\n${r.taskId}`
    const g = byTask.get(key) || { key, label: r.task || r.taskId, total: emptyTotal(), chatId: r.chatId, chat: r.chat, taskId: r.taskId, last: 0 }
    g.total = addUsage(g.total, r.usage)
    g.last = Math.max(g.last, r.ts)
    if (r.task) g.label = r.task
    byTask.set(key, g)
  }
  return {
    days,
    from,
    to,
    perDay,
    total: fold(mine),
    previous: fold(prior),
    byAccount: apart(groupBy(mine, (r) => r.accountId, (r) => r.account), mine),
    byModel: groupBy(mine, (r) => r.model || 'unknown', (r) => r.model || 'Model not recorded'),
    tasks: ([...byTask.values()] as TaskGroup[]).sort((a, b) => bySpend(a, b) || b.last - a.last).slice(0, taskLimit),
  }
}

export type BudgetState = 'none' | 'ok' | 'near' | 'pace' | 'over'

export interface MonthForecast {
  start: number
  /** Days in this month, and how many have passed (a fraction). */
  daysInMonth: number
  elapsed: number
  spent: UsageTotal
  /** The month's cost if the days to come cost what the days so far did on average; null in the first three days, when that says nothing. */
  projected: number | null
  budget: number | null
  state: BudgetState
}

/** Warn at this share of the budget. */
export const NEAR = 0.8

export function monthForecast(rows: LedgerRow[], budget: number | null | undefined, now = Date.now()): MonthForecast {
  const d = new Date(now)
  const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
  const daysInMonth = Math.round((next - start) / DAY)
  const elapsed = (now - start) / DAY
  const spent = fold(rows.filter((r) => r.ts >= start && r.ts < next))
  const projected = elapsed >= 3 && spent.usd > 0 ? Math.round((spent.usd / elapsed) * daysInMonth * 100) / 100 : null
  const cap = typeof budget === 'number' && Number.isFinite(budget) && budget > 0 ? budget : null
  let state: BudgetState = 'none'
  if (cap !== null) state = spent.usd >= cap ? 'over' : projected !== null && projected > cap ? 'pace' : spent.usd >= cap * NEAR ? 'near' : 'ok'
  return { start, daysInMonth, elapsed, spent, projected, budget: cap, state }
}

// ───────────── words ─────────────

const compact = (v: number): string => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)))
export { compact as compactTokens }

/** What a total cost, as words: "$1.20", "$1.20 + 2 turns unpriced", "unpriced", or "$0" for turns that were priced at nothing. */
export function costWords(t: UsageTotal): string {
  if (!t.turns) return '$0'
  if (t.usd > 0) return t.unpriced ? `${money(t.usd)} + ${t.unpriced} unpriced` : money(t.usd)
  return t.unpriced ? 'unpriced' : '$0'
}

/** Resolve the actual sign-in for a helper. The current owner alone can hide a prior attempt.
 * Return just the display labels and totals, without chat names or task text. */
export function taskEstimates(rows: LedgerRow[], chatId: string, taskId: string, accounts: { id: string; name: string }[] = []): Group[] {
  const names = new Map(accounts.map(a => [a.id, a.name]))
  const mine = rows.filter(r => r.chatId === chatId && r.taskId === taskId && r.src !== 'history')
  return groupBy(mine, r => JSON.stringify([r.base || r.accountId, r.provider, r.model]), r => {
    const provider = r.provider === 'claude' ? 'Claude' : r.provider === 'gemini' ? 'Gemini' : r.provider === 'chatgpt' ? 'ChatGPT' : r.provider === 'grok' ? 'Grok' : r.provider
    const account = r.base ? names.get(r.base) || 'Former sign-in' : r.account
    return [account, provider, r.model || 'Model unknown'].filter(Boolean).join(' · ')
  })
}

/** The usage line of a task: its tokens, and what kind of figure its cost is. Missing prices stay visible even when another turn has a cost. */
export function taskUsageLine(t: UsageTotal | undefined): string {
  return t?.turns ? `${usageLine(t)} · ${costLine(t)}` : ''
}

/** Up or down from the period before, as a short label; null when there is nothing to compare. */
export function changeWords(now: number, before: number): { text: string; up: boolean } | null {
  if (before <= 0 || now < 0) return null
  const pct = Math.round(((now - before) / before) * 100)
  if (pct === 0) return { text: 'same as before', up: false }
  return { text: `${pct > 0 ? '+' : '-'}${Math.abs(pct)}% on the period before`, up: pct > 0 }
}
