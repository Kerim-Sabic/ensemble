// Intelligence Lab: one offline report over saved paired parity runs (scripts/replay/parity.ts).
// Each file is one run. A pair is one task on one model in one run: exactly one Native and one
// Auto answer at the same reasoning effort, as parity.ts requires. Only complete pairs are scored;
// everything else is counted and named as missing or invalid, never guessed. No model is called,
// and nothing private is printed: files are shown as "run 1", "run 2", and only task ids, models,
// counts and measured numbers appear. Answers, paths and any extra fields in a line are ignored.
import { wilson } from '../stats'

/** The models parity.ts accepts, each with its provider. Kept in step with parityReport. */
export const MODELS: Record<string, 'chatgpt' | 'claude'> = { 'gpt-6-luna': 'chatgpt', sonnet: 'claude', 'gpt-6.3-astra': 'chatgpt', opus: 'claude' }
/** Each model's counterpart on the other provider, for the "both providers" check. */
export const COUNTERPART: Record<string, string> = { 'gpt-6-luna': 'sonnet', sonnet: 'gpt-6-luna', 'gpt-6.3-astra': 'opus', opus: 'gpt-6.3-astra' }

export interface Sample {
  id: string
  provider: string
  model: string
  auto: boolean
  effort: 'medium' | 'high'
  ms: number
  tokens: number
  output: number
  pass: boolean
}

export type Outcome = 'auto' | 'native' | 'both' | 'neither'

export interface Pair {
  run: number
  id: string
  model: string
  effort: 'medium' | 'high'
  native: Sample
  auto: Sample
  outcome: Outcome
}

export interface Problem {
  run: number
  /** What is wrong, with task and model only. */
  what: string
}

export interface Cell {
  id: string
  model: string
  provider: string
  pairs: number
  /** Pairs run at high reasoning effort (both arms alike); the rest ran at medium. */
  high: number
  autoWins: number
  nativeWins: number
  bothPass: number
  bothMiss: number
  autoPass: number
  nativePass: number
  /** Wilson 95% intervals for each arm's pass rate. */
  autoCi: [number, number]
  nativeCi: [number, number]
  /** Two-sided exact sign test over the pairs where only one arm passed; null when there are none. */
  p: number | null
  /** Median of Auto minus Native over the pairs, when every pair has the measurement. */
  msDelta: number | null
  tokensDelta: number | null
  outputDelta: number | null
}

export interface LabReport {
  runs: number
  pairs: Pair[]
  cells: Cell[]
  models: Cell[]
  problems: Problem[]
  /** Runs that hold no parity results at all (another kind of log). */
  skipped: number[]
}

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0

/** One line as a sample, or why it is not one. */
export function readSample(line: string, knownIds: string[]): Sample | string {
  let o: Record<string, unknown>
  try {
    o = JSON.parse(line)
  } catch {
    return 'a line that is not JSON'
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'a line that is not a result'
  const id = typeof o.id === 'string' ? o.id : ''
  const model = typeof o.model === 'string' ? o.model : ''
  if (!knownIds.includes(id)) return `a result for an unknown task`
  if (!Object.hasOwn(MODELS, model)) return `a result for ${id} on an unknown model`
  const where = `${id} on ${model}`
  if (o.provider !== MODELS[model]) return `${where}: provider does not match the model`
  if (typeof o.auto !== 'boolean' || typeof o.pass !== 'boolean') return `${where}: arm or result missing`
  if (![o.ms, o.tokens, o.output].every(isCount)) return `${where}: time or token counts missing or invalid`
  const effort = o.effort === undefined ? 'medium' : o.effort
  if (effort !== 'medium' && effort !== 'high') return `${where}: unknown reasoning effort`
  return { id, provider: MODELS[model], model, auto: o.auto, effort, ms: o.ms as number, tokens: o.tokens as number, output: o.output as number, pass: o.pass }
}

/** Whether a file holds parity results at all: any line with the parity shape. */
const looksLikeParity = (text: string): boolean => text.split(/\r?\n/).some((l) => /"auto"\s*:/.test(l) && /"pass"\s*:/.test(l) && /"model"\s*:/.test(l))

/** Two-sided exact binomial (sign) test for k of n discordant pairs going one way. */
export function signTest(k: number, n: number): number | null {
  if (!n) return null
  const lo = Math.min(k, n - k)
  if (lo === Math.floor(n / 2)) return 1
  if (lo === 0) return 2 ** (1 - n)
  // Start at the largest probability in the tail, then sum toward zero.
  let logTerm = -n * Math.LN2
  for (let i = 1; i <= lo; i++) logTerm += Math.log((n - i + 1) / i)
  let term = Math.exp(logTerm)
  let tail = term
  for (let i = lo; i > 0; i--) {
    term *= i / (n - i + 1)
    tail += term
  }
  return Math.min(1, 2 * tail)
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

function cellOf(id: string, model: string, ps: Pair[]): Cell {
  const n = ps.length
  const count = (o: Outcome): number => ps.filter((p) => p.outcome === o).length
  const autoPass = ps.filter((p) => p.auto.pass).length
  const nativePass = ps.filter((p) => p.native.pass).length
  const autoWins = count('auto')
  const nativeWins = count('native')
  const delta = (f: (s: Sample) => number): number | null => (n ? median(ps.map((p) => f(p.auto) - f(p.native))) : null)
  return {
    id,
    model,
    provider: MODELS[model],
    pairs: n,
    high: ps.filter((p) => p.effort === 'high').length,
    autoWins,
    nativeWins,
    bothPass: count('both'),
    bothMiss: count('neither'),
    autoPass,
    nativePass,
    autoCi: wilson(autoPass, n),
    nativeCi: wilson(nativePass, n),
    p: signTest(autoWins, autoWins + nativeWins),
    msDelta: delta((s) => s.ms),
    tokensDelta: delta((s) => s.tokens),
    outputDelta: delta((s) => s.output),
  }
}

/**
 * The report over several runs. `files` are the texts of saved result files, one run each, in the
 * order given. `ids` limits the tasks (default: every task parity.ts knows).
 */
export function labReport(files: string[], knownIds: string[], ids: string[] = knownIds): LabReport {
  ids = [...new Set(ids.filter(id => knownIds.includes(id)))]
  const pairs: Pair[] = []
  const problems: Problem[] = []
  const skipped: number[] = []
  files.forEach((text, i) => {
    const run = i + 1
    if (!looksLikeParity(text)) {
      skipped.push(run)
      return
    }
    const bySlot = new Map<string, Sample[]>()
    const bad = new Map<string, number>()
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      const s = readSample(line, knownIds)
      if (typeof s === 'string') {
        bad.set(s, (bad.get(s) || 0) + 1)
        continue
      }
      if (!ids.includes(s.id)) continue
      const key = `${s.model}|${s.id}`
      bySlot.set(key, [...(bySlot.get(key) || []), s])
    }
    for (const [what, n] of bad) problems.push({ run, what: n > 1 ? `${what} (${n} lines), left out` : `${what}, left out` })
    const models = new Set([...bySlot.keys()].map((k) => k.split('|')[0]))
    if (!models.size) problems.push({ run, what: 'No valid answers for the requested tasks' })
    // The comparison is across providers: a run with one side only says so.
    for (const m of models) if (!models.has(COUNTERPART[m])) problems.push({ run, what: `${m} has no ${COUNTERPART[m]} results in this run, so this run compares one provider only` })
    for (const m of models) {
      for (const id of ids) {
        const slot = bySlot.get(`${m}|${id}`) || []
        const native = slot.filter((s) => !s.auto)
        const auto = slot.filter((s) => s.auto)
        if (!slot.length) {
          problems.push({ run, what: `${id} on ${m}: no answers, not scored` })
          continue
        }
        if (native.length > 1 || auto.length > 1) {
          problems.push({ run, what: `${id} on ${m}: duplicate answers, pair not scored` })
          continue
        }
        if (!native.length || !auto.length) {
          problems.push({ run, what: `${id} on ${m}: ${native.length ? 'Auto' : 'Native'} answer missing, pair not scored` })
          continue
        }
        if (native[0].effort !== auto[0].effort) {
          problems.push({ run, what: `${id} on ${m}: Native and Auto ran at different effort, pair not scored` })
          continue
        }
        const a = auto[0]
        const b = native[0]
        pairs.push({ run, id, model: m, effort: a.effort, native: b, auto: a, outcome: a.pass && b.pass ? 'both' : a.pass ? 'auto' : b.pass ? 'native' : 'neither' })
      }
    }
  })
  const cells: Cell[] = []
  const models: Cell[] = []
  const order = Object.keys(MODELS)
  for (const m of order) {
    const mine = pairs.filter((p) => p.model === m)
    if (!mine.length) continue
    for (const id of ids) {
      const ps = mine.filter((p) => p.id === id)
      if (ps.length) cells.push(cellOf(id, m, ps))
    }
    models.push(cellOf('all tasks', m, mine))
  }
  return { runs: files.length, pairs, cells, models, problems, skipped }
}

// ----- words -----

const pct = (x: number): string => `${Math.round(x * 100)}%`
const ci = (c: [number, number]): string => `${pct(c[0])}–${pct(c[1])}`
const signed = (x: number | null, unit: string): string => (x === null ? 'n/a' : `${x > 0 ? '+' : ''}${Math.round(x)}${unit}`)

/** Who came out ahead, in words that do not claim more than the sample shows. */
export function verdict(c: Pick<Cell, 'autoWins' | 'nativeWins' | 'pairs' | 'p'>): string {
  if (!c.pairs) return 'no complete pairs'
  if (!c.autoWins && !c.nativeWins) return 'tied on every pair'
  const lead = c.autoWins > c.nativeWins ? 'Auto' : c.nativeWins > c.autoWins ? 'Native' : null
  if (!lead) return `split ${c.autoWins}–${c.nativeWins}`
  const sure = c.p !== null && c.p < 0.05
  return `${lead} ahead ${Math.max(c.autoWins, c.nativeWins)}–${Math.min(c.autoWins, c.nativeWins)}${sure ? '' : ' (too few pairs to call it)'}`
}

/** The report as Markdown. */
export function labMarkdown(r: LabReport): string {
  const out: string[] = ['# Intelligence Lab: Auto against Native', '']
  out.push(`${r.runs} ${r.runs === 1 ? 'run' : 'runs'} read, ${r.pairs.length} complete ${r.pairs.length === 1 ? 'pair' : 'pairs'} scored.${r.skipped.length ? ` Not parity results, skipped: run ${r.skipped.join(', run ')}.` : ''}`)
  out.push('A pair is one task on one model in one run, with one Native and one Auto answer at the same effort. "Wins" count pairs where only that arm passed. Differences are medians of Auto minus Native over the scored pairs; input tokens include cached input and are compared within a model only. Times include client start-up and network.', '')
  if (r.models.length) {
    out.push('## By model', '', '| Model | Provider | Pairs (high effort) | Auto pass | Native pass | Auto wins | Native wins | Ties (pass / miss) | Verdict | Δ time | Δ input tokens | Δ output tokens |', '|---|---|---|---|---|---|---|---|---|---|---|---|')
    for (const c of r.models) out.push(`| ${c.model} | ${c.provider} | ${c.pairs} (${c.high}) | ${c.autoPass}/${c.pairs} (${ci(c.autoCi)}) | ${c.nativePass}/${c.pairs} (${ci(c.nativeCi)}) | ${c.autoWins} | ${c.nativeWins} | ${c.bothPass} / ${c.bothMiss} | ${verdict(c)} | ${signed(c.msDelta, ' ms')} | ${signed(c.tokensDelta, '')} | ${signed(c.outputDelta, '')} |`)
    out.push('')
    out.push('## By task', '', '| Task | Model | Pairs | Auto | Native | Verdict | Δ time | Δ input tokens |', '|---|---|---|---|---|---|---|---|')
    for (const c of r.cells) out.push(`| ${c.id} | ${c.model} | ${c.pairs} | ${c.autoPass}/${c.pairs} | ${c.nativePass}/${c.pairs} | ${verdict(c)} | ${signed(c.msDelta, ' ms')} | ${signed(c.tokensDelta, '')} |`)
    out.push('')
    const missed = r.cells.filter((c) => c.bothMiss || c.autoWins || c.nativeWins)
    if (missed.length) {
      out.push('## Misses', '')
      for (const c of missed) {
        const parts = [c.bothMiss ? `both missed ${c.bothMiss}` : '', c.nativeWins ? `Auto alone missed ${c.nativeWins}` : '', c.autoWins ? `Native alone missed ${c.autoWins}` : ''].filter(Boolean)
        out.push(`- ${c.id} on ${c.model}: ${parts.join(', ')} of ${c.pairs}`)
      }
      out.push('')
    }
  } else out.push('No complete pairs: nothing can be compared.', '')
  out.push('## Missing or left out', '')
  if (r.problems.length) for (const p of r.problems) out.push(`- run ${p.run}: ${p.what}`)
  else out.push(r.pairs.length ? '- All requested pairs in the scored runs are complete.' : '- No runs were scored.')
  out.push('', 'Sample sizes are small: intervals are Wilson 95%, and "too few pairs to call it" means a two-sided sign test over the pairs where only one arm passed gave p ≥ 0.05. A missing or invalid pair is never counted as a win, a tie or a miss.')
  return out.join('\n')
}

/** The report as plain data for other tools, with no answers or paths in it. */
export function labJson(r: LabReport): unknown {
  return { runs: r.runs, pairs: r.pairs.length, skipped: r.skipped, models: r.models, tasks: r.cells, problems: r.problems }
}
