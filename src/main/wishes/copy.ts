// A copy of the project for one wish, on a branch of its own. Made as work copies are (worktrees.ts), under a name that
// follows from the wish: whatever ends the app in the middle, the next try finds what is there instead of making another.
import fs from 'node:fs'
import path from 'node:path'
import type { TaskWorktree } from '@shared/types'
import { gitRoot } from '../repository'
import { freeGb, MIN_FREE_GB, repoOf, runGit, slug } from '../worktrees'

/**
 * Where the copy and its branch go. Written down before anything is made. A folder without Git: the copy itself, made by
 * `own` (engine/plain.ts) from what the folder holds at this moment.
 */
export async function planCopy(cwd: string, id: string, title: string, root?: string | null, own?: (folder: string, about: { id: string; title: string }) => Promise<TaskWorktree | string>): Promise<TaskWorktree | string> {
  const repo = await repoOf(cwd)
  if (!repo && own && !gitRoot(cwd)) {
    const made = await own(cwd, { id, title })
    return typeof made === 'string' ? `There is no safe copy of this folder to work in: ${made.charAt(0).toLowerCase()}${made.slice(1).replace(/\.$/, '')}.` : made
  }
  if (!repo) return 'This folder is not a Git project with a commit in it, so there is no safe copy to work in yet.'
  if (!repo.branch) return 'The project is on no branch right now, so there is nothing to bring the work back into.'
  const base = root?.trim() ? path.resolve(root.trim()) : path.dirname(repo.root)
  return { path: path.join(base, `${path.basename(repo.root)}-later-${id}`), branch: `later/${slug(title)}-${id}`, base: repo.branch, baseSha: repo.head, repo: repo.root, state: 'active', createdAt: Date.now() }
}

/** The same place in the copy as `cwd` is in the project. Git names the project as the disk does: behind a link that is another path than the one the person opened. */
export const inCopy = (wt: TaskWorktree, cwd: string): string => {
  const real = (): string => { try { return fs.realpathSync.native(cwd) } catch { return cwd } }
  for (const at of [() => cwd, real]) {
    const rel = path.relative(wt.repo, path.resolve(at()))
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) return path.join(wt.path, rel)
  }
  return wt.path
}

/** Makes it, or finds the one a try before made. Only called while nothing was worked on in it yet. Words: it could not be made. */
export async function makeCopy(wt: TaskWorktree): Promise<string | null> {
  const git = path.join(wt.path, '.git')
  if (fs.existsSync(git)) {
    const list = await runGit(wt.repo, ['worktree', 'list', '--porcelain'])
    if (!list.out.split('\n\n').some((b) => b.split('\n').includes(`branch refs/heads/${wt.branch}`))) return `Something else is at ${wt.path}.`
    unlinkMods(wt)
    const whole = await runGit(wt.path, ['status', '--porcelain'])
    if (whole.ok && !whole.out.trim()) {
      linkMods(wt)
      wt.createdAt = Date.now()
      return null
    }
    // Cut off while the files were being written, and nobody has worked in it: made anew.
    const gone = await runGit(wt.repo, ['worktree', 'remove', '--force', '--force', wt.path])
    if (!gone.ok) return 'A copy that was begun before could not be made again.'
  }
  const free = freeGb(path.dirname(wt.path))
  if (free !== null && free < MIN_FREE_GB) return `Only ${free} GB is free on the drive.`
  if (fs.existsSync(wt.path) && fs.readdirSync(wt.path).length) return `Something else is at ${wt.path}.`
  fs.mkdirSync(path.dirname(wt.path), { recursive: true })
  await runGit(wt.repo, ['worktree', 'prune'])
  const has = (await runGit(wt.repo, ['show-ref', '--verify', '--quiet', `refs/heads/${wt.branch}`])).ok
  const made = await runGit(wt.repo, has ? ['worktree', 'add', wt.path, wt.branch] : ['worktree', 'add', '-b', wt.branch, wt.path, wt.baseSha])
  if (!made.ok) return `Git could not make a copy: ${made.err.trim().split('\n').pop() || 'no reason given'}`
  linkMods(wt)
  // The clean-up of old copies knows a folder by when it was made (worktree-clean.ts).
  wt.createdAt = Date.now()
  return null
}

/** What is installed is not in Git. A link costs nothing; the fence keeps installs out of it (src/shared/wish-fence.ts). */
export function linkMods(wt: TaskWorktree, project = wt.repo): void {
  const mods = path.join(wt.path, 'node_modules')
  const theirs = path.join(project, 'node_modules')
  try {
    if (!fs.existsSync(mods) && fs.existsSync(theirs)) fs.symlinkSync(theirs, mods, 'junction')
  } catch { /* the checks say what is missing */ }
}

/** Taken away as a link, before anything looks at or removes what is in the copy. */
export function unlinkMods(wt: TaskWorktree): void {
  const mods = path.join(wt.path, 'node_modules')
  try {
    if (fs.lstatSync(mods).isSymbolicLink()) fs.unlinkSync(mods)
  } catch { /* there is none */ }
}

/** The files of the project that were changed and not yet saved in Git: those changes are not in the copy. */
export async function looseIn(repo: string): Promise<string[]> {
  return (await runGit(repo, ['status', '--porcelain'])).out.split('\n').filter((l) => l.trim()).map((l) => l.slice(3).trim())
}

/** How many files the work changed, saved in Git or not. */
export async function changedIn(wt: TaskWorktree): Promise<number> {
  const a = await runGit(wt.path, ['diff', '--name-only', wt.baseSha])
  const b = await runGit(wt.path, ['ls-files', '--others', '--exclude-standard'])
  return new Set([...a.out.split('\n'), ...b.out.split('\n')].map((l) => l.trim()).filter((l) => l && l !== 'node_modules')).size
}
