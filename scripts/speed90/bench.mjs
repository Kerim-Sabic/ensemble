// What a person waits for, measured on built apps in turns, so that whatever else the computer does weighs on all alike:
//   node scripts/speed90/bench.mjs old=.shots/speed/v87 new=.shots/speed/v90 --runs 5 --only start,switch
// Each folder holds `out` from `electron-vite build --outDir <folder>/out`. Always demo mode, made-up data in temp, one
// window at a time and beyond the edge of the screen. Parts: start, switch, type, scroll, send, idle, memory.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { open, launch } from '../light90/launch.mjs'
import { makeFixture, words } from '../light90/fixture.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1] }
const builds = args.filter((a) => /^\w+=/.test(a)).map((a) => a.split('=')).map(([name, dir]) => ({ name, dir: path.resolve(dir) }))
const RUNS = Number(opt('runs', 3))
const ONLY = opt('only', 'start,switch,type,send,idle,memory').split(',')
const PROFILE = opt('profile', '')
const OUT = path.resolve(opt('out', '.shots/speed/results'))
fs.mkdirSync(OUT, { recursive: true })
/** The job engine is part of the app since 10.0; in demo mode it has to be asked for. */
const ENGINE = { ENSEMBLE_ENGINE: '1' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const want = (p) => ONLY.includes(p)
const median = (l) => { const s = l.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b); return s.length ? +(s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2).toFixed(2) : undefined }

/** Share of all cores in use while `f` runs: what else the computer was doing. */
const load = () => os.cpus().reduce((a, c) => { const t = c.times; a[0] += t.user + t.sys + t.irq; a[1] += t.idle; return a }, [0, 0])
const busy = (a) => { const b = load(); const u = b[0] - a[0]; return Math.round((100 * u) / (u + b[1] - a[1])) }

function folder(big) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-speed90-'))
  if (big) {
    makeFixture(data, { rows: Number(opt('rows', 3000)), agents: 5, output: 0.22, others: 298 })
    // Five chats a day, going back two months.
    const list = path.join(data, 'chats.json'), chats = JSON.parse(fs.readFileSync(list, 'utf8'))
    fs.writeFileSync(list, JSON.stringify(chats.map((c, i) => ({ ...c, updatedAt: c.updatedAt - Math.floor(i / 5) * 864e5 }))))
    // A project to look things up in.
    for (let i = 0; i < 1200; i++) {
      const f = path.join(data, 'project', 'src', ['table', 'page', 'store', 'plan'][i % 4], `${words(1)}${i}.ts`)
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, Array.from({ length: 60 }, (_, l) => `export function ${words(1)}${i}_${l}(${words(1)}: string) { return ${words(1)} + '${words(4)}' }`).join('\n'))
    }
  } else {
    fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ onboarded: true, theme: 'light', smartTitles: false, worktrees: false, memoryEnabled: false, notifications: false, browser: false, computer: 'off', cleanup: false }))
    fs.writeFileSync(path.join(data, 'window.json'), JSON.stringify({ width: 1440, height: 900, x: 12000, y: 200 }))
  }
  return data
}
const away = (data) => { try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }) } catch { console.log('left behind', data) } }

const HELPERS = `window.S = () => window.__ensemble.getState(); window.sl = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 100 && !S().ready; i++) await sl(100); if (!S().env.demo) throw Error('Demo only');
  window.longs = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) longs.push([e.startTime, e.duration]) }).observe({ entryTypes: ['longtask'] });
  window.frame = () => new Promise(requestAnimationFrame);
  // Does something and says after how many ms it was on screen, and how long the window was held up in the second after.
  window.took = async (act, there) => { await sl(250); longs.length = 0; const t = performance.now(); act(); let n = 0; do { await frame() } while (!there() && ++n < 600); await new Promise((r) => setTimeout(r, 0)); const ms = performance.now() - t; await sl(900); return { ms: Math.round(ms * 10) / 10, held: Math.round(longs.reduce((a, [, d]) => a + d - 50, 0)), ...(n >= 600 ? { late: true } : {}) } };
  window.showsRow = (mark) => { const l = document.querySelectorAll('[data-b]'); return l.length > 0 && [...l].every((e) => e.dataset.b.includes(mark) || /^(end|time|day|more|gap)/.test(e.dataset.b)) || [...l].some((e) => e.dataset.b.includes(mark)) };`

async function start(b, big, r) {
  const data = folder(big)
  try {
    // The first start makes its folders. The ones after it are what a person has every day.
    for (const which of ['first', 'again', 'again']) {
      const o = await open(b.dir, data, { env: ENGINE })
      let t = null
      for (let i = 0; i < 400 && !t; i++) { t = await o.door('begin').catch(() => null); if (!t) await wait(50) }
      await wait(700)
      await o.quit()
      const at = `${big ? 'big' : 'empty'}.${which}`
      for (const [k, v] of Object.entries(t || {})) (r[at] ??= {})[k] = Math.min(v, r[at][k] ?? Infinity)
    }
  } finally { away(data) }
}

/** Processor use of each process over a stretch, as a share of one core in per cent. */
async function over(o, secs) {
  await o.cdp('Performance.enable')
  const m = async () => Object.fromEntries((await o.cdp('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
  await o.door('resetPause')
  const a = await o.door('stats'), ma = await m()
  await wait(secs * 1000)
  const z = await o.door('stats'), mz = await m()
  const s = (z.at - a.at) / 1000
  const out = {}
  for (const k of ['window', 'main', 'gpu', 'other']) out[k] = +(100 * ((z.cpu[k]?.cpu || 0) - (a.cpu[k]?.cpu || 0)) / s).toFixed(2)
  out.tasks = +(100 * (mz.TaskDuration - ma.TaskDuration) / s).toFixed(2)
  out.layouts = Math.round((mz.RecalcStyleCount - ma.RecalcStyleCount) / s)
  // Of the main process: its main thread in per cent of a core, kB written, writes, messages to the window, and stretches of over 50 ms of work in one piece.
  out.thread = +(100 * (z.thread - a.thread) / (z.at - a.at)).toFixed(2)
  out.kBps = +((z.io.bytes - a.io.bytes) / 1000 / s).toFixed(1)
  out.writes = +((z.io.writes - a.io.writes) / s).toFixed(2)
  out.messages = +((z.did.messages - a.did.messages) / s).toFixed(2)
  const held = z.blocks.slice(a.blocks.length)
  out.blocks = held.length
  out.blockMax = Math.max(0, ...held.map((x) => x.cpu))
  return out
}
const memory = async (o) => { const s = await o.door('stats'); return Object.fromEntries(Object.entries(s.cpu).map(([k, v]) => [k, Math.round(v.mb)])) }
const clear = async (o) => { await o.cdp('HeapProfiler.enable'); await o.cdp('HeapProfiler.collectGarbage'); await o.cdp('HeapProfiler.collectGarbage'); const k = await o.door('kept'); await wait(2500); const h = await o.cdp('Runtime.getHeapUsage'); return { windowHeap: +(h.usedSize / 1e6).toFixed(1), mainHeap: +k.heap.toFixed(1), nodes: (await o.cdp('Memory.getDOMCounters')).nodes, listeners: (await o.cdp('Memory.getDOMCounters')).jsEventListeners } }

const HARD = { ada: 'work', helper0: 'step', helper1: 'code', helper2: 'talk' }
/** Everything that needs a window that stays open. */
async function work(b, r) {
  const data = folder(true)
  const o = await launch(b.dir, data, { minutes: 6, env: ENGINE })
  const { js, door, cdp } = o
  try {
    for (let i = 0; i < 60 && !(await js('return !!window.__ensemble').catch(() => false)); i++) await wait(150)
    await js(HELPERS)
    await door('hub')
    const prof = async (part, f) => {
      if (PROFILE !== part) return f()
      await cdp('Profiler.enable'); await cdp('Profiler.setSamplingInterval', { interval: 300 }); await cdp('Profiler.start'); await door('profile', { on: true })
      const v = await f()
      fs.writeFileSync(path.join(OUT, `${b.name}-${part}-window.cpuprofile`), JSON.stringify((await cdp('Profiler.stop')).profile))
      fs.writeFileSync(path.join(OUT, `${b.name}-${part}-main.cpuprofile`), JSON.stringify(await door('profile', {})))
      return v
    }
    if (want('switch')) await prof('switch', async () => {
      const s = (r.switch = {})
      const step = async (name, act, there) => { const v = await js(`return took(() => { ${act} }, () => ${there})`); (s[name] ??= []).push(v) }
      const on = `document.querySelector('[data-b]')`
      for (let i = 0; i < 3; i++) {
        await step('small chat', `S().openChat('c_small')`, `showsRow('_small_')`)
        await step('another small chat', `S().openChat('c_more${i}')`, `showsRow('_c_more${i}_')`)
        await step('large chat', `S().openChat('c_long')`, `showsRow('_ada_')`)
        await step('Live', `S().setView('live')`, `S().view === 'live'`)
        await step('back to Chat', `S().setView('chat')`, on)
        if (await js(`return !!S().results`)) await step('Result', `S().setView('result')`, `S().view === 'result'`)
        await js(`S().setView('chat')`)
        await step('Team', `S().setView('flow')`, `S().view === 'flow'`)
        await js(`S().setView('chat')`)
        await step('Mission control', `S().setView('now')`, `S().view === 'now'`)
        await step('start page', `S().newChat()`, `!S().chatId && document.querySelector('textarea, [contenteditable=true]')?.getClientRects().length`)
        await js(`await sl(1200)`)
        // Let go of after a while: the next round reads it again.
        await js(`await S().openChat('c_more9'); await sl(5600)`)
      }
      for (const k of Object.keys(s)) s[k] = { ms: median(s[k].map((x) => x.ms)), held: median(s[k].map((x) => x.held)), late: s[k].some((x) => x.late) || undefined }
    })
    if (want('type') || want('scroll')) {
      await js(`await S().openChat('c_long', 'ada'); await sl(1500)`)
      await door('start', HARD); await wait(3000)
    }
    if (want('type')) for (const view of ['chat', 'live']) await prof('type', async () => {
      const t = (r[`type ${view}`] = {})
      await js(`S().setView('${view}'); await sl(1200); const el = document.querySelector('textarea, [contenteditable=true]'); if (!el) return; el.focus(); window.keys = []; window.watch?.disconnect(); window.watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'keydown') keys.push(e.duration) }); watch.observe({ type: 'event', durationThreshold: 16 }); longs.length = 0; window.gaps = []; let last = performance.now(); window.going = true; const f = (n) => { gaps.push(n - last); last = n; if (going) requestAnimationFrame(f) }; requestAnimationFrame((n) => { last = n; requestAnimationFrame(f) })`)
      if (!(await js(`return /TEXTAREA|DIV/.test(document.activeElement?.tagName) && !!document.activeElement.closest('textarea, [contenteditable=true]')`))) return
      const cpu = over(o, 11)
      for (let i = 0; i < 100; i++) { const c = 'the plan is '[i % 12]; for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: c, ...(type === 'keyDown' ? { text: c } : {}) }); await wait(80) }
      Object.assign(t, await cpu)
      // The browser counts keys in steps of 8 ms and leaves out those under 16: 100 keys were pressed.
      Object.assign(t, await js(`going = false; const s = [...keys, ...Array(Math.max(0, 100 - keys.length)).fill(8)].sort((a, b) => a - b); const l = longs.map((x) => x[1]); const g = gaps.sort((a, b) => a - b); return { keyP50: s[50], keyP95: s[95], keyMax: s.at(-1), longs: l.length, longest: Math.round(Math.max(0, ...l)), frameP95: +g[Math.floor(g.length * 0.95)].toFixed(1), slowFrames: g.filter((x) => x > 50).length }`))
      await js(`const e = document.activeElement; if (e.tagName === 'TEXTAREA') { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })) }`)
    })
    if (want('scroll')) await prof('scroll', async () => {
      await js(`S().setView('chat'); await sl(800); longs.length = 0; window.gaps = []; window.going = true; let last = 0; const f = (n) => { if (last) gaps.push(n - last); last = n; if (going) requestAnimationFrame(f) }; requestAnimationFrame(f)`)
      const box = await js(`const e = document.querySelector('[data-b]').getBoundingClientRect(); return [Math.round(e.left + e.width / 2), 400]`)
      for (let i = 0; i < 120; i++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box[0], y: box[1], deltaX: 0, deltaY: i < 80 ? -400 : 500 }); await wait(30) }
      r.scroll = await js(`going = false; const g = gaps.sort((a, b) => a - b); return { frameP50: +g[g.length >> 1].toFixed(1), frameP95: +g[Math.floor(g.length * 0.95)].toFixed(1), slowFrames: g.filter((x) => x > 50).length, longs: longs.length, longest: Math.round(Math.max(0, ...longs.map((x) => x[1]))) }`)
    })
    if (want('type') || want('scroll')) { await door('stop'); await wait(1500) }
    if (want('send')) await prof('send', async () => {
      const s = (r.send = {})
      await door('map')
      await door('kinds', { ada: 'talk', grace: 'talk' })
      const say = ['Find where the table is read and add a check for empty rows in src/table.', 'Change how the plan page sorts its rows and keep the order stable.', 'Fix the store so that it does not count a line twice when a page is read again.']
      const one = async (code) => { await door('sent', { clear: true }); const t = await js(`const t = Date.now(); void (async () => { ${code} })(); return t`); let l = []; for (let i = 0; i < 200 && !l.length; i++) { await wait(10); l = await door('sent') } await wait(300); await door('stop'); await wait(500); return l.length ? l[0] - t : undefined }
      const cold = [], warm = []
      for (let i = 0; i < 3; i++) {
        await js(`await S().openChat('c_more${20 + i}'); await sl(${i ? 2500 : 6000})`)
        cold.push(await one(`await S().send(${JSON.stringify(say[i])})`))
        warm.push(await one(`await S().send(${JSON.stringify(say[(i + 1) % 3])})`))
      }
      s.first = median(cold); s.next = median(warm)
      s.largeChat = median([await js(`await S().openChat('c_long', 'ada'); await sl(2500); return 0`).then(() => one(`await S().send(${JSON.stringify(say[0])})`)), await one(`await S().send(${JSON.stringify(say[1])})`)])
    })
    if (want('idle')) await prof('idle', async () => {
      const s = (r.idle = {})
      await js(`await S().openChat('c_small'); S().setView('chat'); document.activeElement?.blur(); await sl(7000)`)
      s.chat = await over(o, 8)
      await js(`await S().openChat('c_long', 'ada'); S().setView('live'); await sl(6000)`)
      s.live = await over(o, 8)
      await js(`S().setView('now'); await sl(3000)`)
      s.mission = await over(o, 8)
      await js(`S().newChat(); await sl(3000)`)
      s.startPage = await over(o, 8)
      await js(`await S().openChat('c_small'); S().setView('chat'); await sl(1000)`)
      await door('minimise', { on: true }); await wait(2500)
      s.minimised = await over(o, 8)
      s.resources = await door('active')
      await door('minimise', { on: false }); await wait(800)
    })
  } catch (e) { r.error = String(e.stack || e).slice(0, 600); r.log = o.said.join('\n').slice(0, 1500) } finally { await o.quit(); away(data) }
}

/** The demo team's own long job, so that pages, results and helper processes are part of it. */
async function memoryRun(b, r) {
  const data = folder(true)
  const o = await launch(b.dir, data, { env: { ENSEMBLE_DEMO_SPEED: '4', ...ENGINE }, minutes: 6 })
  const { js } = o
  const m = (r.memory = {})
  try {
    for (let i = 0; i < 60 && !(await js('return !!window.__ensemble').catch(() => false)); i++) await wait(150)
    await js(HELPERS); await wait(4000)
    m.start = { ...(await memory(o)), ...(await clear(o)) }
    await js(`S().newChat(); await sl(300); void S().send('Add a pricing page with a checkout flow, and a hero image for it.'); await sl(4000);
      let calm = 0; for (let i = 0; i < 260 && calm < 8; i++) { await sl(300); const at = Object.values(S().agents).some((a) => a.phase !== 'idle' && a.phase !== 'error') || Object.values(S().tasks).flat().some((t) => t.status === 'running' || t.status === 'queued'); calm = at ? 0 : calm + 1 }`)
    await wait(2000)
    m.job = await memory(o)
    if (want('idle')) {
      r.idle ??= {}
      if (await js(`return !!S().results`)) { await js(`S().setView('result'); await sl(4000)`); r.idle.resultStage = await over(o, 8) }
      await js(`S().setView('live'); await sl(3000)`); r.idle.liveAfterJob = await over(o, 8)
      await js(`S().setView('chat')`)
    }
    await js(`for (let i = 0; i < 20; i++) { await S().openChat(i === 9 ? 'c_long' : 'c_more' + i); await sl(350) }`)
    m.chats = await memory(o)
    await js(`await S().openChat('c_small'); await sl(1500); S().newChat(); await sl(12000)`)
    m.after = { ...(await memory(o)), ...(await clear(o)) }
    m.settled = await memory(o)
  } catch (e) { r.error = String(e.stack || e).slice(0, 600); r.log = o.said.join('\n').slice(0, 1500) } finally { await o.quit(); away(data) }
}

const all = []
for (let n = 1; n <= RUNS; n++) for (const b of n % 2 ? builds : [...builds].reverse()) {
  const r = { build: b.name, run: n }
  const l = load()
  if (want('start')) { r.start = {}; await start(b, false, r.start); await start(b, true, r.start) }
  if (['switch', 'type', 'scroll', 'send', 'idle'].some(want)) await work(b, r)
  if (want('memory')) await memoryRun(b, r)
  r.load = busy(l)
  all.push(r)
  if (r.error) console.log(b.name, n, r.error, r.log)
  fs.writeFileSync(path.join(OUT, `${opt('name', 'results')}.json`), JSON.stringify(all, null, 1))
}
/** Every number by its path, one column for each build: the median, and the lowest and highest beside it. */
const flat = (o, at = '', to = {}) => { for (const [k, v] of Object.entries(o)) typeof v === 'number' ? (to[at + k] = v) : v && typeof v === 'object' && flat(v, `${at}${k} · `, to); return to }
const rows = all.map((r) => [r.build, flat(r)])
const keys = [...new Set(rows.flatMap(([, f]) => Object.keys(f)))].filter((k) => k !== 'run')
console.log(['', ...builds.map((b) => b.name)].join('\t'))
for (const k of keys) console.log([k, ...builds.map((b) => { const l = rows.filter(([n]) => n === b.name).map(([, f]) => f[k]).filter((x) => x !== undefined); return l.length ? `${median(l)}${l.length > 1 ? ` (${Math.min(...l)}..${Math.max(...l)})` : ''}` : '-' })].join('\t'))
process.exit(0)
