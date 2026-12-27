// The second try before a page is kept up to date. Repeating the first result proves little: a page with its numbers
// and names written into it repeats itself for ever. So the steps also run with a changed copy of the source, some
// rows left out and its names altered, and the page has to follow. Nothing of the project is touched.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { numbersIn, visible } from '../../shared/button'
import { kindOf, rowsOf, tablesIn } from './look'
import { unzip } from './xlsx'

export type Change = 'rows and names' | 'rows' | 'one row'

/** Old name to new. "Graz" becomes "Gqraz": the order stays nearly the same, and no page has it by itself. */
const other = (w: string): string => w.replace(/^(\P{L}*\p{L})/u, '$1q')

/** The names in the sources that may be altered: words that stand in rows, unless a script asks for one by name. */
export function namesIn(files: string[], scripts: string): Map<string, string> {
  const out = new Map<string, string>()
  const heads = new Set<string>()
  // What stands between two marks in a script: only those are looked at closely.
  const quoted = new Set<string>()
  for (const m of scripts.matchAll(/['"`]/g)) {
    for (let i = m.index, n = 0; (i = scripts.indexOf(m[0], i + 1)) > 0 && n < 6 && i - m.index < 400; n++) quoted.add(scripts.slice(m.index + 1, i).toLowerCase())
  }
  for (const f of files) {
    let tables: ReturnType<typeof tablesIn> = []
    try { tables = tablesIn(f) } catch { /* looked at elsewhere */ }
    // {"USD": 1.08}: a key is part of the form, and stays as it is in the changed copy.
    const keys = new Set(/\.json$/i.test(f) ? [...fs.readFileSync(f, 'utf8').matchAll(/"([^"\\\n]{1,60})"\s*:/g)].map((m) => m[1]) : [])
    for (const t of tables) {
      t.head.forEach((h) => heads.add(h.toLowerCase()))
      t.head.forEach((_, c) => {
        const seen = new Set<string>()
        for (const r of t.rows) if (kindOf(r[c]) === 'words') seen.add(String(r[c]).trim())
        if (seen.size < 2) return
        // status === 'paid': a word the steps go by is part of the form, and so are its neighbours in that column.
        // 'Graz' + ' leads' is none: that is a name written in.
        if ([...seen].some((w) => {
          if (!quoted.has(w.toLowerCase())) return false
          const q = `(['"\`])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`
          return new RegExp(`(?:[!=]=|\\bcase|\\bin|-eq|-ne|(?:includes|has|get|equals|startswith|startsWith)\\(|[[{,])\\s*${q}|${q}\\s*(?:[!=]=|[:,\\]}])`, 'i').test(scripts)
        })) return
        for (const w of seen) if (/\p{L}{3}/u.test(w) && !keys.has(w) && w.length <= 60 && out.size < 2000) out.set(w, other(w))
      })
    }
  }
  for (const w of [...out.keys()]) if (heads.has(w.toLowerCase())) out.delete(w)
  return out
}

const leave = (how: Change, i: number, n: number): boolean => (how === 'one row' ? i === Math.floor(n / 2) : i % 3 === 1) && n > 2

function text(file: string, how: Change, names: Map<string, string>): void {
  const ext = path.extname(file).toLowerCase()
  const raw = fs.readFileSync(file, 'utf8')
  const bom = raw.startsWith('\ufeff') ? '\ufeff' : ''
  const t = raw.slice(bom.length)
  const say = (v: string): string => (how === 'rows and names' ? names.get(v.trim()) ?? v : v)
  if (ext === '.csv' || ext === '.tsv') {
    const first = t.slice(0, t.indexOf('\n') >>> 0)
    const mark = [',', ';', '\t', '|'].map((m) => [m, first.split(m).length] as const).sort((a, b) => b[1] - a[1])[0][0]
    const [head, ...rows] = rowsOf(t, mark)
    const cell = (c: string): string => (c.includes(mark) || c.includes('"') || c.includes('\n') ? `"${c.replace(/"/g, '""')}"` : c)
    fs.writeFileSync(file, bom + [head, ...rows.filter((_, i) => !leave(how, i, rows.length)).map((r) => r.map(say))].map((r) => r.map(cell).join(mark)).join('\n') + '\n')
  } else if (ext === '.json') {
    // {"USD": 1.08, "CHF": 0.94} has no rows to leave out: its numbers become others.
    const walk = (v: unknown, inRow = false): unknown => {
      if (Array.isArray(v)) return v.filter((x, i) => !(x && typeof x === 'object' && leave(how, i, v.length))).map((x) => walk(x, true))
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? say(x) : typeof x === 'number' && !inRow && how !== 'one row' ? Number((x * 1.25).toPrecision(6)) : walk(x, inRow)]))
      return v
    }
    fs.writeFileSync(file, bom + JSON.stringify(walk(JSON.parse(t)), null, 1))
  } else {
    // Lines with numbers in a text: a heading stays.
    let n = 0
    const lines = t.split('\n')
    const all = lines.filter((l) => /\d/.test(l) && !/^#/.test(l)).length
    fs.writeFileSync(file, bom + lines.filter((l) => !(/\d/.test(l) && !/^#/.test(l) && leave(how, n++, all))).join('\n'))
  }
}

// ───────────── a workbook ─────────────

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b: Buffer): number => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
export function zip(parts: Map<string, Buffer>): Buffer {
  const out: Buffer[] = []
  const dir: Buffer[] = []
  let at = 0
  for (const [name, data] of parts) {
    const n = Buffer.from(name)
    const d = zlib.deflateRawSync(data)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(8, 8)
    head.writeUInt32LE(crc(data), 14); head.writeUInt32LE(d.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); head.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42)
    out.push(head, n, d)
    dir.push(c, n)
    at += 30 + n.length + d.length
  }
  const d = Buffer.concat(dir)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.size, 8); end.writeUInt16LE(parts.size, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...out, d, end])
}
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const ROW = /<(?:\w+:)?row\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?row>)/g

function book(file: string, how: Change, names: Map<string, string>): void {
  const parts = unzip(fs.readFileSync(file), () => true)
  for (const [name, data] of parts) {
    let x = data.toString('utf8')
    if (/^xl\/worksheets\/[^/]+\.xml$/i.test(name)) {
      const rows = [...x.matchAll(ROW)].map((m) => m[0])
      // The head and the last line, often a sum, stay; so do rows that are worked out.
      const body = rows.map((r, i) => i > 1 && i < rows.length - 1 && !/<(?:\w+:)?f\b/.test(r))
      const many = body.filter(Boolean).length
      let [n, i] = [0, 0]
      x = x.replace(ROW, (r) => (body[n++] && leave(how, i++, many) ? '' : r))
    } else if (how === 'rows and names' && /^xl\/sharedStrings\.xml$/i.test(name)) {
      const by = new Map([...names].map(([a, b]) => [esc(a), esc(b)]))
      x = x.replace(/>([^<>]*)<\/t>/g, (m, a: string) => (by.has(a) ? `>${by.get(a)}</t>` : m))
    } else continue
    parts.set(name, Buffer.from(x))
  }
  fs.writeFileSync(file, zip(parts))
}

/** Alters a copy in place. */
export function alter(at: string, how: Change, names: Map<string, string>): void {
  if (fs.statSync(at).isDirectory()) {
    for (const d of fs.readdirSync(at, { withFileTypes: true })) if (d.isFile()) alter(path.join(at, d.name), how, names)
    return
  }
  if (/\.xlsx$/i.test(at)) book(at, how, names)
  else if (/\.(?:csv|tsv|json|txt|md|log)$/i.test(at)) text(at, how, names)
}

// ───────────── what it shows ─────────────

/** A number that says something: 1,234 or 56.78, no year, no small count. */
const telling = (t: string): string[] => [...new Set(numbersIn(visible(t)))].filter((n) => n.replace(/\D/g, '').replace(/^0+/, '').length >= 4 && !/^(?:19|20)\d\d$/.test(n))
const DATED = /(?<!\p{L})(?:january|february|march|april|may|june|july|august|september|october|november|december|jänner|januar|februar|märz|mai|juni|juli|oktober|dezember|siječ\p{L}*|velja\p{L}*|ožuj\p{L}*|travnj?\p{L}*|svib\p{L}*|lip\p{L}*|srp\p{L}*|kolovoz\p{L}*|ruj\p{L}*|listopad\p{L}*|studen\p{L}*|prosin\p{L}*)\.?\s\d{4}(?!\d)|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\.\s?\d{1,2}\.\s?\d{4}\b/giu

/** Numbers and dates of the first page that stand in a script or a template. */
export function writtenIn(first: string, scripts: { name: string; text: string }[]): string[] {
  const wrong: string[] = []
  const page = visible(first)
  const [numbers, dates] = [new Set(telling(first)), new Set([...page.matchAll(DATED)].map((m) => m[0].toLowerCase()))]
  for (const s of scripts) {
    const n = numbersIn(s.text.replace(/#[\da-f]{3,8}\b/gi, ' ')).find((x) => numbers.has(x) && !/^\d0+$/.test(x) && x !== '1024')
    if (n) wrong.push(`${s.name} has the number ${n} of the first result written into it. Work it out from the source.`)
    const d = [...s.text.matchAll(DATED)].map((m) => m[0]).find((x) => dates.has(x.toLowerCase()))
    if (d) wrong.push(`${s.name} has “${d}” of the first result written into it. It follows from the source; next time it is another.`)
  }
  return wrong
}

/** What does not follow the changed copy, in words the agent can act on. */
export function follows(first: string, now: string, names: Map<string, string>, how: Change): string[] {
  const wrong: string[] = []
  const [a, b] = [visible(first), visible(now)]
  if (how === 'rows and names') {
    const has = (t: string, w: string): boolean => t.includes(w) && new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(t)
    const stuck = [...names.keys()].filter((w) => has(a, w) && has(b, w)).slice(0, 5)
    if (stuck.length) wrong.push(`With other names in the source the result still says ${stuck.map((w) => `“${w}”`).join(', ')}. Names, and every sentence about who leads or what stands out, have to come from the data.`)
  }
  const told = telling(first)
  const after = new Set(numbersIn(b))
  if (told.length && told.every((n) => after.has(n))) wrong.push(`With ${how === 'one row' ? 'a row' : 'a third of the rows'} left out of the source, no number in the result changed.`)
  return wrong
}

// ───────────── what has to stay true ─────────────

/** A sum the app can add up itself and found on the page: it has to be there each time. */
export interface Anchor { table: string; col: string; by?: { col: string; is: string } }

function sums(files: string[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const f of files) {
    let tables: ReturnType<typeof tablesIn> = []
    try { tables = tablesIn(f) } catch { continue }
    for (const t of tables) {
      const kinds = t.head.map((_, c) => t.rows.slice(0, 400).map((r) => kindOf(r[c])))
      t.head.forEach((h, c) => {
        if (!kinds[c].some((k) => k === 'number' || k === 'whole' || k.startsWith('1')) || kinds[c].some((k) => k === 'words' || k.startsWith('date'))) return
        const comma = kinds[c].includes('1.234,50')
        const plain = (v: unknown): number => (typeof v === 'number' ? v : kindOf(v) === 'blank' ? 0 : Number(comma ? String(v).replace(/[^\d,-]/g, '').replace(',', '.') : String(v).replace(/[^\d.-]/g, '')) || 0)
        const num = (v: unknown): number => {
          const x = !comma && typeof v === 'string' && /^\d/.test(v) ? Number(v) : NaN
          return x === x ? x : plain(v)
        }
        const nums = t.rows.map((r) => num(r[c]))
        const add = (k: string, v: number): void => void out.set(k, (out.get(k) || 0) + v)
        t.head.forEach((g, d) => {
          if (d === c || !g || !kinds[d].includes('words') || new Set(t.rows.slice(0, 2000).map((r) => r[d])).size > 40) return
          const by = new Map<string, number>()
          t.rows.forEach((r, i) => {
            const is = String(r[d] ?? '').trim()
            by.set(is, (by.get(is) || 0) + nums[i])
          })
          for (const [is, v] of by) add(JSON.stringify({ table: t.name, col: h, by: { col: g, is } }), v)
        })
        add(JSON.stringify({ table: t.name, col: h }), nums.reduce((a, x) => a + x, 0))
      })
    }
  }
  return out
}
/** 12,345.6 on a page may be 12345.60, 12345.6 or 12346. */
const said = (v: number, page: Set<string>): boolean => [0, 1, 2].some((d) => page.has(String(Number(Math.abs(v).toFixed(d)))))

/** The sums on both the first page and the one of the changed copy: no accident. */
export function anchors(files: string[], first: string, altered: string[], second: string): Anchor[] {
  const [a, b] = [sums(files), sums(altered)]
  const [p, q] = [first, second].map((t) => new Set(numbersIn(visible(t))))
  const out: Anchor[] = []
  for (const [k, v] of a) {
    const x = JSON.parse(k) as Anchor
    if (x.by || Math.abs(v) < 100 || !said(v, p)) continue
    const w = b.get(k)
    if (w !== undefined && w !== v && said(w, q)) out.push(x)
  }
  // Sums by a name: kept when every name of that column was there.
  const groups = new Map<string, boolean>()
  for (const [k, v] of a) {
    const x = JSON.parse(k) as Anchor
    if (!x.by || Math.abs(v) < 100) continue
    const g = JSON.stringify([x.table, x.col, x.by.col])
    groups.set(g, (groups.get(g) ?? true) && said(v, p))
  }
  for (const [g, ok] of groups) if (ok) {
    const [table, col, by] = JSON.parse(g) as string[]
    const again = [...b].map(([k, v]) => [JSON.parse(k) as Anchor, v] as const).filter(([x]) => x.table === table && x.col === col && x.by?.col === by)
    if (again.length > 1 && again.every(([, v]) => Math.abs(v) < 100 || said(v, q))) out.push({ table, col, by: { col: by, is: '*' } })
  }
  return out.slice(0, 12)
}

/** The first sum the page does not have, in one sentence. */
export function unheld(list: Anchor[], files: string[], page: string): string | null {
  if (!list.length) return null
  const all = sums(files)
  const p = new Set(numbersIn(visible(page)))
  for (const [k, v] of all) {
    const x = JSON.parse(k) as Anchor
    if (Math.abs(v) < 100 || said(v, p)) continue
    if (list.some((a) => a.table === x.table && a.col === x.col && (a.by ? x.by?.col === a.by.col : !x.by))) return `The sum of “${x.col}”${x.by ? ` for “${x.by.is}”` : ''} is ${v.toLocaleString('en', { maximumFractionDigits: 2 })} in ${x.table}, and the new result does not have it.`
  }
  return null
}
