// One picture of a chat's folder: every file that could be put back, by name, with a copy of its bytes in the store.
// Only files that changed since the last picture of that folder are read again. In a git project what .gitignore
// leaves out is left out; git is only asked for those names, in the quiet way, and writes nothing.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { git, Inside } from '../code/disk'
import { realPath } from '../guard'
import { holds } from '../safe/lies'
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
/** Looking afterwards is given longer: giving up there would lose a way back that is all but there. */
export const AFTER_BUDGET_MS = 6_000
/** What a put-back writes beside the project's own files while it is at work. */
export const OWN = /\.~ensemble-[a-z0-9]+-\d+(-was)?$/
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

/** Said while a large project is read for the first time. */
export const READING = 'The project is still being read.'
export const NO_ROOM = 'The drive was full.'

export class NoWayBack extends Error {}

/** Given up for time. `warm`: going on in the background would get it ready for next time. */
export class TooSlow extends NoWayBack {
  constructor(message: string, readonly warm: boolean) { super(message) }
}

/** Folders of installed or made things, left out where there is no .gitignore to say so. */
const HEAVY = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.cache'])

const low = (p: string): string => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p)

/**
 * Why this folder can never have a way back, or null.
 * `own`: folders for a person's projects that lie within the app's data. Only the demo has any: its Documents.
 */
export function refused(root: string, data: string, home = os.homedir(), own: string[] = []): string | null {
  // Where they lie, their links followed: a link to the home folder is the home folder.
  const full = realPath(root)
  if (path.parse(full).root === full) return 'This is a whole drive.'
  if (holds(full, realPath(home))) return 'This is your home folder, or holds it.'
  const app = realPath(data)
  if (holds(full, app) || (holds(app, full) && !own.some((dir) => holds(realPath(dir), full)))) return 'This folder holds the app’s own data.'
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

/** `whole`: every file of the folder has been read at least once. */
interface Cache { root: string; at: number; whole?: boolean; files: Record<string, Entry>; skipped: Record<string, Skip> }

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
async function read(full: string): Promise<{ bytes: Buffer; st: fs.Stats } | null> {
  for (let i = 0; i < 2; i++) {
    const file = await fs.promises.open(full, 'r')
    try {
      const first = await file.stat()
      if (!first.isFile() || first.size > MAX_FILE) return null
      const bytes = await file.readFile()
      const st = await file.stat()
      if (bytes.length === st.size && st.mtimeMs === first.mtimeMs && st.ctimeMs === first.ctimeMs) return { bytes, st }
    } finally { await file.close() }
  }
  return null
}

/** Runs the work over the list, so many at a time: the system answers them side by side. */
async function pool<T>(list: T[], side: number, over: () => boolean, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  let failed: { e: unknown } | undefined
  await Promise.all(Array.from({ length: Math.min(side, list.length) }, async () => {
    while (next < list.length && !failed && !over()) {
      try { await work(list[next++]) } catch (e) { failed ||= { e } }
    }
  }))
  if (failed) throw failed.e
}

export interface TakeOptions {
  /** When the request started: what changed from then on is "not sure". Left out for a picture taken afterwards. */
  since?: number
  budget?: number
  data: string
  home?: string
  own?: string[]
  /** Looked at even where the rules now leave them out: a request can change the rules. */
  also?: string[]
  /** Asked now and then, so that other work can go first; a background reading waits here. */
  breathe?: () => Promise<void>
}

export async function take(store: Store, folder: string, opts: TakeOptions): Promise<Picture> {
  const started = Date.now()
  const budget = opts.budget ?? BUDGET_MS
  const why = refused(folder, opts.data, opts.home, opts.own)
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
    store.write(name, { root, at: started, whole: all || cache.whole, files: known, skipped: all ? picture.skipped : cache.skipped })
  }
  const late = (): boolean => Date.now() - started > budget
  const giveUp = (): never => {
    save(false)
    throw new TooSlow(cache.whole ? 'The computer was too busy to look at every file in time.' : READING, !cache.whole)
  }
  const later = (t: number): boolean => opts.since !== undefined && t >= opts.since - SLACK_MS

  // First the names.
  const names: string[] = []
  const next = ['']
  let rested = Date.now()
  while (next.length) {
    if (opts.breathe && Date.now() - rested > 20) {
      await opts.breathe()
      rested = Date.now()
    }
    const dir = next.pop()!
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }) } catch {
      if (!dir) throw new NoWayBack('The folder could not be read.')
      continue
    }
    for (const e of entries) {
      if (low(e.name) === '.git' || OWN.test(e.name)) continue
      const rel = dir ? `${dir}/${e.name}` : e.name
      // A link or a junction is never followed, wherever it leads.
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) {
        if (skipNames.dirs.has(low(rel))) continue
        if (!repo && HEAVY.has(low(e.name))) continue
        // Another project inside this one has its own history and rules.
        if (repo && fs.existsSync(path.join(root, rel, '.git'))) continue
        next.push(rel)
      } else if (e.isFile() && !skipNames.files.has(low(rel))) names.push(rel)
    }
    if (!repo && names.length > PLAIN_FILES) throw new NoWayBack('This folder is not a git project and is too large to keep copies of.')
    if (names.length > GIT_FILES) throw new NoWayBack('This project has too many files to keep copies of.')
    if (late()) giveUp()
  }

  if (opts.also?.length) {
    const listed = new Set(names)
    const inside = new Inside(root)
    for (const rel of opts.also) if (!listed.has(rel) && inside.look(rel) && fs.readdirSync(path.dirname(path.join(root, rel))).includes(path.posix.basename(rel))) names.push(rel)
  }

  // Then what each is like, and which of them have to be read again.
  const changed: { rel: string; st: fs.Stats }[] = []
  let bytes = 0
  await pool(names, 64, late, async (rel) => {
    if (opts.breathe) await opts.breathe()
    let st: fs.Stats
    try { st = await fs.promises.lstat(path.join(root, rel)) } catch { return }
    if (!st.isFile()) return
    bytes += Math.min(st.size, MAX_FILE)
    if (st.size > MAX_FILE) {
      picture.skipped[rel] = { size: st.size, mtime: st.mtimeMs, why: 'large' }
      return
    }
    const known = cache.files[rel]
    // Taken as the same only when the file system says so and the last reading was well after the last write.
    if (known && known.size === st.size && known.mtime === st.mtimeMs && known.ctime === st.ctimeMs && known.seen - Math.max(st.mtimeMs, st.ctimeMs) > 100) {
      picture.files[rel] = later(Math.max(st.mtimeMs, st.ctimeMs)) ? { ...known, unsure: true } : { ...known, unsure: undefined }
    } else changed.push({ rel, st })
  })
  if (late()) giveUp()
  if (!repo && bytes > PLAIN_BYTES) throw new NoWayBack('This folder is not a git project and is too large to keep copies of.')
  store.hook('listed')

  await pool(changed, 16, late, async ({ rel, st }) => {
    if (opts.breathe) await opts.breathe()
    let got: Awaited<ReturnType<typeof read>> = null
    const seen = Date.now()
    try { got = await read(path.join(root, rel)) } catch (e) {
      // Gone between being listed and being read.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' && opts.since !== undefined) { picture.gone.push(rel); return }
    }
    if (!got) {
      picture.skipped[rel] = { size: st.size, mtime: st.mtimeMs, why: 'unreadable' }
      return
    }
    store.hook('read')
    const entry: Entry = { id: await store.keep(got.bytes), size: got.st.size, mtime: got.st.mtimeMs, ctime: got.st.ctimeMs, born: got.st.birthtimeMs, seen }
    if (later(Math.max(entry.mtime, entry.ctime))) entry.unsure = true
    picture.files[rel] = entry
    store.hook('kept')
  })
  if (late()) giveUp()
  if (opts.since !== undefined) {
    for (const rel of Object.keys(cache.files)) {
      if (picture.files[rel] || picture.skipped[rel] || picture.gone.includes(rel) || skipNames.files.has(low(rel))) continue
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
