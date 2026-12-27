// End-to-end check of "Your browser" against real browsers, each with a throwaway profile: the person's own
// browser profile is never touched. For each browser it builds the bridge and the agents' side (Hands), starts
// the bridge, loads the real extension into a fresh profile, pairs through the real popup, drives a local test
// page, and then runs the agents' real your_browser tool (Hands.toolsFor) against it: the questions the person
// is asked, tabs, reading, acting, closing, Stop, and what a teammate in the same chat sees.
//   node scripts/brave-e2e.mjs [--only brave|chrome] [--brave <brave.exe>] [--chrome <chrome.exe>]
// Browsers: Brave (installed) and Chrome for Testing (%LOCALAPPDATA%/ms-playwright/chromium-1255). A browser
// that is missing is a failure, not a skip. The popup and the icons are the real ones in extension/: there are
// no stand-ins. Output goes to out/test/brave-e2e/ (a log and a JSON file for each browser, and summary.json).
// Set E2E_POPUP=1 to capture the extension in light and dark in the output folder.
// Exit code 0 when every check of every browser passed.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const outDir = path.join(root, 'out', 'test', 'brave-e2e')
const ID = 'djihclokmkgapikibgidbpaolllnpdic'

// ───────────── what to run ─────────────
const argv = process.argv.slice(2)
const opt = (name) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const legacyBrave = argv[0] && !argv[0].startsWith('--') ? argv[0] : undefined
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
const TARGETS = [
  { name: 'brave', label: 'Brave', exe: opt('--brave') || legacyBrave || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', nameRe: /brave/i },
  { name: 'chrome', label: 'Chrome for Testing', exe: opt('--chrome') || path.join(LOCAL, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'), nameRe: /chrom/i },
].filter((t) => !opt('--only') || t.name === opt('--only'))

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
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} did not finish in ${ms / 1000}s`)), ms))])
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
function pngSize(b) {
  return b.length > 24 && b.readUInt32BE(0) === 0x89504e47 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null
}

// ───────────── build the bridge and the agents' side, once ─────────────
fs.mkdirSync(outDir, { recursive: true })
const entry = path.join(outDir, 'entry.ts')
fs.writeFileSync(entry, `export { createBraveBridge } from '../../../src/main/hands/brave/bridge'\nexport { PORTS } from '../../../src/main/hands/brave/protocol'\nexport { Hands } from '../../../src/main/hands/hands'\n`)
const bundle = path.join(outDir, 'bundle.mjs')
execFileSync(path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'rolldown.cmd' : 'rolldown'), [entry, '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--file', bundle, '--external', 'zod'], { cwd: root, stdio: 'pipe', shell: process.platform === 'win32' })
const { createBraveBridge, Hands, PORTS } = await import(pathToFileURL(bundle).href)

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

// ───────────── one browser ─────────────
async function runTarget(t) {
  const lines = []
  const failures = []
  let passed = 0
  let failed = 0
  const say = (s) => {
    lines.push(s)
    console.log(s)
  }
  const check = (name, ok, detail = '') => {
    if (ok) passed++
    else {
      failed++
      failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    }
    say(`${ok ? '  ok  ' : '  FAIL'} ${name}${!ok && detail ? ` — ${detail}` : ''}`)
  }
  say(`\n══ ${t.label} (${t.exe}) ══`)
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `ensemble-${t.name}-e2e-`))
  const dataDir = path.join(work, 'data')
  const profile = path.join(work, 'profile')
  const result = () => ({ browser: t.name, exe: t.exe, passed, failed, failures })
  const finishLog = () => {
    fs.writeFileSync(path.join(outDir, `${t.name}.log`), lines.join('\n') + `\n\n${passed} passed, ${failed} failed\n`)
    fs.writeFileSync(path.join(outDir, `${t.name}.json`), JSON.stringify({ ...result(), at: new Date().toISOString() }, null, 2))
  }

  if (!fs.existsSync(t.exe)) {
    check(`${t.label} is installed`, false, `not found: ${t.exe}`)
    fs.rmSync(work, { recursive: true, force: true })
    finishLog()
    return result()
  }
  const pages = http
    .createServer((req, res) => {
      res.setHeader('content-type', 'text/html')
      if (req.url.startsWith('/second')) return res.end('<!doctype html><title>Second page</title><h1>Harbor Audio, second page</h1>')
      res.end(FORM)
    })
    .listen(0, '127.0.0.1')
  await new Promise((r) => pages.once('listening', r))
  const pagePort = pages.address().port
  const base = `http://127.0.0.1:${pagePort}`
  const otherBase = `http://localhost:${pagePort}` // a second "site" for the questions about sites

  const logs = []
  const bridge = createBraveBridge({ dataDir, source: path.join(root, 'extension'), log: (k, d) => logs.push(`${k}: ${d}`), ports: [0], appVersion: 'test' })
  let browser
  let cdpWs
  let cdpId = 0
  const cdpWait = new Map()
  const cdp = async (method, params = {}, sessionId) => {
    const id = ++cdpId
    cdpWs.send(JSON.stringify({ id, method, params, sessionId }))
    return new Promise((resolve, reject) => {
      cdpWait.set(id, { resolve, reject })
      setTimeout(() => cdpWait.has(id) && (cdpWait.delete(id), reject(new Error(`${method} timed out`))), 15000)
    })
  }
  let popupSession = null
  const popup = async (js) => (await cdp('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }, popupSession)).result?.value
  const sessions = new Map()
  /** The test's own view of a page of the browser, as the person sees it (not through the extension). */
  const pageTarget = async (re) => (await cdp('Target.getTargets')).targetInfos.find((x) => x.type === 'page' && re.test(x.url))
  const onTarget = async (target, js) => {
    let sid = sessions.get(target.targetId)
    if (!sid) {
      sid = (await cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId
      sessions.set(target.targetId, sid)
    }
    return (await cdp('Runtime.evaluate', { expression: js, returnByValue: true }, sid)).result?.value
  }
  const onPageAt = async (re, js) => {
    const target = await pageTarget(re)
    return target ? onTarget(target, js) : undefined
  }

  try {
    // ───────────── the real popup and icons are there ─────────────
    await bridge.start()
    const st0 = bridge.status()
    // Keep the socket bound throughout. Only the throwaway copy may talk to this test's
    // port, and it must never try a running Ensemble instance, even after reconnecting.
    if (st0.state !== 'waiting' || !st0.port || PORTS.includes(st0.port)) throw new Error('Could not isolate the test bridge')
    const workerFile = path.join(bridge.folder, 'background.js')
    const worker = fs.readFileSync(workerFile, 'utf8')
    const declaration = /^const PORTS = (\[[\d, ]+\])/m
    const ports = worker.match(declaration)?.[1]
    if (!ports || JSON.stringify(JSON.parse(ports)) !== JSON.stringify(PORTS)) throw new Error('Extension and app disagree about bridge ports')
    fs.writeFileSync(workerFile, worker.replace(declaration, `const PORTS = [${st0.port}]`))
    check('production ports match and the test extension uses only the isolated bridge', fs.readFileSync(workerFile, 'utf8').match(declaration)?.[1] === `[${st0.port}]`)
    check('extension copied to the stable folder', fs.existsSync(path.join(bridge.folder, 'manifest.json')))
    const bundledVersion = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'manifest.json'), 'utf8')).version
    const needed = ['popup.html', 'popup.css', 'popup.js', 'background.js', 'mark.js', 'icons/mark.svg']
    check('the real popup, its style and the mark are in the extension (no stand-ins)', needed.every((f) => fs.existsSync(path.join(bridge.folder, f))), needed.filter((f) => !fs.existsSync(path.join(bridge.folder, f))).join(', '))
    const popupHtml = fs.existsSync(path.join(bridge.folder, 'popup.html')) ? fs.readFileSync(path.join(bridge.folder, 'popup.html'), 'utf8') : ''
    check('the popup is the designed one', /popup\.css/.test(popupHtml) && /data-state/.test(popupHtml) && ['code', 'pair', 'stop', 'resume', 'unpair', 'activity', 'agent-tabs'].every((i) => popupHtml.includes(`id="${i}"`)), popupHtml.slice(0, 120))
    const iconBad = []
    for (const s of [16, 32, 48, 128]) {
      const f = path.join(bridge.folder, 'icons', `icon${s}.png`)
      const dims = fs.existsSync(f) ? pngSize(fs.readFileSync(f)) : null
      if (!dims || dims.w !== s || dims.h !== s) iconBad.push(`icon${s}.png ${dims ? `${dims.w}x${dims.h}` : 'missing'}`)
    }
    check('the four icons are real PNGs of the sizes the manifest names', iconBad.length === 0, iconBad.join(', '))
    if (!needed.every((f) => fs.existsSync(path.join(bridge.folder, f))) || iconBad.length) throw new Error('the extension in extension/ is incomplete, so there is nothing real to load')

    // ───────────── the agents' side, built before the browser connects ─────────────
    const settings = { yourBrowser: 'ask', browser: false, computer: 'off' }
    const events = []
    const updates = []
    let changed = 0
    const hands = new Hands(
      {
        dataDir,
        settings: () => settings,
        updateSettings: (p) => {
          updates.push(p)
          Object.assign(settings, p)
        },
        emit: (e) => events.push(e),
        frame: () => undefined,
        stop: () => undefined,
        changed: () => void changed++,
      },
      { brave: bridge },
    )
    const asked = []
    let answers = []
    const makeSession = (chatId, name, accent = 'violet', permission = 'ask') => {
      const s = {
        key: `${chatId}:${name}`,
        chat: { id: chatId, permission },
        account: { id: `acct-${name}`, name, accent },
        busy: true,
        items: [],
        add(i) {
          this.items.push(i)
        },
        patch(id, p) {
          Object.assign(this.items.find((i) => i.id === id) || {}, p)
        },
        emit() {},
        async askPermission(ask) {
          asked.push(ask)
          await sleep(30)
          // The person's answers, in order. Nothing queued is an unexpected question: said no to, and reported.
          if (!answers.length) {
            unexpected.push(ask.title)
            return { decision: 'deny' }
          }
          return { decision: answers.shift() }
        },
      }
      return s
    }
    const unexpected = []
    const toolOf = (s) => hands.toolsFor(s).find((x) => x.name === 'your_browser')
    /** One call of the real tool, with the person's answers lined up. */
    const use = async (s, args, ...decisions) => {
      answers = [...decisions]
      const mark = asked.length
      const tool = toolOf(s)
      if (!tool) return { text: 'TOOL NOT OFFERED', images: [], isError: true, asks: [], leftover: decisions.length }
      let out
      try {
        out = await withTimeout(tool.run(args), 60000, JSON.stringify(args))
      } catch (e) {
        out = `CALL FAILED: ${e.message}`
      }
      const o = typeof out === 'string' ? { text: out } : out
      return { text: o.text, images: o.images || [], isError: !!o.isError, asks: asked.slice(mark).map((a) => a.title), leftover: answers.length }
    }
    const refOf = (text, re) => {
      const line = text.split('\n').find((l) => /^\s*\[\d+\]/.test(l) && re.test(l))
      const m = line && /\[(\d+)\]/.exec(line)
      return m ? Number(m[1]) : undefined
    }

    const lead = makeSession('chat-main', 'Tester')
    const mate = makeSession('chat-main', 'Mate', 'teal')
    check('before the browser is connected, agents are not offered your_browser', !hands.abilities().yourBrowser && !toolOf(lead))

    // ───────────── security of the door, before any browser ─────────────
    const rawUpgrade = (origin) =>
      new Promise((resolve) => {
        const req = http.request({ host: '127.0.0.1', port: bridge.status().port, path: '/ensemble', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: origin } })
        req.on('response', (res) => resolve({ status: res.statusCode }))
        req.on('upgrade', (res, socket) => resolve({ status: 101, socket }))
        req.on('error', () => resolve({ status: 0 }))
        req.end()
      })
    const pageTry = await rawUpgrade('https://evil.example')
    check('a web page (any other origin) is turned away', pageTry.status === 403, `status ${pageTry.status}`)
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
    // Port 0: the browser picks a free DevTools port and says which in DevToolsActivePort. No fixed port to collide on.
    browser = spawn(
      t.exe,
      [
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-sync',
        '--remote-debugging-port=0',
        `--load-extension=${bridge.folder}`,
        `--disable-extensions-except=${bridge.folder}`,
        '--disable-features=DisableLoadExtensionCommandLineSwitch',
        'about:blank',
      ],
      { stdio: 'ignore' },
    )
    const active = await until(() => {
      const f = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)
      return f[0] && f[1] ? { port: Number(f[0]), path: f[1] } : null
    }, 30000)
    check(`${t.label} started with a throwaway profile`, !!active, 'no DevToolsActivePort')
    if (!active) throw new Error('the browser did not start')
    const version = await until(() => fetch(`http://127.0.0.1:${active.port}/json/version`).then((r) => r.json()), 20000)
    check('its DevTools endpoint answers', !!version, 'no /json/version')
    say(`        ${version?.Browser || '?'} · DevTools port ${active.port} · bridge port ${bridge.status().port} · page port ${pagePort}`)
    cdpWs = new WebSocket(`ws://127.0.0.1:${active.port}${active.path}`)
    await new Promise((r, rej) => ((cdpWs.onopen = r), (cdpWs.onerror = () => rej(new Error('DevTools websocket failed')))))
    cdpWs.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.id && cdpWait.has(m.id)) {
        const w = cdpWait.get(m.id)
        cdpWait.delete(m.id)
        m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result)
      }
    }
    const hasExt = await until(async () => (await cdp('Target.getTargets')).targetInfos.some((x) => x.url.startsWith(`chrome-extension://${ID}/`)), 15000)
    check('the extension loaded with its fixed ID', !!hasExt, `targets: ${JSON.stringify((await cdp('Target.getTargets')).targetInfos.map((x) => x.url))}`)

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
    check('status names the browser and bundled extension version', t.nameRe.test(st.browser || '') && !!bundledVersion && st.extensionVersion === bundledVersion && !st.outdated, JSON.stringify(st))
    check('the app is told the browser came and the agents are offered the tool', events.some((e) => e.type === 'brave' && e.status.state === 'connected') && changed >= 1 && hands.abilities().yourBrowser && !!toolOf(lead), `changed ${changed}`)

    // ───────────── tabs, straight through the bridge ─────────────
    const before = await bridge.tabs()
    check('lists the open tabs', Array.isArray(before) && before.length >= 1, JSON.stringify(before))
    const tab = await bridge.newTab(`${base}/form`)
    const countIs = (n) => until(() => popup("document.getElementById('agent-tabs').textContent === " + JSON.stringify(String(n))), 3000)
    check('an open agent tab counts before an agent attaches to it', !!(await countIs(1)), 'displayed ' + await popup("document.getElementById('agent-tabs').textContent"))
    const fresh = bridge.surface(tab.id, { frame() {}, changed() {}, closed() {} })
    check('a new tab with an address is ready to read when it is handed back', /Northwind order form/.test((await fresh.snapshot()).title))
    fresh.close()
    check("opens a tab of its own, marked as the agents'", tab && tab.ours === true, JSON.stringify(tab))
    check('the tab sits in the Ensemble group', !!(await until(async () => (await bridge.tabs()).find((x) => x.id === tab.id)?.ours, 5000)))

    const events2 = []
    const surface = bridge.surface(tab.id, { frame: () => {}, changed: () => events2.push('changed'), closed: () => events2.push('closed') })
    await surface.navigate(`${base}/form`)
    let snap = await surface.snapshot()
    check('reads the page as a numbered outline', /Northwind order form/.test(snap.title) && /Your name/.test(snap.outline), snap.outline.slice(0, 300))
    const snapRef = (re) => refOf(snap.outline, re)
    const nameRef = snapRef(/Your name/)
    await surface.type('Ada', { ref: nameRef })
    await surface.select(snapRef(/Size|Small/), 'Large')
    snap = await surface.snapshot()
    await surface.click({ ref: snapRef(/Send order/) })
    const sentForm = await surface.text()
    check('types, chooses and clicks like a person', /Hello, Ada \(Large\)/.test(sentForm), sentForm.slice(0,260))
    await surface.click({ ref: nameRef })
    await surface.press('Control+A Backspace')
    await surface.type('Ben', {})
    await surface.click({ ref: snapRef(/Send order/) })
    check('keyboard shortcuts work (Control+A, Backspace)', /Hello, Ben/.test(await surface.text()))
    let refused = ''
    try {
      await surface.type('secret', { ref: snapRef(/Password/) })
    } catch (e) {
      refused = e.message
    }
    check('refuses to type into a password box', /password box/i.test(refused), refused)
    snap = await surface.snapshot()
    await surface.click({ ref: snapRef(/Cancel order/) })
    let after = await surface.snapshot()
    check('a confirm box is answered Cancel by default, and said so', /answered Cancel/.test(after.notes.join(' ')) && /kept/.test(await surface.text()), after.notes.join(' '))
    await surface.acceptNext()
    await surface.click({ ref: snapRef(/Cancel order/) })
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
    check("will not open local files in the person's browser", /built-in browser/.test(local), local)
    const bridgeCall = (m, p) => {
      const s = bridge.surface(-1, { frame() {}, changed() {}, closed() {} })
      return s.link.call(m, p)
    }
    let cookie = ''
    try {
      await bridgeCall('cdp.send', { tabId: tab.id, method: 'Network.getAllCookies', params: {} })
    } catch (e) {
      cookie = e.message
    }
    check('refuses DevTools commands outside its list (cookies)', /not allowed/i.test(cookie), cookie)
    const theirs = (await bridge.tabs()).find((x) => !x.ours)
    let closeTheirs = ''
    try {
      await bridge.close(theirs.id)
    } catch (e) {
      closeTheirs = e.message
    }
    check("will not close the person's own tab", /only the tabs they opened/i.test(closeTheirs), closeTheirs)

    // Test the real popup page against IDs in this disposable profile. Neither a
    // group name nor the presence of a debugger is proof the agent opened a tab.
    const activeInWindow = id => until(() => popup('chrome.tabs.get('+id+').then(tab=>tab.active)'), 3500)
    const clickTab = (list,id) => popup(`document.querySelector('#${list} li[data-tab-id="${id}"] button')?.click();true`)
    const capturePopup = async (screen) => {
      if (!process.env.E2E_POPUP) return
      for (const theme of ['light','dark']) {
        await cdp('Emulation.setEmulatedMedia', { features:[{name:'prefers-color-scheme',value:theme}] }, popupSession)
        await sleep(100)
        const height = await popup('Math.ceil(document.body.getBoundingClientRect().height)')
        const shot = await cdp('Page.captureScreenshot', {
          format:'png', captureBeyondViewport:true, clip:{x:0, y:0, width:320, height, scale:2},
        }, popupSession)
        fs.writeFileSync(path.join(outDir, t.name+'-'+screen+'-'+theme+'.png'),Buffer.from(shot.data,'base64'))
      }
    }
    const backgroundTab = await bridge.newTab(base+'/second?private=do-not-show')
    check('the popup counts two tabs, including one with no attachment', !!(await countIs(2)))
    await popup("document.getElementById('toggle-tabs')?.click();true")
    check("the user's tabs stay out of the list", !!(await popup(`document.querySelectorAll('#owned-list li').length===2 && !document.querySelector('#owned-list li[data-tab-id="${theirs.id}"]')`)))
    check('the tab list labels the site without the query string', !!(await popup("document.querySelector('#owned-list')?.innerText.includes('127.0.0.1') && !document.querySelector('#owned-list')?.innerText.includes('private=')")))
    check('the popup leaves the active tab alone until clicked', !!(await activeInWindow(backgroundTab.id)))
    await clickTab('owned-list',tab.id)
    check('clicking a tab in the list selects the requested tab', !!(await activeInWindow(tab.id)))
    await capturePopup('tabs')
    await bridge.close(backgroundTab.id)
    check('the list shrinks when one tab closes', !!(await countIs(1)))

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
    check('the popup shows the stopped state', (await until(() => popup('document.body.dataset.state === "stopped" && document.body.dataset.state'), 5000)) === 'stopped')
    check('Stop leaves the tab open and in the popup count', !!(await countIs(1)), 'displayed ' + await popup("document.getElementById('agent-tabs').textContent"))
    await capturePopup('stopped-tabs')
    const personal = await popup(`chrome.tabs.get(${tab.id}).then(t=>chrome.tabs.create({windowId:t.windowId,active:true,url:'about:blank'})).then(t=>t.id)`)
    check('a personal tab in the same window is not counted', Number.isInteger(personal) && !!(await activeInWindow(personal)) && !!(await countIs(1)))
    await clickTab('owned-list',tab.id)
    check('inspecting an agent tab while stopped does not Resume or restore access', !!(await activeInWindow(tab.id)) && /Stop/.test(bridge.status().error || '') && !toolOf(lead))
    await popup("document.getElementById('toggle-tabs')?.click();true")
    // Leave only the original personal about:blank for the target-identity check below.
    await popup(`chrome.tabs.remove(${personal}).then(()=>true)`)
    const stopCopy = await popup('document.querySelector(".pane-stopped").innerText')
    check('the popup explains temporary approvals and the exceptions', /temporary approvals/.test(stopCopy) && /Ask first/.test(stopCopy) && /Always and Full access/.test(stopCopy), stopCopy)
    await popup(`document.getElementById('resume').click();true`)
    await until(() => !bridge.status().error, 5000)
    check('Resume lets them continue', await surface.snapshot().then(() => true, () => false))

    // Two agents at once, in two tabs of the same window: each gets exactly its own results.
    const tabB = await bridge.newTab(`${base}/second`)
    const other = bridge.surface(tabB.id, { frame() {}, changed() {}, closed() {} })
    await surface.navigate(`${base}/form`)
    snap = await surface.snapshot()
    const nameA = snapRef(/Your name/)
    const sendA = snapRef(/Send order/)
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
    bridge.activity(tab.id,{agent:'Main',doing:'Checking the order details',color:'#eb6943'})
    bridge.activity(tabB.id,{agent:'Studio',doing:'Reading the delivery options',color:'#7c5cff'})
    check('each live agent has a tab button', !!(await until(()=>popup("document.querySelectorAll('#activity li button').length===2"),3000)))
    await capturePopup('live')
    await clickTab('activity',tabB.id)
    check('the second agent takes you to the second tab', !!(await activeInWindow(tabB.id)))
    await clickTab('activity',tab.id)
    check('the first agent takes you back to its own tab', !!(await activeInWindow(tab.id)))
    await popup(`window.followButton=document.querySelector('#activity li[data-tab-id="${tab.id}"] button');followButton?.focus();true`)
    bridge.activity(tab.id,{agent:'Main',doing:'Checking the quantity',color:'#eb6943'})
    check('a changing activity label keeps keyboard focus on the same tab', !!(await until(()=>popup("window.followButton?.textContent.includes('quantity') && document.activeElement === window.followButton"),3000)))
    bridge.activity(tabB.id,null)
    other.close()
    await bridge.close(tabB.id)

    // The mark on the tab: who works here and what they are doing, with Stop. Seen from the test's own DevTools connection.
    const onPage = (js) => onPageAt(new RegExp(`^${base.replace(/[.]/g, '\\.')}`), js)
    bridge.activity(tab.id, { agent: 'Main', doing: 'Clicking “Send order”', color: '#ff7a59' })
    check('the tab shows who is working in it', !!(await until(() => onPage("!!document.querySelector('ensemble-mark')"), 5000)))
    const listed = await until(() => popup("[...document.querySelectorAll('#activity li')].map((l) => l.textContent).join('|')").then((x) => (/Main/.test(x || '') && /Send order/.test(x || '') ? x : null)), 5000)
    check('the popup lists the agent and what it is doing', !!listed, String(listed))
    check('the popup knows an agent is working', (await popup('document.body.dataset.working')) === 'yes')
    if (process.env.E2E_MARK) {
      const target = await pageTarget(/^http:\/\/127\.0\.0\.1/)
      const shot = await cdp('Page.captureScreenshot', { format: 'png' }, sessions.get(target.targetId))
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
    check('closes its own tab', !!(await until(() => events2.includes('closed'), 5000)), events2.join(','))
    check('the popup stops saying an agent is working', !!(await until(async () => (await popup('document.body.dataset.working')) === 'no', 5000)))

    check('the tab switcher disables when the last owned tab closes', !!(await countIs(0)) && !!(await popup("document.querySelector('#toggle-tabs')?.disabled && !document.querySelector('#owned-list li')")))
    // ═════════════ the agents' real tool: Hands.toolsFor(session) → your_browser ═════════════
    say('  — the agents\' your_browser tool —')
    const name = bridge.status().browser.replace(/\s+[\d.]+$/, '')
    const tool = toolOf(lead)
    check('the tool is named your_browser and names the browser it works in', !!tool && new RegExp(`user's own ${name}`).test(tool.description) && /Act carefully/.test(tool.description), tool?.description.slice(0, 120))
    check('its schema has action and tab', !!tool && 'action' in tool.schema && 'tab' in tool.schema)

    // The first use in a chat asks the person, naming the agent and the browser; a no changes nothing.
    const tabsBefore = (await bridge.tabs()).length
    const no1 = await use(lead, { action: 'tabs' }, 'deny')
    check('the first use in a chat asks the person, naming the agent and the browser', no1.asks.length === 1 && no1.asks[0] === `Tester wants to use your ${name}` && asked.at(-1).toolName === 'mcp__team__your_browser' && asked.at(-1).canRemember === true, JSON.stringify(no1.asks))
    check('a no is told to the agent plainly, and nothing was looked at', /did not allow use of their own browser in this chat/.test(no1.text) && lead.items.filter((i) => i.kind === 'screen').length === 0, no1.text)
    const yes1 = await use(lead, { action: 'tabs' }, 'allow')
    check('after a yes the real tabs are listed: whose they are, which is in front', yes1.asks.length === 1 && yes1.text.startsWith(`Your ${name} · ${tabsBefore === 1 ? '1 tab is open' : `${tabsBefore} tabs are open`}`) && /\[tab \d+\] .*(the user's own)/.test(yes1.text), yes1.text.slice(0, 300))
    const mineAgain = await use(lead, { action: 'tabs' })
    const matesList = await use(mate, { action: 'tabs' })
    check('the yes holds for the chat: nobody is asked again, not the same agent, not a teammate', mineAgain.asks.length === 0 && matesList.asks.length === 0 && /tab/.test(matesList.text))
    const userTabId = Number(/\[tab (\d+)\][^\n]*the user's own/.exec(yes1.text)?.[1])
    check('the person\'s own tab is found in the list', Number.isFinite(userTabId), yes1.text)

    // Web addresses only.
    const bad = [await use(lead, { action: 'new_tab', url: 'file:///C:/Windows/win.ini' }), await use(lead, { action: 'new_tab', url: 'javascript:alert(1)' }), await use(lead, { action: 'new_tab', url: 'chrome://settings' })]
    check('only web addresses are opened: a file, a script and a browser page are turned down, with no question and no tab', bad.every((b) => /Only web addresses can be opened/.test(b.text) && b.asks.length === 0) && (await bridge.tabs()).length === tabsBefore)

    // Acting on a site: asked once for each, a no opens nothing.
    const denied = await use(lead, { action: 'new_tab', url: `${base}/form` }, 'deny')
    check('opening a page on a new site asks about that site, naming it and the agent, with no "always"', denied.asks.length === 1 && denied.asks[0] === `Let Tester act on 127.0.0.1:${pagePort} in your ${name}?` && asked.at(-1).canRemember === false, JSON.stringify(denied.asks))
    check('a no opens no tab and says what is still possible', /did not allow you to act on 127\.0\.0\.1:\d+ in their browser/.test(denied.text) && (await bridge.tabs()).length === tabsBefore, denied.text)
    const opened = await use(lead, { action: 'new_tab', url: `${base}/form` }, 'allow')
    const agentTab = Number(/Opened a new tab, number (\d+)/.exec(opened.text)?.[1])
    check('a yes opens the page: a result names whose browser and which page, then what was done, then the numbered outline', opened.asks.length === 1 && opened.text.startsWith(`Your ${name} · Northwind order form\nOpened a new tab, number ${agentTab}. It is your current tab.`) && /Your name/.test(opened.text) && opened.text.trimEnd().endsWith('</page>'), opened.text.slice(0, 400))
    const realTab = (await bridge.tabs()).find((x) => x.id === agentTab)
    check("the tab is a real one, the agents' own, at that address", !!realTab && realTab.ours === true && realTab.url === `${base}/form`, JSON.stringify(realTab))
    const cdpTab = await pageTarget(new RegExp(`^${base.replace(/\./g, '\\.')}/form`))
    check('and the browser itself shows that page', !!cdpTab && (await onTarget(cdpTab, 'document.title')) === 'Northwind order form')

    // Reading and looking never ask.
    const read = await use(lead, { action: 'read' })
    check('read returns the whole page as text without asking', read.asks.length === 0 && /Northwind order form/.test(read.text) && /The end of the Northwind form/.test(read.text), read.text.slice(0, 200))
    const look = await use(lead, { action: 'look' })
    const img = look.images[0]
    const lookDims = img && jpegSize(Buffer.from(img.data, 'base64'))
    check('look returns the outline and a real picture of the stated size', look.asks.length === 0 && !!img && img.mime === 'image/jpeg' && !!lookDims && new RegExp(`${lookDims.w} by ${lookDims.h} pixels`).test(look.text), JSON.stringify({ mime: img?.mime, lookDims, text: look.text.slice(-200) }))

    // Acting on the page: same site, no more questions; the real page really changed.
    const nameBox = refOf(opened.text, /Your name/)
    const typedA = await use(lead, { action: 'type', ref: nameBox, text: 'Ada' })
    check('type fills the box on the real page without asking again', typedA.asks.length === 0 && /Typed "Ada"/.test(typedA.text) && (await onTarget(cdpTab, "document.getElementById('name').value")) === 'Ada', typedA.text.slice(0, 200))
    const sizeBox = refOf(typedA.text, /Size|Small/)
    const sel = await use(lead, { action: 'select', ref: sizeBox, text: 'Large' })
    check('select chooses the option on the real page', (await onTarget(cdpTab, "document.getElementById('size').value")) === 'Large' && !sel.isError, sel.text.slice(0, 200))
    const sent = await use(lead, { action: 'click', ref: refOf(sel.text, /Send order/) })
    check('click presses the real button', (await onTarget(cdpTab, "document.getElementById('out').textContent")) === 'Hello, Ada (Large)' && /Clicked "Send order"/.test(sent.text), sent.text.slice(0, 200))
    const pw = await use(lead, { action: 'type', ref: refOf(sent.text, /Password/), text: 'hunter2' })
    check('it will not type into a password box, and the box stays empty', pw.isError && /password/i.test(pw.text) && (await onTarget(cdpTab, "document.getElementById('pw').value")) === '', pw.text.slice(0, 200))
    const cleared = await use(lead, { action: 'click', ref: refOf(sent.text, /Your name/) })
    const keys = await use(lead, { action: 'press', key: 'Control+A Backspace' })
    check('press sends real key combinations', (await onTarget(cdpTab, "document.getElementById('name').value")) === '' && !keys.isError && !cleared.isError, keys.text.slice(0, 200))
    const typedB = await use(lead, { action: 'type', ref: refOf(keys.text, /Your name/), text: 'Ben', submit: false })
    const appended = await use(lead, { action: 'type', ref: refOf(typedB.text, /Your name/), text: ' Jr', append: true })
    check('type replaces the text, and append adds to it', (await onTarget(cdpTab, "document.getElementById('name').value")) === 'Ben Jr', appended.text.slice(0, 200))
    const cancelBtn = refOf(appended.text, /Cancel order/)
    const confirmDefault = await use(lead, { action: 'click', ref: cancelBtn })
    check('a confirm box is answered Cancel, and the agent is told', /answered Cancel/.test(confirmDefault.text) && (await onTarget(cdpTab, "document.getElementById('asked').textContent")) === 'kept', confirmDefault.text.slice(0, 300))
    const confirmOk = await use(lead, { action: 'click', ref: refOf(confirmDefault.text, /Cancel order/), accept: true })
    check('with accept the confirm box is answered OK', (await onTarget(cdpTab, "document.getElementById('asked').textContent")) === 'confirmed', confirmOk.text.slice(0, 300))
    const scrolled = await use(lead, { action: 'scroll', direction: 'down', amount: 1 })
    const yAfterScroll = await onTarget(cdpTab, 'window.scrollY')
    check('scroll moves the real page', yAfterScroll > 0 && scrolled.asks.length === 0 && !scrolled.isError, JSON.stringify({yAfterScroll,text:scrolled.text.slice(0,160)}))
    const found = await use(lead, { action: 'find', text: 'The end of the Northwind form' })
    check('find finds words on the page', /Found/i.test(found.text), found.text.slice(0, 200))
    const waited = await use(lead, { action: 'wait', amount: 0.2 })
    check('wait waits and answers', !waited.isError && /Your /.test(waited.text))
    const second = await use(lead, { action: 'open', url: `${base}/second` })
    check('open goes to another address on the same site without asking', second.asks.length === 0 && /Second page/.test(second.text) && (await bridge.tabs()).find((x) => x.id === agentTab)?.url === `${base}/second`, second.text.slice(0, 200))
    const back = await use(lead, { action: 'back' })
    const forward = await use(lead, { action: 'forward' })
    const reload = await use(lead, { action: 'reload' })
    check('back, forward and reload work', /Northwind order form/.test(back.text) && /Second page/.test(forward.text) && !reload.isError && /Second page/.test(reload.text), JSON.stringify([back.text.slice(0, 60), forward.text.slice(0, 60), reload.text.slice(0, 60)]))

    // The mark on the tab and in the popup carries the agent's name and colour.
    const markTab = await pageTarget(new RegExp(`^${base.replace(/\./g, '\\.')}/second`))
    check('the tab shows the agent working in it', !!(await until(() => onTarget(markTab, "!!document.querySelector('ensemble-mark')"), 5000)))
    const rows = await until(() => popup("JSON.stringify([...document.querySelectorAll('#activity li')].map((l) => [l.dataset.agent, l.dataset.color]))").then((x) => (x && x !== '[]' ? JSON.parse(x) : null)), 5000)
    check('the popup lists the agent by name, in its own colour', !!rows && rows.some((r) => r[0] === 'Tester' && r[1] === '#6A4AE8'), JSON.stringify(rows))

    // A teammate in the same chat: no new questions; its own tab; no mix-ups with the first agent.
    const mateOpen = await use(mate, { action: 'new_tab', url: `${base}/second?mate=1` })
    const mateTab = Number(/Opened a new tab, number (\d+)/.exec(mateOpen.text)?.[1])
    check("a teammate in the same chat opens its own tab on the agreed site without a question", mateOpen.asks.length === 0 && Number.isFinite(mateTab) && mateTab !== agentTab, mateOpen.text.slice(0, 200))
    const [r1, r2] = await Promise.all([
      (async () => {
        const seen = []
        await use(lead, { action: 'open', url: `${base}/form` })
        for (const who of ['Cy', 'Dee']) {
          const o = await use(lead, { action: 'read' })
          const t1 = await use(lead, { action: 'type', ref: refOf((await use(lead, { action: 'look' })).text, /Your name/), text: who })
          const c = await use(lead, { action: 'click', ref: refOf(t1.text, /Send order/) })
          seen.push(/Hello, (\w+)/.exec((await use(lead, { action: 'read' })).text)?.[1] || o.text.slice(0, 20))
          void c
        }
        return seen.join(',')
      })(),
      (async () => {
        const seen = []
        for (let i = 0; i < 3; i++) seen.push(/Second page/.test((await use(mate, { action: 'open', url: `${base}/second?n=${i}` })).text) ? 'second' : 'WRONG')
        return seen.join(',')
      })(),
    ])
    check('two agents in two tabs work at the same time, each with its own results', r1 === 'Cy,Dee' && r2 === 'second,second,second', JSON.stringify([r1, r2]))
    const closeMate = await use(mate, { action: 'close_tab' })
    check("an agent closes the tab it opened", /Closed the tab/.test(closeMate.text) && !!(await until(async () => !(await bridge.tabs()).some((x) => x.id === mateTab), 5000)), closeMate.text)

    // The person's own tab: switching is free and says whose it is; acting on a new site asks; closing is refused.
    const sw = await use(lead, { action: 'switch_tab', tab: userTabId })
    check("switching to one of the person's tabs asks nothing and says it is theirs: act with care", sw.asks.length === 0 && /one of the user's own: act in it with care/.test(sw.text), sw.text.slice(0, 300))
    check("the mark moved off the tab the agent left", !!(await until(async () => (await onTarget(markTab, "!!document.querySelector('ensemble-mark')")) === false, 5000)))
    const myTab = await pageTarget(/^about:blank$/)
    const trespassDeny = await use(lead, { action: 'open', url: `${otherBase}/second` }, 'deny')
    check("opening a page in the person's own tab on a new site asks first; a no leaves the tab where it was", trespassDeny.asks.length === 1 && /Let Tester act on localhost:\d+/.test(trespassDeny.asks[0]) && /did not allow you to act on localhost/.test(trespassDeny.text) && (await bridge.tabs()).find((x) => x.id === userTabId)?.url === 'about:blank', JSON.stringify({ asks: trespassDeny.asks, text: trespassDeny.text.slice(0, 160), url: (await bridge.tabs()).find((x) => x.id === userTabId)?.url }))
    const closeUser = await use(lead, { action: 'close_tab', tab: userTabId })
    check("the person's own tab is never closed by an agent", /the user's own, not one an agent opened/.test(closeUser.text) && (await bridge.tabs()).some((x) => x.id === userTabId) && !!myTab, closeUser.text)
    const trespassOk = await use(lead, { action: 'open', url: `${otherBase}/second` }, 'allow')
    check('after a yes the page opens in that tab', trespassOk.asks.length === 1 && /Second page/.test(trespassOk.text) && (await bridge.tabs()).find((x) => x.id === userTabId)?.url === `${otherBase}/second`, trespassOk.text.slice(0, 200))

    // Closing the agent's own tab, and what the agent is told after.
    await use(lead, { action: 'switch_tab', tab: agentTab })
    // The lead is back on /form. A URL search for /second would succeed even if close did nothing.
    const beforeClose = (await cdp('Target.getTargets')).targetInfos.find((x) => x.targetId === cdpTab?.targetId)
    check('the original agent tab is still open before close', !!beforeClose && beforeClose.url === `${base}/form`, JSON.stringify(beforeClose))
    const closed = await use(lead, { action: 'close_tab' })
    check('an agent closes a tab it opened, and is told it has no current tab', /Closed the tab/.test(closed.text) && /no current tab/.test(closed.text) && !!(await until(async () => !(await bridge.tabs()).some((x) => x.id === agentTab), 5000)), closed.text)
    check('the browser removed exactly that target and kept the personal tab', !!beforeClose && !!myTab && !!(await until(async () => {
      const { targetInfos } = await cdp('Target.getTargets')
      return !targetInfos.some((x) => x.targetId === beforeClose.targetId) && targetInfos.some((x) => x.targetId === myTab.targetId && x.url === `${otherBase}/second`)
    }, 5000)))
    const none = await use(lead, { action: 'read' })
    check('with no current tab, an agent is pointed to new_tab and switch_tab', /no current tab/.test(none.text) && /new_tab/.test(none.text), none.text)
    const ghost = await use(lead, { action: 'close_tab', tab: 999999 })
    check('closing a tab that does not exist says so', /No open tab has the number 999999/.test(ghost.text), ghost.text)
    const badSwitch = await use(lead, { action: 'switch_tab', tab: 999999 })
    check('switching to a tab that does not exist says so', badSwitch.isError && /No open tab has the number 999999/.test(badSwitch.text), badSwitch.text)
    // Stop in the popup reaches the agent's steps through the real tool.
    const stopTab = await use(lead, { action: 'new_tab', url: `${base}/form` })
    const unknownAction = await use(lead, { action: 'dance' })
    check('an action the tool does not have is turned down with the list of those it has', /not something the your_browser tool does/.test(unknownAction.text), unknownAction.text.slice(0, 200))
    await popup(`document.getElementById('stop').click();true`)
    await until(() => /Stop/.test(bridge.status().error || ''), 5000)
    const stoppedStep = await use(lead, { action: 'read' })
    check('Stop removes the browser tool before another step', stoppedStep.isError && !toolOf(lead) && /Stop/.test(bridge.status().error || ''), stoppedStep.text.slice(0, 200))
    await popup(`document.getElementById('resume').click();true`)
    await until(() => !bridge.status().error, 5000)
    const resumedTab = Number(/Opened a new tab, number (\d+)/.exec(stopTab.text)?.[1])
    const afterStop = await use(lead, { action: 'read' }, 'allow')
    check('Resume requires fresh chat consent and leaves no selected tab', afterStop.asks.length === 1 && afterStop.asks[0] === `Tester wants to use your ${name}` && /no current tab/.test(afterStop.text), JSON.stringify(afterStop.asks))
    const reselect = await use(lead, { action: 'switch_tab', tab: resumedTab })
    check('after Resume the same tab can be selected again', !reselect.isError && !reselect.asks.length && /Northwind order form/.test(reselect.text), reselect.text.slice(0, 200))
    const resumed = await use(lead, { action: 'read' })
    check('after Resume the agent carries on', !resumed.isError && /Northwind order form/.test(resumed.text) && stopTab.text.length > 0, resumed.text.slice(0, 200))
    const siteNo = await use(lead, { action: 'open', url: `${base}/second` }, 'deny')
    const keptPage = await pageTarget(new RegExp(`^${base.replace(/\./g, '\\.')}/form$`))
    check('Resume also clears site consent and a no leaves the real page untouched', siteNo.asks.length === 1 && siteNo.asks[0] === `Let Tester act on 127.0.0.1:${pagePort} in your ${name}?` && /did not allow you to act/.test(siteNo.text) && !!keptPage && (await onTarget(keptPage, 'document.title')) === 'Northwind order form', JSON.stringify(siteNo.asks))
    const siteYes = await use(lead, { action: 'open', url: `${base}/second` }, 'allow')
    check('fresh site consent allows navigation in the same tab', siteYes.asks.length === 1 && !siteYes.isError && !!keptPage && (await onTarget(keptPage, 'location.href')) === `${base}/second`, siteYes.text.slice(0, 200))

    // What is written in the chat for each step.
    const steps = lead.items.filter((i) => i.kind === 'screen')
    check("every step is in the chat's transcript as a step in the person's browser, and none is left running", steps.length >= 20 && steps.every((i) => i.surface === 'brave' && i.status !== 'running') && steps.some((i) => i.status === 'done'), JSON.stringify(steps.map((i) => `${i.action}:${i.status}`)))
    check('no question came up that the test did not line up an answer for', unexpected.length === 0, unexpected.join(' | '))

    // Full access and "always": no questions.
    const full = makeSession('chat-full', 'Fuller', 'amber', 'full')
    const fullRun = await use(full, { action: 'new_tab', url: `${otherBase}/second` })
    const fullTab = Number(/Opened a new tab, number (\d+)/.exec(fullRun.text)?.[1])
    check('in a chat with full access nobody is asked', fullRun.asks.length === 0 && Number.isFinite(fullTab) && /Second page/.test(fullRun.text), fullRun.text.slice(0, 200))
    await use(full, { action: 'close_tab' })
    const keen = makeSession('chat-always', 'Keen', 'rose')
    const keenRun = await use(keen, { action: 'tabs' }, 'always')
    check('"always" turns the questions off in Settings, for this and every chat', keenRun.asks.length === 1 && updates.some((u) => u.yourBrowser === 'on') && settings.yourBrowser === 'on', JSON.stringify(updates))
    const later = makeSession('chat-later', 'Later', 'blue')
    const laterRun = await use(later, { action: 'new_tab', url: `${base}/second` })
    const laterTab = Number(/Opened a new tab, number (\d+)/.exec(laterRun.text)?.[1])
    check('afterwards a new chat is asked nothing', laterRun.asks.length === 0 && Number.isFinite(laterTab), laterRun.text.slice(0, 200))
    await use(later, { action: 'close_tab' })
    settings.yourBrowser = 'off'
    check('switched off in Settings: agents are not offered the tool', !toolOf(later) && !hands.abilities().yourBrowser)
    settings.yourBrowser = 'ask'

    // Disconnecting in Ensemble.
    const kept = toolOf(lead)
    const changedBefore = changed
    bridge.unpair()
    check('disconnecting in Ensemble forgets the browser', bridge.status().state === 'waiting')
    check('and the agents are no longer offered the tool, and the app is told', !!(await until(() => !toolOf(lead), 3000, 50)) && changed > changedBefore)
    const orphan = await withTimeout(Promise.resolve(kept.run({ action: 'tabs' })), 10000, 'tabs after unpair').catch((e) => `CALL FAILED: ${e.message}`)
    check('a call made after that is told the browser is not connected', /is not connected right now/.test(typeof orphan === 'string' ? orphan : orphan.text), JSON.stringify(orphan).slice(0, 200))
    check('the popup says so', (await until(() => popup('document.body.dataset.state === "unpaired" && document.body.dataset.state'), 8000)) === 'unpaired')
  } catch (e) {
    check('the run finished without an unexpected error', false, e.stack)
  } finally {
    try {
      cdpWs?.close()
    } catch {
      /* gone */
    }
    try {
      browser?.kill()
    } catch {
      /* gone */
    }
    await sleep(500)
    // Only the processes of the throwaway profile; the person's own browser is never touched.
    if (process.platform === 'win32') {
      try {
        execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='brave.exe' OR Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(work)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' })
      } catch {
        /* nothing left */
      }
    }
    await bridge.stop().catch(() => undefined)
    pages.close()
    await sleep(800)
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    say(`\n${t.label}: ${passed} passed, ${failed} failed`)
    finishLog()
  }
  return result()
}

const all = []
for (const t of TARGETS) all.push(await runTarget(t))
const passedAll = all.reduce((n, r) => n + r.passed, 0)
const failedAll = all.reduce((n, r) => n + r.failed, 0)
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ at: new Date().toISOString(), results: all }, null, 2))
console.log(`\nAll browsers: ${passedAll} passed, ${failedAll} failed (${all.map((r) => `${r.browser} ${r.passed}/${r.passed + r.failed}`).join(', ')})\nOutput: ${outDir}`)
process.exit(failedAll || !all.length ? 1 : 0)
