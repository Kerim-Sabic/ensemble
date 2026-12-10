// Rewire: what the graph's Rewire button calls. The engine is src/cortex/organize.ts; this file runs it
// off the app's thread (the Cortex worker, when this program was built with one), keeps the result in
// <library>/.cortex/resort.json, hands each note's strongest neighbours to search, and writes and
// un-writes accepted links. The API keeps its first names (cortexResort*); what a person reads says Rewire.
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { CortexAcceptResult, CortexGraphData, CortexRelated, CortexResortOptions, CortexResortProgress, CortexResortReport, CortexUndoResult } from '../../shared/cortex-types'
import {
  acceptLinks,
  batchSources,
  keptFile,
  loadKept,
  lobePhrases,
  prototypesFrom,
  rewire,
  saveKept,
  undoLinks,
  wiredTo,
  RewireCancelled,
  type Kept,
  type OrganizeResult,
  type RewireJob,
} from '../../cortex/organize'
import type { FromWorker, OrganizeWorkerInit } from '../../cortex/worker'
import { workerFile } from '../vault'
import type { CortexCtx } from './ipc'
import type { Library } from './library'

const STOPPED = 'Rewire was stopped. Nothing was kept.'

// ───────────── what was kept, read once per change ─────────────

const keptCache = new Map<string, { mtime: number; kept: Kept | null }>()
function keptOf(root: string): Kept | null {
  let mtime = 0
  try {
    mtime = fs.statSync(keptFile(root)).mtimeMs
  } catch {
    keptCache.delete(root)
    return null
  }
  const had = keptCache.get(root)
  if (had && had.mtime === mtime) return had.kept
  const kept = loadKept(root)
  keptCache.set(root, { mtime, kept })
  return kept
}

/**
 * Puts what the last kept Rewire found onto the graph: where each note without a region of its own was
 * placed, its topic, and the links it suggested (as suggested edges, in place of the word-overlap guesses).
 */
export function rewiredOnGraph(root: string | null, data: CortexGraphData): CortexGraphData {
  const kept = root ? keptOf(root) : null
  if (!kept) return data
  const at = new Map(kept.report.placements.map((p) => [p.path, p]))
  const nodes = data.nodes.map((n) => {
    const p = n.ghost ? undefined : at.get(n.id)
    if (!p) return n
    return { ...n, sortedRegion: n.region ? undefined : p.region, topic: p.topic }
  })
  const ids = new Set(nodes.filter((n) => !n.ghost).map((n) => n.id))
  const linked = new Set<string>()
  for (const e of data.edges) if (!e.suggested) linked.add(e.source < e.target ? `${e.source}\n${e.target}` : `${e.target}\n${e.source}`)
  const edges = data.edges.filter((e) => !e.suggested)
  let added = 0
  for (const s of kept.report.suggestions) {
    if (added >= 400) break
    if (!ids.has(s.source) || !ids.has(s.target)) continue
    const key = s.source < s.target ? `${s.source}\n${s.target}` : `${s.target}\n${s.source}`
    if (linked.has(key)) continue
    linked.add(key)
    edges.push({ source: s.source, target: s.target, suggested: true, weight: s.score })
    added++
  }
  return { ...data, nodes, edges }
}

// ───────────── the lobes' phrases as vectors, made once per model ─────────────

async function prototypes(ctx: CortexCtx, engine: { indexDir: string; model: string | null }): Promise<Float32Array[][] | null> {
  if (!engine.model || !ctx.embed) return null
  const phrases = lobePhrases()
  const file = path.join(engine.indexDir, 'rewire-lobes.json')
  const key = `${engine.model}\n${phrases.join('\n')}`
  try {
    const had = JSON.parse(fs.readFileSync(file, 'utf8')) as { key: string; vectors: number[][] }
    if (had.key === key && had.vectors.length === phrases.length) return prototypesFrom(had.vectors.map((v) => Float32Array.from(v)))
  } catch {
    /* not made yet */
  }
  try {
    const vectors = await Promise.race([ctx.embed(phrases), new Promise<null>((r) => setTimeout(() => r(null), 30_000))])
    if (!vectors || vectors.length !== phrases.length) return null
    try {
      fs.writeFileSync(file, JSON.stringify({ key, vectors: vectors.map((v) => Array.from(v, (x) => Math.round(x * 1e5) / 1e5)) }))
    } catch {
      /* made again next time */
    }
    return prototypesFrom(vectors)
  } catch {
    return null
  }
}

// ───────────── one run at a time ─────────────

interface Run {
  root: string
  promise: Promise<CortexResortReport>
  cancelled: boolean
  worker: Worker | null
  stop(): void
}

function inWorker(file: string, job: RewireJob, run: Run, progress: (p: CortexResortProgress) => void): Promise<OrganizeResult> {
  return new Promise<OrganizeResult>((resolve, reject) => {
    let settled = false
    const done = (fn: () => void): void => {
      if (settled) return
      settled = true
      run.worker = null
      fn()
    }
    let worker: Worker
    try {
      worker = new Worker(file, { workerData: { kind: 'organize', job } satisfies OrganizeWorkerInit })
    } catch (e) {
      return reject(e)
    }
    run.worker = worker
    run.stop = () => {
      // Nothing is written by the worker, so ending it at once loses nothing.
      void worker.terminate()
      done(() => reject(new RewireCancelled()))
    }
    worker.on('message', (m: FromWorker) => {
      if (!('ev' in m)) return
      if (m.ev === 'progress') progress(m.progress)
      else if (m.ev === 'organized') done(() => resolve(m.result))
      else if (m.ev === 'failed') done(() => reject(m.cancelled ? new RewireCancelled() : new Error(m.error)))
    })
    worker.on('error', (e) => done(() => reject(e instanceof Error ? e : new Error(String(e)))))
    worker.on('exit', () => done(() => reject(new Error('Rewire stopped before it finished.'))))
  })
}

export function resortApi(ctx: CortexCtx, lib: () => Library | null) {
  let running: Run | null = null

  const start = (l: Library, opts: CortexResortOptions): Run => {
    const root = l.root
    let lastSent = 0
    let lastPhase = ''
    const progress = (p: CortexResortProgress): void => {
      // The window needs every step once, and within a step a dozen updates a second, not every note.
      const now = Date.now()
      if (p.phase === lastPhase && now - lastSent < 80) return
      lastSent = now
      lastPhase = p.phase
      try {
        ctx.send('cortex:resort', p)
      } catch {
        /* the window is gone */
      }
    }
    const run: Run = { root, cancelled: false, worker: null, stop: () => undefined, promise: Promise.resolve(null as never) }
    run.promise = (async () => {
      try {
        progress({ phase: 'reading', done: 0, total: 0, message: 'Reading your notes' })
        const engine = ctx.engine?.() ?? null
        const job: RewireJob = {
          root,
          indexDir: engine?.indexDir ?? null,
          model: engine?.model ?? null,
          prototypes: engine ? await prototypes(ctx, engine) : null,
          previous: keptOf(root)?.report ?? null,
          opts,
        }
        if (run.cancelled) throw new RewireCancelled()
        const file = workerFile()
        let res: OrganizeResult
        // The worker's own "done" is held back: the window hears it once the result is kept.
        const quiet = (p: CortexResortProgress): void => (p.phase === 'done' ? undefined : progress(p))
        if (file) res = await inWorker(file, job, run, quiet)
        else res = await rewire(job, { progress: quiet, cancelled: () => run.cancelled })
        if (run.cancelled) throw new RewireCancelled()
        if (opts.keep !== false) {
          saveKept(root, res)
          keptCache.delete(root)
          // Search and the reader's Related list use each note's strongest neighbours from now on.
          if (engine) {
            try {
              fs.writeFileSync(path.join(engine.indexDir, 'wiring.json'), JSON.stringify(res.wiring))
            } catch {
              /* search goes on without it */
            }
          }
        }
        const n = res.report.notes
        progress({ phase: 'done', done: n, total: n, message: `Rewired ${n} ${n === 1 ? 'note' : 'notes'}` })
        return res.report
      } catch (e) {
        const stopped = run.cancelled || e instanceof RewireCancelled
        const message = stopped ? STOPPED : `Rewire could not finish: ${e instanceof Error ? e.message : String(e)}`
        progress({ phase: 'error', done: 0, total: 0, message })
        throw new Error(message)
      } finally {
        if (running === run) running = null
      }
    })()
    return run
  }

  return {
    /** Goes through every note. One Rewire at a time: a second call while one runs gets the same answer. */
    cortexResort: (opts?: CortexResortOptions): Promise<CortexResortReport> => {
      const l = lib()
      if (!l) {
        const message = 'Rewire needs a library: there is none open.'
        ctx.send('cortex:resort', { phase: 'error', done: 0, total: 0, message } satisfies CortexResortProgress)
        return Promise.reject(new Error(message))
      }
      if (running && running.root === l.root) return running.promise
      running?.stop()
      running = start(l, opts || {})
      return running.promise
    },
    /** The kept report, without the links that have been written since (they come back if the links are undone). */
    cortexResortLast: async (): Promise<CortexResortReport | null> => {
      const l = lib()
      const report = l ? keptOf(l.root)?.report : null
      if (!l || !report) return null
      const linked = new Set<string>()
      const pair = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`)
      for (const e of l.graph({ orphans: true, max: 1_000_000 }).edges) if (!e.suggested) linked.add(pair(e.source, e.target))
      const open = (s: { source: string; target: string }): boolean => !linked.has(pair(s.source, s.target))
      if (report.suggestions.every(open) && report.orphans.every((o) => o.best.every(open))) return report
      return { ...report, suggestions: report.suggestions.filter(open), orphans: report.orphans.map((o) => ({ ...o, best: o.best.filter(open) })) }
    },
    /** Stops a Rewire that is running. Its promise rejects, and nothing of it is kept. */
    cortexResortCancel: async (): Promise<void> => {
      const run = running
      if (!run) return
      run.cancelled = true
      run.stop()
      await run.promise.catch(() => undefined)
    },
    cortexAcceptLinks: async (pairs: { source: string; target: string }[]): Promise<CortexAcceptResult> => {
      const l = lib()
      const asked = (pairs || []).map((p) => ({ source: String(p?.source ?? ''), target: String(p?.target ?? '') }))
      if (!l) return { batch: 'none', written: 0, refused: asked.map((p) => ({ ...p, reason: 'There is no library open.' })) }
      // A title or a path: both name a note.
      const resolved = asked.map((p) => ({ source: l.resolve(p.source) || p.source, target: l.resolve(p.target) || p.target }))
      const res = acceptLinks(l.root, resolved)
      if (res.written) {
        for (const source of batchSources(l.root, res.batch)) {
          try {
            ctx.noted?.(source)
          } catch {
            /* the engine's watcher will pick it up */
          }
        }
        l.refresh(true)
      }
      return res
    },
    cortexUndoLinks: async (batch: string): Promise<CortexUndoResult> => {
      const l = lib()
      if (!l) return { undone: 0, refused: [] }
      const sources = batchSources(l.root, String(batch || ''))
      const res = undoLinks(l.root, String(batch || ''))
      if (res.undone) {
        for (const source of sources) {
          try {
            ctx.noted?.(source)
          } catch {
            /* the engine's watcher will pick it up */
          }
        }
        l.refresh(true)
      }
      return res
    },
    /** The notes closest to one note: from the wiring the last Rewire kept, else from a search by the note's own title. */
    cortexRelated: async (ref: string, limit?: number): Promise<CortexRelated[]> => {
      const l = lib()
      const rel = l?.resolve(String(ref || ''))
      if (!l || !rel) return []
      const max = Math.max(1, Math.min(limit ?? 8, 20))
      const note = l.read(rel, 2000)
      const linked = new Set([...(note?.links || []).map((x) => x.path), ...(note?.backlinks || []).map((x) => x.path)])
      const row = (p: string, score: number): CortexRelated | null => {
        const real = l.resolve(p)
        if (!real || real === rel) return null
        return { path: real, title: path.basename(real, '.md'), folder: real.includes('/') ? real.slice(0, real.lastIndexOf('/')) : '', score: Math.round(Math.max(0, Math.min(1, score)) * 100) / 100, linked: linked.has(real) }
      }
      const kept = keptOf(l.root)
      const wired = kept ? wiredTo(kept.wiring, rel, max + 4) : []
      if (wired.length) return wired.map(([p, s]) => row(p, s)).filter((r): r is CortexRelated => !!r).slice(0, max)
      try {
        const hits = (await ctx.find?.(note?.title || path.basename(rel, '.md'), { limit: max + 1 })) || []
        const top = hits.find((h) => h.path !== rel)?.score || 1
        // Search scores are ranks, not closeness: shown against the best one, and never as certain.
        return hits.map((h) => row(h.path, 0.8 * (h.score / top))).filter((r): r is CortexRelated => !!r).slice(0, max)
      } catch {
        return []
      }
    },
  }
}
