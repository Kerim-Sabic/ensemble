// Exercise the tools as offered to the team, the real scheduler and the trace. Only the
// provider is scripted. A task counts as started when a brief reaches its runtime.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { toolText, type TurnInput } from '../../src/main/providers/types'
import type { Account, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

export default async function agentQualityIntegration(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub, dataDir } = await c.freshHub('agent-quality-integration')
  const starts = new Map<Task, TurnInput[]>()
  const sent: TurnInput[] = []
  hub.buildRuntime = (s) => {
    const host = s.runtimeHost()
    return {
      send(input) {
        sent.push(input)
        const task = hub.tasksOf(s.chat.id).find((t) => t.id === s.currentTaskId)
        if (task) starts.set(task, [...(starts.get(task) || []), input])
      },
      // Let reports join the lead's open reply so its proof covers this one request.
      steer: () => true,
      async interrupt() { host.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 0 }) },
      async setPermission() {},
      dispose() {},
    }
  }

  const scenario = (title: string) => {
    const cwd = fs.mkdtempSync(path.join(dataDir, 'draft-'))
    const chat = hub.createChat({ cwd, title })
    const lead = hub.lead(chat)!
    const [author, critic, editor] = hub.accounts.accounts.filter((a) => a.enabled && !a.spawned && a.id !== lead.id && hub.accounts.isReady(a.id))
    const session = (a: Account) => hub['session'](chat, a)
    const toolFor = (a: Account, name: 'assign_task' | 'task_status') => {
      const tool = hub['toolsFor'](session(a)).find((t) => t.name === name)
      if (!tool) throw Error(`${a.name} was not offered ${name}`)
      const schema = z.object(tool.schema).strict()
      return async (args: Record<string, unknown>) => toolText(await tool.run(schema.parse(args)))
    }
    const owner = session(lead)
    hub.send({ chatId: chat.id, to: lead.id, text: 'Prepare a transcript and report the findings. ' + title })
    const handOut = toolFor(lead, 'assign_task')
    const assign = async (to: Account, title: string, extra: Record<string, unknown> = {}): Promise<Task> => {
      const rows = hub.tasksOf(chat.id)
      const at = rows.length
      const reply = await handOut({ to: to.name, title, brief: title + '.', worktree: false, ...extra })
      if (!rows[at]) throw Error(`${title}: ${reply}`)
      return rows[at]
    }
    const finish = (task: Task, resultText: string) => {
      const s = session(hub.accounts.get(task.to)!)
      if (s.currentTaskId !== task.id || !starts.has(task)) throw Error(`No active turn for ${task.title} (${task.status})`)
      s.emit({ type: 'turn-end', status: 'done', resultText, durationMs: 1 })
    }
    const finishLead = () => {
      owner.emit({ type: 'turn-end', status: 'done', resultText: 'The report is in.', durationMs: 1 })
      const turn = owner.items.find((i) => i.kind === 'turn')
      if (!turn) throw Error('The lead did not finish its reply')
      return () => hub['proofOf'](chat, lead.id, turn.id)
    }
    return { chat, cwd, lead, author, critic, editor, handOut, assign, finish, toolFor, finishLead }
  }

  const reports = async () => {
    const { chat, lead, author, critic, editor, assign, finish, toolFor, finishLead } = scenario('Read the omitted caveat')
    const source = await assign(editor, 'Private source notes')
    finish(source, 'Outcome: done\nSource-only detail 4021.')
    const draft = await assign(author, 'Prepare the cue sheet', { after: [source.id] })
    const checkDraft = await assign(critic, 'Review the cue sheet', { after: [draft.id] })
    const repair = await assign(author, 'Address the findings', { after: [checkDraft.id] })
    const report = 'Outcome: done\n' + 'First reel. '.repeat(450) + '\nNotebook reference 173.\nFailed checks: cue 27 is silent.\n' +
      'Last reel. '.repeat(450) + 'End of sheet.'
    finish(draft, report)

    // Keep this tool across the end of the turn, just as a long-lived provider does.
    const read = toolFor(critic, 'task_status')
    const brief = starts.get(checkDraft)?.[0].text || ''
    check('the shortened handoff names the report and tells the reader how to recover it',
      brief.includes(draft.id) && brief.includes('task_status') && !brief.includes('Notebook reference') && brief.includes('End of sheet.'))
    check('a failed check survives outside the clipped narrative', brief.includes('cue 27 is silent'))
    check('the active reader can retrieve the entire direct prerequisite', (await read({ id: draft.id })).includes(report))
    check('the lead retains the full stored report', (await toolFor(lead, 'task_status')({ id: draft.id })).includes(report))
    check('an indirect prerequisite reveals neither title nor result', !/Private source notes|4021/.test(await read({ id: source.id })))
    const list = await read({})
    check('reads by id do not broaden the task list', !list.includes(source.title) && !list.includes(draft.title))
    const visible = /First reel|Notebook reference|cue 27|End of sheet/
    check('another teammate cannot read the same report', !visible.test(await toolFor(editor, 'task_status')({ id: draft.id })))
    finish(checkDraft, 'Outcome: done\nReject this cut. The soundtrack is silent. Do not publish.')
    check('access ends with the assignment', !visible.test(await read({ id: draft.id })))
    same('ordinary after lets repair work start on a completed rejection', [checkDraft.status, repair.status], ['done', 'running'])
    check('the repairer receives the objection', starts.get(repair)?.[0].text.includes('Reject this cut.'))
    const proof = finishLead()
    same('a completed legacy review confers no proof of acceptance', await proof(), null)
    await hub.stop(chat.id)
  }

  const incomplete = async () => {
    const { chat, author, critic, editor, assign, finish } = scenario('Incomplete source material')
    const input = await assign(author, 'Collect the source material')
    const waiting = await assign(critic, 'Review the material', { after: [input.id] })
    const next = await assign(editor, 'Summarize the review', { after: [waiting.id] })
    finish(input, 'Outcome: partial\nThe second source was unavailable.')
    same('ordinary after still stops the entire chain on a partial input',
      [input.status, waiting.status, next.status, starts.has(waiting), starts.has(next)],
      ['failed', 'cancelled', 'cancelled', false, false])
    await hub.stop(chat.id)
  }

  const decision = async (label: string, result: string, expected: 'accept' | 'needs changes' | 'unverified' | 'failed' | 'stale') => {
    const { chat, cwd, author, critic, editor, handOut, assign, finish, finishLead, toolFor } = scenario(label)
    const permission = chat.permission
    const draft = await assign(author, 'Prepare the transcript')
    const file = path.join(cwd, 'transcript.txt')
    // Keep path, length and mtime fixed. Only a check of the content can tell these versions apart.
    const stamp = new Date('2026-01-01T00:00:00Z')
    const write = (bells: number) => {
      fs.writeFileSync(file, `The bell rings ${bells} times.\n`)
      fs.utimesSync(file, stamp, stamp)
    }
    write(2)
    finish(draft, 'Outcome: done\nSaved transcript.txt.')
    const target = { of: [draft.id], files: ['transcript.txt'] }
    if (expected === 'accept') {
      const refused = await handOut({ to: author.name, title: 'Count the bells', brief: 'Count the bells.', worktree: false, review: target })
      check('the named author cannot review their own task', hub.tasksOf(chat.id).length === 1, refused)
    }
    // A neutral task title ensures that only the explicit assignment gives this agent a vote.
    const review = await assign(critic, 'Count the bells', { review: target })
    const gated = await assign(editor, 'Summarize the approved draft', { afterApproval: [review.id] })
    const ordinary = await assign(author, 'Record the findings', { after: [review.id] })
    same(`${label}: the named reviewer alone starts before the decision`,
      [review.to, review.status, gated.status, ordinary.status, starts.has(gated), starts.has(ordinary)],
      [critic.id, 'running', 'queued', 'queued', false, false])
    if (expected === 'accept') {
      check('the named reviewer can read a review.of target without a separate after',
        (await toolFor(critic, 'task_status')({ id: draft.id })).includes('Saved transcript.txt.'))
      same('the app binds the review to the actual bytes named in the assignment',
        review.review?.version?.files.map((f) => f.sha256), [createHash('sha256').update(fs.readFileSync(file)).digest('hex')])
    }
    if (expected === 'stale') write(3)
    finish(review, result)
    const evidence = () => hub.evidence(chat.id, { kind: 'task', taskId: review.id })
    const record = await evidence()
    const accepted = expected === 'accept'
    const done = expected !== 'failed'
    same(`${label}: ordinary after follows completion`, [review.status, ordinary.status, starts.has(ordinary)],
      done ? ['done', 'running', true] : ['failed', 'cancelled', false])
    same(`${label}: afterApproval releases only an accepted version`,
      [gated.status, starts.get(gated)?.length || 0, gated.held?.by, gated.held?.why],
      accepted ? ['running', 1, undefined, undefined] : done ? ['queued', 0, review.id, expected] : ['cancelled', 0, undefined, undefined])
    if (done) {
      same(`${label}: the trace attributes the decision to the named reviewer`,
        record.reviewed.map((r) => [r.task, r.by, r.standing, r.ok]),
        [[review.id, critic.name, accepted ? 'accepted' : expected, accepted]])
    } else {
      check(`${label}: a failed review provides no positive evidence`, !record.reviewed.some((r) => r.ok))
    }
    const proof = finishLead()
    same(`${label}: the lead's proof agrees with the gate`, !!(await proof()), accepted)
    if (expected === 'needs changes') {
      write(3)
      finish(ordinary, 'Outcome: done\nCorrected the transcript.')
      const second = await assign(critic, 'Count the bells again', { review: { ...target, replaces: review.id } })
      check('neither a repair nor a new assignment lifts the hold', !starts.has(gated) && gated.held?.by === review.id)
      finish(second, 'Outcome: done\nVerdict: accept\nThe count now matches.')
      same('a fresh acceptance releases the held task once', [gated.status, starts.get(gated)?.length, gated.held], ['running', 1, undefined])
    }
    if (accepted) {
      const input = starts.get(gated)?.[0]
      same('acceptance grants no additional permissions or native media access',
        [chat.permission, input?.origin.kind, input?.nativeVideoFor, input?.audioFor], [permission, 'peer', undefined, undefined])
      const read = toolFor(editor, 'task_status')
      check('the released worker can retrieve the review, without access to its source task',
        (await read({ id: review.id })).includes(result) && !(await read({ id: draft.id })).includes('Saved transcript.txt.'))
      finish(gated, 'Outcome: done\nSummary ready.')
      // An ordinary prerequisite deliberately delays this second release past a same-size edit.
      const delayed = await assign(editor, 'Index the approved draft', { after: [ordinary.id], afterApproval: [review.id] })
      check('acceptance cannot bypass an outstanding ordinary dependency', !starts.has(delayed) && delayed.status === 'queued')
      write(3)
      // No tool step or scheduler event has announced the edit. A fresh read must detect it.
      const changed = await evidence()
      check('an external edit makes the original decision uncertain on read',
        changed.reviewed.some((r) => r.task === review.id && r.standing === 'stale' && !r.ok) && changed.uncertain.length > 0)
      finish(ordinary, 'Outcome: done\nFindings recorded.')
      same('a replaced draft needs a fresh decision at release',
        [delayed.status, delayed.held?.by, delayed.held?.why, starts.has(delayed)], ['queued', review.id, 'stale', false])
      check('re-reading the trace cannot endorse the replacement', !(await evidence()).reviewed.some((r) => r.ok && !r.earlier))
      same('the earlier sign-off no longer proves the original reply', await proof(), null)
    }
    await hub.stop(chat.id)
  }

  const concurrent = async (secondRequest: boolean) => {
    const { chat, lead, author, critic, editor, assign, finish, finishLead } = scenario('Concurrent acceptance ' + secondRequest)
    const draft = await assign(author, 'Prepare the first report')
    finish(draft, 'Outcome: done\nThe first report.')
    const review = await assign(critic, 'Verify first report', { review: { of: [draft.id] } })
    const independent = await assign(editor, 'Compute a separate result')
    if (secondRequest) {
      finishLead()
      hub.send({ chatId: chat.id, to: lead.id, text: 'A separate question about timing.' })
    }
    finish(review, 'Outcome: done\nVerdict: accept\nThe first report is correct.')
    finish(independent, 'Outcome: done\nA separate unchecked result.')
    const e = await hub.evidence(chat.id, { kind: 'task', taskId: independent.id })
    check('a review of another assignment gives no positive evidence or credit to a concurrent task',
      !e.reviewed.some(r => r.ok) && !(await hub['approvalIn'](chat, e, independent.id)))
    const workerEnd = hub['session'](chat, editor).items.find(i => i.kind === 'turn')
    check('the unrelated worker has no independent proof for memory', !!workerEnd && !(await hub['proofOf'](chat, editor.id, workerEnd.id)))
    if (secondRequest) {
      const owner = hub['session'](chat, lead)
      owner.emit({ type: 'turn-end', status: 'done', resultText: 'Unrelated reply.', durationMs: 1 })
      const last = owner.items.filter(i => i.kind === 'turn').at(-1)
      check('a late approval for a previous request provides no proof for a new lead reply',
        !!last && !(await hub['proofOf'](chat, lead.id, last.id)))
    } else {
      check('the lead still gets proof for the request that commissioned the review', !!(await finishLead()()))
    }
    const read = (await hub.trace(chat.id)).filter(r => r.t === 'turn-end' && r.agent === lead.id).at(-1)
    check('the trace only marks a review as delivered to the reply for its own request: ' + secondRequest,
      read?.t === 'turn-end' && !!read.reports?.includes(review.id) === !secondRequest, JSON.stringify(read))
    await hub.stop(chat.id)
  }

  const queuedApproval = async (change: 'report' | 'file' | 'version' | 'none') => {
    const { chat, author, critic, editor, assign, finish, cwd } = scenario('Queued acceptance ' + change)
    const file = path.join(cwd, 'cut.txt')
    fs.writeFileSync(file, 'A')
    const source = await assign(author, 'Make cut')
    finish(source, 'Outcome: done\nA')
    const review = await assign(critic, 'Inspect cut', { review: { of: [source.id], files: ['cut.txt'] } })
    finish(review, 'Outcome: done\nVerdict: accept\nApproved letter A.')
    const busy = await assign(editor, 'Other work')
    const queued = await assign(editor, 'Use accepted cut', { afterApproval: [review.id] })
    check('waiting behind a busy agent: ' + change, !starts.has(queued))
    if (change === 'report') source.result = 'Outcome: done\nB'
    if (change === 'file') fs.writeFileSync(file, 'B')
    if (change === 'version') review.review!.version = undefined
    finish(busy, 'Outcome: done\nOther work completed.')
    same('acceptance is checked just before provider dispatch: ' + change, [starts.has(queued), queued.status, queued.held?.why],
      change === 'none' ? [true, 'running', undefined] : [false, 'queued', 'stale'])
    await hub.stop(chat.id)
  }

  const queuedPrivate = async () => {
    const { chat, critic, assign, finish } = scenario('Room change while waiting')
    const saved = hub['recall']
    try {
      const first = await assign(critic, 'Other work')
      hub['recall'] = () => 'PrivateNotebookMarker'
      const next = await assign(critic, 'Handle the next task')
      hub.rooms['host'].markShared(chat.id, { projectId: 'demo-room', role: 'host', name: 'Room', people: [], connected: false })
      finish(first, 'Outcome: done\nOther work completed.')
      check('no private excerpt survives a switch to a shared project', starts.has(next) && !starts.get(next)![0].text.includes('PrivateNotebookMarker'))
    } finally {
      hub['recall'] = saved
      await hub.stop(chat.id)
    }
  }

  const sharedPlaces = async (during: boolean) => {
    const chat = hub.createChat({ cwd: dataDir, title: 'Shared places ' + during })
    const session = hub['session'](chat, hub.lead(chat)!)
    const beforeShare = session.runtimeHost()
    const share = () => hub.rooms['host'].markShared(chat.id, { projectId: 'places', role: 'host', name: 'Room', people: [], connected: false })
    if (!during) share()
    let lookups = 0
    const previous = sent.length
    session.enqueue({ kind: 'user', origin: { kind: 'human' }, text: 'Summarize', itemIds: [], places: async () => {
      lookups++
      share()
      return { text: 'PrivatePlaceMarker', files: ['sample.ts'] }
    } })
    await new Promise<void>(done => setImmediate(done))
    beforeShare.emit({ type: 'session', sessionId: 'old-private-thread' })
    check('no delayed private provider ID survives a new shared runtime', !chat.sessions[session.account.id]?.providerSessionId)
    check('shared delivery excludes private places ' + (during ? 'after lookup' : 'before lookup'),
      sent.length > previous && !sent.at(-1)!.text.includes('PrivatePlaceMarker') && lookups === (during ? 1 : 0))
    await hub.stop(chat.id)
  }

  const failedReplacement = async () => {
    const { chat, author, critic, editor, assign, finish } = scenario('Reassess on failed replacement')
    const source = await assign(author, 'Prepare text')
    finish(source, 'Outcome: done\nA')
    const review = await assign(critic, 'Inspect text', { review: { of: [source.id] } })
    finish(review, 'Outcome: done\nVerdict: accept\nApproved letter A.')
    const second = await assign(critic, 'Second opinion', { review: { of: [source.id], replaces: review.id } })
    const queued = await assign(editor, 'Use accepted text', { afterApproval: [review.id] })
    check('the outstanding replacement pauses release', !starts.has(queued))
    finish(second, 'Outcome: partial\nUnable to finish the second review.')
    check('a failed replacement rechecks and releases an unchanged approved version once', starts.get(queued)?.length === 1 && !queued.held)
    await hub.stop(chat.id)
  }

  const edited = async (by: 'author' | 'critic') => {
    const { chat, author, critic, editor, assign, finish, cwd } = scenario('Tracked edits by ' + by)
    const pathTo = path.join(cwd, 'cut.txt')
    const write = (who: Account, value: string) => {
      const session = hub['session'](chat, who)
      fs.writeFileSync(pathTo, value)
      session.emit({ type: 'tool-start', name: 'Edit', id: 'edit-' + value, input: { file_path: pathTo } })
      session.emit({ type: 'tool-end', id: 'edit-' + value, isError: false, output: 'ok' })
    }
    const source = await assign(author, 'Write the draft')
    write(author, 'A')
    finish(source, 'Outcome: done\nA')
    const review = await assign(critic, 'Review the work', { review: { of: [source.id] } })
    const gate = await assign(editor, 'Use the result', { afterApproval: [review.id] })
    const late = by === 'author' ? await assign(author, 'Change the output') : undefined
    write(late ? author : critic, 'B')
    if (late) finish(late, 'Outcome: done\nB')
    finish(review, 'Outcome: done\nVerdict: accept\nChecked the cut.')
    check('a tracked change by the ' + by + ' blocks release of a task-only review', !starts.has(gate) && !!gate.held)
    if (by === 'author') {
      fs.writeFileSync(path.join(cwd, 'notes.txt'), 'B')
      const second = await assign(critic, 'Check updated work', { review: { of: [source.id], files: ['notes.txt'], replaces: review.id } })
      check('a replacement retains automatically tracked files', second.review?.version?.files.some(f => f.path === pathTo))
      fs.writeFileSync(pathTo, 'C')
      finish(second, 'Outcome: done\nVerdict: accept\nApproved B.')
      check('a change to an inherited file blocks release', !starts.has(gate) && gate.held?.why === 'stale')
    }
    await hub.stop(chat.id)
  }

  const heldChain = async (status: 'done' | 'error' | 'interrupted') => {
    const { chat, lead, author, critic, editor, assign, finish } = scenario('End of a held chain ' + status)
    const draft = await assign(author, 'Write text')
    finish(draft, 'Outcome: done\nReady.')
    const review = await assign(critic, 'Read the text', { review: { of: [draft.id] } })
    const held = await assign(editor, 'Use the text', { afterApproval: [review.id] })
    finish(review, 'Outcome: done\nVerdict: needs changes\nWrong version.')
    const follow = await assign(author, 'Follow the edit', { after: [held.id] })
    const last = await assign(editor, 'Read the result', { after: [follow.id] })
    hub['session'](chat, lead).emit({ type: 'turn-end', status, resultText: 'Finished.', durationMs: 1 })
    same('the held assignment and all dependent tasks close when the assigner ends ' + status,
      [held, follow, last].map(t => t.status), ['cancelled', 'cancelled', 'cancelled'])
    check('none of the blocked steps ran ' + status, ![held, follow, last].some(t => starts.has(t)))
    await hub.stop(chat.id)
  }

  const helperArtifacts = async () => {
    const { chat, cwd, author, critic, editor, assign, finish } = scenario('Nested edits')
    const root = await assign(author, 'Prepare files')
    const child = await assign(editor, 'Prepare supporting file')
    child.parentTaskId = root.id
    const file = path.join(cwd, 'support.txt')
    fs.writeFileSync(file, 'A')
    const s = hub['session'](chat, editor)
    s.emit({ type: 'tool-start', name: 'Write', id: 'support', input: { file_path: file } })
    s.emit({ type: 'tool-end', id: 'support', isError: false, output: 'ok' })
    finish(child, 'Outcome: done\nSupporting file.')
    finish(root, 'Outcome: done\nReady.')
    const review = await assign(critic, 'Check files', { review: { of: [root.id] } })
    check('an implicit review includes a file made by a nested helper', review.review?.version?.files.some(f => f.path === file))
    finish(review, 'Outcome: done\nVerdict: accept\nI checked the files.')
    fs.writeFileSync(file, 'B')
    const blocked = await assign(editor, 'Use checked files', { afterApproval: [review.id] })
    check('a replacement of the helper file blocks approval', !starts.has(blocked) && blocked.held?.why === 'stale')
    await hub.stop(chat.id)
  }

  const ownership = async () => {
    const { chat, cwd, lead, author, critic, editor, assign, finish } = scenario('Ownership across assignments')
    const draft = await assign(author, 'Prepare the first part')
    finish(draft, 'Outcome: done\nPrepared.')
    const unrelated = await assign(editor, 'Prepare a separate file')
    const file = path.join(cwd, 'another.txt')
    fs.writeFileSync(file, 'B')
    const session = hub['session'](chat, editor)
    session.emit({ type: 'tool-start', name: 'Edit', id: 'another', input: { file_path: file } })
    session.emit({ type: 'tool-end', id: 'another', isError: false, output: 'ok' })
    finish(unrelated, 'Outcome: done\nFile ready.')
    const scoped = hub['contractOf'](chat, lead, { review: { of: [draft.id], files: ['another.txt'] } })
    check('an author in a separate task cannot review their own file', typeof scoped !== 'string' && scoped.authors.has(editor.id))
    const review = await assign(critic, 'Check the text', { review: { of: [draft.id] } })
    finish(review, 'Outcome: done\nVerdict: needs changes\nFix it.')
    review.from = editor.id
    const replacement = hub['contractOf'](chat, lead, { review: { replaces: review.id } })
    check('the lead can request the replacement offered by the hold notice', typeof replacement !== 'string' && replacement.review?.of[0] === draft.id)
    await hub.stop(chat.id)
  }

  const duplicateBrief = async () => {
    const { chat, author, critic, assign, finish } = scenario('Concurrent review starts')
    const draft = await assign(author, 'Write text')
    finish(draft, 'Outcome: done\nPrepared.')
    const other = await assign(critic, 'Previous work')
    const queued = await assign(critic, 'Review the text', { review: { of: [draft.id] } })
    hub['begin'](queued)
    same('concurrent starts leave one brief for a busy reviewer', hub['session'](chat, critic).state.queued, 1)
    finish(other, 'Outcome: done\nReady.')
    finish(queued, 'Outcome: done\nVerdict: accept\nLooks good.')
    same('the queued review reached the provider once', starts.get(queued)?.length, 1)
    await hub.stop(chat.id)
  }

  const reviewBounds = async () => {
    const { chat, cwd, author, critic, editor, assign, finish } = scenario('Large set of review files')
    const source = await assign(author, 'Prepare many files')
    const s = hub['session'](chat, author)
    const changes = Array.from({ length: 41 }, (_, i) => ({ path: path.join(cwd, `part-${i}.txt`) }))
    for (const file of changes) fs.writeFileSync(file.path, 'sample')
    s.emit({ type: 'tool-start', name: 'FileChange', id: 'batch', input: { changes } })
    s.emit({ type: 'tool-end', id: 'batch', isError: false, output: 'ok' })
    finish(source, 'Outcome: done\nAll files prepared.')
    const broad = await assign(critic, 'Check all updates', { review: { of: [source.id] } })
    check('a large batch cannot be silently approved on a sample of 40 files',
      broad.status === 'failed' && !starts.has(broad) && broad.result?.includes('review.files'))
    const review = await assign(critic, 'Check the final output', { review: { of: [source.id], files: ['part-40.txt'] } })
    same('an explicit scope names the chosen output', review.review?.version?.files.map(f => f.path), [changes[40].path])
    finish(review, 'Outcome: done\nVerdict: needs changes\nFix the last part.')
    const held = await assign(editor, 'Use the output', { afterApproval: [review.id] })
    const repair = await assign(author, 'Adjust the last part')
    hub['dropHeld'](chat, hub.lead(chat)!, true)
    check('an independent repair keeps a pending decision alive', held.status === 'queued' && !!held.held)
    finish(repair, 'Outcome: done\nAdjusted.')
    const replacement = await assign(critic, 'Read again', { review: { replaces: review.id } })
    hub['dropHeld'](chat, hub.lead(chat)!, true)
    finish(replacement, 'Outcome: done\nVerdict: accept\nI checked the revised file.')
    check('a live replacement can still release the protected task', starts.get(held)?.length === 1)
    await hub.stop(chat.id)
  }

  const requirements = async () => {
    const { chat, cwd, author, critic, editor, handOut, assign, finish } = scenario('Hold work until the requested evidence is available')
    const git = path.join(cwd, '.git')
    fs.mkdirSync(git)
    const head = path.join(git, 'HEAD')
    const pinned = '1'.repeat(40)
    fs.writeFileSync(head, pinned + '\n')
    const base = { title: 'Prepare notes', brief: 'Prepare notes.', to: author.name, worktree: false, requestKey: 'notes-1' }
    const request = { ...base, needs: ['exact-revision'] }
    const source = await assign(author, base.title, request)
    same('the tool pins the current revision before starting work', [source.needs?.[0]?.commit, starts.has(source)], [pinned, true])
    const replay = await handOut(request)
    check('a repeated protected request starts no additional work', replay.includes(source.id) && hub.tasksOf(chat.id).length === 1, replay)
    for (const change of [{ needs: [] }, { afterApproval: [source.id] }, { review: { of: [source.id] } }]) {
      const reply = await handOut({ ...request, ...change })
      check('a request key cannot silently change ' + Object.keys(change)[0],
        !/already recorded/i.test(reply) && hub.tasksOf(chat.id).length === 1, reply)
    }
    const audio = await handOut({ to: 'auto', title: 'Identify the cue', brief: 'Listen to the source.', needs: ['original-audio'] })
    check('no approval for delegated audio means no listener starts', /hear|sound|audio/i.test(audio) && hub.tasksOf(chat.id).length === 1, audio)
    const delayed = await assign(critic, 'Verify notes in the same revision', { after: [source.id], needs: ['exact-revision'] })
    const independent = await assign(editor, 'Count lines in the report', { after: [source.id] })
    same('a queued task retains the original revision', [delayed.needs?.[0]?.commit, starts.has(delayed)], [pinned, false])
    fs.writeFileSync(head, '2'.repeat(40) + '\n')
    finish(source, 'Outcome: done\nOne line of notes.')
    check('a changed checkout blocks release before the target receives a turn', !starts.has(delayed) && delayed.status !== 'running')
    check('independent work can still run in the changed checkout', starts.has(independent))
    await hub.stop(chat.id)
  }

  try {
    await reports()
    await incomplete()
    for (const change of ['report', 'file', 'version', 'none'] as const) await queuedApproval(change)
    await concurrent(false)
    await concurrent(true)
    await queuedPrivate()
    await sharedPlaces(false)
    await sharedPlaces(true)
    await failedReplacement()
    for (const status of ['done', 'error', 'interrupted'] as const) await heldChain(status)
    await helperArtifacts()
    await ownership()
    await duplicateBrief()
    await reviewBounds()
    await edited('author')
    await edited('critic')
    await decision('Rejected', 'Outcome: done\nVerdict: needs changes\nThe last bell is missing.', 'needs changes')
    await decision('Unverified', 'Outcome: done\nVerdict: unverified\nThe recording was unavailable.', 'unverified')
    await decision('Missing verdict', 'Outcome: done\nI counted two bells.', 'unverified')
    await decision('Failed review', 'Only the first cue was checked.\nOutcome: partial\nVerdict: accept', 'failed')
    await decision('Edited during review', 'Outcome: done\nVerdict: accept\nI verified two bells.', 'stale')
    // A reviewer who cannot delegate still needs the input. Exercise protected handoffs too.
    hub.updateSettings({ maxAgents: 0, protectedHandoffs: true })
    await requirements()
    await decision('Accepted', 'Outcome: done\nVerdict: accept\nBoth cues match the transcript.', 'accept')
  } finally {
    await hub.dispose()
  }
}
