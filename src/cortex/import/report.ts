// The import report: JSON for programs, a short plain summary for the person.

import type { LinkStats } from './analyze'
import type { ScanResult } from './scan'
import type { AttentionItem, ImportPreview, ImportReport, LinkParity, Failure, RenamedFile } from './types'
import { attentionFor } from './preview'

const pick = (l: LinkStats): LinkParity['src'] => ({ total: l.total, toNotes: l.toNotes, toFiles: l.toFiles, unresolved: l.unresolved, digest: l.digest })

export function parityOf(src: LinkStats, dest: LinkStats): LinkParity {
  const a = pick(src)
  const b = pick(dest)
  return { src: a, dest: b, identical: a.digest === b.digest && a.total === b.total && a.unresolved === b.unresolved && a.toNotes === b.toNotes && a.toFiles === b.toFiles }
}

export interface ReportInput {
  src: string
  dest: string
  mode: 'new' | 'update'
  status: 'complete' | 'cancelled' | 'failed'
  durationMs: number
  peakRssBytes: number
  files: number
  bytes: number
  copied: number
  bytesCopied: number
  unchanged: number
  dirs: number
  settingsFiles: number
  removedInSource: number
  verification: ImportReport['verification']
  linkParity?: LinkParity
  scan: ScanResult
  renamed: RenamedFile[]
  failures: Failure[]
  conflicts: string[]
  warnings: string[]
  breakdown: ImportReport['breakdown']
  sourceUntouched: boolean
  preview: ImportPreview
}

export function buildReport(i: ReportInput): ImportReport {
  const skipped: Record<string, number> = {}
  for (const s of i.scan.skipped) skipped[s.reason] = (skipped[s.reason] ?? 0) + 1
  const { attention: _a, durationMs: _d, estimate: _e, ...preview } = i.preview
  const attention: AttentionItem[] = attentionFor(i.preview, false)
  if (i.failures.length)
    attention.unshift({ level: 'error', code: 'failures', count: i.failures.length, message: `${i.failures.length} files could not be copied or did not verify. Run the import again to retry them; the original is untouched.`, examples: i.failures.slice(0, 5).map((f) => `${f.path}: ${f.error}`) })
  if (i.linkParity && !i.linkParity.identical)
    attention.unshift({ level: 'error', code: 'link-parity', message: `Links resolve differently in the library (${i.linkParity.src.unresolved} unresolved before, ${i.linkParity.dest.unresolved} after). Usually caused by renamed files.` })
  if (i.conflicts.length)
    attention.unshift({ level: 'warn', code: 'conflicts', count: i.conflicts.length, message: 'These notes changed both in Obsidian and in Cortex since the import. The Cortex version was kept; the Obsidian version is in .cortex/import-conflicts.', examples: i.conflicts.slice(0, 5) })
  if (i.removedInSource)
    attention.push({ level: 'info', code: 'removed-in-source', count: i.removedInSource, message: `${i.removedInSource} files were deleted in Obsidian since the last import. They stay in the library; an update never deletes.` })
  const clashed = i.renamed.filter((r) => r.reasons.includes('name-clash'))
  if (clashed.length)
    attention.push({ level: 'warn', code: 'renamed', count: clashed.length, message: ` files were renamed because another file already had the same name here (names are compared without regard to capitals).`, examples: clashed.slice(0, 5).map((r) => ` -> `) })
  for (const w of i.warnings.slice(0, 20)) attention.push({ level: 'warn', code: 'warning', message: w })

  const ok = i.status === 'complete' && i.failures.length === 0 && i.verification.failed.length === 0 && (i.linkParity ? i.linkParity.identical : true)
  const report: ImportReport = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: { path: i.src, name: i.preview.name },
    dest: i.dest,
    mode: i.mode,
    status: i.status,
    ok,
    durationMs: i.durationMs,
    peakRssBytes: i.peakRssBytes,
    counts: { files: i.files, bytes: i.bytes, copied: i.copied, bytesCopied: i.bytesCopied, unchanged: i.unchanged, dirs: i.dirs, settingsFiles: i.settingsFiles, removedInSource: i.removedInSource },
    verification: i.verification,
    linkParity: i.linkParity,
    skipped,
    skippedExamples: i.scan.skipped.slice(0, 100),
    renamed: i.renamed,
    failures: i.failures,
    conflicts: i.conflicts,
    warnings: i.warnings,
    breakdown: i.breakdown,
    sourceUntouched: i.sourceUntouched,
    preview,
    attention,
    summary: '',
  }
  report.summary = renderSummary(report)
  return report
}

const mb = (b: number): string => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : `${(b / 1048576).toFixed(1)} MB`)
const secs = (ms: number): string => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)

export function renderSummary(r: ImportReport): string {
  const p = r.preview
  const L: string[] = []
  const head = r.status === 'cancelled' ? 'Import cancelled' : r.ok ? 'Import complete' : r.status === 'failed' ? 'Import finished with problems' : 'Import finished'
  L.push(`${head}: ${r.source.name}`)
  L.push(`From ${r.source.path}`)
  L.push(`To   ${r.dest}`)
  L.push('')
  if (r.status !== 'cancelled') {
    L.push(`Came over: ${p.counts.notes.toLocaleString('en-US')} notes, ${p.counts.attachments.toLocaleString('en-US')} attachments, ${p.counts.canvases} canvases, ${p.counts.bases} bases, ${p.counts.folders} folders (${mb(r.counts.bytes)} in ${r.counts.files.toLocaleString('en-US')} files).`)
    if (r.mode === 'update') L.push(`This update copied ${r.counts.copied} changed files and left ${r.counts.unchanged} as they were.`)
    const v = r.verification
    L.push(`Checked: ${v.ok.toLocaleString('en-US')} of ${v.checked.toLocaleString('en-US')} files read back and matched the original by SHA-1${v.failed.length ? `; ${v.failed.length} did NOT match` : ''}.`)
    if (r.linkParity) L.push(`Links: ${r.linkParity.src.total.toLocaleString('en-US')} links, resolved ${r.linkParity.identical ? 'identically' : 'DIFFERENTLY'} before and after (${r.linkParity.src.unresolved} unresolved before, ${r.linkParity.dest.unresolved} after).`)
    L.push(r.sourceUntouched ? 'Your original vault was not changed.' : 'Your original vault changed while this ran (see below); the import itself never writes to it.')
  }
  L.push(`Took ${secs(r.durationMs)}, peak memory ${mb(r.peakRssBytes)}.`)
  const need = r.attention.filter((a) => a.level !== 'info')
  const info = r.attention.filter((a) => a.level === 'info')
  if (need.length) {
    L.push('', 'Needs your attention:')
    for (const a of need) L.push(`- ${a.message}${a.examples?.length ? ` (e.g. ${a.examples.slice(0, 3).join('; ')})` : ''}`)
  }
  if (info.length) {
    L.push('', 'Good to know:')
    for (const a of info) L.push(`- ${a.message}`)
  }
  return L.join('\n') + '\n'
}

