// What the four kinds of document have in common when they are looked over: the XML as a tree, colours, how wide words
// run, and what was left over from a template. Nothing is drawn. Sizes come from the file, the width of letters from
// the table below, and only what is well past every doubt counts.
import { type Tag, xml, Zip } from '../zip'

export type PaperKind = 'outside' | 'cut' | 'overlap' | 'placeholder' | 'tiny' | 'pale' | 'formula' | 'textnumber' | 'emptypage' | 'chart' | 'picture' | 'heading' | 'narrow'
/** One thing wrong, and where: "slide 3", "Sales!D14", "page 2". `text`: the words it is about. */
export interface Fault { of: PaperKind; at: string; text?: string }

export interface Node { n: string; a(name: string): string | undefined; k: Node[]; t: string }
const none = (): undefined => undefined
export const EMPTY: Node = { n: '', a: none, k: [], t: '' }
const NODES = 600_000

/** The tree of a part, names without their prefix. Null when it is not there. */
export function tree(s: string | null): Node | null {
  if (s === null) return null
  const top: Node = { n: '', a: none, k: [], t: '' }
  const at: Node[] = [top]
  let count = 0
  xml(s, (t: Tag) => {
    const n = t.name.slice(t.name.indexOf(':') + 1)
    if (t.open) {
      if (++count > NODES) return
      // The second copy of a drawing, for old programs.
      const node: Node = { n, a: t.attr, k: [], t: '' }
      if (n !== 'Fallback') at[at.length - 1].k.push(node)
      if (!t.close) at.push(node)
    } else if (at.length > 1 && at[at.length - 1].n === n) at.pop()
  }, (x) => { at[at.length - 1].t += x })
  return top.k[0] || null
}
export const kid = (n: Node | null | undefined, ...way: string[]): Node | undefined => { let x = n || undefined; for (const w of way) x = x?.k.find((c) => c.n === w); return x }
export const kids = (n: Node | null | undefined, name: string): Node[] => (n ? n.k.filter((c) => c.n === name) : [])
export function* all(n: Node | null | undefined, name?: string): Generator<Node> { if (!n) return; for (const c of n.k) { if (!name || c.n === name) yield c; yield* all(c, name) } }
export const num = (s: string | undefined, or = 0): number => { const v = s === undefined ? NaN : Number(s); return Number.isFinite(v) ? v : or }
export const tidy = (s: string): string => s.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim()

/** The links of a part: id → path, and whether it leads out of the file. */
export function links(z: Zip, part: string): Map<string, { to: string; out: boolean; type: string }> {
  const cut = part.lastIndexOf('/'), dir = part.slice(0, cut + 1)
  const out = new Map<string, { to: string; out: boolean; type: string }>()
  for (const r of kids(tree(z.text(`${dir}_rels/${part.slice(cut + 1)}.rels`)), 'Relationship')) {
    const id = r.a('Id'), to = r.a('Target') || '', away = r.a('TargetMode') === 'External', type = (r.a('Type') || '').split('/').pop()!
    if (!id) continue
    const way: string[] = []
    if (!away) for (const s of (to.startsWith('/') ? to.slice(1) : dir + to).split('/')) if (s === '..') way.pop(); else if (s && s !== '.') way.push(s)
    out.set(id, { to: away ? to : way.join('/'), out: away, type })
  }
  return out
}

// ----- colours -----

export type Rgb = [number, number, number]
export const hex = (s: string | undefined): Rgb | null => { const m = /^(?:#|[\da-f]{2}(?=[\da-f]{6}$))?([\da-f]{6})$/i.exec(s || ''); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as Rgb : null }
const light = (c: Rgb): number => { const f = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
export const contrast = (a: Rgb, b: Rgb): number => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
export const blend = (top: Rgb, under: Rgb, a: number): Rgb => top.map((v, i) => v * a + under[i] * (1 - a)) as Rgb
/** Hardly to be read. Well below what is asked of a page (4.5 and 3), so that a soft grey of good taste is let be. */
export const pale = (ink: Rgb, ground: Rgb, pt: number): boolean => contrast(ink, ground) < (pt >= 18 ? 1.7 : 2.2)

const hsl = (c: Rgb): [number, number, number] => { const [r, g, b] = c.map((v) => v / 255), x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n, l = (x + n) / 2; return [d ? (x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l] }
const rgb = (h: number, s: number, l: number): Rgb => { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h * 6) % 2) - 1)), m = l - c / 2; const p = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h * 6) % 6]; return p.map((v) => Math.round((v + m) * 255)) as Rgb }
export const tint = (c: Rgb, t: number): Rgb => { const [h, s, l] = hsl(c); return rgb(h, s, Math.max(0, Math.min(1, t < 0 ? l * (1 + t) : l + (1 - l) * t))) }
const NAMED: Record<string, string> = { white: 'FFFFFF', black: '000000', red: 'FF0000', gray: '808080', grey: '808080', lightGray: 'D3D3D3', yellow: 'FFFF00', blue: '0000FF', green: '008000' }

/** The colours of a theme by name. */
export function theme(z: Zip, part: string | undefined): Map<string, Rgb> {
  const out = new Map<string, Rgb>()
  for (const c of kid(tree(part ? z.text(part) : null), 'themeElements', 'clrScheme')?.k || []) {
    const v = hex(kid(c, 'srgbClr')?.a('val')) || hex(kid(c, 'sysClr')?.a('lastClr'))
    if (v) out.set(c.n, v)
  }
  return out
}
/** A colour as DrawingML writes it. Null: not to be known. */
export function drawn(fill: Node | undefined, scheme: (name: string) => Rgb | null): { c: Rgb; a: number } | null {
  const x = fill?.k[0]
  if (!x) return null
  let c = x.n === 'srgbClr' ? hex(x.a('val')) : x.n === 'schemeClr' ? scheme(x.a('val') || '') : x.n === 'sysClr' ? hex(x.a('lastClr')) : x.n === 'prstClr' ? hex(NAMED[x.a('val') || '']) : null
  if (!c) return null
  let a = 1
  const mod = (n: string): number | undefined => { const m = kid(x, n); return m ? num(m.a('val')) / 100_000 : undefined }
  const m = mod('lumMod'), o = mod('lumOff')
  if (m !== undefined || o !== undefined) { const [h, s, l] = hsl(c); c = rgb(h, s, Math.max(0, Math.min(1, l * (m ?? 1) + (o ?? 0)))) }
  const sh = mod('shade'), ti = mod('tint')
  if (sh !== undefined) c = c.map((v) => v * sh) as Rgb
  if (ti !== undefined) c = c.map((v) => 255 - (255 - v) * ti) as Rgb
  a = mod('alpha') ?? 1
  return { c, a }
}

// ----- how wide words run -----

/** Widths of Arial, in thousandths of the size, from the space on. */
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
const FACE: [RegExp, number][] = [[/narrow|condensed|compressed/i, 0.8], [/calibri|carlito|aptos narrow/i, 0.89], [/times|garamond|cambria math|minion/i, 0.88], [/cambria|georgia|palatino|book antiqua/i, 0.98], [/verdana|dejavu sans/i, 1.16], [/tahoma|trebuchet|segoe|open sans|lato|source sans/i, 0.96], [/courier|consolas|mono|menlo/i, 0]]
export function wide(s: string, pt: number, face = '', bold = false): number {
  const f = FACE.find(([r]) => r.test(face))?.[1] ?? 1
  if (!f) return s.length * pt * 0.58
  let w = 0
  for (const ch of s) { const c = ch.codePointAt(0)!; w += c < 127 && c >= 32 ? W[c - 32] : c > 0x2e80 ? 1000 : 556 }
  return (w / 1000) * pt * f * (bold ? 1.06 : 1)
}
/** How many lines words take in a width, broken between words. */
export function lines(s: string, room: number, pt: number, face?: string, bold?: boolean): { n: number; w: number } {
  let n = 0, most = 0
  for (const part of s.split('\n')) {
    let at = 0
    n++
    for (const word of part.split(/(?<=[\s-])/)) {
      const w = wide(word.trimEnd(), pt, face, bold), full = wide(word, pt, face, bold)
      if (at && at + w > room) { n++; at = 0 }
      if (w > room && room > 0) { n += Math.ceil(w / room) - 1; most = room; at = w % room; continue }
      most = Math.max(most, at + w)
      at += full
    }
  }
  return { n, w: most }
}

// ----- left over -----

const LEFT: RegExp[] = [
  /^\W*lorem ipsum|lorem ipsum dolor|dolor sit amet/i,
  /\bclick (?:here )?to (?:add|edit|insert)\b[^.\n]{0,30}|\b(?:titel|text|untertitel) hinzuf(?:ü|ue)gen\b|\b(?:titel|text)masterformat\b/i,
  /\[ ?(?:(?:your|ihr|ihre|company|client|customer|recipient|sender|signatory|placeholder)\b[^\][\n]{0,40}|(?:insert|enter|add|put|fill in|bitte|hier|please)\s[^\][\n]{2,40}|(?:first|last|full|vor|nach) ?names?\b[^\][\n]{0,20}|(?:organi[sz]ation|school|venue|event|team|topic|subject|reference|location|place|manager|supplier|contact|street|postcode|country|name|date|datum|title|titel|author|autor|address|adresse|e-?mail|phone|telefon|amount|betrag|city|ort|stadt|logo|image|picture|bild|chart|t\.?b\.?[dc]\.?|to ?do|xx+|firma|kunde|projekt|project|product|produkt|position|role|department|link|url|month|monat|year|jahr|number|nummer|price|preis|signature|unterschrift|day|time)(?: (?:here|name|of [a-z ]{2,20}|\w{1,12}))?) ?\]/i,
  /\[[^\][\n]{0,60}\b(?:to be (?:inserted|added|supplied|completed|provided)|(?:goes|comes) here|(?:noch )?einzuf(?:ü|ue)gen|wird erg(?:ä|ae)nzt)\b[^\][\n]{0,20}\]/i,
  // A field of a mail merge that was never merged.
  /«\p{L}\p{Ll}*(?:[_\d]*\p{Lu}\p{Ll}*)+\d*»|«\p{L}+(?:_\p{L}+)+»/u,
  // What a script was to fill in, and printed as it stands.
  /(?<![\/\w={$])\{[a-z_][\w.]*(?:\[[^\]{}]{1,20}\])?(?:![rsa])?:[^{}\s]{0,3}[.,]?\d?[dfgs%]\}|(?<![\/\w=.({\\$"'])\{[a-z]+(?:_[a-z\d]+)+\}(?![\/\w])|%\([a-z_]\w*\)[sd]|\bYOUR_[A-Z\d_]{2,}|\b(?:[A-Z]{3,}_)+(?:NAME|HERE|DATE|TITLE|TEXT|ADDRESS|AMOUNT)\b|\[object Object\]|(?<![\p{L}\p{N}])[€$£] ?(?:nan|None|undefined)\b/u,
  // Marks of plain text that were to become bold or a heading.
  /(?<![\p{L}\p{N}*])\*\*[\p{L}\p{N}][^*\n]{1,60}\*\*(?![\p{L}\p{N}*])|^#{2,4} \p{Lu}/u,
  /\{\{\s*[\p{L}_][\p{L}\p{N}_ .-]{0,40}\}\}|<<\s*[\p{L}_][\p{L}\p{N}_ -]{1,30}>>|\$\{[a-z_]\w{1,30}\}|<(?:name|date|company|your [a-z ]{2,20}|insert [a-z ]{2,30})>/iu,
  /\b(?:TODO|TBD|FIXME|TBC)\b/,
  // A date that nobody filled in. Behind the name of a field it only says how the date is to be written.
  /(?<=^\W*|(?<!format|as|e\.g\.|z\. ?b\.)[:,–-]\s*)(?:DD|TT)[./-]MM[./-](?:YYYY|JJJJ|YY)(?=\W*$)|(?<=^\W*|(?<!format|as)[:,–-]\s*)(?:MM\/DD\/YYYY|YYYY-MM-DD)(?=\W*$)/i,
  /(?<![\p{L}\p{N}])(?:[Xx]{2,3} ?(?:%|€|\$|EUR|USD|km|kg)|(?:€|\$|EUR|USD) ?[Xx]{1,}(?:[.,][Xx]+)*|[Xx]{1,3}[.,][Xx]{1,3} ?(?:%|€|\$|EUR|USD|million|m\b)?|X{3,}|xx\.xx\.(?:xxxx|20\d\d)|XX\/XX(?:\/X{2,4})?)(?![\p{L}\p{N}])/u,
  /\b(?:insert|add|enter|put|type|your) (?:your |the |a )?(?:text|title|name|logo|image|picture|chart|date|company|company name|content|description|caption|subtitle|quote)s? here\b|\b(?:placeholder|dummy) (?:text|title|image|for)\b|\bsample text\b|\bplatzhalter(?:text)?\b|\bhier (?:text|titel|name|datum|bild|logo) (?:einf(?:ü|ue)gen|eintragen)\b|\bright-click to update\b|\bupdate (?:this )?field to\b/i,
]
/** Names of what belongs there. One alone may be the head of a column; two in a row are a line nobody filled in. */
const PART = /^(?:(?:presenter|speaker|author|company|client|customer|first|last|full|your|ihr|contact)?(?:'s)? ?name|job title|position|role|department|company|organi[sz]ation|e-?mail(?: address)?|phone(?: number)?|date|location|venue|website|funktion|abteilung|firma|datum)$/i
const WHOLE = /^(?:nan|nat|undefined|null|your (?:name|title|company|logo|text)|company name|presenter(?:'s)? name|presentation title|title goes here|header text|first name last name|vorname nachname|ihr name|insert .{2,30})$/i
/** What was left over in these words, or ''. */
export function leftover(s: string, whole = false): string {
  for (const r of LEFT) {
    const m = r.exec(s)
    // Whoever writes about such marks means them.
    if (m && !(/^[{%*#]/.test(m[0]) && /\b(?:placeholders?|variables?|markdown|tags?|platzhalter|variablen?|code)\b/i.test(s))) return m[0].trim()
  }
  const line = s.trim(), parts = line.split(/\s*(?:[|·•\n]|\s[–—-]\s)\s*/)
  return whole && (WHOLE.test(line) || (parts.length > 1 && parts.length < 5 && /\bname$|title$/i.test(parts[0]) && parts.every((p) => PART.test(p)))) ? line : ''
}
/** Small print that may be small: a source, a note, a number. */
export const smallPrint = (s: string): boolean => /^\s*(?:[*†‡¹²³⁴⁵]{1,3} ?\S|\[\d{1,3}\]|\d{1,2} \p{Lu}|sources?\b|quellen?\b|notes?\b|anm|hinweis|©|\(c\)|copyright|confidential|vertraulich|page \d|seite \d|fig|abb|tab|photo|foto)/iu.test(s)
export const wordy = (s: string): number => (s.match(/[\p{L}\p{N}]/gu) || []).length

/** Names a new chart comes with, and nobody changed. */
export function chartLeft(chart: Node | null): string {
  const title = tidy([...all(kid(chart, 'chart', 'title'), 't')].map((x) => x.t).join(''))
  if (/^(chart title|diagrammtitel|axis title|achsentitel)$/i.test(title) || leftover(title, true)) return title
  for (const t of all(chart, 'title')) { const s = tidy([...all(t, 't')].map((x) => x.t).join('')); if (/^(axis title|achsentitel)$/i.test(s)) return s }
  const names = [...all(chart, 'ser')].map((s) => [...all(kid(s, 'tx'), 'v')].map((v) => v.t).join('').trim())
  const groups = [...all(chart, 'cat')].flatMap((c) => [...all(c, 'v')].map((v) => v.t.trim()))
  if (groups.length > 1 && groups.every((g) => /^(category|kategorie) \d$/i.test(g))) return groups[0]
  return names.length > 1 && names.every((n) => /^(series|datenreihe|reihe) ?\d$/i.test(n)) ? names[0] : ''
}

/** Whether the series of a chart hold anything. Null: it cannot be told from the chart alone. */
export function chartFull(chart: Node | null): boolean | null {
  const ser = [...all(chart, 'ser')]
  if (!chart) return null
  if (!ser.length) return false
  let known = false, zeros = 0
  for (const s of ser) {
    const v = kid(s, 'val') || kid(s, 'yVal')
    if (!v) continue
    const cache = kid(v, 'numRef', 'numCache') || kid(v, 'numLit') || kid(v, 'strRef', 'strCache')
    if (!cache) { if (kid(v, 'numRef', 'f')) known = true; continue }
    const has = kids(cache, 'pt').map((p) => (kid(p, 'v')?.t || '').trim()).filter(Boolean)
    // Of nothing but zeros no ring and no bar is drawn.
    if (has.some((v) => Number(v) !== 0)) return true
    zeros += has.length
  }
  if (zeros === 1) return true
  return known ? null : false
}
