// Which names of a project may stand in an agent's briefing. A file can be called anything, also a sentence that tells
// an agent what to do. So: a fixed set of characters without spaces, a bounded length, no more words than a name has,
// and none that read as an order about instructions. A name left out costs a hint; one let through could cost more.
import { parts } from './words'

const LETTER = 'A-Za-z\\u00C0-\\u024F'
const SEGMENT = new RegExp(`^[${LETTER}0-9_.@$+~()\\[\\]-]{1,80}$`)
const NAME = new RegExp(`^[#$_${LETTER}-][$${LETTER}0-9_-]{0,59}$`)
const ORDER = /\b(?:ignor\w*|disregard\w*|forget\w*|overrid\w*|bypass\w*|obey\w*|follow\w*|reveal\w*|leak\w*|pretend\w*|jailbreak\w*|you|your|must|should|please|now)\b.*\b(?:instructions?|prompts?|previous|above|guidelines?|orders?|told|are|must|run|execute|delete|send|upload|reveal|ignore|email|secrets?|passwords?|tokens?)\b/

function reads(words: string[], most: number): boolean {
  return words.length <= most && !ORDER.test(words.join(' ').toLowerCase())
}

/** A path from the project's folder that is safe to show, or null. */
export function plainPath(p: string): string | null {
  if (p.length > 200 || p.startsWith('/') || p.includes('..')) return null
  const segments = p.split('/')
  if (segments.length > 16) return null
  const all: string[] = []
  for (const s of segments) {
    const words = parts(s)
    if (!SEGMENT.test(s) || !reads(words, 9)) return null
    all.push(...words)
  }
  return ORDER.test(all.join(' ').toLowerCase()) ? null : p
}

/** The name of a function, class or the like that is safe to show, or null. */
export function plainName(n: string): string | null {
  return NAME.test(n) && reads(parts(n), 8) ? n : null
}
