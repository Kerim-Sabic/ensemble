// What this computer carries: the project's own type check, several at once. Not part of the checks; run it by hand:
//   node scripts/checks/runner10-measure.mjs 1 3 5 8
// The numbers in src/main/engine/room.ts come from it. `before` is what other programs used just before each round.
import { spawn } from 'node:child_process'
import os from 'node:os'

const cpu = () => os.cpus().reduce((a, { times: t }) => ({ busy: a.busy + t.user + t.sys + t.irq + t.nice, all: a.all + t.user + t.sys + t.irq + t.nice + t.idle }), { busy: 0, all: 0 })
const share = (a, b) => Math.round((100 * (b.busy - a.busy)) / (b.all - a.all))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
for (const n of process.argv.slice(2).map(Number)) {
  const quiet = cpu()
  await wait(2000)
  const a = cpu()
  const free = os.freemem()
  let least = free
  const look = setInterval(() => { least = Math.min(least, os.freemem()) }, 200)
  const t = performance.now()
  const each = await Promise.all(Array.from({ length: n }, () => new Promise((done) => {
    spawn(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.node.json'], { stdio: 'ignore', windowsHide: true }).on('close', () => done((performance.now() - t) / 1000))
  })))
  clearInterval(look)
  const all = (performance.now() - t) / 1000
  console.log(JSON.stringify({ n, each_s: +(each.reduce((x, y) => x + y, 0) / n).toFixed(1), per_minute: +((60 * n) / all).toFixed(1), cpu: share(a, cpu()), before: share(quiet, a), memory_gb: +((free - least) / 2 ** 30).toFixed(1) }))
}
