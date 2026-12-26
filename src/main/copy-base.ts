import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// What the clean-up of old work copies is built on: asking git, comparing folders, walking and deleting without ever
// going through a link. Nothing here decides anything.

export const win = process.platform === 'win32'

// ───────────── git, with nothing of the caller's environment and no writes ─────────────

export interface Ran { code: number; out: string; err: string }

/** The app may itself have been started from a git hook: its GIT_DIR or index must never be used for someone else's folder. */
export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C', ...extra }
}

/** Starting a program holds the app up for a few milliseconds on Windows. Several in one go add up: one start per turn. */
let line: Promise<void> = Promise.resolve()
export const myTurn = (): Promise<void> => (line = line.then(breathe))

export async function git(cwd: string, args: string[], extra?: Record<string, string>): Promise<Ran> {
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
export async function ask(cwd: string, args: string[], extra?: Record<string, string>): Promise<string> {
  const r = await git(cwd, args, extra)
  if (r.code !== 0) throw new Error(`git ${args.find((a) => !a.startsWith('-')) || ''}: ${r.err.trim().split('\n').pop() || `ended with ${r.code}`}`)
  return r.out
}

/** The commit a branch holds, or null when there is no such branch. A question git could not answer is an error, not a missing branch. */
export async function tipOf(cwd: string, branch: string): Promise<string | null> {
  const ref = `refs/heads/${branch}`
  // Every branch at or below that name; a line that is not exactly it belongs to another one.
  const line = (await ask(cwd, ['for-each-ref', '--format=%(refname) %(objectname)', ref])).split('\n').find((l) => l.startsWith(`${ref} `))
  return line ? line.slice(ref.length + 1).trim() : null
}

// ───────────── folders ─────────────

export const finish = (at: string): string => {
  const t = at.replace(/[\\/]+$/, '')
  return win ? t.toLowerCase() : t
}

/** The names this computer answers to on the network. */
let names: Set<string> | null = null
function here(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '')
  if (/^127\.\d+\.\d+\.\d+$/.test(h)) return true
  if (!names) {
    const me = os.hostname().toLowerCase()
    names = new Set(['localhost', '.', '--1.ipv6-literal.net', me, ...Object.values(os.networkInterfaces()).flatMap((l) => (l || []).map((x) => (x.family === 'IPv4' ? x.address : `${x.address.replace(/%.*/, '').replace(/:/g, '-')}.ipv6-literal.net`).toLowerCase()))])
  }
  return names.has(h) || h.split('.')[0] === os.hostname().toLowerCase()
}

/** Folders this computer shares, by share name. Read once, when a path first needs it. */
let shares: Map<string, string> | null = null
const UNC = /^\\\\([^\\]+)\\([^\\]+)(\\.*)?$/

async function readShares(): Promise<void> {
  if (shares || !win) return
  await myTurn()
  const text = await new Promise<string>((done) => execFile('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Shares'], { windowsHide: true, timeout: 10_000 }, (_e, out) => done(String(out || ''))))
  shares = new Map()
  for (const m of text.matchAll(/^\s+(.+?)\s+REG_MULTI_SZ\s.*?(?:^|\\0|\s)Path=(.+?)(?:\\0|\r?$)/gm)) shares.set(m[1].toLowerCase(), m[2])
}

/** Windows' long form of a local path (\\?\C:\x) is that path, and so is this computer's own name for it (\\localhost\C$\x). */
export function plain(p: string): string {
  if (!win) return p
  const s = p.replace(/^[\\/]{2}[?.][\\/](?=[a-z]:)/i, '').replace(/^[\\/]{2}[?.][\\/]UNC[\\/]/i, '\\\\')
  if (!/^[\\/]{2}/.test(s)) return s
  const u = UNC.exec(s.replace(/\//g, '\\'))
  if (!u || !here(u[1])) return s
  const root = /^[a-z]\$$/i.test(u[2]) ? `${u[2][0]}:` : shares?.get(u[2].toLowerCase())?.replace(/\\$/, '')
  return root ? `${root}${u[3] || '\\'}` : s
}

/** On this computer, under a shared name that does not say which folder it is. */
export function unplaced(p: string): boolean {
  const u = win ? UNC.exec(plain(p).replace(/\//g, '\\')) : null
  return !!u && here(u[1])
}

/** Two spellings of one folder compare equal. */
export function folderKey(p: string): string {
  const at = path.resolve(plain(p))
  try {
    const real = fs.realpathSync.native(at)
    // A drive letter may stand for a shared folder of this same computer.
    const local = plain(real)
    return finish(local === real ? real : fs.realpathSync.native(local))
  } catch {
    // Gone: compared as written.
    return finish(at)
  }
}

/** Folder keys already worked out. A folder's real place hardly ever changes; what decides a removal asks again. */
const keys = new Map<string, { key: string; at: number }>()
const KEY_MS = 10 * 60_000
const KEY_FRESH_MS = 30_000

export function keyOf(p: string): string {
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
  if (!shares && list.some(unplaced)) await readShares()
  let next = 0
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < list.length) {
      const p = list[next++]
      const at = path.resolve(plain(p))
      let real = await fs.promises.realpath(at).catch(() => at)
      if (plain(real) !== real) real = await fs.promises.realpath(plain(real)).catch(() => plain(real))
      keys.set(p, { key: finish(real), at: Date.now() })
    }
  }))
}

export const within = (child: string, parent: string): boolean => child === parent || child.startsWith(parent + path.sep)

export function insideOf(child: string, parent: string): boolean {
  return within(folderKey(child), folderKey(parent))
}

export const network = (p: string): boolean => /^[\\/]{2}/.test(plain(p))
export const there = (p: string): Promise<boolean> => fs.promises.access(p).then(() => true, () => false)

export const lines = (s: string): string[] => s.split('\0').filter(Boolean)

/** Uncommitted paths out of `git status -z`. What git ignores is found by the walk, which sees every file. */
export function readStatus(out: string): string[] {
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

export const STATUS = ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none', '--no-renames']

/** Paths that are only a link to a shared node_modules, which holds nothing of this copy's own. */
export function linkedModules(root: string, rel: string): boolean {
  if (path.posix.basename(rel.replace(/\/$/, '')) !== 'node_modules') return false
  try {
    return fs.lstatSync(path.join(root, rel.replace(/\/$/, ''))).isSymbolicLink()
  } catch {
    return false
  }
}

/**
 * Reads every tracked file again and compares it with the commit. The ordinary answer trusts sizes and times kept in
 * the index, and leaves out files git was told to skip; a fresh index in a temp folder can do neither.
 */
export async function reread(cwd: string, tree: string, admin: string): Promise<string[]> {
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

/** What git's list for a copy holds: every path with its version. Paths git was told to look away from are flagged. */
export async function listedByGit(cwd: string, env?: Record<string, string>, each?: (path: string, flag: string, mode: string) => void): Promise<Tracked> {
  const out: Tracked = new Map()
  const all = lines(await ask(cwd, ['ls-files', '-v', '-s', '-z'], env))
  for (let i = 0; i < all.length; i++) {
    if (i % 2000 === 1999) await breathe()
    const m = /^(\S) (\d+) (\S+) \d+\t(.+)$/s.exec(all[i])
    if (!m) continue
    out.set(m[4], { mode: m[2], oid: m[3], ...(/^s$/i.test(m[1]) ? { skip: true } : {}) })
    each?.(m[4], m[1], m[2])
  }
  return out
}

/** What git has for one path of a copy. `skip`: git was told not to expect the file. */
export interface Entry { mode: string; oid: string; skip?: boolean }
export type Tracked = Map<string, Entry>

/** A file as it lies there. */
export interface Seen { size: number; mtimeMs: number; nlink: number; mode: number; bytes: number }

export interface Tree {
  bytes: number
  files: number
  /** The newest change to any file or folder. */
  newest: number
  /** Changes when any file is added, removed, resized or rewritten. */
  mark: string
  links: { at: string; target: string | null }[]
  /** What git does not have, by the topmost folder (or file) that holds nothing of git's. */
  items: Map<string, { bytes: number; files: number; /** The first few files, when there are only a few. */ names: string[] }>
  /** The files git has a version of. */
  seen: Map<string, Seen>
  /** Another repository's .git inside. */
  nested: string[]
  /** A folder that is not what it seems (a mounted drive, a cloud placeholder). */
  odd: string | null
}

/** Every folder that holds something git has. */
export function foldersOf(tracked: Iterable<string>): Set<string> {
  const out = new Set<string>()
  for (const f of tracked) for (let d = path.posix.dirname(f); d !== '.' && !out.has(d); d = path.posix.dirname(d)) out.add(d)
  return out
}

/** Walks a folder without entering a single link. Reading only. `tracked`: the files git has; everything else is counted under `items`. `each`: is shown every entry. */
export async function look(root: string, stop?: () => boolean, tracked?: Tracked, each?: (rel: string, st: fs.Stats) => void): Promise<Tree> {
  const t: Tree = { bytes: 0, files: 0, newest: 0, mark: '', links: [], items: new Map(), seen: new Map(), nested: [], odd: null }
  const dirs = foldersOf(tracked?.keys() || [])
  // Order does not matter to the mark: entries are read side by side.
  const sum = Buffer.alloc(16)
  const count = (item: string, bytes: number, file?: string): void => {
    const have = t.items.get(item) ?? { bytes: 0, files: 0, names: [] }
    t.items.set(item, have)
    have.bytes += bytes
    if (!file) return
    have.files++
    if (have.names.length < 3) have.names.push(file)
  }
  const walk = async (dir: string, rel: string, item: string | null): Promise<void> => {
    if (stop?.()) throw new Error('stopped')
    const list = await fs.promises.readdir(dir, { withFileTypes: true })
    if (item) count(item, 0)
    for (let i = 0; i < list.length; i += 48) {
      const down: [string, string][] = []
      await Promise.all(list.slice(i, i + 48).map(async (d) => {
        const at = path.join(dir, d.name)
        const r = rel ? `${rel}/${d.name}` : d.name
        const st = await fs.promises.lstat(at)
        each?.(r, st)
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
        const bytes = st.nlink > 1 ? 0 : st.blocks ? st.blocks * 512 : st.size
        t.bytes += bytes
        if (!tracked || r === '.git') return
        if (tracked.has(r)) t.seen.set(r, { size: st.size, mtimeMs: st.mtimeMs, nlink: st.nlink, mode: st.mode, bytes })
        else count(item ?? r, bytes, r)
      }))
      for (const [at, r] of down) await walk(at, r, item ?? (tracked && !dirs.has(r) ? r : null))
    }
  }
  await walk(root, '', null)
  // Read side by side, so they come in any order.
  for (const x of t.items.values()) x.names.sort()
  t.mark = `${t.files}:${sum.toString('hex')}`
  return t
}

/** One listing by the system, or an error: half a listing is never taken for a whole one. */
async function listed(args: string): Promise<string[]> {
  await myTurn()
  return new Promise((resolve, reject) => {
    execFile('cmd.exe', ['/d', '/u', '/v:off', '/c', `dir ${args}`], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000, maxBuffer: 256 * 1024 * 1024, encoding: 'utf16le' }, (err, text, said) => {
      if (err || String(said || '').trim()) reject(new Error('the files could not be listed'))
      else resolve(String(text || '').split(/\r?\n/))
    })
  })
}

/** Which of these folders are there as real folders, reached without going through a link. The shortest come first. */
export async function realFolders(root: string, dirs: Iterable<string>): Promise<string[]> {
  const out: string[] = []
  const good = new Set(['.'])
  for (const d of [...dirs].sort((a, b) => a.length - b.length)) {
    if (!good.has(path.posix.dirname(d))) continue
    const st = await fs.promises.lstat(path.join(root, d)).catch(() => null)
    if (!st?.isDirectory() || st.isSymbolicLink()) continue
    good.add(d)
    out.push(d)
  }
  return out
}

/**
 * The files and folders in `dirs` that are nothing but their content: not hidden, not a system file, and without a note
 * of the kind Windows keeps beside a file (a named stream), none of which git has. Whatever the listing does not show
 * plainly is left out of the answer. One folder at a time is listed, never what is below it, so no link is entered.
 */
export async function ordinary(root: string, dirs: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (!win) return out
  const full = (rel: string): string => `\\\\?\\${path.join(path.resolve(root), rel)}`
  const jobs: string[][] = []
  let length = Infinity
  for (const d of dirs) {
    // A command line holds 8191 characters; half of that is an answer that is quickly read.
    if (/["%\r\n]/.test(full(d))) continue
    const n = full(d).length + 3
    if (length + n > 3500) {
      jobs.push([])
      length = 0
    }
    jobs[jobs.length - 1].push(d)
    length += n
  }
  let next = 0
  const work = async (): Promise<void> => {
    while (next < jobs.length) {
      const job = jobs[next++]
      const args = job.map((d) => `"${full(d)}"`).join(' ')
      const [all, open] = await Promise.all([listed(`/r /a:-l ${args}`), listed(`/a:-l-h-s ${args}`)]).catch(() => [null, null])
      if (!all || !open) continue
      const has = new Map<string, Set<string>>()
      for (const d of job) has.set(d, new Set([...(await fs.promises.readdir(path.join(root, d)).catch(() => [] as string[])), '.']))
      const heads = job.map(full)
      const read = async (lines: string[], entry: (dir: string, name: string) => void, note: (dir: string, name: string) => void): Promise<void> => {
        let k = -1
        let n = 0
        for (const l of lines) {
          if (++n % 400 === 0) await breathe()
          if (k + 1 < job.length && l.startsWith(' ') && l.includes(heads[k + 1])) {
            k++
            continue
          }
          if (k < 0 || !l) continue
          const dir = job[k]
          const mine = has.get(dir)!
          const isNote = /:\$DATA$/.test(l)
          const text = isNote ? l.slice(0, l.indexOf(':')) : l
          if (!isNote && l.startsWith(' ')) continue
          // The name is what is left after the date and the size: the longest ending that is a name in this folder.
          for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) {
            const name = text.slice(i + 1)
            if (!mine.has(name)) continue
            ;(isNote ? note : entry)(dir, name)
            break
          }
        }
      }
      const join = (dir: string, name: string): string => (name === '.' ? dir : dir ? `${dir}/${name}` : name)
      const noted = new Set<string>()
      const shown = new Set<string>()
      await read(all, (d, n) => void shown.add(join(d, n)), (d, n) => void noted.add(join(d, n)))
      await breathe()
      await read(open, (d, n) => {
        const r = join(d, n)
        if (shown.has(r)) out.add(r)
      }, () => undefined)
      for (const r of noted) none.add(r)
      await breathe()
    }
  }
  const none = new Set<string>()
  await Promise.all(Array.from({ length: 3 }, work))
  for (const r of none) out.delete(r)
  return out
}

/** A program with something open in the folder. On Windows the rename itself says so; elsewhere open files do not stop one. */
export async function heldOpen(dir: string): Promise<boolean> {
  if (win) return false
  const r = await new Promise<{ out: string; ran: boolean }>((resolve) => {
    execFile('lsof', ['-n', '-P', '-w', '-F', 'n'], { timeout: 30_000, maxBuffer: 64 * 1024 * 1024 }, (err, out) => resolve({ out: String(out || ''), ran: (err as NodeJS.ErrnoException | null)?.code !== 'ENOENT' && !!out }))
  })
  if (!r.ran) throw new Error('open files could not be checked')
  const at = fs.realpathSync.native(dir)
  return r.out.split('\n').some((l) => l === `n${at}` || l.startsWith(`n${at}/`))
}

/** Moves a folder in one step. `still` is asked in the same step, before every try: whatever it says is true when the folder goes. */
export async function sideStep(from: string, to: string, still: () => string | null): Promise<{ blocked: string } | { said: string } | null> {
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

/** Deletes a folder without entering a single link. A link is taken away as an entry; what it points at is not touched. `stop`: the app is closing. */
export async function deleteTree(dir: string, stop?: () => boolean): Promise<void> {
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
    if (stop?.()) throw new Error('stopped')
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
    for (const at of down) await deleteTree(at, stop)
  }
  await fs.promises.rmdir(dir).catch(async (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPERM' && e.code !== 'EACCES' && e.code !== 'EBUSY' && e.code !== 'ENOTEMPTY') throw e
    await fs.promises.chmod(dir, 0o777).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 150))
    await fs.promises.rmdir(dir)
  })
}

export const contents = async (dir: string): Promise<string[] | null> => fs.promises.readdir(dir).then((x) => x.sort(), () => null)
