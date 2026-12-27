// Then and now, both as they are seen (snap.ts): what a person would say is different. No model and no source.
//
// First which thing of then is which of now, by its words and its place among the others. What is left over was moved,
// is new or is gone. What stands in both is held side by side. Whatever only follows from something else is not said:
// things that moved down, a card that grew with its words, stripes that run on after a new row.
import { align, mould, nearest, share } from './align'
import type { Atom, Part, Snap } from './snap'
import type { How, Place, Thing } from './things'

interface Fact { how: How; key: string; place: Place; at: number }

const up = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('.')))
const last = (p: string): string => p.slice(p.lastIndexOf('.') + 1)
const within = (p: string, top: string): boolean => p === top || !top || p.startsWith(`${top}.`)
const deep = (p: string): number => (p ? p.split('.').length : 0)
const cutTo = (p: string, n: number): string => p.split('.').slice(0, Math.max(1, n)).join('.')
const clip = (s: string): string => (s.length > 240 ? `${s.slice(0, 239)}…` : s)
const common = (list: string[]): string => {
  let c = (list[0] || '').split('.')
  for (const p of list) { const q = p.split('.'); let i = 0; while (i < c.length && c[i] === q[i]) i++; c = c.slice(0, i) }
  return c.join('.')
}
/** Two prints of a picture that are the same picture, saved once more. */
function samePicture(a: string, b: string): boolean {
  if (a === b) return true
  if (a[0] !== b[0] || a.length !== b.length || a.length !== 193 || !/^[ic]/.test(a)) return false
  let n = 0, worst = 0
  for (let i = 1; i < a.length; i++) { const d = Math.abs(a.charCodeAt(i) - b.charCodeAt(i)); n += d; if (d > worst) worst = d }
  return worst <= 2 && n < 60
}
const main = (a: Atom): string => (a.c || []).reduce((m, x) => (x[0] > m[0] ? x : m), [0, ''] as [number, string])[1]
const keyOf = (a: Atom): string => `${a.k}${a.s}`

function likeness(a: Atom, b: Atom): number {
  if (a.k !== b.k) return 0
  const kin = (a.n === b.n ? 0.2 : a.n.split('.')[0] === b.n.split('.')[0] ? 0.08 : 0) + (a.p === b.p ? 0.2 : last(a.p) === last(b.p) ? 0.05 : 0)
  if (a.k === 'p') return samePicture(a.s, b.s) ? 0.95 : kin + 0.1 + (Math.abs(a.w - b.w) < 0.12 * a.w + 2 && Math.abs(a.h - b.h) < 0.12 * a.h + 2 ? 0.2 : 0)
  const la = main(a), lb = main(b), s = share(a.s, b.s)
  const same = mould(a.s) === mould(b.s) && /\p{N}/u.test(a.s) ? Math.max(s, 0.75) : s
  return same * 0.65 + kin + (la === lb ? 0.13 : la.split('|')[1] === lb.split('|')[1] ? 0.05 : 0)
}

/** The stretch of a line that is meant, when it is an element of its own and the others stayed as they were. */
function stretch(x: Atom, y: Atom, other: (a: [string, string, string], b: [string, string, string]) => boolean): { then: string; now: string; was: string; is: string } | null {
  if (!x.e || !y.e || x.e.length !== y.e.length) return null
  const k = x.e.map((_, i) => i).filter((i) => other(x.e![i], y.e![i]))
  if (!k.length || k.length === x.e.length) return null
  const of = (e: [string, string, string][]): [string, string] => [common(k.map((i) => e[i][1])), k.map((i) => e[i][0]).join(' ')]
  const [then, was] = of(x.e), [now, is] = of(y.e)
  return within(then, x.p) && within(now, y.p) ? { then, now, was, is } : null
}

/** Something that came or went between two that say the same can be laid either way: it is where the parts end. */
function settled(from: Int32Array, to: Int32Array, list: Atom[], keys: string[]): void {
  const seam = (k: number): number => (k <= 0 || k >= list.length ? 0 : deep(common([list[k - 1].p, list[k].p])) + 1)
  for (let s = 0; s < list.length; s++) {
    if (from[s] >= 0) continue
    let e = s
    while (e < list.length && from[e] < 0) e++
    let best = 0, least = seam(s) + seam(e)
    for (let k = 1; s - k >= 0 && from[s - k] >= 0 && keys[s - k] === keys[e - k]; k++) { const v = seam(s - k) + seam(e - k); if (v < least) { least = v; best = -k } }
    for (let k = 1; e + k <= list.length && from[e + k - 1] >= 0 && keys[s + k - 1] === keys[e + k - 1]; k++) { const v = seam(s + k) + seam(e + k); if (v < least) { least = v; best = k } }
    for (let k = 1; k <= -best; k++) { const i = from[s - k]; from[e - k] = i; to[i] = e - k; from[s - k] = -1 }
    for (let k = 1; k <= best; k++) { const i = from[e + k - 1]; from[s + k - 1] = i; to[i] = s + k - 1; from[e + k - 1] = -1 }
    s = Math.max(s, e + best)
  }
}

interface Match { to: Int32Array; from: Int32Array; moved: Set<number> }

function matched(A: Atom[], B: Atom[]): Match {
  const ka = A.map(keyOf), kb = B.map(keyOf)
  const to = align(ka, kb), from = new Int32Array(B.length).fill(-1), moved = new Set<number>()
  const tie = (i: number, j: number): void => { to[i] = j; from[j] = i }
  to.forEach((j, i) => { if (j >= 0) from[j] = i })
  settled(from, to, B, kb)
  settled(to, from, A, ka)
  // Rows of a table are the same row or they are not: a cell is never taken for one of another row.
  const cell = (a: Atom): string => (/^t[dh]\./.test(a.n) ? up(a.p) : ''), rowTo = new Map<string, string>(), rowFrom = new Map<string, string>()
  A.forEach((a, i) => { const r = to[i] >= 0 && cell(a), s = r && cell(B[to[i]]); if (r && s) { if (!rowTo.has(r)) rowTo.set(r, s); if (!rowFrom.has(s)) rowFrom.set(s, r) } })
  const apart = (a: Atom, b: Atom): boolean => { const r = cell(a), s = cell(b); return !!r && !!s && ((rowTo.get(r) ?? s) !== s || (rowFrom.get(s) ?? r) !== r) }
  // Between two that are the same: the ones most alike, in order.
  for (let i = 0, j = 0; i <= A.length; i++) {
    if (i < A.length && to[i] < 0) continue
    const end = i < A.length ? to[i] : B.length
    let i0 = i
    while (i0 > 0 && to[i0 - 1] < 0) i0--
    // A thing whose very words stand elsewhere was moved there, and is not the nearest of what is here.
    for (const [x, y] of nearest(i - i0, end - j, (x, y) => (apart(A[i0 + x], B[j + y]) ? 0 : likeness(A[i0 + x], B[j + y])), 0.5)) tie(i0 + x, j + y)
    j = end + 1
  }
  // The same words somewhere else: moved. One of a kind first, then what stood beside it.
  const free = new Map<string, number[]>(), count = new Map<string, number>()
  for (const k of kb) count.set(k, (count.get(k) || 0) + 1)
  B.forEach((_, j) => { if (from[j] < 0) free.set(kb[j], [...(free.get(kb[j]) || []), j]) })
  const own = new Map<string, number>()
  for (const k of ka) own.set(k, (own.get(k) || 0) + 1)
  for (let i = 0; i < A.length; i++) {
    if (to[i] >= 0) continue
    const f = free.get(ka[i])
    if (!f || f.length !== 1 || count.get(ka[i]) !== 1 || own.get(ka[i]) !== 1 || from[f[0]] >= 0) continue
    tie(i, f[0]); moved.add(i)
    for (const d of [1, -1]) for (let x = i + d, y = f[0] + d; x >= 0 && y >= 0 && x < A.length && y < B.length && to[x] < 0 && from[y] < 0 && likeness(A[x], B[y]) >= 0.5; x += d, y += d) { tie(x, y); moved.add(x) }
  }
  return { to, from, moved }
}

/** The largest elements that hold nothing but these atoms, in reading order. */
function wholes(all: Atom[], some: number[]): { p: string; from: number; to: number }[] {
  const total = new Map<string, number>(), mine = new Map<string, number>()
  const climb = (p: string, m: Map<string, number>): void => { for (let q = p; q; q = up(q)) m.set(q, (m.get(q) || 0) + 1) }
  for (const a of all) climb(a.p, total)
  for (const i of some) climb(all[i].p, mine)
  const out: { p: string; from: number; to: number }[] = []
  for (const i of some) {
    let p = all[i].p
    for (let q = up(p); q && total.get(q) === mine.get(q); q = up(q)) p = q
    const was = out[out.length - 1]
    if (was && was.p === p) was.to = i + 1
    else out.push({ p, from: i, to: i + 1 })
  }
  return out
}

/** What stands next to each other and is new together is one part; the same entry in each of several rows or cards too. */
function together(list: { p: string; from: number; to: number }[], all: Atom[]): { p: string; from: number; to: number }[][] {
  const out: { p: string; from: number; to: number }[][] = []
  const kind = (x: { p: string; from: number }): string => { const n = all[x.from]?.p === x.p ? all[x.from].n : ''; return n }
  for (const x of list) {
    const was = out[out.length - 1]?.at(-1)
    if (was && was.to === x.from && up(was.p) === up(x.p) && !/^t[dh]\./.test(kind(x))) out[out.length - 1].push(x)
    else out.push([x])
  }
  const by = new Map<string, { p: string; from: number; to: number }[]>(), done: { p: string; from: number; to: number }[][] = []
  for (const g of out) {
    const n = kind(g[0]), cell = /^t[dh]\./.test(n)
    const key = g.length === 1 && deep(g[0].p) > 2 ? `${cell ? 'cell' : n}|${last(g[0].p)}|${cell ? up(up(up(g[0].p))) : up(up(g[0].p))}` : ''
    const had = key && by.get(key)
    if (had) had.push(...g)
    else { done.push(g); if (key) by.set(key, g) }
  }
  return done
}

function facts(a: Snap, b: Snap): Fact[] {
  const A = a.atoms, B = b.atoms, out: Fact[] = []
  const { to, from, moved } = matched(A, B)
  const say = (how: How, key: string, place: Place, at: number): void => void out.push({ how, key, place, at })
  const whole = (list: Atom[], left: Int32Array, side: 'then' | 'now'): { p: string; from: number; to: number }[] => {
    const some: number[] = []
    left.forEach((x, i) => { if (x < 0) some.push(i) })
    return wholes(list, some)
  }
  const stirred = new Set<string>()
  // ----- new and gone -----
  together(whole(B, from, 'now'), B).forEach((g, n) => { for (const x of g) { stirred.add(up(x.p)); say('new', `new ${n}`, { now: x.p, is: clip(B.slice(x.from, Math.min(x.to, x.from + 6)).map((t) => (t.k === 't' ? t.s : '')).filter(Boolean).join(' ')) }, x.from) } })
  together(whole(A, to, 'then'), A).forEach((g, n) => {
    for (const x of g) {
      stirred.add(`-${up(x.p)}`)
      let by = '', side: 'after' | 'before' = 'after', at = 0
      const level = deep(x.p)
      for (let i = x.from - 1; i >= 0 && !by; i--) if (to[i] >= 0 && !moved.has(i)) { by = B[to[i]].p; at = to[i] + 1; if (up(cutTo(A[i].p, level)) === up(x.p) && deep(by) >= level) by = cutTo(by, level) }
      if (!by || up(cutTo(by, level)) !== up(x.p)) for (let i = x.to; i < A.length; i++) if (to[i] >= 0 && !moved.has(i)) { if (up(cutTo(A[i].p, level)) === up(x.p) || !by) { side = 'before'; by = deep(B[to[i]].p) >= level ? cutTo(B[to[i]].p, level) : B[to[i]].p; at = to[i] } break }
      say('gone', `gone ${n}`, { then: x.p, by, side, was: clip(A.slice(x.from, Math.min(x.to, x.from + 6)).map((t) => (t.k === 't' ? t.s : '')).filter(Boolean).join(' ')) }, at)
    }
  })
  // ----- moved -----
  if (moved.size) {
    const there = wholes(B, [...moved].map((i) => to[i]).sort((x, y) => x - y))
    const lists = new Map<string, number>()
    there.forEach((x, n) => {
      const i = from[x.from], j = from[x.to - 1], then = common(A.slice(Math.min(i, j), Math.max(i, j) + 1).map((t) => t.p))
      const wide = then && deep(then) > deep(x.p) ? cutTo(then, deep(x.p)) : then || A[i].p
      stirred.add(up(x.p)); stirred.add(`-${up(wide)}`)
      const near = there[n - 1], together2 = near && near.to === x.from && from[near.to - 1] + 1 === i
      // Several entries of one list in another order: one thing.
      const list = `${up(x.p)}|${B[x.from].n}`
      if (!lists.has(list) || !(together2 || there.filter((y) => up(y.p) === up(x.p)).length > 2)) lists.set(list, n)
      const key = `moved ${lists.get(list)}`
      say('moved', key, { then: wide, now: x.p, is: clip(B[x.from].s.slice(0, 200)) }, x.from)
      // Two that changed places: both.
      if (there.length === 1 && Math.abs(Number(last(wide)) - Number(last(x.p))) === 1) {
        const beside = (p: string, n: string): string => `${up(p)}${up(p) ? '.' : ''}${n}`
        const other = beside(x.p, last(wide)), had = beside(wide, last(x.p))
        if (B.some((t, k) => within(t.p, other) && from[k] >= 0 && within(A[from[k]].p, had))) say('moved', key, { then: had, now: other }, x.from)
      }
    })
  }
  // ----- the same thing, held side by side -----
  const seenIn = (list: Atom[], n: string, f: (x: Atom) => string): Set<string> => new Set(list.filter((x) => x.n === n).map(f))
  /** The look comes from where it stands among its likes, and something came or went there. */
  const ripple = (then: string, now: string, was: string, is: string, a2: () => Set<string>, b2: () => Set<string>): boolean => {
    let near = false
    for (let p = up(now), n = 0; n < 4 && !near; p = up(p), n++) { near = stirred.has(p); if (!p) break }
    for (let p = up(then), n = 0; n < 4 && !near; p = up(p), n++) { near = stirred.has(`-${p}`); if (!p) break }
    return near && a2().has(is) && b2().has(was)
  }
  for (let i = 0; i < A.length; i++) {
    const j = to[i]
    if (j < 0) continue
    const x = A[i], y = B[j], place: Place = { then: x.p, now: y.p }
    if (x.k === 'p') {
      if (!samePicture(x.s, y.s)) say('picture', `picture ${i}`, place, j)
      const was = x.w / (x.r || x.w || 1), is = y.w / (y.r || y.w || 1), shape = Math.abs(x.w / (x.h || 1) - y.w / (y.h || 1)) > 0.03 * (x.w / (x.h || 1))
      if ((Math.abs(x.w - y.w) > Math.max(3, x.w * 0.04) || Math.abs(x.h - y.h) > Math.max(3, x.h * 0.04)) && x.d !== y.d && (Math.abs(was - is) > 0.02 || shape)) say('size', `size p ${x.w}x${x.h}>${y.w}x${y.h}`, place, j)
      continue
    }
    if (x.s !== y.s) {
      const list = x.k === 't' && mould(x.s) === mould(y.s)
      say('reads', list ? `figures ${x.n}|${last(up(x.p))}|${last(x.p)}|${j}` : `reads ${j}`, { ...place, was: clip(x.s), is: clip(y.s), ...stretch(x, y, (p, q) => p[0] !== q[0]) }, j)
    }
    const la = x.c || [], lb = y.c || []
    const looks: [string, string][] = x.s === y.s && la.length === lb.length && la.length > 1 && la.every((l, k) => Math.abs(l[0] - lb[k][0]) < 2) ? la.map((l, k) => [l[1], lb[k][1]]) : [[main(x), main(y)]]
    if (x.s === y.s && la.length !== lb.length) { const [p, q] = [new Set(la.map((l) => l[1])), new Set(lb.map((l) => l[1]))]; for (const l of p) if (!q.has(l)) looks.push([l, main(y)]); for (const l of q) if (!p.has(l)) looks.push([main(x), l]) }
    for (const [was, is] of looks) {
      if (was === is || !was || !is) continue
      if (ripple(x.p, y.p, was, is, () => seenIn(A, x.n, main), () => seenIn(B, y.n, main))) continue
      const p = was.split('|'), q = is.split('|'), own = stretch(x, y, (v, w) => v[2] === was && w[2] === is), place: Place = own ? { then: own.then, now: own.now } : { then: x.p, now: y.p }
      if (p[0] !== q[0]) say('colour', `colour ${p[0]}>${q[0]}`, place, j)
      else if (p[6] !== q[6] || p[8] !== q[8]) say('colour', `colour ${p[6]}>${q[6]}`, place, j)
      if (Math.abs(Number(p[1]) - Number(q[1])) >= 0.5) say('size', `size ${p[1]}>${q[1]}`, place, j)
      const type = [2, 3, 4, 5, 7].filter((k) => p[k] !== q[k])
      if (type.length) say('type', `type ${type.map((k) => `${p[k]}>${q[k]}`).join()}`, place, j)
    }
  }
  // ----- grounds, lines, room -----
  const pairs = parted(a, b, to)
  const looksOf = (x: Part): string => [x.bg, x.line, x.round, x.shade].join('|')
  const byName = (list: Part[], n: string): Set<string> => new Set(list.filter((x) => x.n === n).map(looksOf))
  for (const [x, z] of pairs.both) {
    const y = x.corner !== undefined && x.corner === z.corner && !/seen/.test(`${x.round}${z.round}`) ? { ...z, round: x.round } : z
    const place: Place = { then: x.p, now: y.p }, at = y.a[0]
    if (looksOf(x) !== looksOf(y) && !ripple(x.p, y.p, looksOf(x), looksOf(y), () => byName(a.parts, x.n), () => byName(b.parts, y.n))) {
      if ((x.bg || '') !== (y.bg || '')) say('colour', `colour ${x.bg || ''}>${y.bg || ''}`, place, at)
      if ((x.line || '') !== (y.line || '')) {
        // A line in another colour only is a colour.
        const strip = (l = ''): string => l.replace(/#[0-9a-f]{6}/g, '')
        const [c, d] = [/#[0-9a-f]{6}/.exec(x.line || '')?.[0], /#[0-9a-f]{6}/.exec(y.line || '')?.[0]]
        if (x.line && y.line && strip(x.line) === strip(y.line)) say('colour', `colour ${c}>${d}`, place, at)
        else say('frame', `line ${x.line || ''}>${y.line || ''}`, place, at)
      }
      if ((x.round || '') !== (y.round || '') && (x.bg || x.line || x.shade || /seen/.test(`${x.round}${y.round}`)) && (y.bg || y.line || y.shade || /seen/.test(`${x.round}${y.round}`))) say(/seen/.test(`${x.round}${y.round}`) ? 'colour' : 'frame', `round ${x.round}>${y.round}`, place, at)
      if ((x.shade || '') !== (y.shade || '')) say('frame', `shade ${x.shade || ''}>${y.shade || ''}`, place, at)
    }
    const seen = !!(x.bg || x.line || x.shade), pa = x.pad.split(' ').map(Number), pb = y.pad.split(' ').map(Number)
    const other = pa.some((v, k) => Math.abs(v - pb[k]) >= 2)
    if (x.p && (seen || other) && x.a[1] - x.a[0] <= 400) {
      const big = Math.abs(x.w - y.w) > Math.max(3, x.w * 0.03) || Math.abs(x.h - y.h) > Math.max(3, x.h * 0.03)
      // Where the first of its things stands in it, and the end of the last.
      const first = (p: Part, l: Atom[], k: number): number[] => { const t = l[k]; return t ? [t.x - p.x, t.y - p.y, p.x + p.w - t.x - t.w, p.y + p.h - t.y - t.h] : [] }
      const [f, g] = [first(x, A, x.a[0]), first(y, B, x.a[1] > x.a[0] ? to[x.a[0]] : -1)]
      const room = f.length > 0 && g.length > 0 && (Math.abs(f[0] - g[0]) >= 2 || Math.abs(f[1] - g[1]) >= 2)
      if (other && room && pa.reduce((n, v, k) => n + Math.abs(v - pb[k]), 0) >= 4) say('size', `room ${x.pad}>${y.pad}`, place, at)
      else if (seen && big && x.d !== y.d) say('size', `size ${x.d}>${y.d}`, place, at)
    }
    if (x.cols && y.cols && x.of === y.of && x.of! > 1) {
      if (x.cols !== y.cols) say('layout', `cols ${x.p}`, place, at)
      else if (x.gap !== y.gap && !other) {
        const [g, h] = [x.gap!.split(' ').map(Number), y.gap!.split(' ').map(Number)]
        const [i, j] = [x.a[0], x.a[1] - 1]
        const apart = to[i] >= 0 && to[j] >= 0 ? Math.abs(Math.abs(A[j].x - A[i].x) - Math.abs(B[to[j]].x - B[to[i]].x)) + Math.abs(Math.abs(A[j].y - A[i].y) - Math.abs(B[to[j]].y - B[to[i]].y)) : 0
        if (g.some((v, k) => Math.abs(v - h[k]) >= 4) && apart >= 4) say('layout', `gap ${x.gap}>${y.gap}`, place, at)
      }
    }
  }
  for (const [x, now, at] of pairs.lost) say('frame', `frame ${looksOf(x)}>`, { then: x.p, now }, at)
  for (const [y, then] of pairs.added) say('frame', `frame >${looksOf(y)}`, { then, now: y.p }, y.a[0])
  return out
}

/** Which part of then is which of now: by what is in it, then by its name and its looks. */
function parted(a: Snap, b: Snap, to: Int32Array): { both: [Part, Part][]; lost: [Part, string, number][]; added: [Part, string][] } {
  const looks = (x: Part): string => [x.bg, x.line, x.shade].join('|')
  const span = a.parts.map((p) => { let lo = 1e9, hi = -1, n = 0; for (let i = p.a[0]; i < p.a[1]; i++) if (to[i] >= 0) { lo = Math.min(lo, to[i]); hi = Math.max(hi, to[i]); n++ } return { lo, hi: hi + 1, n } })
  const before = a.parts.map((p) => { for (let i = p.a[0] - 1; i >= 0; i--) if (to[i] >= 0) return to[i]; return -1 })
  const marks: [number, number, number][] = []
  a.parts.forEach((x, i) => {
    const s = span[i], empty = x.a[0] === x.a[1]
    b.parts.forEach((y, j) => {
      const none = y.a[0] === y.a[1]
      if (empty !== none) return
      if (!x.p || !y.p) { if (!x.p && !y.p) marks.push([9, i, j]); return }
      let l = (x.n === y.n ? 0.2 : 0) + (x.p === y.p ? 0.12 : 0) + (looks(x) === looks(y) ? 0.1 : 0) + (Math.abs(x.w - y.w) <= 2 + x.w * 0.04 && Math.abs(x.h - y.h) <= 2 + x.h * 0.04 ? 0.08 : 0)
      if (empty) { if (before[i] !== y.a[0] - 1) { if (l < 0.42) return } else l += 0.25; if (l >= 0.42) marks.push([l, i, j]); return }
      const both = Math.min(s.hi, y.a[1]) - Math.max(s.lo, y.a[0])
      if (both <= 0) return
      const j2 = both / (Math.max(s.hi, y.a[1]) - Math.min(s.lo, y.a[0]))
      l += j2 * 0.6
      if (j2 >= 0.34 && l >= 0.5) marks.push([l, i, j])
    })
  })
  const both: [Part, Part][] = [], x = new Set<number>(), y = new Set<number>()
  for (const [, i, j] of marks.sort((p, q) => q[0] - p[0])) if (!x.has(i) && !y.has(j)) { x.add(i); y.add(j); both.push([a.parts[i], b.parts[j]]) }
  const lost: [Part, string, number][] = [], added: [Part, string][] = []
  const shows = (p: Part): boolean => !!(p.bg || p.line || p.shade)
  a.parts.forEach((p, i) => {
    if (x.has(i) || !shows(p) || !span[i].n || span[i].n < (p.a[1] - p.a[0]) * 0.6) return
    const now = common(b.atoms.slice(span[i].lo, span[i].hi).map((t) => t.p))
    if (now) lost.push([p, now, span[i].lo])
  })
  const from = new Map<number, number>()
  to.forEach((j, i) => { if (j >= 0) from.set(j, i) })
  b.parts.forEach((p, j) => {
    if (y.has(j) || !shows(p)) return
    const inside: string[] = []
    for (let k = p.a[0]; k < p.a[1]; k++) { const i = from.get(k); if (i !== undefined) inside.push(a.atoms[i].p) }
    if (inside.length && inside.length >= (p.a[1] - p.a[0]) * 0.6) added.push([p, common(inside)])
  })
  return { both, lost, added }
}

export interface Restless { then: Set<string>; now: Set<string> }

/** Where one version is not even like itself, opened twice: a clock, chance, a counter. */
export function restless(one: Snap, two: Snap): Set<string> {
  const out = new Set<string>()
  for (const f of facts(one, two)) for (const p of [f.place.then, f.place.now]) if (p) { out.add(p); if (/new|gone|moved/.test(f.how)) out.add(`${up(p)}>`) }
  return out
}

/** Everything that is different, in reading order. */
export function compare(then: Snap, now: Snap, off?: Restless): Thing[] {
  const calm = (p: string | undefined, set: Set<string> | undefined, how: How): boolean => {
    if (!p || !set?.size) return true
    for (let q = p; q; q = up(q)) if (set.has(q)) return false
    return !(set.has(`${up(p)}>`) && /new|gone|moved|reads/.test(how))
  }
  const all = facts(then, now).filter((f) => calm(f.place.then, off?.then, f.how) && calm(f.place.now, off?.now, f.how))
  // Many figures of one row or column at once are one thing.
  const runs = new Map<string, Fact[]>()
  for (const f of all) if (f.key.startsWith('figures ')) { const [n, , col] = f.key.slice(8).split('|'); const k = /^t[dh]\./.test(n) ? `${n}|${col}` : n; runs.set(k, [...(runs.get(k) || []), f]) }
  for (const [k, l] of runs) if (l.length >= 4) for (const f of l) f.key = `figures ${k}`
  const groups = new Map<string, Fact[]>()
  for (const f of all) { const k = `${f.how} ${f.key}`; const g = groups.get(k); if (g) { if (!g.some((x) => x.place.now === f.place.now && x.place.then === f.place.then)) g.push(f) } else groups.set(k, [f]) }
  // The same places, different in two ways: one thing.
  const out = new Map<string, { how: How[]; places: Place[]; at: number }>()
  for (const g of groups.values()) {
    const k = g.map((f) => `${f.place.then || ''}>${f.place.now || ''}`).sort().join()
    const was = out.get(k)
    if (was) { if (!was.how.includes(g[0].how)) was.how.push(g[0].how); g.forEach((f, i) => { if (f.place.was) was.places[i] = { ...was.places[i], ...f.place } }) }
    else out.set(k, { how: [g[0].how], places: g.map((f) => f.place), at: Math.min(...g.map((f) => f.at)) })
  }
  return [...out.values()].sort((x, y) => x.at - y.at).map(({ how, places }) => ({ how, places }))
}
