// A closer look at a source than its form (buttons/world.ts): what stands in each column, how much of it, and how
// large. A script that meets "1.234,50" where it knew 1234.50 may go on and add up nonsense, and the page would look
// right; so whatever is unlike the last good time stops it here, with one sentence, before a script is started.
import fs from 'node:fs'
import path from 'node:path'
import { changed, shapeOf, type Shape } from '../buttons/world'
import { daysOf, turned, type Days } from './days'
import { readXlsx } from './xlsx'

export interface Column { name: string; /** The share of each kind of cell. */ kinds: Record<string, number>; blank: number; /** The middle size of its numbers. */ mid: number; /** Its numbers added up, as they are written there. */ sum: number; /** The values, when it is a column of words. */ words?: string[]; /** The days, when they are written so that day and month could change places. */ days?: Days }
export interface Grid { name: string; rows: number; cols: Column[]; /** The lines that do not have as many cells as the head. */ ragged: number }
export interface Look { shape: Shape; grids: Grid[]; files?: number; /** Of a text: its lines, and the share of them with a number. */ lines?: number; numbered?: number }

const MOST = 60 * 1024 * 1024

/** A table of text as rows, with quotes. */
export function rowsOf(text: string, mark: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') (cell += '"'), i++
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === mark) row.push(cell), (cell = '')
    else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''))
      if (row.length > 1 || row[0].trim()) out.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ''))
    if (row.length > 1 || row[0].trim()) out.push(row)
  }
  return out
}

/** How a cell is written. A number with a point, with a comma, a whole one; a date in this or that order; words. */
export function kindOf(v: unknown): string {
  if (v === null || v === undefined) return 'blank'
  if (typeof v === 'number') return 'number'
  if (typeof v === 'boolean') return 'yes or no'
  if (typeof v === 'object') return Array.isArray(v) ? 'list' : 'record'
  const s = String(v).trim()
  // Most cells are a plain number or a word, and a large table has millions of them.
  const a = s.charCodeAt(0)
  if (a >= 48 && a <= 57) {
    let points = 0
    let i = 1
    for (; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c === 46 && ++points === 1 && i < s.length - 1) continue
      if (c < 48 || c > 57) break
    }
    if (i === s.length) return points ? '1,234.50' : 'whole'
  } else if (((a >= 65 && a <= 90) || (a >= 97 && a <= 122)) && !/^(?:EUR|USD|CHF|KM|n)/i.test(s)) return 'words'
  if (!s || /^(?:null|n\/?a|-|–)$/i.test(s)) return 'blank'
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:.*)?$/.test(s)) return 'date 2026-12-31'
  if (/^\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})?$/.test(s)) return 'date 31.12.2026'
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}(?:,? \d{1,2}:\d.*)?$/.test(s)) return 'date 12/31/2026'
  if (/^\d{1,2}-\d{1,2}-\d{4}(?:,? \d{1,2}:\d.*)?$/.test(s)) return 'date 12-31-2026'
  const n = s.replace(/^(?:[-+−]\s?)?(?:[$€£]|EUR|USD|CHF|KM)\s?|\s?(?:[$€£%]|EUR|USD|CHF|KM)$/g, '').replace(/^[-+−]\s?/, '')
  if (/^\d+$/.test(n)) return 'whole'
  if (/^\d+\.\d+$/.test(n) || /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(n)) return '1,234.50'
  if (/^\d+,\d+$/.test(n) || /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(n)) return '1.234,50'
  return 'words'
}
const NUM = new Set(['number', 'whole', '1,234.50', '1.234,50'])
/** The number a cell stands for, by how its column is written. */
export function numberOf(v: unknown, comma: boolean): number {
  if (typeof v === 'number') return v
  const s = String(v ?? '').replace(/[^\d.,+−-]/g, '').replace('−', '-')
  return s ? Number(comma ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')) : NaN
}

/** A column with more names than this is no list of kinds. */
const WORDS = 300

function gridOf(name: string, head: string[], rows: unknown[][], ragged = 0): Grid {
  const cols = head.map((h, c): Column => {
    const kinds: Record<string, number> = {}
    let blank = 0
    const seen = new Set<string>()
    // Where a number stands, and whether it is one JavaScript reads as it is.
    const at: number[] = []
    let rough = false
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i][c]
      const k = kindOf(v)
      if (k === 'blank') blank++
      else kinds[k] = (kinds[k] || 0) + 1
      if (NUM.has(k)) {
        at.push(i)
        rough ||= k === '1.234,50'
      }
      if (seen.size <= WORDS + 1) seen.add(String(v ?? '').trim())
    }
    seen.delete('')
    const n = rows.length - blank
    const comma = (kinds['1.234,50'] || 0) > (kinds['1,234.50'] || 0)
    const sizes = new Float64Array(at.length)
    let [sum, some] = [0, 0]
    for (const i of at) {
      const v = rows[i][c]
      // 12,5 with a comma all along the column; one with a point in it as well is read with care.
      let x = !rough ? Number(v) : comma && typeof v === 'string' && !v.includes('.') ? Number(v.replace(',', '.')) : NaN
      if (x !== x) x = numberOf(v, comma)
      if (x !== x) continue
      sum += x
      if (x) sizes[some++] = Math.abs(x)
    }
    const words = (kinds.words || 0) > n * 0.8 && seen.size <= WORDS ? [...seen] : undefined
    const days = kinds['date 12/31/2026'] || kinds['date 12-31-2026'] ? daysOf(rows.map((r) => String(r[c] ?? '').trim())) : undefined
    return { name: h, kinds: Object.fromEntries(Object.entries(kinds).map(([k, x]) => [k, x / Math.max(1, n)])), blank: blank / Math.max(1, rows.length), mid: sizes.subarray(0, some).sort()[Math.floor(some / 2)] || 0, sum, ...(words ? { words } : {}), ...(days ? { days } : {}) }
  })
  return { name, rows: rows.length, cols, ragged }
}

/** The tables in one file, each with its rows, as the app reads them itself. */
export function tablesIn(file: string): { name: string; head: string[]; rows: unknown[][]; ragged: number }[] {
  const ext = path.extname(file).toLowerCase()
  if (fs.statSync(file).size > MOST) return []
  const text = (): string => fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')
  if (ext === '.csv' || ext === '.tsv') {
    const t = text()
    const first = t.slice(0, t.indexOf('\n') >>> 0)
    const mark = [',', ';', '\t', '|'].map((m) => [m, first.split(m).length] as const).sort((a, b) => b[1] - a[1])[0][0]
    const [head = [], ...rows] = rowsOf(t, mark)
    return [{ name: path.basename(file), head: head.map((h) => h.trim()), rows, ragged: rows.filter((r) => r.length !== head.length).length }]
  }
  if (ext === '.xlsx') {
    return readXlsx(fs.readFileSync(file)).flatMap((s) => {
      // The head is the first row with as many names as the widest of the next ones has cells.
      const rows = s.rows.filter((r) => r.some((c) => c !== null && c !== ''))
      const at = rows.findIndex((r, i) => i < 12 && r.length > 1 && r.filter((c) => typeof c === 'string' && c.trim()).length >= Math.max(2, Math.max(...rows.slice(i, i + 6).map((x) => x.length)) * 0.6))
      return at < 0 ? [] : [{ name: s.name, head: rows[at].map((c) => String(c ?? '').trim()), rows: rows.slice(at + 1), ragged: 0 }]
    })
  }
  if (ext === '.json') {
    const out: { name: string; head: string[]; rows: unknown[][]; ragged: number }[] = []
    const walk = (v: unknown, name: string, deep: number): void => {
      if (deep > 4 || out.length > 12 || !v || typeof v !== 'object') return
      if (Array.isArray(v)) {
        const items = v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x))
        if (!items.length) return
        const head = [...new Set(items.flatMap((x) => Object.keys(x)))]
        out.push({ name, head, rows: items.map((x) => head.map((h) => x[h])), ragged: 0 })
      } else {
        const flat = Object.entries(v).filter(([, x]) => typeof x !== 'object' || x === null)
        // {"EUR": 1, "USD": 1.08}: one name and one value a row.
        if (flat.length > 2 && flat.every(([, x]) => typeof x === typeof flat[0][1])) out.push({ name, head: ['name', 'value'], rows: flat, ragged: 0 })
        else if (flat.length) out.push({ name, head: flat.map(([k]) => k), rows: [flat.map(([, x]) => x)], ragged: 0 })
        for (const [k, x] of Object.entries(v)) walk(x, name ? `${name}.${k}` : k, deep + 1)
      }
    }
    walk(JSON.parse(text()) as unknown, '', 0)
    return out
  }
  return []
}

export function lookAt(at: string): Look {
  const shape = shapeOf(at)
  if (shape.kind === 'missing' || shape.kind === 'empty') return { shape, grids: [] }
  if (shape.kind === 'folder') {
    const files = fs.readdirSync(at).filter((f) => !f.startsWith('.') && fs.statSync(path.join(at, f)).isFile()).sort()
    return { shape, files: files.length, grids: files.slice(0, 400).flatMap((f) => { try { return tablesIn(path.join(at, f)).map((g) => gridOf(f, g.head, g.rows, g.ragged)) } catch { return [{ name: f, rows: -1, cols: [], ragged: 0 }] } }) }
  }
  let grids: Grid[] = []
  try {
    grids = tablesIn(at).map((g) => gridOf(g.name, g.head, g.rows, g.ragged))
  } catch {
    return { shape: { kind: 'file', names: ['not readable'] }, grids: [] }
  }
  if (grids.length || !/\.(?:txt|md|log)$/i.test(at)) return { shape, grids }
  const lines = fs.readFileSync(at, 'utf8').split(/\r?\n/).filter((l) => l.trim())
  return { shape, grids, lines: lines.length, numbered: lines.filter((l) => /\d/.test(l)).length / Math.max(1, lines.length) }
}

/**
 * What the next look is held against: this one, with only the columns and tables the steps were proven with. One that
 * came later was never used by them, so it may go again.
 */
export function carry(proven: Look | undefined, is: Look): Look {
  if (!proven) return is
  const folder = is.shape.kind === 'folder'
  const grids = is.grids.flatMap((g) => {
    const like = proven.grids.find((x) => x.name === g.name) || (folder ? proven.grids.at(-1) : proven.grids.length === 1 && is.grids.length === 1 ? proven.grids[0] : undefined)
    // Which way round the days are written was seen once and stays known, also in a month that does not show it.
    return like ? [{ ...g, cols: g.cols.flatMap((c) => { const o = like.cols.find((x) => x.name === c.name); return !o ? [] : c.days && !c.days.order && o.days?.order ? [{ ...c, days: { ...c.days, order: o.days.order } }] : [c] }) }] : folder ? [g] : []
  })
  return { ...is, grids, shape: { ...is.shape, names: is.shape.names.filter((n) => proven.shape.names.includes(n)) } }
}

const list = (l: string[]): string => l.slice(0, 3).map((x) => `“${x}”`).join(', ')

function oddGrid(name: string, was: Grid, is: Grid): string | null {
  if (is.rows < 0) return `${name} cannot be read.`
  // {"USD": 1.08, …} is kept as names and values: with fewer of them it reads as another table.
  if (was.cols.length === 2 && was.cols[0].name === 'name' && was.cols[1].name === 'value' && !is.cols.some((c) => c.name === 'value')) {
    const lost = (was.cols[0].words || []).filter((w) => !is.cols.some((c) => c.name === w))
    if (lost.length) return `${name} no longer has ${list(lost)}.`
  }
  const gone = was.cols.filter((c) => c.name && !is.cols.some((x) => x.name === c.name))
  if (gone.length) {
    const fresh = is.cols.filter((c) => c.name && !was.cols.some((x) => x.name === c.name))
    return `${name} no longer has ${list(gone.map((c) => c.name))}${fresh.length ? `; new in it: ${list(fresh.map((c) => c.name))}` : ''}.`
  }
  if (was.rows && !is.rows) return `${name} has no rows now.`
  if (is.ragged > was.ragged) return is.ragged === 1 ? `One line of ${name} is cut off or has a cell too many.` : `${is.ragged} lines of ${name} do not have as many cells as its head.`
  if (was.rows >= 10 && is.rows < was.rows * 0.4) return `${name} has only ${is.rows.toLocaleString('en')} rows now, it had ${was.rows.toLocaleString('en')}.`
  const twice = is.cols.map((c) => c.name).filter((n, i, l) => n && l.indexOf(n) !== i)
  if (twice.length && !was.cols.some((c, i, l) => c.name && l.findIndex((x) => x.name === c.name) !== i)) return `${name} has the column ${list(twice)} twice.`
  for (const c of was.cols) {
    if (!c.name) continue
    const n = is.cols.find((x) => x.name === c.name)!
    const [had, has] = [c.kinds, n.kinds].map((k) => Object.keys(k))
    if (had.length && !has.length) return `“${c.name}” in ${name} is empty now.`
    const swap = c.days && n.days && turned(c.days, n.days)
    if (swap) return `Day and month seem to have changed places under “${c.name}” in ${name}, as in ${swap}.`
    const small = 1 / Math.max(1, is.rows)
    // A cell left out where every row had one.
    if (c.blank === 0 && n.blank > 0 && was.rows > 2) return `${Math.max(1, Math.round(n.blank / small))} ${Math.round(n.blank / small) > 1 ? 'rows have' : 'row has'} nothing under “${c.name}” in ${name}.`
    if (n.blank > c.blank + 0.3) return `“${c.name}” in ${name} is empty in ${Math.round(n.blank * 100)} % of the rows.`
    if (was.rows >= 5 && c.words?.length === 1 && n.words && n.words.length > 1) return `“${c.name}” in ${name} was always “${c.words[0]}”; now there is also “${n.words.find((w) => w !== c.words![0])}”.`
    const numbers = had.length > 0 && had.every((k) => NUM.has(k))
    for (const k of has) {
      if (c.kinds[k]) continue
      // Whole numbers among those with a point are the same way of writing; so is the first point among whole ones.
      if (numbers && NUM.has(k)) {
        const marks = new Set([...had, ...has].filter((x) => x === '1,234.50' || x === '1.234,50'))
        if (marks.size < 2 && !(k === '1.234,50' || (k === 'number') !== had.includes('number'))) continue
        if (marks.size < 2 && k === '1.234,50' && had.every((x) => x === 'whole' || x === '1.234,50')) return `“${c.name}” in ${name} is written like 1.234,50 now.`
        return `“${c.name}” in ${name} is written like ${k === 'number' ? '1234.5' : k} now.`
      }
      if (numbers || had.some((x) => x.startsWith('date'))) return `“${c.name}” in ${name} holds ${k === 'words' ? 'words' : k.startsWith('date') ? `dates written like ${k.slice(5)}` : k === 'whole' ? 'plain numbers' : k} now, not ${numbers ? 'numbers' : `dates like ${had.find((x) => x.startsWith('date'))!.slice(5)}`}.`
      if (had.every((x) => x === 'list' || x === 'record') || k === 'list' || k === 'record') return `“${c.name}” in ${name} is of another kind now.`
    }
    if (numbers && c.mid && n.mid && was.rows >= 5 && is.rows >= 5 && (n.mid / c.mid >= 20 || c.mid / n.mid >= 20)) return `The numbers under “${c.name}” in ${name} are about ${Math.round(n.mid > c.mid ? n.mid / c.mid : c.mid / n.mid)} times ${n.mid > c.mid ? 'larger' : 'smaller'} than before.`
  }
  return null
}

/** One sentence on what the saved steps were not made for, or null. More rows, more columns, another order are fine. */
export function odd(name: string, was: Look, is: Look): string | null {
  const form = changed(name, was.shape, is.shape)
  if (form) return form
  if (is.shape.kind === 'folder') {
    const lost = is.grids.find((g) => g.rows < 0)
    if (lost && !was.grids.some((g) => g.name === lost.name && g.rows < 0)) return `${lost.name} in ${name} cannot be read.`
    if ((was.files || 0) >= 4 && (is.files || 0) < (was.files || 0) * 0.4) return `${name} holds only ${is.files} files now, it had ${was.files}.`
    if (is.shape.names.some((x) => !was.shape.names.includes(x))) return `${name} holds files of another kind now: ${is.shape.names.filter((x) => !was.shape.names.includes(x)).join(', ')}.`
    // Each file against the one of its name, a new one against the last of those before.
    const like = was.grids.filter((g) => g.rows >= 0)
    if (!like.length) return null
    for (const g of is.grids) {
      const before = like.find((x) => x.name === g.name)
      const why = oddGrid(g.name, before || { ...like[like.length - 1], rows: 0 }, g)
      if (why) return why
    }
    return null
  }
  if (was.lines && is.lines !== undefined) {
    if (was.lines >= 10 && is.lines < was.lines * 0.4) return `${name} has only ${is.lines} lines now, it had ${was.lines}.`
    if (Math.abs((is.numbered || 0) - (was.numbered || 0)) > 0.35) return `${name} is written in another way now.`
  }
  for (const g of was.grids) {
    const now = is.grids.find((x) => x.name === g.name) || (was.grids.length === 1 && is.grids.length === 1 ? is.grids[0] : undefined)
    if (!now) return `${name} no longer has ${g.name ? `“${g.name}”` : 'its table'}.`
    const why = oddGrid(was.grids.length > 1 && g.name ? `“${g.name}” in ${name}` : name, g, now)
    if (why) return why
  }
  return null
}
