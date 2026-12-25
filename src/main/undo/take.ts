// One picture of a chat's folder: every file that could be put back, by name, with a copy of its bytes in the store.
// Only files that changed since the last picture of that folder are read again. In a git project what .gitignore
// leaves out is left out; git is only asked for those names, in the quiet way, and writes nothing.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { git } from '../code/disk'
import { Store, sha } from './store'

/** A larger file is named and not kept. */
export const MAX_FILE = 5 * 1024 * 1024
/** A folder without git is only kept when it is this small. */
export const PLAIN_FILES = 5_000
export const PLAIN_BYTES = 200 * 1024 * 1024
/** A git project beyond this is not kept. */
export const GIT_FILES = 60_000
/** Longer than this and the picture is given up. What was read is remembered, so the next one is quicker. */
export const BUDGET_MS = 3_000
/** The clocks of the file system and of the app may differ by this much. */
export const SLACK_MS = 30

export interface Entry {
  id: string
  size: number
  mtime: number
  ctime: number
  born: number
  /** When its bytes were read. */
  seen: number
  /** It changed after the request had started, so these may not be the bytes from before it. */
  unsure?: true
}

export interface Skip { size: number; mtime: number; why: 'large' | 'unreadable' }

export interface Picture {
  root: string
  git: boolean
  at: number
  files: Record<string, Entry>
  skipped: Record<string, Skip>
  /** Files that were there at the last picture and went after the request had started, before they could be read. */
  gone: string[]
}

export class NoWayBack extends Error {}

/** Folders of installed or made things, left out where there is no .gitignore to say so. */
const HEAVY = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.cache'])

const low = (p: string): string => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p)
const within = (dir: string, p: string): boolean => {
  const rel = path.relative(low(dir), low(p))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** Why this folder can never have a way back, or null. */
export function refused(root: string, data: string, home = os.homedir()): string | null {
  const full = path.resolve(root)
  if (path.parse(full).root === full) return 'This is a whole drive.'
  if (within(full, home)) return 'This is your home folder, or holds it.'
  if (within(data, full) || within(full, data)) return 'This folder holds the app’s own data.'
  try { if (!fs.statSync(full).isDirectory()) return 'The folder is not there.' } catch { return 'The folder is not there.' }
  return null
}

/** A .git in the folder or above it. Nothing is started to find out. */
export function inGit(root: string): boolean {
  let dir = path.resolve(root)
  for (let i = 0; i < 24; i++) {
    if (fs.existsSync(path.join(dir, '.git'))) return true
    const up = path.dirname(dir)
    if (up === dir) return false
    dir = up
  }
  return false
}

export const folderName = (root: string): string => `folders/${sha(Buffer.from(low(path.resolve(root)))).slice(0, 20)}.json`

interface Cache { root: string; at: number; files: Record<string, Entry>; skipped: Record<string, Skip> }

/** What git's ignore rules leave out, as git names it: whole folders end with a slash. */
async function ignored(root: string): Promise<{ dirs: Set<string>; files: Set<string> }> {
  const out = await git(root, ['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z'])
  if (out === null) throw new NoWayBack('Git would not list this project’s files.')
  const dirs = new Set<string>()
  const files = new Set<string>()
  for (const name of out.split('\0')) {
    if (!name) continue
    if (name.endsWith('/')) dirs.add(low(name.slice(0, -1)))
    else files.add(low(name))
  }
  // The whole chat folder is something the project ignores: nothing in it is the project's, so it is kept like any other folder.
  if (dirs.has('.') || dirs.has('')) return { dirs: new Set(), files: new Set() }
  return { dirs, files }
}

/** A file's bytes as they are, with what it was like. Null when it changed while being read, twice over. */
function read(full: string): { bytes: Buffer; st: fs.Stats } | null {
  for (let i = 0; i < 2; i++) {
    const fd = fs.openSync(full, 'r')
    try {
      const first = fs.fstatSync(fd)
      if (!first.isFile() || first.size > MAX_FILE) return null
      const bytes = fs.readFileSync(fd)
      const st = fs.fstatSync(fd)
      if (bytes.length === st.size && st.mtimeMs === first.mtimeMs && st.ctimeMs === first.ctimeMs) return { bytes, st }
    } finally { fs.closeSync(fd) }
  }
  return null
}

export interface TakeOptions {
  /** When the request started: what changed from then on is "not sure". Left out for a picture taken afterwards. */
  since?: number
  budget?: number
  data: string
  home?: string
}

export async function take(store: Store, folder: string, opts: TakeOptions): Promise<Picture> {
  const started = Date.now()
  const budget = opts.budget ?? BUDGET_MS
  const why = refused(folder, opts.data, opts.home)
  if (why) throw new NoWayBack(why)
  const root = path.resolve(folder)
  const repo = inGit(root)
  const skipNames = repo ? await ignored(root) : { dirs: new Set<string>(), files: new Set<string>() }
  const name = folderName(root)
  const cache = store.read<Cache>(name, { root, at: 0, files: {}, skipped: {} })
  const picture: Picture = { root, git: repo, at: started, files: {}, skipped: {}, gone: [] }
  const save = (all: boolean): void => {
    // A picture given up halfway adds to what is known; a whole one replaces it.
    const files = all ? picture.files : { ...cache.files, ...picture.files }
    const known: Cache['files'] = {}
    for (const [p, e] of Object.entries(files)) known[p] = e.unsure ? { ...e, unsure: undefined } : e
    store.write(name, { root, at: started, files: known, skipped: all ? picture.skipped : cache.skipped })
  }
  const later = (t: number): boolean => opts.since !== undefined && t >= opts.since - SLACK_MS

  const next = ['']
  let count = 0
  let bytes = 0
  while (next.length) {
    const dir = next.pop()!
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }) } catch {
      if (!dir) throw new NoWayBack('The folder could not be read.')
      continue
    }
    for (const e of entries) {
      if (low(e.name) === '.git' || e.name.includes('.~ensemble-')) continue
      const rel = dir ? `${dir}/${e.name}` : e.name
      const full = path.join(root, rel)
      // A link or a junction is never followed, wherever it leads.
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) {
        if (skipNames.dirs.has(low(rel))) continue
        if (!repo && HEAVY.has(low(e.name))) continue
        // Another project inside this one has its own history and rules.
        if (repo && fs.existsSync(path.join(full, '.git'))) continue
        next.push(rel)
        continue
      }
      if (!e.isFile() || skipNames.files.has(low(rel))) continue
      let st: fs.Stats
      try { st = fs.lstatSync(full) } catch { continue }
      if (!st.isFile()) continue
      count++
      bytes += Math.min(st.size, MAX_FILE)
      if (!repo && (count > PLAIN_FILES || bytes > PLAIN_BYTES)) throw new NoWayBack('This folder is not a git project and is too large to keep copies of.')
      if (count > GIT_FILES) throw new NoWayBack('This project has too many files to keep copies of.')
      if (count % 64 === 0 && Date.now() - started > budget) {
        save(false)
        throw new NoWayBack('Keeping copies of this folder took too long.')
      }
      if (st.size > MAX_FILE) {
        picture.skipped[rel] = { size: st.size, mtime: st.mtimeMs, why: 'large' }
        continue
      }
      const known = cache.files[rel]
      // Taken as the same only when the file system says so and the last reading was well after the last write.
      if (known && known.size === st.size && known.mtime === st.mtimeMs && known.ctime === st.ctimeMs && known.seen - Math.max(st.mtimeMs, st.ctimeMs) > 100 && store.has(known.id)) {
        picture.files[rel] = later(Math.max(st.mtimeMs, st.ctimeMs)) ? { ...known, unsure: true } : { ...known, unsure: undefined }
        continue
      }
      let got: ReturnType<typeof read> = null
      const seen = Date.now()
      try { got = read(full) } catch { /* held by another program, or gone */ }
      if (!got) {
        picture.skipped[rel] = { size: st.size, mtime: st.mtimeMs, why: 'unreadable' }
        continue
      }
      store.hook('read')
      const entry: Entry = { id: store.put(got.bytes), size: got.st.size, mtime: got.st.mtimeMs, ctime: got.st.ctimeMs, born: got.st.birthtimeMs, seen }
      if (later(Math.max(entry.mtime, entry.ctime))) entry.unsure = true
      picture.files[rel] = entry
      store.hook('kept')
    }
  }
  if (opts.since !== undefined) {
    for (const rel of Object.keys(cache.files)) {
      if (picture.files[rel] || picture.skipped[rel] || skipNames.files.has(low(rel))) continue
      if (later(folderTime(root, rel))) picture.gone.push(rel)
    }
  }
  store.hook('walked')
  save(true)
  return picture
}

/** When the nearest folder that still holds this path last had something added or removed. */
export function folderTime(root: string, rel: string): number {
  let dir = path.posix.dirname(rel)
  for (;;) {
    try {
      const st = fs.lstatSync(path.join(root, dir === '.' ? '' : dir))
      if (st.isDirectory()) return st.mtimeMs
    } catch { /* that folder went too */ }
    if (dir === '.' || dir === '/') return 0
    dir = path.posix.dirname(dir)
  }
}
