// Finds a setting by the words a person would use: "make it dark", "stop the noise", "start with my pc". Every word is
// looked for in the name of a setting, in the words kept for it and in where it stands, and by other words for the same
// thing; small words are left out, a rare word counts more than a common one, an ending or a slip of the finger does no
// harm, and where nothing says every word the nearest is offered. Pure.
import { SETTINGS, type Setting } from './list'
import { PARTS } from './pages'

export interface FoundSetting {
  setting: Setting
  score: number
  /** Every word typed says it; false: the nearest there is. */
  all: boolean
}

/** Words that say nothing about which setting is meant. */
const SMALL = new Set(
  'a an the my mine your our me i im we us you it its this that these those is are was be been am to of in on at by for from with without and or but so if as how do does did can could would should will may might where what which when who why want need like please there here some any let make made making get got put give gives given set setting settings option options preference preferences configure turn turned turning switch switching enable disable activate off ensemble program thing things stuff something ill dont doesnt wont cant isnt not no yes very too just only every each one own while than then them they their he she after before into up out over always never keep keeps stop nothing same'.split(' '),
)
/** Words people use for the same thing. One of them finds what is written with another, a little less surely. */
const SAME = [
  'chat conversation discussion thread',
  'agent bot helper assistant teammate worker',
  'model ai llm brain',
  'task job work errand',
  'account subscription plan signin member',
  'money cost price spend budget dollar expensive cheap cheaper bill pay charge payment',
  'limit cap maximum max most ceiling',
  'folder directory location place path',
  'copy duplicate worktree clone',
  'notice notification alert popup ping reminder message',
  'sound noise audio loud volume',
  'picture image photo visual artwork graphic',
  'video movie clip film footage',
  'website site web internet online page',
  'browser chrome brave edge tab',
  'computer pc laptop machine desktop',
  'phone mobile iphone android smartphone',
  'remember memory memorize recall learn',
  'note document writing obsidian vault journal log diary',
  'safe safety protect secure security backup',
  'undo revert restore rollback back reset',
  'delete remove clean tidy clear erase wipe',
  'finished done complete ready finish success',
  'goal target objective',
  'retry attempt try repeat again loop same identical stuck',
  'fail failure error break broken crash problem interrupted',
  'ask confirm approve approval permission allow consent',
  'start begin open launch boot',
  'end kill quit halt cut close',
  'fast quick speed faster snappy instant',
  'small light lighter simple short little weaker',
  'smart strong strongest best quality top smartest',
  'update upgrade version newest latest newer',
  'title name headline label rename',
  'voice speak speaking talk dictate dictation microphone mic speech',
  'suggest suggestion guess predict idea',
  'share split divide spread distribute balance',
  'idle free unused spare waste',
  'change move swap other another',
  'parallel together simultaneously side',
  'more extra additional bigger',
  'leader lead boss main charge',
  'disk storage space gigabyte gb drive room',
  'connect link connection integrate integration pair access',
  'app service tool plugin connector program',
  'code coding programming developer git repository',
  'review pending waiting awaiting unmerged',
  'dark night black',
  'hear listen',
  'watch look see view',
  'text letter word font',
  'technical detail',
  'long minute hour time duration',
].map((g) => g.split(' '))
// Signing in and out are one word each, however they are written: apart, "in" and "out" say nothing.
const plain = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘']/g, '').replace(/\b(?:sign|log)(?:ged|ging|ing|ed)?[ -]?(in|out)s?\b/g, 'sign$1')
const tokens = (s: string): string[] => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** Without the ending: notes and note, spending and spend, copies and copy, moving and move. */
const root = (w: string): string => {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  const bare =
    w.length > 5 && w.endsWith('ing') ? w.slice(0, -3).replace(/(.)\1$/, '$1') : w.length > 4 && w.endsWith('ed') ? w.slice(0, -2).replace(/(.)\1$/, '$1') : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w
  return bare.length > 3 && bare.endsWith('e') ? bare.slice(0, -1) : bare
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

const LATER = new Set(Object.values(PARTS).flatMap((l) => l.filter((p) => p.more).map((p) => p.part)))
const family = new Map<string, string[]>()
for (const group of SAME) for (const w of group) family.set(root(w), [...(family.get(root(w)) || []), ...group.filter((x) => x !== w)])

interface Known { setting: Setting; name: string[]; words: string[]; where: string[]; text: string }
const known: Known[] = SETTINGS.map((setting) => ({
  setting,
  name: tokens([setting.label, ...(setting.also || [])].join(' ')),
  words: tokens(setting.words),
  where: tokens(`${setting.part} ${setting.page}`),
  text: plain(`${setting.label} ${setting.words}`),
}))

/** How well one word says a setting: its name before the words kept for it, a whole word before the start of one. */
function says(w: string, k: Known, whole = false): number {
  const r = root(w)
  const near = (list: string[], all: number, start: number, wrong: number): number => {
    let best = 0
    for (const t of list) {
      if (t === w || root(t) === r) return all
      if (whole) continue
      if (w.length > 2 && t.startsWith(w)) best = Math.max(best, start)
      else if (r.length > 3 && t.startsWith(r)) best = Math.max(best, start * 0.8)
      else if (w.length > 4 && slip(w, t)) best = Math.max(best, wrong)
    }
    return best
  }
  return Math.max(near(k.name, 10, 7, 5), near(k.words, 7, 4.5, 2.5), near(k.where, 3, 2, 1.2))
}
/** The same, or by another word for it. */
function means(w: string, k: Known): number {
  const own = says(w, k)
  if (own >= 7) return own
  let best = own
  for (const x of family.get(root(w)) || []) best = Math.max(best, says(x, k, true) * 0.6)
  return best
}

/** The settings meant by these words, the best first. */
export function findSettings(query: string): FoundSetting[] {
  const typed = tokens(query)
  if (!typed.length) return []
  const telling = [...new Set(typed.filter((w) => !SMALL.has(w)))]
  const words = telling.length ? telling : typed
  const phrase = plain(query).trim()
  const each = known.map((k) => words.map((w) => means(w, k)))
  // A word that says two settings tells more than one that says thirty.
  const weight = words.map((_, i) => Math.log(1 + known.length / (1 + each.filter((e) => e[i] >= 4).length)))
  const sum = weight.reduce((a, b) => a + b, 0)
  const all = known.map((k, n) => {
    const said = each[n].reduce((a, s, i) => a + s * weight[i], 0) / sum
    const covered = each[n].reduce((a, s, i) => a + (s > 0 ? weight[i] : 0), 0) / sum
    // Words that stand together, as typed, count more than the same words apart.
    const together = words.length > 1 && k.text.includes(words.join(' ')) ? 5 : 0
    const fit = said * (0.55 + 0.45 * covered) + together
    const names = [k.setting.label, ...(k.setting.also || [])].map(plain)
    // What waits behind "More" comes a little later: it is what almost nobody needs.
    const score = (fit + (names.includes(phrase) ? 20 : names.some((x) => x.startsWith(phrase)) ? 2 : 0)) * (LATER.has(k.setting.part) ? 0.8 : 1)
    return { setting: k.setting, fit, score, all: each[n].every((s) => s > 0) }
  })
  const top = Math.max(...all.map((x) => x.fit))
  // Below this nothing typed says a setting: better none than a wrong one.
  if (top < 1.1) return []
  const best = all.filter((x) => x.fit >= Math.max(1, top * 0.5)).sort((a, b) => b.score - a.score)
  return best.slice(0, best[0].all ? 12 : 6).map(({ setting, score, all }) => ({ setting, score, all }))
}
