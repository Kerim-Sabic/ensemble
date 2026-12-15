// The app's end of the Ensemble browser extension: a WebSocket server on 127.0.0.1 that only the paired
// extension can use (see protocol.ts), and the BraveDriver the agents' tools use to open tabs and drive them.
// Free of Electron, so it can be run from a plain terminal against a real browser in tests.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import type { BraveStatus, BraveTabInfo } from '@shared/types'
import type { BraveDriver, BrowserHooks, BrowserSurface } from '../types'
import { acceptUpgrade, type WsPeer } from './ws'
import { BraveTabSurface, type TabEvent, type TabLink } from './surface'
import { CODE_MS, CODE_TRIES, EXTENSION_ORIGIN, PORTS, PROTOCOL, cleanCode, newCode, nonce, proof, sameProof, type AuthMsg, type Ev, type Res } from './protocol'

export interface BraveBridgeOptions {
  /** The app's data folder: the pairing is kept in brave.json, the extension is copied to brave-extension. */
  dataDir: string
  /** The bundled extension folder (the repo's extension/, or resources/extension in an installed copy). */
  source?: string
  sealer?: { seal(s: string): string; open(s: string): string }
  log(kind: string, detail: unknown): void
  /** The ports to try, in order. Tests may pass their own. */
  ports?: number[]
  appVersion?: string
}

export interface BraveBridge extends BraveDriver {
  start(): Promise<void>
  stop(): Promise<void>
  pair(): { code: string; expiresAt: number }
  unpair(): void
  readonly folder: string
}

interface Saved {
  sealed?: boolean
  secret?: string
  browser?: string
  ext?: string
  pairedAt?: number
}

interface Pending {
  resolve(v: unknown): void
  reject(e: Error): void
  timer: NodeJS.Timeout
}

const HANDSHAKE_MS = 10_000

function readSaved(file: string, sealer?: BraveBridgeOptions['sealer']): Saved {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8')) as Saved
    if (typeof v?.secret !== 'string') return {}
    if (v.sealed && !sealer) return {}
    return { ...v, secret: v.sealed ? sealer!.open(v.secret) : v.secret }
  } catch {
    return {}
  }
}

function writeSaved(file: string, v: Saved, sealer?: BraveBridgeOptions['sealer']): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  const stored = sealer && v.secret ? { ...v, sealed: true, secret: sealer.seal(v.secret) } : v
  fs.writeFileSync(tmp, JSON.stringify(stored, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

function manifestVersion(dir: string): string | null {
  try {
    return String((JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { version?: string }).version || '') || null
  } catch {
    return null
  }
}

/** The bundled extension folder: the first of the usual places that holds a manifest. */
function findSource(given?: string): string | null {
  // Never fall through to a project's extension/ when the packaged copy is missing.
  if (given) return fs.existsSync(path.join(given, 'manifest.json')) ? given : null
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const here = (() => {
    try {
      return path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
    } catch {
      return ''
    }
  })()
  const candidates = [given, resources && path.join(resources, 'extension'), here && path.resolve(here, '../../extension'), path.resolve(process.cwd(), 'extension')]
  for (const c of candidates) if (c && fs.existsSync(path.join(c, 'manifest.json'))) return c
  return null
}

export function createBraveBridge(opts: BraveBridgeOptions): BraveBridge {
  const file = path.join(opts.dataDir, 'brave.json')
  const folder = path.join(opts.dataDir, 'brave-extension')
  const ports = opts.ports?.length ? opts.ports : PORTS
  let saved = readSaved(file, opts.sealer)
  let server: http.Server | null = null
  let port = 0
  let error: string | undefined
  let peer: WsPeer | null = null
  let ready = false
  let stoppedInBrowser = false
  let code: { code: string; expiresAt: number; tries: number } | null = null
  let nextId = 1
  const pending = new Map<number, Pending>()
  let tabs: BraveTabInfo[] = []
  const tabListeners = new Map<number, Set<(ev: TabEvent) => void>>()
  const statusListeners = new Set<(s: BraveStatus) => void>()
  let bundled: string | null = null
  let reloadAsked = false

  const status = (): BraveStatus => ({
    state: !server ? 'off' : ready ? 'connected' : saved.secret ? 'paired' : 'waiting',
    port,
    browser: saved.browser,
    extensionVersion: saved.ext,
    outdated: !!(ready && bundled && saved.ext && saved.ext !== bundled),
    tabs: tabs.length,
    agentTabs: tabs.filter((t) => t.ours).length,
    folder,
    error: stoppedInBrowser && ready ? 'The person pressed Stop in the Ensemble extension.' : error,
  })
  const changed = (): void => {
    const s = status()
    for (const fn of statusListeners) {
      try {
        fn(s)
      } catch {
        /* a listener's mistake must not stop the others */
      }
    }
  }
  const emitTab = (tabId: number, ev: TabEvent): void => {
    for (const fn of tabListeners.get(tabId) || []) {
      try {
        fn(ev)
      } catch {
        /* as above */
      }
    }
  }

  /** Copies the bundled extension to the stable folder the person loaded into their browser. */
  const copyExtension = (): void => {
    const src = findSource(opts.source)
    if (!src) {
      opts.log('brave', 'the bundled extension folder was not found')
      return
    }
    bundled = manifestVersion(src)
    try {
      if (path.resolve(src) === path.resolve(folder)) return
      fs.mkdirSync(folder, { recursive: true })
      fs.cpSync(src, folder, { recursive: true, force: true })
    } catch (e) {
      opts.log('brave', e)
    }
  }

  const fail = (why: string): void => {
    for (const [, p] of pending) {
      clearTimeout(p.timer)
      p.reject(new Error(why))
    }
    pending.clear()
  }

  const drop = (who: WsPeer): void => {
    if (peer !== who) return
    peer = null
    ready = false
    fail('The browser disconnected from Ensemble (it may have been closed).')
    for (const [tabId] of tabListeners) emitTab(tabId, { kind: 'detached', reason: 'disconnected' })
    changed()
  }

  const call = <T>(m: string, p?: unknown, ms = 20000): Promise<T> => {
    if (!peer || !ready) return Promise.reject(new Error(saved.secret ? 'The browser is not connected. Open Brave (with the Ensemble extension) and try again.' : 'No browser is paired with Ensemble yet. Set it up in Settings, under Your browser.'))
    const id = nextId++
    const to = peer
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('The browser did not answer in time.'))
      }, ms)
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      to.send(JSON.stringify({ t: 'req', id, m, p }))
    })
  }

  const onEvent = (ev: Ev): void => {
    if (ev.e === 'tabs' && Array.isArray(ev.tabs)) {
      const before = new Map(tabs.map((t) => [t.id, t]))
      tabs = (ev.tabs as BraveTabInfo[]).filter((t) => typeof t.id === 'number')
      const now = new Set(tabs.map((t) => t.id))
      for (const t of tabs) {
        const was = before.get(t.id)
        if (!was || was.url !== t.url || was.title !== t.title) emitTab(t.id, { kind: 'tab', url: t.url, title: t.title, loading: false })
      }
      for (const id of before.keys()) if (!now.has(id)) emitTab(id, { kind: 'closed' })
      changed()
    } else if (ev.e === 'cdp' && typeof ev.tabId === 'number') emitTab(ev.tabId, { kind: 'cdp', method: String(ev.method), params: (ev.params as Record<string, unknown>) || {} })
    else if (ev.e === 'detached' && typeof ev.tabId === 'number') emitTab(ev.tabId, { kind: 'detached', reason: String(ev.reason || '') })
    else if (ev.e === 'stopped') {
      stoppedInBrowser = ev.stopped === true
      if (stoppedInBrowser) for (const [tabId] of tabListeners) emitTab(tabId, { kind: 'stopped' })
      changed()
    }
  }

  /** One connection from a browser: hello, proof both ways, then requests and events. */
  const attach = (who: WsPeer) => {
    const mine = `${port}:${nonce()}`
    let authed = false
    const timer = setTimeout(() => {
      if (!authed) who.close(1008, 'Too slow')
    }, HANDSHAKE_MS)
    who.send(JSON.stringify({ t: 'hello', v: PROTOCOL, nonce: mine, app: opts.appVersion || '' }))
    const deny = (why: 'unknown' | 'code' | 'version', message: string): void => {
      who.send(JSON.stringify({ t: 'denied', why, message }))
      who.close(1008, why)
    }
    return {
      authenticated: () => authed,
      message: (text: string) => {
        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(text) as Record<string, unknown>
        } catch {
          return
        }
        if (!authed) {
          const a = msg as unknown as AuthMsg
          if ((a.t !== 'auth' && a.t !== 'pair') || typeof a.nonce !== 'string' || a.nonce.length < 16) return who.close(1008, 'Bad hello')
          if (a.v !== PROTOCOL) return deny('version', 'This extension and this Ensemble are different versions.')
          if (a.t === 'auth') {
            if (!saved.secret || !sameProof(a.proof, proof(saved.secret, 'ext', mine, a.nonce))) return deny('unknown', 'Ensemble does not know this browser. Pair it again.')
            who.send(JSON.stringify({ t: 'ok', proof: proof(saved.secret, 'srv', a.nonce, mine) }))
          } else {
            const c = code
            if (!c || Date.now() > c.expiresAt) return deny('code', 'There is no pairing code waiting. Get a new one in Ensemble.')
            if (!sameProof(a.proof, proof(c.code, 'ext', mine, a.nonce))) {
              c.tries++
              if (c.tries >= CODE_TRIES) code = null
              return deny('code', 'That code did not match.')
            }
            code = null
            const secret = randomBytes(32).toString('base64url')
            const next = { secret, browser: String(a.browser || '').slice(0, 60), ext: String(a.ext || '').slice(0, 20), pairedAt: Date.now() }
            try { writeSaved(file, next, opts.sealer) } catch {
              return deny('code', 'Ensemble could not save this pairing. Check the app data folder and get a new code.')
            }
            saved = next
            who.send(JSON.stringify({ t: 'paired', secret, proof: proof(c.code, 'srv', a.nonce, mine) }))
          }
          authed = true
          clearTimeout(timer)
          saved = { ...saved, browser: String(a.browser || saved.browser || '').slice(0, 60), ext: String(a.ext || saved.ext || '').slice(0, 20) }
          if (a.t === 'auth') {
            try { writeSaved(file, saved, opts.sealer) } catch { opts.log('brave', 'Could not update the paired browser version.') }
          }
          // One browser at a time: a newer connection replaces an older one.
          const old = peer
          if (old && old !== who) drop(old)
          peer = who
          ready = true
          stoppedInBrowser = false
          error = undefined
          if (old && old !== who) old.close(1000, 'Replaced')
          changed()
          void call<{ stopped?: boolean }>('info', undefined, 5000).then((r) => {
            if (who !== peer) return
            stoppedInBrowser = !!r?.stopped
            changed()
          }, () => undefined)
          void call<BraveTabInfo[]>('tabs.list', undefined, 8000).then((list) => {
            if (who === peer) onEvent({ t: 'ev', e: 'tabs', tabs: list })
          }, () => undefined)
          // An older copy of the extension: the files on disk are new already, so it only has to reload them.
          if (bundled && saved.ext && saved.ext !== bundled && !reloadAsked) {
            reloadAsked = true
            void call('reload', undefined, 5000).catch(() => undefined)
          }
          return
        }
        if (peer !== who) return
        if (msg.t === 'ping') return who.send(JSON.stringify({ t: 'pong' }))
        if (msg.t === 'res') {
          const r = msg as unknown as Res
          const p = pending.get(r.id)
          if (!p) return
          pending.delete(r.id)
          clearTimeout(p.timer)
          if (r.ok) p.resolve(r.r)
          else p.reject(new Error(String(r.e || 'The browser could not do that.')))
          return
        }
        if (msg.t === 'ev') onEvent(msg as unknown as Ev)
      },
      closed: () => {
        clearTimeout(timer)
        drop(who)
      },
    }
  }

  const listen = (p: number): Promise<http.Server | null> =>
    new Promise((resolve) => {
      const srv = http.createServer((_req, res) => {
        res.writeHead(404, { 'content-type': 'text/plain' })
        res.end('Ensemble')
      })
      srv.on('upgrade', (req, socket, head) => {
        // Only the Ensemble extension: a web page can open a WebSocket to 127.0.0.1 too, but its Origin is the site's.
        if (req.headers.origin !== EXTENSION_ORIGIN || req.url !== '/ensemble') {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
          return
        }
        acceptUpgrade(req, socket, head, attach)
      })
      srv.once('error', () => resolve(null))
      srv.maxConnections = 16
      srv.listen(p, '127.0.0.1', () => resolve(srv))
    })

  /** One step at a time per window (see TabLink.exclusive). */
  const queues = new Map<string, Promise<unknown>>()
  const link: TabLink = {
    call: (m, p, ms) => call(m, p, ms),
    exclusive<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
      const win = tabs.find((t) => t.id === tabId)?.windowId
      const key = win === undefined ? `tab:${tabId}` : `window:${win}`
      const before = queues.get(key) || Promise.resolve()
      const run = before.then(fn, fn)
      const tail = run.then(
        () => undefined,
        () => undefined,
      )
      queues.set(key, tail)
      void tail.then(() => {
        if (queues.get(key) === tail) queues.delete(key)
      })
      return run
    },
    listen(tabId, fn) {
      let set = tabListeners.get(tabId)
      if (!set) tabListeners.set(tabId, (set = new Set()))
      set.add(fn)
      return () => {
        set!.delete(fn)
        if (!set!.size) tabListeners.delete(tabId)
      }
    },
  }

  return {
    folder,
    async start() {
      if (server) return
      copyExtension()
      for (const p of ports) {
        const srv = await listen(p)
        if (srv) {
          server = srv
          port = p
          break
        }
      }
      error = server ? undefined : `Ports ${ports[0]}-${ports[ports.length - 1]} are all in use, so the browser extension cannot connect.`
      if (error) opts.log('brave', error)
      changed()
    },
    async stop() {
      code = null
      fail('Ensemble is closing.')
      peer?.close(1001, 'Closing')
      peer = null
      ready = false
      const srv = server
      server = null
      if (srv) await new Promise<void>((r) => srv.close(() => r()))
      changed()
    },
    pair() {
      if (!server?.listening || !port) throw new Error('The browser connection is offline. Start it before pairing.')
      code = { code: newCode(), expiresAt: Date.now() + CODE_MS, tries: 0 }
      return { code: code.code, expiresAt: code.expiresAt }
    },
    unpair() {
      saved = {}
      code = null
      try {
        fs.rmSync(file, { force: true })
      } catch {
        /* nothing saved */
      }
      const p = peer
      peer = null
      ready = false
      tabs = []
      fail('The browser was disconnected in Ensemble.')
      if (p) {
        p.send(JSON.stringify({ t: 'denied', why: 'unknown', message: 'Ensemble disconnected this browser.' }))
        p.close(1000, 'Unpaired')
      }
      changed()
    },
    status,
    onStatus(cb) {
      statusListeners.add(cb)
      return () => statusListeners.delete(cb)
    },
    async tabs() {
      const list = await call<BraveTabInfo[]>('tabs.list')
      onEvent({ t: 'ev', e: 'tabs', tabs: list })
      return list
    },
    async newTab(url, o) {
      const t = await call<BraveTabInfo>('tabs.create', { url, active: !!o?.active }, 30000)
      return t
    },
    async activate(tabId) {
      await call('tabs.activate', { tabId, focus: true })
    },
    async close(tabId) {
      await call('tabs.close', { tabId })
    },
    surface(tabId: number, hooks: BrowserHooks): BrowserSurface {
      return new BraveTabSurface(link, tabId, hooks)
    },
    activity(tabId, who) {
      if (!peer || !ready) return
      void call('ui.activity', { tabId, who }, 5000).catch(() => undefined)
    },
  }
}

export { cleanCode }
