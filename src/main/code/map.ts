// The project map as the rest of the app uses it: ask, and get an answer in time or none. All the work is in a thread
// of its own (worker.ts), started when it is first wanted and ended when nobody has asked for a while.
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { ProjectMapState } from '@shared/code-map'
import { isUsableRoot } from '../project-signals'
import { FIND_MAX } from './find'
import type { Pack } from './pack'
import type { FromMap, ToMap } from './worker'

/** Ended after this long without a question: the index is a file away. */
const REST_MS = 10 * 60_000
/** A request waits no longer than this for its places. */
export const PACK_WAIT_MS = 150
const FIND_WAIT_MS = 25_000
/** A thread that says nothing for this long is stuck in one of its folders. */
const STUCK_MS = 30_000
/** So many falls without a good answer between them, and the map stays off. */
const FALLS = 3

export interface ProjectMapOptions {
  dataDir: string
  enabled(): boolean
  /** The state of a folder moved on. */
  state?(s: ProjectMapState): void
  log?(line: string): void
  /** Only for checks. */
  file?: string
  restMs?: number
  many?: number
  stuckMs?: number
}

/** The built worker (out/main/code-worker.js), when this program was built with one. */
export function mapWorkerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['code-worker.js', 'code-worker.mjs'] : []) {
    const p = path.join(here, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

/** An absolute path somewhere in the words. */
const NAMES_FOLDER = /(?:^|[\s"'`(])(?:[A-Za-z]:[\\/]|\/)[^\s"'`<>|*?]{2,}/

type Answer = Extract<FromMap, { id: number }>
type WithoutId<T> = T extends { id: number } ? Omit<T, 'id'> : never
type Question = WithoutId<ToMap>

/** What the errors look like that `names` can say something about. */
const NAMELESS = /has no exported member|does not provide an export|No matching export|is not exported by|is not a (?:function|constructor)|does not exist (?:on|in) type|is not defined by "exports"|cannot import name|has no attribute|No module named '\w+\.|unexpected keyword argument/

export class ProjectMap {
  private worker: Worker | null = null
  private next = 1
  private open = new Map<number, (a: Answer | null) => void>()
  private rest: NodeJS.Timeout | undefined
  private states = new Map<string, ProjectMapState>()
  private warmed = new Map<string, number>()
  private falls = 0
  /** Folders a thread got stuck in. Nobody looks at them again until the app starts anew. */
  private left = new Set<string>()
  /** The folder the thread is at, by its number: written by the thread itself, so it can be read when it says nothing. */
  private at = new Int32Array(new SharedArrayBuffer(4))
  private folders = new Map<number, string>()
  private watch: NodeJS.Timeout | undefined
  private unheard = 0
  private asked = 0
  private file: string | null

  constructor(private opts: ProjectMapOptions) {
    this.file = opts.file ?? mapWorkerFile()
    // Switched off, and the app closed before all of it was gone.
    if (!opts.enabled()) this.sweep()
  }

  /** Whether there is something to look with, and it is wanted. */
  private get on(): boolean {
    return !!this.file && this.falls < FALLS && this.opts.enabled()
  }

  /** Whether this folder may be looked at. Not a whole drive, the home folder or a network share. */
  usable(root: string): boolean {
    return this.on && isUsableRoot(root) && !this.left.has(path.resolve(root))
  }

  /** The same, or the words name a folder: the worker looks whether it is a project inside this one. */
  private worth(root: string, text: string): boolean {
    return this.on && path.isAbsolute(root) && !this.left.has(path.resolve(root)) && !/^[\\/]{2}/.test(root) && (isUsableRoot(root) || NAMES_FOLDER.test(text))
  }

  stateOf(root: string): ProjectMapState | undefined {
    return this.states.get(path.resolve(root))
  }

  /** Someone is about to ask: the folder is read now, so that the answer is there in time. */
  warm(root: string, text = ''): void {
    if (!this.worth(root, text)) return
    const at = path.resolve(root), key = isUsableRoot(root) ? at : `${at}|${NAMES_FOLDER.exec(text)?.[0]}`
    // While someone types this is asked with every pause.
    if (Date.now() - (this.warmed.get(key) || 0) < 20_000) return
    this.warmed.set(key, Date.now())
    void this.ask({ op: 'warm', root: at, text: text.slice(0, 4000) }, 120_000)
  }

  /** The likely places for a request, or null: not clear, not known yet, or not in time. */
  async pack(root: string, text: string, opts: { budget?: number; checks?: boolean; coding?: boolean; ms?: number } = {}): Promise<(Pack & { ms: number }) | null> {
    if (!text.trim() || !this.worth(root, text)) return null
    const start = performance.now()
    const a = await this.ask({ op: 'pack', root: path.resolve(root), text: text.slice(0, 40_000), budget: opts.budget, checks: opts.checks, coding: opts.coding }, opts.ms ?? PACK_WAIT_MS)
    return a?.pack ? { ...a.pack, ms: Math.max(1, Math.round(performance.now() - start)) } : null
  }

  /** The answer to find_code. */
  async find(root: string, question: string, about: string, budget = FIND_MAX): Promise<string> {
    if (!this.opts.enabled()) return 'find_code is switched off in Settings. Use your own search.'
    if (!this.usable(root)) return 'find_code cannot look in this folder. Use your own search.'
    const a = await this.ask({ op: 'find', root: path.resolve(root), question: question.slice(0, 8000), about: about.slice(0, 400), budget }, FIND_WAIT_MS)
    return a?.text || 'find_code has no answer right now. Use your own search.'
  }

  /** An error says a name does not exist in a package: what the installed one has instead, a line for each. */
  async names(root: string, text: string, file?: string, ms = 1700): Promise<string[]> {
    if (!NAMELESS.test(text) || !this.usable(root)) return []
    const a = await this.ask({ op: 'names', root: path.resolve(root), text: text.slice(-60_000), file }, ms)
    return (a?.text || '').split('\n').filter(Boolean)
  }

  /** Switched off: what was kept of the projects goes too, now. */
  forget(): void {
    const w = this.letGo()
    this.states.clear()
    this.warmed.clear()
    this.sweep()
    // The thread writes no last copy. What it may have been writing just now goes when it has ended, unless the map is on again.
    if (w) void w.terminate().then(() => { if (!this.opts.enabled()) this.sweep() })
  }

  private sweep(): void {
    try { fs.rmSync(path.join(this.opts.dataDir, 'project-map'), { recursive: true, force: true }) } catch { /* in use: at the next start */ }
  }

  /** For checks: the folder read, and its history too. */
  async settled(root: string): Promise<ProjectMapState | undefined> {
    return (await this.ask({ op: 'settled', root: path.resolve(root) }, 120_000))?.state
  }

  close(): void {
    const w = this.letGo()
    if (!w) return
    w.postMessage({ op: 'close' } satisfies ToMap)
    // It writes its copy and goes by itself; a stalled disk does not keep it.
    const late = setTimeout(() => void w.terminate(), 3000)
    late.unref()
    w.once('exit', () => clearTimeout(late))
  }

  /** Nobody waits for this thread any more, and what becomes of it is no fall. */
  private letGo(): Worker | null {
    clearTimeout(this.rest)
    clearInterval(this.watch)
    this.watch = undefined
    const w = this.worker
    this.worker = null
    for (const done of [...this.open.values()]) done(null)
    w?.removeAllListeners('exit')
    return w
  }

  /** While there is work, and a while longer, the thread is asked whether it is still there. Counted, not timed: a computer that slept proves nothing. */
  private mind(): void {
    this.asked = Date.now()
    if (this.watch) return
    const stuck = this.opts.stuckMs ?? STUCK_MS
    const ping = (): void => { this.unheard++; this.worker?.postMessage({ op: 'ping' } satisfies ToMap) }
    this.unheard = 0
    ping()
    this.watch = setInterval(() => {
      if (this.unheard >= 3) return this.stuck()
      if (!this.unheard && Date.now() - this.asked > stuck * 2) { clearInterval(this.watch); this.watch = undefined; return }
      ping()
    }, stuck / 3)
    this.watch.unref()
  }

  private stuck(): void {
    const root = this.folders.get(Atomics.load(this.at, 0))
    const w = this.letGo()
    if (root) this.left.add(root)
    else this.falls++
    this.opts.log?.(`The project map was stuck${root ? ` in ${root}, which it leaves out until the app starts again` : ''}.`)
    void w?.terminate()
  }

  private ask(m: Question, ms: number): Promise<Answer | null> {
    return new Promise((resolve) => {
      const id = this.next++
      const done = (a: Answer | null): void => {
        if (!this.open.delete(id)) return
        clearTimeout(timer)
        resolve(a)
      }
      const timer = setTimeout(() => done(null), ms)
      timer.unref()
      this.open.set(id, done)
      if (!this.post({ ...m, id } as ToMap)) done(null)
    })
  }

  private post(m: ToMap): boolean {
    const w = (this.worker ??= this.start())
    if (!w) return false
    clearTimeout(this.rest)
    this.rest = setTimeout(() => this.close(), this.opts.restMs ?? REST_MS)
    this.rest.unref()
    w.postMessage(m)
    this.mind()
    return true
  }

  private start(): Worker | null {
    if (!this.file || this.falls >= FALLS) return null
    let w: Worker
    this.at = new Int32Array(new SharedArrayBuffer(4))
    this.folders.clear()
    try {
      w = new Worker(this.file, { workerData: { dir: path.join(this.opts.dataDir, 'project-map'), many: this.opts.many, at: this.at, out: [...this.left] }, resourceLimits: { maxOldGenerationSizeMb: 1024 }, stderr: true, stdout: true })
    } catch (e) {
      this.falls = FALLS
      this.opts.log?.(`The project map could not start: ${(e as Error).message}`)
      return null
    }
    // It never keeps the app from closing.
    w.unref()
    w.on('message', (a: FromMap) => {
      if (this.worker !== w) return
      this.unheard = 0
      if (!('ev' in a)) {
        if (a.pack || a.text) this.falls = 0
        this.open.get(a.id)?.(a)
      } else if (a.ev === 'folder') this.folders.set(a.n, a.root)
      else if (a.ev === 'state') {
        this.states.set(a.state.root, a.state)
        this.opts.state?.(a.state)
      }
    })
    w.on('error', (e) => this.opts.log?.(`The project map stopped: ${e.message}`))
    w.on('exit', () => {
      if (this.worker !== w) return
      // Three falls in a row and it stays down: work goes on as it did without it.
      this.letGo()
      if (++this.falls >= FALLS) this.opts.log?.('The project map is off until the app starts again: it stopped three times without an answer in between.')
    })
    return w
  }
}
