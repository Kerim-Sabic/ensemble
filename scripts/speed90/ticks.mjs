// What a built app still does while nothing happens: which timers fire, who asks for frames, which animations run.
//   node scripts/speed90/ticks.mjs .shots/speed/v90 [--job]      (--job: after the demo team finished a job)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch } from '../light90/launch.mjs'
import { makeFixture } from '../light90/fixture.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-ticks90-'))
makeFixture(data, { rows: 600, agents: 4, output: 0.2, others: 30 })
const job = process.argv.includes('--job')
const o = await launch(path.resolve(process.argv[2]), data, { env: { ENSEMBLE_DEMO_SPEED: '6' } })
const WATCH = `(() => { const n = (window.ticks = {}); const who = () => (new Error().stack || '').split('\\n').slice(3, 7).map((l) => l.trim().replace(/^at /, '').replace(/\\(?file:.*\\/assets\\//, '(')).join(' < ');
  const count = (k, w) => { const id = k + ' ' + w; n[id] = (n[id] || 0) + 1 };
  const raf = window.requestAnimationFrame; window.requestAnimationFrame = (f) => { count('frame', who()); return raf.call(window, f) };
  for (const name of ['setTimeout', 'setInterval']) { const was = window[name]; window[name] = (f, ms, ...a) => { const w = who(); return was.call(window, (...x) => { count(name + ' ' + Math.round(ms || 0), w); return typeof f === 'function' ? f(...x) : undefined }, ms, ...a) } } })()`
try {
  await o.cdp('Page.enable'); await o.cdp('Page.addScriptToEvaluateOnNewDocument', { source: WATCH }); await o.cdp('Page.reload'); await wait(3000)
  await o.js(`window.S = () => window.__ensemble.getState(); window.sl = (ms) => new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 100 && !window.__ensemble?.getState().ready; i++) await sl(100); if (!S().env.demo) throw Error('Demo only')`)
  if (job) await o.js(`S().newChat(); await sl(300); void S().send('Add a pricing page with a checkout flow, and a hero image for it.'); await sl(3000); let calm = 0; for (let i = 0; i < 200 && calm < 8; i++) { await sl(300); calm = Object.values(S().agents).some((a) => a.phase !== 'idle' && a.phase !== 'error') || Object.values(S().tasks).flat().some((t) => t.status === 'running' || t.status === 'queued') ? 0 : calm + 1 }`)
  const look = async (name, code) => {
    await o.js(`${code}; await sl(6500); for (const k in ticks) delete ticks[k]`)
    await o.cdp('Performance.enable')
    const m = async () => Object.fromEntries((await o.cdp('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
    const a = await m(), s = await o.door('stats'); await wait(5000); const b = await m(), z = await o.door('stats')
    const t = await o.js(`return { ticks: Object.entries(ticks).sort((a, b) => b[1] - a[1]).slice(0, 9), anims: document.getAnimations().filter((a) => a.playState === 'running').map((a) => (a.animationName || a.transitionProperty || 'script') + ' on ' + a.effect.target?.tagName + '.' + String(a.effect.target?.className?.baseVal ?? a.effect.target?.className ?? '').slice(0, 70)) }`)
    console.log(`\n== ${name}: styles ${Math.round((b.RecalcStyleCount - a.RecalcStyleCount) / 5)}/s, tasks ${((b.TaskDuration - a.TaskDuration) * 20).toFixed(1)} %, window ${((z.cpu.window.cpu - s.cpu.window.cpu) * 20).toFixed(1)} %, gpu ${((z.cpu.gpu.cpu - s.cpu.gpu.cpu) * 20).toFixed(1)} %, main ${((z.cpu.main.cpu - s.cpu.main.cpu) * 20).toFixed(1)} %`)
    for (const [k, n] of t.ticks) console.log(`  ${(n / 5).toFixed(1)}/s  ${k}`)
    const by = {}; for (const x of t.anims) by[x] = (by[x] || 0) + 1
    for (const [k, n] of Object.entries(by)) console.log(`  animation ${n} x ${k}`)
  }
  if (job) { await look('chat after a job', `S().setView('chat')`); await look('result', `S().setView('result')`) }
  else await look('chat', `await S().openChat('c_small'); S().setView('chat')`)
  await look('live', `S().setView('live')`)
  await look('team', `S().setView('flow')`)
  await look('mission control', `S().setView('now')`)
  await look('start page', `S().newChat()`)
  if (!job) { await o.door('minimise', { on: true }); await look('minimised', `0`) }
  console.log(o.said.slice(0, 5).join('\n'))
} finally { await o.quit(); try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }) } catch { console.log('left behind', data) } }
process.exit(0)
