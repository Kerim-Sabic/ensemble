// Tunes search on the TRAIN split of an eval file and reports the chosen setting on held-out and all.
// Not shipped. Each setting is a real search (fusion, title bonus and the Rewire wiring included).
//
//   rolldown scripts/cortex-tune.ts --platform node --format esm --no-codeSplitting --file out/test/cortex-tune.mjs --external @huggingface/transformers
//   node out/test/cortex-tune.mjs <eval.json> <vault> --index-dir <dir> --model-dir <dir> [--set key=value,...]
import fs from 'node:fs'
import { openVault } from '../src/cortex/vault'
import { splitEval, type EvalFile, type EvalQuery } from '../src/cortex/eval'
import { DEFAULT_TUNING, type Tuning } from '../src/cortex/search'

const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const [evalPath, root] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const file = JSON.parse(fs.readFileSync(evalPath, 'utf8').replace(/^﻿/, '')) as EvalFile
const vault = openVault(root, { indexDir: flag('index-dir'), modelDir: flag('model-dir'), watch: false, rescanEveryMs: 0 })
await vault.warm()

const recallAt = (q: EvalQuery, ranked: string[], k: number): number => {
  const top = new Set(ranked.slice(0, k))
  const hits = q.targets.filter((t) => top.has(t)).length
  return q.mode === 'any' ? (hits ? 1 : 0) : hits / q.targets.length
}
const rr = (q: EvalQuery, ranked: string[]): number => {
  for (let i = 0; i < Math.min(10, ranked.length); i++) if (q.targets.includes(ranked[i])) return 1 / (i + 1)
  return 0
}
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

async function score(t: Partial<Tuning>, qs: EvalQuery[]): Promise<{ r5: number; mrr: number; r1: number; para5: number; paraMrr: number }> {
  vault.tuning = { ...DEFAULT_TUNING, ...base, ...t }
  const ranked: Record<string, string[]> = {}
  for (const q of qs) ranked[q.id] = (await vault.search(q.query, { limit: 20 })).map((h) => h.path)
  const para = qs.filter((q) => q.type === 'para')
  return {
    r5: mean(qs.map((q) => recallAt(q, ranked[q.id], 5))),
    r1: mean(qs.map((q) => recallAt(q, ranked[q.id], 1))),
    mrr: mean(qs.map((q) => rr(q, ranked[q.id]))),
    para5: mean(para.map((q) => recallAt(q, ranked[q.id], 5))),
    paraMrr: mean(para.map((q) => rr(q, ranked[q.id]))),
  }
}

const parse = (s: string | undefined): Partial<Tuning> => {
  const out: Record<string, unknown> = {}
  for (const kv of (s || '').split(',').filter(Boolean)) {
    const [k, v] = kv.split('=')
    out[k] = v === 'true' ? true : v === 'false' ? false : Number(v)
  }
  return out as Partial<Tuning>
}
const base = parse(flag('set'))
const { train, heldout } = splitEval(file.queries)
const f = (x: number): string => x.toFixed(3)
const show = (label: string, s: Awaited<ReturnType<typeof score>>): void => console.log(`${label.padEnd(34)} R@5 ${f(s.r5)}  R@1 ${f(s.r1)}  MRR ${f(s.mrr)}  para R@5 ${f(s.para5)} MRR ${f(s.paraMrr)}`)

if (args.includes('--context')) {
  // What vault.context hands an agent: is a passage of a target note in it, how many tokens, against reading
  // the three best whole notes.
  const budget = Number(flag('budget') || 2000)
  await new Promise((r) => setTimeout(r, 1500))
  for (const [name, qs] of [['heldout', heldout], ['all', file.queries]] as const) {
    let hit = 0
    let first = 0
    let toks = 0
    let whole = 0
    let n = 0
    const ms: number[] = []
    for (const q of qs) {
      const t0 = performance.now()
      vault.tuning = { ...DEFAULT_TUNING, ...base }
      const c = await vault.context(q.query, { budget })
      ms.push(performance.now() - t0)
      const paths = c.passages.map((p) => p.path)
      const found = q.targets.filter((t) => paths.includes(t)).length
      hit += q.mode === 'any' ? (found ? 1 : 0) : found / q.targets.length
      if (paths[0] && q.targets.includes(paths[0])) first++
      toks += c.tokens
      const top3 = (await vault.search(q.query, { limit: 3 })).map((h) => h.path)
      for (const p of top3) whole += Math.ceil((vault.read(p, 1, 1e9)?.content.length || 0) / 4)
      n++
    }
    ms.sort((a, b) => a - b)
    console.log(`context, budget ${budget}, ${name} (${n}): target passage in it ${f(hit / n)}, first passage from a target ${f(first / n)}, mean ${Math.round(toks / n)} tokens (three best whole notes: ${Math.round(whole / n)}), p50 ${ms[Math.floor(n / 2)].toFixed(0)} ms, p95 ${ms[Math.round(n * 0.95) - 1].toFixed(0)} ms`)
  }
} else if (flag('rerank')) {
  // A cross-encoder over the first stage's top N, blended with the first-stage order by rank fusion.
  const repo = flag('rerank')!
  const topN = Number(flag('top') || 10)
  const maxLen = Number(flag('max-len') || 160)
  const tf: any = await import('@huggingface/transformers')
  tf.env.cacheDir = flag('model-dir')
  tf.env.allowRemoteModels = false
  const tok = await tf.AutoTokenizer.from_pretrained(repo)
  const model = await tf.AutoModelForSequenceClassification.from_pretrained(repo, { dtype: 'q8', device: 'cpu' })
  vault.tuning = { ...DEFAULT_TUNING, ...base }
  const cand: Record<string, { paths: string[]; ce: number[]; ms: number }> = {}
  for (const q of file.queries) {
    const hits = await vault.candidates(q.query, { limit: topN })
    const t0 = performance.now()
    const docs = hits.map((h) => `${h.title}${h.heading ? ` > ${h.heading}` : ''}\n${h.text}`)
    const inputs = tok(new Array(docs.length).fill(q.query), { text_pair: docs, padding: true, truncation: true, max_length: maxLen })
    const { logits } = await model(inputs)
    const d = logits.data as Float32Array
    const w = logits.dims[1] as number
    cand[q.id] = { paths: hits.map((h) => h.path), ce: hits.map((_, k) => d[k * w + (w - 1)]), ms: performance.now() - t0 }
  }
  const order = (id: string, weight: number): string[] => {
    const c = cand[id]
    const byCe = c.paths.map((p, i) => ({ p, s: c.ce[i] })).sort((a, b) => b.s - a.s).map((x) => x.p)
    const sc = new Map<string, number>()
    c.paths.forEach((p, i) => sc.set(p, 1 / (20 + i + 1)))
    byCe.forEach((p, i) => sc.set(p, (sc.get(p) || 0) + weight / (20 + i + 1)))
    return [...sc.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p)
  }
  const evalOn = (qs: EvalQuery[], weight: number) => {
    const para = qs.filter((q) => q.type === 'para')
    const rk = (q: EvalQuery): string[] => (weight < 0 ? cand[q.id].paths : order(q.id, weight))
    return { r5: mean(qs.map((q) => recallAt(q, rk(q), 5))), r1: mean(qs.map((q) => recallAt(q, rk(q), 1))), mrr: mean(qs.map((q) => rr(q, rk(q)))), para5: mean(para.map((q) => recallAt(q, rk(q), 5))), paraMrr: mean(para.map((q) => rr(q, rk(q)))) }
  }
  const ms = Object.values(cand).map((c) => c.ms).sort((a, b) => a - b)
  console.log(`${repo} top ${topN}, max ${maxLen} tokens: rerank p50 ${ms[Math.floor(ms.length / 2)].toFixed(0)} ms, p95 ${ms[Math.round(ms.length * 0.95) - 1].toFixed(0)} ms (on top of the first stage)`)
  for (const weight of [-1, 0.5, 1, 2, 1000]) {
    const label = weight < 0 ? 'first stage only' : weight >= 1000 ? 'reranker only' : `blend weight ${weight}`
    for (const [name, qs] of [['train', train], ['heldout', heldout], ['all', file.queries]] as const) show(`${label}, ${name}`, evalOn(qs, weight))
  }
} else if (args.includes('--combos')) {
  const rows: { label: string; s: Awaited<ReturnType<typeof score>> }[] = []
  for (const wNote of [1, 1.5, 2]) for (const wChunk of [1, 1.5]) for (const wDense of [1.5, 2, 2.5]) for (const rrfK of [20, 40, 60]) {
    const s = await score({ wNote, wChunk, wDense, rrfK }, train)
    rows.push({ label: `wNote=${wNote} wChunk=${wChunk} wDense=${wDense} rrfK=${rrfK}`, s })
  }
  rows.sort((a, b) => b.s.r5 - a.s.r5 || b.s.mrr - a.s.mrr)
  for (const r of rows.slice(0, 15)) show(r.label, r.s)
} else if (args.includes('--report')) {
  for (const [name, qs] of [['train', train], ['heldout', heldout], ['all', file.queries]] as const) show(`${name} (${qs.length})`, await score({}, qs))
} else {
  show('train, default', await score({}, train))
  const grid: Record<string, number[]> = {
    wDense: [1, 1.5, 2.5, 3, 4],
    wNote: [0, 0.5, 1.5, 2],
    wChunk: [0.5, 1.5, 2],
    rrfK: [10, 20, 40, 100],
    titleBonus: [0, 0.5, 2],
    subWeight: [0.25, 0.5],
    wire: [0, 0.5],
    prefixFrom: [5, 6],
    depth: [100, 400],
  }
  for (const [k, vs] of Object.entries(grid)) for (const v of vs) show(`train, ${k}=${v}`, await score({ [k]: v } as Partial<Tuning>, train))
}
await vault.close()
process.exit(0)
