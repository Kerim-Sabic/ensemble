// Updates that are ready before the restart (8.6): the new version is unpacked and tried beside the running one, a version
// that cannot start here is not installed, one the installer took back is not installed again by itself, and what is left
// beside the app is removed only when it is safe. Folders in temp, and an installer and app that are only words here; the
// real installer runs in scripts/check-windows-swap.mjs.
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CancellationToken } from 'builder-util-runtime'
import { busy, HeldBack, knowsPrepare, makeReady, newer, opened, runProgram, START_SLOW, tidy, type Ended, type Held, type Readiness, type Run } from '../../src/main/update-ready'
import { startUpdateChecks } from '../../src/main/updates'
import { byHand, isWatched, startCheckTarget } from '../../src/main/start-check'
import { newSince, releases } from '../../src/shared/changelog'
import type { UpdateStatus } from '../../src/shared/types'
import { updateView } from '../../src/renderer/src/components/updateView'
import type { Checks } from './ctx'

const checks: Checks = async (c) => {
  const { check, same } = c
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-update86-'))
  const there = (p: string): boolean => fs.existsSync(p)
  try {
    // ───────────── making ready ─────────────
    const dir = path.join(root, 'ensemble')
    const next = `${dir}.next`
    const installer = path.join(root, 'Setup.exe')
    const word = Buffer.from('EnsemblePrepare', 'utf16le')
    fs.mkdirSync(dir)
    fs.writeFileSync(installer, Buffer.concat([Buffer.alloc(300_000, 1), word, Buffer.alloc(1000)]))
    const old = path.join(root, 'Old.exe')
    fs.writeFileSync(old, Buffer.alloc(300_000, 1))
    same('ready: an installer from before 8.6 is known by its version details', [await knowsPrepare(installer), await knowsPrepare(old)], [true, false])

    const calls: { file: string; args: string[]; env?: NodeJS.ProcessEnv; stays?: boolean }[] = []
    const fake = (o: { prepare?: Ended; writes?: string; starts?: Ended[]; stands?: boolean }): Run => async (file, args, r) => {
      calls.push({ file, args, env: r.env, stays: r.stays })
      if (args.includes('--prepare')) {
        if (o.writes) { fs.mkdirSync(next, { recursive: true }); fs.writeFileSync(path.join(next, 'ensemble-ready.txt'), o.writes) }
        return o.prepare ?? 0
      }
      const ended = (o.starts ?? [0]).shift() ?? 1
      if (ended === 'slow' && !o.stands) fs.writeFileSync(args[0].slice('--start-check='.length), '{}')
      return ended
    }
    const make = (run: Run, room = true): Promise<Readiness> => { calls.length = 0; fs.rmSync(next, { recursive: true, force: true }); return makeReady({ installer, version: '9.9.9', dir, run, room: async () => room }) }
    const good = await make(fake({ writes: '9.9.9 ABC' }))
    same('ready: unpacked beside, tried once, and then the restart is quick', [good, calls.length, calls[0].args, path.dirname(calls[1].file)], [{ ok: true, quick: true }, 2, ['/S', '--prepare'], next])
    check('ready: the installer may finish when Ensemble quits meanwhile, the trial start may not', calls[0].stays === true && !calls[1].stays)
    const env = calls[1].env || {}
    check('ready: the trial start has invented data in a scratch folder, off the screen', env.ENSEMBLE_DEMO === '1' && env.ENSEMBLE_HIDDEN === '1' && !!env.ENSEMBLE_DATA?.startsWith(os.tmpdir()) && !there(path.dirname(env.ENSEMBLE_DATA)))
    process.env.ENSEMBLE_LEAK86 = 'x'
    await make(fake({ writes: '9.9.9 ABC' }))
    delete process.env.ENSEMBLE_LEAK86
    check('ready: nothing of this run’s own settings reaches it', !('ENSEMBLE_LEAK86' in (calls[1].env || {})))
    const bad = await make(fake({ writes: '9.9.9 ABC', starts: [1, 3221225477] }))
    check('ready: a version that fails to start twice is not installed', !bad.ok && calls.length === 3)
    same('ready: and its files go, so that the next try unpacks them anew', there(next), false)
    same('ready: the second try is without the graphics card, both when this copy runs that way', [calls.slice(1).map((x) => x.args.includes('--disable-gpu')), (calls.length = 0, await makeReady({ installer, version: '9.9.9', dir, run: fake({ writes: '9.9.9 ABC' }), argv: ['Ensemble.exe', '--disable-gpu'] }), calls[1].args.includes('--disable-gpu'))], [[false, true], true])
    const stands = await make(fake({ writes: '9.9.9 ABC', starts: ['slow', 'slow'], stands: true }))
    check('ready: one that never gets as far as a window is not taken for slow', !stands.ok && /stuck/.test(stands.why) && !there(next) && calls.length === 3, JSON.stringify(stands))
    same('ready: one bad start followed by a good one is fine', await make(fake({ writes: '9.9.9 ABC', starts: [1, 0] })), { ok: true, quick: true })
    same('ready: a computer too slow to tell does not hold an update back', [await make(fake({ writes: '9.9.9 ABC', starts: ['slow'] })), await make(fake({ writes: '9.9.9 ABC', starts: [START_SLOW] }))], [{ ok: true, quick: true }, { ok: true, quick: true }])
    const plain = async (r: Promise<Readiness>): Promise<unknown[]> => { const x = await r; return [x.ok, x.ok && x.quick, calls.length] }
    same('ready: without room for a second copy nothing is started, and the update stays the plain kind', await plain(make(fake({}), false)), [true, false, 0])
    same('ready: an installer that cannot prepare leaves the plain kind', await plain(make(fake({ prepare: 4 }))), [true, false, 1])
    same('ready: another version in the folder is not taken for this one', await plain(make(fake({ writes: '9.9.8 ABC' }))), [true, false, 1])
    calls.length = 0
    same('ready: an older installer is never asked, it would install and close the app', await plain(makeReady({ installer: old, version: '9.9.9', dir, run: fake({}) })), [true, false, 0])
    same('ready: real programs: their exit code, one that is missing, one that takes too long', [
      await runProgram(process.execPath, ['-e', 'process.exit(7)'], { ms: 20_000 }),
      await runProgram(path.join(root, 'none.exe'), [], { ms: 5000 }),
      await runProgram(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { ms: 700 }),
    ], [7, 'missing', 'slow'])
    if (process.platform === 'win32') {
      // A program in place of the installer, still at work when it is asked for.
      const at = path.join(root, 'At work.exe')
      fs.writeFileSync(at, Buffer.concat([fs.readFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ping.exe')), word]))
      const work = spawn(at, ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true })
      const over = new Promise((r) => work.once('exit', r))
      await c.until('it runs', () => busy(at))
      let asked = 0
      const waits = makeReady({ installer: at, version: '9.9.9', dir, pause: 40, run: async (_f, args) => { if (args.includes('--prepare')) asked++; return 4 } })
      await c.pause(400)
      const while_ = asked
      work.kill()
      await over
      const then = await waits
      same('ready: an installer still at work is waited for, a second one would only end', [while_, asked, then.ok && then.quick, await busy(at)], [0, 1, false, false])
    }
    check('ready: what ends a version that fails to open is the first thing the app reads, before the data folder is touched', /^import \{[^}]*cannotOpen[^}]*\} from '\.\/first-start'/.test(fs.readFileSync('src/main/index.ts', 'utf8')))
    same('ready: the trial start is asked for by one flag', [startCheckTarget(['x', '--start-check=C:/t/out.json']) !== null, startCheckTarget(['x', '--updated'])], [true, null])

    // ───────────── what is left beside the app ─────────────
    const put = (p: string, text = 'x'): void => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text) }
    const lay = (ready?: string): void => {
      for (const n of ['.next', '.old', '']) fs.rmSync(dir + n, { recursive: true, force: true })
      put(path.join(dir, 'Ensemble.exe'))
      put(path.join(`${dir}.old`, 'resources', 'app', 'a.txt'))
      put(path.join(next, 'b.txt'))
      if (ready) put(path.join(next, 'ensemble-ready.txt'), ready)
    }
    lay('9.9.9 ABC')
    same('tidy: a newer version that is ready stays for the next restart', [await tidy(dir, '9.9.8', 'next'), there(next)], [false, true])
    same('tidy: one that is in already goes', [await tidy(dir, '9.9.9', 'next'), there(next)], [true, false])
    lay()
    same('tidy: one that was cut off while unpacking goes', [await tidy(dir, '9.9.8', 'next'), there(next)], [true, false])
    put(path.join(dir, 'first-start.txt'), '9.9.9')
    same('tidy: the version before stays until the new one has opened', [await tidy(dir, '9.9.9', 'old'), there(`${dir}.old`)], [false, true])
    await opened(dir)
    same('tidy: then it goes, and nothing else', [there(path.join(dir, 'first-start.txt')), await tidy(dir, '9.9.9', 'old'), there(`${dir}.old`), there(path.join(dir, 'Ensemble.exe'))], [false, true, false, true])
    await opened(dir)
    same('tidy: nothing there is no error', await tidy(dir, '9.9.9', 'old'), false)
    if (process.platform === 'win32') {
      const real = path.join(root, 'keep')
      put(path.join(real, 'mine.txt'))
      fs.symlinkSync(real, `${dir}.old`, 'junction')
      same('tidy: a link to another folder is left alone, with what it points to', [await tidy(dir, '9.9.9', 'old'), there(path.join(real, 'mine.txt'))], [false, true])
      fs.unlinkSync(`${dir}.old`)
    }
    same('versions: by number, not by letter', [newer('8.10.0', '8.9.1'), newer('8.6.0', '8.6.0'), newer('8.6.0', '8.6.1'), newer('9.0.0-beta', '8.6.1')], [true, false, false, true])

    // ───────────── a version that is held back ─────────────
    const file = path.join(root, 'update-held.json')
    const h = new HeldBack(file, '9.9.8', ['Ensemble.exe', '--update-undone=9.9.9'])
    same('held: what the installer took back is remembered', [h.get(), new HeldBack(file, '9.9.8').get()], [{ version: '9.9.9', why: 'undone' }, { version: '9.9.9', why: 'undone' }])
    same('held: forgotten once it, or a newer one, runs', [new HeldBack(file, '9.9.9').get(), there(file)], [undefined, false])
    same('held: only a version is taken from the command line', new HeldBack(file, '9.9.8', ['--update-undone=..\\..\\x']).get(), undefined)

    const left = path.join(root, 'not-installed.txt')
    const after = (says: string, argv: string[] = [], now = '9.9.8') => { fs.writeFileSync(left, says); const x = new HeldBack(file, now, argv, left); return [x.get(), x.news, there(left)] }
    const kept = { version: '9.9.9', why: 'files' }
    same('held: what the installer left as it was is told once and not tried again by itself', [after('9.9.9 files'), [new HeldBack(file, '9.9.8', [], left).get(), new HeldBack(file, '9.9.8', [], left).news]], [[kept, kept, false], [kept, undefined]])
    same('held: a folder in use, too', after('9.9.9 held')[1], { version: '9.9.9', why: 'held' })
    same('held: not once that version is in, and nothing else is believed', [after('9.9.9 files', [], '9.9.9'), after('9.9.9 rm'), after('..\\x files')], [[undefined, undefined, false], [undefined, undefined, false], [undefined, undefined, false]])

    // ───────────── who is watching a start ─────────────
    const seen = (o: Partial<Parameters<typeof isWatched>[0]>): boolean => isWatched({ argv: ['Ensemble.exe'], trial: false, note: true, up: 2, ...o })
    same('start: an error ends it only when an installer opened it and still looks, or when it is a trial', [
      seen({ argv: ['Ensemble.exe', '--updated', '--first-start'] }), seen({ argv: ['Ensemble.exe', '--first-start'] }), seen({ trial: true, note: false }),
      seen({}), seen({ argv: ['Ensemble.exe', '--updated'] }), seen({ argv: ['Ensemble.exe', '--first-start'], note: false }), seen({ argv: ['Ensemble.exe', '--first-start'], up: 70 }),
    ], [true, true, true, false, false, false, false])
    same('start: closed by hand in the first moments, not with a page that stayed empty or after a good while', [byHand(4), byHand(4, 900), byHand(9, 3500), byHand(25)], [true, true, false, false])

    // ───────────── the whole way, with the updater ─────────────
    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    const scenario = (ready: () => Promise<Readiness>, start?: Held) => {
      const driver = Object.assign(new EventEmitter(), {
        autoDownload: false, autoInstallOnAppQuit: false, installs: 0, downloads: 0,
        checkForUpdates: async () => ({}), downloadUpdate: async () => { driver.downloads++; return [] }, quitAndInstall: () => { driver.installs++ },
      })
      let hold = start
      let rooms = 0
      const seen: UpdateStatus[] = []
      let fire: (() => void) | undefined
      const actions = startUpdateChecks(driver as never, {
        createToken: () => new CancellationToken(), show: (s) => seen.push(s), log: () => {}, current: () => {},
        room: async () => { rooms++; return { drive: 'C:\\', free: 1, needed: 2 } },
        ready, held: { get: () => hold, set: (x) => { hold = x } },
        schedule: (run) => { fire = run; return () => { fire = undefined } },
      })
      const info = { version: '9.9.9', downloadedFile: installer }
      const arrive = async (): Promise<void> => { driver.emit('update-available', info); driver.emit('update-downloaded', info); await tick(); await tick() }
      return { driver, actions, seen, state: () => seen.at(-1), hold: () => hold, rooms: () => rooms, arrive, fire: () => fire?.() , info }
    }
    let let1!: (r: Readiness) => void
    const s1 = scenario(() => new Promise((r) => { let1 = r }))
    s1.actions.check()
    await s1.arrive()
    await s1.actions.install()
    same('flow: while it is being made ready, neither a restart nor quitting installs', [s1.state(), s1.driver.installs, s1.driver.autoInstallOnAppQuit], [{ state: 'preparing', version: '9.9.9' }, 0, false])
    let1({ ok: true, quick: true })
    await tick()
    same('flow: then it is ready, the quick kind, also on quit', [s1.state(), s1.driver.autoInstallOnAppQuit], [{ state: 'ready', version: '9.9.9', quick: true }, true])
    s1.actions.check()
    s1.driver.emit('update-available', s1.info)
    same('flow: the next look at the feed keeps it so, without a second download', [s1.state(), s1.driver.downloads], [{ state: 'ready', version: '9.9.9', quick: true }, 1])
    await s1.actions.install()
    same('flow: the restart asks for no more room, it is unpacked already', [s1.driver.installs, s1.rooms(), s1.state()], [1, 0, { state: 'installing', version: '9.9.9', quick: true }])

    const s2 = scenario(async () => { throw new Error('unreadable') })
    s2.actions.check()
    await s2.arrive()
    same('flow: when making ready goes wrong, the update is there as before', s2.state(), { state: 'ready', version: '9.9.9' })
    await s2.actions.install()
    same('flow: and that kind still looks at the room first', [s2.rooms(), s2.driver.installs, s2.state()?.state], [1, 0, 'failed'])

    const s3 = scenario(async () => ({ ok: false, why: 'no window' }))
    s3.fire()
    await s3.arrive()
    same('flow: a version that does not start here is said, held and never armed', [s3.state(), s3.hold(), s3.driver.autoInstallOnAppQuit], [{ state: 'failed', reason: 'start', version: '9.9.9' }, { version: '9.9.9', why: 'start' }, false])
    s3.fire()
    await s3.arrive()
    same('flow: it is not fetched again by itself', [s3.driver.downloads, s3.state()], [1, { state: 'failed', reason: 'start', version: '9.9.9' }])
    s3.actions.check()
    await s3.arrive()
    same('flow: Try again does try again', s3.driver.downloads, 2)

    const s4 = scenario(async () => ({ ok: true, quick: true }), { version: '9.9.9', why: 'undone' })
    s4.fire()
    await s4.arrive()
    same('flow: one that was taken back waits for the person', [s4.driver.downloads, s4.state()], [0, { state: 'failed', reason: 'undone', version: '9.9.9' }])
    s4.actions.check()
    await s4.arrive()
    same('flow: asked for, it is tried, and no longer held when it starts', [s4.state()?.state, s4.hold()], ['ready', undefined])
    const s5 = scenario(async () => ({ ok: true, quick: true }), { version: '9.9.8', why: 'undone' })
    s5.fire()
    await s5.arrive()
    same('flow: a newer version than the one held comes as usual', s5.state()?.state, 'ready')
    s5.driver.emit('update-available', s5.info)
    const s7 = scenario(async () => ({ ok: true, quick: true }), { version: '9.9.9', why: 'files' })
    s7.fire()
    await s7.arrive()
    same('flow: one the installer could not unpack is not fetched again by itself', [s7.driver.downloads, s7.state()], [0, { state: 'failed', reason: 'files', version: '9.9.9' }])
    check('words: both say what to do, and that the version there is unchanged', (['files', 'held'] as const).every((reason) => { const x = updateView({ state: 'failed', reason, version: '9.9.9' }); return x.card && x.actions[0] === 'check' && /unchanged/.test(x.detail) && /Try again/.test(x.detail) }))

    // ───────────── words ─────────────
    const s6 = scenario(async () => ({ ok: true, quick: true }))
    s6.actions.check()
    s6.driver.emit('update-available', s6.info)
    s6.driver.emit('download-progress', { percent: 31.2, transferred: 5.4 * 1024 ** 2, total: 17.2 * 1024 ** 2, bytesPerSecond: 0.5 * 1024 ** 2 })
    same('words: how much of the download is there, and how long it still takes', updateView(s6.state()).detail, '5.4 MB of 17.2 MB · about 25 s left. Keep working.')
    s6.driver.emit('download-progress', { percent: 99, transferred: 17.1 * 1024 ** 2, total: 17.2 * 1024 ** 2, bytesPerSecond: 1024 ** 2 })
    same('words: the last moments need no number', updateView(s6.state()).detail, '17.1 MB of 17.2 MB. Keep working.')
    const v = (u: UpdateStatus) => updateView(u)
    check('words: getting ready says that work can go on', /Getting Ensemble 9\.9\.9 ready/.test(v({ state: 'preparing', version: '9.9.9' }).title) && /Keep working/.test(v({ state: 'preparing', version: '9.9.9' }).detail) && v({ state: 'preparing', version: '9.9.9' }).card)
    check('words: seconds are promised only when it is ready beside', /few seconds/.test(v({ state: 'ready', version: '9.9.9', quick: true }).detail) && !/seconds/.test(v({ state: 'ready', version: '9.9.9' }).detail))
    check('words: a version that cannot start, or came back, says that nothing was lost', /9\.9\.9 couldn’t start/.test(v({ state: 'failed', reason: 'start', version: '9.9.9' }).title) && /Nothing was changed/.test(v({ state: 'failed', reason: 'start' }).detail) && /chats and notes/.test(v({ state: 'failed', reason: 'undone' }).detail))

    // ───────────── what is new ─────────────
    const text = '# Changelog\n\nIntro\n\n## 9.2.0 (2026-12-30)\n\n- **B.** Two\n\n## 9.1.0 (2026-12-29)\n\n- One\n\n### Small\n\n- x\n\n## 9.0.0 (2026-12-20)\n\n- Zero\n'
    const all = releases(text)
    same('new: the changelog is read into its versions', all.map((r) => [r.version, r.date, r.body.split('\n')[0]]), [['9.2.0', '2026-12-30', '- **B.** Two'], ['9.1.0', '2026-12-29', '- One'], ['9.0.0', '2026-12-20', '- Zero']])
    check('new: a smaller heading stays inside its version', all[1].body.includes('### Small'))
    const names = (now: string, before?: string) => newSince(all, now, before).map((r) => r.version)
    same('new: every version since the one before', [names('9.2.0', '9.0.0'), names('9.1.0', '9.0.0'), names('9.2.0')], [['9.2.0', '9.1.0'], ['9.1.0'], ['9.2.0']])
    same('new: a build without notes of its own shows the last ones', names('9.2.5', '9.2.0'), ['9.2.0'])
    const real = releases(fs.readFileSync('CHANGELOG.md', 'utf8'))
    check('new: the changelog of this version can be read', real.length > 10 && real.every((r) => r.body.length > 20))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
export default checks
