// What a review concluded, as its report says it in one closed line:
//
//   Verdict: accept          the work passes as it stands
//   Verdict: needs changes   something has to change before it passes
//   Verdict: unverified      the reviewer could not check enough to say
//
// That a review finished and that it accepted the work are two different facts. The first is the
// task's status and its "Outcome:" line (src/shared/outcome.ts). The second is only ever this line.
// Nothing else is read as approval: not the task's title, not a report that names no problem, not
// "looks good to me". No such line, other words after "accept", or lines that disagree all read as
// no verdict, and no verdict is never an acceptance.
//
// Pure, so the hub that schedules by a verdict, the trace that records it and the window that shows
// it all read a report the same way.

import { reportLines, reportWords } from './outcome'
import type { ReviewVerdict } from './types'

export type { ReviewVerdict }

/** The three verdicts, as they are written after "Verdict:". */
export const REVIEW_VERDICTS: readonly ReviewVerdict[] = ['accept', 'needs changes', 'unverified']

const LABEL = /^_{0,2}verdict_{0,2}\s*[:–—-]\s*(.*)$/i
const OUTCOME = /^outcome\s*[:–—-]/i

/** A line without what only dresses it: emphasis, and a heading's or a list's marker. */
const bare = (line: string): string => line.replace(/[*`]/g, '').replace(/^\s*(?:#{1,6}\s+|[-+•]\s+|\d+[.)]\s+)?/, '').trim()

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/**
 * Which of the three a verdict line's words are. Acceptance has to stand alone ("accept", "Accept.")
 * so that "accept, but the sound is missing" or "accept | needs changes | unverified" accepts nothing.
 * The other two may carry their reason on the same line ("needs changes: the sound is missing"),
 * since reading them costs no trust.
 */
function verdictIn(said: string): ReviewVerdict | undefined {
  const words = said.replace(/^[\s_"'“‘]+|[\s_"'”’]+$/g, '').toLowerCase()
  const whole = words.replace(/[.!]+$/, '').replace(/[\s_-]+/g, ' ').trim()
  if (whole === 'accept') return 'accept'
  if (whole === 'needs changes') return 'needs changes'
  if (whole === 'unverified') return 'unverified'
  const reasoned = /^(needs[\s_-]+changes|unverified)\s*[.,;:(–—-]/.exec(words)?.[1]
  return reasoned ? (reasoned.startsWith('needs') ? 'needs changes' : 'unverified') : undefined
}

/** What a verdict line goes on to say after its verdict: "needs changes: the sound is missing" gives "the sound is missing". */
function reasonIn(said: string): string {
  const m = /^[\s_"'“‘]*(?:needs[\s_-]+changes|unverified)[\s_"'”’]*[.,;:(–—-]+\s*(.*)$/i.exec(said)
  return m ? m[1].replace(/\)\s*$/, '').trim() : ''
}

/** A report's own verdict lines, in order: quoted lines and code are somebody else's words. */
function verdictLines(report: string): { said: string; verdict?: ReviewVerdict }[] {
  const out: { said: string; verdict?: ReviewVerdict }[] = []
  for (const l of reportLines(reportWords(report))) {
    if (!l.own) continue
    const m = LABEL.exec(bare(l.text))
    if (m) out.push({ said: m[1].trim(), verdict: verdictIn(m[1]) })
  }
  return out
}

export interface VerdictReading {
  /** The verdict the report gives. Absent when it gives none that can be relied on: that counts as unverified. */
  verdict?: ReviewVerdict
  /** Why none was read, for whoever has to ask the reviewer again. */
  why?: string
}

/** A review report's verdict, and when there is none, why. */
export function readVerdict(report: string): VerdictReading {
  const lines = verdictLines(report)
  if (!lines.length) return { why: 'The report has no line "Verdict: accept", "Verdict: needs changes" or "Verdict: unverified".' }
  const odd = lines.find((l) => !l.verdict)
  if (odd) return { why: odd.said ? `Its verdict line says "${clip(odd.said, 80)}", which is none of accept, needs changes or unverified.` : 'Its verdict line is empty.' }
  const kinds = [...new Set(lines.map((l) => l.verdict as ReviewVerdict))]
  if (kinds.length > 1) return { why: `It gives more than one verdict: ${kinds.join(' and ')}.` }
  return { verdict: kinds[0] }
}

/** What a review report's verdict line says. Undefined when it has no usable one: read that as unverified, never as accepted. */
export function reviewVerdict(report: string): ReviewVerdict | undefined {
  return readVerdict(report).verdict
}

const tidy = (lines: string[]): string => lines.map((l) => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim()

/** The start of a text, ended at a sentence or a line where one is near. */
function head(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const end = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return `${(end >= max * 0.5 ? cut.slice(0, end + 1) : cut).trimEnd()}…`
}

/** The end of a text, begun at a sentence or a line where one is near. */
function tail(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(text.length - (max - 1))
  const starts = [cut.indexOf('\n'), cut.indexOf('. '), cut.indexOf('! '), cut.indexOf('? ')].filter((i) => i >= 0 && i < max * 0.5)
  const from = starts.length ? Math.min(...starts) + 1 : 0
  return `…${cut.slice(from).trimStart()}`
}

/**
 * What a review found, in its own words, short enough to travel with its verdict wherever the report
 * itself is cut: a trace record keeps 1,600 characters of a report and a handoff 6,000, and a
 * rejection that sits behind the cut must not read as silence. Taken from next to the verdict line,
 * where a reviewer is asked to say it: a reason on the verdict line and the lines under it, or, when
 * the verdict closes the report, the lines leading up to it. The outcome and verdict lines
 * themselves are left out.
 */
export function reviewFindings(report: string, max = 600): string {
  const lines = reportLines(reportWords(report))
  const worded = lines.map((l, i) => (l.text.trim() ? i : -1)).filter((i) => i >= 0)
  const first = worded[0]
  const last = worded[worded.length - 1]
  const before: string[] = []
  const after: string[] = []
  let seen = false
  lines.forEach((l, i) => {
    const b = l.own ? bare(l.text) : ''
    const said = b ? LABEL.exec(b)?.[1] : undefined
    if (said !== undefined) {
      seen = true
      // A reason given on the verdict line itself is the first thing it found.
      const reason = reasonIn(said)
      if (reason) after.push(reason)
      return
    }
    if (b && (i === first || i === last) && OUTCOME.test(b.replace(/_/g, ''))) return
    ;(seen ? after : before).push(l.text)
  })
  const under = tidy(after)
  if (under) return head(under, max)
  const lead = tidy(before)
  return seen ? tail(lead, max) : head(lead, max)
}

/**
 * Where a review stands. Only 'accepted' is an approval. The other words are the ones a task held
 * back by a review is given (TaskHold.why in src/shared/types.ts).
 */
export type ReviewStanding = 'accepted' | 'needs changes' | 'unverified' | 'stale' | 'not independent'

/** What is known of a review: whether its task finished, its verdict, and what the app itself established. */
export interface ReviewState {
  /** The review task ended done. A review that failed, was stopped or is still running has concluded nothing. */
  done: boolean
  verdict?: string
  /** The reviewer did none of the work. Anything but true is not independent. */
  independent?: boolean
  /** The work is no longer the version that was reviewed. */
  stale?: boolean
}

/**
 * Where a review stands, most telling reason first. Accepted takes all four: the review finished,
 * it said accept, its reviewer did none of the work, and the work is still what was reviewed.
 */
export function reviewStanding(r: ReviewState): ReviewStanding {
  if (!r.done) return 'unverified'
  if (r.verdict === 'needs changes') return 'needs changes'
  if (r.verdict !== 'accept') return 'unverified'
  if (r.independent !== true) return 'not independent'
  if (r.stale) return 'stale'
  return 'accepted'
}

/** A review whose acceptance stands. Nothing else may be built on, shown with a tick or kept as proof. */
export const approves = (r: ReviewState): boolean => reviewStanding(r) === 'accepted'

/** A standing in a word or two for a label, and whether it speaks for the work, against it, or leaves it open. */
export const STANDING: Record<ReviewStanding, { label: string; tone: 'ok' | 'bad' | 'warn' }> = {
  accepted: { label: 'Accepted', tone: 'ok' },
  'needs changes': { label: 'Needs changes', tone: 'bad' },
  unverified: { label: 'No verdict', tone: 'warn' },
  stale: { label: 'Changed since the review', tone: 'warn' },
  'not independent': { label: 'Not independent', tone: 'warn' },
}

/** A review in a line a person can act on: who, and where their review stands. */
export function standingLine(by: string, standing: ReviewStanding): string {
  switch (standing) {
    case 'accepted':
      return `Accepted by ${by}`
    case 'needs changes':
      return `${by} asked for changes`
    case 'stale':
      return `Changed after ${by} accepted it`
    case 'not independent':
      return `${by}'s review was not independent`
    default:
      return `${by}'s review gave no verdict`
  }
}
