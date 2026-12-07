// The import's record of what it copied: path, size, SHA-1. Stored as JSON lines so a crash
// loses at most the last line, and a library of a million files streams instead of loading at once.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fsPath, retry } from './fsx'

export interface ManifestEntry {
  /** Path in the source vault, forward slashes. */
  path: string
  /** Path in the library, forward slashes. Differs from path only when the name had to change. */
  dest: string
  size: number
  sha1: string
  /** Modified time of the source file when it was copied. */
  mtimeMs: number
  /** Obsidian settings kept for reference. */
  kind?: 'settings'
  /** The source no longer has this file. */
  gone?: boolean
}

export interface LibraryPaths {
  root: string
  dir: string
  manifest: string
  journal: string
  state: string
  importJson: string
  reportJson: string
  reportTxt: string
  settingsDir: string
  conflictsDir: string
}

export function libraryPaths(dest: string): LibraryPaths {
  const root = path.resolve(dest)
  const dir = path.join(root, '.cortex')
  return {
    root,
    dir,
    manifest: path.join(dir, 'manifest.jsonl'),
    journal: path.join(dir, 'import-journal.jsonl'),
    state: path.join(dir, 'import-state.json'),
    importJson: path.join(dir, 'import.json'),
    reportJson: path.join(dir, 'import-report.json'),
    reportTxt: path.join(dir, 'import-report.txt'),
    settingsDir: path.join(dir, 'obsidian-settings'),
    conflictsDir: path.join(dir, 'import-conflicts'),
  }
}

export interface ImportState {
  version: 1
  source: string
  mode: 'new' | 'update'
  status: 'running' | 'cancelled' | 'failed' | 'complete'
  startedAt: string
  finishedAt?: string
  pid: number
}

export async function readJsonFile<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await fs.promises.readFile(fsPath(file), 'utf8')) as T
  } catch {
    return undefined
  }
}

export async function writeFileAtomic(file: string, data: string): Promise<void> {
  await fs.promises.mkdir(fsPath(path.dirname(file)), { recursive: true })
  const tmp = `${file}.tmp`
  await fs.promises.writeFile(fsPath(tmp), data)
  await retry(() => fs.promises.rename(fsPath(tmp), fsPath(file)))
}

async function readLines(file: string, each: (obj: Record<string, unknown>) => void): Promise<boolean> {
  let text: string
  try {
    text = await fs.promises.readFile(fsPath(file), 'utf8')
  } catch {
    return false
  }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      each(JSON.parse(line))
    } catch {
      /* a half-written last line */
    }
  }
  return true
}

/** The manifest, with the journal of an unfinished run laid over it. Later lines win. */
export async function loadEntries(p: LibraryPaths): Promise<{ entries: Map<string, ManifestEntry>; hasManifest: boolean; hasJournal: boolean }> {
  const entries = new Map<string, ManifestEntry>()
  const take = (o: Record<string, unknown>): void => {
    if (typeof o.path === 'string' && typeof o.dest === 'string' && typeof o.sha1 === 'string') entries.set(o.path, o as unknown as ManifestEntry)
  }
  const hasManifest = await readLines(p.manifest, take)
  const hasJournal = await readLines(p.journal, take)
  return { entries, hasManifest, hasJournal }
}

/** Appends one line per finished file to the journal. */
export class Journal {
  private fd: number
  constructor(file: string) {
    fs.mkdirSync(fsPath(path.dirname(file)), { recursive: true })
    this.fd = fs.openSync(fsPath(file), 'a')
  }
  add(e: ManifestEntry): void {
    fs.writeSync(this.fd, JSON.stringify(e) + '\n')
  }
  close(): void {
    fs.closeSync(this.fd)
  }
}

export async function writeManifest(p: LibraryPaths, entries: Map<string, ManifestEntry>, dirs: string[], meta: { source: string }): Promise<void> {
  const header = { type: 'cortex-manifest', version: 1, algorithm: 'sha1', source: meta.source, writtenAt: new Date().toISOString(), files: entries.size }
  const lines = [JSON.stringify(header)]
  for (const e of [...entries.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) lines.push(JSON.stringify(e))
  await writeFileAtomic(p.manifest, lines.join('\n') + '\n')
  await writeFileAtomic(path.join(p.dir, 'folders.json'), JSON.stringify(dirs))
}

/** SHA-1 of a file, read in pieces so memory stays flat for any size. */
export async function hashFile(file: string, o: { sizeHint?: number; chunk?: number; signal?: AbortSignal } = {}): Promise<{ sha1: string; size: number }> {
  const signal = o.signal
  const chunk = Math.max(4096, Math.min(o.chunk ?? 1 << 20, (o.sizeHint ?? Infinity) + 1))
  const fh = await retry(() => fs.promises.open(fsPath(file), 'r'))
  try {
    const h = createHash('sha1')
    const buf = Buffer.allocUnsafe(chunk)
    let size = 0
    for (;;) {
      if (signal?.aborted) throw new Error('aborted')
      const { bytesRead } = await fh.read(buf, 0, chunk, null)
      if (!bytesRead) break
      h.update(buf.subarray(0, bytesRead))
      size += bytesRead
    }
    return { sha1: h.digest('hex'), size }
  } finally {
    await fh.close()
  }
}
