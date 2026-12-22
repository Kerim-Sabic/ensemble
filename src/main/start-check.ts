// Ensemble.exe --start-check=<result.json>: does this copy open its window on this computer? It runs with invented data in a
// scratch folder and no window on the screen (the caller sets ENSEMBLE_DEMO, ENSEMBLE_HIDDEN and ENSEMBLE_DATA), writes what
// it saw and quits: 0 it opened, 1 it did not, 3 it was too slow to tell. An update is tried this way before it is
// installed (src/main/update-ready.ts), and every release before it is published (.github/workflows/release.yml).
import fs from 'node:fs'
import path from 'node:path'
import type { BrowserWindow } from 'electron'
import { START_SLOW } from './update-ready'

/** The result file, when the app was started with --start-check=<file>. */
export function startCheckTarget(argv: string[]): string | null {
  const a = argv.find((x) => x.startsWith('--start-check='))
  return a ? path.resolve(a.slice('--start-check='.length)) : null
}

/** Whether somebody waits for this start to succeed or to end: a trial, or an installer that opened it and still looks. */
export const isWatched = (o: { argv: string[]; trial: boolean; note: boolean; up: number }): boolean =>
  o.trial || (o.note && o.argv.includes('--first-start') && o.up < 55)

/** Closed before the page was there, `up` seconds after the start and `loaded` ms after the page had come: did somebody simply close it? */
export const byHand = (up: number, loaded?: number): boolean => up <= 20 && !(loaded && loaded > 3000)

/** Waits until the page shows the app itself and not only an empty window. Answers what went wrong, '' when it is there. */
export async function pageShows(win: BrowserWindow, limit: number): Promise<{ shows: boolean; wrong: string }> {
  const until = Date.now() + limit
  let wrong = ''
  win.webContents.on('render-process-gone', (_e, d) => { wrong = `the page ended: ${d.reason}` })
  win.webContents.on('preload-error', (_e, _file, error) => { wrong = `the bridge failed: ${error.message}` })
  win.webContents.on('did-fail-load', (_e, code, text, _url, main) => { if (main) wrong = `the page did not load: ${text || code}` })
  let words = 0
  while (!wrong && words < 40 && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 150))
    if (win.isDestroyed()) wrong = 'the window closed'
    // Only the app's own page has an answer from the main process to show.
    else if (!win.webContents.isLoading()) words = await win.webContents.executeJavaScript(`(document.getElementById('root')?.innerText || '').trim().length`).catch(() => 0) as number
  }
  return { shows: !wrong && words >= 40, wrong }
}

/** Waits for the page and for the team behind it, and writes down how it went. Answers the exit code. */
export async function startCheck(win: BrowserWindow, team: Promise<unknown>, out: string, version: string, limit = 90_000): Promise<number> {
  const began = Date.now()
  const report = (what: object): void => {
    try {
      fs.writeFileSync(out, JSON.stringify(what))
    } catch { /* The exit code says it too. */ }
  }
  // There is a window. Whoever waits and runs out of time knows from this that it is slow and not standing still.
  report({ ok: false, version, wrong: 'still opening' })
  const [page, failed] = await Promise.all([pageShows(win, limit), team.then(() => '', (e) => `the app did not start: ${(e as Error)?.message || e}`)])
  const wrong = page.wrong || failed
  const ok = page.shows && !wrong
  report({ ok, version, ms: Date.now() - began, ...(wrong ? { wrong } : {}) })
  return ok ? 0 : wrong ? 1 : START_SLOW
}
