// Explicit opt-in only. This consumes signed-in account allowance. Run in a clean shell.
// Build with pnpm exec rolldown scripts/replay/parity-run.ts --external electron --platform node --format esm --no-codeSplitting --file out/parity.mjs
import { subscriptionClients } from './clients'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { allTasks, parityReport, promptFor, score, tasks } from './parity'

const [flag, out, ...selection] = process.argv.slice(2)
const strong = selection[0] === '--strong'
const adaptive = selection[0] === '--adaptive'
const only = strong || adaptive ? selection.slice(1) : selection
if (!['--use-allowance', '--report'].includes(flag) || !out || only.some(id => !allTasks.some(t => t.id === id))) {
  throw new Error('Usage: pnpm replay:parity --report RESULTS.jsonl [task ids] or --use-allowance NEW.jsonl [--strong|--adaptive] [task ids]. Adaptive matches native effort to Auto for Luna. Check both subscriptions before a live run.')
}
const report = () => console.log(parityReport(readFileSync(out, 'utf8'), only.length ? [...new Set(only)] : undefined))
if (flag === '--report') {
  report()
  process.exit(0)
}
const query = subscriptionClients()
writeFileSync(out, '', { flag: 'wx' })
for (const [i, task] of (only.length ? allTasks : tasks).entries()) {
  if (only.length && !only.includes(task.id)) continue
  for (const provider of ['chatgpt', 'claude'] as const) {
    const first = (i % 2 === 0) === (provider === 'claude')
    for (const auto of [first, !first]) {
      const { system, text, effort } = promptFor(task.id, provider, auto, adaptive)
      const { model, ms, answer, tokens, output } = query(provider, strong, system, text, effort)
      const row = { id: task.id, provider, model, auto, effort, ms, tokens, output, chars: text.length + system.length, pass: score(task.id, answer) }
      if (!row.pass) console.warn(task.id, provider, auto, 'Rejected fixture answer:', JSON.stringify(answer.slice(0, 500)))
      appendFileSync(out, JSON.stringify(row) + '\n')
      console.log(JSON.stringify(row))
    }
  }
}
report()
