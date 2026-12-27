// Finds a setting by the words a person would use: "make it dark", "stop the noise", "start with my pc". Every word is
// looked for in the name of a setting, in the words kept for it and in where it stands; small words are left out, an
// ending or a slip of the finger does no harm, and where nothing says every word, the nearest is offered. Pure.
import { SETTINGS, type Setting } from './list'

export interface FoundSetting {
  setting: Setting
  score: number
}

/** Words that say nothing about which setting is meant. */
const SMALL = new Set(
  'a an the my mine your our me i we us you it its this that these those is are was be been am to of in on at by for from with without and or but so if as how do does did can could would should will may might where what which when who why want need like please there here some any all let make made get got put give gives keep change changes changing set setting settings option options preference preferences configure turn turned turning switch switching enable disable activate deactivate off ensemble app apps program always never not no dont stop'.split(' '),
)
const plain = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘']/g, '')
const tokens = (s: string): string[] => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** Without the ending: notes and note, spending and spend, copies and copy. */
const root = (w: string): string => {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3).replace(/(.)\1$/, '$1')
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}
/** One letter wrong, missing, too many, or two that changed places. */
function slip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  let x = a.length
  let y = b.length
  while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y-- }
  const [p, q] = [a.slice(i, x), b.slice(i, y)]
  return (p.length <= 1 && q.length <= 1) || (p.length === 2 && q.length === 2 && p[0] === q[1] && p[1] === q[0])
}

interface Known { setting: Setting; name: string[]; words: string[]; where: string[]; text: string }
const known: Known[] = SETTINGS.map((setting) => ({
  setting,
  name: tokens([setting.label, ...(setting.also || [])].join(' ')),
  words: tokens(setting.words),
  where: tokens(`${setting.part} ${setting.page}`),
  text: plain(`${setting.label} ${setting.words}`),
}))

/** How well one word says a setting: its name before the words kept for it, a whole word before the start of one. */
function says(w: string, k: Known): number {
  const r = root(w)
  const near = (list: string[], whole: number, start: number, wrong: number): number => {
    let best = 0
    for (const t of list) {
      if (t === w || root(t) === r) return whole
      if (w.length > 2 && t.startsWith(w)) best = Math.max(best, start)
      else if (r.length > 3 && t.startsWith(r)) best = Math.max(best, start * 0.8)
      else if (w.length > 4 && slip(w, t)) best = Math.max(best, wrong)
    }
    return best
  }
  return Math.max(near(k.name, 10, 7, 5), near(k.words, 6, 4, 2.5), near(k.where, 3, 2, 1.2))
}

/** The settings meant by these words, the best first. */
export function findSettings(query: string): FoundSetting[] {
  const typed = tokens(query)
  if (!typed.length) return []
  const telling = typed.filter((w) => !SMALL.has(w))
  const words = telling.length ? telling : typed
  const phrase = plain(query).trim()
  const all = known.map((k) => {
    const each = words.map((w) => says(w, k))
    const hit = each.filter((n) => n > 0).length
    // Words that stand together, as typed, count more than the same words apart.
    const together = words.length > 1 && k.text.includes(words.join(' ')) ? 5 : 0
    return { setting: k.setting, hit, score: each.reduce((a, b) => a + b, 0) / words.length + together + (plain(k.setting.label) === phrase ? 20 : plain(k.setting.label).startsWith(phrase) ? 6 : 0) }
  })
  const most = Math.max(...all.map((x) => x.hit))
  if (!most || most * 2 < words.length) return []
  const best = all.filter((x) => x.hit === most).sort((a, b) => b.score - a.score)
  // Only what comes near the best: a word that stands in the small print of ten settings does not bring all ten.
  const near = best.filter((x) => x.score >= best[0].score * 0.45)
  return (most < words.length ? near.slice(0, 5) : near.slice(0, 12)).map(({ setting, score }) => ({ setting, score }))
}
