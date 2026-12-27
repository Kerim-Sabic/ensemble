// What a command with a key left on the disk: every file it wrote in the project, the home folder and its own temporary
// folder is looked through when it is over, its logs also while it runs, and a key in it is blanked in place. Nothing else
// in the file moves, so a log that is still being written, a database or a picture stays whole. Packed files are packed
// again without the key. A file that had the key before is the person's own and stays as it is.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as zlib from 'node:zlib'
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync, inflateSync } from 'node:zlib'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { type Blank, unpack, zipped } from './blank'
import { inGitStore, repairGit, says } from './git'

const fsp = fs.promises
/** A file larger than this is gone through in pieces, and the app does other things between them. */
const PIECE = 1024 * 1024
/** Pieces overlap by more than the longest key takes. */
const LAP = 65_536
const MOST = 1024 * 1024 * 1024
/** So much is looked through after one command. */
const BUDGET = 600 * 1024 * 1024
/** Where the system does not say what was written, so many files are looked at, and no longer than this. */
const WALK_MOST = 60_000
const WALK_MS = 4000

/** `left`: it is in there and could not be taken out. `shut`: nobody can say what is in there. `own`: it was there before. `many`: not looked at. */
export interface Trace { file: string; names: string[]; how: 'blanked' | 'commit' | 'left' | 'shut' | 'own' | 'many'; now?: string }

/** Files that only grow, and may be long by the time a server ends. What a program reads again itself waits for its end. */
const LOG = /\.(?:log|out|err|jsonl|ndjson)(?:\.\d+)?$|[\\/](?:logs?|_logs)[\\/]/i
/** Where people keep a key in the open: looked at before the command begins. */
const SETTINGS = /^\.?(?:env|envrc|npmrc|pypirc|netrc|pgpass)(?:[.\w-]*)$|\.(?:env|ini|cfg|conf|config|properties|toml|ya?ml|json5?|tfvars|pem|key)$/i
/** What people write by hand. One that was there before, outside the project, is not touched: it may be their own list of passwords. */
const PAPERS = /\.(?:txt|md|rtf|docx?|xlsx?|csv|od[ts]|kdbx?|one|pdf|pages|numbers)$/i
/** In a home, programs keep their own things in folders like these. */
const TOOLS = /^(?:\.|AppData[\\/]|Library[\\/])/i
/** Looked at again this long after the end, for what a program left behind still wrote. */
const AFTER_MS = [1000, 4000, 45_000]
/** Folders in a shared temporary folder that belong to the agents' own programs and to other commands with a key. */
const OTHERS = /^(?:claude|codex|gemini|grok|ens-run-)/i
/** What was fetched from elsewhere: thousands of files a program did not write itself. */
const FETCHED = /(?:^|[\\/])(?:node_modules[\\/](?!\.cache)|_cacache[\\/]|\.pnpm-store[\\/]|\.m2[\\/]repository[\\/]|\.gradle[\\/]caches[\\/]|\.nuget[\\/]packages[\\/]|\.cargo[\\/]registry[\\/]|\.cache[\\/]pip[\\/]|go[\\/]pkg[\\/])/

/** Where the sign-ins of the person lie in a home. One that has the key already keeps it. */
const SIGN_INS = ['.npmrc', '.netrc', '_netrc', '.pypirc', '.pgpass', '.git-credentials', '.env', '.aws/credentials', '.docker/config.json', '.config/gh/hosts.yml', '.kube/config']
/** Folders in a home that are large and hold nothing a command of the team writes, and those of the agents' own programs. */
const FAR = /^(?:\.(?:claude|codex|gemini|grok)[^\\/]*|AppData[\\/]Local[\\/](?:Packages|Google|Microsoft|BraveSoftware|Mozilla|Programs|Temp)|AppData[\\/]LocalLow|AppData[\\/]Roaming[\\/](?:Microsoft|Mozilla|Code)|Library[\\/](?:Containers|Group Containers|Mail|Photos|Messages|Application Support[\\/](?:Google|Firefox|Code))|\.cache[\\/](?:google-chrome|mozilla)|OneDrive|Pictures|Music|Videos|Movies)(?:[\\/]|$)/i

export class Traces {
  private readonly seen = new Set<string>()
  /** Beside the project ("../notes.log") and in the temporary folder all programs share. */
  private readonly beside = new Set<string>()
  private watchers: fs.FSWatcher[] = []
  /** The system could not say what was written somewhere: that folder is walked instead. */
  private readonly blind = new Set<string>()
  private readonly done = new Map<string, number>()
  private readonly list: Trace[] = []
  /** They had a key before. */
  private readonly had = new Set<string>()
  private since = 0
  private read = 0
  private close = 0
  private busy: Promise<void> | null = null
  /** The temporary folders all programs share: what lies right in them is nobody's paper. */
  private common = [os.tmpdir()]
  /** The commit the project was at before. */
  private head = ''
  /** The folders of the work: the project's, and the copy of it a task has for itself. */
  private readonly roots: string[]
  /** `skip`: the app's own folder. `shared`: where the shell has its /tmp. */
  constructor(private readonly o: { blank: Blank; root: string; home: string; temp: string; skip?: string; cwd?: string; shared?: Promise<string> }) {
    this.roots = [o.root, ...(o.cwd && !this.under(o.root, o.cwd) ? [o.cwd] : [])]
  }

  async begin(): Promise<void> {
    const [head] = await Promise.all([says(this.o.root, ['rev-parse', '--verify', '-q', 'HEAD']), this.before()])
    this.head = head?.toString().trim() ?? ''
    // Some file systems keep whole seconds only.
    this.since = Math.floor(Date.now() / 1000) * 1000 - 1000
    for (const dir of new Set([...this.roots, this.o.home])) {
      // Everywhere else the walk is as good: there Node itself would walk through all folders to listen.
      if (process.platform !== 'win32' && process.platform !== 'darwin') { this.blind.add(dir); continue }
      try {
        const w = fs.watch(dir, { recursive: true, persistent: false }, (_e, name) => {
          if (!name) this.blind.add(dir)
          else if (FETCHED.test(name) || (dir === this.o.home && FAR.test(name))) return
          else if (this.seen.size < 50_000) this.seen.add(path.join(dir, name))
          else this.blind.add(dir)
        })
        w.on('error', () => this.blind.add(dir))
        this.watchers.push(w)
      } catch { this.blind.add(dir) }
    }
    // Only what is right in these: they are shared with everybody, and may hold very much.
    this.common = [os.tmpdir(), (await this.o.shared) || os.tmpdir()]
    for (const dir of new Set([...this.roots.map((d) => path.dirname(d)), ...this.common])) {
      try {
        const w = fs.watch(dir, { persistent: false }, (_e, name) => { if (name && !OTHERS.test(name) && this.beside.size < 5000) this.beside.add(path.join(dir, name)) })
        w.on('error', () => undefined)
        this.watchers.push(w)
      } catch { /* not there, or not for us */ }
    }
  }

  /** The settings that hold one of the keys already. */
  private async before(): Promise<void> {
    const end = Date.now() + 700
    const own = async (p: string): Promise<void> => {
      const s = await fsp.stat(p).catch(() => null)
      if (s?.isFile() && s.size && s.size <= 256 * 1024 && this.o.blank.marks(await fsp.readFile(p, 'latin1').catch(() => '')).length) this.had.add(p)
    }
    for (const f of SIGN_INS) await own(path.join(this.o.home, f))
    await own(path.join(this.o.root, '.git', 'config'))
    const todo = [{ dir: this.o.root, at: 1 }]
    for (let i = 0, n = 0; i < todo.length && n < 400 && Date.now() < end; i++) {
      const { dir, at } = todo[i]!
      for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [] as fs.Dirent[])) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) { if (at < 3 && !/^(?:node_modules|\.git|\.venv|venv|dist|build|out|target|vendor)$/.test(e.name)) todo.push({ dir: p, at: at + 1 }); continue }
        if (!e.isFile() || !SETTINGS.test(e.name)) continue
        n++
        await own(p)
      }
    }
  }

  /** Looks through the logs it wrote so far. */
  look(): Promise<void> { return (this.busy ??= this.pass(true).finally(() => { this.busy = null })) }

  /** The command is over: through all of it, and its temporary files go where they belong. */
  async end(): Promise<Trace[]> {
    await this.busy
    // The system tells of the last changes a moment later.
    await new Promise((r) => setTimeout(r, 60))
    await this.pass(false)
    for (const w of this.watchers) w.close()
    this.watchers = []
    await this.home()
    return this.list
  }

  /** A program it left behind may still write: looked at a few times more. No folder is held for it. */
  later(): () => void {
    const timers = AFTER_MS.map((ms) => setTimeout(() => { this.busy = (this.busy ?? Promise.resolve()).then(() => this.pass(false)).catch(() => undefined) }, ms).unref())
    return () => timers.forEach(clearTimeout)
  }

  private async pass(logs: boolean): Promise<void> {
    const files = new Set(this.seen)
    const all = new Set(files)
    this.seen.clear()
    if (logs) {
      for (const f of files) if (LOG.test(f)) await this.one(f).catch(() => undefined); else this.seen.add(f)
      return
    }
    await this.walk(this.o.temp, files, 0)
    // A folder that was made and filled in one go is told of as one. What lies in it is looked at as well.
    for (const f of [...files]) {
      const s = await fsp.lstat(f).catch(() => null)
      if (s?.isDirectory()) { files.delete(f); if (s.mtimeMs >= this.since) await this.walk(f, files, 3) }
    }
    const heard = this.watchers.length > 0
    for (const dir of this.roots) await this.walk(dir, files, heard && !this.blind.has(dir) ? 2 : 0)
    for (const p of this.beside) {
      if (p === this.o.temp || this.roots.includes(p) || p === this.o.home) continue
      const s = await fsp.lstat(p).catch(() => null)
      if (s?.isFile()) files.add(p)
      else if (s?.isDirectory() && s.birthtimeMs >= this.since) await this.walk(p, files, 4)
    }
    await this.walk(this.o.home, files, this.blind.has(this.o.home) ? 0 : heard ? 2 : 3)
    const git = new Set<string>()
    let n = 0
    for (const f of files) {
      const store = inGitStore(f)
      if (store) { git.add(store); continue }
      if (this.read > BUDGET) n++
      else await this.one(f).catch(() => undefined)
    }
    if (n) this.list.push({ file: `${n} files`, names: [], how: 'many' })
    for (const f of files) all.add(f)
    await this.called(all)
    if (this.o.skip) await dropCopies(path.join(this.o.skip, 'undo', 'blobs'), this.o.blank, this.since, this.had)
    // A key in Git's own store is packed: there the whole of what was stored is written anew.
    for (const dir of git) for (const t of await repairGit(dir, this.o.blank, this.since, this.head).catch((e: Error) => { console.error('[keys]', e.message); return [] })) this.list.push({ how: 'commit', file: this.named(dir), ...t })
  }

  /** `deep`: so many folders down at most; 0: all the way. */
  private async walk(top: string, into: Set<string>, deep: number): Promise<void> {
    const end = Date.now() + WALK_MS
    let n = 0
    const todo: { dir: string; at: number }[] = [{ dir: top, at: 1 }]
    for (let i = 0; i < todo.length; i++) {
      const { dir, at } = todo[i]!
      if (n > WALK_MOST || Date.now() > end) return
      const list = await fsp.readdir(dir, { withFileTypes: true }).catch(() => [] as fs.Dirent[])
      for (const e of list) {
        n++
        const p = path.join(dir, e.name)
        if (e.isDirectory()) {
          if (deep && at >= deep && !/^\.git$/.test(e.name) && !/[\\/]\.git(?:[\\/]|$)/.test(dir)) continue
          if (/^(?:node_modules|\.venv|venv)$/.test(e.name) && top !== this.o.temp) continue
          if (top === this.o.home && FAR.test(path.relative(top, p))) continue
          todo.push({ dir: p, at: at + 1 })
        } else if (e.isFile()) {
          const s = await fsp.stat(p).catch(() => null)
          if (s && s.mtimeMs >= this.since) into.add(p)
        }
      }
    }
  }

  private under(dir: string, file: string): boolean { const r = path.relative(dir, file); return !r.startsWith('..') && !path.isAbsolute(r) }

  private named(file: string): string {
    const { root, home, temp } = this.o
    const under = (d: string): string | null => { const r = path.relative(d, file); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : r === '' ? path.basename(d) : null }
    const inTemp = under(temp)
    return (inTemp && path.join(os.tmpdir(), inTemp)) ?? under(root) ?? (under(home) !== null ? path.join('~', under(home)!) : file)
  }

  private note(file: string, names: Set<string>, how: Trace['how']): void {
    const name = this.named(file)
    if (!this.list.some((t) => t.file === name && t.how === how)) this.list.push({ file: name, names: [...names], how })
  }

  private async one(file: string): Promise<void> {
    const s = await fsp.lstat(file).catch(() => null)
    if (!s?.isFile() || !s.size || s.mtimeMs < this.since || this.done.get(file) === s.mtimeMs) return
    if (!this.roots.some((d) => this.under(d, file)) && !this.under(this.o.temp, file)) {
      if (this.o.skip && this.under(this.o.skip, file)) return
      // What the person saved at the same time, in another project or among their papers, is theirs.
      const tools = this.under(this.o.home, file) && TOOLS.test(path.relative(this.o.home, file))
      if (s.birthtimeMs < this.since && !tools && (SETTINGS.test(path.basename(file)) || PAPERS.test(file)) && !this.common.includes(path.dirname(file))) this.had.add(file)
    }
    const names = new Set<string>()
    if (this.had.has(file)) {
      this.o.blank.mask(await fsp.readFile(file), names)
      if (names.size) this.note(file, names, 'own')
      return
    }
    this.read += s.size
    try {
      if (s.size > MOST) return
      if (s.size > PIECE && !(await packed(file, s.size))) { if (await this.large(file, s.size, names)) this.note(file, names, 'blanked') }
      else {
        const was = await fsp.readFile(file)
        let now = masked(was, this.o.blank, names) ?? repacked(was, this.o.blank, names, /\.br$/i.test(file)) ?? await byTool(was, this.o.blank, names)
        // A small one is looked at as closely as the output is, for as long as that takes no time to speak of.
        if (s.size < 65_536 && this.close < 1500 && !was.includes(0)) {
          const t = performance.now()
          const text = (now ?? was).toString('latin1')
          const more = this.o.blank.deep(text, names, true)
          if (more !== text) now = Buffer.from(more, 'latin1')
          this.close += performance.now() - t
        }
        if (now && await this.kept(file)) { this.had.add(file); this.note(file, names, 'own'); return }
        if (!now && SHUT.some(([at, sign]) => was.toString('latin1', at, at + sign.length) === sign)) this.note(file, names, 'shut')
        if (now) {
          await writable(file, s.mode)
          // In place where it can be: whoever has it open goes on writing to the same file.
          if (now.length === was.length) await patch(file, was, now)
          else await fsp.writeFile(file, now)
          this.note(file, names, 'blanked')
        }
      }
    } catch {
      if (names.size) this.note(file, names, 'left')
    }
    this.done.set(file, (await fsp.stat(file).catch(() => null))?.mtimeMs ?? 0)
  }

  /** Whether this file had a key in the last commit from before: then it is the person's, whatever the command changed in it. */
  private async kept(file: string): Promise<boolean> {
    if (!this.head || !this.under(this.o.root, file)) return false
    const was = await says(this.o.root, ['cat-file', 'blob', `${this.head}:./${path.relative(this.o.root, file).split(path.sep).join('/')}`])
    return !!was && this.o.blank.marks(was.toString('latin1')).length > 0
  }

  /** A key in the name of a file or a folder: a page kept under its address, a report for each customer, a branch in Git. */
  private async called(paths: Set<string>): Promise<void> {
    const parts = new Map<string, string>()
    for (const p of paths) {
      const top = [this.o.temp, this.o.root, this.o.home].find((d) => this.under(d, p))
      for (let at = p; top && at.length > top.length && !parts.has(at); at = path.dirname(at)) parts.set(at, path.basename(at))
    }
    if (!this.o.blank.marks([...new Set(parts.values())].join('\n')).length) return
    // The deepest first: a folder is renamed after what lies in it.
    for (const [p, was] of [...parts].sort((a, b) => b[0].length - a[0].length)) {
      const names = new Set<string>()
      const now = /[^\x20-\x7e]/.test(was) ? null : this.o.blank.mask(Buffer.from(was, 'latin1'), names)
      if (!now || !(await fsp.lstat(p).catch(() => null))) continue
      const to = path.join(path.dirname(p), now.toString('latin1'))
      await fsp.rename(p, to).then(() => this.note(to, names, 'blanked'), () => this.note(p, names, 'left'))
    }
  }

  private async large(file: string, size: number, names: Set<string>): Promise<boolean> {
    // Opened to be written to only when there is something to write: a program may hold it.
    let fh = await fsp.open(file, 'r')
    let hit = false
    try {
      for (let at = 0; at < size; at += PIECE - LAP) {
        const b = Buffer.alloc(Math.min(PIECE, size - at))
        const { bytesRead } = await fh.read(b, 0, b.length, at)
        const now = this.o.blank.mask(b.subarray(0, bytesRead), names)
        if (now) {
          if (!hit) { await fh.close(); await writable(file, (await fsp.stat(file)).mode); fh = await fsp.open(file, 'r+') }
          hit = true
          await fh.write(now, 0, now.length, at)
        }
        await new Promise((r) => setImmediate(r))
      }
    } finally { await fh.close() }
    return hit
  }

  /** Its temporary files belong where every program looks for them. */
  private async home(): Promise<void> {
    const to = os.tmpdir()
    for (const name of await fsp.readdir(this.o.temp).catch(() => [] as string[])) {
      const there = path.join(to, name)
      if (!fs.existsSync(there)) await fsp.rename(path.join(this.o.temp, name), there).catch(() => undefined)
    }
    await fsp.rm(this.o.temp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined)
  }
}

/** The bytes without the key, piece by piece. Null: none in them. */
function masked(b: Buffer, blank: Blank, names: Set<string>): Buffer | null {
  if (b.length <= PIECE) return blank.mask(b, names)
  let out: Buffer | null = null
  for (let at = 0; at < b.length; at += PIECE - LAP) {
    const now = blank.mask((out ?? b).subarray(at, at + PIECE), names)
    if (now) now.copy(out ??= Buffer.from(b), at)
  }
  return out
}
/** A packed file is opened as a whole. */
async function packed(file: string, size: number): Promise<boolean> {
  if (size > 128 * 1024 * 1024) return false
  const fh = await fsp.open(file, 'r')
  try {
    const b = Buffer.alloc(6)
    await fh.read(b, 0, 6, 0)
    return (b[0] === 0x1f && b[1] === 0x8b) || b.readUInt32LE(0) === 0x04034b50 || /^(?:BZh|\xfd7zXZ)/.test(b.toString('latin1')) || SHUT.some(([, sign]) => sign.startsWith(b.toString('latin1', 0, Math.min(6, sign.length))))
  } finally { await fh.close() }
}

/** The app's own copies for the way back (src/main/undo), made while the command ran: one with a key in it goes. */
async function dropCopies(dir: string, blank: Blank, since: number, had: Set<string>): Promise<void> {
  let own: Set<string> | null = null
  for (const two of await fsp.readdir(dir).catch(() => [] as string[])) {
    const at = path.join(dir, two)
    if (((await fsp.stat(at).catch(() => null))?.mtimeMs ?? 0) < since) continue
    for (const name of await fsp.readdir(at).catch(() => [] as string[])) {
      const file = path.join(at, name)
      if (((await fsp.stat(file).catch(() => null))?.mtimeMs ?? 0) < since) continue
      const bytes = await fsp.readFile(file).then((b) => inflateSync(b), () => null).catch(() => null)
      if (!bytes || !masked(bytes, blank, new Set())) continue
      // The person's own file with a key in it keeps its way back.
      own ??= new Set(await Promise.all([...had].map(async (f) => createHash('sha256').update(await fsp.readFile(f).catch(() => '')).digest('hex'))))
      if (!own.has(name)) await fsp.rm(file, { force: true }).catch(() => undefined)
    }
  }
}

/** Git and others write files that may only be read. */
async function writable(file: string, mode: number): Promise<void> { if (!(mode & 0o200)) await fsp.chmod(file, mode | 0o200).catch(() => undefined) }

/** Writes only what is different. */
async function patch(file: string, was: Buffer, now: Buffer): Promise<void> {
  const fh = await fsp.open(file, 'r+')
  try {
    for (let i = 0; i < now.length; i++) {
      if (was[i] === now[i]) continue
      let end = i + 1
      for (let same = 0; end < now.length && same < 64; end++) same = was[end] === now[end] ? same + 1 : 0
      await fh.write(now, i, end - i, i)
      i = end
    }
  } finally { await fh.close() }
}

/** A packed file with a key inside, packed anew without it. Null: none in it, or not one the app can open. */
export function repacked(b: Buffer, blank: Blank, names: Set<string>, brotli = false): Buffer | null {
  if (b.length < 8) return null
  if (brotli || (b[0] === 0x78 && ((b[0] << 8) | b[1]!) % 31 === 0)) {
    const inner = unpack(b)[0]
    const now = inner && masked(inner, blank, names)
    return now ? (brotli ? brotliCompressSync(now) : deflateSync(now)) : null
  }
  const z = zlib as unknown as Partial<Record<'zstdDecompressSync' | 'zstdCompressSync', (b: Buffer) => Buffer>>
  if (b.readUInt32LE(0) === 0xfd2fb528 && z.zstdDecompressSync && z.zstdCompressSync) {
    const now = masked(z.zstdDecompressSync(b), blank, names)
    return now ? z.zstdCompressSync(now) : null
  }
  if (b[0] === 0x1f && b[1] === 0x8b) {
    const inner = unpack(b)[0]
    const now = inner && (masked(inner, blank, names) ?? repacked(inner, blank, names))
    return now ? gzipSync(now) : null
  }
  if (b.readUInt32LE(0) === 0x04034b50) {
    let hit = false
    const files = zipped(b).map((f) => {
      const now = masked(f.data, blank, names) ?? repacked(f.data, blank, names)
      if (now) hit = true
      return { name: f.name, data: now ?? f.data }
    })
    return hit ? zip(files) : null
  }
  return null
}

/** Packed in ways the app cannot open: 7z, RAR, a Git bundle, and Zstandard where Node does not know it. */
const SHUT: [number, string][] = [[0, '7z\xbc\xaf\x27\x1c'], [0, 'Rar!\x1a\x07'], ...('zstdDecompressSync' in zlib ? [] : [[0, '\x28\xb5\x2f\xfd'] as [number, string]]), [0, '# v2 git bundle'], [0, '# v3 git bundle']]

/** The programs that pack these come with Git, or with the system. */
async function byTool(b: Buffer, blank: Blank, names: Set<string>): Promise<Buffer | null> {
  const tool = b.toString('latin1', 0, 3) === 'BZh' ? 'bzip2' : b.toString('latin1', 0, 6) === '\xfd7zXZ\0' ? 'xz' : ''
  if (!tool) return null
  const through = (input: Buffer, ...args: string[]): Promise<Buffer> => new Promise((done, no) => {
    const p = execFile(tool, args, { encoding: 'buffer', windowsHide: true, timeout: 30_000, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, PATH: [process.env.PATH, ...toolDirs()].join(path.delimiter) } }, (e, out) => (e ? no(e) : done(out)))
    p.stdin!.on('error', () => undefined).end(input)
  })
  const inner = await through(b, '-dc')
  const now = masked(inner, blank, names) ?? repacked(inner, blank, names)
  return now ? through(now, '-c') : null
}
const toolDirs = (): string[] => (process.platform === 'win32' ? [process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].flatMap((d) => (d ? [path.join(d, 'Git', 'mingw64', 'bin'), path.join(d, 'Git', 'usr', 'bin')] : [])) : ['/usr/bin', '/opt/homebrew/bin'])

let table: Uint32Array | null = null
function crc(b: Buffer): number {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0 } }
  let c = 0xffffffff
  for (const x of b) c = table[(c ^ x) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
/** A plain zip: every file packed, names in UTF-8. */
function zip(files: { name: string; data: Buffer }[]): Buffer {
  const out: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const f of files) {
    const name = Buffer.from(f.name)
    const data = deflateRawSync(f.data)
    const head = Buffer.alloc(26)
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x800, 2); head.writeUInt16LE(8, 4); head.writeUInt16LE(0, 6); head.writeUInt16LE(0x21, 8)
    head.writeUInt32LE(crc(f.data), 10); head.writeUInt32LE(data.length, 14); head.writeUInt32LE(f.data.length, 18); head.writeUInt16LE(name.length, 22)
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), head, name, data])
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6); entry.writeUInt32LE(at, 42)
    list.push(Buffer.concat([entry, name]))
    out.push(local)
    at += local.length
  }
  const all = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...out, all, end])
}
