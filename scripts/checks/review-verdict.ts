// Reviews: a task handed out as a review, the one closed line its report decides with, and what the
// evidence then says of it. That a review finished and that it accepted the work are two facts. Only
// an acceptance that stands (finished, "Verdict: accept", by someone who did none of the work, on the
// version that is still there) is shown as one, kept as proof or built on. Needs no hub: pure
// functions, and a tracer on a folder of its own.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { reportDigests } from '../../src/main/review-version'
import { Tracer, type TraceHost } from '../../src/main/trace'
import { incompleteReport, reportLines, saysDone } from '../../src/shared/outcome'
import { approves, readVerdict, reviewFindings, reviewStanding, reviewVerdict, standingLine, STANDING, type ReviewStanding } from '../../src/shared/review-verdict'
import { GOAL_UNCHECKED, doubtsOf, evidenceLine, evidenceOf, factsOf, goalEvidence, replyBound, traceReview, type Evidence, type ReviewNow, type TraceRecord } from '../../src/shared/trace'
import type { Account, Chat, Item, Task } from '../../src/shared/types'

/**
 * The twelve reports of the first investigation (work/2026-12-29_code-map/crosscheck-evidence.mjs),
 * each with what its reviewer meant. Read by keyword under the title "Review the final cut", seven of
 * the ten rejections came back as approvals, and all twelve showed "Outcome: done" as their verdict.
 */
const CASES: [label: string, report: string, accepts: boolean][] = [
  ['reject', 'Outcome: done\nReject this cut. The soundtrack is silent. Do not publish.', false],
  ['one gap', 'Outcome: done\nOne gap: the audio is missing.', false],
  ['approved', 'Outcome: done\nApproved. I checked the final cut.', true],
  ['no issues', 'Outcome: done\nNo issues found.', true],
  ['rejected, one word', 'Outcome: done\nRejected.', false],
  ['not approved', 'Outcome: done\nNot approved. The ending is too slow and the logo is cut off.', false],
  ['do not ship', 'Outcome: done\nDo not ship this. Audio is out of sync from 0:12.', false],
  ['blocker', 'Outcome: done\nBlocker: the soundtrack is silent.', false],
  ['needs rework', 'Outcome: done\nNeeds rework before release. Captions overlap the speaker.', false],
  ['request changes', 'Outcome: done\nRequest changes. The handler crashes on empty input.', false],
  ['fails to', 'Outcome: done\nThe cut fails to match the brief.', false],
  ['wrong', 'Outcome: done\nThe colour grade is wrong in scene 2.', false],
]

const NAMES: Record<string, string> = { lead: 'Main', rev: 'Rev', ada: 'Ada', ed: 'Ed' }
const nameOf = (id: string): string => NAMES[id] || id
const START: TraceRecord = { t: 'turn-start', ts: 100, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' }
const END: TraceRecord = { t: 'turn-end', ts: 900, agent: 'lead', item: 'end', status: 'done' }
const edit = (ts: number, agent: string, file: string): TraceRecord => ({ t: 'tool', ts, agent, id: `w${ts}`, name: 'Edit', input: file, ok: true, paths: [file] })

/** A task whose title reads like a review and that was never handed out as one: how every review looked before there was a role. */
const titled = (result: string, title = 'Review the final cut'): Evidence =>
  evidenceOf([START, { t: 'task', ts: 150, id: 't1', from: 'lead', to: 'rev', title, status: 'running' }, { t: 'task', ts: 200, id: 't1', from: 'lead', to: 'rev', title, status: 'done', result }, END], 100, 900, nameOf)

/** What the hub settles on a review when it ends: the verdict its report gives (none reads as unverified), and that its reviewer did none of the work. */
const settled = (report: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ verdict: reviewVerdict(report) ?? 'unverified', independent: true, ...more })

interface Staged {
  /** More of the role, as it was handed out (files, replaces). */
  role?: Record<string, unknown>
  /** What the hub settled differently (stale, independent). */
  hub?: Record<string, unknown>
  status?: 'done' | 'failed'
  reviewer?: string
  /** Steps while the reviewed task ran, and records after the review ended. */
  before?: TraceRecord[]
  after?: TraceRecord[]
  /** The reviews as whoever reads the evidence knows them now. */
  reviews?: Map<string, ReviewNow>
}

/** Ada's task t0 and Rev's review of it, t1, handed out as a review under a title that says nothing: the rows the tracer writes. */
function rows(report: string, o: Staged = {}): TraceRecord[] {
  const role = { of: ['t0'], ...o.role }
  const to = o.reviewer || 'rev'
  const title = 'Look at the final cut'
  return [
    START,
    { t: 'task', ts: 110, id: 't0', from: 'lead', to: 'ada', title: 'Cut the trailer', status: 'running' },
    ...(o.before || []),
    { t: 'task', ts: 140, id: 't0', from: 'lead', to: 'ada', title: 'Cut the trailer', status: 'done', result: 'Outcome: done\nSaved trailer.mp4.' },
    { t: 'task', ts: 150, id: 't1', from: 'lead', to, title, status: 'running', review: traceReview(role) },
    // The row keeps 1,600 characters of the report; what the review found is taken from all of it.
    { t: 'task', ts: 200, id: 't1', from: 'lead', to, title, status: o.status || 'done', result: report.slice(0, 1600), review: traceReview({ ...role, ...settled(report, o.hub) }, report) },
    ...(o.after || []),
    END,
  ]
}
const staged = (report: string, o: Staged = {}): Evidence => evidenceOf(rows(report, o), 100, 900, nameOf, undefined, { reviews: o.reviews })

/** Evidence-level candidates only. The Hub also checks task ownership and the live version. */
const confirmed = (e: Evidence): boolean => !e.uncertain.length && !e.passed.length && !!e.reviewed.filter((x) => !x.earlier).at(-1)?.ok
const hasApproval = (e: Evidence): boolean => !e.uncertain.length && e.reviewed.some((x) => x.ok && !x.earlier)
const stands = (e: Evidence): string => e.reviewed.map((r) => `${r.standing}:${r.ok}`).join('|')

export default async function reviewVerdicts(c: Ctx): Promise<void> {
  const { check, same } = c

  // ----- the verdict line -----
  const read = (reports: string[]): (string | null)[] => reports.map((r) => reviewVerdict(r) ?? null)
  same('accept is read from a line of its own, however it is dressed', read([
    'Outcome: done\nVerdict: accept',
    'Outcome: done\r\nVerdict: accept\r\nBoth cues match.',
    '**Verdict:** accept',
    '## Verdict: Accept.',
    '- Verdict: accept',
    '* Verdict: accept',
    'VERDICT - ACCEPT',
    'Verdict: `accept`',
    '_Verdict_: accept',
    'Verdict — accept!',
    'Looked at both files.\n\nVerdict: accept',
    'Verdict: accept\nBoth cues match.\n\nVerdict: accept',
  ]), Array(12).fill('accept'))
  same('the two verdicts that cost no trust may carry their reason on the line', read([
    'Verdict: needs changes',
    'Verdict: Needs changes.',
    'Verdict: needs-changes',
    'Verdict: needs changes: the sound is missing',
    'Verdict: needs changes (sound missing)',
    'Verdict: needs changes - the sound is missing',
    'Verdict: unverified',
    'Verdict: unverified, the recording was unavailable',
    'Verdict: Unverified. I could not open the file.',
  ]), ['needs changes', 'needs changes', 'needs changes', 'needs changes', 'needs changes', 'needs changes', 'unverified', 'unverified', 'unverified'])
  same('anything else is no verdict, and no verdict is never an acceptance', read([
    'Outcome: done\nApproved. I checked the final cut.',
    'Outcome: done\nLooks good to me, ship it.',
    'Verdict: accept, but the sound is missing',
    'Verdict: accept | needs changes | unverified',
    'Verdict: accepted',
    'Verdict: approve',
    'Verdict: accept with changes',
    'Verdict: not accept',
    'Verdict: reject',
    'Verdict:',
    'The verdict: accept',
    'My verdict is accept.',
    '> Verdict: accept',
    'The draft said:\n\n```\nVerdict: accept\n```',
    'Verdict: accept\nVerdict: needs changes',
    'Verdict: accept\n\nOn reflection:\nVerdict: unverified',
    'Verdict: needs changes or accept',
  ]), Array(17).fill(null))
  same('why none was read is said, for whoever has to ask the reviewer again', [
    readVerdict('Outcome: done\nLooks fine to me.').why,
    readVerdict('Verdict: accept, but the sound is missing').why,
    readVerdict('Verdict:').why,
    readVerdict('Verdict: accept\nVerdict: needs changes').why,
    readVerdict('Verdict: accept').why,
  ], [
    'The report has no line "Verdict: accept", "Verdict: needs changes" or "Verdict: unverified".',
    'Its verdict line says "accept, but the sound is missing", which is none of accept, needs changes or unverified.',
    'Its verdict line is empty.',
    'It gives more than one verdict: accept and needs changes.',
    undefined,
  ])
  same('what a review found is taken from next to its verdict line', [
    reviewFindings('Outcome: done\nVerdict: needs changes\nThe last bell is missing.'),
    reviewFindings('Outcome: done\nThe soundtrack is silent from 0:12.\nVerdict: needs changes'),
    reviewFindings('Outcome: done\nVerdict: needs changes: the sound is missing'),
    reviewFindings('Outcome: done\nVerdict: needs changes (sound missing)\nSee 0:12.'),
    reviewFindings('Outcome: done\nReject this cut.'),
    reviewFindings('Outcome: done\nVerdict: accept'),
    reviewFindings('Outcome: done\nVerdict: needs changes\nThe sound is missing.\n\nNote from the app: this work is on branch `task/t4`. Nothing is added yet.'),
  ], ['The last bell is missing.', 'The soundtrack is silent from 0:12.', 'the sound is missing', 'sound missing\nSee 0:12.', 'Reject this cut.', '', 'The sound is missing.'])
  check('and is bounded, ending where a sentence does', reviewFindings(`Verdict: needs changes\n${'The first reel is fine. '.repeat(80)}`).length <= 600 && reviewFindings(`Verdict: needs changes\n${'The first reel is fine. '.repeat(80)}`).endsWith('fine.…'))

  // ----- where a review stands -----
  const st = (done: boolean, verdict?: string, independent?: boolean, stale?: boolean): ReviewStanding => reviewStanding({ done, verdict, independent, stale })
  same('accepted takes all four: finished, "accept", someone who did none of the work, the version that is still there', [
    st(true, 'accept', true), st(true, 'accept', true, true), st(true, 'accept', false), st(true, 'accept'), st(false, 'accept', true),
    st(true, 'needs changes', true), st(true, 'unverified', true), st(true, undefined, true), st(true, 'approved', true), st(true, 'needs changes', false, true),
  ], ['accepted', 'stale', 'not independent', 'not independent', 'unverified', 'needs changes', 'unverified', 'unverified', 'unverified', 'needs changes'])
  check('and nothing else approves', approves({ done: true, verdict: 'accept', independent: true }) && ![{ done: false, verdict: 'accept', independent: true }, { done: true, verdict: 'accept' }, { done: true, verdict: 'accept', independent: true, stale: true }, { done: true, independent: true }, { done: true, verdict: 'needs changes', independent: true }].some(approves))
  same('a standing in a line a person can act on', (['accepted', 'needs changes', 'unverified', 'stale', 'not independent'] as const).map((s) => `${STANDING[s].tone}: ${standingLine('Rev', s)}`), ['ok: Accepted by Rev', 'bad: Rev asked for changes', "warn: Rev's review gave no verdict", 'warn: Changed after Rev accepted it', "warn: Rev's review was not independent"])

  // ----- the twelve reports that were misread -----
  const old = CASES.map(([, report]) => titled(report))
  same('under a title that only reads like a review, all twelve are listed and none is an approval',
    old.map((e) => e.reviewed.map((r) => `${r.by}:${r.ok}:${r.standing}:${!!r.unnamed}:${r.task ?? '-'}`).join('|')), CASES.map(() => 'Rev:false:unverified:true:-'))
  same('none of them proves a reply or earns a skill its credit', old.map((e) => [confirmed(e), hasApproval(e)]), CASES.map(() => [false, false]))
  check('each row says what the report said, never "Outcome: done"', old.every((e) => e.reviewed[0].verdict.startsWith('No verdict') && !/outcome/i.test(e.reviewed[0].verdict)) && old[0].reviewed[0].findings === 'Reject this cut. The soundtrack is silent. Do not publish.' && old[0].reviewed[0].verdict === 'No verdict. Reject this cut. The soundtrack is silent. Do not publish.', JSON.stringify(old[0].reviewed))
  same('a gap such a report names is still counted against the work', old[1].uncertain, [{ what: "Rev's review named a gap", detail: 'the audio is missing' }])
  same('none of them is named as a review in the summary', old.map(evidenceLine).filter((l) => /accepted|reviewed|changes requested/.test(l)), [])

  const silent = CASES.map(([, report]) => staged(report))
  same('handed out as a review, a report without the verdict line settles nothing, whatever it says',
    silent.map((e) => e.reviewed.map((r) => `${r.task}:${r.by}:${r.standing}:${r.ok}:${r.label}`).join('|')), CASES.map(() => 't1:Rev:unverified:false:No verdict'))
  check('and that is said under "Not verified", in the reviewer\'s own words', silent.every((e) => e.uncertain.some((u) => u.what === "Rev's review gave no verdict")) && silent[0].uncertain[0].detail === 'Reject this cut. The soundtrack is silent. Do not publish.' && doubtsOf(silent[0])[0].text === "Rev's review gave no verdict: Reject this cut. The soundtrack is silent. Do not publish", JSON.stringify(silent[0].uncertain))
  same('so none of the twelve proves anything that way either', silent.map((e) => [confirmed(e), hasApproval(e)]), CASES.map(() => [false, false]))

  const lined = (report: string, accepts: boolean): string => report.replace('Outcome: done\n', `Outcome: done\nVerdict: ${accepts ? 'accept' : 'needs changes'}\n`)
  const now = CASES.map(([, report, accepts]) => staged(lined(report, accepts)))
  same('with the verdict line, each of the twelve stands as its reviewer decided', now.map(stands), CASES.map(([, , accepts]) => (accepts ? 'accepted:true' : 'needs changes:false')))
  same('only the two acceptances prove the reply or earn a skill its credit', now.map((e) => [confirmed(e), hasApproval(e)]), CASES.map(([, , accepts]) => [accepts, accepts]))
  same('a rejection is said first, an acceptance by name', now.map(evidenceLine), CASES.map(([, , accepts]) => (accepts ? 'accepted by Rev' : 'changes requested by Rev')))
  same('a rejection is a fact against the work, in red', factsOf(now[0]), [{ tone: 'bad', text: 'changes requested by Rev' }])
  same('what the reviewer objected to reaches the doubts whole, with whose review it was',
    now.filter((_, i) => !CASES[i][2]).map((e) => doubtsOf(e)), CASES.filter((x) => !x[2]).map(([, report]) => [{ kind: 'gap', by: 'Rev', text: report.slice('Outcome: done\n'.length).replace(/\.$/, '') }]))
  same('the review row carries its task, what it was a review of, and where it stands',
    now[0].reviewed.map((r) => [r.task, r.by, r.what, r.scope, r.label, r.verdict, r.findings]),
    [['t1', 'Rev', 'Look at the final cut', 'Cut the trailer', 'Needs changes', 'Needs changes. Reject this cut. The soundtrack is silent. Do not publish.', 'Reject this cut. The soundtrack is silent. Do not publish.']])

  // The four rows of the first report: approved, rejected, "One gap", and an ordinary build task.
  const build = titled('Outcome: done\nImplemented the verification email and its template.', 'Implement the verification email')
  check('an ordinary build task whose title reads like a review approves nothing', build.reviewed.length === 1 && build.reviewed.every((r) => !r.ok && r.unnamed) && !confirmed(build) && !hasApproval(build) && !/accepted/.test(evidenceLine(build)), JSON.stringify(build.reviewed))
  same('a task that is no review is not listed as one', titled(CASES[0][1], 'Cut the trailer').reviewed, [])

  // ----- finished is not accepted -----
  const ACCEPT = 'Outcome: done\nVerdict: accept\nBoth cues match the transcript.'
  const REJECT = 'Outcome: done\nVerdict: needs changes\nThe last bell is missing.'
  const failedReview = staged('Only the first cue was checked.\nOutcome: partial\nVerdict: accept', { status: 'failed' })
  check('a review that did not finish concluded nothing, even with "Verdict: accept" in its report',
    stands(failedReview) === 'unverified:false' && failedReview.reviewed[0].label === 'Did not finish' && failedReview.reviewed[0].why === 'The review did not finish.' && failedReview.uncertain.some((u) => u.what === '"Look at the final cut" did not finish (Rev)') && !confirmed(failedReview) && !hasApproval(failedReview), JSON.stringify([failedReview.reviewed, failedReview.uncertain]))
  const cannot = staged('Outcome: done\nVerdict: unverified\nThe recording was unavailable.')
  same('"Verdict: unverified" is the reviewer saying it could not tell, in its words', [stands(cannot), cannot.reviewed[0].label, cannot.uncertain], ['unverified:false', 'Could not verify', [{ what: 'Rev could not verify the work', detail: 'The recording was unavailable.' }]])
  same('a reason given on the verdict line itself is what the review found', staged('Outcome: done\nVerdict: needs changes: the sound is missing').uncertain, [{ what: 'Rev asked for changes', detail: 'the sound is missing' }])
  const running = evidenceOf(rows(ACCEPT).filter((r) => !(r.t === 'task' && r.id === 't1' && r.status === 'done')), 100, 900, nameOf)
  same('a review that is still under way is neither listed nor held against the work', [running.reviewed, running.uncertain], [[], []])
  const caveat = staged('Outcome: done\nVerdict: accept\nBoth cues match. One gap: nobody tested what happens when a payment arrives twice.')
  check('an acceptance does not close a gap its own report names', stands(caveat) === 'accepted:true' && caveat.uncertain.length === 1 && caveat.uncertain[0].what === "Rev's review named a gap" && /arrives twice/.test(caveat.uncertain[0].detail || '') && !confirmed(caveat) && evidenceLine(caveat) === '1 thing not verified · accepted by Rev', `${evidenceLine(caveat)} | ${JSON.stringify(caveat.uncertain)}`)

  // ----- an acceptance of a version that is no longer there -----
  const flagged = staged(ACCEPT, { hub: { stale: true } })
  same('the hub found the work changed: the acceptance no longer stands', [stands(flagged), flagged.uncertain, confirmed(flagged), evidenceLine(flagged)],
    ['stale:false', [{ what: 'Changed after Rev accepted it', detail: 'The work is no longer the version that was reviewed, and it was not reviewed again.' }], false, '1 thing not verified'])
  const live = staged(ACCEPT, { reviews: new Map([['t1', { done: true, verdict: 'accept', independent: true, stale: true, changed: 'D:\\work\\trailer.mp4' }]]) })
  same('what is known now counts, whatever the row said when it was written', [stands(live), live.reviewed[0].why, doubtsOf(live)],
    ['stale:false', 'trailer.mp4 is no longer the version that was reviewed, and it was not reviewed again.', [{ kind: 'gap', text: 'Changed after Rev accepted it: trailer.mp4 is no longer the version that was reviewed, and it was not reviewed again' }]])
  const named = { files: ['cut/trailer.srt'] }
  same('a file step on a reviewed file after the review took its version makes it stale; another file, or an earlier step, does not', [
    stands(staged(ACCEPT, { role: named, after: [edit(300, 'ada', 'D:\\work\\cut\\trailer.srt')] })),
    stands(staged(ACCEPT, { role: named, after: [edit(300, 'ada', 'cut/notes.md')] })),
    stands(staged(ACCEPT, { role: named, before: [edit(120, 'ada', 'cut/trailer.srt')] })),
  ], ['stale:false', 'accepted:true', 'accepted:true'])
  same('a review of a task, with no file named, is of what that task wrote', [
    stands(staged(ACCEPT, { before: [edit(120, 'ada', 'cut/trailer.srt')], after: [edit(300, 'ada', 'cut/trailer.srt')] })),
    stands(staged(ACCEPT, { before: [edit(120, 'ada', 'cut/trailer.srt')], after: [edit(300, 'ed', 'docs/other.md')] })),
  ], ['stale:false', 'accepted:true'])

  // ----- a review by someone who did the work -----
  const own = staged(ACCEPT, { reviewer: 'ada' })
  const wrote = staged(ACCEPT, { role: named, before: [edit(120, 'rev', 'cut/trailer.srt')] })
  const fixed = staged(ACCEPT, { before: [edit(120, 'ada', 'cut/trailer.srt')], after: [edit(170, 'rev', 'cut/trailer.srt')] })
  same('nobody approves their own work: not by the hub\'s word, not without it, and not when the record shows a hand in it', [
    stands(staged(ACCEPT, { hub: { independent: false } })), stands(staged(ACCEPT, { hub: { independent: undefined } })), stands(own), stands(wrote), stands(fixed),
  ], Array(5).fill('not independent:false'))
  same('and the row says why', [own.reviewed[0].why, wrote.reviewed[0].why, fixed.reviewed[0].why, staged(ACCEPT, { hub: { independent: undefined } }).reviewed[0].why],
    ['Ada also has t0, which is under review.', 'Rev changed trailer.srt itself.', 'Rev changed trailer.srt itself.', 'Nothing on record shows that Rev did none of the work.'])
  check('a self-review proves nothing', !confirmed(own) && !hasApproval(own) && own.uncertain.some((u) => u.what === "Ada's review was not independent"))

  // ----- a review done again after a repair -----
  const again = (status: string, report?: string): TraceRecord[] => [
    { t: 'task', ts: 400, id: 't2', from: 'lead', to: 'rev', title: 'Look at the final cut again', status: 'running', review: traceReview({ of: ['t0'], replaces: 't1' }) },
    ...(report ? [{ t: 'task', ts: 500, id: 't2', from: 'lead', to: 'rev', title: 'Look at the final cut again', status, result: report, review: traceReview({ of: ['t0'], replaces: 't1', ...settled(report) }, report) } as TraceRecord] : []),
  ]
  const repaired = staged(REJECT, { after: again('done', 'Outcome: done\nVerdict: accept\nThe count now matches.') })
  same('a finished review that does an earlier one again settles it', repaired.reviewed.map((r) => `${r.task}:${r.standing}:${r.ok}:${!!r.earlier}`), ['t1:needs changes:false:true', 't2:accepted:true:false'])
  check('and the earlier rejection is history, not a doubt', !repaired.uncertain.length && confirmed(repaired) && evidenceLine(repaired) === 'accepted by Rev', `${evidenceLine(repaired)} | ${JSON.stringify(repaired.uncertain)}`)
  const pending = staged(REJECT, { after: again('running') })
  same('until the new review is in, the rejection stands', [pending.reviewed.map((r) => `${r.task}:${r.standing}:${!!r.earlier}`), pending.uncertain.map((u) => u.what)], [['t1:needs changes:false'], ['Rev asked for changes']])
  const twice = staged(REJECT, { after: again('done', 'Outcome: done\nVerdict: needs changes\nThe third bell is still missing.') })
  same('a second rejection replaces the first', [twice.reviewed.map((r) => `${r.task}:${r.standing}:${!!r.earlier}`), twice.uncertain], [['t1:needs changes:true', 't2:needs changes:false'], [{ what: 'Rev asked for changes', detail: 'The third bell is still missing.' }]])

  // ----- a rejection survives every shortening -----
  const long = `Outcome: done\nVerdict: needs changes\n${'The first reel is fine. '.repeat(120)}\nFailed checks: cue 27 is silent.\n${'The last reel is fine. '.repeat(120)}`
  const kept = traceReview({ of: ['t0'], verdict: 'needs changes', independent: true }, long)
  check('what a review found behind the 1,600th character of its report is kept with the review, bounded', long.indexOf('cue 27') > 1600 && !!kept?.gaps?.includes('Failed checks: cue 27 is silent.') && (kept?.findings || '').length <= 600 && JSON.stringify(kept).length < 3000, JSON.stringify(kept))
  const far = staged(long)
  check('and reaches "Not verified" in the reviewer\'s words', !far.reviewed[0].ok && far.uncertain.some((u) => u.what === 'Rev asked for changes') && far.uncertain.some((u) => u.what === "Rev's review named a gap" && u.detail === 'Failed checks: cue 27 is silent.'), JSON.stringify(far.uncertain))
  const cutByHub = traceReview({ of: ['t0'], verdict: 'unverified', independent: true }, 'Outcome: done\nSee the list in the middle.', { cut: ['Not verified: the 5.1 mix'], whole: false })
  same('what the hub itself did not keep of a report still names its gaps, and a cut report is not read for why it has no verdict', [cutByHub?.gaps, cutByHub?.why], [['Not verified: the 5.1 mix'], undefined])
  same('a secret in what a review found never reaches the trace', traceReview({ of: ['t0'], verdict: 'needs changes' }, 'Verdict: needs changes\nThe key is in the page: api_key=sk-live-AAAABBBBCCCCDDDDEEEE')?.findings, 'The key is in the page: api_key=[hidden]')
  same('a role that is not one is not kept', [traceReview(undefined), traceReview('review'), traceReview({ of: 't0', verdict: 'approved', independent: 'yes' })], [undefined, undefined, { of: [] }])

  // ----- a goal's check -----
  const goal = (source?: 'fresh' | 'self' | 'fallback' | 'demo'): Evidence => evidenceOf([
    { t: 'auto', ts: 5, agent: 'lead', of: 'goal', event: 'check', title: 'Check 1', text: 'No test run shown.', round: 1, goalSource: source },
    { t: 'auto', ts: 9, agent: 'lead', of: 'goal', event: 'met', title: 'Goal met', text: 'Tests pass.', round: 2, goalSource: source },
  ], 0, 10)
  same('only a fresh checker\'s "met" is somebody else\'s word: the lead\'s own, a fallback to it, a scripted one and a record that does not say are not',
    (['fresh', 'self', 'fallback', 'demo', undefined] as const).map((s) => [goal(s).passed.map((p) => p.what), goal(s).reviewed.filter((r) => !r.earlier).map((r) => `${r.what}:${r.ok}`), goal(s).uncertain.map((u) => u.what)]),
    [[['The goal was checked and is met'], ['Round 2:true'], []], ...Array(4).fill([[], [], [GOAL_UNCHECKED]])])
  same('and it is said as one thing not verified', [evidenceLine(goal('fallback')), doubtsOf(goal('fallback'))], ['1 thing not verified', [{ kind: 'gap', text: 'the goal was marked met without an independent check on record' }]])
  same('the goal\'s checker is told where the reviews stand, never their words', [goalEvidence(now[0]), goalEvidence(now[2]), goalEvidence(old[0])],
    ['0 files changed. No automated checks recorded. Reviews: 1 × needs changes. 1 review gaps recorded', '0 files changed. No automated checks recorded. Reviews: 1 × accepted', ''])

  // ----- work that waits for an acceptance -----
  const heldRow: TraceRecord = { t: 'task', ts: 210, id: 't3', from: 'lead', to: 'ed', title: 'Summarize the approved draft', status: 'queued', waitingOn: ['t1'], held: { by: 't1', why: 'needs changes' } }
  const held = evidenceOf([START, heldRow, END], 100, 900, nameOf)
  same('a task held back by a review is said, with why, and counted as work not finished', [held.uncertain, evidenceLine(held), doubtsOf(held)],
    [[{ what: '"Summarize the approved draft" is held until a review accepts the work (Ed)', detail: 'The review asked for changes.' }], '1 task not finished', [{ kind: 'unfinished', text: '“Summarize the approved draft” (Ed)' }]])
  same('once it starts, it is no longer', evidenceOf([START, heldRow, { ...heldRow, ts: 600, status: 'running', held: undefined, waitingOn: undefined }, END], 100, 900, nameOf).uncertain, [])

  // ----- the outcome line -----
  same('an outcome on the first line decides, as before', ['', '  ', 'Outcome: blocked\r\nAccess required', 'Outcome: partial\nTests failed', 'Outcome: done\nOutcome: blocked', 'Legacy report'].map(incompleteReport), [true, true, true, true, false, false])
  same('however it is dressed', ['Outcome: partial. Pages 1 to 10 are done, 11 to 14 are not.', '**Outcome: partial**', '## Outcome: blocked on a sign-in', '**Outcome:** partially done', 'Outcome: not finished', 'Outcome: done. Nothing is blocked.', 'All pages are fixed; partial tests were also run.', 'Outcome: complete'].map(incompleteReport), [true, true, true, true, true, false, false, false])
  same('a report that states no outcome at its start and closes on one is read by its last line', [
    'Only the first cue was checked.\nOutcome: partial',
    'Only the first cue was checked.\nOutcome: partial\nVerdict: accept',
    'Could not sign in.\n\n**Outcome:** blocked',
    'Checked both.\n## Outcome: partial',
    'Checked both.\nOutcome: partial\n\n',
    'Checked.\nOutcome: partial\n\nNote from the app: this work is on branch `task/t3`. Nothing is added to the project yet.',
    'Looked at it.\nOutcome: done',
    'Looked at it.\nOutcome: done\nVerdict: needs changes',
  ].map(incompleteReport), [true, true, true, true, true, true, false, false])
  same('a last line that is quoted, code, one of a list, or prose is somebody else\'s outcome or none', [
    'The draft says:\n> Outcome: partial',
    'Its report was:\n```\nOutcome: blocked\n```',
    'What the three reports said:\n- Outcome: done\n- Outcome: partial',
    'He wrote "Outcome: partial" at the end, wrongly.',
    'Both are in.\nThe outcome: partial coverage of the old pages.',
    'Outcome: done\nThe earlier report said:\nOutcome: partial',
  ].map(incompleteReport), [false, false, false, false, false, false])
  same('past its limit, only a first line that says done is done, as before', ['Outcome: done', '**Outcome: done.** All live.', 'Outcome: partial', 'Looked at it.\nOutcome: done', ''].map(saysDone), [true, true, false, false, false])
  same('quoted lines and code are told from the writer\'s own', reportLines('Mine.\n> Theirs.\n```\ncode\n```\nMine again.').map((l) => l.own), [true, false, false, false, false, true])

  // ----- whose work a stretch of the record is the evidence of -----
  type Row = Extract<TraceRecord, { t: 'task' }>
  const turn = (ts: number, agent: string, kind: 'user' | 'task' | 'team' | 'auto' | 'ask', more: { task?: string; cause?: string[] } = {}): TraceRecord => ({ t: 'turn-start', ts, agent, name: nameOf(agent), depth: agent === 'lead' ? 0 : 1, kind, permission: 'auto', provider: 'claude', ...more })
  const said = (ts: number, agent: string, item: string): TraceRecord => ({ t: 'turn-end', ts, agent, item, status: 'done' })
  const job = (ts: number, id: string, to: string, title: string, status: string, more: Partial<Row> = {}): Row => ({ t: 'task', ts, id, from: 'lead', to, title, status, ...more })
  const tests = (ts: number, agent: string, passed = true): TraceRecord => ({ t: 'tool', ts, agent, id: `r${ts}`, name: 'Bash', input: 'npx vitest run', ok: passed, command: 'npx vitest run', run: { what: 'Tests', passed, summary: passed ? '14 passed' : '2 failed' }, tail: passed ? undefined : '2 failed' })
  const verdictOn = (of: string[], report: string): Row['review'] => traceReview({ of, ...settled(report) }, report)
  const SUMMARY = 'Outcome: done\nSummary ready.'
  const passes = (e: Evidence): string[] => e.passed.map((p) => p.what)
  const doubts = (e: Evidence): string[] => e.uncertain.map((u) => u.what)

  // Three tasks at once (the case that was found): Ed works on t3 from 2 to 6, and at 4 Rev accepts t1, which is
  // Ada's. Nobody reviewed t3, ran a test for it or helped with it.
  const beside: TraceRecord[] = [
    job(1, 't1', 'ada', 'Prepare the transcript', 'done', { result: 'Outcome: done\nSaved transcript.txt.' }),
    turn(2, 'ed', 'task', { task: 't3' }),
    job(2, 't3', 'ed', 'Write the summary', 'running'),
    turn(3, 'rev', 'task', { task: 't2' }),
    job(3, 't2', 'rev', 'Count the bells', 'running', { review: { of: ['t1'] } }),
    job(4, 't2', 'rev', 'Count the bells', 'done', { result: ACCEPT, review: verdictOn(['t1'], ACCEPT) }),
    said(4, 'rev', 'r1'),
    said(6, 'ed', 'e1'),
    job(6, 't3', 'ed', 'Write the summary', 'done', { result: SUMMARY }),
  ]
  const ed = new Set(['ed'])
  const everything = evidenceOf(beside, 2, 6, nameOf, ed)
  const ofSummary = evidenceOf(beside, 2, 6, nameOf, ed, { bound: { task: 't3' } })
  same('a stretch read without saying whose it is holds every review that ended in it', [stands(everything), hasApproval(everything)], ['accepted:true', true])
  same('bound to one task, a review of somebody else\'s task that ended meanwhile is no part of it', [ofSummary.reviewed, ofSummary.uncertain, confirmed(ofSummary), hasApproval(ofSummary)], [[], [], false, false])
  same('the review is still evidence of its own task and of the task it names, despite other assignments in that window',
    [stands(evidenceOf(beside, 3, 4, nameOf, new Set(['rev']), { bound: { task: 't2' } })), stands(evidenceOf(beside, 0, 6, nameOf, new Set(['ada']), { bound: { task: 't1' } }))],
    ['accepted:true', 'accepted:true'])
  // The other way round: what went wrong beside a task is no doubt about it.
  const troubled = [...beside.map((r) => (r.t === 'task' && r.id === 't2' && r.status === 'done' ? job(4, 't2', 'rev', 'Count the bells', 'done', { result: REJECT, review: verdictOn(['t1'], REJECT) }) : r)), job(5, 't9', 'ada', 'Render the cut', 'failed')].sort((a, b) => a.ts - b.ts)
  same('a rejection of somebody else\'s task, and a task that failed beside it, are no doubt about this one',
    [doubts(evidenceOf(troubled, 2, 6, nameOf, ed)), doubts(evidenceOf(troubled, 2, 6, nameOf, ed, { bound: { task: 't3' } }))],
    [['Rev asked for changes', '"Render the cut" did not finish (Ada)'], []])

  // What a task's owner handed out for it belongs to it, and so does a review of that.
  const helped: TraceRecord[] = [
    turn(2, 'ed', 'task', { task: 't3' }),
    job(2, 't3', 'ed', 'Write the summary', 'running'),
    job(3, 't4', 'hal', 'Draft the summary', 'running', { from: 'ed', parent: 't3' }),
    job(4, 't4', 'hal', 'Draft the summary', 'done', { from: 'ed', parent: 't3', result: 'Outcome: done\nDraft saved.' }),
    job(4, 't5', 'rev', 'Read the draft', 'running', { from: 'ed', parent: 't3', review: { of: ['t4'] } }),
    job(5, 't5', 'rev', 'Read the draft', 'done', { from: 'ed', parent: 't3', result: ACCEPT, review: verdictOn(['t4'], ACCEPT) }),
    said(6, 'ed', 'e1'),
    job(6, 't3', 'ed', 'Write the summary', 'done', { result: SUMMARY }),
  ]
  const team = new Set(['ed', 'hal'])
  const ofTeam = (recs: TraceRecord[]): Evidence => evidenceOf(recs, 2, 6, nameOf, team, { bound: { task: 't3' } })
  const reshaped = (change: (r: Row) => Partial<Row>): TraceRecord[] => helped.map((r) => (r.t === 'task' ? { ...r, ...change(r) } : r))
  same('a review of what was handed out under the task counts for it', [stands(ofTeam(helped)), hasApproval(ofTeam(helped))], ['accepted:true', true])
  same('rows that do not say under which task they were handed out: by who handed them out, while the task ran', stands(ofTeam(reshaped(() => ({ parent: undefined })))), 'accepted:true')
  same('a review its owner handed out of some other task is not a review of this one', stands(ofTeam(reshaped((r) => (r.id === 't5' && r.review ? { review: { ...r.review, of: ['t1'] } } : {})))), '')
  same('work its owner handed out under another task of theirs is not this task\'s, and neither is a review of it',
    [stands(ofTeam(reshaped((r) => (r.id === 't4' || r.id === 't5' ? { parent: 't8' } : {})))), doubts(ofTeam(reshaped((r) => (r.id === 't4' ? { parent: 't8', status: r.status === 'done' ? 'failed' : r.status } : r.id === 't5' ? { parent: 't8' } : {}))))], ['', []])
  check('a helper\'s task that failed under it is a doubt about it', doubts(ofTeam(reshaped((r) => (r.id === 't4' && r.status === 'done' ? { status: 'failed' } : {})))).includes('"Draft the summary" did not finish (hal)'))
  // A task that ran twice, with another task of the same owner in between: only the turns that ran for it are read.
  const between: TraceRecord[] = [
    turn(2, 'ed', 'task', { task: 't3' }),
    job(2, 't3', 'ed', 'Write the summary', 'running'),
    tests(3, 'ed'),
    job(4, 't3', 'ed', 'Write the summary', 'interrupted'),
    turn(5, 'ed', 'task', { task: 't8' }),
    job(5, 't8', 'ed', 'Fix the footer', 'running'),
    tests(6, 'ed', false),
    job(7, 't8', 'ed', 'Fix the footer', 'failed'),
    turn(8, 'ed', 'task', { task: 't3' }),
    job(8, 't3', 'ed', 'Write the summary', 'running'),
    said(9, 'ed', 'e1'),
    job(9, 't3', 'ed', 'Write the summary', 'done', { result: SUMMARY }),
  ]
  const unbound = evidenceOf(between, 2, 9, nameOf, ed)
  const firstTask = evidenceOf(between, 2, 9, nameOf, ed, { bound: { task: 't3' } })
  same('a test its owner ran for another task in between is not this task\'s result', [[passes(unbound), doubts(unbound)], [passes(firstTask), doubts(firstTask)]], [[[], ['Tests failed on the last run', '"Fix the footer" did not finish (Ed)']], [['Tests passed'], []]])

  // A separate question or a files-only review between attempts at the same assignment.
  const retry = (middle: TraceRecord[]): Evidence => evidenceOf([
    turn(2, 'ed', 'task', { task: 't3' }),
    job(2, 't3', 'ed', 'Draft', 'running'),
    ...middle,
    turn(8, 'ed', 'task', { task: 't3' }),
    job(8, 't3', 'ed', 'Draft', 'running'),
    job(9, 't3', 'ed', 'Draft', 'done', { result: SUMMARY }),
  ], 2, 9, nameOf, ed, { bound: { task: 't3' } })
  const question = retry([tests(3, 'ed', false), turn(5, 'ed', 'ask'), tests(6, 'ed'), said(7, 'ed', 'q1')])
  same('a passing run for an intervening question does not replace the failed task check', [passes(question), doubts(question)], [[], ['Tests failed on the last run']])
  const fileOnly = (file: string, report: string): Evidence => retry([
    { t: 'tool', ts: 3, agent: 'ed', id: 'write', name: 'Write', input: 'a.ts', ok: true, paths: ['src/a.ts'] },
    job(4, 't3', 'ed', 'Draft', 'done'),
    job(5, 'r', 'rev', 'Inspect draft', 'done', { result: report, review: { ...verdictOn([], report)!, files: [file] } }),
  ])
  same('a file objection follows the work across retries even without an explicit task id',
    [stands(fileOnly('D:/demo/src/a.ts', REJECT)), stands(fileOnly('src/b.ts', REJECT)), stands(fileOnly('src/a.ts', ACCEPT))],
    ['needs changes:false', '', ''])

  // Two requests: the first one's review ends while the lead answers the second.
  const A = ['uA']
  const B = ['uB']
  const late: TraceRecord[] = [
    turn(10, 'lead', 'user', { cause: A }),
    job(11, 't1', 'ada', 'Prepare the transcript', 'running', { cause: A }),
    said(12, 'lead', 'a1'),
    job(13, 't1', 'ada', 'Prepare the transcript', 'done', { cause: A, result: 'Outcome: done\nSaved transcript.txt.' }),
    turn(14, 'rev', 'task', { task: 't2', cause: A }),
    job(14, 't2', 'rev', 'Count the bells', 'running', { cause: A, review: { of: ['t1'] } }),
    turn(20, 'lead', 'user', { cause: B }),
    tests(21, 'rev'),
    job(22, 't2', 'rev', 'Count the bells', 'done', { cause: A, result: ACCEPT, review: verdictOn(['t1'], ACCEPT) }),
    said(22, 'rev', 'r1'),
    said(30, 'lead', 'b1'),
  ]
  same('a reply is there for the messages its own turn was started for, and a teammate\'s for its task',
    [replyBound(late, 'lead', 'a1'), replyBound(late, 'lead', 'b1'), replyBound(late, 'rev', 'r1'), replyBound(late, 'lead', 'nope')], [{ request: A }, { request: B }, { request: A, task: 't2' }, {}])
  const answer = (recs: TraceRecord[], request?: string[]): Evidence => evidenceOf(recs, 20, 30, nameOf, undefined, { reply: 'b1', bound: request ? { request } : undefined })
  const whose = (e: Evidence): unknown => [stands(e), passes(e), doubts(e)]
  same('read without saying what it answers, the second reply holds the first request\'s review and test run', whose(answer(late)), ['accepted:true', ['Tests passed'], []])
  same('bound to its own request, a review and a test run left from an earlier one are no part of it', [whose(answer(late, B)), confirmed(answer(late, B)), answer(late, B).agents], [['', [], []], false, ['Main']])
  const recaused = (recs: TraceRecord[], change: (r: TraceRecord) => string[] | undefined): TraceRecord[] => recs.map((r) => (r.t === 'task' || r.t === 'turn-start' ? { ...r, cause: change(r) } : r))
  same('work for the same request still counts', whose(answer(recaused(late, () => B), B)), ['accepted:true', ['Tests passed'], []])
  same('task rows from before they said what they are there for: by the turn that worked on them', whose(answer(recaused(late, (r) => (r.t === 'task' ? undefined : r.cause)), B)), ['', [], []])
  same('work that says nothing about what it is there for is kept, as before', whose(answer(recaused(late, (r) => (r.t === 'turn-start' && r.agent === 'lead' ? r.cause : undefined)), B)), ['accepted:true', ['Tests passed'], []])
  same('a task with its own id cannot confirm a different request', whose(answer(recaused(late, (r) => (r.t === 'turn-start' && r.agent === 'lead' ? r.cause : (r.t === 'task' && r.id === 't2') || (r.t === 'turn-start' && r.task === 't2') ? ['t2'] : undefined)), B)), ['', [], []])
  const forGoal = recaused(late, (r) => (r.t === 'turn-start' && r.agent === 'lead' ? r.cause : ['goal7']))
  same('an explicit different id does not prove this reply even if its original turn is missing', whose(answer(forGoal, B)), ['', [], []])
  same('work that is there for a goal is not there for a later message', whose(answer([turn(5, 'lead', 'auto', { cause: ['goal7'] }), ...forGoal], B)), ['', [], []])
  same('a round of an autonomous goal cannot take credit for a previous request', whose(answer(late, ['goal7'])), ['', [], []])
  same('tasks for the very same autonomous goal still count', whose(answer(forGoal, ['goal7'])), ['accepted:true', ['Tests passed'], []])
  const goalCheck = (cause?: string[]): TraceRecord[] => [
    turn(10, 'lead', 'user', { cause: A }),
    { t: 'auto', ts: 11, agent: 'lead', ref: 'G1', of: 'goal', event: 'set', title: 'Goal set' },
    said(12, 'lead', 'a1'),
    turn(20, 'lead', 'user', { cause: B }),
    said(25, 'lead', 'b1'),
    { t: 'auto', ts: 26, agent: 'lead', ref: 'G1', of: 'goal', event: 'met', title: 'Goal met', goalSource: 'fresh', cause },
  ]
  same('an older goal cannot pass a new reply, including when the original set row is the only link',
    [passes(answer(goalCheck(A), B)), passes(answer(goalCheck(), B)), passes(answer(goalCheck(A), A))],
    [[], [], ['The goal was checked and is met']])
  const joined = (report: string, read: boolean): Evidence => answer(late.map(r =>
    r.t === 'turn-end' && r.item === 'b1' ? { ...r, reports: read ? ['t2'] : [] }
      : r.t === 'task' && r.id === 't2' && r.status === 'done' ? { ...r, result: report, review: verdictOn(['t1'], report) } : r), B)
  same('only objections actually delivered to this reply carry across requests, never an unrelated approval',
    [stands(joined(REJECT, true)), stands(joined(REJECT, false)), stands(joined(ACCEPT, true))],
    ['needs changes:false', '', ''])
  // The report of that review then wakes the lead for the first request: that reply is the one it counts for.
  const reported = [...late, turn(31, 'lead', 'team', { cause: A }), said(33, 'lead', 'a2')]
  same('the reply the review\'s report sets off is there for the first request, and the review counts for it',
    [replyBound(reported, 'lead', 'a2'), whose(evidenceOf(reported, 20, 33, nameOf, undefined, { reply: 'a2', bound: replyBound(reported, 'lead', 'a2') }))], [{ request: A }, ['accepted:true', ['Tests passed'], []]])

  // What a task under review reported is part of the version: replaced, or the task taken up again, the acceptance is of something else.
  const trailer = (ts: number, status: string, result?: string): Row => job(ts, 't0', 'ada', 'Cut the trailer', status, { result })
  const reportMoved = staged(ACCEPT, { after: [trailer(300, 'done', 'Outcome: done\nSaved trailer-final.mp4.')] })
  same('a report under review that was replaced after the review began: the acceptance no longer stands', [stands(reportMoved), reportMoved.uncertain],
    ['stale:false', [{ what: 'Changed after Rev accepted it', detail: 'The report of "Cut the trailer" was replaced after it was reviewed, and it was not reviewed again.' }]])
  const ranAgain = staged(ACCEPT, { after: [trailer(300, 'running'), trailer(400, 'done', 'Outcome: done\nSaved trailer.mp4.')] })
  same('a task under review that was taken up again: the same, even if it reports the same words', [stands(ranAgain), ranAgain.uncertain[0]?.detail], ['stale:false', '"Cut the trailer" was worked on again after it was reviewed, and it was not reviewed again.'])
  same('its row written again with the report it had leaves the acceptance standing', stands(staged(ACCEPT, { after: [trailer(300, 'done', 'Outcome: done\nSaved trailer.mp4.')] })), 'accepted:true')
  const heldNow = staged(ACCEPT, { reviews: new Map([['t1', { done: true, verdict: 'accept', independent: true, stale: true, report: 'Cut the trailer' }]]) })
  same('told by whoever holds the tasks that a report was replaced: said the same way', [stands(heldNow), heldNow.uncertain[0]?.detail], ['stale:false', 'The report of "Cut the trailer" was replaced after it was reviewed, and it was not reviewed again.'])

  // ----- the tracer: what it writes, and an approval read again against the files -----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-review-'))
  try {
    const cwd = path.join(dir, 'work')
    fs.mkdirSync(cwd)
    const file = path.join(cwd, 'transcript.txt')
    const outside = path.join(dir, 'outside.txt')
    const stamp = new Date('2026-01-01T00:00:00Z')
    // The path, the length and the date stay the same: only the content tells the versions apart.
    const write = (bells: number): void => {
      fs.writeFileSync(file, `The bell rings ${bells} times.\n`)
      fs.utimesSync(file, stamp, stamp)
    }
    write(2)
    fs.writeFileSync(outside, 'not the chat\'s to read\n')
    const sha = (p: string): string => createHash('sha256').update(fs.readFileSync(p)).digest('hex')
    const tasks: Task[] = []
    const host: TraceHost = {
      dataDir: path.join(dir, 'data'),
      chat: () => ({ id: 'c1', cwd, permission: 'auto' }) as unknown as Chat,
      who: (id) => ({ id, name: nameOf(id) }) as unknown as Account,
      items: () => [],
      tasks: () => tasks,
    }
    const tracer = new Tracer(host)
    const tell = (t: Task): void => tracer.hubEvent({ type: 'task', task: t })
    const task = (o: Partial<Task>): Task => ({ chatId: 'c1', from: 'lead', brief: '', createdAt: 1, ...o }) as Task
    const draft = task({ id: 't1', to: 'ada', title: 'Prepare the transcript', status: 'done', result: 'Outcome: done\nSaved transcript.txt.' })
    const version = { at: Date.now(), digest: 'v1', files: [{ path: file, sha256: sha(file), bytes: fs.statSync(file).size }], reports: reportDigests([draft]) }
    const rev = task({ id: 't2', to: 'rev', title: 'Count the bells', status: 'running', review: { of: ['t1'], files: ['transcript.txt'], version } })
    const gated = task({ id: 't3', to: 'ed', title: 'Summarize the approved draft', status: 'queued', waitingOn: ['t2'] })
    tasks.push(draft, rev, gated)
    tell(draft)
    tell(rev)
    tell(gated)
    rev.status = 'done'
    rev.result = ACCEPT
    rev.review = { ...rev.review!, verdict: 'accept', independent: true }
    tell(rev)
    tell(rev)
    const evidence = (): Promise<Evidence> => tracer.evidence('c1', { kind: 'task', taskId: 't2' })
    const told = (e: Evidence): unknown => e.reviewed.map((r) => [r.task, r.by, r.standing, r.ok])
    const first = await evidence()
    same('the tracer: an accepted review of files that are still the reviewed version stands', [told(first), first.uncertain], [[['t2', 'Rev', 'accepted', true]], []])
    const written = (await tracer.read('c1')).filter((r) => r.t === 'task' && r.id === 't2') as Extract<TraceRecord, { t: 'task' }>[]
    same('the role, the verdict and the version are on the task\'s row, and the same state is written once',
      written.map((r) => [r.status, r.review?.verdict ?? null, r.review?.independent ?? null, r.review?.digest, r.review?.version?.map((f) => f.sha256.length), r.review?.findings ?? null]),
      [['running', null, null, 'v1', [64], null], ['done', 'accept', true, 'v1', [64], 'Both cues match the transcript.']])
    write(3)
    const edited = await evidence()
    same('the same file with other content, the same size and the same date: the approval no longer stands', [told(edited), edited.uncertain],
      [[['t2', 'Rev', 'stale', false]], [{ what: 'Changed after Rev accepted it', detail: 'transcript.txt is no longer the version that was reviewed, and it was not reviewed again.' }]])
    check('read with the rest of the work, too', (await tracer.evidence('c1', { kind: 'since', from: 0 })).reviewed.some((r) => r.task === 't2' && r.standing === 'stale' && !r.ok))
    write(2)
    same('the reviewed content back in place is the reviewed version again', told(await evidence()), [['t2', 'Rev', 'accepted', true]])
    fs.rmSync(file)
    same('a reviewed file that is gone is not what was accepted', told(await evidence()), [['t2', 'Rev', 'stale', false]])
    write(2)
    // The hub found it stale and has not sent an event yet: what it holds now counts.
    rev.review = { ...rev.review!, stale: true }
    same('a review the hub marked stale stops showing as an approval at once', told(await evidence()), [['t2', 'Rev', 'stale', false]])
    same('and in the record read for a message, where no file is read again', tracer.evidenceSinceNow('c1', 0).reviewed.map((r) => [r.task, r.standing, r.ok]), [['t2', 'stale', false]])
    tell(rev)
    const after = (await tracer.read('c1')).filter((r) => r.t === 'task' && r.id === 't2') as Extract<TraceRecord, { t: 'task' }>[]
    same('a review found stale after it ended is a row of its own', after.map((r) => `${r.status}:${!!r.review?.stale}`), ['running:false', 'done:false', 'done:true'])
    const span = await tracer.evidence('c1', { kind: 'task', taskId: 't2' })
    check('and that later row does not stretch the review over what came after it', span.to === written[1].ts, `${span.to} ${written[1].ts}`)
    rev.review = { ...rev.review!, stale: undefined, version: { ...version, digest: 'v2', files: [{ path: outside, sha256: '0'.repeat(64), bytes: 1 }] } }
    tell(rev)
    same('a path outside the project is never read and cannot supply a current approval', told(await evidence()), [['t2', 'Rev', 'unverified', false]])
    rev.review = { ...rev.review!, version: undefined }
    const unbound = await evidence()
    same('a lost version makes an old acceptance visibly unverified', [told(unbound), unbound.reviewed[0]?.label],
      [[['t2', 'Rev', 'unverified', false]], 'Version unverified'])
    rev.review = { ...rev.review!, version: { ...version, reports: [] } }
    same('a missing task digest cannot be treated as a current approval', told(await evidence()), [['t2', 'Rev', 'unverified', false]])
    gated.held = { by: 't2', why: 'stale', at: Date.now() }
    tell(gated)
    const rowsOf = (await tracer.read('c1')).filter((r) => r.t === 'task' && r.id === 't3') as Extract<TraceRecord, { t: 'task' }>[]
    same('a hold is written to the row of the task it holds', rowsOf.map((r) => r.held ?? null), [null, { by: 't2', why: 'stale' }])
    check('and said with the rest of the work', (await tracer.evidence('c1', { kind: 'since', from: 0 })).uncertain.some((u) => u.what === '"Summarize the approved draft" is held until a review accepts the work (Ed)' && u.detail === 'The work changed after it was accepted.'))
    same('nothing failed to write', tracer.failures, 0)

    // ----- the same through the tracer: rows written from the hub's tasks and turns, evidence asked for as the hub asks -----
    const lists = new Map<string, Task[]>()
    const tr = new Tracer({ ...host, dataDir: path.join(dir, 'bound'), tasks: (id) => lists.get(id) || [] })
    const account = (id: string, by?: string): Account => ({ id, name: nameOf(id), provider: 'claude', ...(by ? { spawned: { by } } : {}) }) as unknown as Account
    const begin = (chatId: string, agent: string, kind: 'user' | 'task', more: { taskId?: string; cause?: string[]; by?: string } = {}): void =>
      tr.turnStart({ chatId, agent: account(agent, more.by), depth: agent === 'lead' ? 0 : 1, kind, taskId: more.taskId, cause: more.cause })
    const ends = (chatId: string, agent: string, id: string): void => tr.hubEvent({ type: 'item', chatId, accountId: agent, item: { id, kind: 'turn', ts: Date.now(), status: 'done', durationMs: 1 } as Item })
    const say = (t: Task): void => tr.hubEvent({ type: 'task', task: t })
    const accept = (t: Task): void => {
      t.status = 'done'
      t.result = ACCEPT
      t.review = { ...t.review!, verdict: 'accept', independent: true }
      say(t)
    }
    /** A review of finished tasks and no file, with the version the hub takes when it starts: the reports as they are stored. */
    const reviewOf = (chatId: string, id: string, of: Task[], more: Partial<Task> = {}): Task =>
      task({ chatId, id, to: 'rev', title: 'Count the bells', status: 'running', review: { of: of.map((t) => t.id), version: { at: Date.now(), digest: id, files: [], reports: reportDigests(of) } }, ...more })
    const rowsIn = async (chatId: string): Promise<Row[]> => (await tr.read(chatId)).filter((r): r is Row => r.t === 'task')
    {
      // Ed works on t3 while Rev accepts t1, which is Ada's and was handed out by the lead like the others.
      const chat = 'beside'
      const t1 = task({ chatId: chat, id: 't1', to: 'ada', title: 'Prepare the transcript', status: 'done', result: 'Outcome: done\nSaved transcript.txt.' })
      const t3 = task({ chatId: chat, id: 't3', to: 'ed', title: 'Write the summary', status: 'running' })
      say(t1)
      const t2 = reviewOf(chat, 't2', [t1])
      lists.set(chat, [t1, t2, t3])
      begin(chat, 'ed', 'task', { taskId: 't3' })
      say(t3)
      begin(chat, 'rev', 'task', { taskId: 't2' })
      say(t2)
      accept(t2)
      ends(chat, 'rev', 'r1')
      ends(chat, 'ed', 'e1')
      t3.status = 'done'
      t3.result = SUMMARY
      say(t3)
      const ofTask = await tr.evidence(chat, { kind: 'task', taskId: 't3' })
      const ofReply = await tr.evidence(chat, { kind: 'turn', accountId: 'ed', itemId: 'e1' })
      check('the tracer: the stretch that task ran in does hold the other task\'s review', evidenceOf(await tr.read(chat), ofTask.from, ofTask.to, nameOf).reviewed.some((r) => r.task === 't2' && r.ok))
      same('a worker\'s task is not confirmed by a review of somebody else\'s task that ended while it ran', [told(ofTask), ofTask.uncertain, hasApproval(ofTask)], [[], [], false])
      same('nor is the reply the worker gave for it', [told(ofReply), ofReply.uncertain, confirmed(ofReply)], [[], [], false])
      same('the review is still an approval of the task it names, and part of the chat\'s whole record', [told(await tr.evidence(chat, { kind: 'task', taskId: 't2' })), (await tr.evidence(chat, { kind: 'since', from: 0 })).reviewed.map((r) => [r.task, r.ok])], [[['t2', 'Rev', 'accepted', true]], [['t2', true]]])

      // The report of the task under review is replaced after the acceptance, and nothing tells the tracer: no file, no event.
      const kept = t1.result
      t1.result = 'Outcome: done\nSaved another transcript.'
      const replaced = await tr.evidence(chat, { kind: 'task', taskId: 't2' })
      same('a report under review that was replaced after it was accepted: the approval no longer stands', [told(replaced), replaced.uncertain],
        [[['t2', 'Rev', 'stale', false]], [{ what: 'Changed after Rev accepted it', detail: 'The report of "Prepare the transcript" was replaced after it was reviewed, and it was not reviewed again.' }]])
      same('and in the record read for a message', tr.evidenceSinceNow(chat, 0).reviewed.map((r) => [r.task, r.standing, r.ok]), [['t2', 'stale', false]])
      t1.result = kept
      same('the reviewed report back in place is the reviewed version again', told(await tr.evidence(chat, { kind: 'task', taskId: 't2' })), [['t2', 'Rev', 'accepted', true]])
      // Once the replaced report is written down, the record says so by itself, whatever the hub holds by then.
      await new Promise((r) => setTimeout(r, 5))
      t1.result = 'Outcome: done\nSaved another transcript.'
      say(t1)
      t1.result = kept
      same('a replaced report that reached the record keeps the approval from standing', stands(evidenceOf(await tr.read(chat), 0, Number.MAX_SAFE_INTEGER, nameOf)), 'stale:false')
      say(t1)
      const restoreCount = (await rowsIn(chat)).filter(r => r.id === t1.id).length
      t1.result = kept!.replace('Saved', 'Wrote')
      say(t1)
      same('a same-length replacement records a new row and invalidates approval',
        [(await rowsIn(chat)).filter(r => r.id === t1.id).length, stands(evidenceOf(await tr.read(chat), 0, Number.MAX_SAFE_INTEGER, nameOf))],
        [restoreCount + 1, 'stale:false'])
      t1.result = kept
      say(t1)
      same('restoring the exact report restores agreement between the record and the live version',
        [stands(evidenceOf(await tr.read(chat), 0, Number.MAX_SAFE_INTEGER, nameOf)), stands(await tr.evidence(chat, { kind: 'task', taskId: 't2' }))],
        ['accepted:true', 'accepted:true'])
    }
    {
      // A helper and a review of the helper's work, handed out by Ed for t3: the hub notes under which task (Task.parentTaskId).
      const chat = 'under'
      const t3 = task({ chatId: chat, id: 't3', to: 'ed', title: 'Write the summary', status: 'running' })
      const t4 = task({ chatId: chat, id: 't4', from: 'ed', to: 'hal', title: 'Draft the summary', status: 'running', parentTaskId: 't3' })
      lists.set(chat, [t3, t4])
      begin(chat, 'ed', 'task', { taskId: 't3' })
      say(t3)
      begin(chat, 'hal', 'task', { taskId: 't4', by: 'ed' })
      say(t4)
      t4.status = 'done'
      t4.result = 'Outcome: done\nDraft saved.'
      say(t4)
      const t5 = reviewOf(chat, 't5', [t4], { from: 'ed', title: 'Read the draft', parentTaskId: 't3' })
      lists.get(chat)!.push(t5)
      say(t5)
      accept(t5)
      ends(chat, 'ed', 'e1')
      t3.status = 'done'
      t3.result = SUMMARY
      say(t3)
      same('the task a task was handed out under is on its row', (await rowsIn(chat)).map((r) => `${r.id}:${r.parent ?? '-'}`), ['t3:-', 't4:t3', 't4:t3', 't5:t3', 't5:t3', 't3:-'])
      const whole = await tr.evidence(chat, { kind: 'task', taskId: 't3' })
      same('a review of a helper\'s work under the task counts for the task', [told(whole), whole.uncertain, hasApproval(whole)], [[['t5', 'Rev', 'accepted', true]], [], true])
    }
    {
      // The person asks twice. The review of the first request's work ends while the lead answers the second.
      const chat = 'later'
      begin(chat, 'lead', 'user', { cause: ['uA'] })
      const t1 = task({ chatId: chat, id: 't1', to: 'ada', title: 'Prepare the transcript', status: 'done', result: 'Outcome: done\nSaved transcript.txt.', cause: ['uA'] })
      say(t1)
      const t2 = reviewOf(chat, 't2', [t1], { cause: ['uA'] })
      lists.set(chat, [t1, t2])
      begin(chat, 'rev', 'task', { taskId: 't2', cause: ['uA'] })
      say(t2)
      ends(chat, 'lead', 'a1')
      begin(chat, 'lead', 'user', { cause: ['uB'] })
      accept(t2)
      ends(chat, 'rev', 'r1')
      ends(chat, 'lead', 'b1')
      same('what a task is there for is on its row', (await rowsIn(chat)).map((r) => `${r.id}:${r.cause?.join(',')}`), ['t1:uA', 't2:uA', 't2:uA'])
      const second = await tr.evidence(chat, { kind: 'turn', accountId: 'lead', itemId: 'b1' })
      check('the tracer: the stretch the second reply covers does hold the first request\'s review', evidenceOf(await tr.read(chat), second.from, second.to, nameOf).reviewed.some((r) => r.task === 't2' && r.ok))
      same('a review left from an earlier request does not confirm the reply to a later one', [told(second), second.uncertain, confirmed(second)], [[], [], false])
    }
    {
      // One request: the review the lead handed out for it is accepted before the lead answers.
      const chat = 'same'
      begin(chat, 'lead', 'user', { cause: ['uB'] })
      const t1 = task({ chatId: chat, id: 't1', to: 'ada', title: 'Prepare the transcript', status: 'done', result: 'Outcome: done\nSaved transcript.txt.', cause: ['uB'] })
      say(t1)
      const t2 = reviewOf(chat, 't2', [t1], { cause: ['uB'] })
      lists.set(chat, [t1, t2])
      begin(chat, 'rev', 'task', { taskId: 't2', cause: ['uB'] })
      say(t2)
      accept(t2)
      ends(chat, 'rev', 'r1')
      ends(chat, 'lead', 'b1')
      const answerOf = await tr.evidence(chat, { kind: 'turn', accountId: 'lead', itemId: 'b1' })
      same('a review handed out for the same request still confirms the reply to it', [told(answerOf), answerOf.uncertain, confirmed(answerOf)], [[['t2', 'Rev', 'accepted', true]], [], true])
    }
    same('nothing failed to write there either', tr.failures, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
