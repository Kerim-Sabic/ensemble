// The words of a PDF, page by page, in the order they were set, and where on the page each stands.
import { Font } from './pdf-font'
import { isDict, Lexer, Name, Op, PdfFile, Ref, Stream, type Dict, type Val } from './pdf-file'
import type { Doc, Piece } from './types'

type M = [number, number, number, number, number, number]
const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]
const ONE: M = [1, 0, 0, 1, 0, 0]

/** One line of text as it was set. `at` holds for every letter where it begins; `end` where the last one ends. */
export interface Line { text: string; at: { x: number; y: number }[]; end: { x: number; y: number }; size: number; bold: boolean; ux: number; uy: number
  /** Only when a page is looked over (over/pdf.ts): its colour (null: not known), when it was set, and what it is cut to. */
  ink?: Rgb | null; a?: number; n?: number; clip?: Area4 | null; hidden?: boolean }
export type Rgb = [number, number, number]
export type Area4 = [number, number, number, number]
/** Something painted: `c` null for a picture or anything whose colour is not one. `whole`: it fills its box. */
export interface Area { at: Area4; c: Rgb | null; a: number; n: number; whole: boolean; picture?: boolean }
export interface Sheet { areas?: Area[]; lines: Line[]; pictures: number; box: [number, number, number, number]; turn: number }

const GLYPHS_MAX = 300_000
const PAGES_MAX = 3000
const TIME_MAX = 25_000

/** A page's drawing, followed for its text alone. */
class Reader {
  lines: Line[] = []
  pictures = 0
  private line: Line | null = null
  private count = 0
  private fonts = new Map<Val, Font>()

  areas: Area[] = []
  private n = 0
  private hue: { ink: Rgb | null; a: number; clip: Area4 | null; hidden: boolean } | null = null

  /** `see`: what is painted is followed too, and the colour of the words. */
  constructor(private f: PdfFile, private until: number, private see = false) {}

  private space(res: Dict, name: Val | undefined): 'plain' | 'other' {
    const n = name instanceof Name ? name.s : ''
    if (/^(DeviceGray|DeviceRGB|DeviceCMYK|G|RGB|CMYK|CalRGB|CalGray)$/.test(n)) return 'plain'
    const v = this.f.get(this.f.dict(res.ColorSpace)[n]), kind = Array.isArray(v) ? this.f.get(v[0]) : v
    return kind instanceof Name && /^(DeviceGray|DeviceRGB|DeviceCMYK|ICCBased|CalRGB|CalGray)$/.test(kind.s) ? 'plain' : 'other'
  }

  fresh(): void { this.areas = []; this.n = 0; this.hue = null; this.lines = []; this.pictures = 0; this.line = null; this.count = 0 }

  private font(res: Dict, name: string): Font | null {
    const at = this.f.dict(res.Font)[name]
    if (at === undefined) return null
    const key = at instanceof Ref ? at.n : at
    let font = this.fonts.get(key)
    if (!font) this.fonts.set(key, (font = new Font(this.f, this.f.dict(at))))
    return font
  }

  private put(text: string, m: M, ax: number, ay: number): void {
    const x = m[4], y = m[5], size = Math.hypot(m[2], m[3]) || 1, far = Math.hypot(ax, ay)
    const ux = far > 1e-6 ? ax / far : Math.hypot(m[0], m[1]) ? m[0] / Math.hypot(m[0], m[1]) : 1, uy = far > 1e-6 ? ay / far : 0
    let l = this.line
    if (l && l.text) {
      const dx = x - l.end.x, dy = y - l.end.y, along = dx * l.ux + dy * l.uy, off = Math.abs(dy * l.ux - dx * l.uy)
      const last = l.at[l.at.length - 1]
      // The same letter set twice, a hair apart: that is how some programs make bold.
      if (l.text.endsWith(text) && Math.hypot(x - last.x, y - last.y) < size * 0.12 && text.trim()) return
      const same = ux * l.ux + uy * l.uy > 0.97 && off < Math.max(size, l.size) * 0.4
      if (!same || along < -size * 0.7) l = this.line = null
      else if (along > size * 1.7) this.add(l, '\t', l.end)
      else if (along > size * 0.17 && !/\s$/.test(l.text) && text !== ' ') this.add(l, ' ', l.end)
    }
    if (!l) { if (!text.trim()) return; l = this.line = { text: '', at: [], end: { x, y }, size, bold: false, ux, uy, ...(this.hue ? { ...this.hue, n: ++this.n } : {}) }; this.lines.push(l) }
    for (let i = 0; i < text.length; i++) l.at.push({ x: x + (ax * i) / text.length, y: y + (ay * i) / text.length })
    l.text += text
    l.end = { x: x + ax, y: y + ay }
    l.size = Math.max(l.size, size)
  }
  private add(l: Line, c: string, at: { x: number; y: number }): void { l.text += c; l.at.push(at) }

  run(data: Buffer, res: Dict, ctm: M, depth = 0): void {
    const { f } = this
    const lex = new Lexer(data)
    let a: Val[] = []
    let g = { ctm, font: null as Font | null, size: 1, c: 0, w: 0, h: 1, lead: 0, rise: 0, ink: [0, 0, 0] as Rgb | null, plain: true, a: 1, clip: null as Area4 | null, mode: 0 }
    const box: Area4 = [Infinity, Infinity, -Infinity, -Infinity]
    let whole = true, some = false, cut = false
    const point = (x: number, y: number): void => { const px = x * g.ctm[0] + y * g.ctm[2] + g.ctm[4], py = x * g.ctm[1] + y * g.ctm[3] + g.ctm[5]; box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], py); box[2] = Math.max(box[2], px); box[3] = Math.max(box[3], py); some = true }
    const inside = (b: Area4, c: Area4 | null): Area4 => (c ? [Math.max(b[0], c[0]), Math.max(b[1], c[1]), Math.min(b[2], c[2]), Math.min(b[3], c[3])] : [...b])
    const laid = (at: Area4, c: Rgb | null, full: boolean, picture = false): void => { const b = inside(at, g.clip); if (b[2] - b[0] > 0.5 && b[3] - b[1] > 0.5 && this.areas.length < 20_000) this.areas.push({ at: b, c, a: g.a, n: ++this.n, whole: full, ...(picture ? { picture } : {}) }) }
    const done = (fill: boolean): void => { if (some && fill) laid(box, g.ink, whole); if (cut && some) g.clip = inside(box, g.clip); box[0] = box[1] = Infinity; box[2] = box[3] = -Infinity; some = cut = false; whole = true }
    const colour = (v: number[]): Rgb | null => (v.length === 1 ? [v[0] * 255, v[0] * 255, v[0] * 255] : v.length === 3 ? [v[0] * 255, v[1] * 255, v[2] * 255] : v.length === 4 ? [255 * (1 - v[0]) * (1 - v[3]), 255 * (1 - v[1]) * (1 - v[3]), 255 * (1 - v[2]) * (1 - v[3])] : null)
    const held: (typeof g)[] = []
    let tm: M = ONE, tl: M = ONE
    const n = (i: number): number => { const v = a[i]; return typeof v === 'number' ? v : 0 }
    const move = (x: number, y: number): void => { tl = mul([1, 0, 0, 1, x, y], tl); tm = tl }
    const show = (s: Val): void => {
      if (!Buffer.isBuffer(s) || !g.font || this.count > GLYPHS_MAX) return
      if (this.see) {
        const h = this.hue
        if (!h || h.ink !== g.ink || h.a !== g.a || h.clip !== g.clip || h.hidden !== (g.mode === 3 || g.mode === 7)) { this.line = null; this.hue = { ink: g.ink, a: g.a, clip: g.clip, hidden: g.mode === 3 || g.mode === 7 } }
      }
      for (const ch of g.font.read(s)) {
        this.count++
        const wide = (ch.width * g.size + g.c + (ch.space ? g.w : 0)) * g.h
        const m = mul(mul([g.size * g.h, 0, 0, g.size, 0, g.rise], tm), g.ctm)
        const t = mul(tm, g.ctm), clean = (ch.width * g.size) * g.h
        this.put(ch.text, m, clean * t[0], clean * t[1])
        if (g.font.bold && this.line) this.line.bold = true
        tm = mul([1, 0, 0, 1, wide, 0], tm)
      }
    }
    while (!lex.done) {
      const v = lex.next(false)
      if (!(v instanceof Op)) { a.push(v); if (a.length > 200) a = a.slice(-50); continue }
      if (this.see) switch (v.s) {
        case 'g': case 'rg': case 'k': g.ink = colour(a.filter((x): x is number => typeof x === 'number')); g.plain = true; break
        case 'cs': g.plain = this.space(res, a[0]) === 'plain'; g.ink = g.plain ? [0, 0, 0] : null; break
        case 'sc': case 'scn': g.ink = g.plain ? colour(a.filter((x): x is number => typeof x === 'number')) : null; break
        case 'Tr': g.mode = n(0); break
        case 're': point(n(0), n(1)); point(n(0) + n(2), n(1) + n(3)); break
        case 'm': case 'l': point(n(0), n(1)); break
        case 'c': case 'v': case 'y': whole = false; for (let i = 0; i + 1 < a.length; i += 2) point(n(i), n(i + 1)); break
        case 'W': case 'W*': cut = true; break
        case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': done(true); break
        case 'S': case 's': case 'n': done(false); break
        case 'sh': laid(g.clip || [-1e5, -1e5, 1e5, 1e5], null, true); break
        case 'gs': { const x = a[0] instanceof Name ? f.dict(f.dict(res.ExtGState)[a[0].s]) : {}, ca = f.get(x.ca); if (typeof ca === 'number') g.a = ca; break }
      }
      switch (v.s) {
        case 'q': if (held.length < 200) held.push({ ...g }); break
        case 'Q': g = held.pop() || g; break
        case 'cm': g.ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], g.ctm); break
        case 'BT': tm = tl = ONE; break
        case 'Tf': { const name = a[a.length - 2]; if (name instanceof Name) g.font = this.font(res, name.s); g.size = n(a.length - 1); break }
        case 'Td': move(n(0), n(1)); break
        case 'TD': g.lead = -n(1); move(n(0), n(1)); break
        case 'Tm': tm = tl = [n(0), n(1), n(2), n(3), n(4), n(5)]; break
        case 'T*': move(0, -g.lead); break
        case 'Tc': g.c = n(0); break
        case 'Tw': g.w = n(0); break
        case 'Tz': g.h = n(0) / 100; break
        case 'TL': g.lead = n(0); break
        case 'Ts': g.rise = n(0); break
        case 'Tj': show(a[a.length - 1]); break
        case "'": move(0, -g.lead); show(a[a.length - 1]); break
        case '"': g.w = n(0); g.c = n(1); move(0, -g.lead); show(a[a.length - 1]); break
        case 'TJ': { const list = a[a.length - 1]; if (Array.isArray(list)) for (const x of list) if (typeof x === 'number') tm = mul([1, 0, 0, 1, (-x / 1000) * g.size * g.h, 0], tm); else show(x); break }
        case 'gs': { const name = a[0], gs = name instanceof Name ? f.dict(f.dict(res.ExtGState)[name.s]) : {}, font = f.get(gs.Font); if (Array.isArray(font)) { const key = font[0] instanceof Ref ? font[0].n : font[0]; g.font = this.fonts.get(key) || new Font(f, f.dict(font[0])); this.fonts.set(key, g.font); g.size = Number(f.get(font[1])) || g.size } break }
        case 'Do': {
          const name = a[a.length - 1], x = name instanceof Name ? f.get(f.dict(res.XObject)[name.s]) : null
          if (!(x instanceof Stream)) break
          const kind = f.get(x.dict.Subtype)
          if (kind instanceof Name && kind.s === 'Image') { this.pictures++; if (this.see) { some = false; box[0] = box[1] = Infinity; box[2] = box[3] = -Infinity; point(0, 0); point(1, 1); point(0, 1); point(1, 0); laid(box, null, true, true); some = false; box[0] = box[1] = Infinity; box[2] = box[3] = -Infinity } }
          else if (depth < 8 && performance.now() < this.until) {
            const m = f.get(x.dict.Matrix), own = f.get(x.dict.Resources)
            this.run(f.data(x), isDict(own) ? own : res, Array.isArray(m) && m.length === 6 ? mul(m.map((k) => Number(f.get(k))) as M, g.ctm) : g.ctm, depth + 1)
          }
          break
        }
        case 'ID': {
          // A small picture written into the drawing itself: over it, to its end.
          let at = lex.at + 1
          for (;;) { at = data.indexOf('EI', at); if (at < 0) { lex.at = data.length; break } if (/\s/.test(String.fromCharCode(data[at - 1])) && (at + 2 >= data.length || /\s/.test(String.fromCharCode(data[at + 2])))) { lex.at = at + 2; break } at += 2 }
          this.pictures++
          if (this.see) { point(0, 0); point(1, 1); laid(box, null, true, true); some = false; box[0] = box[1] = Infinity; box[2] = box[3] = -Infinity }
          break
        }
      }
      a = []
      if (this.count > GLYPHS_MAX || performance.now() > this.until) return
    }
  }
}

function pagesOf(f: PdfFile): { page: Dict; res: Dict; box: number[]; turn: number; ref: Ref | null }[] {
  const out: { page: Dict; res: Dict; box: number[]; turn: number; ref: Ref | null }[] = []
  const seen = new Set<number>()
  const walk = (v: Val | undefined, from: { res: Dict; box: number[]; turn: number }, depth: number): void => {
    if (v instanceof Ref) { if (seen.has(v.n)) return; seen.add(v.n) }
    const d = f.dict(v)
    const res = f.get(d.Resources), box = f.get(d.CropBox) || f.get(d.MediaBox)
    const mine = { res: isDict(res) ? res : from.res, box: Array.isArray(box) && box.length === 4 ? box.map((x) => Number(f.get(x))) : from.box, turn: typeof f.get(d.Rotate) === 'number' ? Number(f.get(d.Rotate)) : from.turn }
    const kids = f.get(d.Kids)
    if (Array.isArray(kids) && depth < 50) { for (const k of kids) if (out.length < PAGES_MAX) walk(k, mine, depth + 1) }
    else if (Object.keys(d).length) out.push({ page: d, ...mine, ref: v instanceof Ref ? v : null })
  }
  const first = { res: {}, box: [0, 0, 612, 792], turn: 0 }
  walk(f.dict(f.trailer.Root).Pages, first, 0)
  // No table of contents that holds: every page there is, in the order of the file.
  if (!out.length) for (const [n, o] of f.all()) if (isDict(o.val) && o.val.Type instanceof Name && o.val.Type.s === 'Page') walk(new Ref(n, 0), first, 50)
  return out
}

function draw(f: PdfFile, r: Reader, p: ReturnType<typeof pagesOf>[number]): Sheet {
  r.fresh()
  const c = f.get(p.page.Contents)
  const parts = (Array.isArray(c) ? c.map((x) => f.get(x)) : [c]).filter((x): x is Stream => x instanceof Stream).map((x) => f.data(x))
  if (parts.length) r.run(parts.length === 1 ? parts[0] : Buffer.concat(parts.flatMap((x) => [x, Buffer.from('\n')])), p.res, ONE)
  return { lines: r.lines.filter((l) => l.text.trim()), pictures: r.pictures, ...(r.areas.length ? { areas: r.areas } : {}), box: p.box as Sheet['box'], turn: ((p.turn % 360) + 360) % 360 }
}

const median = (a: number[]): number => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : 0)
const wordy = (s: string): string => s.replace(/[\u00ad\u200b\ufeff]/g, '').replace(/[ \u00a0]+/g, ' ').replace(/ ?\t ?/g, ' | ').trim()
/** Lines at the edge of a page that come again on most others, whatever their number. */
const alike = (s: string): string => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()

export function pdf(b: Buffer): Doc {
  let f: PdfFile
  try { f = new PdfFile(b) } catch (e) { return { title: '', pieces: [], not: (e as Error).message === 'locked' ? 'locked' : 'broken' } }
  const list = pagesOf(f)
  if (!list.length) return { title: '', pieces: [], not: 'broken' }
  const until = performance.now() + TIME_MAX
  const r = new Reader(f, until)
  const sheets: Sheet[] = []
  for (const p of list) { if (performance.now() > until) break; try { sheets.push(draw(f, r, p)) } catch { sheets.push({ lines: [], pictures: 0, box: [0, 0, 612, 792], turn: 0 }) } }

  const edge = new Map<string, number>()
  const edges = (s: Sheet): Line[] => { const by = [...s.lines].sort((x, y) => y.at[0].y - x.at[0].y); return [...new Set([...by.slice(0, 2), ...by.slice(-2)])] }
  if (sheets.length > 2) for (const s of sheets) for (const k of new Set(edges(s).map((l) => alike(l.text)))) edge.set(k, (edge.get(k) || 0) + 1)
  const sizes: number[] = []
  for (const s of sheets) for (const l of s.lines) if (l.text.length > 30) sizes.push(l.size)
  const usual = median(sizes) || 10

  const pieces: Piece[] = []
  const blank: number[] = []
  let garbled = 0, letters = 0, name = '', top = '', biggest = 0
  sheets.forEach((s, i) => {
    const out = new Set(sheets.length > 2 ? edges(s).filter((l) => (edge.get(alike(l.text)) || 0) >= Math.max(3, sheets.length * 0.6)) : [])
    const lines = s.lines.filter((l) => !out.has(l))
    const all = lines.reduce((n, l) => n + l.text.length, 0)
    if (all < 12 && s.pictures) { blank.push(i + 1); return }
    const steps: number[] = []
    for (let k = 1; k < lines.length; k++) { const d = lines[k - 1].at[0].y - lines[k].at[0].y; if (d > 0 && d < usual * 4) steps.push(d) }
    // Within a paragraph the lines stand closest.
    const step = steps.sort((x, y) => x - y)[Math.floor(steps.length * 0.3)] || usual * 1.3
    let text = ''
    const close = (): void => { const t = text.trim(); if (t) pieces.push({ kind: 'page', n: i + 1, ...(name ? { name } : {}), text: t }); text = '' }
    let was: Line | null = null
    for (const l of lines) {
      const said = wordy(l.text)
      if (!said) continue
      for (const c of said) { letters++; if (c === '\ufffd') garbled++ }
      const heading = said.length < 110 && l.size > usual * 1.1 && /\p{L}{2}/u.test(said) && !said.includes(' | ')
      if (heading) {
        // A heading of two lines is one heading.
        if (was && was.size === l.size && !text.trim() && name) { name = `${name} ${said}`; was = l; continue }
        close()
        if (!i && l.size > biggest) { biggest = l.size; top = said }
        name = said
        was = l
        continue
      }
      const gap = was ? was.at[0].y - l.at[0].y : 0
      const soft = !!was && /\u00ad\s*$/.test(was.text)
      if (!text) text = said
      else if (soft || (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(said) && gap < step * 1.35)) text = text.replace(/-$/, '') + said
      else if (gap > step * 1.3 || (was && Math.abs(was.size - l.size) > usual * 0.15)) text += '\n\n' + said
      else if (said.includes(' | ') || was?.text.includes('\t')) text += '\n' + said
      // A new column, or the same height again: the sentence goes on.
      else text += ' ' + said
      was = l
    }
    close()
  })
  const info = f.dict(f.trailer.Info), t = f.get(info.Title)
  // A title in a locked file is locked too, and not worth the trouble.
  const given = Buffer.isBuffer(t) && !f.locked ? (t[0] === 0xfe && t[1] === 0xff ? Buffer.from(t.subarray(2, t.length - (t.length % 2))).swap16().toString('utf16le') : t[0] === 0xef && t[1] === 0xbb ? t.toString('utf8', 3) : t.toString('latin1')).trim() : ''
  const title = given && !/^(?:untitled|unbenannt|microsoft word|about:blank|\(?anonymous\)?)/i.test(given) && !/\.\w{2,5}$/.test(given) ? given.slice(0, 200) : top
  if (letters && garbled / letters > 0.3) return { title, pieces: [], of: list.length, pictures: list.length, blank: sheets.map((_, i) => i + 1), not: 'picture' }
  return { title, pieces, of: list.length, ...(blank.length ? { pictures: blank.length, blank } : {}), ...(pieces.length ? {} : { not: blank.length ? ('picture' as const) : b.subarray(-2048).includes('startxref') ? ('empty' as const) : ('broken' as const) }) }
}

export interface Mark { x: number; y: number; w: number; h: number }

/** Where on a page some words stand: one box for each line they run over, in the page's own measure. */
export function find(b: Buffer, n: number, words: string): { boxes: Mark[]; box: Sheet['box']; turn: number } | null {
  const f = new PdfFile(b), list = pagesOf(f), p = list[n - 1]
  if (!p) return null
  const s = draw(f, new Reader(f, performance.now() + 8000), p)
  // Letters and figures alone are compared: spaces, hyphens and line ends differ from how the words were joined.
  const sound = (c: string): boolean => /[\p{L}\p{N}]/u.test(c)
  let page = ''
  const spot: { l: number; i: number }[] = []
  s.lines.forEach((l, k) => { for (let i = 0; i < l.text.length; i++) if (sound(l.text[i])) { page += l.text[i].toLowerCase().slice(0, 1); spot.push({ l: k, i }) } })
  const wanted = [...words].filter(sound).map((c) => c.toLowerCase().slice(0, 1)).join('')
  if (wanted.length < 2) return null
  let from = page.indexOf(wanted), size = wanted.length
  // Not all of it on this page, or cut: as much of its beginning as there is.
  for (let part = wanted.length; from < 0 && (part = Math.floor(part * 0.7)) > 14;) { from = page.indexOf(wanted.slice(0, part)); size = part }
  if (from < 0) return null
  const boxes: Mark[] = []
  for (let k = from; k < from + size;) {
    const { l, i } = spot[k]
    let z = k
    while (z + 1 < from + size && spot[z + 1].l === l) z++
    const line = s.lines[l], a = line.at[i], e = line.at[spot[z].i + 1] || line.end
    const down = line.size * 0.24, up = line.size * 0.78
    const xs = [a.x, e.x], ys = [a.y, e.y]
    const flat = Math.abs(line.uy) < 0.5
    boxes.push(flat ? { x: Math.min(...xs), y: Math.min(...ys) - down, w: Math.abs(e.x - a.x), h: line.size + 0.02 * line.size } : { x: Math.min(...xs) - up, y: Math.min(...ys), w: line.size, h: Math.abs(e.y - a.y) })
    k = z + 1
  }
  return { boxes, box: s.box, turn: s.turn }
}

/** Every page with what is painted on it, for a look over it. Null: locked or broken. */
export function painted(b: Buffer, ms = 6_000): Sheet[] | null {
  let f: PdfFile
  try { f = new PdfFile(b) } catch { return null }
  const until = performance.now() + ms, r = new Reader(f, until, true), out: Sheet[] = []
  for (const p of pagesOf(f)) { if (performance.now() > until || out.length >= 200) break; out.push(draw(f, r, p)) }
  return out
}

export { pagesOf }
