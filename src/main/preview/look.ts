// A small picture of what was made, as it was when it was put on show. The card under an answer, the list of things on
// show and the start page use it, so a page can be recognised without opening it.
//
// A page is drawn in a window nobody sees. It gets less there than beside the chat: a profile of its own that forgets
// everything, its own folder and nothing else, whatever the person allowed it elsewhere.
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { BrowserWindow, nativeImage, session, type NativeImage, type Session } from 'electron'
import { SITE_SCHEME, serveSite, siteFolder, siteUrl, type Site } from './site'

const VIEW = { width: 1280, height: 800 }
const WIDE = 640
/** A page that still loads after this long is drawn as far as it got. */
const LOADED = 5_000
/** Fonts, pictures and an opening movement get this long to come to rest. */
const SETTLED = 1_200
/** The window waits this long for the next page before it goes. */
const KEPT = 8_000

const sites = new Map<string, Site>()
let profile: Session | null = null
let win: BrowserWindow | null = null
let ending: NodeJS.Timeout | undefined

const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
  let t: NodeJS.Timeout | undefined
  return Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms) })]).finally(() => clearTimeout(t))
}

function room(): Session {
  if (profile) return profile
  const ses = session.fromPartition('ensemble-look')
  ses.protocol.handle(SITE_SCHEME, async (req) => {
    const site = sites.get(new URL(req.url).hostname)
    return site ? serveSite(site, { url: req.url, method: req.method, range: req.headers.get('range') }) : new Response(null, { status: 404 })
  })
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', (e) => e.preventDefault())
  // Nothing leaves this window, whatever the page's own policy would let through.
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(ensemble-site:|data:|blob:|about:)/.test(d.url) }))
  return (profile = ses)
}

function hidden(): BrowserWindow {
  clearTimeout(ending)
  if (win && !win.isDestroyed()) return win
  const w = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, useContentSize: true, ...VIEW,
    webPreferences: { offscreen: true, session: room(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true, spellcheck: false },
  })
  w.webContents.setAudioMuted(true)
  w.webContents.setFrameRate(10)
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.on('will-prevent-unload', (e) => e.preventDefault())
  return (win = w)
}

function drop(): void {
  clearTimeout(ending)
  if (win && !win.isDestroyed()) win.destroy()
  win = null
}

/** One colour from edge to edge: the page showed nothing. */
function blank(img: NativeImage): boolean {
  const px = img.resize({ width: 48, height: 30, quality: 'good' }).toBitmap()
  for (let i = 4; i < px.length; i += 4) if (Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) > 12) return false
  return true
}

const small = (img: NativeImage): Buffer => (img.getSize().width > WIDE ? img.resize({ width: WIDE, quality: 'best' }) : img).toJPEG(84)

async function page(file: string, bound: string): Promise<Buffer | null> {
  const from = await siteFolder(file, bound)
  if (!from) return null
  const site: Site = { id: randomBytes(12).toString('hex'), ...from, online: false, asked: new Set() }
  sites.set(site.id, site)
  const w = hidden()
  try {
    await within(w.loadURL(siteUrl(site)), LOADED)
    if (w.isDestroyed()) return null
    void w.webContents.insertCSS('::-webkit-scrollbar { display: none !important }', { cssOrigin: 'user' }).catch(() => undefined)
    const still = await within(w.webContents.executeJavaScript(`Promise.all([document.fonts.ready,...[...document.images].slice(0,40).map(i=>i.decode().catch(()=>{}))]).then(()=>new Promise(r=>setTimeout(()=>r(true),350)))`), SETTLED)
    const img = await within(w.webContents.capturePage(), 2_500)
    // A page that is stuck in a loop of its own takes the window with it.
    if (!img && !still) drop()
    const seen = img && !img.isEmpty() && !blank(img) ? img : null
    // Nothing yet, on a page that was still busy: that says nothing about the page, so it is tried again.
    if (!seen && !still) throw new Error('The page was not ready in time.')
    return seen && small(seen)
  } finally {
    sites.delete(site.id)
    if (win && !win.isDestroyed()) {
      void win.loadURL('about:blank').catch(() => undefined)
      ending = setTimeout(drop, KEPT)
      ending.unref?.()
    }
  }
}

async function picture(file: string): Promise<Buffer | null> {
  const size = (await fs.promises.stat(file).catch(() => null))?.size || 0
  if (!size || size > 60 * 1024 * 1024 || !/\.(png|jpe?g|webp|bmp|gif)$/i.test(file)) return null
  // The system makes it, away from this process, where it can.
  const img = (await nativeImage.createThumbnailFromPath(file, { width: WIDE, height: WIDE }).catch(() => null)) || (size < 12 * 1024 * 1024 ? nativeImage.createFromPath(file) : null)
  return img && !img.isEmpty() ? small(img) : null
}

/** A JPEG 640 wide, or null when there is nothing to see. Throws when it was not ready in time. */
export const drawLook = (kind: 'page' | 'picture', file: string, bound: string): Promise<Buffer | null> => (kind === 'page' ? page(file, bound) : picture(file))
