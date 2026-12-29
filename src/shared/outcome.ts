// What a report says about itself ("Outcome: partial"). One place, so the app that schedules
// the work and the page that tells of it never read the same report differently.

// Only an explicit outcome line controls scheduling: the report's first line, or, when the first line
// states none, its last. Older agents send free text. Bold, a heading or words after it ("Outcome:
// partial. 4 pages left") do not make unfinished work done.
const outcomeLine = (text: string): string => (text.trim().split(/\r?\n/, 1)[0] || '').replace(/[*_`]/g, '').replace(/^[\s>#-]+/, '')

/** A line that states an outcome at all, and one that states the work is not finished. */
const STATED = /^outcome\s*[:–—-]/i
const INCOMPLETE = /^outcome\s*[:–—-]\s*(?:partial(?:ly)?|blocked|incomplete|unfinished|not (?:done|finished|complete))\b/i
const VERDICT = /^verdict\s*[:–—-]/i

/** A line of a report, and whether it is the writer's own statement. */
export interface ReportLine {
  text: string
  /** False inside a code fence or a quotation (">"): somebody else's words, repeated. */
  own: boolean
}

/**
 * A report line by line. A line inside a code fence or a quotation is kept, since it is part of the
 * report, but it states nothing about this work: a quoted "Outcome: partial" is another report's
 * outcome, and a quoted "Verdict: accept" is nobody's verdict.
 */
export function reportLines(text: string): ReportLine[] {
  const out: ReportLine[] = []
  let fence = ''
  for (const line of text.split(/\r?\n/)) {
    if (fence) {
      out.push({ text: line, own: false })
      // A fence closes on a line of its own marks alone, at least as many as opened it.
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1]
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = ''
      continue
    }
    const open = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (open) {
      fence = open
      out.push({ text: line, own: false })
      continue
    }
    out.push({ text: line, own: !/^\s*>/.test(line) })
  }
  return out
}

/** A closing line without what only dresses it: emphasis, and a heading's marks. */
const undressed = (line: string): string => line.replace(/[*_`]/g, '').replace(/^\s*#{1,6}\s+/, '').trim()

/**
 * The line a report closes on: its last line with words, not counting a review's verdict line under
 * it or the app's own note. Empty when that line is quoted or code, or a list item, which may be one
 * of several reports being retold.
 */
function closingLine(text: string): string {
  const lines = reportLines(reportWords(text)).filter((l) => l.text.trim())
  let i = lines.length - 1
  if (i > 0 && lines[i].own && VERDICT.test(undressed(lines[i].text))) i--
  const last = lines[i]
  return last?.own ? undressed(last.text) : ''
}

export function incompleteReport(text: string): boolean {
  if (!text.trim()) return true
  const first = outcomeLine(text)
  // Said at the start, it stands: "Outcome: done" is not undone by a later line that retells another outcome.
  if (STATED.test(first)) return INCOMPLETE.test(first)
  // Not said at the start: a report that closes on "Outcome: partial" is as unfinished as one that opens with it.
  return INCOMPLETE.test(closingLine(text))
}

/** Told to stop and report because its task was past a limit: only a report that says it is done counts as done. */
export function saysDone(text: string): boolean {
  return /^outcome\s*[:–—-]\s*(?:done|complete[d]?|finished)\b/i.test(outcomeLine(text))
}

/**
 * A report as a person reads it. Under the report of a task with its own copy of the project the app tells the agent who
 * asked where that copy is and who adds it (hub.ts `worktreeDone`). The person has the app's own words and buttons for that.
 */
export const reportWords = (text: string): string => text.replace(/\s*Note from the app: this work is on branch `[^\n]*\s*$/, '')
