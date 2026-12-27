// Whether a key can be read in some bytes, by the plainest means: as it stands, over line ends and colours, in UTF-16, and
// after undoing one writing (an address, JSON, HTML, base64, hex, reversed). Knows nothing of how the app blanks.
import { gunzipSync, inflateSync } from 'node:zlib'
import { zipped } from '../../src/main/keys/blank'

/** What of a value nobody else may know. */
function secretOf(name: string, v: string): string[] {
  const pem = /-----BEGIN [^-]+-----([\s\S]+?)-----END/.exec(v)
  if (pem) { const s = pem[1]!.replace(/\s/g, ''); return [s.slice(80, 400), s.slice(-300)] }
  if (/^eyJ/.test(v)) return [v.split('.')[2]!]
  const at = /^[a-z]+:\/\/[^:/]*:([^@]+)@/.exec(v)
  if (at) return [...new Set([at[1]!, decodeURIComponent(at[1]!)])]
  void name
  return [v.replace(/^[a-z]+_(?:live_)?/, '')]
}
const PIECE = 12
function windows(s: string): string[] {
  // A person's password is a secret as a whole; words of it stand in any text.
  if (/\s/.test(s)) return [s, s.replace(/\s/g, '')]
  const out: string[] = []
  for (let i = 0; i + PIECE <= s.length; i += 3) out.push(s.slice(i, i + PIECE))
  return out.length ? out : [s]
}
const cache = new Map<string, Map<string, string[]>>()

function readings(raw: string): string[] {
  const flat = raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
  const out = [raw, flat.replace(/\0/g, ''), flat.replace(/[\s\0]+/g, ''), flat.replace(/["'`\s\\,+|]+/g, '')]
  if (/%[0-9a-f]{2}/i.test(raw)) { const s = raw.replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))); out.push(s, s.replace(/\+/g, ' '), raw.replace(/\+/g, ' ').replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))) }
  if (/\\u00|\\x/.test(raw)) out.push(raw.replace(/\\u00([0-9a-f]{2})|\\x([0-9a-f]{2})/gi, (_, a: string, b: string) => String.fromCharCode(parseInt(a ?? b, 16))))
  if (raw.includes('&')) out.push(raw.replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16))))
  return out
}

/** The names of the keys that can be read in it. */
export function found(values: Record<string, string>, bytes: Buffer): string[] {
  const texts = readings(bytes.toString('latin1'))
  // Runs of base64 and hex, undone at each place they may begin.
  const extra: string[] = []
  for (const m of texts[2]!.matchAll(/[A-Za-z0-9+/_-]{16,}/g)) {
    if (m[0].length > 200_000) continue
    for (let k = 0; k < 4; k++) extra.push(Buffer.from(m[0].slice(k), 'base64').toString('latin1'))
  }
  for (const m of texts[2]!.matchAll(/[0-9a-f]{16,}/gi)) for (let k = 0; k < 2; k++) extra.push(Buffer.from(m[0].slice(k, m[0].length - ((m[0].length - k) % 2)), 'hex').toString('latin1'))
  const undone = extra.join('\n')
  texts.push(undone, undone.replace(/\0/g, ''), [...texts[1]!].reverse().join(''))
  const out: string[] = []
  for (const [name, v] of Object.entries(values)) {
    let by = cache.get(v)
    if (!by) cache.set(v, (by = new Map([['w', secretOf(name, v).flatMap(windows)]])))
    const looks = by.get('w')!
    if (texts.some((t) => looks.some((w) => t.includes(w)))) out.push(name)
  }
  return out
}

/** The bytes themselves, and what is packed in them. */
export function opened(b: Buffer): Buffer[] {
  const out = [b]
  try {
    if (b[0] === 0x1f && b[1] === 0x8b) out.push(gunzipSync(b))
    else if (b[0] === 0x78) out.push(inflateSync(b, { finishFlush: 2 }))
    else if (b.length > 22 && b.readUInt32LE(0) === 0x04034b50) out.push(...zipped(b).map((f) => f.data))
  } catch { /* packed some other way */ }
  return out
}
