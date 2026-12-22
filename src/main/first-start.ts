// The first import of index.ts, so that it is in place before anything else of Ensemble's own runs.
//
// On the first start after an update the installer watches "first-start.txt" beside the program: it goes once the app's page
// is there (update-ready.ts), and when the program ends before that, the installer brings back the version before. A version
// that is being tried (--start-check) is watched by the one that runs. In both cases one that fails before its page is there
// must end. Left running behind an error message, or without a window, it would look slow and not broken.
// On every other start nothing here does anything: Electron shows the error, and the app survives what it can.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { startCheckTarget } from './start-check'

/** Tried by its predecessor before it is installed (start-check.ts). Never with the person's own data. */
export const START_CHECK = startCheckTarget(process.argv)
const NOTE = process.platform === 'win32' && app.isPackaged ? path.join(path.dirname(process.execPath), 'first-start.txt') : null
const watched = (): boolean => !!START_CHECK || (!!NOTE && fs.existsSync(NOTE))

/** `begun`: the app's own start is under way and answers for its errors. `there`: its page has been shown. */
export const opening = { begun: false, there: false }

export function cannotOpen(): void {
  if (!opening.there && watched()) app.exit(1)
}

/**
 * Closed by hand before its page was there: that is no version that cannot start. Closed after a good while without a page
 * it most likely is one, with an empty window, and the installer brings the version before back.
 */
export function closedEarly(): void {
  if (!NOTE || opening.there || process.uptime() > 20) return
  try {
    fs.rmSync(NOTE, { force: true })
  } catch { /* The installer waits a moment longer. */ }
}

if (watched()) process.on('uncaughtException', () => { if (!opening.begun) cannotOpen() })
