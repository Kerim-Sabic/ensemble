// YAML properties (frontmatter) of one Markdown note, read and edited the way Obsidian's Properties show them.
// An edit rewrites only the lines of the property it changes, so comments, key order, quoting, the BOM, line
// endings and every other byte stay as they were. YAML this module does not model (nested maps, block scalars,
// anchors, tags, flow maps, duplicate keys, ambiguous words such as yes or 010) is read as 'unsupported' with its
// raw text, and is never written. Pure: no Node, no React, no IPC.

export type PropertyValue = string | number | boolean | string[] | null

export interface Property {
  name: string
  value: PropertyValue
  kind: 'text' | 'number' | 'date' | 'boolean' | 'list' | 'unsupported'
}

type Kind = Property['kind']

interface Line {
  text: string
  eol: string
}

/** One value scanned from the text after a colon, after a "- ", or at the start of a flow list. */
interface Scan {
  state: 'empty' | 'value' | 'bad'
  kind: Kind
  value: PropertyValue
  /** The value as written, without its comment. */
  raw: string
  /** What follows the value on its line (spaces and a comment), kept verbatim. */
  tail: string
  flow: boolean
}

interface Item {
  line: number
  indent: string
  text: string
  tail: string
  value: string
}

interface Entry {
  name: string
  line: number
  /** The key line up to and including its colon. */
  head: string
  tail: string
  kind: Kind
  value: PropertyValue
  /** The value as written: what an unsupported property shows. */
  raw: string
  flow: boolean
  items: Item[]
}

interface Doc {
  bom: string
  eol: string
  lines: Line[]
  /** Index of the opening '---' line, or -1 when there is no frontmatter. */
  open: number
  /** Index of the closing '---' line, or -1 when it is missing. */
  close: number
  entries: Entry[]
}

const BOM = '\uFEFF'
const FENCE = /^---[ \t]*$/
const CONTROL = /[\x00-\x08\x0a-\x1f\x7f-\x9f\u2028\u2029\uFEFF]/
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/
const INDICATOR_START = /^[&*!|>{[\]},#%@`'"]/
const AMBIGUOUS_WORD = /^(?:yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF|y|Y|n|N)$/
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:(?:[Tt]|[ \t]+)(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:[ \t]*(?:[Zz]|[+-]\d{1,2}(?::?\d{2})?))?)?$/
const ESCAPES = new Map<string, string>([
  ['0', '\0'], ['a', '\x07'], ['b', '\b'], ['t', '\t'], ['\t', '\t'], ['n', '\n'], ['v', '\v'], ['f', '\f'],
  ['r', '\r'], ['e', '\x1b'], [' ', ' '], ['"', '"'], ['/', '/'], ['\\', '\\'],
])

/** The properties of a note, in the order they are written. Empty when there is no closed frontmatter. */
export function readProperties(markdown: string): Property[] {
  const doc = parseDocument(markdown)
  if (doc.open < 0 || doc.close < 0) return []
  return doc.entries.map(toProperty)
}

/**
 * Sets one property and returns the new note text. Other lines are kept as they are. A new property goes at the end
 * of the frontmatter, and a note without frontmatter gets one. Throws, and returns nothing, when the edit cannot be
 * made safely: the property holds YAML this module does not model, its name is set twice, the frontmatter is not
 * closed, the name or value cannot be written, or the edit would change any other property.
 */
export function writeProperty(markdown: string, name: string, value: PropertyValue): string {
  if (!name || CONTROL.test(name) || LONE_SURROGATE.test(name)) throw new Error('Property name must be text without line breaks or control characters')
  checkValue(value)
  const doc = parseDocument(markdown)
  if (doc.open >= 0 && doc.close < 0) throw new Error('The frontmatter is not closed (no closing ---); nothing was written')
  const matches = doc.entries.filter((e) => e.name === name)
  if (matches.length > 1) throw new Error(`"${name}" is set more than once; nothing was written`)
  if (matches.length === 1 && matches[0].kind === 'unsupported') throw new Error(`"${name}" holds YAML this editor does not change; nothing was written`)

  const written: Property = { name, value: Array.isArray(value) ? [...value] : value, kind: kindOf(value) }
  const before = doc.entries.map(toProperty)
  const expected = matches.length ? before.map((p) => (p.name === name ? written : p)) : [...before, written]

  let result: string
  if (doc.open < 0) {
    const block = ['---', ...entryLines(name, value), '---'].map((l) => l + doc.eol).join('')
    result = doc.bom + block + markdown.slice(doc.bom.length)
  } else {
    const repl = new Map<number, string | null>()
    const after = new Map<number, string[]>()
    if (matches.length) editEntry(matches[0], value, repl, after)
    else after.set(doc.close - 1, entryLines(name, value))
    result = doc.bom + rebuild(doc.lines, repl, after, doc.eol).map((l) => l.text + l.eol).join('')
  }
  if (JSON.stringify(readProperties(result)) !== JSON.stringify(expected)) throw new Error('The edit would change other properties; nothing was written')
  return result
}

// ───────────── Reading ─────────────

function toProperty(e: Entry): Property {
  return { name: e.name, value: e.value, kind: e.kind }
}

function parseDocument(markdown: string): Doc {
  const bom = markdown.startsWith(BOM) ? BOM : ''
  const body = markdown.slice(bom.length)
  const lines = splitLines(body)
  const doc: Doc = { bom, eol: dominantEol(body), lines, open: -1, close: -1, entries: [] }
  if (lines.length === 0 || !FENCE.test(lines[0].text)) return doc
  doc.open = 0
  const close = lines.findIndex((l, i) => i > 0 && FENCE.test(l.text))
  if (close < 0) return doc
  doc.close = close
  doc.entries = parseEntries(lines, 1, close)
  return doc
}

function splitLines(body: string): Line[] {
  const lines: Line[] = []
  let start = 0
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\n') continue
    const crlf = i > start && body[i - 1] === '\r'
    lines.push({ text: body.slice(start, crlf ? i - 1 : i), eol: crlf ? '\r\n' : '\n' })
    start = i + 1
  }
  if (start < body.length) lines.push({ text: body.slice(start), eol: '' })
  return lines
}

function dominantEol(body: string): string {
  const i = body.indexOf('\n')
  return i > 0 && body[i - 1] === '\r' ? '\r\n' : '\n'
}

function isGap(text: string): boolean {
  return /^[ \t]*(?:#|$)/.test(text)
}

function parseEntries(lines: Line[], from: number, to: number): Entry[] {
  const entries: Entry[] = []
  let i = from
  while (i < to) {
    const text = lines[i].text
    const key = isGap(text) || /^[ \t]/.test(text) ? null : parseKey(text)
    if (!key) {
      i++
      continue
    }
    // The property's own lines: indented ones, and "- " items at column 0, which YAML allows under a key.
    let last = i
    for (let j = i + 1; j < to; j++) {
      const u = lines[j].text
      if (isGap(u)) continue
      if (!/^[ \t]/.test(u) && !/^-(?:[ \t]|$)/.test(u)) break
      last = j
    }
    entries.push(buildEntry(lines, i, key, last))
    i = last + 1
  }
  return markDuplicates(entries)
}

function buildEntry(lines: Line[], i: number, key: { name: string; colon: number }, last: number): Entry {
  const text = lines[i].text
  const first = scanValue(text.slice(key.colon + 1))
  const content: number[] = []
  for (let k = i + 1; k <= last; k++) if (!isGap(lines[k].text)) content.push(k)
  const raw = [first.raw, ...content.map((k) => lines[k].text.trim())].filter((s) => s !== '').join('\n')
  const base: Entry = { name: key.name, line: i, head: text.slice(0, key.colon + 1), tail: first.tail, kind: 'unsupported', value: raw, raw, flow: false, items: [] }
  if (first.state === 'bad' || (first.state === 'value' && content.length > 0)) return base
  if (first.state === 'value') return { ...base, kind: first.kind, value: first.value, flow: first.flow }
  if (content.length === 0) return { ...base, kind: 'text', value: null }
  const items = parseItems(lines, content)
  if (!items) return base
  return { ...base, kind: 'list', value: items.map((it) => it.value), items }
}

function parseItems(lines: Line[], content: number[]): Item[] | null {
  const items: Item[] = []
  for (const k of content) {
    const m = /^([ \t]*)-(?:[ \t]+(.*))?$/.exec(lines[k].text)
    if (!m) return null
    const s = scanValue(m[2] || '')
    if (s.state !== 'value' || typeof s.value !== 'string') return null
    items.push({ line: k, indent: m[1], text: lines[k].text, tail: s.tail, value: s.value })
  }
  return items
}

function markDuplicates(entries: Entry[]): Entry[] {
  const counts = new Map<string, number>()
  for (const e of entries) counts.set(e.name, (counts.get(e.name) ?? 0) + 1)
  return entries.map((e): Entry => ((counts.get(e.name) ?? 0) > 1 ? { ...e, kind: 'unsupported', value: e.raw, flow: false, items: [] } : e))
}

/** A key on a column-0 line: plain ("name: value") or quoted ("\"my name\": value"). */
function parseKey(text: string): { name: string; colon: number } | null {
  if (text.charAt(0) === '"' || text.charAt(0) === "'") {
    const q = scanQuoted(text, 0)
    if (!q) return null
    const colon = skipBlank(text, q.end)
    const after = text.charAt(colon + 1)
    if (text.charAt(colon) !== ':' || !(colon + 1 === text.length || after === ' ' || after === '\t')) return null
    return { name: q.value, colon }
  }
  const m = /:(?=[ \t]|$)/.exec(text)
  if (!m) return null
  const name = text.slice(0, m.index).trimEnd()
  if (!name || /\s#/.test(name) || badStart(name)) return null
  return { name, colon: m.index }
}

function badStart(raw: string): boolean {
  return INDICATOR_START.test(raw) || /^[?:]/.test(raw) || /^-(?:\s|$)/.test(raw)
}

function skipBlank(s: string, i: number): number {
  let p = i
  while (s.charAt(p) === ' ' || s.charAt(p) === '\t') p++
  return p
}

function restOk(rest: string): boolean {
  if (rest === '') return true
  if (!/^[ \t]/.test(rest)) return false
  const t = rest.trimStart()
  return t === '' || t.startsWith('#')
}

function bad(body: string): Scan {
  const raw = body.trim()
  return { state: 'bad', kind: 'unsupported', value: raw, raw, tail: '', flow: false }
}

/** The value that follows a key, a "- " or a flow list's "[". */
function scanValue(body: string): Scan {
  const p = skipBlank(body, 0)
  if (p >= body.length || body.charAt(p) === '#') return { state: 'empty', kind: 'text', value: null, raw: '', tail: body.slice(p), flow: false }
  const c = body.charAt(p)
  if (c === '[') return scanFlow(body, p)
  if (c === '"' || c === "'") {
    const q = scanQuoted(body, p)
    if (!q || !restOk(body.slice(q.end))) return bad(body)
    return { state: 'value', kind: 'text', value: q.value, raw: body.slice(p, q.end), tail: body.slice(q.end), flow: false }
  }
  const comment = /[ \t]#/.exec(body.slice(p))
  const raw = body.slice(p, comment ? p + comment.index : body.length).replace(/[ \t]+$/, '')
  const cls = classifyPlain(raw)
  if (!cls) return bad(body)
  return { state: 'value', kind: cls.kind, value: cls.value, raw, tail: body.slice(p + raw.length), flow: false }
}

/** A flow list on one line: [a, "b, c"]. Items must be text. */
function scanFlow(body: string, start: number): Scan {
  const items: string[] = []
  let q = start + 1
  for (;;) {
    q = skipBlank(body, q)
    if (q >= body.length) return bad(body)
    if (body.charAt(q) === ']') {
      q++
      break
    }
    let item: string
    if (body.charAt(q) === '"' || body.charAt(q) === "'") {
      const s = scanQuoted(body, q)
      if (!s) return bad(body)
      item = s.value
      q = s.end
    } else {
      let e = q
      while (e < body.length && !'[]{},'.includes(body.charAt(e))) e++
      const raw = body.slice(q, e).replace(/[ \t]+$/, '')
      const cls = classifyPlain(raw)
      if (!cls || typeof cls.value !== 'string') return bad(body)
      item = raw
      q = e
    }
    items.push(item)
    q = skipBlank(body, q)
    if (body.charAt(q) === ',') {
      q++
      continue
    }
    if (body.charAt(q) === ']') {
      q++
      break
    }
    return bad(body)
  }
  const rest = body.slice(q)
  if (!restOk(rest)) return bad(body)
  return { state: 'value', kind: 'list', value: items, raw: body.slice(start, q), tail: rest, flow: true }
}

/** A quoted scalar starting at `start`: double quotes with escapes, or single quotes with ''. Null when unterminated. */
function scanQuoted(s: string, start: number): { value: string; end: number } | null {
  let out = ''
  let i = start + 1
  if (s.charAt(start) === "'") {
    while (i < s.length) {
      if (s.charAt(i) === "'") {
        if (s.charAt(i + 1) === "'") {
          out += "'"
          i += 2
          continue
        }
        return { value: out, end: i + 1 }
      }
      out += s.charAt(i)
      i++
    }
    return null
  }
  while (i < s.length) {
    const ch = s.charAt(i)
    if (ch === '"') return { value: out, end: i + 1 }
    if (ch !== '\\') {
      out += ch
      i++
      continue
    }
    const esc = s.charAt(i + 1)
    const simple = ESCAPES.get(esc)
    if (simple !== undefined) {
      out += simple
      i += 2
      continue
    }
    const width = esc === 'x' ? 2 : esc === 'u' ? 4 : esc === 'U' ? 8 : 0
    if (!width) return null
    const digits = s.slice(i + 2, i + 2 + width)
    if (digits.length !== width || !/^[0-9a-fA-F]+$/.test(digits)) return null
    const code = parseInt(digits, 16)
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null
    out += String.fromCodePoint(code)
    i += 2 + width
  }
  return null
}

/**
 * What a plain (unquoted) scalar means. Null when YAML could read it more than one way, or it is not a plain scalar
 * at all, so the property is shown but not edited. Quoted text is never classified here: it is always text.
 */
function classifyPlain(raw: string): { kind: Kind; value: PropertyValue } | null {
  if (raw === '' || raw !== raw.trim() || CONTROL.test(raw) || INDICATOR_START.test(raw) || badStart(raw)) return null
  if (/:[ \t]|:$/.test(raw) || /\s#/.test(raw)) return null
  if (/^(?:null|Null|NULL|~)$/.test(raw)) return { kind: 'text', value: null }
  if (/^(?:true|True|TRUE)$/.test(raw)) return { kind: 'boolean', value: true }
  if (/^(?:false|False|FALSE)$/.test(raw)) return { kind: 'boolean', value: false }
  if (AMBIGUOUS_WORD.test(raw) || /^[-+]?0\d/.test(raw) || /^[-+]?0[xob][0-9a-f_]+$/i.test(raw) || /^[-+]?\.(?:inf|nan)$/i.test(raw)) return null
  if (raw.includes('_') && /^[-+]?[\d_.]+(?:[eE][-+]?[\d_]+)?$/.test(raw)) return null
  if (/^[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?$/.test(raw)) {
    const n = Number(raw)
    return Number.isFinite(n) ? { kind: 'number', value: n } : null
  }
  const d = DATE.exec(raw)
  if (d && validDate(Number(d[1]), Number(d[2]), Number(d[3]))) return { kind: 'date', value: raw }
  return { kind: 'text', value: raw }
}

function validDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}

// ───────────── Writing ─────────────

function checkValue(value: PropertyValue): void {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Numbers must be finite; nothing was written')
  if (typeof value === 'string' && LONE_SURROGATE.test(value)) throw new Error('Text contains a broken character; nothing was written')
  if (Array.isArray(value) && value.some((item) => typeof item !== 'string' || LONE_SURROGATE.test(item))) throw new Error('A list takes text items only; nothing was written')
}

function kindOf(value: PropertyValue): Kind {
  if (Array.isArray(value)) return 'list'
  if (value === null) return 'text'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  return classifyPlain(value)?.kind === 'date' ? 'date' : 'text'
}

function sameValue(a: PropertyValue, b: PropertyValue): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function scalarText(value: string | number | boolean): string {
  return typeof value === 'string' ? formatScalar(value, false) : String(value)
}

/** The text of a value as YAML must read it back: plain when that is unambiguous, otherwise double-quoted. */
function formatScalar(s: string, flow: boolean): string {
  if (LONE_SURROGATE.test(s)) throw new Error('Text contains a broken character; nothing was written')
  const cls = classifyPlain(s)
  const plain = cls !== null && cls.value !== null && typeof cls.value === 'string' && !s.includes('\t') && !(flow && /[[\]{},]/.test(s))
  return plain ? s : quote(s)
}

function quote(s: string): string {
  return JSON.stringify(s).replace(/[\x7f-\x9f\u2028\u2029\uFEFF]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'))
}

function flowText(items: string[]): string {
  return '[' + items.map((s) => formatScalar(s, true)).join(', ') + ']'
}

/** A line's text: the head, then the value (when there is one), then the kept tail. */
function withValue(head: string, text: string | null, tail: string): string {
  return head + (text ? ' ' + text : '') + fixTail(tail)
}

function fixTail(tail: string): string {
  return tail === '' || /^[ \t]/.test(tail) ? tail : ' ' + tail
}

/** A property name: plain when it reads back as the same name, otherwise double-quoted. Names are never typed, so 'n' or 'null' stay plain. */
function formatKey(name: string): string {
  if (LONE_SURROGATE.test(name)) throw new Error('Property name contains a broken character; nothing was written')
  const plain = name === name.trim() && !name.includes('\t') && !CONTROL.test(name) && !badStart(name) && !/:[ \t]|:$/.test(name) && !/\s#/.test(name)
  return plain ? name : quote(name)
}

function entryLines(name: string, value: PropertyValue): string[] {
  const key = formatKey(name) + ':'
  if (Array.isArray(value)) return value.length ? [key, ...value.map((item) => '  - ' + formatScalar(item, false))] : [key + ' []']
  return [withValue(key, value === null ? null : scalarText(value), '')]
}

/** Rewrites the lines of an existing property so that it holds `value`. */
function editEntry(e: Entry, value: PropertyValue, repl: Map<number, string | null>, after: Map<number, string[]>): void {
  if (sameValue(e.value, value)) return
  if (Array.isArray(value) && value.length === 0) {
    repl.set(e.line, withValue(e.head, '[]', e.tail))
    for (const it of e.items) repl.set(it.line, null)
    return
  }
  if (Array.isArray(value) && e.flow) {
    repl.set(e.line, withValue(e.head, flowText(value), e.tail))
    return
  }
  if (Array.isArray(value)) {
    const indent = e.items.length ? e.items[0].indent : '  '
    // Unchanged items keep their own text (quotes, comment); the others are rewritten in place. Comment lines between items stay.
    const texts = value.map((item, i) => {
      const old = i < e.items.length ? e.items[i] : null
      if (old && old.value === item) return old.text
      return indent + '- ' + formatScalar(item, false) + fixTail(old ? old.tail : '')
    })
    e.items.forEach((it, i) => repl.set(it.line, i < texts.length ? texts[i] : null))
    if (texts.length > e.items.length) after.set(e.items.length ? e.items[e.items.length - 1].line : e.line, texts.slice(e.items.length))
    repl.set(e.line, withValue(e.head, null, e.tail))
    return
  }
  for (const it of e.items) repl.set(it.line, null)
  repl.set(e.line, withValue(e.head, value === null ? null : scalarText(value), e.tail))
}

/** The lines of the note with the given edits applied; an edit to a line keeps that line's own line ending. */
function rebuild(lines: Line[], repl: Map<number, string | null>, after: Map<number, string[]>, eol: string): Line[] {
  const out: Line[] = []
  lines.forEach((line, i) => {
    const text = repl.has(i) ? repl.get(i) : line.text
    if (text !== null && text !== undefined) out.push({ text, eol: line.eol })
    for (const extra of after.get(i) ?? []) out.push({ text: extra, eol })
  })
  return out
}
