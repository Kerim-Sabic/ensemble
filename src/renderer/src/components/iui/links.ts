// Where the links of a diagram run and where their words stand: never behind a box, never on one another.
// A way back runs round the outside of the boxes it passes, one beside the other. No window needed, so checks can ask it too.
export interface Spot { id: string; x: number; y: number; w: number; layer: number }
export interface Link { key: number; from: string; to: string; d: string; label?: string; whole?: string; mx: number; my: number; lw: number }
interface Rect { x0: number; y0: number; x1: number; y1: number }
type P = readonly [number, number]

export const NODE_H = 34
export const LABEL_H = 17
const hit = (a: Rect, b: Rect, m: number): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + m) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + m)
const on = (p: readonly P[], t: number): P => {
  const u = 1 - t
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return [k.reduce((s, v, i) => s + v * p[i][0], 0), k.reduce((s, v, i) => s + v * p[i][1], 0)]
}
const path = (p: readonly P[]): string => `M${p[0].join()} C${p[1].join()} ${p[2].join()} ${p[3].join()}`

export function links(edges: readonly { from: string; to: string; label?: string }[], nodes: readonly Spot[], across: boolean, words: (s: string) => { text: string; w: number }): { links: Link[]; box: Rect } {
  const by = new Map(nodes.map((n) => [n.id, n]))
  const boxes = nodes.map((n): Rect => ({ x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + NODE_H }))
  const all = edges.flatMap((e, key) => {
    const a = by.get(e.from)
    const c = by.get(e.to)
    const said = e.label ? words(e.label) : undefined
    return a && c ? [{ key, e, a, c, back: c.layer <= a.layer, text: said?.text, lw: said ? said.w + 10 : 0 }] : []
  })
  const taken: Rect[] = []
  const done: Link[] = []
  const put = (x: (typeof all)[number], p: readonly P[], at: P): void => {
    if (x.text) taken.push({ x0: at[0] - x.lw / 2, x1: at[0] + x.lw / 2, y0: at[1] - LABEL_H / 2, y1: at[1] + LABEL_H / 2 })
    done.push({ key: x.key, from: x.e.from, to: x.e.to, d: path(p), label: x.text, whole: x.e.label, mx: at[0], my: at[1], lw: x.lw })
  }
  const box: Rect = { x0: 0, y0: 0, x1: Math.max(1, ...boxes.map((b) => b.x1)), y1: Math.max(NODE_H, ...boxes.map((b) => b.y1)) }

  // Ways back, the shortest nearest to the boxes.
  const lanes: { lo: number; hi: number; end: number }[] = []
  for (const x of all.filter((l) => l.back).sort((p, q) => p.a.layer - p.c.layer - (q.a.layer - q.c.layer))) {
    const { a, c } = x
    const between = nodes.filter((n) => n.layer >= c.layer && n.layer <= a.layer)
    const [s, t]: [P, P] = across ? [[a.x + a.w / 2, a.y + NODE_H], [c.x + c.w / 2, c.y + NODE_H + 4]] : [[a.x + a.w, a.y + NODE_H / 2], [c.x + c.w + 4, c.y + NODE_H / 2]]
    // Down the page the lane is a place across it, and the other way round.
    const cross = across ? 1 : 0
    const along = 1 - cross
    const [lo, hi] = [Math.min(s[along], t[along]) - 8, Math.max(s[along], t[along]) + 8]
    const edge = Math.max(...between.map((n) => (across ? n.y + NODE_H : n.x + n.w)), ...lanes.filter((l) => l.lo < hi && l.hi > lo).map((l) => l.end))
    const half = x.text ? (across ? LABEL_H : x.lw) / 2 : 6
    const mid = edge + 10 + half
    lanes.push({ lo, hi, end: mid + half })
    const far = (8 * mid - s[cross] - t[cross]) / 6
    // A link to itself needs a loop of some width.
    const open = a.id === c.id ? 16 : 0
    const p: P[] = across ? [[s[0] + open / 2, s[1]], [s[0] + open, far], [t[0] - open, far], [t[0] - open / 2, t[1]]] : [[s[0], s[1] - open / 2], [far, s[1] - open], [far, t[1] + open], [t[0], t[1] + open / 2]]
    put(x, p, on(p, 0.5))
    if (across) box.y1 = Math.max(box.y1, mid + half)
    else box.x1 = Math.max(box.x1, mid + half)
  }

  // Ways on: the words stand where there is room, nearer the end that belongs to this link alone.
  for (const x of all.filter((l) => !l.back)) {
    const { a, c } = x
    const p: P[] = across ? [[a.x + a.w, a.y + NODE_H / 2], [0, 0], [0, 0], [c.x - 4, c.y + NODE_H / 2]] : [[a.x + a.w / 2, a.y + NODE_H], [0, 0], [0, 0], [c.x + c.w / 2, c.y - 4]]
    const k = across ? Math.max(24, (p[3][0] - p[0][0]) / 2) : Math.max(16, (p[3][1] - p[0][1]) / 2)
    p[1] = across ? [p[0][0] + k, p[0][1]] : [p[0][0], p[0][1] + k]
    p[2] = across ? [p[3][0] - k, p[3][1]] : [p[3][0], p[3][1] - k]
    let at = on(p, 0.5)
    if (x.text) {
      const outs = all.filter((l) => !l.back && l.e.from === x.e.from).length
      const ins = all.filter((l) => !l.back && l.e.to === x.e.to).length
      // Several between the same two boxes share the line: in their order along it.
      const same = all.filter((l) => !l.back && l.text && l.e.from === x.e.from && l.e.to === x.e.to)
      const nth = same.indexOf(x) - (same.length - 1) / 2
      const first = same.length > 1 ? Math.max(0.15, Math.min(0.85, 0.5 + nth * Math.min(0.35, 0.7 / (same.length - 1)))) : across ? 0.5 : outs > 1 && outs >= ins ? 0.62 : ins > 1 ? 0.38 : 0.5
      const tries = [first, ...Array.from({ length: 15 }, (_, i) => 0.15 + i * 0.05).sort((m, n) => Math.abs(m - first) - Math.abs(n - first))]
      let best = Infinity
      for (const t of tries) {
        const [cx, cy] = on(p, t)
        const r: Rect = { x0: cx - x.lw / 2, x1: cx + x.lw / 2, y0: cy - LABEL_H / 2, y1: cy + LABEL_H / 2 }
        const bad = boxes.reduce((s, b) => s + hit(r, b, 2) * 2, 0) + taken.reduce((s, b) => s + hit(r, b, 3), 0)
        if (bad < best) [best, at] = [bad, [cx, cy]]
        if (!bad) break
      }
    }
    put(x, p, at)
  }
  for (const r of taken) {
    box.x0 = Math.min(box.x0, r.x0)
    box.y0 = Math.min(box.y0, r.y0)
    box.x1 = Math.max(box.x1, r.x1)
    box.y1 = Math.max(box.y1, r.y1)
  }
  return { links: done.sort((p, q) => p.key - q.key), box }
}
