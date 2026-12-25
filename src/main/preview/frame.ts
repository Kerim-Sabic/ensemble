// The frame beside the chat, from the main process: what it may load, what it may not do, and the short read-only
// scripts that say what is under the pointer. The page never gets a preload, a popup, a download or the window itself.
import fs from 'node:fs'
import path from 'node:path'
import type { BrowserWindow, WebContents, WebFrameMain } from 'electron'
import { PICTURE, cleanBox, cleanPoint, type Box, type PointedAt } from '@shared/preview'
import { alike, type FrameSide, type Results } from './results'
import { SITE_SCHEME } from './site'
import { KEEP_SCROLL, LINKS, POINT, RESTYLE, SCROLL, TELL, TRY, WHERE } from './point'

export interface FrameHost {
  window(): BrowserWindow | null
  openExternal(url: string): void
}

/** A page that does not answer (it is stuck in a loop of its own) is not waited for. */
const ANSWER = 400
/** One click opens one page in the person's browser. */
const APART = 1_000
/** What the window's frame may do. Leaving for another page needs a click, which Chromium itself holds the page to. */
export const PREVIEW_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-top-navigation-by-user-activation'

/** net::ERR_BLOCKED_BY_CSP */
const BLOCKED = -30

/** Where a link out of the page leads, or null when it is not one the browser could open. */
function elsewhere(url: string): string | null {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && u.href.length < 4_000 ? u.href : null
  } catch {
    return null
  }
}

/** Spots pointed at long ago: the newest few hundred stay with the chat. */
async function prune(dir: string): Promise<void> {
  const all = (await fs.promises.readdir(dir).catch(() => [])).filter((f) => /^spot-[a-z0-9]+-[a-z0-9]+\.png$/.test(f)).sort()
  for (const f of all.slice(0, Math.max(0, all.length - 300))) await fs.promises.rm(path.join(dir, f), { force: true }).catch(() => undefined)
}

/** A picture file as an address that holds it, or null when it is none or too large to try. */
async function asData(file: string): Promise<string | null> {
  const kind = PICTURE.exec(file)?.[1].toLowerCase()
  const st = kind && path.isAbsolute(file) ? await fs.promises.stat(file).catch(() => null) : null
  if (!kind || !st?.isFile() || st.size > 15 * 1024 * 1024) return null
  const bytes = await fs.promises.readFile(file).catch(() => null)
  return bytes && `data:image/${kind === 'svg' ? 'svg+xml' : kind === 'jpg' ? 'jpeg' : kind};base64,${bytes.toString('base64')}`
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-100_000, Math.min(100_000, v)) : 0)

export class PreviewFrames implements FrameSide {
  private left = 0
  private guarded = new WeakSet<WebContents>()
  private keep = new Map<string, { x: number; y: number }>()
  /** Which open page a frame last held, and how often a page that sent itself away was put back. */
  private last = new Map<string, string>()
  private back = new Map<string, number>()

  constructor(private results: () => Results | undefined, private host: FrameHost) {
    const r = results()
    if (r) r.frames = this
  }

  private contents(): WebContents | null {
    const w = this.host.window()
    return w && !w.isDestroyed() && !w.webContents.isDestroyed() ? w.webContents : null
  }

  private holds(url: string): string | null {
    if (url.startsWith(`${SITE_SCHEME}://`)) {
      const id = url.slice(SITE_SCHEME.length + 3).split(/[/?#]/, 1)[0]
      return this.results()?.open.get(id)?.site ? id : null
    }
    if (!url.startsWith('http://')) return null
    let origin: string
    try {
      origin = new URL(url).origin
    } catch {
      return null
    }
    for (const o of this.results()?.open.values() || []) if (o.origin && alike(o.origin) === alike(origin)) return o.id
    return null
  }

  /** The frame an open page is in: always one the window itself put there. */
  private frame(id: string): WebFrameMain | null {
    const main = this.contents()?.mainFrame
    if (!main) return null
    for (const f of main.frames) {
      try {
        if (!f.isDestroyed() && this.holds(f.url) === id) return f
      } catch {
        /* it went while we looked */
      }
    }
    return null
  }

  private async run<T>(frame: WebFrameMain | null, code: string, ms = ANSWER): Promise<T | null> {
    if (!frame) return null
    let t: NodeJS.Timeout | undefined
    try {
      return (await Promise.race([frame.executeJavaScript(code), new Promise((r) => { t = setTimeout(() => r(null), ms) })])) as T | null
    } catch (e) {
      if (process.env.PREVIEW_ERRORS) console.log('page script', String(e).slice(0, 300))
      return null
    } finally {
      clearTimeout(t)
    }
  }

  // ----- what the window asks -----

  async point(id: string, at: { x: number; y: number; up?: number; selector?: string }): Promise<PointedAt | null> {
    const one = typeof at?.selector === 'string' && at.selector.length <= 300 ? at.selector : ''
    return cleanPoint(await this.run(this.frame(id), `(${POINT})(${num(at?.x)},${num(at?.y)},${Math.min(40, Math.max(0, num(at?.up)))},${JSON.stringify(one)})`))
  }

  /** Where these elements are now. Null when the page did not answer. */
  async where(id: string, selectors: string[]): Promise<(Box | null)[] | null> {
    if (!Array.isArray(selectors)) return null
    const ask = selectors.slice(0, 40).map((s) => (typeof s === 'string' && s.length <= 300 ? s : ''))
    const got = await this.run<unknown[]>(this.frame(id), `(${WHERE})(${JSON.stringify(ask)})`)
    return Array.isArray(got) ? ask.map((_, i) => (got[i] ? cleanBox(got[i]) : null)) : null
  }

  async scroll(id: string, by: { x: number; y: number }): Promise<void> {
    await this.run(this.frame(id), `(${SCROLL})(${num(by?.x)},${num(by?.y)})`)
  }

  async attempt(id: string, selector: string, change: { styles?: Record<string, string>; words?: string; picture?: string } | null): Promise<void> {
    if (!selector || selector.length > 300) return
    const styles: Record<string, string> = {}
    for (const [k, v] of Object.entries(change?.styles || {}).slice(0, 12)) {
      // Only looks: nothing that could make the page fetch something.
      if (/^-{0,2}[a-z][a-z-]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 120 && !/url\s*\(|image-set|[;{}<>\\]/i.test(v)) styles[k] = v
    }
    const words = typeof change?.words === 'string' ? change.words.slice(0, 2_000) : null
    // A picture of the person's own goes into the page as what it is, never as a way to its folder.
    const picture = change?.picture ? await asData(change.picture) : null
    await this.run(this.frame(id), `(${TRY})(${JSON.stringify(selector)},${change ? JSON.stringify({ styles, words, picture }) : 'null'})`, picture ? 2_000 : ANSWER)
  }

  async shot(id: string, box?: Box): Promise<string | null> {
    const wc = this.contents()
    const open = this.results()?.open.get(id)
    if (!wc || !open) return null
    // Where the frame stands in the window, so a picture never shows anything of the app around it.
    const all = cleanBox(await this.run(wc.mainFrame, `(()=>{const o=${JSON.stringify(new URL(open.src).origin === 'null' ? `${SITE_SCHEME}://${id}` : new URL(open.src).origin)};for(const f of document.querySelectorAll('iframe')){if(f.src.startsWith(o)){const r=f.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}}}return null})()`))
    if (!all.w || !all.h) return null
    const b = box ? cleanBox(box) : all
    const x = Math.max(all.x, b.x)
    const y = Math.max(all.y, b.y)
    const rect = { x: Math.floor(x), y: Math.floor(y), width: Math.ceil(Math.min(all.x + all.w, b.x + b.w) - x), height: Math.ceil(Math.min(all.y + all.h, b.y + b.h) - y) }
    if (rect.width < 2 || rect.height < 2) return null
    // A window that is just being drawn, or hidden, has no picture for a moment.
    const img = (await wc.capturePage(rect).catch(() => null)) || (await new Promise((r) => setTimeout(r, 120)).then(() => wc.capturePage(rect)).catch(() => null))
    if (!img || img.isEmpty()) return null
    const dir = this.results()!.shotDir(open.chatId)
    await fs.promises.mkdir(dir, { recursive: true })
    const file = path.join(dir, `spot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.png`)
    await fs.promises.writeFile(file, img.toPNG())
    void prune(dir)
    return file
  }

  // ----- the page's life -----

  shows(id: string): boolean {
    return !!this.frame(id)
  }

  changed(id: string, files: string[]): void {
    const frame = this.frame(id)
    if (!frame) return
    // Only styles changed: they are swapped in place, so nothing on the page moves or starts again.
    if (files.length && files.every((f) => /\.css$/i.test(f))) {
      void this.run<boolean>(frame, `(${RESTYLE})(${JSON.stringify(files)})`).then((ok) => { if (!ok) this.reload(id) })
    } else this.reload(id)
  }

  reload(id: string): void {
    const frame = this.frame(id)
    if (!frame) return
    void this.run<{ x: number; y: number }>(frame, '({x:scrollX,y:scrollY})').then((at) => {
      if (at) this.keep.set(id, { x: num(at.x), y: num(at.y) })
      try {
        frame.reload()
      } catch {
        /* the page is gone */
      }
    })
  }

  closed(id: string): void {
    this.keep.delete(id)
    this.back.delete(id)
    for (const [k, v] of this.last) if (v === id) this.last.delete(k)
  }

  // ----- what the page may not do -----

  /**
   * A frame asks to take the whole window somewhere: it never does. From an open page this is how a link to elsewhere
   * arrives, right after a click (the sandbox lets nothing through without one), and it opens in the person's browser.
   * False when the window itself asks.
   */
  leaves(from: WebFrameMain | null | undefined, url: string): boolean {
    if (!from || !from.parent) return false
    const to = elsewhere(url)
    if (to && this.holds(from.url) && !this.holds(to) && Date.now() - this.left > APART) {
      this.left = Date.now()
      this.host.openExternal(to)
    }
    return true
  }

  /**
   * A served page says a link to elsewhere was pressed: it opens in the person's browser. The page may say so at any time,
   * so the window is asked: a press in a frame counts as one in the window around it, and leaves the focus in that frame.
   */
  async out(id: string, url: string): Promise<void> {
    const to = elsewhere(url)
    const main = this.contents()?.mainFrame
    if (!to || !main || this.holds(to) || Date.now() - this.left <= APART) return
    const pressed = await this.run<boolean>(main, `(()=>{const f=document.activeElement;return !!navigator.userActivation&&navigator.userActivation.isActive&&f instanceof HTMLIFrameElement&&f.src.startsWith(${JSON.stringify(`${SITE_SCHEME}://${id}/`)})})()`)
    if (pressed !== true || Date.now() - this.left <= APART) return
    this.left = Date.now()
    this.host.openExternal(to)
  }

  /** Goes over one window: what its frames may load, and what they may start. */
  guard(contents: WebContents): void {
    if (this.guarded.has(contents)) return
    this.guarded.add(contents)
    contents.on('will-frame-navigate', (e) => {
      if (e.isMainFrame || !e.frame) return
      const own = e.frame.parent === contents.mainFrame
      const from = this.holds(e.frame.url)
      // Frames inside a page are the page's own affair, under its own policy.
      if (!own) return
      if (this.holds(e.url)) return
      if (from || elsewhere(e.url)) e.preventDefault()
    })
    // A page that sends its own frame away is stopped by the window's policy, which leaves an empty frame: the page is put back.
    contents.on('did-fail-provisional-load', (_e, code, _text, _url, main, process, routing) => {
      if (main || code !== BLOCKED) return
      const open = [...(this.results()?.open.values() || [])].find((o) => this.last.get(`${process}.${routing}`) === o.id)
      if (!open) return
      const n = (this.back.get(open.id) || 0) + 1
      this.back.set(open.id, n)
      if (n <= 2) void this.run(contents.mainFrame, `(()=>{for(const f of document.querySelectorAll('iframe'))if(f.getAttribute('src')===${JSON.stringify(open.src)}){f.src=${JSON.stringify(open.src)};return}})()`)
    })
    contents.on('frame-created', (_e, { frame }) => {
      if (!frame || frame.parent !== contents.mainFrame) return
      frame.on('dom-ready', () => {
        const id = this.holds(frame.url)
        if (!id) return
        this.last.set(`${frame.processId}.${frame.routingId}`, id)
        void this.run(frame, `(${LINKS})()`)
        void this.run(frame, `(${TELL})()`)
        const at = this.keep.get(id)
        this.keep.delete(id)
        if (at) void this.run(frame, `(${KEEP_SCROLL})(${at.x},${at.y})`)
      })
    })
    // A program may refuse to stand in any frame, and its sign-in cookies stay home there. In the person's own
    // window, for a program they opened, both rules only keep them from seeing it: they are relaxed for that alone.
    contents.session.webRequest.onHeadersReceived({ urls: ['http://localhost:*/*', 'http://127.0.0.1:*/*'] }, (d, done) => {
      if (d.webContentsId !== contents.id || !this.results()?.open.size || !this.holds(d.url)) return done({})
      const headers: Record<string, string[]> = {}
      for (const [k, v] of Object.entries(d.responseHeaders || {})) {
        const name = k.toLowerCase()
        if (name === 'x-frame-options' && d.resourceType === 'subFrame') continue
        // With this one a pressed link would put an error page where the app is, before anyone here is asked.
        if (name === 'connection-allowlist') continue
        if (name === 'content-security-policy' && d.resourceType === 'subFrame') headers[k] = v.map((x) => x.replace(/(^|;)\s*frame-ancestors[^;]*/gi, '$1'))
        else if (name === 'set-cookie') headers[k] = v.map((x) => `${x.replace(/;\s*(samesite=[^;]*|secure)(?=;|$)/gi, '')}; SameSite=None; Secure`)
        else headers[k] = v
      }
      done({ responseHeaders: headers })
    })
    contents.session.on('will-download', (e, item, wc) => {
      if (wc === contents && (this.holds(item.getURL()) || this.holds(item.getURLChain()[0] || '') || /^(blob|data):/i.test(item.getURL()) && this.results()?.open.size)) e.preventDefault()
    })
  }

  /** A question for a right (camera, location, clipboard) that came from a page in a frame. */
  asks(contents: WebContents | null, details: { isMainFrame?: boolean; requestingUrl?: string }): boolean {
    return contents === this.contents() && (details.isMainFrame === false || !!this.holds(details.requestingUrl || ''))
  }
}
