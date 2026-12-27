// What work costs, step by step, and what was saved. Pure sums over the app's own ledger (usage.jsonl), whose figures
// are the providers' own. Local only.
//
// For others: `taskCosts(rows)` is what each finished task used, by model; `savedLine(use)` is the one calm sentence.
import { costOf, priceFor } from './prices'
import type { ButtonCard } from './button'
import type { LedgerRow } from './usage-report'

/** What one reply did to the agent's conversation, where the provider says (Claude). A figure that is 0 is left out. */
export interface TurnContext {
  /** Requests to the model, and the size of the conversation at the last and at the largest of them, in tokens. */
  steps?: number
  last?: number
  peak?: number
  /** Times the conversation was summarised to make room. */
  summaries?: number
  /** Results of tools, and their characters as the model got them. */
  results?: number
  chars?: number
  /** Results given in short form, the tokens that left out, and how often those were not read again on a later step (estimates, kept low: src/main/saver/meter.ts). */
  short?: number
  keptOut?: number
  notReread?: number
}

/** A conversation was summarised to make room: a ledger line of its own, without usage, so no page counts it as a reply. */
export interface SummaryRow {
  ts: number
  kind: 'summary'
  chatId: string
  accountId: string
  model?: string
  taskId?: string
  trigger: 'auto' | 'manual'
  /** Tokens before, and after when the program says. */
  pre: number
  post?: number
}

/** US dollars at list prices, by what they were for. On a plan nobody pays them: they compare work with work. */
export interface CostParts {
  /** Reading the conversation again on every step. */
  read: number
  /** New text written into it. */
  write: number
  /** What the model wrote, thinking included. */
  answer: number
}

export interface JobUse {
  chatId: string
  /** Absent: work of the chat itself, outside any task. */
  taskId?: string
  title?: string
  model: string
  provider?: string
  turns: number
  steps: number
  tokens: { read: number; write: number; answer: number }
  /** Null when the model has no list price. */
  usd: (CostParts & { total: number }) | null
  summaries: number
  /** Kept out of the conversation: tokens, and what they would have cost. Null without a list price. */
  saved: { tokens: number; usd: number | null }
}

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6

function partsOf(row: LedgerRow): CostParts | null {
  const none = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
  const o = { over: row.over, fast: row.fast }
  const u = row.usage
  const read = costOf({ ...none, cacheRead: u.cacheRead }, row.model, o)
  const write = costOf({ ...none, input: u.input, cacheWrite: u.cacheWrite, cacheWrite1h: u.cacheWrite1h }, row.model, o)
  const answer = costOf({ ...none, output: u.output }, row.model, o)
  return read === null || write === null || answer === null ? null : { read, write, answer }
}

/** What shortening kept out of the conversation in this reply, at the prices the reply itself paid. */
function savedOf(row: LedgerRow): { tokens: number; usd: number | null } {
  const tokens = Math.max(0, row.ctx?.keptOut || 0)
  const again = Math.max(0, row.ctx?.notReread || 0)
  if (!tokens && !again) return { tokens: 0, usd: 0 }
  const long = row.usage.cacheWrite ? (row.usage.cacheWrite1h || 0) / row.usage.cacheWrite : 0
  return { tokens, usd: costOf({ input: 0, cacheWrite: tokens, cacheWrite1h: Math.round(tokens * long), cacheRead: again, output: 0 }, row.model, { over: row.over, fast: row.fast }) }
}

/** Rows added up by chat, task and model. */
export function jobUse(rows: LedgerRow[]): JobUse[] {
  const map = new Map<string, JobUse>()
  for (const row of rows) {
    const model = row.model || 'default'
    const key = [row.chatId, row.taskId || '', model].join('\n')
    let j = map.get(key)
    if (!j) map.set(key, (j = { chatId: row.chatId, taskId: row.taskId, title: row.task, model, provider: row.provider, turns: 0, steps: 0, tokens: { read: 0, write: 0, answer: 0 }, usd: priceFor(model) ? { read: 0, write: 0, answer: 0, total: 0 } : null, summaries: 0, saved: { tokens: 0, usd: 0 } }))
    j.turns++
    j.steps += row.ctx?.steps || row.steps || 0
    j.tokens.read += row.usage.cacheRead
    j.tokens.write += row.usage.input + row.usage.cacheWrite
    j.tokens.answer += row.usage.output
    j.summaries += row.ctx?.summaries || 0
    const p = partsOf(row)
    if (p && j.usd) {
      j.usd = { read: r6(j.usd.read + p.read), write: r6(j.usd.write + p.write), answer: r6(j.usd.answer + p.answer), total: 0 }
      j.usd.total = r6(j.usd.read + j.usd.write + j.usd.answer)
    }
    const s = savedOf(row)
    j.saved.tokens += s.tokens
    j.saved.usd = s.usd === null || j.saved.usd === null ? null : r6(j.saved.usd + s.usd)
  }
  return [...map.values()].sort((a, b) => (b.usd?.total || 0) - (a.usd?.total || 0))
}

/** What each task used, one entry per task and model, dearest first. Work outside tasks is left out. */
export const taskCosts = (rows: LedgerRow[]): JobUse[] => jobUse(rows.filter((r) => r.taskId))

/**
 * The one sentence for a finished job or a stretch of time, or '' when nothing worth a word was saved. It speaks only
 * of what was counted, says that it is an estimate and at which prices, and never adds up what was not measured.
 */
export function savedLine(uses: JobUse[]): string {
  const pct = savedPart(uses)
  return !pct ? '' : `About ${pct}% less allowance used, because long output was kept outside the conversation. An estimate from the tokens left out, at list prices.`
}

/** The same as a whole percentage. 0: nothing worth a word. */
export function savedPart(uses: JobUse[]): number {
  const used = uses.reduce((t, u) => t + (u.usd?.total || 0), 0)
  const saved = uses.reduce((t, u) => t + (u.saved.usd || 0), 0)
  return !used || saved < 0.01 || saved / (used + saved) < 0.01 ? 0 : Math.round((saved / (used + saved)) * 100)
}

/** What kept buttons did in a stretch of time, against what the same jobs took the first time. Only where both were measured. */
export function buttonsLine(buttons: Pick<ButtonCard, 'firstUsd' | 'runs' | 'steps'>[], since: number): string {
  let runs = 0
  let used = 0
  let first = 0
  for (const b of buttons) {
    if (!b.firstUsd) continue
    const model = b.steps.some((s) => s.who === 'model')
    for (const r of b.runs) {
      if (r.state !== 'done' || r.at < since || (model && r.usd === undefined)) continue
      runs++
      used += r.usd || 0
      first += b.firstUsd
    }
  }
  if (!runs || used >= first) return ''
  const pct = Math.round((used / first) * 100)
  return `Your buttons ran ${runs === 1 ? 'once' : `${runs} times`}, ${used === 0 ? 'without any allowance' : `on ${pct < 1 ? 'less than 1' : `about ${pct}`}% of the allowance the same work took the first time`}.`
}
