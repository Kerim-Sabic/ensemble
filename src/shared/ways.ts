// Three ways, choose with your eyes (10.0). For something new to look at that nothing fixes the look of yet, the lead
// makes three clearly different versions in one go, and the person picks by looking. What is asked for, when it is
// offered, and the words the lead gets: they travel with the message and the tool's answers, never in the briefing.
// The choice itself is a fork (shared/fork.ts) whose options are pages.
import type { Fork } from './fork'

export const WAYS_OFFER = 'Three ways to choose from? About twice the work of one.'
export const WAYS_ON = 'You get three versions to choose from. About twice the work of one.'
export const MIX_COST = 'A mix is about the work of one version.'
/** The three, and the mixes that come after them. */
export const WAYS_LIMITS = { first: 3, most: 8, page: 300_000, line: 90, rounds: 2 }

const SORTS = 'versions?|variants?|variations?|designs?|layouts?|looks|drafts?|mock-?ups?|proposals?'
const LOOSE = 'ways|options|ideas|alternatives|choices'
/** Something that is looked at, and is one page of it. */
const THING = 'web ?page|web ?site|landing page|home ?page|start page|page|site|poster|flyer|leaflet|invitation|invite|slide|menu|banner|business card|greeting card|birthday card|postcard|certificate|one-pager|brochure|book cover|cover|sign'
const MAKE = 'make|create|design|build|draw|need|want|set up|put together|draft|lay ?out|do me|give me|show me'
const NEW = new RegExp(`\\b(?:${MAKE})\\b[^.!?\\n]{0,80}?\\b(?:${THING})\\b`, 'i')
/** The work is on something that is there already, or is code more than a look. */
const THERE = /\b(fix|repair|bug|change|update|edit|adjust|tweak|rename|remove|delete|replace|refactor|improve|correct|typo|translate|convert|review|deploy|publish|existing|already|redo|our (?:web ?)?(?:site|page)|component|endpoint|api|backend|database|checkout|log ?in|sign[- ]?in|sign[- ]?up|admin|settings page|dashboard|test|tests)\b/i
/** Something says how it has to look. */
const LIKE = /\b(like (?:this|that|these|the|our|my|on)|same (?:look|style|design|colou?rs?|layout) as|match(?:es|ing)? (?:the|our|my)|template|style ?guide|brand|corporate design|in the style of|based on|screenshot|attached|figma|mock-?up)\b|https?:\/\//i
const NOT = /\b(?:one version|just one|only one|no (?:variants|versions|options)|(?:not|don'?t|no need for|without) [^.!?\n]{0,20}\b(?:three|3))\b/i

/** The first sentence: what is wanted. The rest is what goes in it, and may say "change" and "sign in" as it likes. */
const wish = (text: string): string => (/^[^\n]{3,240}?(?=[.!?:](?:\s|$)|\n|$)/.exec(text.trim())?.[0] || text.trim()).slice(0, 240)

/** A new thing to look at, asked for in words that leave its look open. */
export function newLook(text: string): boolean {
  const said = wish(text)
  return NEW.test(said) && !THERE.test(said) && !LIKE.test(text.slice(0, 4_000))
}

/** "Show me three", "three versions": wanted now, without being asked. */
export function asksWays(text: string): boolean {
  const t = text.slice(0, 4_000)
  if (/^\s*\//.test(t) || NOT.test(t)) return false
  // Nothing but that: about what was talked of just now.
  if (new RegExp(`^\\W*(?:please\\W+)?(?:(?:can|could) you\\W+)?(?:show|give|make|do)?\\s*(?:me\\s+)?(?:three|3)(?:\\s+(?:different\\s+)?(?:${SORTS}|${LOOSE}))?(?:\\s+(?:to choose from|of (?:it|that|this)))?(?:\\W+please)?\\W*$`, 'i').test(t)) return true
  if (!new RegExp(`\\b(?:${THING})\\b`, 'i').test(t)) return false
  return new RegExp(`(?<!\\b(?:the|these|those|all|last|past|previous|our|my|of) )\\b(?:three|3) (?:(?:clearly|really|very|completely|different|separate|possible|design) ){0,3}(?:${SORTS}|${LOOSE})\\b`, 'i').test(t) || /\bshow me (?:three|3)(?=\s*(?:[.!?,;]|$|to choose))/im.test(t)
}

/** Whether the line under the message may offer it. Never by surprise: a new look, in plain words, with nothing beside them. */
export const offersWays = (text: string): boolean => text.trim().length >= 12 && !/^\s*\//.test(text) && newLook(text) && !asksWays(text) && !NOT.test(text)

const NUMBER = '(?:the )?(?:first|second|third|fourth|fifth|one|two|three|four|[1-8]|version [1-8]|number [1-8])(?: one| version)?'
/** "The first, with the colours of the third." */
export const readsAsMix = (text: string): boolean =>
  /\b(?:mix|combine|blend)\b/i.test(text) || new RegExp(`(?:^|\\W)${NUMBER}\\b[^.!?\\n]{0,80}\\b(?:with|but|and|plus|in)\\b[^.!?\\n]{0,80}(?:of|from|in|like)\\s+${NUMBER}\\b`, 'i').test(text)

const RULES = `Rules for a page:
- One complete, self-contained HTML file with inline CSS, and inline SVG where a picture is needed. Nothing from outside: no web fonts, no images, no scripts or links to other addresses. Fonts: only families that come with Windows and macOS, with a generic fallback.
- Use the facts in the brief. Real words only, no placeholder text, and nothing invented: no customers, reviews, prices or awards.
- It is looked at 1280 px wide; the first screen is 1280 x 800. At most about three screens tall. Nothing may run over sideways, there or on a phone (390 px), no text may lie on other text, and every text must be readable on its ground.
- Everything is visible when the page opens: nothing that only appears on scroll, hover or after an animation.
- The thing itself (product, price, date, main action) is on the first screen of every version.`

/** Goes ahead of the person's words when they want three. The first sentence is the one the blind test was won with. */
export const waysNote = (): string => `<three-ways>
Make three clearly different versions of the page in this brief, so that the person who asked can choose between them. The brief is the message below.
${RULES}
Write all three yourself, now, in one go: no plan, no teammates, no questions, and no files in the project. A poster, a slide or an invitation is a page too. Hand them over in one call of the tool three_versions. The app opens each one, says what is broken, and shows them side by side when they are right.
</three-ways>\n\n`

/** Goes ahead of the person's next words while versions are on show or one was just taken. */
export function besideNote(f: Fork, mix: boolean, esc: (s: string) => string): string {
  const n = f.options.length
  const all = `The person has ${n} versions of “${esc(f.question)}” side by side: ${f.options.map((o, i) => `${i + 1} (${esc(o.detail || '')})`).join(', ')}.`
  const taken = f.picked != null ? ` They took version ${f.picked + 1}${f.ways?.file ? `: it is in the project as ${esc(f.ways.file)}` : ''}.` : ' None is taken yet.'
  const how = `three_versions with fix: [{ version: ${n + 1}, from: the one it starts from, changes }] and first: [what it is, in half a sentence]. Bring only the named part over and leave the rest as it is. It comes as picture ${n + 1} beside the others, and nothing of it goes into the project.`
  return `<versions>\n${all}${taken}\n${mix ? `This message mixes them. Do it now, in one call: ${how}` : `If this message picks one: three_versions with take: its number. If it mixes them or wants one of them different: ${how}${f.picked != null ? ' If it is about the page they took, change that file as usual.' : ''} Otherwise go on as usual.`} To read a version again: three_versions with read: its number.\n</versions>\n\n`
}

/** ===VERSION 1=== and the page after it, for each. */
export function readPages(raw: unknown): Map<number, string> {
  const out = new Map<number, string>()
  const parts = String(raw ?? '').split(/^[ \t]*===\s*VERSION\s+(\d)\s*===[ \t]*$/im)
  for (let i = 1; i < parts.length; i += 2) {
    const s = parts[i + 1]
    const from = s.search(/<!doctype html|<html[\s>]/i)
    const to = s.toLowerCase().lastIndexOf('</html>')
    if (from >= 0 && to > from) out.set(Number(parts[i]), s.slice(from, to + 7))
  }
  return out
}

/** The ordinary name the taken one gets. Never a path. */
export function pageName(raw: unknown): string {
  const base = String(raw ?? '').split(/[\\/]/).pop()!.replace(/\.html?$/i, '').normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, '').replace(/^[\s_-]+|[\s_-]+$/g, '').slice(0, 60)
  return `${!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? 'page' : base}.html`
}

/** On show until one is taken, and again when another came after that. */
export const waysOpen = (f: Fork): boolean => !!f.ways && (f.picked == null || f.ways.at > (f.pickedAt || 0))
const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']
export const waysTitle = (f: Fork): string => (waysOpen(f) ? (f.options.length > WAYS_LIMITS.first ? `Version ${f.options.length} is beside the others` : `${COUNT[f.options.length] || f.options.length} versions to choose from`) : `You took version ${(f.picked ?? 0) + 1}`)
