// Scores search against a file of queries with known target notes.
// Same measures as the baseline harness (the original Python baseline script), so numbers compare.

import type { Vault } from './vault'
import type { SearchMode } from './types'

export interface EvalQuery {
  id: string
  type: string
  query: string
  /** Note paths relative to the vault. */
  targets: string[]
  /** 'any': one of the targets is enough. 'all': each target counts for its share. */
  mode: 'any' | 'all'
}

export interface EvalFile {
  queries: EvalQuery[]
  [k: string]: unknown
}

export interface EvalRow {
  type: string
  n: number
  r1: number
  r5: number
  r10: number
  mrr: number
}

export interface EvalReport {
  mode: SearchMode
  split: string
  rows: EvalRow[]
  /** Milliseconds per search, over all queries. */
  p50: number
  p95: number
  /** Queries whose target was not in the top 5, with where it was found (0 = not in the top 50). */
  misses: { id: string; type: string; query: string; ranks: number[]; top: string[] }[]
  missingTargets: string[]
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A fixed 80/20 split, the same every time, with each query type split in the same proportion. */
export function splitEval<T extends { id: string; type: string }>(queries: T[], seed = 20261207, heldShare = 0.2): { train: T[]; heldout: T[] } {
  const rnd = mulberry32(seed)
  const byType = new Map<string, T[]>()
  for (const q of queries) {
    const list = byType.get(q.type)
    if (list) list.push(q)
    else byType.set(q.type, [q])
  }
  const held = new Set<string>()
  for (const [, list] of [...byType.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const ids = list.map((q) => q.id).sort()
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[ids[i], ids[j]] = [ids[j], ids[i]]
    }
    for (const id of ids.slice(0, Math.round(ids.length * heldShare))) held.add(id)
  }
  return { train: queries.filter((q) => !held.has(q.id)), heldout: queries.filter((q) => held.has(q.id)) }
}

const recallAt = (q: EvalQuery, ranked: string[], k: number): number => {
  const top = new Set(ranked.slice(0, k))
  const hits = q.targets.filter((t) => top.has(t)).length
  return q.mode === 'any' ? (hits ? 1 : 0) : hits / q.targets.length
}

const reciprocal = (q: EvalQuery, ranked: string[], k = 10): number => {
  for (let i = 0; i < Math.min(k, ranked.length); i++) if (q.targets.includes(ranked[i])) return 1 / (i + 1)
  return 0
}

export const percentile = (xs: number[], p: number): number => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]
}

export interface EvalOptions {
  mode?: SearchMode
  split?: 'all' | 'train' | 'heldout'
  /** Timed runs per query; the median counts. */
  repeats?: number
  /** Called before each timed run, to drop anything remembered from the previous one. */
  beforeTimed?: () => void
  /** Collect rankings only, without timing (faster, for tuning). */
  noTiming?: boolean
}

export async function runEval(vault: Vault, file: EvalFile, opts: EvalOptions = {}): Promise<EvalReport & { ranked: Record<string, string[]> }> {
  const mode = opts.mode ?? 'auto'
  const split = opts.split ?? 'all'
  const parts = splitEval(file.queries)
  const queries = split === 'train' ? parts.train : split === 'heldout' ? parts.heldout : file.queries
  const repeats = opts.repeats ?? 5
  const ranked: Record<string, string[]> = {}
  const times: number[] = []
  // Warm up: load the models (embedding and reranker) and the vectors, fill the page cache.
  await vault.warm()
  for (const q of queries.slice(0, 3)) await vault.search(q.query, { limit: 50, mode })
  for (const q of queries) {
    // Rankings are read 50 deep; time is measured the way an agent searches (10 results).
    ranked[q.id] = (await vault.search(q.query, { limit: 50, mode })).map((h) => h.path)
    if (opts.noTiming) continue
    const ts: number[] = []
    for (let k = 0; k < repeats; k++) {
      opts.beforeTimed?.()
      const t0 = performance.now()
      await vault.search(q.query, { limit: 10, mode })
      ts.push(performance.now() - t0)
    }
    times.push(percentile(ts, 0.5))
  }
  const types = [...new Set(queries.map((q) => q.type))]
  const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
  const row = (type: string, qs: EvalQuery[]): EvalRow => ({
    type,
    n: qs.length,
    r1: mean(qs.map((q) => recallAt(q, ranked[q.id], 1))),
    r5: mean(qs.map((q) => recallAt(q, ranked[q.id], 5))),
    r10: mean(qs.map((q) => recallAt(q, ranked[q.id], 10))),
    mrr: mean(qs.map((q) => reciprocal(q, ranked[q.id]))),
  })
  const rows = types.map((t) => row(t, queries.filter((q) => q.type === t)))
  rows.push(row('all', queries))
  const misses = queries
    .filter((q) => recallAt(q, ranked[q.id], 5) < 1)
    .map((q) => ({ id: q.id, type: q.type, query: q.query, ranks: q.targets.map((t) => ranked[q.id].indexOf(t) + 1), top: ranked[q.id].slice(0, 3) }))
  const known = new Set(vault.paths())
  const missingTargets = [...new Set(queries.flatMap((q) => q.targets).filter((t) => !known.has(t)))]
  return { mode, split, rows, p50: percentile(times, 0.5), p95: percentile(times, 0.95), misses, missingTargets, ranked }
}

export function formatReport(r: EvalReport, title = ''): string {
  const f = (x: number): string => x.toFixed(2)
  const lines = [
    `${title || 'eval'}  mode=${r.mode}  split=${r.split}`,
    'type        n   R@1   R@5   R@10  MRR@10',
    ...r.rows.map((x) => `${x.type.padEnd(10)} ${String(x.n).padStart(2)}  ${f(x.r1)}  ${f(x.r5)}  ${f(x.r10)}  ${f(x.mrr)}`),
    `latency per search: p50 ${r.p50.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms`,
  ]
  if (r.missingTargets.length) lines.push(`targets not in this vault (count as misses): ${r.missingTargets.join('; ')}`)
  if (r.misses.length) {
    lines.push('not fully in the top 5 (rank of each target, 0 = beyond 50):')
    for (const m of r.misses) lines.push(`  ${m.id} [${m.type}] ranks ${m.ranks.join(',')}  "${m.query}"`)
  }
  return lines.join('\n')
}
