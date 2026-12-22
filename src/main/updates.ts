import type { UpdateStatus } from '../shared/types'
import type { CancellationToken } from 'electron-updater'
import type { Verdict } from './updatesig'
import type { Held, Readiness } from './update-ready'

type Download = { version: string; downloadedFile: string }
interface Updater {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null>
  downloadUpdate(token: CancellationToken): Promise<unknown>
  quitAndInstall(silent: boolean, reopen: boolean): void
  on(event: 'update-available', fn: (info: { version: string; sha512?: string; files?: { sha512?: string }[] }) => void): void
  on(event: 'download-progress', fn: (info: { percent: number; transferred?: number; total?: number; bytesPerSecond?: number }) => void): void
  on(event: 'update-downloaded', fn: (info: Download) => void): void
  on(event: 'update-not-available', fn: () => void): void
  on(event: 'error', fn: (error: Error) => void): void
}

/** A drive without enough free space for the Windows installer, in bytes. */
export interface UpdateRoom { drive: string; free: number; needed: number }

/**
 * Free space the Windows update needs on a drive. The installer's archive is about the installer's size and unpacks
 * in %TEMP% to about 3.6 times that before it is copied into place (7.0.0: 380 MB to 1.38 GB), so five times the
 * installer plus 300 MB stays just above the installer's own check (build/setup-room.nsh). On 15 Dec 2026 a silent update
 * on a nearly full drive left Ensemble.exe without its V8 startup snapshot, unable to start: never begin one short.
 */
export const UPDATE_ROOM = { factor: 5, extra: 300 * 1024 * 1024 }

/** The first drive (each counted once) with less free space than the update needs, or null. */
export function roomShort(installerBytes: number, drives: { drive: string; free: number }[]): UpdateRoom | null {
  const needed = Math.max(0, Number.isFinite(installerBytes) ? installerBytes : 0) * UPDATE_ROOM.factor + UPDATE_ROOM.extra
  const seen = new Set<string>()
  for (const { drive, free } of drives) {
    const key = drive.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (Number.isFinite(free) && free < needed) return { drive, free, needed }
  }
  return null
}

interface Options {
  createToken(): CancellationToken
  show(status: UpdateStatus): void
  log(error: unknown): void
  current(): void
  prepareInstall?(): Promise<void>
  /** Before a restart to install: a drive without room for it, or null. Given the downloaded installer's path. */
  room?(downloadedFile: string | undefined): Promise<UpdateRoom | null>
  verify?(info: Download): Promise<Verdict>
  /** Windows: unpacks and tries the verified version beside this one, so that the restart only changes places (update-ready.ts). */
  ready?(info: Download): Promise<Readiness>
  /** A version that did not start on this computer: not installed again unless the person asks. */
  held?: { get(): Held | undefined; set(h: Held | undefined): void }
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
  let quick = false
  let rejectedKey: string | undefined
  let transfer: CancellationToken | undefined
  let bytes = 0
  let fraction = 0
  let downloaded: string | undefined
  // Time without progress, independent of the overall transfer duration.
  function watchDownload(): void {
    cancel?.()
    const active = generation
    cancel = schedule(() => {
      if (active !== generation || stopped || status?.state !== 'downloading') return
      const stale = transfer
      fail(new Error('No update download progress for five minutes'))
      stale?.cancel()
    }, 300_000)
  }
  // Decide after reading the feed. A periodic refresh must not replace a checked
  // installer with another copy of the same file, or fetch a rejected one forever.
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false

  const ready = (version: string): UpdateStatus => ({ state: 'ready', version, ...(quick ? { quick } : {}) })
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
    const token = transfer
    transfer = undefined
    if (phase === 'installing') readyKey = undefined
    options.log(error)
    generation++
    updater.autoInstallOnAppQuit = false
    const reason = phase === 'verifying' ? 'verification' : phase === 'downloading' ? 'download' : phase === 'installing' ? 'install' : 'check'
    const code = (error as { code?: string } | null)?.code
    // Repeating a large write on a full volume starves other app data.
    if (code === 'ENOSPC' || /\bENOSPC\b/.test(String(error))) {
      show({ state: 'failed', reason: 'space' })
      poll(interval)
      token?.cancel()
      return
    }
    if (phase === 'downloading' && (code === 'ERR_CHECKSUM_MISMATCH' || code === 'ERR_UPDATER_INVALID_SIGNATURE')) {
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
    const key = JSON.stringify([info.version, info.sha512, info.files?.map(file => file.sha512)])
    if (key === readyKey) {
      retries = 0
      updater.autoInstallOnAppQuit = true
      show(ready(info.version))
      poll(interval)
      return
    }
    readyKey = undefined
    quick = false
    const held = options.held?.get()
    if (held?.version === info.version && !manual) {
      updater.autoInstallOnAppQuit = false
      show({ state: 'failed', reason: held.why, version: info.version })
      poll(interval)
      return
    }
    updater.autoInstallOnAppQuit = false
    if (key === rejectedKey && !manual) {
      show({ state: 'failed', reason: 'verification' })
      poll(interval)
      return
    }
    if (key !== downloadKey) retries = 0
    downloadKey = key
    const active = ++generation
    transfer = options.createToken()
    bytes = fraction = 0
    show({ state: 'downloading', version: info.version })
    watchDownload()
    const rejected = (error: unknown) => { if (active === generation) fail(error) }
    try {
      void updater.downloadUpdate(transfer).catch(rejected)
    } catch (error) {
      rejected(error)
    }
  })
  updater.on('download-progress', ({ percent, transferred, total, bytesPerSecond }) => {
    if (stopped || status?.state !== 'downloading') return
    if (transferred !== undefined && Number.isFinite(transferred)) {
      if (transferred > bytes) watchDownload()
      bytes = transferred
    } else if (Number.isFinite(percent) && percent > fraction) watchDownload()
    if (!Number.isFinite(percent)) return
    fraction = percent
    const value = Math.max(0, Math.min(100, Math.floor(percent)))
    if (value === status.percent) return
    const next = { ...status, percent: value }
    if (transferred !== undefined && total && Number.isFinite(total) && total >= transferred) {
      next.done = transferred
      next.total = total
      if (bytesPerSecond && Number.isFinite(bytesPerSecond)) next.left = Math.ceil((total - transferred) / bytesPerSecond)
    }
    show(next)
  })
  updater.on('update-downloaded', info => {
    if (stopped || status?.state !== 'downloading' || status.version !== info.version) return
    cancel?.()
    transfer = undefined
    downloaded = info.downloadedFile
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
      quick = false
      if (options.ready) {
        show({ state: 'preparing', version: info.version })
        // Whatever goes wrong with making it ready, the installer can still do all of it at the restart, as before 8.6.
        const made = await options.ready(info).catch((error): Readiness => { options.log(error); return { ok: true, quick: false } })
        if (mine !== generation || status?.state !== 'preparing') return
        if (!made.ok) {
          options.log(made.why)
          options.held?.set({ version: info.version, why: 'start' })
          show({ state: 'failed', reason: 'start', version: info.version })
          poll(interval)
          return
        }
        quick = made.quick
        if (options.held?.get()?.version === info.version) options.held.set(undefined)
      }
      readyKey = downloadKey
      rejectedKey = undefined
      updater.autoInstallOnAppQuit = true
      // BaseUpdater normally attaches this immediately after update-downloaded. A
      // signature check finishes later, so arm its idempotent handler at that point.
      ;(updater as Updater & { addQuitHandler?(): void }).addQuitHandler?.()
      retries = 0
      show(ready(info.version))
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
      transfer?.cancel()
      transfer = undefined
      updater.autoInstallOnAppQuit = false
    },
    async install() {
      if (stopped || status?.state !== 'ready') return
      const mine = ++generation
      cancel?.()
      updater.autoInstallOnAppQuit = false
      show({ state: 'installing', version: status.version, ...(quick ? { quick } : {}) })
      try {
        // Without room the installer cannot finish, and a half-copied app cannot start: stay open and say how much
        // to free. Space that cannot be read does not block: the installer checks again (build/setup-room.nsh).
        // One that is ready beside this version needs no more room.
        if (options.room && !quick) {
          const short = await options.room(downloaded).catch(() => null)
          if (mine !== generation) return
          if (short) {
            show({ state: 'failed', reason: 'space', ...short })
            poll(interval)
            return
          }
        }
        // NSIS starts before Electron's before-quit event. Stop the database first.
        if (options.prepareInstall) await options.prepareInstall()
        // Not silent: the installer's own window shows its progress until it opens Ensemble again. Silent, a restart took
        // about 3.5 minutes with nothing on screen (7.0.0 to 7.0.1, 15 Dec 2026); Kerim took it for a crash and opened
        // Ensemble himself while files were still being copied, so the installer's relaunch then found it open.
        if (mine === generation) updater.quitAndInstall(false, true)
      } catch (error) {
        if (mine === generation) fail(error)
      }
    },
  }
}
