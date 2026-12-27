// "On my phone": one result, opened for a phone in the same network, straight from this computer. No server of ours, no
// account, nothing sent up.
//
// It is a door on the person's computer, so it is as narrow as it can be. It listens only while it is on, at one address
// and a port of its own, never at the phone page's (remote.ts): a page an agent made must not stand at the same address
// as that. Whoever does not have the secret from the square gets no answer at all. Whoever has it can read the files
// this one result is made of and nothing else; nothing can be written, listed or asked for. The guards both doors need
// are in near.ts, what a page may read at all in site.ts, which files are the result's in phone-files.ts.
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import fs from 'node:fs'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Readable } from 'node:stream'
import type { PhoneEnd } from '@shared/phone'
import type { ShownKind } from '@shared/preview'
import { nearby, onlyNear } from '../near'
import { around, firstPage, liveScript } from './phone-page'
import { Belongs } from './phone-files'
import { TEXT } from './phones'
import { refused, serveSite, siteCsp, siteFolder, typeOf, type Site } from './site'
import { watchSite } from './watch'

export const PHONE_LIMITS = {
  headersMs: 8_000,
  requestMs: 15_000,
  connections: 32,
  /** Without a visit it ends, and it never stays on longer than this. */
  idleMs: 60 * 60_000,
  mostMs: 12 * 60 * 60_000,
  /** Wrong secrets: from one address until it is no longer heard, and from all until the door closes. */
  missesEach: 5,
  misses: 20,
  live: 8,
  /** How much of a text is shown. */
  text: 2 * 1024 * 1024,
} as const

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
const place = (p: string): string => p.split('/').map(encodeURIComponent).join('/')
const FILE = '/file/'

export interface DoorFor {
  kind: ShownKind
  title: string
  /** The file on show, and the folder its page may not reach above. */
  full: string
  bound: string
  /** The person allowed the web for this page. */
  online?: boolean
  /** Files its page loaded on this computer. */
  used?: () => Iterable<string>
}

export class PhoneDoor {
  readonly since = Date.now()
  seen = Date.now()
  visits = 0
  ended: PhoneEnd | null = null
  port = 0
  private secret = randomBytes(32).toString('base64url')
  private pass = randomBytes(32).toString('base64url')
  private name = `e${randomBytes(6).toString('hex')}`
  private v = 1
  private server: http.Server | null = null
  private live = new Set<http.ServerResponse>()
  private missed = new Map<string, number>()
  private misses = 0
  /** Asked for and not there (yet). */
  private wanted = new Set<string>()
  private stops: (() => void)[] = []

  private constructor(readonly address: string, private it: DoorFor, private site: Site, private belongs: Belongs, private changed: () => void, private over: (why: PhoneEnd) => void) {}

  /** Null when the result is not there, or is of a kind a phone cannot show. */
  static async open(address: string, it: DoorFor, changed: () => void = () => undefined, over: (why: PhoneEnd) => void = () => undefined): Promise<PhoneDoor | null> {
    const from = it.kind === 'page' ? await siteFolder(it.full, it.bound) : await alone(it.full)
    if (!from) return null
    const belongs = new Belongs(from.root, from.page, it.kind === 'page' ? it.used : undefined)
    if (it.kind === 'page') await belongs.read(path.join(from.root, from.page))
    const site: Site = { id: 'phone', ...from, online: it.online === true, asked: new Set(), may: (asked, real) => belongs.has(asked) || belongs.has(real) }
    const door = new PhoneDoor(address, it, site, belongs, changed, over)
    await door.listen()
    return door
  }

  get url(): string { return `http://${this.address}:${this.port}/r/${this.secret}` }
  get looking(): number { return this.live.size }
  /** What a phone that opened it holds. For the checks. */
  get held(): string { return `${this.name}=${this.pass}` }

  private listen(): Promise<void> {
    return new Promise((done, fail) => {
      const server = http.createServer({ connectionsCheckingInterval: 2_000, requireHostHeader: false }, (req, res) => void this.handle(req, res).catch(() => req.socket.destroy()))
      onlyNear(server, PHONE_LIMITS)
      // Whatever is not a plain question is cut without a word: a wrong one, a socket, a tunnel, "may I send more?".
      server.on('clientError', (_e, socket) => socket.destroy())
      server.on('upgrade', (_r, socket) => socket.destroy())
      server.on('connect', (_r, socket) => socket.destroy())
      server.on('checkContinue', (req: http.IncomingMessage) => req.socket.destroy())
      server.on('checkExpectation', (req: http.IncomingMessage) => req.socket.destroy())
      server.once('error', fail)
      server.listen(0, this.address, () => {
        server.off('error', fail)
        server.on('error', () => undefined)
        this.port = (server.address() as AddressInfo).port
        this.server = server
        this.stops.push(watchSite(this.site.root, (files) => {
          if (files.some((f) => this.belongs.has(f) || this.wanted.has(f.toLowerCase()))) void this.again()
        }))
        const beat = setInterval(() => this.beat(), 15_000)
        beat.unref()
        this.stops.push(() => clearInterval(beat))
        done()
      })
    })
  }

  /** Every quarter of a minute: is anybody still looking, is this network still there? */
  beat(): void {
    const now = Date.now()
    if (now - this.seen > PHONE_LIMITS.idleMs) return this.end('idle')
    if (now - this.since > PHONE_LIMITS.mostMs) return this.end('long')
    if (!this.address.startsWith('127.') && !nearby().some((n) => n.address === this.address)) return this.end('network')
    // A phone that went out of reach is noticed by this.
    for (const res of this.live) res.write(':\n\n')
  }

  /** The result is another one now: every phone that has it open reads it again. */
  async again(): Promise<void> {
    // Between an old file and a new one of the same name there may be none: the next change tells.
    if (!(await fs.promises.stat(path.join(this.site.root, this.site.page)).catch(() => null)) || this.ended) return
    this.v++
    for (const res of this.live) res.write(`data: ${this.v}\n\n`)
  }

  online(on: boolean): void {
    if (this.site.online === on) return
    this.site.online = on
    void this.again()
  }

  /** Nothing listens after this. */
  end(why: PhoneEnd): void {
    if (this.ended) return
    this.ended = why
    for (const stop of this.stops) stop()
    for (const res of this.live) res.end('data: end\n\n')
    this.live.clear()
    const server = this.server
    this.server = null
    server?.close()
    // A moment for that last word to go out, then whatever is still open is cut.
    server?.closeIdleConnections()
    setTimeout(() => server?.closeAllConnections(), 250)
    this.over(why)
  }

  private visit(): void {
    this.seen = Date.now()
    this.changed()
  }

  private miss(ip: string): void {
    this.missed.set(ip, (this.missed.get(ip) || 0) + 1)
    if (++this.misses >= PHONE_LIMITS.misses) this.end('guessed')
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const cut = (): void => { req.socket.destroy() }
    const home = `${this.address}:${this.port}`
    const h = req.headers
    if (this.ended || h.host !== home) return cut()
    if (h.origin !== undefined && h.origin !== `http://${home}`) return cut()
    const site = h['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin' && site !== 'none') return cut()
    const ip = req.socket.remoteAddress || ''
    const target = req.url || ''

    if (target.startsWith('/r/')) {
      if ((this.missed.get(ip) || 0) >= PHONE_LIMITS.missesEach) return cut()
      if (!same(target.slice(3), this.secret)) { this.miss(ip); return cut() }
      if (req.method !== 'GET') return cut()
      this.visits++
      this.visit()
      const nonce = randomBytes(12).toString('base64')
      res.writeHead(200, { ...OURS(nonce), 'Set-Cookie': `${this.name}=${this.pass}; Path=/; HttpOnly; SameSite=Strict` })
      return void res.end(firstPage(this.it.kind === 'page' ? `/${place(this.site.page)}` : '/', nonce))
    }

    const held = (h.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${this.name}=`))
    if (!held) return cut()
    if (!same(held, this.held)) {
      if ((this.missed.get(ip) || 0) < PHONE_LIMITS.missesEach) this.miss(ip)
      return cut()
    }
    return this.answer(req, res, target)
  }

  /** From a phone that was let in. The page it shows is not trusted any more than on this computer. */
  private async answer(req: http.IncomingMessage, res: http.ServerResponse, target: string): Promise<void> {
    const no = (status: number): void => { res.writeHead(status, OURS()); res.end() }
    // Every browser tidies an address before it asks. One that is not tidy was not written by one.
    const u = /^\/(?!\/)[^\\]*$/.test(target) ? URL.parse(target, `http://${this.address}:${this.port}`) : null
    if (!u || u.pathname + u.search !== target) return no(404)
    // What a request brings along is never read: nothing here takes anything.
    if (req.method === 'POST' && /^\/\.ensemble\/(asked|left|here)$/.test(target) && Number(req.headers['content-length'] || 0) <= 1_000 && !req.headers['transfer-encoding']) {
      if (target.endsWith('here')) this.visit()
      req.resume()
      return no(204)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Connection', 'close'); return no(405) }
    if (target === '/.ensemble/live' && req.method === 'GET') return this.listenIn(req, res)
    if (u.pathname.startsWith('/.')) return no(404)

    const site: Site = { ...this.site, more: () => liveScript(v) }
    const v = this.v
    let url = u.href
    if (this.it.kind !== 'page') {
      if (u.pathname === '/') return this.frame(req, res, v)
      const name = `${FILE}${encodeURIComponent(this.site.page)}`
      if (u.pathname !== name) return no(404)
      url = `http://${u.host}/${encodeURIComponent(this.site.page)}`
    }
    let file = ''
    const got = await serveSite(site, { url, method: req.method, range: req.headers.range, onServed: (f) => { file = f } })
    if (got.status === 404 && this.wanted.size < 200) try { this.wanted.add(decodeURIComponent(u.pathname.slice(1)).toLowerCase()) } catch { /* no name */ }
    if (file && this.it.kind === 'page') await this.belongs.read(file)
    res.writeHead(got.status, { ...Object.fromEntries(got.headers), 'X-Frame-Options': 'SAMEORIGIN' })
    if (!got.body) return void res.end()
    const body = Readable.fromWeb(got.body as import('node:stream/web').ReadableStream)
    body.on('error', () => res.destroy())
    res.on('close', () => body.destroy())
    body.pipe(res)
  }

  /** The page around a result that is one file. */
  private async frame(req: http.IncomingMessage, res: http.ServerResponse, v: number): Promise<void> {
    const nonce = randomBytes(12).toString('base64')
    let text: string | undefined
    if (TEXT.test(this.site.page)) {
      // As it is on the disk this moment, and still the file that was put on show: never through a link laid since.
      const now = await alone(path.join(this.site.root, this.site.page))
      if (now?.root === this.site.root && now.page === this.site.page) text = await start(path.join(now.root, now.page))
      if (text === undefined) { res.writeHead(404, OURS()); return void res.end() }
    }
    res.writeHead(200, OURS(nonce))
    res.end(req.method === 'HEAD' ? undefined : around(this.it.kind, this.it.title, FILE + encodeURIComponent(this.site.page), v, nonce, text))
  }

  private listenIn(req: http.IncomingMessage, res: http.ServerResponse): void {
    if (this.live.size >= PHONE_LIMITS.live) { const old = this.live.values().next().value!; this.live.delete(old); old.end() }
    res.writeHead(200, { ...OURS(), 'Content-Type': 'text/event-stream; charset=utf-8' })
    res.write(`data: ${this.v}\n\n`)
    this.live.add(res)
    this.changed()
    req.on('close', () => { if (this.live.delete(res)) this.changed() })
  }
}

const OURS = (nonce = ''): Record<string, string> => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': nonce ? `default-src 'none'; img-src 'self'; media-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` : siteCsp(false),
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
})

/** A result that is one file: that file as the disk names it, and nothing beside it. */
async function alone(full: string): Promise<{ root: string; page: string } | null> {
  try {
    const file = await fs.promises.realpath(full)
    const page = path.basename(file)
    if (refused(page) || !typeOf(TEXT.test(page) ? 'a.txt' : page) || !(await fs.promises.stat(file)).isFile()) return null
    return { root: path.dirname(file), page }
  } catch {
    return null
  }
}
async function start(file: string): Promise<string | undefined> {
  const h = await fs.promises.open(file, 'r').catch(() => null)
  if (!h) return undefined
  try {
    const b = Buffer.alloc(Math.min(PHONE_LIMITS.text, (await h.stat()).size))
    return b.toString('utf8', 0, (await h.read(b, 0, b.length, 0)).bytesRead)
  } catch { return undefined } finally { await h.close() }
}
