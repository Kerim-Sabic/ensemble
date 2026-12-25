// Starts a built Ensemble for measuring: the same app, with (1) its window put beyond the edge of the screen
// without taking the keyboard, (2) every byte its own process writes counted, (3) an agent program that is made
// up, so its pace is the same every run, and (4) a small local door for scripts/light90/bench.mjs to ask at.
import fs from 'node:fs'
import http from 'node:http'
import inspector from 'node:inspector'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import path from 'node:path'
import v8 from 'node:v8'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const { app, BrowserWindow, ipcMain } = createRequire(import.meta.url)('electron')
if (process.env.ENSEMBLE_DEMO !== '1' || !process.env.ENSEMBLE_DATA) process.exit(2)

// ---- the window: drawn like any other, never in the way ----
const at = { spawned: Number(process.env.BENCH_AT) || Date.now(), code: Date.now() }
app.once('ready', () => { at.ready = Date.now() })
BrowserWindow.prototype.show = function () { at.shown ??= Date.now(); this.showInactive() }
// When the message box can be typed in: there, laid out, and drawn.
app.once('browser-window-created', (_e, w) => {
  at.window = Date.now()
  w.webContents.once('dom-ready', () => {
    at.page = Date.now()
    w.webContents.executeJavaScript(`new Promise((r) => { const f = () => { const b = document.querySelector('textarea, [contenteditable=true]'); if (b && b.getClientRects().length && !document.getElementById('opening')) requestAnimationFrame(() => setTimeout(() => r([performance.timeOrigin + performance.now(), performance.getEntriesByType('longtask').length]), 0)); else setTimeout(f, 4) }; f() })`).then(([t]) => { at.box = t; if (process.env.BENCH_PROFILE) fs.writeFileSync(process.env.BENCH_PROFILE, JSON.stringify(ask('Profiler.stop').profile)) }, () => 0)
  })
})

// ---- bytes written ----
const io = { bytes: 0, writes: 0, files: {} }
const names = new Map()
const count = (file, n) => {
  io.bytes += n; io.writes++
  const f = path.basename(String(file)).replace(/\.\d+\..*tmp$|\.\d+\.tmp$/, '.tmp')
  io.files[f] = (io.files[f] || 0) + n
}
const size = (d) => (typeof d === 'string' ? Buffer.byteLength(d) : d?.byteLength || 0)
const { openSync, writeSync, writeFileSync, appendFileSync, closeSync } = fs
fs.openSync = (f, ...a) => { const fd = openSync(f, ...a); names.set(fd, f); return fd }
fs.closeSync = (fd) => { names.delete(fd); return closeSync(fd) }
fs.writeSync = (fd, d, ...a) => { const n = writeSync(fd, d, ...a); count(names.get(fd) || fd, n); return n }
fs.writeFileSync = (f, d, ...a) => { count(names.get(f) || f, size(d)); return writeFileSync(f, d, ...a) }
fs.appendFileSync = (f, d, ...a) => { count(names.get(f) || f, size(d)); return appendFileSync(f, d, ...a) }
const { open, writeFile, appendFile } = fs.promises
fs.promises.open = async (f, ...a) => {
  const h = await open(f, ...a)
  for (const m of ['writeFile', 'appendFile', 'write']) { const was = h[m].bind(h); h[m] = (d, ...r) => { count(f, size(d)); return was(d, ...r) } }
  return h
}
fs.promises.writeFile = (f, d, ...a) => { count(f, size(d)); return writeFile(f, d, ...a) }
fs.promises.appendFile = (f, d, ...a) => { count(f, size(d)); return appendFile(f, d, ...a) }

// ---- the hub, found through the window's own door ----
const session = new inspector.Session()
session.connect()
const ask = (method, params) => { let out; session.post(method, params, (e, r) => { if (e) throw Error(e.message || JSON.stringify(e)); out = r }); return out }
function findHub() {
  const f = ipcMain._invokeHandlers.get('ensemble')
  globalThis.__door = f
  const { result } = ask('Runtime.evaluate', { expression: 'globalThis.__door' })
  const { internalProperties } = ask('Runtime.getProperties', { objectId: result.objectId })
  const scopes = internalProperties.find((p) => p.name === '[[Scopes]]').value.objectId
  for (const s of ask('Runtime.getProperties', { objectId: scopes, ownProperties: true }).result) {
    if (!s.value?.objectId) continue
    for (const v of ask('Runtime.getProperties', { objectId: s.value.objectId, ownProperties: true }).result) {
      if (v.value?.className !== 'Hub') continue
      ask('Runtime.callFunctionOn', { objectId: v.value.objectId, functionDeclaration: 'function () { globalThis.__hub = this }' })
      return globalThis.__hub
    }
  }
  throw Error('no hub')
}

// ---- made-up agents ----
const WORDS = 'the parser reads each line of the table and keeps what it found so the next step can check it against the plan before anything is written'.split(' ')
let w = 0
const some = (n) => { let s = ''; for (let i = 0; i < n; i++) s += WORDS[w++ % WORDS.length] + (w % 90 ? ' ' : '.\n\n'); return s }
let serial = 0
/** 'talk': writes all the time. 'work': writes for three seconds, then runs a step for one, and so on. 'step': one step that runs and prints. */
function program(kindNow, host) {
  let kind = 'talk'
  let timers = []
  const every = (ms, f) => timers.push(setInterval(f, ms))
  const text = { id: '', all: '' }
  const say = () => { const t = some(5); text.all += t; host.emit({ type: 'text-delta', id: text.id, text: t }) }
  const begin = () => { text.id = `bt${++serial}`; text.all = ''; host.emit({ type: 'text-start', id: text.id }) }
  const end = () => host.emit({ type: 'text-end', id: text.id, text: text.all })
  let printed = ''
  let step = ''
  const start = () => { step = `bs${++serial}`; printed = ''; host.emit({ type: 'tool-start', id: step, name: 'Bash', input: { command: 'pnpm test', description: 'Run the tests' } }) }
  const print = () => { printed += `ok ${++serial} ${some(8)}\n`; host.emit({ type: 'tool-live', id: step, live: { kind: 'output', text: printed.slice(-6000) } }); host.emit({ type: 'tool-heartbeat', id: step }) }
  const done = () => host.emit({ type: 'tool-end', id: step, output: printed + some(400), isError: false })
  let begun = 0
  return {
    prepare() {},
    send() {
      sent.push(Date.now())
      kind = kindNow() || 'talk'
      begun = Date.now()
      host.emit({ type: 'session', sessionId: 'made-up', model: 'made-up' })
      if (kind === 'step') { start(); every(200, print) }
      else if (kind === 'talk') { begin(); every(50, say) }
      // Writes a file: its text arrives bit by bit, as when an agent writes code.
      else if (kind === 'code') {
        const next = () => { step = `bs${++serial}`; printed = ''; host.emit({ type: 'tool-start', id: step, name: 'Write', input: { file_path: `${process.env.ENSEMBLE_DATA}/project/src/new${serial}.ts` } }) }
        next()
        every(60, () => { printed += `  const ${some(1).trim()}${++serial} = read('${some(4).trim()}')\n`; host.emit({ type: 'tool-live', id: step, live: { kind: 'file', path: 'src/new.ts', change: 'write', text: printed.slice(-6000), lines: printed.split('\n').length - 1 } }); if (printed.length > 9000) { host.emit({ type: 'tool-end', id: step, output: 'ok', isError: false }); next() } })
      }
      else {
        begin()
        let n = 0
        every(50, () => { n = (n + 1) % 80; if (n === 60) { end(); start() } else if (n > 60) print(); else if (n === 0) { done(); begin() } else say() })
      }
    },
    steer: () => true,
    async interrupt() { this.stop('interrupted') },
    stop(status = 'done') { if (!timers.length) return; for (const t of timers) clearInterval(t); timers = []; host.emit({ type: 'turn-end', status, resultText: '', durationMs: Date.now() - begun }) },
    async setPermission() {},
    dispose() { for (const t of timers) clearInterval(t); timers = [] },
  }
}
const running = new Map()
const everyone = new Set()
/** When requests left for a program. */
const sent = []
let kinds = {}
const routes = {
  hub() { const hub = globalThis.__hub || findHub(); hub.buildRuntime = (s) => { const p = program(() => kinds[s.account.id], s.runtimeHost()); running.set(s.account.id, p); everyone.add(p); return p }; return { chats: hub.chats.size } },
  /** Starts agents: { ada: 'work', helper0: 'step' }. */
  start(q) {
    kinds = q
    const hub = globalThis.__hub
    const chat = hub.chats.get('c_long')
    for (const id of Object.keys(q)) {
      const a = hub.accounts.get(id)
      hub.session(chat, a).enqueue({ kind: 'team', text: 'go on', itemIds: [], origin: { kind: 'peer', name: 'Bench' } })
    }
    return { running: [...running.keys()] }
  },
  stop() { for (const p of everyone) p.stop(); return { busy: [...globalThis.__hub.sessions.values()].filter((s) => s.busy).length } },
  stats() {
    const cpu = {}
    for (const m of app.getAppMetrics()) {
      const k = m.type === 'Tab' ? 'window' : m.type === 'Browser' ? 'main' : m.type === 'GPU' ? 'gpu' : 'other'
      const c = (cpu[k] ||= { cpu: 0, mb: 0, pids: [] })
      c.cpu += m.cpu.cumulativeCPUUsage || 0
      c.mb += (m.memory.privateBytes || m.memory.workingSetSize) / 1024
      c.pids.push(m.pid)
    }
    return { at: Date.now(), cpu, io: { bytes: io.bytes, writes: io.writes, files: { ...io.files } }, pause: { max: delay.max / 1e6, p99: delay.percentile(99) / 1e6 } }
  },
  resetPause() { delay.reset(); return {} },
  profile(q) {
    if (q.on) { ask('Profiler.enable'); ask('Profiler.setSamplingInterval', { interval: 500 }); ask('Profiler.start'); return {} }
    return ask('Profiler.stop').profile
  },
  /** When things came during the start, in ms after the program was asked for. */
  begin() { return at.box ? Object.fromEntries(Object.entries(at).filter(([k]) => k !== 'spawned').map(([k, v]) => [k, Math.round(v - at.spawned)])) : null },
  /** Demo mode leaves the project map out: here it is part of what is measured. */
  map() { const h = globalThis.__hub || findHub(); if (!h.map) return { map: false }; h.host.projectMap = true; return { map: true } },
  sent(q) { if (q.clear) sent.length = 0; return sent },
  kinds(q) { kinds = q; return {} },
  minimise(q) { const w = BrowserWindow.getAllWindows()[0]; q.on ? w.minimize() : w.restore(); return {} },
  /** What is still held after everything unused was thrown away. */
  async kept() { v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc'); gc(); await new Promise((r) => setTimeout(r, 200)); gc(); const m = process.memoryUsage(); return { heap: m.heapUsed / 1e6, outside: m.external / 1e6 } },
  active() { const n = {}; for (const r of process.getActiveResourcesInfo()) n[r] = (n[r] || 0) + 1; return n },
  quit() { setTimeout(() => app.quit(), 50); return {} },
}
const delay = monitorEventLoopDelay({ resolution: 5 })
delay.enable()
http.createServer(async (req, res) => {
  let b = ''
  for await (const d of req) b += d
  try {
    const out = await routes[req.url.slice(1)](b ? JSON.parse(b) : {})
    res.end(JSON.stringify(out))
  } catch (e) { res.statusCode = 500; res.end(String(e.stack || e)) }
}).listen(0, '127.0.0.1', function () { process.stderr.write(`BENCH DOOR ${this.address().port}\n`) })

if (process.env.BENCH_PROFILE) { ask('Profiler.enable'); ask('Profiler.setSamplingInterval', { interval: 300 }); ask('Profiler.start') }
await import(pathToFileURL(path.join(import.meta.dirname, 'out/main/index.js')).href)
at.loaded = Date.now()
