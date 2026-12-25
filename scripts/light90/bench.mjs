// Measures how heavy a built Ensemble is with a long, busy, invented chat open. Builds to compare are run in
// turns, so whatever else the computer is doing weighs on both alike:
//   node scripts/light90/bench.mjs before=.shots/before after=.shots/after --runs 3 [--profile] [--only stream]
// Each folder holds `out` from `electron-vite build --outDir <folder>/out`. Always demo mode, own data in temp.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { feel } from './feel.mjs'
import { makeFixture } from './fixture.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1] }
const builds = args.filter((a) => /^\w+=/.test(a)).map((a) => a.split('=')).map(([name, dir]) => ({ name, dir: path.resolve(dir) }))
const RUNS = Number(opt('runs', 1))
const SECS = Number(opt('secs', 8))
const ONLY = opt('only', '')
const PROFILE = args.includes('--profile')
const OUT = path.resolve(opt('out', '.shots/light90'))
fs.mkdirSync(OUT, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const want = (part) => !ONLY || ONLY.split(',').includes(part)

/** Copies what the app looks for beside its build. */
function ready(dir) {
  for (const d of ['build', 'resources']) if (!fs.existsSync(path.join(dir, d))) fs.cpSync(d, path.join(dir, d), { recursive: true })
  fs.copyFileSync('scripts/light90/boot.mjs', path.join(dir, 'boot.mjs'))
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'ensemble', productName: 'Ensemble', version, type: 'module', main: 'boot.mjs' }))
}

async function run({ name, dir }, n) {
  ready(dir)
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-light90-'))
  const made = makeFixture(data, { oneLine: args.includes('--one-line'), others: want('feel') ? 6 : 0 })
  const env = { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_DATA: data, ENSEMBLE_NO_MICA: '1' }
  for (const k of Object.keys(env)) if (/^(CLAUDECODE$|CLAUDE_|ELECTRON_RUN_AS_NODE$|ENSEMBLE_SCRIPT$|ENSEMBLE_HIDDEN$)/.test(k)) delete env[k]
  const child = spawn(createRequire(import.meta.url)('electron'), ['--remote-debugging-port=0', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', dir], { env, windowsHide: true })
  const limit = setTimeout(() => { console.error('took too long'); child.kill() }, 240_000)
  let log = ''
  const ports = await new Promise((yes, no) => {
    child.stderr.on('data', (d) => { log += d; const m = /127\.0\.0\.1:(\d+)\/devtools/.exec(log); const b = /BENCH DOOR (\d+)/.exec(log); if (m && b) yes([m[1], b[1]]) })
    child.on('exit', (code) => no(Error(`closed (${code})\n${log.slice(-3000)}`)))
  })
  const door = async (what, body) => { const r = await fetch(`http://127.0.0.1:${ports[1]}/${what}`, { method: 'POST', body: JSON.stringify(body || {}) }); const t = await r.text(); if (!r.ok) throw Error(t); return JSON.parse(t) }
  let page
  for (let i = 0; i < 100 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${ports[0]}/json`)).json()).find((t) => t.type === 'page' && /index\.html/.test(t.url)); if (!page) await wait(150) }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const asked = new Map()
  const said = []
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') said.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') said.push(m.params.args.map((x) => x.description || x.value).join(' ')); const a = asked.get(m.id); if (a) { asked.delete(m.id); m.error ? a.no(Error(m.error.message)) : a.yes(m.result) } })
  const cdp = (method, params = {}) => new Promise((yes, no) => { asked.set(++id, { yes, no }); ws.send(JSON.stringify({ id, method, params })) })
  const js = async (code) => { const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value }
  await cdp('Runtime.enable'); await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }) // as if it were the window in use
  const out = { build: name, run: n, rows: made.rows, mb: +(made.bytes / 1e6).toFixed(1) }
  try {
    for (let i = 0; i < 60 && !(await js('return !!window.__ensemble').catch(() => false)); i++) await wait(150)
    await js(`window.S = () => window.__ensemble.getState(); window.sl = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 100 && !S().ready; i++) await sl(100); if (!S().env.demo) throw Error('Demo only')
      window.longs = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) longs.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] })
      await S().openChat('c_small'); await sl(1500)`)
    await door('hub')
    if (opt('css')) await js(`const s = document.createElement('style'); s.textContent = ${JSON.stringify(opt('css'))}; document.head.append(s)`)
    out.fps = await js(`let n = 0; const t = performance.now(); await new Promise((r) => { const f = () => { n++; performance.now() - t > 1000 ? r() : requestAnimationFrame(f) }; requestAnimationFrame(f) }); return n`)
    const prof = async (part, f) => {
      if (!PROFILE) return f()
      await cdp('Profiler.enable'); await cdp('Profiler.setSamplingInterval', { interval: 500 }); await cdp('Profiler.start'); await door('profile', { on: true })
      const r = await f()
      fs.writeFileSync(path.join(OUT, `${name}-${part}-window.cpuprofile`), JSON.stringify((await cdp('Profiler.stop')).profile))
      fs.writeFileSync(path.join(OUT, `${name}-${part}-main.cpuprofile`), JSON.stringify(await door('profile', {})))
      return r
    }
    /** Cores used by each process and bytes written over a stretch of time. */
    const over = async (part, secs, during) => {
      await js('longs.length = 0')
      const io = async () => (await cdp('Performance.getMetrics').catch(() => ({ metrics: [] }))).metrics
      await cdp('Performance.enable')
      await door('resetPause')
      const a = await door('stats'); const ma = await io()
      await prof(part, during || (() => wait(secs * 1000)))
      const b = await door('stats'); const mb = await io()
      const s = (b.at - a.at) / 1000
      const m = (k) => (mb.find((x) => x.name === k)?.value || 0) - (ma.find((x) => x.name === k)?.value || 0)
      const r = { secs: +s.toFixed(1) }
      for (const k of ['window', 'main', 'gpu']) r[k] = +((b.cpu[k].cpu - (a.cpu[k]?.cpu || 0)) / s).toFixed(3)
      r.mbps = +((b.io.bytes - a.io.bytes) / 1e6 / s).toFixed(3)
      r.files = Object.fromEntries(Object.entries(b.io.files).map(([f, v]) => [f, +((v - (a.io.files[f] || 0)) / 1e6).toFixed(2)]).filter(([, v]) => v > 0.05).sort((x, y) => y[1] - x[1]).slice(0, 5))
      r.pauseMax = Math.round(b.pause.max)
      r.script = +(m('ScriptDuration') / s).toFixed(3); r.layout = +((m('LayoutDuration') + m('RecalcStyleDuration')) / s).toFixed(3); r.layouts = Math.round(m('LayoutCount') / s)
      r.longs = await js('return longs.slice()'); r.longs = { n: r.longs.length, max: Math.max(0, ...r.longs) }
      return r
    }
    await door('resetPause')
    out.open = await prof('open', () => js(`longs.length = 0; const frame = () => new Promise(requestAnimationFrame); const t = performance.now(); let loaded = 0; const p = S().openChat('c_long').then(() => { loaded = performance.now() - t });
      await frame(); for (let i = 0; i < 900 && !document.querySelector('[data-b]'); i++) await frame();
      await frame(); const ms = performance.now() - t; await p; await sl(200); return { ms: Math.round(ms), loaded: Math.round(loaded) }`))
    out.open.longs = await js('return longs.slice()'); out.open.mainPause = Math.round((await door('stats')).pause.max)
    await wait(2500)
    if (await js(`return !document.querySelector('[data-b]')`)) throw Error('the chat did not draw')
    if (want('idle')) out.idle = await over('idle', SECS)
    if (want('stream')) {
      await door('start', { ada: 'talk', helper0: 'step' }); await wait(2500)
      out.stream = await over('stream', SECS)
      // What the window draws, by name and how long it took on every thread.
      if (args.includes('--trace')) {
        const got = []
        ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Tracing.dataCollected') got.push(...m.params.value); if (m.method === 'Tracing.tracingComplete') asked.get('trace')?.() })
        await cdp('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['cc', 'viz', 'gpu', 'blink', 'devtools.timeline', 'toplevel'] } })
        await wait(3000)
        await Promise.all([new Promise((r) => asked.set('trace', r)), cdp('Tracing.end')])
        const by = {}
        for (const e of got) if (e.ph === 'X' || e.ph === 'I') { const k = `${e.pid}/${e.tid} ${e.name}`; (by[k] ??= [0, 0]); by[k][0]++; by[k][1] += (e.tdur ?? e.dur ?? 0) / 1000 }
        fs.writeFileSync(path.join(OUT, `${name}-trace.json`), JSON.stringify(Object.entries(by).map(([k, [n, ms]]) => [k, +(n / 3).toFixed(1), +(ms / 30).toFixed(2)]).sort((x, y) => y[2] - x[2]).slice(0, 80), null, 0).replaceAll('],', '],\n'))
      }
      await door('stop'); await wait(1200)
    }
    if (want('work')) {
      await door('start', { ada: 'work', helper0: 'step' }); await wait(2500)
      out.work = await over('work', SECS)
      await door('stop'); await wait(1200)
    }
    if (want('type')) {
      await door('start', { ada: 'work', helper0: 'talk', helper1: 'work', helper2: 'talk', grace: 'work' }); await wait(2500)
      await js(`const el = document.querySelector('textarea, [contenteditable=true]'); if (!el) throw Error('no box'); el.focus(); window.lag = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'keydown') lag.push(e.duration) }).observe({ type: 'event', durationThreshold: 16 })`)
      out.type = await over('type', 0, async () => { for (let i = 0; i < 90; i++) { const c = 'the plan is '[i % 12]; for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: c, ...(type === 'keyDown' ? { text: c } : {}) }); await wait(90) } })
      out.type.keys = await js(`const s = lag.sort((a, b) => a - b); return { slow: s.length, p95: s[Math.floor(s.length * 0.95)] || 0, max: s.at(-1) || 0 }`)
      await door('stop'); await wait(1500)
    }
    // What a person does with a long chat, and must not notice any change in. Only with --only feel.
    if (ONLY && want('feel')) out.feel = await feel({ js, door, cdp })
    await cdp('HeapProfiler.enable'); await cdp('HeapProfiler.collectGarbage'); await cdp('HeapProfiler.collectGarbage'); await wait(3000)
    const s = await door('stats')
    out.memory = Object.fromEntries(Object.entries(s.cpu).map(([k, v]) => [k, Math.round(v.mb)]))
    out.heap = Math.round((await cdp('Runtime.getHeapUsage')).usedSize / 1e6)
    out.dom = await js('return document.querySelectorAll("*").length')
    if (args.includes('--shot')) fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    if (args.includes('--heap')) out.anims = await js(`return document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName + ' ' + (a.effect.target?.className?.baseVal ?? a.effect.target?.className ?? '').slice(0, 80))`)
  } catch (e) { out.error = String(e.stack || e); out.log = said.join('\n').slice(0, 2500) } finally {
    await door('quit').catch(() => 0)
    await Promise.race([new Promise((r) => child.on('exit', r)), wait(8000).then(() => child.kill())])
    clearTimeout(limit)
    try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { console.log('left behind', data) }
  }
  return out
}

const all = []
for (let n = 1; n <= RUNS; n++) for (const b of n % 2 ? builds : [...builds].reverse()) {
  const r = await run(b, n)
  all.push(r)
  console.log(JSON.stringify(r))
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(all, null, 1))
const mid = (l) => { const s = l.filter((x) => typeof x === 'number').sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : '-' }
const show = [['opens, ms', (r) => r.open?.ms], ['all agents in, ms', (r) => r.open?.loaded], ['longest task on open, ms', (r) => Math.max(0, ...(r.open?.longs || []))], ['main pause on open, ms', (r) => r.open?.mainPause]]
for (const part of ['idle', 'stream', 'work', 'type']) for (const k of ['window', 'gpu', 'main', 'mbps', 'pauseMax']) show.push([`${part}: ${k}`, (r) => r[part]?.[k]])
for (const part of ['stream', 'work', 'type']) show.push([`${part}: long tasks`, (r) => r[part]?.longs.n], [`${part}: longest`, (r) => r[part]?.longs.max])
show.push(['typing: p95 key, ms', (r) => r.type?.keys.p95], ['window MB', (r) => r.memory?.window], ['window heap MB', (r) => r.heap], ['main MB', (r) => r.memory?.main], ['gpu MB', (r) => r.memory?.gpu])
console.log('\nmedian of ' + RUNS + '\t' + builds.map((b) => b.name).join('\t'))
for (const [label, f] of show) if (all.some((r) => typeof f(r) === 'number')) console.log(label + '\t' + builds.map((b) => mid(all.filter((r) => r.build === b.name).map(f))).join('\t'))
process.exit(0)
