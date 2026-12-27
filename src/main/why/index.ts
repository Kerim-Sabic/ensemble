// Why each line is there, as the app uses it: told of every edit and of every request that closed, asked by the person who
// points at a line and by what the agents read. Nothing waits for it that is not an answer; the work is in a thread of its
// own (worker.ts), which is there only while somebody works or asks.
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { redact } from '@shared/trace'
import { GONE, type UndoRequest } from '@shared/undo'
import { madeForNote, undoneWishNote, type WhyAnswer, type WhyCommit, type WhyPlace, type Wish } from '@shared/why'
import type { Evidence } from '../undo/steps'
import type { Asked, StepIn } from './book'
import { filesOf } from './feed'
import type { FromWhy, ToWhy } from './worker'

const IDLE_MS = 60_000

export interface WhyHost {
  dataDir: string
  /** Null in the checks: no thread, `inline` does the work. */
  workerFile: string | null
  inline?: { run(op: string, args: unknown[]): unknown }
  /** What this row of the chat asked for; '' once it is gone. */
  titleOf(chatId: string, row: string): string
  taskOf?(chatId: string, task: string): string
  log?(line: string): void
}

/** Beside this file, or above it: the finished app has this part in a folder of its own, `chunks`. */
export function whyWorkerFile(here = import.meta.dirname): string | null {
  for (const dir of here ? [here, path.dirname(here)] : []) for (const name of ['why-worker.js', 'why-worker.mjs']) {
    const p = path.join(dir, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

export class Why {
  private worker: Worker | null = null
  private waits = new Map<number, { done(v: unknown): void; no(e: Error): void }>()
  private next = 1
  private falls = 0
  private idle?: NodeJS.Timeout
  private asked = new Map<string, Asked>()
  /** What was said in a reply already. */
  private told = new WeakMap<object, Set<string>>()

  constructor(private host: WhyHost) {}

  private get dir(): string { return path.join(this.host.dataDir, 'why') }
  private get empty(): boolean { return !fs.existsSync(this.dir) }

  private call<T>(op: string, ...args: unknown[]): Promise<T> {
    if (this.host.inline) return Promise.resolve().then(() => this.host.inline!.run(op, args) as T)
    const w = (this.worker ??= this.start())
    if (!w) return Promise.reject(new Error('The thread for reasons is not there.'))
    clearTimeout(this.idle)
    const id = this.next++
    return new Promise<T>((done, no) => {
      this.waits.set(id, { done: done as (v: unknown) => void, no })
      w.postMessage({ id, op, args } satisfies ToWhy)
    })
  }

  private start(): Worker | null {
    if (!this.host.workerFile || this.falls >= 3) return null
    const w = new Worker(this.host.workerFile, { workerData: { dir: this.dir, undo: path.join(this.host.dataDir, 'undo') }, resourceLimits: { maxOldGenerationSizeMb: 512 } })
    w.unref()
    w.on('message', (a: FromWhy) => {
      const wait = this.waits.get(a.id)
      this.waits.delete(a.id)
      if (a.error !== undefined) wait?.no(new Error(a.error))
      else wait?.done(a.result)
      if (!this.waits.size && a.idle) { this.idle = setTimeout(() => this.close(), IDLE_MS); this.idle.unref() }
    })
    const gone = (): void => {
      if (this.worker !== w) return
      this.worker = null
      this.falls++
      for (const x of this.waits.values()) x.no(new Error('The thread for reasons stopped.'))
      this.waits.clear()
    }
    w.on('error', gone)
    w.on('exit', gone)
    return w
  }

  private quietly(p: Promise<unknown>): void { p.catch((e: Error) => this.host.log?.(`Reasons: ${e.message}`)) }

  /** A request of the person begins in this chat. */
  begins(chatId: string, row: string | undefined): void {
    this.asked.set(chatId, { ...(row ? { row } : {}), title: row ? redact(this.host.titleOf(chatId, row)) : '', at: Date.now() })
  }

  /** An agent's step is over: what it was seen to change, or when it ran, if its words do not say what it wrote. */
  step(chatId: string, root: string, agent: string, did: { name: string; ts: number; input?: unknown }, saw: Evidence | undefined): void {
    const asked = this.asked.get(chatId)
    if (!asked) return
    if (saw?.seen.length) this.quietly(this.call('step', { chatId, root, agent, asked, files: filesOf(did.input, saw) } satisfies StepIn))
    else if (!saw && /^(Bash|PowerShell|Shell|mcp__team__run)$/.test(did.name)) this.quietly(this.call('ran', chatId, did.ts, Date.now()))
  }

  /** The records of this chat's requests are new (src/main/undo). */
  closed(chatId: string, list: UndoRequest[]): void {
    const titles = Object.fromEntries(list.filter((r) => r.title !== GONE).map((r) => [r.id, redact(r.title)]))
    this.quietly(this.call<string[]>('closed', chatId, titles).then((tasks) => {
      const named = Object.fromEntries((tasks || []).flatMap((t) => { const name = this.host.taskOf?.(chatId, t); return name ? [[t, redact(name)]] : [] }))
      return Object.keys(named).length ? this.call('renamed', chatId, named) : undefined
    }))
  }

  /** `file`: as the chat's folder has it, or as Git does, which may start further up. */
  async point(cwd: string, file: string, at: WhyPlace): Promise<WhyAnswer | WhyCommit | null> {
    let full = path.resolve(cwd, file)
    for (let dir = path.resolve(cwd), n = 0; n < 8 && !fs.existsSync(full); n++) { dir = path.dirname(dir); full = path.resolve(dir, file) }
    return this.call<WhyAnswer | WhyCommit | null>('point', full, at).catch(() => null)
  }

  /** For an agent that has just changed these files: what of it the person once asked for. '' nearly always. */
  async edited(s: { chatId: string; project: string; root: string; turn: object; edits: string[] }): Promise<string> {
    if (this.empty || !s.edits.length) return ''
    const list = await this.call<Wish[]>('undid', s.chatId, this.asked.get(s.chatId)?.row, s.project, s.root, s.edits)
    const told = this.told.get(s.turn) || new Set<string>()
    this.told.set(s.turn, told)
    const news = list.filter((w) => !told.has(`${w.title}|${w.at}`)).slice(0, 2)
    for (const w of news) told.add(`${w.title}|${w.at}`)
    return undoneWishNote(news)
  }

  /** The same below what find_code found, out of its own words: `src/a.ts:10-32`. */
  async found(project: string, root: string, answer: string): Promise<string> {
    if (this.empty) return answer
    const passages = [...answer.matchAll(/^(\S[^\n:]*):(\d+)-(\d+)(?: \([^\n]*\))?$/gm)].map((m) => ({ file: m[1], from: Number(m[2]), to: Number(m[3]) }))
    if (!passages.length) return answer
    const note = madeForNote(await this.call<Wish[]>('within', project, root, passages).catch(() => []))
    return note ? `${answer}\n\n${note}` : answer
  }

  /** Words of the chat changed or went. */
  async renamed(chatId: string): Promise<void> {
    if (this.empty) return
    const rows = await this.call<string[]>('rows', chatId).catch(() => [])
    if (rows.length) this.quietly(this.call('renamed', chatId, Object.fromEntries(rows.map((r) => [r, redact(this.host.titleOf(chatId, r))]))))
  }

  forget(chatId: string): void {
    this.asked.delete(chatId)
    if (!this.empty) this.quietly(this.call('forget', chatId))
  }

  /** The person switched the copies off: what was learned from them goes too. */
  off(): void { if (!this.empty) this.quietly(this.call('wipe')) }

  close(): void {
    clearTimeout(this.idle)
    const w = this.worker
    this.worker = null
    w?.postMessage('stop')
    void w?.terminate()
  }
}
