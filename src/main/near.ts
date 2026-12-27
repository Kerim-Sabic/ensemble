// This computer in its own network: what the phone page (remote.ts) and a result on the phone (preview/phone.ts) both
// hold their doors with. Who may knock at all, which addresses there are, and how long a slow knock is waited for.
import dgram from 'node:dgram'
import type http from 'node:http'
import type https from 'node:https'
import os from 'node:os'

/** An IPv4 address as a number, or null. */
const v4 = (ip: string): number | null => {
  const m = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(ip.trim())
  if (!m) return null
  const parts = m.slice(1).map(Number)
  if (parts.some((n) => n > 255)) return null
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
}
const inRange = (ip: number, base: string, bits: number): boolean => {
  const b = v4(base) as number
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return ((ip & mask) >>> 0) === ((b & mask) >>> 0)
}

/**
 * Whether a connection comes from the local network: this computer, the private ranges a home or
 * office network hands out, Tailscale and similar private networks (100.64.0.0/10), link-local, or
 * the same subnet as one of this computer's own network cards (a campus network can use public
 * addresses for its own devices). Anything else is the wider internet and is cut before a byte is read,
 * whatever the firewall allows. `nets` is os.networkInterfaces(), passed in so it can be checked.
 */
export function localPeer(ip: string | undefined, nets: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): boolean {
  if (!ip) return false
  const a = v4(ip)
  if (a === null) {
    const x = ip.trim().toLowerCase()
    // IPv6 (only when the server is bound to it): loopback, link-local, unique local (Tailscale's are fd7a:...).
    return x === '::1' || /^fe[89ab][0-9a-f]:/.test(x) || /^f[cd][0-9a-f]{2}:/.test(x)
  }
  if (inRange(a, '127.0.0.0', 8) || inRange(a, '10.0.0.0', 8) || inRange(a, '172.16.0.0', 12) || inRange(a, '192.168.0.0', 16) || inRange(a, '100.64.0.0', 10) || inRange(a, '169.254.0.0', 16)) return true
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      if (n.family !== 'IPv4' || !n.netmask) continue
      const mine = v4(n.address)
      const mask = v4(n.netmask)
      // A mask wider than /16 is not one network's own subnet.
      if (mine === null || mask === null || mask < 0xffff0000) continue
      if (((a & mask) >>> 0) === ((mine & mask) >>> 0)) return true
    }
  }
  return false
}

/** From outside the local network: cut before a byte is read. And slow or stuck senders are not waited for. */
export function onlyNear(server: http.Server | https.Server, limits: { headersMs: number; requestMs: number; connections: number }): void {
  server.on('connection', (socket: import('node:net').Socket) => {
    if (!localPeer(socket.remoteAddress)) socket.destroy()
  })
  server.headersTimeout = limits.headersMs
  server.requestTimeout = limits.requestMs
  server.keepAliveTimeout = 5_000
  server.maxConnections = limits.connections
  server.maxHeadersCount = 60
}

/** An address of this computer that other devices may reach. */
export interface Near {
  address: string
  /** The network card, by the name the person sees in the computer's own settings. */
  name: string
  /** A private network such as Tailscale, over any distance. */
  far: boolean
  /** A network that only exists inside this computer: for virtual machines and the like. No phone is in it. */
  inside: boolean
}
const INSIDE = /vethernet|\bwsl\b|virtualbox|vmware|hyper-v|docker|loopback|bluetooth|^(br-|veth|virbr)/i
const INSIDE_MAC = /^(0a:00:27|00:50:56|00:0c:29|00:15:5d)/i

/** The addresses, the likeliest first: the one this computer goes out by, never one that only exists inside it before a real one. */
export function nearby(out = '', nets: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): Near[] {
  const list: Near[] = []
  for (const [name, all] of Object.entries(nets)) {
    for (const a of all || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue
      const n = v4(a.address)
      list.push({ address: a.address, name, far: n !== null && inRange(n, '100.64.0.0', 10), inside: INSIDE.test(name) || INSIDE_MAC.test(a.mac) })
    }
  }
  const rank = (n: Near): number => (n.inside ? 4 : 0) + (n.far ? 2 : 0) + (n.address === out ? 0 : 1)
  return list.sort((a, b) => rank(a) - rank(b))
}

/** The address this computer goes out by. Nothing is sent: a socket is only pointed at an address set aside for examples. */
export function wayOut(): Promise<string> {
  return new Promise((done) => {
    const s = dgram.createSocket('udp4')
    const end = (a: string): void => { clearTimeout(t); try { s.close() } catch { /* closed */ } done(a) }
    const t = setTimeout(() => end(''), 500)
    s.on('error', () => end(''))
    try { s.connect(9, '192.0.2.1', () => { try { end(s.address().address) } catch { end('') } }) } catch { end('') }
  })
}
