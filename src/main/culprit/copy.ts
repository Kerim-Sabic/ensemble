// The copy in which the app tries out which change broke a check (10.0, G8). It has a git store of its own beside it, so
// the person's folder and its .git are only ever read: their files and commits are looked at, never written, and no
// setting or hook of theirs runs here. What is installed is linked package by package, so that what a check leaves in
// node_modules lands in the copy.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { cleanEnv, myTurn } from '../copy-base'
import { inGit, PLAIN_BYTES, PLAIN_FILES } from '../undo/take'

export interface Entry { mode: string; sha: string }
export interface Commit { tree: string; sha: string; at: number; subject: string }

/** Why it cannot be tried out here. Kept for the log; nobody is told. */
export class NoCopy extends Error {}

interface Out { code: number; out: Buffer; err: string }
const FIXED = ['--no-optional-locks', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.longpaths=true']

async function run(cwd: string, args: string[], env: Record<string, string>, input?: string, signal?: AbortSignal): Promise<Out> {
  await myTurn()
  return new Promise((resolve) => {
    const out: Buffer[] = []
    let err = ''
    const child = spawn('git', [...FIXED, ...args], { cwd, windowsHide: true, env: cleanEnv({ GIT_LFS_SKIP_SMUDGE: '1', ...env }), signal, timeout: 120_000 })
    child.stdout.on('data', (b: Buffer) => out.push(b))
    child.stderr.on('data', (b: Buffer) => { err = (err + b.toString()).slice(-2000) })
    child.on('error', (e) => resolve({ code: -1, out: Buffer.alloc(0), err: e.message }))
    child.on('close', (code) => resolve({ code: code ?? -1, out: Buffer.concat(out), err }))
    child.stdin.on('error', () => undefined)
    child.stdin.end(input ?? '')
  })
}

/** Installed or made again by a program: linked or left out, never copied. */
const HEAVY = ['node_modules', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.cache', '.pytest_cache', '.mypy_cache', '.turbo', '.parcel-cache']
/** What programs keep for themselves among the packages. */
const OWN_CACHE = /^\.(?:cache|vite|vite-temp|vitest|turbo|parcel-cache)$/

export class TryCopy {
  readonly at: string
  private readonly store: string
  /** Where the person's repository keeps what was committed. */
  private theirsAt = ''
  private links: string[] = []
  private python: string[] = []
  private n = 0

  /** `root`: the person's folder, or the top of its repository. `dir`: an empty folder of the app's own. */
  private constructor(readonly root: string, private readonly dir: string, readonly repo: boolean, private readonly signal?: AbortSignal) {
    this.at = path.join(dir, 'copy')
    this.store = path.join(dir, 'store')
  }

  static async open(root: string, dir: string, signal?: AbortSignal): Promise<TryCopy> {
    const c = new TryCopy(root, dir, inGit(root), signal)
    await c.begin()
    return c
  }

  /**
   * `writes`: it may store something. Git marks what it is given again with today's date, wherever it lies, so then it
   * does not see the person's repository at all.
   */
  private async git(args: string[], o: { tree?: string; index?: string; input?: string; soft?: boolean; writes?: boolean } = {}): Promise<Buffer> {
    if (this.signal?.aborted) throw new NoCopy('It was stopped.')
    const r = await run(o.tree ?? this.at, args, { GIT_DIR: this.store, GIT_WORK_TREE: o.tree ?? this.at, GIT_INDEX_FILE: path.join(this.dir, o.index ?? 'index'), ...(o.writes || !this.theirsAt ? {} : { GIT_ALTERNATE_OBJECT_DIRECTORIES: this.theirsAt }) }, o.input, this.signal)
    if (r.code && !o.soft) throw new NoCopy(`git ${args[0]}: ${r.err.trim().split('\n').pop() || r.code}`)
    return r.out
  }

  /** A question to the person's own repository. Only questions. */
  private async theirs(args: string[]): Promise<string | null> {
    const r = await run(this.root, args, {}, undefined, this.signal)
    return r.code ? null : r.out.toString('utf8')
  }

  private async begin(): Promise<void> {
    await fs.promises.mkdir(this.at, { recursive: true })
    const made = await run(this.dir, ['init', '-q', '--bare', '--template=', this.store], {}, undefined, this.signal)
    if (made.code) throw new NoCopy('There is no git on this computer.')
    let crlf = 'false'
    let leave = HEAVY.map((d) => `${d}/`).join('\n')
    if (this.repo) {
      const [objects, excludes, index] = ((await this.theirs(['rev-parse', '--git-path', 'objects', '--git-path', 'info/exclude', '--git-path', 'index'])) || '').split(/\r?\n/).map((p) => p && path.resolve(this.root, p))
      if (!objects) throw new NoCopy('git does not know this folder.')
      this.theirsAt = objects.replace(/\\/g, '/')
      crlf = (await this.theirs(['config', '--get', 'core.autocrlf']))?.trim() || 'false'
      leave += `\n${await fs.promises.readFile(excludes, 'utf8').catch(() => '')}`
      // With it git knows what has not changed and reads only the rest.
      await fs.promises.copyFile(index, path.join(this.dir, 'now')).catch(() => undefined)
    }
    await fs.promises.mkdir(path.join(this.store, 'info'), { recursive: true })
    await fs.promises.writeFile(path.join(this.store, 'info', 'exclude'), `${leave}\n`)
    for (const [k, v] of [['core.bare', 'false'], ['core.autocrlf', crlf], ['core.hooksPath', path.join(this.store, 'none')], ['core.splitIndex', 'false'], ['gc.auto', '0'], ['commit.gpgsign', 'false']]) await this.git(['config', k, v])
  }

  /** The commits up to now, the newest last. */
  async commits(most: number): Promise<Commit[]> {
    if (!this.repo) return []
    const s = await this.theirs(['log', '--first-parent', `-n${most}`, '--format=%T%x1f%H%x1f%ct%x1f%s'])
    return (s || '').split('\n').filter(Boolean).map((l) => {
      const [tree, sha, at, subject] = l.split('\x1f')
      return { tree, sha, at: Number(at) * 1000, subject }
    }).reverse()
  }

  /** The folder as it is at this moment, open changes and new files included. */
  async now(): Promise<string> {
    await this.fits()
    await this.git(['add', '-A', '--', '.'], { tree: this.root, index: 'now', writes: true })
    return (await this.git(['write-tree', '--missing-ok'], { tree: this.root, index: 'now', writes: true })).toString().trim()
  }

  /** New files, or all of a folder without Git, that are too many to take along. */
  private async fits(): Promise<void> {
    const list = (await this.git(['ls-files', '-z', '-o', '--exclude-standard'], { tree: this.root, index: 'now' })).toString('utf8').split('\0').filter(Boolean)
    if (list.length > PLAIN_FILES) throw new NoCopy('There are too many files to copy.')
    let bytes = 0
    for (let i = 0; i < list.length; i += 64) for (const st of await Promise.all(list.slice(i, i + 64).map((p) => fs.promises.lstat(path.join(this.root, p)).catch(() => null)))) bytes += st?.size || 0
    if (bytes > PLAIN_BYTES) throw new NoCopy('The files are too large to copy.')
  }

  async files(tree: string): Promise<Map<string, Entry>> {
    const out = new Map<string, Entry>()
    for (const l of (await this.git(['ls-tree', '-r', '-z', '--full-tree', tree])).toString('utf8').split('\0')) {
      const m = /^(\d+) blob (\w+)\t([\s\S]+)$/.exec(l)
      if (m) out.set(m[3], { mode: m[1], sha: m[2] })
    }
    return out
  }

  /** Which files differ from each state to the next. */
  async steps(trees: string[]): Promise<string[][]> {
    const out: string[][] = trees.slice(1).map(() => [])
    const pairs = trees.slice(1).map((t, i) => `${trees[i]} ${t}`)
    const parts = (await this.git(['diff-tree', '--stdin', '-r', '-z', '--name-only', '--no-renames'], { input: `${pairs.join('\n')}\n` })).toString('utf8').split('\0')
    let k = -1
    for (let p of parts) {
      // The line of the pair stands in front of the first name.
      for (let m; (m = /^([0-9a-f]{40,64} [0-9a-f]{40,64})\n?/.exec(p));) {
        k = pairs.indexOf(m[1], k + 1)
        p = p.slice(m[0].length)
      }
      if (p && k >= 0) out[k].push(p)
    }
    return out
  }

  async bytes(shas: string[]): Promise<Map<string, Buffer>> {
    const out = new Map<string, Buffer>()
    const all = [...new Set(shas)]
    if (!all.length) return out
    const got = await this.git(['cat-file', '--batch'], { input: `${all.join('\n')}\n` })
    for (let at = 0; at < got.length;) {
      const end = got.indexOf(10, at)
      const [sha, kind, size] = got.toString('utf8', at, end).split(' ')
      at = end + 1
      if (kind !== 'blob') continue
      out.set(sha, got.subarray(at, at + Number(size)))
      at += Number(size) + 1
    }
    return out
  }

  /** Takes these bytes in, as files. `raw`: as they are, not as git would keep a file of that name. */
  async take(files: { path: string; bytes: Buffer }[], raw: boolean): Promise<string[]> {
    if (!files.length) return []
    const dir = path.join(this.dir, 'in')
    await fs.promises.mkdir(dir, { recursive: true })
    const names = files.map((f) => `${this.n++}${path.extname(f.path).replace(/[^.\w]/g, '')}`)
    for (const [i, f] of files.entries()) await fs.promises.writeFile(path.join(dir, names[i]), f.bytes)
    return (await this.git(['hash-object', '-w', '--stdin-paths', ...(raw ? ['--no-filters'] : [])], { tree: dir, input: `${names.join('\n')}\n`, writes: true })).toString().trim().split(/\s+/)
  }

  /** A state with some files otherwise. null: not there. */
  async with(tree: string, files: Map<string, Entry | null>): Promise<string> {
    if (!files.size) return tree
    await this.git(['read-tree', tree], { index: 'made' })
    // What goes makes room first: a folder may come where a file was.
    const lines = [...files].sort(([, a], [, b]) => Number(!!a) - Number(!!b)).map(([p, e]) => (e ? `${e.mode} ${e.sha}\t${p}` : `0 ${'0'.repeat(40)}\t${p}`))
    await this.git(['update-index', '-z', '--index-info'], { index: 'made', input: `${lines.join('\0')}\0`, writes: true })
    return (await this.git(['write-tree', '--missing-ok'], { index: 'made', writes: true })).toString().trim()
  }

  /** Puts the copy into a state: only what differs is written. */
  async show(tree: string): Promise<void> {
    await this.git(['read-tree', '--reset', '-u', tree])
    // What a check left there, but for what is installed or cached.
    await this.git(['clean', '-fdq'], { soft: true })
    // A compiled file is known by the second its source was written in, and two states can fall into one.
    for (const d of this.python) await fs.promises.rm(path.join(this.at, d, '__pycache__'), { recursive: true, force: true }).catch(() => undefined)
  }

  /** The first state, and what is installed beside it. */
  async settle(tree: string): Promise<void> {
    this.python = [...new Set([...(await this.files(tree)).keys()].filter((p) => p.endsWith('.py')).map((p) => path.dirname(p)))]
    await this.show(tree)
    await this.link('', 0)
  }

  // ───────────── what is installed ─────────────

  private async link(rel: string, depth: number): Promise<void> {
    for (const d of await fs.promises.readdir(path.join(this.root, rel), { withFileTypes: true }).catch(() => [])) {
      const name = path.join(rel, d.name)
      const from = path.join(this.root, name)
      const to = path.join(this.at, name)
      const dir = d.isDirectory() || (d.isSymbolicLink() && (await fs.promises.stat(from).catch(() => null))?.isDirectory())
      if (!dir || fs.existsSync(to) && d.name !== 'node_modules' && HEAVY.includes(d.name)) continue
      if (d.name === 'node_modules') await this.packages(from, to)
      else if (d.name === 'vendor' ? !fs.existsSync(to) : /^\.?venv$/.test(d.name) && fs.existsSync(path.join(from, 'pyvenv.cfg'))) await this.join(from, to)
      // Only where the project itself has something: a workspace may have packages of its own.
      else if (d.isDirectory() && depth < 3 && !d.name.startsWith('.') && fs.existsSync(to)) await this.link(name, depth + 1)
    }
  }

  private async packages(from: string, to: string): Promise<void> {
    await fs.promises.mkdir(to, { recursive: true })
    for (const d of await fs.promises.readdir(from, { withFileTypes: true })) {
      const a = path.join(from, d.name)
      const b = path.join(to, d.name)
      if (OWN_CACHE.test(d.name) || fs.existsSync(b)) continue
      if (d.isFile()) await fs.promises.copyFile(a, b)
      else if (d.name === '.bin') await fs.promises.cp(a, b, { recursive: true, verbatimSymlinks: true })
      else if (d.name.startsWith('@') && d.isDirectory()) await this.packages(a, b)
      else await this.join(a, b)
    }
  }

  private async join(from: string, to: string): Promise<void> {
    let real = await fs.promises.realpath(from).catch(() => from)
    // A package that is a part of this project: the copy's own.
    const own = path.relative(await fs.promises.realpath(this.root), real)
    if (own && !own.startsWith('..') && !path.isAbsolute(own) && !own.split(path.sep).some((d) => HEAVY.includes(d) || d === 'vendor')) real = path.join(this.at, own)
    await fs.promises.symlink(real, to, process.platform === 'win32' ? 'junction' : 'dir')
    this.links.push(to)
  }

  /** Takes it away: the links first, as links, so that nothing they lead to can go. */
  async end(): Promise<void> {
    for (const l of this.links) {
      const st = await fs.promises.lstat(l).catch(() => null)
      if (st?.isSymbolicLink()) await fs.promises.unlink(l)
    }
    await fs.promises.rm(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
