import { createHash } from 'node:crypto'
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { JoinedFile } from '@shared/joins'
import type { TaskWorktree } from '@shared/types'
import { online } from '../storage/guard'
import { refused } from '../undo/take'
import { slug } from '../worktrees'

// Many hands in a folder without git. The app keeps a git store of its own for such a folder, in its own data: every
// part that writes gets a copy made from it, and what fits together goes back into the person's folder file by file.
// Nothing of git is ever put into that folder, and a file is only replaced while it is exactly as the app knows it.
//
// The store has one line, `ensemble/folder`: what the folder held each time it was looked at (commits with one parent)
// and every part that was put in (commits with two). So what somebody else changed there can be told from what the app did.

const P = fs.promises

/** Above this the parts take turns: copying would take longer than waiting, and there would be no way back either (undo/take.ts). */
export const LIMITS = { files: 5_000, bytes: 200 * 1024 * 1024 }
/** What a part may bring back at most. */
const PART = { files: 20_000, bytes: 1024 * 1024 * 1024 }
export const LINE = 'ensemble/folder'
/** The same line under the name a single copy goes back into, once its job is over. */
export const FOLDER = 'folder'

/** Installed or cached: made again by a program, never anybody's work. */
const INSTALLED = new Set(['node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.svelte-kit'])
/** Made by a build, but only beside the file that says so: elsewhere a folder of that name can be the work itself. */
const BUILT: [manifest: RegExp, dirs: Set<string>][] = [
  [/^package\.json$/, new Set(['dist', 'build', 'out', 'coverage'])],
  [/^cargo\.toml$/, new Set(['target'])],
  [/^(?:pom\.xml|build\.gradle(?:\.kts)?)$/, new Set(['target', 'build'])],
  [/\.(?:cs|fs|vb)proj$/, new Set(['bin', 'obj'])],
]
const TEMP = '.~ensemble-'

interface Ran { ok: boolean; code: number; out: string; err: string }
export interface Store { key: string; dir: string; git: string; folder: string }
interface Note { v: 1; folder: string; bytes: number; used: number }
/** `from`: what must be there now. `to`: what to leave. Null: no file. */
interface Step { path: string; from: string | null; to: string | null; exec?: true }
interface Journal { v: 1; op: string; folder: string; line: string; merged: string; steps: Step[]; made: string[]; at: number; about: string }

/** `sha`: the two put together, written down but not let in yet. */
export interface Fit { line: string; theirs: string; tree: string; sha: string; steps: Step[]; /** Files both changed in one place, joined by the app. */ joined?: JoinedFile[] }
export type Look = { is: 'in' } | { is: 'clash'; files: string[]; /** Changed in the folder itself, not by another part. */ yours: string[] } | ({ is: 'fits' } & Fit)
export type Put = { ok: true; sha: string; files: string[]; joined?: JoinedFile[] } | { ok: false; busy: string } | { ok: false; readonly: string } | { ok: false; look: Look }

/** The parts of the app this needs. */
export interface PlainHost {
  dataDir: string
  /** Alone in that project: the app's one waiting line per folder (folder-line.ts). */
  alone<T>(folder: string, work: () => Promise<T>): Promise<T>
  /** Whether the moment this was put in with is in the line of time already. */
  noted(about: string, since: number): Promise<boolean>
  /** The app is closing: what is half done is put right at the next start. */
  closed(): boolean
  room(at: string, bytes: number, what: string): Promise<{ ok: true; at: string; moved?: boolean; said?: string; done(): void } | { ok: false; why: string }>
}

const low = (p: string): string => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p)
const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException).code || ''
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES', 'ETXTBSY'])
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const markOf = (st: fs.Stats): string => `${st.size}:${st.mtimeMs}:${st.ctimeMs}`
const names = (out: string): string[] => out.split('\0').filter(Boolean)
const real = (dir: string): string => { try { return fs.realpathSync.native(dir) } catch { return path.resolve(dir) } }

function env(more: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env }
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) delete e[k]
  return { ...e, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...more }
}

const BEGAN = Date.now() - process.uptime() * 1000
async function git(cwd: string, args: string[], o: { env?: Record<string, string>; input?: string } = {}): Promise<Ran> {
  for (let n = 0; ; n++) {
    const r = await run(cwd, args, o)
    const lock = r.ok ? undefined : /Unable to create '(.+\.lock)'/.exec(r.err)?.[1]
    if (!lock || n > 5) return r
    // Another git is at it, for a moment. Or one was cut off together with the app, and what it left would stand there for good.
    await wait(100 * 2 ** n)
    const st = await P.stat(path.resolve(cwd, lock)).catch(() => null)
    if (st && st.mtimeMs < BEGAN) await P.rm(path.resolve(cwd, lock), { force: true }).catch(() => undefined)
  }
}
function run(cwd: string, args: string[], o: { env?: Record<string, string>; input?: string }): Promise<Ran> {
  return new Promise((resolve) => {
    const child = execFile('git', ['-c', 'core.quotepath=false', ...args], { cwd, windowsHide: true, timeout: 300_000, maxBuffer: 64 * 1024 * 1024, env: env(o.env) }, (err, out, said) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as unknown as { code: number }).code : 1) : 0
      resolve({ ok: !err, code, out: String(out || ''), err: String(said || err?.message || '') })
    })
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(o.input ?? '')
  })
}

let able: Promise<boolean> | undefined
/** Git is on this computer, and new enough to put two things together without a folder (2.38). */
export const gitThere = (): Promise<boolean> => (able ??= git(process.cwd(), ['version']).then((r) => {
  const v = /(\d+)\.(\d+)/.exec(r.out)
  return r.ok && !!v && (Number(v[1]) > 2 || (Number(v[1]) === 2 && Number(v[2]) >= 38))
}))
/** Only for the checks. */
export const forgetGit = (is?: boolean): void => { able = is === undefined ? undefined : Promise.resolve(is) }

export interface Walked { files: string[]; /** Changes with every change of the file. */ marks: Map<string, string>; bytes: number; links: string[]; /** Why this folder is not one to copy. */ why?: string }

/** Every file of a folder that is somebody's work. No link is entered and nothing is opened. */
export async function walk(root: string, most: { files: number; bytes: number }): Promise<Walked> {
  const w: Walked = { files: [], marks: new Map(), bytes: 0, links: [] }
  const dirs = ['']
  for (let at = dirs.pop(); at !== undefined && !w.why; at = dirs.pop()) {
    let list: fs.Dirent[]
    try { list = await P.readdir(path.join(root, at), { withFileTypes: true }) } catch (e) {
      if (at && codeOf(e) === 'ENOENT') continue
      w.why = `the folder ${at || path.basename(root)} cannot be read`
      break
    }
    const made = new Set<string>()
    for (const e of list) for (const [m, d] of BUILT) if (e.isFile() && m.test(e.name.toLowerCase())) for (const x of d) made.add(x)
    const files: string[] = []
    for (const e of list) {
      const rel = at ? `${at}/${e.name}` : e.name
      const name = e.name.toLowerCase()
      if (name === '.git') {
        // On top it is the copy's own note of where it came from.
        if (!at) continue
        w.why = 'there is a Git project inside it'
        break
      }
      if (e.isSymbolicLink()) { if (!INSTALLED.has(name)) w.links.push(rel) }
      else if (e.isDirectory()) { if (!INSTALLED.has(name) && !made.has(name)) dirs.push(rel) }
      else if (e.isFile() && !e.name.startsWith(TEMP)) files.push(rel)
    }
    if (w.why) break
    for (let i = 0; i < files.length; i += 64) {
      const seen = await Promise.all(files.slice(i, i + 64).map((f) => P.lstat(path.join(root, f)).then((st) => ({ f, st }), () => null)))
      for (const s of seen) {
        if (!s) continue
        if (online(s.st)) { w.why = 'some of its files are only online'; break }
        w.files.push(s.f)
        w.marks.set(s.f, markOf(s.st))
        w.bytes += s.st.size
      }
      if (w.why) break
    }
    if (!w.why && (w.files.length > most.files || w.bytes > most.bytes)) w.why = 'it holds too much to copy for each part'
  }
  return w
}

/** The name git gives these bytes. */
async function oidOf(file: string): Promise<string> {
  const h = await P.open(file, 'r')
  try {
    const { size } = await h.stat()
    const sum = createHash('sha1').update(`blob ${size}\0`)
    const buf = Buffer.allocUnsafe(Math.min(Math.max(size, 1), 1 << 20))
    for (;;) {
      const { bytesRead } = await h.read(buf, 0, buf.length, null)
      if (!bytesRead) break
      sum.update(buf.subarray(0, bytesRead))
    }
    return sum.digest('hex')
  } finally { await h.close() }
}

type Is = { is: 'file'; oid: string; mode: number } | { is: 'absent' } | { is: 'other' }

/** What is at a path of the folder, reached through real folders alone. A held file is thrown. */
async function there(root: string, rel: string): Promise<Is> {
  const parts = rel.split('/')
  let at = root
  for (let i = 0; i < parts.length; i++) {
    at = path.join(at, parts[i])
    let st: fs.Stats
    try { st = await P.lstat(at) } catch (e) {
      if (codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR') return { is: 'absent' }
      throw e
    }
    if (st.isSymbolicLink()) return { is: 'other' }
    if (i < parts.length - 1) { if (!st.isDirectory()) return st.isFile() ? { is: 'absent' } : { is: 'other' } }
    else return st.isFile() ? { is: 'file', oid: await oidOf(at), mode: st.mode } : { is: 'other' }
  }
  return { is: 'other' }
}
const holds = (at: Is, oid: string | null): boolean => (oid === null ? at.is === 'absent' : at.is === 'file' && at.oid === oid)

/** One is in the other's place: a file where a folder goes, the reverse, or the same name in other capitals. */
const inWay = (a: string, b: string): boolean => { const [x, y] = [low(a), low(b)]; return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`) }

/** A program that looks at new files holds them for a moment. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let n = 0; ; n++) {
    try { return await work() } catch (e) {
      if (n >= 6 || !HELD.has(codeOf(e))) throw e
      await wait(30 * 2 ** n)
    }
  }
}

export class Plain {
  private stores = new Map<string, Promise<Store>>()
  /** Copies that are being made: nothing sweeps them away meanwhile. */
  private making = new Set<string>()

  /** `io`: the checks stop the work between any two steps by it. */
  constructor(private host: PlainHost, private io: { step(at: string): void } = { step: () => {} }) {}

  get root(): string { return path.join(this.host.dataDir, 'side') }

  /** Why a folder can never be copied, at once and without reading it. */
  never(folder: string): string | null { return refused(folder, this.host.dataDir) }

  private keyOf(folder: string): string { return createHash('sha256').update(low(real(folder))).digest('hex').slice(0, 12) }

  /** The store of a folder, made when it is not there. What the last close cut short is put right first. */
  private store(folder: string): Promise<Store> {
    const key = this.keyOf(folder)
    let s = this.stores.get(key)
    if (!s) {
      s = this.open(key, real(folder))
      this.stores.set(key, s)
      s.catch(() => this.stores.delete(key))
    }
    return s
  }
  private async open(key: string, folder: string): Promise<Store> {
    const dir = path.join(this.root, key)
    const s: Store = { key, dir, git: path.join(dir, 'git'), folder }
    if (!fs.existsSync(path.join(dir, 'note.json'))) {
      await P.rm(s.git, { recursive: true, force: true })
      await P.mkdir(dir, { recursive: true })
      const made = await git(dir, ['init', '--bare', '-q', '-b', 'ensemble/folder', 'git'])
      if (!made.ok) throw new Error('git could not make the place for the copies.')
      // Bytes stay as they are, whatever this computer or the folder says about line ends and filters; nobody's hooks run.
      await P.appendFile(path.join(s.git, 'config'), '[core]\n\tautocrlf = false\n\tsafecrlf = false\n\tlongpaths = true\n\tfsmonitor = false\n\thooksPath = no-hooks\n[user]\n\tname = Ensemble\n\temail = ensemble@localhost\n[commit]\n\tgpgsign = false\n[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n[merge]\n\tconflictStyle = merge\n[advice]\n\tdetachedHead = false\n')
      await P.mkdir(path.join(s.git, 'info'), { recursive: true })
      await P.writeFile(path.join(s.git, 'info', 'attributes'), '* -text -ident !filter !working-tree-encoding !eol !merge !diff\n')
      await P.writeFile(path.join(s.git, 'info', 'exclude'), `${[...INSTALLED].map((n) => `${n}/`).join('\n')}\n${TEMP}*\n`)
      await git(s.git, ['symbolic-ref', `refs/heads/${FOLDER}`, `refs/heads/${LINE}`])
      this.note(s, { bytes: 0 })
    }
    await this.host.alone(folder, () => this.putRight(s))
    return s
  }
  private readNote(dir: string): Note | null {
    try { return JSON.parse(fs.readFileSync(path.join(dir, 'note.json'), 'utf8')) as Note } catch { return null }
  }
  private note(s: Store, more: { bytes?: number }): void {
    const n: Note = { v: 1, bytes: 0, ...this.readNote(s.dir), folder: s.folder, used: Date.now(), ...more }
    try { fs.writeFileSync(path.join(s.dir, 'note.json'), JSON.stringify(n)) } catch { /* it only says how old it is */ }
  }
  private async at(wt: TaskWorktree): Promise<Store> {
    const note = this.readNote(path.dirname(wt.repo))
    if (!note) throw new Error('What the app kept of the folder is gone.')
    const s = await this.store(note.folder)
    if (path.resolve(s.git) !== path.resolve(wt.repo)) throw new Error('The folder is another one now.')
    return s
  }

  // ───────────── what a folder holds ─────────────

  /** What was seen of a folder the last time, by its index: only what is otherwise now is asked of git again. */
  private seen = new Map<string, Map<string, string>>()
  /** What the app put into a folder itself: known, and only written into the index together with the next real change. */
  private own = new Map<string, Map<string, string | null>>()

  /** Brings an index up to what lies in `dir`. Only what changed since the last time is read. Files another program holds stay as they were known. */
  private async index(cwd: string, dir: string, e: Record<string, string>, most: { files: number; bytes: number }): Promise<Walked & { same?: boolean }> {
    const start = Date.now()
    const before = this.seen.get(dir)
    const listed = before ? [...before.keys()] : git(cwd, ['ls-files', '-z'], { env: e }).then((r) => names(r.out))
    const w = await walk(dir, most)
    if (w.why) { await listed; return w }
    const news = before ? w.files.filter((f) => before.get(f) !== w.marks.get(f)) : w.files
    const goneOf = async (known: string[]): Promise<string[]> => {
      const lower = new Set(w.files.map(low))
      const links = new Set(w.links)
      const gone: string[] = []
      for (const f of known) {
        if (w.marks.has(f)) continue
        // In a folder that is left out by now, or cannot be told: what is there is not gone.
        const is = lower.has(low(f)) || links.has(f) ? 'absent' : (await there(dir, f).catch(() => ({ is: 'other' as const }))).is
        if (is === 'absent') gone.push(f)
      }
      return gone
    }
    if (before) {
      const own = this.own.get(dir)
      const mine = (f: string): boolean => !!own?.has(f) && own.get(f) === (w.marks.get(f) ?? null)
      if (news.every(mine) && (await goneOf([...before.keys()])).every(mine)) return { ...w, same: true }
    }
    this.own.delete(dir)
    this.seen.delete(dir)
    // Many new files go into one pack instead of a file each: that is most of the time a first look takes.
    const add = (files: string[]): Promise<Ran> => files.length ? git(cwd, [...(files.length > 200 ? ['-c', 'core.bigFileThreshold=1'] : []), 'update-index', '--add', '--replace', '-z', '--stdin'], { env: e, input: `${files.join('\0')}\0` }) : Promise.resolve({ ok: true, code: 0, out: '', err: '' })
    const [known, first] = await Promise.all([listed, add(news)])
    let r = first
    const held = new Set<string>()
    if (!r.ok) {
      // Somebody saves at this moment, or holds a file so that nobody may read it.
      await wait(250)
      const open: string[] = []
      for (const f of news) try { await (await P.open(path.join(dir, f), 'r')).close(); open.push(f) } catch { held.add(f) }
      r = await add(open)
      if (!r.ok) throw new Error(`git could not read the folder: ${r.err.trim().split('\n')[0] || 'no reason given'}`)
    }
    const gone = await goneOf(known)
    if (gone.length && !(await git(cwd, ['update-index', '--force-remove', '-z', '--stdin'], { env: e, input: `${gone.join('\0')}\0` })).ok) throw new Error('git could not write down what is gone.')
    // A file changed a moment ago may change again with the same date: it is asked about once more next time.
    const now = new Map<string, string>()
    for (const [f, mark] of w.marks) now.set(f, held.has(f) || Number(mark.split(':')[1]) > start - 2_000 ? '' : mark)
    this.seen.set(dir, now)
    return w
  }

  /** The end of each line and what it holds, as this app left it. */
  private ends = new Map<string, { line: string; tree: string }>()

  /** The line, with what the folder holds at this moment on top. */
  private async fresh(s: Store): Promise<{ line: string; bytes: number } | string> {
    const e = { GIT_DIR: s.git, GIT_WORK_TREE: s.folder, GIT_INDEX_FILE: path.join(s.dir, 'folder.index') }
    const w = await this.index(s.git, s.folder, e, LIMITS)
    if (w.why) return w.why
    let end = this.ends.get(s.key)
    if (end && w.same) return { line: end.line, bytes: w.bytes }
    const [wrote, tip] = await Promise.all([git(s.git, ['write-tree'], { env: e }), end ? null : git(s.git, ['log', '-1', '--format=%H%n%T', `refs/heads/${LINE}`, '--'])])
    const tree = wrote.out.trim()
    if (!tree) throw new Error('git could not write down what the folder holds.')
    const [line, holds] = tip?.ok ? tip.out.trim().split('\n') : []
    if (!end && line && holds) end = { line, tree: holds }
    if (end?.tree !== tree) {
      const c = await git(s.git, ['commit-tree', tree, ...(end ? ['-p', end.line] : []), '-m', 'What the folder holds'])
      this.ends.delete(s.key)
      if (!c.ok || !(await git(s.git, ['update-ref', `refs/heads/${LINE}`, c.out.trim(), end?.line || ''])).ok) { this.seen.delete(s.folder); throw new Error('git could not write down what the folder holds.') }
      end = { line: c.out.trim(), tree }
    }
    this.ends.set(s.key, end)
    return { line: end.line, bytes: w.bytes }
  }
  private ref(s: Store, name: string): Promise<string | null> { return this.tip(s.git, name) }
  /** Nothing ever packs the names in here, so one look at the file is enough; git is asked where that says nothing. */
  private async tip(store: string, name: string): Promise<string | null> {
    const at = await P.readFile(path.join(store, ...name.split('/')), 'utf8').catch(() => '')
    if (/^[0-9a-f]{40}\s*$/.test(at)) return at.trim()
    const r = await git(store, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`])
    return r.ok ? r.out.trim() : null
  }

  /** Several parts are about to begin: the first look, the longest, is made meanwhile. */
  warm(folder: string): void {
    if (this.never(folder)) return
    void gitThere().then(async (yes) => { if (yes) await this.lookOnce(await this.store(folder)) }).catch(() => undefined)
  }

  /** Parts that begin in the same moment start from one look at the folder. */
  private looks = new Map<string, Promise<{ line: string; bytes: number } | string>>()
  private lookOnce(s: Store): Promise<{ line: string; bytes: number } | string> {
    const have = this.looks.get(s.key)
    if (have) return have
    // Not begun before it is written down here, or nobody would take it out again.
    const p = Promise.resolve().then(() => this.host.alone(s.folder, () => { this.looks.delete(s.key); return this.fresh(s) }))
    this.looks.set(s.key, p)
    return p
  }

  // ───────────── a copy for each part ─────────────

  /**
   * A copy of the folder for one task. Words: why there is none, and the task takes its turn in the folder itself.
   * `anew`: one made for it before, that nobody worked in, goes first.
   */
  async copy(folder: string, task: { id: string; job: string; title: string; anew?: true }, tell: (words: string) => void = () => {}): Promise<TaskWorktree | string> {
    if (!(await gitThere())) return 'Git is not on this computer'
    const no = this.never(folder)
    if (no) return no
    const s = await this.store(folder)
    const now = await this.lookOnce(s)
    if (typeof now === 'string') return now
    const room = await this.host.room(s.dir, Math.round(now.bytes * 1.3) + 1024 * 1024, `the copy for “${task.title}”`)
    if (!room.ok) return room.why
    if (room.said) tell(room.said)
    const base = `${slug(path.basename(folder))}-${task.id}-${task.job.slice(-4)}`
    const under = room.moved ? path.join(room.at, s.key) : s.dir
    let at = path.join(under, base)
    let branch = `task/${task.id}-${task.job}`
    if (task.anew) await this.unmake(s, branch)
    for (let n = 2; fs.existsSync(at) || this.making.has(at) || fs.existsSync(path.join(s.git, 'refs', 'heads', ...branch.split('/'))); n++) [at, branch] = [path.join(under, `${base}-${n}`), `task/${task.id}-${task.job}-${n}`]
    this.making.add(at)
    try {
      await P.mkdir(under, { recursive: true })
      const r = await git(s.git, ['-c', 'checkout.workers=4', 'worktree', 'add', '-q', '-b', branch, at, now.line])
      if (!r.ok) throw new Error(`git could not make the copy: ${r.err.trim().split('\n').pop() || 'no reason given'}`)
      this.note(s, { bytes: now.bytes })
      return { path: at, branch, base: LINE, baseSha: now.line, repo: s.git, state: 'active', createdAt: Date.now(), plain: true }
    } finally {
      this.making.delete(at)
      room.done()
    }
  }

  /** Takes a copy away that was made for the same thing before, wherever it stands: the app was ended, or did not begin. */
  private async unmake(s: Store, branch: string): Promise<void> {
    const at = (await git(s.git, ['worktree', 'list', '--porcelain'])).out.split('\n\n').map((b) => b.split('\n')).find((b) => b.includes(`branch refs/heads/${branch}`))?.[0].slice('worktree '.length)
    if (at && !(await this.remove({ path: path.resolve(at), branch, base: LINE, baseSha: '', repo: s.git, state: 'active', createdAt: 0, plain: true }))) return
    await git(s.git, ['branch', '-D', '-q', branch])
  }

  /** The end of each copy's branch, as last written down. */
  private heads = new Map<string, string>()

  /** Everything the part's author left in the copy, written down on its branch. */
  async save(wt: TaskWorktree, about: string): Promise<{ links: string[] }> {
    if (!fs.existsSync(path.join(wt.path, '.git'))) return { links: [] }
    const w = await this.index(wt.path, wt.path, {}, PART)
    if (w.why) throw new Error(`its copy cannot be read: ${w.why}`)
    // Left standing for the next look, the memory of a copy would outlive it.
    this.seen.delete(wt.path)
    const commit = (): Promise<Ran> => git(wt.path, ['commit', '--no-verify', '-m', about.replace(/\s+/g, ' ').slice(0, 200) || 'A part'])
    let r = await commit()
    // A git the app left behind when it was ended wrote the same thing down in this very moment.
    if (!r.ok && /cannot lock ref/.test(r.err)) r = await commit()
    if (!r.ok && !/nothing (?:added )?to commit|working tree clean/.test(r.out)) throw new Error('its work could not be written down.')
    const head = await this.tip(wt.repo, `refs/heads/${wt.branch}`)
    if (!head) throw new Error('its copy is on no branch of the app any more.')
    this.heads.set(wt.path, head)
    return { links: w.links }
  }

  /** Whether something lies in a copy that is not in the folder yet. */
  async more(wt: TaskWorktree): Promise<boolean> {
    if (!fs.existsSync(path.join(wt.path, '.git'))) return false
    await this.save(wt, 'Changed after it was in')
    return !(await git(wt.repo, ['merge-base', '--is-ancestor', wt.branch, LINE])).ok
  }

  // ───────────── does it fit? ─────────────

  /** How a part goes with what the folder holds now. Changes nothing. */
  async look(wt: TaskWorktree): Promise<Look> {
    const s = await this.at(wt)
    return this.host.alone(s.folder, async () => {
      this.handsFor(s)
      const look = await this.lookNow(s, wt)
      if (look.is !== 'fits') this.handsOff(s.key)
      return look
    })
  }
  private fits = new Map<string, { of: string; look: Promise<Look> }>()
  private fit(s: Store, wt: TaskWorktree, line: string, theirs: string): Promise<Look> {
    // Nothing moved since it was looked at.
    const of = `${line} ${theirs}`
    const had = this.fits.get(wt.path)
    if (had?.of === of) return had.look
    const look = this.compare(s, line, theirs)
    const now = { of, look }
    this.fits.set(wt.path, now)
    look.catch(() => { if (this.fits.get(wt.path) === now) this.fits.delete(wt.path) })
    return look
  }
  /** While one part goes in, the next is held against the folder as it will be then. Only a guess: `look` asks again what is there. */
  async ahead(wt: TaskWorktree, after: Fit): Promise<void> {
    const theirs = this.heads.get(wt.path)
    if (theirs) await this.fit(await this.at(wt), wt, after.sha, theirs)
  }
  private async lookNow(s: Store, wt: TaskWorktree): Promise<Look> {
    const [now, theirs] = [await this.fresh(s), this.heads.get(wt.path) || (await this.ref(s, `refs/heads/${wt.branch}`))]
    if (!theirs) throw new Error('its copy is gone.')
    if (typeof now === 'string') throw new Error(`the folder cannot be written to by itself any more: ${now}.`)
    return this.fit(s, wt, now.line, theirs)
  }
  private async compare(s: Store, line: string, theirs: string): Promise<Look> {
    const marked = (tree: string): Promise<string[]> => git(s.git, ['grep', '-l', '-z', '-I', '-E', '^(<<<<<<<|>>>>>>>) ', tree]).then((r) => names(r.out).map((f) => f.slice(f.indexOf(':') + 1)))
    const [both, log, met] = await Promise.all([
      git(s.git, ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', line, theirs]),
      // What was changed in the folder since the part began, by anybody but the app.
      git(s.git, ['log', '--first-parent', '--no-merges', '--no-renames', '--format=', '--name-only', '-z', `${theirs}..${line}`]),
      git(s.git, ['rev-list', '--merges', '--count', `${line}..${theirs}`]),
    ])
    if (!log.ok || !met.ok) throw new Error('git could not say whether it fits.')
    let [tree, ...hit] = names(both.out)
    const changed = new Set(names(log.out).map(low))
    let joined: JoinedFile[] | undefined
    if (both.code === 1) {
      hit = [...new Set(hit)]
      const yours = hit.filter((f) => changed.has(low(f)))
      // What the person changed themselves stays theirs. Two parts that do not contradict each other are joined.
      const { meet, gitAt } = await import('../joins')
      const two = yours.length ? null : await meet(gitAt(s.git), line, theirs)
      if (two?.is !== 'joined') return { is: 'clash', files: hit, yours }
      tree = two.tree
      joined = two.files
    } else if (!both.ok || !tree) throw new Error('git could not say whether it fits.')
    // Put together before: both sides of a change may have been left standing in the file.
    const [raw, c, open, were] = await Promise.all([
      git(s.git, ['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-abbrev', line, tree]),
      git(s.git, ['commit-tree', tree, '-p', line, '-p', theirs, '-m', 'A part']),
      ...(met.out.trim() === '0' ? [] : [marked(tree), marked(line)]),
    ] as [Promise<Ran>, Promise<Ran>, Promise<string[]>?, Promise<string[]>?])
    if (!raw.ok || !c.ok) throw new Error('git could not write the two down together.')
    const steps = this.steps(raw.out)
    if (!steps.length && (await git(s.git, ['merge-base', '--is-ancestor', theirs, line])).ok) return { is: 'in' }
    const yours = steps.map((x) => x.path).filter((f) => changed.has(low(f)))
    if (yours.length) return { is: 'clash', files: yours, yours }
    const left = (open || []).filter((f) => !were?.includes(f))
    if (left.length) return { is: 'clash', files: left, yours: [] }
    return { is: 'fits', line, theirs, tree, sha: c.out.trim(), steps, ...(joined ? { joined } : {}) }
  }
  /** What has to change in the folder, from git's own list. Links are not brought: they could lead anywhere. */
  private steps(raw: string): Step[] {
    const out: Step[] = []
    const all = names(raw)
    for (let i = 0; i + 1 < all.length; i += 2) {
      const m = /^:(\d+) (\d+) (\w+) (\w+) /.exec(all[i])
      if (!m || m[1] === '120000' || m[2] === '120000' || m[1] === '160000' || m[2] === '160000') continue
      out.push({ path: all[i + 1], from: /^0+$/.test(m[3]) ? null : m[3], to: /^0+$/.test(m[4]) ? null : m[4], ...(m[2] === '100755' ? { exec: true as const } : {}) })
    }
    return out
  }

  /** Puts what the folder holds into the part's own copy, so that its author sees both. The files where they overlap. */
  async meet(wt: TaskWorktree): Promise<string[]> {
    const s = await this.at(wt)
    // What was changed there while the part went in is not written down yet.
    await this.host.alone(s.folder, () => this.fresh(s))
    const r = await git(wt.path, ['merge', '--no-verify', '--no-edit', '-q', LINE])
    this.heads.delete(wt.path)
    if (r.ok) return []
    const files = names((await git(wt.path, ['diff', '--name-only', '--diff-filter=U', '-z'])).out)
    if (!files.length) throw new Error(`the two could not be put side by side: ${r.err.trim().split('\n').pop() || 'no reason given'}`)
    return files
  }

  // ───────────── trying it before it goes in ─────────────

  /** The folder as it would be with the part (or as it is, without), in a place of its own, for the project's checks. */
  async stage(wt: TaskWorktree, fit: Fit, job: string, withPart = true): Promise<string> {
    const s = await this.at(wt)
    const at = path.join(s.dir, `check-${job}`)
    const sha = withPart ? fit.sha : fit.line
    if (!fs.existsSync(path.join(at, '.git'))) {
      await this.clear(at)
      await git(s.git, ['worktree', 'prune'])
      const r = await git(s.git, ['worktree', 'add', '-q', '--force', '--detach', at, sha])
      if (!r.ok) throw new Error('git could not make the place for the checks.')
    } else if (!(await git(at, ['checkout', '-q', '--detach', '--force', sha])).ok) throw new Error('the place for the checks could not be set.')
    const mods = path.join(at, 'node_modules')
    const theirs = path.join(s.folder, 'node_modules')
    if (!fs.existsSync(mods) && fs.existsSync(theirs)) try { fs.symlinkSync(theirs, mods, 'junction') } catch { /* the checks say what is missing */ }
    return at
  }

  // ───────────── into the person's folder ─────────────

  /**
   * Puts a part into the folder. Looked at once more first: what changed since the last look counts. Either all of it
   * is in, or the folder is as it was. `about`: by what the line of time knows it. Call it alone in the folder, inside the moment that can be taken back; `over`
   * once that moment is written down.
   */
  async put(wt: TaskWorktree, about = ''): Promise<Put> {
    const s = await this.at(wt)
    return this.host.alone(s.folder, async () => {
      await this.putRight(s)
      const look = await this.lookNow(s, wt)
      if (look.is !== 'fits') return { ok: false, look }
      const { reader, mover } = this.handsFor(s)
      try { return await this.write(s, wt, look, about, reader, mover) } finally { this.handsOff(s.key) }
    })
  }

  /** The two git helpers that put a part in. Most of what they take is their start, so they begin while it is still being looked at. */
  private hands = new Map<string, { reader: ChildProcessWithoutNullStreams; mover: ReturnType<Plain['mover']> }>()
  private handsFor(s: Store): { reader: ChildProcessWithoutNullStreams; mover: ReturnType<Plain['mover']> } {
    const have = this.hands.get(s.key)
    if (have && have.reader.exitCode === null && have.mover.up()) return have
    this.handsOff(s.key)
    const now = { reader: this.reader(s), mover: this.mover(s) }
    this.hands.set(s.key, now)
    return now
  }
  private handsOff(key: string): void {
    const h = this.hands.get(key)
    this.hands.delete(key)
    h?.reader.kill()
    h?.mover.end()
  }
  dispose(): void { for (const key of [...this.hands.keys()]) this.handsOff(key) }

  private async write(s: Store, wt: TaskWorktree, look: Fit, about: string, reader: ChildProcessWithoutNullStreams, mover: { go(what: string): Promise<boolean> }): Promise<Put> {
    const { sha } = look
    const op = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const j: Journal = { v: 1, op, folder: s.folder, line: look.line, merged: sha, steps: look.steps, made: await this.newFolders(s.folder, look.steps), at: Date.now(), about }
    if (look.steps.length) await this.writeJournal(s, j)
    this.io.step('journal')
    const marks = new Map<string, string | null>()
    try {
      const { stop } = await this.apply(s, j.steps, op, false, marks, reader)
      if (stop) {
        await this.back(s, j)
        if (stop.why === 'changed') return { ok: false, look: { is: 'clash', files: [stop.path], yours: [stop.path] } }
        return stop.why === 'readonly' ? { ok: false, readonly: stop.path } : { ok: false, busy: stop.path }
      }
      this.io.step('written')
      this.ends.delete(s.key)
      if (!(await mover.go(`update refs/heads/${LINE} ${sha} ${look.line}\n`)) && !(await git(s.git, ['update-ref', `refs/heads/${LINE}`, sha, look.line])).ok) throw new Error('git could not write down that it is in.')
    } catch (e) {
      // Full, damaged, or git gone: the folder is as it was before anybody hears of it. Not even that: the next look does it.
      this.ends.delete(s.key)
      if (!this.host.closed()) await this.back(s, j).catch(() => undefined)
      throw e
    }
    this.ends.set(s.key, { line: sha, tree: look.tree })
    this.fits.delete(wt.path)
    this.own.set(s.folder, new Map([...(this.own.get(s.folder) || []), ...marks]))
    this.note(s, {})
    this.io.step('moved')
    return { ok: true, sha, files: look.steps.map((x) => path.join(s.folder, ...x.path.split('/'))), ...(look.joined ? { joined: look.joined } : {}) }
  }

  private reader(s: Store): ChildProcessWithoutNullStreams {
    const child = spawn('git', ['cat-file', '--batch'], { cwd: s.git, windowsHide: true, env: env() })
    child.on('error', () => undefined)
    child.stdin.on('error', () => undefined)
    child.stderr.resume()
    return child
  }
  /** Moves the line, once it is told to; ended before that it changes nothing. */
  private mover(s: Store): { go(what: string): Promise<boolean>; up(): boolean; end(): void } {
    const child = spawn('git', ['update-ref', '--stdin'], { cwd: s.git, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: env() })
    const over = new Promise<boolean>((done) => { child.on('error', () => done(false)); child.on('close', (code) => done(code === 0)) })
    child.stdin.on('error', () => undefined)
    return { go: (what) => { child.stdin.end(what); return over }, up: () => child.exitCode === null && !child.stdin.writableEnded, end: () => { if (!child.stdin.writableEnded) child.stdin.end() } }
  }

  /** The moment is written down: what was there before need not be put back any more. */
  async over(wt: TaskWorktree): Promise<void> {
    await P.rm(path.join(path.dirname(wt.repo), 'writing.json'), { force: true })
  }

  private async writeJournal(s: Store, j: Journal): Promise<void> {
    const file = path.join(s.dir, 'writing.json')
    const h = await P.open(`${file}.tmp`, 'w')
    try { await h.writeFile(JSON.stringify(j)); await h.sync() } finally { await h.close() }
    await P.rename(`${file}.tmp`, file)
  }
  private async newFolders(root: string, steps: Step[]): Promise<string[]> {
    const out = new Set<string>()
    for (const x of steps) if (x.to !== null) for (let d = path.posix.dirname(x.path); d !== '.' && !out.has(d); d = path.posix.dirname(d)) if (!fs.existsSync(path.join(root, d))) out.add(d)
    return [...out].sort((a, b) => b.length - a.length)
  }

  /** A part that was being put in when the app ended, or whose moment was never written down: the folder is as before it. */
  private async putRight(s: Store): Promise<void> {
    let j: Journal
    try { j = JSON.parse(await P.readFile(path.join(s.dir, 'writing.json'), 'utf8')) as Journal } catch (e) {
      if (codeOf(e) === 'ENOENT') return
      if (codeOf(e)) throw e
      return void (await P.rm(path.join(s.dir, 'writing.json'), { force: true }))
    }
    if (!fs.existsSync(s.folder)) throw new Error('the folder is not there.')
    const moved = (await this.ref(s, `refs/heads/${LINE}`)) === j.merged
    // Whole, and in the line of time: only this note was left.
    if (moved && j.about && (await this.host.noted(j.about, j.at))) return void (await P.rm(path.join(s.dir, 'writing.json'), { force: true }))
    await this.back(s, j)
    this.ends.delete(s.key)
    if (moved) await git(s.git, ['update-ref', `refs/heads/${LINE}`, j.line, j.merged])
  }

  /** Takes back what was written so far. A file somebody changed since stays as it is. */
  private async back(s: Store, j: Journal): Promise<void> {
    this.seen.delete(s.folder)
    this.own.delete(s.folder)
    for (const n of await P.readdir(s.folder)) if (n.startsWith(`${TEMP}${j.op}-`)) await patiently(() => P.rm(path.join(s.folder, n), { force: true }))
    const r = await this.apply(s, j.steps.map((x) => ({ path: x.path, from: x.to, to: x.from })), `${j.op}b`, true)
    if (r.stop) throw Object.assign(new Error(`${r.stop.path} is open in another program.`), { held: r.stop.path })
    for (const d of j.made) try { await P.rmdir(path.join(s.folder, d)) } catch { /* not empty: somebody's */ }
    await P.rm(path.join(s.dir, 'writing.json'), { force: true })
  }

  /**
   * Changes files of the folder, each only while it is what `from` says. All new contents lie ready beside them before
   * the first one changes place. `lenient`: what is something else by now is passed over.
   */
  private async apply(s: Store, steps: Step[], op: string, lenient: boolean, marks?: Map<string, string | null>, reader?: ChildProcessWithoutNullStreams): Promise<{ stop?: { path: string; why: 'busy' | 'changed' | 'readonly' } }> {
    const root = s.folder
    const puts = steps.filter((x) => x.to !== null)
    const drops = steps.filter((x) => x.to === null)
    const skip = new Set<Step>()
    const full = (x: Step): string => path.join(root, ...x.path.split('/'))
    const temp = (i: number): string => path.join(root, `${TEMP}${op}-${i}`)
    const clean = async (): Promise<void> => { for (const [i] of puts.entries()) await P.rm(temp(i), { force: true }).catch(() => undefined) }
    const stop = async (x: Step, why: 'busy' | 'changed' | 'readonly'): Promise<{ stop: { path: string; why: typeof why } }> => { await clean(); return { stop: { path: x.path, why } } }
    const modes = new Map<Step, number>()
    let at: Step = steps[0]
    try {
      for (at of steps) {
        const x = at
        const is = await patiently(() => there(root, x.path))
        const room = x.from === null && is.is !== 'absent' && drops.some((d) => inWay(d.path, x.path))
        if (holds(is, x.to) && !room) { skip.add(x); continue }
        if (!holds(is, x.from) && !room) { if (!lenient) return await stop(x, 'changed'); skip.add(x); continue }
        if (is.is === 'file') { if (!(is.mode & 0o200)) return await stop(x, 'readonly'); modes.set(x, is.mode) }
      }
      const todo = puts.map((x, i) => ({ x, i })).filter(({ x }) => !skip.has(x))
      await this.unpack(s, todo.map(({ x, i }) => ({ oid: x.to!, to: temp(i) })), reader)
      if (process.platform !== 'win32') for (const { x, i } of todo) if (modes.has(x) || x.exec) await P.chmod(temp(i), modes.get(x) ?? 0o755)
      this.io.step('ready')
      const drop = async (x: Step): Promise<{ stop: { path: string; why: 'busy' | 'changed' | 'readonly' } } | undefined> => {
        if (skip.has(x)) return undefined
        skip.add(x)
        // Its place was taken by the same name in other capitals.
        if (puts.some((p) => p.path !== x.path && low(p.path) === low(x.path) && skip.has(p))) return undefined
        if (!holds(await patiently(() => there(root, x.path)), x.from)) return lenient ? undefined : stop(x, 'changed')
        await patiently(() => P.unlink(full(x)))
        marks?.set(x.path, null)
        for (let d = path.posix.dirname(x.path); d !== '.'; d = path.posix.dirname(d)) try { await P.rmdir(path.join(root, d)) } catch { break }
        this.io.step(`gone ${x.path}`)
        return undefined
      }
      for (at of drops) if (puts.some((p) => inWay(at.path, p.path))) { const r = await drop(at); if (r) return r }
      for (const { x, i } of todo) {
        at = x
        // Looked at once more, right before it is replaced.
        if (!holds(await patiently(() => there(root, x.path)), x.from)) { if (!lenient) return await stop(x, 'changed'); await P.rm(temp(i), { force: true }); continue }
        await P.mkdir(path.dirname(full(x)), { recursive: true })
        const [size, date] = markOf(await P.lstat(temp(i))).split(':')
        await patiently(() => P.rename(temp(i), full(x)))
        const mark = markOf(await P.lstat(full(x)))
        // Somebody at it already: then it is looked at like any other.
        if (mark.startsWith(`${size}:${date}:`)) marks?.set(x.path, mark)
        skip.add(x)
        this.io.step(`put ${x.path}`)
      }
      for (at of drops) { const r = await drop(at); if (r) return r }
      return {}
    } catch (e) {
      if (!codeOf(e)) throw e
      if (codeOf(e) === 'ENOSPC' || codeOf(e) === 'EDQUOT') { await clean(); throw Object.assign(new Error('the drive is full.'), { full: true }) }
      return stop(at, 'busy')
    }
  }

  /** Contents out of the store, each into a file of its own, whole and on the disk. */
  private async unpack(s: Store, list: { oid: string; to: string }[], child = this.reader(s)): Promise<void> {
    if (!list.length) return void child.kill()
    const failed = new Promise<never>((_, no) => child.on('error', no))
    failed.catch(() => undefined)
    child.stdin.end(list.map((x) => `${x.oid}\n`).join(''))
    const chunks = child.stdout[Symbol.asyncIterator]() as AsyncIterator<Buffer>
    let have: Buffer = Buffer.alloc(0)
    const next = async (): Promise<void> => {
      const c = await Promise.race([chunks.next(), failed])
      if (c.done) throw new Error('what the part holds could not be read.')
      have = have.length ? Buffer.concat([have, c.value]) : c.value
    }
    try {
      for (const { oid, to } of list) {
        while (!have.includes(10)) await next()
        const head = have.subarray(0, have.indexOf(10)).toString()
        have = have.subarray(have.indexOf(10) + 1)
        const size = Number(/^\w+ blob (\d+)$/.exec(head)?.[1] ?? NaN)
        if (!head.startsWith(oid) || !Number.isFinite(size)) throw new Error('what the part holds could not be read.')
        const h = await P.open(to, 'wx')
        try {
          const sum = createHash('sha1').update(`blob ${size}\0`)
          for (let left = size; left > 0;) {
            if (!have.length) await next()
            const bytes = have.subarray(0, left)
            sum.update(bytes)
            await h.writeFile(bytes)
            left -= bytes.length
            have = have.subarray(bytes.length)
          }
          if (sum.digest('hex') !== oid) throw new Error('what the part holds is damaged.')
          await h.sync()
        } finally { await h.close() }
        while (!have.length) await next()
        have = have.subarray(1)
      }
    } finally { child.kill() }
  }

  // ───────────── cleaning up ─────────────

  /** At the start: a folder a part was being put into when the app ended is put right, whoever's job it was. */
  async recover(): Promise<void> {
    for (const key of await P.readdir(this.root).catch(() => [] as string[])) {
      if (!fs.existsSync(path.join(this.root, key, 'writing.json'))) continue
      const note = this.readNote(path.join(this.root, key))
      if (note) await this.store(note.folder).catch((e: unknown) => console.error('[plain]', (e as Error).message))
    }
  }

  /** Deletes a folder of the app's own. The link to what is installed goes first, as a link. */
  private async clear(at: string): Promise<boolean> {
    try {
      const mods = path.join(at, 'node_modules')
      if ((await P.lstat(mods).catch(() => null))?.isSymbolicLink()) await P.unlink(mods)
      await P.rm(at, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      return !fs.existsSync(at)
    } catch { return false }
  }

  /** Takes a copy away. Its branch stays in the store as long as that is there. */
  async remove(wt: TaskWorktree): Promise<boolean> {
    if (!wt.plain || !path.basename(path.dirname(wt.path)).match(/^[0-9a-f]{12}$/)) return false
    if (!(await this.clear(wt.path))) return false
    for (const m of [this.heads, this.fits]) m.delete(wt.path)
    await git(wt.repo, ['worktree', 'prune'])
    return true
  }

  /** Puts what a copy holds into the bin: the link to what is installed and the note of where it came from are the app's. */
  async binned(wt: TaskWorktree, bin: (at: string) => Promise<void>): Promise<boolean> {
    const mods = path.join(wt.path, 'node_modules')
    if ((await P.lstat(mods).catch(() => null))?.isSymbolicLink()) await P.unlink(mods)
    const note = path.join(wt.path, '.git')
    const was = await P.readFile(note, 'utf8').catch(() => null)
    await P.rm(note, { force: true })
    try { await bin(wt.path) } catch (e) {
      // Still there and still the wish's: it stays what it was.
      if (was !== null && fs.existsSync(wt.path)) await P.writeFile(note, was)
      throw e
    }
    return !fs.existsSync(wt.path)
  }

  /** What is kept for each folder, and how big it is. */
  list(): { key: string; dir: string; folder: string; bytes: number; used: number }[] {
    let keys: string[] = []
    try { keys = fs.readdirSync(this.root) } catch { /* none yet */ }
    return keys.flatMap((key) => { const n = this.readNote(path.join(this.root, key)); return n ? [{ key, dir: path.join(this.root, key), folder: n.folder, bytes: n.bytes, used: n.used }] : [] })
  }

  /** Everything the app kept of a folder goes. `used`: copies of it that still count. */
  async drop(key: string, used: (dir: string) => boolean): Promise<boolean> {
    const dir = path.join(this.root, key)
    if (!/^[0-9a-f]{12}$/.test(key) || used(dir) || [...this.making].some((m) => m.startsWith(dir)) || this.looks.has(key) || fs.existsSync(path.join(dir, 'writing.json'))) return false
    this.handsOff(key)
    const note = this.readNote(dir)
    const go = async (): Promise<boolean> => {
      if (used(dir)) return false
      this.stores.delete(key)
      this.ends.delete(key)
      if (note) this.own.delete(real(note.folder))
      if (note) this.seen.delete(real(note.folder))
      for (const n of await P.readdir(dir).catch(() => [] as string[])) if (n !== 'git' && n !== 'note.json' && !(await this.clear(path.join(dir, n)))) return false
      return this.clear(dir)
    }
    return note ? this.host.alone(note.folder, go) : go()
  }
}
