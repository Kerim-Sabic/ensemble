// Reads one Markdown note into the parts the index stores: frontmatter properties,
// heading chunks, and links. Pure functions, no I/O.

export interface Chunk {
  /** Position in the note, from 0. */
  ord: number
  /** Heading path, e.g. "Results > Latency". Empty for text before the first heading. */
  heading: string
  /** 1-based line where the chunk starts in the file. */
  line: number
  text: string
}

export interface RawLink {
  /** Target as written, without heading and alias, slashes normalised. */
  target: string
  heading?: string
  embed: boolean
  /** 1-based line in the file. */
  line: number
}

export interface ParsedNote {
  title: string
  aliases: string[]
  props: Record<string, string | string[]>
  type?: string
  status?: string
  updated?: string
  /** Every heading in the note, in order. */
  headings: string[]
  chunks: Chunk[]
  links: RawLink[]
  /** Number of lines in the file. */
  lines: number
  /** The note's text without frontmatter. */
  body: string
}

/** A chunk is cut when it grows past this many characters. */
export const CHUNK_MAX = 1600
/** A section shorter than this is joined to what follows under the same parent, when that fits. */
const CHUNK_MIN = 200

export const normPath = (p: string): string =>
  p
    .replace(/\\/g, '/')
    .replace(/^\.?\/+/, '')
    .replace(/\/+$/, '')
export const noExt = (p: string): string => p.replace(/\.md$/i, '')
export const baseOf = (p: string): string => noExt(p.slice(p.lastIndexOf('/') + 1))

const unquote = (s: string): string => s.trim().replace(/^(["'])(.*)\1$/, '$2')

/** A small YAML subset, the one Obsidian properties use: scalars, block lists and inline lists. */
export function frontmatter(text: string): { fields: Record<string, string | string[]>; endLine: number } {
  const fields: Record<string, string | string[]> = {}
  if (!text.startsWith('---')) return { fields, endLine: 0 }
  const lines = text.split(/\r?\n/)
  if (lines[0].trim() !== '---') return { fields, endLine: 0 }
  let close = -1
  for (let i = 1; i < lines.length; i++) {
    if (/^(---|\.\.\.)\s*$/.test(lines[i])) {
      close = i
      break
    }
  }
  if (close < 0) return { fields, endLine: 0 }
  let key = ''
  for (let i = 1; i < close; i++) {
    const raw = lines[i]
    const item = /^\s+-\s+(.*)$/.exec(raw) || (key ? /^-\s+(.*)$/.exec(raw) : null)
    if (item && key) {
      const list = Array.isArray(fields[key]) ? (fields[key] as string[]) : []
      list.push(unquote(item[1]))
      fields[key] = list
      continue
    }
    const kv = /^([A-Za-z_][\w -]*):\s*(.*)$/.exec(raw)
    if (!kv) continue
    key = kv[1].trim().toLowerCase()
    const v = kv[2].trim()
    if (!v) fields[key] = []
    else if (v.startsWith('[') && v.endsWith(']') && !v.startsWith('[['))
      fields[key] = v
        .slice(1, -1)
        .split(',')
        .map((s) => unquote(s))
        .filter(Boolean)
    else fields[key] = unquote(v)
  }
  return { fields, endLine: close + 1 }
}

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v) || undefined
const many = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : [])

const WIKILINK = /(!?)\[\[([^\]|#\n]*)(#[^\]|\n]*)?(?:\\?\|[^\]\n]*)?\]\]/g
const MDLINK = /(!?)\[[^\]\n]*\]\(\s*<?([^)\s>]+?)>?(?:\s+"[^"]*")?\s*\)/g

function linksIn(line: string, lineNo: number, out: RawLink[]): void {
  for (const m of line.matchAll(WIKILINK)) {
    const target = normPath(m[2].trim())
    const heading = m[3] ? m[3].slice(1).trim() : undefined
    // [[#Heading]] points inside the same note: not a link between notes.
    if (!target) continue
    out.push({ target, heading: heading || undefined, embed: m[1] === '!', line: lineNo })
  }
  for (const m of line.matchAll(MDLINK)) {
    let href = m[2]
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//')) continue
    let heading: string | undefined
    const hash = href.indexOf('#')
    if (hash >= 0) {
      heading = href.slice(hash + 1)
      href = href.slice(0, hash)
    }
    try {
      href = decodeURIComponent(href)
    } catch {
      /* keep as written */
    }
    const dotted = /^\.\.?\//.test(href)
    const target = dotted ? href.replace(/\\/g, '/') : normPath(href)
    if (!target) continue
    out.push({ target, heading: heading || undefined, embed: m[1] === '!', line: lineNo })
  }
}

interface Section {
  path: string[]
  level: number
  line: number
  lines: string[]
}

/** Cuts a long run of lines into pieces under max characters, at blank lines when it can. */
function pack(lines: string[], firstLine: number, max: number): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = []
  let cur: string[] = []
  let curLen = 0
  let curLine = firstLine
  const flush = (): void => {
    const text = cur.join('\n').trim()
    if (text) out.push({ line: curLine, text })
    cur = []
    curLen = 0
  }
  // Paragraphs: runs of lines separated by blank lines. Fenced code stays whole when it fits.
  let para: string[] = []
  let paraLine = firstLine
  let inFence = false
  const paras: { line: number; lines: string[] }[] = []
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) inFence = !inFence
    if (!l.trim() && !inFence) {
      if (para.length) paras.push({ line: paraLine, lines: para })
      para = []
      return
    }
    if (!para.length) paraLine = firstLine + i
    para.push(l)
  })
  if (para.length) paras.push({ line: paraLine, lines: para })

  for (const p of paras) {
    const len = p.lines.reduce((n, l) => n + l.length + 1, 0)
    if (len > max) {
      // One oversized paragraph (a transcript, a table, a long list): cut at lines, then at spaces.
      flush()
      let buf: string[] = []
      let bufLen = 0
      let bufLine = p.line
      p.lines.forEach((l, i) => {
        let rest = l
        while (rest.length > max) {
          if (buf.length) {
            out.push({ line: bufLine, text: buf.join('\n').trim() })
            buf = []
            bufLen = 0
          }
          let cut = rest.lastIndexOf(' ', max)
          if (cut < max * 0.5) cut = max
          out.push({ line: p.line + i, text: rest.slice(0, cut).trim() })
          rest = rest.slice(cut)
          bufLine = p.line + i
        }
        if (bufLen + rest.length + 1 > max && buf.length) {
          out.push({ line: bufLine, text: buf.join('\n').trim() })
          buf = []
          bufLen = 0
        }
        if (!buf.length) bufLine = p.line + i
        buf.push(rest)
        bufLen += rest.length + 1
      })
      if (buf.length && buf.join('').trim()) out.push({ line: bufLine, text: buf.join('\n').trim() })
      continue
    }
    if (curLen + len > max && cur.length) flush()
    if (!cur.length) curLine = p.line
    else cur.push('')
    cur.push(...p.lines)
    curLen += len + 1
  }
  flush()
  return out.filter((c) => c.text)
}

export function parseNote(rel: string, raw: string): ParsedNote {
  const text = raw.replace(/^﻿/, '')
  const fm = frontmatter(text)
  const all = text.split(/\r?\n/)
  const links: RawLink[] = []
  const headings: string[] = []
  const sections: Section[] = []
  const stack: { level: number; title: string }[] = []
  let cur: Section = { path: [], level: 0, line: fm.endLine + 1, lines: [] }
  let fence: string | null = null

  // Obsidian also follows links written in properties.
  for (let i = 1; i < fm.endLine - 1; i++) linksIn(all[i], i + 1, links)

  for (let i = fm.endLine; i < all.length; i++) {
    const l = all[i]
    const f = /^\s{0,3}(```+|~~~+)/.exec(l)
    if (f) {
      if (!fence) fence = f[1][0]
      else if (f[1][0] === fence) fence = null
      cur.lines.push(l)
      continue
    }
    if (fence) {
      cur.lines.push(l)
      continue
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l)
    if (h) {
      sections.push(cur)
      const level = h[1].length
      const title = h[2].trim()
      headings.push(title)
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
      stack.push({ level, title })
      cur = { path: stack.map((s) => s.title), level, line: i + 1, lines: [] }
      linksIn(l, i + 1, links)
      continue
    }
    linksIn(l, i + 1, links)
    cur.lines.push(l)
  }
  sections.push(cur)

  // Sections become chunks. A short section is carried into the next one when that one sits
  // under it or beside it, so a heading with one line of text does not stand alone.
  const chunks: Chunk[] = []
  interface Carry {
    heading: string
    path: string[]
    line: number
    text: string
    level: number
  }
  let carry: Carry | null = null
  const emit = (heading: string, line: number, body: string): void => {
    chunks.push({ ord: chunks.length, heading, line, text: body })
  }
  for (const s of sections) {
    const body = s.lines.join('\n').trim()
    // A heading with nothing under it lends its words to the next chunk through the heading path.
    if (!body) continue
    const heading = s.path.join(' > ')
    // The first content line: the heading line itself is at s.line when the section has one.
    const first = s.level ? s.line + 1 : s.line
    if (carry) {
      const c: Carry = carry
      if (s.level >= c.level && c.text.length + body.length + 2 <= CHUNK_MAX) {
        if (body.length >= CHUNK_MIN) {
          // The short part joins the substantial one, which names the chunk. The short part keeps
          // its own heading as a line of text, unless that heading is already in the path.
          const above = c.path.every((t, i) => s.path[i] === t)
          const label = !above && c.path.length ? `${c.path[c.path.length - 1]}\n` : ''
          emit(heading, c.line, `${label}${c.text}\n\n${body}`)
          carry = null
        } else {
          const label = s.path.length ? `${s.path[s.path.length - 1]}\n` : ''
          const joined = `${c.text}\n\n${label}${body}`
          if (joined.length >= CHUNK_MIN) {
            emit(c.heading, c.line, joined)
            carry = null
          } else carry = { heading: c.heading, path: c.path, line: c.line, level: c.level, text: joined }
        }
        continue
      }
      emit(c.heading, c.line, c.text)
      carry = null
    }
    if (body.length < CHUNK_MIN) {
      carry = { heading, path: s.path, line: s.line, text: body, level: s.level }
      continue
    }
    // The first piece starts at the heading line, so reading from there shows the heading too.
    pack(s.lines, first, CHUNK_MAX).forEach((piece, i) => emit(heading, i === 0 && s.level ? s.line : piece.line, piece.text))
  }
  if (carry) emit(carry.heading, carry.line, carry.text)
  // A note with no text still has a title to be found by.
  if (!chunks.length) chunks.push({ ord: 0, heading: '', line: fm.endLine + 1, text: '' })

  const body = all.slice(fm.endLine).join('\n')
  return {
    title: one(fm.fields.title) || baseOf(rel),
    aliases: many(fm.fields.aliases).concat(many(fm.fields.alias)).filter(Boolean),
    props: fm.fields,
    type: one(fm.fields.type),
    status: one(fm.fields.status),
    updated: one(fm.fields.updated),
    headings,
    chunks,
    links,
    lines: all.length,
    body,
  }
}

/** The text of a chunk as the embedding model sees it: where it sits, then what it says. */
export function chunkContext(rel: string, title: string, heading: string): string {
  const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
  const where = [folder, title].filter(Boolean).join('/')
  return heading ? `${where} > ${heading}` : where
}
