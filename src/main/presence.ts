// Watches whether the person is at Ensemble, with what Windows and macOS say about input, sleep and the lock
// screen. Nothing about what they do is recorded, only the moment of the last input (src/main/away.ts).
import { powerMonitor, type BrowserWindow } from 'electron'
import type { Look } from '../shared/away'

/** One cheap question to the system: often enough that coming back is noticed at once, whatever window was in front. */
const EVERY_MS = 5_000

export function watchPresence(win: BrowserWindow, see: (l: Look) => void, opts: { /** An agent is using this computer's mouse and keyboard now. */ driven(): boolean }): () => void {
  let focusedAt = win.isFocused() ? Date.now() : undefined
  let locked = false
  let sleptFrom = 0
  let slept: Look['slept']
  let drivenAt: number | undefined
  const looking = (): void => {
    if (win.isDestroyed()) return
    const now = Date.now()
    if (opts.driven()) drivenAt = now
    const front = focusedAt !== undefined && win.isVisible() && !win.isMinimized()
    see({ now, idle: powerMonitor.getSystemIdleTime() * 1000, locked, ...(front ? { focusedAt } : {}), ...(slept ? { slept } : {}), ...(drivenAt ? { drivenAt } : {}) })
  }
  // The click or key that brought the window to the front is counted a moment later, once it is on record.
  let soon: ReturnType<typeof setTimeout> | undefined
  const shortly = (): void => {
    clearTimeout(soon)
    soon = setTimeout(looking, 1200)
  }
  const onFocus = (): void => {
    focusedAt = Date.now()
    shortly()
  }
  const onBlur = (): void => {
    looking()
    focusedAt = undefined
  }
  const onLock = (): void => {
    looking()
    locked = true
  }
  const onUnlock = (): void => {
    locked = false
    shortly()
  }
  const onSuspend = (): void => {
    looking()
    sleptFrom = Date.now()
  }
  const onResume = (): void => {
    if (sleptFrom) slept = { from: sleptFrom, to: Date.now() }
    shortly()
  }
  win.on('focus', onFocus)
  win.on('blur', onBlur)
  powerMonitor.on('lock-screen', onLock)
  powerMonitor.on('unlock-screen', onUnlock)
  powerMonitor.on('suspend', onSuspend)
  powerMonitor.on('resume', onResume)
  const timer = setInterval(looking, EVERY_MS)
  shortly()
  return () => {
    clearInterval(timer)
    clearTimeout(soon)
    powerMonitor.off('lock-screen', onLock)
    powerMonitor.off('unlock-screen', onUnlock)
    powerMonitor.off('suspend', onSuspend)
    powerMonitor.off('resume', onResume)
    if (!win.isDestroyed()) {
      win.off('focus', onFocus)
      win.off('blur', onBlur)
    }
  }
}
