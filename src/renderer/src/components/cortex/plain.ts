// One line of Markdown as plain words, for the window (same rules as the main side).
export const plainLine = (s: string): string =>
  s.replace(/!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, a: string, b?: string) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^[\s>*+-]+|^\d+\.\s+/g, '').replace(/[*_`#|]+/g, ' ').replace(/\s+/g, ' ').trim()

/** A note's name without the date the vault puts in front of it. */
export const niceTitle = (t: string): string => t.replace(/^\d{4}-\d{2}-\d{2} /, '')
