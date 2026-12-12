import type { UpdateStatus } from '../shared/types'
import type { Verdict } from './updatesig'

type Download = { version: string; downloadedFile: string }
interface Updater {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(silent: boolean, reopen: boolean): void
  on(event: 'update-available', fn: (info: { version: string; sha512?: string }) => void): void
  on(event: 'download-progress', fn: (info: { percent: number }) => void): void
  on(event: 'update-downloaded', fn: (info: Download) => void): void
  on(event: 'update-not-available', fn: () => void): void
  on(event: 'error', fn: (error: Error) => void): void
}

interface Options {
  show(status: UpdateStatus): void
  log(error: unknown): void
  current(): void
  prepareInstall?(): Promise<void>
  verify?(info: Download): Promise<Verdict>
  schedule?(fn: () => void, ms: number): () => void
}

const interval = 4 * 3600_000
const delays = [60_000, 180_000, 600_000]
function later(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms)
  return () => clearTimeout(timer)
}

// One timer owns both scheduled polls and retries. The updater reports some failures
// twice (an error event and a rejected promise). A single attempt consumes one retry.
export function startUpdateChecks(updater: Updater, options: Options) {
  const schedule = options.schedule ?? later
  let cancel: (() => void) | undefined
  let status: UpdateStatus | undefined
  let retries = 0
  let manual = false
  let generation = 0
  let stopped = false
  let readyKey: string | undefined
  let rejectedKey: string | undefined
  // Decide after reading the feed. A periodic refresh must not replace a checked
  // installer with another copy of the same file, or fetch a rejected one forever.
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false

  function show(next: UpdateStatus): void {
    status = next
    options.show(next)
  }
  function poll(ms: number): void {
    cancel?.()
    cancel = schedule(() => check(false), ms)
  }
  function fail(error: unknown): void {
    if (stopped || status?.state === 'retry' || status?.state === 'failed') return
    const phase = status?.state
    if (phase === 'installing') readyKey = undefined
    options.log(error)
    generation++
    updater.autoInstallOnAppQuit = false
    const reason = phase === 'verifying' ? 'verification' : phase === 'downloading' ? 'download' : phase === 'installing' ? 'install' : 'check'
    if (phase === 'downloading' && (error as { code?: string } | null)?.code === 'ERR_CHECKSUM_MISMATCH') {
      rejectedKey = downloadKey
      show({ state: 'failed', reason: 'verification' })
      poll(interval)
      return
    }
    const delay = reason === 'verification' ? undefined : delays[retries++]
    const quiet = reason === 'check' && !manual ? { background: true } : {}
    if (delay) show({ state: 'retry', reason, ...quiet, minutes: delay / 60000 })
    else show({ state: 'failed', reason, ...quiet })
    poll(delay ?? interval)
  }
  function check(user: boolean): void {
    if (stopped || (status && !['current', 'retry', 'failed', 'ready'].includes(status.state))) return
    cancel?.()
    if (user) retries = 0
    updater.autoInstallOnAppQuit = false
    manual = user
    const attempt = ++generation
    show({ state: 'checking', manual })
    const rejected = (error: unknown) => { if (attempt === generation) fail(error) }
    cancel = schedule(() => rejected(new Error('Update feed timed out')), 120_000)
    try {
      void updater.checkForUpdates().then(result => {
        if (!result) rejected('Update service unavailable')
        else void result.downloadPromise?.catch(rejected)
      }, rejected)
    } catch (error) {
      rejected(error)
    }
  }

  updater.on('error', fail)
  updater.on('update-not-available', () => {
    if (stopped || status?.state !== 'checking') return
    readyKey = undefined
    rejectedKey = undefined
    updater.autoInstallOnAppQuit = false
    retries = 0
    show({ state: 'current' })
    if (manual) options.current()
    poll(interval)
  })
  let downloadKey: string | undefined
  updater.on('update-available', info => {
    if (stopped || !status || !['checking', 'verifying'].includes(status.state)) return
    cancel?.()
    const key = JSON.stringify([info.version, info.sha512])
    if (key === readyKey) {
      retries = 0
      updater.autoInstallOnAppQuit = true
      show({ state: 'ready', version: info.version })
      poll(interval)
      return
    }
    readyKey = undefined
    updater.autoInstallOnAppQuit = false
    if (key === rejectedKey && !manual) {
      show({ state: 'failed', reason: 'verification' })
      poll(interval)
      return
    }
    if (key !== downloadKey) retries = 0
    downloadKey = key
    const active = ++generation
    show({ state: 'downloading', version: info.version })
    void updater.downloadUpdate().catch(error => { if (active === generation) fail(error) })
  })
  updater.on('download-progress', ({ percent }) => {
    if (stopped || status?.state !== 'downloading' || !Number.isFinite(percent)) return
    const value = Math.max(0, Math.min(100, Math.floor(percent)))
    if (value !== status.percent) show({ ...status, percent: value })
  })
  updater.on('update-downloaded', info => {
    if (stopped || status?.state !== 'downloading' || status.version !== info.version) return
    const mine = ++generation
    show({ state: 'verifying', version: info.version })
    async function finish(): Promise<void> {
      if (options.verify) {
        const result = await options.verify(info)
        if (mine !== generation || status?.state !== 'verifying') return
        if (!result.ok) {
          rejectedKey = downloadKey
          return fail(result.why)
        }
      }
      readyKey = downloadKey
      rejectedKey = undefined
      updater.autoInstallOnAppQuit = true
      // BaseUpdater normally attaches this immediately after update-downloaded. A
      // signature check finishes later, so arm its idempotent handler at that point.
      ;(updater as Updater & { addQuitHandler?(): void }).addQuitHandler?.()
      retries = 0
      show({ state: 'ready', version: info.version })
      poll(interval)
    }
    void finish().catch(error => { if (mine === generation) fail(error) })
  })
  poll(20_000)
  return {
    check: () => check(true),
    stop() {
      stopped = true
      generation++
      cancel?.()
      updater.autoInstallOnAppQuit = false
    },
    async install() {
      if (stopped || status?.state !== 'ready') return
      const mine = ++generation
      cancel?.()
      updater.autoInstallOnAppQuit = false
      show({ state: 'installing', version: status.version })
      try {
        // NSIS starts before Electron's before-quit event. Stop the database first.
        if (options.prepareInstall) await options.prepareInstall()
        if (mine === generation) updater.quitAndInstall(true, true)
      } catch (error) {
        if (mine === generation) fail(error)
      }
    },
  }
}
