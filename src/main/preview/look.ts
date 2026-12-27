// The app opens what was made itself, out of sight, at the size of a desk and of a phone. It keeps a small picture of it
// (for the card under an answer, the list of things on show and the start page) and notes what is certainly broken.
//
// The window nobody sees gives a page less than the frame beside the chat does: a profile that forgets everything, no
// permissions, no windows, dialogs or downloads. A page gets its own folder and nothing else; a running program gets
// its own address and nothing else, and is only ever read (GET). What the page says about itself is measured in a
// world of our own, where its scripts cannot reach, and cleaned (shared/look.ts) before anyone is told.
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, nativeImage, session, type NativeImage, type Session, type WebContents } from 'electron'
import { LOOK_SIZES, cleanFindings, type Finding } from '@shared/look'
import { firstBytes, serveSite, type Site, SITE_SCHEME, siteFolder, siteParts, siteUrl } from './site'

/** `found`: absent when the look could not be sure of anything. `used`: the files the page was made of, at either size. */
export interface Look { jpg: Buffer | null; found?: Finding[]; used?: string[]; /** For the agent that made it: all of the page at each size. */ eyes?: Eye[] }
export interface Eye { name: string; jpg: Buffer }
/** `version`: one of several to choose from. `eyes`: an agent waits for the pictures. */
export interface LookFor { version?: boolean; eyes?: boolean }

const { desktop: DESK, phone: PHONE } = LOOK_SIZES
/** Sharp where it stands large: on the start page it is about this wide. */
const WIDE = 960
/** A page that still loads after this long is drawn as far as it got. */
const LOADED = 5_000
/** Fonts, pictures and an opening movement get this long to come to rest. */
const SETTLED = 1_200
/** The window waits this long for the next page before it goes. */
const KEPT = 8_000
/** A page may send itself on to another of its own pages this often. */
const HOPS = 3
/** Of a page that fails without end, only the first is of interest. */
const EVENTS = 400
const WORLD = 1_005
/** Nothing answers there: whatever gets past the filter below ends at this address, without a name being looked up. */
const NOWHERE = 'http://127.0.0.1:9'
const SANDBOX = 'sandbox allow-scripts allow-same-origin allow-forms allow-popups'

type Kind = 'page' | 'app'
const sites = new Map<string, Site & { used: Set<string> }>()
const rooms = new Map<Kind, Promise<Session>>()
/** The one program the second room may read: "localhost:5173". */
let host = ''
let win: BrowserWindow | null = null
let kindOf: Kind = 'page'
let ending: NodeJS.Timeout | undefined
let watch: Watch | null = null

const pause = (ms: number): Promise<null> => new Promise((r) => setTimeout(() => r(null), ms))
const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
  let t: NodeJS.Timeout | undefined
  return Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms) })]).finally(() => clearTimeout(t))
}

function room(kind: Kind): Promise<Session> {
  let made = rooms.get(kind)
  if (!made) rooms.set(kind, (made = makeRoom(kind)))
  return made
}

async function makeRoom(kind: Kind): Promise<Session> {
  const ses = session.fromPartition(kind === 'page' ? 'ensemble-look' : 'ensemble-look-app')
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.setDevicePermissionHandler(() => false)
  ses.on('will-download', (e) => e.preventDefault())
  if (kind === 'page') {
    ses.protocol.handle(SITE_SCHEME, async (req) => {
      const site = sites.get(new URL(req.url).hostname)
      if (!site) return new Response(null, { status: 404 })
      const res = await serveSite(site, { url: req.url, method: req.method, range: req.headers.get('range'), body: (most) => firstBytes(req, most), onLeft: () => { if (watch) watch.web = true }, onServed: (f) => site.used.add(f) })
      if (res.status === 404) watch?.miss(req.url)
      res.headers.append('Content-Security-Policy', SANDBOX)
      return res
    })
    ses.webRequest.onBeforeRequest((d, cb) => {
      const cancel = !/^(ensemble-site:|data:|blob:|about:)/.test(d.url)
      if (cancel) watch?.refuse(d.url, d.resourceType)
      cb({ cancel })
    })
    await ses.setProxy({ mode: 'fixed_servers', proxyRules: NOWHERE, proxyBypassRules: '<-loopback>' })
    return ses
  }
  ses.webRequest.onBeforeRequest((d, cb) => {
    const cancel = !/^(data:|blob:|about:)/.test(d.url) && !(ownHost(d.url) && (d.method === 'GET' || d.method === 'HEAD'))
    if (cancel) watch?.refuse(d.url, d.resourceType)
    cb({ cancel })
  })
  ses.webRequest.onCompleted((d) => { if (d.statusCode === 404 || d.statusCode === 410) watch?.miss(d.url, d.resourceType) })
  ses.webRequest.onErrorOccurred((d) => { if (ownHost(d.url) && !/ERR_ABORTED|ERR_BLOCKED/.test(d.error)) watch?.refuse(d.url, d.resourceType) })
  ses.webRequest.onHeadersReceived((d, cb) => {
    if (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame') return cb({})
    const headers = { ...d.responseHeaders }
    const name = Object.keys(headers).find((k) => k.toLowerCase() === 'content-security-policy') || 'Content-Security-Policy'
    cb({ responseHeaders: { ...headers, [name]: [...(headers[name] || []), SANDBOX] } })
  })
  return ses
}

function ownHost(url: string): boolean {
  try {
    const u = new URL(url)
    return !!host && u.host === host && (u.protocol === 'http:' || u.protocol === 'ws:') && !u.username && !u.password
  } catch {
    return false
  }
}

async function hidden(kind: Kind): Promise<BrowserWindow> {
  clearTimeout(ending)
  if (win && !win.isDestroyed() && kindOf === kind) return win
  drop()
  const w = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, useContentSize: true, ...DESK,
    webPreferences: { offscreen: true, session: await room(kind), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true, spellcheck: false },
  })
  const wc = w.webContents
  wc.setAudioMuted(true)
  wc.setFrameRate(10)
  // Calls between browsers go through the same nowhere.
  wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  wc.setWindowOpenHandler(() => {
    if (watch) watch.web = true
    return { action: 'deny' }
  })
  const leave = (e: Electron.Event<{ url: string; isMainFrame?: boolean }>): void => {
    if (e.isMainFrame !== false && !watch?.goes(e.url)) e.preventDefault()
  }
  wc.on('will-navigate', leave)
  wc.on('will-redirect', leave)
  wc.on('will-prevent-unload', (e) => e.preventDefault())
  wc.on('did-fail-load', (_e, code, _why, _url, main) => { if (main && code !== -3 && watch) watch.gone = true })
  try {
    wc.debugger.attach('1.3')
    wc.debugger.on('message', (_e, method, p) => watch?.hear(method, p))
    // There has to be a page before the engine answers.
    await within(wc.loadURL('about:blank'), 2_000)
    await within(wc.debugger.sendCommand('Runtime.enable'), 1_000)
  } catch {
    /* then there is a picture, and nothing is said about errors */
  }
  // The last real window closing ends the app: this one must not hold it back.
  for (const o of BrowserWindow.getAllWindows()) if (o !== w) o.once('closed', () => { if (win === w && BrowserWindow.getAllWindows().every((x) => x === w)) drop() })
  kindOf = kind
  return (win = w)
}

function drop(): void {
  clearTimeout(ending)
  if (win && !win.isDestroyed()) win.destroy()
  win = null
}

// ----- what the engine of the page tells -----

/** What an error is about when this window is the reason for it, not the page. */
const OURS = /^(NotAllowed|Security|NotSupported|Abort|QuotaExceeded)Error|service ?worker|webgl|webgpu|\bgpu|\bRTC[A-Z]|getUserMedia|mediaDevices|clipboard|full ?screen|Failed to fetch|Load failed|NetworkError|ResizeObserver loop|^Script error/i
/** Style sheets that only bring letters: without them a page looks a little different, and nothing breaks. */
const LETTERS = /^https?:\/\/(fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net|api\.fontshare\.com|rsms\.me|fonts\.cdnfonts\.com)\//i

interface CdpError {
  exceptionId: number; text?: string; url?: string; lineNumber?: number; columnNumber?: number
  stackTrace?: { callFrames?: { url?: string; lineNumber?: number; columnNumber?: number }[] }
  exception?: { type?: string; className?: string; description?: string; value?: unknown }
}

/** Everything that is heard while one page is open. */
class Watch {
  /** Something from the web was asked for that the page may need to run or to be laid out. */
  web = false
  /** A page opened as a file asked a server for something, and there is none here. */
  server = false
  letters = false
  pictures = false
  /** Something else that only happens here: nothing good can be said for certain. */
  odd = false
  /** It left for something that did not load: what the window shows now is not the page. */
  gone = false
  hops = 0
  private count = 0
  private errors = new Map<number, Finding & { parse: boolean }>()
  private missing = new Map<string, string>()

  constructor(private kind: Kind, private start: string) {}

  private own(url: string): boolean {
    return this.kind === 'page' ? url.startsWith(new URL('/', this.start).href) : ownHost(url)
  }

  /** Its own pages only, and not for ever. */
  goes(url: string): boolean {
    if (this.own(url) && ++this.hops <= HOPS) return true
    this.odd = true
    return false
  }

  hear(method: string, p: Record<string, unknown>): void {
    if (++this.count > EVENTS) return
    if (method === 'Runtime.exceptionThrown') this.error(p.exceptionDetails as CdpError)
    else if (method === 'Runtime.exceptionRevoked') this.errors.delete(Number(p.exceptionId))
  }

  /** A file or address of its own that answered "not found". */
  miss(url: string, type = ''): void {
    if (this.missing.size >= EVENTS || !this.own(url)) return
    this.missing.set(url, type)
    if (this.kind === 'page' && !path.posix.extname(new URL(url).pathname)) this.server = true
  }

  /** Something that does not load here. What that can break decides what may be said. */
  refuse(url: string, type: string): void {
    if (type === 'font' || (type === 'stylesheet' && LETTERS.test(url))) this.letters = true
    else if (type === 'image' || type === 'media') this.pictures = true
    else if (!/^(ping|cspReport)$/.test(type)) this.web = true
  }

  /** Hosts its own policy kept away before anyone could see what they were asked for. */
  kept(hosts: Set<string>): void {
    for (const h of hosts) this.refuse(`https://${h}/`, 'stylesheet')
  }

  private error(e: CdpError | undefined): void {
    if (!e || this.errors.size >= EVENTS) return
    const x = e.exception
    const said = (typeof x?.description === 'string' ? x.description : typeof x?.value === 'string' ? x.value : '').slice(0, 2_000).split('\n')[0]
    if (OURS.test(said)) { this.odd = true; return }
    const frames = e.stackTrace?.callFrames || []
    // Where it happened, in a file of its own: a library may be in between.
    const spot = [{ url: e.url, lineNumber: e.lineNumber, columnNumber: e.columnNumber }, ...frames].find((f) => f.url && this.own(f.url))
    const file = spot?.url ? this.name(spot.url) : ''
    // A program's files reach the browser translated and packed: the line would not be the one in the source.
    const line = file && typeof spot?.lineNumber === 'number' && (this.kind === 'page' ? !(spot.lineNumber === 0 && (spot.columnNumber || 0) > 500) : /\.m?js$|\.html?$/i.test(file) && (spot.columnNumber || 0) <= 500 && !/-[\w-]{8}\.m?js$|\/chunks?\//.test(file)) ? spot.lineNumber + 1 : undefined
    this.errors.set(e.exceptionId, {
      kind: 'error', ...(file ? { file } : {}), ...(line ? { line } : {}),
      text: said.replace(/^(Uncaught )?(\(in promise\) )?[A-Za-z]*(Error|Exception): /, '').replace(/\bensemble-site:\/\/[a-f0-9]+\//g, '').replace(/^(Object|Error)$/, ''),
      // A script that cannot be read at all, whatever else did not load. An answer that is no JSON comes as a promise.
      parse: x?.className === 'SyntaxError' && !frames.length && !/in promise/.test(e.text || ''),
    })
  }

  /** A file as the page's own folder names it. */
  private name(url: string): string {
    try {
      const p = decodeURIComponent(new URL(url).pathname).replace(/^\//, '')
      const dir = decodeURIComponent(new URL('.', this.start).pathname).replace(/^\//, '')
      return (this.kind === 'page' && dir && p.startsWith(dir) ? p.slice(dir.length) : p) || 'the page'
    } catch {
      return ''
    }
  }

  /** What is certain by now. `there`: a file that is on the disk after all, and was held back for another reason. */
  async found(there: (url: string) => Promise<boolean>): Promise<Finding[]> {
    const out: Finding[] = [...this.errors.values()].filter((e) => !(this.web || this.server) || e.parse).map(({ parse: _p, ...f }) => f)
    for (const [url, type] of [...this.missing].slice(0, 20)) {
      let p = ''
      try { p = decodeURIComponent(new URL(url).pathname) } catch { continue }
      // An address without a file's ending is a question to a server. A program may well answer "not found" on purpose.
      if (!path.posix.extname(p) || /\.map$|(^|\/)favicon\.ico$/i.test(p) || url === this.start || (this.kind === 'app' && !/^(script|stylesheet|image|font|media)$/.test(type))) continue
      if (await there(url)) { this.odd = true; continue }
      out.push({ kind: 'missing', file: this.name(url) })
    }
    return out
  }
}

// ----- what our own eyes tell -----

/** Runs in a world of its own: the page's scripts cannot change what it uses. */
const run = <T>(wc: WebContents, code: string, ms: number): Promise<T | null> => within(wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as Promise<T>, ms)

const REST = 'Promise.all([document.fonts.ready,...[...document.images].slice(0,40).map(i=>i.complete?0:i.decode().catch(()=>0))]).then(()=>new Promise(r=>setTimeout(()=>r(true),350)))'

/** Whether there is anything a person could see, whatever its colour. Parts we cannot look into count as something. */
const ANYTHING = `(()=>{const b=document.body;if(!b)return false;if((b.innerText||'').trim())return true;let n=0;for(const e of b.getElementsByTagName('*')){if(++n>4000)return true;if(e.localName.includes('-'))return true;if(/^(img|svg|canvas|video|audio|iframe|object|embed|input|button|textarea|select|progress|meter|hr)$/i.test(e.localName)){const r=e.getBoundingClientRect();if(r.width>1&&r.height>1)return true}}return false})()`

/** The page at the width of a phone: how far it reaches past the edge, and the outermost thing that does. */
const MEASURE = `(()=>{const d=document.documentElement,b=document.body,s=document.scrollingElement||d;if(!b)return null;
const view=[...document.querySelectorAll('meta[name="viewport" i]')].map(m=>String(m.content||'')).join(',').slice(0,300);
const W=s.clientWidth,css=e=>getComputedStyle(e),top=css(d).overflowX,keeps=top==='visible'?css(b).overflowX:top;
const over=/hidden|clip/.test(keeps)?0:s.scrollWidth-W,out={view,width:W,over,selector:'',text:''};
if(over<=1)return out;
const x0=scrollX,R=W+1;let best=null;const seen=[];
if(b.getBoundingClientRect().right+x0>R)best={e:b,right:0,w:0};
else{const q=[b];for(let i=0;i<q.length&&seen.length<6000;i++)for(const c of q[i].children){const r=c.getBoundingClientRect(),y=css(c);if(y.display==='none'||y.position==='fixed')continue;
if(r.width>0&&r.height>0&&y.visibility!=='hidden'&&r.right+x0>R){if(!best||r.right+x0>best.right)best={e:c,right:r.right+x0,w:r.width};continue}
if(y.overflowX==='visible'||y.display==='inline'||y.display==='contents'){q.push(c);seen.push(c)}}}
let e=best&&best.e;
if(e&&e!==b&&best.w<=W&&e.parentElement!==b&&/flex|grid|table/.test(css(e.parentElement).display))e=e.parentElement;
if(!e)e=seen.reverse().find(c=>c.scrollWidth-c.clientWidth>1&&c.clientWidth>0&&c.getBoundingClientRect().left+x0+c.scrollWidth>R&&[...c.childNodes].some(n=>n.nodeType===3&&n.data.trim()))||null;
if(!e)return out;
const ok=/^[A-Za-z_][\\w-]{0,30}$/,name=e=>{if(e===b)return'body';if(ok.test(e.id))return'#'+e.id;const c=[...e.classList].filter(x=>ok.test(x));if(!c.length)return'';const one='.'+c[0];return c.length>1&&document.querySelectorAll(one).length>1?one+'.'+c[1]:one};
const p=e.parentElement;out.selector=name(e)||(p&&p!==b?(name(p)||p.localName)+' > ':'')+e.localName;out.text=(e.innerText||'').trim().split(/\\s+/).slice(0,6).join(' ').slice(0,80);
return out})()`

/**
 * Text that lies on other text. Only the middle of each line counts, so a tight line height is no overlap, and only
 * where both are really to be seen: not faded, cut off, turned, or behind a ground of their own.
 */
const OVERLAP = `(()=>{const T=[],out=[],held=new Map(),css=e=>getComputedStyle(e);
const look=e=>{if(!e||e===document.documentElement)return{o:1,x0:-1e9,x1:1e9,y0:-1e9,y1:1e9};if(held.has(e))return held.get(e);const p=look(e.parentElement),s=css(e);let o=p.o*parseFloat(s.opacity||1),{x0,x1,y0,y1}=p;
if(s.display==='none'||e.getAttribute('aria-hidden')==='true'||/fixed|sticky/.test(s.position)||s.writingMode!=='horizontal-tb'||s.clipPath!=='none'||(s.clip&&s.clip!=='auto')||(s.rotate&&s.rotate!=='none'))o=0;
const m=/^matrix\\(([^)]+)\\)$/.exec(s.transform);if(s.transform!=='none'&&(!m||Math.abs(+m[1].split(',')[1])>.01))o=0;
if(!/visible/.test(s.overflowX+s.overflowY)&&e!==document.body){const r=e.getBoundingClientRect();x0=Math.max(x0,r.left);x1=Math.min(x1,r.right);y0=Math.max(y0,r.top);y1=Math.min(y1,r.bottom)}
const v={o,x0,x1,y0,y1};held.set(e,v);return v};
const ground=(e,top)=>{for(;e&&e!==top;e=e.parentElement){const s=css(e),a=/^rgba\\(.*,\\s*([\\d.]+)\\)$/.exec(s.backgroundColor);if(s.backgroundImage!=='none'||(s.backgroundColor!=='transparent'&&(!a||+a[1]>.5)))return true}return false};
const w=document.createTreeWalker(document.body,4);let n,i=0;
while((n=w.nextNode())&&++i<3000){const t=n.data.trim().replace(/\\s+/g,' ');const e=n.parentElement;if(!t||!/[\\p{L}\\p{N}]/u.test(t)||/^(script|style|noscript|template|title|desc|option)$/i.test(e.localName))continue;
const v=look(e);if(v.o<.4)continue;const s=css(e);if(s.visibility!=='visible')continue;const a=/^rgba\\(.*,\\s*([\\d.]+)\\)$/.exec(s.color);if(a&&+a[1]<.4)continue;
const g=document.createRange();g.selectNodeContents(n);for(const q of g.getClientRects()){const l=Math.max(q.left,v.x0),r=Math.min(q.right,v.x1),c=(q.top+q.bottom)/2,h=q.height*.24,a=Math.max(c-h,v.y0),b=Math.min(c+h,v.y1);if(r-l>4&&b-a>2)T.push({e,n,t,l,r,a,b})}}
T.sort((p,q)=>p.a-q.a);
for(let i=0;i<T.length&&out.length<3;i++)for(let j=i+1;j<T.length&&T[j].a<T[i].b;j++){const p=T[i],q=T[j];if(p.n===q.n||p.t===q.t)continue;
if(Math.min(p.r,q.r)-Math.max(p.l,q.l)<6||Math.min(p.b,q.b)-Math.max(p.a,q.a)<Math.max(2,.3*Math.min(p.b-p.a,q.b-q.a)))continue;
let top=p.e;while(top&&!top.contains(q.e))top=top.parentElement;if(ground(p.e,top)||ground(q.e,top))continue;
if(!out.some(o=>o.text===q.t.slice(0,60)||o.on===p.t.slice(0,60)))out.push({text:q.t.slice(0,60),on:p.t.slice(0,60)});if(out.length>2)break}
return out})()`

interface Measure { view: string; width: number; over: number; selector: string; text: string }

/** One colour from edge to edge: the page showed nothing. */
function blank(img: NativeImage): boolean {
  const px = img.resize({ width: 48, height: 30, quality: 'good' }).toBitmap()
  for (let i = 4; i < px.length; i += 4) if (Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) > 12) return false
  return true
}

const small = (img: NativeImage): Buffer => (img.getSize().width > WIDE ? img.resize({ width: WIDE, quality: 'good' }) : img).toJPEG(84)

const late = (): Error => new Error('The page was not ready in time.')

/** The size is set on this side and reaches the page a moment later. */
async function resize(w: BrowserWindow, size: { width: number; height: number }): Promise<boolean> {
  w.setContentSize(size.width, size.height)
  return !!(await run(w.webContents, `new Promise(r=>{const t=Date.now(),f=()=>innerWidth===${size.width}?setTimeout(()=>r(true),200):Date.now()-t>700?r(false):setTimeout(f,15);f()})`, 1_500))
}

type Laid = { text: string; on: string }[]
/** Text on text at this width, when it is there twice: something may still be moving into its place. */
async function overlaps(wc: WebContents, at?: 'phone'): Promise<Finding[]> {
  const first = await run<Laid>(wc, OVERLAP, 1_500)
  if (!Array.isArray(first) || !first.length) return []
  await pause(300)
  const again = await run<Laid>(wc, OVERLAP, 1_500)
  return Array.isArray(again) ? again.filter((a) => first.some((f) => f.text === a.text && f.on === a.on)).map((a) => ({ kind: 'overlap', text: a.text, on: a.on, ...(at ? { at } : {}) })) : []
}

/** More of the page than its first screen, as it lies there: a version is judged by that (shared/ways.ts). */
const TALL = 1_920
/** It goes to a phone as it is. */
const TALL_BYTES = 225_000
async function tallOf(wc: WebContents): Promise<Buffer | null> {
  const long = await run<number>(wc, 'Math.ceil(Math.max(document.body?document.body.getBoundingClientRect().bottom+scrollY:0,innerHeight))', 800)
  const height = Math.min(TALL, Math.max(DESK.height, Number(long) || 0))
  for (const quality of [84, 66, 45]) {
    const r = await within(wc.debugger.sendCommand('Page.captureScreenshot', { format: 'jpeg', quality, captureBeyondViewport: true, clip: { x: 0, y: 0, width: DESK.width, height, scale: WIDE / DESK.width } }) as Promise<{ data: string }>, 4_000)
    if (!r?.data) return null
    const jpg = Buffer.from(r.data, 'base64')
    if (jpg.length <= TALL_BYTES || quality < 50) return jpg
  }
  return null
}

// ----- the pictures an agent looks at -----

/** As much of a page as one picture holds with its words still readable. */
const EYE_TALL = { desk: 2_880, phone: 3_000 }
const DARK = `(()=>{const t=/prefers-color-scheme|light-dark\\(/;if(t.test(document.documentElement.outerHTML))return true;for(const s of document.styleSheets)try{for(const r of s.cssRules)if(t.test(r.cssText))return true}catch{}return false})()`
/** Once down the page and back: what comes in when it is reached is there. */
const WALK = `(async()=>{const s=document.scrollingElement||document.documentElement,p=ms=>new Promise(r=>setTimeout(r,ms));document.documentElement.style.scrollBehavior='auto';for(let y=0,n=0;y<s.scrollHeight&&n<8;y+=innerHeight*.9,n++){scrollTo(0,y);await p(40)}scrollTo(0,0);await p(260);return Math.ceil(s.scrollHeight)})()`

const LONG = `Math.ceil((document.scrollingElement||document.documentElement).scrollHeight)`
/** `walked`: the page was gone down a moment ago, and what comes in on the way is there. */
async function eye(w: BrowserWindow, name: string, width: number, most: number, scale: number, walked = false): Promise<Eye[]> {
  if (walked) await pause(150)
  const long = Number(await run<number>(w.webContents, walked ? LONG : WALK, 2_000)) || 0
  if (!long) return []
  const r = await within(w.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(most, long), scale } }) as Promise<{ data: string }>, 2_500)
  return r?.data ? [{ name: long > most ? `${name}, the top ${Math.round((most / long) * 100)} %` : name, jpg: Buffer.from(r.data, 'base64') }] : []
}

const shade = (wc: WebContents, value: '' | 'light' | 'dark'): Promise<unknown> => within(wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: value ? [{ name: 'prefers-color-scheme', value }] : [] }), 500)

async function phone(w: BrowserWindow, seen: Watch): Promise<{ found: Finding[]; sure: boolean }> {
  const found: Finding[] = []
  if (!(await resize(w, PHONE))) return { found, sure: false }
  let m = await run<Measure>(w.webContents, MEASURE, 1_000)
  if (!m || typeof m.view !== 'string') return { found, sure: false }
  if (!m.view.trim()) return { found: [{ kind: 'viewport' }], sure: true }
  // A width of its own choice: how that looks on a phone is not for us to say.
  if (!/device-width|initial-scale/i.test(m.view) || Math.abs(m.width - PHONE.width) > 20) return { found, sure: false }
  if (m.over > 1) {
    // Something may still be sliding in. What is too wide stays too wide.
    const first = m.over
    await pause(250)
    m = await run<Measure>(w.webContents, MEASURE, 1_000)
    if (!m || m.over !== first) return { found, sure: false }
    // Without its style sheet or its letters from the web, a page may be wider here than it is.
    if (seen.web || (seen.letters && m.over < 24)) return { found, sure: false }
    found.push({ kind: 'wide', over: m.over, selector: m.selector, text: m.text })
  }
  return { found, sure: true }
}

/** The narrowest phone still in use. Said with the picture, so nobody has to open the page once more to know. */
const NARROW = { width: 320, height: 640 }
async function narrow(w: BrowserWindow): Promise<string> {
  const m = (await resize(w, NARROW)) ? await run<Measure>(w.webContents, MEASURE, 1_000) : null
  if (!m || Math.abs(m.width - NARROW.width) > 20) return ''
  return m.over > 1 ? ` (at 320 px wide it is ${Math.round(m.over)} px too wide${/^[\w.# >-]{1,60}$/.test(m.selector) ? `: ${m.selector}` : ''})` : ' (fits down to 320 px)'
}

/** The pages beside it that it leads to: a site of four pages is looked at with one call, not with four. */
const LINKS = `[...new Set([...document.querySelectorAll('a[href]')].slice(0,400).map(a=>String(a.href).replace(/[?#].*$/,'')))].filter(h=>/\\.html?$/i.test(h)).slice(0,40)`
const BESIDES = 5
async function besides(w: BrowserWindow, url: string, there: (url: string) => Promise<boolean>): Promise<Eye[]> {
  const wc = w.webContents
  const here = new URL(url)
  const links = await run<string[]>(wc, LINKS, 800)
  const out: Eye[] = []
  let n = 0
  for (const link of Array.isArray(links) ? links : []) {
    if (n >= BESIDES) break
    const u = URL.canParse(String(link)) ? new URL(String(link)) : null
    if (!u || u.protocol !== here.protocol || u.host !== here.host || u.pathname === here.pathname || !(await there(u.href))) continue
    n++
    w.setContentSize(DESK.width, DESK.height)
    if (!(await within(wc.loadURL(u.href).then(() => true, () => false), 3_000))) continue
    void wc.insertCSS('::-webkit-scrollbar { display: none !important }', { cssOrigin: 'user' }).catch(() => undefined)
    await run<boolean>(wc, REST, SETTLED)
    const name = decodeURIComponent(u.pathname.split('/').pop()!).replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 60)
    out.push(...(await eye(w, `${name}, desktop`, DESK.width, 2_400, 0.45)))
    if (!(await resize(w, PHONE))) continue
    const small = await eye(w, `${name}, phone`, PHONE.width, 2_600, 0.8, true)
    const fits = await narrow(w)
    out.push(...small.map((e) => ({ ...e, name: e.name + fits })))
  }
  return out
}

async function open(kind: Kind, url: string, there: (url: string) => Promise<boolean>, site?: Site, { version, eyes }: LookFor = {}): Promise<Look> {
  const w = await hidden(kind)
  const wc = w.webContents
  const seen = (watch = new Watch(kind, url))
  const alive = async (): Promise<boolean> => !wc.debugger.isAttached() || !!(await within(wc.debugger.sendCommand('Runtime.evaluate', { expression: '1' }), 1_500))
  const load: { state: '' | 'loaded' | 'failed' | 'stuck' } = { state: '' }
  try {
    w.setContentSize(DESK.width, DESK.height)
    const loading = wc.loadURL(url).then(() => { load.state ||= 'loaded' }, (e: Error) => { load.state ||= /ERR_ABORTED/.test(e.message) && seen.hops ? 'loaded' : 'failed' })
    // A page that is stuck in a loop of its own never finishes, and keeps a processor busy: it is found out early.
    void pause(2_500).then(async () => { if (!load.state && !(await alive())) load.state ||= 'stuck' })
    for (const end = Date.now() + LOADED; !load.state && Date.now() < end;) await Promise.race([loading, pause(100)])
    if (w.isDestroyed() || load.state === 'stuck') throw late()
    // Nothing came, or it led somewhere it may not go: what the window shows now is not the page.
    if (load.state === 'failed') return { jpg: null }
    for (let i = 0; seen.hops && i < 20 && wc.isLoadingMainFrame(); i++) await pause(100)
    void wc.insertCSS('::-webkit-scrollbar { display: none !important }', { cssOrigin: 'user' }).catch(() => undefined)
    let still = await run<boolean>(wc, REST, SETTLED)
    if (!still && !(await alive())) throw late()
    let img = await within(wc.capturePage(), 2_500)
    if (!img && !still) throw late()
    let plain = !img || img.isEmpty() || blank(img)
    const empty = async (): Promise<boolean> => plain && (await run<boolean>(wc, ANYTHING, 800)) === false
    let nothing = !!still && (await empty())
    if (nothing) {
      // It may only be slow to begin.
      await pause(900)
      img = await within(wc.capturePage(), 2_500)
      plain = !img || img.isEmpty() || blank(img)
      nothing = !!img && (await empty())
      still = !!img
    }
    // There is something on the page and the picture shows none of it: a window that was just made may not be drawn yet.
    for (let i = 0; i < 3 && plain && !nothing && still; i++) {
      await pause(120)
      img = (await within(wc.capturePage(), 1_500)) || img
      plain = !img || img.isEmpty() || blank(img)
    }
    // Each step on this thread is a few milliseconds, and others get their turn in between.
    await new Promise((r) => setImmediate(r))
    let jpg = img && !plain ? small(img) : null
    const more: Finding[] = []
    if (version && jpg) {
      more.push(...(await overlaps(wc)))
      const m = await run<Measure>(wc, MEASURE, 1_000)
      if (m && m.over > 1) more.push({ kind: 'wide', at: 'desk', over: m.over, selector: m.selector, text: m.text })
      jpg = (await tallOf(wc)) || jpg
    }
    const views: Eye[] = []
    const dark = !!eyes && !!jpg && !!(await run<boolean>(wc, DARK, 800))
    if (eyes && jpg) {
      // A picture waits for the next frame, and here an agent waits for the pictures.
      wc.setFrameRate(60)
      await shade(wc, 'light')
      views.push(...(await eye(w, 'desktop', DESK.width, EYE_TALL.desk, 0.6)))
      if (dark) {
        await shade(wc, 'dark')
        views.push(...(await eye(w, 'desktop, dark', DESK.width, EYE_TALL.desk, 0.45, true)))
        await shade(wc, 'light')
      }
    }
    // Nothing yet, on a page that was still busy: that says nothing about the page, so it is tried again.
    if (!jpg && !still) throw late()
    if (site) seen.kept(site.asked)
    const at = still && load.state === 'loaded' ? await phone(w, seen) : { found: [], sure: false }
    if (version && at.sure) more.push(...(await overlaps(wc, 'phone')).filter((f) => !more.some((m) => m.text === f.text && m.on === f.on)))
    if (eyes && jpg && at.sure) {
      const small = await eye(w, 'phone', PHONE.width, EYE_TALL.phone, 0.9, true)
      const fits = await narrow(w)
      views.splice(1, 0, ...small.map((e) => ({ ...e, name: e.name + fits })))
    }
    const found = await seen.found(there)
    if (seen.gone) return { jpg: null }
    const sure = at.sure && !seen.web && !seen.server && !seen.odd && wc.debugger.isAttached()
    if (nothing && !seen.web && !seen.server && !seen.odd) found.push({ kind: 'blank' })
    const clean = cleanFindings([...found, ...more, ...at.found])
    const used = site && [...(sites.get(site.id)?.used || [])]
    if (eyes && jpg && at.sure && site) views.push(...(await besides(w, url, there)))
    if (eyes) await shade(wc, '')
    return { jpg, ...(used?.length ? { used } : {}), ...(views.length ? { eyes: views } : {}), ...(clean.length || (sure && !seen.pictures && (jpg || nothing)) ? { found: clean } : {}) }
  } catch (e) {
    drop()
    throw e
  } finally {
    watch = null
    if (win && !win.isDestroyed()) {
      win.webContents.setFrameRate(10)
      void win.loadURL('about:blank').catch(() => undefined)
      ending = setTimeout(drop, KEPT)
      ending.unref?.()
    }
  }
}

async function page(file: string, bound: string, how?: LookFor): Promise<Look | null> {
  const from = await siteFolder(file, bound)
  if (!from) return null
  // Its policy lets the web through as far as the filter of this window, which stops all of it and sees what it was.
  const site = { id: randomBytes(12).toString('hex'), ...from, online: true, asked: new Set<string>(), used: new Set<string>() }
  sites.set(site.id, site)
  const top = path.resolve(bound)
  try {
    const seen = await open('page', siteUrl(site), async (url) => {
      const parts = siteParts(new URL(url).pathname)
      if (!parts?.length) return true
      // Anywhere it could have meant, up to the folder of the chat: it is there, and only not served.
      for (let d = path.dirname(path.join(site.root, site.page)); ; d = path.dirname(d)) {
        if (await fs.promises.stat(path.join(d, ...parts)).catch(() => null)) return true
        if (d === site.root || path.relative(top, d).startsWith('..') || d === path.dirname(d)) return false
      }
    }, site, how)
    return { ...seen, used: seen.used || [...site.used] }
  } finally {
    sites.delete(site.id)
  }
}

/** A program that runs on this computer. Its address was checked before (localUrl), and it is asked for nothing but pages. */
async function running(url: string, how?: LookFor): Promise<Look | null> {
  const u = new URL(url)
  if (u.protocol !== 'http:' || !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || u.username || u.password) return null
  const ses = await room('app')
  // A window from the program before is not used again: nothing one program left is there for the next.
  drop()
  host = u.host
  await ses.setProxy({ mode: 'fixed_servers', proxyRules: NOWHERE, proxyBypassRules: `<-loopback>;${host}` })
  try {
    return await open('app', u.href, async () => false, undefined, how)
  } finally {
    drop()
    host = ''
    await Promise.all([ses.clearStorageData(), ses.clearCache(), ses.closeAllConnections()]).catch(() => undefined)
  }
}

async function picture(file: string): Promise<Look | null> {
  // Drawings and newer kinds of picture get no small one from the system. The file itself is kept all the same.
  if (/\.(svg|avif)$/i.test(file)) return { jpg: null, used: [file] }
  const size = (await fs.promises.stat(file).catch(() => null))?.size || 0
  if (!size || size > 60 * 1024 * 1024 || !/\.(png|jpe?g|webp|bmp|gif)$/i.test(file)) return null
  // The system makes it, away from this process, where it can.
  const img = (await nativeImage.createThumbnailFromPath(file, { width: WIDE, height: WIDE }).catch(() => null)) || (size < 12 * 1024 * 1024 ? nativeImage.createFromPath(file) : null)
  return img && !img.isEmpty() ? { jpg: small(img), used: [file] } : null
}

/**
 * A JPEG 960 wide (none when there is nothing to see) and what is certainly wrong. Throws when it was not ready in time.
 * `version`: one of several to choose from. The picture shows more than its first screen, and text on text is a fault.
 * `target` is a file, or the address of a running program. One at a time: whoever calls this waits for the one before.
 */
export const drawLook = (kind: 'page' | 'app' | 'picture', target: string, bound: string, how?: LookFor): Promise<Look | null> =>
  kind === 'page' ? page(target, bound, how) : kind === 'app' ? running(target, how) : picture(target)
