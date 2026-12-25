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

type Answer = Extract<FromMap, { id: number }>

export class ProjectMap {
  private worker: Worker | null = null
  private next = 1
  private open = new Map<number, (a: Answer | null) => void>()
  private rest: NodeJS.Timeout | undefined
  private states = new Map<string, ProjectMapState>()
  private falls = 0
  private file: string | null

  constructor(private opts: ProjectMapOptions) {
    this.file = opts.file ?? mapWorkerFile()
  }

  /** Whether this folder may be looked at, and there is something to look with. */
  usable(root: string): boolean {
    return !!this.file && this.falls < 3 && this.opts.enabled() && isUsableRoot(root)
  }

  stateOf(root: string): ProjectMapState | undefined {
    return this.states.get(path.resolve(root))
  }

  /** Someone is about to ask: the folder is read now, so that the answer is there in time. */
  warm(root: string): void {
    if (this.usable(root)) void this.ask({ op: 'warm', root: path.resolve(root) }, 120_000)
  }

  /** The likely places for a request, or null: not clear, not known yet, or not in time. */
  async pack(root: string, text: string, opts: { budget?: number; checks?: boolean; within?: string; ms?: number } = {}): Promise<(Pack & { ms: number }) | null> {
    if (!this.usable(root) || !text.trim()) return null
    const start = performance.now()
    const a = await this.ask({ op: 'pack', root: path.resolve(root), text: text.slice(0, 40_000), budget: opts.budget, checks: opts.checks, within: opts.within }, opts.ms ?? PACK_WAIT_MS)
    return a?.pack ? { ...a.pack, ms: Math.max(1, Math.round(performance.now() - start)) } : null
  }

  /** The answer to find_code. */
  async find(root: string, question: string, about: string, budget = FIND_MAX): Promise<string> {
    if (!this.opts.enabled()) return 'find_code is switched off in Settings. Use your own search.'
    if (!this.usable(root)) return 'find_code cannot look in this folder. Use your own search.'
    const a = await this.ask({ op: 'find', root: path.resolve(root), question: question.slice(0, 8000), about: about.slice(0, 400), budget }, FIND_WAIT_MS)
    return a?.text || 'find_code has no answer right now. Use your own search.'
  }

  /** Files an agent has written: known at once, without another look at the folder. */
  touched(root: string, files: string[]): void {
    if (!this.worker || !files.length || !this.states.has(path.resolve(root))) return
    const at = path.resolve(root)
    const inside = files.map((f) => path.relative(at, path.resolve(at, f))).filter((f) => f && !f.startsWith('..') && !path.isAbsolute(f))
    if (inside.length) this.post({ op: 'touched', root: at, files: inside })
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

  private ask(m: Omit<Extract<ToMap, { id: number }>, 'id'>, ms: number): Promise<Answer | null> {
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
      w = new Worker(this.file, { workerData: { dir: path.join(this.opts.dataDir, 'project-map') }, resourceLimits: { maxOldGenerationSizeMb: 1024 }, stderr: true, stdout: true })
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
