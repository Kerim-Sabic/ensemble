// The search eval, run through what an agent actually calls: the vault_search tool's text, produced by
// src/main/vault.ts (Vault.searchText, which the hub's tool returns as it is) with the worker thread the app
// uses. The paths are read back out of that text, so anything the tool loses (a hit, the order) shows here.
//
//   pnpm cortex:eval <eval.json> <vault> [--index-dir <dir>] [--model-dir <dir>] [--model <name>] [--data <dir>]
//
// With --index-dir pointing at an index whose vectors are already made, nothing has to be embedded again.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Vault } from '../src/main/vault'
import { percentile, splitEval, type EvalFile, type EvalQuery } from '../src/cortex/eval'

const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const positional = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const evalPath = positional[0]
const root = positional[1]
if (!evalPath || !root) {
  console.log('usage: pnpm cortex:eval <eval.json> <vault> [--index-dir <dir>] [--model-dir <dir>] [--model <name>] [--data <dir>]')
  process.exit(2)
}
const file = JSON.parse(fs.readFileSync(evalPath, 'utf8')) as EvalFile

/** The note paths in a vault_search answer, in order: each block starts with the path. */
export function pathsOf(text: string): string[] {
  const out: string[] = []
  for (const block of text.split(/\n\n+/)) {
    const m = /^(.+?\.md)(?: \(|$)/m.exec(block.split('\n')[0])
    if (m) out.push(m[1])
  }
  return out
}

const recallAt = (q: EvalQuery, ranked: string[], k: number): number => {
  const top = new Set(ranked.slice(0, k))
  const hits = q.targets.filter((t) => top.has(t)).length
  return q.mode === 'any' ? (hits ? 1 : 0) : hits / q.targets.length
}
const reciprocal = (q: EvalQuery, ranked: string[]): number => {
  for (let i = 0; i < Math.min(10, ranked.length); i++) if (q.targets.includes(ranked[i])) return 1 / (i + 1)
  return 0
}

const vault = new Vault(root, {
  dataDir: flag('data') || path.join(os.tmpdir(), 'ensemble-cortex-eval'),
  indexDir: flag('index-dir'),
  modelDir: flag('model-dir'),
  model: flag('model'),
  onState: () => undefined,
})
const t0 = performance.now()
await vault.warm()
// Wait until search by meaning covers the whole vault (with a ready index this is at once).
for (;;) {
  const s = vault.state
  if (!s || s.phase === 'error' || s.phase === 'lexical') break
  if (s.phase === 'ready' && s.vectors >= s.total) break
  await new Promise((r) => setTimeout(r, 500))
}
const st = vault.state
console.log(`vault ${root}: ${vault.info().notes} notes, phase ${st?.phase}, vectors ${st?.vectors}/${st?.total}, model ${st?.model}, ready in ${((performance.now() - t0) / 1000).toFixed(1)} s`)

const ranked: Record<string, string[]> = {}
const notes: Record<string, string> = {}
const times: number[] = []
for (const q of file.queries.slice(0, 3)) await vault.searchText({ query: q.query, limit: 10 })
for (const q of file.queries) {
  const ts: number[] = []
  let text = ''
  for (let k = 0; k < 3; k++) {
    const t = performance.now()
    text = await vault.searchText({ query: q.query, limit: 10 })
    ts.push(performance.now() - t)
  }
  times.push(percentile(ts, 0.5))
  ranked[q.id] = pathsOf(text)
  const note = /\n\n\(([^)]*)\)$/.exec(text)
  if (note) notes[q.id] = note[1]
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const parts = splitEval(file.queries)
for (const [split, qs] of [
  ['heldout', parts.heldout],
  ['all', file.queries],
] as const) {
  console.log(`\nvault_search tool  split=${split}`)
  console.log('type        n   R@1   R@5   R@10  MRR@10')
  const types = [...new Set(qs.map((q) => q.type)), 'all']
  for (const t of types) {
    const sel = t === 'all' ? qs : qs.filter((q) => q.type === t)
    const f = (x: number): string => x.toFixed(2)
    console.log(`${t.padEnd(10)} ${String(sel.length).padStart(2)}  ${f(mean(sel.map((q) => recallAt(q, ranked[q.id], 1))))}  ${f(mean(sel.map((q) => recallAt(q, ranked[q.id], 5))))}  ${f(mean(sel.map((q) => recallAt(q, ranked[q.id], 10))))}  ${f(mean(sel.map((q) => reciprocal(q, ranked[q.id]))))}`)
  }
}
console.log(`\nlatency per vault_search call (10 results, text included): p50 ${percentile(times, 0.5).toFixed(1)} ms, p95 ${percentile(times, 0.95).toFixed(1)} ms`)
const said = Object.entries(notes)
console.log(said.length ? `answers with a "words only" note: ${said.length} (${said[0][1]})` : 'no answer carried a "words only" note: every search ran by words and meaning')
fs.writeFileSync(path.join(os.tmpdir(), 'cortex-eval-ranked.json'), JSON.stringify(ranked, null, 1))
await vault.close()
process.exit(0)
