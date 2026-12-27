// "Make it better" is what people ask for most, and it does not say in what (10.0). A message that says no more than
// that gets one quick line under it: looks, words, speed, correctness. Enter still sends it as it stands.

export type Way = 'looks' | 'words' | 'speed' | 'right'
export const WAYS: { id: Way; label: string; says: string; hint: string }[] = [
  { id: 'looks', label: 'Looks', says: 'its looks', hint: 'Layout, colours, pictures, what one sees first' },
  { id: 'words', label: 'Words', says: 'its words', hint: 'Clearer and shorter, in the right tone' },
  { id: 'speed', label: 'Speed', says: 'its speed', hint: 'How fast it opens and answers' },
  { id: 'right', label: 'Correctness', says: 'its correctness', hint: 'That it does what it should, and every fact and number is right' },
]

const START = /^(?:(?:please|pls|ok|okay|and|now|so|just|then|also|can you|could you|can u|i want you to|i need you to|continue to|try to)[\s,]+)*/i
const THING = "(?:it|this|that|them|these|everything|all of it|(?:the|this|that|my|our) (?:whole )?[\\w'-]+(?: [\\w'-]+)?)"
const MORE = '(?:(?:even|much|way|a lot|lots|far|a bit|a little|still|more|really|\\d+x|\\d+ times)\\s+)*'
const VAGUE = new RegExp(
  `^(?:(?:make|get)\\s+${THING}\\s+${MORE}(?:better|nicer|great|perfect|amazing|good|best|the best)` +
  `|(?:improve|polish|refine|perfect)(?:\\s+${THING})?(?:\\s+(?:more|further|again|even more|much more|a lot|as much as possible))*` +
  `|${MORE}better|do (?:it )?better)(?:[\\s,]+(?:please|pls|now|again|more|overall|thanks|thank you))*[\\s.!]*$`, 'i')
/** "Improve the design" has said in what already. */
const NAMED = /\b(?:looks?|design|styles?|styling|colou?rs?|layout|fonts?|words?|wording|texts?|copy|headlines?|speed|performance|correctness|accuracy|tests?|security|bugs?)\b/i
/** Longer than this, a message says more than "better". */
const SHORT = 90
const SAID = new RegExp(`:\\s*((?:${WAYS.map((w) => w.says).join('|')})(?:(?:, | and )(?:${WAYS.map((w) => w.says).join('|')}))*)\\.?\\s*$`)

/** The message without what the line added, and what it added. Null when the message says more than "better". */
export function betterOf(text: string): { base: string; ways: Way[] } | null {
  if (!text.trim() || text.length > SHORT + 60) return null
  const said = SAID.exec(text)
  const base = said ? text.slice(0, said.index) : text
  if (base.length > SHORT || NAMED.test(base) || !VAGUE.test(base.trim().replace(START, ''))) return null
  return { base: base.trimEnd(), ways: said ? WAYS.filter((w) => said[1].includes(w.says)).map((w) => w.id) : [] }
}

/** The same message with that way added, or taken out again when it was in. */
export function withWay(text: string, way: Way): string {
  const now = betterOf(text)
  if (!now) return text
  const ways = WAYS.filter((w) => (w.id === way) !== now.ways.includes(w.id)).map((w) => w.says)
  const base = now.base.replace(/[\s.!:,]+$/, '')
  return ways.length ? `${base}: ${ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways.at(-1)}` : ways[0]}` : base
}
