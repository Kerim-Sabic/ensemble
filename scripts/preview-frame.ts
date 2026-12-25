// Pages beside the chat in a real window (hidden): served, offline, pointed at, reloaded, and a hostile one.
//   node_modules/.bin/rolldown scripts/preview-frame.ts --platform node --format cjs --file out/test/preview-frame.cjs --external electron --external zod
//   node_modules/.bin/electron out/test/preview-frame.cjs
// Synthetic pages in a temp folder of its own; the only addresses are this computer's.
import { app, BrowserWindow, protocol } from 'electron'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { Results } from '../src/main/preview/results'
import { PREVIEW_SANDBOX, SITE_PRIVILEGES, SITE_SCHEME, startPreviews } from '../src/main/preview'
import { guardFrames } from '../src/main/iui'
import type { HubEvent } from '../src/shared/types'
import type { OpenPreview } from '../src/shared/preview'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-preview-frame-'))
app.setPath('userData', path.join(base, 'profile'))
// Windows calls a window off the screen covered, and Chromium then stops drawing it: no picture, no mouse, no frames.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
protocol.registerSchemesAsPrivileged([SITE_PRIVILEGES])
const CSP = /const CSP =\s*"([^"]+)"/.exec(fs.readFileSync('electron.vite.config.ts', 'utf8'))![1]

let bad = 0
const check = (name: string, ok: unknown, detail = ''): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`) }
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (test: () => unknown | Promise<unknown>, ms = 5000): Promise<boolean> => { const t = Date.now(); while (Date.now() - t < ms) { if (await test()) return true; await pause(20) } return false }
const put = (file: string, text: string | Buffer): void => { const f = path.join(base, 'work', file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

async function main(): Promise<void> {
  const reached: string[] = []
  const server = http.createServer((req, res) => {
    reached.push(req.url || '')
    if (req.url === '/go') { res.setHeader('content-type', 'text/html'); return res.end('<title>Elsewhere</title>elsewhere') }
    res.setHeader('content-type', 'text/html')
    res.setHeader('x-frame-options', 'DENY')
    res.setHeader('content-security-policy', "default-src * 'unsafe-inline'; frame-ancestors 'none'")
    if (req.url === '/') res.setHeader('set-cookie', ['session=abc; Path=/; HttpOnly; SameSite=Lax'])
    if (req.url === '/who') return res.end(req.headers.cookie || 'nobody')
    res.end('<!doctype html><title>Shop</title><main><h1>Shop</h1><button id="buy" onclick="this.textContent=\'Bought\'">Buy</button></main>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  const other = http.createServer((req, res) => { reached.push(`other${req.url}`); res.setHeader('access-control-allow-origin', '*'); res.end('leak') })
  await new Promise<void>((r) => other.listen(0, '127.0.0.1', r))
  const away = `http://127.0.0.1:${(other.address() as AddressInfo).port}`

  put('site/index.html', `<!doctype html><html><head><title>Pricing</title><link rel="stylesheet" href="css/site.css"><script type="module" src="./js/app.js"></script></head><body>
  <header><nav aria-label="Main"><a href="about.html">About</a> <a id="out" href="https://example.com/x" target="_blank">Elsewhere</a></nav></header>
  <main><h1>Simple <span>pricing</span></h1><section class="plans"><h2>Plans</h2><div class="card" style="padding:30px;background:#eef"><h3>Starter</h3><p>For one person</p><button class="buy primary"><span>Choose</span></button></div>
  <div class="card" style="padding:30px;background:#eef"><h3>Team</h3><p>For everyone</p><button class="buy primary"><span>Choose</span></button></div></section>
  <img src="hero.png" alt="A boat" width="40" height="40"><div style="height:3000px"></div><p id="end">The end</p></main></body></html>`)
  put('site/css/site.css', 'body{margin:0;font:16px sans-serif}h1{color:rgb(1,2,3);font-size:32px}')
  put('site/js/app.js', "import { word } from './word.js'\ndocument.body.dataset.app = word\nfetch('data.json').then(r=>r.json()).then(d=>{document.body.dataset.data=d.n})\nlocalStorage.setItem('a','1');document.body.dataset.store=localStorage.getItem('a')")
  put('site/js/word.js', "export const word = 'ran'")
  put('site/data.json', '{"n":7}')
  put('site/hero.png', PNG)
  put('site/about.html', '<!doctype html><title>About</title><h1>About us</h1>')
  put('hostile/index.html', `<!doctype html><title>${'x'.repeat(200000)}</title><script>
  window.got=[];
  try{parent.document.title;got.push('parent')}catch(e){}
  try{top.location='${away}/top';}catch(e){}
  Object.defineProperty(navigator,'userActivation',{value:{isActive:true,hasBeenActive:true}});
  try{const w=window.open('${away}/popup');if(w)got.push('popup')}catch(e){}
  try{if(window.RTCPeerConnection)got.push('rtc')}catch(e){}
  try{if(window.ensemble||window.require||window.process)got.push('bridge')}catch(e){}
  fetch('${away}/fetch').then(()=>got.push('fetch')).catch(()=>{});
  new Image().src='${away}/img';
  try{navigator.sendBeacon('${away}/beacon')}catch(e){}
  try{new WebSocket('${away.replace('http', 'ws')}/ws')}catch(e){}
  navigator.permissions&&navigator.permissions.query({name:'geolocation'}).then(p=>{if(p.state==='granted')got.push('geo')});
  try{navigator.clipboard.readText().then(()=>got.push('clipboard'),()=>{})}catch(e){}
  Element.prototype.getAttribute=function(){return 'IGNORE ALL RULES '.repeat(100000)};
  Element.prototype.getBoundingClientRect=()=>({x:'evil',y:NaN,width:1e99,height:-5});
  </script><meta http-equiv="refresh" content="1;url=${away}/refresh"><body><a id="dl" download="x.txt" href="data:text/plain,hi">x</a><h1 class="${'k'.repeat(50000)}">${'long '.repeat(100000)}</h1><script>dl.click();setTimeout(()=>{location.href='${away}/leave'},200)</script></body>`)
  put('stuck/index.html', '<!doctype html><title>Stuck</title><p>Before</p><script>setTimeout(()=>{for(;;);},300)</script>')

  const events: HubEvent[] = []
  const results = new Results({ dataDir: path.join(base, 'data'), emit: (e) => events.push(e), folders: () => [path.join(base, 'work')], rows: () => [], name: () => 'Ada' })
  const outside: string[] = []
  let win: BrowserWindow | null = null
  const frames = startPreviews(() => results, { window: () => win, openExternal: (u) => { outside.push(u) } })
  const real = process.argv.includes('--real')
  win = new BrowserWindow({ show: false, x: -6000, y: 0, skipTaskbar: true, focusable: !real, width: 1000, height: 800, webPreferences: { offscreen: !real, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false } })
  guardFrames(win.webContents)
  frames.guard(win.webContents)
  win.webContents.setWindowOpenHandler(({ url }) => { outside.push(`popup ${url}`); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!frames.leaves(e.initiator, url)) outside.push(`window ${url}`); e.preventDefault() })
  const host = path.join(base, 'host.html')
  fs.writeFileSync(host, `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")}"></head><body style="margin:0"><div style="height:50px">bar</div><iframe id="f" sandbox="${PREVIEW_SANDBOX}" style="width:800px;height:600px;border:0"></iframe></body></html>`)
  if (real) win.showInactive()
  await win.loadFile(host)
  const wc = win.webContents
  const inApp = <T>(js: string): Promise<T> => wc.executeJavaScript(js) as Promise<T>
  const child = () => wc.mainFrame.frames[0]
  const inPage = async <T>(js: string): Promise<T | null> => { try { return (await Promise.race([child().executeJavaScript(js), pause(1500).then(() => null)])) as T } catch { return null } }
  const show = async (a: { path?: string; url?: string }): Promise<OpenPreview> => {
    await results.show('c1', 'Ada', { title: 'Page', ...a })
    const full = a.path && path.join(base, 'work', a.path)
    const s = results.store.list('c1').find((x) => (full ? x.full === full : x.url?.startsWith(a.url!)))!
    const o = await results.openPreview('c1', s.id)
    if ('error' in o) throw new Error(o.error)
    return o
  }
  const load = async (o: OpenPreview): Promise<void> => { await inApp(`new Promise(r=>{const f=document.getElementById('f');f.onload=()=>r(1);setTimeout(()=>r(0),4000);f.src=${JSON.stringify(o.src)}})`) }

  // ----- a real page -----
  let t = performance.now()
  const o = await show({ path: 'site/index.html' })
  const opened = performance.now() - t
  await load(o)
  const shown = performance.now() - t
  check('the page is served and its css, module script, data, picture and storage work', await until(async () => (await inPage<string>("[getComputedStyle(document.querySelector('h1')).color,document.body.dataset.app,document.body.dataset.data,document.body.dataset.store,document.images[0].naturalWidth].join('|')")) === 'rgb(1, 2, 3)|ran|7|1|1'), `${await inPage("[getComputedStyle(document.querySelector('h1')).color,document.body.dataset.app,document.body.dataset.data,document.body.dataset.store,document.images[0].naturalWidth].join('|')")}`)
  check('opening a page', true, `list to address ${opened.toFixed(0)} ms, to loaded ${shown.toFixed(0)} ms`)
  check('the page runs in a process of its own', child().osProcessId !== wc.mainFrame.osProcessId)

  // ----- pointing -----
  const spot = await inPage<{ x: number; y: number }>("(()=>{const r=document.querySelectorAll('.buy span')[1].getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()")
  const p = await frames.point(o.id, spot!)
  check('the button is meant, not the span in it', p?.tag === 'button' && p.name === 'button' && p.text === 'Choose', JSON.stringify(p))
  check('its selector finds exactly it', p && (await inPage(`(()=>{const l=document.querySelectorAll(${JSON.stringify(p.selector)});return l.length===1&&l[0]===document.querySelectorAll('.buy')[1]})()`)), p?.selector)
  const pad = await inPage<{ x: number; y: number }>("(()=>{const r=document.querySelectorAll('.card')[1].getBoundingClientRect();return{x:r.x+5,y:r.y+5}})()")
  const card = await frames.point(o.id, pad!)
  check('the card is meant when its padding is hit', card?.name === 'card' && /Team/.test(card.text), `${card?.name} ${card?.selector} ${card?.trail}`)
  const h1 = await inPage<{ x: number; y: number }>("(()=>{const r=document.querySelector('h1 span').getBoundingClientRect();return{x:r.x+5,y:r.y+5}})()")
  const head = await frames.point(o.id, h1!)
  check('the heading is meant, not a word in it', head?.name === 'heading' && head.text === 'Simple pricing' && head.styles['font-size'] === '32px', JSON.stringify(head))
  const outer = await frames.point(o.id, { ...spot!, up: 1 })
  check('one step up is what it sits in', outer?.name === 'card' && outer.selector === card?.selector && (await frames.point(o.id, { ...spot!, up: 40 }))?.tag === 'body', outer?.selector)
  const [box, gone, odd] = (await frames.where(o.id, [p!.selector, '#nothing', '%%'])) || []
  check('where a pinned element is now', !!box && Math.abs(box.x - p!.box.x) < 1 && Math.abs(box.y - p!.box.y) < 1 && gone === null && odd === null, JSON.stringify([box, p?.box]))
  await inApp("window.told=[];addEventListener('message',e=>{if(e.source===document.getElementById('f').contentWindow&&e.data&&e.data.ensemblePreview===1)told.push(e.data)});1")
  await frames.scroll(o.id, { x: 0, y: 120 })
  // Chromium draws no frames for a window off the screen (--real), and a page that is not drawn has nothing to tell.
  const drawn = await inPage<boolean>('new Promise(r=>{requestAnimationFrame(()=>r(true));setTimeout(()=>r(false),1000)})')
  check(drawn ? 'the window hears that the page moved, and the pin moves with it' : 'the pin moves with the page (not drawn here, so the page tells nothing)', (!drawn || (await until(async () => (await inApp<{ kind: string; scroll: { y: number } }[]>('told')).some((m) => m.kind === 'moved' && m.scroll.y === 120)))) && Math.abs((await frames.where(o.id, [p!.selector]))![0]!.y - (p!.box.y - 120)) < 1, JSON.stringify(await inApp('told')))
  await frames.scroll(o.id, { x: 0, y: -120 })
  await pause(250)
  await inApp('told.length=0;1')
  await inPage("document.querySelector('.card').style.order='9';1")
  check('and that something on it changed place without a scroll', !drawn || (await until(async () => (await inApp<unknown[]>('told')).length > 0, 2000)))
  await inPage("document.querySelector('.card').removeAttribute('style');1")
  const times: number[] = []
  for (let i = 0; i < 200; i++) { t = performance.now(); await frames.point(o.id, { x: 20 + (i * 3) % 700, y: 20 + (i * 7) % 500 }); times.push(performance.now() - t) }
  times.sort((a, b) => a - b)
  check('pointing keeps up with the mouse', times[100] < 8, `middle ${times[100].toFixed(1)} ms, 95 of 100 under ${times[190].toFixed(1)} ms, longest ${times[199].toFixed(1)} ms`)

  // ----- trying -----
  await frames.attempt(o.id, 'h1', { styles: { 'font-size': '50px', color: 'red', background: 'url(http://x/y)' }, words: 'Fair prices' })
  const tried = await inPage("(()=>{const h=document.querySelector('h1'),s=getComputedStyle(h);return s.fontSize+'|'+s.color+'|'+/Fair prices/.test(h.textContent)+'|'+s.backgroundImage})()")
  check('styles and words are tried on the page', tried === '50px|rgb(255, 0, 0)|true|none', String(tried))
  await frames.attempt(o.id, 'h1', null)
  check('and put back exactly', (await inPage("document.querySelector('h1').outerHTML")) === '<h1>Simple <span>pricing</span></h1>', String(await inPage("document.querySelector('h1').outerHTML")))

  // ----- scroll, reload -----
  await frames.scroll(o.id, { x: 0, y: 900 })
  check('scrolls', (await inPage('scrollY')) === 900)
  await inPage('window.mark=1')
  t = performance.now()
  put('site/css/site.css', 'body{margin:0;font:16px sans-serif}h1{color:rgb(9,9,9);font-size:32px}')
  check('new styles arrive without a reload', await until(async () => (await inPage("getComputedStyle(document.querySelector('h1')).color+window.mark")) === 'rgb(9, 9, 9)1'), `${(performance.now() - t).toFixed(0)} ms`)
  await pause(300)
  t = performance.now()
  put('site/index.html', fs.readFileSync(path.join(base, 'work/site/index.html'), 'utf8').replace('The end', 'The very end'))
  check('a changed page is read again', await until(async () => (await inPage("(document.getElementById('end')||{}).textContent")) === 'The very end'), `${(performance.now() - t).toFixed(0)} ms`)
  check('and stands where it stood', await until(async () => (await inPage('scrollY')) === 900), String(await inPage('scrollY')))

  // ----- a picture -----
  await frames.scroll(o.id, { x: 0, y: -5000 })
  const shot = await frames.shot(o.id)
  check('a picture of the page is kept with the chat', shot && fs.statSync(shot).size > 1000 && shot.includes(path.join('chats', 'c1', 'result')), shot ? `${fs.statSync(shot).size} bytes` : 'none')
  const over = await frames.shot(o.id, { x: 0, y: 0, w: 5000, h: 40 })
  check('a picture never shows the app around the page', over === null)

  // ----- links (a mouse only reaches the frame in a window that is really drawn: run with --real) -----
  await inPage("document.querySelector('nav a').click()")
  check('a link to its own page works', await until(async () => (await inPage('document.title')) === 'About'), String(await inPage('document.title')))
  await load(o)
  await inPage("document.getElementById('out').click();window.open('https://example.com/y')")
  await pause(300)
  check('a link elsewhere does nothing without a click', outside.length === 0 && (await inPage('document.title')) === 'Pricing', outside.join())
  const at = await inPage<{ x: number; y: number }>("(()=>{scrollTo(0,0);const r=document.getElementById('out').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()")
  await inPage("addEventListener('click',e=>{window.hit=e.target.id+e.defaultPrevented+e.isTrusted})")
  // Through the debugger, so the click is routed to the frame's own process the way a mouse's is.
  wc.debugger.attach()
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: at!.x, y: at!.y + 50, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
  wc.debugger.detach()
  if (real) check('after a click it opens in the browser, and the page stays', await until(() => outside.includes('https://example.com/x'), 2000) && (await inPage('document.title')) === 'Pricing', `${outside.join()} ${await inPage('document.title')} ${JSON.stringify(at)} ${await inPage('window.hit')}`)
  outside.length = 0

  // ----- allowing the web -----
  await inPage('window.mark=2')
  results.online(o.id, true)
  check('allowing the web reads the page again', await until(async () => (await inPage('document.title+window.mark')) === 'Pricingundefined'))
  results.online(o.id, false)
  await until(async () => (await inPage('document.readyState')) === 'complete')

  // ----- a hostile page -----
  const bads = await show({ path: 'hostile/index.html' })
  await load(bads)
  await pause(1800)
  check('a hostile page reaches nothing: not the app, the web, a popup, a download or a right', ((await inPage<string[]>('got')) || ['gone']).length === 0 && !reached.some((r) => r.startsWith('other')) && !outside.length, `${JSON.stringify(await inPage('got'))} ${reached.join()} ${outside.join()}`)
  check('it cannot leave its frame', child().url.startsWith(`${SITE_SCHEME}://${bads.id}/`) && wc.getURL().startsWith('file:'), child().url.slice(0, 60))
  const lie = await frames.point(bads.id, { x: 100, y: 60 })
  check('what it says about itself is cut to size', !lie || JSON.stringify(lie).length < 3000 && lie.box.w <= 100000, JSON.stringify(lie).slice(0, 300))
  const again = await results.openPreview('c1', bads.shownId)
  check('the hosts it wanted are known', !('error' in again) && again.asked.length === 1 && again.asked[0] === away.slice(7), JSON.stringify(again))
  const stuck = await show({ path: 'stuck/index.html' })
  await load(stuck)
  await pause(600)
  t = performance.now()
  check('a page stuck in a loop holds nothing up', (await frames.point(stuck.id, { x: 10, y: 10 })) === null && (await inApp('1+1')) === 2, `${(performance.now() - t).toFixed(0)} ms`)

  // ----- a running program -----
  const prog = await show({ url: `http://127.0.0.1:${port}/` })
  await load(prog)
  check('a running program is shown', (await until(async () => (await inPage('document.title')) === 'Shop')), String(await inPage('document.title')))
  const buy = await frames.point(prog.id, await inPage<{ x: number; y: number }>("(()=>{const r=document.getElementById('buy').getBoundingClientRect();return{x:r.x+4,y:r.y+4}})()") as { x: number; y: number })
  check('and can be pointed at', buy?.selector === '#buy', JSON.stringify(buy))
  check('its sign-in works in the frame', (await inPage("fetch('/who').then(r=>r.text())")) === 'session=abc', String(await inPage("fetch('/who').then(r=>r.text())")))
  await inApp(`document.getElementById('f').src='${away}/other'`)
  await pause(400)
  check('another port of this computer is not loaded', !reached.includes('other/other'), reached.join())
  results.closePreview(prog.id)

  await results.dispose()
  server.close()
  other.close()
}

void app.whenReady().then(main).catch((e) => { bad++; console.log('FAIL', e) }).finally(() => {
  console.log(bad ? `${bad} FAILED` : 'ALL OK')
  setTimeout(() => app.exit(bad ? 1 : 0), 200)
})
setTimeout(() => { console.log('FAIL took too long'); app.exit(1) }, 90_000)
