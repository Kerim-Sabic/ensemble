// The numbers a replay run is judged by: verified successes divided by the cost of every
// attempt (failed ones included), per arm, with 95% intervals, and the paired difference
// between the two arms on the same cases. Pure; the checks run it on made-up attempts.
import fs from 'node:fs'
import type { Attempt, ReplayCase } from './types'

export function readResults(file: string): Attempt[] {
  if (!fs.existsSync(file)) return []
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Attempt]
      } catch {
        return []
      }
    })
}

/** A small seeded random source, so a report is the same every time it is made from the same results. */
export function seeded(seed = 20261207): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Wilson's 95% interval for k successes in n tries. */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0]
  const z = 1.959964
  const p = k / n
  const d = 1 + (z * z) / n
  const c = (p + (z * z) / (2 * n)) / d
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}

export function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const quantile = (xs: number[], q: number): number => {
  const s = [...xs].filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!s.length) return NaN
  const i = Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))
  return s[i]
}

/** Percentile bootstrap over cases: `stat` is computed on resampled groups of attempts. */
function bootstrap(groups: Attempt[][], stat: (as: Attempt[]) => number, rounds = 2000, rand = seeded()): [number, number] {
  if (!groups.length) return [NaN, NaN]
  const out: number[] = []
  for (let r = 0; r < rounds; r++) {
    const pick: Attempt[] = []
    for (let i = 0; i < groups.length; i++) pick.push(...groups[Math.floor(rand() * groups.length)])
    out.push(stat(pick))
  }
  return [quantile(out, 0.025), quantile(out, 0.975)]
}

const verifiedOf = (as: Attempt[]): number => as.filter((a) => a.verified).length
const costOf = (as: Attempt[]): number => as.reduce((s, a) => s + (a.usage?.usd || 0), 0)
/** Verified successes per dollar of every attempt; Infinity when nothing was spent and something passed. */
export const perDollar = (as: Attempt[]): number => {
  const c = costOf(as)
  const v = verifiedOf(as)
  return c > 0 ? v / c : v ? Infinity : 0
}

export interface ArmSummary {
  arm: string
  attempts: number
  cases: number
  verified: number
  rate: number
  rateCI: [number, number]
  usd: number
  perDollar: number
  perDollarCI: [number, number]
  costPerSuccess: number | null
  medianTurns: number
  medianMinutes: number
  cacheShare: number | null
  checkPassed: number
  checkerSaidMet: number
  timedOut: number
  alreadyPassing: number
  unpricedTurns: number
  usageFrom: string[]
  /** Attempts left out because they never reached the team (worktree or setup failed). */
  errors: number
}

const byCase = (as: Attempt[]): Attempt[][] => [...as.reduce((m, a) => m.set(a.caseId, [...(m.get(a.caseId) || []), a]), new Map<string, Attempt[]>()).values()]

export function summarize(all: Attempt[], arm: string): ArmSummary {
  // An attempt that never reached the team (the worktree or the setup failed) says nothing about the arm.
  const as = all.filter((a) => a.arm === arm && !a.error)
  const v = verifiedOf(as)
  const usd = costOf(as)
  const input = as.reduce((s, a) => s + a.usage.input + a.usage.cacheWrite + a.usage.cacheRead, 0)
  const read = as.reduce((s, a) => s + a.usage.cacheRead, 0)
  return {
    arm,
    attempts: as.length,
    cases: new Set(as.map((a) => a.caseId)).size,
    verified: v,
    rate: as.length ? v / as.length : 0,
    rateCI: wilson(v, as.length),
    usd,
    perDollar: perDollar(as),
    perDollarCI: bootstrap(byCase(as), perDollar),
    costPerSuccess: v ? usd / v : null,
    medianTurns: median(as.map((a) => a.usage.turns)),
    medianMinutes: median(as.map((a) => a.ms / 60_000)),
    cacheShare: input ? read / input : null,
    checkPassed: as.filter((a) => a.check.passed).length,
    checkerSaidMet: as.filter((a) => a.checker.met === true).length,
    timedOut: as.filter((a) => a.timedOut).length,
    alreadyPassing: as.filter((a) => a.alreadyPassing).length,
    unpricedTurns: as.reduce((s, a) => s + a.usage.unpriced, 0),
    usageFrom: [...new Set(as.map((a) => a.usage.from))],
    errors: all.filter((a) => a.arm === arm && a.error).length,
  }
}

export interface Paired {
  cases: number
  /** B's success rate minus A's on the cases both ran, with a bootstrap interval over cases. */
  rateDiff: number
  rateDiffCI: [number, number]
  /** B's verified successes per dollar divided by A's, with a bootstrap interval over cases. */
  ratio: number
  ratioCI: [number, number]
}

export function paired(everything: Attempt[], a: string, b: string): Paired {
  const all = everything.filter((x) => !x.error)
  const ids = [...new Set(all.filter((x) => x.arm === a).map((x) => x.caseId))].filter((id) => all.some((x) => x.arm === b && x.caseId === id))
  const groups = ids.map((id) => all.filter((x) => x.caseId === id && (x.arm === a || x.arm === b)))
  const rate = (as: Attempt[], arm: string): number => {
    const mine = as.filter((x) => x.arm === arm)
    return mine.length ? verifiedOf(mine) / mine.length : 0
  }
  const diff = (as: Attempt[]): number => rate(as, b) - rate(as, a)
  const ratio = (as: Attempt[]): number => {
    const pa = perDollar(as.filter((x) => x.arm === a))
    const pb = perDollar(as.filter((x) => x.arm === b))
    return pa > 0 && Number.isFinite(pa) ? pb / pa : NaN
  }
  const flat = groups.flat()
  const rand = seeded(7)
  return { cases: ids.length, rateDiff: diff(flat), rateDiffCI: bootstrap(groups, diff, 2000, rand), ratio: ratio(flat), ratioCI: bootstrap(groups, ratio, 2000, rand) }
}

const pct = (x: number): string => `${(x * 100).toFixed(0)}%`
const money = (x: number): string => (x < 0.01 && x > 0 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`)
const num = (x: number, d = 2): string => (Number.isFinite(x) ? x.toFixed(d) : x === Infinity ? '∞' : '–')
const ci = (c: [number, number], f: (x: number) => string): string => (Number.isFinite(c[0]) && Number.isFinite(c[1]) ? `${f(c[0])} to ${f(c[1])}` : '–')

/** The report as Markdown, ready to paste into a vault note. */
export function reportMarkdown(all: Attempt[], o: { cases?: ReplayCase[]; title?: string } = {}): string {
  const arms = [...new Set(all.map((a) => a.arm))]
  const lines: string[] = []
  lines.push(`## ${o.title || 'Replay results'}`, '')
  if (!all.length) return [...lines, 'No attempts recorded yet.'].join('\n')
  const trials = Math.max(...all.map((a) => a.trial)) + 1
  lines.push(`${new Set(all.map((a) => a.caseId)).size} cases, ${trials} ${trials === 1 ? 'trial' : 'trials'}, ${all.length} attempts, run ${new Date(Math.min(...all.map((a) => a.startedAt))).toISOString().slice(0, 10)}. Verified means the harness's own rerun of the check passed and the blind checker agreed; the agents' own word never counts. Cost is the providers' estimate at API prices, over every attempt, failed ones included.`, '')
  lines.push('| Arm | Verified / attempts | Success rate (95% CI) | Total cost | Verified per $ (95% CI) | Cost per success | Median turns | Median minutes | Cache share |')
  lines.push('|---|---|---|---|---|---|---|---|---|')
  const sums = arms.map((arm) => summarize(all, arm))
  for (const s of sums) lines.push(`| ${s.arm} | ${s.verified} / ${s.attempts} | ${pct(s.rate)} (${ci(s.rateCI, pct)}) | ${money(s.usd)} | ${num(s.perDollar)} (${ci(s.perDollarCI, (x) => num(x))}) | ${s.costPerSuccess === null ? '–' : money(s.costPerSuccess)} | ${num(s.medianTurns, 0)} | ${num(s.medianMinutes, 1)} | ${s.cacheShare === null ? '–' : pct(s.cacheShare)} |`)
  lines.push('')
  for (const s of sums) {
    const notes = [`check passed ${s.checkPassed}, checker said met ${s.checkerSaidMet}`]
    if (s.timedOut) notes.push(`${s.timedOut} timed out`)
    if (s.alreadyPassing) notes.push(`${s.alreadyPassing} passed before any work (these cannot tell the arms apart)`)
    if (s.errors) notes.push(`${s.errors} left out because the worktree or setup failed`)
    if (s.unpricedTurns) notes.push(`${s.unpricedTurns} turns without a cost (counted as $0)`)
    notes.push(`usage from: ${s.usageFrom.join(', ')}`)
    lines.push(`- **${s.arm}:** ${notes.join('; ')}.`)
  }
  if (arms.length === 2) {
    const p = paired(all, arms[0], arms[1])
    lines.push('', `**${arms[1]} against ${arms[0]}, paired over the ${p.cases} cases both ran:** success rate ${p.rateDiff >= 0 ? '+' : ''}${(p.rateDiff * 100).toFixed(0)} points (95% CI ${ci(p.rateDiffCI, (x) => `${(x * 100).toFixed(0)}`)}); verified per dollar ×${num(p.ratio)} (95% CI ${ci(p.ratioCI, (x) => num(x))}).`)
    const decided = Number.isFinite(p.ratioCI[0]) && (p.ratioCI[0] > 1 || p.ratioCI[1] < 1)
    lines.push(decided ? `The interval for verified per dollar does not include 1: ${p.ratio > 1 ? arms[1] : arms[0]} gives more verified work per dollar on these cases.` : 'The interval for verified per dollar includes 1: no clear difference on these cases. More cases or trials would narrow it.')
  }
  if (o.cases?.length) {
    lines.push('', '### Per case', '', '| Case | Check | ' + arms.map((a) => `${a} verified`).join(' | ') + ' |', '|---|---|' + arms.map(() => '---|').join(''))
    for (const c of o.cases.filter((x) => all.some((a) => a.caseId === x.id))) {
      const cells = arms.map((arm) => {
        const as = all.filter((a) => a.arm === arm && a.caseId === c.id)
        return `${verifiedOf(as)}/${as.length}`
      })
      lines.push(`| ${c.title.replace(/\|/g, '/').slice(0, 60) || c.id} | \`${c.check.command.replace(/\|/g, '/').slice(0, 50)}\` | ${cells.join(' | ')} |`)
    }
  }
  return lines.join('\n')
}
