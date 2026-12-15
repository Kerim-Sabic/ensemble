// End-to-end check of the Ensemble browser extension against a real Brave (or any Chromium), with a throwaway
// profile: the person's own browser profile is never touched. It builds the bridge, starts it on a test port
// list, loads the extension into a fresh profile, pairs through the real popup, and drives a local test page.
//   node scripts/brave-e2e.mjs [path to brave.exe]
// Exit code 0 when every check passed.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const browserExe = process.argv[2] || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe'
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-brave-e2e-'))
const dataDir = path.join(work, 'data')
const profile = path.join(work, 'profile')
const PAGE_PORT = 47311
const CDP_PORT = 47312
const ID = 'djihclokmkgapikibgidbpaolllnpdic'

let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${!ok && detail ? ` — ${detail}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms, step = 150) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    try {
      const v = await fn()
      if (v) return v
    } catch {
      /* keep trying */
    }
    await sleep(step)
  }
  return null
}

// ───────────── build the bridge ─────────────
const out = path.join(root, 'out', 'test', 'brave-bridge.mjs')
execFileSync(path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'rolldown.cmd' : 'rolldown'), ['src/main/hands/brave/bridge.ts', '--platform', 'node', '--format', 'esm', '--file', out], { cwd: root, stdio: 'pipe', shell: process.platform === 'win32' })
const { createBraveBridge } = await import(pathToFileURL(out).href)

// ───────────── a page to work on ─────────────
const FORM = `<!doctype html><html><head><title>Northwind order form</title></head><body style="font-family:sans-serif;margin:24px">
<h1>Northwind order form</h1>
<label>Your name <input id="name" name="name"></label>
<label>Password <input id="pw" type="password"></label>
<label>Size <select id="size"><option>Small</option><option>Medium</option><option>Large</option></select></label>
<button id="go" onclick="document.getElementById('out').textContent='Hello, '+document.getElementById('name').value+' ('+document.getElementById('size').value+')'">Send order</button>
<button id="ask" onclick="document.getElementById('asked').textContent=confirm('Cancel the Harbor Audio order?')?'confirmed':'kept'">Cancel order</button>
<p id="out"></p><p id="asked"></p>
<a href="/second">Second page</a>
<div style="height:3000px"></div><p id="bottom">The end of the Northwind form</p>
</body></html>`
const pages = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html')
  if (req.url.startsWith('/second')) return res.end('<!doctype html><title>Second page</title><h1>Harbor Audio, second page</h1>')
  res.end(FORM)
}).listen(PAGE_PORT, '127.0.0.1')
const base = `http://127.0.0.1:${PAGE_PORT}`

// ───────────── the bridge ─────────────
const logs = []
const bridge = createBraveBridge({ dataDir, source: path.join(root, 'extension'), log: (k, d) => logs.push(`${k}: ${d}`), ports: [47118, 47119, 47120, 47121], appVersion: 'test' })
await bridge.start()
check('bridge listens on 127.0.0.1', bridge.status().state === 'waiting' && bridge.status().port >= 47118, JSON.stringify(bridge.status()))
check('extension copied to the stable folder', fs.existsSync(path.join(bridge.folder, 'manifest.json')))
// The look of the popup and the icons come from another part of the work: stand-ins only if they are missing.
const pf = path.join(bridge.folder, 'popup.html')
if (!fs.existsSync(pf)) fs.writeFileSync(pf, '<!doctype html><meta charset="utf-8"><body data-state="unpaired"><input id="code"><button id="pair">Pair</button><p id="message"></p><p id="browser"></p><b id="agent-tabs"></b><ul id="activity"></ul><button id="stop">Stop</button><button id="resume">Resume</button><a id="unpair" href="#">Unpair</a><script type="module" src="popup.js"></script></body>')
fs.mkdirSync(path.join(bridge.folder, 'icons'), { recursive: true })
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
for (const s of [16, 32, 48, 128]) {
  const f = path.join(bridge.folder, 'icons', `icon${s}.png`)
  if (!fs.existsSync(f)) fs.writeFileSync(f, PNG)
}

// ───────────── security of the door, before any browser ─────────────
function rawUpgrade(origin) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: bridge.status().port, path: '/ensemble', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: origin } })
    req.on('response', (res) => resolve({ status: res.statusCode }))
    req.on('upgrade', (res, socket) => resolve({ status: 101, socket }))
    req.on('error', () => resolve({ status: 0 }))
    req.end()
  })
}
const page = await rawUpgrade('https://evil.example')
check('a web page (any other origin) is turned away', page.status === 403, `status ${page.status}`)

// A local program can claim the extension's origin; it still has to prove the secret.
const spoof = await rawUpgrade(`chrome-extension://${ID}`)
let spoofDenied = false
if (spoof.socket) {
  const frames = []
  spoof.socket.on('data', (d) => frames.push(d.toString('utf8')))
  await sleep(200)
  const mask = Buffer.from([1, 2, 3, 4])
  const body = Buffer.from(JSON.stringify({ t: 'auth', v: 1, nonce: 'x'.repeat(24), proof: '0'.repeat(64), ext: '9', browser: 'Fake' }))
  const masked = Buffer.from(body.map((b, i) => b ^ mask[i & 3]))
  spoof.socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | 126, body.length >> 8, body.length & 255]), mask, masked]))
  await sleep(400)
  spoofDenied = frames.join('').includes('"denied"')
  spoof.socket.destroy()
}
check('a program that claims to be the extension but cannot prove the secret is denied', spoofDenied)

// ───────────── the browser ─────────────
const browser = spawn(browserExe, [
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-sync',
  `--remote-debugging-port=${CDP_PORT}`,
  `--load-extension=${bridge.folder}`,
  `--disable-extensions-except=${bridge.folder}`,
  'about:blank',
], { stdio: 'ignore' })

let cdpWs
let cdpId = 0
const cdpWait = new Map()
async function cdp(method, params = {}, sessionId) {
  const id = ++cdpId
  cdpWs.send(JSON.stringify({ id, method, params, sessionId }))
  return new Promise((resolve, reject) => {
    cdpWait.set(id, { resolve, reject })
    setTimeout(() => cdpWait.has(id) && (cdpWait.delete(id), reject(new Error(`${method} timed out`))), 15000)
  })
}
let popupSession = null
async function popup(js) {
  const r = await cdp('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }, popupSession)
  return r.result?.value
}

try {
  const version = await until(() => fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).then((r) => r.json()), 20000)
  check('the browser started with a throwaway profile', !!version, 'no DevTools endpoint')
  cdpWs = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((r) => (cdpWs.onopen = r))
  cdpWs.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && cdpWait.has(m.id)) {
      const w = cdpWait.get(m.id)
      cdpWait.delete(m.id)
      m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result)
    }
  }
  const hasExt = await until(async () => (await cdp('Target.getTargets')).targetInfos.some((t) => t.url.startsWith(`chrome-extension://${ID}/`)), 15000)
  check('the extension loaded with its fixed ID', !!hasExt, `targets: ${JSON.stringify((await cdp('Target.getTargets')).targetInfos.map((t) => t.url))}`)

  // Pair the way a person would: a code from Ensemble, typed into the popup.
  const { code } = bridge.pair()
  const { targetId } = await cdp('Target.createTarget', { url: `chrome-extension://${ID}/popup.html` })
  popupSession = (await cdp('Target.attachToTarget', { targetId, flatten: true })).sessionId
  await until(() => popup('!!document.getElementById("code")'), 8000)
  check('the popup starts unpaired', (await until(() => popup('document.body.dataset.state'), 5000)) === 'unpaired')
  await popup(`document.getElementById('code').value=${JSON.stringify(code.slice(0, 4) + '-' + code.slice(4).toLowerCase())};document.getElementById('pair').click();true`)
  const paired = await until(() => bridge.status().state === 'connected', 20000)
  check('pairing with the code connects the browser', !!paired, JSON.stringify(bridge.status()) + ' ' + logs.join(' | '))
  check('the popup shows it is connected', (await until(() => popup('document.body.dataset.state === "connected" && document.body.dataset.state'), 8000)) === 'connected')
  const st = bridge.status()
  check('status names the browser and extension version', /brave|chrom/i.test(st.browser || '') && st.extensionVersion === '1.0.0', JSON.stringify(st))

  // ───────────── tabs ─────────────
  const before = await bridge.tabs()
  check('lists the open tabs', Array.isArray(before) && before.length >= 1, JSON.stringify(before))
  const tab = await bridge.newTab(`${base}/form`)
  const fresh = bridge.surface(tab.id, { frame() {}, changed() {}, closed() {} })
  check('a new tab with an address is ready to read when it is handed back', /Northwind order form/.test((await fresh.snapshot()).title))
  fresh.close()
  check('opens a tab of its own, marked as the agents\'', tab && tab.ours === true, JSON.stringify(tab))
  const groups = await until(async () => (await bridge.tabs()).find((t) => t.id === tab.id)?.ours, 5000)
  check('the tab sits in the Ensemble group', !!groups)

  const events = []
  const surface = bridge.surface(tab.id, { frame: () => {}, changed: () => events.push('changed'), closed: () => events.push('closed') })
  await surface.navigate(`${base}/form`)
  let snap = await surface.snapshot()
  check('reads the page as a numbered outline', /Northwind order form/.test(snap.title) && /Your name/.test(snap.outline), snap.outline.slice(0, 300))
  const refOf = (re) => {
    const line = snap.outline.split('\n').find((l) => /^\s*\[\d+\]/.test(l) && re.test(l))
    const m = line && /\[(\d+)\]/.exec(line)
    return m ? Number(m[1]) : undefined
  }
  const nameRef = refOf(/Your name/)
  if (process.env.E2E_DEBUG) console.log('OUTLINE\n' + snap.outline)
  await surface.type('Ada', { ref: nameRef })
  const sizeRef = refOf(/Size|Small/)
  await surface.select(sizeRef, 'Large')
  snap = await surface.snapshot()
  await surface.click({ ref: refOf(/Send order/) })
  const said = await surface.text()
  check('types, chooses and clicks like a person', /Hello, Ada \(Large\)/.test(said), said.slice(0, 300))

  // Keys: select all and delete in the name box, then type again.
  await surface.click({ ref: nameRef })
  await surface.press('Control+A Backspace')
  await surface.type('Ben', {})
  await surface.click({ ref: refOf(/Send order/) })
  check('keyboard shortcuts work (Control+A, Backspace)', /Hello, Ben/.test(await surface.text()))

  let refused = ''
  try {
    await surface.type('secret', { ref: refOf(/Password/) })
  } catch (e) {
    refused = e.message
  }
  check('refuses to type into a password box', /password box/i.test(refused), refused)

  // A confirm box: Cancel unless the action said accept.
  snap = await surface.snapshot()
  await surface.click({ ref: refOf(/Cancel order/) })
  let after = await surface.snapshot()
  check('a confirm box is answered Cancel by default, and said so', /answered Cancel/.test(after.notes.join(' ')) && /kept/.test(await surface.text()), after.notes.join(' '))
  await surface.acceptNext()
  await surface.click({ ref: refOf(/Cancel order/) })
  after = await surface.snapshot()
  check('with accept, the confirm box is answered OK', /confirmed/.test(await surface.text()), after.notes.join(' '))

  await surface.scroll('down', 2)
  snap = await surface.snapshot()
  check('scrolls the page', snap.scrollY > 0, `scrollY ${snap.scrollY}`)
  check('finds words on the page', await surface.find('The end of the Northwind form'))

  const pic = await surface.picture(process.env.E2E_SHOT || undefined)
  const dims = pic && jpegSize(Buffer.from(pic.data, 'base64'))
  check('takes a picture the size it says, matching positions on the page', !!pic && dims && dims.w === pic.width && dims.h === pic.height && pic.width === surface.width, JSON.stringify({ dims, w: pic?.width, h: pic?.height, sw: surface.width, sh: surface.height }))

  await surface.click({ x: 1, y: 1 })
  await surface.navigate(`${base}/second`)
  check('opens another address in the tab', /second page/i.test(surface.state().title), JSON.stringify(surface.state()))
  check('goes back', (await surface.history('back')) && /order form/i.test((await surface.snapshot()).title))
  check('goes forward', (await surface.history('forward')) && /second/i.test((await surface.snapshot()).title))
  check('reloads', await surface.history('reload'))

  let local = ''
  try {
    await surface.navigate('C:\\Users\\someone\\secret.txt')
  } catch (e) {
    local = e.message
  }
  check('will not open local files in the person\'s browser', /built-in browser/.test(local), local)

  // Only the allow-listed DevTools commands pass through the extension.
  let cookie = ''
  try {
    await bridgeCall('cdp.send', { tabId: tab.id, method: 'Network.getAllCookies', params: {} })
  } catch (e) {
    cookie = e.message
  }
  check('refuses DevTools commands outside its list (cookies)', /not allowed/i.test(cookie), cookie)

  // Agents may close only their own tabs.
  const theirs = (await bridge.tabs()).find((t) => !t.ours)
  let closeTheirs = ''
  try {
    await bridge.close(theirs.id)
  } catch (e) {
    closeTheirs = e.message
  }
  check("will not close the person's own tab", /only the tabs they opened/i.test(closeTheirs), closeTheirs)

  // Stop in the popup: nothing more can be done until Resume.
  await popup(`document.getElementById('stop').click();true`)
  await until(() => /Stop/.test(bridge.status().error || ''), 5000)
  let stoppedMsg = ''
  try {
    await surface.snapshot()
  } catch (e) {
    stoppedMsg = e.message
  }
  check('Stop in the popup halts the agents at once', /pressed Stop/i.test(stoppedMsg), stoppedMsg)
  await popup(`document.getElementById('resume').click();true`)
  await until(() => !bridge.status().error, 5000)
  const again = await surface.snapshot().then(() => true, () => false)
  check('Resume lets them continue', again)

  // Two agents at once, in two tabs of the same window: each gets exactly its own results.
  const tabB = await bridge.newTab(`${base}/second`)
  const other = bridge.surface(tabB.id, { frame() {}, changed() {}, closed() {} })
  await surface.navigate(`${base}/form`)
  snap = await surface.snapshot()
  const nameA = refOf(/Your name/)
  const sendA = refOf(/Send order/)
  const results = await Promise.all([
    (async () => {
      const seen = []
      for (const who of ['Cy', 'Dee', 'Eve']) {
        await surface.type(who, { ref: nameA })
        await surface.click({ ref: sendA })
        seen.push(/Hello, (\w+)/.exec(await surface.text())?.[1])
      }
      return seen.join(',')
    })(),
    (async () => {
      const seen = []
      for (let i = 0; i < 3; i++) {
        await other.navigate(`${base}/second?n=${i}`)
        seen.push((await other.snapshot()).title)
      }
      return seen.join(',')
    })(),
  ])
  check('two agents in two tabs of one window work at the same time without mixing up', results[0] === 'Cy,Dee,Eve' && results[1] === 'Second page,Second page,Second page', JSON.stringify(results))
  other.close()
  await bridge.close(tabB.id)

  // The mark on the tab: who works here and what they are doing, with Stop. Checked from the test's own
  // DevTools connection, which sees the page as the person does (the agent's pictures leave the mark out).
  const pageTarget = (await cdp('Target.getTargets')).targetInfos.find((t) => t.type === 'page' && t.url.startsWith(base))
  const pageSession = (await cdp('Target.attachToTarget', { targetId: pageTarget.targetId, flatten: true })).sessionId
  const onPage = async (js) => (await cdp('Runtime.evaluate', { expression: js, returnByValue: true }, pageSession)).result?.value
  bridge.activity(tab.id, { agent: 'Main', doing: 'Clicking “Send order”', color: '#ff7a59' })
  check('the tab shows who is working in it', !!(await until(() => onPage("!!document.querySelector('ensemble-mark')"), 5000)))
  const listed = await until(() => popup("[...document.querySelectorAll('#activity li')].map((l) => l.textContent).join('|')").then((t) => (/Main/.test(t || '') && /Send order/.test(t || '') ? t : null)), 5000)
  check('the popup lists the agent and what it is doing', !!listed, String(listed))
  if (process.env.E2E_MARK) {
    const shot = await cdp('Page.captureScreenshot', { format: 'png' }, pageSession)
    fs.writeFileSync(process.env.E2E_MARK, Buffer.from(shot.data, 'base64'))
  }
  const agentView = await surface.picture()
  check("the agent's own picture of the page still works with the mark on", !!agentView && agentView.width > 0)
  check('the mark is back on the page after the picture', (await onPage("getComputedStyle(document.querySelector('ensemble-mark')).display")) !== 'none')
  await surface.navigate(`${base}/form`)
  check('a new page in the tab gets the mark again', !!(await until(() => onPage("!!document.querySelector('ensemble-mark')"), 5000)))
  await onPage("window.__ensembleStop && window.__ensembleStop('stop'), true")
  check('Stop on the tab itself stops the agents', !!(await until(() => /Stop/.test(bridge.status().error || ''), 5000)), JSON.stringify(bridge.status()))
  check('and takes the mark away', !!(await until(async () => (await onPage("!!document.querySelector('ensemble-mark')")) === false, 5000)))
  await popup(`document.getElementById('resume').click();true`)
  await until(() => !bridge.status().error, 5000)
  bridge.activity(tab.id, null)

  await bridge.close(tab.id)
  check('closes its own tab',!!(await until(() => events.includes('closed'), 5000)), events.join(','))

  bridge.unpair()
  check('disconnecting in Ensemble forgets the browser', bridge.status().state === 'waiting')
  check('the popup says so', (await until(() => popup('document.body.dataset.state === "unpaired" && document.body.dataset.state'), 8000)) === 'unpaired')
} catch (e) {
  check('the run finished without an unexpected error', false, e.stack)
} finally {
  try {
    cdpWs?.close()
  } catch {
    /* gone */
  }
  browser.kill()
  await sleep(500)
  // Only the processes of the throwaway profile; the person's own browser is never touched.
  if (process.platform === 'win32') {
    try {
      execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='brave.exe' OR Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(work)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' })
    } catch {
      /* nothing left */
    }
  }
  await bridge.stop()
  pages.close()
  await sleep(800)
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

function bridgeCall(m, p) {
  // The driver has no general call; use a surface-less request through a throwaway surface link.
  return new Promise((resolve, reject) => {
    const s = bridge.surface(-1, { frame() {}, changed() {}, closed() {} })
    s.link.call(m, p).then(resolve, reject)
  })
}

function jpegSize(b) {
  for (let i = 2; i < b.length; ) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]
    const len = b.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }
    i += 2 + len
  }
  return null
}
