// verifyImport: proves a library matches its source, file by file, by SHA-1 of both sides.

import path from 'node:path'
import { analyzeNotes } from './analyze'
import { pool } from './fsx'
import { hashFile, libraryPaths, loadEntries } from './manifest'
import { parityOf } from './report'
import { scanVault, type ScanFile } from './scan'
import { assertSafePaths } from './import'
import type { ImportProgress, VerifyOptions, VerifyResult } from './types'

const abs = (root: string, rel: string): string => path.join(root, ...rel.split('/'))

export async function verifyImport(src: string, dest: string, opts: VerifyOptions = {}): Promise<VerifyResult> {
  const t0 = Date.now()
  const root = path.resolve(src)
  const lib = libraryPaths(dest)
  assertSafePaths(root, lib.root)
  const { entries, hasManifest } = await loadEntries(lib)
  if (!hasManifest) throw new Error(`No Cortex import manifest in ${lib.root}. Nothing to verify.`)

  const scan = await scanVault(root, { signal: opts.signal })
  const files: ScanFile[] = [...scan.files, ...scan.settings]
  const res: VerifyResult = { ok: false, checked: 0, identical: 0, bytes: 0, missingInDest: [], sourceChanged: [], destModified: [], notImported: [], extraInDest: 0, durationMs: 0 }
  const prog = { filesDone: 0, filesTotal: files.length, bytesDone: 0, bytesTotal: files.reduce((n, f) => n + f.size, 0) }
  let last = 0
  const emit = (phase: ImportProgress['phase'], current?: string, force = false): void => {
    const now = Date.now()
    if (!opts.onProgress || (!force && now - last < 80)) return
    last = now
    opts.onProgress({ phase, ...prog, current, elapsedMs: now - t0 })
  }

  await pool(
    files,
    opts.concurrency ?? 8,
    async (f) => {
      const e = entries.get(f.rel)
      if (!e) {
        res.notImported.push(f.rel)
      } else {
        res.checked++
        res.bytes += f.size
        try {
          const dh = await hashFile(abs(lib.root, e.dest), { sizeHint: e.size, signal: opts.signal }).catch(() => undefined)
          if (!dh) {
            res.missingInDest.push(f.rel)
          } else if (opts.quick) {
            const same = f.size === e.size && Math.abs(f.mtimeMs - e.mtimeMs) < 2
            if (dh.sha1 !== e.sha1) res.destModified.push(f.rel)
            else if (!same) res.sourceChanged.push(f.rel)
            else res.identical++
          } else {
            const sh = await hashFile(abs(root, f.rel), { sizeHint: f.size, signal: opts.signal })
            if (sh.sha1 === dh.sha1 && sh.size === dh.size) res.identical++
            else if (dh.sha1 === e.sha1) res.sourceChanged.push(f.rel)
            else res.destModified.push(f.rel)
          }
        } catch {
          res.sourceChanged.push(f.rel) // the source could not be read now
        }
      }
      prog.filesDone++
      prog.bytesDone += f.size
      emit('verify', f.rel)
    },
    opts.signal,
  )

  // Files in the library nobody imported (made in Cortex).
  const known = new Set([...entries.values()].map((e) => e.dest.toLowerCase()))
  const libScan = await scanVault(lib.root, { signal: opts.signal })
  res.extraInDest = libScan.files.filter((f) => !known.has(f.rel.toLowerCase())).length

  // A file that left the source is not an error here: the library keeps it.
  for (const k of ['missingInDest', 'sourceChanged', 'destModified', 'notImported'] as const) res[k].sort()

  emit('links', undefined, true)
  if (opts.linkParity !== false) {
    const srcAnalysis = await analyzeNotes(root, scan.files, { signal: opts.signal, linksOnly: true })
    const live = [...entries.values()].filter((e) => !e.gone && !e.kind)
    const back = new Map(live.map((e) => [e.dest, e.path]))
    const destAnalysis = await analyzeNotes(
      lib.root,
      live.map((e) => ({ rel: e.dest, size: e.size, mtimeMs: e.mtimeMs })),
      { signal: opts.signal, linksOnly: true, label: (r) => back.get(r) ?? r },
    )
    res.linkParity = parityOf(srcAnalysis.links, destAnalysis.links)
  }
  res.ok = res.checked > 0 && res.identical === res.checked && res.notImported.length === 0 && (res.linkParity ? res.linkParity.identical : true)
  res.durationMs = Date.now() - t0
  emit('done', undefined, true)
  return res
}

