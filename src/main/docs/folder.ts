// The documents of a folder, for the rest of the app: ask, and get passages with their places; open one, and get it with
// the passage marked. Everything happens in a thread of its own (worker.ts), started when somebody first asks and ended
// when nobody has for a while. What is known of a folder is one file under the app's own data, and nothing leaves here.
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { OpenedDoc } from '@shared/docs'
import type { Kept } from '@shared/storage'
import { builtBeside } from '../beside'
import { isUsableRoot } from '../project-signals'
import type { Keeper } from '../storage/storage'
import type { Fault } from './over'
import type { State } from './store'
import type { FromDocs, ToDocs } from './worker'

/** Documents that can be looked over. */
const LOOKED_OVER = /\.(?:pdf|docx|docm|pptx|pptm|xlsx|xlsm)$/i
const REST_MS = 10 * 60_000
const WAIT_MS = 28_000
/** So long after the last question pictures are still read on. What is left then follows with the next one. */
const READ_ON_MS = 60 * 60_000
/** One document may take long. A thread that is silent for this long is stuck in it. */
const STUCK_MS = 60_000
const FALLS = 3
/** Marked copies held for the window. They are a press away. */
const COPIES = 2

export interface FolderDocsOptions {
  dataDir: string
  enabled(): boolean
  state?(root: string, s: State): void
  log?(line: string): void
  /** Room for an index, before the first one of a folder is made. */
  room?(at: string): Promise<boolean>
  /** The computer runs on its battery: pictures are not read then unless somebody waits. */
  battery?(): boolean
  /** Only for checks. */
  file?: string
  restMs?: number
  stuckMs?: number
}

export const docsWorkerFile = (): string | null => builtBeside('docs-worker')

type Answer = Extract<FromDocs, { id: number }>
type WithoutId<T> = T extends { id: number } ? Omit<T, 'id'> : never

export interface Told { text: string; level?: 'sure' | 'near' | 'none'; docs: number; source: number }

export class FolderDocs {
  private worker: Worker | null = null
  private next = 1
  private open = new Map<number, (a: Answer | null) => void>()
  private states = new Map<string, State>()
  private rest: NodeJS.Timeout | undefined
  private watch: NodeJS.Timeout | undefined
  private unheard = 0
  private falls = 0
  private asked = 0
  /** Folders there was room for. */
  private roomy = new Set<string>()
  private copies = new Map<string, Uint8Array>()
  private file: string | null
  readonly dir: string

  constructor(private opts: FolderDocsOptions) {
    this.file = opts.file ?? docsWorkerFile()
    this.dir = path.join(opts.dataDir, 'folder-docs')
    if (!opts.enabled()) this.sweep()
  }

  usable(root: string): boolean {
    return !!this.file && this.falls < FALLS && this.opts.enabled() && isUsableRoot(root)
  }

  stateOf(root: string): State | undefined {
    return this.states.get(path.resolve(root))
  }

  /** The passages for a question, or a document's own words. Null: not in time, or not possible here. */
  async ask(root: string, question: string, about = '', before = ''): Promise<Told | null> {
    if (!this.usable(root)) return null
    const at = path.resolve(root)
    if (this.opts.room && !this.roomy.has(at)) { if (!(await this.opts.room(this.dir))) return null; this.roomy.add(at) }
    const a = await this.send({ op: 'ask', root: at, question: question.slice(0, 2000), about: about.slice(0, 1000), before }, WAIT_MS)
    return a && a.docs !== undefined ? { text: a.text || '', level: a.level, docs: a.docs, source: a.source || 0 } : null
  }

  /** A document for the window: a PDF as an address of its own, everything else in pieces. */
  async show(root: string, href: string, words: string): Promise<OpenedDoc> {
    if (!this.file || !path.isAbsolute(root)) return { kind: 'error', path: '', error: 'Documents cannot be shown here.' }
    const a = await this.send({ op: 'open', root: path.resolve(root), href: href.slice(0, 2000), words: words.slice(0, 4000) }, WAIT_MS)
    if (!a?.doc) return { kind: 'error', path: '', error: 'This document could not be opened.' }
    if ((a.doc.kind !== 'pdf' && a.doc.kind !== 'picture') || !a.bytes) return a.doc
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
    this.copies.set(id, a.bytes)
    while (this.copies.size > COPIES) this.copies.delete(this.copies.keys().next().value!)
    const at = `media://doc/${id}/${encodeURIComponent(path.basename(a.doc.path))}`
    if (a.doc.kind === 'picture') return { ...a.doc, url: at }
    // Named after the file, so that a copy saved from the viewer is called the same.
    return { ...a.doc, url: `${at}#page=${a.doc.page}&toolbar=0&navpanes=0&view=FitH${a.doc.url ? `,${Math.max(0, Number(a.doc.url) - 90)}` : ''}` }
  }

  /** What is wrong with one document, read from its file (over/). Null: not a kind that can be, locked, or not in time. */
  async over(file: string, ms = 8_000): Promise<Fault[] | null> {
    if (!this.file || !path.isAbsolute(file) || !LOOKED_OVER.test(file)) return null
    return (await this.send({ op: 'over', file }, ms))?.faults ?? null
  }

  /** The bytes behind such an address. */
  copy(id: string): Uint8Array | undefined {
    return this.copies.get(id)
  }

  /** For checks: everything read. */
  async settled(root: string, ms = 120_000): Promise<State | undefined> {
    return (await this.send({ op: 'settled', root: path.resolve(root) }, ms))?.state
  }

  /** What the storage rules see: one file for each folder, made again from the documents by itself. */
  keeper(): Keeper {
    const list = async (): Promise<Kept[]> => {
      const out = new Map<string, Kept>()
      for (const f of await fs.promises.readdir(this.dir).catch(() => [] as string[])) {
        const key = /^([0-9a-f]{24})\.sqlite(?:-wal|-shm)?$/.exec(f)?.[1]
        const st = key && await fs.promises.stat(path.join(this.dir, f)).catch(() => null)
        if (!key || !st) continue
        const have = out.get(key)
        if (have) { have.bytes += st.size; have.used = Math.max(have.used, st.mtimeMs) }
        else out.set(key, { key, at: path.join(this.dir, `${key}.sqlite`), bytes: st.size, used: st.mtimeMs, again: 'yes' })
      }
      return [...out.values()]
    }
    return {
      id: 'folder-docs', what: 'what is known of your documents', list,
      drop: async (key) => {
        if (!/^[0-9a-f]{24}$/.test(key)) return false
        // The thread has it open only while somebody asks: it is let go first.
        if (this.worker && !this.open.size) await this.end()
        if (this.worker) return false
        return this.remove(key)
      },
    }
  }

  private remove(key: string): boolean {
    try {
      for (const end of ['-wal', '-shm', '']) fs.rmSync(path.join(this.dir, `${key}.sqlite${end}`), { force: true })
      return !fs.existsSync(path.join(this.dir, `${key}.sqlite`))
    } catch { return false }
  }

  /** Switched off: what is known goes too. */
  forget(): void {
    this.states.clear()
    void this.end().then(() => { if (!this.opts.enabled()) this.sweep() })
  }
  private sweep(): void {
    try { fs.rmSync(this.dir, { recursive: true, force: true }) } catch { /* in use: at the next start */ }
  }

  close(): void { void this.end() }

  /** The thread closes its files and goes. */
  private end(): Promise<void> {
    const w = this.letGo()
    if (!w) return Promise.resolve()
    return new Promise((done) => {
      const late = setTimeout(() => void w.terminate(), 3000)
      late.unref()
      w.once('exit', () => { clearTimeout(late); done() })
      w.postMessage({ op: 'close' } satisfies ToDocs)
    })
  }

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

  private send(m: WithoutId<ToDocs>, ms: number): Promise<Answer | null> {
    return new Promise((resolve) => {
      const w = (this.worker ??= this.start())
      if (!w) return resolve(null)
      const id = this.next++
      const done = (a: Answer | null): void => { if (this.open.delete(id)) { clearTimeout(timer); resolve(a) } }
      const timer = setTimeout(() => done(null), ms)
      timer.unref()
      this.open.set(id, done)
      this.asked = Date.now()
      this.later()
      if (this.opts.battery) w.postMessage({ op: 'power', battery: this.opts.battery() } satisfies ToDocs)
      w.postMessage({ ...m, id } as ToDocs)
      this.mind()
    })
  }

  /** The thread goes when nobody has asked for a while. Pictures that are still being read get a little longer. */
  private later(): void {
    clearTimeout(this.rest)
    this.rest = setTimeout(() => { if (this.reading() && Date.now() - this.asked < READ_ON_MS) this.later(); else this.close() }, this.opts.restMs ?? REST_MS)
    this.rest.unref()
  }
  private reading(): boolean { return [...this.states.values()].some(({ photos: p }) => p && !p.none && p.read + p.away < p.all) }

  /** While there is work the thread is asked whether it is still there. */
  private mind(): void {
    if (this.watch) return
    this.unheard = 0
    this.watch = setInterval(() => {
      const root = this.reading() || [...this.states].some(([, s]) => s.todo > 0)
      if (!this.open.size && !root && !this.unheard) { clearInterval(this.watch); this.watch = undefined; return }
      if (this.unheard >= 3) {
        this.falls++
        this.opts.log?.('Reading a folder’s documents got stuck. It starts anew with the next question.')
        void this.letGo()?.terminate()
        return
      }
      this.unheard++
      this.worker?.postMessage({ op: 'ping' } satisfies ToDocs)
      if (this.opts.battery) this.worker?.postMessage({ op: 'power', battery: this.opts.battery() } satisfies ToDocs)
    }, (this.opts.stuckMs ?? STUCK_MS) / 3)
    this.watch.unref()
  }

  private start(): Worker | null {
    if (!this.file || this.falls >= FALLS) return null
    let w: Worker
    try {
      w = new Worker(this.file, { workerData: { dir: this.dir }, resourceLimits: { maxOldGenerationSizeMb: 1024 }, stderr: true, stdout: true })
    } catch (e) {
      this.falls = FALLS
      this.opts.log?.(`Documents cannot be read: ${(e as Error).message}`)
      return null
    }
    w.unref()
    w.on('message', (a: FromDocs) => {
      if (this.worker !== w) return
      this.unheard = 0
      if (!('ev' in a)) {
        if (a.docs !== undefined || a.doc || a.state || a.faults) this.falls = 0
        this.open.get(a.id)?.(a)
      } else if (a.ev === 'state') {
        this.states.set(a.root, a.state)
        this.opts.state?.(a.root, a.state)
      }
    })
    w.on('error', (e) => this.opts.log?.(`Reading a folder’s documents stopped: ${e.message}`))
    w.on('exit', () => {
      if (this.worker !== w) return
      this.letGo()
      this.falls++
    })
    return w
  }
}
