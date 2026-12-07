// The five calls the Ensemble UI makes, on top of the importer. Pure Node: no Electron import, so the
// main process registers these in one small file and tests run without Electron.
//
//   const svc = createCortexImportService({ emit: (e) => win.webContents.send('cortex:import', e) })
//   cortexImportDetect  -> svc.detect()          cortexImportStart  -> svc.start(path, dest?)
//   cortexImportPreview -> svc.preview(path)     cortexImportCancel -> svc.cancel(id)
//   cortexImportResult  -> svc.result(id)

import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { detectObsidianVaultsAsync } from './detect'
import { assertSafePaths, ImportError, runImport } from './import'
import { verifyImport } from './verify'
import { libraryPaths, type ImportState } from './manifest'
import { defaultDestination, previewImport } from './preview'
import type { CortexImportAttention, CortexImportEvent, CortexImportPhase, CortexImportPreview, CortexImportResult, CortexImportStatus, CortexImportVerify, DetectedVault } from './ipc-types'
import type { ImportPreview, ImportProgress, ImportReport, ImportResult, VaultCandidate } from './types'

export interface CortexImportServiceOptions {
  /** Called for every progress event. Send it to the renderer on channel 'cortex:import'. */
  emit: (e: CortexImportEvent) => void
  /**
   * Runs after the files are copied and verified, to build the search index (the "index" step).
   * Return how many extra items it queued for review. A throw is shown as an error; the copy stays.
   */
  afterImport?: (info: { id: string; destination: string; signal: AbortSignal; progress: (done: number, total: number, message?: string) => void }) => Promise<{ review?: number } | void>
  /** Where a new library goes when the UI gives none. Default ~/Cortex/<vault name>. */
  defaultDestination?: (srcName: string) => string
  /** Called once when a job has finished with a result (complete or failed), before the 'done' event. Throws are ignored. */
  onFinish?: (info: { id: string; source: string; destination: string; mode: 'new' | 'update'; result: ImportResult }) => void
  /** For tests. */
  detectVaults?: () => VaultCandidate[] | Promise<VaultCandidate[]>
}

export interface CortexImportService {
  detect(): Promise<DetectedVault[]>
  preview(path: string): Promise<CortexImportPreview>
  /** Starts a transfer. An unfinished one at the same destination is resumed; a finished one needs mode 'update'. */
  start(path: string, destination?: string, opts?: { mode?: 'new' | 'update' }): { id: string }
  /** Where a library for this vault would go by default. */
  destinationFor(path: string): string
  /** What is at the destination now: nothing, an interrupted transfer to resume, or a finished library to update. */
  status(path: string, destination?: string): CortexImportStatus
  /** Proves a library matches its vault, file by file. Can take minutes on a big vault. */
  verify(path: string, destination: string, opts?: { quick?: boolean }): Promise<CortexImportVerify>
  /** The last import report written into a library, or null. */
  report(destination: string): { summary: string; report: ImportReport } | null
  cancel(id: string): void
  result(id: string): CortexImportResult | null
  /** The plain-language message of a failed job, if any. */
  error(id: string): string | null
  /** Resolves when the job has finished (any outcome). For tests and shutdown. */
  whenDone(id: string): Promise<void>
}

const PHASE: Record<ImportProgress['phase'], CortexImportPhase> = {
  scan: 'read',
  analyze: 'read',
  copy: 'copy',
  verify: 'check',
  links: 'links',
  finalize: 'links',
  done: 'links',
}

const TITLES: Record<string, string> = {
  'dataview-queries': 'Dataview queries',
  'dataview-fields': 'Dataview fields',
  templater: 'Templater tags',
  'community-plugins': 'Community plugins',
  'plugin-notes': 'Plugin content',
  'unresolved-links': 'Broken links',
  orphans: 'Unlinked notes',
  'large-notes': 'Large notes',
  bases: 'Base files',
  'filename-problems': 'Names that need changing',
  'case-clashes': 'Names that clash',
  'long-paths': 'Very long paths',
  symlinks: 'Shortcuts skipped',
  unreadable: 'Unreadable items',
  'git-history': 'Git history',
  trash: 'Obsidian trash',
  frontmatter: 'Unclosed properties',
  'notes-not-read': 'Very large notes',
  'big-files': 'Very large files',
}

const KIND: Record<string, CortexImportAttention['kind']> = { 'unresolved-links': 'unresolved', orphans: 'orphans', 'large-notes': 'large', bases: 'bases' }

export function toCortexPreview(p: ImportPreview): CortexImportPreview {
  return {
    path: p.src,
    name: p.name,
    notes: p.counts.notes,
    attachments: p.counts.attachments,
    bytes: p.totalBytes,
    links: p.links.total,
    unresolvedLinks: p.links.unresolved,
    unresolvedTargets: p.links.unresolvedTargets,
    orphans: p.orphans,
    largeNotes: p.largeNotes,
    largestBytes: p.largestNoteBytes,
    bases: p.counts.bases,
    canvases: p.counts.canvases,
    tags: p.tags,
    attention: p.attention.map((a) => ({ kind: KIND[a.code] ?? 'other', title: TITLES[a.code] ?? 'Good to know', detail: a.message })),
    scannedMs: p.durationMs,
  }
}

interface Job {
  id: string
  ac: AbortController
  done: Promise<void>
  result: CortexImportResult | null
  error: string | null
}

export function createCortexImportService(o: CortexImportServiceOptions): CortexImportService {
  const jobs = new Map<string, Job>()

  const toResult = (id: string, r: ImportResult, extraReview: number): CortexImportResult => {
    const rep = r.report
    const lp = rep.linkParity
    const kept = lp ? (lp.identical ? lp.src.total : Math.min(lp.src.toNotes + lp.src.toFiles, lp.dest.toNotes + lp.dest.toFiles)) : rep.preview.links.total
    const notesBad = rep.breakdown.notes.total - rep.breakdown.notes.checked
    return {
      id,
      destination: r.dest,
      notes: rep.breakdown.notes,
      attachments: rep.breakdown.attachments,
      linksKept: kept,
      // Files are copied byte for byte and read back, so a link is only rewritten if a note failed its check.
      linksRewritten: rep.verification.mode === 'all' ? Math.max(0, notesBad) : 0,
      sourceUntouched: rep.sourceUntouched,
      elapsedMs: rep.durationMs,
      review: rep.preview.links.unresolvedTargets + rep.preview.orphans + rep.renamed.length + rep.conflicts.length + extraReview,
      reportPath: libraryPaths(r.dest).reportTxt,
    }
  }

  return {
    async detect() {
      const found = await (o.detectVaults ?? (() => detectObsidianVaultsAsync()))()
      return found
        .filter((v) => v.exists)
        .map((v) => ({ path: v.path, name: v.name, lastOpened: v.lastOpened ? Date.parse(v.lastOpened) : undefined, open: v.open }))
    },

    async preview(p) {
      return toCortexPreview(await previewImport(p))
    },

    destinationFor(src) {
      return path.resolve((o.defaultDestination ?? ((n) => defaultDestination(n, (x) => fs.existsSync(x))))(path.basename(path.resolve(String(src)))))
    },

    status(src, destination) {
      const root = path.resolve(String(src))
      const dest = path.resolve(destination || this.destinationFor(root))
      const lib = libraryPaths(dest)
      let st: ImportState | undefined
      try {
        st = JSON.parse(fs.readFileSync(lib.state, 'utf8')) as ImportState
      } catch {
        /* none */
      }
      if (!st || path.resolve(st.source).toLowerCase() !== root.toLowerCase()) return { state: 'none', destination: dest }
      return { state: st.status === 'complete' ? 'complete' : 'interrupted', destination: dest, startedAt: Date.parse(st.startedAt), finishedAt: st.finishedAt ? Date.parse(st.finishedAt) : undefined }
    },

    async verify(src, destination, vo) {
      const v = await verifyImport(String(src), String(destination), { quick: vo?.quick === true })
      return { ok: v.ok, checked: v.checked, identical: v.identical, bytes: v.bytes, missing: v.missingInDest.length, sourceChanged: v.sourceChanged.length, damaged: v.destModified.length, notImported: v.notImported.length, madeInCortex: v.extraInDest, linksIdentical: v.linkParity ? v.linkParity.identical : null, durationMs: v.durationMs, examples: [...v.missingInDest, ...v.destModified, ...v.sourceChanged, ...v.notImported].slice(0, 10) }
    },

    report(destination) {
      const lib = libraryPaths(String(destination))
      try {
        const report = JSON.parse(fs.readFileSync(lib.reportJson, 'utf8')) as ImportReport
        return { summary: report.summary, report }
      } catch {
        return null
      }
    },

    start(src, destination, so) {
      const root = path.resolve(String(src))
      const dest = path.resolve(destination || this.destinationFor(root))
      const mode = so?.mode === 'update' ? 'update' : 'new'
      assertSafePaths(root, dest) // refuses at once, so the UI shows the reason instead of a silent failure
      const id = randomUUID()
      const ac = new AbortController()
      const job: Job = { id, ac, done: Promise.resolve(), result: null, error: null }
      jobs.set(id, job)

      let phase: CortexImportPhase = 'read'
      let phaseStart = Date.now()
      let phaseBytes0 = 0
      const emit = (e: Omit<CortexImportEvent, 'id'>): void => o.emit({ id, ...e })

      job.done = (async () => {
        try {
          const res = await runImport(root, dest, {
            mode,
            signal: ac.signal,
            onProgress: (pr) => {
              const ph = PHASE[pr.phase]
              if (ph !== phase) {
                phase = ph
                phaseStart = Date.now()
                phaseBytes0 = pr.bytesDone
              }
              const moved = pr.bytesDone - phaseBytes0
              const left = pr.bytesTotal - pr.bytesDone
              const etaMs = (ph === 'copy' || ph === 'check') && moved > 0 && left > 0 ? Math.round(((Date.now() - phaseStart) / moved) * left) : undefined
              emit({ phase: ph, done: pr.filesDone, total: pr.filesTotal, file: pr.current, etaMs })
            },
          })
          if (res.status === 'cancelled') {
            emit({ phase: 'cancelled', done: 0, total: 0, message: 'Cancelled. Start again to continue where it stopped. Your vault was not changed.' })
            return
          }
          let extra = 0
          if (res.status === 'complete' && o.afterImport) {
            emit({ phase: 'index', done: 0, total: 0, message: 'Building the search index' })
            const r = await o.afterImport({ id, destination: res.dest, signal: ac.signal, progress: (done, total, message) => emit({ phase: 'index', done, total, message }) })
            extra = (r && r.review) || 0
          }
          job.result = toResult(id, res, extra)
          try {
            o.onFinish?.({ id, source: root, destination: res.dest, mode: res.mode, result: res })
          } catch {
            /* the host's bookkeeping must not break the job */
          }
          if (res.status === 'failed') {
            job.error = `${res.report.failures.length} files did not copy or did not match the original. Nothing was lost: run the import again to retry them.`
            emit({ phase: 'error', done: res.report.failures.length, total: res.report.counts.files, message: job.error })
          } else emit({ phase: 'done', done: res.report.counts.files, total: res.report.counts.files, message: res.summary })
        } catch (e) {
          job.error = e instanceof ImportError ? e.message : `The import stopped: ${(e as Error).message}`
          emit({ phase: ac.signal.aborted ? 'cancelled' : 'error', done: 0, total: 0, message: job.error })
        }
      })()
      return { id }
    },

    cancel(id) {
      jobs.get(String(id))?.ac.abort()
    },
    result: (id) => jobs.get(String(id))?.result ?? null,
    error: (id) => jobs.get(String(id))?.error ?? null,
    whenDone: (id) => jobs.get(String(id))?.done ?? Promise.resolve(),
  }
}
