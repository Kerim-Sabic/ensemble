// Text from a chat, shown as a line of plain words where markdown would only get in the way.

/** The last sentence or two of what somebody wrote. `cut`: the text is the end of a longer one, so it may start in the middle of a word. */
export function lately(text: string, cut: boolean): string {
  // Code says little in one line. An odd number of fences means that the text starts inside a block.
  const inside = cut && text.split('```').length % 2 === 0
  const from = inside ? text.slice(text.indexOf('```') + 3) : text
  const words = plain(from.replace(/```[\s\S]*?(```|$)/g, '\n')) || plain(text)
  const parts = words.split(/(?<=[.!?])\s+/)
  const broken = cut && !inside
  if (!broken || parts.length > 2) return parts.slice(broken ? 1 : 0).slice(-3).join(' ')
  const point = words.indexOf(' · ')
  if (point >= 0 && point < words.length * 0.6) return words.slice(point + 3)
  return `…${words.slice(words.indexOf(' ') + 1)}`
}

/** A found passage as plain words: no markdown marks, code fences or table bars, and nothing of a block that is drawn (a chart, a form). */
export function plain(text: string): string {
  return text
    .replace(/```(?:ui|app)\b[\s\S]*?(?:```|$)/g, ' ')
    .replace(/```[a-z0-9]*/gi, ' ')
    .replace(/`/g, '')
    .replace(/\*\*|__|~~/g, '')
    .replace(/(^|\s)[*_](\S)/g, '$1$2')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\n)\s*(#{1,6}|>)\s+/g, '$1')
    // A list item starts after a dot, so the items do not run into one another.
    .replace(/(^|\n)\s*([-*+]|\d+\.)\s+/g, '$1· ')
    .replace(/\s*\|\s*(?:-{3,}\s*\|\s*)*/g, ' · ')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
