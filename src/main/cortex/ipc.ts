// What the Cortex window calls. Every method is read-only except cortexSave (hash-locked) and cortexDecide
// (a review decision, kept in the app's data folder, never in the library).
// The transfer from Obsidian ("Bring your knowledge") is answered by src/main/cortex-import.ts.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type {
  CortexActivity,
  CortexGraphData,
  CortexHit,
  CortexLibraryInfo,
  CortexNote,
  CortexNoteRow,
  CortexSaveResult,
  CortexTreeNode,
  DetectedVault,
  CortexImportEvent,
  CortexImportPreview,
  CortexImportResult,
  ReviewItem,
} from '../../shared/cortex-types'
import { Library } from './library'

export interface CortexCtx {
  /** The vault the team uses, or null. */
  vaultPath(): string | null
  /** Where Cortex keeps what is not the user's notes: review decisions. */
  stateDir: string
  /** Pushes an event to the window. */
  send(channel: string, payload: unknown): void
  /** Extra folders to look for pictures in (for example media moved out of the vault). */
  mediaRoots?: string[]
  /**
   * The engine's search over the same vault (src/cortex: words and meaning together), when the
   * engine has it open. The window's search box and the agents' vault_search then use one index.
   */
  find?(query: string, opts: { limit?: number; folder?: string }): Promise<{ path: string; title: string; folder: string; heading?: string; snippet: string; score: number; type?: string; status?: string; updated?: string }[]> | null
  /** Tells the engine a note was just written by the window, so its index has it at once. */
  noted?(rel: string): void
}

const libs = new Map<string, Library>()
export function libraryFor(root: string, ctx: Pick<CortexCtx, 'stateDir' | 'mediaRoots'>): Library {
  const key = path.resolve(root).toLowerCase()
  let l = libs.get(key)
  if (!l) {
    l = new Library(path.resolve(root), { stateDir: path.join(ctx.stateDir, crypto.createHash('sha1').update(key).digest('hex').slice(0, 10)), mediaRoots: ctx.mediaRoots })
    libs.set(key, l)
  }
  return l
}

export function cortexApi(ctx: CortexCtx) {
  const lib = (): Library | null => {
    const root = ctx.vaultPath()
    return root && fs.existsSync(root) ? libraryFor(root, ctx) : null
  }
  return {
    cortexLibrary: (): CortexLibraryInfo | null => lib()?.info() ?? null,
    cortexTree: (): CortexTreeNode | null => lib()?.tree() ?? null,
    cortexList: (folder: string): CortexNoteRow[] => lib()?.list(String(folder || '')) ?? [],
    cortexRecent: (): CortexNoteRow[] => lib()?.recent() ?? [],
    cortexSearch: async (q: string, opts?: { limit?: number; folder?: string }): Promise<CortexHit[]> => {
      const l = lib()
      if (!l) return []
      const query = String(q || '')
      // An empty box shows what changed lately; that list is the window's own.
      if (!query.trim()) return l.search(query, opts)
      try {
        const found = await ctx.find?.(query, { limit: opts?.limit, folder: opts?.folder })
        if (found) return found.map((h) => ({ ...h, kind: 'note' as const }))
      } catch {
        /* the engine is busy or closed: the window's own search still answers */
      }
      return l.search(query, opts)
    },
    cortexRead: (ref: string): CortexNote | null => lib()?.read(String(ref || '')) ?? null,
    cortexSave: (p: string, content: string, expectedHash: string | null): CortexSaveResult => {
      const l = lib()
      if (!l) return { ok: false, error: 'There is no library open.' }
      const r = l.save(String(p || ''), String(content ?? ''), expectedHash ?? null)
      if (r.ok) {
        const rel = l.resolve(String(p || '')) || String(p || '')
        try {
          ctx.noted?.(rel)
        } catch {
          /* the engine's watcher will pick it up */
        }
      }
      return r
    },
    cortexAsset: (ref: string, from?: string) => lib()?.asset(String(ref || ''), from ? String(from) : undefined) ?? null,
    cortexReview: (): ReviewItem[] => lib()?.review() ?? [],
    cortexDecide: (id: string, state: ReviewItem['state'], snoozeDays?: number): void => lib()?.decide(String(id), state, snoozeDays),
    cortexGraph: (opts?: { focus?: string; depth?: 1 | 2 | 3; max?: number; orphans?: boolean }): CortexGraphData => lib()?.graph(opts) ?? { nodes: [], edges: [], totals: { notes: 0, links: 0, missing: 0, orphans: 0 } },
    cortexActivity: (): CortexActivity[] => [],
  }
}

export type CortexApi = ReturnType<typeof cortexApi>
