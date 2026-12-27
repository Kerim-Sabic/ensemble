// The letters behind the numbers in a PDF's text, and how wide each is.
import { isDict, Lexer, Name, Op, Stream, type Dict, type PdfFile, type Val } from './pdf-file'

const HELVETICA = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number)
const TIMES = '250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278 500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611 333 278 333 469 500 333 444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 480 200 480 541'.split(' ').map(Number)

const table = (name: string): string[] => { const d = new TextDecoder(name); return Array.from({ length: 256 }, (_, i) => (i < 32 ? '' : d.decode(Uint8Array.of(i)))) }
const WIN = table('windows-1252'), MAC = table('macintosh')
const STANDARD = WIN.map((c, i) => (i < 128 ? c : ''))
STANDARD[39] = '’'; STANDARD[96] = '‘'
'161 ¡ 162 ¢ 163 £ 164 ⁄ 165 ¥ 166 ƒ 167 § 168 ¤ 169 \' 170 “ 171 « 172 ‹ 173 › 174 fi 175 fl 177 – 178 † 179 ‡ 180 · 182 ¶ 183 • 184 ‚ 185 „ 186 ” 187 » 188 … 189 ‰ 191 ¿ 208 — 225 Æ 232 Ł 233 Ø 234 Œ 241 æ 245 ı 248 ł 249 ø 250 œ 251 ß'.split(' ').forEach((x, i, a) => { if (i % 2 === 0) STANDARD[Number(x)] = a[i + 1] })

const NAMED: Record<string, string> = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', minus: '−', period: '.', slash: '/',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~',
  quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”', quotesinglbase: '‚', quotedblbase: '„', guillemotleft: '«', guillemotright: '»', guilsinglleft: '‹', guilsinglright: '›', endash: '–', emdash: '—', ellipsis: '…', bullet: '•', periodcentered: '·', dagger: '†', daggerdbl: '‡', section: '§', paragraph: '¶', copyright: '©', registered: '®', trademark: '™',
  degree: '°', Euro: '€', sterling: '£', yen: '¥', cent: '¢', currency: '¤', florin: 'ƒ', perthousand: '‰', plusminus: '±', multiply: '×', divide: '÷', onehalf: '½', onequarter: '¼', threequarters: '¾', onesuperior: '¹', twosuperior: '²', threesuperior: '³', mu: 'µ', fraction: '⁄', exclamdown: '¡', questiondown: '¿', ordfeminine: 'ª', ordmasculine: 'º', logicalnot: '¬', brokenbar: '¦',
  germandbls: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å', eth: 'ð', Eth: 'Ð', thorn: 'þ', Thorn: 'Þ', lslash: 'ł', Lslash: 'Ł', dcroat: 'đ', Dcroat: 'Đ', dotlessi: 'ı', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', nbspace: ' ', nonbreakingspace: ' ', sfthyphen: '\u00ad', softhyphen: '\u00ad', checkmark: '✓', arrowright: '→',
}
const ACCENT: Record<string, string> = { grave: '\u0300', acute: '\u0301', circumflex: '\u0302', tilde: '\u0303', macron: '\u0304', breve: '\u0306', dotaccent: '\u0307', dieresis: '\u0308', ring: '\u030a', hungarumlaut: '\u030b', caron: '\u030c', cedilla: '\u0327', ogonek: '\u0328', commaaccent: '\u0327' }
function glyph(name: string): string {
  const base = name.split('.')[0]
  if (NAMED[base]) return NAMED[base]
  if (/^[A-Za-z]$/.test(base)) return base
  const uni = /^uni([\dA-F]{4})+$/.test(base) ? base.slice(3) : /^u([\dA-F]{4,6})$/.exec(base)?.[1]
  if (uni) { const n = parseInt(uni.length > 6 ? uni.slice(0, 4) : uni, 16); return n && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '' }
  const a = /^([A-Za-z])([a-z]+)$/.exec(base)
  return a && ACCENT[a[2]] ? (a[1] + ACCENT[a[2]]).normalize('NFC') : ''
}

const LIG: Record<string, string> = { ﬀ: 'ff', ﬁ: 'fi', ﬂ: 'fl', ﬃ: 'ffi', ﬄ: 'ffl', ﬅ: 'st', ﬆ: 'st' }
const said = (b: Buffer): string => {
  const s = b.length % 2 ? b.toString('latin1') : Buffer.from(b).swap16().toString('utf16le')
  return s.replace(/[ﬀ-ﬆ]/g, (c) => LIG[c] || c).replace(/\0/g, '')
}
const num = (b: Buffer): number => { let n = 0; for (const x of b) n = n * 256 + x; return n }

/** The font's own list from numbers to letters. */
function cmap(b: Buffer): { map: Map<number, string>; bytes: number } {
  const map = new Map<number, string>()
  const lex = new Lexer(b)
  let held: Val[] = [], bytes = 0
  while (!lex.done && map.size < 70_000) {
    const v = lex.next(false)
    if (!(v instanceof Op)) { held.push(v); if (held.length > 400) held = held.slice(-400); continue }
    if (v.s === 'endcodespacerange') { const last = held.filter(Buffer.isBuffer).pop(); if (last) bytes = Math.max(bytes, last.length) }
    else if (v.s === 'endbfchar') for (let i = 0; i + 1 < held.length; i += 2) { const [a, z] = [held[i], held[i + 1]]; if (Buffer.isBuffer(a) && Buffer.isBuffer(z)) { map.set(num(a), said(z)); if (!bytes) bytes = a.length } }
    else if (v.s === 'endbfrange') for (let i = 0; i + 2 < held.length; i += 3) {
      const [a, z, to] = [held[i], held[i + 1], held[i + 2]]
      if (!Buffer.isBuffer(a) || !Buffer.isBuffer(z)) continue
      const from = num(a), end = Math.min(num(z), from + 65_535)
      if (Array.isArray(to)) to.forEach((x, k) => { if (Buffer.isBuffer(x) && from + k <= end) map.set(from + k, said(x)) })
      else if (Buffer.isBuffer(to) && to.length) for (let c = from; c <= end; c++) { const t = Buffer.from(to); let k = t.length - 1, n = t[k] + c - from; while (n > 255 && k > 0) { t[k] = n & 255; n = t[--k] + (n >> 8) } t[k] = n & 255; map.set(c, said(t)) }
    }
    held = []
  }
  return { map, bytes }
}

export interface Glyph { text: string; width: number; space: boolean }

export class Font {
  private map: Map<number, string> | null = null
  private codes: string[] = WIN
  private widths = new Map<number, number>()
  private usual = 500
  private bytes = 1
  private plain = false
  private standard: number[] | null = null
  private scale = 0.001
  private seen = new Map<number, Glyph>()
  readonly bold: boolean

  constructor(f: PdfFile, d: Dict) {
    const base = f.get(d.BaseFont), kind = f.get(d.Subtype)
    const name = base instanceof Name ? base.s : '', type = kind instanceof Name ? kind.s : ''
    this.bold = /bold|black|heavy|semib/i.test(name)
    const to = f.get(d.ToUnicode)
    let bytes = 0
    if (to instanceof Stream) { const c = cmap(f.data(to)); if (c.map.size) { this.map = c.map; bytes = c.bytes } }
    if (type === 'Type0') {
      this.bytes = bytes === 1 ? 1 : 2
      const enc = f.get(d.Encoding), under = f.get(d.DescendantFonts), cid = f.dict(Array.isArray(under) ? under[0] : under)
      this.plain = !this.map && enc instanceof Name && /UCS2|UTF16/.test(enc.s)
      this.codes = []
      this.usual = Number(f.get(cid.DW) ?? 1000)
      const w = f.get(cid.W)
      if (Array.isArray(w)) for (let i = 0; i < w.length;) {
        const from = Number(f.get(w[i])), next = f.get(w[i + 1])
        if (Array.isArray(next)) { next.forEach((x, k) => this.widths.set(from + k, Number(f.get(x)))); i += 2 }
        else { const wide = Number(f.get(w[i + 2])); for (let c = from; c <= Math.min(Number(next), from + 65_535); c++) this.widths.set(c, wide); i += 3 }
      }
      return
    }
    const enc = f.get(d.Encoding), about = f.dict(d.FontDescriptor)
    const first = enc instanceof Name ? enc.s : isDict(enc) && f.get(enc.BaseEncoding) instanceof Name ? (f.get(enc.BaseEncoding) as Name).s : ''
    this.codes = (first === 'MacRomanEncoding' ? MAC : first === 'WinAnsiEncoding' || type === 'TrueType' ? WIN : STANDARD).slice()
    if (isDict(enc)) {
      const diff = f.get(enc.Differences)
      let c = 0
      if (Array.isArray(diff)) for (const x of diff) { const v = f.get(x); if (typeof v === 'number') c = v; else if (v instanceof Name) { const g = glyph(v.s); this.codes[c & 255] = g; c++ } }
    }
    const w = f.get(d.Widths), start = Number(f.get(d.FirstChar) || 0)
    if (Array.isArray(w)) w.forEach((x, i) => this.widths.set(start + i, Number(f.get(x))))
    else this.standard = /courier|mono/i.test(name) ? [] : /times|serif|roman/i.test(name) && !/sans/i.test(name) ? TIMES : HELVETICA
    this.usual = this.standard ? (this.standard.length ? 556 : 600) : Number(f.get(about.MissingWidth) || 0) || 500
    const m = f.get(d.FontMatrix)
    if (type === 'Type3' && Array.isArray(m)) this.scale = Math.abs(Number(m[0])) || 0.001
  }

  *read(s: Buffer): Generator<Glyph> {
    for (let i = 0; i + this.bytes <= s.length; i += this.bytes) {
      const code = this.bytes === 2 ? s[i] * 256 + s[i + 1] : s[i]
      let g = this.seen.get(code)
      if (!g) {
        const text = this.map?.get(code) ?? (this.plain ? String.fromCharCode(code) : this.bytes === 1 ? this.codes[code] || '' : '')
        this.seen.set(code, (g = { text: text || '\ufffd', width: this.wide(code, text) * this.scale, space: this.bytes === 1 && code === 32 }))
      }
      yield g
    }
  }

  private wide(code: number, text: string): number {
    const w = this.widths.get(code)
    if (w !== undefined && Number.isFinite(w)) return w
    if (!this.standard?.length) return this.usual
    const c = text.normalize('NFD').charCodeAt(0)
    return this.standard[c - 32] ?? this.usual
  }
}
