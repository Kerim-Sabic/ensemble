// A PDF looked over: every line where it was set, what was painted before and after it, and the edges of its page.
import { type Area, type Line, painted, type Rgb } from '../pdf'
import { blend, type Fault, leftover, pale, smallPrint, tidy, wordy } from './common'

interface Box { x0: number; y0: number; x1: number; y1: number }
const boxOf = (l: Line): Box => { const last = l.end, a = l.at[0]; return Math.abs(l.uy) < 0.2 ? { x0: Math.min(a.x, last.x), x1: Math.max(a.x, last.x), y0: a.y - l.size * 0.2, y1: a.y + l.size * 0.72 } : { x0: a.x, x1: a.x, y0: a.y, y1: a.y } }
const alike = (s: string): string => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()

export function lookOverPdf(b: Buffer): Fault[] {
  const sheets = painted(b)
  if (!sheets?.length) return []
  const out: Fault[] = []
  // What stands at the edge of most pages: their head and foot.
  const often = new Map<string, number>()
  for (const s of sheets) for (const k of new Set(s.lines.map((l) => alike(l.text)))) often.set(k, (often.get(k) || 0) + 1)
  const usual = (l: Line): boolean => sheets.length > 2 && (often.get(alike(l.text)) || 0) >= Math.max(3, sheets.length * 0.5)

  sheets.forEach((s, i) => {
    const at = `page ${i + 1}`
    const say = (of: Fault['of'], text?: string): void => { out.push({ of, at, ...(text ? { text: tidy(text).slice(0, 80) } : {}) }) }
    const lines = s.lines.filter((l) => !l.hidden && wordy(l.text))
    const areas = s.areas || []
    const [X0, Y0, X1, Y1] = [Math.min(s.box[0], s.box[2]), Math.min(s.box[1], s.box[3]), Math.max(s.box[0], s.box[2]), Math.max(s.box[1], s.box[3])]
    const W = X1 - X0, H = Y1 - Y0
    const body = lines.filter((l) => !(usual(l) && (l.at[0].y > Y1 - H * 0.13 || l.at[0].y < Y0 + H * 0.13)))
    const ground = areas.some((a) => a.whole && (a.at[2] - a.at[0]) * (a.at[3] - a.at[1]) > W * H * 0.9)
    if (sheets.length > 1 && !body.length && !s.pictures && !lines.some((l) => !usual(l)) && areas.length < (ground ? 6 : 12)) { say('emptypage'); return }

    let laps = 0, faint = 0, past = 0, left = 0
    // A few short ones between 7 and 8 points are the labels of a chart; a stretch of them is there to be read.
    const small: Line[] = []
    const flat = lines.filter((l) => Math.abs(l.uy) < 0.2).map((l) => ({ l, b: boxOf(l) }))
    // A paragraph is read as one: words left over may run over two lines.
    for (const { l } of flat) { const x = leftover(l.text); if (x && left++ < 2) say('placeholder', x) }
    for (const { l, b: q } of flat) {
      // ----- past the edge, or cut -----
      const c = l.clip, over = Math.max(X0 - q.x0, q.x1 - X1, Y0 - (q.y0 + l.size * 0.2), q.y1 - l.size * 0.2 - Y1)
      const cut = c && c[2] > c[0] && c[3] > c[1] ? Math.max(c[0] - q.x0, q.x1 - c[2]) : 0
      const gone = q.x1 < X0 || q.x0 > X1 || q.y1 < Y0 || q.y0 > Y1 || (c && (q.x1 < c[0] || q.x0 > c[2] || q.y1 < c[1] || q.y0 > c[3]))
      if (gone ? over > 2 && over < Math.max(W, H) : over > 2.5) { if (past++ < 2) say('outside', l.text); continue }
      if (gone) continue
      if (cut > l.size * 0.6 && !/\u2026$|\.\.\.$/.test(l.text) && past++ < 2) { say('cut', l.text); continue }

      // ----- too small, too pale -----
      const edge = q.y0 < Y0 + H * 0.1 || q.y1 > Y1 - H * 0.07
      if (l.size < 8.95 && wordy(l.text) > 11 && !usual(l) && !((edge || smallPrint(l.text)) && l.size >= 5.95) && (l.size < 7.45 || !l.text.includes('\t'))) small.push(l)
      if (l.ink && wordy(l.text) > 2) {
        const mid = { x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 }
        let under: Rgb | null | undefined
        for (let k = areas.length - 1; k >= 0 && under === undefined; k--) {
          const a = areas[k]
          if (a.n > l.n! || a.at[0] > mid.x || a.at[2] < mid.x || a.at[1] > mid.y || a.at[3] < mid.y) continue
          under = a.c && a.a > 0.95 && a.at[0] <= q.x0 + 2 && a.at[2] >= q.x1 - 2 ? a.c : a.a < 0.05 ? undefined : null
        }
        const g = under === undefined ? [255, 255, 255] as Rgb : under
        if (g && pale(blend(l.ink.map((v) => Math.max(0, Math.min(255, v))) as Rgb, g, l.a ?? 1), g, l.size) && faint++ < 2) say('pale', l.text)
      }
    }
    const read = small.filter((l) => !l.text.includes('\t') && l.text.trim().split(/\s+/).length > 3)
    // The words of a table stand one by one: many of them on one page are no labels.
    const cells = small.filter((l) => l.size < 7.45), many = cells.reduce((n, l) => n + wordy(l.text), 0)
    if (read.length > 2 || read.some((l) => l.size < 7.45)) say('tiny', read[0].text)
    else if (cells.length > 7 && many > 160) say('tiny', cells[0].text)

    // ----- one on the other -----
    for (let p = 0; p < flat.length && laps < 2; p++) for (let q = p + 1; q < flat.length && laps < 2; q++) {
      const a = flat[p], c = flat[q]
      if (tidy(a.l.text) === tidy(c.l.text) || (a.l.a ?? 1) < 0.35 || (c.l.a ?? 1) < 0.35) continue
      // The capitals of the lower line reach past the foot of the upper one: set close is not set over.
      const [low, high] = a.l.at[0].y <= c.l.at[0].y ? [a, c] : [c, a], w = Math.min(a.b.x1, c.b.x1) - Math.max(a.b.x0, c.b.x0)
      if (low.l.at[0].y + low.l.size * 0.7 - high.l.at[0].y < Math.min(low.l.size, high.l.size) * 0.06 || w < Math.min(a.l.size, c.l.size) * 1.4 || w < Math.min(a.b.x1 - a.b.x0, c.b.x1 - c.b.x0) * 0.1) continue
      if (Math.max(a.l.size, c.l.size) > Math.min(a.l.size, c.l.size) * 3.5) continue
      if (covered(areas, a, c.l.n!)) continue
      say('overlap', `${a.l.text.slice(0, 34)} / ${c.l.text.slice(0, 34)}`)
      laps++
    }
  })
  return out
}
/** Something was painted over the first before the second was set. */
const covered = (areas: Area[], a: { l: Line; b: Box }, until: number): boolean => areas.some((x) => x.n > a.l.n! && x.n < until && x.a > 0.9 && x.at[0] <= a.b.x0 + 2 && x.at[2] >= a.b.x1 - 2 && x.at[1] <= a.b.y0 + 2 && x.at[3] >= a.b.y1 - 2)
