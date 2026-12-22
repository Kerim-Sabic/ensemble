import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CopyCode, CopyVerdict, Loss } from '@shared/work-copies'
export type { Loss }
import type { TaskWorktree } from '@shared/types'

// Which old work copies can go, and taking one away. The folder goes; the branch stays, so everything committed can
// be brought back. Whatever is not proven is kept. The rules that hold everywhere in this file:
// - a copy is found by asking git, never by its folder's name, and only the app's own, single record of a finished
//   task lets it go by itself;
// - a file that is not in git goes only when something else makes it again (an install, a compiler). What that covers
//   is a short list of what may go, not a list of what must stay;
// - nothing is ever read or deleted through a link;
// - what decided that a copy may go is asked again in the step that moves its folder, and looked at again after the
//   move, when nobody can reach it by name;
// - nothing here blocks the app: paths are resolved in the background and remembered.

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

/** Starting a program holds the app up for a few milliseconds on Windows. Several in one go add up: one start per turn. */
let line: Promise<void> = Promise.resolve()
const myTurn = (): Promise<void> => (line = line.then(breathe))

async function git(cwd: string, args: string[], extra?: Record<string, string>): Promise<Ran> {
  await myTurn()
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

/** The commit a branch holds, or null when there is no such branch. A question git could not answer is an error, not a missing branch. */
async function tipOf(cwd: string, branch: string): Promise<string | null> {
  const ref = `refs/heads/${branch}`
  // Every branch at or below that name; a line that is not exactly it belongs to another one.
  const line = (await ask(cwd, ['for-each-ref', '--format=%(refname) %(objectname)', ref])).split('\n').find((l) => l.startsWith(`${ref} `))
  return line ? line.slice(ref.length + 1).trim() : null
}

// ───────────── folders ─────────────

const finish = (at: string): string => {
  const t = at.replace(/[\\/]+$/, '')
  return win ? t.toLowerCase() : t
}

/** Windows' long form of a local path (\\?\C:\x) is that path. */
const plain = (p: string): string => (win ? p.replace(/^[\\/]{2}[?.][\\/](?=[a-z]:)/i, '') : p)

/** Two spellings of one folder compare equal. */
export function folderKey(p: string): string {
  const at = path.resolve(plain(p))
  try {
    return finish(fs.realpathSync.native(at))
  } catch {
    // Gone: compared as written.
    return finish(at)
  }
}

/** Folder keys already worked out. A folder's real place hardly ever changes; what decides a removal asks again. */
const keys = new Map<string, { key: string; at: number }>()
const KEY_MS = 10 * 60_000
const KEY_FRESH_MS = 30_000

function keyOf(p: string): string {
  const have = keys.get(p)
  if (have && Date.now() - have.at < KEY_MS) return have.key
  const key = folderKey(p)
  keys.set(p, { key, at: Date.now() })
  return key
}

export const breathe = (): Promise<void> => new Promise((r) => setImmediate(r))

/** Works out many folder keys without holding up the app: the system resolves them on its own threads. */
export async function warmKeys(paths: Iterable<string>): Promise<void> {
  const now = Date.now()
  const list = [...new Set(paths)].filter((p) => p && !(now - (keys.get(p)?.at ?? -Infinity) < KEY_FRESH_MS))
  if (keys.size > 20_000) keys.clear()
  let next = 0
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < list.length) {
      const p = list[next++]
      const at = path.resolve(plain(p))
      const real = await fs.promises.realpath(at).catch(() => at)
      keys.set(p, { key: finish(real), at: Date.now() })
    }
  }))
}

const within = (child: string, parent: string): boolean => child === parent || child.startsWith(parent + path.sep)

export function insideOf(child: string, parent: string): boolean {
  return within(folderKey(child), folderKey(parent))
}

const network = (p: string): boolean => /^[\\/]{2}/.test(plain(p))
const there = (p: string): Promise<boolean> => fs.promises.access(p).then(() => true, () => false)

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
  await warmKeys(folders.filter((d) => d && !network(d)))
  for (const dir of folders) {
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

interface Index { path: Map<string, TaskNote[]>; branch: Map<string, TaskNote[]>; uses: { key: string; why: string }[] }
const indexes = new WeakMap<Known, Index>()

/** The app's records by folder and by branch. Made once per question, so that 400 copies and 300 tasks are 700 steps, not 120,000. */
function indexOf(known: Known): Index {
  const have = indexes.get(known)
  if (have) return have
  const out: Index = { path: new Map(), branch: new Map(), uses: known.uses.filter((u) => u.dir && !network(u.dir)).map((u) => ({ key: keyOf(u.dir), why: u.why })) }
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
export const pathsOf = (known: Known): string[] => [...known.tasks.flatMap((t) => (t.worktree.cleanedAt ? [] : [t.worktree.path, t.worktree.repo])), ...known.uses.map((u) => u.dir).filter((d) => d && !network(d)), ...(known.root ? [known.root] : [])]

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

/** Folders a build makes again, when they hold nothing but what a build writes. */
const BUILD_DIRS = new Set(['out', 'dist', 'build', '.next', '.nuxt', '.svelte-kit', '.turbo', '.vite', '.parcel-cache', '.cache', '__pycache__'])
/** What a compiler or bundler writes. Everything else in a build folder is somebody's until proven otherwise. */
const COMPILED = /\.(?:js|mjs|cjs|css|map|tsbuildinfo|d\.ts|d\.mts|d\.cts)$/i
/** Written by the system into any folder it shows. */
const SYSTEM = new Set(['.DS_Store', 'Thumbs.db'])
/** What an install writes beside the packages, and the moment it was done. */
const INSTALL_MARKS = ['.modules.yaml', '.package-lock.json', '.yarn-integrity']
/** A project has its packages and its build from here. */
const MANIFESTS = ['package.json', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']
/** Never an installed package's own, wherever it lies: keys, settings and data. */
const DATA = /^\.env(?:\..*)?$|^\.npmrc$|\.(?:env|pem|key|pfx|p12|sqlite3?(?:-\w+)?|db3?(?:-\w+)?|mdb|csv|tsv|jsonl|parquet|dump|sql|bak|docx?|xlsx?|pptx?|pdf|psd|blend|zip|tar|gz|7z|rar|mp4|mov|mkv|webm|avi|mp3|wav|flac)$/i
/** An install writes its mark last or nearly so. */
const INSTALL_GRACE = 2 * 60_000

/** A file or an empty folder that is not in git. */
interface Loose { r: string; size: number; when: number; empty?: boolean }

export interface Tree {
  bytes: number
  files: number
  /** The newest change to any file or folder. */
  newest: number
  /** Changes when any file is added, removed, resized or rewritten. */
  mark: string
  links: { at: string; target: string | null }[]
  loose: Loose[]
  /** Another repository's .git inside. */
  nested: string[]
  /** A folder that is not what it seems (a mounted drive, a cloud placeholder). */
  odd: string | null
}

/** Walks a folder without entering a single link. Reading only. `tracked`: the files git has; every other one is listed as loose. */
export async function look(root: string, stop?: () => boolean, tracked?: Set<string>): Promise<Tree> {
  const t: Tree = { bytes: 0, files: 0, newest: 0, mark: '', links: [], loose: [], nested: [], odd: null }
  // Order does not matter to the mark: entries are read side by side.
  const sum = Buffer.alloc(16)
  const walk = async (dir: string, rel: string): Promise<void> => {
    if (stop?.()) throw new Error('stopped')
    const list = await fs.promises.readdir(dir, { withFileTypes: true })
    if (!list.length && rel && tracked) t.loose.push({ r: `${rel}/`, size: 0, when: 0, empty: true })
    for (let i = 0; i < list.length; i += 48) {
      const down: [string, string][] = []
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
        if (st.isDirectory()) return void down.push([at, r])
        t.files++
        // A file with other names elsewhere (pnpm's store) frees nothing here.
        if (st.nlink <= 1) t.bytes += st.blocks ? st.blocks * 512 : st.size
        if (tracked && r !== '.git' && !tracked.has(r)) t.loose.push({ r, size: st.size, when: Math.max(st.mtimeMs, st.birthtimeMs || 0) })
      }))
      for (const [at, r] of down) await walk(at, r)
    }
  }
  await walk(root, '')
  t.mark = `${t.files}:${sum.toString('hex')}`
  return t
}

async function sameContent(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([fs.promises.readFile(a), fs.promises.readFile(b)])
  return x.equals(y)
}

/**
 * The files that are not in git and that nothing is known to make again. A file is explained only when it is
 * - part of a package that an install put there, beside a package.json git has, and not newer than that install;
 * - what a compiler writes, in a build folder that holds nothing git has, in a project with a package.json;
 * - byte for byte a copy of a file git has.
 */
export async function unexplained(root: string, tracked: Set<string>, loose: Loose[]): Promise<string[]> {
  const out: string[] = []
  const dirs = new Set<string>()
  const twins = new Map<string, string[]>()
  let n = 0
  for (const f of tracked) {
    for (let d = path.posix.dirname(f); d !== '.' && !dirs.has(d); d = path.posix.dirname(d)) dirs.add(d)
    const name = path.posix.basename(f)
    twins.get(name)?.push(f) ?? twins.set(name, [f])
    if (++n % 4000 === 0) await breathe()
  }
  const hasProject = twins.has('package.json')
  const marks = new Map<string, number>()
  const installed = async (base: string): Promise<number> => {
    const have = marks.get(base)
    if (have !== undefined) return have
    let when = 0
    if (MANIFESTS.some((m) => tracked.has(base ? `${base}/${m}` : m))) {
      for (const m of INSTALL_MARKS) when = Math.max(when, await fs.promises.stat(path.join(root, base, 'node_modules', m)).then((s) => Math.max(s.mtimeMs, s.birthtimeMs || 0), () => 0))
    }
    marks.set(base, when)
    return when
  }
  const packages = new Map<string, boolean>()
  const isPackage = async (dir: string, name: string): Promise<boolean> => {
    const have = packages.get(dir)
    if (have !== undefined) return have
    let ok = false
    try {
      ok = (JSON.parse(await fs.promises.readFile(path.join(root, dir, 'package.json'), 'utf8')) as { name?: unknown }).name === name
    } catch {
      /* no manifest: nobody installed it */
    }
    packages.set(dir, ok)
    return ok
  }
  const fromInstall = async (f: Loose, parts: string[], first: number): Promise<boolean> => {
    const when = await installed(parts.slice(0, first).join('/'))
    if (!when || f.when > when + INSTALL_GRACE) return false
    const name = parts[parts.length - 1]
    if (f.empty) return true
    if (DATA.test(name)) return false
    const last = parts.lastIndexOf('node_modules')
    const rest = parts.slice(last + 1)
    if (rest.length === 1) return INSTALL_MARKS.includes(rest[0]) || /^\.pnpm-workspace-state.*\.json$/.test(rest[0])
    if (rest[0] === '.bin') return rest.length === 2
    if (rest[0] === '.pnpm') return rest.length === 2 && rest[1] === 'lock.yaml'
    if (rest[0].startsWith('.')) return false
    const scoped = rest[0].startsWith('@')
    const pkg = rest.slice(0, scoped ? 2 : 1)
    return rest.length > pkg.length && isPackage([...parts.slice(0, last + 1), ...pkg].join('/'), pkg.join('/'))
  }
  for (const f of loose) {
    if (++n % 500 === 0) await breathe()
    const rel = f.r.replace(/\/$/, '')
    const parts = rel.split('/')
    const name = parts[parts.length - 1]
    if (!f.empty && SYSTEM.has(name)) continue
    const modules = parts.indexOf('node_modules')
    if (modules >= 0) {
      if (await fromInstall(f, parts, modules)) continue
    } else {
      const b = parts.slice(0, f.empty ? undefined : -1).findIndex((x) => BUILD_DIRS.has(x))
      if (b >= 0 && !dirs.has(parts.slice(0, b + 1).join('/')) && hasProject && (f.empty || COMPILED.test(name))) continue
      // A folder's own Python cache, whatever the project.
      if (parts[parts.length - 2] === '__pycache__' && /\.pyc$/i.test(name)) continue
    }
    if (!f.empty && f.size <= 64 * 1024 * 1024) {
      let copied = false
      for (const x of twins.get(name) || []) {
        const at = path.join(root, x)
        if ((await fs.promises.stat(at).then((s) => s.size, () => -1)) === f.size && (await sameContent(path.join(root, f.r), at))) {
          copied = true
          break
        }
      }
      if (copied) continue
    }
    out.push(f.r)
  }
  return out
}

/** One listing by the system, or an error: half a listing is never taken for a whole one. */
async function listed(args: string): Promise<string> {
  await myTurn()
  return new Promise((resolve, reject) => {
    execFile('cmd.exe', ['/d', '/u', '/v:off', '/c', `dir /r /a:-l ${args}`], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000, maxBuffer: 256 * 1024 * 1024, encoding: 'utf16le' }, (err, text, said) => {
      if (err || String(said || '').trim()) reject(new Error('hidden notes on files could not be listed'))
      else resolve(String(text || ''))
    })
  })
}

/**
 * Notes Windows keeps beside a file's content (named streams), which no listing of files shows and git does not have.
 * The system's own listing goes into links when it goes down by itself, so it is only sent down where there are none.
 */
async function streams(root: string, links: string[]): Promise<string[]> {
  if (!win) return []
  const base = `\\\\?\\${path.resolve(root)}`
  const at = (rel: string): string => `"${rel ? path.join(base, rel) : base}"`
  const forks = new Set<string>()
  for (const l of links) for (let d = path.posix.dirname(l); ; d = path.posix.dirname(d)) {
    const rel = d === '.' ? '' : d
    if (forks.has(rel)) break
    forks.add(rel)
    if (!rel) break
  }
  const flat = [...forks].map(at)
  const whole = forks.size ? [] : [at('')]
  for (const f of forks) for (const d of await fs.promises.readdir(path.join(root, f), { withFileTypes: true })) {
    const rel = f ? `${f}/${d.name}` : d.name
    if (d.isDirectory() && !d.isSymbolicLink() && !forks.has(rel)) whole.push(at(rel))
  }
  const jobs: string[] = []
  for (const [how, list] of [['', flat], ['/s ', whole]] as const) {
    let line = ''
    for (const x of list) {
      // A command line holds 8191 characters.
      if (line.length + x.length > 7500) {
        jobs.push(how + line)
        line = ''
      }
      line += `${x} `
    }
    if (line) jobs.push(how + line)
  }
  const found: string[] = []
  let next = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < jobs.length) {
      const text = await listed(jobs[next++])
      for (const m of text.matchAll(/^\s+[\d.,\u00a0\u202f' ]+ (.+?):([^:\r\n]+):\$DATA\r?$/gm)) if (m[2] !== 'Zone.Identifier') found.push(`${m[1].trim()} (a hidden note called ${m[2]})`)
      await breathe()
    }
  }))
  return found
}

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
  /** Not in git, and nothing is known to make it again. */
  unexplained: string[]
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
  if (f.unexplained.length) return person('ignored-files', `Has files that are not part of the project: ${some(f.unexplained)}`)
  if (f.neededBy) return keep('needed', `${f.neededBy} uses the installed packages in it.`)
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
  tracked?: Set<string>
  tree: Tree | null
  /** The copy's own folder inside the shared .git. */
  admin: string | null
}

const lines = (s: string): string[] => s.split('\0').filter(Boolean)

/** Uncommitted paths out of `git status -z`. What git ignores is found by the walk, which sees every file. */
function readStatus(out: string): string[] {
  const changed: string[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.length < 4) continue
    const xy = p.slice(0, 2)
    if (xy !== '!!') changed.push(p.slice(3))
    // A rename is followed by the old name.
    if (/[RC]/.test(xy)) i++
  }
  return changed
}

const STATUS = ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none', '--no-renames']

/** Paths that are only a link to a shared node_modules, which holds nothing of this copy's own. */
function linkedModules(root: string, rel: string): boolean {
  if (path.posix.basename(rel.replace(/\/$/, '')) !== 'node_modules') return false
  try {
    return fs.lstatSync(path.join(root, rel.replace(/\/$/, ''))).isSymbolicLink()
  } catch {
    return false
  }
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

/** Looks at one copy. Cheap questions first; the files are walked only when nothing else already keeps it. */
export async function inspect(w: Listed, repo: Repository, known: Known, opts: { deep?: boolean; stop?: () => boolean; asker?: Asker; needs?: Needs } = {}): Promise<Looked> {
  const { claim, tasks } = claimOn(w, repo, known)
  const at = keyOf(w.path)
  const mine = tasks.find((t) => keyOf(t.worktree.path) === at)
  const f: Facts = {
    main: w.main || w.bare || at === keyOf(repo.main), claim, exists: false, sound: true, locked: w.locked, branch: w.branch, branchSha: null, head: w.head,
    taskBranch: claim === 'one' ? undefined : mine?.worktree.branch,
    tasks: tasks.map((t) => ({ status: t.status, state: t.worktree.state, parallel: t.parallel, recovering: t.recovering })),
    usedBy: null, operation: null, uncommitted: [], hidden: [], submodules: [], unexplained: [], neededBy: null, onlyHere: 0, ownRefs: false, nested: [], odd: null, lastActive: Infinity,
  }
  if (claim === 'unclear' && tasks.length > 1) f.taskBranch = undefined
  const res: Looked = { facts: f, task: claim === 'one' ? tasks[0] : undefined, tree: null, admin: null }
  const asker = opts.asker ?? 'app'
  // Answers that need no look inside. Nothing that ends here is ever safe.
  const early = (): boolean => ['missing', 'locked', 'in-use', 'busy-task', 'review', 'set-aside', 'other-branch'].includes(decide({ ...f, branchSha: f.branchSha ?? f.head }, known.days, known.now, asker).code)
  try {
    f.exists = await there(w.path)
    if (f.main || claim === 'none' || !f.exists) return res
    f.usedBy = indexOf(known).uses.find((u) => within(u.key, at))?.why ?? null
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
    const tracked = (res.tracked = new Set<string>())
    const listed = lines(await ask(w.path, ['ls-files', '-v', '-s', '-z']))
    for (let i = 0; i < listed.length; i++) {
      if (i % 2000 === 1999) await breathe()
      const m = /^(\S) (\d+) \S+ \d+\t(.+)$/s.exec(listed[i])
      if (!m) continue
      tracked.add(m[3])
      // Lower case: "assume unchanged". S: "skip", which a partial checkout uses for files that are not there at all.
      if (/[a-z]/.test(m[1]) || (m[1] === 'S' && fs.existsSync(path.join(w.path, m[3])))) f.hidden.push(m[3])
      if (m[2] === '160000' && (hasFiles(path.join(w.path, m[3])) || fs.existsSync(path.join(admin, 'modules')))) f.submodules.push(m[3])
    }
    // What only this copy's own log names is lost to git once the copy is gone. The branch's log stays.
    const named = logged(path.join(admin, 'logs', 'HEAD'))
    for (const s of logged(path.join(repo.common, 'logs', 'refs', 'heads', ...(w.branch || '-').split('/')))) named.delete(s)
    if (w.branch) named.delete(f.head)
    else named.add(f.head)
    if (named.size) f.onlyHere = (await ask(repo.main, ['rev-list', '--ignore-missing', '--no-walk=unsorted', ...named, '--not', '--branches', '--tags', '--remotes'])).split('\n').filter(Boolean).length
    f.lastActive = Math.max(...tasks.map((t) => Math.max(t.finishedAt || 0, t.worktree.createdAt || 0)), lastLogged(path.join(admin, 'logs', 'HEAD')), fs.statSync(path.join(admin, 'HEAD')).mtimeMs)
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
    f.unexplained = await unexplained(w.path, tracked, t.loose)
    if (opts.deep && !f.unexplained.length) f.unexplained = await streams(w.path, t.links.map((l) => l.at))
    f.neededBy = opts.needs ? await opts.needs.of(w) : await new Needs(repo, known).of(w)
  } catch (e) {
    f.error = (e as Error).message.split('\n')[0].slice(0, 200)
  }
  return res
}

/**
 * Which other checkouts lead into a copy: a teammate may link its node_modules to one that is already installed. The
 * project, its other copies and the app's open folders are looked through two folders deep, where such links are made.
 */
export class Needs {
  private links?: Promise<{ from: string; to: string }[]>
  constructor(private readonly repo: Repository, private readonly known: Known) {}

  private async collect(): Promise<{ from: string; to: string }[]> {
    const out: { from: string; to: string }[] = []
    const dirs = [...new Set([...this.repo.worktrees.map((w) => w.path), ...this.known.uses.map((u) => u.dir).filter((d) => d && !network(d))])]
    const scan = async (top: string, dir: string, depth: number): Promise<void> => {
      const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
      if (depth && list.length > 400) return
      const down: string[] = []
      for (const d of list) {
        const at = path.join(dir, d.name)
        if (d.isSymbolicLink()) {
          const to = await fs.promises.realpath(at).catch(() => null)
          if (to) out.push({ from: top, to: finish(to) })
        } else if (d.isDirectory() && depth < 2 && d.name !== 'node_modules' && d.name !== '.git') down.push(at)
      }
      for (const x of down) await scan(top, x, depth + 1)
    }
    let next = 0
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < dirs.length) {
        const d = dirs[next++]
        await scan(d, d, 0)
      }
    }))
    return out
  }

  async of(w: Listed): Promise<string | null> {
    const at = keyOf(w.path)
    const hit = (await (this.links ??= this.collect())).find((l) => within(l.to, at) && !within(keyOf(l.from), at))
    if (hit) return path.basename(hit.from)
    return null
  }

  /** Just before a removal: the usual place only, in every checkout, as it is this moment. */
  async now(w: Listed): Promise<string | null> {
    const at = keyOf(w.path)
    for (const o of this.repo.worktrees) {
      if (o === w || o.path === w.path) continue
      const to = await fs.promises.realpath(path.join(o.path, 'node_modules')).catch(() => null)
      if (to && within(finish(to), at)) return path.basename(o.path)
    }
    return null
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

/**
 * Reads every tracked file again and compares it with the commit. The ordinary answer trusts sizes and times kept in
 * the index, and leaves out files git was told to skip; a fresh index in a temp folder can do neither.
 */
async function reread(cwd: string, tree: string, admin: string): Promise<string[]> {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ensemble-index-'))
  try {
    const env = { GIT_DIR: admin, GIT_WORK_TREE: tree, GIT_INDEX_FILE: path.join(tmp, 'index') }
    await ask(cwd, ['read-tree', 'HEAD'], env)
    const changed = readStatus(await ask(cwd, STATUS, env))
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

export interface Gone { sha: string; branch: string; bytes: number }

export type Removal =
  | ({ ok: true } & Gone)
  /** Nothing was removed. `stop`: something unexpected, so no more copies should be tried. */
  | { ok: false; why: string; stop?: boolean }

const ASIDE = /(?:^|[\\/])\.ensemble-rm-[0-9a-f]{12}$/
/** Commits of removed copies stay reachable here, whatever happens to their branch, so git never tidies them away. */
const PIN = 'refs/ensemble/removed/'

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

/** Moves a folder in one step. `still` is asked in the same step, before every try: whatever it says is true when the folder goes. */
async function sideStep(from: string, to: string, still: () => string | null): Promise<{ blocked: string } | { said: string } | null> {
  for (let i = 0; ; i++) {
    const said = still()
    if (said) return { said }
    try {
      await fs.promises.rename(from, to)
      return null
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code || ''
      if (code === 'ENOENT') return { said: 'It is not there any more.' }
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw e
      // A virus scanner lets go in a moment; an editor or a dev server does not.
      if (i === 2) return { blocked: code }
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

const contents = async (dir: string): Promise<string[] | null> => fs.promises.readdir(dir).then((x) => x.sort(), () => null)

export interface RemoveHooks {
  /** Asked for the state of things at this very moment. Must not wait for anything. */
  known(): Known
  /** Null when the run may go on, or why it may not (someone started working). */
  hold(): string | null
  /**
   * Writes the journal to disk, or clears one. Must have landed when it returns; false stops everything. With `gone`
   * the folder is about to be deleted: what went is written down in the same write, or neither is.
   */
  journal(j: Journal | null, gone?: Gone): boolean
  /** For tests: runs between two steps. */
  between?(step: 'checked' | 'moved' | 'verified' | 'deleted', at: string): void | Promise<void>
}

/** Takes one copy's folder away, after looking at all of it again. The branch stays. */
export async function removeCopy(target: { path: string; repo: string }, hooks: RemoveHooks, opts: { asker?: Asker; needs?: Needs } = {}): Promise<Removal> {
  const asker = opts.asker ?? 'app'
  const [repo] = await repositories([target.repo])
  const at = folderKey(target.path)
  const w = repo?.worktrees.find((x) => keyOf(x.path) === at)
  if (!repo || !w) return { ok: false, why: 'Git does not list it any more.' }
  const known = hooks.known()
  await warmKeys(pathsOf(known))
  const first = await inspect(w, repo, known, { deep: true, asker, needs: opts.needs })
  const said = decide(first.facts, known.days, known.now, asker)
  if (said.verdict !== 'safe' || !first.tree || !first.admin || !w.branch) return { ok: false, why: said.verdict === 'safe' ? 'It could not be checked in full.' : said.why }
  return moveAndDelete(w, repo, first, hooks, (now) => {
    // Whose it is, what its task is doing and who works in it: from the records as they are in this step.
    const { claim, tasks } = claimOn(w, repo, now)
    const f: Facts = {
      ...first.facts, claim, tasks: tasks.map((t) => ({ status: t.status, state: t.worktree.state, parallel: t.parallel, recovering: t.recovering })),
      usedBy: indexOf(now).uses.find((u) => within(u.key, at))?.why ?? null,
    }
    const d = decide(f, now.days, now.now, asker)
    return d.verdict === 'safe' ? null : d.why
  })
}

async function moveAndDelete(w: Listed, repo: Repository, first: Looked, hooks: RemoveHooks, still: (now: Known) => string | null): Promise<Removal> {
  const at = keyOf(w.path)
  const tree = first.tree!
  const admin = first.admin!
  await hooks.between?.('checked', w.path)
  if (await heldOpen(w.path)) return { ok: false, why: 'A program has something in it open.' }
  const needs = await new Needs(repo, hooks.known()).now(w)
  if (needs) return { ok: false, why: `${needs} uses the installed packages in it.` }
  const wait = hooks.hold()
  if (wait) return { ok: false, why: wait, stop: true }

  const aside = path.join(path.dirname(w.path), `.ensemble-rm-${randomBytes(6).toString('hex')}`)
  const j: Journal = { step: 'moving', path: w.path, aside, repo: repo.main, branch: w.branch || '', sha: first.facts.head }
  if (!hooks.journal(j)) return { ok: false, why: 'Nothing can be written to disk.', stop: true }
  try {
    const no = await sideStep(w.path, aside, () => hooks.hold() ?? still(hooks.known()))
    if (no) {
      hooks.journal(null)
      return { ok: false, why: 'said' in no ? no.said : 'A program has something in it open.' }
    }
  } catch (e) {
    hooks.journal(null)
    return { ok: false, why: (e as Error).message, stop: true }
  }
  const putBack = async (why: string, stop = false): Promise<Removal> => {
    try {
      if (fs.existsSync(w.path)) throw new Error('something else is in its place now')
      await fs.promises.rename(aside, w.path)
      hooks.journal(null)
      return { ok: false, why, stop }
    } catch (e) {
      // The journal stays: it is tried again, and Settings says where the folder is until then.
      return { ok: false, why: `${why} Its folder is at ${aside}: ${(e as Error).message}`, stop: true }
    }
  }
  // Out of reach now: nobody finds it by its old name, and on Windows nothing in it was open. Whatever was written up to
  // the move shows here, or not at all.
  const gone: Gone = { sha: j.sha, branch: j.branch, bytes: tree.bytes }
  const pin = PIN + path.basename(aside).slice(-12)
  let targets: [string, string[] | null][]
  try {
    await hooks.between?.('moved', aside)
    if (fs.existsSync(w.path)) return await putBack('Something was written to it just now.', true)
    const changed = await reread(repo.main, aside, admin)
    const again = await look(aside)
    const head = (await ask(repo.main, ['rev-parse', '--verify', 'HEAD^{commit}'], { GIT_DIR: admin })).trim()
    const branch = w.branch ? (await ask(repo.main, ['rev-parse', '--verify', `refs/heads/${w.branch}^{commit}`])).trim() : head
    if ((changed.length && !first.facts.uncommitted.length) || again.mark !== tree.mark || head !== j.sha || branch !== j.sha || fs.existsSync(path.join(admin, 'locked'))) return await putBack('It changed just now, so it was left as it is.')
    targets = []
    for (const l of again.links) if (l.target) targets.push([l.target, await contents(l.target)])
    await hooks.between?.('verified', aside)
    if ((await git(repo.main, ['update-ref', pin, j.sha])).code !== 0) return await putBack('Git could not keep a mark on its last commit.', true)
    // Once more, now that nothing can change in the folder: a task may have been started in it meanwhile.
    const now = hooks.hold() ?? still(hooks.known())
    if (now) return await putBack(now)
    if (!hooks.journal({ ...j, step: 'deleting' }, gone)) return await putBack('Nothing can be written to disk.', true)
  } catch (e) {
    return await putBack(`It could not be checked: ${(e as Error).message}`, true)
  }
  try {
    await deleteTree(aside)
  } catch (e) {
    return { ok: false, why: `Not all of ${aside} could be deleted: ${(e as Error).message}`, stop: true }
  }
  await hooks.between?.('deleted', aside)
  for (const [t, was] of targets) {
    // A folder around the copy changes by the removal itself, and one inside it is gone with it.
    const k = finish(path.resolve(t))
    if (!was?.length || within(at, k) || within(k, at) || within(k, finish(aside))) continue
    const is = new Set(await contents(t))
    if (was.some((x) => !is.has(x))) return { ok: false, why: `The folder ${t}, which it linked to, lost something meanwhile.`, stop: true }
  }
  await forget(repo.main, w.path)
  hooks.journal(null)
  return { ok: true, ...gone }
}

/** Takes one missing copy off git's list. Never `worktree prune`: that also forgets copies on a drive that is only unplugged. */
export async function forget(repo: string, at: string): Promise<boolean> {
  if (fs.existsSync(at)) return false
  return (await git(repo, ['worktree', 'remove', '--force', at])).code === 0
}

/**
 * After a crash: a copy that was only moved goes back where it was; one whose deletion had begun is finished. A journal
 * is cleared only when nothing is left to do. Null, or what is still open, in words.
 */
export async function recoverRemoval(j: Journal | null, clear: () => void): Promise<string | null> {
  if (!j || typeof j.path !== 'string' || typeof j.aside !== 'string') return null
  // Only ever a folder this file made, next to the copy it came from.
  if (!ASIDE.test(j.aside) || path.dirname(path.resolve(j.aside)) !== path.dirname(path.resolve(j.path))) {
    clear()
    return null
  }
  try {
    if (!(await there(path.dirname(j.aside)))) return `The drive or folder ${path.dirname(j.aside)} is not there now. A work copy set aside on it is put right when it is back.`
    if (!(await there(j.aside))) {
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
    if (await there(j.path)) return `A work copy was set aside at ${j.aside}, and another folder is in its place.`
    await fs.promises.rename(j.aside, j.path)
    clear()
    return null
  } catch (e) {
    return `A work copy at ${j.aside} could not be put right: ${(e as Error).message}`
  }
}

/**
 * Folders this file set aside that no journal knows (its data was lost, or belongs to another copy of the app). Git's own
 * records say where each one belongs: it goes back there when that place is free. What cannot go back is returned.
 */
export async function strays(repos: Repository[], journals: Journal[]): Promise<string[]> {
  const left: string[] = []
  const mine = new Set(journals.map((j) => finish(path.resolve(j.aside))))
  const parents = new Map<string, Repository>()
  for (const r of repos) for (const w of r.worktrees) if (!parents.has(path.dirname(w.path))) parents.set(path.dirname(w.path), r)
  for (const [dir, repo] of parents) {
    const names = (await fs.promises.readdir(dir).catch(() => [] as string[])).filter((x) => ASIDE.test(x))
    for (const name of names) {
      const at = path.join(dir, name)
      if (mine.has(finish(at))) continue
      try {
        // Another Ensemble may be in the middle of it: only what has been lying there for a while.
        if (Date.now() - (await fs.promises.stat(at)).ctimeMs < 10 * 60_000) continue
        const admin = path.resolve(at, /^gitdir: (.+?)\s*$/.exec(await fs.promises.readFile(path.join(at, '.git'), 'utf8'))?.[1] || '?')
        if (keyOf(path.dirname(admin)) !== keyOf(path.join(repo.common, 'worktrees'))) throw new Error('not of this project')
        const home = path.dirname(path.resolve(admin, (await fs.promises.readFile(path.join(admin, 'gitdir'), 'utf8')).trim()))
        if (path.dirname(home) !== dir || (await there(home))) throw new Error('no free place')
        await fs.promises.rename(at, home)
      } catch {
        left.push(at)
      }
    }
  }
  return left
}

export type Back =
  | { ok: true; path: string; branch: string }
  | { ok: false; error: string; /** The branch does not hold the removed commit now, but the commit itself is there. */ moved?: boolean }

/** Makes the folder again with exactly the commit it had. `anew`: on a new branch, when its own has moved on or is in use. */
export async function bringBack(r: { path: string; repo: string; branch: string; sha: string }, anew = false): Promise<Back> {
  if (!(await there(r.repo))) return { ok: false, error: `The project folder ${r.repo} is not there.` }
  // Still on git's list without a folder (a clean-up that was cut off): the branch counts as checked out there until it is off.
  if (!fs.existsSync(r.path)) await forget(r.repo, r.path)
  let at = r.path
  for (let n = 2; fs.existsSync(at); n++) at = `${r.path}-${n}`
  const has = (await git(r.repo, ['cat-file', '-e', `${r.sha}^{commit}`])).code === 0
  if (!has) return { ok: false, error: `Its last commit, ${r.sha.slice(0, 10)}, is not in the project any more.` }
  let tip: string | null
  let branch = r.branch
  try {
    tip = await tipOf(r.repo, r.branch)
    if (anew) for (let n = 1; (await tipOf(r.repo, branch)) !== null; n++) branch = `${r.branch}-restored${n > 1 ? `-${n}` : ''}`
  } catch (e) {
    return { ok: false, error: `Its branch could not be read, so nothing was made: ${(e as Error).message}` }
  }
  if (!anew && tip && tip !== r.sha) return { ok: false, moved: true, error: `The branch ${r.branch} has moved on since. It holds ${tip.slice(0, 10)} now, and the copy had ${r.sha.slice(0, 10)}.` }
  const made = await git(r.repo, tip && !anew ? ['worktree', 'add', at, branch] : ['worktree', 'add', '-b', branch, at, r.sha])
  if (made.code !== 0) {
    const why = made.err.trim().split('\n').pop() || ''
    if (/already (?:used|checked out)/.test(why)) return { ok: false, moved: true, error: `The branch ${r.branch} is open in another folder now.` }
    return { ok: false, error: why || 'Git could not make the folder.' }
  }
  const got = (await git(at, ['rev-parse', 'HEAD'])).out.trim()
  return got === r.sha ? { ok: true, path: at, branch } : { ok: false, error: `The folder at ${at} holds ${got.slice(0, 10)}, not the removed commit.` }
}

// ───────────── the person's own Discard ─────────────

const hashOf = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32)

async function lossLook(wt: TaskWorktree): Promise<{ loss: Loss; w?: Listed; repo?: Repository; looked?: Looked }> {
  const [repo] = await repositories([wt.repo])
  const none = { exists: false, uncommitted: [], files: [], commits: 0 }
  if (!repo) return { loss: { ...none, blocked: 'Its project folder is not there.', stamp: '' } }
  const tip = await tipOf(repo.main, wt.branch)
  const commits = tip ? Number((await ask(repo.main, ['rev-list', '--count', tip, '--not', `--exclude=${wt.branch}`, '--branches', '--tags', '--remotes'])).trim()) : 0
  const at = folderKey(wt.path)
  const w = repo.worktrees.find((x) => keyOf(x.path) === at)
  if (!w || !(await there(wt.path))) return { loss: { ...none, commits, stamp: hashOf([tip, commits]) }, repo }
  const stateless: Known = { tasks: [{ chatId: '-', taskId: '-', title: '', status: 'failed', parallel: false, recovering: false, worktree: { ...wt, cleanedAt: undefined, state: 'active' } }], uses: [], days: 0, now: Date.now() }
  const looked = await inspect(w, repo, stateless, { asker: 'merge' })
  const f = looked.facts
  const tracked = looked.tracked ?? new Set<string>()
  if (looked.admin && !f.error) f.uncommitted = [...new Set([...f.uncommitted, ...f.hidden, ...(await reread(w.path, w.path, looked.admin))])]
  looked.tree ??= await look(w.path, undefined, tracked)
  const files = f.unexplained.length ? f.unexplained : await unexplained(w.path, tracked, looked.tree.loose.filter((x) => !f.uncommitted.includes(x.r)))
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

/** Discards a task's work: the folder and the branch. Only exactly what the person was shown (`stamp`), and by the same careful steps. */
export async function discardCopy(wt: TaskWorktree, stamp: string | undefined, hooks: Omit<RemoveHooks, 'hold'>): Promise<{ ok: boolean; error?: string; loss?: Loss }> {
  const { loss, w, repo, looked } = await lossSafely(wt)
  if (loss.blocked) return { ok: false, error: `${loss.blocked} It was left as it is.`, loss }
  if (stamp !== loss.stamp) return { ok: false, error: stamp ? 'Something in it changed since. Look at what would be lost once more.' : 'Look at what would be lost first.', loss }
  if (w && repo && looked) {
    const r = await moveAndDelete(w, repo, looked, { ...hooks, hold: () => null }, () => null)
    if (!r.ok) return { ok: false, error: r.why, loss }
    // This was the person's decision: no mark is kept on it.
    for (const ref of (await git(repo.main, ['for-each-ref', '--format=%(refname)', '--points-at', r.sha, PIN])).out.split('\n').filter(Boolean)) await git(repo.main, ['update-ref', '-d', ref, r.sha])
  }
  if (repo) {
    const tip = looked?.facts.head ?? (await tipOf(repo.main, wt.branch))
    // Only the branch as it was shown: a commit made meanwhile keeps it.
    if (tip) await git(repo.main, ['update-ref', '-d', `refs/heads/${wt.branch}`, tip])
  }
  return { ok: true, loss }
}

/** After a merge: the branch goes only when git itself agrees that all of it is in the base branch. */
export async function dropMerged(wt: TaskWorktree): Promise<boolean> {
  const tip = (await git(wt.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${wt.branch}^{commit}`])).out.trim()
  if (!tip || (await git(wt.repo, ['merge-base', '--is-ancestor', tip, `refs/heads/${wt.base}`])).code !== 0) return false
  return (await git(wt.repo, ['update-ref', '-d', `refs/heads/${wt.branch}`, tip])).code === 0
}
