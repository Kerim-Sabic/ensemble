// What a report says about itself in its first line ("Outcome: partial"). One place, so the app that schedules
// the work and the page that tells of it never read the same report differently.

// Only an explicit first-line outcome controls scheduling. Older agents send free text. Bold, a heading or
// words after it ("Outcome: partial. 4 pages left") do not make unfinished work done.
const outcomeLine = (text: string): string => (text.trim().split(/\r?\n/, 1)[0] || '').replace(/[*_`]/g, '').replace(/^[\s>#-]+/, '')

export function incompleteReport(text: string): boolean {
  const first = outcomeLine(text)
  return !text.trim() || /^outcome\s*[:\u2013\u2014-]\s*(?:partial(?:ly)?|blocked|incomplete|unfinished|not (?:done|finished|complete))\b/i.test(first)
}

/** Told to stop and report because its task was past a limit: only a report that says it is done counts as done. */
export function saysDone(text: string): boolean {
  return /^outcome\s*[:\u2013\u2014-]\s*(?:done|complete[d]?|finished)\b/i.test(outcomeLine(text))
}
