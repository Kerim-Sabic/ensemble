import { EventEmitter } from 'node:events'
import { CancellationToken } from 'builder-util-runtime'
import type { UpdateStatus } from '../../src/shared/types'
import { roomShort, startUpdateChecks, UPDATE_ROOM, type UpdateRoom } from '../../src/main/updates'
import type { Verdict } from '../../src/main/updatesig'
import { updateView } from '../../src/renderer/src/components/updateView'
import type { Ctx } from './ctx'

class FakeUpdater extends EventEmitter {
  autoDownload = false
  autoInstallOnAppQuit = false
  downloads = 0
  download: () => Promise<unknown> = async () => []
  token?: CancellationToken
  downloadUpdate(token?: CancellationToken) { this.token = token; this.downloads++; return this.download() }
  checks = 0
  installs = 0
  checkForUpdates() {
    this.checks++
    return this.run()
  }
  run: () => Promise<{ downloadPromise?: Promise<string[]> } | null> = async () => ({})
  restarts: [boolean, boolean][] = []
  quitAndInstall(silent: boolean, reopen: boolean) { this.installs++; this.restarts.push([silent, reopen]) }
}

function scenario(verify?: () => Promise<Verdict>, prepareInstall?: () => Promise<void>, room?: (file: string | undefined) => Promise<UpdateRoom | null>) {
  const driver = new FakeUpdater()
  const events: UpdateStatus[] = []
  let current = 0
  let pending: { run(): void; ms: number } | undefined
  const actions = startUpdateChecks(driver, {
    createToken: () => new CancellationToken(),
    verify, prepareInstall, room,
    show: state => events.push(state),
    log: () => {},
    current: () => current++,
    schedule(run, ms) {
      pending = { run, ms }
      return () => { pending = undefined }
    },
  })
  return {
    driver, actions, events,
    current: () => current,
    state: () => events.at(-1),
    delay: () => pending?.ms,
    timer: () => pending?.run,
    fire: () => pending?.run(),
  }
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve))

export default async function updates(c: Ctx): Promise<void> {
  const test = scenario()
  const { driver, actions } = test
  c.same('updater: first check waits for startup', test.delay(), 20_000)
  driver.run = async () => {
    const error = new Error('404 latest.yml')
    driver.emit('error', error)
    throw error
  }
  test.fire()
  await tick()
  c.same('updater: missing feed schedules exactly one retry', [test.state(), test.delay(), test.events.length],
    [{ state: 'retry', reason: 'check', background: true, minutes: 1 }, 60_000, 2])
  driver.run = async () => {
    driver.emit('update-not-available')
    return {}
  }
  test.fire()
  await tick()
  c.same('updater: recovered feed quietly resumes regular checks', [test.state()?.state, test.delay(), test.current()], ['current', 14400000, 0])
  actions.check()
  c.same('updater: manual check confirms the current version', test.current(), 1)
  driver.run = async () => ({})
  actions.check()
  actions.check()
  c.same('updater: ignores overlapping manual checks', driver.checks, 4)
  const info = { version: '9.9.9', downloadedFile: 'Ensemble.exe' }
  driver.emit('update-available', info)
  driver.emit('download-progress', { percent: 42.8 })
  driver.emit('download-progress', { percent: NaN })
  c.same('updater: progress reaches the renderer with a version', test.state(), { state: 'downloading', version: info.version, percent: 42 })
  actions.install()
  c.check('updater: a partial download cannot install', driver.installs === 0 && !driver.autoInstallOnAppQuit)
  driver.emit('update-downloaded', info)
  actions.install()
  actions.install()
  c.same('updater: one restart for the finished download', [driver.installs, test.state()?.state], [1, 'installing'])
  // 15 Dec 2026: a silent restart showed nothing for 3.5 minutes and looked like a crash.
  c.same('updater: Restart now runs the installer with its window showing, and asks it to open Ensemble again', driver.restarts, [[false, true]])
  driver.emit('error', new Error('Installer could not start'))
  c.same('updater: failed installation is visible', test.state(), { state: 'retry', reason: 'install', minutes: 1 })

  for (const failure of [Object.assign(new Error('write'), { code: 'ENOSPC' }), new Error('ENOSPC: no space left on device, write')]) {
    const disk = scenario()
    disk.driver.run = async () => {
      disk.driver.emit('update-available', info)
      return {}
    }
    disk.fire()
    disk.driver.emit('error', failure)
    disk.driver.emit('error', new Error('cancelled'))
    c.same('updater: a full drive explains the remedy and stops fast retries', [disk.state(), disk.delay(), disk.driver.token?.cancelled, disk.driver.autoInstallOnAppQuit],
      [{state:'failed', reason:'space'}, 14400000, true, false])
    disk.actions.check()
    disk.driver.emit('update-downloaded', info)
    await tick()
    c.same('updater: manual retry after freeing space reaches ready', disk.state()?.state, 'ready')
  }
  // Restart without room (7.0.0, 15 Dec 2026: a silent update on a nearly full drive left an app that could not start).
  const GB = 1024 ** 3
  c.same('updater room: five times the installer plus 300 MB', roomShort(380e6, [{ drive: 'C:\\', free: 2 * GB }]),
    { drive: 'C:\\', free: 2 * GB, needed: 380e6 * UPDATE_ROOM.factor + UPDATE_ROOM.extra })
  c.same('updater room: enough room on every drive', roomShort(380e6, [{ drive: 'C:\\', free: 3 * GB }, { drive: 'D:\\', free: 3 * GB }]), null)
  c.same('updater room: one drive is counted once, the short one is named', [roomShort(380e6, [{ drive: 'C:\\', free: 9 * GB }, { drive: 'c:\\', free: 0 }])?.drive, roomShort(380e6, [{ drive: 'C:\\', free: 9 * GB }, { drive: 'E:\\', free: GB }])?.drive], [undefined, 'E:\\'])
  c.same('updater room: an unreadable size or free space does not block', [roomShort(NaN, [{ drive: 'C:\\', free: GB }]), roomShort(380e6, [{ drive: 'C:\\', free: NaN }])], [null, null])
  const short: UpdateRoom = { drive: 'C:\\', free: 0.8 * GB, needed: 2.4 * GB }
  let room: UpdateRoom | null = short
  const asked: (string | undefined)[] = []
  const full = scenario(undefined, undefined, async file => { asked.push(file); return room })
  full.actions.check()
  full.driver.emit('update-available', info)
  full.driver.emit('update-downloaded', info)
  await tick()
  c.same('updater room: ready, and installs on quit while there is no restart', [full.state()?.state, full.driver.autoInstallOnAppQuit], ['ready', true])
  await full.actions.install()
  c.same('updater room: a restart without room stays open and says where and how much', [full.driver.installs, full.state(), full.driver.autoInstallOnAppQuit, asked],
    [0, { state: 'failed', reason: 'space', ...short }, false, [info.downloadedFile]])
  c.same('updater room: the words name the drive and both sizes',
    updateView(full.state()).detail, 'The update needs about 2.4 GB free on C: and 0.8 GB is free. Nothing was changed. Free up some space, then choose Try again.')
  c.same('updater room: the generic full-drive words stay for a failed download', updateView({ state: 'failed', reason: 'space' }).detail.startsWith('Free up space on your system drive'), true)
  room = null
  full.actions.check()
  full.driver.emit('update-available', info)
  c.same('updater room: Try again after freeing space is ready at once, without a new download', [full.state()?.state, full.driver.downloads], ['ready', 1])
  await full.actions.install()
  c.same('updater room: then the restart installs, once', [full.driver.installs, full.state()?.state], [1, 'installing'])
  const blind = scenario(undefined, undefined, async () => { throw new Error('statfs failed') })
  blind.actions.check()
  blind.driver.emit('update-available', info)
  blind.driver.emit('update-downloaded', info)
  await tick()
  await blind.actions.install()
  c.same('updater room: space that cannot be read does not block (the installer checks again)', blind.driver.installs, 1)

  const broken = scenario()
  broken.driver.download = async () => { throw new Error('Connection lost') }
  broken.driver.run = async () => {
    broken.driver.emit('update-available', info)
    return {}
  }
  for (const delay of [60_000, 180_000, 600_000, 14400000]) {
    broken.fire()
    await tick()
    c.same('updater: interrupted download backs off to ' + delay, broken.delay(), delay)
  }
  c.same('updater: retry exhaustion leaves a manual recovery action', broken.state(), { state: 'failed', reason: 'download' })
  broken.fire()
  await tick()
  c.same('updater: background polls do not start new retry bursts', broken.delay(), 14400000)
  broken.actions.check()
  await tick()
  c.same('updater: manual retry resets the delay', broken.delay(), 60_000)

  let finish!: (result: Verdict) => void
  const signed = scenario(() => new Promise(resolve => { finish = resolve }))
  signed.actions.check()
  signed.driver.emit('update-available', info)
  signed.driver.emit('update-downloaded', info)
  signed.actions.install()
  c.check('updater: verification holds both install paths', signed.state()?.state === 'verifying' && !signed.driver.autoInstallOnAppQuit && !signed.driver.installs)
  const old = finish
  const newer = { ...info, version: '9.9.10' }
  signed.driver.emit('update-available', newer)
  signed.driver.emit('update-downloaded', newer)
  old({ ok: true })
  await tick()
  c.check('updater: stale approval cannot release a newer installer', !signed.driver.autoInstallOnAppQuit && signed.state()?.state === 'verifying')
  finish({ ok: false, why: 'Wrong signature' })
  await tick()
  c.same('updater: rejected installer remains blocked', [signed.state(), signed.driver.autoInstallOnAppQuit],
    [{ state: 'failed', reason: 'verification' }, false])
  signed.fire()
  signed.driver.emit('update-available', newer)
  c.same('updater: rejected installer is not downloaded on every poll', [signed.driver.downloads, signed.delay()], [2, 14400000])
  signed.actions.check()
  signed.driver.emit('update-available', newer)
  signed.driver.emit('update-downloaded', newer)
  finish({ ok: true })
  await tick()
  c.check('updater: only verified replacement arms install on quit', signed.driver.autoInstallOnAppQuit && signed.state()?.state === 'ready')

  c.same('updater: ready installer still polls for withdrawals', signed.delay(), 14400000)
  signed.fire()
  signed.driver.emit('update-available', newer)
  c.same('updater: unchanged release is not downloaded again', [signed.driver.downloads, signed.state()?.state], [3, 'ready'])
  signed.actions.check()
  signed.driver.emit('update-not-available')
  await signed.actions.install()
  c.same('updater: withdrawing a release disarms both install paths', [signed.driver.autoInstallOnAppQuit, signed.driver.installs, signed.state()?.state], [false, 0, 'current'])

  const refresh = scenario()
  refresh.fire()
  refresh.driver.emit('update-available', info)
  refresh.driver.emit('update-downloaded', info)
  refresh.fire()
  refresh.driver.emit('update-available', newer)
  c.same('updater: a newer release replaces the pending one', [refresh.driver.downloads, refresh.driver.autoInstallOnAppQuit, refresh.state()?.state], [2, false, 'downloading'])
  refresh.driver.emit('update-downloaded', newer)
  refresh.actions.stop()
  await refresh.actions.install()
  c.same('updater: switching teams cannot launch an installer', [refresh.driver.autoInstallOnAppQuit, refresh.driver.installs, refresh.delay()], [false, 0, undefined])

  let stopped!: () => void
  const restart = scenario(undefined, () => new Promise(resolve => { stopped = resolve }))
  restart.fire()
  restart.driver.emit('update-available', info)
  restart.driver.emit('update-downloaded', info)
  const restartDone = restart.actions.install()
  await restart.actions.install()
  c.same('updater: NSIS waits for the database and pending writes', [restart.driver.installs, restart.driver.autoInstallOnAppQuit], [0, false])
  stopped()
  await restartDone
  c.same('updater: a clean shutdown permits one restart', restart.driver.installs, 1)
  const unsafe = scenario(undefined, async () => { throw new Error('Database still running') })
  unsafe.fire()
  unsafe.driver.emit('update-available', info)
  unsafe.driver.emit('update-downloaded', info)
  await unsafe.actions.install()
  c.same('updater: a shutdown failure leaves the installer blocked', [unsafe.driver.installs, unsafe.driver.autoInstallOnAppQuit], [0, false])

  const corrupt = scenario()
  corrupt.fire()
  corrupt.driver.emit('update-available', info)
  corrupt.driver.emit('error', Object.assign(new Error('Wrong checksum'), { code: 'ERR_CHECKSUM_MISMATCH' }))
  corrupt.fire()
  corrupt.driver.emit('update-available', info)
  c.same('updater: checksum failure blocks further automatic transfers of the same file',
    [corrupt.driver.downloads, corrupt.driver.autoInstallOnAppQuit, corrupt.state()], [1, false, { state: 'failed', reason: 'verification' }])

  const stalled = scenario()
  const replaced = scenario()
  replaced.fire()
  replaced.driver.emit('update-available', { ...info, files: [{ sha512: 'old' }] })
  replaced.driver.emit('update-downloaded', info)
  replaced.fire()
  replaced.driver.emit('update-available', { ...info, files: [{ sha512: 'new' }] })
  c.same('updater: new per-file checksum disarms the old installer even for the same version',
    [replaced.driver.downloads, replaced.driver.autoInstallOnAppQuit], [2, false])
  replaced.driver.emit('error', Object.assign(new Error('Wrong publisher'), { code: 'ERR_UPDATER_INVALID_SIGNATURE' }))
  c.same('updater: a failed Windows signature check stops retries', replaced.state(), { state: 'failed', reason: 'verification' })
  stalled.driver.run = () => new Promise(() => {})
  stalled.fire()
  c.same('updater: stalled feed has a deadline', stalled.delay(), 120000)
  stalled.fire()
  c.same('updater: a stalled check returns control to the user', [stalled.state()?.state, stalled.delay()], ['retry', 60000])
  stalled.actions.check()
  stalled.driver.emit('error', new Error('Offline'))
  c.same('updater: manual network failures stay visible', stalled.state(), { state: 'retry', reason: 'check', minutes: 1 })

  const idle = scenario()
  idle.driver.download = () => new Promise(() => {})
  idle.fire()
  idle.driver.emit('update-available', info)
  const first = idle.driver.token
  c.same('updater: a download with no progress has a five-minute deadline', idle.delay(), 300000)
  idle.driver.emit('download-progress', { percent: 1.1, transferred: 100 })
  const before = idle.events.length
  const timer = idle.timer()
  idle.driver.emit('download-progress', { percent: 1.1, transferred: 101 })
  c.check('updater: even one new byte extends the deadline', timer !== idle.timer())
  const refreshed = idle.timer()
  idle.driver.emit('download-progress', { percent: 1.1, transferred: 101 })
  c.check('updater: a repeated progress event does not extend the deadline', refreshed === idle.timer())
  c.same('updater: a slow transfer does not spam the renderer', idle.events.length, before)
  idle.fire()
  idle.driver.emit('update-downloaded', info)
  c.same('updater: a stalled transfer is cancelled, a late completion ignored, and a retry scheduled',
    [first?.cancelled, idle.state(), idle.driver.autoInstallOnAppQuit, idle.delay()],
    [true, { state: 'retry', reason: 'download', minutes: 1 }, false, 60000])
  idle.fire()
  idle.driver.emit('update-available', info)
  const next = idle.driver.token
  c.check('updater: retry has an independent cancellation token', next !== first && !next?.cancelled)
  idle.actions.stop()
  c.check('updater: stopping cancels outstanding work and timers', next?.cancelled === true && !idle.delay())
}
