import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { VaultHit, VaultInfo, VaultNote } from '@shared/types'
import { CortexService, type IndexState, type SearchResult } from '../cortex/service'
import { ConflictError, type Embedder } from '../cortex/types'
import { formatContext } from '../cortex/context'
import { readJson } from './util'

// The knowledge vault: a folder of Markdown notes (an Obsidian vault, usually) that the team reads
// before it works and writes what it learns into. Since 4.2 the work is done by Cortex (src/cortex):
// an index beside the app's data (never inside the vault), search by words and by meaning, links
// resolved the way Obsidian resolves them, and writes under a lock. This file keeps the shape the
// hub and the tools always had.

/**
 * The embedding model: multilingual-e5-small at full precision (470 MB, downloaded once). On the
 * team's eval it finds a reworded question's note in the top five 80% of the time; the 8-bit
 * build of the same model (118 MB) reaches 70%, and is used instead when the data drive is short
 * of room. Each has its own vectors, so switching re-reads the notes once. See src/cortex/README.md.
 */
export const CORTEX_MODEL = 'multilingual-e5-small'
export const CORTEX_MODEL_SMALL = 'multilingual-e5-small-q8'
/** Below this much free space on the data drive, the small model is the one downloaded. */
const SMALL_MODEL_BELOW_BYTES = 3 * 1024 ** 3

/** The model to use for a data folder: the full one, or the small one when the drive is nearly full. */
export function modelFor(dataDir: string): string {
  try {
    let dir = dataDir
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir)
    const st = fs.statfsSync(dir)
    if (Number(st.bavail) * Number(st.bsize) < SMALL_MODEL_BELOW_BYTES) return CORTEX_MODEL_SMALL
  } catch {
    /* free space unknown: the default */
  }
  return CORTEX_MODEL
}

const GUIDES = ['AGENTS.md', 'CLAUDE.md']
const norm = (p: string): string =>
  p
    .replace(/\\/g, '/')
    .replace(/^\.?\/+/, '')
    .replace(/\/+$/, '')
const noExt = (p: string): string => p.replace(/\.md$/i, '')
const baseOf = (p: string): string => noExt(p.slice(p.lastIndexOf('/') + 1))

export interface VaultOptions {
  /** Ensemble's data folder: the index and the model live under it. Default: a folder in the temp dir (tests). */
  dataDir?: string
  /** Search by meaning as well as by words. Off: no model is downloaded. Default true. */
  semantic?: boolean
  /** Use a worker thread when its file is there. Default true. */
  worker?: boolean
  /** Called when the index's state changes (scanning, downloading, ready…). */
  onState?: (s: IndexState) => void
  /** For tests: an embedder used on this thread instead of the model. */
  embedder?: Embedder
  /** Where the index lives, instead of the folder under `dataDir` (the eval reuses an index it already made). */
  indexDir?: string
  /** Where the model files are kept, instead of `dataDir/cortex/models`. */
  modelDir?: string
  /** Another embedding model by name (src/cortex/embed.ts MODELS); default CORTEX_MODEL. */
  model?: string
}

/** The built worker (out/main/cortex-worker.js), when this program was built with one. */
export function workerFile(): string | null {
  const here = import.meta.dirname
  if (!here) return null
  for (const name of ['cortex-worker.js', 'cortex-worker.mjs']) {
    const p = path.join(here, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

/** Where a vault's index is kept: under the app's data, one folder per vault. Nothing is written into the vault for it. */
export function indexDirFor(dataDir: string, root: string): string {
  const id = createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 10)
  return path.join(dataDir, 'cortex', 'vaults', `${path.basename(root).replace(/[^\w.-]+/g, '_') || 'vault'}-${id}`)
}

export class Vault {
  readonly root: string
  private service: CortexService | null = null
  private dataDir: string

  constructor(
    root: string,
    private opts: VaultOptions = {},
  ) {
    this.root = path.resolve(root)
    this.dataDir = opts.dataDir || path.join(os.tmpdir(), 'ensemble-cortex')
    if (!this.exists) return
    try {
      this.service = new CortexService({
        root: this.root,
        indexDir: opts.indexDir || indexDirFor(this.dataDir, this.root),
        modelDir: opts.modelDir || path.join(this.dataDir, 'cortex', 'models'),
        model: opts.semantic === false ? false : opts.model || modelFor(this.dataDir),
        worker: opts.worker === false ? null : workerFile(),
        embedder: opts.embedder,
        onState: (s) => opts.onState?.(s),
      })
    } catch {
      // The index could not be opened (a full disk, a locked file): the vault is there, search is not.
      this.service = null
    }
  }

  get name(): string {
    return path.basename(this.root)
  }

  get exists(): boolean {
    try {
      return fs.statSync(this.root).isDirectory()
    } catch {
      return false
    }
  }

  /** The vault's own instructions for agents, when it has them. */
  get guide(): string | undefined {
    return GUIDES.find((g) => fs.existsSync(path.join(this.root, g)))
  }

  /** How search stands: what is indexed, and whether search by meaning is ready. */
  get state(): IndexState | null {
    return this.service?.state ?? null
  }

  info(): VaultInfo {
    const s = this.service?.state
    const notes = this.service ? this.service.local.stats().notes : 0
    return {
      path: this.root,
      name: this.name,
      notes,
      guide: this.guide,
      index: s ? { phase: s.phase, vectors: s.vectors, total: s.total, model: s.model, download: s.download, error: s.error } : undefined,
    }
  }

  /** Resolves when every note has been looked at once. The work happens off this thread, or in small slices on it. */
  async warm(): Promise<void> {
    await this.service?.ready
  }

  /** Ensemble wrote this note itself: index it now rather than wait to hear of it. */
  noted(rel: string): void {
    try {
      this.service?.noted(norm(rel))
    } catch {
      /* the watcher will catch it */
    }
  }

  dispose(): void {
    const s = this.service
    this.service = null
    void s?.close()
  }

  /** The same, and waits until the index files are closed. */
  async close(): Promise<void> {
    const s = this.service
    this.service = null
    await s?.close()
  }

  /** Rewire: where the index is kept and which model made its vectors (null until vectors exist). */
  engine(): { indexDir: string; model: string | null } | null {
    const s = this.service
    if (!s) return null
    return { indexDir: s.indexDir, model: s.state.vectors > 0 ? s.state.model : null }
  }

  /** Rewire: a few short texts as vectors of the vault's model, or null when the model is not ready. */
  async embedTexts(texts: string[]): Promise<Float32Array[] | null> {
    try {
      return (await this.service?.embedTexts(texts)) ?? null
    } catch {
      return null
    }
  }

  /** Search by words, at once. What the recall before a request and the window's search box use. */
  search(query: string, opts: { folder?: string; limit?: number } = {}): VaultHit[] {
    if (!this.service) return []
    return this.service.searchLexical(query, { folder: opts.folder, limit: Math.max(1, Math.min(opts.limit ?? 8, 25)) })
  }

  /** Search by words and meaning together, when vectors exist; by words until then, with a note saying so. */
  async find(query: string, opts: { folder?: string; limit?: number } = {}): Promise<SearchResult> {
    if (!this.service) return { hits: [], mode: 'lexical' }
    return this.service.search(query, { folder: opts.folder, limit: Math.max(1, Math.min(opts.limit ?? 8, 25)) })
  }

  /**
   * What vault_context answers an agent: the passages of the notes that answer its question, within a token budget,
   * each with its path, heading and lines, and a line when they were found by words only.
   */
  async contextText(a: { question?: unknown; budget?: unknown; folder?: unknown }): Promise<string> {
    const question = String(a.question || '').trim()
    if (!question) return 'Say what you want to know, in a few words or a question.'
    if (!this.service) return 'The vault is not available right now.'
    const budget = typeof a.budget === 'number' ? Math.max(200, Math.min(12000, Math.round(a.budget))) : undefined
    const r = await this.service.context(question, { budget, folder: a.folder ? String(a.folder) : undefined })
    return `${formatContext(r.context)}${r.note ? `\n\n(${r.note})` : ''}`
  }

  /** What vault_search answers an agent: the notes, each with where the match is, and a line when the search was by words only. */
  async searchText(a: { query?: unknown; folder?: unknown; limit?: unknown }): Promise<string> {
    const r = await this.find(String(a.query || ''), { folder: a.folder ? String(a.folder) : undefined, limit: typeof a.limit === 'number' ? a.limit : 8 })
    const note = r.note ? `\n\n(${r.note})` : ''
    if (!r.hits.length) return `No note in the vault matches that. Try other words, or fewer.${note}`
    return (
      r.hits
        .map((h) => {
          const tags = [h.type, h.status, h.updated && `updated ${h.updated}`].filter(Boolean)
          const where = h.heading ? `\n  under "${h.heading}"${h.line ? `, line ${h.line}` : ''}` : ''
          return `${h.path}${tags.length ? ` (${tags.join(', ')})` : ''}${where}\n  ${h.snippet}`
        })
        .join('\n\n') + note
    )
  }

  /** Turns a path, a title or a [[link]] into the notes it could mean. */
  resolve(ref: string): string[] {
    return this.service?.local.resolve(ref) ?? []
  }

  read(rel: string, fromLine = 1, maxChars = 24000): VaultNote | null {
    const n = this.service?.local.read(rel, fromLine, maxChars)
    if (!n) return null
    return { path: n.path, title: n.title, content: n.content, truncated: n.truncated, links: n.links.slice(0, 40), backlinks: n.backlinks.slice(0, 40), mtime: n.mtime, hash: n.hash, lines: n.lines }
  }

  /** The note about a working folder's project, when the vault has one. */
  projectNote(cwd: string): string | null {
    if (!this.service) return null
    const name = path.basename(cwd).toLowerCase().replace(/[-_]+/g, ' ')
    if (!name || name.length < 3) return null
    const byName = this.service.local.paths().filter((p) => baseOf(p).toLowerCase().replace(/[-_]+/g, ' ') === name)
    const all = byName.length ? byName : this.byAlias(name)
    if (!all.length) return null
    return all.find((p) => /^projects?\//i.test(p)) || all[0]
  }

  private byAlias(name: string): string[] {
    if (!this.service) return []
    const out: string[] = []
    for (const p of this.service.local.resolve(name)) {
      const aliases = this.service.local.properties(p)?.aliases
      const list = Array.isArray(aliases) ? aliases : aliases ? [aliases] : []
      if (list.some((a) => a.toLowerCase() === name)) out.push(p)
    }
    return out
  }

  /**
   * Writes a note: a new one, to the end of one, or under one of its headings. One writer at a time
   * per note. With `expectedHash` (the hash a read returned) the write is refused when the note
   * changed in between, so two agents cannot overwrite each other.
   */
  save(input: { path: string; content: string; mode: 'create' | 'append' | 'section'; heading?: string; expectedHash?: string }): { path: string; created: boolean; hash: string } {
    if (!this.service) throw new Error('The vault is not available right now.')
    return this.service.write(input.path, input.content, { mode: input.mode, heading: input.heading, expectedHash: input.expectedHash })
  }

  /** After words were scrubbed from notes ("forget this"): make sure the index file holds no copy of them. */
  purge(): void {
    try {
      this.service?.local.purge()
    } catch {
      /* another handle is busy; the text is unreachable either way */
    }
  }

  absolute(rel: string): string {
    return path.join(this.root, norm(rel))
  }
}

export { ConflictError }

/** Obsidian keeps a list of the vaults it has opened; the open one comes first. */
export function detectVaults(): VaultInfo[] {
  const files = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'obsidian', 'obsidian.json') : '',
    path.join(os.homedir(), 'Library', 'Application Support', 'obsidian', 'obsidian.json'),
    path.join(os.homedir(), '.config', 'obsidian', 'obsidian.json'),
  ].filter(Boolean)
  const out: (VaultInfo & { open: boolean; ts: number })[] = []
  for (const f of files) {
    const cfg = readJson<{ vaults?: Record<string, { path?: string; ts?: number; open?: boolean }> }>(f, {})
    for (const v of Object.values(cfg.vaults || {})) {
      if (!v.path || out.some((o) => o.path.toLowerCase() === v.path?.toLowerCase())) continue
      let isDir = false
      try {
        isDir = fs.statSync(v.path).isDirectory()
      } catch {
        isDir = false
      }
      if (!isDir) continue
      const root = path.resolve(v.path)
      out.push({ path: root, name: path.basename(root), notes: 0, guide: GUIDES.find((g) => fs.existsSync(path.join(root, g))), open: !!v.open, ts: v.ts || 0 })
    }
  }
  return out.sort((a, b) => Number(b.open) - Number(a.open) || b.ts - a.ts).map(({ open: _open, ts: _ts, ...v }) => v)
}
