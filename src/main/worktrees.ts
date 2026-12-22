import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { ChangedFile, TaskWorktree, WorktreeCommit, WorktreeReview } from '@shared/types'

// Each coding task gets a git worktree of its own: a second checkout of the same repository on a
// branch of its own, next to the project folder. The teammate works there, so tasks that run side
// by side never write over each other, and the person reviews each one before it goes back into
// the branch it came from. Everything here is plain git; nothing is pushed anywhere.

/** Below this much free space on the drive, a new worktree is not made and the task works in the project folder. */
export const MIN_FREE_GB = 3
/** Below this, the review and Settings say the drive is getting full. */
export const WARN_FREE_GB = 10

interface Run {
  ok: boolean
  code: number
  out: string
  err: string
}

/** Runs git and keeps what it printed, whatever the exit code (merge-tree answers 1 for "conflicts"). */
export function runGit(cwd: string, args: string[], timeout = 120_000): Promise<Run> {
  return new Promise((resolve) => {
    execFile(
      'git',
      // A commit made here must never stop to ask for a message or an identity.
      ['-c', 'core.quotepath=false', ...args],
      { cwd, windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' } },
      (err, stdout, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code as number) : 1) : 0
        resolve({ ok: !err, code, out: String(stdout || ''), err: String(stderr || (err ? err.message : '')) })
      },
    )
  })
}

/** Commits made by the app carry an identity even on a machine where git has none set up. */
export async function identity(cwd: string): Promise<string[]> {
  const name = (await runGit(cwd, ['config', 'user.name'])).out.trim()
  const email = (await runGit(cwd, ['config', 'user.email'])).out.trim()
  return name && email ? [] : ['-c', `user.name=${name || 'Ensemble'}`, '-c', `user.email=${email || 'ensemble@localhost'}`]
}

export interface RepoInfo {
  /** The top folder of the checkout the chat works in. */
  root: string
  /** The branch it is on, or null when it is on no branch (a detached HEAD). */
  branch: string | null
  head: string
}

/** The git repository a folder belongs to, or null when it is not in one (or has no commit yet). */
export async function repoOf(cwd: string): Promise<RepoInfo | null> {
  if (!cwd || !fs.existsSync(cwd)) return null
  const top = await runGit(cwd, ['rev-parse', '--show-toplevel'])
  if (!top.ok) return null
  const head = await runGit(cwd, ['rev-parse', 'HEAD'])
  if (!head.ok) return null
  const br = await runGit(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  return { root: path.resolve(top.out.trim()), branch: br.ok ? br.out.trim() || null : null, head: head.out.trim() }
}

/** Free space on the drive a folder is on, in GB, or null when it cannot be read. */
export function freeGb(dir: string): number | null {
  try {
    let at = path.resolve(dir)
    while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at)
    const st = fs.statfsSync(at)
    return Math.round(((st.bavail * st.bsize) / 1024 ** 3) * 10) / 10
  } catch {
    return null
  }
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'task'
  )
}

/** Where a task's worktree goes: next to the project (<repo>-wt-<task>), or in the folder chosen in Settings. */
export function placeFor(repoRoot: string, taskId: string, rootSetting?: string | null): string {
  const base = rootSetting?.trim() ? path.resolve(rootSetting.trim()) : path.dirname(repoRoot)
  const name = `${path.basename(repoRoot)}-wt-${taskId}`
  let at = path.join(base, name)
  for (let n = 2; fs.existsSync(at); n++) at = path.join(base, `${name}-${n}`)
  return at
}

async function branchExists(root: string, name: string): Promise<boolean> {
  return (await runGit(root, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`])).ok
}

/**
 * Makes the worktree and branch for a task. Throws with a plain reason when it cannot (not a
 * repository, no branch to come back to, the drive is full, git refused).
 */
export async function createWorktree(input: { cwd: string; taskId: string; title: string; root?: string | null }): Promise<TaskWorktree> {
  const repo = await repoOf(input.cwd)
  if (!repo) throw new Error('The folder is not a git repository with a commit in it.')
  if (!repo.branch) throw new Error('The project folder is on no branch (a detached HEAD), so there is no branch to bring the work back into.')
  const at = placeFor(repo.root, input.taskId, input.root)
  const free = freeGb(path.dirname(at))
  if (free !== null && free < MIN_FREE_GB) throw new Error(`Only ${free} GB is free on the drive, so the task works in the project folder instead of a worktree of its own.`)
  let branch = `task/${input.taskId}-${slug(input.title)}`
  for (let n = 2; await branchExists(repo.root, branch); n++) branch = `task/${input.taskId}-${slug(input.title)}-${n}`
  fs.mkdirSync(path.dirname(at), { recursive: true })
  const made = await runGit(repo.root, ['worktree', 'add', '-b', branch, at, repo.head])
  if (!made.ok) throw new Error(`git could not make the worktree: ${made.err.trim().split('\n').pop() || 'unknown error'}`)
  return { path: at, branch, base: repo.branch, baseSha: repo.head, repo: repo.root, state: 'active', createdAt: Date.now() }
}

const STATUS: Record<string, ChangedFile['status']> = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'added', T: 'modified', U: 'modified' }

/** Where the task's branch and the base branch last met: what the review compares with. */
async function forkPoint(wt: TaskWorktree): Promise<string> {
  const mb = await runGit(wt.repo, ['merge-base', wt.base, wt.branch])
  return mb.ok && mb.out.trim() ? mb.out.trim() : wt.baseSha
}

/** Files that differ between the fork point and the worktree as it is on disk (commits and uncommitted work). */
async function changedFiles(wt: TaskWorktree, since: string): Promise<ChangedFile[]> {
  const files = new Map<string, ChangedFile>()
  const names = await runGit(wt.path, ['diff', '--name-status', '-M', since])
  for (const line of names.out.split('\n')) {
    const parts = line.split('\t')
    if (parts.length < 2) continue
    const code = parts[0][0]
    const file = (parts[2] || parts[1]).replace(/\\/g, '/')
    files.set(file, { path: file, status: STATUS[code] || 'modified' })
  }
  const nums = await runGit(wt.path, ['diff', '--numstat', '-M', since])
  for (const line of nums.out.split('\n')) {
    const [a, r, ...rest] = line.split('\t')
    if (!rest.length) continue
    let file = rest.join('\t')
    // Renames come as "old => new" or "dir/{old => new}/x".
    if (file.includes(' => ')) file = file.replace(/\{([^}]*) => ([^}]*)\}/, '$2').replace(/^.* => /, '')
    const f = files.get(file.replace(/\\/g, '/'))
    if (f && a !== '-') {
      f.added = Number(a) || 0
      f.removed = Number(r) || 0
    }
  }
  const loose = await runGit(wt.path, ['ls-files', '--others', '--exclude-standard'])
  for (const file of loose.out.split('\n').map((l) => l.trim()).filter(Boolean)) {
    let lines: number | undefined
    try {
      const full = path.join(wt.path, file)
      const st = fs.statSync(full)
      if (st.size < 400_000) {
        const text = fs.readFileSync(full, 'utf8')
        if (!text.includes('\0')) lines = text.split(/\r?\n/).length
      }
    } catch {
      /* counted without lines */
    }
    files.set(file, { path: file, status: 'untracked', added: lines, removed: lines === undefined ? undefined : 0 })
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** Whether merging now would conflict, by asking git to merge in memory. Null when git cannot say. */
export async function conflictsOf(wt: TaskWorktree): Promise<string[] | null> {
  const r = await runGit(wt.repo, ['merge-tree', '--write-tree', '--name-only', '--no-messages', wt.base, wt.branch])
  if (r.code === 0) return []
  if (r.code !== 1) return null
  return r.out
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean)
}

/** Everything the review pane shows: the files, the commits, uncommitted work and whether it would merge cleanly. */
export async function reviewWorktree(wt: TaskWorktree): Promise<WorktreeReview> {
  const exists = fs.existsSync(wt.path)
  const since = await forkPoint(wt)
  const files = exists ? await changedFiles(wt, since) : []
  const log = await runGit(wt.repo, ['log', '--format=%H%x1f%s%x1f%an%x1f%ct', `${wt.base}..${wt.branch}`])
  const commits: WorktreeCommit[] = log.out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [sha, subject, author, ct] = l.split('\x1f')
      return { sha, subject, author, at: Number(ct) * 1000 }
    })
  const status = exists ? await runGit(wt.path, ['status', '--porcelain']) : { out: '' }
  const uncommitted = status.out.split('\n').filter((l) => l.trim()).length
  const behind = await runGit(wt.repo, ['rev-list', '--count', `${wt.branch}..${wt.base}`])
  const free = freeGb(wt.path)
  return {
    path: wt.path,
    branch: wt.branch,
    base: wt.base,
    exists,
    files,
    commits,
    uncommitted,
    behind: Number(behind.out.trim()) || 0,
    conflicts: wt.state === 'active' ? await conflictsOf(wt) : [],
    freeGb: free,
    lowDisk: free !== null && free < WARN_FREE_GB,
  }
}

/** One file's changes in a task's worktree, as a unified diff. */
export async function diffOf(wt: TaskWorktree, rel: string): Promise<string> {
  const full = path.resolve(wt.path, rel)
  const inside = path.relative(wt.path, full)
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return ''
  const since = await forkPoint(wt)
  const d = await runGit(wt.path, ['diff', '-M', since, '--', rel])
  if (d.out.trim()) return d.out.length > 400_000 ? `${d.out.slice(0, 400_000)}\n… the rest is too long to show here` : d.out
  try {
    const st = fs.statSync(full)
    if (!st.isFile() || st.size > 400_000) return ''
    const text = fs.readFileSync(full, 'utf8')
    if (text.includes('\0')) return ''
    const lines = text.split(/\r?\n/)
    return `--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}`
  } catch {
    return ''
  }
}

/** Commits whatever the task left uncommitted in its worktree, so a merge takes all of it. */
export async function commitLeftovers(wt: TaskWorktree, message: string): Promise<boolean> {
  if (!fs.existsSync(wt.path)) return false
  const dirty = (await runGit(wt.path, ['status', '--porcelain'])).out.trim()
  if (!dirty) return false
  await runGit(wt.path, ['add', '-A'])
  const r = await runGit(wt.path, [...(await identity(wt.path)), 'commit', '--no-verify', '-m', message])
  return r.ok
}

export type MergeResult = { ok: true; sha: string; how: 'checkout' | 'ref' } | { ok: false; conflicts?: string[]; error: string }

/** The worktree (if any) that has a branch checked out: a branch is merged into where it lives. */
async function checkedOutAt(root: string, branch: string): Promise<string | null> {
  const list = await runGit(root, ['worktree', 'list', '--porcelain'])
  let at: string | null = null
  for (const line of list.out.split('\n')) {
    if (line.startsWith('worktree ')) at = line.slice(9).trim()
    else if (line.trim() === `branch refs/heads/${branch}` && at) return path.resolve(at)
  }
  return null
}

/**
 * Brings the task's branch back into the branch it came from. Checks for conflicts first and
 * changes nothing when there are any. Where the base branch is checked out (usually the project
 * folder) it is merged there, so that folder shows the work at once; otherwise the branch is
 * moved in git alone.
 */
export async function mergeWorktree(wt: TaskWorktree, message: string): Promise<MergeResult> {
  await commitLeftovers(wt, `${message} (work left uncommitted)`)
  const conflicts = await conflictsOf(wt)
  if (conflicts === null) return { ok: false, error: 'git could not check this merge for conflicts.' }
  if (conflicts.length) return { ok: false, conflicts, error: `Merging would conflict in ${conflicts.length === 1 ? conflicts[0] : `${conflicts.length} files`}.` }
  const who = await identity(wt.repo)
  const at = await checkedOutAt(wt.repo, wt.base)
  if (at) {
    const r = await runGit(at, [...who, 'merge', '--no-ff', '--no-verify', '-m', message, wt.branch])
    if (!r.ok) {
      await runGit(at, ['merge', '--abort'])
      const why = `${r.err}\n${r.out}`.trim().split('\n').filter(Boolean)
      return { ok: false, error: /would be overwritten|local changes/i.test(why.join(' ')) ? `The project folder has changes of its own to the same files that are not committed. Commit or put them aside first, then merge.` : `git refused the merge: ${why.pop() || 'unknown error'}` }
    }
    return { ok: true, sha: (await runGit(at, ['rev-parse', 'HEAD'])).out.trim(), how: 'checkout' }
  }
  // The base branch is not checked out anywhere: write the merge commit and move the branch.
  const tree = await runGit(wt.repo, ['merge-tree', '--write-tree', wt.base, wt.branch])
  if (!tree.ok) return { ok: false, error: 'git could not prepare the merge.' }
  const before = (await runGit(wt.repo, ['rev-parse', wt.base])).out.trim()
  const tip = (await runGit(wt.repo, ['rev-parse', wt.branch])).out.trim()
  const commit = await runGit(wt.repo, [...who, 'commit-tree', tree.out.split('\n')[0].trim(), '-p', before, '-p', tip, '-m', message])
  if (!commit.ok) return { ok: false, error: 'git could not write the merge commit.' }
  const sha = commit.out.trim()
  const moved = await runGit(wt.repo, ['update-ref', `refs/heads/${wt.base}`, sha, before])
  if (!moved.ok) return { ok: false, error: 'The base branch moved while merging. Try again.' }
  return { ok: true, sha, how: 'ref' }
}

/**
 * Unlinks every symbolic link and junction inside a folder, without ever going through one. A
 * teammate may link node_modules (or part of it) to the project's copy to save space; git's
 * `worktree remove --force` and a recursive delete can follow a junction and empty its target
 * (seen on this team on 2026-12-07). Returns how many links were taken away.
 */
export function unlinkLinks(dir: string): number {
  let n = 0
  const walk = (at: string): void => {
    let list: fs.Dirent[]
    try {
      list = fs.readdirSync(at, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of list) {
      const full = path.join(at, d.name)
      let st: fs.Stats
      try {
        st = fs.lstatSync(full)
      } catch {
        continue
      }
      if (st.isSymbolicLink()) {
        // A junction or a link to a folder is removed as a folder entry; its target is not touched.
        try {
          fs.unlinkSync(full)
        } catch {
          try {
            fs.rmdirSync(full)
          } catch {
            continue
          }
        }
        n++
      } else if (st.isDirectory() && d.name !== '.git') walk(full)
    }
  }
  walk(dir)
  return n
}

/**
 * Takes the worktree folder and its branch away, uncommitted work included: only for a merge that went in, or for the
 * person's own Discard. Cleaning up old copies never comes here (worktree-clean.ts keeps the branch and checks first).
 * After a merge the branch is deleted only if git agrees it is fully merged.
 */
export async function removeWorktree(wt: TaskWorktree, opts: { merged?: boolean } = {}): Promise<{ ok: boolean; error?: string }> {
  if (fs.existsSync(wt.path)) {
    // Links first, so nothing below can delete through them into the project or anywhere else.
    unlinkLinks(wt.path)
    const r = await runGit(wt.repo, ['worktree', 'remove', '--force', wt.path])
    if (!r.ok) {
      // A file held open (a dev server, an editor) can stop git; what is left is removed by hand.
      try {
        fs.rmSync(wt.path, { recursive: true, force: true, maxRetries: 3 })
      } catch (e) {
        return { ok: false, error: `The folder ${wt.path} could not be removed: ${(e as Error).message}. Close what uses it and try again.` }
      }
    }
  }
  // This one only: `worktree prune` would also forget copies on a drive that is just not plugged in.
  if (!fs.existsSync(wt.path)) await runGit(wt.repo, ['worktree', 'remove', '--force', wt.path])
  if (!opts.merged) await runGit(wt.repo, ['branch', '-D', wt.branch])
  else await runGit(wt.repo, ['branch', '-d', wt.branch])
  return { ok: true }
}
