// A workbook looked over from its file: what a person sees when it is opened, and what its formulas must come to.
import { Zip } from '../zip'
import { all, chartFull, chartLeft, type Fault, hex, kid, kids, leftover, links, type Node, num, pale, type Rgb, smallPrint, theme, tidy, tint, tree, wide, wordy } from './common'
import { colOf, Err, plainly, tokens, UNKNOWN, type Book, type Val, work } from './formula'
import { lost } from './slides'

interface Cell { c: number; r: number; v: string | number | boolean | null; err?: string; f?: string; s: number; text: boolean }
interface Sheet { name: string; file: string; cells: Map<string, Cell>; hidden: boolean; cols: { a: number; b: number; w: number; hidden: boolean }[]; usual: number; drawn: Node | null; to: ReturnType<typeof links>; toned: [number, number, number, number][]; merged: Set<string>; shut: Set<number>; body: Node | null }
interface Look { ink: Rgb | null; ground: Rgb | null | 'unknown'; pt: number; bold: boolean; fmt: string; wrap: boolean; shrink: boolean; right?: boolean }

const MONEY = /\b(price|cost|costs|amount|total|sum|revenue|sales|profit|margin|budget|spend|qty|quantity|units?|hours|value|balance|salary|fee|rate|net|gross|tax|discount|score|weight|stock|preis|betrag|summe|umsatz|menge|kosten|gewinn|stunden|wert|anzahl|gehalt|netto|brutto|steuer|gewicht|bestand|cijena|iznos)\b|[€$£%]/i
const LABEL = /\b(id|ids|nr|no|number|nummer|code|sku|ref|reference|phone|tel|telefon|mobile|fax|zip|plz|post ?code|postal|year|jahr|version|iban|bic|account|konto|artikel|article|item ?(no|nr|#)|order ?(no|nr|#)|invoice|rechnung|serial|isbn|ean|barcode|room|house|date|datum|period|month|week|kw|quarter|size|time|age ?group|range|bin|key)\b|#/i
const FMT: Record<number, string> = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;(#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;(#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 49: '@' }
const letters = (c: number): string => { let s = ''; for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s; return s }
const place = (s: Sheet, c: Cell): string => `${s.name}!${letters(c.c)}${c.r}`

export function lookOverSheets(b: Buffer): Fault[] {
  const z = new Zip(b), out: Fault[] = []
  const book = tree(z.text('xl/workbook.xml'))
  if (!book) throw new Error('no workbook')
  const to = links(z, 'xl/workbook.xml')
  const named = theme(z, [...to.values()].find((l) => l.type === 'theme')?.to)
  // In a workbook the first four are counted the other way round.
  const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
  const colour = (n: Node | undefined): Rgb | null | 'unknown' => {
    if (!n) return null
    const own = hex(n.a('rgb')), t = n.a('theme'), base = own || (t !== undefined ? named.get(order[num(t)]) : undefined)
    if (base) return n.a('tint') ? tint(base, num(n.a('tint'))) : base
    if (n.a('indexed')) return num(n.a('indexed')) === 64 ? null : ({ 0: [0, 0, 0], 8: [0, 0, 0], 1: [255, 255, 255], 9: [255, 255, 255], 65: [255, 255, 255] } as Record<number, Rgb>)[num(n.a('indexed'))] || 'unknown'
    return n.a('auto') ? null : 'unknown'
  }
  const st = tree(z.text('xl/styles.xml'))
  const formats = new Map(kids(kid(st, 'numFmts'), 'numFmt').map((f) => [num(f.a('numFmtId')), f.a('formatCode') || '']))
  const fonts = kids(kid(st, 'fonts'), 'font'), fills = kids(kid(st, 'fills'), 'fill')
  const looks: Look[] = kids(kid(st, 'cellXfs'), 'xf').map((x) => {
    const f = fonts[num(x.a('fontId'))], p = kid(fills[num(x.a('fillId'))], 'patternFill'), id = num(x.a('numFmtId')), al = kid(x, 'alignment')
    const c = colour(kid(f, 'color'))
    const type = p?.a('patternType')
    return { ink: c === 'unknown' ? null : c || [0, 0, 0], ground: !p && fills[num(x.a('fillId'))]?.k.length ? 'unknown' : type === 'solid' ? colour(kid(p, 'fgColor')) || 'unknown' : type && type !== 'none' ? 'unknown' : null, pt: num(kid(f, 'sz')?.a('val'), 11), bold: !!kid(f, 'b') && kid(f, 'b')!.a('val') !== '0', fmt: formats.get(id) ?? FMT[id] ?? '', wrap: al?.a('wrapText') === '1' || al?.a('wrapText') === 'true', shrink: /^(1|true)$/.test(al?.a('shrinkToFit') || ''), right: /^(right|center|centerContinuous|fill|justify|distributed)$/.test(al?.a('horizontal') || '') }
  })
  const plain: Look = { ink: [0, 0, 0], ground: null, pt: 11, bold: false, fmt: '', wrap: false, shrink: false }
  const shared = kids(tree(z.text('xl/sharedStrings.xml')), 'si').map((s) => [...(kid(s, 't') ? kids(s, 't') : kids(s, 'r').flatMap((r) => kids(r, 't')))].map((t) => t.t).join(''))

  const sheets: Sheet[] = []
  for (const s of kids(kid(book, 'sheets'), 'sheet')) {
    const l = to.get(s.a('r:id') || '')
    if (!l || l.type !== 'worksheet') continue
    const body = tree(z.text(l.to)), mine = links(z, l.to), cells = new Map<string, Cell>(), shut = new Set<number>()
    const together = new Map<string, { f: string; c: number; r: number }>()
    let r = 0
    for (const row of kids(kid(body, 'sheetData'), 'row')) {
      r = num(row.a('r'), r + 1)
      if (row.a('hidden') === '1') shut.add(r)
      let c = 0
      for (const x of kids(row, 'c')) {
        c = x.a('r') ? colOf(/^[A-Z]+/i.exec(x.a('r')!)?.[0] || '') : c + 1
        const t = x.a('t') || 'n', raw = kid(x, 'v')?.t, fn = kid(x, 'f')
        let f = fn?.t || undefined
        // A formula written once for many cells: only the first holds it.
        if (fn?.a('t') === 'shared') { const id = fn.a('si') || ''; if (f) together.set(id, { f, c, r }); else { const o = together.get(id); f = o ? moved(o.f, c - o.c, r - o.r) : ' ' } }
        const words = t === 's' ? shared[num(raw, -1)] ?? '' : t === 'inlineStr' ? [...all(kid(x, 'is'), 't')].map((y) => y.t).join('') : t === 'str' ? raw ?? '' : undefined
        const v = t === 'e' ? null : words !== undefined ? (f && raw === undefined ? null : words) : raw === undefined || raw === '' ? null : t === 'b' ? raw === '1' : t === 'd' ? raw : Number(raw)
        if (v === null && !f && t !== 'e') continue
        cells.set(`${c},${r}`, { c, r, v, s: num(x.a('s')), text: words !== undefined && !f, ...(f ? { f } : {}), ...(t === 'e' ? { err: raw || '#N/A' } : {}) })
      }
    }
    const dr = kid(body, 'drawing')?.a('r:id'), df = dr ? mine.get(dr)?.to : undefined
    const box = (ref: string): [number, number, number, number] | null => { const m = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(ref); return m ? [colOf(m[1]), +m[2], colOf(m[3] || m[1]), +(m[4] || m[2])] : null }
    const merged = new Set<string>()
    for (const m of kids(kid(body, 'mergeCells'), 'mergeCell')) { const q = box(m.a('ref') || ''); if (q) merged.add(`${q[0]},${q[1]}`) }
    sheets.push({
      name: s.a('name') || '', file: l.to, cells, hidden: /hidden/i.test(s.a('state') || ''), body, shut, merged,
      cols: kids(kid(body, 'cols'), 'col').map((k) => ({ a: num(k.a('min')), b: num(k.a('max')), w: num(k.a('width'), 8.43), hidden: k.a('hidden') === '1' })),
      usual: num(kid(body, 'sheetFormatPr')?.a('defaultColWidth'), num(kid(body, 'sheetFormatPr')?.a('baseColWidth'), 8) + 1.14),
      drawn: df ? tree(z.text(df)) : null, to: df ? links(z, df) : new Map(),
      toned: kids(body, 'conditionalFormatting').flatMap((k) => (k.a('sqref') || '').split(/\s+/).map(box).filter((q): q is [number, number, number, number] => !!q)),
    })
  }
  const by = new Map(sheets.map((s) => [s.name.toLowerCase(), s]))
  const all_ = new Set(kids(kid(book, 'sheets'), 'sheet').map((s) => (s.a('name') || '').toLowerCase()))
  const memo = new Map<string, Val>()
  let steps = 0
  const calc: Book = {
    names: new Set(kids(kid(book, 'definedNames'), 'definedName').map((d) => (d.a('name') || '').toLowerCase())),
    has: (n) => all_.has(n.toLowerCase()) || /^\[/.test(n),
    cell(n, c, r) {
      const s = by.get(n.toLowerCase())
      if (!s) return UNKNOWN
      const x = s.cells.get(`${c},${r}`)
      if (!x) return null
      if (x.err) return new Err(x.err)
      if (x.v !== null || !x.f) return x.v
      const key = `${n.toLowerCase()}|${c},${r}`
      if (memo.has(key)) return memo.get(key)!
      memo.set(key, UNKNOWN)
      if (++steps > 40_000) return UNKNOWN
      const v = x.f.trim() ? work(x.f, s.name, calc) : UNKNOWN
      const one = Array.isArray(v) ? UNKNOWN : v
      memo.set(key, one)
      return one
    },
  }
  /** Columns that some formula adds up. */
  const added = new Set<string>()
  for (const s of sheets) for (const c of s.cells.values()) if (c.f && /\b(SUM|AVERAGE|SUMIFS?|SUMPRODUCT|SUBTOTAL|MIN|MAX|MEDIAN)\s*\(/i.test(c.f)) for (const t of tokens(c.f) || []) if (t.t === 'ref') { const m = /^\$?([A-Z]+)\$?\d*(?::\$?([A-Z]+)\$?\d*)?$/i.exec(t.v); if (m && t.v.includes(':')) for (let k = colOf(m[1]); k <= Math.min(colOf(m[2] || m[1]), colOf(m[1]) + 40); k++) added.add(`${(t.sheet || s.name).toLowerCase()}|${k}`) }

  for (const s of sheets) {
    if (s.hidden) continue
    const cells = [...s.cells.values()]
    const drawings = [...all(s.drawn, 'graphicFrame'), ...all(s.drawn, 'pic'), ...all(s.drawn, 'sp')]
    if (!cells.some((c) => c.f || c.err || (c.v !== null && String(c.v).trim())) && !drawings.length && !kid(s.body, 'tableParts') && !kid(s.body, 'legacyDrawing')) { if (sheets.length > 1) out.push({ of: 'emptypage', at: `the sheet ${s.name}` }); continue }

    // ----- errors: where they begin, not where they are only passed on -----
    const wrong: { c: Cell; e: string }[] = []
    for (const c of cells) {
      const e = c.err || (c.f?.trim() ? plainly(c.f, calc, c.v === null) : '') || (c.f && c.v === null ? ((v) => (v instanceof Err ? v.e : ''))(calc.cell(s.name, c.c, c.r)) : '')
      if (e && !(e === '#N/A' && /\bNA\(\)/i.test(c.f || ''))) wrong.push({ c, e })
    }
    const bad = new Set(wrong.map((w) => `${w.c.c},${w.c.r}`))
    const first = wrong.filter((w) => !(w.c.f && (tokens(w.c.f) || []).some((t) => { if (t.t !== 'ref' || (t.sheet && t.sheet.toLowerCase() !== s.name.toLowerCase())) return false; const m = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(t.v); if (!m) return false; for (const k of bad) { const [c, r] = k.split(',').map(Number); if (c >= colOf(m[1]) && c <= colOf(m[3] || m[1]) && r >= +m[2] && r <= +(m[4] || m[2]) && !(c === w.c.c && r === w.c.r)) return true } return false })))
    const kinds = new Map<string, typeof wrong>()
    for (const w of first.length ? first : wrong) kinds.set(`${w.e}|${w.c.c}`, [...(kinds.get(`${w.e}|${w.c.c}`) || []), w])
    for (const l of kinds.values()) out.push({ of: 'formula', at: `${place(s, l[0].c)}${l.length > 1 ? ` and ${l.length - 1} more` : ''}`, text: l[0].e })

    // ----- each column -----
    const cols = new Map<number, Cell[]>()
    for (const c of cells) { const l = cols.get(c.c); if (l) l.push(c); else cols.set(c.c, [c]) }
    for (const [k, l] of cols) {
      l.sort((a, b) => a.r - b.r)
      const w = s.cols.find((q) => k >= q.a && k <= q.b)
      if (w?.hidden || w?.w === 0) continue
      // Numbers that are only words.
      const asked: Cell[] = [], numbers = l.filter((c) => typeof c.v === 'number' && !c.f && !dated(looks[c.s]?.fmt)).length
      for (const c of l) if (c.text && typeof c.v === 'string' && /^\s*[-+(\u2212\u2013]?\s*(?:[€$£]|EUR|USD|CHF)?\s*[-\u2212]?\d[\d.,'\u00a0 ]*\)?\s*(?:[€$£%]|EUR|USD|CHF)?\s*$/.test(c.v) && !/^\s*0\d/.test(c.v)) asked.push(c)
      if (asked.length) {
        const head = l.filter((c) => c.r < asked[0].r && c.text).pop(), name = head ? String(head.v) : ''
        const values = asked.map((c) => String(c.v).trim())
        const code = values.every((v) => /^\d+$/.test(v)) && (values.every((v) => v.length === values[0].length && v.length > 3) || values.every((v) => +v >= 1900 && +v <= 2100))
        const sum = added.has(`${s.name.toLowerCase()}|${k}`)
        const label = LABEL.test(name) && !MONEY.test(name)
        // Two or three figures among words are an answer, not a column of numbers.
        const others = l.filter((c) => c.text && c !== head && !asked.includes(c) && c.r > (head?.r ?? 0)).length
        if (!label && others <= asked.length && ((sum && !code) || (MONEY.test(name) && !code && asked.length >= 2) || (numbers >= 3 && asked.length >= 1 && numbers >= asked.length && !code) || (asked.length >= 5 && !code && values.some((v) => /[.,]\d/.test(v))))) out.push({ of: 'textnumber', at: `${place(s, asked[0])}${asked.length > 1 ? ` and ${asked.length - 1} more` : ''}`, text: `${name ? `${tidy(name).slice(0, 24)}: ` : ''}${values[0]}` })
      }
      // "4.5 h": a unit makes words of a number, and the sum below it is nothing.
      const units = l.filter((c) => c.text && typeof c.v === 'string' && /^\s*[-+\u2212\u2013]?\d[\d.,]*\s?(?:\p{L}{1,7}\.?|m²|km²|°C)\s*$/u.test(c.v))
      if (units.length >= 3 && added.has(`${s.name.toLowerCase()}|${k}`) && units.length > numbers) out.push({ of: 'textnumber', at: `${place(s, units[0])} and ${units.length - 1} more`, text: String(units[0].v).trim() })
      // Dates of which some are only words: they are not sorted, and no formula sees them.
      const days = l.filter((c) => typeof c.v === 'number' && dated(looks[c.s]?.fmt)).length
      const said = l.filter((c) => c.text && typeof c.v === 'string' && /^\s*(?:\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d\d)|\d{4}-\d\d-\d\d|\d{1,2}\.? (?:jan|feb|mar|apr|ma[iy]|jun|jul|aug|sep|o[ck]t|nov|de[cz])\p{L}*\.? \d{4})\s*$/iu.test(c.v))
      if (days >= 3 && said.length && said.length <= days * 2) out.push({ of: 'textnumber', at: `${place(s, said[0])}${said.length > 1 ? ` and ${said.length - 1} more` : ''}`, text: String(said[0].v).trim() })
      // Too narrow for its numbers.
      const room = Math.trunc((w?.w ?? s.usual) * 7) + 2
      let cut: Cell | undefined, n = 0
      for (const c of l) {
        const o = looks[c.s] || plain
        const v = typeof c.v === 'number' ? c.v : c.f && c.v === null ? ((x) => (typeof x === 'number' ? x : null))(calc.cell(s.name, c.c, c.r)) : null
        if (v === null || o.shrink || s.merged.has(`${c.c},${c.r}`) || s.shut.has(c.r)) continue
        const shown = shownAs(v, o.fmt)
        if (shown && px(shown, o) > room) { cut ||= c; n++ }
      }
      if (cut) out.push({ of: 'narrow', at: `${place(s, cut)}${n > 1 ? ` and ${n - 1} more` : ''}` })
    }

    // ----- each cell's words -----
    let faint = 0, tiny = 0, left = 0
    const short: Cell[] = []
    for (const c of cells) {
      if (typeof c.v !== 'string' && typeof c.v !== 'number') continue
      const words = String(c.v), o = looks[c.s] || plain
      if (c.text && left < 3) { const x = leftover(words, true); if (x) { left++; out.push({ of: 'placeholder', at: place(s, c), text: x }) } }
      if (s.toned.some((q) => c.c >= q[0] && c.c <= q[2] && c.r >= q[1] && c.r <= q[3]) || /^;+$/.test(o.fmt)) continue
      const under = o.ground === null ? [255, 255, 255] as Rgb : o.ground
      if (o.ink && under !== 'unknown' && wordy(words) > 1 && pale(o.ink, under, o.pt) && !faint++) out.push({ of: 'pale', at: place(s, c), text: words })
      if (o.pt < 8.95 && !smallPrint(words) && wordy(words) > 11 && !tiny++) out.push({ of: 'tiny', at: place(s, c), text: words })
      // Made to fit its column, or cut off where the next cell begins.
      if (!c.text || o.wrap || s.shut.has(c.r) || s.merged.has(`${c.c},${c.r}`) || words.includes('\n') || wordy(words) < 12) continue
      const col = s.cols.find((q) => c.c >= q.a && c.c <= q.b), room = Math.trunc((col?.w ?? s.usual) * 7) + 2, run = wide(words.trim(), o.pt, 'calibri', o.bold) * 1.33
      if (col?.hidden || !room) continue
      if (o.shrink) { if (o.pt * room / run < 6.5 && !tiny++) out.push({ of: 'tiny', at: place(s, c), text: words }) }
      else if (run > room * 1.25 + 14 && !o.right && ((n) => !!n && (!!n.f || (n.v !== null && String(n.v) !== '')))(s.cells.get(`${c.c + 1},${c.r}`))) short.push(c)
    }

    if (short.length) out.push({ of: 'cut', at: `${place(s, short[0])}${short.length > 1 ? ` and ${short.length - 1} more` : ''}`, text: String(short[0].v) })

    // ----- what stands on it -----
    for (const a of s.drawn?.k || []) {
      if (!/^(twoCell|oneCell)Anchor$/.test(a.n) || !(kid(a, 'graphicFrame') || kid(a, 'pic'))) continue
      const f = kid(a, 'from'), c0 = num(kid(f, 'col')?.t) + 1, r0 = num(kid(f, 'row')?.t) + 1, t = kid(a, 'to'), e = kid(a, 'ext')
      let c1 = c0, r1 = r0
      if (t) { c1 = num(kid(t, 'col')?.t) + (num(kid(t, 'colOff')?.t) > 150_000 ? 1 : 0); r1 = num(kid(t, 'row')?.t) + (num(kid(t, 'rowOff')?.t) > 90_000 ? 1 : 0) }
      else if (e) {
        let w = num(e.a('cx')) / 9_525 + num(kid(f, 'colOff')?.t) / 9_525
        for (; c1 < c0 + 60; c1++) { const q = s.cols.find((y) => c1 >= y.a && c1 <= y.b); w -= q?.hidden ? 0 : (q?.w ?? s.usual) * 7; if (w < 20) break }
        r1 = r0 + Math.floor((num(e.a('cy')) / 9_525) / 21) - 1
      }
      const under = cells.filter((c) => c.c >= c0 && c.c <= c1 && c.r >= r0 && c.r <= r1 && !s.shut.has(c.r) && (c.f || (c.v !== null && String(c.v).trim())))
      if (under.length >= 3) out.push({ of: 'overlap', at: place(s, under[0]), text: `${kid(a, 'pic') ? 'a picture' : 'a chart'} lies on ${under.length} cells` })
    }
    for (const t of all(s.drawn, 'p')) { const x = leftover([...all(t, 't')].map((q) => q.t).join('')); if (x && left++ < 3) out.push({ of: 'placeholder', at: `the sheet ${s.name}`, text: x }) }
    for (const h of kid(s.body, 'headerFooter')?.k || []) { const x = leftover(h.t.replace(/&[LCRPNDTAFZ]|&"[^"]*"|&\d+/g, ' ').trim()); if (x && left++ < 3) out.push({ of: 'placeholder', at: `the head or foot of ${s.name}`, text: x }) }
    for (const p of all(s.drawn, 'pic')) { const blip = kid(p, 'blipFill', 'blip'); if (blip && lost(z, s.to, blip)) out.push({ of: 'picture', at: `the sheet ${s.name}`, text: kid(p, 'nvPicPr', 'cNvPr')?.a('name') }) }
    for (const g of all(s.drawn, 'chart')) {
      const f = g.a('r:id') ? s.to.get(g.a('r:id')!)?.to : undefined
      const t = f ? tree(z.text(f)) : null
      const title = tidy([...all(kid(t, 'chart', 'title'), 't')].map((x) => x.t).join(''))
      const full = chartFull(t), name = chartLeft(t)
      if (name) out.push({ of: 'placeholder', at: `the sheet ${s.name}`, text: name })
      // Its numbers stand in cells: are there any?
      const refs = [...all(t, 'ser')].map((x) => (kid(x, 'val') || kid(x, 'yVal'))).map((v) => kid(v, 'numRef', 'f')?.t || kid(v, 'strRef', 'f')?.t || '').filter(Boolean)
      const some = refs.map((r) => {
        const m = /^(?:'((?:[^']|'')+)'|([^!'(]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(r.trim())
        if (!m) return /#REF!/.test(r) ? false : null
        const at = by.get((m[1] || m[2]).replace(/''/g, "'").toLowerCase())
        if (!at) return calc.has(m[1] || m[2]) ? null : false
        for (const x of at.cells.values()) if (x.c >= colOf(m[3]) && x.c <= colOf(m[5] || m[3]) && x.r >= +m[4] && x.r <= +(m[6] || m[4]) && ((x.f && x.v === null) || (typeof x.v === 'number' && x.v !== 0))) return true
        return false
      })
      if (!t || (some.length ? some.every((x) => x === false) : full === false)) out.push({ of: 'chart', at: `the sheet ${s.name}`, text: title })
    }
  }
  return out
}

/** A formula that is the same as its neighbour's, so many cells on. */
function moved(f: string, dc: number, dr: number): string {
  return f.replace(/("(?:[^"]|"")*")|(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\d(\p{L}])/giu, (all, str: string | undefined, a: string, c: string, d: string, r: string) => (str ? all : `${a}${a ? c : letters(colOf(c) + dc)}${d}${d ? r : +r + dr}`))
}

const bare = (f: string): string => f.replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]|_.|\*./gi, '')
const dated = (f = ''): boolean => /[dy]|m{2,}|h|(?<![a-z])s{1,2}(?![a-z])/i.test(bare(f)) && !/general/i.test(f)

/** What the number looks like in its cell. '' when it would be made to fit, or is not known here. */
function shownAs(v: number, fmt: string): string {
  if (!fmt || /general/i.test(fmt) || fmt === '@') return ''
  if (dated(fmt)) {
    if (v < 0) return ''
    const f = fmt.split(';')[0].replace(/\[\$[^\]]*\]/g, '').replace(/"([^"]*)"/g, (_a, s: string) => '~'.repeat(s.length)).replace(/\\(.)/g, '$1').replace(/_.|\*./g, '')
    return f.replace(/\[h+\]/gi, '24').replace(/yyyy|e/gi, '2026').replace(/yy|y/gi, '26').replace(/mmmmm/gi, 'M').replace(/mmmm/gi, 'April').replace(/mmm/gi, 'Apr').replace(/dddd/gi, 'Monday').replace(/ddd/gi, 'Mon').replace(/mm|dd|hh|ss/gi, '28').replace(/(?<![A-Za-z])[mdhs](?![A-Za-z])/gi, '8').replace(/am\/pm/gi, 'PM')
  }
  const part = fmt.split(';'), use = v < 0 && part.length > 1 ? part[1] : v === 0 && part.length > 2 ? part[2] : part[0]
  const lit = use.replace(/\[\$([^\]-]*)[^\]]*\]/g, '$1').replace(/\[[^\]]*\]/g, '').replace(/\\(.)/g, '"$1"').replace(/_./g, ' ').replace(/\*./g, '')
  const core = /[#0?][#0?.,]*(?:E[+-]0+)?/.exec(lit.replace(/"[^"]*"/g, (s) => '~'.repeat(s.length)))
  if (!core || /E[+-]/i.test(core[0]) || lit.includes('/')) return ''
  const dec = (/\.([0#?]+)/.exec(core[0])?.[1].match(/0/g) || []).length, scale = /,+$/.exec(core[0].replace(/\..*/, ''))?.[0].length || 0
  let x = Math.abs(v) * (lit.includes('%') ? 100 : 1) / 1000 ** scale
  if (!Number.isFinite(x)) x = 0
  const [a, d] = x.toFixed(dec).split('.')
  const whole = /,/.test(core[0].replace(/,+$/, '')) ? a.replace(/\B(?=(\d{3})+$)/g, ',') : a
  const said = lit.replace(/"([^"]*)"/g, '$1')
  return (v < 0 && part.length < 2 ? '-' : '') + said.replace(/[#0?][#0?.,]*/, whole + (d ? `.${d}` : ''))
}
/** Pixels, at the size a sheet is measured in: a figure of 11 points is 7 wide. */
const px = (s: string, o: Look): number => { let w = 0; for (const c of s) w += /\d/.test(c) ? 7.4 : /[.,' :]/.test(c) ? 3.7 : /[-/()]/.test(c) ? 4.6 : c === '%' ? 10.5 : wide(c, 11, 'calibri') * 1.33; return w * (o.pt / 11) * (o.bold ? 1.03 : 1) }
