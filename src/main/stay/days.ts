// 05/12/2026 is the fifth of December here and the twelfth of May there. When a program that writes a source changes
// from one to the other, every script goes on and puts the days in the wrong month. So the days of a column are held
// against those before: do they still read the same way round, and if not, would they with day and month exchanged?

/** `order`: which part comes first, once a number above 12 has shown it. `list`: the days as written, in their order. */
export interface Days { order?: 'day' | 'month' | 'both'; list: string[] }

const SHAPE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?!\d)/
/** So many from the start and from the end of a column. */
const ENDS = 200

export function daysOf(cells: string[]): Days | undefined {
  let [first, second] = [false, false]
  const seen: string[] = []
  for (const c of cells) {
    const m = SHAPE.exec(c)
    if (!m) continue
    first ||= +m[1] > 12
    second ||= +m[2] > 12
    if (seen[seen.length - 1] !== m[0]) seen.push(m[0])
  }
  if (!seen.length) return undefined
  const order = first && second ? 'both' : first ? 'day' : second ? 'month' : undefined
  return { ...(order ? { order } : {}), list: seen.length > ENDS * 2 ? [...seen.slice(0, ENDS), ...seen.slice(-ENDS)] : seen }
}

type Way = 'day' | 'month'
const flip = (w: Way): Way => (w === 'day' ? 'month' : 'day')
/** The day a cell stands for, read this way round; NaN when there is no such day. */
function read(s: string, way: Way): number {
  const m = SHAPE.exec(s)!
  const [d, mo] = way === 'day' ? [+m[1], +m[2]] : [+m[2], +m[1]]
  const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]
  const t = Date.UTC(y, mo - 1, d)
  return mo > 12 || new Date(t).getUTCDate() !== d ? NaN : t
}
/** Day and month as numbers, so that 5/12 and 05/12 are one. */
const plain = (s: string, turned = false): string => {
  const m = SHAPE.exec(s)!
  return (turned ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]]).join('/')
}
const rising = (l: number[]): boolean => l.every((x, i) => !i || x >= l[i - 1])
const spread = (l: number[]): number => Math.max(...l) - Math.min(...l)

/** Which way round a column was: by a number above 12, or because the other way would tear its days far apart. */
function wayOf(d: Days): Way | null {
  if (d.order === 'both') return null
  if (d.order) return d.order
  const [a, b] = (['day', 'month'] as const).map((w) => spread(d.list.map((s) => read(s, w))))
  return a * 5 < b ? 'day' : b * 5 < a ? 'month' : null
}

/** A cell that shows that day and month changed places since, or null. In doubt null, unless the other way fits well. */
export function turned(was: Days, is: Days, now = Date.now()): string | null {
  if (was.order === 'both') return null
  // Numbers above 12 in both places, or in the other one than before.
  const known = was.order
  if (is.order === 'both' || (known && is.order && known !== is.order)) return is.list.find((s) => read(s, known || 'day') !== read(s, known || 'day')) || is.list[0]
  // The same days as before, now the other way round.
  const telling = was.list.filter((s) => plain(s) !== plain(s, true))
  const there = new Set(is.list.map((s) => plain(s)))
  const [same, other] = [telling.filter((s) => there.has(plain(s))).length, telling.filter((s) => there.has(plain(s, true))).length]
  if (telling.length > 1 && other > same && other * 2 >= telling.length && same * 2 < telling.length) return is.list.find((s) => telling.some((x) => plain(x, true) === plain(s)))!
  const way = wayOf(was)
  if (!way || (is.order && is.order !== way)) return null
  const soon = now + 86400e3
  const [before, days, swapped] = [was.list.map((s) => read(s, way)), is.list.map((s) => read(s, way)), is.list.map((s) => read(s, flip(way)))]
  const [low, high] = [Math.min(...before), Math.max(...before)]
  // Days that went up (or down) all along: one that falls out of the line and stands in it the other way round.
  if (before.length > 2 && (rising(before) || rising([...before].reverse()))) {
    const down = !rising(before)
    const [l, s] = down ? [[...days].reverse(), [...swapped].reverse()] : [days, swapped]
    let [top, hit] = [-Infinity, -1]
    for (let i = 0; i < l.length; i++) {
      const fits = s[i] !== l[i] && s[i] >= top && s[i] <= soon && s[i] - top < 45 * 86400e3
      if ((l[i] < top || (l[i] > soon && high <= soon)) && fits) {
        if (hit < 0) hit = i
        top = s[i]
      } else if (l[i] < top) {
        // Others are out of the line too, whichever way they are read: it is only in another order now.
        hit = -1
        break
      } else top = hit >= 0 && fits ? s[i] : l[i]
    }
    if (hit >= 0) return (down ? [...is.list].reverse() : is.list)[hit]
  }
  // Another stretch of days altogether: this way round it does not follow on the one before, the other way it does.
  if (!is.order && swapped.every((x) => x === x)) {
    const [a, b] = [Math.min(...days), Math.max(...days)]
    const [c, d] = [Math.min(...swapped), Math.max(...swapped)]
    const odd = a < low || b < high || (b > soon && high <= soon)
    if (odd && c >= low && d >= high && d <= soon && spread(swapped) * 2 < spread(days)) return is.list.find((s) => plain(s) !== plain(s, true)) || null
  }
  return null
}
