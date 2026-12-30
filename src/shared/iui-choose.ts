// An ordinary table of options, read as a decision: which cells are the options, what they are held against, and
// what follows once the reader says what matters. For any model's reply, with nothing asked of the model.
// Pure functions only, checked by scripts/checks/live97.ts. Two rules hold throughout: what cannot be known from
// the table is never guessed in silence (the reader is asked which end is better), and what is not written
// (a missing figure, two currencies) is said, never filled in.
import { isCurrency, mixedWords, openWords, readNumbers } from './iui'

export interface Criterion {
  name: string
  /** Which row (or column) of the table it is. */
  at: number
  /** What it says of each option, as written; empty where it says nothing. */
  cells: string[]
  /** amount: figures on one scale. mark: yes or no, or a level such as low to high. words: only the reader can judge. */
  kind: 'amount' | 'mark' | 'words'
  /** Each option's value where one is certain. Marks run from 0 to 1. A range stands at its middle. */
  n: (number | null)[]
  /** Where a value is not one figure but a range, or open to one side ("from €45"): how far it reaches. */
  span?: ([number, number] | null)[]
  /** Whether the lower end is the better one; null when neither its name nor its unit says so. */
  low: boolean | null
  /** What its two ends are called: lowest and highest, shortest and longest, no and yes. */
  ends: [low: string, high: string]
  /** Why its figures have no order: they are in two currencies, or can be read in two ways. */
  odd?: string
}

export interface Choice {
  /** One option to a column, or one to a row. */
  by: 'column' | 'row'
  /** `at`: the column, or the row, it stands in. */
  options: { name: string; at: number }[]
  criteria: Criterion[]
  /** The table's own shape says that it weighs options against each other. */
  plain: boolean
  /** The column that holds the names, when options stand in rows. */
  names: number
}

/** What the reader said. Everything by index into the choice's options and criteria. */
export interface Picked {
  /** What matters, most important first. */
  on: number[]
  /** Which end is better, where the reader said so themselves. */
  low?: Record<number, boolean>
  /** For a row of words: the options whose words suit them. */
  like?: Record<number, number[]>
  /** Options that are out. */
  out?: number[]
}

// ───────────── what one cell says ─────────────

/** Nothing is known here. "None" is not among them: it says something. */
const NOTHING = /^(|[-–—]+|n\.?\/?a\.?|null|nil|unknown|unclear|tbd|tba|\?+|not (?:listed|stated|given|known|published|sure|specified|found|disclosed))$/i
// Notes at the end of a cell ("€383¹", "18 h*") are not part of it. Square metres are.
const tidy = (s: string): string => s.replace(/[\u00a0\u2007\u2009\u202f]/g, ' ').replace(/(?<![\d\s.](?:[kcdm]?m|ft|in|mi))(?:\s*\[\d+\]|[*†‡¹²³⁴⁵⁶⁷⁸⁹]+)+$/g, '').replace(/\s+/g, ' ').trim()
export const isNothing = (cell: string): boolean => NOTHING.test(tidy(cell))

const LEAD = /^(?:about|around|approx(?:imately|\.)?|roughly|circa|ca\.|from|starts? (?:at|from)|starting (?:at|from)|up to|under|over|less than|more than|at least|at most|only|just|\+\/-|[~≈<>≤≥±])\s*/i
const AND_UP = /^(?:from|starts?|starting|over|more than|at least|[>≥])/i
const AT_MOST = /^(?:up to|under|less than|at most|[<≤])/i

/** A cell without the words before its amount, and which way those leave it open. */
function bare(cell: string): { s: string; side?: 'up' | 'down' } {
  let s = tidy(cell).replace(/[−]/g, '-')
  let side: 'up' | 'down' | undefined
  for (let m = LEAD.exec(s); m; m = LEAD.exec(s)) {
    side ??= AND_UP.test(m[0]) ? 'up' : AT_MOST.test(m[0]) ? 'down' : undefined
    s = s.slice(m[0].length)
  }
  // "€45+", "3 h or more"
  if (!side && /^[^\s]*\d[\d.,]*(?:\s?[a-z%€£$]+)?\s?(?:\+|and up|or more)(?=$|\s*[,;(/])/i.test(s)) side = 'up'
  return { s: s.replace(/(\d)\+/, '$1'), side }
}
const NO_CHARGE = /^(?:free|none|nothing|no (?:fee|fees|cost|charge)|zero|included)$/i
const NO_END = /^(?:unlimited|unmetered|infinite|no limits?|∞)(?: \p{L}+)?$/iu
/** A flight or a train without a stop, beside others with one or two. */
const NO_STOP = /^(?:non-?stop|direct)(?: (?:flight|train|bus))?$/i
const STOPS = /^=(?:stop|change|transfer|layover|connection|stopover)$/

/** One written amount taken apart: its figure (two for a range) as text for readNumbers, and what is counted. */
interface Amount {
  a: string
  b?: string
  unit: string
  side?: 'up' | 'down'
}

/** The currency or percent sign a text starts with, if any. */
function signAt(s: string): string {
  const m = /^(?:US\$|AU\$|CA\$|[ACR]\$|%|[$€£¥₹₺₽₩₪₴₫฿]|KM(?![a-z])|kr\b|zł|Kč|[A-Za-z]{3}(?![A-Za-z]))/.exec(s)
  return m && (m[0] === '%' || isCurrency(m[0])) ? m[0] : ''
}

const DIGITS = /^[+-]?(?:\d{1,3}(?: \d{3})+(?:[.,]\d+)?|\d[\d.,]*\d|\d)/

function amountOf(cell: string): Amount | null {
  const open = bare(cell)
  let s = open.s
  const side = open.side
  const one = (): string | null => {
    const front = signAt(s)
    if (front === '%') return null
    let rest = s.slice(front.length).replace(/^\s+/, '')
    const d = DIGITS.exec(rest)?.[0]
    if (!d) return null
    rest = rest.slice(d.length)
    // "€5m" is five million; "€5/m" is by the metre.
    const size = (/^\s?(?:k|K|M|bn|Bn)(?![A-Za-z])/.exec(rest) || (front && /^m(?![A-Za-z²\d])/.exec(rest)) || [''])[0]
    rest = rest.slice(size.length)
    const back = front ? '' : signAt(rest.replace(/^\s+/, ''))
    s = back ? rest.replace(/^\s+/, '').slice(back.length) : rest
    return `${front}${d.replace(/ /g, '')}${size.trim().replace('m', 'M')}${back}`
  }
  const a = one()
  if (a == null) return null
  let b: string | undefined
  const to = /^\s*(?:[-–—]|to\b|bis\b)\s*(?=[^A-Za-z\s]|(?:US\$|EUR|USD|GBP|CHF|KM)\s?\d)/i.exec(s)
  if (to) {
    const was = s
    s = s.slice(to[0].length)
    const got = one()
    if (got == null) s = was
    else b = got
  }
  // A remark after the amount is not part of its unit: "5 h (one change)", "€383, the cheapest".
  const unit = s.replace(/^-(?=[a-z])/i, '').split(/\s*[,;(]|\s[-–—+]\s|\.\s/)[0].trim().replace(/\.$/, '')
  // A currency belongs to both ends of a range: "€380 to 420", "380 to 420 €".
  if (b != null) {
    const sa = signOf(a)
    const sb = signOf(b)
    if (sa && !sb) return { a, b: `${b}${sa}`, unit }
    if (sb && !sa) return { a: `${a}${sb}`, b, unit }
  }
  return { a, b, unit, side }
}
const signOf = (s: string): string => signAt(s) || signAt(s.replace(/^[+-]?[\d.,]+(?:k|K|M|bn|Bn)?/, ''))

/** Units that can be turned into each other: what they measure, and how many of its base unit each is. */
const UNITS: [RegExp, string, number][] = [
  [/^(?:ms|milliseconds?|millis)$/i, 'time', 1 / 60_000],
  [/^(?:s|secs?|seconds?)$/i, 'time', 1 / 60],
  // English, then German, Slovene, Croatian and Bosnian, French, Spanish, Italian, Dutch.
  [/^(?:mins?|minutes?|minuten|minut[aeiu]?|minutos?)$/i, 'time', 1],
  [/^(?:h|hrs?|hours?|std|stunden?|ur[aei]?|sat[ai]?|heures?|horas?|or[ae]|uur)$/i, 'time', 60],
  [/^(?:d|days?|tage?n?|dan|dana|dni|dneva|dnevi|jours?|d[ií]as?|giorn[oi]|dag(?:en)?)$/i, 'time', 1440],
  [/^(?:wks?|weeks?|wochen?|ted(?:en|na|ni|nov)|tjed(?:an|na|ni|ana)|sedmic[ae]|semaines?|semanas?|settiman[ae]|weken)$/i, 'time', 10_080],
  [/^(?:mos?|months?|monate?n?|mj?esec(?:a|i|ev)?|mois|mes|meses|mes[ei]|maand(?:en)?)$/i, 'time', 43_800],
  [/^(?:yrs?|years?|jahre?n?|let[oia]?|godin[aeu]|ans?|ann[ée]es?|a[ñn]os?|ann[oi]|jaar)$/i, 'time', 525_600],
  [/^(?:g|grams?)$/i, 'weight', 1],
  [/^(?:kg|kgs|kilos?|kilograms?)$/i, 'weight', 1000],
  [/^(?:lbs?|pounds?)$/i, 'weight', 453.592],
  [/^(?:oz|ounces?)$/i, 'weight', 28.3495],
  [/^(?:t|tons?|tonnes?)$/i, 'weight', 1_000_000],
  [/^(?:kb)$/i, 'data', 1 / 1000],
  [/^(?:mb)$/i, 'data', 1],
  [/^(?:gb)$/i, 'data', 1000],
  [/^(?:tb)$/i, 'data', 1_000_000],
  [/^(?:mm)$/i, 'length', 0.001],
  [/^(?:cm)$/i, 'length', 0.01],
  [/^(?:km|kms|kilomet(?:er|re)s?)$/i, 'length', 1000],
  [/^(?:mi|miles?)$/i, 'length', 1609.344],
  [/^(?:met(?:er|re)s?)$/i, 'length', 1],
  [/^(?:ft|feet|foot)$/i, 'length', 0.3048],
  [/^(?:in|inch|inches|"|”|″)$/i, 'length', 0.0254],
  [/^(?:m²|m2|sq\.? ?m|sqm|square met(?:er|re)s?)$/i, 'area', 1],
  [/^(?:ft²|ft2|sq\.? ?ft|sqft|square f(?:ee|oo)t)$/i, 'area', 0.092903],
  [/^(?:ml|millilit(?:er|re)s?)$/i, 'volume', 0.001],
  [/^(?:cl|centilit(?:er|re)s?)$/i, 'volume', 0.01],
  [/^(?:l|lit(?:er|re)s?)$/i, 'volume', 1],
]
const PER_TIME: [RegExp, number][] = [
  [/^(?:mo|month|monthly|pcm|monat|monatlich|mj?esec|mj?ese[cč]no|mois|mes|mese|maand)$/, 1],
  [/^(?:yr|y|year|yearly|annually|annum|jahr|jährlich|leto|letno|godina|godi[sš]nje|an|año|anno|jaar)$/, 1 / 12],
  [/^(?:wk|week|weekly|woche|teden|tjedan|semaine|semana|settimana)$/, 365 / 12 / 7],
  [/^(?:day|daily|tag|dan|jour|d[ií]a|giorno|dag)$/, 365 / 12],
]

/** What an amount is counted in, made comparable: "/user/month" and "per user a year" differ only in how often. */
function unitOf(unit: string, money: boolean): { dim: string; by: number } {
  const u = unit.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!u) return { dim: '', by: 1 }
  if (money) {
    let by = 1
    let often = ''
    const parts = u
      .replace(/^(?:pp|p\.p\.|per head|each)$/, '/person')
      .split(/\s*\/\s*|\s*\b(?:per|an?|each|pro|na|par|al|por)\b\s*|\s+/)
      .map((p) => p.trim())
      .filter(Boolean)
      .filter((p) => {
        const t = PER_TIME.find(([re]) => re.test(p))
        if (t) [by, often] = [t[1], 'often']
        return !t
      })
      .map((p) => p.replace(/^(?:people|persons?|guest|head|pax)$/, 'person').replace(/^(?:seat|member|users)$/, 'user').replace(/s$/, ''))
    const per = [...parts.sort(), often].filter(Boolean).join('/')
    return { dim: per && `per ${per}`, by }
  }
  const known = UNITS.find(([re]) => re.test(u))
  if (known) return { dim: known[1], by: known[2] }
  // Mbps are bits, MB/s are bytes: eight times as much.
  const rate = /^([kKMG])(?:(b|bit)|(B))(?:ps|\/s(?:ec)?)$/.exec(unit.trim()) || /^([kmg])(b|bit)ps$/.exec(unit.trim())
  if (rate) return { dim: 'rate', by: { k: 0.001, m: 1, g: 1000 }[rate[1].toLowerCase() as 'k' | 'm' | 'g'] * (rate[3] ? 8 : 1) }
  return { dim: `=${u.replace(/s$/, '')}`, by: 1 }
}

/** "5 h 30 min", "1h20", "2 days": the whole of it as minutes. */
function minutesOf(cell: string): number | null {
  let s = bare(cell).s.split(/\s*[,;(]|\s[-–—]\s/)[0]
  let total = 0
  let last = Infinity
  let parts = 0
  while (s) {
    const m = /^(\d+(?:[.,]\d{1,2})?)\s*([a-z]*)\.?\s*(?:and\s+)?/i.exec(s)
    if (!m) return null
    // "1h20", "1h 20m": what follows hours is minutes.
    const unit = !m[2] ? (parts && last === 60 ? 'min' : '') : /^m$/i.test(m[2]) && parts && last === 60 ? 'min' : m[2]
    const known = UNITS.find(([re, dim]) => dim === 'time' && re.test(unit))
    if (!known || known[2] >= last) return null
    total += Number(m[1].replace(',', '.')) * known[2]
    last = known[2]
    parts++
    s = s.slice(m[0].length)
  }
  return parts ? total : null
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
/** "12 May", "May 12, 2027", "2027-05-12", "12.5.2027" as a day: with its year when that is written. */
function dayOf(s: string): { y: number | null; m: number; d: number } | null {
  const named = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? )?(?:(\d{1,2})(?:st|nd|rd|th|\.)? ([a-z]{3})[a-z]*\.?|([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?)(?:,? ((?:19|20)\d{2}))?$/i.exec(s)
  const plain = named ? null : /^((?:19|20)\d{2})-(\d{2})-(\d{2})$/.exec(s) || /^(\d{1,2})\. ?(\d{1,2})\. ?((?:19|20)\d{2})$/.exec(s)
  const [y, m, d] = named ? [named[5], MONTHS.indexOf((named[2] || named[3]).toLowerCase()) + 1, named[1] || named[4]] : plain ? (plain[1].length === 4 ? [plain[1], plain[2], plain[3]] : [plain[3], plain[2], plain[1]]) : []
  return m && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? { y: y ? Number(y) : null, m: Number(m), d: Number(d) } : null
}

type Read = Pick<Criterion, 'kind' | 'n' | 'odd' | 'span'> & { dim?: string; money?: boolean; percent?: boolean; family?: string; /** "±0.5": how far off it may be. */ off?: boolean }

/** Cells that are figures on one scale: the same currency, and units that are the same or can be turned into each other. */
function readAmounts(cells: string[]): Read | null {
  // "9 am – 5 pm" and "12 May" have figures in them and are no amounts.
  if (cells.some((c) => /\d ?[ap]\.?m\b|\d:\d{2}(?!\d)/i.test(c)) || cells.filter((c) => dayOf(tidy(c))).length > 1) return null
  const said = cells.map((c) => !isNothing(c))
  const blank = cells.map(() => null) as (number | null)[]
  const off = said.some(Boolean) && cells.every((c, i) => !said[i] || /^(?:±|\+\/-)/.test(tidy(c))) || undefined
  const time = cells.map((c, i) => (said[i] ? minutesOf(c) : null))
  const open = (v: number, side: 'up' | 'down' | undefined): [number, number] | null => (side === 'up' ? [v, Infinity] : side === 'down' ? [-Infinity, v] : null)
  if (said.filter(Boolean).length >= 2 && time.every((t, i) => !said[i] || t != null)) return { kind: 'amount', n: time, dim: 'time', off, span: time.map((t, i) => (t == null ? null : open(t, bare(cells[i]).side))) }
  const parts = cells.map((c, i) => (said[i] ? amountOf(c) : null))
  const without = (re: RegExp): boolean[] => cells.map((c, i) => said[i] && !parts[i] && re.test(tidy(c).split(/\s*[,;(]/)[0]))
  const direct = without(NO_STOP)
  const none = without(NO_CHARGE).map((v, i) => v || direct[i])
  const endless = without(NO_END)
  if (!parts.some(Boolean) || parts.some((p, i) => said[i] && !p && !none[i] && !endless[i])) return null
  const flat = parts.flatMap((p) => (p ? [p.a, p.b ?? null] : [null, null]))
  const read = readNumbers(flat)
  // Two currencies, or a figure that can be read in two ways, have no order.
  if (read.mixed) return { kind: 'words', n: blank, odd: `The figures are ${mixedWords(read.mixed)}` }
  if (read.unsure.some(Boolean)) return { kind: 'words', n: blank, odd: openWords(read.as.filter((v, i): v is string => !!v && read.unsure[i])) }
  if (flat.some((f, i) => f != null && read.n[i] == null)) return null
  const money = !!read.money
  if (money && read.partly) return null
  const units = parts.map((p) => (p ? unitOf(p.unit, money) : null))
  // "300 m" beside "1.2 km" is metres.
  if (units.some((u) => u?.dim === 'length')) units.forEach((u, i) => u?.dim === '=m' && (units[i] = { dim: 'length', by: 1 }))
  const dims = new Set(units.filter(Boolean).map((u) => u!.dim))
  if (direct.some(Boolean) && ![...dims].every((d) => STOPS.test(d))) return null
  // One that names no unit is counted like the others, as long as those all say the same one.
  const same = new Set(units.filter((u) => u?.dim).map((u) => `${u!.dim} ${u!.by}`))
  if (dims.size > 1 && !(dims.size === 2 && dims.has('') && same.size === 1 && !money)) return { kind: 'words', n: blank, odd: 'The figures are not counted in the same way' }
  const shared = units.find((u) => u?.dim)?.by ?? 1
  const span = blank.map(() => null) as ([number, number] | null)[]
  const n = blank.map((_, i) => {
    if (none[i]) return 0
    if (endless[i]) return Infinity
    if (!parts[i]) return null
    // A figure without a unit is in the one the others all name.
    const by = units[i]!.dim ? units[i]!.by : shared
    const lo = read.n[i * 2]! * by
    const hi = read.n[i * 2 + 1]
    if (hi == null) {
      span[i] = open(lo, parts[i]!.side)
      return lo
    }
    span[i] = [Math.min(lo, hi * by), Math.max(lo, hi * by)]
    return (lo + hi * by) / 2
  })
  // "None" beside prices is no charge; "included" beside anything else is not a number of it.
  if (!money && cells.some((c, i) => none[i] && !direct[i] && !/^(?:none|zero|nothing)$/i.test(tidy(c)))) return null
  const dim = [...dims].find(Boolean) || ''
  return { kind: 'amount', n, dim, money, percent: !!read.percent, off, span }
}

const YES = /^(?:✓|✔️?|✅|☑️?|👍|🟢)|^(?:yes|yep|true|included|supported|available|full|built-?in)(?=$|\s*[,;:(–—-])/iu
const NO = /^(?:✗|✘|❌|✕|✖️?|👎|🔴)|^(?:×|no|nope|none|never|false|missing|unsupported|unavailable|not (?:included|supported|available|possible))(?=$|\s*[,;:(–—-])/iu
const PART = /^(?:⚠️?|🟡|🟠|◐|➖)|^(?:partly|partial|partially|limited|some|sometimes|optional|add-?on|extra|paid|beta|basic)(?=$|\s*[,;:(–—-])/iu

const word = (s: string): RegExp => new RegExp(`^(?:${s})$`, 'i')
/** Words that say how much or how good, by family. In the first family the name of the row says which end is better. */
const LEVELS: { family: string; words: [RegExp, number][] }[] = [
  { family: 'level', words: [[word('none|zero'), 0], [word('very low|minimal|negligible|tiny|very little'), 0.08], [word('low|little|small|light|minor'), 0.25], [word('medium|moderate|mid|average|normal|some'), 0.5], [word('high|large|big|heavy|significant|considerable|lots|a lot'), 0.75], [word('very high|very large|huge|extreme|severe'), 1]] },
  { family: 'good', words: [[word('terrible|awful|very poor|very bad'), 0], [word('bad|poor|weak'), 0.15], [word('basic|limited|fair|ok|okay|so-so|mediocre|average|decent|moderate|medium|acceptable|adequate'), 0.4], [word('good|solid|nice|fine'), 0.7], [word('very good|strong|great|robust|rich|mature'), 0.88], [word('excellent|outstanding|superb|best|top|exceptional|best in class|perfect|industry-leading'), 1]] },
  { family: 'good', words: [[word('very hard|very difficult|very complex|very steep'), 0], [word('hard|difficult|complex|complicated|steep|high effort'), 0.15], [word('medium|moderate|average|ok|okay|some work'), 0.5], [word('easy|simple|gentle|straightforward|low effort|beginner-friendly'), 0.85], [word('very easy|very simple|trivial|effortless'), 1]] },
  { family: 'good', words: [[word('very slow'), 0], [word('slow'), 0.15], [word('medium|moderate|average|ok|okay'), 0.5], [word('fast|quick'), 0.85], [word('very fast|fastest|instant|blazing(?: |-)fast'), 1]] },
  { family: 'good', words: [[word('very expensive'), 0], [word('expensive|pricey|costly|dear'), 0.15], [word('medium|moderate|mid-range|average|reasonable|fair'), 0.5], [word('cheap|affordable|inexpensive|budget|low-cost'), 0.85], [word('very cheap|free|cheapest'), 1]] },
]

const RATED = /^(\d+(?:[.,]\d+)?)\s*(?:\/|out of|of)\s*(\d+)(?=$|\s*[,;(]|\s+stars?)/i
const STARS = /^([★⭐🌟]️?)+(½)?(☆️?)*$/u

function readMarks(cells: string[]): Read | null {
  const clean = cells.map(tidy)
  const said = clean.map((c) => !isNothing(c))
  const count = said.filter(Boolean).length
  if (count < 2) return null
  const all = (f: (c: string) => number | null): (number | null)[] | null => {
    const out = clean.map((c, i) => (said[i] ? f(c) : null))
    return out.every((v, i) => !said[i] || v != null) ? out : null
  }
  const flags = all((c) => (YES.test(c) ? 1 : NO.test(c) ? 0 : PART.test(c) ? 0.5 : null))
  if (flags && flags.some((v) => v === 1 || v === 0)) return { kind: 'mark', n: flags, family: clean.every((c, i) => !said[i] || /^[^\p{L}\p{N}]/u.test(c)) ? 'tick' : 'yes' }
  const rated = clean.map((c, i) => (said[i] ? RATED.exec(c) : null))
  if (rated.every((m, i) => !said[i] || m) && new Set(rated.filter(Boolean).map((m) => m![2])).size === 1) {
    const top = Number(rated.find(Boolean)![2])
    const n = rated.map((m) => (m ? Number(m[1].replace(',', '.')) / top : null))
    if (top > 0 && n.every((v) => v == null || v <= 1)) return { kind: 'mark', n, family: 'good' }
  }
  if (clean.every((c, i) => !said[i] || STARS.test(c))) {
    const got = clean.map((c, i) => (said[i] ? [(c.match(/[★⭐🌟]/gu) || []).length + (/½/.test(c) ? 0.5 : 0), (c.match(/☆/gu) || []).length] : null))
    const top = Math.max(5, ...got.filter(Boolean).map((g) => Math.ceil(g![0]) + g![1]))
    return { kind: 'mark', n: got.map((g) => (g ? g[0] / top : null)), family: 'good' }
  }
  // "$$": how dear, as guides write it.
  const dear = all((c) => { const m = /^([$€£¥])(\1{0,4})(?:\s?[–—-]\s?(\1{1,5}))?$/.exec(c); return m ? (m[2].length + 1 + (m[3]?.length ?? m[2].length + 1)) / 10 : null })
  if (dear) return { kind: 'mark', n: dear, family: 'level', money: true }
  for (const f of LEVELS) {
    const level = (w: string): number | null => f.words.find(([re]) => re.test(w.trim()))?.[1] ?? null
    const n = all((c) => {
      const s = c.split(/\s*[,;(]|\s[–—-]\s/)[0].replace(/^[^\p{L}]+/u, '')
      const whole = level(s)
      if (whole != null) return whole
      // "Low to medium", "medium-high": between the two.
      const two = s.split(/\s*(?:\bto\b|[-–—/])\s*/)
      const [a, b] = two.length === 2 ? two.map(level) : [null, null]
      return a != null && b != null ? (a + b) / 2 : null
    })
    if (n) return { kind: 'mark', n, family: f.family }
  }
  return null
}

// ───────────── which end is better ─────────────

const has = (words: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'iu')
/** Said first: these settle a name that has other telling words in it. */
const LOW_FIRST = has('(?:memory|ram|cpu|power|fuel|energy|disk|battery|data|water) (?:use|usage|consumption|footprint|draw|drain)|(?:price|cost|fee|rent|fare)s?|(?:response|load|loading|start-?up|boot|build|compile|travel|journey|commute|flight|flying|driving|walking|waiting|wait|delivery|lead|set-?up|cook|cooking|prep|preparation|processing|charge|charging|refund|payout|approval|claims?|verification|repair|shipping|transfer) times?|time to \\S+|0 ?[–-] ?(?:60|62|100)|learning curve|(?:bundle|download|app|file|install) size|error rate|failure rate|open issues|known issues|vendor lock-?in|screen time')
const HIGH_FIRST = has('(?:cost|price|energy|tax|time) savings?|savings?|discount|cashback|battery(?: life)?|warranty|guarantee|play(?:back|time)|run ?time|uptime|shelf life|life ?span|free trial|trial|grant|salary|income|wages?|earnings|revenue|profit|margin|yield|prizes?|awards?|rebates?|refunds?|dividends?|rewards?|(?:annual|expected|average) returns?|return on \\S+|return (?:window|period)|funding|water resistance|payload|towing|load capacity|fuel economy|energy efficiency|noise cancell?(?:ation|ing)|time off|holiday|vacation|(?:paid|annual|parental|maternity|paternity|sick) leave|distance (?:per|on (?:a|one)) (?:\\p{L}+ )?(?:charge|tank|fill-?up|battery|lit(?:er|re)|gallon)|support hours|resale value|value for money|context window')
const LOW = has('costs?|price|prices|pricing|fees?|rent|fare|fares|expenses?|spend|spending|deposit|apr|premium|tax|taxes|debt|mortgage|durations?|latency|ping|p50|p90|p95|p99|ttfb|delays?|commute|travel|journeys?|distance|weight|weighs?|noise|risks?|efforts?|complexity|maintenance|overhead|set-?up|downtime|errors?|bugs?|crashes|defects?|emissions?|co2|co₂|footprint|consumption|rain|rainy|crime|pollution|turnaround|delivery|difficulty|stairs|stops|transfers|stopovers?|layovers?|changes|penalt(?:y|ies)|drawbacks?|lock-?in|mileage|preis|preise|kosten|dauer|gewicht|entfernung|fahrzeit|miete|prix|co[uû]ts?|dur[ée]e|poids|loyer|precios?|costes?|costos?|duraci[oó]n|peso|distancia|alquiler|prezz[oi]|durata|affitto|cijen[ae]|cen[ae]|trajanje|te[zž]ina|te[zž]a|najam|stro[sš]ki|tro[sš]kovi|lieferzeit|lieferung|reisezeit|geb[üu]e?hr(?:en)?|risiko|aufwand|dostav[ae]|rok dostave|razdalja|oddaljenost|udaljenost|provizija|tveganje|rizik|livraison|d[ée]lai|frais|entrega|consegna|riesgo|rischio')
const HIGH = has('ratings?|scores?|reviews?|stars?|speed|speeds|throughput|bandwidth|rps|fps|requests per second|tokens per second|storage|ram|capacity|performance|quality|coverage|accuracy|precision|recall|f1|support|flexibility|customi[sz]ation|range|resolution|brightness|benefits?|seats|seating|bedrooms?|bathrooms?|sun|sunny|sunshine|satisfaction|popularity|reliability|availability|security|privacy|safety|durability|features?|scalability|ease|comfort|convenience|walkability|integrations?|ecosystem|community|documentation|docs|maturity|stability|downloads|contributors|portability|efficiency|transparency|space|leg ?room|camera|updates|luggage|baggage|bags?|bewertung|speicher|akku(?:laufzeit)?|autonomie|valoraci[oó]n|bater[ií]a|valutazione|ocjena|ocena|baterija|leistung|qualit[äa]t|reichweite|garantie|rabatt|sicherheit|kakovost|kvaliteta?|zmogljivost|kapacitet[ae]?|doseg|domet|garancija|jamstvo|popust|varnost|sigurnost|udobnost|remise|garant[ií]a|garanzia|descuento|ahorro|sconto|calidad|qualit[àé]')
/** Names that can go either way, and words that turn a name round: "speed limit", "RAM needed", "deposit refundable". */
const EITHER_WAY = has('braking|theft|unsafe|dead pixels|standby|negative|poor|bad|worst|missing|lacking|broken|shared|(?:1|2|one|two)-star|(?:contract|visa|stay|licen[cs]e|support|access|cover(?:age)?|rental|loan|course|program(?:me)?|subscription|membership|session|protection|storage) durations?|loss|losses|temperatures?|temp|(?:suspension|fork|wheel|key|shock|rear|front|lift|pedal) travel|pay|payout|bonus|allowance|budget|limits?|cap|balance|value|amount|volume|turnover|sales|worth|credit|equity|impact|interest|needed|required|requirements?|minimum|maximum|used|lost|refundable|optional|waived|retained|retention|after discount|before discount')
const GETTING_THERE = has('flights?|drives?|walk|ride|train|bus|car|coach|ferry|door to door|there and back')

/** A yes everybody wants, and one nobody does. Any other yes or no is for the reader to say. */
const WANTED = has('refundable|money back|cancel any ?time|free cancell?ation|free|included|supports?|supported|works? (?:on|with|in|offline)|offline(?: use| mode| access)?|export|dark mode|open source|encrypt(?:ed|ion)|backups?|room for|space for|fits|big enough|meets|parking|wi-?fi|internet|breakfast|kitchen|balcony|garden|lift|elevator|air con(?:ditioning)?|step-free|accessible|pets? (?:allowed|friendly)|waterproof|water-?resistant|warranty|guarantee|api(?: access)?|sso|2fa|mobile app|sync|integrations?|templates?|custom domains?|version history|collaboration|pool|gym|sauna|terrace|sea view|dishwasher|washing machine|washer|dryer|heating|bluetooth|usb-?c|touch ?screen|(?:fast|wireless) charging|e-?sim|carplay|android auto|(?:paper |print )?proof|samples?|tracking')
const UNWANTED = has('ads?|adverts?|advertising|hidden|surcharges?|watermarks?|lock-?in|noise|noisy|known issues|downtime|tolls?|(?:set-?up|cancell?ation|booking|extra|hidden|service|exit|late) (?:fees?|costs?|charges?)|penalt(?:y|ies)|drawbacks?|delays?|risks?|requires|credit card')
const WITHOUT = /(?<!\p{L})(?:no|without|zero|never|not)(?!\p{L})|(?:-| )free(?!\p{L})/iu

/** What an insurance or a fund pays is not what it costs. */
const PAID_OUT = has('cover(?:age)?(?! (?:charge|fee|price|letter)s?)|insured|compensation|stipend|scholarship|pension')
/** Money that may come in, or what an insurance takes and not what it pays: for the reader to say. */
const MONEY_IN = has('trade-?in|returns?(?! (?:flight|ticket|fare|trip|journey|train|shipping|postage))|match(?:ing)?|contributions?|receive[ds]?|raised|assets?|donations?|tips?')
const BY_THE_MONTH = /(?<!\p{L})(?:per|a|each) (?:day|week|month|year)|(?:dai|week|month|year)ly|annual|excess|deductible/iu
/** What the unit alone settles: "18 kWh/100 km" is used up on the way, "45 mpg" is how far it goes. */
const USED_UP = /(?<!\p{L})(?:k?wh|l|lit(?:er|re)s?|gal(?:lons?)?|k?g)\s?(?:(?:\/|per )\s?100\s?(?:km|mi)|\/\s?(?:km|mi))(?!\p{L})/iu
const GOES_FAR = /(?<!\p{L})(?:mpg|(?:km|mi|miles?)\s?(?:\/|per )\s?(?:kwh|l|lit(?:er|re)|gal(?:lon)?))(?!\p{L})/iu
const EXACT = has('accuracy|precision|tolerance|errors?|deviation|drift|repeatability|genauigkeit')
/** Given in millimetres, grams or degrees, how exact something is means how far off, or how small a step. */
const STEPS = /^(?:length|weight|=m|=[µμn]m|=°.*|=deg.*|=arc.*)$/
const EFFICIENT = has('efficiency|economy|effizienz')
/** Words for something good that, counted in hours or days, are about how long it takes, or how long it goes on. */
const ANSWERS = has('responses?|repl(?:y|ies)|time to answer|resolution')
const QUICK = has('speeds?|performance')
const LASTING = has('sun|sunny|sunshine|akku(?:laufzeit)?|autonomie|bater[ií]a|baterija|garantie|garancija|jamstvo|garant[ií]a|garanzia|durability')
const KEPT_UP = has('support|updates|security|coverage')
/** What a thing carries, not what it weighs. */
const CARRIES = has('(?:max(?:imum)?\\.?|user|rider|passenger|driver|person|child|patient|carry(?:ing)?|cargo|load) (?:\\p{L}+ )?(?:weight|mass)|weight (?:capacity|rating|range|class)')
const RANKED = has('rank(?:ed|ing|ings)?|places?|placed|positions?|standings?|finish(?:ed)?|league|chart|seed(?:ed)?')
const NEWER = has('generations?|gen|editions?|releases?')
/** What may stand behind the word that tells, without making the name one of something else. */
const STILL = /^(?:[\s\d.,]+|(?:included|incl|total|net|gross|overall|average|avg|mean|median|typical|peak|real|world|wltp|epa|rated|measured|estimated|est|scores?|ratings?|levels?|rate|index|points|count|number|space|size|hours|days|nights|year|month|week|day|hour|up|down|upload|download|read|write|city|highway|combined|one-way|return|yearly|monthly|daily|annual|only|available|nearby|time|times)(?!\p{L}))+/iu

/** "(1 is best)", "lower is better": the heading says it itself. */
const SAID = /(?<![\p{L}\d.,])(lower|lowest|less|least|fewer|smaller|shorter|higher|highest|more|most|larger|longer|\d+)\s*(?:is|are|=|:)\s*(?:the )?(?:best|better)(?!\p{L})/iu

/** "Support tickets" are tickets, "camera bump" a bump: the word that tells has to be what is counted, or nobody can say from here. */
function isAbout(name: string, re: RegExp): boolean {
  return [...name.matchAll(new RegExp(re.source, 'giu'))].some((m) => {
    // "People per bathroom" are people.
    if (/(?<!\p{L})(?:per|without|until|before|after)\s(?:\p{L}+\s){0,2}$/iu.test(name.slice(0, m.index))) return false
    const rest = name.slice(m.index + m[0].length).replace(STILL, '')
    return !rest || /^[^\p{L}]/u.test(rest) || /^(?:of|for|in|at|per|with|on|to|and|or|from|by|under|after|before|when|while|during|between|until|via|within|over|around|an?|the|je|pro|par|por|al|na|za|po|für|von|del?|di|du|en|im|bei|od|do)(?!\p{L})/iu.test(rest)
  })
}

function better(name: string, r: Read): boolean | null {
  const said = r.family === 'yes' || r.family === 'tick' ? null : SAID.exec(name)?.[1]
  if (said) return /^(?:l(?:ow|ess|east)|few|small|short|[01]$)/i.test(said)
  if (r.family === 'good') return false
  if (r.family === 'clock') return null
  if (r.family === 'place') return true
  // The 13th generation, and the 3rd floor.
  if (r.family === 'nth') return RANKED.test(name) ? true : NEWER.test(name) ? false : null
  if (r.family === 'yes' || r.family === 'tick') {
    const bad = UNWANTED.test(name)
    // "No cancellation fee": a yes is good again.
    if (bad) return WITHOUT.test(name) ? false : EITHER_WAY.test(name) || WANTED.test(name) ? null : true
    if (WITHOUT.test(name)) return null
    if (WANTED.test(name)) return /(?<!\p{L})(?:deposit|fees?|costs?|needed|required|limits?)(?!\p{L})/iu.test(name) ? null : false
    // A tick says that something is there, which is what a table of features is about.
    return r.family === 'tick' && !EITHER_WAY.test(name) ? false : null
  }
  const time = r.dim === 'time'
  if (r.off) return EXACT.test(name) ? true : null
  if (r.kind === 'amount' && !r.money) {
    const unit = `${name} ${r.dim || ''}`
    if (STEPS.test(r.dim || '') && (EXACT.test(name) || has('resolution').test(name))) return EITHER_WAY.test(name) ? null : true
    if (USED_UP.test(unit)) return true
    if (GOES_FAR.test(unit)) return false
    if (EFFICIENT.test(name) && /^(?:=k?wh|volume|time)/.test(r.dim || '')) return null
  }
  if (time && ANSWERS.test(name)) return EITHER_WAY.test(name) ? null : true
  const lowFirst = LOW_FIRST.test(name)
  const paid = !!r.money && PAID_OUT.test(name)
  if (r.money && (MONEY_IN.test(name) || (paid && (BY_THE_MONTH.test(name) || /often|^per/.test(r.dim || ''))))) return null
  const highFirst = HIGH_FIRST.test(name) || paid
  if (lowFirst !== highFirst) return EITHER_WAY.test(name) && !/value for money|resale value/i.test(name) ? null : lowFirst
  // "Cost savings" is about the savings.
  if (highFirst) return /(?:cost|price|energy|tax|time) savings?/i.test(name) ? false : null
  if (EITHER_WAY.test(name)) return null
  const low = LOW.test(name)
  const high = HIGH.test(name)
  // Words of both kinds: nobody can say from here.
  if (low && high) return null
  if (low) return CARRIES.test(name) || !isAbout(name, LOW) ? null : true
  if (high) {
    if (time) return QUICK.test(name) ? true : LASTING.test(name) || (KEPT_UP.test(name) && r.n.every((v) => v == null || v >= 90 * 1440)) ? false : null
    return /^=(?:°|deg)/.test(r.dim || '') || !isAbout(name, HIGH) ? null : false
  }
  if (r.money) return true
  // Not grams as such: of protein, or of luggage, more may well be better.
  if ((r.dim === 'time' || r.dim === 'length') && GETTING_THERE.test(name)) return true
  return null
}

const FAR = has('distances?|walk|drive|commute|travel|journeys?|flight|ride|range|far|to the .*|from the .*')
const HEAVY = has('weigh\\p{L}*|gewicht|poids|peso|te[zž]in?a')
const ROOMY = has('sizes?|space|area|capacity|volume|storage|screen|surface|boot|trunk|velikost|veli[cč]ina|gr[öo][sß]+e|taille|tama[ñn]o')
function endsOf(name: string, r: Read): [string, string] {
  if (r.family === 'yes' || r.family === 'tick') return ['no', 'yes']
  if (r.family === 'good') return ['weakest', 'best']
  if (r.family === 'clock') return ['earliest', 'latest']
  if (r.family === 'place' || (r.family === 'nth' && RANKED.test(name))) return ['top', 'bottom']
  if (r.dim === 'time' || (r.dim === 'length' && FAR.test(name))) return ['shortest', 'longest']
  if (HEAVY.test(name)) return ['lightest', 'heaviest']
  if (r.dim === 'length' || r.dim === 'data' || r.dim === 'area' || r.dim === 'volume' || (!r.money && !r.percent && r.kind === 'amount' && ROOMY.test(name))) return ['smallest', 'largest']
  return ['lowest', 'highest']
}

const CLOCK = /^(\d{1,2})(?:[:.](\d{2}))?\s?([ap])?\.?(m)?\.?(?:\s*(?:\(?\+\s?1(?: day)?\)?|\(?next day\)?))?$/i
const LASTS = has('durations?|lasts?|length|travel|journeys?|commute|flight time|flying|running|run ?time|play ?time|battery|time to \\S+|takes?|dauer|trajanje|dur[ée]e|duraci[oó]n|durata')

/** A column of times of day, "06:40" or "7 pm": earlier or later, and only the reader knows which suits. Under a heading such as Duration it is how long. */
function readClock(name: string, cells: string[]): Read | null {
  const said = cells.map(tidy).map((c) => (isNothing(c) ? null : c))
  if (said.filter(Boolean).length < 2) return null
  const got = said.map((c) => (c == null ? null : CLOCK.exec(c)))
  // "7" alone is no time of day, and "7.30" is one only beside others that are.
  // Nor is "10 m" one, which is how far.
  if (got.some((m, i) => said[i] != null && (!m || (m[2] == null && !m[4]) || (m[4] && !m[3]))) || !got.some((m) => m && (m[4] || m[0].includes(':')))) return null
  const day = got.some((m) => m?.[4])
  const lasts = !day && LASTS.test(name)
  const n = got.map((m, i) => (m ? ((day && m[4] ? (Number(m[1]) % 12) + (/p/i.test(m[3] || '') ? 12 : 0) : Number(m[1])) * 60 + Number(m[2] || 0) + (/\+|next/i.test(said[i]!) ? 1440 : 0)) : null))
  return { kind: 'amount', n, ...(lasts ? { dim: 'time' } : { family: 'clock' }) }
}

/** Days: the earlier or the later one, whichever suits. Without a year they can only be told apart within a few months. */
function readDays(cells: string[]): Read | null {
  const said = cells.map(tidy).map((c) => (isNothing(c) ? null : c))
  const got = said.map((c) => (c == null ? null : dayOf(c)))
  const days = got.filter((d) => d != null)
  if (days.length < 2 || got.some((d, i) => said[i] != null && !d)) return null
  const dated = days.every((d) => d.y != null)
  const months = days.map((d) => d.m)
  if (!dated && (days.some((d) => d.y != null) || Math.max(...months) - Math.min(...months) > 6)) return { kind: 'words', n: cells.map(() => null) }
  return { kind: 'amount', n: got.map((d) => (d ? Date.UTC(d.y ?? 2000, d.m - 1, d.d) / 86_400_000 : null)), family: 'clock' }
}

/** "A++" to "G", under a heading that says what is graded. */
function readGrades(name: string, cells: string[]): Read | null {
  if (!GRADED.test(name)) return null
  const got = cells.map(tidy).map((c) => (isNothing(c) ? null : /^([A-G])(\+{0,3})([-–]?)$/.exec(c)))
  if (cells.filter((c) => !isNothing(c)).length < 2 || got.some((m, i) => !isNothing(cells[i]) && !m)) return null
  return { kind: 'mark', n: got.map((m) => (m ? (7 - 'ABCDEFG'.indexOf(m[1]) + m[2].length * 0.3 - (m[3] ? 0.3 : 0)) / 8 : null)), family: 'good' }
}
const GRADED = has('epc|energy(?: \\p{L}+)?|grades?|ratings?|efficiency(?: class)?')

/** "#12" or "3rd": a place in a ranking, where the first is the best. */
function readPlaces(cells: string[]): Read | null {
  const said = cells.map(tidy).map((c) => (isNothing(c) ? null : c))
  const got = said.map((c) => (c == null ? null : /^(?:#\s?(\d{1,5})|(\d{1,5})(?:st|nd|rd|th))(?=$|\s)/i.exec(c)))
  return said.filter(Boolean).length < 2 || got.some((m, i) => said[i] != null && !m) ? null : { kind: 'amount', n: got.map((m) => (m ? Number(m[1] ?? m[2]) : null)), family: got.some((m) => m?.[2]) ? 'nth' : 'place' }
}

/** What the heading says the figures are in: "Commute (min)", "Monthly (€)". */
function inHeading(name: string, r: Read | null): Read | null {
  const u = r?.kind === 'amount' && !r.dim && !r.money && !r.percent ? /[([]\s*([^()[\]]{1,14}?)\s*[)\]]\s*$/.exec(name)?.[1] : undefined
  if (!r || !u) return r
  if (isCurrency(u)) return { ...r, money: true }
  const known = UNITS.find(([re]) => re.test(u))
  return known ? { ...r, dim: known[1] } : r
}

/** Digits that name something and count nothing. */
const CODES = has('ref(?:erence)?|id|code|zip|post ?code|sku|isbn|iban|phone|tel(?:ephone)?|(?:order|serial|account|part|house|room|gate) (?:number|no)')

function criterionOf(name: string, at: number, cells: string[]): Criterion {
  const r: Read = CODES.test(name) ? { kind: 'words', n: cells.map(() => null) } : readMarks(cells) || readGrades(name, cells) || readClock(name, cells) || readDays(cells) || readPlaces(cells) || inHeading(name, readAmounts(cells)) || { kind: 'words', n: cells.map(() => null) }
  return { name, at, cells: cells.map(tidy).map((c) => (isNothing(c) ? '' : c)), kind: r.kind, n: r.n, low: r.kind === 'words' ? null : better(name, r), ends: endsOf(name, r), ...(r.odd ? { odd: r.odd } : {}), ...(r.span?.some(Boolean) ? { span: r.span } : {}) }
}

// ───────────── which cells are the options ─────────────

/** What stands above the names of rows when the options are the columns. */
const CORNER = /^(|features?|criteri(?:a|on)|aspects?|attributes?|categor(?:y|ies)|factors?|propert(?:y|ies)|considerations?|dimensions?|metrics?|what|points?|areas?|details?|specs?|specifications?|parameters?|qualit(?:y|ies)|characteristics?|topics?|questions?|comparisons?|needs?|requirements?|measures?)$/i
/** Columns that tell how one thing was and is, or explain it: no options. */
const NOT_OPTIONS = /^(before|after|now|then|today|yesterday|old|new|current|currently|previous|previously|proposed|baseline|target|goal|actual|plan(?:ned)?|expected|observed|estimated?|budget(?:ed)?|change|changes|change \(%\)|diff(?:erence)?|delta|growth|variance|total|totals|sum|average|avg|mean|median|min|max|minimum|maximum|value|values|result|results|status|state|type|default|description|meaning|explanation|definition|example|examples|notes?|comments?|remarks?|count|amount|quantity|qty|unit|units|share|percentage|%|yes|no|answer|details?|reason|source|sources|owner|date|deadline|due|priority|pros|cons|advantages?|disadvantages?|strengths?|weaknesses?|importance|weight|required|purpose|usage|syntax|command|action|what it (?:does|means)|why(?: it matters)?|how|when|where|who)$/i
const SUMS = /^(?:grand |sub)?-?(?:total|totals|sum|average|avg|mean|median|overall|all)\b/i
const WHEN = /^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+'?\d{1,4})?|\d{1,2}\.?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{2,4})?|q[1-4](?:\s+'?\d{2,4})?|(?:19|20)\d{2}(?:[-/]\d{1,2}(?:[-/]\d{1,2})?)?|\d{1,2}[./]\d{1,2}[./]?(?:\d{2,4})?|w(?:eek)?\s?\d{1,2}|(?:mon|tue|wed|thu|fri|sat|sun)(?:day|s|sday|nesday|rsday|urday)?|h[12](?:\s+\d{2,4})?|\d{1,2}:\d{2}(?:\s?[ap]m)?|(?:early |late )?(?:morning|noon|afternoon|evening|night))$/i
const STEP = /^(?:(?:step|phase|stage|part|task|tests?|week|day|sprint|milestone|case|level|round|chapter|section|issue|bug|item|lesson|month|year|run|batch)\s*#?\d+\b.*|#?\d+[.)]?)$/i
const FILE = /[\\/]\w|^--?\w|\(\)$|\.(?:tsx?|jsx|json|css|html?|py|rs|go|java|md|ya?ml|toml|sh|sql|txt|csv|png|jpe?g|svg|log|lock|exe)$/i
/** What tables that only explain or track things have as headings. */
const TRACKING = /^(status|state|owner|assignee|who|due(?: date)?|deadline|dates?|when|notes?|comments?|remarks?|description|meaning|definition|explanation|examples?|purpose|usage|files?|lines?|command|results?|fix|action|next steps?|type|default|required|link|url|source|progress|priority|eta|output|evidence|translation|pronunciation|severity|cause|symptom|solution)$/i

const most = (list: string[], re: RegExp): boolean => {
  const hits = list.filter((x) => re.test(x.trim()))
  // "Sun" on its own is the weather, not a weekday.
  return hits.length * 5 >= list.length * 2 && !(re === WHEN && hits.every((x) => /^sun$/i.test(x.trim())))
}

/**
 * A table read as options to choose from, or null when it is anything else: figures over time, a log, a list of files,
 * definitions, a before and after. `labels`: its headings. `rows`: the text of its cells.
 */
export function readChoice(labels: readonly string[], rows: readonly (readonly string[])[]): Choice | null {
  const heads = labels.map(tidy)
  const body = rows.map((r) => heads.map((_, j) => tidy(r[j] ?? '')))
  if (heads.length < 3 || heads.length > 14 || body.length < 2 || body.length > 24) return null
  const counted = heads.length > 3 && /^(?:#|no\.?|nr\.?|rank|place|)$/i.test(heads[0]) && body.every((r) => /^#?\d+[.)]?$/.test(r[0]))
  const corner = !counted && CORNER.test(heads[0])
  const readable = (list: Criterion[]): Criterion[] => list.filter((c) => c.name && c.cells.filter(Boolean).length >= 2)

  const columns = (): Choice | null => {
    const options = heads.slice(1).map((name, j) => ({ name, at: j + 1 }))
    if (options.length > 7 || !distinct(options.map((o) => o.name)) || options.some((o) => NOT_OPTIONS.test(o.name)) || most(options.map((o) => o.name), WHEN)) return null
    const criteria = readable(body.map((r, i) => criterionOf(r[0], i, r.slice(1))))
    if (criteria.length < 2 || most(criteria.map((c) => c.name), WHEN) || most(criteria.map((c) => c.name.replace(/\s*\([^()]+\)$/, '')), FILE) || most(criteria.map((c) => c.name), STEP)) return null
    return { by: 'column', options, criteria, plain: corner && criteria.some((c) => c.kind !== 'words'), names: 0 }
  }
  const inRows = (): Choice | null => {
    // A first column that only counts the rows: the names are in the next one.
    const names = counted ? 1 : 0
    const options = body.map((r, i) => ({ name: r[names], at: i }))
    const said = options.map((o) => o.name)
    if (options.length > 12 || !distinct(said) || said.some((s) => SUMS.test(s)) || most(said, WHEN) || most(said, STEP) || most(said, FILE)) return null
    const criteria = readable(heads.map((h, j) => ({ h, j })).filter(({ j }) => j > names).map(({ h, j }) => criterionOf(h, j, body.map((r) => r[j]))))
    const heading = criteria.map((c) => c.name)
    if (criteria.length < 2 || !criteria.some((c) => c.kind !== 'words') || most(heading, WHEN) || most(heading, TRACKING)) return null
    return { by: 'row', options, criteria, plain: false, names }
  }

  const a = columns()
  const b = inRows()
  if (!a || !b) return a && (corner || share(a) > 0) && (corner || heads[0] === '' || share(a) >= 0.5) ? a : corner ? null : b
  // Both could be: the corner says so, or else whichever way the cells of one line belong together.
  return corner ? a : share(a) > share(b) + 0.34 ? a : b
}

/** How many of the criteria can be put in order at all. */
const share = (c: Choice): number => c.criteria.filter((x) => x.kind !== 'words').length / c.criteria.length

function distinct(names: string[]): boolean {
  return names.length >= 2 && names.every((n) => n && n.length <= 90 && !isNothing(n)) && new Set(names.map((n) => n.toLowerCase())).size === names.length && !names.every((n) => /^[\d.,\s%€$£]+$/.test(n))
}

/** Words of a reply, or of the question it answers, that are about choosing. */
export const aboutChoosing = (text: string): boolean =>
  /(?<!\p{L})(?:recommend\p{L}*|best|better|choos\p{L}+|choice|pick(?:ing|ed)?|options?|compar\p{L}+|versus|vs|prefer\p{L}*|which (?:one|of|should|is|would|do)|should (?:we|i|you)|trade-?offs?|alternatives?|pros|cons|cheapest|fastest|go with|worth (?:it|the)|decid\p{L}+|decision|shortlist\p{L}*|contenders?|safe choice|good at|welche[rs]?|empfehl\p{L}*|besser|vergleich\p{L}*|mejor|recomiend\p{L}*|elegir|meilleure?|recommand\p{L}*|choisir|migliore|consigli\p{L}*|scegliere|najbolj\p{L}*|preporu\p{L}*|odabr\p{L}*|izabr\p{L}*|priporo\p{L}*|izbr\p{L}*|kateri|koji|koju)(?!\p{L})/iu.test(text)

// ───────────── the order that follows ─────────────

/** Which end of a criterion is the better one for this reader; null while nobody has said. */
export const lowIsBetter = (c: Choice, p: Picked, k: number): boolean | null => p.low?.[k] ?? c.criteria[k].low

/** Whether a criterion the reader picked says anything yet: words wait for what suits them, an open end for which is better. */
export function counts(c: Choice, p: Picked, k: number): boolean {
  const q = c.criteria[k]
  if (!q) return false
  if (q.kind === 'words') return !!p.like?.[k]?.some((i) => !p.out?.includes(i))
  return lowIsBetter(c, p, k) != null
}

export interface Ranked {
  /** Those that count, most important first. */
  counted: number[]
  /** How well each option does on them, from 0 to 1. Null: ruled out, or nothing counts. */
  fit: (number | null)[]
  /** The options still in, best first. One with a figure missing never goes before one that has them all. */
  order: number[]
  /** Who comes first: one, or several when they are level. Empty when nothing sets them apart. */
  first: number[]
  /** For each option, what counts and is not written for it. */
  missing: number[][]
  /** For each criterion that counts, the options that are surely best on it: none, when a range could go either way. */
  best: Record<number, number[]>
  /** Who could come first instead, should a range turn out the other way than its middle. */
  maybe: number[]
}

/** Level is level: only what is lost in the arithmetic is overlooked. */
const LEVEL = 1e-9

/**
 * What the place in the reader's order is worth, all places together 1: of two, 0.75 and 0.25; of three, 0.61, 0.28
 * and 0.11. These are the centroid weights of a plain order, the usual ones when no more than the order is known.
 */
const weightAt = (place: number, of: number): number => {
  let w = 0
  for (let j = place + 1; j <= of; j++) w += 1 / j
  return w / of
}

/**
 * How close an option comes to the best one, from 0 to 1: a price a tenth higher counts a tenth less, so a small
 * difference stays small. Figures just under 100% are held by what is missing to 100 (99.9% and 99.5% uptime), and
 * "unlimited" counts as twice the most that is given for another.
 */
function closeness(q: Criterion, low: boolean, alive: number[], given = q.n): (number | null)[] {
  const most = Math.max(0, ...alive.map((i) => given[i]).filter((v): v is number => v != null && Number.isFinite(v)))
  const n = given.map((v) => (v === Infinity ? most * 2 || 1 : v))
  const known = alive.map((i) => n[i]).filter((v): v is number => v != null)
  if (!known.length) return n.map(() => null)
  const percent = q.kind === 'amount' && q.cells.some((c) => /%/.test(c))
  const near = percent && !low && known.every((v) => v >= 90 && v <= 100)
  const at = (v: number): number => (near ? 100 - v : v)
  const lo = Math.min(...known.map(at))
  const hi = Math.max(...known.map(at))
  const down = near ? true : low
  const year = q.kind === 'amount' && known.every((v) => Number.isInteger(v) && v >= 1900 && v <= 2100) && q.cells.every((c) => !c || /^\d{4}$/.test(c))
  return n.map((raw, i) => {
    if (raw == null || !alive.includes(i)) return null
    const v = at(raw)
    if (hi === lo) return 1
    // Marks are a scale of their own already.
    if (q.kind === 'mark') return down ? 1 - v : v
    if (year || lo < 0 || (down && lo === 0)) return down ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo)
    return down ? lo / v : v / hi
  })
}

/** The options surely best on one criterion: nobody else's figure, wherever in its range it falls, is better. */
function surelyBest(q: Criterion, low: boolean, alive: number[]): number[] {
  const reach = (i: number): [number, number] => q.span?.[i] ?? [q.n[i]!, q.n[i]!]
  const known = alive.filter((i) => q.n[i] != null)
  return known.filter((i) => known.every((j) => j === i || (low ? reach(i)[1] <= reach(j)[0] : reach(i)[0] >= reach(j)[1])))
}

export function rankChoice(c: Choice, p: Picked): Ranked {
  const alive = c.options.map((_, i) => i).filter((i) => !p.out?.includes(i))
  const counted = p.on.filter((k) => counts(c, p, k))
  const missing: number[][] = c.options.map(() => [])
  const best: Record<number, number[]> = {}
  /** `turned`: what a range is taken to be, instead of its middle. */
  const fits = (turned?: (k: number, i: number) => number | null): number[] => {
    const sum = c.options.map(() => 0)
    counted.forEach((k, r) => {
      const q = c.criteria[k]
      const near = q.kind === 'words' ? c.options.map((_, i) => (p.like![k].includes(i) ? 1 : 0)) : closeness(q, lowIsBetter(c, p, k)!, alive, turned ? q.n.map((v, i) => (v == null ? null : turned(k, i) ?? v)) : q.n)
      const w = weightAt(r, counted.length)
      for (const i of alive) if (near[i] != null) sum[i] += w * near[i]!
    })
    return sum
  }
  for (const k of counted) {
    const q = c.criteria[k]
    if (q.kind === 'words') best[k] = alive.filter((i) => p.like![k].includes(i))
    else {
      best[k] = surelyBest(q, lowIsBetter(c, p, k)!, alive)
      for (const i of alive) if (q.n[i] == null) missing[i].push(k)
    }
  }
  const sum = fits()
  const fit = c.options.map((_, i) => (alive.includes(i) && counted.length ? sum[i] : null))
  // One with a figure missing never goes before one that has them all. Then by the figures, strictly.
  const order = [...alive].sort((x, y) => (missing[x].length ? 1 : 0) - (missing[y].length ? 1 : 0) || sum[y] - sum[x] || x - y)
  const lead = order[0]
  const whole = alive.filter((i) => !missing[i].length)
  let first = !counted.length || lead == null || missing[lead].length ? [] : whole.filter((i) => sum[lead] - sum[i] < LEVEL)
  // Everyone level is nobody first, unless there is only one left.
  if (first.length === alive.length && alive.length > 1) first = []
  const ranged = (k: number, i: number): [number, number] | null => {
    const at = c.criteria[k].span?.[i]
    return at && at.every(Number.isFinite) ? at : null
  }
  const maybe = first.length !== 1 ? [] : whole.filter((j) => {
    if (j === lead || !counted.some((k) => ranged(k, j) || ranged(k, lead))) return false
    // Everything open goes against the one in front, and for this one.
    const turn = fits((k, i) => {
      const at = i === j || i === lead ? ranged(k, i) : null
      return at ? at[(lowIsBetter(c, p, k) === (i === j)) ? 0 : 1] : null
    })
    return turn[j] - turn[lead] > LEVEL
  })
  return { counted, fit, order, first, missing, best, maybe }
}

const list = (l: string[], and = 'and'): string => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${and} ${l[l.length - 1]}` : l[0] || '')

/** Why the one in front is in front, in the table's own terms. */
export function whyFirst(c: Choice, r: Ranked, i: number): string {
  const top = r.counted.filter((k) => r.best[k].includes(i))
  const name = (k: number): string => c.criteria[k].name
  // Nothing to hold it against: the others lack a figure on something that counts.
  if (r.order.length > 1 && r.order.every((x) => x === i || r.missing[x].length)) return 'the only one with an entry for everything you picked'
  if (!top.length) return r.counted.length > 1 ? `best on none of these, but good on ${list(r.counted.map(name))} together` : ''
  const rest = r.counted.filter((k) => !top.includes(k))
  return `best on ${list(top.map(name))}${rest.length && rest.length <= 2 ? `, not on ${list(rest.map(name), 'or')}` : ''}`
}

/** What was taken for a figure that is a range or open to one side, so nobody takes it for the last word. */
export function takenAs(c: Choice, r: Ranked): string {
  const said = r.counted.flatMap((k) => {
    const q = c.criteria[k]
    return r.order.filter((i) => q.span?.[i]).map((i) => ({ cell: q.cells[i], range: q.span![i]!.every(Number.isFinite) }))
  })
  const endless = r.counted.flatMap((k) => r.order.filter((i) => c.criteria[k].n[i] === Infinity).map((i) => `“${c.criteria[k].cells[i]}”`)).filter((x, i, all) => all.indexOf(x) === i)
  const ranges = said.filter((x) => x.range).map((x) => `“${x.cell}”`)
  const open = said.filter((x) => !x.range).map((x) => `“${x.cell}”`)
  return [
    ranges.length ? `${list(ranges.slice(0, 2))} ${ranges.length > 1 ? 'count by their middle' : 'counts by its middle'}` : '',
    open.length ? `${list(open.slice(0, 2))} ${open.length > 1 ? 'count' : 'counts'} as the figure given` : '',
    r.counted.length > 1 && endless.length ? `${endless[0]} counts as twice the most given` : '',
  ].filter(Boolean).join(', and ')
}

/**
 * The smallest change of mind that puts someone else in front: first something already picked that would have to
 * matter most, then something not picked yet. Null when no single one does.
 */
export function whatWouldChange(c: Choice, p: Picked): { k: number; to: number } | null {
  const now = rankChoice(c, p).first
  if (now.length !== 1) return null
  const picked = p.on.slice(1)
  const open = c.criteria.map((_, k) => k).filter((k) => !p.on.includes(k) && c.criteria[k].kind !== 'words')
  for (const k of [...picked, ...open]) {
    if (!counts(c, p, k)) continue
    const next = rankChoice(c, putFirst(p, k)).first
    if (next.length === 1 && next[0] !== now[0]) return { k, to: next[0] }
  }
  return null
}

/** When several are level: something not picked yet that would set them apart. */
export function whatSettles(c: Choice, p: Picked): number | null {
  for (const k of c.criteria.map((_, i) => i).filter((i) => !p.on.includes(i) && c.criteria[i].kind !== 'words')) {
    if (counts(c, p, k) && rankChoice(c, { ...p, on: [...p.on, k] }).first.length === 1) return k
  }
  return null
}

export const putFirst = (p: Picked, k: number): Picked => ({ ...p, on: [k, ...p.on.filter((x) => x !== k)] })

// ───────────── the words that go into the message ─────────────

const endOf = (c: Choice, p: Picked, k: number): string => c.criteria[k].ends[lowIsBetter(c, p, k) ? 0 : 1]

/** What matters to the reader and what the table says about one option there. */
function mattersText(c: Choice, p: Picked, r: Ranked, i: number | null): string {
  const said = r.counted.map((k) => {
    const q = c.criteria[k]
    if (q.kind === 'words') {
      const mine = i != null && p.like?.[k]?.includes(i) ? q.cells[i] : list((p.like?.[k] || []).map((x) => q.cells[x]).filter(Boolean), 'or')
      return `${q.name} (${mine})`
    }
    const end = endOf(c, p, k)
    if (i == null) return `${q.name} (${end})`
    if (!q.cells[i]) return `${q.name} (nothing given for it)`
    return `${q.name} (${q.cells[i]}${r.best[k]?.includes(i) && end !== q.cells[i].toLowerCase() ? `, ${end}` : ''})`
  })
  const out = (p.out || []).map((x) => c.options[x]?.name).filter(Boolean)
  return [said.length ? `What matters to me${said.length > 1 ? ', most important first' : ''}: ${said.join('; ')}.` : '', out.length ? `Ruled out: ${out.join(', ')}.` : ''].filter(Boolean).join(' ')
}

/** The message a choice makes: what was chosen, and why, from the table and the reader's own order. */
export function choiceText(c: Choice, p: Picked, i: number): string {
  return [`Let’s go with ${c.options[i].name}.`, mattersText(c, p, rankChoice(c, p), i)].filter(Boolean).join(' ')
}

/** The same thought left open: what the agent would hold against it. */
export function doubtText(c: Choice, p: Picked): string {
  const r = rankChoice(c, p)
  const one = r.first.length === 1 ? r.first[0] : null
  const start = one != null ? `I’m leaning towards ${c.options[one].name}.` : `I’m choosing between ${list((r.first.length ? r.first : r.order).map((i) => c.options[i].name))}.`
  return [start, mattersText(c, p, r, one), one != null ? 'What would speak against it?' : 'Which would you take, and why?'].filter(Boolean).join(' ')
}
