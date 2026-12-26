// What of a long result an agent is given. Pure text work, no files: src/main/saver/outside.ts keeps the whole text.
//
// A token written into a conversation is paid for once at the dearest price and then again on every later step.
// Most of it is what commands print, and most of what a build, a test run or an install prints is read once, for
// its end and its errors. So:
//
//  1. `tidy` takes out what a terminal would not show either: colour codes, a progress line overwritten a hundred
//     times, the same line many times in a row. Nothing is lost.
//  2. `shorten` gives a long result as its start, its end and every line that names trouble, and says how much is
//     missing, where, and how to look at it.
//
// An agent that asked for a text gets far more of it than of a report, and in doubt it is a text (`kindOf`): leaving
// out what it asked for would only make it ask again.

/**
 * What a result is, and so how much of it is given:
 *  report: what a build, a test run or an install says about itself. Its start, its end and its trouble.
 *  print:  what an agent's own script printed. More of both ends, as it chose what to print.
 *  text:   a text the agent asked for (cat, sed -n, git diff, a search). Whole up to 30,000 characters: tried live on 27 Dec
 *          2026, a text of 25,000 given in pages was read again by its rest and cost 40 % more. Over that the program itself
 *          gives 2,000; its first pages and its end cost 25 % less than that, with the same answers.
 * The limits are from 124,697 real steps (27 Dec 2026): reports are 1 % of what a conversation costs, texts 25 %.
 */
export type Kind = 'report' | 'print' | 'text'
export const LIMITS: Record<Kind, { over: number; head: number; tail: number; trouble: number }> = {
  report: { over: 6000, head: 1500, tail: 3000, trouble: 9000 },
  print: { over: 12_000, head: 4000, tail: 5000, trouble: 6000 },
  text: { over: 30_000, head: 14_000, tail: 3000, trouble: 1500 },
}
/** One line longer than this is cut in its middle. */
const LINE_CHARS = 1200
/** A shortened result must be at most this share of the whole, or the whole is given. */
const WORTH = 0.75
/** Tidying must save at least this much to be worth touching a result. */
const TIDY_WORTH = 200

/** A line that says something went wrong, or may have. */
const TROUBLE = /\berr\b|could ?n(?:o|.)t |sig(?:kill|term|segv|abrt|int)\b|\be(?:conn|acces|noent|perm|addrinuse|nospc|busy|timedout)\w*|unknown|wrong|\bbad |error|critical|severe|abort|crash|killed|segfault|segmentation|out of memory|heap|invalid|undefined|unresolved|refus|expected|deprecat|overflow|leak|fail|warn|exception|fatal|panic|traceback|assert|not ok|not found|no such|denied|rejected|conflict|cannot |can't |unable to |timed? ?out|missing|mismatch|unexpected|✗|✖|×|❌/i
/** The start of a failing test or a thrown error: the lines under it belong to it. */
const FAILURE = /\bERR!|\bFATAL\b|\bCRITICAL\b|\b(?:out of memory|segmentation fault|core dumped)\b|\bFAIL(?:ED|URE|S)?\b|\bfailed\b|\bnot ok\b|✗|✖|❌|Traceback \(most recent call last\)|\bpanicked at\b|\b\w*(?:Error|Exception)\b[:(]|\berror(?:\[\w+\]| TS\d+)?:|\bAssertion\w* failed\b|^\s*(?:E {2,}|●)/
/** "0 failed", "no errors", "errors: 0": a line that says it went well. It is kept like any other, and brings no neighbours. */
const FINE = /\b(?:0|no) (?:tests? )?(?:failed|failures?|errors?|warnings?)\b|\b(?:failed|failures?|errors?|warnings?)[:=]\s*0\b/i
const ONLY_WARNS = /warn/i
const FAILURE_BEFORE = 2
const FAILURE_AFTER = 14
/** What a command says at its close: totals, addresses, names of what it made. Kept wherever it stands. */
const SUMS_UP = /^\s*(?:tests?|test files|suites?|total|passed|summary|result|exit code|done in|finished|built|created|wrote|saved)\b.{0,160}$|https?:\/\/(?:localhost|127\.0\.0\.1)/i

export interface Short {
  text: string
  /** Lines of the whole that are not in `text`. */
  leftOut: number
  before: number
  after: number
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g

/** The text without what a terminal would not show either. The same text back when that saves nothing worth having. */
export function tidy(text: string): string {
  if (text.length < TIDY_WORTH * 2) return text
  const lines = (text.includes('\u001b') ? text.replace(ANSI, '') : text).split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const end = line.endsWith('\r') ? '\r' : ''
    const body = end ? line.slice(0, -1) : line
    if (body.includes('\r')) {
      // Written over again and again: the last one stands. One that names trouble was meant to be seen.
      const parts = body.split('\r').filter((p) => p.trim())
      line = [...new Set(parts.filter((p, k) => k === parts.length - 1 || TROUBLE.test(p)))].join('\n') + end
    }
    out.push(line)
    let j = i + 1
    while (j < lines.length && lines[j] === lines[i]) j++
    const again = j - i - 1
    if (again >= 3) {
      if (line.trim()) out.push(`[the line above ${again} more times]`)
      i = j - 1
    }
  }
  const t = out.join('\n')
  return text.length - t.length >= TIDY_WORTH ? t : text
}

function cutLine(line: string): string {
  if (line.length <= LINE_CHARS) return line
  const head = line.slice(0, Math.round(LINE_CHARS * 0.6))
  const tail = line.slice(-Math.round(LINE_CHARS * 0.3))
  return `${head} [… ${line.length - head.length - tail.length} characters of this line left out …] ${tail}`
}

/**
 * The short form of a long text, or null when it is short enough or when shortening is not worth it.
 * `more` is the sentence that says how to look at the rest; it stands at the end, word for word.
 */
export function shorten(text: string, more: string, kind: Kind = 'report'): Short | null {
  const limit = LIMITS[kind]
  if (text.length <= limit.over) return null
  const lines = text.split('\n')
  const keep = new Uint8Array(lines.length)

  let used = 0
  for (let i = 0; i < lines.length && (i === 0 || used + lines[i].length < limit.head); i++) {
    keep[i] = 1
    used += Math.min(lines[i].length, LINE_CHARS) + 1
  }
  used = 0
  for (let i = lines.length - 1; i >= 0 && (i === lines.length - 1 || used + lines[i].length < limit.tail); i--) {
    keep[i] = 1
    used += Math.min(lines[i].length, LINE_CHARS) + 1
  }

  // Every failure first, then what only may be trouble, and the lines around failures last: a neighbour never takes the
  // room of a failure further down. The same warning is kept once.
  let room = limit.trouble
  let missed = 0
  const take = (i: number): boolean => {
    if (keep[i]) return true
    const n = Math.min(lines[i].length, LINE_CHARS) + 1
    if (n > room) return false
    room -= n
    keep[i] = 1
    return true
  }
  const named: number[] = []
  const failures: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue
    // A text that was asked for is full of the word "error" without anything being wrong: only a real failure is looked for.
    if (kind === 'text' && !FAILURE.test(line)) continue
    if (FINE.test(line)) named.push(i)
    else if (FAILURE.test(line)) {
      if (take(i)) failures.push(i)
      else missed++
    } else if (TROUBLE.test(line) || SUMS_UP.test(line)) named.push(i)
  }
  const warned = new Set<string>()
  for (const i of named) {
    if (keep[i]) continue
    if (ONLY_WARNS.test(lines[i])) {
      const same = lines[i].trim()
      if (warned.has(same)) continue
      warned.add(same)
    }
    if (!take(i)) missed++
  }
  for (const i of failures) {
    for (let j = Math.max(0, i - FAILURE_BEFORE); j <= Math.min(lines.length - 1, i + FAILURE_AFTER); j++) if (lines[j]) take(j)
    // The rest of a stack or a difference under it: indented lines that follow on directly.
    for (let j = i + FAILURE_AFTER + 1; j < lines.length && j <= i + 40 && /^\s+\S/.test(lines[j]); j++) take(j)
  }

  const out: string[] = []
  let leftOut = 0
  for (let i = 0; i < lines.length; ) {
    if (keep[i]) {
      out.push(cutLine(lines[i]))
      i++
      continue
    }
    let j = i
    while (j < lines.length && !keep[j]) j++
    leftOut += j - i
    // One or two lines cost no more than saying that they are missing.
    if (j - i <= 2 && lines.slice(i, j).join('\n').length <= 60) {
      leftOut -= j - i
      out.push(...lines.slice(i, j))
    } else out.push(`[… lines ${i + 1} to ${j} left out …]`)
    i = j
  }
  const inside = lines.some((l, i) => keep[i] && l.length > LINE_CHARS)
  if (!leftOut && !inside) return null
  out.push(
    `[Shortened: ${leftOut ? `${leftOut} of ${lines.length} lines are` : 'parts of long lines are'} not shown.${missed ? ` ${missed} more ${missed === 1 ? 'line names' : 'lines name'} an error or a warning.` : ''} ${more}]`,
  )
  const t = out.join('\n')
  if (t.length > text.length * WORTH) return null
  return { text: t, leftOut, before: text.length, after: t.length }
}

/** Programs that print a text because somebody wants to read it, or search one. */
const READERS = new Set(
  'cat bat type less more head tail sed awk gawk grep egrep rg findstr jq yq cut nl tac pr fold strings xxd od hexdump diff cmp comm column pdftotext man help curl wget gc get-content select-string sls import-csv convertfrom-json gh glab psql sqlite3 mysql'.split(' '),
)
/** The parts of git that print work itself. The rest (fetch, checkout, merge, worktree …) only reports. */
const GIT_READS = new Set('show diff blame grep cat-file log format-patch stash'.split(' '))

/** What a command's output is. In doubt a text, of which the most is given. */
export function kindOf(command: string): Kind {
  // Words in quotes are not commands. An inline script prints what its writer chose.
  const inline = /<<|\s-(?:e|c|p|pe|Command|EncodedCommand)\s/i.test(command)
  const bare = command.replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, ' ').replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, 'Q')
  for (const part of bare.split(/\|\||&&|[;|\n&(){}]/)) {
    const words = part.trim().split(/\s+/).filter((w) => w && !/^[A-Za-z_]\w*=/.test(w))
    while (words.length && /^(?:sudo|time|nice|env|command|exec|then|do|else|if|while|!)$/.test(words[0])) words.shift()
    const name = (words[0] || '').split(/[\\/]/).pop()!.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, '')
    if (!name) continue
    if (READERS.has(name) && !(inline && name === 'cat')) return 'text'
    if (name === 'git') {
      // git -C <folder> show …
      let i = 1
      while (i < words.length && words[i].startsWith('-')) i += words[i] === '-C' || words[i] === '-c' ? 2 : 1
      if (GIT_READS.has(words[i] || '')) return 'text'
    }
  }
  return inline ? 'print' : 'report'
}
