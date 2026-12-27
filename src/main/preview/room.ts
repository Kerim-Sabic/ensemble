// The rooms a page made here is opened in out of sight (look.ts: what it looks like, press.ts: what its buttons do), and
// what is heard from it while it is open. Neither ever gets more than its own folder or its own address.
import path from 'node:path'
import { session, type Session } from 'electron'
import type { Finding } from '@shared/look'
import { firstBytes, serveSite, type Site, SITE_SCHEME } from './site'

export type Kind = 'page' | 'app'
/** What a room asks its owner. `host`: the one program it may read, "localhost:5173". */
export interface Ear {
  site(id: string): (Site & { used: Set<string> }) | undefined
  host: string
  watch: Watch | null
  /** Where several pages are open side by side: whose request this is, by its window or its site. */
  of?(who: number | string | undefined): Watch | null
}

/** Nothing answers there: whatever gets past the filter below ends at this address, without a name being looked up. */
export const NOWHERE = 'http://127.0.0.1:9'
const SANDBOX = 'sandbox allow-scripts allow-same-origin allow-forms allow-popups'
/** A page may send itself on to another of its own pages this often. */
const HOPS = 3
/** Of a page that fails without end, only the first is of interest. */
const EVENTS = 400

export const pause = (ms: number): Promise<null> => new Promise((r) => setTimeout(() => r(null), ms))
export const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
  let t: NodeJS.Timeout | undefined
  return Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms) })]).finally(() => clearTimeout(t))
}

/** A profile that forgets everything and reaches nothing but the page's folder, or the one program. */
export async function makeRoom(kind: Kind, name: string, ear: Ear): Promise<Session> {
  const ses = session.fromPartition(name)
  const who = (id: number | string | undefined): Watch | null => (ear.of ? ear.of(id) : ear.watch)
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.setDevicePermissionHandler(() => false)
  ses.on('will-download', (e) => e.preventDefault())
  if (kind === 'page') {
    ses.protocol.handle(SITE_SCHEME, async (req) => {
      const site = ear.site(new URL(req.url).hostname)
      if (!site) return new Response(null, { status: 404 })
      const res = await serveSite(site, { url: req.url, method: req.method, range: req.headers.get('range'), body: (most) => firstBytes(req, most), onLeft: () => { const w = who(site.id); if (w) w.web = true }, onServed: (f) => site.used.add(f) })
      if (res.status === 404) who(site.id)?.miss(req.url)
      res.headers.append('Content-Security-Policy', SANDBOX)
      return res
    })
    ses.webRequest.onBeforeRequest((d, cb) => {
      const cancel = !/^(ensemble-site:|data:|blob:|about:)/.test(d.url)
      if (cancel) who(d.webContentsId)?.refuse(d.url, d.resourceType)
      cb({ cancel })
    })
    await ses.setProxy({ mode: 'fixed_servers', proxyRules: NOWHERE, proxyBypassRules: '<-loopback>' })
    return ses
  }
  ses.webRequest.onBeforeRequest((d, cb) => {
    const cancel = !/^(data:|blob:|about:)/.test(d.url) && !(ownHost(d.url, ear.host) && (d.method === 'GET' || d.method === 'HEAD'))
    if (cancel) who(d.webContentsId)?.refuse(d.url, d.resourceType)
    cb({ cancel })
  })
  ses.webRequest.onCompleted((d) => { if (d.statusCode === 404 || d.statusCode === 410) who(d.webContentsId)?.miss(d.url, d.resourceType) })
  ses.webRequest.onErrorOccurred((d) => { if (ownHost(d.url, ear.host) && !/ERR_ABORTED|ERR_BLOCKED/.test(d.error)) who(d.webContentsId)?.refuse(d.url, d.resourceType) })
  ses.webRequest.onHeadersReceived((d, cb) => {
    if (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame') return cb({})
    const headers = { ...d.responseHeaders }
    const name = Object.keys(headers).find((k) => k.toLowerCase() === 'content-security-policy') || 'Content-Security-Policy'
    cb({ responseHeaders: { ...headers, [name]: [...(headers[name] || []), SANDBOX] } })
  })
  return ses
}

export function ownHost(url: string, host: string): boolean {
  try {
    const u = new URL(url)
    return !!host && u.host === host && (u.protocol === 'http:' || u.protocol === 'ws:') && !u.username && !u.password
  } catch {
    return false
  }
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
export class Watch {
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

  constructor(private kind: Kind, private start: string, private ear: Pick<Ear, 'host'>) {}

  private own(url: string): boolean {
    return this.kind === 'page' ? url.startsWith(new URL('/', this.start).href) : ownHost(url, this.ear.host)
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

  /** The errors since it was last asked. */
  take(): Finding[] {
    const out = [...this.errors.values()].map(({ parse: _p, ...f }) => f)
    this.errors.clear()
    this.count = 0
    return out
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
