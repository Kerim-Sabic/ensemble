// Runs the slow work (jobs.ts) in a thread of its own: started with the first job, gone when there was none for a
// while, so that at rest it costs nothing. Without the worker's file beside the app the work is done here.
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Do } from './jobs'
import type { FromStay, ToStay } from './worker'

export function stayWorkerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['stay-worker.js', 'stay-worker.mjs'] : []) if (fs.existsSync(path.join(here, name))) return path.join(here, name)
  return null
}

export class Aside {
  private worker: Worker | null = null
  private waits = new Map<number, (a: FromStay) => void>()
  private next = 1
  private idle?: NodeJS.Timeout

  constructor(private file: string | null, private rest = 15_000) {}

  /** Whether the thread is there now. For the checks. */
  get up(): boolean { return !!this.worker }

  do: Do = async (job, ...args) => {
    if (!this.file) return (await (((await import('./jobs')).jobs[job]) as (...a: unknown[]) => unknown)(...args)) as never
    clearTimeout(this.idle)
    const w = (this.worker ??= this.start(this.file))
    const id = this.next++
    const a = await new Promise<FromStay>((done) => {
      this.waits.set(id, done)
      w.postMessage({ id, job, args } satisfies ToStay)
    })
    if (!this.waits.size) {
      clearTimeout(this.idle)
      this.idle = setTimeout(() => this.stop(), this.rest)
      this.idle.unref()
    }
    if (!a.ok) throw new Error(a.error)
    return a.result as never
  }

  private start(file: string): Worker {
    const w = new Worker(file, { resourceLimits: { maxOldGenerationSizeMb: 2048 } })
    w.unref()
    w.on('message', (a: FromStay) => {
      const done = this.waits.get(a.id)
      this.waits.delete(a.id)
      done?.(a)
    })
    // A source too large to read ends the thread, not the app; the next job starts another.
    const gone = (e?: unknown): void => {
      if (this.worker !== w) return
      this.worker = null
      const list = [...this.waits.values()]
      this.waits.clear()
      for (const done of list) done({ id: 0, ok: false, error: /memory/i.test(String((e as Error)?.message)) ? 'it is too large to be read.' : 'the reading was stopped.' })
    }
    w.on('error', gone)
    w.on('exit', () => gone())
    return w
  }

  stop(): void {
    clearTimeout(this.idle)
    const w = this.worker
    if (!w) return
    this.worker = null
    for (const done of this.waits.values()) done({ id: 0, ok: false, error: 'the reading was stopped.' })
    this.waits.clear()
    void w.terminate()
  }
}
