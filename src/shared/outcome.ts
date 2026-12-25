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

/**
 * A report as a person reads it. Under the report of a task with its own copy of the project the app tells the agent who
 * asked where that copy is and who adds it (hub.ts `worktreeDone`). The person has the app's own words and buttons for that.
 */
export const reportWords = (text: string): string => text.replace(/\s*Note from the app: this work is on branch `[^\n]*\s*$/, '')
