// Isolated goals on a stand-in chat. No account, network, provider or desktop window.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import type { Account, Chat, Goal, GoalInput, Item } from '../../src/shared/types'
import { goalProductsProblem, goalSourceLine, type GoalProduct } from '../../src/shared/goal-products'
import { Autopilot, CHECKER, type AutoHost } from '../../src/main/autopilot'
import { bindGoalProducts, checkGoalProducts } from '../../src/main/goal-products'
import { findTool } from '../../src/main/film-scan'
import { goalOf, NO_EXTRAS } from '../../src/renderer/src/components/chat/composer/extras'
import type { Ctx } from './ctx'

function stand(cwd: string, input: Partial<GoalInput>, judge: AutoHost['judge'] = async () => '{"met":true,"why":"The report covers the brief."}') {
  const lead = { id: 'lead', name: 'Alex' } as Account
  const chat = { id: 'goal-products', cwd, goal: null } as Chat
  const items: Item[] = []
  const sent: string[] = []
  const session = { chat, account: lead, state: { queued: 0 }, items,
    add: (item: Item) => items.push(item), enqueue: (p: { text: string }) => sent.push(p.text) }
  let finish: (() => void) | undefined
  const host: AutoHost = {
    demo: false, settings: () => ({ goalCheck: 'fresh', goalRounds: 3 }) as ReturnType<AutoHost['settings']>,
    chats: () => [chat], chat: () => chat, lead: () => lead, account: () => lead, session: () => session as never,
    unavailable: () => null, out: () => 0, preface: () => ({ text: '', itemIds: [] }),
    changed: () => { if (!chat.goal?.checking) finish?.() },
    tell: () => {}, stop: async () => {}, judge, loopRun: () => undefined,
  }
  const auto = new Autopilot(host)
  const { goal, intro } = auto.setGoal(chat, { text: 'Deliver the result', ...input })
  const report = async (): Promise<Goal['log'][number]> => {
    const done = new Promise<void>(resolve => { finish = resolve })
    auto.report(chat, lead, { state: 'met', note: 'The export is ready.' })
    auto.afterTurn(session as never, { kind: 'user' } as never, { status: 'done', resultText: 'Finished.' } as never)
    await done
    return goal.log.at(-1)!
  }
  return { auto, chat, goal, intro, report, items, sent, host }
}

export default async function goalProducts(c: Ctx): Promise<void> {
  const { check, same } = c
  const work = fs.realpathSync.native(c.work)
  const dir = fs.mkdtempSync(path.join(work, 'goal-products-'))
  const file = (name: string): GoalProduct => ({ path: name, kind: 'file' })
  const clip = (name: string): GoalProduct => ({ path: name, kind: 'video-audio' })
  const local = (name: string): string => path.join(dir, name)
  const signal = new AbortController().signal
  const unavailable = async (): Promise<string> => { throw new Error('No checker') }
  try {
    const inputs = [file('notes.txt'), clip('output/final.mp4')]
    same('no files are inferred from words in the goal or its conditions',
      goalOf({ ...NO_EXTRAS, doneWhen: 'Watch trailer.mp4' }, { rounds: 1, check: 'self' }).products, undefined)
    same('the named file and sound checks travel from the composer',
      goalOf({ ...NO_EXTRAS, products: inputs }, { rounds: 1, check: 'fresh' }).products, inputs)
    check('a report check never claims to watch or authorize a result', /never claim.*watched, heard/i.test(CHECKER) && /no check grants permission/i.test(CHECKER))
    check('legacy rounds cannot be shown as independent', /unknown/.test(goalSourceLine()))
    check('no addresses, devices, parent paths, empty names, wildcard searches or alternate streams',
      ['', ' ', '../gone', 'one/../../out', 'file:in', 'C:\\other.mp4', '//server/path', '\\\\server\\file', 'https://example.invalid/a', 'NUL.txt', '*.mp4', 'file:fork', 'folder./f'].every(name => !!goalProductsProblem([file(name)])))
    check('no duplicate paths, unknown kinds or malformed checks', !!goalProductsProblem([file('one\\file'), file('one/file')]) &&
      !!goalProductsProblem([{ path: 'out', kind: 'other' }]) && !!goalProductsProblem([null]) && !!goalProductsProblem(Array(5).fill(file('out'))))

    const legacy = stand(dir, { text: 'Explain how to export missing.mp4' }, unavailable)
    const fallback = await legacy.report()
    same('fresh unavailable retains ordinary goal behavior but credits only the lead', [fallback.met, fallback.source, fallback.files], [true, 'fallback', undefined])
    check('fallback is recorded on the transcript for evidence consumers', legacy.items.some(i => i.kind === 'auto' && i.event === 'met' && i.goalSource === 'fallback'))

    const t = stand(dir, { check: 'self', products: [file('new.txt')] })
    check('handover and first prompt carry the actual requirement', [t.intro, t.auto.brief(t.chat)].every(x => x.includes('new.txt') && x.includes('No upload')))
    let refused = 0
    for (const attempt of [
      () => t.auto.setGoal(t.chat, { text: 'Skip it' }, true),
      () => t.auto.setGoal(t.chat, { text: 'Bad name', products: [file('../other.txt')] }),
    ]) {
      try { attempt() } catch { refused++ }
    }
    check('only a valid replacement from the person can remove the requirement', refused === 2 && t.chat.goal === t.goal && t.goal.status === 'active')
    const missing = await t.report()
    check('a self report cannot close a missing file and the lead gets the gap', !missing.met && missing.source === 'self' && /new\.txt.*missing/.test(t.sent[0]))
    fs.writeFileSync(local('new.txt'), 'new output')
    const done = await t.report()
    check('the corrected file clears the next round and its result survives a save', t.goal.status === 'met' && done.met &&
      JSON.parse(JSON.stringify(t.chat)).goal.log.at(-1).files[0].bytes === 10, JSON.stringify(t.goal.log))

    const old = stand(dir, { products: [file('new.txt')], maxRounds: 1 })
    check('an independent report check cannot close an unchanged file', !(await old.report()).met && old.goal.log[0].source === 'fresh' && /not been updated/.test(old.goal.log[0].note))
    const recent = bindGoalProducts(dir, [file('near-start.txt')])!
    fs.writeFileSync(local('near-start.txt'), 'output')
    const modified = Math.floor(fs.statSync(local('near-start.txt')).mtimeMs)
    check('a fresh write survives sub-millisecond clock rounding', (await checkGoalProducts(dir, recent, modified + 1, signal))[0].state === 'passed')
    check('a copied file with an old timestamp is still stale', (await checkGoalProducts(dir, recent, modified + 60_000, signal))[0].state === 'failed')
    const empty = stand(dir, { products: [file('empty.txt')], maxRounds: 1 }, unavailable)
    fs.writeFileSync(local('empty.txt'), '')
    check('fallback cannot close an empty file', !(await empty.report()).met && empty.goal.log[0].source === 'fallback' && /empty/.test(empty.goal.note!))
    const fresh = stand(dir, { products: [file('fresh.txt')] })
    fs.writeFileSync(local('fresh.txt'), 'different')
    const good = await fresh.report()
    check('the independent report and machine check are separately identified', good.met && good.source === 'fresh' && good.files?.[0]?.state === 'passed' &&
      fresh.items.some(i => i.kind === 'auto' && i.event === 'met' && i.goalSource === 'fresh' && i.text?.includes('do not verify viewing')), JSON.stringify(good))
    const trace = stand(dir, { products: [file('trace.txt')], maxRounds: 1 })
    trace.host.proof = async () => ({ ok: false, why: 'Missing run' })
    fs.writeFileSync(local('trace.txt'), 'output')
    check('a file cannot override another app-enforced requirement', !(await trace.report()).met && /Missing run/.test(trace.goal.note!))
    const unavailableProof = stand(dir, { maxRounds: 1 })
    unavailableProof.host.proof = async () => { throw new Error('read error') }
    check('unreadable app proof is not a pass', !(await unavailableProof.report()).met && /could not read/.test(unavailableProof.goal.note!))

    const pair = bindGoalProducts(dir, [file('a.txt'), clip('b.mp4')])!
    fs.writeFileSync(local('a.txt'), 'first')
    fs.writeFileSync(local('b.mp4'), 'fixture')
    const changed = await checkGoalProducts(dir, pair, 0, signal, async () => {
      fs.appendFileSync(local('a.txt'), 'changed')
      return { state: 'passed', detail: 'Synthetic probe' }
    })
    same('a change during another file’s decode invalidates earlier evidence', changed.map(f => f.state), ['unverified', 'passed'])
    const noProbe = await checkGoalProducts(dir, pair, 0, signal, async () => { throw new Error('unavailable') })
    same('probe failures are explicitly unresolved', noProbe.map(f => f.state), ['passed', 'unverified'])
    const moved = await checkGoalProducts(work, pair, 0, signal)
    same('a saved goal cannot switch the folder behind a relative path', moved.map(f => f.state), ['unverified', 'unverified'])
    const restore = stand(dir, { products: [file('resume.txt')] })
    fs.writeFileSync(local('resume.txt'), 'updated')
    restore.chat.cwd = work
    const unresolved = await restore.report()
    check('unchecked files block completion and explain recovery', !unresolved.met && restore.goal.status === 'blocked' && /Restore/.test(unresolved.note))
    restore.chat.cwd = dir
    restore.auto.userSpoke(restore.chat)
    check('the goal can finish after the original folder is restored', (await restore.report()).met)
    const cancelled = await checkGoalProducts(dir, pair, 0, AbortSignal.abort())
    check('an aborted check never passes', cancelled.every(f => f.state === 'unverified'))
    const real = local('target')
    fs.mkdirSync(real)
    fs.writeFileSync(path.join(real, 'export.txt'), 'output')
    fs.symlinkSync(real, local('linked'), 'junction')
    const linked = bindGoalProducts(dir, [file('linked/export.txt')])!
    check('a junction is refused before probing', (await checkGoalProducts(dir, linked, 0, signal))[0].state === 'failed')

    const ffmpeg = findTool('ffmpeg')
    if (!ffmpeg) {
      check('FFmpeg unavailable here. Skipping local decode fixtures.', true)
      return
    }
    // Tiny synthetic test signals. Never read the user's clips, download media or call a provider.
    const encode = (name: string, audio?: string): void => {
      execFileSync(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=64x32:r=10:d=0.3',
        ...(audio ? ['-f', 'lavfi', '-i', audio, '-c:a', 'pcm_s16le'] : []), '-c:v', 'ffv1', local(name)],
      { windowsHide: true, timeout: 10_000 })
    }
    for (const [name, audio, expected, detail] of [
      ['video-only.mkv', undefined, false, /no audio track/i],
      ['silent.mkv', 'anullsrc=r=44100:cl=mono:d=0.3', false, /silent/],
      ['signal.mkv', 'sine=f=440:d=0.3', true, /signal/],
    ] as const) {
      const av = stand(dir, { products: [clip(name)], maxRounds: 1 })
      encode(name, audio)
      const log = await av.report()
      check('local picture and sound requirement · ' + name, log.met === expected && detail.test(log.files?.[0].detail || ''), JSON.stringify(log))
    }
    const video = stand(dir, { products: [{ kind: 'video', path: 'picture.mkv' }] })
    encode('picture.mkv')
    const picture = await video.report()
    check('an explicit picture-only requirement accepts a decoded video without claiming sound', picture.met && /not checked/.test(picture.files![0].detail))
    const damaged = stand(dir, { products: [clip('renamed.mp4')], maxRounds: 1 })
    fs.writeFileSync(local('renamed.mp4'), "ffconcat version 1.0\nfile 'signal.mkv'\n")
    check('a playlist renamed as a video cannot satisfy the requirement', !(await damaged.report()).met)
    const partial = stand(dir, { products: [{ path: 'partial.mkv', kind: 'video' }], maxRounds: 1 })
    const source = execFileSync(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=128x64:d=1:r=24', '-c:v', 'ffv1', '-f', 'matroska', 'pipe:1'],
      { windowsHide: true, timeout: 10_000 })
    fs.writeFileSync(local('partial.mkv'), source.subarray(0, Math.floor(source.length * 0.66)))
    check('a partial decode with error output cannot pass even on exit code zero', !(await partial.report()).met)
  } finally {
    // Only the uniquely created test directory, under the harness's isolated work folder.
    if (path.dirname(dir) === work && path.basename(dir).startsWith('goal-products-')) fs.rmSync(dir, { recursive: true, force: true })
  }
}
