// The words of code and of questions, made alike so that they meet: "createChat", "create_chat" and
// "creating chats" all hold "creat" and "chat". No model and no list of a project's own words.

/** Words of a question that say nothing about where to look. */
const STOP = new Set((
  'a about above actually after again all already also always am an and another any anything are around as ask at away back be because been before being below between both but by ' +
  'call can cannot come could did do does doing done down during each either else even ever every everything few first for from further get give go goes going good got had has have having he help her here him his how however ' +
  'i if in instead into is it its itself just keep know last least less let like look made make many may maybe me might mine more most much must my need needs neither never new next no none nor not nothing now ' +
  'of off often ok on once one only onto or other our out over own per please put rather really right same say see seem should show since so some something still such sure ' +
  'take than that the their them then there these they thing things this those though through thus to together too try two under until up upon us use used uses using very want wants was way we well went were what when where whether which while who whom whose why will wish with within without work works would ' +
  'yes yet you your yours thanks thank hello hey hi dont doesnt isnt cant wont im ive id youre thats whats lets'
).split(' '))

/** Words of the languages themselves: in nearly every file, so they tell no two files apart. */
const SYNTAX = new Set((
  'abstract any as async await bool boolean break case catch char class const constructor continue debugger declare def default defer del delete do double elif else end endif enum except export extends extern false final finally float fn for foreach from func function get go goto if impl implements import in include instanceof int interface is keyof lambda let long loop match mod module mut namespace new nil none not null number object of or override package pass private protected pub public raise readonly ref require rescue return self set short signed sizeof static str string struct super switch template then this throw throws trait true try type typedef typeof undefined union unknown unsafe unsigned use using val var virtual void volatile when where while with yield'
).split(' '))

export const isStop = (w: string): boolean => STOP.has(w)
export const isSyntax = (w: string): boolean => SYNTAX.has(w)

const VOWEL = /[aeiouy]/

/** One form for a word and its plural, -ing and -ed. Light on purpose: a wrong join costs more than a missed one. */
export function stem(w: string): string {
  let s = w
  if (s.length > 4) {
    if (s.endsWith('ies')) s = s.slice(0, -3) + 'y'
    else if (s.endsWith('sses')) s = s.slice(0, -2)
    else if (s.endsWith('s') && !/(?:ss|us|is)$/.test(s)) s = s.slice(0, -1)
  } else if (s.length === 4 && s.endsWith('s') && !/(?:ss|us|is)$/.test(s)) s = s.slice(0, -1)
  if (s.length > 5 && s.endsWith('ing') && VOWEL.test(s.slice(0, -3))) s = undouble(s.slice(0, -3))
  else if (s.length > 4 && s.endsWith('ed') && VOWEL.test(s.slice(0, -2))) s = undouble(s.slice(0, -2))
  if (s.length > 4 && s.endsWith('e')) s = s.slice(0, -1)
  return s
}

const undouble = (s: string): string => (s.length > 3 && s[s.length - 1] === s[s.length - 2] && !/[lsz]$/.test(s) ? s.slice(0, -1) : s)

/** Cuts a name into its words: createChatID2 -> create, chat, id, 2. */
export function parts(name: string): string[] {
  // eslint-disable-next-line no-control-regex
  return /[^\x00-\x7F]/.test(name) ? anyParts(name) : asciiParts(name)
}

const kind = (c: number): number => (c >= 97 && c <= 122 ? 1 : c >= 65 && c <= 90 ? 2 : c >= 48 && c <= 57 ? 3 : 0)

/** The s of "IDs": it belongs to the letters before it. */
const plural = (name: string, i: number): boolean => name.charCodeAt(i) === 115 && (i + 1 >= name.length || kind(name.charCodeAt(i + 1)) !== 1)

/** The same as anyParts for plain names, which nearly all are, without a pattern. */
function asciiParts(name: string): string[] {
  const out: string[] = []
  let from = -1, was = 0
  for (let i = 0; i < name.length; i++) {
    const k = kind(name.charCodeAt(i))
    if (!k) { if (from >= 0) out.push(name.slice(from, i)); from = -1; was = 0; continue }
    if (from < 0) from = i
    else if ((k === 2 && was !== 2) || (k === 3 && was !== 3) || (k === 2 && was === 2 && i + 1 < name.length && kind(name.charCodeAt(i + 1)) === 1 && !plural(name, i + 1))) {
      out.push(name.slice(from, i))
      from = i
    }
    was = k
  }
  if (from >= 0) out.push(name.slice(from))
  return out
}

function anyParts(name: string): string[] {
  return name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/(\p{L})(\d)/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/**
 * The search words of one name: the words in it, and the whole name when it has more than one.
 * A long run without a word in it (a hash, a key, packed data) is no name at all.
 */
export function terms(name: string): string[] {
  if (name.length > 80) return []
  const ps = parts(name)
  const out: string[] = []
  for (const p of ps) {
    const w = (/^[A-Z]{2,}s$/.test(p) ? p.slice(0, -1) : p).toLowerCase()
    if (w.length < 2 || w.length > 30 || /^\d+$/.test(w)) continue
    out.push(stem(w))
  }
  if (ps.length > 1 && ps.length < 9) {
    const whole = ps.join('').toLowerCase()
    if (whole.length > 3 && whole.length <= 50) out.push('=' + whole)
  } else if (ps.length === 1 && name.length > 2 && name.length <= 40) out.push('=' + name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
  return out
}

/** A name cut out of a file keeps the whole file in memory with it. This one stands alone. */
// eslint-disable-next-line no-control-regex
export const alone = (s: string): string => (s.length < 13 ? s : Buffer.from(s, 'utf8').toString('utf8'))

/** Words to numbers, shared by every file of one index. Remembers how each name was cut, as names come back all the time. */
export class Lexicon {
  words: string[] = []
  private ids = new Map<string, number>()
  private cut = new Map<string, number[]>()

  constructor(words: string[] = []) {
    for (const w of words) this.id(w)
  }

  id(word: string): number {
    let id = this.ids.get(word)
    if (id === undefined) {
      id = this.words.length
      this.words.push(word)
      this.ids.set(word, id)
    }
    return id
  }

  find(word: string): number | undefined {
    return this.ids.get(word)
  }

  /** The words of a name as numbers. */
  of(name: string): number[] {
    let ids = this.cut.get(name)
    if (!ids) {
      if (this.cut.size > 200_000) this.cut.clear()
      ids = terms(name).map((w) => this.id(w))
      this.cut.set(alone(name), ids)
    }
    return ids
  }
}
