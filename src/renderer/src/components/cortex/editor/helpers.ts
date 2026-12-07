// Pure helpers for the Cortex editor: Obsidian syntax parsing and small text edits.
// No DOM and no CodeMirror here, so scripts/checks/cortexeditor.ts can run them in node.

// ───────────── wikilinks ─────────────

export interface Wikilink {
  /** The note or file the link points at, without heading or block: "Note" in [[Note#Part|shown]]. */
  target: string
  /** The heading after '#', if any. */
  heading?: string
  /** The block id after '#^', if any. */
  block?: string
  /** The text after '|', if any. */
  alias?: string
  /** True for ![[...]] (an embed). */
  embed: boolean
  /** What a reader sees: the alias, else "Note › Heading", else the target. */
  display: string
}

/** Parses "[[Note#Heading|alias]]" or "![[pic.png|300]]". Returns null for anything else. */
export function parseWikilink(raw: string): Wikilink | null {
  const m = /^(!?)\[\[([^\[\]\n]*)\]\]$/.exec(raw)
  if (!m) return null
  const embed = m[1] === '!'
  const inner = m[2]
  const bar = inner.indexOf('|')
  const ref = (bar >= 0 ? inner.slice(0, bar) : inner).trim()
  const alias = bar >= 0 ? inner.slice(bar + 1).trim() : undefined
  let target = ref
  let heading: string | undefined
  let block: string | undefined
  const hash = ref.indexOf('#')
  if (hash >= 0) {
    target = ref.slice(0, hash).trim()
    const rest = ref.slice(hash + 1).trim()
    if (rest.startsWith('^')) block = rest.slice(1)
    else if (rest) heading = rest
  }
  if (!target && !heading && !block) return null
  const where = heading ?? (block ? `^${block}` : '')
  const display = alias || (target && where ? `${target} › ${where}` : target || where)
  return { target, heading, block, alias: alias || undefined, embed, display }
}

// ───────────── embeds ─────────────

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i
const HAS_EXT = /\.[A-Za-z][A-Za-z0-9]{0,7}$/

export type EmbedKind = 'image' | 'note' | 'file'

/** What an embed points at: a picture, another note (no extension or .md), or some other file. */
export function embedKind(ref: string): EmbedKind {
  const clean = ref.split(/[?#]/)[0].trim()
  if (IMAGE.test(clean)) return 'image'
  if (!HAS_EXT.test(clean) || /\.md$/i.test(clean)) return 'note'
  return 'file'
}

/** The width an Obsidian image embed asks for: ![[pic.png|300]] or |300x200. */
export function embedWidth(alias: string | undefined): number | undefined {
  const m = alias ? /^(\d{1,4})(?:x\d{1,4})?$/.exec(alias.trim()) : null
  return m ? Number(m[1]) : undefined
}

/** The last path segment of a reference, for a chip label. */
export function fileName(ref: string): string {
  const clean = ref.split(/[?#]/)[0]
  let name = clean.split(/[\\/]/).filter(Boolean).pop() || clean
  try {
    name = decodeURIComponent(name)
  } catch {
    // keep the raw name
  }
  return name
}

export function isExternalUrl(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url.trim())
}

// ───────────── callouts ─────────────

export type CalloutTone = 'note' | 'warn' | 'bad' | 'ok'

export interface Callout {
  type: string
  title: string
  fold: '+' | '-' | null
  tone: CalloutTone
}

const TONES: Record<string, CalloutTone> = {
  warning: 'warn', caution: 'warn', attention: 'warn',
  danger: 'bad', error: 'bad', bug: 'bad', failure: 'bad', fail: 'bad', missing: 'bad',
  success: 'ok', tip: 'ok', hint: 'ok', important: 'ok', check: 'ok', done: 'ok',
}

export function calloutTone(type: string): CalloutTone {
  return TONES[type.toLowerCase()] ?? 'note'
}

/** Parses a callout's first line: "> [!warning]- Title". */
export function parseCallout(line: string): Callout | null {
  const m = /^\s{0,3}>\s?\[!([^\]\s]+)\]([+-]?)(?:\s+(.*))?$/.exec(line)
  if (!m) return null
  const type = m[1].toLowerCase()
  const title = (m[3] ?? '').trim() || type.charAt(0).toUpperCase() + type.slice(1)
  return { type, title, fold: (m[2] || null) as Callout['fold'], tone: calloutTone(type) }
}

/** Where the header markup of a callout line ends ("> [!note]+ " → index of the title). */
export function calloutHeaderEnd(line: string): number {
  const m = /^\s{0,3}>\s?\[![^\]\s]+\][+-]?\s*/.exec(line)
  return m ? m[0].length : -1
}

// ───────────── frontmatter ─────────────

export interface FrontmatterRange {
  /** Always 0. */
  from: number
  /** End of the closing '---' line (before its line break). */
  to: number
  /** Where the YAML text starts and ends (between the two marker lines). */
  yamlFrom: number
  yamlTo: number
}

/** Finds YAML frontmatter at the very top: '---' on line 1 and a closing '---' line. Scans at most `limit` characters. */
export function frontmatterRange(text: string, limit = 64_000): FrontmatterRange | null {
  const first = /^---[ \t]*\r?\n/.exec(text)
  if (!first) return null
  const yamlFrom = first[0].length
  const end = Math.min(text.length, limit)
  let pos = yamlFrom
  while (pos <= end) {
    let nl = text.indexOf('\n', pos)
    if (nl < 0) nl = text.length
    const line = text.slice(pos, nl).replace(/\r$/, '')
    if (/^---[ \t]*$/.test(line)) {
      const lineEnd = text[nl - 1] === '\r' && nl > pos ? nl - 1 : nl
      let yamlTo = Math.max(yamlFrom, pos - 1)
      if (yamlTo > yamlFrom && text[yamlTo - 1] === '\r') yamlTo--
      return { from: 0, to: lineEnd, yamlFrom, yamlTo }
    }
    if (nl >= text.length) break
    pos = nl + 1
  }
  return null
}

export interface Property {
  key: string
  value: string
}

function unquote(v: string): string {
  const t = v.trim()
  if ((t.startsWith('"') && t.endsWith('"') && t.length >= 2) || (t.startsWith("'") && t.endsWith("'") && t.length >= 2)) return t.slice(1, -1)
  return t
}

/** A forgiving read of flat YAML: "key: value", "key: [a, b]" and "key:\n  - a\n  - b". Nested maps show as their first line. */
export function frontmatterEntries(yaml: string): Property[] {
  const out: Property[] = []
  const lines = yaml.split(/\r?\n/).map((l) => l.replace(/\r$/, ''))
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const m = /^([^\s#:][^:]*?):(?:\s+(.*))?$/.exec(line)
    if (!m) continue
    const key = m[1].trim()
    let value = (m[2] ?? '').trim()
    if (value.startsWith('#')) value = ''
    if (!value) {
      const items: string[] = []
      while (i + 1 < lines.length && /^\s+-\s*/.test(lines[i + 1])) {
        items.push(unquote(lines[i + 1].replace(/^\s+-\s*/, '')))
        i++
      }
      value = items.filter(Boolean).join(', ')
    } else if (value.startsWith('[') && value.endsWith(']')) {
      value = value
        .slice(1, -1)
        .split(',')
        .map(unquote)
        .filter(Boolean)
        .join(', ')
    } else if (value === '|' || value === '>' || value === '|-' || value === '>-') {
      const body: string[] = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) body.push(lines[++i].trim())
      value = body.join(' ')
    } else {
      value = unquote(value.replace(/\s+#.*$/, ''))
    }
    value = value.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    out.push({ key, value })
  }
  return out
}

/** "created_at" → "Created at". */
export function prettyKey(key: string): string {
  const k = key.replace(/[_-]+/g, ' ').trim()
  return k.charAt(0).toUpperCase() + k.slice(1)
}

// ───────────── task checkboxes ─────────────

export interface TextEdit {
  from: number
  to: number
  insert: string
}

const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])\s+\[)(.)(\])/

/** The edit that ticks or unticks the task on this line ("- [ ]" ↔ "- [x]"), offsets within the line. */
export function toggleTask(line: string): TextEdit | null {
  const m = TASK.exec(line)
  if (!m) return null
  const at = m[1].length
  return { from: at, to: at + 1, insert: m[2] === ' ' ? 'x' : ' ' }
}

/** Whether the task on this line is ticked: null when the line holds no task. */
export function taskDone(line: string): boolean | null {
  const m = TASK.exec(line)
  return m ? m[2] !== ' ' : null
}

// ───────────── [[ autocomplete ─────────────

/** The open "[[query" the caret is in on this line, or null. `start` is the index of "[[". */
export function wikiQueryAt(line: string, caret: number): { start: number; query: string } | null {
  if (caret < 2 || caret > line.length) return null
  const before = line.slice(0, caret)
  const start = before.lastIndexOf('[[')
  if (start < 0) return null
  const query = before.slice(start + 2)
  if (/[\]\[|#^\n]/.test(query) || query.length > 120) return null
  // A link that is already closed before the caret is not open.
  if (before.lastIndexOf(']]') > start) return null
  return { start, query }
}

/** Where the inserted link replaces up to: past a "]]" that already follows the caret. */
export function wikiInsertEnd(line: string, caret: number): number {
  const after = line.slice(caret)
  const m = /^[^\[\]\n|#]*\]\]/.exec(after)
  return m ? caret + m[0].length : caret
}

/** Spans of `text` that match the words of `query`, case-insensitive, merged and sorted. */
export function matchSpans(text: string, query: string): [number, number][] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const lower = text.toLowerCase()
  const spans: [number, number][] = []
  const whole = lower.indexOf(q)
  if (whole >= 0) spans.push([whole, whole + q.length])
  else
    for (const word of q.split(/\s+/)) {
      const at = lower.indexOf(word)
      if (at >= 0) spans.push([at, at + word.length])
    }
  spans.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
    else merged.push([s[0], s[1]])
  }
  return merged
}

// ───────────── bold / italic toggle ─────────────

export interface MarkToggle {
  from: number
  to: number
  insert: string
  /** The new selection, in the text after the edit. */
  selFrom: number
  selTo: number
}

function starsBefore(text: string, at: number): number {
  let n = 0
  while (at - n - 1 >= 0 && text[at - n - 1] === '*') n++
  return n
}
function starsAfter(text: string, at: number): number {
  let n = 0
  while (at + n < text.length && text[at + n] === '*') n++
  return n
}

/** Toggles "**" (bold) or "*" (italic) around text[from, to): removes marks right around or inside the selection, else wraps it. */
export function toggleMark(text: string, from: number, to: number, mark: '**' | '*'): MarkToggle {
  const len = mark.length
  const has = (n: number): boolean => (len === 2 ? n >= 2 : n % 2 === 1)
  const outB = starsBefore(text, from)
  const outA = starsAfter(text, to)
  if (has(outB) && has(outA)) {
    const inner = text.slice(from, to)
    return { from: from - len, to: to + len, insert: inner, selFrom: from - len, selTo: to - len }
  }
  const sel = text.slice(from, to)
  if (sel.length >= len * 2) {
    const inB = starsAfter(sel, 0)
    const inA = starsBefore(sel, sel.length)
    if (inB < sel.length && has(inB) && has(inA)) {
      const inner = sel.slice(len, sel.length - len)
      return { from, to, insert: inner, selFrom: from, selTo: from + inner.length }
    }
  }
  return { from, to, insert: mark + sel + mark, selFrom: from + len, selTo: to + len }
}

// ───────────── tables ─────────────

/** The cells of one table row: [from, to) of the text between pipes, and where each pipe is. Escaped pipes and pipes in `code` do not split. */
export function tableCells(line: string): { cells: [number, number][]; pipes: number[] } {
  const pipes: number[] = []
  let code = 0
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '`') {
      let n = 1
      while (line[i + n] === '`') n++
      if (code === 0) code = n
      else if (code === n) code = 0
      i += n - 1
      continue
    }
    if (ch === '|' && code === 0) pipes.push(i)
  }
  const cells: [number, number][] = []
  let start = 0
  for (const p of pipes) {
    cells.push([start, p])
    start = p + 1
  }
  cells.push([start, line.length])
  return { cells, pipes }
}

const codepoints = (s: string): number => {
  let n = 0
  for (const _ of s) n++
  return n
}

export interface TablePad {
  /** Index of the row in the input. */
  row: number
  /** Offset within the row: the pipe the padding goes before. */
  at: number
  /** Characters of padding. */
  width: number
  /** The delimiter row pads with dashes, the others with spaces. */
  dash: boolean
}

/** Padding that lines up the pipes of a Markdown table drawn in a monospace font, without changing the text. */
export function tablePads(rows: string[]): TablePad[] {
  const parsed = rows.map((r) => tableCells(r))
  const widths: number[] = []
  parsed.forEach((p, ri) => {
    p.pipes.forEach((_, ci) => {
      const [a, b] = p.cells[ci]
      const w = codepoints(rows[ri].slice(a, b))
      widths[ci] = Math.max(widths[ci] ?? 0, w)
    })
  })
  const pads: TablePad[] = []
  parsed.forEach((p, ri) => {
    const dash = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(rows[ri])
    p.pipes.forEach((pipe, ci) => {
      const [a, b] = p.cells[ci]
      const w = widths[ci] - codepoints(rows[ri].slice(a, b))
      if (w > 0 && !(ci === 0 && b === a && rows[ri].slice(0, pipe).trim() === '')) pads.push({ row: ri, at: pipe, width: w, dash })
    })
  })
  return pads
}

// ───────────── small things ─────────────

/** Whether a line is a list item (so Tab indents it). */
export function isListLine(line: string): boolean {
  return /^\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])(\s|$)/.test(line)
}

/** The smallest single edit that turns `a` into `b` (so the cursor maps through an outside change). */
export function minimalEdit(a: string, b: string): TextEdit | null {
  if (a === b) return null
  let start = 0
  const max = Math.min(a.length, b.length)
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--
    endB--
  }
  return { from: start, to: endA, insert: b.slice(start, endB) }
}
