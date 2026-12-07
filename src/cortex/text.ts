// Text normalisation shared by the index and the query side, so both see the same words.

import { createHash } from 'node:crypto'

/**
 * Folds what SQLite's unicode61 tokenizer does not: letters with a stroke that have no
 * decomposition (đ, ł, ø …), and "1080×1920" / "1080x1920", which should match either way.
 * The tokenizer itself removes ordinary diacritics (č, ć, š, ž, é …).
 */
export function fold(text: string): string {
  return text
    .replace(/[đĐ]/g, 'd')
    .replace(/[łŁ]/g, 'l')
    .replace(/[øØ]/g, 'o')
    .replace(/ß/g, 'ss')
    .replace(/[æÆ]/g, 'ae')
    .replace(/(\d)\s?[x×]\s?(?=\d)/g, '$1 x ')
    .replace(/[‘’ʼ]/g, "'")
}

/** Lowercase, diacritics removed: the form words take inside the index. */
export function plain(text: string): string {
  return fold(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

// Words that say nothing about what a note is about. English, plus the commonest
// Bosnian/Croatian/Serbian function words (the vault mixes both).
const STOP = new Set(
  (
    'a an and are as at be been but by can could did do does doing for from had has have having he her here hers him his how i if in into is it its just me my no not of on or our ours out own s she so some such t than that the their theirs them then there these they this those through to too under up us very was we were what when where which while who whom why will with would you your yours ' +
    'about above after again against all am any because before being below between both down during each few further more most off once only other over same should until ' +
    'please tell show find give need want get got make made use used using know ' +
    'i u na za da je se su sa od do po iz o ali ili te pa to ta taj ti mi vi on ona ono oni one sam si smo ste bi bih biti bio bila bilo kao kako sta sto gdje kada koji koja koje sto zasto jer ako nije nisu ne li ce cu ces cemo moze mogu treba ima imaju ovo ova ovaj taj tu tamo vec jos samo sve svi kod pri bez kroz nakon prije izmedu'
  ).split(/\s+/),
)

export const isStop = (w: string): boolean => STOP.has(w)

/** The words of a text as the index would see them. */
export function words(text: string): string[] {
  return plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/**
 * The words of a query that carry meaning. Stop words and single letters are dropped,
 * unless that would leave nothing to search for.
 */
export function queryTerms(query: string): string[] {
  const all = words(query)
  const kept = all.filter((w) => (w.length > 1 || /\d/.test(w)) && !STOP.has(w))
  const out = kept.length ? kept : all.filter((w) => w.length > 1 || /\d/.test(w))
  return [...new Set(out)]
}

export function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 32)
}

export function hashBytes(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex').slice(0, 32)
}
