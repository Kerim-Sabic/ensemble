import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { kindOf, type HeldFiles } from '@shared/work-copies'
import {
  ask, breathe, cleanEnv, contents, deleteTree, finish, foldersOf, git, heldOpen, lines, listedByGit, look, myTurn, ordinary, realFolders, reread, sideStep, there, tipOf, win, within,
  type Tracked, type Tree,
} from './copy-base'

// Taking a work copy away without deciding what in it matters. Two things happen to its folder, and no third:
// - a file is deleted when git has it, and that is proven by asking git for the file as a checkout would write it and
//   comparing every byte with what is there;
// - everything else stays exactly as it lies there, in a folder set aside on the same drive.
// The whole folder is moved in one step first, so nobody can reach it by name while this happens, nothing is copied and
// links go as links. Bringing back is the same step in the other direction.

/** Beside the copies, outside any project. The dot keeps globs and watchers out, its .gitignore keeps git out. */
export const HOLD = '.ensemble-set-aside'
const HELD = /[\\/]\.ensemble-set-aside[\\/][0-9a-f]{10}[\\/][^\\/]+$/
/** Commits of removed copies stay reachable here, one mark for each removal, so git never tidies them away. */
export const PIN = 'refs/ensemble/removed/'

/** What is under way, on disk before anything moves, so a crash in the middle is put right at the next start. */
export interface Journal {
  /** `moving`: not removed yet. `emptying`: removed; what git has is being deleted. `returning`: being brought back. `dropping`: set aside long enough. */
  step: 'moving' | 'emptying' | 'returning' | 'dropping'
  key: string
  path: string
  /** Empty while a copy comes back that had nothing set aside. */
  held: string
  repo: string
  branch: string
  sha: string
  /** The person discarded the work: its branch goes too. */
  discard?: boolean
  /** Bringing back made this branch. */
  made?: boolean
}

/** What a removal came to. `bytes`: freed now. */
export interface Gone { key: string; sha: string; branch: string; bytes: number; held?: HeldFiles }

export type Removal =
  | ({ ok: true } & Gone)
  /** Nothing was removed. `stop`: something unexpected, so no more copies should be tried. */
  | { ok: false; why: string; stop?: boolean }

export type Step = 'checked' | 'moved' | 'verified' | 'noted' | 'emptying' | 'emptied' | 'deleted' | 'added' | 'cleared' | 'returned' | 'written' | 'placing' | 'filled' | 'dropping' | 'dropped'

export interface MoveHooks {
  /** Null when the run may go on, or why it may not (someone started working). */
  hold(): string | null
  /**
   * Writes the journal to disk, or clears one. Must have landed when it returns; false stops everything. With `gone` the
   * copy counts as removed from here on: that is written down in the same write, or neither is.
   */
  journal(j: Journal | null, gone?: Gone): boolean
  /** For tests: runs between two steps. */
  between?(step: Step, at: string): void | Promise<void>
  /** Says which Ensemble set a folder aside. */
  owner?: string
  /** Where to set aside when there is no place beside the copy. */
  spare?: string
}

/** Names for the list, and how many more there are. */
interface Changed { names: string[]; more: number }

/** Written beside each folder set aside: enough to bring it back when the app's own list is lost. */
interface About {
  v: 1
  owner: string
  key: string
  path: string
  repo: string
  branch: string
  sha: string
  at: number
  discarded?: boolean
  /** Files git has and the copy did not: they were deleted in it, and stay deleted. */
  missing?: string[]
  /** What was staged and not committed, as a tree. */
  index?: string
  /** Files git was only told of (`git add -N`): no tree holds them. */
  added?: string[]
  /** What was not committed and is in none of the files set aside: what was staged, and what was deleted. */
  changed?: Changed
  /** The copy counts as removed. */
  done?: boolean
}

const README = `Ensemble keeps files here that were in work copies it removed and are not in git.
Each folder stays for at least 30 days and is then deleted. In Ensemble, Settings, Work copies: "Bring back" puts the
files back where they were, "Delete now" deletes them.
`

// ───────────── where ─────────────

/** The nearest folder above a copy that is in no project. */
async function outside(dir: string): Promise<string | null> {
  let base: string | null = dir
  // Git itself looks no further up than this when it is told to.
  const top = new Set((process.env.GIT_CEILING_DIRECTORIES || '').split(path.delimiter).filter(Boolean).map((x) => finish(path.resolve(x))))
  for (let d = dir; ; d = path.dirname(d)) {
    const up = path.dirname(d)
    if (top.has(finish(d))) return base
    if (await there(path.join(d, '.git'))) base = up === d ? null : up
    if (up === d) return base
  }
}

const drive = async (at: string): Promise<bigint> => (await fs.promises.stat(at, { bigint: true })).dev

export async function holdingOf(copy: string, spare?: string): Promise<string[]> {
  const base = await outside(path.dirname(copy))
  return [base, spare].filter((x): x is string => !!x).map((x) => path.join(x, HOLD))
}

async function makePlace(copy: string, key: string, spare?: string): Promise<{ held: string } | { why: string }> {
  const on = await drive(path.dirname(copy))
  let why = 'There is no folder on the same drive to set its files aside in.'
  for (const hold of await holdingOf(copy, spare)) {
    try {
      if (!(await there(path.dirname(hold))) || (await drive(path.dirname(hold))) !== on) continue
      await fs.promises.mkdir(hold).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'EEXIST') throw e
      })
      const st = await fs.promises.lstat(hold)
      if (!st.isDirectory() || st.isSymbolicLink()) continue
      for (const [name, text] of [['.gitignore', '*\n'], ['README.txt', README]] as const) await fs.promises.writeFile(path.join(hold, name), text, { flag: 'wx' }).catch(() => undefined)
      await fs.promises.mkdir(path.join(hold, key))
      return { held: path.join(hold, key, path.basename(copy)) }
    } catch (e) {
      why = `Its files could not be set aside: ${(e as Error).message}`
    }
  }
  return { why }
}

const aboutFile = (held: string): string => path.join(path.dirname(held), 'about.json')
const writeAbout = (held: string, a: About): Promise<void> => fs.promises.writeFile(aboutFile(held), JSON.stringify(a, null, 1))
async function readAbout(held: string): Promise<About | null> {
  try {
    const a = JSON.parse(await fs.promises.readFile(aboutFile(held), 'utf8')) as About
    return a?.v === 1 && typeof a.path === 'string' && typeof a.repo === 'string' && /^[0-9a-f]{40,64}$/.test(a.sha) ? a : null
  } catch {
    return null
  }
}

/** Takes the place away again, once nothing is in it but its note. Never a recursive delete. */
export async function clearPlace(held: string): Promise<void> {
  if (!HELD.test(held) || (await there(held))) return
  await fs.promises.unlink(aboutFile(held)).catch(() => undefined)
  await fs.promises.rmdir(path.dirname(held)).catch(() => undefined)
}

// ───────────── what git has ─────────────

/** Reads a program's output in exact pieces. */
class Reader {
  private buf: Buffer = Buffer.alloc(0)
  private readonly it: AsyncIterator<Buffer>
  constructor(from: AsyncIterable<Buffer>) {
    this.it = from[Symbol.asyncIterator]()
  }
  private async more(): Promise<boolean> {
    const n = await this.it.next()
    if (n.done) return false
    this.buf = this.buf.length ? Buffer.concat([this.buf, n.value]) : n.value
    return true
  }
  /** The next bytes are exactly these. They are read past as far as they are the same. */
  async take(want: Buffer): Promise<boolean> {
    let at = 0
    while (at < want.length) {
      if (!this.buf.length && !(await this.more())) return false
      const n = Math.min(this.buf.length, want.length - at)
      if (this.buf.compare(want, at, at + n, 0, n) !== 0) return false
      this.buf = this.buf.subarray(n)
      at += n
    }
    return true
  }
  /** Reads on until just after these bytes. */
  async find(want: Buffer): Promise<boolean> {
    for (;;) {
      const i = this.buf.indexOf(want)
      if (i >= 0) {
        this.buf = this.buf.subarray(i + want.length)
        return true
      }
      if (this.buf.length >= want.length) this.buf = this.buf.subarray(this.buf.length - want.length + 1)
      if (!(await this.more())) return false
    }
  }
  async ended(): Promise<boolean> {
    return !this.buf.length && !(await this.more())
  }
}

const SMALL = 256 * 1024

/**
 * The files of a copy that git gives back byte for byte. Asked of git itself, with the line endings and the encoding a
 * checkout would write; a file that comes out differently in any way, or that has something git does not keep (a hidden
 * note, a hidden or read-only mark, a second name, a filter's outside storage), is not in the answer and is set aside.
 * `marked`: is given the folders git makes again, but not as they are here.
 */
export async function provenInGit(root: string, admin: string, tracked: Tracked, tree: Tree, marked: string[] = []): Promise<string[]> {
  const env = { GIT_DIR: admin, GIT_WORK_TREE: root }
  const dirs = await realFolders(root, foldersOf(tracked.keys()))
  const plainOnes = await ordinary(root, ['', ...dirs])
  if (win) marked.push(...dirs.filter((d) => !plainOnes.has(d)))
  const mask = win ? 0 : process.umask()
  const usual = (mode: string, st: number): boolean => (win ? !!(st & 0o200) : (st & 0o7777) === ((mode === '100755' ? 0o777 : 0o666) & ~mask))
  let list: string[] = []
  let n = 0
  for (const [f, e] of tracked) {
    if (++n % 1000 === 0) await breathe()
    const s = tree.seen.get(f)
    if (!s || !/^100(644|755)$/.test(e.mode) || s.nlink > 1 || /[\r\n]/.test(f) || !usual(e.mode, s.mode) || (win && !plainOnes.has(f))) continue
    list.push(f)
  }
  if (!list.length) return []
  // Kept elsewhere by a filter (git LFS and the like): git has only a pointer to them.
  const filtered = await feed(root, ['check-attr', '--stdin', '-z', 'filter'], list.join('\0') + '\0', env)
  const attr = filtered.split('\0')
  await breathe()
  const outsideGit = new Set<string>()
  for (let i = 0; i + 2 < attr.length; i += 3) if (!['unspecified', 'unset'].includes(attr[i + 2])) outsideGit.add(attr[i])
  list = list.filter((f) => !outsideGit.has(f))
  if (!list.length) return []

  await myTurn()
  const child = spawn('git', ['-c', 'core.quotepath=false', '-c', 'core.longpaths=true', 'cat-file', '--batch=%(objectname) %(rest)', '--filters'], { cwd: root, env: cleanEnv(env), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const failed = new Promise<never>((_, no) => child.once('error', no))
  failed.catch(() => undefined)
  child.stdin.on('error', () => undefined)
  child.stdin.end(list.map((f) => `${tracked.get(f)!.oid} ${f}\n`).join(''))
  const proven: string[] = []
  const small = (f: string): boolean => tree.seen.get(f)!.size <= SMALL
  const ahead = new Map<string, Promise<Buffer | null>>()
  const read = (f: string): Promise<Buffer | null> => fs.promises.readFile(path.join(root, f)).catch(() => null)
  const compare = async (): Promise<void> => {
    const from = new Reader(child.stdout)
    const newline = Buffer.from('\n')
    const same = async (f: string): Promise<boolean> => {
      if (small(f)) {
        const have = await (ahead.get(f) ?? read(f))
        ahead.delete(f)
        return !!have && from.take(have)
      }
      const h = await fs.promises.open(path.join(root, f), 'r').catch(() => null)
      if (!h) return false
      try {
        const buf = Buffer.allocUnsafe(1024 * 1024)
        for (;;) {
          const { bytesRead } = await h.read(buf, 0, buf.length, null)
          if (!bytesRead) return true
          if (!(await from.take(buf.subarray(0, bytesRead)))) return false
        }
      } finally {
        await h.close()
      }
    }
    let inStep = true
    for (let i = 0; i < list.length; i++) {
      for (let k = i; k < i + 24 && k < list.length; k++) if (small(list[k]) && !ahead.has(list[k])) ahead.set(list[k], read(list[k]))
      if (i % 200 === 199) await breathe()
      const f = list[i]
      const head = Buffer.from(`${tracked.get(f)!.oid} ${f}\n`)
      if (inStep && !(await from.take(head))) {
        // Git had more to say about the file before: that one is not the same after all.
        proven.pop()
        inStep = false
      }
      if (!inStep && !(await from.find(head))) return
      inStep = (await same(f)) && (await from.take(newline))
      if (inStep) proven.push(f)
      else ahead.delete(f)
    }
    if (inStep && !(await from.ended())) proven.pop()
  }
  try {
    await Promise.race([compare(), failed])
  } finally {
    child.kill()
  }
  return proven
}

/** Git with something to read, for lists too long for a command line. */
async function feed(cwd: string, args: string[], input: string, extra: Record<string, string> = {}): Promise<string> {
  await myTurn()
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'core.quotepath=false', '-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', ...args], { cwd, env: cleanEnv(extra), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let said = ''
    child.stdout.on('data', (d: Buffer) => out.push(d))
    child.stderr.on('data', (d: Buffer) => (said = (said + String(d)).slice(-2000)))
    child.once('error', reject)
    child.once('close', (code) => (code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(new Error(`git ${args[0]}: ${said.trim().split('\n').pop() || `ended with ${code}`}`))))
    child.stdin.on('error', () => undefined)
    child.stdin.end(input)
  })
}

/** What a commit or a tree holds: each path with its kind and its content. */
async function heldBy(repo: string, tree: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  let n = 0
  for (const l of lines(await ask(repo, ['ls-tree', '-r', '-z', '--full-tree', tree]))) {
    if (++n % 2000 === 0) await breathe()
    const m = /^(\d+) \w+ (\S+)\t(.+)$/s.exec(l)
    if (m) out.set(m[3], `${m[1]} ${m[2]}`)
  }
  return out
}

/**
 * The files that bringing back can take from there: the same content and kind under the same name in the very tree it
 * reads. That git lists a file, or has its content somewhere, is not enough.
 */
const given = (tracked: Tracked, has: Map<string, string>): Tracked => new Map([...tracked].filter(([f, e]) => has.get(f) === `${e.mode} ${e.oid}`))

/** What was staged in a removed copy, as a tree: under a mark of its own, so it is there without the note beside its files. */
async function stagedIn(repo: string, key: string | undefined): Promise<string | null> {
  if (!key || !/^[0-9a-f]{10}$/.test(key)) return null
  return (await ask(repo, ['for-each-ref', '--format=%(objectname)', `${PIN}${key}-index`])).trim() || null
}

// ───────────── away ─────────────

export interface Copy {
  path: string
  /** The project's main checkout. */
  repo: string
  branch: string
  sha: string
  /** The copy's own folder inside the shared .git. */
  admin: string
  tree: Tree
  tracked: Tracked
  /** Changes the person was shown and wants gone from the project. Any other one keeps the copy. */
  changed?: string[]
  /** Commits that only the logs still name. */
  extras?: string[]
  discard?: boolean
}

const FEW = 12

/** What stays of a copy, for the list: work that was not committed, then the largest pieces first. */
function heldFrom(dir: string, tree: Tree, proven: string[], changed?: Changed): HeldFiles | undefined {
  const gone = new Set(proven)
  // One file in a folder of its own is called by its own name.
  const items = [...tree.items].map(([name, x]) => ({ name: x.files === 1 ? x.names[0] : name, bytes: x.bytes, files: x.files }))
  for (const [name, s] of tree.seen) if (!gone.has(name)) items.push({ name, bytes: s.bytes, files: 1 })
  const work = (changed?.names || []).filter((name) => !items.some((x) => x.name === name)).map((name) => ({ name, bytes: 0 }))
  if (!items.length && !work.length && !tree.links.length) return undefined
  const larger = (a: { name: string; bytes: number }, b: { name: string; bytes: number }): number => b.bytes - a.bytes || a.name.localeCompare(b.name)
  items.sort(larger)
  // A small file of a person's own is named before one more folder of packages.
  const named = [...items.filter((x) => !kindOf(x.name)).slice(0, FEW), ...items.filter((x) => kindOf(x.name)).slice(0, 2)].sort(larger)
  return {
    dir, bytes: items.reduce((n, x) => n + x.bytes, 0), files: items.reduce((n, x) => n + x.files, 0) + tree.links.length,
    items: [...work, ...named.map((x) => ({ name: x.name, bytes: x.bytes }))], more: items.length - named.length + (changed?.more || 0),
  }
}

const freed = (tree: Tree, proven: string[]): number => proven.reduce((n, f) => n + (tree.seen.get(f)?.bytes || 0), 0)

/** Deletes the proven files, then the folders that held nothing else, then takes the copy off git's list. `missing`: files that were deleted in the copy. */
async function empty(j: Journal, tree: Tree, tracked: Tracked, proven: string[], missing: string[] | undefined, hooks: Pick<MoveHooks, 'between'>): Promise<void> {
  for (let i = 0; i < proven.length; i += 32) {
    await Promise.all(proven.slice(i, i + 32).map(async (f) => {
      const at = path.join(j.held, f)
      const was = tree.seen.get(f)!
      const st = await fs.promises.lstat(at).catch(() => null)
      // Not the file that was compared: it stays.
      if (!st?.isFile() || st.size !== was.size || st.mtimeMs !== was.mtimeMs) return
      // A scanner may hold it for a moment. What will not go stays with the rest.
      for (let k = 0; k < 4; k++) {
        try {
          return await fs.promises.unlink(at)
        } catch {
          await new Promise((r) => setTimeout(r, 40 * (k + 1)))
        }
      }
    }))
    if (i === 0) await hooks.between?.('emptying', j.held)
  }
  // A folder whose files had all been deleted was empty before: nothing makes that one again, so it stays.
  const deleted = new Set(missing)
  const dirs = (await realFolders(j.held, foldersOf([...tracked.keys()].filter((f) => !deleted.has(f))))).reverse()
  const plainOnes = win ? await ordinary(j.held, ['', ...dirs]) : null
  // Only ever an empty one, and only the folders git makes again.
  for (const d of dirs) if (!plainOnes || plainOnes.has(d)) await fs.promises.rmdir(path.join(j.held, d)).catch(() => undefined)
  await hooks.between?.('emptied', j.held)
  await forget(j.repo, j.path)
  if (j.discard) await git(j.repo, ['update-ref', '-d', `refs/heads/${j.branch}`, j.sha])
  await fs.promises.unlink(path.join(j.held, '.git')).catch(() => undefined)
}

/** The folder itself has nothing git does not know. A note on a folder shows only from the folder above it. */
const unmarked = async (held: string): Promise<boolean> => !win || (await ordinary(path.dirname(held), [''])).has(path.basename(held))

/** Nothing was left but the folder itself. A hidden note on that folder counts as something. */
const bare = async (held: string): Promise<boolean> => (await contents(held))?.length === 0 && (await unmarked(held))

/** Takes one missing copy off git's list. Never `worktree prune`: that also forgets copies on a drive that is only unplugged. */
export async function forget(repo: string, at: string): Promise<boolean> {
  if (fs.existsSync(at)) return false
  return (await git(repo, ['worktree', 'remove', '--force', at])).code === 0
}

/** What git writes as the reason of its own lock on a folder, for as long as it is making it. */
const MAKING = 'initializing'

/** Where a folder is, or would be, however its name is written. */
async function placeOf(x: string): Promise<string> {
  const up = path.dirname(path.resolve(x))
  return finish(path.join(await fs.promises.realpath(up).catch(() => up), path.basename(x)))
}

/** Whether git has a folder on its list, there or not, with its branch and the reason of a lock on it. Null: it is not on it, or git did not say. */
async function onList(repo: string, at: string): Promise<{ branch?: string; locked?: string } | null> {
  const mine = await placeOf(at)
  for (const block of (await git(repo, ['worktree', 'list', '--porcelain', '-z'])).out.split('\0\0')) {
    const said = block.split('\0')
    const its = said.find((l) => l.startsWith('worktree '))?.slice(9)
    if (its && (await placeOf(its)) === mine) return { branch: said.find((l) => l.startsWith('branch refs/heads/'))?.slice(18), locked: said.find((l) => /^locked(?: |$)/.test(l))?.slice(7) }
  }
  return null
}

/** The folders in which git keeps what it knows of the copy at a place, read without asking git for its list. */
async function entriesOf(repo: string, at: string): Promise<string[]> {
  const mine = await placeOf(at)
  const common = (await git(repo, ['rev-parse', '--git-common-dir'])).out.trim()
  if (!common) return []
  const all = path.join(path.resolve(repo, common), 'worktrees')
  const out: string[] = []
  for (const name of (await contents(all)) || []) {
    const to = (await fs.promises.readFile(path.join(all, name, 'gitdir'), 'utf8').catch(() => '')).trim()
    if (to && (await placeOf(path.dirname(path.resolve(all, name, to)))) === mine) out.push(path.join(all, name))
  }
  return out
}

/** When git last put a folder on its list, moved it to this place or gave it another branch, or null. */
async function listedSince(repo: string, at: string): Promise<number | null> {
  const files = (await entriesOf(repo, at)).flatMap((entry) => ['commondir', 'gitdir', 'HEAD'].map((f) => path.join(entry, f)))
  return Math.max(0, ...(await Promise.all(files.map((f) => fs.promises.stat(f).then((s) => s.mtimeMs, () => 0))))) || null
}

/**
 * Git was ended between making the file that names the project and writing it. Every command about copies in that project
 * stops at such a file, the ones that would take the entry away too, so it is found and deleted by hand. Only one that
 * git had not finished making, for this very place, and with nothing staged in it.
 */
async function halfMade(repo: string, at: string): Promise<string | null> {
  for (const entry of await entriesOf(repo, at)) {
    const says = (f: string): Promise<string | null> => fs.promises.readFile(path.join(entry, f), 'utf8').then((x) => x.trim(), () => null)
    if ((await says('commondir')) === '' && (await says('locked')) === MAKING && !(await there(path.join(entry, 'index')))) return entry
  }
  return null
}

/** Moves a copy out of the way, checks that it is still what was looked at, and lets go of what git has. `last`: asked right before that, and may take its time. `still`: asked in the very step that moves it. */
export async function setAside(c: Copy, hooks: MoveHooks, still: () => string | null, last?: () => Promise<string | null>): Promise<Removal> {
  await hooks.between?.('checked', c.path)
  if (await heldOpen(c.path)) return { ok: false, why: 'A program has something in it open.' }
  const no = await last?.()
  if (no) return { ok: false, why: no }
  const wait = hooks.hold()
  if (wait) return { ok: false, why: wait, stop: true }
  const key = randomBytes(5).toString('hex')
  const place = await makePlace(c.path, key, hooks.spare)
  if ('why' in place) return { ok: false, why: place.why }
  const { held } = place
  const about: About = { v: 1, owner: hooks.owner || '', key, path: c.path, repo: c.repo, branch: c.branch, sha: c.sha, at: Date.now(), discarded: c.discard || undefined }
  const j: Journal = { step: 'moving', key, path: c.path, held, repo: c.repo, branch: c.branch, sha: c.sha, discard: c.discard || undefined }
  const never = async (why: string, stop = false): Promise<Removal> => {
    hooks.journal(null)
    await clearPlace(held)
    return { ok: false, why, stop }
  }
  try {
    await writeAbout(held, about)
    if (!hooks.journal(j)) {
      await clearPlace(held)
      return { ok: false, why: 'Nothing can be written to disk.', stop: true }
    }
    const no = await sideStep(c.path, held, () => hooks.hold() ?? still())
    if (no) return await never('said' in no ? no.said : 'A program has something in it open.')
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    return await never(code === 'EXDEV' ? 'It is on another drive than the folder beside it, so its files cannot be set aside.' : code === 'ENAMETOOLONG' ? 'Its path is too long to be moved.' : `It could not be moved: ${(e as Error).message}`)
  }
  const putBack = async (why: string, stop = false): Promise<Removal> => {
    try {
      if (fs.existsSync(c.path)) throw new Error('something else is in its place now')
      await patiently(() => fs.promises.rename(held, c.path), 12)
      return await never(why, stop)
    } catch (e) {
      // The journal stays: it is tried again, and Settings says where the folder is until then.
      return { ok: false, why: `${why} Its folder is at ${held}: ${(e as Error).message}`, stop: true }
    }
  }
  // Out of reach now: nobody finds it by its old name, and on Windows nothing in it was open. Whatever was written up to
  // the move shows here, or not at all.
  let gone: Gone
  let proven: string[]
  try {
    await hooks.between?.('moved', held)
    if (fs.existsSync(c.path)) return await putBack('Something was written to it just now.', true)
    const env = { GIT_DIR: c.admin }
    const changed = await reread(c.repo, held, c.admin)
    const again = await look(held, undefined, c.tracked)
    const head = (await ask(c.repo, ['rev-parse', '--verify', 'HEAD^{commit}'], env)).trim()
    const branch = (await ask(c.repo, ['rev-parse', '--verify', `refs/heads/${c.branch}^{commit}`])).trim()
    if (changed.some((x) => !c.changed?.includes(x)) || again.mark !== c.tree.mark || head !== c.sha || branch !== c.sha || fs.existsSync(path.join(c.admin, 'locked'))) return await putBack('It changed just now, so it was left as it is.')
    // Changes that only git's own list of the copy knows: as a tree, which is then what is brought back.
    if (changed.length) {
      const staged = (await ask(c.repo, ['write-tree'], env)).trim()
      if (staged !== (await ask(c.repo, ['rev-parse', '--verify', `${c.sha}^{tree}`])).trim()) about.index = staged
    }
    const has = await heldBy(c.repo, about.index || c.sha)
    const marked: string[] = []
    proven = await provenInGit(held, c.admin, given(c.tracked, has), again, marked)
    const linked = new Set(again.links.map((l) => l.at))
    const missing = [...c.tracked].filter(([f, e]) => !e.skip && e.mode !== '160000' && !again.seen.has(f) && !linked.has(f)).map(([f]) => f)
    if (missing.length) about.missing = missing
    const added = changed.length ? [...c.tracked.keys()].filter((f) => !has.has(f)) : []
    if (added.length) about.added = added
    const staged = about.index ? lines(await ask(c.repo, ['diff', '--cached', '--name-only', '--no-renames', '-z'], env)) : []
    const work = [...new Set([...staged, ...missing])].sort().map((f) => (again.seen.has(f) || linked.has(f) ? f : `${f} (deleted)`))
    if (work.length) about.changed = { names: work.slice(0, FEW), more: Math.max(0, work.length - FEW) }
    // Its last commit, and whatever else only this copy kept from git's housekeeping, each under a mark of this removal's own.
    const marks = [[PIN + key, c.sha], ...(about.index ? [[`${PIN + key}-index`, about.index]] : []), ...(c.extras || []).map((s, i) => [`${PIN + key}-log-${i + 1}`, s])]
    await feed(c.repo, ['update-ref', '--stdin'], marks.map(([ref, sha]) => `create ${ref} ${sha}\n`).join(''))
    await writeAbout(held, { ...about, done: true })
    gone = { key, sha: c.sha, branch: c.branch, bytes: freed(again, proven), held: heldFrom(held, again, proven, about.changed) }
    if (!gone.held && (marked.length || !(await unmarked(held)))) gone.held = { dir: held, bytes: 0, files: 0, items: [], more: 0 }
    await hooks.between?.('verified', held)
    // Once more, now that nothing can change in the folder: a task may have been started in it meanwhile.
    const now = hooks.hold() ?? still()
    if (now) {
      await unpin(c.repo, key)
      return await putBack(now)
    }
    if (!hooks.journal({ ...j, step: 'emptying' }, gone)) return await putBack('Nothing can be written to disk.', true)
    c.tree = again
  } catch (e) {
    return await putBack(`It could not be checked: ${(e as Error).message}`, true)
  }
  // Removed. What follows only frees space; whatever stops it, nothing is lost and the next start goes on with it.
  await hooks.between?.('noted', held)
  try {
    await empty(j, c.tree, c.tracked, proven, about.missing, hooks)
    if (!gone.held && (await bare(held))) {
      await fs.promises.rmdir(held)
      await clearPlace(held)
    }
  } catch (e) {
    return { ok: false, why: `Its files are set aside at ${held}, but not all of its space could be freed: ${(e as Error).message}`, stop: true }
  }
  await hooks.between?.('deleted', held)
  hooks.journal(null)
  return { ok: true, ...gone }
}

/** Lets go of the marks of one removal. */
export async function unpin(repo: string, key: string): Promise<void> {
  if (!/^[0-9a-f]{10}$/.test(key)) return
  const refs = (await git(repo, ['for-each-ref', '--format=%(refname) %(objectname)', `${PIN}${key}*`])).out.split('\n').filter(Boolean)
  if (refs.length) await feed(repo, ['update-ref', '--stdin'], refs.map((l) => `delete ${l}\n`).join('')).catch(() => undefined)
}

// ───────────── back ─────────────

export type Back =
  /** `files`: what was set aside is back too, was not there any more, or there was nothing. */
  | { ok: true; path: string; branch: string; files: 'back' | 'gone' | 'none' }
  | { ok: false; error: string; /** The branch does not hold the removed commit now, but the commit itself is there. */ moved?: boolean; /** Where the files are meanwhile. */ at?: string }

export interface ToBring { path: string; repo: string; branch: string; sha: string; key?: string; held?: HeldFiles; /** When it was removed. */ at?: number }

/** On the disk, not only on its way there. */
async function flush(at: string): Promise<void> {
  const h = await fs.promises.open(at, 'r+')
  await h.sync().finally(() => h.close())
}

const pointer = async (at: string): Promise<string | null> => {
  const dot = path.join(at, '.git')
  const st = await fs.promises.lstat(dot).catch(() => null)
  if (!st?.isFile()) return null
  const to = /^gitdir: (.+?)\s*$/.exec(await fs.promises.readFile(dot, 'utf8'))?.[1]
  return to ? path.resolve(at, to) : null
}

/** A scanner may hold a new file for a moment. Twelve tries take three seconds: for a whole folder, right after its program was ended. */
async function patiently(f: () => Promise<void>, tries = 5): Promise<void> {
  for (let k = 0; ; k++) {
    try {
      return await f()
    } catch (e) {
      if (k >= tries || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code || '')) throw e
      await new Promise((r) => setTimeout(r, 40 * (k + 1)))
    }
  }
}

/** Where git writes them first, inside the copy. What is in here is never anything but that. */
export const WRITING = '.ensemble-bringing-back'

/**
 * Puts one file that git has written in its place: whole and on the disk first, then by its name alone. Whenever the
 * computer stops, a file is there as git has it, or it is not there. One that is there is never written over.
 */
async function place(at: string, f: string): Promise<void> {
  const from = path.join(at, WRITING, f)
  const to = path.join(at, f)
  if (!(await fs.promises.lstat(from)).isSymbolicLink()) await flush(from)
  await patiently(async () => {
    if (!(await fs.promises.lstat(to).catch(() => null))) await fs.promises.rename(from, to)
  })
}

/**
 * Git's list of the copy's files, until all of them are back. It has a name of its own, so a lock on it that is lying
 * there was left by this and by nothing else, and git's own list appears only when the copy is whole.
 */
const LIST = 'ensemble-index'

/**
 * Clears a lock that a git of ours left when it was ended. Never one of anybody else's, which has another name, and never
 * under a git that outlived the app and is still at work.
 */
async function unlock(admin: string): Promise<void> {
  const lock = path.join(admin, `${LIST}.lock`)
  for (let k = 0; await there(lock); k++) {
    // Windows lets nobody delete a file that git has open: there the try is the question. Elsewhere it is asked first.
    if (!(await heldOpen(admin)) && (await fs.promises.unlink(lock).then(() => true, () => false))) return
    if (k >= 6) throw new Error('git is still at work in it. Try again when it has finished.')
    await new Promise((r) => setTimeout(r, 400))
  }
}

/**
 * Makes that list. False: the copy is whole already. One that is there from before is made again, in one step: after a
 * power cut it can be rubbish, and nothing is in it that is not known from elsewhere.
 */
async function listing(at: string, admin: string, repo: string, key: string, about: About | null): Promise<boolean> {
  const mine = path.join(admin, LIST)
  await unlock(admin)
  if (!(await there(mine)) && (await there(path.join(admin, 'index')))) return false
  await ask(at, ['read-tree', about?.index || (await stagedIn(repo, key)) || 'HEAD'], { GIT_INDEX_FILE: mine })
  return true
}

/** How long a git that outlived the app gets to finish what it was writing. */
const OUTLIVED = 10_000

/**
 * Takes away what git had written when bringing back was cut off. That git may outlive the app and still be writing
 * (Windows cannot say who has a folder open): it is over when the folder is gone and stays gone. Only `aside` is
 * touched, and nothing in it is anything but what git wrote.
 */
async function clearWritten(aside: string): Promise<void> {
  const end = Date.now() + OUTLIVED
  while (await there(aside)) {
    if (await heldOpen(aside)) {
      if (Date.now() > end) throw new Error('git is still at work in it. Try again when it has finished.')
    } else {
      try {
        await deleteTree(aside)
      } catch (e) {
        // Something came while it was being emptied, or went by itself.
        if (Date.now() > end || !['ENOTEMPTY', 'ENOENT'].includes((e as NodeJS.ErrnoException).code || '')) throw e
      }
    }
    await new Promise((r) => setTimeout(r, 250))
  }
}

/** Writes the files git has into a folder that has the others. A file that is there is never written over. `begun`: the list was made just now. */
async function fill(at: string, repo: string, key: string, about: About | null, begun = false, between?: MoveHooks['between']): Promise<void> {
  const admin = await pointer(at)
  if (!admin) throw new Error('git does not know the folder')
  const env = { GIT_INDEX_FILE: path.join(admin, LIST) }
  if (!begun && !(await listing(at, admin, repo, key, about))) return
  const tracked = await listedByGit(at, env)
  const gone = new Set(about?.missing || [])
  const need: string[] = []
  let n = 0
  for (const [f, e] of tracked) {
    if (++n % 500 === 0) await breathe()
    if (e.mode !== '160000' && !gone.has(f) && !(await fs.promises.lstat(path.join(at, f)).catch(() => null))) need.push(f)
  }
  const aside = path.join(at, WRITING)
  // From a time before that was cut off.
  await clearWritten(aside)
  if (need.length) {
    await feed(at, ['checkout-index', '-z', '--stdin', `--prefix=${WRITING}/`], need.join('\0') + '\0', env)
    await between?.('written', at)
    // Its folders, the upper ones first, and never through a link that has a folder's place.
    const real = new Set(['.'])
    for (const d of [...foldersOf(need)].sort((a, b) => a.length - b.length)) {
      if (!real.has(path.posix.dirname(d))) continue
      await fs.promises.mkdir(path.join(at, d)).catch(() => undefined)
      const st = await fs.promises.lstat(path.join(at, d)).catch(() => null)
      if (st?.isDirectory() && !st.isSymbolicLink()) real.add(d)
    }
    const odd = need.find((f) => !real.has(path.posix.dirname(f)))
    if (odd) throw new Error(`something else is in the place of the folder of ${odd}`)
    // Three at a time: more get in each other's way in one folder, and the app's other file work has to wait behind them.
    for (let i = 0; i < need.length; i += 3) {
      await Promise.all(need.slice(i, i + 3).map((f) => place(at, f)))
      if (i === 0) await between?.('placing', at)
    }
    await deleteTree(aside)
  }
  const told: string[] = []
  for (const f of about?.added || []) if (await fs.promises.lstat(path.join(at, f)).catch(() => null)) told.push(f)
  // Only what git is told of them: the files themselves are back already.
  if (told.length) await feed(at, ['--literal-pathspecs', 'add', '-f', '-N', '--pathspec-from-file=-', '--pathspec-file-nul'], told.join('\0') + '\0', env).catch(() => undefined)
  await git(at, ['update-index', '-q', '--refresh'], env)
  await patiently(() => flush(env.GIT_INDEX_FILE))
  await patiently(() => fs.promises.rename(env.GIT_INDEX_FILE, path.join(admin, 'index')))
}

/**
 * Takes back what bringing back had begun, while the set-aside folder is still in its place, or when there is none.
 * `over`: the git that made the folder has ended.
 */
async function undoReturn(j: Journal, over = false): Promise<void> {
  // Git was ended while it made the folder, and its own lock is left on it. The place was free when this began, so a lock
  // with that reason is from then; one with any other is somebody's. A git that outlived the app is through in a moment.
  const cut = async (): Promise<boolean> => !!(await halfMade(j.repo, j.path)) || (await onList(j.repo, j.path))?.locked === MAKING
  let left = await cut()
  for (let k = 0; left && !over && k < 6; k++) {
    await new Promise((r) => setTimeout(r, 500))
    left = await cut()
  }
  if (j.held) await fs.promises.unlink(path.join(j.held, '.git')).catch(() => undefined)
  const inside = await contents(j.path)
  if (inside && (!inside.length || (inside.length === 1 && inside[0] === '.git'))) {
    await fs.promises.unlink(path.join(j.path, '.git')).catch(() => undefined)
    await fs.promises.rmdir(j.path).catch(() => undefined)
  }
  const half = left ? await halfMade(j.repo, j.path) : null
  if (half) await fs.promises.rm(half, { recursive: true, force: true, maxRetries: 3 })
  else if (left && !fs.existsSync(j.path)) await git(j.repo, ['worktree', 'remove', '--force', '--force', j.path])
  else await forget(j.repo, j.path)
  if (j.made) await git(j.repo, ['update-ref', '-d', `refs/heads/${j.branch}`, j.sha])
}

const branches = async (repo: string): Promise<string[]> => (await ask(repo, ['for-each-ref', '--format=%(refname)', 'refs/heads/'])).split('\n').map((l) => l.trim().slice(11)).filter(Boolean)

/** Git keeps branches as files in folders: a name that is one of them can be no folder for others, whatever its case on some disks. */
function inTheWay(has: string, wanted: string): boolean {
  const [a, b] = [has.toLowerCase(), wanted.toLowerCase()]
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

/** A name for a branch that git will have: its own, one like it beside it, or one outside the folder it was in when that is taken. */
function freeName(own: string, taken: string[], refused: string[]): string {
  const outside = refused.length > 1 || taken.some((x) => own.toLowerCase().startsWith(`${x.toLowerCase()}/`))
  const like = outside ? `restored-${own.replace(/\//g, '-')}` : `${own}-restored`
  let name = own
  for (let n = 1; refused.includes(name) || taken.some((x) => inTheWay(x, name)); n++) name = `${like}${n > 1 ? `-${n}` : ''}`
  return name
}

/**
 * Makes the folder again with exactly the commit it had, and with the files that were set aside where they were. `anew`:
 * on a new branch, when its own has moved on, is in use or cannot be made again. The place of another folder is never
 * taken. `refused`: names git would not have.
 */
export async function bringBack(r: ToBring, anew = false, hooks: Partial<Pick<MoveHooks, 'journal' | 'between'>> = {}, refused: string[] = []): Promise<Back> {
  if (!(await there(r.repo))) {
    const at = r.held && !r.held.goneAt && (await there(r.held.dir)) ? r.held.dir : undefined
    return { ok: false, at, error: `The project folder ${r.repo} is not there. If it has another name or place now, put it back for a moment and try again.${at ? ` The files that were set aside are at ${at}, and stay there until then.` : ''}` }
  }
  const wanted = r.held && !r.held.goneAt && HELD.test(r.held.dir) ? r.held.dir : null
  if (wanted && !(await there(path.dirname(path.dirname(path.dirname(wanted)))))) return { ok: false, error: `The drive or folder ${path.dirname(path.dirname(path.dirname(wanted)))}, where its files are set aside, is not there now.` }
  const held = wanted && (await there(wanted)) ? wanted : null
  if (held && (await there(path.join(held, '.git')))) return { ok: false, error: 'It is still being put away. Try again in a few minutes.' }
  // An entry that git never finished, left by an Ensemble that could not take it off, is no folder of anybody: git makes the
  // folder before it gets that far.
  const half = fs.existsSync(r.path) ? null : await halfMade(r.repo, r.path)
  if (half) await fs.promises.rm(half, { recursive: true, force: true, maxRetries: 3 })
  // Still on git's list without a folder (a clean-up that was cut off): the branch counts as checked out there until it
  // is off. A folder somebody made there since, and which is only away now, is theirs: with its entry would go the only
  // list of what they have staged.
  if (!fs.existsSync(r.path) && (await onList(r.repo, r.path))?.branch === r.branch) {
    const since = await listedSince(r.repo, r.path)
    if (since !== null && since < (r.at ?? 0)) await forget(r.repo, r.path)
  }
  let at = r.path
  // Not in the place of a folder that is only away for now either: git still has that one on its list.
  for (let n = 2; fs.existsSync(at) || (await onList(r.repo, at)); n++) at = `${r.path}-${n}`
  const has = (await git(r.repo, ['cat-file', '-e', `${r.sha}^{commit}`])).code === 0
  if (!has) return { ok: false, at: held ?? undefined, error: `Its last commit, ${r.sha.slice(0, 10)}, is not in the project any more.${held ? ` Its other files are at ${held}, and are not deleted while it is missing.` : ''}` }
  let tip: string | null
  let branch = r.branch
  try {
    tip = await tipOf(r.repo, r.branch)
    if (anew) branch = freeName(r.branch, await branches(r.repo), refused)
  } catch (e) {
    return { ok: false, error: `Its branch could not be read, so nothing was made: ${(e as Error).message}` }
  }
  if (!anew && tip && tip !== r.sha) return { ok: false, moved: true, error: `The branch ${r.branch} has moved on since. It holds ${tip.slice(0, 10)} now, and the copy had ${r.sha.slice(0, 10)}.` }
  const old = !!tip && !anew
  const j: Journal = { step: 'returning', key: r.key || '', path: at, held: held || '', repo: r.repo, branch, sha: r.sha, made: !old }
  if (hooks.journal && !hooks.journal(j)) return { ok: false, error: 'Nothing can be written to disk.' }
  const none = async (said: { error: string; moved?: boolean }): Promise<Back> => {
    await undoReturn(j, true)
    hooks.journal?.(null)
    return { ok: false, ...said }
  }
  // The folder is made without its files: what was set aside goes in first, and git then adds only what is not there.
  const made = await git(r.repo, ['worktree', 'add', '--no-checkout', ...(old ? [at, branch] : ['-b', branch, at, r.sha])])
  if (made.code !== 0) {
    const why = made.err.trim().split('\n').pop() || ''
    // A branch that was not made by this must not be taken away by it.
    j.made = false
    if (/already (?:used|checked out)/.test(why)) return none({ moved: true, error: `The branch ${r.branch} is open in another folder now.` })
    if (!old && /cannot lock ref|cannot create 'refs|a branch named|unable to create .*refs/i.test(made.err)) {
      if (anew && refused.length < 4) {
        await none({ error: why })
        return bringBack(r, anew, hooks, [...refused, branch])
      }
      const other = (await branches(r.repo).catch(() => [])).find((x) => inTheWay(x, branch))
      return none({ moved: true, error: other ? `The branch ${other} was made since, and git cannot have ${branch} beside it.` : `Git could not make the branch ${branch} again: ${/^fatal: (.+)$/m.exec(made.err)?.[1] || why}` })
    }
    return none({ error: why || 'Git could not make the folder.' })
  }
  try {
    await hooks.between?.('added', at)
    const about = held ? await readAbout(held) : null
    const admin = await pointer(at)
    if (!admin) throw new Error('git did not make the folder')
    // Begun before anything is in the folder, so from here on it can be told from one that is whole.
    await listing(at, admin, r.repo, j.key, about)
    if (held) {
      await fs.promises.copyFile(path.join(at, '.git'), path.join(held, '.git'), fs.constants.COPYFILE_EXCL)
      await fs.promises.unlink(path.join(at, '.git'))
      await fs.promises.rmdir(at)
      await hooks.between?.('cleared', at)
      const no = await sideStep(held, at, () => null)
      if (no) return await none({ error: `A program has something open in ${held}, where its files are set aside.` })
      await hooks.between?.('returned', at)
    }
    await fill(at, r.repo, j.key, about, true, hooks.between)
    await hooks.between?.('filled', at)
  } catch (e) {
    if (held && (await there(held))) return none({ error: `It could not be brought back: ${(e as Error).message}` })
    // The files are in their place already. The journal stays, and the rest is tried again.
    return { ok: false, error: `The folder is at ${at}, but not all of it could be written: ${(e as Error).message}` }
  }
  const got = (await git(at, ['rev-parse', 'HEAD'])).out.trim()
  // The journal is for the caller to close, together with what it writes down about this.
  if (held && !hooks.journal) await clearPlace(held)
  return got === r.sha ? { ok: true, path: at, branch, files: held ? 'back' : wanted ? 'gone' : 'none' } : { ok: false, error: `The folder at ${at} holds ${got.slice(0, 10)}, not the removed commit.` }
}

// ───────────── gone for good ─────────────

/**
 * Deletes what was set aside for one copy, after 30 days or when the person says so. It gets another name first, so a
 * folder that is half deleted can never be brought back as if it were whole. Null, or why it is still there.
 */
export async function dropHeld(held: string, hooks: Pick<MoveHooks, 'between'> & { stop?(): boolean } = {}): Promise<{ why: string; begun: boolean } | null> {
  if (!HELD.test(held)) return { why: 'It is not a folder that was set aside.', begun: false }
  const from = path.dirname(held)
  const to = `${from}.gone`
  if (await there(from)) {
    const st = await fs.promises.lstat(from)
    if (!st.isDirectory() || st.isSymbolicLink() || (await there(to))) return { why: `${from} is not what was set aside.`, begun: false }
    if (await heldOpen(from)) return { why: `A program has something open in ${held}.`, begun: false }
    const no = await sideStep(from, to, () => null).catch((e: Error) => ({ said: e.message }))
    if (no) return { why: 'said' in no ? `${from} could not be moved: ${no.said}` : `A program has something open in ${held}.`, begun: false }
  }
  if (!(await there(to))) return null
  await hooks.between?.('dropping', to)
  try {
    const links = (await look(to, hooks.stop)).links
    const targets: [string, string[] | null][] = []
    for (const l of links.slice(0, 2000)) if (l.target && !targets.some(([t]) => t === l.target)) targets.push([l.target, await contents(l.target)])
    await deleteTree(to, hooks.stop)
    for (const [t, was] of targets) {
      const k = finish(path.resolve(t))
      if (!was?.length || within(k, finish(to)) || within(k, finish(from)) || within(finish(to), k)) continue
      const is = new Set(await contents(t))
      if (was.some((x) => !is.has(x))) return { why: `The folder ${t}, which it linked to, lost something meanwhile.`, begun: true }
    }
  } catch (e) {
    return { why: `Not all of ${to} could be deleted: ${(e as Error).message}`, begun: true }
  }
  await hooks.between?.('dropped', to)
  return null
}

// ───────────── after a crash ─────────────

export interface Recovered {
  /** Still open, in words. The journal stays. */
  open?: string
  /** The removal is finished: what is left of the copy, or nothing. */
  gone?: { bytes: number; held?: HeldFiles }
  /** Bringing back is finished. */
  back?: { path: string; branch: string }
  /** The deletion could not begin: what was set aside is still whole. */
  whole?: string
}

/**
 * Puts right what the app was closed in the middle of. A copy that was only moved goes back where it was; one that was
 * removed already is finished; one on its way back is finished or taken back to where it was set aside.
 */
export async function recoverStep(j: Journal, stop?: () => boolean, again = false): Promise<Recovered> {
  if (j.step === 'returning' && !j.held) return returnBare(j)
  if (!HELD.test(j.held)) return {}
  const base = path.dirname(path.dirname(path.dirname(j.held)))
  let listed = ''
  try {
    if (!(await there(base)) || !(await there(path.dirname(j.path)))) return { open: `The drive or folder ${(await there(base)) ? path.dirname(j.path) : base} is not there now. A work copy set aside on it is put right when it is back.` }
    if (j.step === 'dropping') {
      const no = await dropHeld(j.held, { stop })
      return !no ? {} : no.begun ? { open: no.why } : { whole: no.why }
    }
    const lies = await there(j.held)
    if (j.step === 'moving') {
      if (lies) {
        if (await there(j.path)) return { open: `A work copy was set aside at ${j.held}, and another folder is in its place.` }
        await patiently(() => fs.promises.rename(j.held, j.path), 12)
      }
      await unpin(j.repo, j.key)
      await clearPlace(j.held)
      return {}
    }
    if (j.step === 'returning') {
      if (lies) {
        await undoReturn(j)
        return {}
      }
      if (!(await there(j.path))) return { open: `The files of a work copy were on their way from ${j.held} to ${j.path}, and are at neither place now.` }
      await fill(j.path, j.repo, j.key, await readAbout(j.held))
      return { back: { path: j.path, branch: j.branch } }
    }
    if (!lies) {
      await forget(j.repo, j.path)
      await clearPlace(j.held)
      return { gone: { bytes: 0 } }
    }
    const about = await readAbout(j.held)
    const admin = await pointer(j.held)
    let bytes = 0
    if (admin && (await there(path.join(admin, 'HEAD')))) {
      listed = admin
      const env = { GIT_DIR: admin, GIT_WORK_TREE: j.held }
      const tracked = await listedByGit(j.held, env)
      const tree = await look(j.held, undefined, tracked)
      const proven = await provenInGit(j.held, admin, given(tracked, await heldBy(j.repo, about?.index || (await stagedIn(j.repo, j.key)) || j.sha)), tree)
      bytes = freed(tree, proven)
      await empty(j, tree, tracked, proven, about?.missing, {})
    } else {
      await forget(j.repo, j.path)
      if (j.discard) await git(j.repo, ['update-ref', '-d', `refs/heads/${j.branch}`, j.sha])
      await fs.promises.unlink(path.join(j.held, '.git')).catch(() => undefined)
    }
    // Its note is needed as long as it says something no file does.
    if (!about?.changed && !about?.added && (await bare(j.held))) {
      await fs.promises.rmdir(j.held)
      await clearPlace(j.held)
      return { gone: { bytes } }
    }
    return { gone: { bytes, held: heldFrom(j.held, await look(j.held, undefined, new Map()), [], about?.changed) ?? { dir: j.held, bytes: 0, files: 0, items: [], more: 0 } } }
  } catch (e) {
    // A git that outlived the app may be taking the copy off its list at this very moment, which is what is left to do
    // here too. Once that is through, what remains is looked at anew.
    if (listed && !again) {
      for (let k = 0; k < 8 && (await there(listed)); k++) await new Promise((r) => setTimeout(r, 250))
      if (!(await there(listed))) return recoverStep(j, stop, true)
    }
    return { open: `A work copy at ${j.step === 'returning' && !(await there(j.held)) ? j.path : j.held} could not be put right: ${(e as Error).message}` }
  }
}

/** The same for a copy that had nothing set aside: it is finished, or taken back while nothing but git's own file is in it. */
async function returnBare(j: Journal): Promise<Recovered> {
  try {
    if (!(await there(path.dirname(j.path)))) return { open: `The drive or folder ${path.dirname(j.path)} is not there now. A work copy that was coming back on it is put right when it is back.` }
    const admin = await pointer(j.path)
    if (!admin || !((await there(path.join(admin, LIST))) || (await there(path.join(admin, 'index'))))) {
      await undoReturn(j)
      return {}
    }
    await fill(j.path, j.repo, j.key, null)
    return { back: { path: j.path, branch: j.branch } }
  } catch (e) {
    return { open: `The work copy at ${j.path} is not whole yet: ${(e as Error).message}` }
  }
}

export interface Stray { journal: Journal; at: number; discarded?: boolean }

/**
 * Folders this very Ensemble set aside that its list does not know (its data was lost). Each says itself what it is.
 * `known`: keys that are in the list or under way.
 */
export async function strays(holds: string[], owner: string, known: Set<string>): Promise<Stray[]> {
  const out: Stray[] = []
  for (const hold of new Set(holds)) {
    for (const key of await fs.promises.readdir(hold).catch(() => [] as string[])) {
      if (!/^[0-9a-f]{10}$/.test(key) || known.has(key)) continue
      const dir = path.join(hold, key)
      const a = await readAbout(path.join(dir, '_'))
      if (!a || a.key !== key || a.owner !== owner) continue
      const held = path.join(dir, path.basename(a.path))
      // Another window of the same app may be in the middle of it: only what has been lying there for a while.
      if (Date.now() - (await fs.promises.stat(dir)).mtimeMs < 10 * 60_000) continue
      out.push({ journal: { step: a.done ? 'emptying' : 'moving', key, path: a.path, held, repo: a.repo, branch: a.branch, sha: a.sha, discard: a.discarded }, at: a.at, discarded: a.discarded })
    }
  }
  return out
}
