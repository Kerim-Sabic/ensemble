// The same page then and now, opened out of sight at the size it is shown at, to see what is different on it
// (shared/differ). Each version is opened twice, the second time on another day and with other luck: what is not even
// like itself (a clock, a tip of the day, a counter) is nobody's change.
//
// A window of its own with a profile that forgets everything: no permissions, no windows, no downloads, nothing from the
// web. A page gets its own folder and nothing else, and every version an address of its own. The window goes soon after.
import { randomBytes } from 'node:crypto'
import { BrowserWindow, session, type Session, type WebFrameMain } from 'electron'
import { PREVIEW_SANDBOX } from '@shared/preview'
import { pageStart } from '@shared/page-start'
import { snap, type Snap } from '@shared/differ/snap'
import { serveSite, SITE_SCHEME, siteUrl, type Site } from './site'

/* eslint-disable @typescript-eslint/no-explicit-any */
// The start of a page (START) runs in the page itself; this process knows no such things.
declare const window: unknown, EventTarget: any

type From = Pick<Site, 'root' | 'page' | 'then' | 'kept'>
export interface Both { then: [Snap, Snap]; now: [Snap, Snap] }

/** The window waits this long for the next pair before it goes. */
const KEPT = 15_000
/** A page that has not said anything by then is not compared. The computer may be busy with what was just made. */
const MOST = 12_000

const sites = new Map<string, { site: Site; twice: boolean }>()
let room: Promise<Session> | null = null
let win: BrowserWindow | null = null
let ending: NodeJS.Timeout | undefined
let turn: Promise<unknown> = Promise.resolve()

/**
 * Chance falls the same for both versions, and otherwise the second time; that time is another day as well. What waits
 * until it is scrolled to is told at once that it is in view; only a page that listens to scrolling is walked down. And
 * the page's own time runs faster, so that figures that count up are at their end soon: `__own` is time as it is.
 */
function START(twice: boolean): void {
  const W = window as unknown as Record<string, any>, FAST = 6, SHORT = 2_000
  let a = twice ? 77_003 : 1_234_567
  Math.random = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const later = W.setTimeout.bind(W), never = W.clearTimeout.bind(W), every = W.setInterval.bind(W), frame = W.requestAnimationFrame.bind(W), clock = W.performance.now.bind(W.performance)
  const own = (W.__own = { later, clock, frame, waits: 0, scrolls: false }), p0 = clock(), D = Date, n0 = D.now(), short = new Set<number>()
  W.performance.now = () => p0 + (clock() - p0) * FAST
  W.requestAnimationFrame = (f: (t: number) => void) => frame((t: number) => f(p0 + (t - p0) * FAST))
  W.setTimeout = (f: any, ms?: number, ...x: unknown[]) => {
    if (typeof f !== 'function' || (ms || 0) > SHORT) return later(f, ms, ...x)
    own.waits++
    const id = later((...y: unknown[]) => { if (short.delete(id)) own.waits--; f(...y) }, (ms || 0) / FAST, ...x)
    short.add(id)
    return id
  }
  W.clearTimeout = (id: number) => { if (short.delete(id)) own.waits--; never(id) }
  W.setInterval = (f: any, ms?: number, ...x: unknown[]) => every(f, (ms || 0) <= 100 ? (ms || 0) / FAST : ms, ...x)
  const off = twice ? 99_871_000 : 0
  const now = (): number => n0 + off + (clock() - p0) * FAST
  if (twice) {
    const S = function (this: unknown, ...x: any[]): unknown { return new.target ? (x.length ? new (D as any)(...x) : new D(D.now() + off)) : String(new D(D.now() + off)) } as any
    const real = D.now.bind(D)
    D.now = real
    S.prototype = D.prototype; S.now = now; S.parse = D.parse; S.UTC = D.UTC
    W.Date = S
  } else {
    // The day itself is asked of the clock as it is.
    const S = function (this: unknown, ...x: any[]): unknown { return new.target ? new (D as any)(...x) : String(new D()) } as any
    S.prototype = D.prototype; S.now = now; S.parse = D.parse; S.UTC = D.UTC
    W.Date = S
  }
  const listen = EventTarget.prototype.addEventListener
  EventTarget.prototype.addEventListener = function (this: any, t: any, ...x: any[]) { if (t === 'scroll') own.scrolls = true; return (listen as any).call(this, t, ...x) } as any
  const I = W.IntersectionObserver
  W.IntersectionObserver = class extends I {
    private f: any
    constructor(f: any, o: any) { super(() => undefined, o); this.f = f }
    observe(e: any): void {
      super.observe(e)
      later(() => { const r = e.getBoundingClientRect(); this.f([{ target: e, isIntersecting: true, intersectionRatio: 1, boundingClientRect: r, intersectionRect: r, rootBounds: null, time: clock() }], this) }, 0)
    }
  }
}
const luck = (twice: boolean): string => `<script>(()=>{const __name=(f)=>f;(${START.toString()})(${twice});document.currentScript.remove()})()</script>`

async function made(): Promise<Session> {
  const ses = session.fromPartition('ensemble-both')
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.setDevicePermissionHandler(() => false)
  ses.on('will-download', (e) => e.preventDefault())
  ses.protocol.handle(SITE_SCHEME, async (req) => {
    const one = sites.get(new URL(req.url).hostname)
    if (!one) return new Response(null, { status: 404 })
    const res = await serveSite(one.site, { url: req.url, method: req.method, range: req.headers.get('range') })
    if (res.status !== 200 || !/^text\/html/.test(res.headers.get('content-type') || '') || req.method === 'HEAD') return res
    const html = await res.text(), { at } = pageStart(html)
    return new Response(html.slice(0, at) + luck(one.twice) + html.slice(at), { status: 200, headers: res.headers })
  })
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(ensemble-site:|data:|blob:|about:)/.test(d.url) }))
  await ses.setProxy({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' })
  return ses
}

function drop(): void {
  clearTimeout(ending)
  if (win && !win.isDestroyed()) win.destroy()
  win = null
}

async function hidden(w: number, h: number): Promise<BrowserWindow> {
  clearTimeout(ending)
  if (win && !win.isDestroyed()) { win.setContentSize(w, h); return win }
  const v = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, useContentSize: true, width: w, height: h,
    webPreferences: { offscreen: true, session: await (room ??= made()), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true, spellcheck: false },
  })
  const wc = v.webContents
  wc.setAudioMuted(true)
  wc.setFrameRate(60)
  wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  // A frame stays with the page it was given.
  wc.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !sites.has(URL.canParse(e.url) ? new URL(e.url).hostname : '')) e.preventDefault() })
  wc.on('will-prevent-unload', (e) => e.preventDefault())
  await wc.loadURL('about:blank')
  // The last real window closing ends the app: this one must not hold it back.
  for (const o of BrowserWindow.getAllWindows()) if (o !== v) o.once('closed', () => { if (win === v && BrowserWindow.getAllWindows().every((x) => x === v)) drop() })
  return (win = v)
}

const LOOK = `(()=>{const __name=(f)=>f;return(${snap.toString()})(null,{settle:true})})()`

/** What one frame shows. Whatever it answers is the page's own word: only its shape is relied on. */
async function read(frame: WebFrameMain): Promise<Snap | null> {
  const got = (await frame.executeJavaScript(LOOK).catch(() => null)) as Snap | null
  return got && Array.isArray(got.atoms) && Array.isArray(got.parts) && got.atoms.every((a) => typeof a?.p === 'string' && /^[\d.]*$/.test(a.p) && typeof a.s === 'string') && got.parts.every((p) => typeof p?.p === 'string' && /^[\d.]*$/.test(p.p)) ? got : null
}

async function open(then: From, now: From, w: number, h: number): Promise<Both | null> {
  const t0 = performance.now(), v = await hidden(w, h), wc = v.webContents, t1 = performance.now()
  const four = [then, then, now, now].map((from, i) => { const site: Site = { id: randomBytes(12).toString('hex'), online: false, asked: new Set(), ...from }; sites.set(site.id, { site, twice: i % 2 === 1 }); return site })
  try {
    const list = JSON.stringify(four.map(siteUrl))
    const loaded = await Promise.race([
      wc.executeJavaScript(`(async()=>{document.documentElement.innerHTML='<body style="margin:0">';await Promise.all(${list}.map(u=>new Promise(r=>{const f=document.createElement('iframe');f.sandbox='${PREVIEW_SANDBOX}';f.style='position:absolute;left:0;top:0;border:0;background:#fff;width:${w}px;height:${h}px';f.onload=()=>r();f.src=u;document.body.append(f)})));return true})()`).catch(() => false),
      new Promise<boolean>((r) => setTimeout(() => r(true), MOST - 4_000)),
    ])
    if (!loaded) return null
    const frames = four.map((s) => wc.mainFrame.frames.find((f) => f.url.startsWith(`${SITE_SCHEME}://${s.id}/`)))
    if (frames.some((f) => !f)) return null
    const t2 = performance.now(), [a, b, c, d] = await Promise.all(frames.map((f) => read(f!)))
    if (process.env.PLAY) console.log(`[script both] window ${Math.round(t1 - t0)} load ${Math.round(t2 - t1)} read ${Math.round(performance.now() - t2)}`)
    return a && b && c && d ? { then: [a, b], now: [c, d] } : null
  } finally {
    for (const s of four) sites.delete(s.id)
    // Another may be at work in a window of its own by now: only this one's is emptied.
    if (win === v && !v.isDestroyed()) {
      void wc.executeJavaScript("document.body.textContent=''").catch(() => undefined)
      ending = setTimeout(drop, KEPT)
      ending.unref?.()
    }
  }
}

/** One pair at a time. Null: it could not be seen, and then nothing is said. */
export function seeBoth(then: From, now: From, size: { w: number; h: number }): Promise<Both | null> {
  const go = async (): Promise<Both | null> => {
    let t: NodeJS.Timeout | undefined
    const w = Math.min(2_560, Math.max(240, Math.round(size.w))), h = Math.min(1_600, Math.max(240, Math.round(size.h)))
    const late = new Promise<null>((r) => { t = setTimeout(() => { drop(); r(null) }, MOST) })
    return Promise.race([open(then, now, w, h).catch(() => null), late]).finally(() => clearTimeout(t))
  }
  const next = turn.then(go, go)
  turn = next
  return next
}
