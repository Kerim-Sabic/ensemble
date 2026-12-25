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

export class ProjectMap {
  private worker: Worker | null = null
  private next = 1
  private open = new Map<number, (a: Answer | null) => void>()
  private rest: NodeJS.Timeout | undefined
  private states = new Map<string, ProjectMapState>()
  private warmed = new Map<string, number>()
  private falls = 0
  private file: string | null

  constructor(private opts: ProjectMapOptions) {
    this.file = opts.file ?? mapWorkerFile()
  }

  /** Whether there is something to look with, and it is wanted. */
  private get on(): boolean {
    return !!this.file && this.falls < 3 && this.opts.enabled()
  }

  /** Whether this folder may be looked at. Not a whole drive, the home folder or a network share. */
  usable(root: string): boolean {
    return this.on && isUsableRoot(root)
  }

  /** The same, or the words name a folder: the worker looks whether it is a project inside this one. */
  private worth(root: string, text: string): boolean {
    return this.on && path.isAbsolute(root) && !/^[\\/]{2}/.test(root) && (isUsableRoot(root) || NAMES_FOLDER.test(text))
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

  /** Switched off: what was kept of the projects goes too. */
  forget(): void {
    this.close()
    this.states.clear()
    this.warmed.clear()
    const dir = path.join(this.opts.dataDir, 'project-map')
    // After the thread has written its last copy.
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => undefined), 4000).unref()
  }

  /** For checks: the folder read, and its history too. */
  async settled(root: string): Promise<ProjectMapState | undefined> {
    return (await this.ask({ op: 'settled', root: path.resolve(root) }, 120_000))?.state
  }

  close(): void {
    clearTimeout(this.rest)
    const w = this.worker
    this.worker = null
    for (const done of this.open.values()) done(null)
    this.open.clear()
    if (!w) return
    w.removeAllListeners('exit')
    w.postMessage({ op: 'close' } satisfies ToMap)
    // It writes its copy and goes by itself; a stalled disk does not keep it.
    const late = setTimeout(() => void w.terminate(), 3000)
    late.unref()
    w.once('exit', () => clearTimeout(late))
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
    return true
  }

  private start(): Worker | null {
    if (!this.file || this.falls >= 3) return null
    let w: Worker
    try {
      w = new Worker(this.file, { workerData: { dir: path.join(this.opts.dataDir, 'project-map'), many: this.opts.many }, resourceLimits: { maxOldGenerationSizeMb: 1024 }, stderr: true, stdout: true })
    } catch (e) {
      this.falls = 3
      this.opts.log?.(`The project map could not start: ${(e as Error).message}`)
      return null
    }
    // It never keeps the app from closing.
    w.unref()
    w.on('message', (a: FromMap) => {
      if ('ev' in a) {
        this.states.set(a.state.root, a.state)
        this.opts.state?.(a.state)
      } else this.open.get(a.id)?.(a)
    })
    w.on('error', (e) => this.opts.log?.(`The project map stopped: ${e.message}`))
    w.on('exit', () => {
      if (this.worker !== w) return
      // Three falls and it stays down: work goes on as it did without it.
      this.falls++
      this.worker = null
      for (const done of [...this.open.values()]) done(null)
    })
    return w
  }
}
