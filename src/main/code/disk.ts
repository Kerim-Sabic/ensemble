// The files of one project folder: which there are, when they last changed, what is in them, and the project's own
// history. It opens plain files inside the folder and nothing else: no link is followed, no secrets file is read, and
// git is asked in a way that lets nothing in the project start a program. Runs in the worker (worker.ts).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Commit } from './rank'
import { hush } from './hush'
import { fits, wanted } from './skip'

/** More than this and only names and what changed lately are kept. */
export const MANY = 30_000
/** A folder without git is walked, no further than this. */
const WALK_MAX = 60_000

export interface Stamp { size: number; time: number }

/** A project's own git settings can name programs to run (a file watcher, hooks, a signature check, a fetch): none of them may. */
const SAFE = ['--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
  '-c', 'log.showSignature=false', '-c', 'core.quotePath=false', '-c', 'submodule.recurse=false']

function gitEnv(): NodeJS.ProcessEnv {
  // The app may itself have been started from a git hook: nothing of that is meant for this folder.
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v
  return { ...env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
}

const running = new Set<{ kill(): boolean }>()

/** What git says, or null when it is not there, not a repository, too slow or too long-winded. */
export function git(cwd: string, args: string[], ms = 20_000, max = 96 * 1024 * 1024): Promise<string | null> {
  return new Promise((done) => {
    let over = false
    const out: Buffer[] = []
    let size = 0
    let p: ReturnType<typeof spawn>
    try {
      p = spawn('git', [...SAFE, ...args], { cwd, env: gitEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch { return done(null) }
    running.add(p)
    const end = (text: string | null): void => { if (!over) { over = true; clearTimeout(timer); running.delete(p); done(text) } }
    const timer = setTimeout(() => { p.kill(); end(null) }, ms)
    p.stdout!.on('data', (d: Buffer) => {
      size += d.length
      if (size > max) { p.kill(); end(null) } else out.push(d)
    })
    p.on('error', () => end(null))
    p.on('close', (code) => end(code === 0 ? Buffer.concat(out).toString('utf8') : null))
  })
}

export function stopGit(): void {
  for (const p of running) p.kill()
}

/** Names of the project's files, with forward slashes. Null when there is nothing to list. */
export async function list(root: string): Promise<{ files: string[]; git: boolean } | null> {
  const out = await git(root, ['ls-files', '-co', '--exclude-standard', '-z', '--deduplicate'])
  if (out !== null && out) return { files: out.split('\0').filter((f) => f && wanted(f)), git: true }
  const files = await walk(root)
  return files && { files, git: out !== null }
}

async function walk(root: string): Promise<string[] | null> {
  const files: string[] = []
  const next = ['']
  let seen = 0
  const until = Date.now() + 15_000
  while (next.length) {
    const dir = next.shift()!
    let entries: fs.Dirent[]
    try { entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true }) } catch { if (!dir) return null; continue }
    for (const e of entries) {
      if (++seen > WALK_MAX) return files
      const rel = dir ? `${dir}/${e.name}` : e.name
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) {
        // Somebody else's project inside this one, and folders with nothing of its own, are left alone.
        if (rel.split('/').length < 24 && wanted(`${rel}/a.ts`, false)) next.push(rel)
      } else if (e.isFile() && wanted(rel, false)) files.push(rel)
    }
    if (Date.now() > until) return files
  }
  return files
}

/** Keeps to the folder: a directory that is a link, or leads out of it, holds nothing we read. */
export class Inside {
  private dirs = new Map<string, boolean>()

  constructor(readonly root: string) {}

  /** A folder reached from the root through plain folders alone. A junction counts as a link here. */
  dir(rel: string): boolean {
    if (!rel) return true
    const known = this.dirs.get(rel)
    if (known !== undefined) return known
    let ok = false
    try {
      const up = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
      ok = this.dir(up) && fs.lstatSync(path.join(this.root, rel)).isDirectory()
    } catch { /* gone */ }
    this.dirs.set(rel, ok)
    return ok
  }

  /** What a file is like now, or null when it is no plain file of this folder. */
  look(rel: string): Stamp | null {
    if (!clean(rel) || !this.dir(rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')) return null
    try {
      const st = fs.lstatSync(path.join(this.root, rel))
      return st.isFile() ? { size: st.size, time: Math.round(st.mtimeMs) } : null
    } catch { return null }
  }

  /** A file's text. Never more than its size a moment ago, so a file that grows or is swapped cannot flood us. */
  text(rel: string, st = this.look(rel)): string | null {
    if (!st || !fits(rel, st.size)) return null
    let fd: number | undefined
    try {
      fd = fs.openSync(path.join(this.root, rel), 'r')
      const now = fs.fstatSync(fd)
      if (!now.isFile() || !fits(rel, now.size)) return null
      const bytes = Buffer.allocUnsafe(now.size)
      let n = 0
      while (n < bytes.length) {
        const got = fs.readSync(fd, bytes, n, bytes.length - n, n)
        if (!got) break
        n += got
      }
      return decode(bytes.subarray(0, n))
    } catch { return null } finally { if (fd !== undefined) try { fs.closeSync(fd) } catch { /* closed */ } }
  }
}

/** A path that stays below the folder, whoever wrote it. */
export const clean = (rel: string): boolean => !!rel && rel.length < 1000 && !rel.includes('\0') && !rel.includes('\\') && !path.isAbsolute(rel) && !/^[a-z]:/i.test(rel) && !rel.split('/').some((s) => s === '..' || s === '.' || s === '')

/** UTF-8, or UTF-16 by its mark. Bytes that are neither become a replacement sign and hold no word. */
export function decode(b: Buffer): string {
  if (b.length > 1 && b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le', 2)
  if (b.length > 1 && b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2, b.length - (b.length % 2))).swap16().toString('utf16le')
  return b.toString('utf8', b.length > 2 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0)
}

export const head = async (root: string): Promise<string | null> => (await git(root, ['rev-parse', '--verify', '-q', 'HEAD'], 5000))?.trim() || null

/** The last commits that led to HEAD, newest first, with the files of this folder they changed. */
export async function history(root: string, since: string | null, max = 1500): Promise<Commit[] | null> {
  const range = since ? [`${since}..HEAD`] : ['HEAD']
  if (since && (await git(root, ['merge-base', '--is-ancestor', since, 'HEAD'], 5000)) === null) return null
  const out = await git(root, ['log', '-n', String(max), '--no-merges', '-z', '--name-only', '--no-renames', '--relative', '--no-ext-diff', '--format=%x01%H%x02%ct%x02%s%x03', ...range, '--'], 60_000)
  if (out === null) return null
  return out.split('\x01').slice(1).map((c) => {
    const [first = '', rest = ''] = c.split('\x03')
    const [id = '', at = '0', subject = ''] = first.split('\x02')
    return { id, at: Number(at), subject: hush(subject.slice(0, 300), true), files: rest.split('\0').map((f) => f.replace(/^\n/, '')).filter(Boolean).slice(0, 200) }
  })
}
