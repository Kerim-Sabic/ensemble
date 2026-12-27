// What a question asks for, in the words documents use: endings taken off, German compounds taken apart, and the same
// thing in the other language (lexicon.ts).
import { isStop, plain, words } from '../../cortex/text'
import { SAME } from './lexicon'

const STOP = new Set((
  'der die das den dem des ein eine einen einem einer eines kein keine keinen keiner und oder aber auch als am an auf aus bei beim bis da dann dass denn dich dir doch dort du durch er es fur gegen hat habe haben hatte hier ich ihm ihn ihr ihre ihrem ihren ihrer im in ins ist ja jede jeder jedes erst woran worauf woraus wobei wodurch wofur wogegen womit wonach woruber worum wovon wovor wozu dafur dagegen damit danach daran darauf daraus daruber darum davon davor dazu kann konnen konnten man mein meine mich mir mit muss mussen nach nicht noch nur ob ohne schon sein seine sich sie sind so soll sollen sollte uber um uns unser unsere unserem unseren unserer unter vom von vor war waren was weil welche welchem welchen welcher welches wenn wer wem wen werden wird wo wie wieso warum wann wir wurde wurden zu zum zur zwischen ' +
  'etwas alle allem allen aller alles viel viele vielen wieviel mehr sehr gibt geben gab steht stehen stand sagt sagen bekommen bekommt erhalten dabei darf durfen wollen will mochte genau eigentlich etwa laut gerade denn ab je pro ' +
  'a an and are as at be been but by can could did do does doing for from had has have having he her hers him his how i if in into is it its just me my no not of off on once onto or our ours out own s she so some somebody someone such t than that the their theirs them then there these they this those through to too under until up upon us was we were what when where which while who whom whose why will with would you your yours about after against any because before between both during each few most other over same should ' +
  'please tell show find give want get got much many long per from say says said does know let'
).split(' '))
/** Asked in many questions, and little to go by. */
const SOFT = new Set('altogether insgesamt overall kosten kostet cost costs amount betrag agree agreed vereinbart arbeiten work working come comes kommt kommen need needs brauchen braucht benotigen make made machen macht pay pays zahlen zahlt bezahlen receive passieren passiert happen happens happened go goes geht gehen take takes dauert dauern nehmen write writes schreibt schreiben mean means bedeutet heisst enthalten included sum hohe hoch high wert value time zeit new neu neue neuen old times day days tag tage tagen weeks wochen month monat monate year years jahr jahre stay stays left leave keep keeps bleibt bleiben number nummer nr responsible company firma business part teil use used teile menschen people person personen thing things sache sachen gerade noch'.split(' ').map((w) => plain(w)))

/** Words that say which kind of answer is wanted: that is looked for as such (`wantedKind`). */
const KIND = new Set('quickly quick fast soon long lange schnell teuer expensive hoch high often oft viele geld money date datum when wann dauert dauern'.split(' '))

/** The part of a word that stays the same. Rough, the same for both languages, and only ever compared with itself. */
export function stem(w: string): string {
  // The "summer" is no "Summe".
  if (/\d/.test(w) || w.length < 4 || w === 'summer') return w
  let s = w
  // "geprüft" is "prüfen"; a "Gericht" is no "richten".
  if (/^ge(?!richt|wicht|dicht|sicht|rucht|biet|schaft|setz|halt)(?:.{4,}t|.{5,}n)$/.test(s)) s = s.slice(2).replace(/(?<=.{4})t$/, '')
  // "abzuschließen", "abgeschlossen": the verb is "abschließen".
  s = s.replace(/^(ab|an|auf|aus|ein|vor|zuruck)(?:zu(?=.{5,}n$)|ge(?=.{4,}[tn]$))/, '$1').replace(/ies$/, 'y').replace(/(?<=.{5})(?:ungen|ung|ments?|ings?)$/, '')
  // Until nothing more comes off, so that a word and its longer forms end up the same.
  for (let was = ''; was !== s;) {
    was = s
    s = s.replace(/(?<=.{4})(?:er|em|ed|es)$|(?<=.{3})(?:en|e)$|(?<=.{5})t$|(?<=.{4})n$/, '')
    if (s.length >= 4) s = s.replace(/(?<=^.{3}|.{4})(?<!s)s$/, '')
  }
  return s.length > 4 ? s.replace(/([^aeiouls])\1$/, '$1').replace(/y$/, '') : s
}

let groups: Map<string, string[][]> | null = null
/** Words of the same meaning, without the word itself. */
export function same(s: string): string[] {
  if (!groups) {
    groups = new Map()
    for (const line of SAME.trim().split('\n')) {
      const g = [...new Set(line.split(' ').map(plain).filter(Boolean))]
      for (const k of new Set(g.map(stem))) groups.set(k, [...(groups.get(k) || []), g])
    }
  }
  return [...new Set((groups.get(s) || []).flat())].filter((w) => stem(w) !== s)
}

export interface Concept {
  /** The word as asked. */
  word: string
  /** How much it says: a name or a number more, a word like "cost" less. */
  weight: number
  /** Words of the index that stand for it, each with how closely: 1 is the word itself. */
  terms: Map<string, number>
  /** A name, a number, a code: it is this or nothing. */
  exact: boolean
  /** It stands right after the one before it: the two belong together. */
  joined?: boolean
}

/** The words an index holds, each with its stem, so that a question is compared with them once. */
export class Vocabulary {
  readonly list: { w: string; s: string }[]
  /** How many passages have a word. */
  readonly count = new Map<string, number>()
  private stems = new Map<string, string[]>()
  constructor(all: Iterable<{ term: string; doc: number }>) {
    this.list = []
    for (const { term: w, doc } of all) {
      this.count.set(w, doc)
      const s = stem(w)
      this.list.push({ w, s })
      const have = this.stems.get(s)
      if (have) have.push(w); else this.stems.set(s, [w])
    }
  }
  has(s: string): boolean { return this.stems.has(s) }

  /** Every word that is this one, begins with it or ends with it, by how much it still means the same. */
  like(word: string, into: Map<string, number>, worth: number, alone = false): void {
    const s = stem(word)
    const put = (w: string, v: number): void => { if ((into.get(w) || 0) < v) into.set(w, v) }
    for (const w of this.stems.get(s) || []) put(w, worth)
    // The "s" of "Reise" and "Zins" is no ending where a longer word begins with it.
    const b = s.length === 3 && word.startsWith(`${s}s`) ? `${s}s` : s
    if (alone || b.length < 4 || /\d/.test(b)) return
    for (const v of this.list) {
      if (v.w.length <= b.length + 1 || v.s === s || /\d/.test(v.w)) continue
      // "Heizung" in "Heizungsanlage" says a lot; "Vertrag" at the end of "Mietvertrag" too.
      if (v.w.startsWith(b)) { if (b.length > 4 || v.w.length - b.length > 5 || v.w.startsWith(word)) put(v.w, worth * (v.w.length - b.length < 4 ? 0.9 : 0.75)) }
      else if (v.s.endsWith(b) && (b.length > 4 || v.s.length > 7)) put(v.w, worth * (b.length > 4 ? 0.75 : 0.6))
      else if (b.length > 5 && v.w.includes(b)) put(v.w, worth * 0.5)
    }
  }
}

/** Two known words in one: "Garantiefall" is a "Garantie" and a "Fall". */
function halves(w: string, v: Vocabulary): [string, string] | null {
  let best: [string, string] | null = null, most = 0
  for (let i = 4; i <= w.length - 4; i++) {
    const back = w.slice(i), known = (x: string): boolean => v.has(stem(x)) || same(stem(x)).length > 0
    if (!known(back)) continue
    for (const front of [w.slice(0, i), ...['s', 'n', 'es', 'en'].filter((j: string) => w.slice(0, i).endsWith(j)).map((j) => w.slice(0, i - j.length))]) {
      if (front.length < 3 || STOP.has(front) || !known(front)) continue
      const score = Math.min(front.length, back.length) + (v.has(stem(front)) ? 1 : 0)
      if (score > most) { most = score; best = [front, back] }
    }
  }
  if (best) return best
  // One of the two is enough to go by: a "Putzkolonne" has to do with cleaning, whatever a "Kolonne" is.
  for (let i = w.length - 4; i >= 4; i--) if (!STOP.has(w.slice(0, i)) && same(stem(w.slice(0, i))).length) return [w.slice(0, i), '']
  for (let i = 4; i <= w.length - 5; i++) if (same(stem(w.slice(i))).length) return ['', w.slice(i)]
  return null
}

export function concepts(question: string, v: Vocabulary): Concept[] {
  const raw: string[] = question.normalize('NFC').replace(/\b(?:zu|nach|von zu) Hause\b/gi, 'zuhause').replace(/\bhome[ -]office\b/gi, 'homeoffice').replace(/\bover[ -]night\b/gi, 'overnight').replace(/(?<=\d)er\b/g, '').match(/[\p{L}\p{N}]+(?:[-.,/][\p{L}\p{N}]+)*/gu) || []
  const german = raw.filter((w) => /^(?:der|die|das|den|dem|wie|was|wer|wir|ist|und|für|mit|im|bei|welche[rsnm]?|wann|wo|hat|haben|ein|eine|einen|unser[e]?|sind|zu|zum|zur|nicht)$/i.test(w)).length > 1
  // "ziehen … ab" is "abziehen": the end of a German sentence takes its verb apart.
  if (german) for (const m of question.matchAll(/(?<=\s)(ab|an|auf|aus|ein|her|hin|los|mit|nach|vor|weg|weiter|zu|zurück|zusammen)(?=\s*(?:[,.;?!]|$))/gu)) {
    const at = raw.lastIndexOf(m[1])
    for (let i = at - 1; i >= 0; i--) {
      const whole = plain(m[1] + raw[i])
      if (/^\p{Ll}{3,}$/u.test(raw[i]) && !STOP.has(plain(raw[i])) && (v.has(stem(whole)) || same(stem(whole)).length)) { raw[i] = m[1] + raw[i]; raw.splice(at, 1); break }
    }
  }
  const out: Concept[] = []
  const seen = new Set<string>()
  const asks = wantedKind(question)
  // "after 30 days" is not "within 30 days".
  for (let i = 1; i < raw.length; i++) {
    const side = /^\d+$/.test(raw[i]) ? BESIDE.find((g) => g.includes(plain(raw[i - 1]))) : undefined
    if (side) out.push({ word: raw[i - 1], weight: 0.6, terms: new Map(side.filter((w) => v.count.has(w)).map((w) => [w, 1])), exact: false })
  }
  let last = -2
  raw.forEach((token, i) => {
    const parts = words(token)
    for (const w of parts) {
      if (STOP.has(w) || isStop(w) || (w.length < 2 && !/\d/.test(w)) || (asks && KIND.has(w))) continue
      const s = stem(w)
      if (seen.has(s)) continue
      seen.add(s)
      const figure = /\d/.test(w), big = /^\p{Lu}/u.test(token)
      // In English a capital inside the question is a name; in German every thing has one.
      const name = !figure && big && !german && i > 0
      const terms = new Map<string, number>()
      v.like(w, terms, 1, figure)
      if (!figure) {
        for (const x of same(s)) v.like(x, terms, 0.85, x.length < 5)
        if (w.length > 8) {
          const h = halves(w, v)
          if (h) {
            const strong = Math.max(0, ...terms.values()) >= 0.85
            for (const [k, part] of h.entries()) {
              if (!part) continue
              const worth = strong ? 0.4 : k ? 0.5 : 0.7
              v.like(part, terms, worth, part.length < (k ? 5 : 4))
              for (const x of same(stem(part))) v.like(x, terms, worth * 0.9, x.length < 6)
            }
          }
        }
      }
      const year = /^(?:19|20)\d\d$/.test(w)
      const weight = SOFT.has(w) ? 0.35 : year ? 0.5 : figure ? 1.3 : name ? 1.3 : german ? (big && i > 0 ? 1.1 : big ? 0.9 : 0.75) : 1
      out.push({ word: w, weight, terms, exact: (figure && !year) || name, joined: last === i - 1 && weight >= 0.75 })
      last = weight >= 0.75 && !name ? i : -2
    }
  })
  return out
}

const BESIDE = [['nach', 'after'], ['innerhalb', 'binnen', 'within'], ['vor', 'before'], ['uber', 'over', 'above', 'mehr'], ['unter', 'below', 'under', 'less']]

/** What kind of answer is wanted, as something to look for in a passage. */
export function wantedKind(q: string): RegExp | null {
  const p = plain(q)
  if (/\b(?:how much|what does .* cost|what do we pay|wie viel (?:euro|geld|kostet|hat|haben)|was kostet|wie hoch|how expensive|wie teuer|was hat .* berechnet|price|preis|budget)\b/.test(p)) return /\d[\d.,]*\s*(?:€|£|\$|%|euro|eur|gbp|pounds?|percent|prozent|cent)|(?:€|£|\$|eur|gbp)[^\n|]{0,8}\d/i
  if (/\b(?:when|until when|by when|wann|bis wann|datum|date|deadline)\b/.test(p)) return /\b\d{1,2}[.\s]\s?(?:\p{L}{3,9}|\d{1,2}\.)|\b(?:19|20)\d\d\b/iu
  if (/\b(?:how long|how quickly|how soon|how fast|wie lange|wie schnell|(?:nach|in) welcher zeit|welcher frist|wie bald)\b/.test(p)) return /\b(?:\d+(?:[.,]\d+)?|zwei|drei|vier|funf|fünf|sechs|sieben|acht|neun|zehn|zwolf|zwölf|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*(?:stunden?|minuten?|tagen?|werktagen?|wochen?|monaten?|jahren?|hours?|minutes?|days?|weeks?|months?|years?)\b/i
  if (/\b(?:what (?:does|do|is meant)\b.* means?|meaning of|was (?:bedeutet|heisst|heißt)|bedeutung)\b/.test(p)) return /\b(?:means?|stands? for|bedeutet|heißt|steht für)\b|\p{L}{0,3}\d+ = /iu
  if (/^(?:where|wo|in which (?:room|place|town|street)|an welchem ort|at what address)\b/.test(p)) return /^(?:where\b.*|place|location|address|room|site|wo\b.*|ort|adresse|anschrift|raum|treffpunkt)$|\b(?:where it|place of|ort de[rs])\b/iu
  if (/\b(?:how many|how often|wie viele|wie oft|what percentage|how high|by how much)\b/.test(p)) return /\d/
  return null
}
