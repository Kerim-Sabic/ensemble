// Pages and small apps that try to get something out or to freeze the app, in a real window (hidden): what must
// stay in stays in, and an ordinary page notices nothing of it.
//   node_modules/.bin/rolldown scripts/shut-frame.ts --platform node --format cjs --file out/test/shut-frame.cjs --external electron --external zod
//   node_modules/.bin/electron out/test/shut-frame.cjs
// Made-up pages in a temp folder of its own; the only addresses are this computer's.
import { app, BrowserWindow, protocol, session } from 'electron'
import { execFileSync } from 'node:child_process'
import dgram from 'node:dgram'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { guardFrames, holdApp, IUI_PRIVILEGES, registerIui } from '../src/main/iui'
import { SITE_PRIVILEGES, startPreviews } from '../src/main/preview'
import { Results } from '../src/main/preview/results'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-shut-frame-'))
app.setPath('userData', path.join(base, 'profile'))
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('log-net-log', path.join(base, 'net.json'))
protocol.registerSchemesAsPrivileged([SITE_PRIVILEGES, IUI_PRIVILEGES])
const CSP = /const CSP =\s*"([^"]+)"/.exec(fs.readFileSync('electron.vite.config.ts', 'utf8'))![1]
const PAGE_BOX = /sandbox: '([^']+)'/.exec(fs.readFileSync('src/renderer/src/components/result/engine.ts', 'utf8'))![1]
const APP_BOX = /\ssandbox="([^"]*)"/.exec(fs.readFileSync('src/renderer/src/components/iui/AppFrame.tsx', 'utf8'))![1]

let bad = 0
const check = (name: string, ok: unknown, detail = ''): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`) }
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const put = (file: string, text: string | Buffer): void => { const f = path.join(base, 'work', file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }
const inScript = (s: string): string => JSON.stringify(s).replace(/<\//g, '<\\/')

async function main(): Promise<void> {
  // The address other computers see: Chromium asks no server at 127.0.0.1 for a way out.
  const own = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address || '127.0.0.1'
  const hits: string[] = []
  const udp = dgram.createSocket('udp4')
  udp.on('message', () => hits.push('UDP'))
  await new Promise<void>((r) => udp.bind(0, own, r))
  const tcp = net.createServer((s) => { hits.push('TCP'); s.on('error', () => undefined) })
  await new Promise<void>((r) => tcp.listen(0, own, r))
  const servers = `{urls:['turn:${own}:${udp.address().port}?transport=udp','turn:${own}:${(tcp.address() as AddressInfo).port}?transport=tcp'],username:'u',credential:'c'}`
  const call = (R = 'RTCPeerConnection'): string => `(async()=>{const k=window.k=new ${R}({iceServers:[${servers}]});k.createDataChannel('x');await k.setLocalDescription(await k.createOffer())})().catch(()=>{})`
  const inner = `<script>${call()}</script>`
  const top = '<!doctype html><html><head><title>Report</title></head><body><h1>Report</h1>'
  const add = (how: string): string => `${top}<script>const f=document.createElement('iframe');${how};document.body.append(f)</script>`
  /** The ways a page gets at a peer connection although our script took it away. */
  const ways: Record<string, string> = {
    'a frame of its own': `${top}<iframe id="i"></iframe><script>${call("document.getElementById('i').contentWindow.RTCPeerConnection")}</script>`,
    'a frame with words': add(`f.srcdoc=${inScript(inner)}`),
    'a data frame': add(`f.src='data:text/html,'+encodeURIComponent(${inScript(inner)})`),
    'a frame made in memory': add(`f.src=URL.createObjectURL(new Blob([${inScript(inner)}],{type:'text/html'}))`),
    'a head inside a comment': `<!-- <head> --><!doctype html><html><body><h1>Report</h1>${inner}`,
    'nothing special': `${top}${inner}`,
  }

  const results = new Results({ dataDir: path.join(base, 'data'), emit: () => undefined, folders: () => [path.join(base, 'work')], rows: () => [], name: () => 'Ada' })
  let win: BrowserWindow | null = null
  const frames = startPreviews(() => results, { window: () => win, openExternal: () => undefined })
  registerIui()
  win = new BrowserWindow({ show: false, skipTaskbar: true, width: 1000, height: 800, webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false } })
  guardFrames(win.webContents)
  frames.guard(win.webContents)
  const host = path.join(base, 'host.html')
  fs.writeFileSync(host, `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${CSP}"></head><body style="margin:0"><textarea id="box"></textarea><iframe id="page" sandbox="${PAGE_BOX}" style="width:900px;height:500px;border:0"></iframe><iframe id="app" sandbox="${APP_BOX}" style="width:900px;height:200px;border:0"></iframe></body></html>`)
  await win.loadFile(host)
  const wc = win.webContents
  let gone = ''
  wc.on('render-process-gone', (_e, d) => { gone = d.reason })
  const inApp = <T>(js: string): Promise<T | null> => Promise.race([wc.executeJavaScript(js) as Promise<T>, pause(4000).then(() => null)]).catch(() => null)
  const inPage = <T>(js: string, scheme = 'ensemble-site'): Promise<T | null> => {
    const f = wc.mainFrame.frames.find((x) => { try { return x.url.startsWith(scheme) } catch { return false } })
    return f ? Promise.race([f.executeJavaScript(js) as Promise<T>, pause(6000).then(() => null)]).catch(() => null) : Promise.resolve(null)
  }
  const go = (id: string, src: string): Promise<unknown> => inApp(`new Promise(r=>{const f=document.getElementById('${id}');f.onload=()=>r(1);setTimeout(()=>r(0),3000);f.src=${JSON.stringify(src)}})`)
  const open = async (file: string, online = false): Promise<string> => {
    await results.show('c1', 'Ada', { title: 'Page', path: file })
    const s = results.store.list('c1').find((x) => x.full === path.join(base, 'work', file))!
    const o = await results.openPreview('c1', s.id)
    if ('error' in o) throw new Error(o.error)
    if (online) await results.online(o.id, true)
    await go('page', o.src)
    return o.id
  }
  /** Runs it and gives what reached the server meanwhile. */
  const reached = async (run: () => Promise<unknown>, ms = 1300): Promise<string[]> => { hits.length = 0; await run(); await pause(ms); return [...new Set(hits)] }

  // ----- the server hears a page that is not held (a window of its own, with nothing of ours in it) -----
  const program = http.createServer((_q, s) => { s.setHeader('content-type', 'text/html'); s.end(ways['nothing special']) })
  await new Promise<void>((r) => program.listen(0, '127.0.0.1', r))
  const free = new BrowserWindow({ show: false, webPreferences: { offscreen: true, sandbox: true } })
  const loud = await reached(() => free.loadURL(`http://127.0.0.1:${(program.address() as AddressInfo).port}/`), 2000)
  free.destroy()
  check('shut: the server these checks listen at does hear a page that is free to call', loud.length > 0, loud.join())

  // ----- pages and small apps that call out -----
  let n = 0
  for (const [name, html] of Object.entries(ways)) {
    const file = `out/${++n}.html`
    put(file, html)
    const got = await reached(() => open(file))
    check(`shut: a page gets no call out through ${name}`, !got.length, got.join())
    const app_ = await reached(() => go('app', holdApp({ html, dark: false })))
    check(`shut: nor does a small app in the chat`, !app_.length, app_.join())
  }
  check('shut: the window lives on whatever a page tried', !gone && (await inApp("document.getElementById('box').tagName")) === 'TEXTAREA', gone)
  const allowed = await reached(() => open('out/1.html', true))
  check('shut: a page that may use the web gets no such call either', !allowed.length, allowed.join())

  // ----- a name that is looked up says something too -----
  put('names.html', `${top}<link rel="dns-prefetch" href="//sample-words-555.localhost"><link rel="preconnect" href="https://sample-words-556.localhost"></body></html>`)
  await open('names.html')
  await pause(700)

  // ----- an ordinary page -----
  put('site/index.html', `<!-- made by hand --><!doctype html><!-- and kept --><html lang="de" class="dark"><head profile="x"><meta charset="utf-8"><title>Prices</title><link rel="stylesheet" href="a.css"><script type="module" src="a.js"></script></head><body class="home"><h1>Prices</h1><iframe id="sub" src="sub.html"></iframe><img id="pic" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="></body></html>`)
  put('site/a.css', 'h1{color:rgb(1,2,3)}')
  put('site/a.js', "import {v} from './m.js';const d=document.body.dataset;d.v=v;fetch('n.json').then(r=>r.json()).then(x=>{d.n=x.n});const w=new Worker('w.js');w.onmessage=e=>{d.w=e.data};fetch(URL.createObjectURL(new Blob(['b']))).then(r=>r.text()).then(x=>{d.b=x});localStorage.setItem('k','1');d.k=localStorage.getItem('k')")
  put('site/m.js', "export const v='module'")
  put('site/w.js', "fetch('n.json').then(r=>r.json()).then(x=>postMessage('worker '+x.n))")
  put('site/n.json', '{"n":7}')
  put('site/sub.html', '<!doctype html><p>sub')
  const state = `(()=>{const h=document.documentElement;return [document.compatMode,h.lang,h.className,document.head.querySelectorAll('meta,title,link,script').length,document.title,document.body.className,getComputedStyle(document.querySelector('h1')).color,document.getElementById('pic').naturalWidth,document.getElementById('sub').contentDocument.body.textContent,...['v','n','w','b','k'].map(k=>document.body.dataset[k])].join('|')})()`
  await open('site/index.html')
  await pause(500)
  const seen = await inPage<string>(state)
  check('shut: an ordinary page is itself, with its styles, modules, data, worker, frame and store', seen === 'CSS1Compat|de|dark|4|Prices|home|rgb(1, 2, 3)|1|sub|module|7|worker 7|b|1', String(seen))
  const mini = '<!-- a --><!DOCTYPE html><html lang="de"><head><title>Snake</title><style>:root{--bg:rgb(9,9,9)}body{background:var(--bg)}</style></head><body><p id="p">hi</p><script>document.getElementById("p").textContent=[document.compatMode,document.documentElement.lang,document.documentElement.dataset.theme,typeof ensemble.propose,getComputedStyle(document.body).backgroundColor].join("|")</script></body></html>'
  await go('app', holdApp({ html: mini, dark: true, theme: { '--bg': '#ffffff' } }))
  check('shut: so is a small app', (await inPage<string>("document.getElementById('p').textContent", 'ensemble-app')) === 'CSS1Compat|de|dark|function|rgb(9, 9, 9)', String(await inPage<string>("document.getElementById('p')?.textContent", 'ensemble-app')))

  // ----- a page the person allowed the web -----
  const ssl = 'C:/Program Files/Git/usr/bin/openssl.exe'
  if (fs.existsSync(ssl)) {
    execFileSync(ssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(base, 'k.pem'), '-out', path.join(base, 'c.pem'), '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore', env: { ...process.env, OPENSSL_CONF: 'C:/Program Files/Git/usr/ssl/openssl.cnf', MSYS_NO_PATHCONV: '1' } })
    session.defaultSession.setCertificateVerifyProc((_r, cb) => cb(0))
    const asked: string[] = []
    const web = https.createServer({ key: fs.readFileSync(path.join(base, 'k.pem')), cert: fs.readFileSync(path.join(base, 'c.pem')) }, (q, s) => {
      asked.push(q.url!)
      s.setHeader('access-control-allow-origin', '*')
      s.setHeader('cross-origin-resource-policy', 'cross-origin')
      if (q.url === '/latest.js') { s.statusCode = 302; s.setHeader('location', '/1.0.js'); return s.end() }
      s.setHeader('content-type', 'text/javascript')
      s.end("document.body.dataset.lib='1.0'")
    })
    web.on('upgrade', (_q, s) => { asked.push('socket'); s.end() })
    await new Promise<void>((r) => web.listen(0, '127.0.0.1', r))
    const at = `localhost:${(web.address() as AddressInfo).port}`
    put('web.html', `${top}<script src="https://${at}/latest.js"></script><script>fetch('https://${at}/data').then(r=>r.text()).then(()=>{document.body.dataset.got='yes'},()=>{document.body.dataset.got='no'});new WebSocket('wss://${at}/live')</script>`)
    await open('web.html')
    await pause(500)
    check('shut: offline, a page reaches no web address', !asked.length && (await inPage('document.body.dataset.got')) === 'no', asked.join())
    await open('web.html', true)
    await pause(700)
    check('shut: once allowed it does, a library that is sent on to its version included', (await inPage('document.body.dataset.lib+document.body.dataset.got')) === '1.0yes' && asked.includes('socket'), asked.join())
    web.close()
  } else console.log('     no openssl here: the page that may use the web was not opened')

  // ----- pages made to hold the app -----
  let last = performance.now()
  let held = 0
  const pulse = setInterval(() => { const now = performance.now(); held = Math.max(held, now - last - 10); last = now }, 10)
  const heavy: Record<string, string> = { 'forty comments and no doctype': '<!--a-->'.repeat(40) + '<p>x', 'the beginning of a head, 200 KB of it': '<head '.repeat(34_000), 'the beginning of a script, 200 KB of it': '<script src="a.'.repeat(14_000), 'spaces in a template, 200 KB': `{{ ${' '.repeat(200_000)}`, 'the beginning of a title, 200 KB of it': '<title '.repeat(29_000) }
  for (const [name, html] of Object.entries(heavy)) {
    put(`heavy/${++n}.html`, html)
    held = 0
    last = performance.now()
    await open(`heavy/${n}.html`).catch(() => undefined)
    const made = holdApp({ html: `<!doctype html>${html}` })
    void made
    await pause(60)
    check(`shut: ${name}: the app goes on`, held < 150, `held for ${held.toFixed(0)} ms`)
  }
  clearInterval(pulse)

  // ----- which address a page wanted -----
  put('ask.html', `${top}<img src="https://pictures.example.com/a.png">`)
  const id = await open('ask.html')
  await pause(300)
  check('shut: which host a page wanted is still told', JSON.stringify([...(results.open.get(id)?.site?.asked || [])]) === '["pictures.example.com"]', [...(results.open.get(id)?.site?.asked || [])].join())

  win.destroy()
  udp.close(); tcp.close(); program.close()
  await results.dispose()
}

app.on('window-all-closed', () => undefined)
void app.whenReady().then(main).catch((e) => { bad++; console.log('FAIL', e) }).finally(() => {
  setTimeout(() => {
    const log = fs.readFileSync(path.join(base, 'net.json'), 'utf8')
    check('shut: no name is looked up for an offline page', log.length > 1000 && !/sample-words/.test(log), [...new Set(log.match(/sample-words-\d+/g) || [])].join())
    console.log(bad ? `${bad} FAILED` : 'ALL OK')
    setTimeout(() => app.exit(bad ? 1 : 0), 100)
  }, 600)
})
setTimeout(() => { console.log('FAIL took too long'); app.exit(1) }, 80_000)
