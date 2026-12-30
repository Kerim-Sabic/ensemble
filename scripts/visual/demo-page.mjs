// Starts the demo in a folder of its own and drives its page with real input (Chrome DevTools). Never a real account.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** `app`: a folder with a build. `shots`: where pictures go, or nothing. */
export async function openDemo({ app = '.', theme = 'light', shots = '', seconds = 75 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-input-'))
  const data = path.join(dir, 'data')
  fs.mkdirSync(data)
  if (shots) fs.mkdirSync(shots, { recursive: true })
  // Two invented accounts, so that the message box is open for writing.
  fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify(['Ada', 'Grace'].map((name, i) => ({ id: name.toLowerCase(), name, provider: 'claude', configDir: 'demo://' + name.toLowerCase(), accent: i ? 'teal' : 'clay', model: null, effort: null, role: null, enabled: true, createdAt: 1797962585036 + i }))))
  const env = { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_DATA: data, ENSEMBLE_NO_MICA: '1', ENSEMBLE_HIDDEN: process.platform === 'darwin' ? '0' : '1' }
  for (const k of Object.keys(env)) if (/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_CONFIG_DIR$|CLAUDE_PID$|ELECTRON_RUN_AS_NODE$|ENSEMBLE_SCRIPT$)/.test(k)) delete env[k]
  const child = spawn(createRequire(import.meta.url)('electron'), ['--remote-debugging-port=0', path.resolve(app)], { env, windowsHide: true })
  const limit = setTimeout(() => { console.error('Took too long'); child.kill(); process.exit(1) }, seconds * 1000)
  let log = ''
  const port = await new Promise((yes, no) => {
    child.stderr.on('data', (d) => { log += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(log); if (m) yes(m[1]) })
    child.on('exit', (code) => no(Error(`The demo closed (${code})\n${log}`)))
  })
  let page
  for (let i = 0; i < 100 && !page; i++) {
    page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && /index\.html|localhost/.test(t.url))
    if (!page) await wait(150)
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let n = 0
  const asked = new Map()
  const heard = new Map()
  /** The next event of that name. */
  const next = (method) => new Promise((r) => heard.set(method, r))
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); heard.get(m.method)?.(m.params); const a = asked.get(m.id); if (a) { asked.delete(m.id); m.error ? a.no(Error(m.error.message)) : a.yes(m.result) } })
  const cdp = (method, params = {}) => new Promise((yes, no) => { asked.set(++n, { yes, no }); ws.send(JSON.stringify({ id: n, method, params })) })
  const js = async (code) => {
    const r = await cdp('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  const shot = async (name) => {
    if (!shots) return
    const r = await cdp('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(r.data, 'base64'))
  }
  const click = async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) }) }
  const key = async (k, code = k, modifiers = 0) => { const vk = { Escape: 27, Tab: 9, Enter: 13, ArrowRight: 39, ArrowLeft: 37, ArrowUp: 38, ArrowDown: 40, End: 35, Home: 36, Backspace: 8, ' ': 32 }[k]; for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: k, code, modifiers, windowsVirtualKeyCode: vk, ...(k.length === 1 && type === 'keyDown' ? { text: k } : {}) }) }
  await cdp('Page.enable')
  // The window may still be on its way to the app's page.
  for (let i = 0; i < 40 && !(await js('return !!window.__ensemble').catch(() => false)); i++) await wait(150)
  await js(`window.sl = (ms) => new Promise((r) => setTimeout(r, ms)); window.S = () => window.__ensemble.getState()
    for (let i = 0; i < 120 && !(window.__ensemble && S().ready && S().env.demo); i++) await sl(100)
    if (!S().env.demo) throw Error('Demo only')
    await window.ensemble.updateSettings({ onboarded: true, theme: ${JSON.stringify(theme)} }); await sl(300)
    const chat = await window.ensemble.createChat({ cwd: S().env.home, title: 'Northwind launch' }); await S().openChat(chat.id); S().setView('chat'); await sl(900)`)
  const close = async () => {
    clearTimeout(limit)
    ws.close()
    const gone = child.exitCode != null || child.signalCode != null ? null : new Promise((r) => child.once('exit', r))
    child.kill()
    // Its helpers let go of their files a little later. On a busy computer that can take long: what is left then is a
    // folder in temp, not a failed check, and nobody waits for it.
    const tidy = async () => {
      await gone
      for (let i = 0; i < 20; i++) { await wait(300); try { await fs.promises.rm(dir, { recursive: true, force: true }); return true } catch { /* still in use */ } }
    }
    if (await Promise.race([tidy(), wait(9000)])) return
    console.error('Left behind: ' + dir)
  }
  return { cdp, next, js, shot, click, key, dir, close }
}

/** Runs named checks one after the other and says how it went. */
export async function runChecks(what, demo, steps) {
  let done = 0
  try {
    for (const [name, fn] of steps) { await fn(); done++; console.log('ok  ' + name) }
    console.log(`${what} passed: ${done} of ${steps.length}.`)
  } catch (e) {
    await demo.shot('failed').catch(() => undefined)
    console.error(`Failed: ${steps[done]?.[0]}\n`, e)
    process.exitCode = 1
  } finally {
    await demo.close()
  }
}
