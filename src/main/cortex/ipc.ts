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
import { saveStudy, studySnapshot } from './study'
import type { SkillLibrary } from '../skills'
import type { CortexNoteSettings } from '@shared/cortex-types'

/** Reads .obsidian/<file>.json, else the copy an import keeps in .cortex/obsidian-settings/. Anything unreadable counts as absent. */
function obsidianJson(root: string, file: string): Record<string, unknown> | null {
  for (const p of [path.join(root, '.obsidian', file), path.join(root, '.cortex', 'obsidian-settings', file)]) {
    try {
      const v = JSON.parse(fs.readFileSync(p, 'utf8'))
      if (v && typeof v === 'object') return v as Record<string, unknown>
    } catch {
      /* not there, or not JSON */
    }
  }
  return null
}
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : undefined)
export function noteSettings(root: string | null): CortexNoteSettings {
  if (!root) return {}
  const d = obsidianJson(root, 'daily-notes.json')
  const t = obsidianJson(root, 'templates.json')
  return {
    ...(d ? { daily: { folder: str(d.folder), format: str(d.format), template: str(d.template) } } : {}),
    ...(t ? { templates: { folder: str(t.folder), dateFormat: str(t.dateFormat), timeFormat: str(t.timeFormat) } } : {}),
  }
}
import { keepTime, timeApi, type TimeHost } from './time'

export interface CortexCtx {
  skills?: Pick<SkillLibrary, 'scan' | 'list' | 'studyRevisions'>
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
  /** Diagnose (diagnose-ipc.ts): the chats folder, whose traces say which notes the agents read. */
  chatsDir?: string
  /** Diagnose: messages of every chat that match words, best first (the chat index). */
  chats?(query: string, limit: number): Promise<{ chatId: string; title: string; user: boolean; ts: number; text: string }[]>
  /** Diagnose: one answer from a model that knows nothing else, or null when none may be asked. */
  ask?(system: string, prompt: string): Promise<string | null>
  /** Diagnose: model calls allowed a day (default in diagnose-ipc.ts). */
  asksPerDay?: number
  /** The scripted demo team: its demo vault gets a fixed, realistic diagnosis. */
  demo?: boolean
  /** Rewire (resort-ipc.ts): where the engine keeps this library's index, and the model that made its vectors (null: none yet). */
  engine?(): { indexDir: string; model: string | null } | null
  /** Rewire: a few short texts as vectors of that model, or null when it is not ready. */
  embed?(texts: string[]): Promise<Float32Array[] | null>
  /** Time travel (time.ts): chats, teammates and studies by id, for where a note came from. */
  time?: TimeHost
}

const libs = new Map<string, Library>()
export function libraryFor(root: string, ctx: Pick<CortexCtx, 'stateDir' | 'mediaRoots'>): Library {
  const key = path.resolve(root).toLowerCase()
  let l = libs.get(key)
  if (!l) {
    const stateDir = path.join(ctx.stateDir, crypto.createHash('sha1').update(key).digest('hex').slice(0, 10))
    l = new Library(path.resolve(root), { stateDir, mediaRoots: ctx.mediaRoots })
    keepTime(l, stateDir)
    libs.set(key, l)
  }
  return l
}

/** The same calls, their file read with the first of them (180 kB of our own code nobody needs at the start). All of them answer with a promise. */
function late<T extends { [K in keyof T]: (...args: never[]) => Promise<unknown> }>(there: () => Promise<T>, names: Record<keyof T, true>): T {
  const call = (name: keyof T) => async (...args: never[]): Promise<unknown> => (await there())[name](...args)
  return Object.fromEntries((Object.keys(names) as (keyof T)[]).map((name) => [name, call(name)])) as T
}

export function cortexApi(ctx: CortexCtx) {
  const lib = (): Library | null => {
    const root = ctx.vaultPath()
    return root && fs.existsSync(root) ? libraryFor(root, ctx) : null
  }
  // Re-sort (src/main/cortex/resort-ipc.ts) and Diagnose (src/main/cortex/diagnose-ipc.ts): one file each, one owner each.
  let resort: Promise<ReturnType<typeof import('./resort-ipc').resortApi>> | undefined
  let diagnosis: Promise<ReturnType<typeof import('./diagnose-ipc').diagnoseApi>> | undefined
  return {
    cortexLibrary: (): CortexLibraryInfo | null => lib()?.info() ?? null,
    cortexStudy: async (name: string, page?: number) => {
      if (!ctx.skills) return null
      const library = lib()
      await library?.prepareStudyLinks()
      if (library !== lib()) return null
      return studySnapshot(ctx.skills, library, String(name), page)
    },
    cortexSaveStudy: (name: string, fingerprint: string): import('../../shared/study-map').StudySaved => {
      if (!ctx.skills) return { ok: false, error: 'Learning is unavailable.' }
      const result = saveStudy(ctx.skills, lib(), String(name), String(fingerprint))
      if (result.ok && !result.existing) {
        try { ctx.noted?.(result.path) } catch { /* The local index also watches this folder. */ }
      }
      return result
    },
    cortexTree: (): CortexTreeNode | null => lib()?.tree() ?? null,
    cortexList: (folder: string): CortexNoteRow[] => lib()?.list(String(folder || ''), Infinity) ?? [],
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
    cortexGraph: async (opts?: { focus?: string; depth?: 1 | 2 | 3; max?: number; orphans?: boolean }): Promise<CortexGraphData> => {
      const [{ rewiredOnGraph }, { tumorsOnGraph }] = await Promise.all([import('./resort-ipc'), import('./diagnose-ipc')])
      const l = lib()
      return l ? tumorsOnGraph(l.root, rewiredOnGraph(l.root, l.graph(opts))) : { nodes: [], edges: [], totals: { notes: 0, links: 0, missing: 0, orphans: 0 } }
    },
    cortexActivity: (): CortexActivity[] => [],
    // Tags and property names for the Tags pane: the library's cached index, read in the main process only.
    cortexPropertyIndex: (): import('../../shared/cortex-types').CortexPropertyIndexRow[] => lib()?.propertyIndex() ?? [],
    // Obsidian's Daily notes and Templates settings, so a person who moved keeps their habits. Read only.
    cortexNoteSettings: (): CortexNoteSettings => noteSettings(lib()?.root ?? null),
    ...late(() => (resort ??= import('./resort-ipc').then((m) => m.resortApi(ctx, lib))), { cortexResort: true, cortexResortLast: true, cortexResortCancel: true, cortexAcceptLinks: true, cortexUndoLinks: true, cortexRelated: true }),
    ...late(() => (diagnosis ??= import('./diagnose-ipc').then((m) => m.diagnoseApi(ctx, lib))), { cortexDiagnose: true, cortexDiagnoseCancel: true, cortexDiagnosisLast: true, cortexTumors: true, cortexTumorAct: true }),
    ...timeApi(ctx, lib),
  }
}

export type CortexApi = ReturnType<typeof cortexApi>
