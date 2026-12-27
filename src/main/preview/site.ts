// A page an agent made, served from its own folder to the frame beside the chat (ensemble-site://<id>/…).
//
// The page is treated as hostile. It gets files of the kinds a page is made of, from its own folder and nowhere else:
// every request is resolved on the disk and must still be inside that folder, so .., links, junctions, Windows' short
// names and alternate streams lead nowhere. It is offline unless the person allowed the web for it. No Electron in
// this file, so the checks can hold it.
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pageStart } from '@shared/page-start'

export const SITE_SCHEME = 'ensemble-site'

/** Goes in the one registerSchemesAsPrivileged call, before the app is ready. */
export const SITE_PRIVILEGES = { scheme: SITE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }

export const SITE_LIMITS = { file: 50 * 1024 * 1024, page: 8 * 1024 * 1024, asked: 12, path: 1024 } as const

export interface Site {
  id: string
  /** The folder it is served from, as the disk names it. */
  root: string
  /** The page itself, relative to the root, forward slashes. */
  page: string
  online: boolean
  /** Hosts it wanted and did not get. */
  asked: Set<string>
  /** An older version: the copies that stand in for the files on disk, by their place in the folder, lower case. */
  kept?: Map<string, string>
  /** As it was at a moment: the bytes of the files that were otherwise, by their place, lower case. Null: not there then. */
  then?: Map<string, () => Buffer | null>
  /** The page is still being written: what is there of it, through `start`, and then the rest as it comes. */
  draft?: (start: (html: string) => string) => ReadableStream<Uint8Array>
  /** Only these of its files, by their place in the folder as it was asked for and as it truly is. Absent: all a page may read. */
  may?: (asked: string, real: string) => boolean
  /** Goes into every page after our own first script. */
  more?: () => string
}

/** What a page is made of. Anything else in the folder is not the page's business. */
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', xhtml: 'application/xhtml+xml; charset=utf-8',
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', cjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json; charset=utf-8', geojson: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', tsv: 'text/plain; charset=utf-8', xml: 'text/xml; charset=utf-8', vtt: 'text/vtt; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/ogg', weba: 'audio/webm',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', ogv: 'video/ogg',
  wasm: 'application/wasm', pdf: 'application/pdf', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', glsl: 'text/plain; charset=utf-8', frag: 'text/plain; charset=utf-8', vert: 'text/plain; charset=utf-8',
}
/** The kind of a file a page may be made of, as a browser wants to hear it. */
export const typeOf = (file: string): string | undefined => TYPES[extOf(file)]
const extOf = (p: string): string => path.extname(p).slice(1).toLowerCase()

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\.|$)/i
const DENIED_DIRS = new Set(['node_modules', 'bower_components', '__pycache__', '$recycle.bin', 'system volume information'])
/** Files that hold a way in, in the kinds a page may otherwise read. */
const SECRET = /^(id_(rsa|dsa|ecdsa|ed25519)|secrets?|credentials?|client_secrets?|service[-_]?account|passwords?|private[-_]?key|auth)([-_.][^/]*)?\.(json|txt|csv|xml|md|js|cjs|mjs)$/i

/** One part of an address that is never served, whatever it points at. */
export function refused(part: string): boolean {
  return !part || part.startsWith('.') || /[. ]$/.test(part) || /~\d/.test(part) || RESERVED.test(part) || DENIED_DIRS.has(part.toLowerCase()) || SECRET.test(part)
}

/** The parts of an address, or null when it asks for something no page needs. */
export function siteParts(pathname: string): string[] | null {
  let p: string
  try {
    p = decodeURIComponent(pathname)
  } catch {
    return null
  }
  // eslint-disable-next-line no-control-regex
  if (p.length > SITE_LIMITS.path || /[\u0000-\u001f:\\*?"<>|]/.test(p)) return null
  const parts = p.split('/').filter(Boolean)
  return parts.some(refused) ? null : parts
}

const inside = (root: string, file: string): string | null => {
  const rel = path.relative(root, file)
  return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel) ? null : rel
}

/** The file on disk behind some parts, only when it truly is inside the folder and may be read by the page. */
async function locate(root: string, parts: string[]): Promise<{ file: string; dir: boolean; size: number; mtime: number } | null> {
  try {
    const file = await fs.promises.realpath(path.join(root, ...parts))
    const rel = inside(root, file)
    // What it really is counts, not the name it was asked by: a link to a hidden folder is that hidden folder.
    if (rel === null || (rel && rel.split(path.sep).some(refused))) return null
    const st = await fs.promises.stat(file)
    if (st.isDirectory()) return { file, dir: true, size: 0, mtime: st.mtimeMs }
    if (!st.isFile() || !TYPES[extOf(file)] || st.size > SITE_LIMITS.file) return null
    return { file, dir: false, size: st.size, mtime: st.mtimeMs }
  } catch {
    return null
  }
}

/** Offline: its own files, its own inline script and style, and what it makes itself. */
export function siteCsp(online: boolean): string {
  const web = online ? ' https: wss:' : ''
  return [
    `default-src 'self' data: blob:${web}`,
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:${online ? ' https:' : ''}`,
    `style-src 'self' 'unsafe-inline' data: blob:${online ? ' https:' : ''}`,
    `connect-src 'self' data: blob:${web}`,
    `worker-src 'self' blob:`,
    `frame-src 'self' data: blob:${online ? ' https:' : ''}`,
    `form-action 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
  ].join('; ')
}

/**
 * What a page may open a connection to, held by the browser itself and by every frame and worker the page makes. It also
 * covers what a content policy does not: calls between browsers (WebRTC, over UDP and TCP) and looking a name up.
 * Chromium ends the process of a page that gets around the script below and tries; the window stays.
 */
const REACH = '(response-origin);webrtc=block'
const REACH_ONLINE = '(response-origin "https://*:*" "wss://*:*");webrtc=block;redirects=allow'

const HEADERS = {
  'Connection-Allowlist': REACH,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // A page that changed on disk is never shown as it was.
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=(), payment=(), clipboard-read=(), display-capture=(), midi=(), screen-wake-lock=()',
}

const ASKED = '/.ensemble/asked'
const ASKED_BYTES = 200
/** Where a page says that it would have sent itself elsewhere. */
const LEFT = '/.ensemble/left'

// Runs before anything of the page's own and takes itself out again. It tells which hosts the policy kept away (the
// person can then allow the web for this page) and takes away WebRTC, so a page that only looks for it goes on without
// it. What really keeps WebRTC in is REACH: a page can get at it again through a frame of its own. And a page that sends
// itself elsewhere stays as it is: what REACH stops would leave an error page in its place. On one line, so a line
// number in an error of the page is the one in its file.
const PRELUDE = `<script>(()=>{const f=window.fetch,seen=new Set();for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','RTCIceTransport'])try{Object.defineProperty(window,k,{value:undefined,writable:false,configurable:false})}catch(e){}
document.addEventListener('securitypolicyviolation',e=>{try{const u=new URL(e.blockedURI);if(!/^(https?|wss?):$/.test(u.protocol)||seen.has(u.host)||seen.size>${SITE_LIMITS.asked})return;seen.add(u.host);f('${ASKED}',{method:'POST',body:u.host}).catch(()=>{})}catch(x){}},true);
try{navigation.addEventListener('navigate',e=>{try{const u=new URL(e.destination.url);if(u.protocol!=='about:'&&(u.protocol!==location.protocol||u.host!==location.host)){e.preventDefault();if(/^https?:$/.test(u.protocol))f('${LEFT}',{method:'POST'}).catch(()=>{})}}catch(x){}})}catch(e){}
document.currentScript.remove()})()</script>`.replace(/\n/g, '')

/** Our script goes first in the page, after its doctype so the page keeps its layout mode (shared/page-start.ts). */
export function withPrelude(html: string, more = ''): string {
  const { at } = pageStart(html)
  return html.slice(0, at) + PRELUDE + more + html.slice(at)
}

// A page often brings its parts in with a script at its very end. While it is being written that script is not there yet,
// and what waits for it would stay unseen: such parts are shown. The script leaves with the rest of the page.
const GROWS = `<script>(()=>{const see=()=>{for(const e of document.querySelectorAll('body *'))if(getComputedStyle(e).opacity<0.05&&!e.getAnimations().length&&e.textContent.trim()){e.style.setProperty('opacity','1','important');e.style.setProperty('transform','none','important')}},t=setInterval(see,300);addEventListener('DOMContentLoaded',()=>clearInterval(t));document.currentScript.remove()})()</script>`

const words = (status: number, text: string): Response =>
  new Response(`<!doctype html><meta charset="utf-8"><title>${text}</title><style>body{font:14px/1.5 system-ui,sans-serif;color:#6b7280;display:grid;place-items:center;height:100vh;margin:0}</style><p>${text}</p>`, {
    status, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
  })

export interface SiteRequest { url: string; method: string; range?: string | null; body?: (most: number) => Promise<string>; onAsked?: (host: string) => void; onLeft?: () => void; /** This file went to the page. */ onServed?: (file: string) => void }

/** The first bytes of what a page posted, as text. The rest is never read: a page may send as much as it likes. */
export async function firstBytes(req: Request, most: number): Promise<string> {
  const reader = req.body?.getReader()
  if (!reader) return ''
  let got = Buffer.alloc(0)
  try {
    while (got.length < most) {
      const { done, value } = await reader.read()
      if (done) break
      got = Buffer.concat([got, value.subarray(0, most - got.length)])
    }
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  return got.toString('utf8')
}

/** Answers one request of a page. */
export async function serveSite(site: Site, req: SiteRequest): Promise<Response> {
  let u: URL
  try {
    u = new URL(req.url)
  } catch {
    return words(404, 'Not found')
  }
  if (u.pathname === ASKED && req.method === 'POST') {
    const host = ((await req.body?.(ASKED_BYTES)) || '').slice(0, ASKED_BYTES).toLowerCase()
    if (/^[a-z0-9](?:[a-z0-9.-]{0,98}[a-z0-9])?(:\d{1,5})?$/.test(host) && !site.asked.has(host) && site.asked.size < SITE_LIMITS.asked) {
      site.asked.add(host)
      req.onAsked?.(host)
    }
    return new Response(null, { status: 204, headers: HEADERS })
  }
  if (u.pathname === LEFT && req.method === 'POST') {
    req.onLeft?.()
    return new Response(null, { status: 204, headers: HEADERS })
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return words(405, 'Not available here')
  const parts = siteParts(u.pathname)
  if (!parts) return words(404, 'This is not part of the page')
  if (site.draft && parts.join('/') === site.page) {
    const headers = { ...HEADERS, 'Content-Type': TYPES.html, 'Content-Security-Policy': siteCsp(false), 'Connection-Allowlist': REACH }
    return new Response(req.method === 'HEAD' ? null : site.draft((html) => withPrelude(html, GROWS)), { status: 200, headers })
  }
  let past: Buffer | null = null
  const find = async (at: string[]): ReturnType<typeof locate> => {
    const was = site.then?.get(at.join('/').toLowerCase())
    if (was) {
      past = was()
      return past && TYPES[extOf(at.at(-1) || '')] ? { file: path.join(site.root, ...at), dir: false, size: past.length, mtime: 0 } : null
    }
    const copy = site.kept?.get(at.join('/').toLowerCase())
    const st = copy && (await fs.promises.stat(copy).catch(() => null))
    if (st) return { file: copy, dir: false, size: st.size, mtime: st.mtimeMs }
    const hit = await locate(site.root, at)
    if (!hit || !site.may) return hit
    // A folder is there only when its own page may be read: what else there is stays unsaid.
    const own = hit.dir ? ['index.html'] : []
    if (hit.dir && !(await locate(site.root, [...at, ...own]))) return null
    return site.may([...at, ...own].join('/'), [...(inside(site.root, hit.file) || '').split(path.sep).filter(Boolean), ...own].join('/')) ? hit : null
  }
  let hit = await find(parts)
  const last = parts[parts.length - 1] || ''
  // "/about" for about.html, as most hosts serve it.
  if (!hit && last && !path.extname(last)) hit = await find([...parts.slice(0, -1), `${last}.html`])
  if (!hit && parts.length) {
    // "/css/site.css" when the page's own folder is deeper than the folder it is served from.
    const dirs = site.page.split('/').slice(0, -1)
    for (let n = dirs.length; n > 0 && !hit; n--) hit = await find([...dirs.slice(0, n), ...parts])
  }
  if (hit?.dir) {
    if (!u.pathname.endsWith('/')) return new Response(null, { status: 302, headers: { ...HEADERS, Location: `${u.origin === 'null' ? `${SITE_SCHEME}://${u.host}` : u.origin}${u.pathname}/${u.search}` } })
    const rel = inside(site.root, hit.file)
    hit = await find([...(rel ? rel.split(path.sep) : []), 'index.html'])
  }
  if (!hit || hit.dir) return words(404, 'This page is not in the folder')
  req.onServed?.(hit.file)
  const ext = extOf(hit.file)
  const headers: Record<string, string> = { ...HEADERS, 'Content-Type': TYPES[ext], 'Content-Security-Policy': siteCsp(site.online), 'Connection-Allowlist': site.online ? REACH_ONLINE : REACH }
  if (/^x?html?$/.test(ext) && hit.size <= SITE_LIMITS.page) {
    const more = site.more?.()
    const text = past ? (past as Buffer).toString('utf8') : await fs.promises.readFile(hit.file, 'utf8').catch(() => null)
    if (text === null) return words(404, 'This page could not be read')
    return new Response(req.method === 'HEAD' ? null : ext === 'xhtml' ? text : withPrelude(text, more), { status: 200, headers })
  }
  headers['Accept-Ranges'] = 'bytes'
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.range || '')
  let start = 0
  let end = hit.size - 1
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, hit.size - Number(range[2]))
    end = range[1] && range[2] ? Math.min(Number(range[2]), hit.size - 1) : hit.size - 1
    if (start >= hit.size || start > end) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${hit.size}` } })
    headers['Content-Range'] = `bytes ${start}-${end}/${hit.size}`
  }
  headers['Content-Length'] = String(Math.max(0, end - start + 1))
  const status = headers['Content-Range'] ? 206 : 200
  if (req.method === 'HEAD' || hit.size === 0) return new Response(null, { status, headers })
  if (past) return new Response(new Uint8Array((past as Buffer).subarray(start, end + 1)), { status, headers })
  return new Response(Readable.toWeb(fs.createReadStream(hit.file, { start, end })) as unknown as ReadableStream<Uint8Array>, { status, headers })
}

/**
 * The folder a page is served from: its own, or as many folders up as its own links need ("../css/site.css",
 * "/assets/logo.svg"), never above `bound` (the chat's folder or work copy).
 */
export async function siteFolder(file: string, bound: string): Promise<{ root: string; page: string } | null> {
  try {
    const [page, top] = await Promise.all([fs.promises.realpath(file), fs.promises.realpath(bound)])
    if (inside(top, page) === null || !(await fs.promises.stat(page)).isFile()) return null
    const own = path.dirname(page)
    const up = (n: number): string => {
      let d = own
      while (n-- > 0 && d !== top && inside(top, path.dirname(d)) !== null) d = path.dirname(d)
      return d
    }
    const handle = await fs.promises.open(page, 'r')
    let text = ''
    try {
      const buf = Buffer.alloc(512 * 1024)
      text = buf.toString('utf8', 0, (await handle.read(buf, 0, buf.length, 0)).bytesRead)
    } finally {
      await handle.close()
    }
    let steps = 0
    const roots: string[] = []
    let looked = 0
    for (const m of text.matchAll(/(?:\b(?:src|href|poster|data-src)\s*=\s*["']?|url\(\s*["']?|\bfrom\s+["']|\bimport\s*\(?\s*["'])((?:\.\.\/)+|\/(?!\/)[^"'()\s>?#]+)/gi)) {
      if (m[1].startsWith('..')) steps = Math.max(steps, m[1].length / 3)
      else if (looked < 24 && !roots.includes(m[1])) {
        looked++
        roots.push(m[1])
      }
    }
    let root = up(steps)
    for (const want of roots) {
      const parts = siteParts(want)
      if (!parts?.length) continue
      for (let d = own; ; d = path.dirname(d)) {
        if (await locate(d, parts)) {
          // The higher of the two: both are ancestors of the page.
          if (d.length < root.length) root = d
          break
        }
        if (d === top || inside(top, path.dirname(d)) === null) break
      }
    }
    const rel = inside(root, page)
    if (!rel || rel.split(path.sep).some(refused)) return null
    return { root, page: rel.split(path.sep).join('/') }
  } catch {
    return null
  }
}

export const siteUrl = (site: Site): string => `${SITE_SCHEME}://${site.id}/${site.page.split('/').map(encodeURIComponent).join('/')}`
