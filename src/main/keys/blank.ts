// Finds a key in what a program said or wrote, and takes it out: as it is, in pieces, and in the writings it takes on by
// itself on its way (JSON, an address, a login header in base64, hex, UTF-16, wrapped, coloured), and in the plain tricks
// (turned round, other letters, codes). No wall against somebody who means to get it out: `docs/keys.md` says so.
//
// Text and key are both reduced to their letters and digits, small: so signs, spaces, line ends, colours and the zeros of
// UTF-16 between them make no difference. Then each run of a few characters of the text is looked up among all such runs
// of the key in all its writings. A run that is short enough to occur by chance is never one of them.
import { gunzipSync, inflateRawSync, inflateSync, brotliDecompressSync } from 'node:zlib'

export interface Secret { name: string; value: string }
/** A place in the text that belongs to a key: from here, up to there. */
export interface Mark { from: number; to: number; name: string; open?: boolean }

// ───────────── what of a value is secret ─────────────

/** What everybody may see: the maker's sign at the start of a key ("sk_live_", "ghp_", "xoxb-"). The first of several words is none. */
export const signOf = (value: string): string => {
  const sign = /^(?:(?:[a-z]{2,12}|[A-Z][a-z]{1,11}|[A-Z]{2,12})[_-](?:(?:live|test|prod|proj|api\d*|ant|admin|svcacct|pat|bot|v\d)[_-]?)*(?:api\d\d-)?|AKIA|ASIA|AIza|ya29\.|SG\.)/.exec(value)?.[0] ?? ''
  return sign && wordy(value.slice(sign.length)) ? '' : sign
}

const squeeze = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

/** Letters that stand in words, as in what a person makes up: "Sunny Harbor 2024". Only the whole of it is a secret then. */
function wordy(s: string): boolean {
  const letters = s.replace(/[^A-Za-z]/g, '').length
  if (!letters) return true
  // A word has some vowels, and never many consonants in a row: PJLKIWPD is none.
  const inWords = (s.match(/[A-Z]?[a-z]{3,}|[A-Z]{4,}/g) || []).filter((w) => { const v = w.replace(/[^aeiouy]/gi, '').length / w.length; return v >= 0.2 && v <= 0.75 && !/[^aeiouy]{5}/i.test(w) }).join('').length
  return squeeze(s).length < 12 || inWords / letters > 0.55
}

/** Each sign of a short password, however a program writes it: as it is, after a sign that keeps it from the shell, as %21, &#33; or \\u0021. */
function anyWriting(t: string): RegExp {
  const safe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
  const names: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', ' ': '\\+' }
  return new RegExp([...t].map((c) => {
    if (/[A-Za-z0-9]/.test(c)) return c
    const n = c.codePointAt(0)!
    const units = [...Array(c.length).keys()].map((i) => c.charCodeAt(i).toString(16).padStart(4, '0'))
    const bytes = [...Buffer.from(c, 'utf8')]
    return `(?:[\\\\^\`]{0,3}${safe(c)}|${bytes.map((b) => `%(?:25)?${b.toString(16).padStart(2, '0')}`).join('')}|&#${n};|&#x0*${n.toString(16)};|${units.map((u) => `\\\\{1,2}u${u}`).join('')}|${bytes.map((b) => `\\\\{1,2}(?:x${b.toString(16).padStart(2, '0')}|${b.toString(8).padStart(3, '0')})`).join('')}${names[c] ? `|${names[c]}` : ''})`
  }).join(''), 'gi')
}

/** One text to look for. `run`: so many characters in a row are enough; 0: all of it. */
interface Core {
  text: string
  run: number
  /** No secret by itself: the public half of a private key, what a token says. Beside the secret part it goes with it. */
  open?: boolean
  /** Only all of it, in every writing. */
  whole?: boolean
  /** Only as it stands, and only runs that end from here on, up to there. */
  from?: number
  upto?: number
}
/** Signs at the start and the end of a value: they go with it where they stand beside it. */
const ends = (s: string): [string, string] => [/^[^A-Za-z0-9]*/.exec(s)![0], /[^A-Za-z0-9]*$/.exec(s)![0]]

/** The long numbers in a private key: where they stand in its bytes, and which its public half shows too. Null: not written the usual way. */
function numbersOf(b: Buffer): { from: number; to: number; open: boolean }[] | null {
  const out: { from: number; to: number; open: boolean }[] = []
  const put = (from: number, to: number, open: boolean): void => { if (to - from >= 24) out.push({ from, to, open }) }
  /** What stands at a place: its kind, and from where to where. */
  const item = (i: number, end: number): [number, number, number] => {
    let [len, at] = [b[i + 1]!, i + 2]
    if (len & 128) { const n = len & 127; if (!n || n > 4) throw new Error('length'); len = b.readUIntBE(at, n); at += n }
    if (!(at + len <= end)) throw new Error('short')
    return [b[i]!, at, at + len]
  }
  const nested = (from: number, to: number): boolean => { try { return (b[from] === 48 || b[from] === 4) && item(from, to)[2] === to } catch { return false } }
  const walk = (from: number, to: number): void => {
    const here: [number, number, number][] = []
    for (let i = from; i < to; i = here.at(-1)![2]) here.push(item(i, to))
    // What kind of key it is and how it is locked: no secret in there.
    if (here[0]?.[0] === 6) return
    // RSA: version, the public number, and then seven that are nobody's business.
    const rsa = here.length >= 9 && here.every((x) => x[0] === 2)
    here.forEach(([kind, at, end], k) => {
      if (kind & 32 || (kind === 4 && nested(at, end))) walk(at, end)
      else if (kind === 2 || kind === 4) put(b[at] ? at : at + 1, end, rsa && k === 1)
      else if (kind === 3 || kind === 129) put(at + 1, end, true)
    })
  }
  try {
    if (b.toString('latin1', 0, 14) === 'openssh-key-v1') {
      let at = 15
      const next = (): [number, number] => { const from = at + 4; at = from + b.readUInt32BE(at); if (at > b.length) throw new Error('short'); return [from, at] }
      const locked = b.toString('latin1', ...next()) !== 'none'
      next(); next(); at += 4
      const shown = next()
      const rest = next()
      at = shown[0]
      while (at < shown[1]) put(...next(), true)
      if (locked) put(...rest, false)
      else {
        at = rest[0] + 8
        const kind = b.toString('latin1', ...next())
        for (let n = /ed25519/.test(kind) ? 2 : /rsa/.test(kind) ? 6 : 3; n > 0; n--) {
          const [from, to] = next()
          // Ed25519: the secret half, and the public one once more behind it.
          if (/ed25519/.test(kind) && to - from === 64) { put(from, from + 32, false); put(from + 32, to, true) } else put(from, to, b.subarray(...shown).includes(b.subarray(from, to)))
        }
      }
    } else walk(0, b.length)
  } catch { return null }
  return out.some((x) => !x.open) ? out : null
}

/** What all private keys of a kind begin with: for one that is not written the usual way, or only made up. */
const HEAD = /^(?:MII[\w+/]{3}IBADANBgkqhkiG9w0BAQEFAASC(?:[\w+/]{3}wgg[\w+/]{2}(?:AgEAAo[\w+/]{4})?)?|MII[\w+/]{3}IBAAKC[\w+/]{4}|MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg|MHcCAQEEI|MC4CAQAwBQYDK2V[uw]BCIEI|b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAAB(?:AAAAMwAAAAtzc2gtZWQyNTUxOQAAACA|AAA[\w+/]{3}AAAAdzc2gtcnNhAAAAAwEAAQAAA[\w+/]{3}|AAAAaAAAABNlY2RzYS1zaGEyLW5pc3RwMjU2AAAACG5pc3RwMjU2AAAAQQ)?)/

/** A private key's own parts. What is the same in all of its kind is no part of it, and its public half only beside the secret one. */
function keyParts(body: string): Core[] {
  const all = numbersOf(Buffer.from(body, 'base64'))
  if (!all) {
    const head = HEAD.exec(body)?.[0].length ?? 0
    const rest = body.slice(head).split('oAoGCCqGSM49AwEHoUQDQgAE').filter((s) => s.length >= 12).map((text) => ({ text, run: 12 }))
    return head ? [...rest, { text: body.slice(0, head + 60), run: 48, from: squeeze(body.slice(0, head)).length + 12 }] : rest
  }
  const text = body.replace(/=+$/, '')
  const parts: { from: number; to: number; open: boolean }[] = []
  for (const { from, to, open } of all) {
    const [a, z] = [Math.ceil((from * 4) / 3), Math.min(text.length, Math.ceil((to * 4) / 3) + 2 >= text.length ? text.length : Math.floor((to * 4) / 3))]
    const last = parts.at(-1)
    if (last && !last.open && !open && a - last.to < 12) last.to = z
    else parts.push({ from: a, to: z, open })
  }
  const first = parts[0]!
  return [
    ...parts.map(({ from, to, open }) => ({ text: text.slice(from, to), run: 12, open })),
    { text: text.slice(0, Math.min(first.to, first.from + 60)), run: 48, open: first.open, from: squeeze(text.slice(0, first.from)).length + 12 },
  ]
}

/** A token of three parts: what kind it is, what it says, and the sign under it. Only the sign, all of what it says, or whose it is are its own. */
function tokenParts(head: string, body: string, sign: string): Core[] {
  const out: Core[] = [{ text: sign, run: 8 }, { text: body, run: 0, whole: true }, { text: head, run: 12, open: true }, { text: body, run: 12, open: true }]
  try {
    const plain = Buffer.from(body, 'base64url')
    const [, own] = Object.entries(JSON.parse(plain.toString('utf8')) as Record<string, unknown>).find(([k, v]) => /^(?:sub|jti|sid|uid|uuid|oid|id|email|nonce|user_?id|session(?:_?id)?)$/i.test(k) && String(v).length >= 6) ?? []
    const at = own === undefined ? -1 : plain.indexOf(typeof own === 'string' ? JSON.stringify(own).slice(1, -1) : String(own))
    if (at >= 0) {
      const place = (n: number): number => squeeze(head).length + squeeze(body.slice(0, n)).length
      const [a, z] = [place(Math.ceil((at * 4) / 3)), place(Math.floor(((at + Buffer.byteLength(String(own))) * 4) / 3))]
      const need = Math.min(z - a, 16)
      out.push({ text: `${head}.${body}`, run: 48, from: a + need - 1, upto: z - need + 47 })
    }
  } catch { /* it says something else */ }
  return out
}

function coresOf(value: string): Core[] {
  const v = value.trim()
  const random = (s: string, run = 0): Core => ({ text: s, run: wordy(s) ? 0 : run || (/^[0-9a-f-]+$/i.test(s) ? 10 : 8) })
  // A service account's file: the parts of it that are secret.
  if (/^\s*\{/.test(v)) {
    try {
      const out: Core[] = []
      const walk = (x: unknown, k: string): void => {
        if (typeof x === 'string') { if (x.length >= 8 && (/key|secret|token|password|credential/i.test(k) && !/_id$|^type$|url|uri/i.test(k) || x.includes('PRIVATE KEY'))) out.push(...coresOf(x)) }
        else if (x && typeof x === 'object') for (const [n, y] of Object.entries(x)) walk(y, n)
      }
      walk(JSON.parse(v), '')
      if (out.length) return out
    } catch { /* no JSON after all */ }
  }
  const blocks = [...v.matchAll(/-----BEGIN ([^-]+)-----([\s\S]+?)(?:-----END|$)/g)].map((m) => ({ kind: m[1]!, body: m[2]!.replace(/\\[rn]/g, '\n').replace(/^\s*(?:[\w-]+:.*\r?\n)+/, '').replace(/\s+/g, '') }))
  if (blocks.length) { const own = blocks.filter((b) => /PRIVATE/.test(b.kind)); return own.length ? own.flatMap((b) => keyParts(b.body)) : blocks.map((b) => ({ text: b.body, run: 24 })) }
  const token = /^(?:Bearer\s+)?(eyJ[\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(v)
  if (token) return tokenParts(token[1]!, token[2]!, token[3]!)
  // The same files once more in base64, as a build server likes them.
  if (/^(?:eyJ|ewo|ewog|LS0tLS1)[\w+/-]{40,}=*$/.test(v)) { const inner = Buffer.from(v, 'base64').toString('utf8'); if (/^\s*\{[^]*\}\s*$|-----BEGIN [^-]*PRIVATE/.test(inner)) return [...coresOf(inner), { text: v, run: 0, whole: true }] }
  const address = /^[a-z][\w+.-]*:\/\/([^/?#]*)@/i.exec(v)
  if (address) {
    const pass = address[1]!.includes(':') ? address[1]!.slice(address[1]!.indexOf(':') + 1) : address[1]!
    let plain = pass
    try { plain = decodeURIComponent(pass) } catch { /* not written that way */ }
    return [...new Set([pass, plain])].filter(Boolean).map((s) => random(s))
  }
  const query = /^https?:\/\/[^?#]+[?&](?:[\w-]*(?:key|token|secret|sig|signature|password)[\w-]*)=([^&#]{8,})/i.exec(v)
  if (query) return [random(query[1]!)]
  // A webhook's address is a secret in itself: its last parts are.
  const hook = /^https?:\/\/[^/]+\/(.{16,})$/i.exec(v)
  if (hook) return hook[1]!.split(/[/?&=]/).filter((p) => p.length >= 12 && !wordy(p)).map((p) => random(p))
  const sign = signOf(v)
  return [random(v.slice(sign.length) || v)]
}

/** So short or plain that it can only be blanked where it stands whole. */
export const isPlain = (value: string): boolean => coresOf(value).some((c) => !c.run && squeeze(c.text).length < 12)

// ───────────── its writings ─────────────

const bytes = (s: string): Buffer => Buffer.from(s, 'utf8')
const wide = (s: string): Buffer => Buffer.from(s, 'utf16le')
const B32 = 'abcdefghijklmnopqrstuvwxyz234567'
function base32(b: Buffer): string {
  let out = ''
  let acc = 0
  let n = 0
  for (const x of b) { acc = (acc << 8) | x; n += 8; while (n >= 5) { n -= 5; out += B32[(acc >> n) & 31]; acc &= (1 << n) - 1 } }
  return out
}
/** What is certain of these bytes in base64, wherever they stand in what was encoded. */
const base64s = (b: Buffer): string[] => [0, 1, 2].map((k) => {
  const all = Buffer.concat([Buffer.alloc(k), b]).toString('base64').replace(/=+$/, '')
  return all.slice([0, 2, 3][k]!, (k + b.length) % 3 ? -1 : undefined)
})
const base32s = (b: Buffer): string[] => [0, 1, 2, 3, 4].map((k) => {
  const all = base32(Buffer.concat([Buffer.alloc(k), b]))
  return all.slice(Math.ceil((k * 8) / 5))
})
const B85 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~'
/** Python's and Git's base85, for each place in a group of four these bytes may begin at. */
const base85s = (b: Buffer): string[] => [0, 1, 2, 3].map((k) => {
  let out = ''
  for (let i = k ? 4 - k : 0; i + 4 <= b.length; i += 4) { let n = b.readUInt32BE(i); let five = ''; for (let j = 0; j < 5; j++) { five = B85[n % 85]! + five; n = Math.floor(n / 85) } out += five }
  return out
})
const shift = (s: string, n: number): string => s.replace(/[a-z]/gi, (c) => { const a = c <= 'Z' ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - a + n + 26) % 26) + a) })
const codes = (b: Buffer, f: (n: number) => string): string => [...b].map(f).join('')
const swapped = (hex: string): string => hex.replace(/(..)(..)/g, '$2$1')

/** How many characters in a row are looked for: few different numbers, since the text is gone through once for each. */
const RUNS = [8, 10, 12, 16, 20, 24, 32, 48]
const LONG = 400

/** Every writing of a secret text, reduced, with how many of its characters in a row are enough. `few`: only those a program makes by itself. */
function writings(core: Core, few: boolean): { text: string; run: number }[] {
  const { text: t, run } = core
  const b = bytes(t)
  const long = t.length > LONG
  const out: { text: string; run: number }[] = []
  // Plain words are only a secret as a whole. In another writing twelve characters of them are as sure as any.
  const other = core.whole ? 0 : run || (t.length >= 12 ? 12 : 0)
  /** `per`: how many characters of this writing stand for one of the text. */
  const add = (s: string, per: number, least = 0): void => {
    const text = squeeze(s)
    if (text.length < 6) return
    const need = per === 1 ? run : other && Math.max(least, Math.ceil(other * per))
    out.push({ text, run: need ? RUNS.find((n) => n >= need) ?? 48 : 0 })
  }
  const back = [...t].reverse().join('')
  const uri = (s: string): string => { try { return encodeURIComponent(s) } catch { return s } }
  add(t, 1)
  for (const s of new Set([uri(t), uri(uri(t)), t.replace(/[&<>'"=+/]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`), t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'), t.replace(/&/g, '&#38;').replace(/'/g, '&#x27;').replace(/"/g, '&#34;'), t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;'), t.normalize('NFC'), t.normalize('NFD'), t.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)])) if (squeeze(s) !== squeeze(t)) add(s, 1)
  for (const s of [...base64s(b), ...base64s(wide(t))]) add(s, 4 / 3, 11)
  const hex = b.toString('hex')
  add(hex, 2, 16)
  add(wide(t).toString('hex'), 4, 28)
  add(swapped(hex), 2, 16)
  add(swapped(hex.slice(2)), 2, 16)
  if (few) return out
  add(back, 1)
  add(shift(t, 13), 1)
  add(codes(b, (n) => String(n)), 2.6, 18)
  add(codes(b, (n) => n.toString(8)), 3, 20)
  add(codes(b, (n) => n.toString(8).padStart(3, '0')), 3, 20)
  add(codes(b, (n) => n.toString(2).padStart(8, '0')), 8, 48)
  if (long) return out
  for (const s of base64s(bytes(back))) add(s, 4 / 3, 11)
  for (const s of base64s(b)) add([...s].reverse().join(''), 4 / 3, 11)
  for (const s of base85s(b)) add(s, 1, 12)
  // Every second letter.
  if (t.length >= 20) for (const k of [0, 1]) add([...t].filter((_, i) => i % 2 === k).join(''), 1)
  // Twice over: what is encoded again is the text as it stands, signs and all.
  for (const inner of base64s(b)) for (const s of base64s(bytes(inner))) add(s, 16 / 9, 16)
  for (const s of base32s(b)) add(s, 8 / 5, 13)
  add([...b].reverse().map((x) => x.toString(16).padStart(2, '0')).join(''), 2, 16)
  add(codes(b, (n) => n.toString(16).padStart(4, '0')), 4, 28)
  add(codes(b, (n) => `0x${n.toString(16).padStart(2, '0')}`), 4, 24)
  add(codes(b, (n) => `x${n.toString(16).padStart(2, '0')}`), 3, 20)
  add(codes(b, (n) => `u${n.toString(16).padStart(4, '0')}`), 5, 32)
  for (const s of base64s(bytes(hex))) add(s, 8 / 3, 20)
  add(codes(b, (n) => n.toString(2)), 7, 44)
  for (let n = 1; n < 26; n++) if (n !== 13) add(shift(t, n), 1.2)
  for (const n of [-3, -2, -1, 1, 2, 3]) add([...t].map((c) => String.fromCharCode(c.charCodeAt(0) + n)).join(''), 1.2)
  add(t.replace(/[a-z]/gi, (c) => { const a = c <= 'Z' ? 65 : 97; return String.fromCharCode(a + 25 - (c.charCodeAt(0) - a)) }), 1.2)
  return out
}

// ───────────── looking ─────────────

/** So little in it that it occurs anywhere: "00000000", "abababab". */
const poor = (s: string): boolean => new Set(s).size < Math.min(5, s.length / 2 + 1) && !/^[01]+$/.test(s)

/** A sign written another way: %26 in an address, &amp; and &#38; in a page, \\u0026 and \\x26 in a string, =3D and a broken line in a letter. */
const WRITTEN = /%[0-9a-f]{2}|\\\\?u[0-9a-f]{4}|\\\\?x[0-9a-f]{2}|\\\\?[0-3][0-7]{2}|\\\\?[nrt]|&#\d{2,6};|&#x[0-9a-f]{2,6};|&[a-z]{2,8};|=(?:3D|\r?\n)|_x[0-9a-f]{4}_/iy
const HAS_WRITTEN = /%[0-9a-f]{2}|\\[ux][0-9a-f]|\\[0-3nrt]|&#?\w{2,8};|=3D|=\r?\n|_x[0-9a-f]{4}_/i
/** What it stands for. 0: a sign. */
function meant(w: string): number {
  const x = /^(?:%|\\+x|\\+u|&#x|_x)([0-9a-f]+)[;_]?$/i.exec(w)
  if (x) return parseInt(x[1]!, 16)
  if (/^&#\d/.test(w)) return Number(w.slice(2, -1))
  return /^\\+\d/.test(w) ? parseInt(w.replace(/\\/g, ''), 8) : 0
}

/** The letters and digits of a text, small, and where each stood. Colours and other orders to the screen are not text. */
interface Bare { n: number; code: Uint8Array; at: Int32Array; to: Int32Array }
/** `undo`: signs and letters that are written another way count as what they stand for. */
function bareOf(s: string, undo = false): Bare {
  const code = new Uint8Array(s.length)
  const at = new Int32Array(s.length)
  const to = undo ? new Int32Array(s.length) : at
  let n = 0
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i)
    if (undo && (c === 37 || c === 92 || c === 38 || c === 61 || c === 95)) {
      WRITTEN.lastIndex = i
      const w = WRITTEN.exec(s)?.[0]
      if (w) {
        const num = meant(w)
        const x = num >= 65 && num <= 90 ? num + 32 : num
        if ((x >= 97 && x <= 122) || (x >= 48 && x <= 57)) { code[n] = x; at[n] = i; to[n++] = i + w.length }
        i += w.length - 1
        continue
      }
    }
    if (c === 27) {
      const next = s.charCodeAt(i + 1)
      if (next === 91) { let j = i + 2; while (j < s.length && j < i + 40 && (s.charCodeAt(j) < 64 || s.charCodeAt(j) > 126)) j++; i = j; continue }
      if (next === 93) { let j = i + 2; while (j < s.length && j < i + 2000 && s.charCodeAt(j) !== 7 && s.charCodeAt(j) !== 27) j++; if (s.charCodeAt(j) === 27) j++; i = j; continue }
      i++
      continue
    }
    if (c >= 65 && c <= 90) c += 32
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) { code[n] = c; at[n] = i; if (undo) to[n] = i + 1; n++ }
  }
  return { n, code, at, to }
}

/** What lies between each two neighbours: as bits, or as a step. */
const apart = (b: Buffer, bits: boolean): string => { const out = Buffer.alloc(Math.max(0, b.length - 1)); for (let i = 1; i < b.length; i++) out[i - 1] = bits ? b[i]! ^ b[i - 1]! : (b[i]! - b[i - 1]!) & 255; return out.toString('latin1') }

const MUL = 16777619
/** Longer than any writing of a value. */
const WIDE = 2 ** 21
const BITS = 1 << 20
/** All runs of one length: a rough first look that nearly every place of a text fails, then the run itself. */
interface Runs { len: number; top: number; rough: Uint8Array; at: Map<number, number | number[]> }

export class Blank {
  private readonly runs = new Map<number, Runs>()
  /** The writings the runs are of; one number says which and where in it. */
  private readonly texts: { text: string; name: string; open?: boolean }[] = []
  private readonly wholes: { text: string; name: string }[] = []
  private readonly cores: { name: string; text: string; run: number }[] = []
  /** For what stands beside a key that was found: the key itself and its hex, and how many characters of it are no chance. */
  private readonly beside = new Map<string, { text: string; least: number }[]>()
  private readonly exact: { name: string; text: string; any: RegExp }[] = []
  /** What lies between each two neighbours of a key: by bits and by number, and the first of them. */
  private readonly steps: { name: string; by: [string, string, number][] }[] = []
  private readonly spoken: { name: string; words: string[]; all: RegExp }[] = []
  private readonly signs = new Map<string, string>()
  private readonly ends = new Map<string, [string, string][]>()
  /** All writings in one, to see whether a text ends with the beginning of something. */
  private readonly all: string
  /** `few`: only the writings a program makes by itself; for text no key was given to. */
  constructor(secrets: readonly Secret[], few = false) {
    const all = new Set<string>()
    for (const { name, value } of secrets) {
      this.signs.set(name, signOf(value.trim()))
      for (const core of coresOf(value)) {
        const own = squeeze(core.text)
        if (core.from !== undefined) { this.addRuns(own, core.run, name, 1, core); all.add(own); continue }
        if (core.whole || core.open) {
          for (const w of writings(core, few || !!core.whole)) {
            if (w.run && w.run <= w.text.length) this.addRuns(w.text, w.run, name, own.length > LONG ? 4 : 1, core)
            else if (core.whole && w.text.length >= 16) this.wholes.push({ text: w.text, name })
            else continue
            all.add(w.text)
          }
          continue
        }
        if (ends(core.text).join('')) this.ends.set(name, [...(this.ends.get(name) ?? []), ends(core.text)])
        if (own.length <= LONG) this.cores.push({ name, text: own, run: core.run })
        if (own.length >= 12) this.beside.set(name, [...(this.beside.get(name) ?? []), { text: own, least: own.length > LONG ? 8 : /^[0-9a-f]+$/.test(own) ? 5 : 4 }, { text: bytes(core.text).toString('hex'), least: own.length > LONG ? 16 : 8 }])
        const words = core.run ? [] : core.text.toLowerCase().match(/[a-z0-9]+/g) ?? []
        if (!few && words.length > 2 && own.length >= 10) this.spoken.push({ name, words, all: new RegExp(words.join('[^]{1,60}?'), 'gi') })
        const b = bytes(core.text)
        if (!few && b.length >= 12 && b.length <= LONG) { const [x, y] = [apart(b, true), apart(b, false)]; this.steps.push({ name, by: Array.from({ length: Math.ceil((x.length - 10) / 5) + 1 }, (_, i) => [x.slice(i * 5, i * 5 + 10), y.slice(i * 5, i * 5 + 10), b[i * 5]!] as [string, string, number]).filter(([a, z]) => a.length === 10 && new Set(a).size > 3 && new Set(z).size > 3) }) }
        // Too short to be looked for without its signs.
        const tiny = !core.run && own.length < 8
        if (tiny && core.text.length >= 3) this.exact.push({ name, text: core.text, any: anyWriting(core.text) })
        for (const w of writings(core, few)) {
          if (tiny && w.text === own) continue
          if (w.run && w.run <= w.text.length) this.addRuns(w.text, w.run, name, own.length > LONG ? 4 : 1)
          else if (w.text.length >= 8 && !poor(w.text)) this.wholes.push({ text: w.text, name })
          else continue
          all.add(w.text)
        }
      }
    }
    this.all = [...all].join(' ')
  }

  /** `step`: of a long text only every so many: a few more characters in a row are needed then. */
  private addRuns(text: string, len: number, name: string, step: number, { open, from: least = 0, upto = Infinity }: Partial<Core> = {}): void {
    let r = this.runs.get(len)
    if (!r) {
      let top = 1
      for (let i = 0; i < len; i++) top = Math.imul(top, MUL)
      this.runs.set(len, (r = { len, top, rough: new Uint8Array(BITS >> 3), at: new Map() }))
    }
    const k = this.texts.push({ text, name, open }) - 1
    const known = (x: number, from: number): boolean => this.same(x, text, from, len) && (open || !this.texts[Math.floor(x / WIDE)]!.open)
    let h = 0
    for (let i = 0; i < text.length; i++) {
      h = (Math.imul(h, MUL) + text.charCodeAt(i) - (i >= len ? Math.imul(text.charCodeAt(i - len), r.top) : 0)) | 0
      const from = i - len + 1
      if (from < 0 || i < least || i > upto || (from % step && i < text.length - 1) || poor(text.slice(from, i + 1))) continue
      const bit = (h ^ (h >>> 13)) & (BITS - 1)
      r.rough[bit >> 3]! |= 1 << (bit & 7)
      const place = k * WIDE + from
      const had = r.at.get(h)
      if (had === undefined) r.at.set(h, place)
      else if (typeof had === 'number') { if (!known(had, from)) r.at.set(h, [had, place]) }
      else if (!had.some((x) => known(x, from))) had.push(place)
    }
  }
  private same(place: number, text: string, from: number, len: number): boolean {
    const t = this.texts[Math.floor(place / WIDE)]!.text
    const at = place % WIDE
    for (let i = 0; i < len; i++) if (t.charCodeAt(at + i) !== text.charCodeAt(from + i)) return false
    return true
  }

  get empty(): boolean { return !this.runs.size && !this.wholes.length && !this.exact.length }

  /** The places of a text that belong to a key, in order, none of them touching the next. */
  marks(text: string): Mark[] {
    if (this.empty || !text) return []
    const found: Mark[] = []
    this.look(bareOf(text), found)
    // The same once more with each %26 and &amp; read as the sign it stands for: how much of a value is written so differs from program to program.
    if (HAS_WRITTEN.test(text)) this.look(bareOf(text, true), found)
    for (const x of this.exact) {
      for (const m of text.matchAll(x.any)) {
        const i = m.index
        const [a, z] = [text[i - 1] ?? ' ', text[i + m[0].length] ?? ' ']
        // Beside a letter it is a piece of another word, unless that letter ends an escaped sign ("%3AhT7").
        if ((/[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(x.text[0]!) && !/(?:%[0-9a-f]{2}|\\u[0-9a-f]{4}|\\[nrt])$/i.test(text.slice(Math.max(0, i - 6), i))) || (/[A-Za-z0-9]/.test(z) && /[A-Za-z0-9]/.test(x.text.at(-1)!))) continue
        found.push({ from: i, to: i + m[0].length, name: x.name })
      }
    }
    return found.length ? this.joined(text, found) : found
  }

  private look({ n, code, at, to }: Bare, found: Mark[]): void {
    const put = (i: number, len: number, name: string, open?: boolean): void => { found.push({ from: at[i]!, to: to === at ? at[i + len - 1]! + 1 : to[i + len - 1]!, name, ...(open && { open }) }) }
    for (const { len, top, rough, at: runs } of this.runs.values()) {
      if (n < len) continue
      let h = 0
      for (let i = 0; i < n; i++) {
        h = (Math.imul(h, MUL) + code[i]! - (i >= len ? Math.imul(code[i - len]!, top) : 0)) | 0
        if (i < len - 1) continue
        const bit = (h ^ (h >>> 13)) & (BITS - 1)
        if (!(rough[bit >> 3]! & (1 << (bit & 7)))) continue
        const hit = runs.get(h)
        if (hit === undefined) continue
        const from = i - len + 1
        let best: { name: string; open?: boolean } | undefined
        for (const place of typeof hit === 'number' ? [hit] : hit) {
          const t = this.texts[Math.floor(place / WIDE)]!
          const p = place % WIDE
          let same = true
          for (let k = 0; k < len; k++) if (code[from + k] !== t.text.charCodeAt(p + k)) { same = false; break }
          if (same) { best = t; if (!t.open) break }
        }
        if (best) put(from, len, best.name, best.open)
      }
    }
    if (this.wholes.length && n >= 8) {
      const all = Buffer.from(code.buffer, 0, n).toString('latin1')
      for (const w of this.wholes) for (let i = all.indexOf(w.text); i >= 0; i = all.indexOf(w.text, i + 1)) put(i, w.text.length, w.name)
    }
  }

  private joined(text: string, found: Mark[]): Mark[] {
    found.sort((a, b) => a.from - b.from || b.to - a.to)
    if (found.some((m) => m.open)) found = this.withPublic(text, found)
    const out: Mark[] = []
    for (const m of found) {
      const last = out.at(-1)
      // Two pieces of one key with nothing but signs between them are one place.
      if (last && (m.from <= last.to || (m.name === last.name && m.from - last.to < 12 && !/[A-Za-z0-9]/.test(text.slice(last.to, m.from))))) last.to = Math.max(last.to, m.to)
      else out.push({ ...m })
    }
    for (const m of out) {
      // The maker's sign before it, and the signs a value in base64 ends with, belong to it.
      const sign = this.signs.get(m.name)
      if (sign && text.slice(m.from - sign.length, m.from) === sign) m.from -= sign.length
      while (text[m.to] === '=' && m.to - m.from > 8) m.to++
      for (const [a, z] of this.ends.get(m.name) ?? []) {
        if (a && text.slice(m.from - a.length, m.from) === a) m.from -= a.length
        if (z && text.startsWith(z, m.to)) { m.to += z.length; break }
      }
    }
    const more = this.near(text, out)
    return more.length ? [...out, ...more].sort((a, b) => a.from - b.from) : out
  }

  /** The public half of a private key, and what a token says: only where the secret part stands beside it, or where its file begins. */
  private withPublic(text: string, found: Mark[]): Mark[] {
    const last = new Map<string, number>()
    const open = new Set(found.filter((m) => m.open))
    // Never over the end of one key into the next.
    const beside = (a: number, b: number): boolean => b - a < 320 && !text.slice(a, b).includes('-----')
    for (const m of found) {
      const by = last.get(m.name)
      if (open.has(m) && by !== undefined && beside(by, m.from)) { m.open = false; m.from = Math.min(m.from, by) }
      else if (m.open && /PRIVATE KEY-----[^A-Za-z0-9]{0,4}(?:\\*[rn][^A-Za-z0-9]{0,4}){0,2}$/.test(text.slice(Math.max(0, m.from - 40), m.from))) m.open = false
      if (!m.open) last.set(m.name, Math.max(m.to, by ?? 0))
    }
    last.clear()
    for (const m of [...found].reverse()) {
      const by = last.get(m.name)
      if (open.has(m) && by !== undefined && beside(m.to, by)) { m.open = false; m.to = Math.max(m.to, by) }
      if (!m.open) last.set(m.name, Math.min(m.from, by ?? Infinity))
    }
    return found.filter((m) => !m.open).sort((a, b) => a.from - b.from || b.to - a.to)
  }

  /** Beside a key that was found a few more of its characters may stand alone: where a table, a dump or a narrow screen broke it. */
  private near(text: string, spots: readonly Mark[]): Mark[] {
    const out: Mark[] = []
    spots.forEach((m, i) => {
      const of = this.beside.get(m.name)
      if (!of) return
      for (const [from, to] of [[Math.max(m.from - 160, spots[i - 1]?.to ?? 0, out.at(-1)?.to ?? 0), m.from], [m.to, Math.min(m.to + 160, spots[i + 1]?.from ?? text.length)]] as const) {
        if (to - from < 4) continue
        const b = bareOf(text.slice(from, to))
        const all = Buffer.from(b.code.buffer, 0, b.n).toString('latin1')
        for (let k = 0; k + 4 <= all.length;) {
          let len = 0
          for (const { text: own, least } of of) { let n = least; if (k + n > all.length || !own.includes(all.slice(k, k + n))) continue; while (k + n < all.length && own.includes(all.slice(k, k + n + 1))) n++; len = Math.max(len, n) }
          if (len) out.push({ from: from + b.at[k]!, to: from + b.at[k + len - 1]! + 1, name: m.name })
          k += len || 1
        }
      }
    })
    return out
  }

  /** The text without its keys: the name of each stands where it stood. */
  clean(text: string, seen?: Set<string>): string {
    const marks = this.marks(text)
    if (!marks.length) return text
    let out = ''
    let at = 0
    for (const m of marks) {
      seen?.add(m.name)
      out += `${text.slice(at, Math.max(at, m.from))}[${m.name}]`
      at = m.to
    }
    return out + text.slice(at)
  }

  /** Whether something of a key can still follow on these characters. Null: they are none of a key's. */
  private goesOn(s: string): boolean | null {
    let i = this.all.indexOf(s)
    if (i < 0) return null
    for (; i >= 0; i = this.all.indexOf(s, i + 1)) { const next = this.all[i + s.length]; if (next !== undefined && next !== ' ') return true }
    return false
  }

  /** Where in the text the beginning of a key may be that has not come to its end yet. The length of the text: nowhere. */
  held(text: string): number {
    let from = text.length
    const cut = Math.max(0, text.length - 8192)
    const tail = text.slice(cut)
    for (const b of HAS_WRITTEN.test(tail) ? [bareOf(tail), bareOf(tail, true)] : [bareOf(tail)]) {
      let s = ''
      // What is no piece of a key does not become one by what stands before it.
      for (let i = b.n - 1; i >= 0 && s.length < LONG; i--) {
        s = String.fromCharCode(b.code[i]!) + s
        const is = this.goesOn(s)
        if (is === null) break
        // One that has come to its end need not wait: nothing of it can follow.
        if (is) from = Math.min(from, cut + b.at[i]!)
      }
    }
    for (const x of this.exact) for (let k = Math.min(x.text.length - 1, text.length); k > 0; k--) if (text.endsWith(x.text.slice(0, k))) { from = Math.min(from, text.length - k); break }
    for (const sign of this.signs.values()) for (let k = Math.min(sign.length, text.length); k > 0; k--) if (text.endsWith(sign.slice(0, k))) { from = Math.min(from, text.length - k); break }
    if (from === text.length) return from
    // Its sign goes with it, or "sk_live_" stands there twice.
    for (const sign of this.signs.values()) {
      const p = sign ? text.lastIndexOf(sign) : -1
      if (p >= 0 && p < from && from <= p + sign.length) from = p
    }
    return from
  }

  /**
   * For a text that has come to its end: what was not found run by run. Small pieces with words between them, one
   * character to a line, every second one, and packed text inside (base64 or hex of something compressed).
   */
  deep(text: string, seen?: Set<string>, file = false): string {
    let s = file ? text : this.clean(text, seen)
    if (this.empty || s.length > 1024 * 1024) return s
    /** In a file nothing moves: as many x as there were letters and digits. */
    const as = (name: string, was: string): string => { if (!name) return was; seen?.add(name); return file ? was.replace(/[A-Za-z0-9]/g, 'x') : `[${name}]` }
    s = this.unpacked(s, as)
    if (s.length < 200_000) s = this.moved(s, as)
    s = this.columns(s, seen)
    s = this.words(this.pieces(s, seen), seen)
    if (file) return s
    const spots = [...s.matchAll(/\[([A-Za-z_]\w{1,63})\]/g)].flatMap((m) => (this.beside.has(m[1]!) ? [{ from: m.index, to: m.index + m[0].length, name: m[1]! }] : []))
    for (const m of this.near(s, spots).sort((a, b) => b.from - a.from)) s = `${s.slice(0, m.from)}${s.slice(m.from, m.to).replace(/[A-Za-z0-9]/g, '*')}${s.slice(m.to)}`
    return s
  }

  /**
   * The words of a password one by one, in their order: what a shell makes of one without quotes. Such words stand near
   * each other in any text, so what lies between each two has to be the same: "word: Sunny", "word: Harbor".
   */
  private words(text: string, seen?: Set<string>): string {
    if (text.length > 200_000) return text
    for (const { name, words, all } of this.spoken) text = text.replace(all, (was) => {
      const places: number[] = []
      for (const w of words) places.push(was.toLowerCase().indexOf(w, places.length ? places.at(-1)! + words[places.length - 1]!.length : 0))
      const between = places.slice(1).map((p, i) => [...new Set(was.slice(places[i]! + words[i]!.length, p).toLowerCase().match(/[^\W\d_]+/g) ?? [])].sort().join(' '))
      if (new Set(between).size > 1) return was
      // Far apart they are names in a list, unless each ends its line.
      if (places.slice(1).some((p, i) => { const gap = was.slice(places[i]! + words[i]!.length, p); return gap.length > 24 && !/^\r?\n/.test(gap) })) return was
      seen?.add(name)
      for (const [i, p] of places.entries()) was = `${was.slice(0, p)}${'*'.repeat(words[i]!.length)}${was.slice(p + words[i]!.length)}`
      return was
    })
    return text
  }

  /** Each letter moved by the same step, or changed by the same number: what lies between two neighbours is the same then. Also a letter put between each two. */
  private moved(text: string, as: (name: string, was: string) => string): string {
    const known = (b: Buffer): string => {
      if (b.length < 12) return ''
      const [x, y] = [apart(b, true), apart(b, false)]
      // Moved by nothing it is a piece of the text itself, and that was looked for already.
      return this.steps.find((s) => s.by.some(([bits, step, first]) => { const [p, q] = [x.indexOf(bits), y.indexOf(step)]; return (p >= 0 && b[p] !== first) || (q >= 0 && b[q] !== first) }))?.name ?? ''
    }
    return text
      .replace(/(?:\d{1,3}[^\w\n]{1,3}){11,}\d{1,3}/g, (list) => { const n = list.split(/\D+/).filter(Boolean).map(Number); return n.every((v) => v < 256) ? as(known(Buffer.from(n)), list) : list })
      .replace(/[^\s"'`]{16,4000}/g, (word) => {
        const bare = word.replace(/=+$/, '')
        const two = [0, 1].map((k) => [...word].filter((_, i) => i % 2 === k).join(''))
        return as(known(Buffer.from(word, 'latin1')) || (/^[0-9a-f]+$/i.test(bare) && known(Buffer.from(bare, 'hex'))) || (/^[\w+/-]+$/.test(bare) && known(Buffer.from(bare, 'base64'))) || (this.marks(two.join(' '))[0]?.name ?? ''), word)
      })
  }

  private unpacked(text: string, as: (name: string, was: string) => string): string {
    return text.replace(/(?:[A-Za-z0-9+/_-]{24,}(?:\r?\n|=|$)?)+=*/g, (run) => {
      const flat = run.replace(/\s+/g, '')
      for (const how of /^[0-9a-f]+$/i.test(flat) ? (['hex', 'base64'] as const) : (['base64'] as const)) {
        const name = this.inside(Buffer.from(flat, how), 2)
        if (name) return `${as(name, run.trimEnd())}${run.slice(run.trimEnd().length)}`
      }
      return run
    })
  }

  /** The key that is in these bytes, packed or not. '' for none. */
  inside(b: Buffer, depth = 1): string {
    if (b.length < 8) return ''
    const hit = this.marks(b.toString('latin1'))[0]
    if (hit) return hit.name
    if (!depth) return ''
    for (const x of unpack(b)) {
      const name = this.inside(x, depth - 1)
      if (name) return name
    }
    return ''
  }

  /** One character, or a few, to a line, perhaps with its number: the last word of each line, one after the other. */
  private columns(text: string, seen?: Set<string>): string {
    const lines = text.split('\n')
    if (lines.length < 6 || lines.length > 5000) return text
    for (const pick of [/(\S+)\s*$/, /^\s*(\S+)/, /^\s*\d+\W{0,3}(.*?)\r?$/]) {
      const words = lines.map((l) => { const m = l.length <= 60 ? pick.exec(l) : null; return m && m[1] && m[1].length <= 6 ? { at: m.index + m[0].lastIndexOf(m[1]), word: m[1] } : null })
      let all = ''
      const starts = words.map((w) => { const at = all.length; all += w?.word ?? ' '; return at })
      const marks = this.marks(all)
      if (!marks.length) continue
      return lines.map((l, i) => {
        const w = words[i]
        const m = w && marks.find((x) => starts[i]! < x.to && starts[i]! + w.word.length > x.from)
        if (!w || !m) return l
        seen?.add(m.name)
        return `${l.slice(0, w.at)}*${l.slice(w.at + w.word.length)}`
      }).join('\n')
    }
    return text
  }

  /** Most of a key in small pieces, each too short to say anything: together, one after the other, they are the key. */
  private pieces(text: string, seen?: Set<string>): string {
    if (text.length > 200_000) return text
    const b = bareOf(text)
    const all = Buffer.from(b.code.buffer, 0, b.n).toString('latin1')
    let out = text
    for (const c of this.cores) for (const own of [c.text, [...c.text].reverse().join('')]) {
      // Words a person strings together also stand near each other in any text: pieces of those say nothing.
      if (own.length < 12 || !c.run) continue
      const [need, least] = [0.65, 3]
      for (let first = all.indexOf(own.slice(0, least)); first >= 0; first = all.indexOf(own.slice(0, least), first + 1)) {
        const got: [number, number][] = []
        let covered = 0
        let at = first
        for (let i = 0; i + least <= own.length;) {
          const p = all.indexOf(own.slice(i, i + least), at)
          if (p < 0 || p - at > 120) { i++; continue }
          let len = least
          while (i + len < own.length && all[p + len] === own[i + len]) len++
          got.push([p, len])
          covered += len
          i += len
          at = p + len
        }
        if (got.length < 2 || covered < own.length * need || covered < 12) continue
        seen?.add(c.name)
        const after = got.at(-1)![0]
        for (const [p, len] of got.reverse()) { const [x, y] = [b.at[p]!, b.at[p + len - 1]! + 1]; out = `${out.slice(0, x)}${'*'.repeat(y - x)}${out.slice(y)}` }
        first = after
      }
    }
    return out
  }

  /**
   * The same for the bytes of a file, without moving anything in it: each letter and digit of the key becomes an x, and
   * what stands between them stays. Null: there is no key in it.
   */
  mask(file: Buffer, seen?: Set<string>): Buffer | null {
    // One character for each byte, whatever it is written in: places are places in the file.
    const marks = this.marks(file.toString('latin1'))
    if (!marks.length) return null
    const out = Buffer.from(file)
    for (const m of marks) {
      seen?.add(m.name)
      for (let i = m.from; i < m.to; i++) { const c = out[i]!; if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) out[i] = 120 }
    }
    return out
  }
}

const MOST = 64 * 1024 * 1024
const tried = (f: () => Buffer): Buffer[] => { try { return [f()] } catch { return [] } }

/** What is packed in these bytes: gzip, zlib, a zip's files. Nothing when it is none of them. */
export function unpack(b: Buffer): Buffer[] {
  if (b.length < 6) return []
  if (b[0] === 0x1f && b[1] === 0x8b) return tried(() => gunzipSync(b, { maxOutputLength: MOST, finishFlush: 2 }))
  if (b[0] === 0x78 && ((b[0] << 8) | b[1]!) % 31 === 0) return tried(() => inflateSync(b, { maxOutputLength: MOST, finishFlush: 2 }))
  if (b.readUInt32LE(0) === 0x04034b50) return zipped(b).map((x) => x.data)
  return b.length < 1024 * 1024 && b.length > 16 ? tried(() => { const out = brotliDecompressSync(b, { maxOutputLength: MOST }); if (out.length < 16) throw new Error('nothing'); return out }) : []
}

/** The files in a zip, by its own list at the end. */
export function zipped(b: Buffer): { name: string; data: Buffer }[] {
  const out: { name: string; data: Buffer }[] = []
  let end = b.length - 22
  while (end >= 0 && end > b.length - 66_000 && b.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0 || b.readUInt32LE(end) !== 0x06054b50) return out
  let at = b.readUInt32LE(end + 16)
  let room = MOST
  for (let n = b.readUInt16LE(end + 10); n > 0 && at + 46 <= b.length && b.readUInt32LE(at) === 0x02014b50; n--) {
    const [how, size, names, extra, note, head] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 20), b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32), b.readUInt32LE(at + 42)]
    const name = b.toString('utf8', at + 46, at + 46 + names)
    at += 46 + names + extra + note
    if (head + 30 > b.length) continue
    const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28)
    const raw = b.subarray(from, from + size)
    const data = how === 0 ? raw : how === 8 ? tried(() => inflateRawSync(raw, { maxOutputLength: Math.max(1, room) }))[0] : undefined
    if (data) { room -= data.length; out.push({ name, data }) }
    if (room <= 0) break
  }
  return out
}

// ───────────── while it runs ─────────────

/** The output of a program as it comes, without the keys. What may be the beginning of one waits until it is clear. */
export class BlankStream {
  /** What was passed on last: only to know a key again that goes on after it. */
  private past = ''
  private wait = ''
  /** The past ends in the middle of a key: its name stands there already. */
  private open = ''
  readonly seen = new Set<string>()
  constructor(private readonly blank: Blank) {}

  push(piece: string): string { return this.go(piece, false) }
  /** The program is at its end. */
  end(): string { return this.go('', true) }

  private go(piece: string, last: boolean): string {
    this.wait += piece
    if (!this.wait) return ''
    const all = this.past + this.wait
    const from = this.past.length
    const upto = last ? all.length : Math.max(from, this.blank.held(all))
    const marks = this.blank.marks(all)
    // Never cut through a key: what belongs to one that goes on is passed on as its name, once.
    let out = ''
    let at = from
    let open = ''
    let cut = upto
    for (const m of marks) {
      if (m.to <= from) { open = m.to === from ? m.name : ''; continue }
      if (m.from >= cut) break
      this.seen.add(m.name)
      const goesOn = m.from < from && this.open === m.name
      if (m.from > at) out += all.slice(at, m.from)
      if (!goesOn) out += `[${m.name}]`
      at = m.to
      if (m.to >= cut) { cut = m.to; open = m.name }
    }
    if (at < cut) { out += all.slice(at, cut); open = '' }
    this.open = open
    this.wait = all.slice(cut)
    this.past = all.slice(Math.max(0, cut - 4096), cut)
    return out
  }
}
