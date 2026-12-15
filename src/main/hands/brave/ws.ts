// A small WebSocket server (RFC 6455), enough for the one connection the Ensemble browser extension makes:
// text messages, ping and pong, close. Kept here rather than added as a dependency because both ends are ours,
// and free of Electron so the bridge can be driven from a plain terminal in tests.
import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
/** The largest message accepted. A page picture is the biggest thing the extension sends. */
export const MAX_MESSAGE = 24 * 1024 * 1024

export interface WsPeer {
  send(text: string): void
  close(code?: number, reason?: string): void
  readonly open: boolean
}

export interface WsHandlers {
  authenticated?(): boolean
  message(text: string): void
  closed(): void
}

/**
 * Accepts the upgrade when `allow` says yes, and returns the connection, or answers 403 and returns null.
 * `attach` is called with the open connection and returns its handlers.
 */
export function acceptUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, attach: (peer: WsPeer) => WsHandlers): WsPeer | null {
  const key = req.headers['sec-websocket-key']
  const version = req.headers['sec-websocket-version']
  if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key) || version !== '13' || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    return null
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'))
  let open = true
  let buffer: Buffer = head && head.length ? Buffer.from(head) : Buffer.alloc(0)
  let parts: Buffer[] = []
  let partsLength = 0
  let handlers: WsHandlers | null = null

  const frame = (opcode: number, payload: Buffer): Buffer => {
    const len = payload.length
    const header = len < 126 ? Buffer.alloc(2) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10)
    header[0] = 0x80 | opcode
    if (len < 126) header[1] = len
    else if (len < 65536) {
      header[1] = 126
      header.writeUInt16BE(len, 2)
    } else {
      header[1] = 127
      header.writeBigUInt64BE(BigInt(len), 2)
    }
    return Buffer.concat([header, payload])
  }
  const end = (code = 1000, reason = ''): void => {
    if (!open) return
    open = false
    try {
      const body = Buffer.alloc(2 + Buffer.byteLength(reason))
      body.writeUInt16BE(code, 0)
      body.write(reason, 2)
      socket.end(frame(0x8, body))
    } catch {
      socket.destroy()
    }
    handlers?.closed()
  }
  const peer: WsPeer = {
    send(text) {
      if (open && !socket.destroyed) socket.write(frame(0x1, Buffer.from(text, 'utf8')))
    },
    close(code, reason) {
      end(code, reason)
    },
    get open() {
      return open
    },
  }

  const limit = () => handlers?.authenticated?.() ? MAX_MESSAGE : 4096
  const read = (): void => {
    while (open) {
      if (buffer.length < 2) return
      const b0 = buffer[0]
      const b1 = buffer[1]
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let len = b1 & 0x7f
      let at = 2
      if (len === 126) {
        if (buffer.length < 4) return
        len = buffer.readUInt16BE(2)
        at = 4
      } else if (len === 127) {
        if (buffer.length < 10) return
        const big = buffer.readBigUInt64BE(2)
        if (big > BigInt(limit())) return end(1009, 'Too big')
        len = Number(big)
        at = 10
      }
      // A client must mask everything it sends (RFC 6455 5.1).
      if (!masked) return end(1002, 'Unmasked')
      if (len > limit()) return end(1009, 'Too big')
      if (buffer.length < at + 4 + len) return
      const mask = buffer.subarray(at, at + 4)
      const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + len))
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      buffer = buffer.subarray(at + 4 + len)
      if (opcode === 0x8) return end(1000)
      if (opcode === 0x9) {
        if (!socket.destroyed) socket.write(frame(0xa, payload))
        continue
      }
      if (opcode === 0xa) continue
      if (opcode === 0x1 || opcode === 0x0) {
        if (opcode === 0x1 && parts.length) return end(1002, 'Interleaved')
        if (parts.length >= 1024) return end(1009, 'Too many fragments')
        parts.push(payload)
        partsLength += payload.length
        if (partsLength > limit()) return end(1009, 'Too big')
        if (!fin) continue
        const text = Buffer.concat(parts).toString('utf8')
        parts = []
        partsLength = 0
        try {
          handlers?.message(text)
        } catch {
          /* a handler's mistake must not take the connection down */
        }
        continue
      }
      // Binary messages are not part of this protocol.
      return end(1003, 'Unsupported')
    }
  }

  socket.on('data', (d: Buffer) => {
    buffer = buffer.length ? Buffer.concat([buffer, d]) : d
    read()
  })
  const gone = (): void => {
    if (!open) return
    open = false
    handlers?.closed()
  }
  socket.on('close', gone)
  // An http.Server keeps upgraded sockets half-open: a browser that crashed or was killed sends no close frame,
  // only the end of its stream, and without this the bridge would think it is still there.
  socket.on('end', () => {
    gone()
    socket.end()
  })
  socket.on('error', () => socket.destroy())
  handlers = attach(peer)
  if (buffer.length) read()
  return peer
}
