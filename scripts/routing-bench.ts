// Dev-only: the routing benchmark of scripts/checks/routing57.ts over many seeds, so a result is
// not one lucky draw. The routing of 5.6 (LEGACY_POLICY) and the routing now (POLICY) route the same
// simulated tasks in each made-up world; every draw is shared. No model, no account, no allowance.
//   npx rolldown scripts/routing-bench.ts --platform node --format esm --no-codeSplitting --file out/test/routing-bench.mjs --external electron
//   node out/test/routing-bench.mjs [seeds]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LEGACY_POLICY, POLICY } from '../src/main/learning'
import { WORLDS, count, replay, route, type Result } from './checks/routing57'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'routing-bench-'))
const seeds = Array.from({ length: Math.max(1, Number(process.argv[2]) || 12) }, (_, i) => i + 1)
const pct = (x: number): string => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`
try {
  for (const name of Object.keys(WORLDS) as (keyof typeof WORLDS)[]) {
    console.log(`\n${name}  (${WORLDS[name].title}; ${seeds.length} seeds)`)
    const all = { before: { right: 0, spent: 0 }, now: { right: 0, spent: 0 }, n: 0, better: 0, worse: 0, dearer: 0 }
    for (const seed of seeds) {
      const before = route(path.join(base, 'before'), LEGACY_POLICY, WORLDS[name], seed, name)
      const now = route(path.join(base, 'now'), POLICY, WORLDS[name], seed, name)
      const n = before.picks.length
      const line = (r: Result): string => `right ${(r.right / n).toFixed(3)}  $${(r.spent / n).toFixed(3)}  light ${String(count(r, 'light')).padStart(3)} mid ${String(count(r, 'mid')).padStart(3)} strong ${String(count(r, 'strong')).padStart(3)}`
      console.log(`  seed ${String(seed).padStart(2)}  before ${line(before)}   now ${line(now)}   right ${pct((now.right - before.right) / n)} pt, allowance ${pct((now.spent - before.spent) / before.spent)}%`)
      all.before.right += before.right
      all.before.spent += before.spent
      all.now.right += now.right
      all.now.spent += now.spent
      all.n += n
      if (now.right > before.right) all.better++
      if (now.right < before.right) all.worse++
      if (now.spent > before.spent) all.dearer++
    }
    console.log(`  in all: right the first time ${(all.before.right / all.n).toFixed(3)} to ${(all.now.right / all.n).toFixed(3)}; a task $${(all.before.spent / all.n).toFixed(3)} to $${(all.now.spent / all.n).toFixed(3)} (${pct((all.now.spent - all.before.spent) / all.before.spent)}%). More right in ${all.better} of ${seeds.length} seeds, fewer in ${all.worse}, more allowance in ${all.dearer}.`)
  }
  for (const bucket of ['easy', 'hard'] as const) {
    const before = replay(path.join(base, 'before'), LEGACY_POLICY, bucket)
    const now = replay(path.join(base, 'now'), POLICY, bucket)
    console.log(`\nthe simulation the routing checks always ran (${bucket}): ${before.join() === now.join() ? 'every task goes where it went before' : 'DIFFERENT from before'}`)
  }
} finally {
  fs.rmSync(base, { recursive: true, force: true })
}
