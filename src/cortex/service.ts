// The app-thread side of Cortex. It keeps a handle on the index for what must answer at once
// (lexical search, reading, writing under the lock) and hands the slow work to worker.ts: the
// first scan, watching the folder, the safety rescan, the model download, vectors, hybrid search.
// Without a worker file (tests, the command line) the same work runs here, in small slices.

import fs from 'node:fs'
import { Worker } from 'node:worker_threads'
import { ChatIndex, rowsOf, type ChatMatch } from './chats'
import type { ChangeEvent, Embedder, Hit, SearchOptions, WriteOptions, WriteResult } from './types'
import { Vault } from './vault'
import type { ContextOptions, ContextResult } from './context'
import { releaseLease, renewLease, RENEW_MS, takeLease } from './lease'
import type { ChatsWorkerInit, FromWorker, IndexState, ToWorker, VaultWorkerInit } from './worker'

export type { IndexState } from './worker'

export interface ServiceOptions {
  root: string
  indexDir: string
  modelDir: string
  /** A name from MODELS, or false for lexical search only. */
  model: string | false
  /** The built worker.ts. Missing or null: everything runs on this thread. */
  worker?: string | null
  /** An embedder to use on this thread when there is no worker (tests). */
  embedder?: Embedder
  rescanEveryMs?: number
  threads?: number
  pauseMs?: number
  onState?: (s: IndexState) => void
  onChange?: (e: ChangeEvent) => void
}

export interface SearchResult {
  hits: Hit[]
  /** 'hybrid': words and meaning together. 'lexical': words only. */
  mode: 'hybrid' | 'lexical'
  /** Why the search was by words only, or how much of the vault meaning search covers so far. */
  note?: string
}

/** Requests to a worker, each answered once. */
class Rpc {
  private next = 1
  private waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout | null }>()
  constructor(private worker: Worker) {}

  call<T>(msg: Record<string, unknown>, timeoutMs = 0): Promise<T> {
    const id = this.next++
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            this.waiting.delete(id)
            reject(new Error('timeout'))
          }, timeoutMs)
        : null
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.worker.postMessage({ ...msg, id } as ToWorker)
    })
  }

  answer(m: { id: number; result?: unknown; error?: string }): void {
    const w = this.waiting.get(m.id)
    if (!w) return
    this.waiting.delete(m.id)
    if (w.timer) clearTimeout(w.timer)
    if (m.error !== undefined) w.reject(new Error(m.error))
    else w.resolve(m.result)
  }

  failAll(why: string): void {
    for (const w of this.waiting.values()) {
      if (w.timer) clearTimeout(w.timer)
      w.reject(new Error(why))
    }
    this.waiting.clear()
  }
}

const hasFile = (p: string | null | undefined): p is string => !!p && fs.existsSync(p)

export class CortexService {
  /** This thread's own handle: lexical search, resolve, read, write. */
  readonly local: Vault
  state: IndexState
  /** Resolves when the first pass over the notes is done. */
  readonly ready: Promise<void>
  private worker: Worker | null = null
  private rpc: Rpc | null = null
  private closed = false
  /** The app keeps this library's index: the Cortex MCP server only reads while this is renewed (lease.ts). */
  private leaseTimer: ReturnType<typeof setInterval> | null = null

  constructor(private opts: ServiceOptions) {
    const useWorker = hasFile(opts.worker)
    try {
      takeLease(opts.indexDir, 'ensemble', true)
      // The app always wins: if a reader took it while the app was busy, the app takes it back.
      this.leaseTimer = setInterval(() => {
        if (!renewLease(opts.indexDir, 'ensemble')) takeLease(opts.indexDir, 'ensemble', true)
      }, RENEW_MS)
      this.leaseTimer.unref?.()
    } catch {
      /* no lease file: a second reader may scan too, which SQLite keeps safe */
    }
    // This handle goes first: it sets up the tables, so the worker finds them ready.
    this.local = new Vault(opts.root, {
      indexDir: opts.indexDir,
      modelDir: opts.modelDir,
      embedder: useWorker ? false : (opts.embedder ?? false),
      scan: false,
      watch: !useWorker,
      rescanEveryMs: useWorker ? 0 : opts.rescanEveryMs,
    })
    const s = this.local.stats()
    this.state = { phase: 'scanning', notes: s.notes, chunks: s.chunks, vectors: 0, total: 0, model: useWorker && opts.model ? opts.model : (opts.embedder?.id ?? null) }
    this.ready = useWorker ? this.startWorker(opts.worker as string) : this.runHere()
  }

  // ───────────── the worker ─────────────

  private startWorker(file: string): Promise<void> {
    return new Promise<void>((resolve) => {
      const init: VaultWorkerInit = {
        kind: 'vault',
        root: this.opts.root,
        indexDir: this.opts.indexDir,
        model: this.opts.model,
        modelDir: this.opts.modelDir,
        threads: this.opts.threads,
        rescanEveryMs: this.opts.rescanEveryMs,
        pauseMs: this.opts.pauseMs,
      }
      let worker: Worker
      try {
        worker = new Worker(file, { workerData: init })
      } catch {
        void this.runHere().then(resolve)
        return
      }
      this.worker = worker
      this.rpc = new Rpc(worker)
      worker.on('message', (m: FromWorker) => {
        if ('id' in m) return this.rpc?.answer(m)
        if (m.ev === 'state') this.setState(m.state)
        else if (m.ev === 'scanned') {
          this.local.invalidate()
          resolve()
        } else if (m.ev === 'change') {
          this.local.invalidate()
          this.opts.onChange?.(m.change)
        }
      })
      const lost = (why: string): void => {
        if (this.worker !== worker) return
        this.worker = null
        this.rpc?.failAll(why)
        this.rpc = null
        if (this.closed) return resolve()
        // The worker is gone: carry on here, by words only, and keep the index fresh ourselves.
        this.setState({ ...this.state, phase: 'lexical', error: why })
        this.local.startWatching(this.opts.rescanEveryMs)
        void this.local.rescanAsync().catch(() => undefined).then(() => resolve())
      }
      worker.on('error', (e) => lost(e instanceof Error ? e.message : String(e)))
      worker.on('exit', (code) => lost(`The index worker stopped (${code}).`))
    })
  }

  /** No worker: the same work on this thread, giving way between batches. */
  private async runHere(): Promise<void> {
    try {
      await this.local.rescanAsync()
    } catch {
      /* closed while scanning */
    }
    if (this.closed) return
    this.local.onChange((e) => {
      this.opts.onChange?.(e)
      this.refreshLocalState()
      void this.embedHere()
    })
    this.refreshLocalState()
    void this.embedHere()
  }

  private embedding = false
  private async embedHere(): Promise<void> {
    if (!this.opts.embedder || this.embedding || this.closed) return
    this.embedding = true
    try {
      while (!this.closed && this.local.pendingTexts().length) {
        this.refreshLocalState('embedding')
        await this.local.embed({ chunk: 16, stop: () => this.closed })
      }
    } catch (e) {
      this.setState({ ...this.state, phase: 'error', error: e instanceof Error ? e.message : String(e) })
      return
    } finally {
      this.embedding = false
    }
    if (!this.closed) this.refreshLocalState()
  }

  private refreshLocalState(phase?: IndexState['phase']): void {
    const s = this.local.stats()
    const cov = this.local.coverage()
    this.setState({ phase: phase ?? (this.opts.embedder ? 'ready' : 'lexical'), notes: s.notes, chunks: s.chunks, vectors: cov.withVector, total: cov.total, model: s.model })
  }

  private setState(s: IndexState): void {
    this.state = s
    try {
      this.opts.onState?.(s)
    } catch {
      /* a listener's own problem */
    }
  }

  // ───────────── search ─────────────

  /** Words only, at once, on this thread. */
  searchLexical(query: string, opts: SearchOptions = {}): Hit[] {
    return this.local.searchLexical(query, opts)
  }

  /** Why a search ran by words only, in a sentence an agent can read; undefined when nothing needs saying. */
  private lexicalNote(): string | undefined {
    const s = this.state
    if (s.phase === 'scanning') return 'The vault is still being read into the index, so this search was by words only and may be missing notes.'
    if (s.phase === 'downloading') {
      const pct = s.download?.total ? ` (${Math.round((100 * s.download.loaded) / s.download.total)}%)` : ''
      return `Search by meaning is being set up${pct}: the language model is downloading. Until then this search matches words only, so try the note's own words.`
    }
    if (s.phase === 'embedding' && !s.vectors) return 'Search by meaning is being prepared. Until then this search matches words only, so try the note\'s own words.'
    if (s.phase === 'error') return `Search by meaning is not available (${s.error || 'the model could not be loaded'}). This search matched words only, so try the note's own words.`
    return undefined
  }

  /**
   * The best notes for a query: words and meaning together when vectors exist, words only until
   * then. Never waits long: if the worker does not answer in time, the answer is by words.
   */
  async search(query: string, opts: SearchOptions = {}, timeoutMs = 2500): Promise<SearchResult> {
    if (this.rpc && this.state.vectors > 0) {
      try {
        const r = await this.rpc.call<{ hits: Hit[]; semantic: boolean }>({ op: 'search', query, opts }, timeoutMs)
        if (r.semantic) {
          const part = this.state.total && this.state.vectors < this.state.total ? Math.round((100 * this.state.vectors) / this.state.total) : 100
          return { hits: r.hits, mode: 'hybrid', note: part < 100 ? `Search by meaning covers ${part}% of the vault so far; the rest was matched by words only.` : undefined }
        }
        return { hits: r.hits, mode: 'lexical', note: this.lexicalNote() }
      } catch {
        return { hits: this.searchLexical(query, opts), mode: 'lexical', note: 'The index was busy, so this search matched words only.' }
      }
    }
    if (!this.rpc && this.local.semanticReady) {
      const hits = await this.local.search(query, opts)
      return { hits, mode: 'hybrid' }
    }
    return { hits: this.searchLexical(query, opts), mode: 'lexical', note: this.lexicalNote() }
  }

  /**
   * The passages of the notes that answer a question, within a token budget (src/cortex/context.ts): by words and
   * meaning on the worker when vectors exist, by words on this thread otherwise or when the worker is slow.
   */
  async context(question: string, opts: ContextOptions = {}, timeoutMs = 6000): Promise<{ context: ContextResult; mode: 'hybrid' | 'lexical'; note?: string }> {
    if (this.rpc && this.state.vectors > 0) {
      try {
        const r = await this.rpc.call<{ context: ContextResult; semantic: boolean }>({ op: 'context', question, opts }, timeoutMs)
        return { context: r.context, mode: r.semantic ? 'hybrid' : 'lexical', note: r.semantic ? undefined : this.lexicalNote() }
      } catch {
        return { context: await this.local.context(question, opts), mode: 'lexical', note: 'The index was busy, so these passages were found by words only.' }
      }
    }
    return { context: await this.local.context(question, opts), mode: this.local.semanticReady ? 'hybrid' : 'lexical', note: this.local.semanticReady ? undefined : this.lexicalNote() }
  }

  /** A few texts as vectors of the vault's model (it must be ready: nothing is downloaded for this). Null when there is none. */
  async embedTexts(texts: string[], timeoutMs = 30_000): Promise<Float32Array[] | null> {
    if (this.state.phase !== 'ready' || !this.state.vectors) return null
    if (this.rpc) return this.rpc.call<Float32Array[] | null>({ op: 'embed', texts }, timeoutMs)
    return this.local.embedTexts(texts)
  }

  /** Where this vault's index is kept. */
  get indexDir(): string {
    return this.local.indexDir
  }

  // ───────────── writing ─────────────

  write(notePath: string, content: string, opts: WriteOptions): WriteResult {
    const r = this.local.write(notePath, content, opts)
    this.changed()
    return r
  }

  /** A note was written by this program some other way: index it now. */
  noted(rel: string): void {
    this.local.refresh([rel])
    this.changed()
  }

  private changed(): void {
    this.worker?.postMessage({ op: 'changed' } as ToWorker)
    if (!this.worker) {
      this.refreshLocalState()
      void this.embedHere()
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (this.leaseTimer) clearInterval(this.leaseTimer)
    this.leaseTimer = null
    releaseLease(this.opts.indexDir)
    const w = this.worker
    if (w) {
      this.worker = null
      const gone = new Promise<void>((r) => w.once('exit', () => r()))
      w.postMessage({ op: 'close' } as ToWorker)
      await Promise.race([gone, new Promise((r) => setTimeout(r, 1500))])
      await w.terminate().catch(() => undefined)
    }
    await this.local.close()
  }
}

// ───────────── chats ─────────────

export interface ChatSource {
  chatId: string
  accountId: string
  /** The rows of a transcript that is open in memory (newer than its file). */
  items: { id: string; kind: string; ts: number; text?: string }[]
}

/**
 * Chat search over the index. Transcripts on disk are read by a worker (or here, in slices, when
 * there is none); transcripts open in memory are indexed from memory, on this thread, only the
 * rows that are new.
 */
export class ChatSearch {
  readonly index: ChatIndex
  private worker: Worker | null = null
  private rpc: Rpc | null = null
  private syncing: Promise<unknown> | null = null
  private syncedAt = 0
  private closed = false
  /** How long the last search took and how many messages the index held, for the checks. */
  last = { ms: 0, rows: 0, syncMs: 0 }

  constructor(private opts: { chatsDir: string; indexDir: string; worker?: string | null; live: () => ChatSource[]; recheckMs?: number }) {
    this.index = new ChatIndex(opts.indexDir)
    if (hasFile(opts.worker)) {
      try {
        const init: ChatsWorkerInit = { kind: 'chats', chatsDir: opts.chatsDir, indexDir: opts.indexDir }
        const w = new Worker(opts.worker, { workerData: init })
        this.worker = w
        this.rpc = new Rpc(w)
        w.on('message', (m: FromWorker) => {
          if ('id' in m) this.rpc?.answer(m)
        })
        const lost = (): void => {
          if (this.worker !== w) return
          this.worker = null
          this.rpc?.failAll('The chat index worker stopped.')
          this.rpc = null
        }
        w.on('error', lost)
        w.on('exit', lost)
      } catch {
        this.worker = null
      }
    }
  }

  /** Starts reading the transcripts now, so the first search does not wait for it. */
  warm(): void {
    void this.sync(true).catch(() => undefined)
  }

  /**
   * Brings the index up to date: open transcripts from memory (cheap, every time), files on disk
   * at most every `recheckMs` (a pass that reads nothing costs a few milliseconds per hundred files).
   */
  async sync(force = false): Promise<void> {
    if (this.closed) return
    const live = this.opts.live()
    for (const s of live) {
      const last = s.items[s.items.length - 1]
      const stamp = `live:${s.items.length}:${last?.id || ''}:${last?.text?.length ?? 0}`
      if (this.index.stampOf(s.chatId, s.accountId) !== stamp) this.index.put(s.chatId, s.accountId, stamp, rowsOf(s.items))
    }
    const due = force || Date.now() - this.syncedAt >= (this.opts.recheckMs ?? 3000)
    if (!due && !this.syncing) return
    if (!this.syncing) {
      const skip = live.map((s) => `${s.chatId}\n${s.accountId}`)
      const skipSet = new Set(skip)
      const run = this.rpc
        ? this.rpc.call({ op: 'sync', skip })
        : this.index.syncFiles(this.opts.chatsDir, { skip: (c, a) => skipSet.has(`${c}\n${a}`), pause: () => new Promise((r) => setImmediate(r)) })
      this.syncing = run
        .catch(() => undefined)
        .finally(() => {
          this.syncing = null
          this.syncedAt = Date.now()
        })
    }
    await this.syncing
  }

  async search(query: string, opts: { allow?: (chatId: string) => boolean; limit?: number; now?: number } = {}): Promise<ChatMatch[]> {
    const t0 = performance.now()
    await this.sync()
    const t1 = performance.now()
    const hits = this.closed ? [] : this.index.search(query, opts)
    this.last = { ms: performance.now() - t0, rows: this.closed ? 0 : this.index.size, syncMs: t1 - t0 }
    return hits
  }

  async find(query: string, opts: { allow?: (chatId: string) => boolean; perChat?: number; limit?: number } = {}): Promise<ChatMatch[]> {
    await this.sync()
    return this.closed ? [] : this.index.find(query, opts)
  }

  /** A chat was deleted: drop its words from the index now. */
  forget(chatId: string, accountId?: string): void {
    if (!this.closed) this.index.drop(chatId, accountId)
  }

  /**
   * Words were scrubbed from the transcripts ("forget this"): empty the index so no copy of them
   * stays in its file, then fill it again from what the transcripts say now.
   */
  reset(): void {
    if (this.closed) return
    this.index.reset()
    this.syncedAt = 0
    this.warm()
  }

  async close(): Promise<void> {
    if (this.closed) return
    await this.syncing?.catch(() => undefined)
    this.closed = true
    const w = this.worker
    if (w) {
      this.worker = null
      const gone = new Promise<void>((r) => w.once('exit', () => r()))
      w.postMessage({ op: 'close' } as ToWorker)
      await Promise.race([gone, new Promise((r) => setTimeout(r, 1500))])
      await w.terminate().catch(() => undefined)
    }
    this.index.close()
  }
}
