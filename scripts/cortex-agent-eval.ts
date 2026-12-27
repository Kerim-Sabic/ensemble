// The agent-question eval (src/cortex/test/agent-eval.ts) on the invented library (rewire-fixture.ts), with the
// real embedding model: words only, words and meaning, and with the reranker; then what context() hands over.
// Not shipped. CPU only.
//
//   rolldown scripts/cortex-agent-eval.ts --platform node --format esm --no-codeSplitting --file out/test/cortex-agent-eval.mjs --external @huggingface/transformers
//   node out/test/cortex-agent-eval.mjs --model-dir <dir> [--budget 2000]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openVault } from '../src/cortex/vault'
import { formatReport, runEval } from '../src/cortex/eval'
import { DEFAULT_TUNING } from '../src/cortex/search'
import { REWIRE_NOTES } from '../src/cortex/test/rewire-fixture'
import { AGENT_EVAL } from '../src/cortex/test/agent-eval'

const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const modelDir = flag('model-dir')
const budget = Number(flag('budget') || 2000)
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-agent-eval-'))
const root = path.join(base, 'library')
for (const n of REWIRE_NOTES) {
  fs.mkdirSync(path.dirname(path.join(root, n.path)), { recursive: true })
  fs.writeFileSync(path.join(root, n.path), n.text)
}
const file = { queries: AGENT_EVAL }
const vault = openVault(root, { indexDir: path.join(base, 'index'), modelDir, watch: false, rescanEveryMs: 0 })
await vault.embed()
await vault.warm()

const report = async (label: string, mode: 'lexical' | 'auto', rerankTop: number): Promise<void> => {
  vault.tuning = { ...DEFAULT_TUNING, rerankTop }
  const { ranked: _r, ...r } = await runEval(vault, file, { mode, split: 'all', repeats: 3 })
  console.log(`${formatReport({ ...r, misses: [] }, label)}\n`)
}
await report('words only', 'lexical', 0)
await report('words and meaning', 'auto', 0)
await report('words and meaning + reranker', 'auto', DEFAULT_TUNING.rerankTop)

for (const gap of (flag('gaps') || '6').split(',').map(Number)) {
vault.tuning = { ...DEFAULT_TUNING, contextGap: gap }
let hit = 0
let first = 0
let toks = 0
let whole = 0
for (const q of AGENT_EVAL) {
  const c = await vault.context(q.query, { budget })
  const paths = c.passages.map((p) => p.path)
  const found = q.targets.filter((t) => paths.includes(t)).length
  hit += q.mode === 'any' ? (found ? 1 : 0) : found / q.targets.length
  if (paths[0] && q.targets.includes(paths[0])) first++
  toks += c.tokens
  for (const h of await vault.search(q.query, { limit: 3 })) whole += Math.ceil((vault.read(h.path, 1, 1e9)?.content.length || 0) / 4)
}
const n = AGENT_EVAL.length
console.log(`context, gap ${gap}, budget ${budget}: target passage in it ${(hit / n).toFixed(2)}, first passage from a target ${(first / n).toFixed(2)}, mean ${Math.round(toks / n)} tokens (three best whole notes: ${Math.round(whole / n)})`)
}
await vault.close()
fs.rmSync(base, { recursive: true, force: true })
process.exit(0)
