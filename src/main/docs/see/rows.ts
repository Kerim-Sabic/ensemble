// From words with places to a page of text: what stands on one line of the paper is one row, also when a gap lies between
// and the paper leans, stands at an angle or is crumpled; a price stays with its thing.

export interface Word { t: string; /** Its corners from the top left, clockwise as it reads, x and y in shares of the picture. */ q: number[]; /** The line it was read in. */ l: number }
/** A page as it is kept: its words in the order of the text, row by row. */
export interface PageText { text: string; title: string; words: Word[]; /** The last word of each row. */ ends: number[] }

interface Box { w: Word; x0: number; x1: number; y: number; h: number }
const median = (a: number[]): number => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0)

/** How likely this is a word somebody wrote, and not a slip of the recognition. */
function sense(t: string): number {
  const bare = t.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '')
  if (!bare) return 0
  let s = Math.min(bare.length, 12)
  if (/\p{L}/u.test(bare) && /\d/.test(bare) && !/^\d+\p{L}{1,3}$|^\p{Lu}{1,4}[-.]?\d+$/u.test(bare)) s -= 2
  if (/\p{Ll}\p{Lu}/u.test(bare) || /^\p{Lu}{2,}\p{Ll}/u.test(bare)) s -= 2
  if (/[^\p{L}\p{N}'’.,:/\-@&%€$£+*#]/u.test(bare)) s -= 2
  if (bare.length === 1 && !/[\daiI]/.test(bare)) s -= 0.8
  return s
}

/** Two looks at one picture: what only one of them saw is added, and where both saw something the better reading stands. */
export function join(a: Word[], b: Word[], W: number, H: number): Word[] {
  const box = (w: Word): number[] => { const x = [0, 2, 4, 6].map((i) => w.q[i] * W), y = [1, 3, 5, 7].map((i) => w.q[i] * H); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] }
  const over = (p: number[], q: number[]): number => { const w = Math.min(p[2], q[2]) - Math.max(p[0], q[0]), h = Math.min(p[3], q[3]) - Math.max(p[1], q[1]); return w > 0 && h > 0 ? (w * h) / Math.min((p[2] - p[0]) * (p[3] - p[1]), (q[2] - q[0]) * (q[3] - q[1])) : 0 }
  const A = a.map((w) => ({ w, b: box(w), g: -1 })), B = b.map((w) => ({ w: { ...w, l: w.l + 10_000 }, b: box(w), g: -1 }))
  // Words that lie on each other are one place on the paper, read twice.
  const groups: { a: typeof A; b: typeof B }[] = []
  for (const x of A) {
    x.g = groups.length
    groups.push({ a: [x], b: [] })
  }
  for (const y of B) {
    const on = [...new Set(A.filter((x) => over(x.b, y.b) > 0.4).map((x) => x.g))]
    if (!on.length) { y.g = groups.length; groups.push({ a: [], b: [y] }); continue }
    const to = groups[on[0]]
    for (const g of on.slice(1)) { for (const x of groups[g].a) x.g = on[0]; for (const x of groups[g].b) x.g = on[0]; to.a.push(...groups[g].a); to.b.push(...groups[g].b); groups[g] = { a: [], b: [] } }
    y.g = on[0]
    to.b.push(y)
  }
  // Fewer pieces for the same letters: a word that was torn apart says less than the whole one.
  const worth = (l: { w: Word }[]): number => l.reduce((n, x) => n + sense(x.w.t), 0) - 1.1 * (l.length - 1)
  // The look that read more of the page well is believed first.
  const lead = worth(B) > worth(A) * 1.03
  return groups.flatMap((g) => (!g.b.length ? g.a : !g.a.length ? g.b : lead ? (worth(g.a) > worth(g.b) + 0.5 ? g.a : g.b) : worth(g.b) > worth(g.a) + 0.5 ? g.b : g.a).map((x) => x.w))
}

/** The words row by row, each row from left to right. */
export function straight(words: Word[], W: number, H: number): Word[] { return rowsOf(words, W, H).flatMap((r) => r.map((b) => b.w)) }

function rowsOf(words: Word[], W: number, H: number): Box[][] {
  if (!words.length) return []
  // The lean of each line, by its first and last word. A page at an angle leans more on one side than on the other, so
  // the lean is a plane over the picture, laid through all lines, the long ones counting most.
  const lines = new Map<number, Word[]>()
  for (const w of words) lines.set(w.l, [...(lines.get(w.l) || []), w])
  const mid = (w: Word): [number, number] => [((w.q[0] + w.q[2] + w.q[4] + w.q[6]) / 4) * W, ((w.q[1] + w.q[3] + w.q[5] + w.q[7]) / 4) * H]
  const tall = (w: Word): number => Math.hypot((w.q[6] - w.q[0]) * W, (w.q[7] - w.q[1]) * H)
  const turn = Math.atan2(words.reduce((n, w) => n + (w.q[3] - w.q[1]) * H, 0), words.reduce((n, w) => n + (w.q[2] - w.q[0]) * W, 0))
  const c = Math.cos(-turn), s = Math.sin(-turn)
  const flat = (x: number, y: number): [number, number] => [(x - W / 2) * c - (y - H / 2) * s, (x - W / 2) * s + (y - H / 2) * c]
  const size = Math.max(W, H)
  let seen: { x: number; y: number; k: number; n: number }[] = []
  for (const l of lines.values()) {
    const p = l.map((w) => flat(...mid(w)))
    const mx = p.reduce((n, q) => n + q[0], 0) / p.length, my = p.reduce((n, q) => n + q[1], 0) / p.length
    const xx = p.reduce((n, q) => n + (q[0] - mx) ** 2, 0), xy = p.reduce((n, q) => n + (q[0] - mx) * (q[1] - my), 0)
    const wide = Math.sqrt(xx / p.length)
    if (p.length > 2 && wide > 3 * tall(l[0])) seen.push({ x: mx / size, y: my / size, k: xy / xx, n: wide / size })
  }
  let plane = [0, 0, 0]
  for (let round = 0; round < 3 && seen.length > 2; round++) {
    plane = lay(seen)
    const off = seen.map((p) => Math.abs(p.k - plane[0] - plane[1] * p.x - plane[2] * p.y)), most = Math.max(0.006, 2.5 * median(off))
    seen = seen.filter((_, i) => off[i] <= most)
  }
  const boxes = words.map((w): Box => {
    const [x, y] = flat(...mid(w)), X = x / size, Y = y / size
    const half = Math.hypot((w.q[2] - w.q[0]) * W, (w.q[3] - w.q[1]) * H) / 2
    return { w, x0: x - half, x1: x + half, y: y - size * (plane[0] * X + (plane[1] * X * X) / 2 + plane[2] * X * Y), h: tall(w) }
  })
  // Pieces of a line: what was read as one, cut where a wide gap lies in it.
  const bits: Box[][] = []
  const by = new Map<number, Box[]>()
  for (const b of boxes) by.set(b.w.l, [...(by.get(b.w.l) || []), b])
  for (const l of by.values()) {
    let now: Box[] = []
    for (const b of l.sort((p, q) => p.x0 - q.x0)) { if (now.length && b.x0 - now[now.length - 1].x1 > 2 * b.h) { bits.push(now); now = [] } now.push(b) }
    bits.push(now)
  }
  const at = bits.map((b) => ({ b, y: median(b.map((x) => x.y)), h: median(b.map((x) => x.h)), x0: b[0].x0, x1: b[b.length - 1].x1 })).sort((p, q) => p.y - q.y)
  const rows: { bits: typeof at; y: number; h: number }[] = []
  for (const b of at) {
    let best: (typeof rows)[number] | undefined, near = Infinity
    for (const r of rows.slice(-8)) {
      if (r.bits.some((o) => Math.min(o.x1, b.x1) - Math.max(o.x0, b.x0) > 0.3 * Math.min(o.h, b.h))) continue
      // Next to each other counts most: far apart the paper may have bent.
      const beside = r.bits.reduce((p, o) => (Math.min(Math.abs(o.x1 - b.x0), Math.abs(b.x1 - o.x0)) < Math.min(Math.abs(p.x1 - b.x0), Math.abs(b.x1 - p.x0)) ? o : p))
      const off = Math.abs((beside.x0 < b.x0 ? beside.b[beside.b.length - 1].y : beside.b[0].y) - (beside.x0 < b.x0 ? b.b[0].y : b.b[b.b.length - 1].y))
      const d = Math.min(off, Math.abs(r.y - b.y))
      if (d < 0.55 * Math.min(Math.max(r.h, b.h * 0.7), b.h * 1.6) && d < near) { near = d; best = r }
    }
    if (best) { best.bits.push(b); best.y = median(best.bits.flatMap((x) => x.b.map((y) => y.y))) } else rows.push({ bits: [b], y: b.y, h: b.h })
  }
  for (const r of rows) r.bits.sort((p, q) => p.x0 - q.x0)
  // Two columns of running text are read one after the other; a table, a receipt and a form row by row.
  const pairs = rows.filter((r) => r.bits.length === 2), full = pairs.filter((r) => r.bits.every((b) => b.b.length >= 4))
  if (full.length >= 5 && full.length > rows.length * 0.4) {
    const cut = median(full.map((r) => (r.bits[0].x1 + r.bits[1].x0) / 2))
    const side = (k: 0 | 1): Box[][] => rows.filter((r) => between(r)).map((r) => r.bits.filter((b) => (b.x0 + b.x1) / 2 > cut === !!k).flatMap((b) => b.b)).filter((r) => r.length)
    const between = (r: (typeof rows)[number]): boolean => r.y >= full[0].y - r.h && !r.bits.some((b) => b.x0 < cut - 3 * b.h && b.x1 > cut + 3 * b.h)
    const whole = rows.filter((r) => !between(r))
    return [...whole.filter((r) => r.y < full[0].y).map((r) => r.bits.flatMap((b) => b.b)), ...side(0), ...side(1), ...whole.filter((r) => r.y >= full[0].y).map((r) => r.bits.flatMap((b) => b.b))]
  }
  return rows.sort((p, q) => p.y - q.y).map((r) => r.bits.flatMap((b) => b.b))
}

/** k = a + b x + c y, laid through what was seen. */
function lay(p: { x: number; y: number; k: number; n: number }[]): number[] {
  const m = [[1e-6, 0, 0, 0], [0, 2e-2, 0, 0], [0, 0, 2e-2, 0]]
  for (const q of p) { const v = [1, q.x, q.y], w = q.n * q.n * 40; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) m[i][j] += w * v[i] * v[j]; m[i][3] += w * v[i] * q.k } }
  for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) if (r !== i && m[i][i]) { const f = m[r][i] / m[i][i]; for (let j = i; j < 4; j++) m[r][j] -= f * m[i][j] }
  return m.map((r, i) => (r[i] ? r[3] / r[i] : 0))
}

/** The page as text: rows of a table each on their own, running lines joined, and what stands largest at its head as its title. */
export function pageText(words: Word[], W: number, H: number): PageText {
  const rows = rowsOf(words, W, H).filter((r) => r.some((b) => /[\p{L}\p{N}]/u.test(b.w.t)))
  const usual = median(rows.flatMap((r) => r.map((b) => b.h)))
  let text = '', title = ''
  const line = (r: Box[]): string => r.map((b, i) => (i ? (b.x0 - r[i - 1].x1 > 1.7 * Math.max(b.h, usual * 0.8) ? ' | ' : ' ') : '') + b.w.t).join('')
  const said = rows.map(line), tall = rows.map((r) => median(r.map((b) => b.h))), right = rows.map((r) => r[r.length - 1].x1), left = rows.map((r) => r[0].x0), y = rows.map((r) => median(r.map((b) => b.y)))
  rows.forEach((r, i) => {
    if (!i) { text = said[0]; return }
    const gap = y[i] - y[i - 1], h = Math.max(tall[i], tall[i - 1]) || 1
    const apart = gap > 2.3 * h || Math.abs(tall[i] - tall[i - 1]) > 0.35 * h
    // A line that had no room for the next word goes on in the next one.
    let edge = 0
    for (let k = i - 1; k >= 0 && k > i - 12 && Math.abs(left[k] - left[i - 1]) < 2 * h && (k === i - 1 || y[k + 1] - y[k] < 2.3 * h); k--) edge = Math.max(edge, right[k])
    for (let k = i; k < rows.length && k < i + 12 && Math.abs(left[k] - left[i - 1]) < 2 * h && y[k] - y[k - 1] < 2.3 * h; k++) edge = Math.max(edge, right[k])
    const runs = !apart && !said[i - 1].includes(' | ') && !said[i].includes(' | ') && rows[i - 1].length > 2 && Math.abs(left[i] - left[i - 1]) < 3 * h && right[i - 1] + (r[0].x1 - r[0].x0) + 0.3 * h > edge - 0.6 * h
    text += runs ? (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(said[i]) ? '' : ' ') + said[i] : (apart && gap > 2.3 * h ? '\n\n' : '\n') + said[i]
  })
  const head = said.slice(0, Math.max(3, Math.ceil(said.length * 0.3))).map((t, i) => ({ t, h: tall[i] })).filter((x) => /\p{L}{3}/u.test(x.t) && x.t.length < 90 && !x.t.includes(' | ')).sort((a, b) => b.h - a.h)[0]
  if (head && head.h > usual * 1.22) title = head.t
  const list = rows.flatMap((r) => r.map((b) => b.w)), ends: number[] = []
  for (const r of rows) ends.push((ends[ends.length - 1] ?? -1) + r.length)
  return { text, title, words: list, ends }
}

/** Where some words of the text stand on the page: one corner box for each row they run over. Letters and figures alone are compared. */
export function placeIn(words: Word[], ends: number[], wanted: string): number[][] {
  const sound = (t: string): string => [...t.toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join('')
  let page = ''
  const of: number[] = []
  words.forEach((w, i) => { const t = sound(w.t); page += t; for (let k = 0; k < t.length; k++) of.push(i) })
  const hit = new Set<number>()
  const mark = (t: string, least: number): boolean => { const x = sound(t); const i = x.length < least ? -1 : page.indexOf(x); if (i < 0) return false; for (let k = i; k < i + x.length; k++) hit.add(of[k]); return true }
  // All of it in one stretch, or each of its lines, or as much of its beginning as is there.
  if (!mark(wanted, 2)) {
    for (const l of wanted.split(/\n+/)) mark(l, 5)
    if (!hit.size) { const x = sound(wanted); for (let n = x.length; (n = Math.floor(n * 0.7)) > 11;) if (mark(x.slice(0, n), 5)) break }
  }
  const out: number[][] = []
  let from = 0
  for (const end of ends) {
    let run: Word[] = []
    const close = (): void => { if (run.length) { const a = run[0].q, b = run[run.length - 1].q; out.push([a[0], a[1], b[2], b[3], b[4], b[5], a[6], a[7]]) } run = [] }
    for (let i = from; i <= end; i++) if (hit.has(i)) run.push(words[i]); else close()
    close()
    from = end + 1
  }
  return out
}
