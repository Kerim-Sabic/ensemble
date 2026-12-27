// A PDF as a file: its objects, unpacked and unlocked where no password is needed. The file is read from the front to
// the back and the last word on each object counts, so a broken table of contents at its end does no harm.
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { constants, inflateRawSync, inflateSync } from 'node:zlib'

export class Ref { constructor(readonly n: number, readonly g: number) {} }
export class Name { constructor(readonly s: string) {} }
export class Op { constructor(readonly s: string) {} }
export interface Dict { [key: string]: Val }
export class Stream { constructor(readonly dict: Dict, readonly raw: Buffer, readonly n: number, readonly g: number) {} }
export type Val = null | boolean | number | Buffer | Name | Ref | Op | Stream | Val[] | Dict

const WHITE = new Uint8Array(256), DELIM = new Uint8Array(256)
for (const c of [0, 9, 10, 12, 13, 32]) WHITE[c] = 1
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1
export const isDict = (v: Val | undefined): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v) && !(v instanceof Name) && !(v instanceof Ref) && !(v instanceof Op) && !(v instanceof Stream)

const END = new Op('')
export class Lexer {
  constructor(readonly b: Buffer, public at = 0, private to = b.length) {}

  private skip(): void {
    const { b, to } = this
    while (this.at < to) {
      const c = b[this.at]
      if (WHITE[c]) this.at++
      else if (c === 37) while (this.at < to && b[this.at] !== 10 && b[this.at] !== 13) this.at++
      else return
    }
  }

  get done(): boolean { this.skip(); return this.at >= this.to }

  /** One value or one command. `refs`: "3 0 R" is a link to an object; inside a page's drawing there are none. */
  next(refs: boolean, depth = 0): Val {
    this.skip()
    const { b, to } = this
    if (this.at >= to) return END
    const c = b[this.at]
    if (c === 47) return this.name()
    if (c === 40) return this.string()
    if (c === 60) {
      if (b[this.at + 1] !== 60) return this.hex()
      this.at += 2
      const out: Dict = {}
      while (depth < 60) {
        this.skip()
        if (this.at >= to) break
        if (b[this.at] === 62) { this.at += b[this.at + 1] === 62 ? 2 : 1; break }
        const key = this.next(refs, depth + 1)
        if (!(key instanceof Name)) { if (key instanceof Op && (key.s === 'endobj' || key.s === 'stream')) { this.at -= key.s.length; break } continue }
        const v = this.next(refs, depth + 1)
        if (v instanceof Op) { if (v === END) break; continue }
        out[key.s] = v
      }
      return out
    }
    if (c === 91) {
      this.at++
      const out: Val[] = []
      while (depth < 60) {
        this.skip()
        if (this.at >= to) break
        if (b[this.at] === 93) { this.at++; break }
        const v = this.next(refs, depth + 1)
        if (v instanceof Op) { if (v === END || v.s === 'endobj') break; continue }
        out.push(v)
      }
      return out
    }
    if (DELIM[c]) { this.at++; return new Op(String.fromCharCode(c)) }
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) {
      const n = this.number()
      if (refs && Number.isInteger(n) && n >= 0) {
        // Looks ahead for "generation R".
        const back = this.at
        this.skip()
        let g = 0, any = false
        while (b[this.at] >= 48 && b[this.at] <= 57) { g = g * 10 + b[this.at++] - 48; any = true }
        if (any) { this.skip(); if (b[this.at] === 82 && (this.at + 1 >= to || WHITE[b[this.at + 1]] || DELIM[b[this.at + 1]])) { this.at++; return new Ref(n, g) } }
        this.at = back
      }
      return n
    }
    const from = this.at
    while (this.at < to && !WHITE[b[this.at]] && !DELIM[b[this.at]]) this.at++
    const s = b.toString('latin1', from, this.at)
    return s === 'true' ? true : s === 'false' ? false : s === 'null' ? null : new Op(s)
  }

  private number(): number {
    const { b, to } = this
    let sign = 1, n = 0, part = 0
    while (this.at < to) {
      const c = b[this.at]
      if (c === 45) sign = -1
      else if (c === 46) { if (part) break; part = 1 }
      else if (c >= 48 && c <= 57) { if (part) { part /= 10; n += (c - 48) * part } else n = n * 10 + c - 48 }
      else if (c !== 43) break
      this.at++
    }
    return sign * n
  }

  private name(): Name {
    const { b, to } = this
    const from = ++this.at
    while (this.at < to && !WHITE[b[this.at]] && !DELIM[b[this.at]]) this.at++
    const s = b.toString('latin1', from, this.at)
    return new Name(s.includes('#') ? Buffer.from(s.replace(/#([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8') : s)
  }

  private string(): Buffer {
    const { b, to } = this
    const out: number[] = []
    let open = 1
    this.at++
    while (this.at < to) {
      let c = b[this.at++]
      if (c === 40) open++
      else if (c === 41) { if (!--open) break }
      else if (c === 92) {
        c = b[this.at++]
        if (c === 110) c = 10; else if (c === 114) c = 13; else if (c === 116) c = 9; else if (c === 98) c = 8; else if (c === 102) c = 12
        else if (c === 13) { if (b[this.at] === 10) this.at++; continue }
        else if (c === 10) continue
        else if (c >= 48 && c <= 55) { let n = c - 48; for (let i = 0; i < 2 && b[this.at] >= 48 && b[this.at] <= 55; i++) n = n * 8 + b[this.at++] - 48; c = n & 255 }
      } else if (c === 13) { if (b[this.at] === 10) this.at++; c = 10 }
      out.push(c)
    }
    return Buffer.from(out)
  }

  private hex(): Buffer {
    const end = this.b.indexOf(62, this.at)
    const s = this.b.toString('latin1', this.at + 1, end < 0 ? this.to : end).replace(/[^\da-f]/gi, '')
    this.at = end < 0 ? this.to : end + 1
    return Buffer.from(s.length % 2 ? s + '0' : s, 'hex')
  }
}

const OUT_MAX = 60 * 1024 * 1024

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i)
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; const t = s[i]; s[i] = s[j]; s[j] = t }
  const out = Buffer.allocUnsafe(data.length)
  for (let n = 0, i = 0, j = 0; n < data.length; n++) { i = (i + 1) & 255; j = (j + s[i]) & 255; const t = s[i]; s[i] = s[j]; s[j] = t; out[n] = data[n] ^ s[(s[i] + s[j]) & 255] }
  return out
}
function aes(key: Buffer, data: Buffer): Buffer {
  if (data.length < 32) return Buffer.alloc(0)
  const whole = data.length - (data.length % 16)
  const d = createDecipheriv(`aes-${key.length * 8}-cbc`, key, data.subarray(0, 16)).setAutoPadding(false)
  const out = Buffer.concat([d.update(data.subarray(16, whole)), d.final()])
  const pad = out[out.length - 1]
  return pad > 0 && pad <= 16 ? out.subarray(0, out.length - pad) : out
}
const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex')
const md5 = (...b: Buffer[]): Buffer => createHash('md5').update(Buffer.concat(b)).digest()

/** Many PDFs are locked against changing but open for everyone to read: the password for reading is empty. */
class Lock {
  private key: Buffer | null = null
  private way: 'rc4' | 'aes' | 'none' = 'rc4'
  private strong = false

  constructor(d: Dict, id: Buffer) {
    const v = Number(d.V || 0), r = Number(d.R || 0), o = d.O, u = d.U
    if (!(d.Filter instanceof Name) || d.Filter.s !== 'Standard' || !Buffer.isBuffer(o) || !Buffer.isBuffer(u)) return
    if (v >= 4) {
      const cf = isDict(d.CF) ? d.CF : {}, use = d.StmF instanceof Name ? cf[d.StmF.s] : undefined
      const m = isDict(use) && use.CFM instanceof Name ? use.CFM.s : 'None'
      this.way = m === 'V2' ? 'rc4' : m.startsWith('AES') ? 'aes' : 'none'
    }
    if (v === 5) {
      this.strong = true
      const ue = d.UE
      if (!Buffer.isBuffer(ue)) return
      const hash = (salt: Buffer): Buffer => {
        let k = createHash('sha256').update(salt).digest()
        if (r < 6) return k
        for (let i = 0; ; i++) {
          const block = Buffer.concat(Array.from({ length: 64 }, () => k))
          const c = createCipheriv('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32)).setAutoPadding(false)
          const e = Buffer.concat([c.update(block), c.final()])
          let mod = 0
          for (let j = 0; j < 16; j++) mod += e[j]
          k = createHash(['sha256', 'sha384', 'sha512'][mod % 3]).update(e).digest()
          if (i >= 63 && e[e.length - 1] <= i - 31) return k.subarray(0, 32)
        }
      }
      if (!hash(u.subarray(32, 40)).equals(u.subarray(0, 32))) return
      const c = createDecipheriv('aes-256-cbc', hash(u.subarray(40, 48)), Buffer.alloc(16)).setAutoPadding(false)
      this.key = Buffer.concat([c.update(ue.subarray(0, 32)), c.final()])
      return
    }
    const n = v === 1 ? 5 : Math.min(16, Math.max(5, Number(d.Length || 40) / 8))
    const p = Buffer.alloc(4)
    p.writeInt32LE(Number(d.P || 0) | 0)
    let k = md5(PAD, o.subarray(0, 32), p, id, r >= 4 && d.EncryptMetadata === false ? Buffer.from([255, 255, 255, 255]) : Buffer.alloc(0))
    if (r >= 3) for (let i = 0; i < 50; i++) k = md5(k.subarray(0, n))
    k = k.subarray(0, n)
    let check = r >= 3 ? md5(PAD, id) : PAD
    for (let i = 0; i < (r >= 3 ? 20 : 1); i++) check = rc4(Buffer.from(k.map((x) => x ^ i)), check)
    if (check.subarray(0, 16).equals(u.subarray(0, 16))) this.key = k
  }

  get open(): boolean { return !!this.key }

  undo(data: Buffer, n: number, g: number): Buffer {
    if (!this.key || this.way === 'none') return data
    if (this.strong) return aes(this.key, data)
    const k = md5(this.key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255]), this.way === 'aes' ? Buffer.from('sAlT') : Buffer.alloc(0)).subarray(0, Math.min(16, this.key.length + 5))
    return this.way === 'aes' ? aes(k, data) : rc4(k, data)
  }
}

function lzw(b: Buffer, early: number): Buffer {
  const out: Buffer[] = []
  let table: Buffer[] = [], bits = 0, held = 0, size = 9, last: Buffer | null = null, total = 0
  const reset = (): void => { table = Array.from({ length: 258 }, (_, i) => Buffer.from([i & 255])); size = 9; last = null }
  reset()
  for (const x of b) {
    held = ((held << 8) | x) >>> 0
    bits += 8
    while (bits >= size) {
      const code = (held >>> (bits - size)) & ((1 << size) - 1)
      bits -= size
      held &= (1 << bits) - 1
      if (code === 256) { reset(); continue }
      if (code === 257) return Buffer.concat(out)
      const e: Buffer | null = code < table.length ? table[code] : last ? Buffer.concat([last, last.subarray(0, 1)]) : null
      if (!e || (total += e.length) > OUT_MAX) return Buffer.concat(out)
      out.push(e)
      if (last && table.length < 4096) table.push(Buffer.concat([last, e.subarray(0, 1)]))
      last = e
      const n = table.length + early
      size = n >= 2048 ? 12 : n >= 1024 ? 11 : n >= 512 ? 10 : 9
    }
  }
  return Buffer.concat(out)
}
function ascii85(b: Buffer): Buffer {
  const out: number[] = []
  let n = 0, k = 0
  for (const c of b) {
    if (c === 126) break
    if (c === 122 && !k) { out.push(0, 0, 0, 0); continue }
    if (c < 33 || c > 117) continue
    n = n * 85 + c - 33
    if (++k === 5) { out.push((n / 16777216) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255); n = k = 0 }
  }
  if (k > 1) { for (let i = k; i < 5; i++) n = n * 85 + 84; out.push(...[(n / 16777216) & 255, (n >> 16) & 255, (n >> 8) & 255].slice(0, k - 1)) }
  return Buffer.from(out)
}
function runs(b: Buffer): Buffer {
  const out: Buffer[] = []
  for (let i = 0; i < b.length && b[i] !== 128;) { const n = b[i++]; if (n < 128) { out.push(b.subarray(i, i + n + 1)); i += n + 1 } else out.push(Buffer.alloc(257 - n, b[i++])) }
  return Buffer.concat(out)
}
function unfilter(b: Buffer, p: Dict): Buffer {
  const kind = Number(p.Predictor || 1)
  if (kind < 10) return b
  const bpp = Math.max(1, Math.ceil((Number(p.Colors || 1) * Number(p.BitsPerComponent || 8)) / 8)), wide = Math.ceil((Number(p.Columns || 1) * Number(p.Colors || 1) * Number(p.BitsPerComponent || 8)) / 8)
  const rows = Math.floor(b.length / (wide + 1)), out = Buffer.alloc(rows * wide)
  for (let r = 0; r < rows; r++) {
    const way = b[r * (wide + 1)]
    for (let i = 0; i < wide; i++) {
      const at = r * wide + i, x = b[r * (wide + 1) + 1 + i]
      const left = i >= bpp ? out[at - bpp] : 0, up = r ? out[at - wide] : 0, corner = r && i >= bpp ? out[at - wide - bpp] : 0
      let add = 0
      if (way === 1) add = left; else if (way === 2) add = up; else if (way === 3) add = (left + up) >> 1
      else if (way === 4) { const q = left + up - corner, a = Math.abs(q - left), c = Math.abs(q - up), d = Math.abs(q - corner); add = a <= c && a <= d ? left : c <= d ? up : corner }
      out[at] = x + add
    }
  }
  return out
}

export class PdfFile {
  private objects = new Map<number, { val?: Val; at?: number }>()
  private lock: Lock | null = null
  trailer: Dict = {}

  constructor(readonly b: Buffer) {
    const find = /(\d+)[ \t\r\n]+(\d+)[ \t\r\n]+obj\b|\btrailer\b/g
    const text = b.toString('latin1')
    const packed: Stream[] = []
    for (let m = find.exec(text); m; m = find.exec(text)) {
      const lex = new Lexer(b, find.lastIndex)
      if (!m[1]) { const t = lex.next(true); if (isDict(t)) this.trailer = { ...this.trailer, ...t }; find.lastIndex = Math.max(find.lastIndex, lex.at); continue }
      const n = Number(m[1]), g = Number(m[2])
      const val = lex.next(true)
      if (!isDict(val)) { this.objects.set(n, { val: val instanceof Op ? null : val }); find.lastIndex = lex.at; continue }
      void lex.done
      if (text.startsWith('stream', lex.at)) {
        let from = lex.at + 6
        if (b[from] === 13) from++
        if (b[from] === 10) from++
        // The length it gives, when the end does stand there; else the next end.
        let to = typeof val.Length === 'number' ? from + val.Length : -1
        if (to < from || to > b.length || !/^\s*endstream/.test(text.slice(to, to + 20))) { to = text.indexOf('endstream', from); if (to < 0) to = b.length; else if (b[to - 1] === 10) to -= b[to - 2] === 13 ? 2 : 1; else if (b[to - 1] === 13) to-- }
        const s = new Stream(val, b.subarray(from, to), n, g)
        this.objects.set(n, { val: s })
        const type = val.Type instanceof Name ? val.Type.s : ''
        if (type === 'XRef') this.trailer = { ...this.trailer, ...Object.fromEntries(Object.entries(val).filter(([k]) => /^(?:Root|Encrypt|ID|Info)$/.test(k))) }
        // Objects packed into this one: what they are is looked at once the lock is known.
        if (type === 'ObjStm') packed.push(s)
        find.lastIndex = Math.max(to, find.lastIndex)
      } else { this.objects.set(n, { val }); find.lastIndex = Math.max(lex.at, find.lastIndex) }
    }
    const enc = this.get(this.trailer.Encrypt)
    if (isDict(enc)) {
      const id = this.get(this.trailer.ID)
      const deep: Dict = {}
      for (const [k, v] of Object.entries(enc)) deep[k] = this.get(v)
      this.lock = new Lock(deep, Array.isArray(id) && Buffer.isBuffer(id[0]) ? id[0] : Buffer.alloc(0))
      if (!this.lock.open) throw new Error('locked')
    }
    for (const s of packed) {
      const data = this.data(s), first = Number(this.get(s.dict.First) || 0), lex = new Lexer(data)
      const list: [number, number][] = []
      for (let i = 0; i < Number(this.get(s.dict.N) || 0) && lex.at < first; i++) { const n = lex.next(false), at = lex.next(false); if (typeof n === 'number' && typeof at === 'number') list.push([n, at]) }
      // A later plain object of the same number stands after this one in the file only when the file was changed since.
      for (const [n, at] of list) { const have = this.objects.get(n); if (!have || (have.at !== undefined && have.at <= s.n) || have.val === null) this.objects.set(n, { val: new Lexer(data, first + at).next(true), at: s.n }) }
    }
  }

  get(v: Val | undefined): Val {
    for (let i = 0; i < 20 && v instanceof Ref; i++) v = this.objects.get(v.n)?.val ?? null
    return v ?? null
  }
  dict(v: Val | undefined): Dict { const x = this.get(v); return x instanceof Stream ? x.dict : isDict(x) ? x : {} }
  all(): Iterable<[number, { val?: Val }]> { return this.objects }
  most(): number { return Math.max(0, ...this.objects.keys()) }
  get locked(): boolean { return !!this.lock }

  /** What is in a stream. A picture's own packing is left alone: nothing here looks at pictures. */
  data(s: Stream): Buffer {
    let out = this.lock && !(s.dict.Type instanceof Name && s.dict.Type.s === 'XRef') ? this.lock.undo(s.raw, s.n, s.g) : s.raw
    const f = this.get(s.dict.Filter), p = this.get(s.dict.DecodeParms ?? s.dict.DP)
    const ways = Array.isArray(f) ? f.map((x) => this.get(x)) : f ? [f] : []
    ways.forEach((w, i) => {
      const way = w instanceof Name ? w.s : '', parms = this.dict(Array.isArray(p) ? p[i] : p)
      if (/^(?:FlateDecode|Fl)$/.test(way)) {
        const opts = { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: OUT_MAX }
        try { out = inflateSync(out, opts) } catch { try { out = inflateRawSync(out.subarray(2), opts) } catch { out = Buffer.alloc(0) } }
        out = unfilter(out, parms)
      } else if (/^(?:LZWDecode|LZW)$/.test(way)) out = unfilter(lzw(out, parms.EarlyChange === 0 ? 0 : 1), parms)
      else if (/^(?:ASCII85Decode|A85)$/.test(way)) out = ascii85(out)
      else if (/^(?:ASCIIHexDecode|AHx)$/.test(way)) out = Buffer.from(out.toString('latin1').split('>')[0].replace(/[^\da-f]/gi, ''), 'hex')
      else if (/^(?:RunLengthDecode|RL)$/.test(way)) out = runs(out)
      else if (way !== 'Crypt') out = Buffer.alloc(0)
    })
    return out
  }
}
