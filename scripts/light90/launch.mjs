// Opens a built Ensemble in demo mode with its own data folder, and gives the ways to ask it things: `door` to its main
// process (boot.mjs), `js` and `cdp` to its window. Used by the measuring scripts here and in scripts/speed90.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** Copies what the app looks for beside its build. */
function ready(dir) {
  for (const d of ['build', 'resources']) if (!fs.existsSync(path.join(dir, d))) fs.cpSync(d, path.join(dir, d), { recursive: true })
  fs.copyFileSync('scripts/light90/boot.mjs', path.join(dir, 'boot.mjs'))
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'ensemble', productName: 'Ensemble', version, type: 'module', main: 'boot.mjs' }))
}

/** Starts the program. `args`: for it. Gives its process and the way to its door; nothing looks at the window yet. */
export async function open(dir, data, { env: more = {}, minutes = 4 } = {}) {
  ready(dir)
  const env = { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_DATA: data, ENSEMBLE_NO_MICA: '1', BENCH_AT: String(Date.now()), ...more }
  for (const k of Object.keys(env)) if (/^(CLAUDECODE$|CLAUDE_|ELECTRON_RUN_AS_NODE$|ENSEMBLE_SCRIPT$|ENSEMBLE_HIDDEN$)/.test(k)) delete env[k]
  const child = spawn(createRequire(import.meta.url)('electron'), ['--remote-debugging-port=0', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', dir], { env, windowsHide: true })
  const limit = setTimeout(() => { console.error('took too long'); child.kill() }, minutes * 60_000)
  let log = ''
  const ports = await new Promise((yes, no) => {
    child.stderr.on('data', (d) => { log += d; const m = /127\.0\.0\.1:(\d+)\/devtools/.exec(log); const b = /BENCH DOOR (\d+)/.exec(log); if (m && b) yes([m[1], b[1]]) })
    child.on('exit', (code) => no(Error(`closed (${code})\n${log.slice(-3000)}`)))
  })
  child.stdout.resume()
  const door = async (what, body) => { const r = await fetch(`http://127.0.0.1:${ports[1]}/${what}`, { method: 'POST', body: JSON.stringify(body || {}) }); const t = await r.text(); if (!r.ok) throw Error(t); return JSON.parse(t) }
  const quit = async () => {
    await door('quit').catch(() => 0)
    await Promise.race([new Promise((r) => (child.exitCode === null ? child.on('exit', r) : r())), wait(8000).then(() => child.kill())])
    clearTimeout(limit)
  }
  return { child, ports, door, quit, log: () => log }
}

/** The same, with the window's own page to ask in. */
export async function launch(dir, data, opts) {
  const o = await open(dir, data, opts)
  let page
  for (let i = 0; i < 100 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${o.ports[0]}/json`)).json()).find((t) => t.type === 'page' && /index\.html/.test(t.url)); if (!page) await wait(150) }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const asked = new Map()
  const said = []
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') said.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') said.push(m.params.args.map((x) => x.description || x.value).join(' ')); const a = asked.get(m.id); if (a) { asked.delete(m.id); m.error ? a.no(Error(m.error.message)) : a.yes(m.result) } })
  const cdp = (method, params = {}) => new Promise((yes, no) => { asked.set(++id, { yes, no }); ws.send(JSON.stringify({ id, method, params })) })
  const js = async (code) => { const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value }
  await cdp('Runtime.enable'); await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }) // as if it were the window in use
  return { ...o, ws, asked, said, cdp, js }
}
