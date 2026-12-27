// A Word file looked over from its XML. Word breaks the pages itself, so a place is named by the heading or the words
// it stands at, and only what holds on every page is said.
import { Zip } from '../zip'
import { all, blend, chartFull, chartLeft, type Fault, hex, kid, kids, leftover, lines, links, type Node, num, pale, type Rgb, smallPrint, theme, tidy, tree, wordy } from './common'
import { lost } from './slides'

interface Style { based?: string; pt?: number; ink?: Rgb | 'auto'; bold?: boolean; face?: string; heading?: boolean; title?: boolean; ground?: Rgb; name: string }
const TW = 20, EMU = 12_700
const MARKER: Record<string, string> = { black: '000000', blue: '0000FF', cyan: '00FFFF', green: '00FF00', magenta: 'FF00FF', red: 'FF0000', yellow: 'FFFF00', white: 'FFFFFF', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0' }

export function lookOverWord(b: Buffer): Fault[] {
  const z = new Zip(b), out: Fault[] = []
  const doc = tree(z.text('word/document.xml')), body = kid(doc, 'body')
  if (!body) throw new Error('no document')
  const to = links(z, 'word/document.xml')
  const named = theme(z, [...to.values()].find((l) => l.type === 'theme')?.to)
  const colour = (c: Node | undefined): Rgb | 'auto' | undefined => {
    if (!c) return undefined
    const th = c.a('w:themeColor')
    if (th) { const t = named.get(({ text1: 'dk1', background1: 'lt1', text2: 'dk2', background2: 'lt2', dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', hyperlink: 'hlink' } as Record<string, string>)[th] || th); if (c.a('w:themeTint') || c.a('w:themeShade')) return hex(c.a('w:val')) || undefined; if (t) return t }
    return c.a('w:val') === 'auto' ? 'auto' : hex(c.a('w:val')) || undefined
  }
  const on = (n: Node | undefined): boolean | undefined => (n ? !/^(0|false|off)$/.test(n.a('w:val') || '1') : undefined)
  const shade = (p: Node | undefined): Rgb | undefined => { const s = kid(p, 'shd'); return s && s.a('w:val') !== 'nil' ? hex(s.a('w:fill')) || undefined : undefined }
  const props = (r: Node | undefined, p?: Node): Partial<Style> => ({ pt: kid(r, 'sz') ? num(kid(r, 'sz')!.a('w:val')) / 2 : undefined, ink: colour(kid(r, 'color')), bold: on(kid(r, 'b')), face: kid(r, 'rFonts')?.a('w:ascii'), ground: shade(r) || shade(p) })
  const styles = new Map<string, Style>()
  const sheet = tree(z.text('word/styles.xml'))
  let usualId = ''
  for (const s of kids(sheet, 'style')) {
    const id = s.a('w:styleId') || '', name = kid(s, 'name')?.a('w:val') || id
    if (s.a('w:type') === 'paragraph' && /^(1|true)$/.test(s.a('w:default') || '')) usualId = id
    styles.set(id, { ...props(kid(s, 'rPr'), kid(s, 'pPr')), based: kid(s, 'basedOn')?.a('w:val'), name, heading: /^(heading|überschrift|titre|título|naslov)\s*\d|^(title|titel|subtitle|untertitel)$/i.test(name) || kid(s, 'pPr', 'outlineLvl') !== undefined, title: /^(title|titel|subtitle|untertitel)$/i.test(name) })
  }
  const base = props(kid(sheet, 'docDefaults', 'rPrDefault', 'rPr'))
  const of = <K extends keyof Style>(id: string | undefined, k: K): Style[K] | undefined => { for (let n = 0, s = styles.get(id || ''); s && n < 12; n++, s = styles.get(s.based || '')) if (s[k] !== undefined) return s[k]; return undefined }

  // ----- the page -----
  // Each part of it may have a paper of its own; what says so stands at its end.
  const sects = [...all(body, 'sectPr')]
  let W = 0, H = 0, L = 0, R = 0, T = 0, part = 0
  const paper = (): void => {
    const s = sects[Math.min(part++, sects.length - 1)], pg = kid(s, 'pgSz'), mar = kid(s, 'pgMar')
    W = num(pg?.a('w:w'), 11_906) / TW; H = num(pg?.a('w:h'), 16_838) / TW; L = num(mar?.a('w:left'), 1_440) / TW; R = num(mar?.a('w:right'), 1_440) / TW; T = num(mar?.a('w:top'), 1_440) / TW
  }
  paper()

  let head = '', where = ''
  const place = (words = ''): string => (where ? where : head ? `under "${head.slice(0, 40)}"` : words ? `at "${words.slice(0, 30)}"` : 'at the beginning')
  const say = (of: Fault['of'], text?: string, at = place(text)): void => { out.push({ of, at, ...(text ? { text: tidy(text).slice(0, 80) } : {}) }) }

  interface P { words: string; style: string; heading: boolean; title: boolean; bold: boolean; pt: number; list: boolean; table: boolean; banner?: boolean; drawn: boolean; breakFirst: boolean; breakLast: boolean; breaks: number; at: string; lead: string }
  const list: P[] = []
  let tables = 0, tinyIn = 0, tinySaid = 0, paleSaid = 0, paleIn = 0, filled = 0
  /** What Word asks for where nothing was entered. */
  const asked: { words: string; at: string }[] = []
  const asks = (n: Node): boolean => { const pr = kid(n, 'sdtPr'); if (!pr || kid(pr, 'docPartObj')) return false; const s = kid(pr, 'showingPlcHdr'); if (!on(s)) { filled++; return false } const words = tidy([...all(kid(n, 'sdtContent'), 't')].map((x) => x.t).join('')); if (words) asked.push({ words, at: place(words) }); return !!words }

  const paragraph = (p: Node, table: Rgb | null | undefined, small: boolean): P => {
    const pr = kid(p, 'pPr'), id = kid(pr, 'pStyle')?.a('w:val') || usualId
    const heading = !!of(id, 'heading') || (kid(pr, 'outlineLvl') !== undefined && num(kid(pr, 'outlineLvl')!.a('w:val'), 9) < 9)
    let words = '', letters = 0, bold = 0, breaks = 0, first = false, last = false, drawnHere = false, big = 0
    const tiny: string[] = [], faint: string[] = []
    const ground = shade(pr) || of(id, 'ground') || table
    const runs = function* (n: Node): Generator<Node> { for (const c of n.k) { if (c.n === 'r') yield c; else if (/^(hyperlink|ins|smartTag|sdt|sdtContent|fldSimple)$/.test(c.n)) yield* runs(c) } }
    let field = 0, lead = '', open = true
    for (const r of runs(p)) {
      const rp = kid(r, 'rPr'), rs = kid(rp, 'rStyle')?.a('w:val'), own = props(rp)
      if (on(kid(rp, 'vanish'))) continue
      const pt = own.pt ?? of(rs, 'pt') ?? of(id, 'pt') ?? base.pt ?? 10
      const ink = own.ink ?? of(rs, 'ink') ?? of(id, 'ink') ?? base.ink ?? 'auto'
      const thick = own.bold ?? of(rs, 'bold') ?? of(id, 'bold') ?? false
      let text = ''
      for (const x of r.k) {
        if (x.n === 'fldChar') field += x.a('w:fldCharType') === 'begin' ? 1 : x.a('w:fldCharType') === 'end' ? -1 : 0
        else if (x.n === 't') text += x.t
        else if (x.n === 'tab') text += ' '
        else if (x.n === 'br') { if (x.a('w:type') === 'page') { breaks++; if (!words.trim() && !text.trim() && !drawnHere) first = true; last = true } else text += '\n' }
        else if (/^(drawing|pict|object|AlternateContent)$/.test(x.n)) { drawnHere = true; last = false }
      }
      if (!text) continue
      if (open && thick) { lead += text; if (text.includes('\n')) open = false } else if (open) { if (!/^\s*\n/.test(text)) lead = ''; open = false }
      words += text
      const n = wordy(text)
      if (text.trim()) last = false
      if (!n) continue
      letters += n
      big = Math.max(big, pt)
      if (thick) bold += n
      if (kid(rp, 'vertAlign')) continue
      if (pt < 8.95) tiny.push(text)
      const high = kid(rp, 'highlight')?.a('w:val'), under = own.ground || (high && high !== 'none' ? undefined : ground)
      // Word turns ink of no set colour white on a dark cell by itself, but not under a marker.
      const marked = high && high !== 'none' ? hex(MARKER[high]) : null
      if (marked) { if (pale(ink === 'auto' ? [0, 0, 0] : ink, marked, pt)) faint.push(text) }
      else if (ink !== 'auto' && !(high && high !== 'none') && under !== null) { const g = under || [255, 255, 255] as Rgb; if (pale(blend(ink, g, 1), g, pt)) faint.push(text) }
    }
    words = words.trim()
    // Of a table that is too small, one word is enough.
    const small_ = small && tinyIn === tables ? 0 : tiny.reduce((n, t) => n + wordy(t), 0)
    // For a source or a note 7 and 8 point are usual.
    if (small_ > 11 && small_ > letters * 0.4 && !(smallPrint(words) && !tooSmall(p, id)) && tinySaid++ < 2) { say('tiny', words); if (small) tinyIn = tables }
    // Of one table once.
    if (faint.reduce((n, t) => n + wordy(t), 0) > 2 && !(small && paleIn === tables) && paleSaid++ < 3) { say('pale', faint.join('')); if (small) paleIn = tables }
    const prompt = [...all(p, 'sdt')].filter(asks).length > 0, left = prompt ? '' : leftover(words)
    if (left) say('placeholder', left, place(words))
    if (/^(error!|fehler!) |error! (reference source|bookmark) not|fehler! (verweisquelle|textmarke)/i.test(words)) say('formula', words)
    const numbered = !!kid(pr, 'numPr') || of(id, 'name')?.toLowerCase().includes('list') || false
    if (heading && words) head = words
    return { words, style: id, heading, title: !!of(id, 'title'), bold: letters > 0 && bold >= letters * 0.95, pt: big, list: numbered, table: table !== undefined, drawn: drawnHere, breakFirst: first || !!on(kid(pr, 'pageBreakBefore')), breakLast: last, breaks, at: place(words), lead: words.length > lead.length + 40 ? lead.trim() : '' }
  }
  const tooSmall = (p: Node, id: string): boolean => { const all_ = [...all(p, 'r')].filter((r) => wordy([...all(r, 't')].map((t) => t.t).join(''))); return all_.length > 0 && all_.every((r) => (props(kid(r, 'rPr')).pt ?? of(id, 'pt') ?? base.pt ?? 10) < 7.45) }

  const drawing = (n: Node): void => {
    for (const blip of all(n, 'blip')) if (lost(z, to, blip)) say('picture', [...all(n, 'docPr')][0]?.a('descr') || [...all(n, 'docPr')][0]?.a('name'))
    for (const v of all(n, 'imagedata')) { const l = to.get(v.a('r:id') || ''); if (!l || (!l.out && !z.has(l.to))) say('picture') }
    for (const c of all(n, 'chart')) if (c.a('r:id')) { const f = to.get(c.a('r:id')!)?.to, t = f ? tree(z.text(f)) : null; if (!t || chartFull(t) === false) say('chart', [...all(kid(t, 'chart', 'title'), 't')].map((x) => x.t).join('')); const x = chartLeft(t); if (x) say('placeholder', x) }
    for (const i of all(n, 'inline')) { const w = num(kid(i, 'extent')?.a('cx')) / EMU; if (w > W - L + 6) { const d = [...all(i, 'docPr')][0]; say('outside', d?.a('descr') || d?.a('name') || 'a picture') } }
    const spots: { x: number; y: number; w: number; h: number; words: string; full: boolean; behind: boolean }[] = []
    // The words in a box are read like the rest, and count for nothing else.
    for (const t of all(n, 'txbxContent')) { const n_ = list.length, was = head; blocks(t, null, false); list.length = n_; head = was }
    for (const a of all(n, 'anchor')) {
      const e = kid(a, 'extent'), ph = kid(a, 'positionH'), pv = kid(a, 'positionV'), w = num(e?.a('cx')) / EMU, h = num(e?.a('cy')) / EMU
      const words = tidy([...all(a, 't')].map((x) => x.t).join(' ')), ox = kid(ph, 'posOffset')
      if (!ox || !w) continue
      const from = ph?.a('relativeFrom'), x = num(ox.t) / EMU + (from === 'page' ? 0 : from === 'rightMargin' ? W - R : from === 'leftMargin' ? 0 : L)
      const vy = kid(pv, 'posOffset'), y = vy && pv?.a('relativeFrom') === 'page' ? num(vy.t) / EMU : vy && pv?.a('relativeFrom') === 'margin' ? T + num(vy.t) / EMU : NaN
      if (words && (x < -6 || x + w > W + 6 || y < -6 || y + h > H + 6)) say('outside', words)
      else if (!words && [...all(a, 'blip')].length && (x > W - 4 || x + w < 4)) say('outside', 'a picture')
      // A box the text does not make room for lies on it.
      if (words && kid(a, 'wrapNone') && a.a('behindDoc') !== '1' && /^(paragraph|line)$/.test(pv?.a('relativeFrom') || '') && vy) over_.push({ i: list.length, x: x - L, y: num(vy.t) / EMU, w, h, words, room: W - L - R, at: place(words) })
      if (words) { boxed(a, w, h, words); if (!Number.isNaN(y)) spots.push({ x, y, w, h, words, full: !!kid([...all(a, 'spPr')][0], 'solidFill'), behind: a.a('behindDoc') === '1' }) }
    }
    floats.push(...spots)
  }
  const over_: { i: number; x: number; y: number; w: number; h: number; words: string; room: number; at: string }[] = []
  const floats: { x: number; y: number; w: number; h: number; words: string; full: boolean }[] = []
  /** Words in a box of a set height that does not grow. */
  const boxed = (a: Node, w: number, h: number, words: string): void => {
    const pr = [...all(a, 'bodyPr')][0], ps = [...all(a, 'txbxContent')][0]
    if (!pr || !ps || kid(pr, 'spAutoFit')) return
    const room = w - 14.4, inner = h - 7.2
    let tall = 0
    for (const p of kids(ps, 'p')) { const id = kid(p, 'pPr', 'pStyle')?.a('w:val') || usualId, text = [...all(p, 't')].map((x) => x.t).join(''), pt = Math.max(...[...all(p, 'r')].map((r) => props(kid(r, 'rPr')).pt || 0)) || of(id, 'pt') || base.pt || 10; tall += lines(text, room, pt).n * pt * 1.17 }
    if (tall > inner * 1.25 + 8) say('cut', words)
  }

  const table = (t: Node): void => {
    const pr = kid(t, 'tblPr'), grid = kids(kid(t, 'tblGrid'), 'gridCol').reduce((n, c) => n + num(c.a('w:w')), 0) / TW, set = kid(pr, 'tblW')
    const w = set?.a('w:type') === 'dxa' ? Math.max(num(set.a('w:w')) / TW, kid(pr, 'tblLayout')?.a('w:type') === 'fixed' ? grid : 0) : set?.a('w:type') === 'pct' ? 0 : kid(pr, 'tblLayout')?.a('w:type') === 'fixed' ? grid : 0
    if (w > W - L + 8) say('outside', `the table ${tidy([...all(t, 't')].slice(0, 8).map((x) => x.t).join(' ')).slice(0, 40)}`)
    tables++
    const styled = !!kid(pr, 'tblStyle') && !/^(TableNormal|TableGrid|Tabellenraster)$/i.test(kid(pr, 'tblStyle')!.a('w:val') || '')
    const alone = kids(t, 'tr').length === 1 && kids(kid(t, 'tr'), 'tc').length === 1, from = list.length
    for (const row of kids(t, 'tr')) {
      const high = kid(row, 'trPr', 'trHeight'), set_ = high?.a('w:hRule') === 'exact' ? num(high.a('w:val')) / TW : 0
      for (const cell of kids(row, 'tc')) {
        // A style of the table may colour the cell: then its ground is not known (null).
        const g = shade(kid(cell, 'tcPr')) || shade(pr) || (styled ? null : undefined)
        const start = list.length
        blocks(cell, g === undefined ? undefined : g, true)
        if (set_) {
          const cw = num(kid(cell, 'tcPr', 'tcW')?.a('w:w')) / TW, ps = list.slice(start).filter((p) => p.words)
          const tall = ps.reduce((n, p) => n + lines(p.words, Math.max(20, cw - 11), p.pt).n * p.pt * 1.17, 0)
          if (cw && tall > set_ * 1.3 + 4) say('cut', ps[0].words)
        }
      }
    }
    // One bold line in a coloured box is a heading to whoever reads it.
    const only = list.slice(from).filter((p) => p.words)
    if (alone && only.length === 1 && only[0].bold) only[0].banner = true
  }
  function blocks(n: Node, ground?: Rgb | null, small = false): void {
    for (const c of n.k) {
      if (c.n === 'p') { const p = paragraph(c, small ? ground ?? (ground === null ? null : [255, 255, 255]) : undefined, small); p.table = small; list.push(p); for (const x of c.k) if (x.n === 'r') for (const d of x.k) if (/^(drawing|pict|AlternateContent|object)$/.test(d.n)) drawing(d); if (kid(c, 'pPr', 'sectPr')) { const ty = kid(c, 'pPr', 'sectPr', 'type')?.a('w:val'); if (ty !== 'continuous') p.breaks += 0.5; paper() } }
      else if (c.n === 'tbl') table(c)
      else if (c.n === 'sdt') { if (asks(c)) continue; blocks(c, ground, small) }
      else if (/^(sdtContent|ins)$/.test(c.n)) blocks(c, ground, small)
    }
  }
  blocks(body)

  for (let i = 0; i < floats.length; i++) for (let j = i + 1; j < floats.length; j++) {
    const a = floats[i], c = floats[j], w = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x), h = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y)
    if (!c.full && w > 30 && h > 12 && h > Math.min(a.h, c.h) * 0.4) say('overlap', `${a.words.slice(0, 34)} / ${c.words.slice(0, 34)}`)
  }

  for (const f of over_) {
    // From the paragraph it hangs on: where do lines of words run under it?
    let y = 0
    for (const p of list.slice(f.i, f.i + 6)) {
      if (p.table || p.drawn && p.words === '') break
      const m = lines(p.words, f.room, p.pt || 11), high = p.words ? m.n * (p.pt || 11) * 1.15 : 13
      const top = Math.max(y, f.y + 3), end = Math.min(y + high, f.y + f.h - 3), wide_ = p.words ? (m.n > 1 ? f.room : m.w) : 0
      if (end - top > 6 && Math.min(wide_, f.x + f.w) - Math.max(0, f.x) > 20) { say('overlap', `${f.words.slice(0, 34)} / ${p.words.slice(0, 34)}`, f.at); break }
      y += high + 6
      if (y > f.y + f.h) break
    }
  }

  // ----- what stands at the head and the foot of every page -----
  const heads = new Set<string>()
  for (const s of sects.length ? sects : []) for (const k of ['headerReference', 'footerReference']) for (const r of kids(s, k)) {
    const f = to.get(r.a('r:id') || '')?.to
    if (!f || heads.has(f)) continue
    heads.add(f)
    const t = tree(z.text(f)), mine = links(z, f)
    where = k === 'headerReference' ? 'in the header' : 'in the footer'
    for (const blip of all(t, 'blip')) if (lost(z, mine, blip)) { const d = [...all(t, 'docPr')][0]; say('picture', d?.a('descr') || d?.a('name')) }
    for (const v of all(t, 'imagedata')) { const l = mine.get(v.a('r:id') || ''); if (!l || (!l.out && !z.has(l.to))) say('picture') }
    for (const p of all(t, 'p')) { const x = leftover([...all(p, 't')].map((q) => q.t).join('')); if (x) say('placeholder', x) }
    for (const p of all(t, 'p')) {
      const id = kid(p, 'pPr', 'pStyle')?.a('w:val'), rs = [...all(p, 'r')], words = [...all(p, 't')].map((q) => q.t).join('')
      if (wordy(words) > 60 && rs.every((r) => (props(kid(r, 'rPr')).pt ?? of(id, 'pt') ?? base.pt ?? 10) < 7.95)) { say('tiny', words); break }
    }
  }
  where = ''

  // ----- pages with nothing on them -----
  // Since the last break nothing was written: another break leaves a page empty.
  let since = true, start = true
  let near = ''
  for (const p of list) {
    const full = !!p.words || p.drawn || p.table
    if (p.breakFirst && !start && since) { say('emptypage', undefined, near ? `after "${near.slice(0, 40)}"` : 'at the beginning'); since = true }
    else if (p.breakFirst || p.breaks) {
      if (since && !start && !full) say('emptypage', undefined, near ? `after "${near.slice(0, 40)}"` : 'at the beginning')
      else if (p.breaks >= 2 && !p.words) say('emptypage', undefined, `after "${near.slice(0, 40)}"`)
      since = true
    }
    if (full) { if (!p.breakLast) since = false; near = p.words || near; start = false; if (p.breakLast) since = true }
    else if (p.breaks >= 1 || p.breakFirst) start = false
  }
  if (since && !start && list.length > 3 && near) say('emptypage', undefined, 'at the end')
  let run = 0
  for (const p of list) { if (p.words || p.drawn || p.table || p.breaks) run = 0; else if (++run === 32) say('emptypage', undefined, `after "${near.slice(0, 40)}"`) }

  // ----- headings that only look like it -----
  // A form is made of such places; where the others are filled in, or it is one or two, they were forgotten.
  if (asked.length < 3 || filled >= asked.length) for (const a of asked.slice(0, 3)) say('placeholder', a.words, a.at)
  const text = list.filter((p) => !p.table || p.banner)
  const usual = median(text.filter((p) => p.words.length > 80).map((p) => p.pt))
  const fake = text.filter((p, i) => p.bold && !p.heading && (!p.list || p.pt > usual + 0.9) && p.words.length > 2 && p.words.length < 75 && !/[.:;,!?]$/.test(p.words) && wordy(p.words) > 2 && i > 0 && (() => { const n = text.slice(i + 1).find((x) => x.words); return !!n && !n.bold && n.words.length > 40 })())
  // Or a bold line at the top of each paragraph, with a break in the line behind it.
  if (fake.length < 3) { const top = text.filter((p) => !p.heading && !p.list && p.lead.length > 2 && p.lead.length < 75 && !/[.:;,!?]$/.test(p.lead)); if (top.length >= 3) fake.splice(0, fake.length, ...top.map((p) => ({ ...p, words: p.lead }))) }
  const real = text.filter((p) => p.heading && !p.title && p.words).length
  const long = text.reduce((n, p) => n + p.words.length, 0)
  if (fake.length >= 3 && long > 1_500 && (real <= 1 || fake.filter((p) => p.pt > usual + 0.9).length >= 3 && fake.length > real)) out.push({ of: 'heading', at: `${fake.length} of them`, text: fake.slice(0, 3).map((p) => p.words.slice(0, 26)).join(' / ') })
  // A text about such marks is full of them.
  const about = list.some((p) => /\b(?:placeholders?|variables?|strings?|platzhalter|variablen?)\b/i.test(p.words))
  return about ? out.filter((f) => !(f.of === 'placeholder' && /^(?:\{\w+\}|%)/.test(f.text || ''))) : out
}
const median = (a: number[]): number => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : 11)
