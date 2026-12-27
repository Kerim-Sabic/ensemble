// What really changed in a project, seen on the disk. Agents change files with commands as much as with the file tools
// (sed -i, a script, a here-document), and a command does not say which. So the app looks for itself: how the changed
// files were when a check ended, and how they are when the reply is over. What differs was not in that check. Files are
// compared by what is in them, so work put aside and brought back (git stash) is no change. Nothing is written here.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { codeFile } from '@shared/trace'
import { realPath } from './guard'
import { holds } from './safe/lies'
import { runGit } from './worktrees'

/** Files looked at per project, and how large one may be to be read; a larger one is told by its size and time. */
const MOST = 3000
const LARGE = 4 * 1024 * 1024
const GIT_MS = 8_000
const SKIP = /^(?:\..*|node_modules|bower_components|vendor|venv|target|dist|build|out|coverage|__pycache__)$/i

interface File { size: number; at: number; id: string }
export interface Print { files: Map<string, File>; /** When it was taken. */ taken: number }

/** The folder of the project a folder belongs to: the repository, or the folder itself. Null where a look would read the whole home folder or drive. */
export function projectOf(dir: string, home = os.homedir()): string | null {
  // Where they lie counts: a link to the home folder is the home folder.
  const at = realPath(home)
  const wide = (d: string): boolean => path.dirname(d) === d || holds(realPath(d), at)
  const full = path.resolve(dir)
  if (wide(full) || !fs.existsSync(full)) return null
  for (let d = full; !wide(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return d
  return full
}

/** The commit a project stands on, or '' where there is none. */
export const headOf = async (root: string): Promise<string> => (fs.existsSync(path.join(root, '.git')) ? (await runGit(root, ['rev-parse', '-q', '--verify', 'HEAD'], GIT_MS)).out.trim() : '')

/** Every file that is not as that commit has it; without one, every file of the project. Relative, null when it could not be told. */
async function names(root: string, base: string): Promise<string[] | null> {
  if (fs.existsSync(path.join(root, '.git'))) {
    // Never waits for a lock, and never takes one: an agent's own git may be at work.
    const git = (args: string[]): Promise<{ ok: boolean; out: string }> => runGit(root, ['--no-optional-locks', ...args], GIT_MS)
    const [diff, fresh] = await Promise.all([base ? git(['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', base, '--']) : git(['ls-files', '-z']), git(['ls-files', '-z', '-o', '--exclude-standard'])])
    return diff.ok && fresh.ok ? [...diff.out.split('\0'), ...fresh.out.split('\0')].filter(Boolean) : null
  }
  const out: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    for (const d of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (out.length >= MOST) return
      const p = path.join(dir, d.name)
      if (d.isFile()) out.push(path.relative(root, p).replace(/\\/g, '/'))
      else if (d.isDirectory() && depth < 6 && !SKIP.test(d.name)) await walk(p, depth + 1)
    }
  }
  await walk(root, 0)
  return out
}

/** How the changed code files stand now. `was` saves reading what has the same size and time as before. */
export async function printOf(root: string, base: string, was?: Print | null): Promise<Print | null> {
  const list = await names(root, base)
  if (!list) return null
  const files = new Map<string, File>()
  const taken = Date.now()
  const some = [...new Set(list)].filter(codeFile).slice(0, MOST)
  for (let i = 0; i < some.length; i += 32) {
    await Promise.all(some.slice(i, i + 32).map(async (name) => {
      const full = path.join(root, name)
      const st = await fs.promises.stat(full).catch(() => null)
      if (st && !st.isFile()) return
      const size = st?.size ?? -1
      const at = st ? Math.max(st.mtimeMs, st.birthtimeMs) : 0
      const had = was?.files.get(name)
      if (had && had.size === size && had.at === at) return void files.set(name, had)
      const bytes = st && size <= LARGE ? await fs.promises.readFile(full).catch(() => null) : null
      files.set(name, { size, at, id: !st ? 'gone' : bytes ? createHash('sha256').update(bytes).digest('hex').slice(0, 16) : `${size}-${at}` })
    }))
  }
  return { files, taken }
}

/** What is different from one look to the next. Without an earlier one: what was written since `since`. */
export function differs(was: Print | null, now: Print, since: number): string[] {
  if (!was) return [...now.files].filter(([, f]) => f.at >= since).map(([name]) => name)
  const all = new Set([...was.files.keys(), ...now.files.keys()])
  return [...all].filter((name) => {
    const [a, b] = [was.files.get(name), now.files.get(name)]
    if (a && b) return a.id !== b.id
    // Not on the list before: it was as the commit has it. Not on it now: it is so again.
    return true
  })
}

/** A check takes longer than this; what was written in one go lies closer together. */
const PAUSE = 250
/** Files written ahead of a check and behind it, told apart by the pause it made. Null where there was none. */
export function parted(files: string[], at: (file: string) => number, end = 0): { ahead: string[]; behind: string[] } | null {
  const line = [...files].sort((a, b) => at(a) - at(b))
  let k = 0
  for (let i = 1; i < line.length; i++) if (at(line[i]) - at(line[i - 1]) >= PAUSE && (!k || at(line[i]) - at(line[i - 1]) >= at(line[k]) - at(line[k - 1]))) k = i
  // The longest stillness of all came after the last file: the check ran then, and nothing was written behind it.
  const last = line.length ? at(line[line.length - 1]) : 0
  if (end && last && end - last >= PAUSE && (!k || end - last > at(line[k]) - at(line[k - 1]))) return { ahead: line, behind: [] }
  return k ? { ahead: line.slice(0, k), behind: line.slice(k) } : null
}

/** Whether files a command wrote in one go came at its beginning: a check that ran before them would have taken its time first. */
export function atStart(files: string[], at: (file: string) => number, began: number, ended: number): boolean {
  const times = files.map(at)
  const rest = ended - Math.max(...times)
  return rest >= PAUSE && Math.min(...times) - began < rest
}

interface Watch { base: string; last: Print | null; /** Looks go one after the other. */ line: Promise<void> }

/** The looks of one chat after the other, project by project. */
export class Disk {
  private roots = new Map<string, Map<string, Watch>>()
  /** How long the looks took, for the checks. */
  took: number[] = []

  /** `found` is told what is new since the look before. `opening`: only how things stand, nothing is told. */
  look(chatId: string, dir: string, o: { since: number; opening?: boolean; /** Files written during a check that itself writes none are the check's own. */ notFrom?: number; found?(root: string, files: string[], at: (file: string) => number): void }): Promise<void> {
    const at = projectOf(dir)
    if (!at) return Promise.resolve()
    let of = this.roots.get(chatId)
    if (!of) this.roots.set(chatId, (of = new Map()))
    // "cd /d/app" makes d:\\app of D:\\app: one folder, and one record of it, or all of it looks changed in the other.
    const root = process.platform === 'win32' ? [...of.keys()].find((k) => k.toLowerCase() === at.toLowerCase()) ?? at : at
    let w = of.get(root)
    if (!w) of.set(root, (w = { base: '', last: null, line: Promise.resolve() }))
    const watch = w
    return (watch.line = watch.line.then(async () => {
      const begun = Date.now()
      if (o.opening) {
        const base = await headOf(root)
        if (base !== watch.base) watch.last = null
        watch.base = base
      } else if (!watch.base) watch.base = await headOf(root)
      const now = await printOf(root, watch.base, watch.last)
      if (!now) return
      const was = watch.last
      watch.last = now
      this.took.push(Date.now() - begun)
      if (this.took.length > 200) this.took.shift()
      if (o.opening) return
      const files = differs(was, now, o.since).filter((name) => !o.notFrom || !((now.files.get(name)?.at ?? 0) >= o.notFrom))
      if (files.length) o.found?.(root, files, (name) => now.files.get(name)?.at ?? 0)
    }).catch(() => undefined))
  }

  /** The projects a chat's commands were seen in. */
  of(chatId: string): string[] {
    return [...(this.roots.get(chatId)?.keys() || [])]
  }

  /** Until every look under way is done. */
  async settled(chatId: string): Promise<void> {
    await Promise.all([...(this.roots.get(chatId)?.values() || [])].map((w) => w.line))
  }

  forget(chatId: string): void {
    this.roots.delete(chatId)
  }
}
