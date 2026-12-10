// The thread that does Cortex's slow work, so the app's own thread never waits on it:
//   kind 'vault': the first scan of the notes, the watcher and the safety rescan, downloading the
//     embedding model, making vectors, and hybrid search (the query is embedded here too);
//   kind 'chats': reading every chat transcript into the chat index, once, then again on request.
// The app's thread keeps its own handle on the same SQLite files for what must answer at once
// (lexical search, reading, writing). See service.ts for the other end.

import { parentPort, workerData } from 'node:worker_threads'
import { ChatIndex } from './chats'
import { rewire, RewireCancelled, type OrganizeResult, type RewireJob } from './organize'
import type { CortexResortProgress } from '../shared/cortex-types'
import type { ChangeEvent, Hit, SearchOptions } from './types'
import type { ContextOptions } from './context'
import { Vault } from './vault'

export interface VaultWorkerInit {
  kind: 'vault'
  root: string
  indexDir: string
  /** A name from MODELS, or false for lexical search only. */
  model: string | false
  modelDir: string
  threads?: number
  rescanEveryMs?: number
  /** Rest between batches while making vectors, so the computer stays usable. */
  pauseMs?: number
}

export interface ChatsWorkerInit {
  kind: 'chats'
  chatsDir: string
  indexDir: string
}

/** One Rewire (organize.ts): reads the library and the index, answers once, and ends. It writes nothing. */
export interface OrganizeWorkerInit {
  kind: 'organize'
  job: RewireJob
}

export type IndexPhase = 'scanning' | 'downloading' | 'embedding' | 'ready' | 'lexical' | 'error'

export interface IndexState {
  phase: IndexPhase
  notes: number
  chunks: number
  /** Chunks that have a vector, and chunks that could have one. */
  vectors: number
  total: number
  model: string | null
  /** While the model downloads: bytes so far and in all. */
  download?: { loaded: number; total: number }
  error?: string
}

export type ToWorker =
  | { id: number; op: 'search'; query: string; opts: SearchOptions }
  | { id: number; op: 'rescan' }
  | { id: number; op: 'sync'; skip: string[] }
  | { id: number; op: 'embed'; texts: string[] }
  | { id: number; op: 'context'; question: string; opts: ContextOptions }
  | { op: 'changed' }
  | { op: 'close' }

export type FromWorker =
  | { ev: 'state'; state: IndexState }
  | { ev: 'change'; change: ChangeEvent }
  | { ev: 'scanned' }
  | { ev: 'progress'; progress: CortexResortProgress }
  | { ev: 'organized'; result: OrganizeResult }
  | { ev: 'failed'; error: string; cancelled: boolean }
  | { id: number; result: unknown }
  | { id: number; error: string }

const port = parentPort
const post = (m: FromWorker): void => port?.postMessage(m)

async function runVault(init: VaultWorkerInit): Promise<void> {
  let download: { loaded: number; total: number } | undefined
  let phase: IndexPhase = 'scanning'
  let error: string | undefined
  let lastTold = 0
  const vault = new Vault(init.root, {
    indexDir: init.indexDir,
    embedder: init.model,
    modelDir: init.modelDir,
    scan: false,
    watch: true,
    rescanEveryMs: init.rescanEveryMs ?? 60_000,
    embedderOptions: {
      threads: init.threads,
      batchSize: 8,
      // Loading files already on disk reports progress too: only a real download is worth telling.
      onDownload: (loaded, total) => {
        download = { loaded, total }
        if (phase === 'downloading') tell(false)
      },
    },
  })
  const state = (): IndexState => {
    const s = vault.stats()
    const cov = vault.coverage()
    return { phase, notes: s.notes, chunks: s.chunks, vectors: cov.withVector, total: cov.total, model: s.model, download: phase === 'downloading' ? download : undefined, error }
  }
  function tell(force = true): void {
    const now = Date.now()
    if (!force && now - lastTold < 500) return
    lastTold = now
    post({ ev: 'state', state: state() })
  }

  // Vectors: one pass at a time; a change during a pass starts another when it ends.
  let embedding = false
  let again = false
  let closed = false
  const embed = async (): Promise<void> => {
    if (!init.model || closed) return
    if (embedding) {
      again = true
      return
    }
    embedding = true
    try {
      do {
        again = false
        if (!vault.pendingTexts().length) break
        if (phase !== 'embedding') {
          phase = 'downloading'
          tell()
          await vault.loadModel()
          phase = 'embedding'
          tell()
        }
        await vault.embed({ chunk: 8, pauseMs: init.pauseMs ?? 30, stop: () => closed, onProgress: () => tell(false) })
      } while (again && !closed)
      phase = 'ready'
      error = undefined
      // The reranker too (a small download the first time); search works without it until it is there.
      void vault.warm().catch(() => undefined)
    } catch (e) {
      // No network for the download, or the runtime would not load: words still work.
      phase = vault.semanticReady ? 'ready' : 'error'
      error = e instanceof Error ? e.message : String(e)
    } finally {
      embedding = false
      if (!closed) tell()
    }
  }

  vault.onChange((change) => {
    post({ ev: 'change', change })
    void embed()
  })

  port?.on('message', (m: ToWorker) => {
    if (!('id' in m)) {
      if (m.op === 'changed') {
        vault.invalidate()
        void embed()
      } else if (m.op === 'close') {
        closed = true
        void vault.close().finally(() => process.exit(0))
      }
      return
    }
    void (async () => {
      try {
        if (m.op === 'search') {
          const semantic = vault.semanticReady
          const hits: Hit[] = await vault.search(m.query, { ...m.opts, mode: semantic ? 'auto' : 'lexical' })
          post({ id: m.id, result: { hits, semantic } })
        } else if (m.op === 'context') {
          // The passages that answer a question (context.ts), by words and meaning when vectors exist.
          post({ id: m.id, result: { context: await vault.context(m.question, m.opts), semantic: vault.semanticReady } })
        } else if (m.op === 'embed') {
          // A few short texts as vectors of the vault's own model (Rewire's lobes), or null without one.
          post({ id: m.id, result: await vault.embedTexts(m.texts) })
        } else if (m.op === 'rescan') {
          post({ id: m.id, result: vault.rescan() })
        } else post({ id: m.id, error: 'not for this worker' })
      } catch (e) {
        post({ id: m.id, error: e instanceof Error ? e.message : String(e) })
      }
    })()
  })

  tell()
  vault.rescan()
  post({ ev: 'scanned' })
  phase = init.model ? (vault.pendingTexts().length ? 'downloading' : 'ready') : 'lexical'
  if (init.model && phase === 'ready') {
    // Vectors are all there from an earlier run: load the model now, so the first search is quick.
    void vault.loadModel().then(() => vault.warm()).catch((e) => {
      phase = 'error'
      error = e instanceof Error ? e.message : String(e)
      tell()
    })
  }
  tell()
  void embed()
}

async function runChats(init: ChatsWorkerInit): Promise<void> {
  const index = new ChatIndex(init.indexDir)
  let busy: Promise<unknown> = Promise.resolve()
  port?.on('message', (m: ToWorker) => {
    if (!('id' in m)) {
      if (m.op === 'close') {
        void busy.finally(() => {
          index.close()
          process.exit(0)
        })
      }
      return
    }
    if (m.op !== 'sync') return post({ id: m.id, error: 'not for this worker' })
    const skip = new Set(m.skip)
    busy = busy
      .then(() => index.syncFiles(init.chatsDir, { skip: (c, a) => skip.has(`${c}\n${a}`), pause: () => new Promise((r) => setImmediate(r)) }))
      .then(
        (result) => post({ id: m.id, result }),
        (e) => post({ id: m.id, error: e instanceof Error ? e.message : String(e) }),
      )
  })
}

async function runOrganize(init: OrganizeWorkerInit): Promise<void> {
  try {
    const result = await rewire(init.job, { progress: (progress) => post({ ev: 'progress', progress }) })
    post({ ev: 'organized', result })
  } catch (e) {
    post({ ev: 'failed', error: e instanceof Error ? e.message : String(e), cancelled: e instanceof RewireCancelled })
  }
}

const init = workerData as VaultWorkerInit | ChatsWorkerInit | OrganizeWorkerInit | undefined
if (port && init?.kind === 'vault') {
  runVault(init).catch((e) => post({ ev: 'state', state: { phase: 'error', notes: 0, chunks: 0, vectors: 0, total: 0, model: null, error: e instanceof Error ? e.message : String(e) } }))
} else if (port && init?.kind === 'chats') {
  void runChats(init)
} else if (port && init?.kind === 'organize') {
  void runOrganize(init)
}
