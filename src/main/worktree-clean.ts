import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CopyCode, CopyVerdict } from '@shared/work-copies'
import type { TaskWorktree } from '@shared/types'

// Which old work copies can go, and taking one away. The folder goes; the branch always stays, so everything
// committed can be brought back. Whatever is not certain is kept. Three rules hold everywhere in this file:
// a copy is found by asking git, never by its folder's name; nothing is ever read or deleted through a link; and
// what decided that a copy may go is looked at again after its folder has been moved out of everyone's reach.

const win = process.platform === 'win32'
const DAY = 86_400_000

// ───────────── git, with nothing of the caller's environment and no writes ─────────────

interface Ran { code: number; out: string; err: string }

/** The app may itself have been started from a git hook: its GIT_DIR or index must never be used for someone else's folder. */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C', ...extra }
}

function git(cwd: string, args: string[], extra?: Record<string, string>): Promise<Ran> {
  return new Promise((resolve) => {
    const child = execFile('git',
      ['--no-optional-locks', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.longpaths=true', ...args],
      { cwd, windowsHide: true, timeout: 90_000, maxBuffer: 64 * 1024 * 1024, env: cleanEnv(extra) },
      (err, out, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as unknown as { code: number }).code : -1) : 0
        resolve({ code, out: String(out || ''), err: String(stderr || (err ? err.message : '')) })
      })
    child.stdin?.end()
  })
}

/** Git's answer, or an error: a question git could not answer is never taken for "nothing found". */
async function ask(cwd: string, args: string[], extra?: Record<string, string>): Promise<string> {
  const r = await git(cwd, args, extra)
  if (r.code !== 0) throw new Error(`git ${args.find((a) => !a.startsWith('-')) || ''}: ${r.err.trim().split('\n').pop() || `ended with ${r.code}`}`)
  return r.out
}

// ───────────── folders ─────────────

/** Two spellings of one folder compare equal. */
export function folderKey(p: string): string {
  let at = path.resolve(p)
  try {
    at = fs.realpathSync.native(at)
  } catch {
    /* gone: compared as written */
  }
  at = at.replace(/[\\/]+$/, '')
  return win ? at.toLowerCase() : at
}

export function insideOf(child: string, parent: string): boolean {
  const c = folderKey(child)
  const p = folderKey(parent)
  return c === p || c.startsWith(p + path.sep)
}

const network = (p: string): boolean => /^[\\/]{2}/.test(p)

// ───────────── what git knows ─────────────

export interface Listed {
  path: string
  head: string
  /** Short name, or null on a detached HEAD. */
  branch: string | null
  main: boolean
  bare: boolean
  locked: boolean
  prunable: boolean
}

export interface Repository {
  /** The main checkout. */
  main: string
  /** The shared .git folder. */
  common: string
  worktrees: Listed[]
}

export function parseList(text: string): Listed[] {
  const out: Listed[] = []
  for (const block of text.split('\0\0')) {
    const lines = block.split('\0').filter(Boolean)
    const at = lines.find((l) => l.startsWith('worktree '))
    if (!at) continue
    const get = (k: string): string | undefined => lines.find((l) => l === k || l.startsWith(k + ' '))?.slice(k.length + 1)
    out.push({
      path: path.resolve(at.slice(9)), head: get('HEAD') || '', branch: get('branch')?.replace(/^refs\/heads\//, '') ?? null,
      main: out.length === 0, bare: get('bare') !== undefined, locked: get('locked') !== undefined, prunable: get('prunable') !== undefined,
    })
  }
  return out
}

/** Every repository the given folders belong to, each once, with its worktrees as git lists them. */
export async function repositories(folders: string[]): Promise<Repository[]> {
  const found = new Map<string, Repository>()
  const looked = new Set<string>()
  for (const dir of folders) {
    if (!dir || network(dir) || looked.has(folderKey(dir)) || !fs.existsSync(dir)) continue
    looked.add(folderKey(dir))
    const r = await git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    if (r.code !== 0 || !r.out.trim()) continue
    const common = path.resolve(r.out.trim())
    const key = folderKey(common)
    if (found.has(key)) continue
    const list = await git(dir, ['worktree', 'list', '--porcelain', '-z'])
    if (list.code !== 0) continue
    const worktrees = parseList(list.out)
    if (worktrees.length) found.set(key, { main: worktrees[0].path, common, worktrees })
  }
  return [...found.values()]
}

// ───────────── what the app knows ─────────────

export interface TaskNote {
  chatId: string
  taskId: string
  title: string
  status: string
  parallel: boolean
  /** The chat still offers to pick this task up again. */
  recovering: boolean
  finishedAt?: number
  worktree: TaskWorktree
}

export interface Known {
  tasks: TaskNote[]
  /** Folders something of the app works in or keeps things in, and what, in words. */
  uses: { dir: string; why: string }[]
  /** The folder task copies are made in, when one is chosen in Settings. */
  root?: string | null
  days: number
  now: number
}

/**
 * Whether the app made this one: its task's record says so, or its branch and its folder both follow the app's own
 * rule (placeFor and createWorktree in worktrees.ts) for the same task number, next to a checkout git itself lists.
 */
export function madeHere(w: Listed, repo: Repository, known: Known): { ours: boolean; task?: TaskNote } {
  const at = folderKey(w.path)
  const task = known.tasks.find((t) => folderKey(t.worktree.path) === at && folderKey(t.worktree.repo) !== at)
  if (task) return { ours: true, task }
  const id = /^task\/(t\d+)-[a-z0-9-]+$/.exec(w.branch || '')?.[1]
  const name = id && new RegExp(`^(.+)-wt-${id}(?:-\\d+)?$`).exec(path.basename(w.path))?.[1]
  if (!name) return { ours: false }
  const beside = folderKey(path.dirname(w.path))
  const made = repo.worktrees.some((r) => r !== w && path.basename(r.path) === name &&
    (folderKey(path.dirname(r.path)) === beside || (!!known.root?.trim() && folderKey(known.root) === beside)))
  return { ours: made }
}

// ───────────── the look at one copy ─────────────

/** Folders a build or an install makes again. Only their own, whole folder counts, never a file that happens to share the name. */
const REBUILT = new Set(['node_modules', 'out', 'dist', 'build', '.next', '.nuxt', '.svelte-kit', '.turbo', '.vite', '.parcel-cache', '.cache', '.eslintcache',
  '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.gradle', '.wrangler'])
const REBUILT_FILE = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini|\.eslintcache|.*\.tsbuildinfo|.*\.pyc)$/i
/** Things people make that end up in a build folder all the same. */
const PRECIOUS = /^\.env(?:\..+)?$|\.(?:env|pem|key|pfx|p12|sqlite3?|db|mdb|mp4|mov|mkv|webm|wav|flac|aiff?|psd|ai|blend|fig|sketch|docx?|xlsx?|pptx?|pdf|csv|parquet|ipynb|bak|dump|sql)$/i

export interface Tree {
  bytes: number
  files: number
  /** The newest change to any file or folder. */
  newest: number
  /** Changes when any file is added, removed, resized or rewritten. */
  mark: string
  links: { at: string; target: string | null }[]
  /** Inside a rebuilt folder: files worth a look before they go. */
  precious: string[]
  /** Another repository's .git inside. */
  nested: string[]
  /** A folder that is not what it seems (a mounted drive, a cloud placeholder). */
  odd: string | null
}

/** Walks a folder without entering a single link. Reading only. */
export async function look(root: string, stop?: () => boolean): Promise<Tree> {
  const t: Tree = { bytes: 0, files: 0, newest: 0, mark: '', links: [], precious: [], nested: [], odd: null }
  // Order does not matter to the mark: entries are read side by side.
  const sum = Buffer.alloc(16)
  const walk = async (dir: string, rel: string, rebuilt: boolean): Promise<void> => {
    if (stop?.()) throw new Error('stopped')
    const list = await fs.promises.readdir(dir, { withFileTypes: true })
    for (let i = 0; i < list.length; i += 48) {
      const down: [string, string, boolean][] = []
      await Promise.all(list.slice(i, i + 48).map(async (d) => {
        const at = path.join(dir, d.name)
        const r = rel ? `${rel}/${d.name}` : d.name
        const st = await fs.promises.lstat(at)
        const h = createHash('md5').update(`${r}\0${st.isDirectory() ? 'd' : `${st.size}\0${st.mtimeMs}`}`).digest()
        for (let k = 0; k < 16; k++) sum[k] ^= h[k]
        if (st.isSymbolicLink() || d.isSymbolicLink()) {
          let target: string | null = null
          try {
            target = path.resolve(dir, await fs.promises.readlink(at))
          } catch {
            t.odd ??= r
          }
          t.links.push({ at: r, target })
          return
        }
        t.newest = Math.max(t.newest, st.mtimeMs)
        if (d.name.toLowerCase() === '.git' && rel) t.nested.push(rel)
        if (st.isDirectory()) return void down.push([at, r, rebuilt || REBUILT.has(d.name)])
        t.files++
        // A file with other names elsewhere (pnpm's store) frees nothing here.
        if (st.nlink <= 1) t.bytes += st.blocks ? st.blocks * 512 : st.size
        if (rebuilt && !/(?:^|\/)node_modules\//.test(r) && PRECIOUS.test(d.name)) t.precious.push(r)
      }))
      for (const [at, r, b] of down) await walk(at, r, b)
    }
  }
  await walk(root, '', false)
  t.mark = `${t.files}:${sum.toString('hex')}`
  return t
}

/** Everything the decision rests on. Nothing in here is a guess: what could not be read is in `error`. */
export interface Facts {
  main: boolean
  ours: boolean
  exists: boolean
  /** The folder is a real folder and git's records on both sides point at each other. */
  sound: boolean
  locked: boolean
  branch: string | null
  branchSha: string | null
  head: string
  /** The branch its task was given, when there is a record. */
  taskBranch?: string
  task?: { status: string; state: TaskWorktree['state']; parallel: boolean; recovering: boolean }
  usedBy: string | null
  operation: string | null
  uncommitted: string[]
  hidden: string[]
  submodules: string[]
  ignored: string[]
  /** Commits only this copy's own log still names. */
  onlyHere: number
  /** Refs or settings of its own, which go with the folder. */
  ownRefs: boolean
  nested: string[]
  odd: string | null
  lastActive: number
  error?: string
}

const some = (files: string[], max = 3): string => files.slice(0, max).join(', ') + (files.length > max ? ` and ${files.length - max} more` : '')

/** The whole decision, from the facts alone. `safe` is the last line: every other answer is asked first. */
export function decide(f: Facts, days: number, now: number): { verdict: CopyVerdict; code: CopyCode; why: string } {
  const keep = (code: CopyCode, why: string) => ({ verdict: 'keep' as const, code, why })
  const person = (code: CopyCode, why: string) => ({ verdict: 'ask' as const, code, why })
  if (f.main) return keep('main', 'This is the project itself.')
  if (!f.ours) return keep('not-ours', 'Not made by Ensemble for a task, so it is never cleaned up by itself.')
  if (!f.exists) return keep('missing', 'Its folder is not there. The branch is untouched.')
  if (f.locked) return keep('locked', 'Someone locked it, so it stays.')
  if (f.usedBy) return keep('in-use', `In use by ${f.usedBy}.`)
  if (f.task && (f.task.status === 'running' || f.task.status === 'queued')) return keep('busy-task', 'Its task is still being worked on.')
  if (f.task?.recovering) return keep('busy-task', 'Its task was cut short and can still be picked up again.')
  if (f.task && f.task.state === 'active' && f.task.status === 'done') return keep('review', 'Finished and waiting for your review.')
  if (f.task && (f.task.parallel || f.task.state === 'kept')) return keep('set-aside', 'Set aside for you to look at.')
  if (f.error) return person('unreadable', `It could not be checked: ${f.error}`)
  if (!f.sound) return person('broken', 'Git’s records and this folder do not match, so it was left alone.')
  if (f.operation) return keep('operation', `A git ${f.operation === 'git command' ? 'command' : f.operation} is half done in it.`)
  if (!f.branch) return f.onlyHere ? keep('detached', 'It has commits that are on no branch.') : person('detached', 'It is on no branch.')
  if (f.taskBranch && f.taskBranch !== f.branch) return person('other-branch', `It was switched to another branch, ${f.branch}.`)
  if (!f.branchSha || f.branchSha !== f.head) return keep('no-branch', 'Its branch is missing or does not hold its latest commit.')
  if (f.uncommitted.length) return keep('uncommitted', `Has changes that are not saved in the project yet: ${some(f.uncommitted)}`)
  if (f.hidden.length) return person('hidden-edits', `Git was told to ignore changes to ${some(f.hidden)}`)
  if (f.submodules.length) return keep('submodule', `Holds another repository as a submodule: ${some(f.submodules)}`)
  if (f.onlyHere) return person('lost-commits', `${f.onlyHere === 1 ? 'A commit' : `${f.onlyHere} commits`} made in it ${f.onlyHere === 1 ? 'is' : 'are'} on no branch.`)
  if (f.ownRefs) return person('own-settings', 'It has git settings or marks of its own.')
  if (f.nested.length) return person('nested', `Another repository is inside it: ${some(f.nested)}`)
  if (f.odd) return person('odd-link', `It holds a folder of an unusual kind: ${f.odd}`)
  if (f.ignored.length) return person('ignored-files', `Has files that are not part of the project and may matter: ${some(f.ignored)}`)
  const age = now - f.lastActive
  // A clock that jumped, or a file from the future, never makes a copy old.
  if (!Number.isFinite(age) || age < days * DAY) {
    const d = Math.max(0, Math.floor(age / DAY))
    return keep('recent', `Last used ${d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`}. It goes after ${days} days without use.`)
  }
  return { verdict: 'safe', code: 'ready', why: 'Finished, saved and unused.' }
}

export interface Looked {
  facts: Facts
  task?: TaskNote
  tree: Tree | null
  /** The copy's own folder inside the shared .git. */
  admin: string | null
}

const lines = (s: string): string[] => s.split('\0').filter(Boolean)

/** Ignored and uncommitted paths out of `git status -z`. */
function readStatus(out: string): { changed: string[]; ignored: string[] } {
  const changed: string[] = []
  const ignored: string[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.length < 4) continue
    const xy = p.slice(0, 2)
    if (xy === '!!') ignored.push(p.slice(3))
    else changed.push(p.slice(3))
    // A rename is followed by the old name.
    if (/[RC]/.test(xy)) i++
  }
  return { changed, ignored }
}

const STATUS = ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=none', '--no-renames']

/** Paths that are only a link to a shared node_modules, which holds nothing of this copy's own. */
function linkedModules(root: string, rel: string): boolean {
  if (path.posix.basename(rel.replace(/\/$/, '')) !== 'node_modules') return false
  try {
    return fs.lstatSync(path.join(root, rel.replace(/\/$/, ''))).isSymbolicLink()
  } catch {
    return false
  }
}

const rebuilt = (rel: string): boolean => {
  const name = path.posix.basename(rel.replace(/\/$/, ''))
  if (rel.endsWith('/')) return REBUILT.has(name)
  return REBUILT_FILE.test(name) || rel.split('/').slice(0, -1).some((x) => REBUILT.has(x))
}

/** The commits a log names (the file git keeps per branch and per copy). */
function logged(file: string): Set<string> {
  const out = new Set<string>()
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  for (const l of text.split('\n')) for (const sha of l.split(' ', 2)) if (/^[0-9a-f]{40,64}$/.test(sha) && !/^0+$/.test(sha)) out.add(sha)
  return out
}

/** When the last thing happened by the log's own entries. The file's time is no use: git's housekeeping rewrites every log. */
function lastLogged(file: string): number {
  let last = 0
  try {
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/^[0-9a-f]+ [0-9a-f]+ [^\t\n]*> (\d+) [+-]\d{4}/gm)) last = Math.max(last, Number(m[1]) * 1000)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  return last
}

/** The copy's folder in the shared .git, when both sides agree that they belong together. */
function adminOf(w: Listed, repo: Repository): string | null {
  try {
    // A folder reached through a link, or one that became a link, is not the folder git made.
    if (!fs.lstatSync(w.path).isDirectory() || fs.lstatSync(w.path).isSymbolicLink()) return null
    const dot = path.join(w.path, '.git')
    if (!fs.lstatSync(dot).isFile()) return null
    const to = /^gitdir: (.+?)\s*$/.exec(fs.readFileSync(dot, 'utf8'))?.[1]
    if (!to) return null
    const admin = path.resolve(w.path, to)
    if (folderKey(path.dirname(admin)) !== folderKey(path.join(repo.common, 'worktrees'))) return null
    const back = fs.readFileSync(path.join(admin, 'gitdir'), 'utf8').trim()
    return folderKey(path.resolve(admin, back)) === folderKey(dot) ? admin : null
  } catch {
    return null
  }
}

const OPERATIONS: [string, string][] = [['MERGE_HEAD', 'merge'], ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'], ['BISECT_LOG', 'bisect'], ['sequencer', 'sequence of commits'], ['index.lock', 'git command'], ['HEAD.lock', 'git command']]

/** Looks at one copy. Cheap questions first; the files are walked only when everything else already says it could go. */
export async function inspect(w: Listed, repo: Repository, known: Known, opts: { deep?: boolean; stop?: () => boolean } = {}): Promise<Looked> {
  const { ours, task } = madeHere(w, repo, known)
  const f: Facts = {
    main: w.main || w.bare || folderKey(w.path) === folderKey(repo.main), ours, exists: false, sound: true, locked: w.locked, branch: w.branch, branchSha: null, head: w.head,
    taskBranch: task?.worktree.branch, task: task && { status: task.status, state: task.worktree.state, parallel: task.parallel, recovering: task.recovering },
    usedBy: null, operation: null, uncommitted: [], hidden: [], submodules: [], ignored: [], onlyHere: 0, ownRefs: false, nested: [], odd: null, lastActive: Infinity,
  }
  const res: Looked = { facts: f, task, tree: null, admin: null }
  // Answers that need no look inside. Nothing that ends here is ever safe.
  const early = (): boolean => ['missing', 'locked', 'in-use', 'busy-task', 'review', 'set-aside', 'other-branch'].includes(decide({ ...f, branchSha: f.branchSha ?? f.head }, known.days, known.now).code)
  try {
    f.exists = fs.existsSync(w.path)
    if (f.main || !ours || !f.exists) return res
    f.usedBy = known.uses.find((u) => u.dir && insideOf(u.dir, w.path))?.why ?? null
    const within = repo.worktrees.find((o) => o !== w && insideOf(o.path, w.path))
    if (within) f.nested.push(path.basename(within.path))
    if (early()) return res
    const admin = (res.admin = adminOf(w, repo))
    f.sound = !!admin
    if (!admin) return res
    f.locked ||= fs.existsSync(path.join(admin, 'locked'))
    f.operation = OPERATIONS.find(([name]) => fs.existsSync(path.join(admin, name)))?.[1] ?? null
    f.ownRefs = fs.existsSync(path.join(admin, 'config.worktree')) || hasFiles(path.join(admin, 'refs'))
    f.head = (await ask(w.path, ['rev-parse', '--verify', 'HEAD^{commit}'])).trim()
    if (w.branch) {
      const b = await git(w.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${w.branch}^{commit}`])
      f.branchSha = b.code === 0 ? b.out.trim() : null
      const on = await git(w.path, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
      if (on.out.trim() !== w.branch) f.branch = on.out.trim() || null
    }
    const st = readStatus(await ask(w.path, STATUS))
    f.uncommitted = st.changed.filter((x) => !linkedModules(w.path, x))
    f.ignored = st.ignored.filter((x) => !rebuilt(x) && !linkedModules(w.path, x))
    for (const l of lines(await ask(w.path, ['ls-files', '-v', '-s', '-z']))) {
      const m = /^(\S) (\d+) \S+ \d+\t(.+)$/s.exec(l)
      if (!m) continue
      // Lower case: "assume unchanged". S: "skip", which a partial checkout uses for files that are not there at all.
      if (/[a-z]/.test(m[1]) || (m[1] === 'S' && fs.existsSync(path.join(w.path, m[3])))) f.hidden.push(m[3])
      if (m[2] === '160000' && (hasFiles(path.join(w.path, m[3])) || fs.existsSync(path.join(admin, 'modules')))) f.submodules.push(m[3])
    }
    // What only this copy's own log names is lost to git once the copy is gone. The branch's log stays.
    const mine = logged(path.join(admin, 'logs', 'HEAD'))
    for (const s of logged(path.join(repo.common, 'logs', 'refs', 'heads', ...(w.branch || '-').split('/')))) mine.delete(s)
    if (w.branch) mine.delete(f.head)
    else mine.add(f.head)
    if (mine.size) f.onlyHere = (await ask(repo.main, ['rev-list', '--ignore-missing', '--no-walk=unsorted', ...mine, '--not', '--branches', '--tags', '--remotes'])).split('\n').filter(Boolean).length
    f.lastActive = Math.max(task?.finishedAt || 0, task?.worktree.createdAt || 0, lastLogged(path.join(admin, 'logs', 'HEAD')), fs.statSync(path.join(admin, 'HEAD')).mtimeMs)
    // The files are walked only when nothing so far keeps it.
    if (decide(f, known.days, known.now).verdict !== 'safe') return res
    if (opts.deep) f.uncommitted.push(...(await reread(w.path, w.path, admin)).filter((x) => !f.uncommitted.includes(x)))
    const t = (res.tree = await look(w.path, opts.stop))
    // The files' own times: a git status by any program rewrites the index, so the index says nothing about use.
    f.lastActive = Math.max(f.lastActive, t.newest)
    f.nested.push(...t.nested)
    f.odd = t.odd
    if (t.precious.length) {
      // A build copies tracked pictures and films into its output: the same name and size as a tracked file is such a copy.
      const own = new Set<string>()
      for (const x of lines(await ask(w.path, ['ls-files', '-z']))) {
        try {
          own.add(`${path.posix.basename(x)}\0${fs.statSync(path.join(w.path, x)).size}`)
        } catch {
          /* gone: status said so already */
        }
      }
      const tracked = new Set(lines(await ask(w.path, ['ls-files', '-z'])))
      f.ignored.push(...t.precious.filter((x) => !tracked.has(x) && !own.has(`${path.posix.basename(x)}\0${fs.statSync(path.join(w.path, x)).size}`)))
    }
  } catch (e) {
    f.error = (e as Error).message.split('\n')[0].slice(0, 200)
  }
  return res
}

function hasFiles(dir: string): boolean {
  let list: fs.Dirent[]
  try {
    list = fs.readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code || '')) return false
    throw e
  }
  return list.some((d) => !d.isDirectory() || hasFiles(path.join(dir, d.name)))
}

/**
 * Reads every tracked file again and compares it with the commit. The ordinary answer trusts sizes and times kept in
 * the index, and leaves out files git was told to skip; a fresh index in a temp folder can do neither.
 */
async function reread(cwd: string, tree: string, admin: string): Promise<string[]> {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ensemble-index-'))
  try {
    const env = { GIT_DIR: admin, GIT_WORK_TREE: tree, GIT_INDEX_FILE: path.join(tmp, 'index') }
    await ask(cwd, ['read-tree', 'HEAD'], env)
    const { changed } = readStatus(await ask(cwd, STATUS, env))
    // What is staged and nowhere else.
    const staged = lines(await ask(cwd, ['diff', '--cached', '--name-only', '--no-renames', '-z'], { GIT_DIR: admin, GIT_WORK_TREE: tree }))
    return [...new Set([...changed, ...staged])].filter((x) => !linkedModules(tree, x))
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true })
  }
}

// ───────────── taking one away ─────────────

/** What is under way, on disk before anything moves, so a crash in the middle is put right at the next start. */
export interface Journal {
  step: 'moving' | 'deleting'
  path: string
  aside: string
  repo: string
  branch: string
  sha: string
}

export type Removal =
  | { ok: true; sha: string; branch: string; bytes: number }
  /** Nothing was removed. `stop`: something unexpected, so no more copies should be tried. */
  | { ok: false; why: string; stop?: boolean }

const ASIDE = /[\\/]\.ensemble-rm-[0-9a-f]{12}$/

/** A program with something open in the folder. On Windows the rename itself says so; elsewhere open files do not stop one. */
async function heldOpen(dir: string): Promise<boolean> {
  if (win) return false
  const r = await new Promise<{ out: string; ran: boolean }>((resolve) => {
    execFile('lsof', ['-n', '-P', '-w', '-F', 'n'], { timeout: 30_000, maxBuffer: 64 * 1024 * 1024 }, (err, out) => resolve({ out: String(out || ''), ran: (err as NodeJS.ErrnoException | null)?.code !== 'ENOENT' && !!out }))
  })
  if (!r.ran) throw new Error('open files could not be checked')
  const at = fs.realpathSync.native(dir)
  return r.out.split('\n').some((l) => l === `n${at}` || l.startsWith(`n${at}/`))
}

async function sideStep(from: string, to: string): Promise<string | null> {
  for (let i = 0; ; i++) {
    try {
      await fs.promises.rename(from, to)
      return null
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code || ''
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw e
      // A virus scanner lets go in a moment; an editor or a dev server does not.
      if (i === 2) return code
      await new Promise((r) => setTimeout(r, 250))
    }
  }
}

/** Deletes a folder without entering a single link. A link is taken away as an entry; what it points at is not touched. */
export async function deleteTree(dir: string): Promise<void> {
  const st = await fs.promises.lstat(dir)
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`${dir} is not a folder`)
  const drop = async (at: string): Promise<void> => {
    for (let i = 0; ; i++) {
      try {
        return await fs.promises.unlink(at)
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (code === 'ENOENT') return
        if (i >= 4) throw e
        // Read-only, or looked at by a scanner this moment.
        if (!(await fs.promises.lstat(at)).isSymbolicLink()) await fs.promises.chmod(at, 0o666).catch(() => undefined)
        await new Promise((r) => setTimeout(r, 60 * i))
      }
    }
  }
  const list = await fs.promises.readdir(dir, { withFileTypes: true })
  for (let i = 0; i < list.length; i += 32) {
    const down: string[] = []
    await Promise.all(list.slice(i, i + 32).map(async (d) => {
      const at = path.join(dir, d.name)
      const s = await fs.promises.lstat(at)
      if (s.isSymbolicLink() || d.isSymbolicLink()) {
        // Never a recursive delete here, whatever it is.
        await fs.promises.unlink(at).catch(() => fs.promises.rmdir(at))
      } else if (s.isDirectory()) down.push(at)
      else await drop(at)
    }))
    for (const at of down) await deleteTree(at)
  }
  await fs.promises.rmdir(dir).catch(async (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPERM' && e.code !== 'EACCES' && e.code !== 'EBUSY' && e.code !== 'ENOTEMPTY') throw e
    await fs.promises.chmod(dir, 0o777).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 150))
    await fs.promises.rmdir(dir)
  })
}

const contents = (dir: string): string | null => {
  try {
    return fs.readdirSync(dir).sort().join('\0')
  } catch {
    return null
  }
}

export interface RemoveHooks {
  /** Asked for the state of things at this very moment. */
  known(): Known
  /** Null when the run may go on, or why it may not (someone started working). */
  hold(): string | null
  /** Writes the journal to disk, or clears it. Must have landed when it returns; false stops everything. */
  journal(j: Journal | null): boolean
  /** Called once nothing can go wrong any more and before the first file is deleted. False stops the removal. */
  record(r: { sha: string; branch: string; bytes: number }): boolean
  /** For tests: runs between two steps. */
  between?(step: 'checked' | 'moved' | 'verified' | 'deleted', at: string): void | Promise<void>
}

/** Takes one copy's folder away, after looking at all of it again. The branch stays. */
export async function removeCopy(target: { path: string; repo: string }, hooks: RemoveHooks): Promise<Removal> {
  const [repo] = await repositories([target.repo])
  const w = repo?.worktrees.find((x) => folderKey(x.path) === folderKey(target.path))
  if (!repo || !w) return { ok: false, why: 'Git does not list it any more.' }
  const known = hooks.known()
  const first = await inspect(w, repo, known, { deep: true })
  const said = decide(first.facts, known.days, known.now)
  if (said.verdict !== 'safe' || !first.tree || !first.admin || !w.branch) return { ok: false, why: said.verdict === 'safe' ? 'It could not be checked in full.' : said.why }
  await hooks.between?.('checked', w.path)
  if (await heldOpen(w.path)) return { ok: false, why: 'A program has something in it open.' }
  const wait = hooks.hold()
  if (wait) return { ok: false, why: wait, stop: true }
  const later = hooks.known()
  if (later.uses.some((u) => u.dir && insideOf(u.dir, w.path))) return { ok: false, why: 'It came into use.' }

  const aside = path.join(path.dirname(w.path), `.ensemble-rm-${randomBytes(6).toString('hex')}`)
  const j: Journal = { step: 'moving', path: w.path, aside, repo: repo.main, branch: w.branch, sha: first.facts.head }
  if (!hooks.journal(j)) return { ok: false, why: 'Nothing can be written to disk.', stop: true }
  let blocked: string | null
  try {
    blocked = await sideStep(w.path, aside)
  } catch (e) {
    hooks.journal(null)
    return { ok: false, why: (e as Error).message, stop: true }
  }
  if (blocked) {
    hooks.journal(null)
    return { ok: false, why: 'A program has something in it open.' }
  }
  const putBack = async (why: string, stop = false): Promise<Removal> => {
    try {
      if (fs.existsSync(w.path)) throw new Error('something else is in its place now')
      await fs.promises.rename(aside, w.path)
      hooks.journal(null)
      return { ok: false, why, stop }
    } catch (e) {
      // The journal stays: the next start tries again.
      return { ok: false, why: `${why} Its folder is at ${aside}: ${(e as Error).message}`, stop: true }
    }
  }
  // Out of reach now: nobody finds it by its old name, and on Windows nothing in it was open. Whatever was written up to
  // the move shows here, or not at all.
  let targets: [string, string | null][]
  try {
    await hooks.between?.('moved', aside)
    if (fs.existsSync(w.path)) return await putBack('Something was written to it just now.', true)
    const changed = await reread(repo.main, aside, first.admin)
    const again = await look(aside)
    const head = (await ask(repo.main, ['rev-parse', '--verify', 'HEAD^{commit}'], { GIT_DIR: first.admin })).trim()
    const branch = (await ask(repo.main, ['rev-parse', '--verify', `refs/heads/${w.branch}^{commit}`])).trim()
    if (changed.length || again.mark !== first.tree.mark || head !== j.sha || branch !== j.sha || fs.existsSync(path.join(first.admin, 'locked'))) return await putBack('It changed just now, so it was left as it is.')
    targets = again.links.flatMap((l) => (l.target ? [[l.target, contents(l.target)] as [string, string | null]] : []))
    await hooks.between?.('verified', aside)
    if (!hooks.record({ sha: j.sha, branch: w.branch, bytes: first.tree.bytes })) return await putBack('Nothing can be written to disk.', true)
    if (!hooks.journal({ ...j, step: 'deleting' })) return await putBack('Nothing can be written to disk.', true)
  } catch (e) {
    return await putBack(`It could not be checked: ${(e as Error).message}`, true)
  }
  const done = { ok: true as const, sha: j.sha, branch: w.branch, bytes: first.tree.bytes }
  try {
    await deleteTree(aside)
  } catch (e) {
    return { ok: false, why: `Not all of ${aside} could be deleted: ${(e as Error).message}`, stop: true }
  }
  await hooks.between?.('deleted', aside)
  const hurt = targets.find(([t, was]) => was !== null && contents(t) !== was)
  if (hurt) return { ok: false, why: `The folder ${hurt[0]}, which it linked to, changed meanwhile.`, stop: true }
  await forget(repo.main, w.path)
  hooks.journal(null)
  return done
}

/** Takes one missing copy off git's list. Never `worktree prune`: that also forgets copies on a drive that is only unplugged. */
export async function forget(repo: string, at: string): Promise<boolean> {
  if (fs.existsSync(at)) return false
  return (await git(repo, ['worktree', 'remove', '--force', at])).code === 0
}

/** After a crash: a copy that was only moved goes back where it was; one whose deletion had begun is finished. Returns what is left to say. */
export async function recoverRemoval(j: Journal | null, clear: () => void): Promise<string | null> {
  if (!j || typeof j.path !== 'string' || typeof j.aside !== 'string') return null
  // Only ever a folder this file made, next to the copy it came from.
  if (!ASIDE.test(j.aside) || path.dirname(path.resolve(j.aside)) !== path.dirname(path.resolve(j.path))) return null
  try {
    if (!fs.existsSync(j.aside)) {
      if (j.step === 'deleting') await forget(j.repo, j.path)
      clear()
      return null
    }
    if (j.step === 'deleting') {
      await deleteTree(j.aside)
      await forget(j.repo, j.path)
      clear()
      return null
    }
    if (fs.existsSync(j.path)) return `A work copy was set aside at ${j.aside}, and another folder is in its place.`
    await fs.promises.rename(j.aside, j.path)
    clear()
    return null
  } catch (e) {
    return `A work copy at ${j.aside} could not be put right: ${(e as Error).message}`
  }
}

/** Makes the folder again from its branch, or from its commit when the branch has gone since. */
export async function bringBack(r: { path: string; repo: string; branch: string; sha: string }): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  if (!fs.existsSync(r.repo)) return { ok: false, error: `The project folder ${r.repo} is not there.` }
  // Still on git's list without a folder (a clean-up that was cut off): the branch counts as checked out there until it is off.
  if (!fs.existsSync(r.path)) await forget(r.repo, r.path)
  let at = r.path
  for (let n = 2; fs.existsSync(at); n++) at = `${r.path}-${n}`
  const has = (await git(r.repo, ['show-ref', '--verify', '--quiet', `refs/heads/${r.branch}`])).code === 0
  if (!has && (await git(r.repo, ['cat-file', '-e', `${r.sha}^{commit}`])).code !== 0) return { ok: false, error: `Neither the branch ${r.branch} nor its last commit is in the project any more.` }
  const made = await git(r.repo, has ? ['worktree', 'add', at, r.branch] : ['worktree', 'add', '-b', r.branch, at, r.sha])
  return made.code === 0 ? { ok: true, path: at } : { ok: false, error: made.err.trim().split('\n').pop() || 'Git could not make the folder.' }
}
