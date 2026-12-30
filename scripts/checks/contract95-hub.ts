// Task contracts: what a review is, what an approval waits for, who may read an earlier report and
// what travels with a report that was cut. The rules alone first (src/shared/task-contract.ts,
// src/main/review-version.ts, src/main/handoff.ts), then the scheduler on a scripted team for the
// cases scripts/checks/agent-quality-integration.ts does not cover. No model is called.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { admitAssignment } from '../../src/main/handoff'
import { toolText, type TurnInput } from '../../src/main/providers/types'
import { changedSince, digestFiles, placeFiles, reportDigests, versionOf, type Digests } from '../../src/main/review-version'
import { answering, approved, authorsOf, caveatsIn, chainOf, clipReport, gateOf, handedOutUnder, heldWhy, independentOf, mayRead, rememberOwner, taskIds, unfinished, waitsOf } from '../../src/shared/task-contract'
import type { Account, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, chatId: 'c', title: id, brief: `Do ${id}.`, from: 'lead', to: 'ada', status: 'done', createdAt: 1, ...o })
const review = (id: string, of: string[], o: Partial<Task> = {}, r: Partial<NonNullable<Task['review']>> = {}): Task =>
  task(id, { to: 'rev', ...o, review: { of, verdict: 'accept', independent: true, ...r } })

function rules(c: Ctx): void {
  const { check, same } = c

  // ----- ids -----
  same('task ids are read from a list or one string, each once and in lower case', [taskIds(['T1', ' t2 ', 't1']), taskIds('t3, T4  t3'), taskIds(undefined), taskIds(null)], [['t1', 't2'], ['t3', 't4'], [], []])

  // ----- a report that is too long -----
  const long = `Opening.\n${'First reel. '.repeat(900)}\nFailed checks: cue 27 is silent.\n${'Last reel. '.repeat(900)}End of sheet.`
  const plain = clipReport(long, 6000)
  const shown = clipReport(long, 6000, { id: 't7' })
  const kept = clipReport(long, 6000, { kept: true })
  same('a cut report is exactly as long as its limit, whatever the line in between says', [plain.text.length, shown.text.length, kept.text.length], [6000, 6000, 6000])
  check('it keeps its beginning and its end', [plain, shown, kept].every((x) => x.text.startsWith('Opening.') && x.text.endsWith('End of sheet.')))
  check('the plain line is the one a cut always had', plain.text.includes('[… middle of report omitted …]'))
  check('a copy shown to someone else says how much there is and how to read it', shown.text.includes(`${long.length.toLocaleString('en-US')} characters`) && shown.text.includes('task_status, id "t7"'), shown.text.slice(3700, 4000))
  check('the copy the app keeps says how long the report was', kept.text.includes(`it was ${long.length.toLocaleString('en-US')} characters long`))
  same('a report that fits is not touched', clipReport('short', 6000, { id: 't7' }), { text: 'short' })
  check('the cut says which stretch is missing', !!plain.cut && long.slice(0, plain.cut.from) + long.slice(plain.cut.to) === plain.text.replace('\n[… middle of report omitted …]\n', ''))

  // ----- failed checks and missing evidence, in the report's own words -----
  same('labelled lines come first, then lines that say something failed; "none" is not a finding', caveatsIn([
    'Outcome: done',
    'All 14 tests pass, no failures.',
    'Failed checks: none',
    'Not verified: the Windows build',
    'The upload step timed out twice.',
    'Missing evidence:',
    '- no recording of the second take',
    '- none',
    '```',
    'Failed checks: inside a code fence',
    '```',
  ].join('\n')), ['Not verified: the Windows build', 'Missing evidence: no recording of the second take', 'The upload step timed out twice.'])
  check('it is bounded', caveatsIn(Array.from({ length: 40 }, (_, i) => `Failed checks: item ${i} ${'x'.repeat(400)}`).join('\n')).every((l, _, all) => l.length <= 200 && all.length === 6))

  // ----- who did the work -----
  const made = [
    task('t1', { to: 'ada' }),
    task('t2', { to: 'bo', parentTaskId: 't1' }),
    task('t3', { to: 'cy', movedFrom: 'dee' }),
    task('t4', { to: 'eve', parentTaskId: 't9' }),
    task('t9', { to: 'fay' }),
    review('t5', ['t3']),
  ]
  same('authors of a reviewed task: its owner, whoever worked under it, and whoever had it before it moved', [...authorsOf(made, ['t1'])].sort(), ['ada', 'bo'])
  same('and whoever it was handed out under', [...authorsOf(made, ['t4'])].sort(), ['eve', 'fay'])
  same('a task that changed hands has two authors', [...authorsOf(made, ['t3'])].sort(), ['cy', 'dee'])
  same('a review that names only files counts everyone who did a task that was not a review', [...authorsOf(made, [])].sort(), ['ada', 'bo', 'cy', 'dee', 'eve', 'fay'])
  same('or, handed out under a task, everyone under that task and above it', [...authorsOf(made, [], { parent: 't1' })].sort(), ['ada', 'bo'])
  same('a reviewer is independent only if neither it nor whoever had the review first is an author', [
    independentOf(new Set(['ada']), { to: 'rev' }), independentOf(new Set(['ada']), { to: 'ada' }), independentOf(new Set(['ada']), { to: 'rev', movedFrom: 'ada' }),
  ], [true, false, false])
  same('a task cannot be lined up behind the one it is handed out under', [handedOutUnder(made, 't2', ['t1']), handedOutUnder(made, 't2', ['t2']), handedOutUnder(made, 't2', ['t3']), handedOutUnder(made, undefined, ['t1'])], ['t1', 't2', undefined, undefined])

  // ----- approvals -----
  const st = (r: Task): string => `${approved(r)}:${r.status === 'done' ? heldWhy(r) : '-'}`
  same('only a finished, independent, unchanged acceptance approves', [
    st(review('r', ['t1'])), st(review('r', ['t1'], {}, { stale: true })), st(review('r', ['t1'], {}, { independent: false })), st(review('r', ['t1'], {}, { independent: undefined })),
    st(review('r', ['t1'], {}, { verdict: 'needs changes' })), st(review('r', ['t1'], {}, { verdict: 'unverified' })), st(review('r', ['t1'], {}, { verdict: undefined })), st(review('r', ['t1'], { status: 'running' })),
    st(task('r')),
  ], ['true:unverified', 'false:stale', 'false:not independent', 'false:not independent', 'false:needs changes', 'false:unverified', 'false:unverified', 'false:-', 'false:unverified'])
  const first = review('t5', ['t1'], {}, { verdict: 'needs changes' })
  const again = review('t6', ['t1'], { status: 'failed' }, { replaces: 't5', verdict: undefined })
  const third = review('t7', ['t1'], { status: 'running' }, { replaces: 't5', verdict: undefined })
  const chain = [task('t1'), first, again]
  same('a review and those handed out to do it again', chainOf([...chain, third], 't5').map((t) => t.id), ['t5', 't6', 't7'])
  same('a replacement that failed leaves the earlier decision in place', [answering(chain, 't5')?.id, gateOf(chain, 't5').state, gateOf(chain, 't5').why], ['t5', 'held', 'needs changes'])
  same('one that is under way answers, and has not decided', [answering([...chain, third], 't5')?.id, gateOf([...chain, third], 't5').state], ['t7', 'waiting'])
  third.status = 'done'
  third.review!.verdict = 'accept'
  same('once it accepts the approval stands', gateOf([...chain, third], 't5').state, 'open')
  same('a review that failed with nothing after it is broken, and so is a task that is no review', [gateOf([review('t5', ['t1'], { status: 'failed' })], 't5').state, gateOf([task('t1')], 't1').state, gateOf([], 't1').state], ['broken', 'broken', 'broken'])
  const waits = [task('t1', { status: 'running' }), task('t2'), first]
  same('finished and approved are counted apart', [unfinished(waits, { after: ['t1', 't2', 't5'], afterApproval: ['t5'] }), waitsOf(waits, { after: ['t1', 't2', 't5'], afterApproval: ['t5'] }), waitsOf(waits, { after: ['t2', 't5'] })], [['t1'], ['t1', 't5'], []])

  // ----- reading an earlier report -----
  const reads = [
    task('t1'), task('t2', { after: ['t1'] }), first,
    task('t8', { to: 'cy', status: 'running', after: ['t2'], afterApproval: ['t5'] }),
    task('t10', { to: 'dee', status: 'queued', after: ['t2'] }),
    review('t11', ['t1'], { to: 'eve', status: 'running' }, { replaces: 't5', verdict: undefined }),
  ]
  same('only a direct prerequisite of a task that is under way can be read', [
    mayRead(reads, 'cy', 't2'), mayRead(reads, 'cy', 't5'), mayRead(reads, 'cy', 't11'), mayRead(reads, 'cy', 't1'),
    mayRead(reads, 'dee', 't2'), mayRead(reads, 'eve', 't1'), mayRead(reads, 'eve', 't2'), mayRead(reads, 'bo', 't2'),
  ], [true, true, true, false, false, true, false, false])
}

function versions(c: Ctx): void {
  const { check, same } = c
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-contract95-'))
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-contract95-out-'))
  try {
    const file = path.join(root, 'cut.txt')
    const stamp = new Date('2026-01-01T00:00:00Z')
    const write = (text: string): void => {
      fs.writeFileSync(file, text)
      fs.utimesSync(file, stamp, stamp)
    }
    write('two bells')
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'x')
    const placed = placeFiles(['cut.txt', file, 'later.txt'], [root])
    same('files are placed in the folder they are named in, each once', 'paths' in placed ? placed.paths : placed.error, [file, path.join(root, 'later.txt')])
    check('a file outside every folder is refused, by name or by path', [placeFiles([path.join(outside, 'secret.txt')], [root]), placeFiles(['../x.txt'], [root]), placeFiles([''], [root]), placeFiles(['a'], []), placeFiles(Array.from({ length: 41 }, (_, i) => `f${i}`), [root])].every((r) => 'error' in r))
    // The same folder reached through a link, as every temporary folder is on a Mac; and a link in it that leads out.
    const linked = path.join(outside, 'linked')
    fs.symlinkSync(root, linked, 'junction')
    const byLink = placeFiles(['cut.txt', 'later.txt', 'new/deeper.txt'], [linked])
    same('a file that is not there yet has its place in a folder reached through a link too', 'paths' in byLink ? byLink.paths : byLink.error, ['cut.txt', 'later.txt', path.join('new', 'deeper.txt')].map((f) => path.join(linked, f)))
    const out = path.join(root, 'out')
    fs.symlinkSync(outside, out, 'junction')
    check('through a link that leads out of the folder nothing has a place, there or not', ['out/secret.txt', 'out/later.txt'].every((f) => 'error' in placeFiles([f], [root])))
    for (const l of [linked, out]) fs.unlinkSync(l)
    const read = (paths: string[]): Digests => {
      let out: Digests | undefined
      digestFiles(paths, [root], (d) => { out = d })
      if (!out) throw Error('small files are read in the same step')
      return out
    }
    const before = read([file, path.join(root, 'later.txt'), path.join(outside, 'secret.txt')])
    same('what is not there, or lies outside, is missing and never read', [before.files.map((f) => [f.path, f.bytes]), before.missing.length], [[[file, 9]], 2])
    const reports = reportDigests([{ id: 't1', result: 'Outcome: done' }])
    const v = versionOf(1, read([file]), reports)
    write('six bells')
    const after = changedSince(v, read([file]), reports)
    same('same name, size and date with other content is another version', [fs.statSync(file).size, after.changed, after.unsure], [9, [file], []])
    write('two bells')
    same('the same content again is the same version', changedSince(v, read([file]), reports).changed, [])
    same('a report that was replaced changes the version too', changedSince(v, read([file]), reportDigests([{ id: 't1', result: 'Outcome: done\nMore.' }])).changed, ['the report of t1'])
    fs.rmSync(file)
    same('a file that is gone has changed', changedSince(v, read([file]), reports).changed, [file])
    check('a version with a file that could not be read says so', versionOf(1, before, reports).missing?.length === 2)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(outside, { recursive: true, force: true })
  }
}

function requests(c: Ctx): void {
  const { check, same } = c
  const base = { to: 'Ada', title: 'Count', brief: 'Count the bells.', requestKey: 'k1' }
  const made = admitAssignment(base, 'lead', [])
  if (typeof made === 'string') return check('a keyed request is admitted', false, made)
  const rows = [task('t1', { handoff: made, status: 'done' })]
  const again = (extra: Record<string, unknown>): string => {
    const r = admitAssignment({ ...base, ...extra }, 'lead', rows)
    return typeof r === 'string' ? (/already recorded/.test(r) ? 'same' : /different assignment/.test(r) ? 'different' : r) : 'new'
  }
  same('a repeated key acknowledges the same request and nothing wider', [
    again({}), again({ needs: [] }), again({ afterApproval: [] }), again({ afterApproval: ['t9'] }), again({ review: { of: ['t9'] } }), again({ review: {} }), again({ needs: ['exact-revision'] }),
  ], ['same', 'same', 'same', 'different', 'different', 'different', 'different'])
  const full = { ...base, requestKey: 'k2', review: { of: ['T2', 't1'], files: ['a.txt'] }, afterApproval: 't4, T3', needs: ['Exact-Revision'] }
  const signed = admitAssignment(full, 'lead', [])
  const reordered = admitAssignment({ ...full, review: { of: ['t1', 't2'], files: ['a.txt'] }, afterApproval: ['t3', 't4'], needs: ['exact-revision'] }, 'lead', [])
  check('the same contract written another way is the same request', typeof signed !== 'string' && typeof reordered !== 'string' && signed.signature === reordered.signature)
  const other = admitAssignment({ ...full, review: { of: ['t1', 't2'], files: ['b.txt'] } }, 'lead', [])
  check('another file under review is another request', typeof signed !== 'string' && typeof other !== 'string' && signed.signature !== other.signature)
  const pair = (files: string[]) => admitAssignment({ ...base, review: { files } }, 'lead', [])
  const ab = pair(['a.txt', 'b.txt'])
  const ba = pair(['b.txt', 'a.txt', 'a.txt'])
  check('file order and duplicate paths leave the same review request', typeof ab !== 'string' && typeof ba !== 'string' && ab.signature === ba.signature)
  const owners = task('t1', { to: 'second', movedFrom: 'first' })
  rememberOwner(owners, owners.to)
  owners.to = 'third'
  same('moving an older task preserves both earlier owners', owners.previousOwners, ['first', 'second'])
  check('the first of three owners remains an author', authorsOf([owners], ['t1']).has('first'))
  check('a review cannot outlive a conflict by moving twice', !independentOf(new Set(['first']), owners))
}

async function scheduler(c: Ctx): Promise<void> {
  if (typeof c.freshHub !== 'function') return
  const { check, same } = c
  const { hub, dataDir } = await c.freshHub('contract95')
  const starts = new Map<Task, TurnInput[]>()
  hub.buildRuntime = (s) => {
    const host = s.runtimeHost()
    return {
      send(input) {
        const t = hub.tasksOf(s.chat.id).find((x) => x.id === s.currentTaskId)
        if (t) starts.set(t, [...(starts.get(t) || []), input])
      },
      steer: () => true,
      async interrupt() { host.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 }) },
      async setPermission() {},
      dispose() {},
    }
  }
  try {
    const cwd = fs.mkdtempSync(path.join(dataDir, 'work-'))
    const chat = hub.createChat({ cwd, title: 'Contracts' })
    const lead = hub.lead(chat)!
    const [author, critic, editor] = hub.accounts.accounts.filter((a) => a.enabled && !a.spawned && a.id !== lead.id && hub.accounts.isReady(a.id))
    check('the scripted team has a lead and three teammates', !!author && !!critic && !!editor)
    if (!author || !critic || !editor) return
    const session = (a: Account) => hub['session'](chat, a)
    const tool = (a: Account, name: string) => {
      const t = hub['toolsFor'](session(a)).find((x) => x.name === name)
      if (!t) throw Error(`${a.name} was not offered ${name}`)
      const schema = z.object(t.schema).strict()
      return async (args: Record<string, unknown>): Promise<string> => toolText(await t.run(schema.parse(args)))
    }
    hub.send({ chatId: chat.id, to: lead.id, text: 'Prepare the cut and have it checked.' })
    const handOut = tool(lead, 'assign_task')
    const rows = (): Task[] => hub.tasksOf(chat.id)
    const give = async (to: Account, title: string, extra: Record<string, unknown> = {}): Promise<{ task?: Task; reply: string }> => {
      const at = rows().length
      const reply = await handOut({ to: to.name, title, brief: `${title}.`, worktree: false, ...extra })
      return { task: rows()[at], reply }
    }
    const must = async (to: Account, title: string, extra: Record<string, unknown> = {}): Promise<Task> => {
      const made = await give(to, title, extra)
      if (!made.task) throw Error(`${title}: ${made.reply}`)
      return made.task
    }
    const finish = (t: Task, resultText: string): void => {
      const s = session(hub.accounts.get(t.to)!)
      if (s.currentTaskId !== t.id) throw Error(`No active turn for ${t.title} (${t.status})`)
      s.emit({ type: 'turn-end', status: 'done', resultText, durationMs: 1 })
    }

    // ----- a report longer than the app keeps -----
    const middle = 'Failed checks: the gamma pass is red.'
    const long = `Outcome: done\n${'First reel. '.repeat(1300)}\n${middle}\n${'Last reel. '.repeat(1300)}End of sheet.`
    const draft = await must(author, 'Prepare the cut')
    fs.writeFileSync(path.join(cwd, 'cut.txt'), 'two bells')
    finish(draft, long)
    same('the stored report is cut to what the app keeps, and the task says how long it was', [draft.result?.length, draft.resultChars, draft.resultCut], [20000, long.length, [middle]])
    const status = tool(lead, 'task_status')
    const stored = await status({ id: draft.id })
    const note = stored.split('End of sheet.')[1] || ''
    check('reading by id preserves the original length and omitted warning after the report',
      note.includes(`The app kept the beginning and end of this ${long.length.toLocaleString('en-US')}-character report.`) && note.includes(middle), stored.slice(-400))
    const overview = await status({})
    check('listing tasks omits report text and extracted warnings', overview.includes(draft.id) && !overview.includes('First reel.') && !overview.includes(middle) && !overview.includes('The app kept'), overview)

    // ----- who may review -----
    const n0 = rows().length
    const filesOnly = await give(author, 'Check the cut', { review: { files: ['cut.txt'] } })
    check('a review that names only files is not given to someone who did a task here', !filesOnly.task && rows().length === n0, filesOnly.reply)
    const notReview = await give(editor, 'Publish the cut', { afterApproval: [draft.id] })
    check('an approval can only be asked of a task handed out as a review', !notReview.task && /not an explicit review/.test(notReview.reply), notReview.reply)
    const nothing = await give(critic, 'Check something', { review: {} })
    check('a review says what it is of', !nothing.task, nothing.reply)
    const outside = await give(critic, 'Check the cut', { review: { of: [draft.id], files: ['../elsewhere.txt'] } })
    check('a file outside the chat folder cannot be part of a reviewed version', !outside.task && rows().length === n0, outside.reply)

    // ----- a named file that is not there -----
    const absent = await give(critic, 'Check the missing cut', { review: { of: [draft.id], files: ['missing.txt'] } })
    check('a review of a file that is not there does not start, and says why', absent.task?.status === 'failed' && !starts.has(absent.task) && /missing\.txt/.test(absent.task.result || '') && /not started/i.test(absent.reply), `${absent.task?.status}: ${absent.reply}`)
    const behind = await give(editor, 'Publish the cut', { afterApproval: [absent.task?.id || 'none'] })
    check('and nothing can be lined up behind its approval', !behind.task, behind.reply)

    // ----- held, repaired, done again -----
    const first = await must(critic, 'Check the cut', { review: { of: [draft.id], files: ['cut.txt'] } })
    const gated = await must(editor, 'Publish the cut', { afterApproval: [first.id] })
    const brief = starts.get(first)?.[0].text || ''
    check('the reviewer is told the verdict line, the version it is for, and that a verdict allows nothing', brief.includes('Verdict: accept') && brief.includes('cut.txt (9 bytes, sha256 ') && brief.includes(`the stored report of ${draft.id}`) && brief.includes('changes nothing in what anyone is allowed to do'), brief.slice(-900))
    finish(first, 'Outcome: done\nVerdict: needs changes\nThe third bell is missing.')
    same('a review that asks for changes holds the task that needs its approval', [gated.status, gated.held?.by, gated.held?.why, starts.has(gated)], ['queued', first.id, 'needs changes', false])
    const narrower = await give(critic, 'Check the cut again', { review: { of: [draft.id], files: [], replaces: first.id } })
    check('a review done again may not drop what the first one looked at', !narrower.task, narrower.reply)
    const second = await must(critic, 'Check the cut again', { review: { replaces: first.id } })
    same('a review done again takes over what the first one was of', [second.review?.of, second.review?.files, second.review?.replaces], [[draft.id], ['cut.txt'], first.id])
    const stale = await give(critic, 'Check the cut a third time', { review: { replaces: first.id } })
    check('only the latest review of a piece of work can be done again', !stale.task, stale.reply)
    finish(second, 'Outcome: partial\nVerdict: accept\nI only read half of it.')
    same('a replacement that did not finish leaves the task held as it was', [second.status, gated.status, gated.held?.by, starts.has(gated)], ['failed', 'queued', first.id, false])

    // ----- nothing left that could release it -----
    session(lead).emit({ type: 'turn-end', status: 'done', resultText: 'The cut needs another pass.', durationMs: 1 })
    same('when whoever handed it out finishes with no new review under way, a held task is called off and says why', [gated.status, /needed the approval of/.test(gated.result || ''), starts.has(gated)], ['cancelled', true, false])

    // ----- someone who cannot hand out work can still read what their own task rests on -----
    hub.updateSettings({ maxAgents: 0 })
    const names = hub['toolsFor'](session(editor)).map((t) => t.name)
    check('an agent that cannot start others still has task_status, and nothing to hand out work with', names.includes('task_status') && !names.includes('assign_task') && !names.includes('spawn_agent'), names.join(', '))
    hub.send({ chatId: chat.id, to: lead.id, text: 'Summarise the cut.' })
    const summary = await must(editor, 'Summarise the cut', { after: [draft.id] })
    const read = tool(editor, 'task_status')
    check('it reads the whole stored report of a direct prerequisite while its task runs', starts.has(summary) && (await read({ id: draft.id })).includes('End of sheet.'))
    check('and nothing else by id', !/third bell/.test(await read({ id: first.id })))
    finish(summary, 'Outcome: done\nSummary ready.')
    check('a report that fits ends with the original words', (await status({ id: summary.id })).endsWith('Summary ready.'))
    check('and nothing once its task is over', !(await read({ id: draft.id })).includes('End of sheet.'))
    await hub.stop(chat.id)
  } finally {
    await hub.dispose()
  }
}

export default async function contract95Hub(c: Ctx): Promise<void> {
  rules(c)
  versions(c)
  requests(c)
  await scheduler(c)
}
