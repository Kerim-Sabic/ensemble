// What the main process does until the window can be used: `node scripts/speed90/start.mjs <build folder>... [--out dir]`
// Opens each build on the same made-up data: once to make its folders, once with its work counted (disk calls,
// timers, programs, messages to the window, each with the place that asked), and once under the profiler (read the file with
// scripts/light90/top.mjs). Then it leaves the app alone for ten seconds and counts again.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { open } from '../light90/launch.mjs'
import { makeFixture } from '../light90/fixture.mjs'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const args = process.argv.slice(2), i = args.indexOf('--out')
const out = path.resolve(i < 0 ? '.shots/speed' : args.splice(i, 2)[1])
fs.mkdirSync(out, { recursive: true })
const usable = async (o) => { for (let n = 0; n < 1200; n++) { const t = await o.door('begin').catch(() => null); if (t) return t; await wait(50) } throw Error('never usable') }
const sums = (who) => { const s = {}; for (const [k, n] of Object.entries(who)) { const kind = k.split(' ')[0]; s[kind] = (s[kind] || 0) + n } return s }

async function one(dir) {
  const name = path.basename(dir), data = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-start90-')), res = { name }
  makeFixture(data, { rows: 3000, agents: 5, output: 0.22, others: 298 })
  try {
    let o = await open(dir, data, { env: { ENSEMBLE_ENGINE: '1' } }); await usable(o); await wait(500); await o.quit()
    o = await open(dir, data, { env: { ENSEMBLE_ENGINE: '1', BENCH_COUNT: '1' } }); await usable(o); await wait(3000)
    const first = await o.door('who', { clear: true })
    await wait(10_000)
    const still = await o.door('who', { clear: true }), alive = await o.door('active'); await o.quit()
    res.start = sums(first); res.idle = sums(still); res.alive = alive.Timeout
    fs.writeFileSync(path.join(out, `${name}-start.json`), JSON.stringify({ start: first, idle: still, alive }, null, 1))
    o = await open(dir, data, { env: { ENSEMBLE_ENGINE: '1', BENCH_PROFILE: path.join(out, `${name}-start-main.cpuprofile`) } }); await usable(o); await wait(800); await o.quit()
    o = await open(dir, data, { env: { ENSEMBLE_ENGINE: '1' } }); res.thread = (await usable(o)).thread; await wait(6500); res.blocks = (await o.door('stats')).blocks.map((x) => x.cpu); await o.quit()
  } finally { try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }) } catch { console.log('left behind', data) } }
  return res
}
for (const r of await Promise.all(args.map((d) => one(path.resolve(d))))) console.log(JSON.stringify(r))
process.exit(0)
