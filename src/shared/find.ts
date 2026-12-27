// One search for everything (10.0, G22): what was typed, read as a person means it, and how well something fits it. Words,
// days ("October", "last week", "vor drei Tagen") and kinds of things ("flyer", "table", "chat with ...") are all things a
// hit can say; what says most of them comes first, whatever kind it is. Pure: the engine that knows the words is in
// src/main/find, the window draws what comes back.
import { docHref, PAPER_EXT } from './docs'
import type { ShownKind } from './preview'

export type FindKind = 'chat' | 'said' | 'made' | 'note' | 'doc' | 'file' | 'set' | 'cmd'

/** Something the window itself can open: a command or a setting. It goes to the engine as words only. */
export interface OwnDoc { key: string; kind: 'set' | 'cmd'; title: string; words: string }

export interface FindHit {
  /** Of its own for everything there is: "said:<chat>:<row>". */
  key: string
  kind: FindKind
  title: string
  /** Where the words typed stand in the title. */
  marks: [number, number][]
  /** The words around it, when they say more than the title. */
  text?: string
  textMarks?: [number, number][]
  /** Where it is: the chat, the folder, the page. */
  where?: string
  at?: number
  score: number
  chatId?: string
  accountId?: string
  itemId?: string
  shownId?: string
  made?: ShownKind
  /** A small picture of it, or the picture itself. */
  pic?: string
  /** A note's path, a document's link, a file's path in its project. */
  path?: string
  root?: string
  /** The line of a note the words stand in, from 0. */
  line?: number
  /** The project's folder is that of the chat on screen, so it can be opened beside it. */
  here?: boolean
  /** The person said it. */
  user?: boolean
}

export interface FindAnswer { hits: FindHit[]; ms: number; /** Not everything has been read yet. */ reading?: boolean; /** When it passed each hand (epoch ms): the app's thread, the search's thread in and out, the app's thread again. For scripts/visual/find10.mjs. */ steps?: number[] }

/** What opens beside the chat when a hit is a file or a document, and the words to mark there. Null: a page belongs in a browser and code in an editor. */
export function opensAt(h: FindHit, typed: string): { href: string; words: string } | null {
  if (h.kind === 'doc') return { href: h.path!, words: h.text?.replace(/…/g, ' ').trim() || typed }
  return PAPER_EXT.test(h.path || '') || /\.(?:md|markdown|txt|csv|tsv)$/i.test(h.path || '') ? { href: docHref(h.path!, {}), words: '' } : null
}

// ───────────── words ─────────────

/** Small letters without accents: the form words have in the indexes (src/cortex/text.ts does the same there). */
export const flat = (s: string): string => s.toLowerCase().replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/æ/g, 'ae').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')

export interface Word { w: string; from: number; to: number }
const PIECES = /[\p{L}\p{N}\p{M}]+/gu
/** The words of a text and where they stand. "invoiceTemplate2" is also "invoice", "template" and "2". */
export function wordsAt(text: string, split = false): Word[] {
  const out: Word[] = []
  for (const m of text.matchAll(PIECES)) {
    const from = m.index, whole = m[0]
    out.push({ w: flat(whole), from, to: from + whole.length })
    if (!split || !/\p{Ll}\p{Lu}|\p{L}\p{N}|\p{N}\p{L}/u.test(whole)) continue
    for (const p of whole.matchAll(/\p{Lu}?\p{Ll}+|\p{Lu}+(?!\p{Ll})|\p{N}+/gu)) out.push({ w: flat(p[0]), from: from + p.index, to: from + p.index + p[0].length })
  }
  return out
}

/** Words that say nothing about what is looked for. */
export const SMALL = new Set((
  'a an the my your our his her its their me i im we us you it this that these those is are was were be been am to of in on at by for from with and or but so if as how do does did can could would should will what where which when who whom why there here any some let please show find search look give get open want need tell about said say says write wrote written had has have not no yes one ones thing things something again ' +
  'der die das den dem des ein eine einen einem einer eines mein meine meinen meiner dein unser unsere und oder aber auch als am an auf aus bei beim bis da dass durch er es fur hat habe haben hatte hier ich ihm ihn ihr im ins ist ja mir mit nach nicht noch nur ob ohne sich sie sind so uber um uns unter vom von vor war waren was weil welche welcher welches wenn wer wem wen wie wir wo zu zum zur zeig zeige such suche finde offne bitte gib kein keine etwas nochmal'
).split(' '))

// ───────────── kinds ─────────────

interface Sort { is: FindKind[]; made?: ShownKind[]; /** How surely: a "design" may be many things. */ sure?: number }
const SORTS: [string, Sort][] = [
  ['flyer flyers leaflet poster posters plakat plakate flugblatt logo logos banner postcard postkarte illustration drawing zeichnung wallpaper icon', { is: ['made'], made: ['picture'], sure: 0.8 }],
  ['picture pictures image images photo photos bild bilder foto fotos grafik graphic screenshot pic pics', { is: ['made'], made: ['picture'] }],
  ['card karte invitation einladung brochure prospekt design entwurf', { is: ['made'], made: ['picture', 'document', 'page'], sure: 0.5 }],
  ['page pages website websites site webseite homepage seite landingpage landing', { is: ['made'], made: ['page', 'app'] }],
  ['app apps game spiel dashboard prototype', { is: ['made'], made: ['app', 'page'], sure: 0.7 }],
  ['newsletter', { is: ['made'], made: ['page', 'document'], sure: 0.6 }],
  ['table tables tabelle tabellen spreadsheet excel xlsx csv sheet liste', { is: ['made', 'doc'], made: ['table'] }],
  ['list plan', { is: ['made'], made: ['table', 'document'], sure: 0.4 }],
  ['document documents dokument dokumente pdf pdfs word docx report bericht letter brief presentation prasentation slides folien deck pptx powerpoint', { is: ['made', 'doc'], made: ['document'] }],
  ['video videos film films movie clip clips mp4', { is: ['made'], made: ['video'] }],
  ['sound sounds song music musik audio podcast mp3 lied jingle recording aufnahme', { is: ['made'], made: ['audio'], sure: 0.8 }],
  ['chat chats conversation conversations unterhaltung gesprach talk', { is: ['chat', 'said'] }],
  ['message messages nachricht nachrichten answer antwort', { is: ['said', 'chat'] }],
  ['note notes notiz notizen', { is: ['note'] }],
  ['file files datei dateien', { is: ['file', 'doc', 'made'], sure: 0.7 }],
  ['setting settings einstellung einstellungen preferences option', { is: ['set'], sure: 0.7 }],
  ['command commands befehl', { is: ['cmd'] }],
]
const SORT_OF = new Map(SORTS.flatMap(([ws, s]) => ws.split(' ').map((w) => [w, s] as const)))

// ───────────── days ─────────────

const DAY = 86_400_000
const MONTHS = [['january', 'januar', 'jan', 'janner'], ['february', 'februar', 'feb'], ['march', 'marz'], ['april', 'apr'], ['may', 'mai'], ['june', 'juni', 'jun'], ['july', 'juli', 'jul'], ['august', 'aug'], ['september', 'sept', 'sep'], ['october', 'oktober', 'oct', 'okt'], ['november', 'nov'], ['december', 'dezember', 'dec', 'dez']]
const WEEKDAYS = [['sunday', 'sonntag'], ['monday', 'montag'], ['tuesday', 'dienstag'], ['wednesday', 'mittwoch'], ['thursday', 'donnerstag'], ['friday', 'freitag'], ['saturday', 'samstag', 'sonnabend']]
const SEASONS = [['spring', 'fruhling', 'fruhjahr'], ['summer', 'sommer'], ['autumn', 'fall', 'herbst'], ['winter']]
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, ein: 1, einem: 1, einer: 1, two: 2, zwei: 2, three: 3, drei: 3, four: 4, vier: 4, five: 5, funf: 5, six: 6, sechs: 6, seven: 7, sieben: 7, eight: 8, acht: 8, nine: 9, neun: 9, ten: 10, zehn: 10 }
const LAST = '(?:last|past|previous|letzte[rnms]?|vorige[rnms]?|vergangene[rnms]?)'
const THIS = '(?:this|diese[rnms]?)'

export interface When {
  from: number
  /** The end, not in it. */
  to: number
  /** The same as words: a thing may be called "Newsletter November". */
  words: string[]
  /** The same month of other years counts too, a little. */
  month?: number
}

const midnight = (y: number, m: number, d: number): number => new Date(y, m, d).getTime()
const monthOf = (w: string): number => MONTHS.findIndex((l) => l.includes(w))

/** A stretch of time said in the words, and the words without it. */
function readWhen(typed: string, now: number): { when?: When; rest: string } {
  const d = new Date(now), y = d.getFullYear(), m = d.getMonth(), day = d.getDate(), weekday = (d.getDay() + 6) % 7
  const today = midnight(y, m, day)
  const span = (from: number, to: number, words: string[] = [], month?: number): When => ({ from, to, words, ...(month === undefined ? {} : { month }) })
  const back = (n: number, unit: string): When => {
    if (/^(?:day|tag)/.test(unit)) return span(midnight(y, m, day - n), midnight(y, m, day - n + 1))
    if (/^(?:week|woche)/.test(unit)) return span(midnight(y, m, day - n * 7 - 3), midnight(y, m, day - n * 7 + 4))
    if (/^(?:month|monat)/.test(unit)) return span(midnight(y, m - n, day - 15), midnight(y, m - n, day + 16))
    return span(midnight(y - n, 0, 1), midnight(y - n + 1, 0, 1))
  }
  /** The last such month that has begun. */
  const inMonth = (k: number, year?: number): When => {
    const of = year ?? (k > m ? y - 1 : y)
    return span(midnight(of, k, 1), midnight(of, k + 1, 1), [...MONTHS[k], ...(year ? [String(year)] : [])], k)
  }
  const onDay = (dd: number, mm: number, yy?: number): When | null => {
    if (mm < 0 || mm > 11 || dd < 1 || dd > 31) return null
    let of = yy === undefined ? y : yy < 100 ? 2000 + yy : yy
    if (yy === undefined && midnight(of, mm, dd) > now) of--
    return span(midnight(of, mm, dd), midnight(of, mm, dd + 1), [...MONTHS[mm], String(dd)])
  }
  const names = MONTHS.flat().join('|')
  const tries: [RegExp, (g: string[]) => When | null][] = [
    [/\b(\d{4})-(\d\d)-(\d\d)\b/, (g) => onDay(+g[3], +g[2] - 1, +g[1])],
    [/\b(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2})\b)?/, (g) => onDay(+g[1], +g[2] - 1, g[3] ? +g[3] : undefined)],
    [new RegExp(`\\b(\\d{1,2})(?:\\.|st|nd|rd|th)?\\s+(?:of\\s+)?(${names})\\b(?:\\s+(\\d{4})\\b)?`), (g) => onDay(+g[1], monthOf(g[2]), g[3] ? +g[3] : undefined)],
    [new RegExp(`\\b(${names})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`), (g) => onDay(+g[2], monthOf(g[1]), g[3] ? +g[3] : undefined)],
    [/\b(?:day before yesterday|vorgestern)\b/, () => span(midnight(y, m, day - 2), midnight(y, m, day - 1))],
    [/\b(?:yesterday|gestern)\b/, () => span(midnight(y, m, day - 1), today, ['yesterday', 'gestern'])],
    [/\b(?:today|heute|this morning)\b/, () => span(today, midnight(y, m, day + 1), ['today', 'heute'])],
    [new RegExp(`\\b${LAST}\\s+(?:week|woche)\\b`), () => span(midnight(y, m, day - weekday - 7), midnight(y, m, day - weekday))],
    [new RegExp(`\\b${THIS}\\s+(?:week|woche)\\b`), () => span(midnight(y, m, day - weekday), midnight(y, m, day - weekday + 7))],
    [new RegExp(`\\b${LAST}\\s+(?:month|monat)\\b`), () => span(midnight(y, m - 1, 1), midnight(y, m, 1))],
    [new RegExp(`\\b${THIS}\\s+(?:month|monat)\\b`), () => span(midnight(y, m, 1), midnight(y, m + 1, 1))],
    [new RegExp(`\\b${LAST}\\s+(?:year|jahre?)\\b`), () => span(midnight(y - 1, 0, 1), midnight(y, 0, 1))],
    [new RegExp(`\\b${THIS}\\s+(?:year|jahre?)\\b`), () => span(midnight(y, 0, 1), midnight(y + 1, 0, 1))],
    // A season only where it is plainly a time: a "summer camp" is a thing.
    [new RegExp(`\\b(?:in|from|during|vom|im|aus|seit|since|${LAST}|${THIS})\\s+(?:(?:the|dem)\\s+)?(${SEASONS.flat().join('|')})\\b`), (g) => {
      const k = SEASONS.findIndex((l) => l.includes(g[1])), from = (of: number): number => midnight(of, k * 3 + 2, 1), of = from(y) > now ? y - 1 : y
      return span(from(of), midnight(of, k * 3 + 5, 1), SEASONS[k])
    }],
    [new RegExp(`\\b(\\d{1,3}|${Object.keys(NUMBERS).join('|')})\\s+(days?|weeks?|months?|years?)\\s+ago\\b`), (g) => back(NUMBERS[g[1]] ?? +g[1], g[2])],
    [new RegExp(`\\bvor\\s+(\\d{1,3}|${Object.keys(NUMBERS).join('|')})\\s+(tag(?:en)?|wochen?|monat(?:en)?|jahr(?:en)?)\\b`), (g) => back(NUMBERS[g[1]] ?? +g[1], g[2])],
    [new RegExp(`\\b(?:(?:in|from|vom|im|aus|of|since|seit|${LAST})\\s+)?(?:(?:the|dem)\\s+)?(${names})\\b(?:\\s+(\\d{4})\\b)?`), (g) => (g[1] === 'may' && !/\b(?:in|from|of|since|last)\s+may|may\s+\d{4}|^may$/.test(g[0]) ? null : inMonth(monthOf(g[1]), g[2] ? +g[2] : undefined))],
    [new RegExp(`\\b(?:on\\s+|am\\s+|${LAST}\\s+)?(${WEEKDAYS.flat().join('|')})\\b`), (g) => { const k = WEEKDAYS.findIndex((l) => l.includes(g[1])), ago = ((d.getDay() - k + 7) % 7) || 7; return span(midnight(y, m, day - ago), midnight(y, m, day - ago + 1), WEEKDAYS[k]) }],
    [/\b(20[0-4]\d)\b/, (g) => (+g[1] > y ? null : span(midnight(+g[1], 0, 1), midnight(+g[1] + 1, 0, 1), [g[1]]))],
  ]
  for (const [re, make] of tries) {
    const g = re.exec(typed)
    const when = g && make([...g])
    if (when) return { when, rest: `${typed.slice(0, g.index)} | ${typed.slice(g.index + g[0].length)}` }
  }
  return { rest: typed }
}

/** How well a moment fits: in it, a few days beside it (people are often a little off), or the same month of another year. */
export function fits(when: When, at: number): number {
  if (at >= when.from && at < when.to) return 0.92
  if (when.month !== undefined && new Date(at).getMonth() === when.month) return 0.45
  const off = at < when.from ? when.from - at : at - when.to
  const near = Math.max(3 * DAY, (when.to - when.from) * 0.12)
  return off < near ? 0.55 * (1 - off / near / 2) : 0
}

// ───────────── what is asked ─────────────

export interface Ask {
  /** A word to look for. Empty for the time asked for. */
  w: string
  /** The letters may go on: it is still being typed. */
  open?: boolean
  sort?: Sort
  when?: When
}
export interface Query { typed: string; asks: Ask[] }

export function readQuery(typed: string, now: number): Query {
  const line = flat(typed).replace(/\s+/g, ' ').trim()
  const asks: Ask[] = []
  // "What did we say about ...", "chat with ...": what is looked for is something said.
  const said = /\b(?:what|where|when|who|did|was|wo|wann|wer)\b.*\b(?:say|said|write|wrote|written|talk|talked|told|tell|ask|asked|discuss|discussed|gesagt|geschrieben|besprochen|geredet|gefragt)\b/.exec(line)
  const { when, rest } = readWhen(line, now)
  const all = wordsAt(rest)
  let telling = all.filter((x) => !SMALL.has(x.w) && !(said && /^(?:talk|talked|told|ask|asked|discuss|discussed|gesagt|geschrieben|besprochen|geredet|gefragt)$/.test(x.w)))
  // One letter says little, unless it is all there is.
  if (telling.some((x) => x.w.length > 1 || /\d/.test(x.w))) telling = telling.filter((x) => x.w.length > 1 || /\d/.test(x.w))
  if (!telling.length && !when) telling = all
  const ends = /[\p{L}\p{N}]$/u.test(line)
  const seen = new Set<string>()
  for (const x of telling) {
    if (seen.has(x.w)) continue
    seen.add(x.w)
    asks.push({ w: x.w, ...(ends && x.to === rest.length ? { open: true } : {}), ...(SORT_OF.has(x.w) ? { sort: SORT_OF.get(x.w) } : {}) })
  }
  if (when) asks.push({ w: '', when })
  if (said) asks.push({ w: '', sort: { is: ['said', 'chat'], sure: 0.7 } })
  return { typed: line, asks }
}

/** Whether it is of the kind asked for, 0 to 1. */
export function ofSort(sort: Sort, kind: FindKind, made?: ShownKind): number {
  const i = sort.is.indexOf(kind)
  if (i < 0) return 0
  if (kind === 'made' && sort.made) { const k = sort.made.indexOf(made!); return k < 0 ? 0 : (sort.sure ?? 0.95) * (k ? 0.85 : 1) }
  return (sort.sure ?? 0.95) * (i ? 0.85 : 1)
}

// ───────────── how well it fits ─────────────

/** How much an ask counts: a rare word says more than one that stands everywhere. `n`: how many have it, of `all`. */
export function weigh(a: Ask, n: number, all: number): number {
  // Nobody ever wrote it: what else was typed has to decide.
  if (a.w && !n) return 1.4
  const rare = Math.max(0.7, Math.min(6, Math.log(1 + all / (1 + n))))
  if (a.when) return 2.6
  if (!a.w) return 0.8
  return a.sort ? Math.min(2.6, rare) : rare
}

/** Of two that fit the same, a thing or a chat is meant before a line somewhere in one. */
const FIRST: Record<FindKind, number> = { chat: 1, made: 1, cmd: 0.98, set: 0.96, note: 0.97, doc: 0.95, said: 0.94, file: 0.93 }

/**
 * One number for everything: how much of what was asked it says (`met`, 0 to 1 for each ask), how much of its name that
 * is (`named`), and a little for what is new. 0: not worth showing.
 */
export function score(kind: FindKind, met: ArrayLike<number>, weights: readonly number[], named: number, at: number | undefined, now: number): number {
  let has = 0, all = 0
  for (let i = 0; i < weights.length; i++) { has += met[i] * weights[i]; all += weights[i] }
  const cover = all ? has / all : 0
  if (cover < 0.34) return 0
  const fresh = at ? 0.5 ** (Math.max(0, now - at) / (45 * DAY)) : 0
  return cover ** 1.4 * FIRST[kind] + (0.07 * named + 0.035 * fresh) * cover
}

/** Settings are found by other words for the same thing too (settings/find.ts, in the window): that counts here as well. `n`: its place there. */
export const settingScore = (n: number, every: boolean): number => (every ? 0.8 - n * 0.05 : 0.3 - n * 0.05)

/** So many are shown as the best ones. */
export const BEST = 6

/** Everything in one order: what the engine found and what the window knows itself. */
export function together(found: readonly FindHit[], settings: readonly { key: string; title: string; all: boolean }[], most = 24): FindHit[] {
  const by = new Map(found.map((h) => [h.key, h]))
  settings.forEach((s, n) => {
    const now = settingScore(n, s.all), had = by.get(s.key)
    if (!had) by.set(s.key, { key: s.key, kind: 'set', title: s.title, marks: [], score: now })
    else if (had.score < now) by.set(s.key, { ...had, score: now })
  })
  const all = [...by.values()].sort((a, b) => b.score - a.score || (b.at || 0) - (a.at || 0))
  // A chat whose name says nothing of it is there already with what was said or made in it.
  const told = new Set<string>()
  const list = all.filter((h) => {
    if (h.kind === 'chat' && !h.marks.length && told.has(h.chatId!)) return false
    if (h.kind !== 'chat' && h.chatId) told.add(h.chatId)
    return true
  })
  const top = list[0]?.score || 0
  // Far below the best there is only chance; after the first few it takes more to be worth reading.
  return list.filter((h, i) => h.score > top * (i < BEST ? 0.42 : 0.68)).slice(0, most)
}

const GROUPS: { name: string; kinds: FindKind[] }[] = [{ name: 'Chats', kinds: ['chat', 'said'] }, { name: 'Made, notes and files', kinds: ['made', 'note', 'doc', 'file'] }, { name: 'Settings and commands', kinds: ['set', 'cmd'] }]
/** The best ones first, whatever they are; what follows under at most three names. */
export function groups(hits: readonly FindHit[]): { name: string; hits: FindHit[] }[] {
  const rest = hits.slice(BEST)
  return [{ name: 'Best matches', hits: hits.slice(0, BEST) }, ...GROUPS.map((g) => ({ name: g.name, hits: rest.filter((h) => g.kinds.includes(h.kind)).slice(0, 4) }))].filter((g) => g.hits.length)
}
