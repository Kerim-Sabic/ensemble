// Word, Excel and PowerPoint, read from the files themselves: words, headings, pages where Word noted them, cells.
import type { Block } from '../../shared/differ/blocks'
import type { Doc, Piece } from './types'
import { xml, Zip } from './zip'

const TEXT_MAX = 4_000_000
const tidy = (s: string): string => s.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').replace(/[ \t\u00a0\u202f]+/g, ' ').trim()
const local = (n: string): string => n.slice(n.indexOf(':') + 1)

/** What the links of one part of the file lead to: id → path. */
function rels(z: Zip, part: string): Map<string, string> {
  const cut = part.lastIndexOf('/')
  const dir = part.slice(0, cut + 1)
  const out = new Map<string, string>()
  xml(z.text(`${dir}_rels/${part.slice(cut + 1)}.rels`) || '', (t) => {
    if (!t.open || local(t.name) !== 'Relationship' || t.attr('TargetMode') === 'External') return
    const id = t.attr('Id'), to = t.attr('Target')
    if (!id || !to) return
    const way: string[] = []
    for (const s of (to.startsWith('/') ? to.slice(1) : dir + to).split('/')) if (s === '..') way.pop(); else if (s && s !== '.') way.push(s)
    out.set(id, way.join('/'))
  }, () => undefined)
  return out
}

const titleOf = (z: Zip): string => {
  let on = false, title = ''
  xml(z.text('docProps/core.xml') || '', (t) => { if (local(t.name) === 'title') on = t.open && !t.close }, (s) => { if (on) title += s })
  return tidy(title)
}

/** `each` hears every heading, paragraph, point of a list and row of a table by itself, in order. */
export function word(b: Buffer, each?: (b: Block) => void): Doc {
  const z = new Zip(b)
  const levels = new Map<string, number>()
  let style = ''
  xml(z.text('word/styles.xml') || '', (t) => {
    const n = local(t.name)
    if (n === 'style' && t.open) style = t.attr('w:styleId') || ''
    else if (n === 'name' && style) {
      const m = /^(?:heading|überschrift|titre|título|naslov) ?(\d)/i.exec(t.attr('w:val') || '')
      if (m) levels.set(style, Number(m[1]))
      else if (/^title$/i.test(t.attr('w:val') || '')) levels.set(style, 0)
    } else if (n === 'outlineLvl' && style && !levels.has(style)) { const v = Number(t.attr('w:val')); if (v < 9) levels.set(style, v + 1) }
  }, () => undefined)

  const body = z.text('word/document.xml')
  if (body === null) throw new Error('no document')
  const pieces: Piece[] = []
  let page = 1, noted = false, title = ''
  let now: Piece = { kind: 'part', n: 1, page: 1, text: '' }
  const trail: string[] = []
  const close = (): void => { if (now.text.trim()) pieces.push({ ...now, text: now.text.trim() }) }
  let para = '', level: number | undefined, inText = false, skip = 0, size = 0
  let row: string[] | null = null, cell = ''
  let depth = 0, tables = 0, point = false, list = 0
  xml(body, (t) => {
    const n = local(t.name)
    // Words that were struck out, and the second copy of a drawing for old programs.
    if (n === 'del' || n === 'Fallback' || n === 'instrText' || n === 'moveFrom') { if (t.open && !t.close) skip++; else if (!t.open) skip = Math.max(0, skip - 1); return }
    if (skip) return
    if (n === 't') inText = t.open && !t.close
    else if (n === 'tab' && t.open) para += '\t'
    else if (n === 'noBreakHyphen') para += '-'
    else if (n === 'br' && t.open) { if (t.attr('w:type') === 'page') { page++; noted = true } else para += '\n' }
    else if (n === 'lastRenderedPageBreak') { page++; noted = true }
    else if (n === 'pStyle') level = levels.get(t.attr('w:val') || '')
    else if (n === 'outlineLvl' && t.open) { const v = Number(t.attr('w:val')); if (v < 9) level = v + 1 }
    else if (n === 'tbl') { depth += t.open ? 1 : -1; if (t.open) tables++ }
    else if (n === 'numPr' && t.open) point = true
    else if (n === 'tr') {
      if (t.open) row = []
      else if (row) { const line = row.filter(Boolean).join(' | '); if (line) { now.text += line + '\n'; size += line.length; each?.({ k: 'row', s: line, cells: row, of: -tables }) } row = null }
    } else if (n === 'tc' && !t.open) { row?.push(tidy(cell)); cell = '' }
    else if (n === 'p' && t.open && !t.close) { para = ''; level = undefined; point = false }
    else if (n === 'p' && t.close) {
      const words = para.split('\n').map(tidy).filter(Boolean).join('\n')
      para = ''
      if (!words || size > TEXT_MAX) return
      size += words.length
      if (depth > 0 && row) { cell += (cell ? ' ' : '') + words; return }
      if (level === 0 && !title) title = words
      if (!point) list = 0; else if (!list) list = size
      each?.({ k: level !== undefined ? 'head' : point ? 'point' : 'text', s: words, ...(level !== undefined ? { level } : point ? { of: list } : {}) })
      if (level !== undefined && level > 0 && words.length < 200) {
        close()
        trail.length = Math.min(trail.length, level - 1)
        trail[level - 1] = words
        now = { kind: 'part', n: pieces.length + 1, name: trail.filter(Boolean).join(' › '), page, text: '' }
        return
      }
      if (!now.text) now.page = page
      // A long stretch under one heading is told apart by its pages.
      else if (now.page !== page && now.text.length > 1500) { close(); now = { ...now, n: pieces.length + 1, page, text: '' } }
      now.text += words + '\n\n'
    }
  }, (s) => { if (inText && !skip) para += s })
  close()
  let notes = ''
  let on = false
  xml(z.text('word/footnotes.xml') || '', (t) => { if (local(t.name) === 't') on = t.open && !t.close; else if (local(t.name) === 'p' && t.close) notes += '\n' }, (s) => { if (on) notes += s })
  if (tidy(notes)) pieces.push({ kind: 'part', n: pieces.length + 1, name: 'Footnotes', text: notes.trim().replace(/\n+/g, '\n') })
  if (!noted) for (const p of pieces) delete p.page
  return { title: titleOf(z) || title, pieces, ...(noted ? { of: page } : {}), ...(pieces.length ? {} : { not: 'empty' as const }) }
}

const col = (ref: string): number => { let n = 0; for (const c of /^[A-Z]+/.exec(ref)?.[0] || '') n = n * 26 + c.charCodeAt(0) - 64; return n - 1 }
const BUILT_IN = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57])
const ROWS_MAX = 60_000
/** Rows that go into one piece: near enough to name, enough to say something. */
export const ROWS = 12

function day(serial: number, old: boolean): string {
  const at = new Date(Math.round((serial + (old ? 1462 : 0) - 25569) * 86_400_000))
  if (Number.isNaN(at.getTime())) return String(serial)
  const iso = at.toISOString()
  return serial < 1 ? iso.slice(11, 16) : iso.slice(0, 10) + (serial % 1 > 1e-6 ? ' ' + iso.slice(11, 16) : '')
}

/** Rows of cells as pieces, each naming the columns, so that a figure says what it is. */
export function table(rows: { n: number; cells: string[] }[], sheet: { n: number; name?: string; kind: 'sheet' }): Piece[] {
  const filled = rows.filter((r) => r.cells.some(Boolean))
  if (!filled.length) return []
  // The first of the top rows that names several columns, with words and no figures.
  const head = filled.slice(0, 12).find((r) => { const c = r.cells.filter(Boolean); return c.length > 1 && c.every((x) => !/^[-+]?[\d.,\s%€$£]+$/.test(x)) })
  const names = head?.cells || []
  const out: Piece[] = []
  let some: typeof rows = [], text: string[] = [], size = 0
  const close = (): void => { if (some.length) out.push({ ...sheet, row: some[0].n, row2: some[some.length - 1].n, text: text.join('\n') }); some = []; text = []; size = 0 }
  for (const r of filled) {
    const line = r === head || !head || r.n < head.n ? r.cells.filter(Boolean).join(' | ') : r.cells.map((c, k) => (c ? (names[k] ? `${names[k]}: ${c}` : c) : '')).filter(Boolean).join(' | ')
    if (some.length >= ROWS || (some.length && size + line.length > 1500)) close()
    some.push(r)
    text.push(line)
    size += line.length
  }
  close()
  return out
}

export interface Sheet { name: string; rows: { n: number; cells: string[]; /** Cells a formula works out. */ calc?: number[] }[] }
/** Every sheet as its cells, as they read. */
export function sheetsOf(z: Zip): Sheet[] {
  const shared: string[] = []
  let one = '', on = false, sound = false
  xml(z.text('xl/sharedStrings.xml') || '', (t) => {
    const n = local(t.name)
    if (n === 'si') { if (t.open) one = ''; if (t.close) shared.push(tidy(one)) }
    else if (n === 'rPh') sound = t.open && !t.close
    else if (n === 't') on = t.open && !t.close
  }, (s) => { if (on && !sound) one += s })
  const custom = new Set<number>(), dates: boolean[] = []
  let xfs = false
  xml(z.text('xl/styles.xml') || '', (t) => {
    const n = local(t.name)
    if (n === 'numFmt' && t.open) { if (/[dy]|m{3}|h.*m/i.test((t.attr('formatCode') || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))) custom.add(Number(t.attr('numFmtId'))) }
    else if (n === 'cellXfs') xfs = t.open && !t.close
    else if (n === 'xf' && t.open && xfs) { const f = Number(t.attr('numFmtId')); dates.push(BUILT_IN.has(f) || custom.has(f)) }
  }, () => undefined)
  const book = z.text('xl/workbook.xml')
  if (book === null) throw new Error('no workbook')
  const to = rels(z, 'xl/workbook.xml')
  const sheets: { name: string; file: string }[] = []
  let old = false
  xml(book, (t) => {
    const n = local(t.name)
    if (n === 'workbookPr' && t.open) old = /^(?:1|true)$/.test(t.attr('date1904') || '')
    if (n === 'sheet' && t.open) { const file = to.get(t.attr('r:id') || ''); if (file) sheets.push({ name: t.attr('name') || '', file }) }
  }, () => undefined)
  let total = 0
  return sheets.map((s) => {
    const rows: Sheet['rows'] = []
    let calc: number[] = []
    let cells: string[] = [], r = 0, c = 0, type = '', style = 0, value = '', reading = false
    xml(z.text(s.file) || '', (t) => {
      const n = local(t.name)
      if (n === 'row') {
        if (t.open) { r = Number(t.attr('r')) || r + 1; cells = []; calc = []; c = -1 }
        if (t.close && cells.length && total++ < ROWS_MAX) rows.push({ n: r, cells: Array.from(cells, (x) => x || ''), ...(calc.length ? { calc } : {}) })
      } else if (n === 'c') {
        if (t.open) { const ref = t.attr('r'); c = ref ? col(ref) : c + 1; type = t.attr('t') || ''; style = Number(t.attr('s') || 0); value = '' }
        if (t.close && value && c >= 0 && c < 400) {
          const v = type === 's' ? shared[Number(value)] || '' : type === 'b' ? (value === '1' ? 'yes' : 'no') : type === 'e' ? '' : type === 'str' || type === 'inlineStr' ? tidy(value) : type === 'd' ? value.replace(/T00:00.*/, '') : dates[style] && Number.isFinite(Number(value)) ? day(Number(value), old) : String(Number.isFinite(Number(value)) ? Math.round(Number(value) * 1e6) / 1e6 : value)
          cells[c] = v
        }
      } else if (n === 'f' && t.open) calc.push(c)
      else if (n === 'v' || n === 't') reading = t.open && !t.close
    }, (x) => { if (reading) value += x })
    return { name: s.name, rows }
  })
}

export function excel(b: Buffer): Doc {
  const z = new Zip(b), sheets = sheetsOf(z)
  const pieces = sheets.flatMap((s, i) => table(s.rows, { kind: 'sheet', n: i + 1, name: s.name }))
  return { title: titleOf(z), pieces, of: sheets.length, ...(pieces.length ? {} : { not: 'empty' as const }) }
}

export function slides(b: Buffer): Doc {
  const z = new Zip(b)
  const show = z.text('ppt/presentation.xml')
  if (show === null) throw new Error('no presentation')
  const to = rels(z, 'ppt/presentation.xml')
  const files: string[] = []
  xml(show, (t) => { if (local(t.name) === 'sldId' && t.open) { const f = to.get(t.attr('r:id') || ''); if (f) files.push(f) } }, () => undefined)
  const words = (s: string): { title: string; lines: string[] } => {
    const lines: string[] = []
    let line = '', on = false, title = '', heading = false
    xml(s, (t) => {
      const n = local(t.name)
      if (n === 'sp' && t.open) heading = false
      else if (n === 'ph' && t.open) heading = /^(?:title|ctrTitle)$/.test(t.attr('type') || '')
      else if (n === 't') on = t.open && !t.close
      else if (n === 'br') line += ' '
      else if (n === 'p' && t.close) { const w = tidy(line); line = ''; if (w) { lines.push(w); if (heading && !title) title = w } }
    }, (x) => { if (on) line += x })
    return { title, lines }
  }
  const pieces: Piece[] = []
  let title = ''
  files.forEach((f, i) => {
    const s = words(z.text(f) || '')
    if (!i) title = s.title
    const note = [...rels(z, f).values()].find((x) => x.includes('notesSlide'))
    const said = note ? words(z.text(note) || '').lines.filter((l) => !/^\d+$/.test(l)) : []
    const text = [...s.lines, ...(said.length ? ['Speaker notes: ' + said.join(' ')] : [])].join('\n')
    if (text) pieces.push({ kind: 'slide', n: i + 1, ...(s.title ? { name: s.title } : {}), text })
  })
  return { title: titleOf(z).replace(/^PowerPoint Presentation$/i, '') || title, pieces, of: files.length, ...(pieces.length ? {} : { not: 'empty' as const }) }
}
