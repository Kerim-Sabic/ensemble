// previewImport: what an import of this vault would bring over and what needs attention. Read only.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { analyzeNotes, type Analysis } from './analyze'
import { extOf, fsPath, isMac, isWin } from './fsx'
import { ImportError } from './errors'
import { findNameProblems } from './names'
import { readObsidianSettings, type ObsidianSettings } from './obsidian'
import { scanVault, type ScanResult } from './scan'
import type { AttentionItem, ImportPreview, TypeCount } from './types'

const CATEGORIES: Record<string, string[]> = {
  images: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'heic', 'tif', 'tiff', 'ico'],
  audio: ['mp3', 'wav', 'm4a', 'ogg', 'oga', 'flac', 'aac', '3gp', 'opus'],
  video: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'wmv'],
  pdf: ['pdf'],
  documents: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'csv', 'epub', 'txt'],
  archives: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'],
}
const CATEGORY_OF = new Map<string, string>()
for (const [cat, exts] of Object.entries(CATEGORIES)) for (const e of exts) CATEGORY_OF.set(e, cat)

/** Rough speeds measured on a laptop SSD (see fidelity run); only used for the time estimate. */
/** A note this big or bigger is flagged: most editors slow down on it. */
export const LARGE_NOTE_BYTES = 256 * 1024

const RATE = { filesPerSecond: 350, megabytesPerSecond: 160, notesAnalyzedPerSecond: 2500 }

/** Where a new user's library goes by default: ~/Cortex/<vault name>. */
export function defaultDestination(srcName: string, exists: (p: string) => boolean = () => false, home = os.homedir()): string {
  const clean = srcName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'Vault'
  const base = path.join(home, 'Cortex', clean)
  if (!exists(base)) return base
  for (let n = 2; ; n++) if (!exists(`${base} (${n})`)) return `${base} (${n})`
}

export function estimateSeconds(files: number, bytes: number, notes: number): number {
  // Copy, then hash the library again, then read the notes: the bytes are touched about 2.2 times.
  const s = files / RATE.filesPerSecond + (bytes * 2.2) / (RATE.megabytesPerSecond * 1024 * 1024) + notes / RATE.notesAnalyzedPerSecond
  return Math.max(1, Math.round(s))
}

export interface PreviewOptions {
  signal?: AbortSignal
  /** Where the library would go. Used to judge path lengths. Default: the default destination. */
  dest?: string
  /** Judge names for this destination instead of this computer. */
  destPlatform?: { windows: boolean; caseInsensitive: boolean }
  /** Skip reading notes: counts and file names only, much faster on a huge vault. */
  shallow?: boolean
  includeGit?: boolean
}

export async function previewImport(src: string, opts: PreviewOptions = {}): Promise<ImportPreview> {
  const t0 = Date.now()
  const root = path.resolve(src)
  if (!fs.statSync(fsPath(root), { throwIfNoEntry: false })?.isDirectory()) throw new ImportError('SRC_MISSING', `The vault folder does not exist: ${root}`)
  const scan = await scanVault(root, { signal: opts.signal, includeGit: opts.includeGit })
  const settings = await readObsidianSettings(root)
  const analysis = opts.shallow ? undefined : await analyzeNotes(root, scan.files, { signal: opts.signal })
  const dest = opts.dest ?? defaultDestination(path.basename(root))
  return buildPreview(root, scan, settings, analysis, { dest, platform: opts.destPlatform, durationMs: Date.now() - t0 })
}

export function buildPreview(
  root: string,
  scan: ScanResult,
  settings: ObsidianSettings,
  analysis: Analysis | undefined,
  info: { dest: string; platform?: { windows: boolean; caseInsensitive: boolean }; durationMs: number },
): ImportPreview {
  const platform = info.platform ?? { windows: isWin, caseInsensitive: isWin || isMac }
  let notes = 0
  let canvases = 0
  let bases = 0
  let attachments = 0
  let noteBytes = 0
  let largeNotes = 0
  let largestNote = 0
  let totalBytes = 0
  const byType: Record<string, TypeCount> = {}
  const byExt = new Map<string, TypeCount>()
  for (const f of scan.files) {
    totalBytes += f.size
    const ext = extOf(f.rel)
    const e = byExt.get(ext) ?? { count: 0, bytes: 0 }
    e.count++
    e.bytes += f.size
    byExt.set(ext, e)
    if (ext === 'md') {
      notes++
      noteBytes += f.size
      if (f.size >= LARGE_NOTE_BYTES) largeNotes++
      if (f.size > largestNote) largestNote = f.size
    } else if (ext === 'canvas') canvases++
    else if (ext === 'base') bases++
    else {
      attachments++
      const cat = CATEGORY_OF.get(ext) ?? 'other'
      const t = (byType[cat] ??= { count: 0, bytes: 0 })
      t.count++
      t.bytes += f.size
    }
  }
  for (const f of scan.settings) totalBytes += f.size
  const skipped: Record<string, number> = {}
  for (const s of scan.skipped) skipped[s.reason] = (skipped[s.reason] ?? 0) + 1
  const largest = [...scan.files].sort((a, b) => b.size - a.size).slice(0, 5)

  const names = findNameProblems(
    scan.files.map((f) => f.rel),
    { ...platform, destRootLength: info.dest.length },
  )
  const syn = analysis?.syntax
  const empty = {
    dataview: { blocks: 0, jsBlocks: 0, inlineQueries: 0, inlineFields: 0, notes: 0, examples: [] as string[] },
    templater: { occurrences: 0, notes: 0, examples: [] as string[] },
  }
  const links = analysis?.links ?? { total: 0, embeds: 0, toNotes: 0, toFiles: 0, unresolved: 0, unresolvedTargets: 0, unresolvedExamples: [], digest: '' }
  const preview: ImportPreview = {
    src: root,
    name: path.basename(root),
    durationMs: info.durationMs,
    counts: {
      notes,
      attachments,
      canvases,
      bases,
      folders: scan.dirs.length,
      files: scan.files.length + scan.settings.length,
      skipped: scan.skipped.length,
    },
    totalBytes,
    noteBytes,
    orphans: analysis?.orphans ?? 0,
    tags: analysis?.tags ?? 0,
    largeNotes,
    largestNoteBytes: largestNote,
    attachmentsByType: byType,
    topExtensions: [...byExt.entries()]
      .map(([ext, v]) => ({ ext: ext || '(none)', ...v }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    largestFiles: largest.map((f) => ({ rel: f.rel, bytes: f.size })),
    skipped,
    skippedExamples: scan.skipped.slice(0, 50),
    dataview: syn?.dataview ?? empty.dataview,
    templater: syn?.templater ?? empty.templater,
    otherSyntax: {
      tasksBlocks: syn?.tasksBlocks ?? 0,
      queryBlocks: syn?.queryBlocks ?? 0,
      baseBlocks: syn?.baseBlocks ?? 0,
      excalidrawNotes: syn?.excalidrawNotes ?? 0,
      kanbanNotes: syn?.kanbanNotes ?? 0,
    },
    plugins: { community: settings.communityPlugins, core: settings.corePlugins },
    attachmentPolicy: settings.attachments,
    linkFormat: { format: settings.links.format, relative: settings.links.relative },
    links,
    filenames: {
      problems: names.problems,
      caseClashes: names.caseClashes,
      maxPathLength: names.maxPathLength,
      longPaths: names.problems.filter((p) => p.problem === 'path-too-long').length,
    },
    unclosedFrontmatter: syn?.unclosedFrontmatter ?? [],
    notesNotRead: syn?.notesNotRead ?? [],
    estimate: { seconds: estimateSeconds(scan.files.length + scan.settings.length, totalBytes, notes), basis: `${scan.files.length + scan.settings.length} files, ${(totalBytes / 1048576).toFixed(0)} MB` },
    attention: [],
  }
  preview.attention = attentionFor(preview, !analysis)
  return preview
}

const names = (xs: { name: string }[]): string => xs.map((x) => x.name).join(', ')
const pl = (n: number, one: string, many = one + 's'): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** What the user should know before and after switching. Plain sentences, most important first. */
export function attentionFor(p: Pick<ImportPreview, 'orphans' | 'largeNotes' | 'largestNoteBytes' | 'counts' | 'dataview' | 'templater' | 'otherSyntax' | 'plugins' | 'links' | 'filenames' | 'skipped' | 'skippedExamples' | 'unclosedFrontmatter' | 'notesNotRead' | 'largestFiles'>, shallow = false): AttentionItem[] {
  const out: AttentionItem[] = []
  const dv = p.dataview
  const dvTotal = dv.blocks + dv.jsBlocks
  if (dvTotal > 0 || dv.inlineQueries > 0)
    out.push({
      level: 'warn',
      code: 'dataview-queries',
      count: dvTotal + dv.inlineQueries,
      message: `${pl(dvTotal, 'Dataview query block')} and ${pl(dv.inlineQueries, 'inline query', 'inline queries')} in ${pl(dv.notes, 'note')} will show as plain code until Cortex runs queries. The text is kept exactly as written.`,
      examples: dv.examples,
    })
  if (dv.inlineFields > 0)
    out.push({ level: 'info', code: 'dataview-fields', count: dv.inlineFields, message: `${pl(dv.inlineFields, 'inline field')} (key:: value) stay in the notes as readable text.` })
  if (p.templater.occurrences > 0)
    out.push({
      level: 'warn',
      code: 'templater',
      count: p.templater.occurrences,
      message: `${pl(p.templater.occurrences, 'Templater tag')} in ${pl(p.templater.notes, 'note')} are kept as text and do not run in Cortex.`,
      examples: p.templater.examples,
    })
  if (p.plugins.community.length)
    out.push({
      level: 'warn',
      code: 'community-plugins',
      count: p.plugins.community.length,
      message: `${pl(p.plugins.community.length, 'community plugin')} enabled in Obsidian (${names(p.plugins.community)}). Their settings and data are kept in .cortex/obsidian-settings but the plugins are not active in Cortex.`,
    })
  const syntaxNotes = p.otherSyntax.excalidrawNotes + p.otherSyntax.kanbanNotes + p.otherSyntax.tasksBlocks
  if (syntaxNotes > 0)
    out.push({
      level: 'info',
      code: 'plugin-notes',
      count: syntaxNotes,
      message: `Plugin content kept as written: ${p.otherSyntax.excalidrawNotes} Excalidraw drawings, ${p.otherSyntax.kanbanNotes} Kanban boards, ${p.otherSyntax.tasksBlocks} Tasks queries. They display as text or code until Cortex supports them.`,
    })
  if (!shallow && p.links.unresolved > 0)
    out.push({
      level: 'warn',
      code: 'unresolved-links',
      count: p.links.unresolved,
      message: `${pl(p.links.unresolved, 'link')} point to nothing, in Obsidian too. They are copied as they are and will keep pointing to nothing.`,
      examples: p.links.unresolvedExamples.slice(0, 5).map((e) => `${e.from}:${e.line} -> ${e.target}`),
    })
  if (!shallow && p.orphans > 0)
    out.push({ level: 'info', code: 'orphans', count: p.orphans, message: `${pl(p.orphans, 'note')} have no links to or from any other note. They come over unchanged and go to the review queue.` })
  if (p.largeNotes > 0)
    out.push({ level: 'info', code: 'large-notes', count: p.largeNotes, message: `${pl(p.largeNotes, 'note')} over 256 KB (largest ${(p.largestNoteBytes / 1048576).toFixed(1)} MB). Copied as they are; they may open slowly.` })
  if (p.counts.bases > 0)
    out.push({ level: 'info', code: 'bases', count: p.counts.bases, message: `${pl(p.counts.bases, 'Base file')} kept as files, unchanged.` })
  const f = p.filenames
  const renamedProblems = f.problems.filter((x) => x.problem !== 'path-too-long')
  const longPaths = f.problems.filter((x) => x.problem === 'path-too-long')
  if (renamedProblems.length)
    out.push({
      level: 'warn',
      code: 'filename-problems',
      count: renamedProblems.length,
      message: `${pl(renamedProblems.length, 'file name')} cannot be created as written on this computer (${[...new Set(renamedProblems.map((x) => x.problem))].join(', ')}). They get a safe name; the report lists each one. Links to a renamed file need updating.`,
      examples: renamedProblems.slice(0, 5).map((x) => `${x.rel} (${x.problem})`),
    })
  if (longPaths.length)
    out.push({
      level: 'info',
      code: 'long-paths',
      count: longPaths.length,
      message: `${pl(longPaths.length, 'path')} are longer than 260 characters here. They are copied intact, but some Windows tools (Explorer, older programs) cannot open them.`,
      examples: longPaths.slice(0, 3).map((x) => x.rel),
    })
  if (f.caseClashes.length)
    out.push({
      level: 'warn',
      code: 'case-clashes',
      count: f.caseClashes.length,
      message: `${pl(f.caseClashes.length, 'group')} of files differ only in capital letters, which Windows and macOS treat as one name. The later ones get a suffix.`,
      examples: f.caseClashes.slice(0, 3).map((g) => g.join(' | ')),
    })
  if (p.skipped['symlink'])
    out.push({
      level: 'warn',
      code: 'symlinks',
      count: p.skipped['symlink'],
      message: `${pl(p.skipped['symlink'], 'shortcut or link')} (symlink, junction) skipped, not followed. What they point to is not copied unless it is also inside the vault.`,
      examples: p.skippedExamples.filter((s) => s.reason === 'symlink').slice(0, 5).map((s) => s.rel),
    })
  if (p.skipped['unreadable'] || p.skipped['special'])
    out.push({ level: 'warn', code: 'unreadable', count: (p.skipped['unreadable'] ?? 0) + (p.skipped['special'] ?? 0), message: 'Some entries could not be read and were skipped.', examples: p.skippedExamples.filter((s) => s.reason === 'unreadable' || s.reason === 'special').slice(0, 5).map((s) => `${s.rel} ${s.detail ?? ''}`.trim()) })
  if (p.skipped['git'])
    out.push({ level: 'info', code: 'git-history', message: 'A .git folder was not copied. Version history stays with the original vault.' })
  if (p.skipped['trash'])
    out.push({ level: 'info', code: 'trash', message: "Obsidian's .trash folder was not copied." })
  if (p.unclosedFrontmatter.length)
    out.push({ level: 'info', code: 'frontmatter', count: p.unclosedFrontmatter.length, message: `${pl(p.unclosedFrontmatter.length, 'note')} start with --- but never close the properties block. Copied as they are.`, examples: p.unclosedFrontmatter.slice(0, 5) })
  if (p.notesNotRead.length)
    out.push({ level: 'info', code: 'notes-not-read', count: p.notesNotRead.length, message: `${pl(p.notesNotRead.length, 'very large note')} were copied but not read for this summary.`, examples: p.notesNotRead.slice(0, 5) })
  const big = p.largestFiles.filter((x) => x.bytes > 500 * 1024 * 1024)
  if (big.length)
    out.push({ level: 'info', code: 'big-files', count: big.length, message: `${pl(big.length, 'file')} over 500 MB. They are copied in pieces and take most of the time.`, examples: big.map((x) => `${x.rel} (${(x.bytes / 1048576).toFixed(0)} MB)`) })
  return out
}


