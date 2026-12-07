// runImport: copies an Obsidian vault into a Cortex library without changing a byte of it.
//
// Safety rules, in the order they matter:
//   1. The source is only ever opened for reading. Nothing in this file writes under `src`.
//   2. The destination must be empty (new), or a library this tool made from the same source (update/resume).
//   3. A file reaches its final name only after every byte is written (copy to *.cortex-part, then rename),
//      so a crash never leaves a half file under a real name.
//   4. Each finished file is journalled. A crash or cancel resumes from the journal.
//   5. After copying, every file in the library is read back and its SHA-1 compared with the one
//      computed while reading the source.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { analyzeNotes, type Analysis } from './analyze'
import { AbortedError, errMsg, extOf, fsPath, isMac, isSameOrInside, isWin, pool, retry } from './fsx'
import { ImportError } from './errors'
import { Journal, hashFile, libraryPaths, loadEntries, readJsonFile, writeFileAtomic, writeManifest, type ImportState, type LibraryPaths, type ManifestEntry } from './manifest'
import { DestMapper } from './names'
import { readObsidianSettings } from './obsidian'
import { buildPreview } from './preview'
import { buildReport, parityOf } from './report'
import { SETTINGS_DIR, fingerprintScan, scanVault, type ScanFile, type ScanResult } from './scan'
import type { Failure, ImportOptions, ImportProgress, ImportReport, ImportResult, LinkParity, RenamedFile } from './types'

export { ImportError }

const abs = (root: string, rel: string): string => path.join(root, ...rel.split('/'))

/** Checks the two folders before anything is created. */
export function assertSafePaths(src: string, dest: string): void {
  let st: fs.Stats | undefined
  try {
    st = fs.statSync(fsPath(src))
  } catch {
    /* handled below */
  }
  if (!st?.isDirectory()) throw new ImportError('SRC_MISSING', `The vault folder does not exist: ${src}`)
  const a = path.resolve(src)
  const b = path.resolve(dest)
  if (isSameOrInside(a, b) && isSameOrInside(b, a)) throw new ImportError('SAME_FOLDER', 'The vault and the library are the same folder.')
  if (isSameOrInside(b, a)) throw new ImportError('DEST_INSIDE_SRC', 'The library cannot be inside the vault, because it would change the vault.')
  if (isSameOrInside(a, b)) throw new ImportError('SRC_INSIDE_DEST', 'The vault cannot be inside the library folder.')
}

/** Does the destination ignore capital letters in names? Tried by creating two files. */
async function detectCaseInsensitive(dir: string): Promise<boolean> {
  const a = path.join(dir, '.case-probe-A')
  const b = path.join(dir, '.case-probe-a')
  try {
    await fs.promises.mkdir(fsPath(dir), { recursive: true })
    await fs.promises.writeFile(fsPath(a), '')
    const same = fs.existsSync(fsPath(b))
    await fs.promises.rm(fsPath(a), { force: true })
    return same
  } catch {
    return isWin || isMac
  }
}

const TMP = '.cortex-part'

interface CopyOutcome {
  sha1: string
  size: number
  mtimeMs: number
  /** The source changed while it was being read. */
  unstable: boolean
}

/** Copies one file, hashing as it goes. Reads the source once. */
async function copyOne(srcFile: string, destFile: string, chunk: number, signal?: AbortSignal): Promise<CopyOutcome> {
  await fs.promises.mkdir(fsPath(path.dirname(destFile)), { recursive: true })
  const tmp = destFile + TMP
  for (let attempt = 0; ; attempt++) {
    const rfh = await retry(() => fs.promises.open(fsPath(srcFile), 'r'))
    let size = 0
    let sha1 = ''
    let before: fs.Stats
    try {
      before = await rfh.stat()
      const h = createHash('sha1')
      const buf = Buffer.allocUnsafe(Math.max(4096, Math.min(chunk, before.size + 1)))
      const wfh = await retry(() => fs.promises.open(fsPath(tmp), 'w'))
      try {
        for (;;) {
          if (signal?.aborted) throw new AbortedError()
          const { bytesRead } = await rfh.read(buf, 0, buf.length, null)
          if (!bytesRead) break
          h.update(buf.subarray(0, bytesRead))
          let off = 0
          while (off < bytesRead) off += (await wfh.write(buf, off, bytesRead - off)).bytesWritten
          size += bytesRead
        }
        sha1 = h.digest('hex')
      } catch (e) {
        await wfh.close().catch(() => undefined)
        await fs.promises.rm(fsPath(tmp), { force: true }).catch(() => undefined)
        throw e
      }
      await wfh.close()
    } finally {
      await rfh.close()
    }
    let after: fs.Stats | undefined
    try {
      after = await fs.promises.lstat(fsPath(srcFile))
    } catch {
      /* removed meanwhile */
    }
    const unstable = !after || after.mtimeMs !== before.mtimeMs || after.size !== size
    if (unstable && attempt < 2) {
      await fs.promises.rm(fsPath(tmp), { force: true }).catch(() => undefined)
      continue
    }
    try {
      await retry(() => fs.promises.rename(fsPath(tmp), fsPath(destFile)))
    } catch {
      await fs.promises.rm(fsPath(destFile), { force: true })
      await retry(() => fs.promises.rename(fsPath(tmp), fsPath(destFile)))
    }
    await fs.promises.utimes(fsPath(destFile), before.atime, before.mtime).catch(() => undefined)
    return { sha1, size, mtimeMs: before.mtimeMs, unstable }
  }
}

type Decision = 'copy' | 'skip' | 'conflict' | 'deleted-in-library'

async function decide(f: ScanFile, prior: ManifestEntry | undefined, destFile: string, repair: boolean): Promise<Decision> {
  if (!prior || prior.gone) return 'copy'
  const srcSame = prior.size === f.size && Math.abs(prior.mtimeMs - f.mtimeMs) < 2
  let st: fs.Stats | undefined
  try {
    st = await fs.promises.lstat(fsPath(destFile))
  } catch {
    /* missing */
  }
  if (!st) return repair || !srcSame ? 'copy' : 'deleted-in-library'
  if (srcSame) return repair && st.size !== prior.size ? 'copy' : 'skip'
  if (repair) return 'copy'
  // The source changed. Overwrite the library copy only if nobody has edited it since the import.
  if (st.size === prior.size && Math.abs(st.mtimeMs - prior.mtimeMs) < 2) return 'copy'
  try {
    const h = await hashFile(destFile, { sizeHint: st.size })
    return h.sha1 === prior.sha1 ? 'copy' : 'conflict'
  } catch {
    return 'copy'
  }
}

export async function runImport(src: string, dest: string, opts: ImportOptions = {}): Promise<ImportResult> {
  const t0 = Date.now()
  const root = path.resolve(src)
  const lib = libraryPaths(dest)
  const wanted = opts.mode ?? 'new'
  assertSafePaths(root, lib.root)

  let peak = process.memoryUsage().rss
  const sampler = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss)
  }, 100)
  sampler.unref()

  const progress = { filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 }
  let lastEmit = 0
  const emit = (phase: ImportProgress['phase'], current?: string, force = false): void => {
    if (!opts.onProgress) return
    const now = Date.now()
    if (!force && now - lastEmit < 80 && progress.filesDone > 5) return
    lastEmit = now
    opts.onProgress({ phase, ...progress, current, elapsedMs: now - t0 })
  }

  try {
    // ---- 1. What is in the destination already?
    await fs.promises.mkdir(fsPath(lib.root), { recursive: true })
    const prevState = await readJsonFile<ImportState>(lib.state)
    const existing = (await fs.promises.readdir(fsPath(lib.root))).filter((n) => n !== '.cortex' || !!prevState)
    let mode: 'new' | 'update' = wanted
    let repair = false
    if (prevState) {
      if (path.resolve(prevState.source).toLowerCase() !== root.toLowerCase()) throw new ImportError('SOURCE_MISMATCH', `This library was imported from ${prevState.source}, not from ${root}.`)
      if (prevState.status === 'complete') {
        if (wanted === 'new') throw new ImportError('ALREADY_IMPORTED', 'This library was already imported from this vault. Use update to bring over later changes.')
      } else {
        repair = true // an earlier run did not finish: continue it and repair anything missing
      }
    } else if (existing.length) {
      throw new ImportError(wanted === 'update' ? 'NOT_A_LIBRARY' : 'DEST_NOT_EMPTY', `The destination is not empty: ${lib.root}. Choose an empty folder.`)
    } else if (wanted === 'update') {
      mode = 'new' // nothing to update yet
    }
    const caseInsensitive = opts.destPlatform?.caseInsensitive ?? (await detectCaseInsensitive(lib.dir))
    const platform = { windows: opts.destPlatform?.windows ?? isWin, caseInsensitive }

    const state: ImportState = { version: 1, source: root, mode, status: 'running', startedAt: prevState?.startedAt ?? new Date().toISOString(), pid: process.pid }
    await writeFileAtomic(lib.state, JSON.stringify(state, null, 2))

    // ---- 2. Look at the source.
    emit('scan', undefined, true)
    const scan = await scanVault(root, { signal: opts.signal, includeGit: opts.includeGit, onProgress: (n) => ((progress.filesDone = n), emit('scan')) })
    if (opts.signal?.aborted) return await finishCancelled(state, lib, root, lib.root, mode, t0, peak)
    const settings = await readObsidianSettings(root)
    const prior = (await loadEntries(lib)).entries

    // ---- 3. Decide every file's destination name and what to do with it.
    const mapper = new DestMapper(platform)
    for (const e of prior.values()) mapper.seed(e.path, e.dest)
    const all: { f: ScanFile; dest: string; settings: boolean }[] = []
    const renamed: RenamedFile[] = []
    for (const f of scan.files) {
      const p = prior.get(f.rel)
      if (p) all.push({ f, dest: p.dest, settings: false })
    }
    for (const f of scan.files) {
      if (prior.has(f.rel)) continue
      const m = mapper.map(f.rel)
      if (m.reasons.length) renamed.push({ path: f.rel, dest: m.dest, reasons: m.reasons })
      all.push({ f, dest: m.dest, settings: false })
    }
    for (const f of scan.settings) all.push({ f, dest: `${SETTINGS_DIR}/${f.rel.slice('.obsidian/'.length)}`, settings: true })
    for (const e of prior.values()) {
      if (e.path !== e.dest && !renamed.some((r) => r.path === e.path) && !e.kind) renamed.push({ path: e.path, dest: e.dest, reasons: ['kept from earlier run'] })
    }

    const decisions: Decision[] = new Array(all.length)
    await pool(all, 16, async (it, i) => {
      decisions[i] = await decide(it.f, prior.get(it.f.rel), abs(lib.root, it.dest), repair)
    })
    const toCopy = all.map((it, i) => ({ ...it, d: decisions[i] })).filter((x) => x.d === 'copy' || x.d === 'conflict')
    const unchanged = all.length - toCopy.length
    progress.filesTotal = toCopy.length
    progress.bytesTotal = toCopy.reduce((n, x) => n + x.f.size, 0)
    progress.filesDone = 0

    // ---- 4. Make the folders (empty ones too), then copy.
    for (const d of scan.dirs) await fs.promises.mkdir(fsPath(abs(lib.root, mapper.mapDir(d))), { recursive: true })
    await fs.promises.mkdir(fsPath(lib.settingsDir), { recursive: true })
    await clearStaleTemp(lib.root, toCopy.map((x) => abs(lib.root, x.dest) + TMP))

    const journal = new Journal(lib.journal)
    const entries = new Map(prior)
    const failures: Failure[] = []
    const warnings: string[] = []
    const conflicts: string[] = []
    const copiedNow = new Set<string>()
    let bytesCopied = 0
    const chunk = opts.chunkBytes ?? 1 << 20
    try {
      await pool(
        toCopy,
        opts.concurrency ?? 8,
        async (it) => {
          const destFile = abs(lib.root, it.dest)
          try {
            if (it.d === 'conflict') {
              const keep = abs(lib.conflictsDir, it.f.rel)
              await copyOne(abs(root, it.f.rel), keep, chunk, opts.signal)
              conflicts.push(it.f.rel)
            } else {
              const r = await copyOne(abs(root, it.f.rel), destFile, chunk, opts.signal)
              if (r.unstable) warnings.push(`${it.f.rel} kept changing while it was copied. Run an update when Obsidian is idle.`)
              const entry: ManifestEntry = { path: it.f.rel, dest: it.dest, size: r.size, sha1: r.sha1, mtimeMs: r.mtimeMs, ...(it.settings ? { kind: 'settings' as const } : {}) }
              entries.set(it.f.rel, entry)
              journal.add(entry)
              copiedNow.add(it.f.rel)
              bytesCopied += r.size
            }
          } catch (e) {
            if (e instanceof AbortedError || opts.signal?.aborted) return
            const code = (e as NodeJS.ErrnoException).code
            if (code === 'ENOENT') warnings.push(`${it.f.rel} disappeared from the vault while it was being copied.`)
            else failures.push({ path: it.f.rel, error: errMsg(e) })
          }
          progress.filesDone++
          progress.bytesDone += it.f.size
          emit('copy', it.f.rel)
        },
        opts.signal,
      )
    } finally {
      journal.close()
    }
    if (opts.signal?.aborted) return await finishCancelled(state, lib, root, lib.root, mode, t0, peak)

    // Files that left the source stay in the library, marked, so an update never deletes anything.
    const present = new Set(scan.files.map((f) => f.rel).concat(scan.settings.map((f) => f.rel)))
    let removedInSource = 0
    for (const e of entries.values()) {
      if (!present.has(e.path) && !e.gone) {
        entries.set(e.path, { ...e, gone: true })
        removedInSource++
      }
    }
    all.forEach((x, i) => {
      if (decisions[i] === 'deleted-in-library') warnings.push(`${x.f.rel} was deleted from the library after the import; the update left it deleted.`)
    })

    // ---- 5. Read every file back and compare with the hash taken from the source.
    const verifyMode = opts.verify ?? (mode === 'update' ? 'changed' : 'all')
    const toCheck = [...entries.values()].filter((e) => !e.gone && (verifyMode === 'all' || copiedNow.has(e.path)))
    progress.filesTotal = toCheck.length
    progress.filesDone = 0
    progress.bytesTotal = toCheck.reduce((n, e) => n + e.size, 0)
    progress.bytesDone = 0
    const bad: string[] = []
    let verified = 0
    let checkedNotes = 0
    let checkedAtt = 0
    let checkedBoards = 0
    await pool(
      toCheck,
      opts.concurrency ?? 8,
      async (e) => {
        try {
          const h = await hashFile(abs(lib.root, e.dest), { sizeHint: e.size, chunk, signal: opts.signal })
          if (h.sha1 === e.sha1 && h.size === e.size) {
            verified++
            if (!e.kind) {
              const k = kindOf(e.path)
              if (k === 'notes') checkedNotes++
              else if (k === 'boards') checkedBoards++
              else checkedAtt++
            }
          }
          else bad.push(e.path)
        } catch (err) {
          if (opts.signal?.aborted) return
          bad.push(e.path)
          failures.push({ path: e.path, error: 'verify: ' + errMsg(err) })
        }
        progress.filesDone++
        progress.bytesDone += e.size
        emit('verify', e.path)
      },
      opts.signal,
    )
    if (opts.signal?.aborted) return await finishCancelled(state, lib, root, lib.root, mode, t0, peak)
    for (const p of bad) if (!failures.some((f) => f.path === p)) failures.push({ path: p, error: 'The copy does not match the original (SHA-1 differs).' })

    // ---- 6. Compare how links resolve before and after.
    let analysis: Analysis | undefined
    let linkParity: LinkParity | undefined
    emit('links', undefined, true)
    analysis = await analyzeNotes(root, scan.files, { signal: opts.signal })
    if (opts.linkParity !== false) {
      const live = [...entries.values()].filter((e) => !e.gone && !e.kind)
      const back = new Map(live.map((e) => [e.dest, e.path]))
      const destAnalysis = await analyzeNotes(
        lib.root,
        live.map((e) => ({ rel: e.dest, size: e.size, mtimeMs: e.mtimeMs })),
        { signal: opts.signal, linksOnly: true, label: (r) => back.get(r) ?? r },
      )
      linkParity = parityOf(analysis.links, destAnalysis.links)
    }
    if (opts.signal?.aborted) return await finishCancelled(state, lib, root, lib.root, mode, t0, peak)

    // ---- 7. Was the vault touched? Look again and compare with the first look.
    const sourceUntouched = fingerprintScan(await scanVault(root, { signal: opts.signal, includeGit: opts.includeGit })) === fingerprintScan(scan)
    if (!sourceUntouched) warnings.push('The vault changed while it was being imported (files, sizes or times differ from the first look). This tool never writes to it; Obsidian or a sync tool probably did. Run an update to catch up.')

    // ---- 8. Write the library's own records and the report.
    emit('finalize', undefined, true)
    const dirsMapped = [...new Set(scan.dirs.map((d) => mapper.mapDir(d)))].sort()
    await writeManifest(lib, entries, dirsMapped, { source: root })
    await fs.promises.rm(fsPath(lib.journal), { force: true })
    await writeFileAtomic(lib.importJson, JSON.stringify({ version: 1, importedAt: new Date().toISOString(), source: { path: root, name: path.basename(root), platform: process.platform }, obsidian: settings, notes: 'Obsidian settings were copied as they were to .cortex/obsidian-settings. This file is the parsed summary.' }, null, 2))

    peak = Math.max(peak, process.memoryUsage().rss)
    const status: 'complete' | 'failed' = failures.length ? 'failed' : 'complete'
    const preview = buildPreview(root, scan, settings, analysis, { dest: lib.root, platform, durationMs: Date.now() - t0 })
    const live = [...entries.values()].filter((e) => !e.gone)
    const report = buildReport({
      src: root,
      dest: lib.root,
      mode,
      status,
      durationMs: Date.now() - t0,
      peakRssBytes: peak,
      files: live.length,
      bytes: live.reduce((n, e) => n + e.size, 0),
      copied: copiedNow.size,
      bytesCopied,
      unchanged,
      dirs: dirsMapped.length,
      settingsFiles: live.filter((e) => e.kind).length,
      removedInSource,
      verification: { mode: verifyMode, checked: toCheck.length, ok: verified, failed: bad },
      linkParity,
      scan,
      renamed,
      failures,
      conflicts,
      warnings,
      breakdown: breakdownOf(live, copiedNow, { notes: checkedNotes, attachments: checkedAtt, boards: checkedBoards }),
      sourceUntouched,
      preview,
    })
    await writeFileAtomic(lib.reportJson, JSON.stringify(report, null, 2))
    await writeFileAtomic(lib.reportTxt, report.summary)
    await writeFileAtomic(lib.state, JSON.stringify({ ...state, status, finishedAt: new Date().toISOString() }, null, 2))
    emit('done', undefined, true)
    return { status, ok: report.ok, mode, src: root, dest: lib.root, report, reportPath: lib.reportJson, summary: report.summary }
  } finally {
    clearInterval(sampler)
  }
}

async function finishCancelled(state: ImportState, lib: LibraryPaths, root: string, dest: string, mode: 'new' | 'update', t0: number, peak: number): Promise<ImportResult> {
  await writeFileAtomic(lib.state, JSON.stringify({ ...state, status: 'cancelled', finishedAt: new Date().toISOString() }, null, 2))
  const emptyScan: ScanResult = { files: [], dirs: [], settings: [], skipped: [] }
  const report = buildReport({
    src: root,
    dest,
    mode,
    status: 'cancelled',
    durationMs: Date.now() - t0,
    peakRssBytes: peak,
    files: 0,
    bytes: 0,
    copied: 0,
    bytesCopied: 0,
    unchanged: 0,
    dirs: 0,
    settingsFiles: 0,
    removedInSource: 0,
    verification: { mode: 'all', checked: 0, ok: 0, failed: [] },
    scan: emptyScan,
    renamed: [],
    failures: [],
    conflicts: [],
    warnings: ['Cancelled. Start the import again to continue where it stopped.'],
    breakdown: { notes: { total: 0, copied: 0, checked: 0 }, attachments: { total: 0, copied: 0, checked: 0 }, boards: { total: 0, copied: 0, checked: 0 } },
    sourceUntouched: true,
    preview: buildPreview(root, emptyScan, { present: false, app: {}, appearance: {}, corePlugins: [], communityPlugins: [], attachments: { mode: 'vault-root' }, links: { format: 'wikilink', relative: false, autoUpdate: false }, newNoteLocation: { mode: 'root' }, excludedFilters: [] }, undefined, { dest, durationMs: 0 }),
  })
  return { status: 'cancelled', ok: false, mode, src: root, dest, report, reportPath: lib.reportJson, summary: report.summary }
}

/** Removes half-written files left by a crash. */
async function clearStaleTemp(_root: string, expected: string[]): Promise<void> {
  for (const p of expected) await fs.promises.rm(fsPath(p), { force: true }).catch(() => undefined)
}




type Kind = 'notes' | 'attachments' | 'boards'
const kindOf = (rel: string): Kind => {
  const e = extOf(rel)
  return e === 'md' ? 'notes' : e === 'canvas' || e === 'base' ? 'boards' : 'attachments'
}

function breakdownOf(live: ManifestEntry[], copied: Set<string>, checked: Record<Kind, number>): ImportReport['breakdown'] {
  const b: ImportReport['breakdown'] = {
    notes: { total: 0, copied: 0, checked: checked.notes },
    attachments: { total: 0, copied: 0, checked: checked.attachments },
    boards: { total: 0, copied: 0, checked: checked.boards },
  }
  for (const e of live) {
    if (e.kind) continue
    const k = b[kindOf(e.path)]
    k.total++
    if (copied.has(e.path)) k.copied++
  }
  return b
}
