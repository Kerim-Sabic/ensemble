// Whether what a check found is still true. Only certain when nothing in the project is different: the same commit, the
// same open changes byte for byte, and nothing touched since in the folders Git leaves out. Whatever cannot be said for
// certain counts as different, and then the command runs.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { keyOf } from '@shared/command-times'
import { git } from '../copy-base'

/** Below this it is quicker to run it than to wonder. */
export const WORTH_MS = 8000
export const HOLDS_MS = 60 * 60_000
const GIT_MS = 5000
const MAX_CHANGED = 400
const MAX_BYTES = 40 * 1024 * 1024
const MAX_ENTRIES = 150_000

/** One check and nothing else: no second command behind it, nothing it writes to, nothing it sends or repairs. */
export function onlyChecks(command: string, cwd: string): boolean {
  const c = command.trim().replace(/\s+2>&1$/, '')
  if (/[;&|<>`$\n\r%^]/.test(c) || /\b(?:deploy|publish|release|upload|push|send|e2e|smoke|live|fix|write|update|watch|bench)|(?:^|\s)-u\b/i.test(c)) return false
  return !!keyOf(c, { cwd })?.check
}

const inTime = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
  let t: NodeJS.Timeout | undefined
  return Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms) })]).finally(() => clearTimeout(t))
}

export interface Tracked { root: string; print: string; left: string[] }

/** The commit and every open change. Null: cannot be said. */
export const trackedPrint = (cwd: string): Promise<Tracked | null> => inTime(tracked(cwd), GIT_MS)

async function tracked(cwd: string): Promise<Tracked | null> {
  const top = await git(cwd, ['rev-parse', '--show-toplevel', 'HEAD'])
  const [root, head] = top.out.trim().split(/\r?\n/)
  if (top.code || !root || !head) return null
  const [status, tags] = await Promise.all([
    git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=none']),
    git(root, ['ls-files', '-v', '-s', '-z']),
  ])
  if (status.code || tags.code) return null
  // Files Git was told not to look at, and projects inside this one: a change there would not show.
  for (const row of tags.out.split('\0')) if (row && (/^[a-zS] /.test(row) || /^. 160000 /.test(row))) return null
  const hash = createHash('sha256').update(head)
  const left: string[] = []
  const rows = status.out.split('\0')
  let bytes = 0
  let changed = 0
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row) continue
    const [xy, name] = [row.slice(0, 2), row.slice(3)]
    if (xy === '!!') { left.push(path.join(root, name)); continue }
    // A new name is followed by the old one.
    if (/[RC]/.test(xy)) i++
    if (++changed > MAX_CHANGED) return null
    hash.update(`\0${xy} ${name}\0`)
    const full = path.join(root, name)
    const st = await fs.promises.lstat(full).catch(() => null)
    if (!st) { hash.update('gone'); continue }
    if (st.isSymbolicLink()) { hash.update(await fs.promises.readlink(full)); continue }
    // A folder here is a project of its own.
    if (!st.isFile() || (bytes += st.size) > MAX_BYTES) return null
    hash.update(await fs.promises.readFile(full))
  }
  return { root, print: hash.digest('hex'), left }
}

/** True: nothing in the folders Git leaves out was made, changed or removed after that moment. */
export async function untouched(left: string[], since: number, budgetMs: number): Promise<boolean> {
  const stop = Date.now() + budgetMs
  const seen = new Set<string>()
  const todo = [...left]
  let n = 0
  const one = async (at: string): Promise<boolean> => {
    let full = at.replace(/[\\/]+$/, '')
    let st = await fs.promises.lstat(full)
    if (Math.max(st.mtimeMs, st.ctimeMs) > since) return false
    if (st.isSymbolicLink()) {
      full = await fs.promises.realpath(full)
      st = await fs.promises.stat(full)
      if (Math.max(st.mtimeMs, st.ctimeMs) > since) return false
    }
    if (!st.isDirectory()) return true
    if (seen.has(full)) return true
    seen.add(full)
    for (const name of await fs.promises.readdir(full)) todo.push(path.join(full, name))
    return true
  }
  try {
    while (todo.length) {
      if (Date.now() > stop || (n += Math.min(64, todo.length)) > MAX_ENTRIES) return false
      if ((await Promise.all(todo.splice(-64).map(one))).includes(false)) return false
    }
    return true
  } catch {
    return false
  }
}
