// How long each project's commands took on this computer. One small file in the app's data folder: a hash for each
// command, a label with program, script and file names only, and the last few times. No command line is kept.
// Every work copy (git worktree) of a project shares it. StepClock measures an agent's shell steps for it.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gently } from './engine/held'
import { heldStep, keyOf, SHORT_MS, timesLine, usual, type Known, type Named, type Timed, type Usual } from '@shared/command-times'

export const TIMES_FILE = 'command-times.json'
/** A file larger than this is not ours: it is not read. */
export const FILE_MAX = 2 * 1024 * 1024
export const COMMANDS_MAX = 200
export const PROJECTS_MAX = 30
export const KEPT_MS = 90 * 24 * 3600_000
const RUNS = 8
const HOWS = ['ok', 'fail', 'cut'] as const

interface Kept {
  /** Label, check, narrow. */
  l: string
  c?: 1
  n?: 1
  /** Milliseconds, when, how (an index into HOWS). Oldest first. */
  r: [number, number, number][]
}
interface Book { used: number; commands: Record<string, Kept> }

const hash = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 24)

export class CommandTimes {
  private books: Map<string, Book> | null = null
  private timer: NodeJS.Timeout | null = null
  private writing: Promise<void> = Promise.resolve()
  private roots = new Map<string, string | undefined>()
  private ids = new Map<string, string>()

  constructor(private dir: string, private now: () => number = Date.now) {}

  get file(): string {
    return path.join(this.dir, TIMES_FILE)
  }

  /** The nearest folder at or above `dir` that git keeps. */
  private rootOf = (dir: string): string | undefined => {
    if (this.roots.has(dir)) return this.roots.get(dir)
    let at = path.resolve(dir)
    let found: string | undefined
    for (let i = 0; i < 40; i++) {
      if (fs.existsSync(path.join(at, '.git'))) { found = at; break }
      const up = path.dirname(at)
      if (up === at) break
      at = up
    }
    if (this.roots.size > 500) this.roots.clear()
    this.roots.set(dir, found)
    return found
  }

  /** One name for a project, the same from each of its work copies. */
  private project(folder: string): string {
    let id = this.ids.get(folder)
    if (id) return id
    let root = this.rootOf(folder) || path.resolve(folder)
    try {
      const dot = path.join(root, '.git')
      const st = fs.statSync(dot)
      // A work copy's ".git" is a file that points into the main copy's ".git/worktrees/<name>".
      if (st.isFile() && st.size < 4096) {
        const to = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dot, 'utf8'))?.[1]
        const main = to ? /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(path.resolve(root, to))?.[1] : undefined
        if (main) root = main
      }
    } catch { /* not a git project: the folder itself */ }
    id = hash(process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root))
    if (this.ids.size > 500) this.ids.clear()
    this.ids.set(folder, id)
    return id
  }

  private load(): Map<string, Book> {
    if (this.books) return this.books
    const books = new Map<string, Book>()
    try {
      if (fs.statSync(this.file).size <= FILE_MAX) {
        const read = JSON.parse(fs.readFileSync(this.file, 'utf8')) as { v?: unknown; projects?: unknown }
        if (read?.v === 1 && read.projects && typeof read.projects === 'object') {
          for (const [id, b] of Object.entries(read.projects as Record<string, Partial<Book>>)) {
            if (!b?.commands || typeof b.commands !== 'object') continue
            const commands: Record<string, Kept> = {}
            for (const [key, k] of Object.entries(b.commands)) {
              if (!k || typeof k.l !== 'string' || !Array.isArray(k.r)) continue
              const r = k.r.filter((x) => Array.isArray(x) && Number.isFinite(x[0]) && x[0] >= 0 && Number.isFinite(x[1]) && !!HOWS[x[2]]).slice(-RUNS)
              if (r.length) commands[key] = { l: k.l.slice(0, 80), ...(k.c ? { c: 1 as const } : {}), ...(k.n ? { n: 1 as const } : {}), r }
            }
            books.set(id, { used: Number(b.used) || 0, commands })
          }
        }
      }
    } catch { /* no file yet, or a damaged one: start again */ }
    this.books = books
    for (const id of books.keys()) this.prune(id)
    return books
  }

  /** Old times go, then the commands and projects not used for the longest. */
  private prune(id: string): void {
    const books = this.books!
    const book = books.get(id)
    if (!book) return
    const since = this.now() - KEPT_MS
    for (const [key, k] of Object.entries(book.commands)) {
      k.r = k.r.filter((x) => x[1] >= since)
      if (!k.r.length) delete book.commands[key]
    }
    const keys = Object.keys(book.commands)
    if (keys.length > COMMANDS_MAX) {
      const last = (key: string): number => book.commands[key].r[book.commands[key].r.length - 1][1]
      for (const key of keys.sort((a, b) => last(a) - last(b)).slice(0, keys.length - COMMANDS_MAX)) delete book.commands[key]
    }
    if (!Object.keys(book.commands).length) books.delete(id)
    while (books.size > PROJECTS_MAX) books.delete([...books].sort((a, b) => a[1].used - b[1].used)[0][0])
  }

  /** What `command`, run from `cwd`, is called, and the folder whose project it belongs to. */
  private find(cwd: string, command: string): { id: string; hash: string; named: Named } | null {
    if (!cwd || !path.isAbsolute(cwd)) return null
    const named = keyOf(command, { cwd, rootOf: this.rootOf })
    return named && { id: this.project(named.dir && path.isAbsolute(named.dir) && this.rootOf(named.dir) ? named.dir : cwd), hash: hash(named.key), named }
  }

  record(cwd: string, command: string, ms: number, how: Timed['how']): void {
    const at = this.find(cwd, command)
    if (!at || !Number.isFinite(ms) || ms < 0) return
    // A command that never ran for a second says nothing anyone would wait for.
    if (ms < 1000) return
    const books = this.load()
    const book = books.get(at.id) || { used: 0, commands: {} }
    books.set(at.id, book)
    book.used = this.now()
    const kept = (book.commands[at.hash] ||= { l: at.named.label, r: [] })
    kept.l = at.named.label
    if (at.named.check) kept.c = 1
    if (at.named.narrow) kept.n = 1
    kept.r = [...kept.r, [Math.round(ms), this.now(), HOWS.indexOf(how)] as [number, number, number]].slice(-RUNS)
    this.prune(at.id)
    this.save()
  }

  private samples(k: Kept): Timed[] {
    return k.r.map(([ms, at, how]) => ({ ms, at, how: HOWS[how] }))
  }

  /** The usual time of one command here, when it ran often enough to have one. */
  usual(cwd: string, command: string): { key: string; label: string; usual: Usual } | null {
    const at = this.find(cwd, command)
    const kept = at && this.load().get(at.id)?.commands[at.hash]
    const u = kept && usual(this.samples(kept))
    return at && u ? { key: at.hash, label: at.named.label, usual: u } : null
  }

  /** What is known about the project at `cwd`. */
  known(cwd: string): Known[] {
    if (!cwd || !path.isAbsolute(cwd)) return []
    const book = this.load().get(this.project(cwd))
    if (!book) return []
    return Object.values(book.commands).flatMap((k) => {
      const u = usual(this.samples(k))
      return u && u.mid >= SHORT_MS / 2 ? [{ label: k.l, check: !!k.c, narrow: !!k.n, uses: k.r.length, usual: u }] : []
    })
  }

  /** The line an agent gets with a request about this project, or ''. */
  line(cwd: string, provider?: string): string {
    return timesLine(this.known(cwd), provider)
  }

  private text(): string {
    return JSON.stringify({ v: 1, projects: Object.fromEntries(this.books || []) })
  }

  private save(): void {
    this.timer ??= setTimeout(() => {
      this.timer = null
      this.writing = this.writing.then(async () => {
        const tmp = `${this.file}.tmp`
        await fs.promises.mkdir(this.dir, { recursive: true })
        await fs.promises.writeFile(tmp, this.text(), 'utf8')
        await gently(() => fs.promises.rename(tmp, this.file))
      }).catch((err) => console.error('[command times]', (err as Error).message))
    }, 3000)
    this.timer.unref?.()
  }

  /** The app is closing. */
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      fs.writeFileSync(this.file, this.text(), 'utf8')
    } catch (err) {
      console.error('[command times]', (err as Error).message)
    }
  }

  /** "Know my projects" was turned off: nothing stays. */
  forget(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.books = null
    this.writing = this.writing.then(() => fs.promises.rm(this.file, { force: true })).catch(() => undefined)
  }

  /** Once all saves under way are on disk. */
  settled(): Promise<void> {
    return this.writing
  }
}

/** The demo's made-up times, so the live view has something to show. Nothing is read or written. */
const DEMO_SECONDS: Record<string, number> = {
  'npm test': 130, 'pnpm test': 130, 'npm run build': 45, 'pnpm build': 45, 'python make_voices.py --takes …': 40,
  'vitest run src/pricing/total.test.ts': 14, 'vitest run src/api': 20,
}

export class DemoTimes extends CommandTimes {
  override record(): void {}
  override usual(_cwd: string, command: string): { key: string; label: string; usual: Usual } | null {
    const named = keyOf(command)
    const s = named ? DEMO_SECONDS[named.label] : undefined
    return named && s ? { key: named.label, label: named.label, usual: { mid: s * 1000, hi: s * 1250, n: 5 } } : null
  }
}

/** A step's usual time, as the window shows it. */
export interface StepUsual { mid: number; hi: number; atLeast?: boolean; from: number }

interface Under { cwd: string; command: string; from: number }

/** The program's own words for a command it moved out of the way, and for one it stopped. */
const MOVED = /running in (the )?background with ID|was moved to the background/i
const CUT = /Command timed out after|\[Request interrupted|interrupted by user|was stopped by the user|Command was aborted/i

/**
 * The shell steps of one agent, from the moment each really runs to the moment it ends. Waiting for the
 * person's OK is not running; a command left in the background ends when the program says its job did.
 */
export class StepClock {
  private open = new Map<string, Under>()
  private behind = new Map<string, Under>()

  constructor(private times: () => CommandTimes | null) {}

  /** A step's command is known and about to run. What it usually takes, when that is worth showing. */
  runs(id: string, cwd: string, command: string, from: number): StepUsual | undefined {
    const times = this.times()
    if (!times) return undefined
    this.open.set(id, { cwd, command, from })
    const u = times.usual(cwd, command)?.usual
    return u && u.mid >= SHORT_MS ? { mid: u.mid, hi: u.hi, ...(u.atLeast ? { atLeast: true } : {}), from } : undefined
  }

  /** The person answered about this command. Their yes starts the clock again; their no means it never ran. */
  answered(command: string, yes: boolean, at: number): string[] {
    const ids: string[] = []
    for (const [id, step] of this.open) {
      if (step.command !== command) continue
      if (yes) { step.from = at; ids.push(id) } else this.open.delete(id)
    }
    return ids
  }

  ended(id: string, output: string | undefined, isError: boolean, background: boolean, at: number): void {
    const step = this.open.get(id)
    if (!step) return
    this.open.delete(id)
    const said = output || ''
    if (isError && heldStep(said)) return
    if (background || MOVED.test(said.slice(0, 400))) {
      if (!isError) this.behind.set(id, step)
      return
    }
    this.times()?.record(step.cwd, step.command, at - step.from, CUT.test(said.slice(-600)) ? 'cut' : isError ? 'fail' : 'ok')
  }

  /** A job left in the background by step `by` ended. */
  jobEnded(by: string, how: Timed['how'], at: number): void {
    const step = this.behind.get(by)
    if (!step) return
    this.behind.delete(by)
    this.times()?.record(step.cwd, step.command, at - step.from, how)
  }

  /** The person stopped the work: what was running ran at least this long. */
  stopped(at: number): void {
    for (const step of this.open.values()) this.times()?.record(step.cwd, step.command, at - step.from, 'cut')
    this.open.clear()
  }

  /** The turn or the program ended without saying how these went. */
  drop(jobsToo = false): void {
    this.open.clear()
    if (jobsToo) this.behind.clear()
  }
}
