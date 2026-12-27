// One way to compare places, for everything here that asks "does this lie in that folder". A folder has more than one
// name: a link leads to it (on a Mac /tmp, /var and iCloud, or another drive; on Windows a junction or a short name),
// and on Windows and a Mac LEGAL and legal are the same one. What a step names is followed to where it really lies, so
// the folder it is compared with has to be known by both of its names, or the comparison fails without a word.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { oneCase, type ReachFacts } from '@shared/reach'
import { realPath } from '../guard'

/** Names that differ only in upper and lower case are the same file: Windows, and a Mac as it comes. */
export const FOLDS = process.platform === 'win32' || process.platform === 'darwin'

const flat = (p: string): string => { const s = path.resolve(p).replace(/\\/g, '/'); return FOLDS ? oneCase(s) : s }
export const samePlace = (a: string, b: string): boolean => flat(a) === flat(b)
/** Whether the second lies in the first, or is it. Of a path a step names, give the followed one (realPath). */
export const holds = (dir: string, p: string): boolean => { const d = flat(dir); const x = flat(p); return x === d || x.startsWith(d.endsWith('/') ? d : `${d}/`) }

/** Where a path lies below a folder, with forward slashes, whichever of its names either was given by; null when it does not. */
export function below(dir: string, p: string): string | null {
  const full = path.resolve(dir, p)
  const from = (d: string, x: string): string | null => {
    const rel = path.relative(d, x)
    return rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel) ? rel.replace(/\\/g, '/') : null
  }
  // The disk is only asked when the names alone do not say it.
  return from(path.resolve(dir), full) ?? from(realPath(dir), realPath(full))
}

/**
 * A folder as it was given, and where it lies. With `seen` that is looked up once: an agent that swaps its own folder
 * for a link to another one does not make that one its own.
 */
export function lies(dir: string, seen?: Map<string, string>): string[] {
  let at = seen?.get(dir)
  if (at === undefined) {
    at = realPath(dir)
    // Not there yet (a drive that is not plugged in): looked up again next time.
    if (seen && fs.existsSync(dir)) seen.set(dir, at)
  }
  return samePlace(at, dir) ? [dir] : [dir, at]
}

/** The system's temporary folders. A Mac gives each person one of their own, with a folder for caches beside it. */
export function tempFolders(): string[] {
  const own = os.tmpdir()
  if (process.platform === 'win32') return [own]
  return [...new Set([own, ...(/^\/(?:private\/)?var\/folders\/[^/]+\/[^/]+\/T\/?$/.test(own) ? [path.join(own, '..', 'C')] : []), '/tmp', '/var/tmp'])]
}

/** What the reader of commands has to know of this computer, whatever the command. */
export const here = (): Pick<ReachFacts, 'home' | 'windows' | 'folds' | 'temp' | 'real' | 'lies'> => ({
  home: os.homedir(), windows: process.platform === 'win32', folds: FOLDS, temp: tempFolders(), real: realPath, lies,
})
