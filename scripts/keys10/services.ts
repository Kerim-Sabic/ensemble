// The made-up services the programs of the proof ask: each says yes only to the right key, with a ticket of its own.
import { createHmac, verify } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import type { Ports } from './cases'
import type { Made } from './values'

export async function services(m: Made, dir: string): Promise<{ ports: Ports; close(): void }> {
  const v = m.values
  // A small repository, given out as plain files.
  const work = path.join(dir, 'made')
  const bare = path.join(dir, 'shop.git')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, 'README.md'), 'Shop of Northwind\n')
  const git = (...a: string[]): void => void execFileSync('git', ['-c', 'user.name=Nora', '-c', 'user.email=nora@example.invalid', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...a], { cwd: work, stdio: 'ignore', windowsHide: true })
  git('init', '-q', '.'); git('add', '-A'); git('commit', '-qm', 'Shop'); git('clone', '-q', '--bare', '.', bare); git('-C', bare, 'update-server-info')

  let n = 100_000
  const ticket = (): string => `{"ok":true,"for":"ticket T-${++n}"}`
  const web = http.createServer((q, a) => {
    const parts: Buffer[] = []
    q.on('data', (d: Buffer) => parts.push(d)).on('end', () => {
      const body = Buffer.concat(parts)
      const h = q.headers
      const url = new URL(q.url!, 'http://x')
      const say = (ok: boolean, text = ticket()): void => { a.statusCode = ok ? 200 : 401; if (!ok) a.setHeader('www-authenticate', 'Basic realm="shop"'); a.setHeader('content-type', 'application/json'); a.end(ok ? text : '{"ok":false,"why":"not known here"}') }
      const basic = (pass: string): boolean => h.authorization === `Basic ${Buffer.from(`northwind:${pass}`).toString('base64')}`
      if (url.pathname === '/price') return say(h.authorization === `Bearer ${v.NORTH_API_KEY}`)
      if (url.pathname === '/stock') return say(basic(v.NORTH_PASSWORD!))
      if (url.pathname === '/token') return say(h['x-token'] === v.NORTH_TOKEN)
      if (url.pathname === '/signed') return say(h['x-signature'] === createHmac('sha256', v.NORTH_HOOK_SECRET!).update(body).digest('hex'))
      if (url.pathname === '/release') return say(verify('sha256', body, m.pub, Buffer.from(String(h['x-sign']), 'base64')))
      if (url.pathname === '/me') return say(h.authorization === `Bearer ${v.NORTH_JWT}`)
      if (url.pathname === '/npm/-/whoami') return say(h.authorization === `Bearer ${v.NORTH_API_KEY}`, '{"username":"northwind"}')
      if (url.pathname.startsWith('/git/')) {
        if (!basic(v.NORTH_TOKEN!)) return say(false)
        try { a.end(fs.readFileSync(path.join(dir, url.pathname.slice(5)))) } catch { a.statusCode = 404; a.end() }
        return
      }
      a.statusCode = 404
      a.end('nothing here')
    })
  })
  const db = net.createServer((s) => {
    let known = false
    s.on('error', () => {}).on('data', (d) => { for (const line of d.toString().split(/\r?\n/).filter(Boolean)) { if (line.startsWith('AUTH ')) { known = line.slice(5) === m.dbPass; s.write(known ? '+OK\n' : '-ERR\n') } else s.write(known ? '42\n' : '-ERR\n') } })
  })
  const smtp = net.createServer((s) => {
    let known = false
    let data = false
    s.on('error', () => {})
    s.write('220 shop\r\n')
    s.on('data', (d) => {
      const t = d.toString()
      if (data) { if (/\r\n\.\r\n$/.test(t)) { data = false; s.write('250 ok\r\n') } return }
      if (/^EHLO/i.test(t)) return void s.write('250-shop\r\n250 AUTH PLAIN\r\n')
      if (/^AUTH PLAIN /i.test(t)) { known = Buffer.from(t.slice(11).trim(), 'base64').toString() === `\0northwind\0${v.NORTH_PASSWORD}`; return void s.write(known ? '235 ok\r\n' : '535 no\r\n') }
      if (/^DATA/i.test(t)) { data = known; return void s.write(known ? '354 go\r\n' : '530 no\r\n') }
      if (/^QUIT/i.test(t)) { s.write('221 bye\r\n'); return void s.end() }
      s.write(known ? '250 ok\r\n' : '530 no\r\n')
    })
  })
  const port = (s: net.Server | http.Server): Promise<number> => new Promise((r) => s.listen(0, '127.0.0.1', () => r((s.address() as net.AddressInfo).port)))
  const ports = { http: await port(web), tcp: await port(db), smtp: await port(smtp) }
  return { ports, close: () => { web.close(); web.closeAllConnections(); db.close(); smtp.close() } }
}
