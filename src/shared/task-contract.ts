// What one task may rest on in another: a task handed out as a review and the version it looked at,
// the approvals a task waits for, which earlier reports its owner may read, and what travels with a
// report that had to be shortened.
//
// Pure: no files, no clock of its own, nothing of the hub. src/main/hub.ts applies these rules,
// src/main/review-version.ts takes the digests, and src/shared/review-verdict.ts reads a verdict and
// says where a review stands. Three things are kept apart throughout:
//   finished   a task ended "done". `after` waits for this and nothing more.
//   approved   a review ended done, said "Verdict: accept", was done by someone who did none of the
//              work, and the work is still the version it looked at. `afterApproval` waits for this.
//   allowed    what an agent may do. No report, verdict or approval changes it.

import { approves, reviewStanding, type ReviewState } from './review-verdict'
import type { ReviewVersion, Task, TaskHold } from './types'

// ───────────── ids ─────────────

/** Task ids as a tool was given them (a list, or one string with commas or spaces): trimmed, lower case, each once. */
export function taskIds(value: unknown): string[] {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/)
  return [...new Set(list.map((x) => String(x).trim().toLowerCase()).filter(Boolean))]
}

const count = (n: number): string => n.toLocaleString('en-US')
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const oneLine = (s: string, n: number): string => clip(s.replace(/\s+/g, ' ').trim(), n)
const list = (words: string[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)

// ───────────── where a review stands ─────────────

type Reviewing = Pick<Task, 'status' | 'review'>

/** A review task in the terms src/shared/review-verdict.ts judges by. */
export function reviewState(task: Reviewing): ReviewState {
  const r = task.review
  return { done: task.status === 'done', verdict: r?.verdict, independent: r?.independent, stale: r?.stale }
}

/** A task handed out as a review whose acceptance stands. Nothing else is an approval. */
export function approved(task: Reviewing | undefined): boolean {
  return !!task?.review && approves(reviewState(task))
}

/** Why a finished review is not an approval, in the word a task held back by it is given. */
export function heldWhy(task: Reviewing): TaskHold['why'] {
  const s = reviewStanding(reviewState(task))
  return s === 'accepted' ? 'unverified' : s
}

// ───────────── who did the work ─────────────

/** The tasks a task was handed out under, nearest first. */
export function ancestorsOf(tasks: Task[], task: Pick<Task, 'id' | 'parentTaskId'>): Task[] {
  const out: Task[] = []
  const seen = new Set<string>([task.id])
  for (let id = task.parentTaskId; id && !seen.has(id); ) {
    seen.add(id)
    const p = tasks.find((t) => t.id === id)
    if (!p) break
    out.push(p)
    id = p.parentTaskId
  }
  return out
}

/** Whether a task handed out under `parent` would be part of one of `ids`: `parent` is one of them, or was handed out under one. */
export function handedOutUnder(tasks: Task[], parent: string | undefined, ids: readonly string[]): string | undefined {
  if (!parent || !ids.length) return undefined
  if (ids.includes(parent)) return parent
  const p = tasks.find((t) => t.id === parent)
  return p ? ancestorsOf(tasks, p).find((a) => ids.includes(a.id))?.id : undefined
}

/** Preserve older transfers even when movedFrom changes, including for saved tasks from older versions. */
export function rememberOwner(task: Task, id: string): void {
  task.previousOwners = [...new Set([...(task.previousOwners || []), ...(task.movedFrom ? [task.movedFrom] : []), id])]
  task.movedFrom = id
}

export function ownersOf(task: Pick<Task, 'to' | 'movedFrom' | 'previousOwners'>): string[] {
  return [task.to, ...(task.previousOwners || []), ...(task.movedFrom ? [task.movedFrom] : [])]
}

/**
 * Everyone who had a part in the work a review is about, and so cannot be its independent reviewer:
 * whoever has or had a reviewed task, whoever has a task that was handed out under one, and whoever
 * has a task a reviewed one was itself handed out under (they asked for it and answer for it).
 *
 * A review that names only files says nothing about who made them. The work is then everything
 * handed out under the task the review itself comes from (`parent`), or with no such task, everything
 * done in the chat that was not itself a review. That errs towards refusing: naming the tasks in
 * `review.of` is how to say who did not work on it.
 */
export function authorsOf(tasks: Task[], of: readonly string[], o: { parent?: string; self?: string } = {}): Set<string> {
  const out = new Set<string>()
  const add = (t: Task): void => {
    for (const id of ownersOf(t)) out.add(id)
  }
  if (of.length) {
    for (const t of tasks) {
      if (t.id === o.self) continue
      if (of.includes(t.id) || ancestorsOf(tasks, t).some((p) => of.includes(p.id))) add(t)
    }
    for (const id of of) {
      const t = tasks.find((x) => x.id === id)
      if (t) ancestorsOf(tasks, t).forEach(add)
    }
    return out
  }
  const root = o.parent ? tasks.find((t) => t.id === o.parent) : undefined
  for (const t of tasks) {
    if (t.id === o.self || t.review) continue
    if (!root || t === root || ancestorsOf(tasks, t).includes(root)) add(t)
  }
  if (root) ancestorsOf(tasks, root).forEach(add)
  return out
}

/** Whether whoever has (or first had) a review task did none of the work it reviews. */
export function independentOf(authors: Set<string>, review: Pick<Task, 'to' | 'movedFrom' | 'previousOwners'>): boolean {
  return !ownersOf(review).some(id => authors.has(id))
}

// ───────────── approvals a task waits for ─────────────

/** A review and every later review handed out to do it again (`review.replaces`), in the order they were handed out. */
export function chainOf(tasks: Task[], id: string): Task[] {
  const root = tasks.find((t) => t.id === id)
  if (!root) return []
  const ids = new Set<string>([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const t of tasks) {
      const of = t.review?.replaces
      if (!of || ids.has(t.id) || !ids.has(of)) continue
      ids.add(t.id)
      grew = true
    }
  }
  return tasks.filter((t) => ids.has(t.id))
}

/**
 * The review whose decision counts for an approval right now: the one named, or the newest review
 * handed out to do it again that did not fail and was not called off. A replacement that failed
 * leaves the decision before it in place.
 */
export function answering(tasks: Task[], id: string): Task | undefined {
  const chain = chainOf(tasks, id)
  for (let i = chain.length - 1; i > 0; i--) if (chain[i].status !== 'failed' && chain[i].status !== 'cancelled') return chain[i]
  return chain[0]
}

export interface Gate {
  /** The id the waiting task named. */
  id: string
  /** The review that answers for it. */
  by?: Task
  /**
   * open: its acceptance stands. waiting: it has not decided yet. held: it decided, and that is not
   * an acceptance that stands. broken: it failed or was called off and nothing replaced it.
   */
  state: 'open' | 'waiting' | 'held' | 'broken'
  why?: TaskHold['why']
}

/** Where one approval stands, by what the tasks say now. Whether the files are still the reviewed ones is the caller's to read first. */
export function gateOf(tasks: Task[], id: string): Gate {
  const by = answering(tasks, id)
  if (!by?.review) return { id, by, state: 'broken' }
  if (by.status === 'failed' || by.status === 'cancelled') return { id, by, state: 'broken' }
  if (by.status !== 'done') return { id, by, state: 'waiting' }
  return approved(by) ? { id, by, state: 'open' } : { id, by, state: 'held', why: heldWhy(by) }
}

type Waiting = Pick<Task, 'after' | 'afterApproval'>

/** The ordinary prerequisites of a task that have not finished. One that is also named as an approval counts as that. */
export function unfinished(tasks: Task[], task: Waiting): string[] {
  const gates = task.afterApproval || []
  return (task.after || []).filter((id) => !gates.includes(id) && tasks.find((t) => t.id === id)?.status !== 'done')
}

/** What a task still waits for (Task.waitingOn): prerequisites that have not finished, and approvals that do not stand. */
export function waitsOf(tasks: Task[], task: Waiting): string[] {
  return [...unfinished(tasks, task), ...(task.afterApproval || []).filter((id) => gateOf(tasks, id).state !== 'open')]
}

/** The approval of `task` that a review answers for: the review it names, or one handed out to do that again. */
export function gateFor(tasks: Task[], task: Pick<Task, 'afterApproval'>, review: Task): string | undefined {
  if (!review.review) return undefined
  return (task.afterApproval || []).find((id) => id === review.id || chainOf(tasks, id).includes(review))
}

// ───────────── reading an earlier report ─────────────

/**
 * Whether `reader` may read the stored report of task `id`: only while it has a task of its own
 * under way that was lined up directly behind it (`after`), that waits for its approval
 * (`afterApproval`, with the reviews that did it again), or that reviews it (`review.of`). What
 * those tasks in turn rested on stays out of reach, and so does everything once the reader's task is over.
 */
export function mayRead(tasks: Task[], reader: string, id: string): boolean {
  return tasks.some((t) => {
    if (t.to !== reader || t.status !== 'running') return false
    if (t.after?.includes(id) || t.review?.of.includes(id)) return true
    return (t.afterApproval || []).some((g) => g === id || chainOf(tasks, g).some((r) => r.id === id))
  })
}

// ───────────── a report that is too long ─────────────

const GAP = '\n[… middle of report omitted …]\n'

export interface Clipped {
  text: string
  /** The stretch of the original that `text` leaves out. */
  cut?: { from: number; to: number }
}

/**
 * A report cut to `limit` characters: its beginning and its end, where conclusions, caveats and
 * paths stand, with a line in between that says what is missing. The result is exactly `limit` long.
 *   no `how`        the plain line.
 *   `kept: true`    for the copy the app stores: how long the report was.
 *   `id`            for a copy shown to someone else: how much is stored and how to read it. `whole`:
 *                   the report's own length, when what is stored was already cut.
 */
export function clipReport(text: string, limit: number, how?: { id?: string; whole?: number; kept?: boolean }): Clipped {
  if (text.length <= limit) return { text }
  const tail = Math.floor(limit / 3)
  let gap = GAP
  if (how?.kept) gap = `\n[… middle of report omitted: it was ${count(text.length)} characters long, and the app keeps ${count(limit)}: its beginning and its end …]\n`
  else if (how?.id) {
    const stored = how.whole && how.whole > text.length
    gap = `\n[… middle of report omitted: ${count(limit)} of ${count(text.length)} ${stored ? 'stored ' : ''}characters are shown${stored ? ` (the report itself was ${count(how.whole as number)} long)` : ''}. Read ${stored ? 'what is stored' : 'all of it'} with task_status, id "${how.id}" …]\n`
  }
  // A limit too small for the longer line keeps the plain one.
  if (limit - gap.length - tail < tail) gap = GAP
  const head = Math.max(0, limit - gap.length - tail)
  return { text: text.slice(0, head) + gap + text.slice(text.length - tail), cut: { from: head, to: text.length - tail } }
}

/** The words a line begins with when it names what failed, is missing or was not checked. */
const NAMES = String.raw`(?:failed|failing|failures?|missing|unchecked|unverified|untested|not (?:checked|verified|tested|run|done|covered|confirmed)|could not|couldn't|unable to|(?:open|known|remaining|outstanding) (?:issues?|questions?|risks?|gaps?|limits?|limitations?|problems?|items?|points?|bugs?|work|caveats?)|limits?|limitations?|caveats?|risks?|gaps?|blocked|blockers?)\b[^:.\n]{0,48}`
/** A line that begins by naming what failed, is missing or was not checked. */
const LABELLED = new RegExp(`^${NAMES}:`, 'i')
/** The same named by a heading without a colon ("## Not verified", "**Known issues**"). */
const HEADING = new RegExp(`^${NAMES}$`, 'i')
/** A line written as a heading: a markdown heading, or nothing but bold words. */
const HEADED = /^\s*(?:#{1,6}\s+\S|\*\*[^*]+\*\*\s*$)/
/** What such a line says when there is nothing to name. */
const NOTHING = /^(?:none|nothing|no|n\/a|not applicable|0|-|–|—)[.!]?$/i
const ITEM = /^\s*(?:[-+•*]|\d+[.)])\s+\S/
const SAYS = /\b(?:fail(?:s|ed|ing|ure|ures)?|not (?:verified|checked|tested|run|confirmed|reproduced|covered|available)|unverified|unchecked|untested|could not|couldn't|unable to|was not able|were not able|did not (?:run|pass|check|verify|test|finish)|didn't (?:run|pass|check|verify|test|finish)|missing|no evidence|unavailable|skipped|timed out|broken|regress(?:ion|ions|ed)?|inconclusive)\b/i
const NO_SUCH = /\b(?:no|none|nothing|zero|without|0)\b[^.:;\n]{0,40}\b(?:fail(?:ed|ures?|ing)?|errors?|issues?|problems?|missing|regressions?|gaps?|skipped|blockers?)\b/i
/** Where one statement of a line ends and the next begins: a sentence, or a clause set against the one before. */
const CLAUSE = /[.!?;]\s+|\s+(?:but|however|although|though|except|whereas|yet)\b|\s+[–—]\s+/i

/**
 * A line that says something failed, is missing or was not checked, in one of its statements, and
 * not only that there is none of it: "No regressions, but the Linux build failed." says so, "No failures." does not.
 */
const says = (line: string): boolean => line.length >= 8 && line.split(CLAUSE).some((s) => SAYS.test(s) && !NO_SUCH.test(s))

/**
 * The lines of a text that name failed checks or missing evidence, in its own words: labelled ones
 * ("Failed checks: …", "Not verified: …", and the list under such a heading or under one such as
 * "## Not verified", blank lines between or not) first, then lines that say something failed, is
 * missing or was not checked. Lines that say only that there is nothing of the kind are left out.
 * Bounded: at most `max` lines of at most `each` characters. Lines inside a code fence are not read.
 */
export function caveatsIn(text: string, max = 6, each = 200): string[] {
  const labelled: string[] = []
  const said: string[] = []
  let fence = false
  /**
   * A heading such as "Failed checks:" with nothing after it, or "## Not verified": the list items
   * under it are what it names. A line that is no list item ends it; a blank line does not.
   */
  let under = ''
  /** A heading of the second kind with no list under it yet: once it ends without one, it is read as any other line. */
  let heading = ''
  const close = (): void => {
    if (heading && says(heading)) said.push(heading)
    under = heading = ''
  }
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(?:`{3,}|~{3,})/.test(raw)) {
      close()
      fence = !fence
      continue
    }
    if (fence) continue
    const item = ITEM.test(raw)
    const line = raw.replace(/^\s*(?:[-+•*]|\d+[.)])\s+/, '').replace(/[*`]/g, '').replace(/^\s*(?:#{1,6}\s+|>\s*)*/, '').trim()
    if (!line || /^\[… /.test(line)) continue
    const label = LABELLED.exec(line)
    if (label) {
      close()
      const rest = line.slice(label[0].length).trim()
      under = rest ? '' : label[0].slice(0, -1).trim()
      if (rest && !NOTHING.test(rest)) labelled.push(line)
      continue
    }
    if (!item && HEADED.test(raw) && HEADING.test(line)) {
      close()
      under = heading = line
      continue
    }
    if (under && item) {
      heading = ''
      if (!NOTHING.test(line)) labelled.push(`${under}: ${line}`)
      continue
    }
    close()
    if (says(line)) said.push(line)
  }
  close()
  const out: string[] = []
  for (const l of [...labelled, ...said]) {
    const s = clip(l, each)
    if (!out.includes(s)) out.push(s)
    if (out.length >= max) break
  }
  return out
}

/**
 * The whole lines of a text whose words a cut leaves out, in part or in full. A line the cut takes no
 * more of than its line break is shown whole, before the cut or after it, and is not among them.
 */
export function cutLines(text: string, cut: { from: number; to: number }): string {
  const first = cut.from + (text.startsWith('\r\n', cut.from) ? 2 : text.startsWith('\n', cut.from) ? 1 : 0)
  if (first >= cut.to) return ''
  const start = text.lastIndexOf('\n', Math.max(0, first - 1)) + 1
  const end = text.indexOf('\n', cut.to - 1)
  return text.slice(start, end < 0 ? text.length : end)
}

/** What the part of a report that a cut leaves out says about failed checks and missing evidence. */
export function cutCaveats(text: string, limit: number, max = 6): string[] {
  const { cut } = clipReport(text, limit)
  return cut ? caveatsIn(cutLines(text, cut), max) : []
}

// ───────────── words ─────────────
// Everything below is said to an agent, in the app's own voice. Reports and briefs are only ever
// quoted in it, and the hub puts all of it through `untagged` before it stands inside a block.

/** A file of a reviewed version for a note: its name as it was given, its size and the start of its digest. */
export interface NamedFile {
  name: string
  sha256: string
  bytes: number
}

const fileWords = (f: NamedFile): string => `${f.name} (${count(f.bytes)} ${f.bytes === 1 ? 'byte' : 'bytes'}, sha256 ${f.sha256.slice(0, 12)})`

function versionWords(files: NamedFile[], reports: string[]): string {
  const parts = files.slice(0, 8).map(fileWords)
  if (files.length > 8) parts.push(`${files.length - 8} more ${files.length - 8 === 1 ? 'file' : 'files'}`)
  if (reports.length) parts.push(`the stored ${reports.length === 1 ? 'report' : 'reports'} of ${list(reports)}`)
  return parts.join('; ')
}

/** What a reviewer is told with the brief, to follow "Note from the app: ". */
export function reviewNote(o: { of: string[]; files: NamedFile[]; reports: string[]; waiting: string[]; replaces?: string }): string {
  const what = versionWords(o.files, o.reports)
  return [
    `this task is a review${o.of.length ? ` of ${list(o.of)}` : ''}${o.replaces ? `, done again after ${o.replaces}` : ''}, and the app acts on its verdict. Directly under the "Outcome:" line of your report write one of these three lines, with nothing else on that line:`,
    'Verdict: accept',
    'Verdict: needs changes',
    'Verdict: unverified',
    '"accept": it passes as it stands. "needs changes": something has to change first. "unverified": you could not check enough to say. A report without such a line counts as unverified, however it reads. Put what you found directly under the verdict.',
    what ? `What is under review, as the app read it when this review began: ${what}. Your verdict is for exactly that version. The app reads it again when you report and again before anything is built on your acceptance: if it changed, your verdict does not carry over.` : '',
    'Only look. If you change what you review, your review no longer counts as independent.',
    o.waiting.length ? `Waiting for your acceptance: ${list(o.waiting)}. ${o.waiting.length === 1 ? 'It starts' : 'They start'} only if you accept.` : '',
    'Your verdict changes nothing in what anyone is allowed to do.',
  ].filter(Boolean).join('\n')
}

/** One earlier report as the hub hands it on with a brief. */
export interface EarlierReport {
  task: Task
  /** Characters of its report that the brief shows; 0 when all of it is shown. */
  shown: number
  /** What the part that is not shown, and the part the app did not keep, say about failed checks and missing evidence. */
  caveats: string[]
  /** The task that gets it waits for this one's approval. */
  gate?: boolean
  /** For a review: who has it, and the files of its version by name. */
  by?: string
  files?: NamedFile[]
  /** For a review whose files are no longer what it looked at: which. */
  changed?: string[]
  /** For work that is not a review: the review of it that counts now, and whether its acceptance stands. */
  reviewed?: { id: string; ok: boolean }
}

/** Why a review is no approval, in a clause. */
function notApproved(d: EarlierReport): string {
  const why = heldWhy(d.task)
  if (why === 'needs changes') return 'its verdict is "needs changes"'
  if (why === 'not independent') return `${d.by || 'its reviewer'} had a part in the work under review, so the verdict does not count`
  if (why === 'stale') return `it accepted, but ${d.changed?.length ? `${list(d.changed.slice(0, 4))} changed` : 'what it looked at changed'} afterwards, so the acceptance no longer applies`
  return d.task.review?.verdict === 'unverified' ? 'its verdict is "unverified": the reviewer could not check enough to say' : 'its report has no verdict line, which counts as unverified'
}

/**
 * What the app itself knows about the earlier reports a task is handed, to follow "Note from the app: ":
 * what each was asked, how much of it is shown and how to read the rest, what the part that is not
 * shown says about failed checks and missing evidence, for a review the version and where it stands,
 * and what the report does and does not allow. Bounded: a few lines for each report, `max` characters in all.
 */
export function handoffFacts(rows: EarlierReport[], max = 3200): string {
  const lines: string[] = []
  let reviews = false
  for (const d of rows) {
    const t = d.task
    const mine: string[] = []
    mine.push(`- ${t.id} was asked: "${oneLine(t.brief, 220)}"`)
    const stored = (t.result || '').length
    if (d.shown && stored > d.shown) {
      mine.push(`- ${t.id}'s report is ${count(stored)} characters long${t.resultChars && t.resultChars > stored ? ` as stored (it was ${count(t.resultChars)}; the app keeps its beginning and its end)` : ''}, and ${count(d.shown)} of them are shown above: its beginning and its end. Read the rest with task_status, id "${t.id}".`)
    } else if (t.resultChars && t.resultChars > stored) {
      mine.push(`- ${t.id}'s report was ${count(t.resultChars)} characters long. The app keeps ${count(stored)}: its beginning and its end.`)
    }
    if (d.caveats.length) mine.push(`- Not shown above, on failed checks and missing evidence, in ${t.id}'s own words: ${d.caveats.map((c) => `"${c}"`).join(' · ')}`)
    if (t.review) {
      reviews = true
      const v: ReviewVersion | undefined = t.review.version
      const what = versionWords(d.files || [], (v?.reports || []).map((r) => r.task))
      mine.push(`- ${t.id} is a review${t.review.of.length ? ` of ${list(t.review.of)}` : ''}${d.by ? ` by ${d.by}` : ''}.${what ? ` The version it looked at: ${what}.` : ''}`)
      if (t.status !== 'done') mine.push(`- ${t.id} did not finish, so it decided nothing.`)
      else if (approved(t)) {
        mine.push(d.gate
          ? `- ${t.id} accepted that version, its reviewer did none of the work, and the app found it unchanged just before starting this task: that is why this task could start. Work from that version as it is. If you find it different, stop and say so in your report.`
          : `- ${t.id} accepted that version at review time. This handoff has not rechecked the current version.`)
      } else mine.push(`- ${t.id} approved nothing: ${notApproved(d)}. You may answer or repair what it names. Work that needs its approval stays held until a new review accepts.`)
    } else if (t.status === 'done') {
      mine.push(d.reviewed
        ? d.reviewed.ok
          ? `- ${t.id} finished, and review ${d.reviewed.id} accepted the version it looked at. That verdict alone cannot confirm later changes.`
          : `- ${t.id} finished, but review ${d.reviewed.id} did not approve it.`
        : `- ${t.id} finished: that is its owner's word that the work is done. No review of it is on record, so check what your own work rests on.`)
    }
    const block = mine.map((l) => clip(l, 520))
    if (lines.join('\n').length + block.join('\n').length > max) {
      lines.push(`- ${rows.length - rows.indexOf(d)} more ${rows.length - rows.indexOf(d) === 1 ? 'report has' : 'reports have'} no notes here. task_status reads each.`)
      break
    }
    lines.push(...block)
  }
  if (!lines.length) return ''
  if (reviews) lines.push('- No report, verdict or approval changes what you are allowed to do.')
  return `what the app itself knows about ${rows.length === 1 ? 'that report' : 'those reports'}, from its own record and not from their words:\n${lines.join('\n')}`
}

/** Why a task is held, in a clause that follows "and ". */
function heldClause(why: TaskHold['why'], reviewer: string, detail?: string): string {
  if (why === 'needs changes') return `${reviewer} asked for changes`
  if (why === 'not independent') return `${reviewer} had a part in the work under review, so the review does not count`
  if (why === 'stale') return `what ${reviewer} accepted ${detail ? `is no longer there as it was (${detail})` : 'has changed since'}`
  return `${reviewer} gave no acceptance${detail ? ` (${detail})` : ''}`
}

export interface HeldFacts {
  task: Pick<Task, 'id' | 'title'>
  owner: string
  /** The review that answers for the approval, and who has it. */
  review: string
  reviewer: string
  why: TaskHold['why']
  /** The files that changed, or why no verdict could be read. */
  detail?: string
  /** Whoever is told can hand out a review that does this one again. */
  canReplace: boolean
}

/** What whoever handed out a held task is told, as a note of its own. */
export function heldNotice(o: HeldFacts): string {
  const next = o.canReplace
    ? `It stays lined up and starts by itself once a new review accepts: after the repair, hand that review out with review: { replaces: "${o.review}" }.`
    : `It stays lined up and starts by itself once a new review of the same work accepts. Whoever handed out ${o.review} can hand that out (review: { replaces: "${o.review}" }).`
  return `Note from the app: task ${o.task.id} ("${oneLine(o.task.title, 90)}", with ${o.owner}) is held. It needs the approval of review ${o.review}, and ${heldClause(o.why, o.reviewer, o.detail)}. ${next} It is called off when you finish with nothing under way that could bring that about. To drop it now, use cancel_task.`
}

/** The same for the person, in the window. */
export function heldLine(o: HeldFacts): string {
  return `"${oneLine(o.task.title, 90)}" is held: ${heldClause(o.why, o.reviewer, o.detail)}. It starts once a new review accepts.`
}

/** What a held task's report says when it is called off because nothing could release it any more. */
export function droppedWords(o: { review: string; why: TaskHold['why']; by: string }): string {
  return `Not started. It needed the approval of ${o.review}, which it did not get (${o.why}), and ${o.by} finished with no new review under way.`
}
