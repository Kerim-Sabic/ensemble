// The person's own browser through the Ensemble extension: the protocol, the extension's manifest, and the
// bridge's door (src/main/hands/brave). No browser here: a scripted stand-in plays the extension. The real
// browser is covered by scripts/brave-e2e.mjs (a real Brave with a throwaway profile).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { createBraveBridge } from '../../src/main/hands/brave/bridge'
import { CDP_ALLOWED, CODE_ALPHABET, CODE_TRIES, EXTENSION_ID, EXTENSION_ORIGIN, cleanCode, newCode, proof, sameProof } from '../../src/main/hands/brave/protocol'
import { keyDef, parseKeys, webAddress } from '../../src/main/hands/brave/surface'
import { withScheme } from '../../src/main/hands/address'
import type { Ctx } from './ctx'

const root = process.cwd()

/** A stand-in for the extension: a raw WebSocket client that can claim any origin. */
class FakeExtension {
  private socket: Duplex | null = null
  private buf = Buffer.alloc(0)
  readonly inbox: Record<string, unknown>[] = []
  status = 0
  constructor(private port: number) {}

  connect(origin = EXTENSION_ORIGIN): Promise<number> {
    return new Promise((resolve) => {
      const req = http.request({
        host: '127.0.0.1',
        port: this.port,
        path: '/ensemble',
        headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: origin },
      })
      req.on('response', (res) => resolve((this.status = res.statusCode || 0)))
      req.on('upgrade', (_res, socket, head: Buffer) => {
        this.socket = socket
        // Bytes that came with the upgrade answer (the bridge's hello, often) arrive here, not as data.
        if (head?.length) {
          this.buf = Buffer.concat([this.buf, head])
          this.read()
        }
        socket.on('data', (d: Buffer) => {
          this.buf = Buffer.concat([this.buf, d])
          this.read()
        })
        resolve((this.status = 101))
      })
      req.on('error', () => resolve(0))
      req.end()
    })
  }

  private read(): void {
    while (this.buf.length >= 2) {
      let len = this.buf[1] & 0x7f
      let at = 2
      if (len === 126) {
        if (this.buf.length < 4) return
        len = this.buf.readUInt16BE(2)
        at = 4
      } else if (len === 127) {
        if (this.buf.length < 10) return
        len = Number(this.buf.readBigUInt64BE(2))
        at = 10
      }
      if (this.buf.length < at + len) return
      const op = this.buf[0] & 0x0f
      const body = this.buf.subarray(at, at + len)
      this.buf = this.buf.subarray(at + len)
      if (op === 0x1) {
        try {
          this.inbox.push(JSON.parse(body.toString('utf8')))
        } catch {
          /* not ours */
        }
      }
    }
  }

  send(msg: unknown): void {
    const body = Buffer.from(JSON.stringify(msg))
    const mask = Buffer.from([7, 1, 9, 3])
    const head = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0x80 | 126, body.length >> 8, body.length & 255])
    this.socket?.write(Buffer.concat([head, mask, Buffer.from(body.map((b, i) => b ^ mask[i & 3]))]))
  }

  async next(t: string, ms = 3000): Promise<Record<string, unknown> | null> {
    const start = Date.now()
    while (Date.now() - start < ms) {
      const i = this.inbox.findIndex((m) => m.t === t)
      if (i >= 0) return this.inbox.splice(i, 1)[0]
      await new Promise((r) => setTimeout(r, 20))
    }
    return null
  }

  close(): void {
    this.socket?.destroy()
  }
}

export default async function brave(c: Ctx): Promise<void> {
  const { check, same } = c

  // ───────────── the protocol ─────────────
  const code = newCode()
  check('a pairing code has 28 characters a person cannot misread', code.length === 28 && [...code].every((ch) => CODE_ALPHABET.includes(ch)) && !/[01OIL]/.test(code))
  same('what a person types is cleaned (spaces, dashes, case)', cleanCode(' ab cd-ef 23 '), 'ABCDEF23')
  const p = proof('secret', 'ext', 'a', 'b')
  check('a proof depends on its key, its direction and both nonces', p !== proof('secret', 'srv', 'a', 'b') && p !== proof('other', 'ext', 'a', 'b') && p !== proof('secret', 'ext', 'b', 'a'))
  check('a proof is compared exactly', sameProof(p, p) && !sameProof(p.slice(0, -1) + (p.endsWith('0') ? '1' : '0'), p) && !sameProof('', p) && !sameProof(undefined, p))

  // ───────────── the extension's manifest ─────────────
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'manifest.json'), 'utf8')) as {
    key: string
    version: string
    permissions: string[]
    host_permissions?: string[]
    background: { service_worker: string; type?: string }
    content_scripts?: unknown
    externally_connectable?: unknown
    minimum_chrome_version?: string
  }
  const der = Buffer.from(manifest.key, 'base64')
  const id = [...createHash('sha256').update(der).digest('hex').slice(0, 32)].map((h) => String.fromCharCode(97 + parseInt(h, 16))).join('')
  same('the extension ID the bridge trusts comes from the key in the manifest', id, EXTENSION_ID)
  same('the extension asks for no more than it needs', [...manifest.permissions].sort(), ['alarms', 'debugger', 'storage', 'tabGroups', 'tabs'])
  check('no blanket site access, content scripts or pages that can message it', !manifest.host_permissions?.length && !manifest.content_scripts && !manifest.externally_connectable)
  check('needs a browser that keeps a WebSocket alive (116 or newer)', Number(manifest.minimum_chrome_version) >= 116)
  const allow = fs.readFileSync(path.join(root, 'extension', 'allow.js'), 'utf8')
  const list = /CDP_ALLOWED = \[([\s\S]*?)\]/.exec(allow)?.[1] || ''
  same('the extension and the app allow the same DevTools commands', [...list.matchAll(/'([A-Za-z.]+)'/g)].map((m) => m[1]), [...CDP_ALLOWED])
  check('nothing that reads cookies, storage or the network is allowed', !CDP_ALLOWED.some((m) => /^(Network|Storage|Fetch|IndexedDB|DOMStorage|CacheStorage|Browser|Target|Security)\./.test(m)))
  const bg = fs.readFileSync(path.join(root, 'extension', 'background.js'), 'utf8')
  check('the extension only connects to this computer', /ws:\/\/127\.0\.0\.1:/.test(bg) && !/wss?:\/\/(?!127\.0\.0\.1)/.test(bg))
  check('the extension checks the app\'s proof before obeying', /msg\.proof !== want/.test(bg) && /if \(!connected\) return/.test(bg))

  // ───────────── keys and addresses ─────────────
  same('Enter types a return', keyDef('Enter'), { key: 'Enter', code: 'Enter', vk: 13, text: '\r' })
  same('a letter has its physical code', keyDef('a'), { key: 'a', code: 'KeyA', vk: 65, text: 'a' })
  same('F5 is known', keyDef('f5')?.vk, 116)
  same('combinations are read', parseKeys('Control+A Backspace').map((k) => [k.def.key, k.mods]), [['a', ['control']], ['Backspace', []]])
  let unknown = ''
  try {
    parseKeys('Hyper+Q')
  } catch (e) {
    unknown = (e as Error).message
  }
  check('an unknown key is refused in plain words', /not a key/.test(unknown))
  same('a bare name is a web address', webAddress('northwind.example/orders'), 'https://northwind.example/orders')
  same('localhost stays plain http', webAddress('localhost:5173'), 'http://localhost:5173')
  // The same rule serves the built-in browser, where "localhost:5173" used to be refused as an unknown scheme.
  same('a host and port is not a scheme', [withScheme('localhost:5173/app'), withScheme('northwind.example:8080/x'), withScheme('127.0.0.1:3000')], ['http://localhost:5173/app', 'https://northwind.example:8080/x', 'http://127.0.0.1:3000'])
  same('real schemes are left alone', [withScheme('https://harbor.example'), withScheme('about:blank'), withScheme('file:///C:/x.html')], ['https://harbor.example', 'about:blank', 'file:///C:/x.html'])
  let local = ''
  try {
    webAddress('C:\\Users\\ada\\notes.txt')
  } catch (e) {
    local = (e as Error).message
  }
  check("local files do not open in the person's browser", /built-in browser/.test(local))

  // ───────────── the bridge's door ─────────────
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-brave-check-'))
  const port = 47390 + Math.floor(Math.random() * 40)
  const log: string[] = []
  // Exercise the same storage boundary as the app without requiring a Windows keyring.
  const sealer = { seal: (s: string) => Buffer.from(s).toString('hex'), open: (s: string) => Buffer.from(s, 'hex').toString() }
  const make = () => createBraveBridge({ dataDir: dir, source: path.join(root, 'extension'), sealer, log: (k, d) => log.push(`${k} ${d}`), ports: [port] })
  let bridge = make()
  await bridge.start()
  same('a fresh bridge waits for a browser to pair', [bridge.status().state, bridge.status().port], ['waiting', port])
  check('the extension is copied where the person loads it from', fs.existsSync(path.join(bridge.folder, 'manifest.json')) && fs.existsSync(path.join(bridge.folder, 'background.js')))

  const site = new FakeExtension(port)
  same('a web page cannot open the door', await site.connect('https://northwind.example'), 403)

  const ext = new FakeExtension(port)
  same('the extension can', await ext.connect(), 101)
  const hello = (await ext.next('hello')) as { nonce: string; v: number }
  check('the bridge says hello with a fresh nonce', !!hello && hello.v === 1 && hello.nonce.length >= 16)
  const mine = 'extension-nonce-0001'
  ext.send({ t: 'pair', v: 1, nonce: mine, proof: proof('WRONGCOD', 'ext', hello.nonce, mine), ext: '1.0.0', browser: 'Brave 158' })
  same('no code waiting: pairing is denied', ((await ext.next('denied')) as { why?: string } | null)?.why, 'code')
  ext.close()

  const pairing = bridge.pair()
  check('a pairing code lasts ten minutes', Math.abs(pairing.expiresAt - Date.now() - 10 * 60_000) < 5000)
  // Wrong codes: after a few, the code is thrown away, so it cannot be guessed.
  for (let i = 0; i < CODE_TRIES; i++) {
    const guess = new FakeExtension(port)
    await guess.connect()
    const h = (await guess.next('hello')) as { nonce: string }
    guess.send({ t: 'pair', v: 1, nonce: mine, proof: proof(`GUESS00${i}`, 'ext', h.nonce, mine), ext: '1.0.0', browser: 'Brave 158' })
    await guess.next('denied')
    guess.close()
  }
  const late = new FakeExtension(port)
  await late.connect()
  const lh = (await late.next('hello')) as { nonce: string }
  late.send({ t: 'pair', v: 1, nonce: mine, proof: proof(pairing.code, 'ext', lh.nonce, mine), ext: '1.0.0', browser: 'Brave 158' })
  check(`after ${CODE_TRIES} wrong codes even the right one no longer works`, !!(await late.next('denied')) && bridge.status().state === 'waiting')
  late.close()

  const fresh = bridge.pair()
  const real = new FakeExtension(port)
  await real.connect()
  const rh = (await real.next('hello')) as { nonce: string }
  check('server challenge is bound to the listening port', rh.nonce.startsWith(bridge.status().port + ':'))
  real.send({ t: 'pair', v: 1, nonce: mine, proof: proof(fresh.code, 'ext', rh.nonce, mine), ext: manifest.version, browser: 'Brave 158' })
  const paired = (await real.next('paired')) as { secret: string; proof: string } | null
  check('the right code pairs, and the bridge proves it knew the code', !!paired && paired.secret.length >= 32 && paired.proof === proof(fresh.code, 'srv', mine, rh.nonce))
  same('the browser is connected', bridge.status().state, 'connected')
  check('the bundled version is ready without a reload', !bridge.status().outdated && bridge.status().extensionVersion === manifest.version)
  const stored = fs.readFileSync(path.join(dir, 'brave.json'), 'utf8')
  check('the sealed secret is kept for next time, the code is not', sealer.open(JSON.parse(stored).secret) === paired?.secret && !stored.includes(fresh.code))
  check('no plain secret on disk with protected storage', !!paired && !stored.includes(paired.secret))

  // Requests go to the browser and come back.
  const answer = async (): Promise<void> => {
    const req = (await real.next('req')) as { id: number; m: string } | null
    if (!req) return
    if (req.m === 'tabs.list') real.send({ t: 'res', id: req.id, ok: true, r: [{ id: 7, windowId: 1, url: 'https://northwind.example/', title: 'Northwind', active: true, ours: false }] })
    else real.send({ t: 'res', id: req.id, ok: true, r: { browser: 'Brave 158', ext: manifest.version, stopped: false } })
  }
  void answer()
  void answer()
  void answer()
  const tabs = await bridge.tabs()
  same('a request reaches the browser and its answer comes back', tabs.map((t) => t.title), ['Northwind'])
  real.send({ t: 'ev', e: 'stopped', stopped: true })
  await c.until('the person pressed Stop', () => /Stop/.test(bridge.status().error || ''), 3000)
  check('Stop in the browser shows in the status', /Stop/.test(bridge.status().error || ''))
  real.close()
  await c.until('the browser went away', () => bridge.status().state === 'paired', 3000)
  same('when the browser closes, the pairing is kept', bridge.status().state, 'paired')
  let offline = ''
  try {
    await bridge.tabs()
  } catch (e) {
    offline = (e as Error).message
  }
  check('asking a closed browser says so in plain words', /not connected/.test(offline))

  // A restart: the same browser proves the secret and is back.
  await bridge.stop()
  bridge = make()
  await bridge.start()
  same('after a restart the pairing is remembered', bridge.status().state, 'paired')
  const back = new FakeExtension(port)
  await back.connect()
  const bh = (await back.next('hello')) as { nonce: string }
  back.send({ t: 'auth', v: 1, nonce: mine, proof: proof(paired!.secret, 'ext', bh.nonce, mine), ext: '1.0.0', browser: 'Brave 158' })
  const ok = (await back.next('ok')) as { proof: string } | null
  check('the paired browser is let back in, and the bridge proves the secret too', !!ok && ok.proof === proof(paired!.secret, 'srv', mine, bh.nonce))
  const impostor = new FakeExtension(port)
  await impostor.connect()
  const ih = (await impostor.next('hello')) as { nonce: string }
  impostor.send({ t: 'auth', v: 1, nonce: mine, proof: proof('a guessed secret', 'ext', ih.nonce, mine), ext: '1.0.0', browser: 'Fake' })
  same('a program without the secret is denied', ((await impostor.next('denied')) as { why?: string } | null)?.why, 'unknown')
  impostor.close()
  check('and the real browser stays connected', bridge.status().state === 'connected')

  // The paired browser came back on 1.0.0. A newer package must refresh it before use.
  check('the previous extension version is marked for reload', !!bridge.status().outdated)
  const requests = await Promise.all([back.next('req'), back.next('req'), back.next('req')])
  same('the bridge requests one extension reload', requests.filter((r) => r?.m === 'reload').length, 1)

  bridge.unpair()
  same('disconnecting tells the browser, which forgets the secret', ((await back.next('denied')) as { why?: string } | null)?.why, 'unknown')
  same('and the bridge waits for a new pairing', bridge.status().state, 'waiting')
  check('nothing of the pairing is left on disk', !fs.existsSync(path.join(dir, 'brave.json')))
  back.close()
  await bridge.stop()
  let refused = false
  try { bridge.pair() } catch { refused = true }
  check('pairing requires a listening bridge', refused)
  fs.rmSync(dir, { recursive: true, force: true })
  void log
}
