// Notes, pages and tables written as text.
import { table } from './office'
import type { Doc, Piece } from './types'
import { unescape } from './zip'

/** Paragraphs under their headings. `line` is not kept: a part's number and its heading say where it is. */
export function notes(s: string, marks: boolean): Doc {
  const pieces: Piece[] = []
  const trail: string[] = []
  let title = '', text: string[] = [], name = '', fence = false
  const close = (): void => {
    const t = text.join('\n').trim()
    if (t) pieces.push({ kind: 'part', n: pieces.length + 1, ...(name ? { name } : {}), text: t })
    text = []
  }
  const lines = s.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]{0,4000}?\n---\n/, '').split('\n')
  for (const l of lines) {
    if (marks && /^\s*(?:```|~~~)/.test(l)) fence = !fence
    const h = marks && !fence ? /^(#{1,6})\s+(.+?)\s*#*$/.exec(l) : null
    if (!h) { text.push(l); continue }
    if (!title && h[1].length === 1) { title = h[2]; if (!text.join('').trim()) continue }
    close()
    trail.length = Math.min(trail.length, h[1].length - 1)
    trail[h[1].length - 1] = h[2]
    name = trail.filter((x) => x && x !== title).join(' › ')
  }
  close()
  if (!title) title = lines.find((l) => l.trim())?.trim().slice(0, 120) || ''
  return { title, pieces, ...(pieces.length ? {} : { not: 'empty' as const }) }
}

export function page(s: string): Doc {
  const title = unescape(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(s)?.[1] || '').replace(/\s+/g, ' ').trim()
  const body = s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|head|template|noscript|svg|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
  const text = body.replace(/\s+/g, ' ')
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_, n: string, h: string) => `\n\n${'#'.repeat(Number(n))} ${h.replace(/<[^>]*>/g, '').trim()}\n\n`)
    .replace(/<\/(?:td|th)\s*>\s*(?=<t[dh])/gi, ' | ').replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<(?:br|hr)\b[^>]*>|<\/(?:div|tr|li|ul|ol|table|blockquote|dd|dt)\s*>/gi, '\n').replace(/<\/?p\b[^>]*>/gi, '\n\n').replace(/<[^>]*>/g, '')
  const d = notes(unescape(text).replace(/[ \t\u00a0]+/g, ' ').replace(/\n /g, '\n').replace(/\n{3,}/g, '\n\n').trim(), true)
  return { ...d, title: title || d.title }
}

/** A table as text. The sign between its cells is the one that comes up equally often in the first lines. */
export function cells(s: string, tab: boolean): Doc {
  const text = s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  const first = text.split('\n').filter((l) => l.trim()).slice(0, 8)
  const count = (l: string, c: string): number => l.replace(/"[^"]*"/g, '').split(c).length - 1
  const by = tab ? '\t' : [';', ',', '\t', '|'].map((c) => ({ c, n: Math.min(...first.map((l) => count(l, c))) })).sort((a, b) => b.n - a.n)[0]?.c || ','
  const rows: { n: number; cells: string[] }[] = []
  let row: string[] = [], cell = '', inside = false
  const end = (): void => { row.push(cell.trim()); cell = '' }
  for (let i = 0; i <= text.length && rows.length < 60_000; i++) {
    const c = text[i]
    if (inside && c !== undefined) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++ } else inside = false }
    else if (c === '"' && !cell.trim()) { inside = true; cell = '' }
    else if (c === by) end()
    else if (c === '\n' || c === undefined) { end(); rows.push({ n: rows.length + 1, cells: row }); row = [] }
    else cell += c
  }
  const pieces = table(rows, { kind: 'sheet', n: 1 })
  return { title: '', pieces, ...(pieces.length ? {} : { not: 'empty' as const }) }
}
