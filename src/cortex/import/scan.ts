// Walks a vault (read only) and lists what an import would copy and what it would leave behind.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fsPath, joinRel, pool, errMsg } from './fsx'

export interface ScanFile {
  /** Path from the vault root, forward slashes. */
  rel: string
  size: number
  mtimeMs: number
}

export type SkipReason = 'obsidian' | 'trash' | 'git' | 'cortex' | 'os-junk' | 'symlink' | 'special' | 'unreadable' | 'temp'

export interface SkippedEntry {
  rel: string
  reason: SkipReason
  detail?: string
}

export interface ScanResult {
  /** Files that belong to the library. */
  files: ScanFile[]
  /** Every folder that is not skipped, including empty ones. */
  dirs: string[]
  /** Obsidian's own JSON and CSS (settings, plugin data, snippets), kept for reference. Paths start with ".obsidian/". */
  settings: ScanFile[]
  skipped: SkippedEntry[]
}

export interface ScanOptions {
  signal?: AbortSignal
  /** Copy a .git folder too. Off by default: version history stays with the original vault. */
  includeGit?: boolean
  onProgress?: (filesSeen: number) => void
}

const OS_JUNK = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '.stfolder', '.stversions', '$recycle.bin', '.spotlight-v100', '.trashes', '.fseventsd', '.temporaryitems', 'ehthumbs.db', '.apdisk'])
const WORKSPACE = /^workspaces?(-mobile)?\.json$/i
const SETTINGS_MAX = 5 * 1024 * 1024
const CONCURRENCY = 24

export const SETTINGS_DIR = '.cortex/obsidian-settings'

export async function scanVault(root: string, opts: ScanOptions = {}): Promise<ScanResult> {
  const out: ScanResult = { files: [], dirs: [], settings: [], skipped: [] }
  let seen = 0
  let level: string[] = ['']
  while (level.length && !opts.signal?.aborted) {
    const next: string[] = []
    await pool(
      level,
      CONCURRENCY,
      async (dirRel) => {
        const abs = dirRel ? path.join(root, ...dirRel.split('/')) : root
        let entries: fs.Dirent[]
        try {
          entries = await fs.promises.readdir(fsPath(abs), { withFileTypes: true })
        } catch (e) {
          out.skipped.push({ rel: dirRel || '.', reason: 'unreadable', detail: errMsg(e) })
          return
        }
        for (const ent of entries) {
          const rel = joinRel(dirRel, ent.name)
          const lower = ent.name.toLowerCase()
          const atRoot = dirRel === ''
          if (atRoot && ent.name === '.obsidian') {
            out.skipped.push({ rel, reason: 'obsidian', detail: 'settings copied to ' + SETTINGS_DIR })
            await collectSettings(root, rel, out, opts.signal)
            continue
          }
          if (atRoot && lower === '.trash') {
            out.skipped.push({ rel, reason: 'trash' })
            continue
          }
          if (atRoot && ent.name === '.git' && !opts.includeGit) {
            out.skipped.push({ rel, reason: 'git' })
            continue
          }
          if (atRoot && ent.name === '.cortex') {
            out.skipped.push({ rel, reason: 'cortex' })
            continue
          }
          if (OS_JUNK.has(lower) || lower.startsWith('.syncthing.')) {
            out.skipped.push({ rel, reason: 'os-junk' })
            continue
          }
          if (lower.endsWith('.cortex-part')) {
            out.skipped.push({ rel, reason: 'temp' })
            continue
          }
          let kind: 'dir' | 'file' | 'link' | 'other' = ent.isDirectory() ? 'dir' : ent.isFile() ? 'file' : ent.isSymbolicLink() ? 'link' : 'other'
          let st: fs.Stats | undefined
          try {
            // Dirent says "link" for cloud placeholders (OneDrive) too, so ask lstat before skipping.
            if (kind === 'link' || kind === 'file' || kind === 'other') {
              st = await fs.promises.lstat(fsPath(path.join(abs, ent.name)))
              kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other'
            }
          } catch (e) {
            out.skipped.push({ rel, reason: 'unreadable', detail: errMsg(e) })
            continue
          }
          if (kind === 'link') {
            let target = ''
            try {
              target = await fs.promises.readlink(fsPath(path.join(abs, ent.name)))
            } catch {
              /* unreadable link */
            }
            out.skipped.push({ rel, reason: 'symlink', detail: target ? `-> ${target}` : undefined })
          } else if (kind === 'dir') {
            out.dirs.push(rel)
            next.push(rel)
          } else if (kind === 'file' && st) {
            out.files.push({ rel, size: st.size, mtimeMs: st.mtimeMs })
            if (++seen % 500 === 0) opts.onProgress?.(seen)
          } else {
            out.skipped.push({ rel, reason: 'special' })
          }
        }
      },
      opts.signal,
    )
    level = next
  }
  opts.onProgress?.(seen)
  out.files.sort(byRel)
  out.dirs.sort()
  out.settings.sort(byRel)
  out.skipped.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  return out
}

const byRel = (a: { rel: string }, b: { rel: string }): number => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)

/** Settings worth keeping: every .json and .css file under .obsidian, minus workspace layout and plugin code. */
async function collectSettings(root: string, dirRel: string, out: ScanResult, signal?: AbortSignal): Promise<void> {
  const stack = [dirRel]
  while (stack.length && !signal?.aborted) {
    const cur = stack.pop() as string
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(fsPath(path.join(root, ...cur.split('/'))), { withFileTypes: true })
    } catch {
      continue
    }
    for (const ent of entries) {
      const rel = joinRel(cur, ent.name)
      if (ent.isDirectory()) {
        if (ent.name !== 'node_modules') stack.push(rel)
        continue
      }
      if (!ent.isFile()) continue
      const lower = ent.name.toLowerCase()
      if (!(lower.endsWith('.json') || lower.endsWith('.css')) || WORKSPACE.test(ent.name)) continue
      try {
        const st = await fs.promises.lstat(fsPath(path.join(root, ...rel.split('/'))))
        if (st.isFile() && st.size <= SETTINGS_MAX) out.settings.push({ rel, size: st.size, mtimeMs: st.mtimeMs })
      } catch {
        /* skip */
      }
    }
  }
}

/** One hash of every file's path, size and time, and every folder. Equal before and after means the vault was not touched. */
export function fingerprintScan(scan: Pick<ScanResult, 'files' | 'dirs' | 'settings'>): string {
  const h = createHash('sha1')
  for (const f of scan.files) h.update(`f${f.rel}${f.size}${f.mtimeMs}
`)
  for (const f of scan.settings) h.update(`s${f.rel}${f.size}${f.mtimeMs}
`)
  for (const d of scan.dirs) h.update(`d${d}
`)
  return h.digest('hex')
}
