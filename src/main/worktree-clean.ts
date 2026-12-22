import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { CopyCode, CopyVerdict, HeldFiles, Loss } from '@shared/work-copies'
import type { TaskWorktree } from '@shared/types'
import {
  ask, breathe, finish, folderKey, git, keyOf, linkedModules, listedByGit, look, network, plain, readStatus, reread, STATUS, there, tipOf, unplaced, warmKeys, within,
  type Tracked, type Tree,
} from './copy-base'
import { HOLD, PIN, setAside, type Gone, type Journal, type MoveHooks, type Removal } from './set-aside'

export type { Loss, Tree, Gone, Journal, Removal }
export { breathe, deleteTree, folderKey, insideOf, look, warmKeys } from './copy-base'
export { bringBack, forget, type Back } from './set-aside'

// Which old work copies can go. The rules that hold everywhere in this file:
// - a copy is found by asking git, never by its folder's name, and only the app's own, single record of a finished
//   task lets it go by itself;
// - work that is not committed keeps the copy. Files git was told to ignore do not: they are set aside when it goes
//   (set-aside.ts), whatever they are, and nobody guesses which of them matter;
// - what decided that a copy may go is asked again in the step that moves its folder, and looked at again after the
//   move, when nobody can reach it by name;
// - nothing here blocks the app: paths are resolved in the background and remembered.

const DAY = 86_400_000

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
  await warmKeys(folders.map(plain).filter((d) => d && !network(d)))
  for (const dir of folders.map(plain)) {
    if (!dir || network(dir) || looked.has(keyOf(dir)) || !(await there(dir))) continue
    looked.add(keyOf(dir))
    const r = await git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
    if (r.code !== 0 || !r.out.trim()) continue
    const common = path.resolve(r.out.trim())
    const key = keyOf(common)
    if (found.has(key)) continue
    const list = await git(dir, ['worktree', 'list', '--porcelain', '-z'])
    if (list.code !== 0) continue
    const worktrees = parseList(list.out)
    if (!worktrees.length) continue
    await warmKeys(worktrees.map((w) => w.path))
    found.set(key, { main: worktrees[0].path, common, worktrees })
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
  /** Every project folder the app knows of. */
  folders?: string[]
  days: number
  now: number
}

export type Claim =
  /** One record of this app says this folder, on this branch, in this project, belongs to its task. */
  | 'one'
  /** Two records, or one that does not agree with what is there. */
  | 'unclear'
  /** No record. Its name and place follow the app's own rule. */
  | 'looks-like'
  | 'none'

interface Index { path: Map<string, TaskNote[]>; branch: Map<string, TaskNote[]>; uses: { key: string; why: string }[]; unplaced: string | null }
const indexes = new WeakMap<Known, Index>()

/** The app's records by folder and by branch. Made once per question, so that 400 copies and 300 tasks are 700 steps, not 120,000. */
function indexOf(known: Known): Index {
  const have = indexes.get(known)
  if (have) return have
  const out: Index = { path: new Map(), branch: new Map(), uses: known.uses.filter((u) => u.dir && !network(u.dir)).map((u) => ({ key: keyOf(u.dir), why: u.why })), unplaced: known.uses.find((u) => u.dir && unplaced(u.dir))?.why ?? null }
  const add = (m: Map<string, TaskNote[]>, k: string, t: TaskNote): void => void (m.get(k)?.push(t) ?? m.set(k, [t]))
  for (const t of known.tasks) {
    // Its folder is gone and its record knows: it lays claim to nothing, and its place may have been used again.
    if (t.worktree.cleanedAt) continue
    add(out.path, keyOf(t.worktree.path), t)
    add(out.branch, t.worktree.branch, t)
  }
  indexes.set(known, out)
  return out
}

/** The paths of a question, for warmKeys. */
export const pathsOf = (known: Known): string[] => [...known.tasks.flatMap((t) => (t.worktree.cleanedAt ? [] : [t.worktree.path, t.worktree.repo])), ...known.uses.map((u) => u.dir).filter((d) => d && (!network(d) || unplaced(d))), ...(known.root ? [known.root] : [])]

/** Whose a copy is, by the app's own records. Task numbers start at t1 in every chat, so a name alone proves nothing. */
export function claimOn(w: Listed, repo: Repository, known: Known): { claim: Claim; tasks: TaskNote[] } {
  const ix = indexOf(known)
  const at = keyOf(w.path)
  const inRepo = (t: TaskNote): boolean => repo.worktrees.some((r) => keyOf(r.path) === keyOf(t.worktree.repo))
  const here = ix.path.get(at) || []
  const same = (w.branch ? ix.branch.get(w.branch) || [] : []).filter((t) => !here.includes(t) && inRepo(t))
  const tasks = [...here, ...same]
  if (tasks.length) {
    const [t] = tasks
    const one = tasks.length === 1 && here.length === 1 && !!t.chatId && !!t.taskId && t.worktree.branch === w.branch && inRepo(t) && keyOf(t.worktree.repo) !== at
    return { claim: one ? 'one' : 'unclear', tasks }
  }
  const id = /^task\/(t\d+)-[a-z0-9-]+$/.exec(w.branch || '')?.[1]
  const name = id && new RegExp(`^(.+)-wt-${id}(?:-\\d+)?$`).exec(path.basename(w.path))?.[1]
  const beside = path.dirname(at)
  const like = !!name && repo.worktrees.some((r) => r !== w && path.basename(r.path) === name && (path.dirname(keyOf(r.path)) === beside || (!!known.root?.trim() && keyOf(known.root) === beside)))
  return { claim: like ? 'looks-like' : 'none', tasks }
}

// ───────────── the look at one copy ─────────────




/** Everything the decision rests on. Nothing in here is a guess: what could not be read is in `error`. */
export interface Facts {
  main: boolean
  claim: Claim
  exists: boolean
  /** The folder is a real folder and git's records on both sides point at each other. */
  sound: boolean
  locked: boolean
  branch: string | null
  branchSha: string | null
  head: string
  /** The branch the record of this folder names, when there is one. */
  taskBranch?: string
  /** Every record that lays claim to this folder or its branch. */
  tasks: { status: string; state: TaskWorktree['state']; parallel: boolean; recovering: boolean }[]
  usedBy: string | null
  operation: string | null
  uncommitted: string[]
  hidden: string[]
  submodules: string[]
  /** Made after the one the record is about, or holding commits its merge does not have: the record says nothing about it. */
  notThisOne?: 'later' | 'more'
  /** Something else that needs files in this folder: another copy's node_modules leads here. */
  neededBy: string | null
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

/** Who asks. The app by itself; the person, for copies that only look like the app's; or the person's own Merge, right after it. */
export type Asker = 'app' | 'person' | 'merge'

const ENDED = new Set(['failed', 'cancelled', 'interrupted'])

/** The whole decision, from the facts alone. `safe` is the last line: every other answer is asked first. */
export function decide(f: Facts, days: number, now: number, asker: Asker = 'app'): { verdict: CopyVerdict; code: CopyCode; why: string } {
  const keep = (code: CopyCode, why: string) => ({ verdict: 'keep' as const, code, why })
  const person = (code: CopyCode, why: string) => ({ verdict: 'ask' as const, code, why })
  if (f.main) return keep('main', 'This is the project itself.')
  if (f.claim === 'none') return keep('not-ours', 'Not made by Ensemble for a task. Ensemble never removes it.')
  if (!f.exists) return keep('missing', 'Its folder is not there. The branch is untouched.')
  if (f.locked) return keep('locked', 'Someone locked it, so it stays.')
  if (f.usedBy) return keep('in-use', `In use by ${f.usedBy}.`)
  for (const t of f.tasks) {
    if (t.status === 'running' || t.status === 'queued') return keep('busy-task', 'Its task is still being worked on.')
    if (t.recovering) return keep('busy-task', 'Its task was cut short and can still be picked up again.')
    if (t.status === 'done' && t.state === 'active') return keep('review', 'Finished and waiting for your review.')
    if (t.parallel || t.state === 'kept') return keep('set-aside', 'Set aside for you to look at.')
    if (t.status !== 'done' && !ENDED.has(t.status)) return person('unreadable', 'It could not be checked: the state of its task is not known.')
  }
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
  if (f.neededBy) return keep('needed', `${f.neededBy} uses the installed packages in it.`)
  if (f.notThisOne) return person('other-copy', f.notThisOne === 'later' ? 'It was made later than the copy Ensemble has on record here, so its task is not known.' : 'Its latest commit was not found in the merge of its task.')
  // The person has just merged this very task: neither its age nor how many old records share its number matters.
  if (asker === 'merge') return { verdict: 'safe', code: 'ready', why: 'Merged, with everything saved.' }
  const age = now - f.lastActive
  // A clock that jumped, or a file from the future, never makes a copy old.
  if (!Number.isFinite(age) || age < days * DAY) {
    const d = Math.max(0, Math.floor(age / DAY))
    return keep('recent', `Last used ${d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`}. It is looked at again after ${days} days without use.`)
  }
  if (f.claim === 'unclear') return person('two-records', 'More than one task lays claim to this folder or its branch.')
  if (f.claim === 'looks-like' && asker !== 'person') return person('unclaimed', 'It is named like Ensemble’s work copies, but no task here has a record of it.')
  return { verdict: 'safe', code: 'ready', why: 'Finished, saved and unused.' }
}

export interface Looked {
  facts: Facts
  task?: TaskNote
  tracked?: Tracked
  /** Commits the logs name and no branch holds. */
  extras?: string[]
  tree: Tree | null
  /** The copy's own folder inside the shared .git. */
  admin: string | null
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

/** What of the app is working in a folder, if anything. */
function userOf(known: Known, at: string): string | null {
  const ix = indexOf(known)
  // Something is open on this computer under a shared name nobody could place: it may be this very folder.
  return ix.uses.find((u) => within(u.key, at))?.why ?? ix.unplaced
}

/**
 * Whether a record is about another copy than the one that is there: task numbers start again in every chat, so the
 * folder and the branch of an old task are used again by a new one, and the new one's record may be gone.
 */
async function strange(t: TaskNote, admin: string, head: string, repo: Repository): Promise<'later' | 'more' | undefined> {
  const { createdAt, state, mergeSha } = t.worktree
  let made = 0
  try {
    made = Number(/^[0-9a-f]+ [0-9a-f]+ [^\t\n]*> (\d+) [+-]\d{4}/.exec(fs.readFileSync(path.join(admin, 'logs', 'HEAD'), 'utf8'))?.[1] || 0) * 1000
  } catch {
    /* no log: the folder's own age says it */
  }
  made ||= fs.statSync(path.join(admin, 'gitdir')).birthtimeMs
  // The record is written right after the copy is made. One from before this century has no time in it.
  if (createdAt > 1e12 && made > createdAt) return 'later'
  if (state !== 'merged') return undefined
  const r = await git(repo.main, ['merge-base', '--is-ancestor', head, mergeSha || `refs/heads/${t.worktree.base}`])
  // 1: it is not. 128: there is no such merge any more. Anything else is no answer at all.
  if (r.code !== 0 && r.code !== 1 && r.code !== 128) throw new Error(`git merge-base ended with ${r.code}`)
  if (r.code !== 0) return 'more'
  return undefined
}

/** Looks at one copy. Cheap questions first; the files are walked only when nothing else already keeps it. */
export async function inspect(w: Listed, repo: Repository, known: Known, opts: { deep?: boolean; stop?: () => boolean; asker?: Asker; needs?: Needs } = {}): Promise<Looked> {
  const { claim, tasks } = claimOn(w, repo, known)
  const at = keyOf(w.path)
  const mine = tasks.find((t) => keyOf(t.worktree.path) === at)
  const f: Facts = {
    main: w.main || w.bare || at === keyOf(repo.main), claim, exists: false, sound: true, locked: w.locked, branch: w.branch, branchSha: null, head: w.head,
    taskBranch: claim === 'one' ? undefined : mine?.worktree.branch,
    tasks: tasks.map((t) => ({ status: t.status, state: t.worktree.state, parallel: t.parallel, recovering: t.recovering })),
    usedBy: null, operation: null, uncommitted: [], hidden: [], submodules: [], neededBy: null, onlyHere: 0, ownRefs: false, nested: [], odd: null, lastActive: Infinity,
  }
  if (claim === 'unclear' && tasks.length > 1) f.taskBranch = undefined
  const res: Looked = { facts: f, task: claim === 'one' ? tasks[0] : undefined, tree: null, admin: null }
  const asker = opts.asker ?? 'app'
  // Answers that need no look inside. Nothing that ends here is ever safe.
  const early = (): boolean => ['missing', 'locked', 'in-use', 'busy-task', 'review', 'set-aside', 'other-branch'].includes(decide({ ...f, branchSha: f.branchSha ?? f.head }, known.days, known.now, asker).code)
  try {
    f.exists = await there(w.path)
    if (f.main || claim === 'none' || !f.exists) return res
    f.usedBy = userOf(known, at)
    const inside = repo.worktrees.find((o) => o !== w && within(keyOf(o.path), at))
    if (inside) f.nested.push(path.basename(inside.path))
    if (early()) return res
    const admin = (res.admin = adminOf(w, repo))
    f.sound = !!admin
    if (!admin) return res
    f.locked ||= fs.existsSync(path.join(admin, 'locked'))
    f.operation = OPERATIONS.find(([name]) => fs.existsSync(path.join(admin, name)))?.[1] ?? null
    f.ownRefs = fs.existsSync(path.join(admin, 'config.worktree')) || hasFiles(path.join(admin, 'refs'))
    f.head = (await ask(w.path, ['rev-parse', '--verify', 'HEAD^{commit}'])).trim()
    if (w.branch) {
      f.branchSha = await tipOf(repo.main, w.branch)
      const on = await git(w.path, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
      if (on.out.trim() !== w.branch) f.branch = on.out.trim() || null
    }
    f.uncommitted = readStatus(await ask(w.path, STATUS)).filter((x) => !linkedModules(w.path, x))
    const tracked = (res.tracked = await listedByGit(w.path, undefined, (file, flag, mode) => {
      // Lower case: "assume unchanged". S: "skip", which a partial checkout uses for files that are not there at all.
      if (/[a-z]/.test(flag) || (flag === 'S' && fs.existsSync(path.join(w.path, file)))) f.hidden.push(file)
      if (mode === '160000' && (hasFiles(path.join(w.path, file)) || fs.existsSync(path.join(admin, 'modules')))) f.submodules.push(file)
    }))
    // What only this copy's own log names is lost to git once the copy is gone. The branch's log stays.
    const named = logged(path.join(admin, 'logs', 'HEAD'))
    for (const s of logged(path.join(repo.common, 'logs', 'refs', 'heads', ...(w.branch || '-').split('/')))) named.delete(s)
    if (w.branch) named.delete(f.head)
    else named.add(f.head)
    if (named.size) f.onlyHere = (await ask(repo.main, ['rev-list', '--ignore-missing', '--no-walk=unsorted', ...named, '--not', '--branches', '--tags', '--remotes'])).split('\n').filter(Boolean).length
    f.lastActive = Math.max(...tasks.map((t) => Math.max(t.finishedAt || 0, t.worktree.createdAt || 0)), lastLogged(path.join(admin, 'logs', 'HEAD')), fs.statSync(path.join(admin, 'HEAD')).mtimeMs)
    if (tasks.length === 1) f.notThisOne = await strange(tasks[0], admin, f.head, repo)
    // The files are walked only when nothing so far keeps it. A copy that only looks like the app's, or that two records
    // name, is looked at just the same: the person is told what is in it.
    const so = decide(f, known.days, known.now, asker)
    if (so.verdict !== 'safe' && so.code !== 'unclaimed' && so.code !== 'two-records') return res
    if (opts.deep) f.uncommitted.push(...(await reread(w.path, w.path, admin)).filter((x) => !f.uncommitted.includes(x)))
    const t = (res.tree = await look(w.path, opts.stop, tracked))
    // The files' own times: a git status by any program rewrites the index, so the index says nothing about use.
    f.lastActive = Math.max(f.lastActive, t.newest)
    f.nested.push(...t.nested)
    f.odd = t.odd
    f.neededBy = opts.needs ? await opts.needs.of(w) : await new Needs(repo, known).of(w)
  } catch (e) {
    f.error = (e as Error).message.split('\n')[0].slice(0, 200)
  }
  return res
}

/**
 * Which other folders lead into a copy: a teammate may link its node_modules to one that is already installed. Looked
 * through are the project, its copies, the app's open folders and every other project the app knows of, a few folders
 * deep, and in each node_modules the packages themselves, which may be links too.
 */
export class Needs {
  private links?: Promise<{ from: string; to: string }[]>
  constructor(private readonly repo: Repository, private readonly known: Known, private readonly more: string[] = []) {}

  private async collect(): Promise<{ from: string; to: string }[]> {
    const out: { from: string; to: string }[] = []
    const all = [...this.repo.worktrees.map((w) => w.path), ...this.known.uses.map((u) => u.dir), ...(this.known.folders || []), ...this.more].filter(Boolean).map(plain).filter((d) => !network(d))
    await warmKeys(all)
    const dirs = [...new Map(all.map((d) => [keyOf(d), d])).values()]
    const scan = async (top: string): Promise<void> => {
      const own = finish(top)
      const follow = async (at: string): Promise<void> => {
        const to = await fs.promises.readlink(at).then((x) => plain(path.resolve(path.dirname(at), x)), () => null)
        if (!to || within(finish(to), own)) return
        const real = await fs.promises.realpath(at).catch(() => null)
        out.push({ from: top, to: finish(plain(real ?? to)) })
      }
      // The nearest folders first: a folder with everything in it (a home folder) is not read to the end.
      let level = [top]
      let budget = 3000
      for (let depth = 0; level.length && depth < 7; depth++) {
        const down: string[] = []
        for (const dir of level) {
          if (budget-- <= 0) return
          const packages = path.basename(dir) === 'node_modules' || (path.basename(dir).startsWith('@') && path.basename(path.dirname(dir)) === 'node_modules')
          const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
          for (const d of list) {
            const at = path.join(dir, d.name)
            if (d.isSymbolicLink()) await follow(at)
            else if (d.isDirectory() && d.name !== '.git' && d.name !== HOLD && (packages ? d.name.startsWith('@') : list.length <= 1000 || d.name === 'node_modules')) down.push(at)
          }
        }
        level = down
      }
    }
    let next = 0
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < dirs.length) await scan(dirs[next++])
    }))
    return out
  }

  async of(w: Listed): Promise<string | null> {
    const at = keyOf(w.path)
    for (const l of await (this.links ??= this.collect())) if (within(l.to, at) && !within(keyOf(l.from), at)) return path.basename(l.from)
    return null
  }

  /** Just before a removal: the usual place, in every checkout and project, as it is this moment. */
  async now(w: Listed): Promise<string | null> {
    const at = keyOf(w.path)
    const tops = [...new Set([...this.repo.worktrees.map((o) => o.path), ...(this.known.folders || []), ...this.more])]
    let hit: string | null = null
    for (let i = 0; i < tops.length && !hit; i += 32) {
      await Promise.all(tops.slice(i, i + 32).map(async (o) => {
        if (o === w.path || network(o)) return
        const to = await fs.promises.realpath(path.join(plain(o), 'node_modules')).catch(() => null)
        if (to && within(finish(plain(to)), at) && !within(finish(plain(o)), at)) hit = path.basename(o)
      }))
    }
    return hit
  }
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

// ───────────── taking one away ─────────────

export interface RemoveHooks extends MoveHooks {
  /** Asked for the state of things at this very moment. Must not wait for anything. */
  known(): Known
}

/** Asked once more right before the move. */
const usedBy = async (needs: Needs, w: Listed): Promise<string | null> => {
  const by = await needs.now(w)
  return by && `${by} uses the installed packages in it.`
}

/** Takes one copy away, after looking at all of it again. The branch stays, and so does every file git does not have. */
export async function removeCopy(target: { path: string; repo: string }, hooks: RemoveHooks, opts: { asker?: Asker; needs?: Needs } = {}): Promise<Removal> {
  const asker = opts.asker ?? 'app'
  const [repo] = await repositories([target.repo])
  if (!repo) return { ok: false, why: 'Its project folder is not there.' }
  await warmKeys([target.path])
  const at = keyOf(target.path)
  const w = repo.worktrees.find((x) => keyOf(x.path) === at)
  if (!w) return { ok: false, why: 'Git does not list it any more.' }
  const known = hooks.known()
  await warmKeys(pathsOf(known))
  const needs = opts.needs ?? new Needs(repo, known)
  const first = await inspect(w, repo, known, { deep: true, asker, needs })
  const said = decide(first.facts, known.days, known.now, asker)
  if (said.verdict !== 'safe' || !first.tree || !first.admin || !first.tracked || !w.branch) return { ok: false, why: said.verdict === 'safe' ? 'It could not be checked in full.' : said.why }
  // Resolved now, in the background, so that the question in the last step has every answer at hand.
  await warmKeys(pathsOf(hooks.known()))
  return setAside({ path: w.path, repo: repo.main, branch: w.branch, sha: first.facts.head, admin: first.admin, tree: first.tree, tracked: first.tracked }, hooks, () => {
    // Whose it is, what its task is doing and who works in it: from the records as they are in this step.
    const now = hooks.known()
    const { claim, tasks } = claimOn(w, repo, now)
    const f: Facts = { ...first.facts, claim, tasks: tasks.map((t) => ({ status: t.status, state: t.worktree.state, parallel: t.parallel, recovering: t.recovering })), usedBy: userOf(now, at) }
    const d = decide(f, now.days, now.now, asker)
    return d.verdict === 'safe' ? null : d.why
  }, () => usedBy(needs, w))
}

// ───────────── the person's own Discard ─────────────

const hashOf = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32)

async function lossLook(wt: TaskWorktree): Promise<{ loss: Loss; w?: Listed; repo?: Repository; looked?: Looked }> {
  const [repo] = await repositories([wt.repo])
  const none: Loss = { exists: false, uncommitted: [], files: [], commits: 0, stamp: '' }
  if (!repo) return { loss: { ...none, blocked: 'Its project folder is not there.' } }
  const tip = await tipOf(repo.main, wt.branch)
  const commits = tip ? Number((await ask(repo.main, ['rev-list', '--count', tip, '--not', `--exclude=${wt.branch}`, '--branches', '--tags', '--remotes'])).trim()) : 0
  const at = folderKey(wt.path)
  const w = repo.worktrees.find((x) => keyOf(x.path) === at)
  if (!w || !(await there(wt.path))) return { loss: { ...none, commits, stamp: hashOf([tip, commits]) }, repo }
  const stateless: Known = { tasks: [{ chatId: '-', taskId: '-', title: '', status: 'failed', parallel: false, recovering: false, worktree: { ...wt, cleanedAt: undefined, state: 'active' } }], uses: [], days: 0, now: Date.now() }
  const looked = await inspect(w, repo, stateless, { asker: 'merge' })
  const f = looked.facts
  const tracked: Tracked = looked.tracked ?? new Map()
  if (looked.admin && !f.error) f.uncommitted = [...new Set([...f.uncommitted, ...f.hidden, ...(await reread(w.path, w.path, looked.admin))])].sort()
  looked.tree ??= await look(w.path, undefined, tracked)
  const unsaved = new Set(f.uncommitted)
  const files = [...looked.tree.items].filter(([name, x]) => x.files && !unsaved.has(name)).sort((a, b) => b[1].bytes - a[1].bytes || (a[0] < b[0] ? -1 : 1)).map(([name, x]) => (x.files <= x.names.length && !/(^|\/)node_modules$/.test(name) ? x.names : [`${name} (${x.files} files)`])).flat()
  if (looked.admin && tip) looked.extras = await onlyLogged(repo, wt.branch, looked.admin, tip)
  const blocked = f.locked ? 'Someone locked it.' : f.error ? `It could not be checked: ${f.error}` : !f.sound || !looked.admin ? 'Git’s records and this folder do not match.' : f.branch !== wt.branch ? 'It is on another branch now.'
    : !tip || tip !== f.head ? 'Its branch does not hold its latest commit.' : f.nested.length || looked.tree.nested.length ? `Another repository is inside it: ${some([...f.nested, ...looked.tree.nested])}` : f.submodules.length ? 'It holds a submodule.' : f.operation ? `A git ${f.operation} is half done in it.` : undefined
  const loss = { exists: true, uncommitted: f.uncommitted, files, commits: commits + f.onlyHere, blocked, stamp: hashOf([f.head, f.uncommitted, files, commits, looked.tree.mark]) }
  return { loss, w, repo, looked }
}

/** A look that failed blocks the discard, with the reason. */
const lossSafely = (wt: TaskWorktree): ReturnType<typeof lossLook> =>
  lossLook(wt).catch((e: Error) => ({ loss: { exists: true, uncommitted: [], files: [], commits: 0, blocked: `It could not be checked: ${e.message.split('\n')[0].slice(0, 200)}.`, stamp: '' } }))

/** What goes for good when a task's work is discarded. */
export const lossOf = async (wt: TaskWorktree): Promise<Loss> => (await lossSafely(wt)).loss

/** Commits that only the logs of a branch and its copy name: earlier versions of an amended commit, and the like. */
async function onlyLogged(repo: Repository, branch: string, admin: string, tip: string): Promise<string[]> {
  const named = [...new Set([...logged(path.join(admin, 'logs', 'HEAD')), ...logged(path.join(repo.common, 'logs', 'refs', 'heads', ...branch.split('/')))])].slice(-400)
  return named.length ? (await ask(repo.main, ['rev-list', '--ignore-missing', '--no-walk=unsorted', ...named, '--not', tip, '--branches', '--tags', '--remotes'])).split('\n').filter(Boolean) : []
}

/**
 * Discards a task's work: the folder and the branch go, only exactly as the person was shown them (`stamp`). What was
 * in it is set aside and its commits get a mark of their own, so all of it can be brought back for 30 days.
 */
export async function discardCopy(wt: TaskWorktree, stamp: string | undefined, hooks: Omit<RemoveHooks, 'hold'>): Promise<{ ok: boolean; error?: string; loss?: Loss; held?: HeldFiles }> {
  const { loss, w, repo, looked } = await lossSafely(wt)
  if (loss.blocked) return { ok: false, error: `${loss.blocked} It was left as it is.`, loss }
  if (stamp !== loss.stamp) return { ok: false, error: stamp ? 'Something in it changed since. Look at it once more.' : 'Look at what is in it first.', loss }
  if (!repo) return { ok: false, error: 'Its project folder is not there.', loss }
  if (w && looked?.tree && looked.admin && looked.tracked) {
    const r = await setAside({
      path: w.path, repo: repo.main, branch: wt.branch, sha: looked.facts.head, admin: looked.admin, tree: looked.tree, tracked: looked.tracked, changed: loss.uncommitted, extras: looked.extras, discard: true,
    }, { ...hooks, hold: () => null }, () => null, () => usedBy(new Needs(repo, hooks.known()), w))
    return r.ok ? { ok: true, loss, held: r.held } : { ok: false, error: r.why, loss }
  }
  const tip = await tipOf(repo.main, wt.branch)
  if (tip) {
    const key = randomBytes(5).toString('hex')
    if ((await git(repo.main, ['update-ref', PIN + key, tip, ''])).code !== 0) return { ok: false, error: 'Git could not keep a mark on its last commit.', loss }
    if (!hooks.journal(null, { key, sha: tip, branch: wt.branch, bytes: 0 })) return { ok: false, error: 'Nothing can be written to disk.', loss }
    // Only the branch as it was shown: a commit made meanwhile keeps it.
    await git(repo.main, ['update-ref', '-d', `refs/heads/${wt.branch}`, tip])
  }
  return { ok: true, loss }
}

/** After a merge: the branch goes only when git itself agrees that all of it is in the base branch. */
export async function dropMerged(wt: TaskWorktree): Promise<boolean> {
  const tip = (await git(wt.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${wt.branch}^{commit}`])).out.trim()
  if (!tip || (await git(wt.repo, ['merge-base', '--is-ancestor', tip, `refs/heads/${wt.base}`])).code !== 0) return false
  return (await git(wt.repo, ['update-ref', '-d', `refs/heads/${wt.branch}`, tip])).code === 0
}
