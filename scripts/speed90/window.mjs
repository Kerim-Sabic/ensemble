// What the window does from its first byte to a usable message box: `node scripts/speed90/window.mjs <build folder> [runs]`
// prints the median times of a reload and keeps a processor profile of the last one (read it with scripts/light90/top.mjs).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch } from '../light90/launch.mjs'
import { makeFixture } from '../light90/fixture.mjs'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = path.resolve(process.argv[2]), runs = Number(process.argv[3] || 7)
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-window90-'))
makeFixture(data, { rows: 3000, agents: 5, output: 0.22, others: 298 })
const o = await launch(dir, data)
const got = []
try {
  await wait(2500)
  await o.cdp('Page.enable'); await o.cdp('Performance.enable')
  await o.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const f = () => { const b = document.querySelector('textarea, [contenteditable=true]'); if (b && b.getClientRects().length && !document.getElementById('opening')) requestAnimationFrame(() => setTimeout(() => { window.boxAt = performance.now() }, 0)); else setTimeout(f, 2) }; f(); const g = () => { if (window.__ensemble) { window.codeAt ??= performance.now(); if (window.__ensemble.getState().ready) { window.readyAt = performance.now(); return } } setTimeout(g, 1) }; g() })()` })
  for (let i = 0; i < runs; i++) {
    if (i === runs - 1) { await o.cdp('Profiler.enable'); await o.cdp('Profiler.setSamplingInterval', { interval: 200 }); await o.cdp('Profiler.start') }
    await o.cdp('Page.reload'); await wait(1800)
    const r = await o.js(`const n = performance.getEntriesByType('navigation')[0]; const s = performance.getEntriesByType('resource').filter((e) => /\\.js/.test(e.name)); return { html: n.responseEnd, scripts: Math.max(...s.map((e) => e.responseEnd)), code: window.codeAt, ready: window.readyAt, box: window.boxAt, files: s.length, kb: Math.round(s.reduce((a, e) => a + e.decodedBodySize, 0) / 1000) }`)
    if (i < runs - 1) got.push(r)
    else fs.writeFileSync(path.resolve(`.shots/speed/${path.basename(dir)}-window.cpuprofile`), JSON.stringify((await o.cdp('Profiler.stop')).profile))
    await wait(300)
  }
  const mid = (k) => { const s = got.map((x) => x[k]).sort((a, b) => a - b); return Math.round(s[s.length >> 1]) }
  console.log(path.basename(dir), JSON.stringify(Object.fromEntries(Object.keys(got[0]).map((k) => [k, mid(k)]))))
} finally { await o.quit(); try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }) } catch { console.log('left behind', data) } }
process.exit(0)
