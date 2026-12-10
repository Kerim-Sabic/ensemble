// The vault: plain Markdown files are the truth, the index beside them makes them findable.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createEmbedder, type EmbedderOptions } from './embed'
import { Indexer, isNotePath } from './indexer'
import { baseOf, chunkContext, noExt, normPath } from './parse'
import { DEFAULT_TUNING, Ranker, decompose, denseAsRanked, fuse, matchExpr, snippet, type Ranked, type Tuning } from './search'
import { DEFAULT_CONFIG, openDb, type Db } from './store'
import { hashBytes, plain as plainText, queryTerms } from './text'
import {
  ConflictError,
  type ChangeEvent,
  type Embedder,
  type Graph,
  type GraphEdge,
  type GraphNode,
  type Hit,
  type LinkRef,
  type Note,
  type ScanStats,
  type SearchOptions,
  type WriteOptions,
  type WriteResult,
} from './types'
import { VectorIndex } from './vectors'
import { blend, createReranker, DEFAULT_RERANKER, rerankable, type Reranker } from './rerank'
import { packContext, tokensOf, type ContextOptions, type ContextPassage, type ContextResult } from './context'
export { formatContext, type ContextOptions, type ContextPassage, type ContextResult } from './context'

export interface OpenOptions {
  /**
   * Folder that holds index.sqlite. Default: CORTEX_INDEX_DIR, else a folder outside the vault under
   * ~/.cortex/index. `inVault: true` puts it in <vault>/.cortex instead.
   */
  indexDir?: string
  inVault?: boolean
  /** Follow changes on disk while open. Default true. */
  watch?: boolean
  /**
   * While open, look at every note file again this often (milliseconds), in case the system dropped
   * a change event, which Windows can do. Unchanged notes are not read, so a pass is cheap (about
   * 0.2 s for 1,500 notes). Default 60000; 0 turns it off.
   */
  rescanEveryMs?: number
  /**
   * The embedding model: a name from MODELS, your own Embedder, or false for lexical search only.
   * Default: CORTEX_MODEL, else the engine's default model. Vectors are only made when embed() is called.
   */
  embedder?: Embedder | string | false
  /** Where model files are kept. */
  modelDir?: string
  /** After a change on disk, make vectors for the new text in the background. Default false. */
  autoEmbed?: boolean
  tokenizer?: string
  tuning?: Partial<Tuning>
  /** Throw the derived tables away and read every note again. Vectors are kept. */
  rebuild?: boolean
  /**
   * Look at every note file while opening. Default true. A second handle on an index that another
   * thread keeps up to date passes false, so opening costs nothing.
   */
  scan?: boolean
  /** Passed to the built-in embedder: threads, download progress. */
  embedderOptions?: EmbedderOptions
  /**
   * A cross-encoder that reorders the best results (src/cortex/rerank.ts). Default: CORTEX_RERANKER, else the
   * default reranker whenever a built-in embedding model is named (the app, the CLI, the MCP server), and none
   * for an embedder object or none (tests). CORTEX_RERANKER=off turns it off. Model files live in modelDir.
   */
  reranker?: Reranker | string | false
}

/** The model used when none is named. Chosen on the eval; see README. */
export const DEFAULT_MODEL = 'multilingual-e5-small'

interface NoteMeta {
  id: number
  path: string
  lpath: string
  title: string
  folder: string
  type: string | null
  status: string | null
  updated: string | null
  mtime: number
}

export function defaultIndexDir(root: string): string {
  if (process.env.CORTEX_INDEX_DIR) return process.env.CORTEX_INDEX_DIR
  const id = createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 10)
  return path.join(os.homedir(), '.cortex', 'index', `${path.basename(root).replace(/[^\w.-]+/g, '_')}-${id}`)
}

export class Vault {
  readonly root: string
  readonly indexDir: string
  /** What the scan at opening found. */
  lastScan: ScanStats
  tuning: Tuning
  private db: Db
  private indexer: Indexer
  private ranker: Ranker
  private embedder: Embedder | null
  private reranker: Reranker | null
  private vectors: VectorIndex | null
  private listeners = new Set<(e: ChangeEvent) => void>()
  private subscription: fs.FSWatcher | null = null
  private pending = new Set<string>()
  private flushTimer: NodeJS.Timeout | null = null
  private rescanTimer: NodeJS.Timeout | null = null
  private safetyTimer: NodeJS.Timeout | null = null
  private metaCache: Map<number, NoteMeta> | null = null
  /** Rewire's wiring (wiring.json beside the index), as note ids: read again when the file or the notes change. */
  private wires: { mtime: number; checked: number; meta: Map<number, NoteMeta>; near: Map<number, [number, number][]> } | null = null
  private autoEmbed: boolean
  private embedding: Promise<unknown> | null = null
  private closed = false
  /** How long a write waits for another writer of the same note before giving up. */
  lockTimeoutMs = 3000
  /** Resolves when the file watcher is running (or could not be started). */
  readonly ready: Promise<void>

  constructor(root: string, opts: OpenOptions = {}) {
    this.root = path.resolve(root)
    if (!fs.existsSync(this.root) || !fs.statSync(this.root).isDirectory()) throw new Error(`No folder at ${this.root}.`)
    this.indexDir = path.resolve(opts.indexDir || (opts.inVault ? path.join(this.root, '.cortex') : defaultIndexDir(this.root)))
    this.tuning = { ...DEFAULT_TUNING, ...opts.tuning }
    this.db = openDb(this.indexDir, { tokenizer: opts.tokenizer || DEFAULT_CONFIG.tokenizer }, !!opts.rebuild)
    this.indexer = new Indexer(this.db, this.root)
    this.ranker = new Ranker(this.db)
    const e = opts.embedder ?? process.env.CORTEX_MODEL ?? DEFAULT_MODEL
    this.embedder = e === false || e === 'none' ? null : typeof e === 'string' ? createEmbedder(e, { cacheDir: opts.modelDir, ...opts.embedderOptions }) : e
    this.vectors = this.embedder ? new VectorIndex(this.db, this.embedder.id, this.embedder.dim) : null
    const envR = process.env.CORTEX_RERANKER
    const r = opts.reranker ?? (envR ? (envR === 'off' || envR === 'none' ? false : envR) : typeof e === 'string' && e !== 'none' ? DEFAULT_RERANKER : false)
    this.reranker = r === false ? null : typeof r === 'string' ? createReranker(r, { cacheDir: opts.modelDir ?? opts.embedderOptions?.cacheDir, threads: opts.embedderOptions?.threads }) : r
    this.autoEmbed = !!opts.autoEmbed
    // A full pass at opening: the watcher only tells us about changes made while we are running,
    // and Windows can drop events.
    if (opts.scan === false) this.lastScan = { added: 0, changed: 0, removed: 0, unchanged: 0, chunks: 0, ms: 0 }
    else {
      const s = this.indexer.scan()
      this.lastScan = { added: s.added, changed: s.changed, removed: s.removed, unchanged: s.unchanged, chunks: s.chunks, ms: s.ms }
    }
    this.ready = opts.watch === false ? Promise.resolve() : this.follow()
    this.rescanEvery(opts.rescanEveryMs ?? (opts.watch === false ? 0 : 60_000))
  }

  private rescanEvery(every: number): void {
    if (this.safetyTimer) clearInterval(this.safetyTimer)
    this.safetyTimer = null
    if (every > 0) {
      this.safetyTimer = setInterval(() => {
        if (!this.closed) void this.rescanAsync().catch(() => undefined)
      }, every)
      this.safetyTimer.unref()
    }
  }

  /** Starts following the folder on a handle that was opened without it. */
  startWatching(rescanEveryMs = 60_000): void {
    if (this.closed) return
    if (!this.subscription) void this.follow()
    this.rescanEvery(rescanEveryMs)
  }

  /** Stops following the folder (another program keeps the index up to date now; see lease.ts). */
  stopWatching(): void {
    this.subscription?.close()
    this.subscription = null
    this.rescanEvery(0)
  }

  // ───────────── following the disk ─────────────

  // Node's own watcher (no native module to ship). It reports a path and little else, so each
  // event is checked against the disk; the safety rescan covers what the system drops.
  private async follow(): Promise<void> {
    try {
      const w = fs.watch(this.root, { recursive: true }, (_event, name) => {
        if (!name || this.closed) return
        const abs = path.join(this.root, String(name))
        this.heard(abs, fs.existsSync(abs) ? 'update' : 'delete')
      })
      w.on('error', () => {
        w.close()
        if (this.subscription === w) this.subscription = null
      })
      this.subscription = w
    } catch {
      this.subscription = null
    }
  }

  private heard(abs: string, type: 'create' | 'update' | 'delete'): void {
    const rel = normPath(path.relative(this.root, abs))
    if (!rel || rel.startsWith('..')) return
    if (rel.split('/').some((seg) => seg.startsWith('.') || seg === 'node_modules')) return
    if (/\.md$/i.test(rel)) {
      this.pending.add(rel)
      if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 150)
      return
    }
    // Not a note. A folder that was renamed, moved or removed changes many notes at once and the
    // system may report only the folder. Media files (anything with an ordinary extension) are ignored.
    let folder = false
    if (type === 'delete') {
      folder = !!this.db.prepare('select 1 from notes where instr(path, ?) = 1 limit 1').get(`${rel}/`)
    } else if (!/\.[a-z0-9]{1,8}$/i.test(rel)) {
      folder = true
    } else {
      try {
        folder = fs.statSync(abs).isDirectory()
      } catch {
        folder = false
      }
    }
    if (folder && !this.rescanTimer) {
      this.rescanTimer = setTimeout(() => {
        this.rescanTimer = null
        if (!this.closed) this.rescan()
      }, 500)
    }
  }

  private flush(): void {
    this.flushTimer = null
    if (this.closed || !this.pending.size) return
    const paths = [...this.pending]
    this.pending.clear()
    this.applied(this.indexer.update(paths))
  }

  private applied(r: { changedPaths: string[]; removedPaths: string[] }): void {
    if (!r.changedPaths.length && !r.removedPaths.length) return
    this.metaCache = null
    this.ranker.invalidate()
    this.vectors?.invalidate()
    for (const cb of this.listeners) {
      try {
        cb({ changed: r.changedPaths, removed: r.removedPaths })
      } catch {
        /* a listener's own problem */
      }
    }
    if (this.autoEmbed && this.embedder && r.changedPaths.length && !this.embedding) {
      this.embedding = this.embed()
        .catch(() => undefined)
        .finally(() => {
          this.embedding = null
        })
    }
  }

  /** Another handle changed the index: forget what this one remembers of it. */
  invalidate(): void {
    this.metaCache = null
    this.ranker.invalidate()
    this.vectors?.invalidate()
  }

  /** Looks at every note file again. Cheap when little changed: unchanged notes are not read. */
  rescan(): ScanStats {
    const s = this.indexer.scan()
    this.applied(s)
    return { added: s.added, changed: s.changed, removed: s.removed, unchanged: s.unchanged, chunks: s.chunks, ms: s.ms }
  }

  /** The same pass without holding the thread: other work runs between batches of notes. */
  async rescanAsync(): Promise<ScanStats> {
    const s = await this.indexer.scanAsync()
    if (!this.closed) this.applied(s)
    return { added: s.added, changed: s.changed, removed: s.removed, unchanged: s.unchanged, chunks: s.chunks, ms: s.ms }
  }

  /** Brings named notes up to date now, without waiting for the watcher. */
  refresh(paths: string[]): void {
    this.applied(this.indexer.update(paths))
  }

  onChange(cb: (e: ChangeEvent) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  // ───────────── counts ─────────────

  /** Every note in the index, as paths relative to the vault. */
  paths(): string[] {
    return this.db.prepare<[], string>('select path from notes order by path').pluck().all()
  }

  stats(): { notes: number; chunks: number; links: number; vectors: number; model: string | null; indexBytes: number } {
    const n = (sql: string, ...args: unknown[]): number => (this.db.prepare(sql).pluck().get(...args) as number) || 0
    let indexBytes = 0
    try {
      indexBytes = fs.statSync(path.join(this.indexDir, 'index.sqlite')).size
    } catch {
      /* not there yet */
    }
    return {
      notes: n('select count(*) from notes'),
      chunks: n('select count(*) from chunks'),
      links: n('select count(*) from links'),
      vectors: this.vectors ? this.vectors.coverage().withVector : 0,
      model: this.embedder?.id ?? null,
      indexBytes,
    }
  }

  private meta(): Map<number, NoteMeta> {
    if (!this.metaCache) {
      const m = new Map<number, NoteMeta>()
      for (const r of this.db.prepare<[], NoteMeta>('select id, path, lpath, title, folder, type, status, updated, mtime from notes').iterate()) m.set(r.id, r)
      this.metaCache = m
    }
    return this.metaCache
  }

  // ───────────── vectors ─────────────

  /** How many chunks with text have a vector, and how many there are. */
  coverage(): { withVector: number; total: number } {
    return this.vectors ? this.vectors.coverage() : { withVector: 0, total: 0 }
  }

  /** True when dense search can run: a model is set and vectors exist. */
  get semanticReady(): boolean {
    return !!this.vectors && this.vectors.size > 0
  }

  /** Makes vectors for every chunk that has none. Safe to stop and run again: it carries on. */
  async embed(opts: { onProgress?: (done: number, total: number) => void; chunk?: number; pauseMs?: number; stop?: () => boolean } = {}): Promise<{ embedded: number; ms: number }> {
    if (!this.embedder || !this.vectors) throw new Error('No embedding model is set for this vault.')
    const t0 = performance.now()
    const todo = this.vectors.pending()
    const step = opts.chunk ?? 64
    for (let i = 0; i < todo.length; i += step) {
      if (this.closed) break
      const part = todo.slice(i, i + step)
      const vecs = await this.embedder.embedDocuments(part.map((p) => `${chunkContext(p.note.path, p.note.title, p.heading)}\n${p.text}`))
      this.vectors.put(part.map((p, k) => ({ thash: p.thash, vec: vecs[k] })))
      opts.onProgress?.(Math.min(i + step, todo.length), todo.length)
      if (opts.stop?.()) break
      // Leave the processor to whatever else the computer is doing.
      if (opts.pauseMs) await new Promise((r) => setTimeout(r, opts.pauseMs))
    }
    return { embedded: todo.length, ms: performance.now() - t0 }
  }

  /** Stores vectors computed elsewhere (a one-time bulk run on a GPU), keyed by the chunk text hash. */
  importVectors(items: { thash: string; vec: Float32Array }[]): void {
    if (!this.vectors) throw new Error('No embedding model is set for this vault.')
    this.vectors.put(items)
  }

  /** The chunks that still need a vector, with the exact text the model should see. */
  pendingTexts(): { thash: string; text: string }[] {
    if (!this.vectors) return []
    return this.vectors.pending().map((p) => ({ thash: p.thash, text: `${chunkContext(p.note.path, p.note.title, p.heading)}\n${p.text}` }))
  }

  /** The size of the vectors this vault's model makes. */
  get dim(): number {
    if (!this.embedder) throw new Error('No embedding model is set for this vault.')
    return this.embedder.dim
  }

  /** Re-embeds a sample of chunks on this machine and compares with the stored vectors (a GPU run, say). */
  async checkVectors(n = 20): Promise<{ checked: number; min: number; mean: number }> {
    if (!this.embedder || !this.vectors) throw new Error('No embedding model is set for this vault.')
    const rows = this.db
      .prepare<[string, number, number], { thash: string; vec: Uint8Array; path: string; title: string; heading: string; text: string }>(
        `select c.thash, v.vec, n.path, n.title, c.heading, c.text from chunks c join notes n on n.id = c.note_id
         join vectors v on v.thash = c.thash and v.model = ? and v.dim = ? where length(c.text) > 0 group by c.thash order by c.thash limit ?`,
      )
      .all(this.embedder.id, this.embedder.dim, n)
    const fresh = await this.embedder.embedDocuments(rows.map((r) => `${chunkContext(r.path, r.title, r.heading)}\n${r.text}`))
    const sims = rows.map((r, i) => {
      const stored = new Float32Array(r.vec.slice().buffer, 0, this.embedder!.dim)
      let dot = 0
      for (let d = 0; d < stored.length; d++) dot += stored[d] * fresh[i][d]
      return dot
    })
    return { checked: sims.length, min: Math.min(...sims), mean: sims.reduce((a, b) => a + b, 0) / (sims.length || 1) }
  }

  /** A few texts as vectors of this vault's model, the way notes are embedded. Null when no model is set. */
  async embedTexts(texts: string[]): Promise<Float32Array[] | null> {
    return this.embedder ? this.embedder.embedDocuments(texts) : null
  }

  /** Loads the embedding model (downloading it the first time), whether or not vectors exist yet. */
  async loadModel(): Promise<void> {
    await this.embedder?.embedQuery('warm up')
  }

  /**
   * Makes sure text that was removed from the notes is gone from the index file too, not just
   * unreachable: the search tables are merged, the file is rewritten without its free pages, and
   * the write-ahead log is emptied. For "forget this".
   */
  purge(): void {
    this.db.exec("insert into fts(fts) values('optimize'); insert into nfts(nfts) values('optimize');")
    this.db.exec('vacuum')
    this.db.exec('pragma wal_checkpoint(truncate)')
  }

  /** Loads the embedding model and the vectors now, so the first search is as fast as the rest. */
  async warm(): Promise<void> {
    if (this.embedder && this.semanticReady) await this.embedder.embedQuery('warm up')
    // A reranker that cannot load (offline at the first start) leaves search as it was.
    if (this.reranker && this.semanticReady) await this.reranker.warm().catch(() => undefined)
  }

  // ───────────── search ─────────────

  /** Lexical ranking only, without waiting on anything. */
  searchLexical(query: string, opts: SearchOptions = {}): Hit[] {
    return this.finish(query, this.listsFor(query, opts, null, 'lexical'), opts)
  }

  async search(query: string, opts: SearchOptions = {}): Promise<Hit[]> {
    const mode = opts.mode ?? 'auto'
    const want = Math.max(1, Math.min(opts.limit ?? 8, 50))
    const top = this.tuning.rerankTop
    const terms = queryTerms(query).length
    const rr = this.reranker && top > 0 && terms && opts.rerank !== false && mode !== 'semantic' && rerankable(query) ? this.reranker : null
    // Not loaded yet (the first search after starting): start loading, and answer now in the first-stage order.
    if (rr && !rr.ready) rr.warm().catch(() => undefined)
    const use = rr?.ready ? rr : null
    const o = { ...opts, limit: use ? Math.max(want, top) : want }
    let hits: Hit[]
    if (mode === 'lexical' || (mode === 'auto' && !this.semanticReady) || !terms) hits = this.searchLexical(query, o)
    else {
      if (!this.embedder || !this.vectors || !this.semanticReady) throw new Error('Semantic search needs vectors: run "cortex index --embed" first.')
      const parts = this.tuning.subWeight ? decompose(query) : []
      // One batch of query vectors: the whole question and each part of it.
      const vecs = new Map<string, Float32Array>()
      for (const q of [query, ...parts]) vecs.set(q, await this.embedder.embedQuery(q))
      hits = this.finish(query, this.listsFor(query, opts, vecs, mode === 'semantic' ? 'semantic' : 'both'), o)
    }
    return (use ? await this.rerank(use, query, hits, top) : hits).slice(0, want)
  }

  /**
   * The passages that answer a question, within a token budget, best first: the matching part of each of the
   * best notes, and other parts of the very best notes that also carry the question's words. With the reranker
   * loaded, it reads every candidate passage with the question too. Near-duplicates and overlaps are dropped and
   * a long passage is cut to the lines that matter (context.ts). Each passage says its path, heading and lines.
   */
  async context(question: string, opts: ContextOptions = {}): Promise<ContextResult> {
    const hits = await this.search(question, { limit: 15, folder: opts.folder })
    if (!hits.length || !queryTerms(question).length) return { question, passages: [], tokens: 0, more: false }
    this.chunksStmt ??= this.db.prepare<[string], { heading: string; line: number; text: string }>(
      'select c.heading, c.line, c.text from chunks c join notes n on n.id = c.note_id where n.path = ? and length(c.text) > 0 order by c.ord',
    )
    const terms = queryTerms(question)
    const share = (text: string): number => {
      const low = plainText(text)
      return terms.filter((t) => low.includes(t)).length / terms.length
    }
    const cands: ContextPassage[] = []
    // A chunk is its paragraphs joined; the passage handed over is the note's own lines, found in the file, so
    // its line numbers are exact and read(path, line) opens it there.
    const files = new Map<string, string[] | null>()
    const linesOf = (rel: string): string[] | null => {
      if (!files.has(rel)) {
        try {
          files.set(rel, fs.readFileSync(path.join(this.root, rel), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/))
        } catch {
          files.set(rel, null)
        }
      }
      return files.get(rel)!
    }
    const locate = (rel: string, c: { line: number; text: string }): { line: number; endLine: number; text: string } => {
      const body = c.text.split('\n').map((l) => l.trim()).filter(Boolean)
      const lines = linesOf(rel)
      const fallback = { line: c.line, endLine: c.line + c.text.split('\n').length - 1, text: c.text }
      if (!lines || !body.length) return fallback
      const first = body[0].slice(0, 60)
      const last = body[body.length - 1].slice(-60)
      let s = Math.max(0, c.line - 1)
      const stop = Math.min(lines.length, s + 400)
      while (s < stop && !lines[s].includes(first)) s++
      if (s >= stop) return fallback
      let e = s
      for (let i = s; i < Math.min(lines.length, s + body.length * 3 + 50); i++) if (lines[i].includes(last)) e = i
      if (e - s + 1 < body.length) e = Math.min(lines.length - 1, s + body.length - 1)
      return { line: s + 1, endLine: e + 1, text: lines.slice(s, e + 1).join('\n') }
    }
    const add = (h: Hit, c: { heading: string; line: number; text: string }, score: number): void => {
      const at = locate(h.path, c)
      cands.push({ path: h.path, title: h.title, heading: c.heading || undefined, ...at, score, tokens: tokensOf(at.text) })
    }
    hits.forEach((h, rank) => {
      const chunks = this.chunksStmt!.all(h.path)
      if (!chunks.length) return
      const primary = chunks.find((c) => c.line === h.line) ?? chunks[0]
      add(h, primary, 1 / (3 + rank))
      if (rank >= 5) return
      // Other parts of a top note that hold most of the question's words.
      chunks
        .filter((c) => c !== primary)
        .map((c) => ({ c, s: share(c.text) }))
        .filter((x) => x.s >= 0.5)
        .sort((a, b) => b.s - a.s)
        .slice(0, 2)
        .forEach((x) => add(h, x.c, (0.5 * x.s) / (3 + rank)))
    })
    cands.sort((a, b) => b.score - a.score)
    const rr = this.reranker?.ready && this.tuning.rerankTop > 0 && rerankable(question) ? this.reranker : null
    if (rr && cands.length > 1) {
      const head = cands.slice(0, 12)
      try {
        const scores = await rr.score(question, head.map((p) => `${p.title}${p.heading ? ` > ${p.heading}` : ''}\n${p.text}`))
        const order = blend(scores, this.tuning.rerankWeight, this.tuning.rerankK)
        // What the reranker finds far less relevant than the best passage stays out, and so does everything
        // it did not read (ranked below the passages it read).
        const best = Math.max(...scores)
        const re = order.filter((i) => scores[i] >= best - this.tuning.contextGap).map((i, k) => ({ ...head[i], score: 1 / (1 + k) }))
        cands.splice(0, cands.length, ...re)
      } catch {
        /* the first order stands */
      }
    }
    return packContext(question, cands, opts)
  }
  private chunksStmt: { all(p: string): { heading: string; line: number; text: string }[] } | null = null

  /** The reranker reads the question with each of the best `top` results' matching passage and reorders them. */
  private async rerank(rr: Reranker, query: string, hits: Hit[], top: number): Promise<Hit[]> {
    const head = hits.slice(0, top)
    if (head.length < 2) return hits
    this.passageStmt ??= this.db.prepare<[string, number], { text: string }>(
      'select c.text from chunks c join notes n on n.id = c.note_id where n.path = ? and c.line = ? order by c.ord limit 1',
    )
    const passages = head.map((h) => `${h.title}${h.heading ? ` > ${h.heading}` : ''}
${this.passageStmt!.get(h.path, h.line ?? 0)?.text ?? h.snippet}`)
    let scores: number[]
    try {
      scores = await rr.score(query, passages)
    } catch {
      return hits
    }
    const order = blend(scores, this.tuning.rerankWeight, this.tuning.rerankK)
    return [...order.map((i) => head[i]), ...hits.slice(top)]
  }
  private passageStmt: { get(p: string, line: number): { text: string } | undefined } | null = null

  /**
   * The ranked lists a query is made of: lexical lists, a dense list when vectors are given, and the
   * same for each part of a multi-part question at the weight in `tuning.subWeight`.
   */
  private listsFor(
    query: string,
    opts: SearchOptions,
    vecs: Map<string, Float32Array> | null,
    use: 'lexical' | 'semantic' | 'both',
  ): { items: Ranked[]; weight: number }[] {
    const prefix = this.folderPrefix(opts.folder)
    const meta = prefix ? this.meta() : null
    const allow = meta ? (id: number): boolean => !!meta.get(id)?.lpath.startsWith(prefix!) : undefined
    const t = this.tuning
    const one = (q: string, scale: number): { items: Ranked[]; weight: number }[] => {
      const lists: { items: Ranked[]; weight: number }[] = []
      if (use !== 'semantic') {
        const expr = matchExpr(q, t)
        if (expr) {
          if (t.wChunk) lists.push({ items: this.ranker.chunkList(expr, t, allow), weight: t.wChunk * scale })
          if (t.wNote) lists.push({ items: this.ranker.noteList(expr, t, prefix), weight: t.wNote * scale })
        }
      }
      const v = vecs?.get(q)
      if (v && this.vectors && use !== 'lexical') lists.push({ items: denseAsRanked(this.vectors.search(v, t.depth, allow)), weight: (use === 'semantic' ? 1 : t.wDense) * scale })
      return lists
    }
    const lists = one(query, 1)
    if (t.subWeight) for (const part of decompose(query)) lists.push(...one(part, t.subWeight))
    return lists
  }

  /**
   * The separate ranked lists behind a search, as note paths, best first: for the whole query and for
   * each part of a multi-part question. For tuning and for explaining a result; search() is what callers use.
   */
  async lists(
    query: string,
    depth = this.tuning.depth,
  ): Promise<{ chunk: string[]; note: string[]; dense: string[]; subs: { chunk: string[]; note: string[]; dense: string[] }[] }> {
    const meta = this.meta()
    const t = { ...this.tuning, depth }
    const paths = (items: Ranked[]): string[] => items.map((r) => meta.get(r.noteId)?.path).filter((p): p is string => !!p)
    const of = async (q: string): Promise<{ chunk: string[]; note: string[]; dense: string[] }> => {
      const expr = matchExpr(q, t)
      let dense: Ranked[] = []
      if (this.embedder && this.vectors && this.semanticReady) dense = denseAsRanked(this.vectors.search(await this.embedder.embedQuery(q), depth))
      return { chunk: expr ? paths(this.ranker.chunkList(expr, t)) : [], note: expr ? paths(this.ranker.noteList(expr, t)) : [], dense: paths(dense) }
    }
    const subs: { chunk: string[]; note: string[]; dense: string[] }[] = []
    for (const part of decompose(query)) subs.push(await of(part))
    return { ...(await of(query)), subs }
  }

  /**
   * What the last kept Rewire found: for a note, the notes it is most strongly wired to. The file is
   * written by Rewire (src/cortex/organize.ts, the Wiring shape) beside the index; without it search
   * is exactly what it was.
   */
  private wiring(): Map<number, [number, number][]> | null {
    const meta = this.meta()
    const now = Date.now()
    if (this.wires && this.wires.meta === meta && now - this.wires.checked < 2000) return this.wires.near
    const file = path.join(this.indexDir, 'wiring.json')
    let mtime = 0
    try {
      mtime = fs.statSync(file).mtimeMs
    } catch {
      this.wires = { mtime: 0, checked: now, meta, near: new Map() }
      return null
    }
    if (this.wires && this.wires.meta === meta && this.wires.mtime === mtime) {
      this.wires.checked = now
      return this.wires.near
    }
    const near = new Map<number, [number, number][]>()
    try {
      const w = JSON.parse(fs.readFileSync(file, 'utf8')) as { paths: string[]; near: number[][] }
      const idOf = new Map<string, number>()
      for (const m of meta.values()) idOf.set(m.path, m.id)
      const ids = w.paths.map((p) => idOf.get(p))
      w.near.forEach((row, i) => {
        const from = ids[i]
        if (from === undefined) return
        const out: [number, number][] = []
        for (let k = 0; k + 1 < row.length; k += 2) {
          const to = ids[row[k]]
          if (to !== undefined) out.push([to, row[k + 1] / 1000])
        }
        if (out.length) near.set(from, out)
      })
    } catch {
      /* unreadable: search goes on without it */
    }
    this.wires = { mtime, checked: now, meta, near }
    return near
  }

  /**
   * The best matches lift the notes they are strongly wired to, among the notes the query found.
   * A lifted note never passes the match that lifted it: the wiring brings a note's neighbours up
   * beside it, it does not put them in its place.
   */
  private spread(ranked: Ranked[]): void {
    const t = this.tuning
    const near = t.wire > 0 ? this.wiring() : null
    if (!near || !near.size) return
    const at = new Map<number, Ranked>()
    for (const r of ranked) at.set(r.noteId, r)
    const add = new Map<number, { by: number; under: number }>()
    ranked.slice(0, t.wireTop).forEach((r, rank) => {
      for (const [to, strength] of near.get(r.noteId) || []) {
        const it = at.get(to)
        if (strength < t.wireMin || !it || it.score >= r.score) continue
        const had = add.get(to) || { by: 0, under: 0 }
        had.by += (t.wire * strength) / (t.rrfK + rank + 1)
        had.under = Math.max(had.under, r.score)
        add.set(to, had)
      }
    })
    if (!add.size) return
    for (const [id, x] of add) {
      const it = at.get(id)!
      it.score = Math.min(it.score + x.by, x.under * 0.999)
    }
    ranked.sort((a, b) => b.score - a.score)
  }

  private folderPrefix(folder?: string): string | undefined {
    const f = folder ? normPath(folder).toLowerCase() : ''
    return f ? `${f}/` : undefined
  }

  private finish(query: string, lists: { items: Ranked[]; weight: number }[], opts: SearchOptions): Hit[] {
    const limit = Math.max(1, Math.min(opts.limit ?? 8, 50))
    const meta = this.meta()
    const prefix = this.folderPrefix(opts.folder)
    const terms = queryTerms(query)
    if (!terms.length) {
      // Nothing to look for: show what changed most recently instead.
      return [...meta.values()]
        .filter((m) => !prefix || m.lpath.startsWith(prefix))
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, limit)
        .map((m) => this.hit(m, undefined, [], 0))
    }
    const ranked = fuse(lists, this.tuning.rrfK)
    this.spread(ranked)
    if (this.tuning.titleBonus) {
      const exact = new Set(this.ranker.exact(query))
      if (exact.size) {
        for (const r of ranked) if (exact.has(r.noteId)) r.score += this.tuning.titleBonus
        for (const id of exact) if (!ranked.some((r) => r.noteId === id) && (!prefix || meta.get(id)?.lpath.startsWith(prefix))) ranked.push({ noteId: id, score: this.tuning.titleBonus })
        ranked.sort((a, b) => b.score - a.score)
      }
    }
    const out: Hit[] = []
    for (const r of ranked) {
      const m = meta.get(r.noteId)
      if (!m) continue
      out.push(this.hit(m, r.chunkId, terms, r.score))
      if (out.length >= limit) break
    }
    return out
  }

  /** The best matches with the full text of the matching part, for a reranker to read. */
  async candidates(query: string, opts: SearchOptions = {}): Promise<(Hit & { text: string })[]> {
    const hits = await this.search(query, opts)
    return hits.map((h) => {
      const row = this.db
        .prepare<[string, number], { text: string }>(
          'select c.text from chunks c join notes n on n.id = c.note_id where n.path = ? and c.line = ? order by c.ord limit 1',
        )
        .get(h.path, h.line ?? 0)
      return { ...h, text: row?.text ?? h.snippet }
    })
  }

  private chunkStmts: { byId: any; first: any } | null = null
  private chunkById(id: number): { heading: string; line: number; text: string } | undefined {
    this.chunkStmts ??= {
      byId: this.db.prepare('select heading, line, text from chunks where id = ?'),
      first: this.db.prepare('select heading, line, text from chunks where note_id = ? order by ord limit 1'),
    }
    return this.chunkStmts.byId.get(id)
  }
  private firstChunk(noteId: number): { heading: string; line: number; text: string } | undefined {
    this.chunkById(-1)
    return this.chunkStmts!.first.get(noteId)
  }

  private hit(m: NoteMeta, chunkId: number | undefined, terms: string[], score: number): Hit {
    const c = (chunkId !== undefined ? this.chunkById(chunkId) : undefined) ?? this.firstChunk(m.id)
    return {
      path: m.path,
      title: m.title,
      folder: m.folder,
      heading: c?.heading || undefined,
      snippet: c ? snippet(c.text, terms) : '',
      score: Math.round(score * 1e5) / 1e5,
      type: m.type ?? undefined,
      status: m.status ?? undefined,
      updated: m.updated ?? undefined,
      line: c?.line,
    }
  }

  // ───────────── reading ─────────────

  private byPath(rel: string): NoteMeta | undefined {
    return this.db.prepare<[string], NoteMeta>('select id, path, lpath, title, folder, type, status, updated, mtime from notes where path = ?').get(rel)
  }

  /** Turns a path, a title or a [[link]] into the notes it could mean. */
  resolve(ref: string): string[] {
    let r = ref.trim().replace(/^!?\[\[|\]\]$/g, '')
    r = r.split('|')[0].split('#')[0].trim()
    if (path.isAbsolute(r)) {
      const relative = path.relative(this.root, r)
      if (relative.startsWith('..') || path.isAbsolute(relative)) return []
      r = relative
    }
    r = noExt(normPath(r)).toLowerCase()
    if (!r) return []
    const exact = this.db.prepare<[string], string>('select path from notes where lpath = ?').pluck().all(r)
    if (exact.length) return exact
    const base = r.slice(r.lastIndexOf('/') + 1)
    const byName = this.db
      .prepare<[string, string], string>(
        `select path from notes where base = ? or exists (select 1 from json_each(notes.aliases) a where lower(a.value) = ?) order by length(path)`,
      )
      .pluck()
      .all(base, base)
    if (byName.length) return byName
    return this.db
      .prepare<[string], string>(`select path from notes where instr(lower(title), ?) > 0 order by length(title) limit 6`)
      .pluck()
      .all(base)
  }

  read(rel: string, fromLine = 1, maxChars = 24000): Note | null {
    const p = normPath(rel)
    const abs = path.join(this.root, p)
    let buf: Buffer
    try {
      buf = fs.readFileSync(abs)
    } catch {
      return null
    }
    // Make sure what the index says about this note matches what was just read.
    this.refresh([p])
    const m = this.byPath(p)
    if (!m) return null
    const text = buf.toString('utf8').replace(/^﻿/, '')
    const lines = text.split(/\r?\n/)
    const start = Math.max(0, Math.min(lines.length, fromLine - 1))
    let out = ''
    let i = start
    for (; i < lines.length && out.length + lines[i].length < maxChars; i++) out += `${lines[i]}\n`
    const truncated = i < lines.length
    if (truncated) out += `\n… ${lines.length - i} more lines. Read on from line ${i + 1}.`
    const links = [...new Set(this.outlinks(p).map((l) => l.path ?? l.target))].slice(0, 60)
    const backlinks = [...new Set(this.backlinks(p).map((l) => l.path as string))].slice(0, 60)
    return { path: p, title: m.title, content: out, truncated, links, backlinks, mtime: m.mtime, hash: hashBytes(buf), lines: lines.length }
  }

  /** Links written in this note. `path` is set when the link points to a note that exists. */
  outlinks(rel: string): LinkRef[] {
    return this.db
      .prepare<[string], { target: string; heading: string | null; embed: number; line: number; path: string | null }>(
        `select l.target, l.heading, l.embed, l.line, d.path from links l join notes s on s.id = l.src left join notes d on d.id = l.dst
         where s.path = ? order by l.line`,
      )
      .all(normPath(rel))
      .map((r) => ({ path: r.path ?? undefined, target: r.target, heading: r.heading ?? undefined, embed: !!r.embed, line: r.line }))
  }

  /** Links in other notes that point to this one. `path` is the note the link is written in. */
  backlinks(rel: string): LinkRef[] {
    return this.db
      .prepare<[string], { target: string; heading: string | null; embed: number; line: number; path: string }>(
        `select l.target, l.heading, l.embed, l.line, s.path from links l join notes d on d.id = l.dst join notes s on s.id = l.src
         where d.path = ? and s.id <> d.id order by s.path, l.line`,
      )
      .all(normPath(rel))
      .map((r) => ({ path: r.path, target: r.target, heading: r.heading ?? undefined, embed: !!r.embed, line: r.line }))
  }

  /** Frontmatter properties of a note, as written. */
  properties(rel: string): Record<string, string | string[]> | null {
    const row = this.db.prepare<[string], string>('select props from notes where path = ?').pluck().get(normPath(rel))
    return row ? (JSON.parse(row) as Record<string, string | string[]>) : null
  }

  /**
   * The whole link graph in one call: every note and every link, including links that point to no
   * note (their `target` is undefined). Self-links are included as edges and do not count in `inlinks`.
   * One pass over the index; no files are read.
   */
  graph(): Graph {
    const tagRows = this.db
      .prepare<[], { note_id: number; value: string }>(`select note_id, value from props where key in ('tags', 'tag') order by rowid`)
      .all()
    const tags = new Map<number, string[]>()
    for (const r of tagRows) {
      // "tags: a, b" written as one scalar, or "#a #b", still means several tags.
      for (const t of r.value.split(/[,\s]+/)) {
        const clean = t.replace(/^#/, '').trim()
        if (!clean) continue
        const list = tags.get(r.note_id)
        if (list) list.push(clean)
        else tags.set(r.note_id, [clean])
      }
    }
    const dates = new Map<number, string>()
    for (const r of this.db.prepare<[], { note_id: number; value: string }>(`select note_id, value from props where key = 'created' order by rowid`).iterate()) {
      if (!dates.has(r.note_id)) dates.set(r.note_id, r.value)
    }
    const out = new Map<number, number>()
    const inn = new Map<number, number>()
    const edges: GraphEdge[] = []
    const rows = this.db
      .prepare<[], { s: string; d: string | null; src: number; dst: number | null; target: string; embed: number; line: number }>(
        `select s.path as s, d.path as d, l.src, l.dst, l.target, l.embed, l.line from links l
         join notes s on s.id = l.src left join notes d on d.id = l.dst order by s.path, l.line, l.rowid`,
      )
      .all()
    for (const r of rows) {
      edges.push({ source: r.s, target: r.d ?? undefined, targetRaw: r.target, embed: !!r.embed, line: r.line })
      if (r.dst !== null) {
        out.set(r.src, (out.get(r.src) || 0) + 1)
        if (r.dst !== r.src) inn.set(r.dst, (inn.get(r.dst) || 0) + 1)
      }
    }
    const nodes: GraphNode[] = this.db
      .prepare<[], { id: number; path: string; title: string; folder: string; type: string | null; status: string | null; updated: string | null; props: string }>(
        'select id, path, title, folder, type, status, updated, props from notes order by path',
      )
      .all()
      .map((n) => ({
        path: n.path,
        title: n.title,
        folder: n.folder,
        type: n.type ?? undefined,
        status: n.status ?? undefined,
        tags: tags.get(n.id) ?? [],
        created: dates.get(n.id),
        updated: n.updated ?? undefined,
        links: out.get(n.id) || 0,
        inlinks: inn.get(n.id) || 0,
        props: JSON.parse(n.props) as Record<string, string | string[]>,
      }))
    return { nodes, edges }
  }

  // ───────────── writing ─────────────

  /** Where a relative note path lands on disk, or an error for paths that must not be written. */
  private target(input: string): { rel: string; abs: string } {
    let r = input.trim()
    if (path.isAbsolute(r)) {
      const relative = path.relative(this.root, r)
      if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('That path is outside the vault.')
      r = relative
    }
    r = normPath(r)
    if (!r || r.split('/').some((seg) => seg === '..' || seg === '')) throw new Error('Give a path inside the vault, such as "Projects/My app.md".')
    if (r.split('/').some((seg) => seg.startsWith('.'))) throw new Error("Folders that start with a dot hold the vault's own settings and are not for notes.")
    if (/[<>:"|?*]/.test(r)) throw new Error('That name has characters Windows does not allow in file names.')
    if (!/\.md$/i.test(r)) r += '.md'
    return { rel: r, abs: path.join(this.root, r) }
  }

  /**
   * One writer at a time per note, across processes that share this index folder: the check of
   * expectedHash and the write happen under a lock file kept beside the index, not in the vault.
   */
  private locked<T>(rel: string, fn: () => T): T {
    const dir = path.join(this.indexDir, 'locks')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${createHash('sha256').update(rel.toLowerCase()).digest('hex').slice(0, 24)}.lock`)
    const deadline = Date.now() + this.lockTimeoutMs
    for (;;) {
      try {
        fs.closeSync(fs.openSync(file, 'wx'))
        break
      } catch {
        try {
          // A lock left behind by a process that died.
          if (Date.now() - fs.statSync(file).mtimeMs > 10000) fs.rmSync(file, { force: true })
        } catch {
          /* gone already */
        }
        if (Date.now() > deadline) throw new Error(`${rel} is being written by someone else. Try again in a moment.`)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15)
      }
    }
    try {
      return fn()
    } finally {
      fs.rmSync(file, { force: true })
    }
  }

  private put(abs: string, text: string): void {
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    // An editor may have the note open: write beside it and swap, so it never sees half a file.
    const tmp = `${abs}.${process.pid}.tmp`
    fs.writeFileSync(tmp, text, 'utf8')
    fs.renameSync(tmp, abs)
  }

  write(notePath: string, content: string, opts: WriteOptions): WriteResult {
    const { rel, abs } = this.target(notePath)
    const body = content.replace(/\r\n/g, '\n').trim()
    if (!body) throw new Error('There is nothing to write.')
    return this.locked(rel, () => {
      const exists = fs.existsSync(abs)
      if (opts.mode === 'create') {
        if (exists) throw new Error(`${rel} already exists. Read it, then add to it with mode "append" or "section".`)
        this.put(abs, `${body}\n`)
        this.refresh([rel])
        return { path: rel, created: true, hash: hashBytes(fs.readFileSync(abs)) }
      }
      if (!exists) throw new Error(`${rel} does not exist yet. Use mode "create", and search first in case the note lives under another name.`)
      const before = fs.readFileSync(abs)
      if (opts.expectedHash) {
        const now = hashBytes(before)
        if (now !== opts.expectedHash) throw new ConflictError(rel, opts.expectedHash, now)
      }
      const raw = before.toString('utf8')
      const bom = raw.startsWith('﻿') ? '﻿' : ''
      const text = raw.replace(/^﻿/, '')
      const eol = text.includes('\r\n') ? '\r\n' : '\n'
      const lines = text.split(/\r?\n/)
      if (opts.mode === 'section') {
        const name = (opts.heading || '').replace(/^#+\s*/, '').trim()
        if (!name) throw new Error('Say which heading the text goes under.')
        const want = name.toLowerCase()
        const at = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').replace(/\s*#*\s*$/, '').toLowerCase() === want)
        if (at < 0) {
          while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
          lines.push('', `## ${name}`, '', ...body.split('\n'), '')
        } else {
          const level = /^#+/.exec(lines[at])?.[0].length || 2
          let end = lines.length
          for (let i = at + 1; i < lines.length; i++) {
            const m = /^(#{1,6})\s/.exec(lines[i])
            if (m && m[1].length <= level) {
              end = i
              break
            }
          }
          while (end > at + 1 && !lines[end - 1].trim()) end--
          // One blank line before the new text, and one after it unless one is already there.
          const blankAfter = end < lines.length && lines[end].trim() ? [''] : end >= lines.length ? [''] : []
          lines.splice(end, 0, ...(end > at + 1 ? [''] : []), ...body.split('\n'), ...blankAfter)
        }
      } else {
        while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
        lines.push('', ...body.split('\n'), '')
      }
      // A note that tracks when it last changed is kept honest.
      if (lines[0] === '---') {
        const close = lines.indexOf('---', 1)
        for (let i = 1; i < close; i++) {
          if (/^updated:\s*\d{4}-\d{2}-\d{2}\s*$/.test(lines[i])) lines[i] = `updated: ${new Date().toLocaleDateString('sv-SE')}`
        }
      }
      this.put(abs, bom + lines.join(eol))
      this.refresh([rel])
      return { path: rel, created: false, hash: hashBytes(fs.readFileSync(abs)) }
    })
  }

  /** The hash a write would be checked against, or null when the note does not exist. */
  hashOf(rel: string): string | null {
    try {
      return hashBytes(fs.readFileSync(path.join(this.root, normPath(rel))))
    } catch {
      return null
    }
  }

  absolute(rel: string): string {
    return path.join(this.root, normPath(rel))
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (this.flushTimer) clearTimeout(this.flushTimer)
    if (this.rescanTimer) clearTimeout(this.rescanTimer)
    if (this.safetyTimer) clearInterval(this.safetyTimer)
    await this.ready.catch(() => undefined)
    this.subscription?.close()
    this.subscription = null
    await this.embedding?.catch(() => undefined)
    await this.embedder?.dispose?.()
    this.db.close()
  }
}

export function openVault(root: string, opts: OpenOptions = {}): Vault {
  return new Vault(root, opts)
}

export { isNotePath, baseOf }
