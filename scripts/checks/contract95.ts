// Task contract rules, pure: an approval opens only for a review that finished, said accept, was done by
// someone who did none of the work and still looks at the same version; a review done again answers for
// an approval only when it names the review it replaces; partial work (it ends "failed"), missing fields
// and loosely written ids never read as finished or approved; and what a cut leaves out of a report still
// says what failed or was not checked, without claiming lines that are shown. Calls
// src/shared/task-contract.ts directly on hand-made task lists: no hub, files, clock or network. The same
// rules through the real scheduler are scripts/checks/agent-quality-integration.ts.

import type { Ctx } from './ctx'
import { incompleteReport } from '../../src/shared/outcome'
import { reviewVerdict } from '../../src/shared/review-verdict'
import {
  ancestorsOf,
  answering,
  approved,
  authorsOf,
  caveatsIn,
  chainOf,
  clipReport,
  cutCaveats,
  cutLines,
  droppedWords,
  gateFor,
  gateOf,
  handedOutUnder,
  handoffFacts,
  heldLine,
  heldNotice,
  heldWhy,
  independentOf,
  mayRead,
  reviewNote,
  reviewState,
  taskIds,
  unfinished,
  waitsOf,
  type EarlierReport,
  type HeldFacts,
} from '../../src/shared/task-contract'
import type { Task, TaskHold, TaskReview } from '../../src/shared/types'

// The sizes the hub cuts reports to (REPORT_KEPT and REPORT_HANDED in src/main/hub.ts).
const KEPT = 20000
const HANDED = 6000

let made = 0
/** A task as the hub keeps one: finished and with amy unless said otherwise. */
function task(id: string, o: Partial<Task> = {}): Task {
  return { id, chatId: 'c1', title: `Task ${id}`, brief: `Brief of ${id}`, from: 'lead', to: 'amy', status: 'done', createdAt: ++made, ...o }
}
/** A task handed out as a review of `of`: finished, with rex, accepting the version it looked at, unless said otherwise. */
function review(id: string, of: string[], r: Partial<TaskReview> = {}, o: Partial<Task> = {}): Task {
  return task(id, { to: 'rex', ...o, review: { of, verdict: 'accept', independent: true, ...r } })
}
const ids = (tasks: Task[]): string[] => tasks.map((t) => t.id)
const sorted = (s: Set<string>): string[] => [...s].sort()

export default async function contract95(c: Ctx): Promise<void> {
  const { check, same } = c

  // ───────────── ids as a tool was given them ─────────────
  same('ids: a list is trimmed, lower-cased and has each id once', taskIds([' T1', 't2', 'T1 ', '']), ['t1', 't2'])
  same('ids: one string with commas and spaces', taskIds('T4, t5  t6,,t4'), ['t4', 't5', 't6'])
  same('ids: nothing given names nothing', [taskIds(undefined), taskIds(null), taskIds(''), taskIds(' , ')], [[], [], [], []])

  // ───────────── what is an approval ─────────────
  const work = task('w1')
  const ok = review('r1', ['w1'])
  check('approval: a finished review that accepted, by someone with no part, of the version still there', approved(ok))
  same('approval: read in the terms review-verdict judges by', reviewState(ok), { done: true, verdict: 'accept', independent: true })
  const refusals: [string, Task, TaskHold['why']][] = [
    ['it asked for changes', review('r', ['w1'], { verdict: 'needs changes' }), 'needs changes'],
    ['it said unverified', review('r', ['w1'], { verdict: 'unverified' }), 'unverified'],
    ['its report had no verdict line', review('r', ['w1'], { verdict: undefined }), 'unverified'],
    ['its independence was never settled', review('r', ['w1'], { independent: undefined }), 'not independent'],
    ['its reviewer had a part in the work', review('r', ['w1'], { independent: false }), 'not independent'],
    ['the work changed since', review('r', ['w1'], { stale: true }), 'stale'],
    ['it is still running', review('r', ['w1'], {}, { status: 'running' }), 'unverified'],
    ['its report said partial, so it ended failed', review('r', ['w1'], {}, { status: 'failed' }), 'unverified'],
    ['it was called off', review('r', ['w1'], {}, { status: 'cancelled' }), 'unverified'],
    ['the app closed under it', review('r', ['w1'], {}, { status: 'interrupted' }), 'unverified'],
  ]
  for (const [when, r, why] of refusals) {
    check(`approval: none when ${when}`, !approved(r))
    same(`approval: held as "${why}" when ${when}`, heldWhy(r), why)
  }
  same('approval: a request for changes is the reason given before independence and staleness',
    heldWhy(review('r', ['w1'], { verdict: 'needs changes', independent: false, stale: true })), 'needs changes')
  same('approval: independence is the reason given before staleness', heldWhy(review('r', ['w1'], { independent: false, stale: true })), 'not independent')
  check('approval: finished ordinary work is none, and neither is nothing', !approved(work) && !approved(undefined))
  check('approval: the word a held task is given is never an acceptance', heldWhy(ok) === 'unverified')

  // A report that says partial ends its task "failed" (hub.ts reads it with incompleteReport), whatever its verdict line says.
  const partial = 'Outcome: partial\nVerdict: accept\nTwo of the three reels are checked.'
  same('partial: the report is unfinished work, and its verdict line still reads accept', [incompleteReport(partial), reviewVerdict(partial)], [true, 'accept'])
  const partialReview = review('rp', ['w1'], { verdict: reviewVerdict(partial) }, { status: incompleteReport(partial) ? 'failed' : 'done' })
  same('partial: such a review approves nothing and breaks the approval it was to give',
    [approved(partialReview), gateOf([work, partialReview], 'rp').state], [false, 'broken'])

  // ───────────── where one approval stands ─────────────
  const gate = (tasks: Task[], id: string): unknown[] => {
    const g = gateOf(tasks, id)
    return [g.state, g.by?.id, g.why]
  }
  same('gate: open for an acceptance that stands', gate([work, ok], 'r1'), ['open', 'r1', undefined])
  for (const status of ['queued', 'running', 'interrupted'] as const) {
    same(`gate: waiting while the review is ${status}`,
      gate([work, review('r1', ['w1'], { verdict: undefined, independent: undefined }, { status })], 'r1'), ['waiting', 'r1', undefined])
  }
  same('gate: held by a finished review that asked for changes', gate([work, review('r1', ['w1'], { verdict: 'needs changes' })], 'r1'), ['held', 'r1', 'needs changes'])
  same('gate: held by an acceptance of a version that is gone', gate([work, review('r1', ['w1'], { stale: true })], 'r1'), ['held', 'r1', 'stale'])
  same('gate: held by an acceptance from someone who worked on it', gate([work, review('r1', ['w1'], { independent: false })], 'r1'), ['held', 'r1', 'not independent'])
  same('gate: held as unverified by a report without a verdict line', gate([work, review('r1', ['w1'], { verdict: undefined })], 'r1'), ['held', 'r1', 'unverified'])
  same('gate: broken by a review that failed, even one whose report said accept', gate([work, review('r1', ['w1'], {}, { status: 'failed' })], 'r1'), ['broken', 'r1', undefined])
  same('gate: broken by a review that was called off', gate([work, review('r1', ['w1'], {}, { status: 'cancelled' })], 'r1'), ['broken', 'r1', undefined])
  same('gate: broken when the id names no task', gate([work], 'r9'), ['broken', undefined, undefined])
  same('gate: broken when it names ordinary work, finished or not', gate([work], 'w1'), ['broken', 'w1', undefined])

  // ───────────── a review done again: only an explicit replacement answers for the approval ─────────────
  const asked = review('ra', ['w1'], { verdict: 'needs changes' })
  const loose = review('rl', ['w1'])
  const again = review('rb', ['w1'], { replaces: 'ra' })
  const waiter = task('g1', { to: 'eve', status: 'queued', afterApproval: ['ra'] })
  same('replace: a later acceptance of the same work that names no review it replaces leaves the approval held',
    gate([work, asked, loose, waiter], 'ra'), ['held', 'ra', 'needs changes'])
  same('replace: and answers for no approval', gateFor([work, asked, loose, waiter], waiter, loose), undefined)
  same('replace: one that names the review it replaces answers for it',
    [gate([work, asked, again, waiter], 'ra'), gateFor([work, asked, again, waiter], waiter, again)], [['open', 'rb', undefined], 'ra'])
  same('replace: the review itself answers for its own approval, ordinary work for none',
    [gateFor([work, asked, waiter], waiter, asked), gateFor([work, asked, waiter], waiter, work)], ['ra', undefined])
  const thrice = review('rc', ['w1'], { replaces: 'rb' })
  same('replace: a chain is the review and every one done again after it, in the order handed out',
    [ids(chainOf([work, asked, again, thrice], 'ra')), ids(chainOf([work, asked, again, thrice], 'rb')), ids(chainOf([work], 'r9'))], [['ra', 'rb', 'rc'], ['rb', 'rc'], []])
  same('replace: a replacement of a replacement answers for the first approval', gateFor([work, asked, again, thrice, waiter], waiter, thrice), 'ra')
  const other = review('rz', ['w1'])
  const elsewhere = review('ry', ['w1'], { replaces: 'rz' })
  same('replace: one that replaces another review answers for none', gateFor([work, asked, other, elsewhere, waiter], waiter, elsewhere), undefined)
  same('replace: the newest one decides, even against an earlier acceptance',
    gate([work, review('ra', ['w1']), review('rb', ['w1'], { verdict: 'needs changes', replaces: 'ra' })], 'ra'), ['held', 'rb', 'needs changes'])
  same('replace: one still under way puts the approval back to waiting',
    gate([work, review('ra', ['w1']), review('rb', ['w1'], { verdict: undefined, independent: undefined, replaces: 'ra' }, { status: 'running' })], 'ra'), ['waiting', 'rb', undefined])
  for (const status of ['failed', 'cancelled'] as const) {
    same(`replace: one that ended ${status} leaves the decision before it in place: a request for changes`,
      gate([work, asked, review('rb', ['w1'], { replaces: 'ra' }, { status })], 'ra'), ['held', 'ra', 'needs changes'])
    same(`replace: one that ended ${status} leaves an earlier acceptance open`,
      gate([work, review('ra', ['w1']), review('rb', ['w1'], { replaces: 'ra' }, { status })], 'ra'), ['open', 'ra', undefined])
  }
  const retried = [work, asked, review('rb', ['w1'], { replaces: 'ra' }, { status: 'failed' }), review('rc', ['w1'], { replaces: 'ra' })]
  same('replace: after one that failed, another one can still answer for the approval', [answering(retried, 'ra')?.id, gate(retried, 'ra')], ['rc', ['open', 'rc', undefined]])
  same('replace: a loop of replacements, possible only in a damaged record, ends',
    ids(chainOf([review('x', ['w1'], { replaces: 'y' }), review('y', ['w1'], { replaces: 'x' })], 'x')), ['x', 'y'])

  // ───────────── what a task still waits for ─────────────
  const pre = [task('p1'), task('p2', { status: 'running' }), task('p3', { status: 'failed' }), task('p4', { status: 'cancelled' }), asked]
  const behind = { after: ['p1', 'p2', 'p3', 'p4', 'p9'], afterApproval: ['ra'] }
  same('waits: every prerequisite that did not end done is unfinished: running, failed (partial), called off, unknown', unfinished(pre, behind), ['p2', 'p3', 'p4', 'p9'])
  same('waits: and every approval that does not stand', waitsOf(pre, behind), ['p2', 'p3', 'p4', 'p9', 'ra'])
  same('waits: a review named both ways waits once, as an approval, though it finished',
    [unfinished(pre, { after: ['ra'], afterApproval: ['ra'] }), waitsOf(pre, { after: ['ra'], afterApproval: ['ra'] })], [[], ['ra']])
  same('waits: nothing named, nothing to wait for', [unfinished(pre, {}), waitsOf(pre, {})], [[], []])
  same('waits: an approval that stands is not waited for', waitsOf([work, ok], { after: ['w1'], afterApproval: ['r1'] }), [])

  // A task cannot wait on itself or on what it was handed out under (hub.ts refuses that with handedOutUnder).
  const tree = [task('top', { status: 'running', to: 'lead' }), task('mid', { status: 'running', parentTaskId: 'top' }), task('sib', { parentTaskId: 'top' })]
  same('self-wait: on the task it is handed out under', handedOutUnder(tree, 'mid', ['mid']), 'mid')
  same('self-wait: or on one that task was handed out under', handedOutUnder(tree, 'mid', ['sib', 'top']), 'top')
  same('self-wait: a sibling, a task at the top or no ids are fine',
    [handedOutUnder(tree, 'mid', ['sib']), handedOutUnder(tree, undefined, ['mid']), handedOutUnder(tree, 'mid', [])], [undefined, undefined, undefined])

  // ───────────── who did the work, and so cannot review it ─────────────
  //   gus: g0 > pam: p0 > amy: t1 (dan had it first) > bob: t1a      cat: t2      vic: only an earlier review
  const team = [
    task('g0', { to: 'gus' }),
    task('p0', { to: 'pam', parentTaskId: 'g0' }),
    task('t1', { to: 'amy', movedFrom: 'dan', parentTaskId: 'p0' }),
    task('t1a', { to: 'bob', parentTaskId: 't1' }),
    task('t2', { to: 'cat' }),
    review('rv', ['t2'], {}, { to: 'vic' }),
  ]
  same('ancestors: nearest first', ids(ancestorsOf(team, team[3])), ['t1', 'p0', 'g0'])
  same('ancestors: a loop in a damaged record ends, and so does a parent that is gone',
    [ids(ancestorsOf([task('x', { parentTaskId: 'y' }), task('y', { parentTaskId: 'x' })], { id: 'x', parentTaskId: 'y' })), ids(ancestorsOf(team, { id: 'o', parentTaskId: 'gone' }))], [['y'], []])
  const authors = authorsOf(team, ['t1'], { self: 'r1' })
  same('independence: whoever has or first had the work, has work under it, or asked for it', sorted(authors), ['amy', 'bob', 'dan', 'gus', 'pam'])
  check('independence: someone with no part in it is independent, even with other work in the chat', independentOf(authors, { to: 'rex' }) && independentOf(authors, { to: 'cat' }))
  check('independence: nobody who had a part is', ['amy', 'bob', 'dan', 'gus', 'pam'].every((who) => !independentOf(authors, { to: who })))
  check('independence: a review that moved on from someone who had a part is not', !independentOf(authors, { to: 'rex', movedFrom: 'amy' }))
  const inside = review('r2', ['t1'], {}, { status: 'running', parentTaskId: 't1' })
  check('independence: a review handed out under the work does not count its own reviewer in', !authorsOf([...team, inside], ['t1'], { self: 'r2' }).has('rex'))
  check('independence: other work of that reviewer under it does', authorsOf([...team, inside, task('t1b', { to: 'rex', parentTaskId: 't1' })], ['t1'], { self: 'r2' }).has('rex'))
  same('independence: a review of files only, under p0: everything handed out under p0 and above it, not reviews',
    sorted(authorsOf(team, [], { parent: 'p0', self: 'r3' })), ['amy', 'bob', 'dan', 'gus', 'pam'])
  same('independence: a review of files only at the top: everyone who did work in the chat', sorted(authorsOf(team, [], { self: 'r3' })), ['amy', 'bob', 'cat', 'dan', 'gus', 'pam'])
  same('independence: a parent that names no task errs towards refusing', sorted(authorsOf(team, [], { parent: 'zz', self: 'r3' })), ['amy', 'bob', 'cat', 'dan', 'gus', 'pam'])

  // ───────────── which earlier reports an agent may read (task_status), and for how long ─────────────
  const reads = [
    task('up'),
    task('w1', { after: ['up'] }),
    review('ra', ['w1'], { verdict: 'needs changes' }),
    review('rb', ['w1'], { replaces: 'ra' }),
    task('m1', { to: 'eve', status: 'running', after: ['w1'] }),
    task('m2', { to: 'kim', status: 'running', afterApproval: ['ra'] }),
    review('m3', ['w1'], { verdict: undefined, independent: undefined }, { to: 'joe', status: 'running' }),
    task('m4', { to: 'liv', after: ['w1'] }),
    task('m5', { to: 'max', status: 'queued', after: ['w1'] }),
  ]
  check('read: the report a running task is lined up behind', mayRead(reads, 'eve', 'w1'))
  check('read: not what that report in turn rested on', !mayRead(reads, 'eve', 'up'))
  check('read: the review a running task waits on, and the one done again after it', mayRead(reads, 'kim', 'ra') && mayRead(reads, 'kim', 'rb'))
  check('read: not the work behind that approval', !mayRead(reads, 'kim', 'w1'))
  check('read: the work a running review is about', mayRead(reads, 'joe', 'w1'))
  check('read: nothing once the task is over, before it starts, or for anyone else', !mayRead(reads, 'liv', 'w1') && !mayRead(reads, 'max', 'w1') && !mayRead(reads, 'zed', 'w1'))

  // ───────────── what a reviewer is told ─────────────
  const files = [{ name: 'src/app.ts', sha256: 'a'.repeat(64), bytes: 1234 }, { name: 'README.md', sha256: 'b1c2d3e4f5a6b7c8', bytes: 1 }]
  const note = reviewNote({ of: ['t1', 't2'], files, reports: ['t1'], waiting: ['g1'], replaces: 'ra' })
  check('note: names the work, the review it replaces, and the three verdict lines, each alone on its line',
    note.startsWith('this task is a review of t1 and t2, done again after ra, and the app acts on its verdict.') &&
    ['Verdict: accept', 'Verdict: needs changes', 'Verdict: unverified'].every((l) => note.split('\n').includes(l)))
  check('note: the version as the app read it', note.includes('src/app.ts (1,234 bytes, sha256 aaaaaaaaaaaa); README.md (1 byte, sha256 b1c2d3e4f5a6); the stored report of t1.'))
  check('note: who waits for the acceptance, and that it changes no permission',
    note.includes('Waiting for your acceptance: g1. It starts only if you accept.') && note.endsWith('Your verdict changes nothing in what anyone is allowed to do.'))
  same('note: each verdict line it asks for reads back as that verdict',
    ['accept', 'needs changes', 'unverified'].map((v) => reviewVerdict(`Outcome: done\nVerdict: ${v}\nWhat I found.`)), ['accept', 'needs changes', 'unverified'])
  const bare = reviewNote({ of: [], files: [], reports: [], waiting: [] })
  check('note: a review of files only names no tasks, and no version it has not read', bare.startsWith('this task is a review, and the app acts on its verdict.') && !bare.includes('What is under review'))
  const many = reviewNote({ of: ['t1'], files: Array.from({ length: 10 }, (_, i) => ({ name: `f${i}.ts`, sha256: 'c'.repeat(64), bytes: 2 })), reports: [], waiting: ['g1', 'g2'] })
  check('note: at most eight files by name, then how many more', many.includes('f7.ts') && !many.includes('f8.ts') && many.includes('2 more files') && many.includes('They start only if you accept.'))

  // ───────────── what is said about a held task ─────────────
  const held: HeldFacts = { task: { id: 'g1', title: 'Publish the approved cut' }, owner: 'Eve', review: 'ra', reviewer: 'Rex', why: 'needs changes', canReplace: true }
  const notice = heldNotice(held)
  check('held: whoever handed it out is told why, and how to release it: a review that names the one it replaces',
    notice.includes('task g1 ("Publish the approved cut", with Eve) is held. It needs the approval of review ra, and Rex asked for changes.') &&
    notice.includes('review: { replaces: "ra" }') && notice.includes('To drop it now, use cancel_task.'))
  check('held: someone who cannot hand that out is told who can', heldNotice({ ...held, canReplace: false }).includes('Whoever handed out ra can hand that out (review: { replaces: "ra" })'))
  same('held: each reason in words for the person',
    (['needs changes', 'not independent', 'stale', 'unverified'] as const).map((why) => heldLine({ ...held, why, detail: why === 'stale' ? 'src/app.ts changed' : undefined })),
    [
      '"Publish the approved cut" is held: Rex asked for changes. It starts once a new review accepts.',
      '"Publish the approved cut" is held: Rex had a part in the work under review, so the review does not count. It starts once a new review accepts.',
      '"Publish the approved cut" is held: what Rex accepted is no longer there as it was (src/app.ts changed). It starts once a new review accepts.',
      '"Publish the approved cut" is held: Rex gave no acceptance. It starts once a new review accepts.',
    ])
  check('held: the line for the person names people and the title, not task ids', !/\b(?:g1|ra)\b/.test(heldLine(held)))
  same('held: what a task called off for it says', droppedWords({ review: 'ra', why: 'stale', by: 'Lead' }),
    'Not started. It needed the approval of ra, which it did not get (stale), and Lead finished with no new review under way.')

  // ───────────── a report that is too long ─────────────
  const long = Array.from({ length: 400 }, (_, i) => `Line ${i}: ${'x'.repeat(i % 37)}`).join('\n')
  const misfits: string[] = []
  for (let limit = 48; limit <= 2400; limit += 7) {
    for (const how of [undefined, { kept: true }, { id: 't7' }, { id: 't7', whole: long.length * 2 }]) {
      const { text, cut } = clipReport(long, limit, how)
      if (!cut || text.length !== limit || cut.to <= cut.from || !text.startsWith(long.slice(0, cut.from)) || !text.endsWith(long.slice(cut.to))) misfits.push(`${limit} ${JSON.stringify(how)}`)
    }
  }
  check('clip: a report cut to 48 characters or more is exactly that long, its beginning and its end as they were', !misfits.length, misfits.slice(0, 3).join('; '))
  const big = `Outcome: done\n${'word '.repeat(5000)}`
  same('clip: a report that fits is left alone', clipReport('Outcome: done\nShort.', HANDED), { text: 'Outcome: done\nShort.' })
  check('clip: the stored copy says how long the report was and how much is kept',
    clipReport(big, KEPT, { kept: true }).text.includes('[… middle of report omitted: it was 25,014 characters long, and the app keeps 20,000: its beginning and its end …]'))
  check('clip: a copy shown to someone says how much is shown and how to read all of it',
    clipReport(big, HANDED, { id: 't7' }).text.includes('[… middle of report omitted: 6,000 of 25,014 characters are shown. Read all of it with task_status, id "t7" …]'))
  check('clip: and of a stored copy that was cut already, how long the report itself was',
    clipReport(big.slice(0, KEPT), HANDED, { id: 't7', whole: big.length }).text.includes('6,000 of 20,000 stored characters are shown (the report itself was 25,014 long). Read what is stored with task_status, id "t7"'))

  // ───────────── what a cut leaves out still says what failed or was not checked ─────────────
  same('caveats: labelled lines first, then lines that say something failed, each once',
    caveatsIn(['Outcome: done', 'The arm64 build failed twice.', 'Failed checks: the title card is misspelled.', 'Not verified:', '- the Windows installer', '2. the offline mode', 'The arm64 build failed twice.'].join('\n')),
    ['Failed checks: the title card is misspelled.', 'Not verified: the Windows installer', 'Not verified: the offline mode', 'The arm64 build failed twice.'])
  same('caveats: lines that say there is nothing of the kind, code, and the line a cut leaves are none',
    caveatsIn(['Failed checks: none', 'Not verified: n/a', 'Open issues:', '- none', 'No failures.', 'None of the checks failed.', '1,234 checks passed, 0 failed.',
      'No failures, regressions or skipped tests.', '```', 'npm test: 3 failed', '```', '[… middle of report omitted …]'].join('\n')), [])
  const flood = caveatsIn(Array.from({ length: 12 }, (_, i) => `Failed check ${i}: ${'z'.repeat(300)}`).join('\n'))
  check('caveats: at most six, each at most 200 characters', flood.length === 6 && flood.every((l) => l.length <= 200) && flood[0].endsWith('…'))

  // Regressions, 2026-12-29: the list under a heading survives blank lines and a heading without a colon, and a line
  // that says one thing is fine but another failed is a caveat.
  same('caveats: a blank line between a heading and its list, or between its items, keeps the list',
    caveatsIn('Not verified:\n\n- the Windows installer\n\n- the offline mode'), ['Not verified: the Windows installer', 'Not verified: the offline mode'])
  same('caveats: a line that is no list item still ends it', caveatsIn('Not verified:\n- the Windows installer\nFiles changed:\n- src/app.ts'), ['Not verified: the Windows installer'])
  same('caveats: a markdown or bold heading without a colon names its list',
    caveatsIn('## Not verified\n- the Windows installer\n\n**Known issues**\n\n1. the cache is not cleared'), ['Not verified: the Windows installer', 'Known issues: the cache is not cleared'])
  same('caveats: such a heading with no list under it is read as any other line',
    caveatsIn('## Not verified\nThe installer was not run.\n## Open issues\nAll good.'), ['Not verified', 'The installer was not run.'])
  same('caveats: such a heading whose list says none names nothing', caveatsIn('## Known issues\n- none\n## Failed checks\n- None.'), [])
  same('caveats: a line that says there is none of one thing, but another failed, is a caveat',
    caveatsIn('No regressions, but the Linux build failed.\nNo failures in studio57; cutui58 failed to build.\nNothing is missing. The arm64 suite timed out.'),
    ['No regressions, but the Linux build failed.', 'No failures in studio57; cutui58 failed to build.', 'Nothing is missing. The arm64 suite timed out.'])

  // Regressions, 2026-12-29: a line the cut takes no more of than its line break is shown, and is not reported as left out.
  const abc = 'aaa\nbbb\nccc'
  same('cut lines: whole lines whose words the cut leaves out', [cutLines(abc, { from: 5, to: 9 }), cutLines(abc, { from: 1, to: 2 })], ['bbb\nccc', 'aaa'])
  same('cut lines: not the line before a cut that begins on its line break, nor the one after a cut that ends on one',
    [cutLines(abc, { from: 3, to: 7 }), cutLines(abc, { from: 4, to: 8 })], ['bbb', 'bbb'])
  same('cut lines: a cut of a line break alone leaves no line out', cutLines(abc, { from: 3, to: 4 }), '')
  same('cut lines: the same with Windows line breaks', caveatsIn(cutLines('Missing: aaa\r\nMissing: bbb\r\nMissing: ccc', { from: 12, to: 28 })), ['Missing: bbb'])
  const ragged = Array.from({ length: 300 }, (_, i) => (i % 11 === 0 ? '' : `${i}:${'y'.repeat((i * 7) % 23)}`)).join('\n')
  const wrong: string[] = []
  for (let limit = 48; limit <= 3000; limit += 5) {
    const { cut } = clipReport(ragged, limit)
    if (!cut) continue
    const want: string[] = []
    let at = 0
    for (const l of ragged.split('\n')) {
      if (l && at < cut.to && at + l.length > cut.from) want.push(l)
      at += l.length + 1
    }
    if (JSON.stringify(cutLines(ragged, cut).split('\n').filter(Boolean)) !== JSON.stringify(want)) wrong.push(String(limit))
  }
  check('cut lines: exactly the lines with words inside the cut, for every cut a report gets', !wrong.length, `limits ${wrong.slice(0, 5).join(', ')}`)

  // At the hub's own size: the cut begins on the line break after a shown caveat and ends on the one before another.
  const shownLast = 'Missing: the arm64 logs.'
  const head = `Outcome: done\n${'a'.repeat(3968 - 15 - shownLast.length)}\n${shownLast}`
  const shownFirst = 'The e2e suite failed on arm64.\n'
  const tail = shownFirst + 'z'.repeat(2000 - shownFirst.length)
  const report = `${head}\n${'m'.repeat(1500)}\nNot verified: the Windows installer\n${'m'.repeat(1500)}\n${tail}`
  const handed = clipReport(report, HANDED)
  check('omitted: the fixture cuts on both line breaks, and both boundary caveats are shown',
    handed.cut?.from === head.length && handed.cut?.to === report.length - tail.length && handed.text.includes(shownLast) && handed.text.includes(shownFirst))
  same('omitted: only what the cut really leaves out is reported as not shown', cutCaveats(report, HANDED), ['Not verified: the Windows installer'])

  // The hub's two cuts, as it makes them: the stored copy keeps 20,000 characters and keeps what it lost said about
  // failed checks; a copy handed on shows 6,000, and says what the part it does not show says.
  const steps = (n: number): string => Array.from({ length: n }, (_, i) => `Step ${i} done.`).join('\n')
  const whole = ['Outcome: done', steps(400), 'Failed checks: the soundtrack of reel 3 is silent.', steps(1200), 'Not verified:', '', '- the Windows installer', steps(500), 'The e2e suite failed on arm64.'].join('\n')
  const kept = clipReport(whole, KEPT, { kept: true })
  const lost = kept.cut ? caveatsIn(cutLines(whole, kept.cut)) : []
  const shown = clipReport(kept.text, HANDED, { id: 't7', whole: whole.length })
  const notShown = shown.cut ? caveatsIn(cutLines(kept.text, shown.cut)) : []
  same('omitted: what the stored copy lost, and what the handed copy does not show, in the report\'s own words',
    [lost, notShown], [['Not verified: the Windows installer'], ['Failed checks: the soundtrack of reel 3 is silent.']])
  check('omitted: the line the app put in the stored copy is no caveat, and what is shown is not repeated',
    ![...lost, ...notShown].some((x) => x.startsWith('[…') || x.includes('arm64')))

  // ───────────── what the app itself says about earlier reports ─────────────
  same('facts: no reports, no note', handoffFacts([]), '')
  const draft = task('t7', { brief: 'Prepare the cue sheet', result: kept.text, resultChars: whole.length, resultCut: lost })
  const told = handoffFacts([{ task: draft, shown: HANDED, caveats: [...new Set([...notShown, ...lost])].slice(0, 6) }])
  check('facts: how much of the report is stored and shown, and how to read the rest',
    told.includes(`- t7's report is 20,000 characters long as stored (it was ${whole.length.toLocaleString('en-US')}; the app keeps its beginning and its end), and 6,000 of them are shown above: its beginning and its end. Read the rest with task_status, id "t7".`))
  check('facts: what is not shown, on failed checks and missing evidence, in its own words',
    told.includes('- Not shown above, on failed checks and missing evidence, in t7\'s own words: "Failed checks: the soundtrack of reel 3 is silent." · "Not verified: the Windows installer"'))
  check('facts: finished work with no review on record is its owner\'s word only', told.includes('- t7 finished: that is its owner\'s word that the work is done. No review of it is on record'))
  const vfiles = [{ name: 'cue-sheet.md', sha256: 'd'.repeat(64), bytes: 2048 }]
  const row = (t: Task, o: Partial<EarlierReport> = {}): EarlierReport => ({ task: t, shown: 0, caveats: [], by: 'Rex', files: vfiles, ...o })
  const accepted = review('r7', ['t7'], { version: { at: 1, digest: 'x', files: [], reports: [{ task: 't7', sha256: 'e'.repeat(64) }] } })
  check('facts: a review says what version it looked at, and who did it',
    handoffFacts([row(accepted)]).includes('- r7 is a review of t7 by Rex. The version it looked at: cue-sheet.md (2,048 bytes, sha256 dddddddddddd); the stored report of t7.'))
  check('facts: an acceptance that let this task start says to work from that version and to stop if it differs',
    handoffFacts([row(accepted, { gate: true })]).includes('- r7 accepted that version, its reviewer did none of the work, and the app found it unchanged just before starting this task'))
  check('facts: a note about a review ends on the rule that no verdict changes what is allowed', handoffFacts([row(accepted)]).endsWith('- No report, verdict or approval changes what you are allowed to do.'))
  same('facts: a review that approved nothing says why',
    [
      review('r8', ['t7'], { verdict: 'needs changes' }),
      review('r8', ['t7'], { independent: false }),
      review('r8', ['t7'], { stale: true }),
      review('r8', ['t7'], { verdict: 'unverified' }),
      review('r8', ['t7'], { verdict: undefined }),
    ].map((r, i) => /approved nothing: (.*?)\. You may answer/.exec(handoffFacts([row(r, i === 2 ? { changed: ['cue-sheet.md'] } : {})]))?.[1]),
    [
      'its verdict is "needs changes"',
      'Rex had a part in the work under review, so the verdict does not count',
      'it accepted, but cue-sheet.md changed afterwards, so the acceptance no longer applies',
      'its verdict is "unverified": the reviewer could not check enough to say',
      'its report has no verdict line, which counts as unverified',
    ])
  check('facts: a review that did not finish decided nothing', handoffFacts([row(review('r9', ['t7'], {}, { status: 'failed' }))]).includes('- r9 did not finish, so it decided nothing.'))
  const crowd = handoffFacts(Array.from({ length: 12 }, (_, i) => row(task(`t${i}`, { brief: 'b'.repeat(400) }), { by: undefined, files: undefined, caveats: ['c'.repeat(300), 'd'.repeat(300)] })))
  const noted = (crowd.match(/ was asked: /g) || []).length
  const more = Number(/\n- (\d+) more reports have no notes here\. task_status reads each\.$/.exec(crowd)?.[1])
  same('facts: bounded: whole notes for the first reports, then how many more there are', [noted > 0, noted + more], [true, 12])
  check('facts: each line at most 520 characters, a brief at most 220', crowd.split('\n').every((l) => l.length <= 520) && crowd.includes(`was asked: "${'b'.repeat(219)}…"`))
  check('facts: the whole note stays near its bound', crowd.length <= 3200 + 400, `${crowd.length} characters`)
}
