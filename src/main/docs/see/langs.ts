// Which languages the words of a folder are in, by their smallest ones, and which of them this computer cannot read on
// pictures.

const LIKE: [string, string, string[]][] = [
  ['German', 'de', ['und', 'der', 'die', 'nicht']], ['English', 'en', ['the', 'and', 'of', 'not']], ['French', 'fr', ['les', 'des', 'est', 'dans']], ['Spanish', 'es', ['los', 'del', 'para', 'una']],
  ['Italian', 'it', ['della', 'che', 'per', 'sono']], ['Turkish', 'tr', ['ve', 'bir', 'için', 'ile']], ['Croatian, Serbian or Bosnian', 'hr', ['je', 'se', 'koji', 'nije']],
]
/** Letters no other language's recognition can make out. */
const SCRIPTS: [string, RegExp, RegExp][] = [
  ['Greek', /^el\b/i, /\p{Script=Greek}{3}/u], ['Russian or another language in Cyrillic letters', /^(?:ru|uk|bg|be|mk|sr-Cyrl)\b/i, /\p{Script=Cyrillic}{3}/u], ['Arabic', /^(?:ar|fa|ur)\b/i, /\p{Script=Arabic}{3}/u], ['Hebrew', /^he\b/i, /\p{Script=Hebrew}{3}/u],
  ['Korean', /^ko\b/i, /\p{Script=Hangul}{2}/u], ['Japanese', /^ja\b/i, /[\p{Script=Hiragana}\p{Script=Katakana}]{2}/u], ['Chinese', /^(?:zh|ja|yue)\b/i, /\p{Script=Han}{2}/u],
]

const strong = (count: (w: string) => number): { name: string; tag: string; n: number }[] => {
  const by = LIKE.map(([name, tag, w]) => ({ name, tag, n: Math.min(...w.map((x) => count(x.normalize('NFD').replace(/\p{M}/gu, '')) || count(x))) + w.reduce((a, x) => a + count(x), 0) / 8 })).sort((a, b) => b.n - a.n)
  return by.filter((x) => x.n > 2 && x.n > by[0].n * 0.15)
}
/** The languages somebody's words are written in. */
export const languages = (count: Map<string, number>): string[] => strong((w) => count.get(w) || 0).map((x) => x.name)

/** What this computer can read, and what is missing for what lies here. */
export interface Lack { has: string[]; needs: string[] }

const SMALL = new Set(LIKE.flatMap(([, , w]) => w))
export class Tongues {
  private count = new Map<string, number>()
  hear(text: string): void { for (const w of text.toLowerCase().split(/[^\p{L}]+/u)) if (SMALL.has(w)) this.count.set(w, (this.count.get(w) || 0) + 1) }
  lack(langs: string[]): Lack | undefined {
    const needs = strong((w) => this.count.get(w) || 0).filter((x) => !langs.some((l) => (x.tag === 'hr' ? /^(?:hr|sr|bs)\b/i : new RegExp(`^${x.tag}\\b`, 'i')).test(l))).map((x) => x.name)
    return needs.length ? { has: langs, needs } : undefined
  }
}

/** The letters a question is asked in, when no recognition here reads them. */
export const unreadable = (question: string, langs: string[]): string | undefined => SCRIPTS.find(([, tag, letters]) => letters.test(question) && !langs.some((l) => tag.test(l)))?.[0]

const named = (tag: string): string => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag.split('-')[0]) || tag } catch { return tag } }
/** One plain sentence for the person: what is missing and how it is added. */
export function lackWords(l: Lack, platform = process.platform): string {
  const has = [...new Set(l.has.map(named))], what = l.needs.join(' and ')
  const how = platform === 'win32' ? `add ${l.needs.length > 1 ? 'them' : 'it'} in Windows under Settings, Time & language, Language & region, Add a language` : 'it comes with a newer version of macOS'
  return `This computer reads ${has.length ? `only ${has.slice(0, 6).join(', ')}` : 'no language'} on photos; ${what} ${l.needs.length > 1 ? 'are' : 'is'} missing, so some of ${l.needs.length > 1 ? 'their' : 'its'} letters are read wrong there: ${how}.`
}
