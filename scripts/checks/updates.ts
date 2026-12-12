import { EventEmitter } from 'node:events'
import type { UpdateStatus } from '../../src/shared/types'
import { startUpdateChecks } from '../../src/main/updates'
import type { Verdict } from '../../src/main/updatesig'
import type { Ctx } from './ctx'

class FakeUpdater extends EventEmitter {
  autoDownload = false
  autoInstallOnAppQuit = false
  downloads = 0
  download: () => Promise<unknown> = async () => []
  downloadUpdate() { this.downloads++; return this.download() }
  checks = 0
  installs = 0
  checkForUpdates() {
    this.checks++
    return this.run()
  }
  run: () => Promise<{ downloadPromise?: Promise<string[]> } | null> = async () => ({})
  quitAndInstall() { this.installs++ }
}

function scenario(verify?: () => Promise<Verdict>, prepareInstall?: () => Promise<void>) {
  const driver = new FakeUpdater()
  const events: UpdateStatus[] = []
  let current = 0
  let pending: { run(): void; ms: number } | undefined
  const actions = startUpdateChecks(driver, {
    verify, prepareInstall,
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
  driver.emit('error', new Error('Installer could not start'))
  c.same('updater: failed installation is visible', test.state(), { state: 'retry', reason: 'install', minutes: 1 })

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
  stalled.driver.run = () => new Promise(() => {})
  stalled.fire()
  c.same('updater: stalled feed has a deadline', stalled.delay(), 120000)
  stalled.fire()
  c.same('updater: a stalled check returns control to the user', [stalled.state()?.state, stalled.delay()], ['retry', 60000])
  stalled.actions.check()
  stalled.driver.emit('error', new Error('Offline'))
  c.same('updater: manual network failures stay visible', stalled.state(), { state: 'retry', reason: 'check', minutes: 1 })
}
