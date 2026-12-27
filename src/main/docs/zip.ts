// The few files wanted out of an Office document, which is a zip. Everything is checked against the bytes that are
// there: a broken or hostile file gives nothing, and never more than the limit.
import { inflateRawSync } from 'node:zlib'

const ENTRY_MAX = 80 * 1024 * 1024

export class Zip {
  private entries = new Map<string, { at: number; packed: number; size: number; way: number }>()
  private left = 200 * 1024 * 1024

  constructor(private b: Buffer) {
    // The list of files stands at the end, before a remark of at most 64 KB.
    let end = -1
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65_600); i--) if (b.readUInt32LE(i) === 0x06054b50) { end = i; break }
    if (end < 0) throw new Error('no zip')
    const count = b.readUInt16LE(end + 10)
    let p = b.readUInt32LE(end + 16)
    for (let n = 0; n < count && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; n++) {
      const name = b.readUInt16LE(p + 28), extra = b.readUInt16LE(p + 30), note = b.readUInt16LE(p + 32)
      this.entries.set(b.toString('utf8', p + 46, p + 46 + name).replace(/\\/g, '/').replace(/^\//, ''), { at: b.readUInt32LE(p + 42), packed: b.readUInt32LE(p + 20), size: b.readUInt32LE(p + 24), way: b.readUInt16LE(p + 10) })
      p += 46 + name + extra + note
    }
  }

  names(): string[] { return [...this.entries.keys()] }
  /** There, and not empty. */
  has(name: string): boolean { return (this.entries.get(name)?.size || 0) > 0 }

  text(name: string): string | null {
    const e = this.entries.get(name)
    if (!e || e.at + 30 > this.b.length || this.b.readUInt32LE(e.at) !== 0x04034b50) return null
    const from = e.at + 30 + this.b.readUInt16LE(e.at + 26) + this.b.readUInt16LE(e.at + 28)
    const raw = this.b.subarray(from, from + e.packed)
    try {
      const out = e.way === 0 ? raw : e.way === 8 ? inflateRawSync(raw, { maxOutputLength: Math.min(ENTRY_MAX, this.left) }) : null
      if (!out) return null
      this.left -= out.length
      return out[0] === 0xff && out[1] === 0xfe ? out.toString('utf16le', 2) : out.toString('utf8')
    } catch { return null }
  }
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', euro: '€', pound: '£', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', laquo: '«', raquo: '»', copy: '©', reg: '®', deg: '°', middot: '·', bull: '•', sect: '§', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', times: '×', shy: '', zwnj: '' }
export const unescape = (s: string): string => s.includes('&') ? s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,8}));/gi, (all, hex?: string, dec?: string, name?: string) => {
  if (name) return ENT[name] ?? all
  const n = hex ? parseInt(hex, 16) : Number(dec)
  return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' '
}) : s

export interface Tag { name: string; open: boolean; close: boolean; attr(name: string): string | undefined }

/** Walks through XML: every tag, with its name as written, and the text between. No entities are defined, nothing is fetched. */
export function xml(s: string, tag: (t: Tag) => void, text: (t: string) => void): void {
  let at = 0
  while (at < s.length) {
    const lt = s.indexOf('<', at)
    if (lt < 0) { text(unescape(s.slice(at))); return }
    if (lt > at) text(unescape(s.slice(at, lt)))
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt + 4); at = e < 0 ? s.length : e + 3; continue }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); text(s.slice(lt + 9, e < 0 ? s.length : e)); at = e < 0 ? s.length : e + 3; continue }
    const gt = s.indexOf('>', lt)
    if (gt < 0) return
    at = gt + 1
    const c = s.charCodeAt(lt + 1)
    if (c === 33 || c === 63) continue
    const closing = c === 47
    const body = s.slice(lt + (closing ? 2 : 1), gt)
    const cut = body.search(/[\s/]/)
    const name = cut < 0 ? body : body.slice(0, cut)
    tag({
      name, open: !closing, close: closing || body.endsWith('/'),
      attr: (n) => { const m = new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(body); return m ? unescape(m[1] ?? m[2]) : undefined },
    })
  }
}
