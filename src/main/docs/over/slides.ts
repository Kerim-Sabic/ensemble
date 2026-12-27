// A presentation looked over from its file: where each box stands, how far its words run, what lies behind them.
import { Zip } from '../zip'
import { all, blend, chartFull, chartLeft, drawn, type Fault, kid, kids, leftover, lines, links, type Node, num, pale, type Rgb, smallPrint, theme, tidy, tree, wide, wordy } from './common'

const EMU = 12_700
interface Rect { x: number; y: number; w: number; h: number }
interface Run { text: string; pt: number; bold: boolean; face: string; ink: Rgb | null; a: number }
interface Para { runs: Run[]; align: string; before: number; gap: number; left: number; br: number }
interface Box {
  name: string; kind: 'text' | 'picture' | 'chart' | 'table' | 'shape'; at: Rect | null; turned: boolean; paras: Para[]; words: string
  /** What it is filled with: a colour, nothing, or something that cannot be told. */
  fill: Rgb | null | 'unknown'; a: number; line: boolean
  ph?: string; empty?: boolean
  /** Where its words really stand, as far as can be reckoned. */
  ink?: Rect; tall?: number; anchor?: string; fit?: 'shape' | 'shrink'; wrap?: boolean; inset: [number, number, number, number]
}

const PH_KIND = (t: string): 'title' | 'body' | 'other' => (/^(title|ctrTitle)$/.test(t) ? 'title' : /^(dt|ftr|sldNum)$/.test(t) ? 'other' : 'body')

export function lookOverSlides(b: Buffer): Fault[] {
  const z = new Zip(b)
  const out: Fault[] = []
  const show = tree(z.text('ppt/presentation.xml'))
  if (!show) throw new Error('no presentation')
  const size = kid(show, 'sldSz'), W = num(size?.a('cx'), 12_192_000) / EMU, H = num(size?.a('cy'), 6_858_000) / EMU
  const to = links(z, 'ppt/presentation.xml')
  const usual = kid(show, 'defaultTextStyle')
  const parts = new Map<string, { tree: Node | null; to: ReturnType<typeof links> }>()
  const part = (f: string): { tree: Node | null; to: ReturnType<typeof links> } => { let p = parts.get(f); if (!p) parts.set(f, (p = { tree: tree(z.text(f)), to: links(z, f) })); return p }
  const above = (f: string, what: string): string | undefined => [...part(f).to.values()].find((l) => l.type === what)?.to
  const files = kids(kid(show, 'sldIdLst'), 'sldId').map((s) => to.get(s.a('r:id') || '')?.to).filter((f): f is string => !!f)

  files.forEach((file, i) => {
    const at = `slide ${i + 1}`
    const say = (of: Fault['of'], text?: string): void => { out.push({ of, at, ...(text ? { text: tidy(text).slice(0, 80) } : {}) }) }
    const slide = part(file)
    if (!slide.tree) return
    if (slide.tree.a('show') === '0') return
    const lay = above(file, 'slideLayout'), layout = lay ? part(lay) : undefined
    const mas = lay && above(lay, 'slideMaster'), master = mas ? part(mas) : undefined
    const named = theme(z, mas && above(mas, 'theme'))
    const map = kid(master?.tree, 'clrMap')
    const scheme = (n: string): Rgb | null => named.get(/^(bg|tx)[12]$/.test(n) ? map?.a(n) || { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }[n]! : n) || null
    const holders = (t: Node | null | undefined): Node[] => [...all(kid(t, 'cSld', 'spTree'), 'sp')].filter((s) => kid(s, 'nvSpPr', 'nvPr', 'ph'))
    const layHold = holders(layout?.tree), masHold = holders(master?.tree)
    const styles = kid(master?.tree, 'txStyles')

    const ground = (): Rgb | null | 'unknown' => {
      for (const p of [slide.tree, layout?.tree, master?.tree]) {
        const bg = kid(p, 'cSld', 'bg')
        if (!bg) continue
        const pr = kid(bg, 'bgPr')
        if (pr) { const f = kid(pr, 'solidFill'); return f ? drawn(f, scheme)?.c || 'unknown' : kid(pr, 'noFill') ? null : 'unknown' }
        const ref = kid(bg, 'bgRef')
        // Beyond the first plain filling of a theme there are pictures and runs of colour.
        if (ref) return num(ref.a('idx')) <= 1001 ? drawn(ref, scheme)?.c || 'unknown' : 'unknown'
      }
      return null
    }
    const back = ground() || [255, 255, 255] as Rgb

    // A picture behind everything, of this page or of its pattern.
    for (const p of [{ t: slide.tree, to: slide.to }, { t: layout?.tree, to: layout?.to }, { t: master?.tree, to: master?.to }]) {
      const bg = kid(p.t, 'cSld', 'bg')
      const blip = kid(bg, 'bgPr', 'blipFill', 'blip')
      if (blip && lost(z, p.to!, blip)) say('picture', 'the picture behind the slide')
      if (bg) break
    }
    for (const p of [layout, master]) for (const s of all(kid(p?.tree, 'cSld', 'spTree'), 'pic')) { const blip = kid(s, 'blipFill', 'blip'); if (blip && lost(z, p!.to, blip)) say('picture', kid(s, 'nvPicPr', 'cNvPr')?.a('name')) }

    const boxes: Box[] = []
    const walk = (n: Node, move: (r: Rect) => Rect, turned: boolean): void => {
      for (const s of n.k) {
        if (s.n === 'AlternateContent') { const c = kid(s, 'Choice'); if (c) walk(c, move, turned); continue }
        if (s.n === 'grpSp') {
          const x = kid(s, 'grpSpPr', 'xfrm'), o = kid(x, 'off'), e = kid(x, 'ext'), co = kid(x, 'chOff'), ce = kid(x, 'chExt')
          if (!x || !o || !e || !co || !ce) { walk(s, move, turned); continue }
          const kx = num(e.a('cx')) / (num(ce.a('cx')) || 1), ky = num(e.a('cy')) / (num(ce.a('cy')) || 1), ox = num(o.a('x')) / EMU, oy = num(o.a('y')) / EMU, cx = num(co.a('x')) / EMU, cy = num(co.a('y')) / EMU
          walk(s, (r) => move({ x: ox + (r.x - cx) * kx, y: oy + (r.y - cy) * ky, w: r.w * kx, h: r.h * ky }), turned || num(x.a('rot')) !== 0)
          continue
        }
        if (!/^(sp|pic|graphicFrame)$/.test(s.n)) continue
        const pr = kid(s, s.n === 'graphicFrame' ? 'nvGraphicFramePr' : s.n === 'pic' ? 'nvPicPr' : 'nvSpPr')
        const c = kid(pr, 'cNvPr')
        if (c?.a('hidden') === '1') continue
        const ph = kid(pr, 'nvPr', 'ph'), type = ph ? ph.a('type') || 'obj' : '', idx = ph?.a('idx')
        const like = (l: Node[]): Node | undefined => l.find((h) => { const p = kid(h, 'nvSpPr', 'nvPr', 'ph'); return idx !== undefined && p?.a('idx') === idx }) || l.find((h) => { const t = kid(h, 'nvSpPr', 'nvPr', 'ph')?.a('type') || 'obj'; return t === type || (PH_KIND(t) === PH_KIND(type) && PH_KIND(t) !== 'other') })
        const inLay = ph ? like(layHold) : undefined, inMas = ph ? like(masHold) : undefined
        const chain = [s, inLay, inMas]
        const xf = s.n === 'graphicFrame' ? kid(s, 'xfrm') : chain.map((h) => kid(h, 'spPr', 'xfrm')).find((x) => kid(x, 'ext'))
        const off = kid(xf, 'off'), ext = kid(xf, 'ext')
        const rect = off && ext ? move({ x: num(off.a('x')) / EMU, y: num(off.a('y')) / EMU, w: num(ext.a('cx')) / EMU, h: num(ext.a('cy')) / EMU }) : null
        const box: Box = { name: c?.a('name') || '', kind: 'shape', at: rect, turned: turned || Math.abs(num(xf?.a('rot')) % 21_600_000) > 60_000 || !!xf?.a('flipV'), paras: [], words: '', fill: null, a: 1, line: false, inset: [7.2, 3.6, 7.2, 3.6], ...(ph ? { ph: type } : {}) }
        if (s.n === 'pic') {
          box.kind = 'picture'
          box.fill = 'unknown'
          const blip = kid(s, 'blipFill', 'blip')
          if (blip && lost(z, slide.to, blip)) say('picture', c?.a('descr') || c?.a('name'))
        } else if (s.n === 'graphicFrame') {
          const data = kid(s, 'graphic', 'graphicData'), chart = kid(data, 'chart'), table = kid(data, 'tbl')
          box.kind = table ? 'table' : chart ? 'chart' : 'shape'
          box.fill = 'unknown'
          if (chart) {
            const f = slide.to.get(chart.a('r:id') || '')?.to
            const t = f ? tree(z.text(f)) : null
            if (!t || chartFull(t) === false) say('chart', [...all(kid(t, 'chart', 'title'), 't')].map((x) => x.t).join('') || c?.a('name'))
            const named_ = chartLeft(t)
            if (named_) say('placeholder', named_)
          }
          if (table) {
            const heights = kids(table, 'tr')
            const cols = kids(kid(table, 'tblGrid'), 'gridCol').map((g) => num(g.a('w')) / EMU)
            let h = 0
            for (const r of heights) {
              let need = num(r.a('h')) / EMU
              kids(r, 'tc').forEach((cell, k) => {
                const ps = paras(kid(cell, 'txBody'), [usual], undefined, scheme)
                const words = ps.map((p) => p.runs.map((x) => x.text).join('')).join(' ')
                box.words += words + ' '
                if (cell.a('gridSpan') || cell.a('rowSpan') || cell.a('vMerge') || cell.a('hMerge') || !cols[k]) return
                const p = kid(cell, 'tcPr')
                need = Math.max(need, tallOf(ps, cols[k] - num(p?.a('marL'), 91_440) / EMU - num(p?.a('marR'), 91_440) / EMU, 1).h * 0.92 + num(p?.a('marT'), 45_720) / EMU + num(p?.a('marB'), 45_720) / EMU)
                const own = kid(p, 'solidFill'), under = own ? drawn(own, scheme)?.c : null
                small(ps, words, rect, H)
                const left = leftover(words)
                if (left) say('placeholder', left)
                if (under) for (const x of ps.flatMap((q) => q.runs)) if (x.ink && wordy(x.text) > 1 && pale(blend(x.ink, under, x.a), under, x.pt)) { say('pale', x.text); break }
              })
              h += need
            }
            if (rect) { rect.h = Math.max(rect.h, h); if (cols.length) rect.w = Math.max(rect.w, cols.reduce((a, b) => a + b, 0)) }
          }
        } else {
          const props = chain.map((h) => kid(h, 'spPr'))
          const filled = props.find((p) => p?.k.some((x) => /Fill$/.test(x.n)))
          const solid = kid(filled, 'solidFill'), art = kid(s, 'spPr', 'blipFill', 'blip')
          if (art && lost(z, slide.to, art)) say('picture', c?.a('descr') || c?.a('name'))
          if (solid) { const d = drawn(solid, scheme); box.fill = d ? d.c : 'unknown'; box.a = d?.a ?? 1 }
          else if (filled && !kid(filled, 'noFill')) box.fill = 'unknown'
          else if (!filled) { const ref = kid(s, 'style', 'fillRef'); if (ref && num(ref.a('idx')) > 0) box.fill = num(ref.a('idx')) === 1 ? drawn(ref, scheme)?.c || 'unknown' : 'unknown' }
          const ln = props.map((p) => kid(p, 'ln')).find(Boolean)
          box.line = ln ? !kid(ln, 'noFill') && ln.k.length > 0 : num(kid(s, 'style', 'lnRef')?.a('idx')) > 0
          const body = kid(s, 'txBody')
          if (body) {
            const pk = ph ? PH_KIND(type) : 'other'
            const base = [...chain.map((h) => kid(h, 'txBody', 'lstStyle')), ph ? kid(styles, pk === 'title' ? 'titleStyle' : pk === 'body' ? 'bodyStyle' : 'otherStyle') : undefined, usual]
            const font = kid(s, 'style', 'fontRef')
            box.paras = paras(body, base, font && font.k.length ? drawn(font, scheme)?.c : undefined, scheme)
            box.words = tidy(box.paras.map((p) => p.runs.map((r) => r.text).join('')).join(' '))
            const pr2 = chain.map((h) => kid(h, 'txBody', 'bodyPr'))
            const has = (n: string): string | undefined => pr2.map((p) => p?.a(n)).find((v) => v !== undefined)
            box.inset = [num(has('lIns'), 91_440) / EMU, num(has('tIns'), 45_720) / EMU, num(has('rIns'), 91_440) / EMU, num(has('bIns'), 45_720) / EMU]
            box.anchor = has('anchor') || 't'
            box.wrap = has('wrap') !== 'none'
            if (has('vert') && has('vert') !== 'horz') box.turned = true
            if (num(has('numCol'), 1) > 1) box.turned = true
            const own = pr2.find((p) => p?.k.some((x) => /Autofit$/i.test(x.n))), norm = kid(own, 'normAutofit')
            box.fit = kid(own, 'spAutoFit') ? 'shape' : norm ? 'shrink' : undefined
            const scale = norm?.a('fontScale') ? num(norm.a('fontScale')) / 100_000 : 1
            if (scale !== 1) for (const p of box.paras) { for (const r of p.runs) r.pt *= scale; p.gap *= 1 - num(norm!.a('lnSpcReduction')) / 100_000 }
            if (box.words) box.kind = 'text'
          }
          if (ph && !box.words && !/^(dt|ftr|sldNum|hdr)$/.test(type) && kid(s, 'spPr')?.k.every((x) => x.n !== 'blipFill')) box.empty = true
        }
        boxes.push(box)
      }
    }
    const small = (ps: Para[], words: string, r: Rect | null, high: number): void => {
      const tiny = ps.flatMap((p) => p.runs).filter((x) => x.pt < 8.95 && wordy(x.text) > 1)
      const n = tiny.reduce((a, x) => a + wordy(x.text), 0)
      if (n < 8 || n < wordy(words) * 0.4) return
      const low = !!r && r.y > high * 0.86
      if ((low || smallPrint(words)) && tiny.every((x) => x.pt >= 6.95)) return
      say('tiny', words)
    }
    const top = kid(slide.tree, 'cSld', 'spTree')
    if (top) walk(top, (r) => r, false)

    // ----- each box -----
    let said = 0
    boxes.forEach((x, k) => {
      if (x.empty) { say('placeholder', /title/i.test(x.ph || '') ? 'an empty title box' : /pic/.test(x.ph || '') ? 'an empty picture box' : 'an empty text box'); return }
      if (x.kind === 'text') {
        const left = x.paras.map((p) => leftover(p.runs.map((r) => r.text).join(''), true)).find(Boolean)
        if (left) say('placeholder', left)
        small(x.paras, x.words, x.at, H)
      }
      if (!x.at || x.turned) return
      if (x.kind === 'text') {
        const [l, t, r, d] = x.inset, room = x.at.w - l - r
        const m = tallOf(x.paras, x.wrap ? room : 1e6, 1)
        const w = Math.min(m.w, x.wrap ? room : 1e6), align = x.paras[0]?.align || 'l'
        const left = !x.wrap && x.at.w < w ? (align === 'ctr' ? x.at.x + x.at.w / 2 - w / 2 : align === 'r' ? x.at.x + x.at.w - r - w : x.at.x + l) : align === 'ctr' ? x.at.x + l + (room - w) / 2 : align === 'r' ? x.at.x + x.at.w - r - w : x.at.x + l
        const inner = x.at.h - t - d
        const y = x.anchor === 'ctr' ? x.at.y + t + (inner - m.h) / 2 : x.anchor === 'b' ? x.at.y + x.at.h - d - m.h : x.at.y + t
        x.ink = { x: left, y, w, h: m.h }
        x.tall = m.h - inner
        const line = Math.max(...x.paras.flatMap((p) => p.runs.map((q) => q.pt)), 8) * 1.2
        const seen = { x0: left + w * 0.04, x1: left + w * 0.96, y0: y + line * 0.2, y1: y + m.h * 0.9 - line * 0.15 }
        const past = Math.max(-seen.x0, seen.x1 - W, -seen.y0, seen.y1 - H)
        if (past > 4 && x.fit !== 'shrink') { say('outside', x.words); said++; return }
        if (Math.max(-x.at.x, x.at.x + x.at.w - W) > x.at.w * 0.5 || Math.max(-x.at.y, x.at.y + x.at.h - H) > x.at.h * 0.5) { say('outside', x.words); said++; return }
        // Words that run out of a box with an edge of its own.
        const edged = x.line || (x.fill !== null && x.a > 0.1)
        if (x.fit !== 'shape' && x.wrap && edged && m.h > inner + line * 0.8 && m.h > inner * (x.fit === 'shrink' ? 1.6 : 1.22) + 4) { say('cut', x.words); said++ }
      } else if (x.kind === 'table' || x.kind === 'chart') {
        if (Math.max(-x.at.x, x.at.x + x.at.w - W, -x.at.y, x.at.y + x.at.h - H) > 14) say('outside', x.kind === 'table' ? `the table ${tidy(x.words).slice(0, 40)}` : `the chart ${x.name}`)
      } else if (x.kind === 'picture' && x.at.x > 12 && x.at.y > 12 && x.at.w < W * 0.98 && Math.max(x.at.x + x.at.w - W, x.at.y + x.at.h - H) > Math.max(24, Math.min(x.at.w, x.at.h) * 0.08) && !(x.at.x + x.at.w > W && x.at.y + x.at.h > H)) {
        // It begins well inside and runs over one edge: nobody cuts a map like that. One that hangs over a corner is decoration.
        say('outside', `the picture ${x.name}`)
      } else if (x.kind === 'picture' && (x.at.x >= W - 2 || x.at.y >= H - 2 || x.at.x + x.at.w <= 2 || x.at.y + x.at.h <= 2)) say('outside', `the picture ${x.name}`)
    })

    // ----- one on the other -----
    const texts = boxes.map((x, k) => ({ x, k })).filter(({ x }) => x.at && !x.turned && (x.ink || x.kind === 'table'))
    let laps = 0
    for (let p = 0; p < texts.length && laps < 3; p++) for (let q = p + 1; q < texts.length && laps < 3; q++) {
      const a = texts[p].x, c = texts[q].x, ra = a.ink || a.at!, rc = c.ink || c.at!
      if (a.words === c.words) continue
      const pa = lineOf(a), pc = lineOf(c)
      const w = Math.min(ra.x + ra.w, rc.x + rc.w) - Math.max(ra.x, rc.x), h = Math.min(ra.y + ra.h, rc.y + rc.h) - Math.max(ra.y, rc.y)
      // A ground of its own that hides what is under it is a cover, not two texts at once.
      const covers = c.fill !== null && c.a > 0.8 && c.kind !== 'table'
      // Two columns of words that run into each other line after line: less of it is enough.
      const beside = h > Math.min(ra.h, rc.h) * 0.6 && Math.min(ra.h, rc.h) > Math.min(pa, pc) * 1.8 && w > Math.min(pa, pc) * 0.9
      if ((beside || (w > Math.min(pa, pc) * 1.5 && w > Math.min(ra.w, rc.w) * 0.08)) && h > Math.min(pa, pc) * 0.62 && (!covers || (h > ra.h * 0.35 && w > ra.w * 0.35))) { say('overlap', `${a.words.slice(0, 34)} / ${c.words.slice(0, 34)}`); laps++ }
    }

    // ----- ink and ground -----
    boxes.forEach((x, k) => {
      if (x.kind !== 'text' || !x.at) return
      const spot = x.ink || x.at
      let under: Rgb | null | 'unknown' = x.fill
      if (under !== null && under !== 'unknown' && x.a < 0.95) under = 'unknown'
      for (let j = k - 1; under === null && j >= 0; j--) {
        const o = boxes[j], r = o.at
        if (!r || o.fill === null) continue
        const w = Math.min(r.x + r.w, spot.x + spot.w) - Math.max(r.x, spot.x), h = Math.min(r.y + r.h, spot.y + spot.h) - Math.max(r.y, spot.y)
        if (w <= 1 || h <= 1) continue
        under = o.turned || w < spot.w * 0.85 || h < spot.h * 0.8 || o.a < 0.95 ? 'unknown' : o.fill
      }
      // What the layout draws itself lies between: it is not followed.
      if (under === null) under = drawnBehind(layout?.tree, spot) || drawnBehind(master?.tree, spot) ? 'unknown' : back
      if (under === null || under === 'unknown') return
      const bad = x.paras.flatMap((p) => p.runs).filter((r) => r.ink && wordy(r.text) > 1 && pale(blend(r.ink, under as Rgb, r.a), under as Rgb, r.pt))
      // A huge figure or letter in the back is decoration.
      if (wordy(x.words) < 4 && bad.every((r) => r.pt >= 40)) return
      if (bad.length && bad.reduce((n, r) => n + wordy(r.text), 0) >= Math.min(4, wordy(x.words))) say('pale', bad.map((r) => r.text).join(''))
    })

    if (!boxes.some((x) => (x.words && !/^(dt|ftr|sldNum)$/.test(x.ph || '') && !(/^\W*\d{1,3}\W*$/.test(x.words) && (x.at?.y ?? 0) > H * 0.8)) || /picture|chart|table/.test(x.kind)) && boxes.filter((x) => x.kind === 'shape' && !x.empty).length < 3) {
      // An empty page says it all: its empty boxes need no word of their own.
      for (let n = out.length - 1; n >= 0; n--) if (out[n].at === at && out[n].of === 'placeholder') out.splice(n, 1)
      say('emptypage')
    }
  })
  return out

  function drawnBehind(t: Node | null | undefined, spot: Rect): boolean {
    for (const s of kid(t, 'cSld', 'spTree')?.k || []) {
      if (!/^(sp|pic|grpSp)$/.test(s.n) || kid(s, 'nvSpPr', 'nvPr', 'ph')) continue
      const x = kid(s, 'spPr', 'xfrm') || kid(s, 'grpSpPr', 'xfrm'), o = kid(x, 'off'), e = kid(x, 'ext')
      if (!o || !e) return true
      const r = { x: num(o.a('x')) / EMU, y: num(o.a('y')) / EMU, w: num(e.a('cx')) / EMU, h: num(e.a('cy')) / EMU }
      if (Math.min(r.x + r.w, spot.x + spot.w) - Math.max(r.x, spot.x) > 1 && Math.min(r.y + r.h, spot.y + spot.h) - Math.max(r.y, spot.y) > 1) return true
    }
    return false
  }
}

const lineOf = (x: Box): number => Math.max(6, Math.min(...x.paras.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.pt)), 40)) * 1.15

/** A picture that its file does not hold. */
export function lost(z: Zip, to: ReturnType<typeof links>, blip: Node): boolean {
  const id = blip.a('r:embed')
  if (!id) return !blip.a('r:link')
  const l = to.get(id)
  return !l || (!l.out && !z.has(l.to))
}

function paras(body: Node | undefined, base: (Node | undefined)[], font: Rgb | undefined, scheme: (n: string) => Rgb | null): Para[] {
  return kids(body, 'p').map((p) => {
    const pr = kid(p, 'pPr'), lvl = num(pr?.a('lvl')) + 1
    const from = [pr, ...base.map((s) => kid(s, `lvl${lvl}pPr`)), ...base.map((s) => kid(s, 'defPPr'))].filter((x): x is Node => !!x)
    const defs = from.map((x) => kid(x, 'defRPr')).filter((x): x is Node => !!x)
    const val = (n: string): string | undefined => from.map((x) => x.a(n)).find((v) => v !== undefined)
    const gap = kid(from.find((x) => kid(x, 'lnSpc')), 'lnSpc'), before = kid(from.find((x) => kid(x, 'spcBef')), 'spcBef'), after = kid(from.find((x) => kid(x, 'spcAft')), 'spcAft')
    const runs: Run[] = []
    let br = 0
    const end = kid(p, 'endParaRPr')
    for (const r of p.k) {
      if (r.n === 'br') { if (runs.length) runs[runs.length - 1].text += '\n'; else br++; continue }
      if (r.n !== 'r' && r.n !== 'fld') continue
      const rp = kid(r, 'rPr'), chain = [rp, ...defs].filter((x): x is Node => !!x)
      const v = (n: string): string | undefined => chain.map((x) => x.a(n)).find((y) => y !== undefined)
      const fill = kid(chain.find((x) => x.k.some((y) => /Fill$/.test(y.n))), 'solidFill'), known = chain.find((x) => x.k.some((y) => /Fill$/.test(y.n)))
      const own = !!rp?.k.some((y) => /Fill$/.test(y.n))
      const c = !own && font ? { c: font, a: 1 } : fill ? drawn(fill, scheme) : known ? null : scheme('tx1') ? { c: scheme('tx1')!, a: 1 } : { c: [0, 0, 0] as Rgb, a: 1 }
      if (num(v('baseline'))) { runs.push({ text: kid(r, 't')?.t || '', pt: 99, bold: false, face: '', ink: null, a: 1 }); runs[runs.length - 1].pt = num(v('sz'), 1800) / 100; if (runs[runs.length - 1].pt < 9) runs[runs.length - 1].pt = 9; continue }
      runs.push({ text: kid(r, 't')?.t || '', pt: num(v('sz'), 1800) / 100, bold: v('b') === '1' || v('b') === 'true', face: kid(chain.find((x) => kid(x, 'latin')), 'latin')?.a('typeface') || '', ink: c?.c || null, a: c?.a ?? 1 })
    }
    const pts = (s: Node | undefined, of: number): number => (s ? (kid(s, 'spcPts') ? num(kid(s, 'spcPts')!.a('val')) / 100 : (num(kid(s, 'spcPct')?.a('val')) / 100_000) * of) : 0)
    const pt = Math.max(...runs.map((r) => r.pt), runs.length ? 0 : num(end?.a('sz') || defs.map((d) => d.a('sz')).find(Boolean), 1800) / 100)
    if (!runs.length) runs.push({ text: '', pt, bold: false, face: '', ink: null, a: 1 })
    return { runs, align: val('algn') || 'l', before: pts(before, pt) + pts(after, pt), gap: gap ? (kid(gap, 'spcPts') ? num(kid(gap, 'spcPts')!.a('val')) / 100 / (pt * 1.2) : num(kid(gap, 'spcPct')?.a('val'), 100_000) / 100_000) : 1, left: Math.max(0, num(val('marL')) / EMU), br }
  })
}

/** How tall these words stand in this width, and how wide they are. */
function tallOf(ps: Para[], room: number, scale: number): { h: number; w: number } {
  let h = 0, w = 0
  ps.forEach((p, i) => {
    const pt = Math.max(...p.runs.map((r) => r.pt)) * scale
    // Words of one size are measured as one; a mix by its widest.
    const text = p.runs.map((r) => r.text).join('')
    const own = p.runs.reduce((s, r) => s + wide(r.text, r.pt * scale, r.face, r.bold), 0), all_ = wide(text, pt, p.runs[0]?.face, p.runs[0]?.bold) || 1
    const m = lines(text, Math.max(1, (room - p.left) * (all_ / (own || all_))), pt, p.runs[0]?.face, p.runs[0]?.bold)
    h += (m.n + p.br) * pt * 1.2 * p.gap + (i ? p.before * scale : 0)
    w = Math.max(w, Math.min(room, m.w * (own / all_) + p.left))
  })
  return { h, w }
}
