// cortex-import detect | preview <src> | run <src> <dest> [--update] | verify <src> <dest>

import fs from 'node:fs'
import path from 'node:path'
import { detectObsidianVaults } from './detect'
import { ImportError, runImport } from './import'
import { defaultDestination, previewImport } from './preview'
import type { ImportPreview, ImportProgress } from './types'
import { verifyImport } from './verify'

const USAGE = `cortex-import: copy an Obsidian vault into a Cortex library, losslessly. The original is never changed.

  cortex-import detect                      list Obsidian vaults on this computer
  cortex-import preview <vault>             what would come over, and what needs attention
  cortex-import run <vault> [<library>]     copy and verify (default library: ~/Cortex/<vault name>)
  cortex-import verify <vault> <library>    prove the library matches the vault, file by file

Options
  --update        run: bring over only what changed in the vault since the last import
  --json          machine-readable output
  --shallow       preview: do not read notes (fast on huge vaults)
  --no-links      skip the before/after link comparison
  --quick         verify: do not re-hash the vault, compare with the manifest and file times
  --include-git   copy a .git folder too
  --concurrency N files at a time (default 8)
`

const mb = (b: number): string => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : `${(b / 1048576).toFixed(1)} MB`)

function parseArgs(argv: string[]): { cmd: string; pos: string[]; flags: Record<string, string | boolean> } {
  const pos: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      if (k === 'concurrency') flags[k] = argv[++i] ?? ''
      else flags[k] = true
    } else pos.push(a)
  }
  return { cmd: pos.shift() ?? '', pos, flags }
}

function bar(): { update: (p: ImportProgress) => void; end: () => void } {
  if (!process.stderr.isTTY) return { update: () => undefined, end: () => undefined }
  return {
    update(p) {
      const pct = p.filesTotal ? Math.floor((p.filesDone / p.filesTotal) * 100) : 0
      const line = `${p.phase.padEnd(8)} ${String(pct).padStart(3)}%  ${p.filesDone}/${p.filesTotal} files  ${mb(p.bytesDone)}  ${p.current ?? ''}`
      process.stderr.write('\r' + line.slice(0, (process.stderr.columns ?? 100) - 1).padEnd((process.stderr.columns ?? 100) - 1))
    },
    end: () => process.stderr.write('\r' + ' '.repeat((process.stderr.columns ?? 100) - 1) + '\r'),
  }
}

function printPreview(p: ImportPreview): void {
  const c = p.counts
  console.log(`Vault: ${p.name}  (${p.src})`)
  console.log(`  ${c.notes.toLocaleString('en-US')} notes, ${c.attachments.toLocaleString('en-US')} attachments, ${c.canvases} canvases, ${c.bases} bases, ${c.folders} folders, ${mb(p.totalBytes)}`)
  const types = Object.entries(p.attachmentsByType).map(([k, v]) => `${k} ${v.count} (${mb(v.bytes)})`)
  if (types.length) console.log(`  Attachments: ${types.join(', ')}`)
  console.log(`  Dataview: ${p.dataview.blocks + p.dataview.jsBlocks} blocks, ${p.dataview.inlineQueries} inline queries, ${p.dataview.inlineFields} inline fields. Templater tags: ${p.templater.occurrences}.`)
  console.log(`  Links: ${p.links.total.toLocaleString('en-US')} (${p.links.toNotes} to notes, ${p.links.toFiles} to files, ${p.links.unresolved} unresolved)`)
  console.log(`  Community plugins: ${p.plugins.community.map((x) => x.name).join(', ') || 'none'}`)
  console.log(`  Skipped: ${Object.entries(p.skipped).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'}`)
  console.log(`  Estimated time: about ${p.estimate.seconds} s (${p.estimate.basis}). Scanned in ${(p.durationMs / 1000).toFixed(1)} s.`)
  if (p.attention.length) {
    console.log('\nNeeds attention:')
    for (const a of p.attention) console.log(`  [${a.level}] ${a.message}${a.examples?.length ? ` (e.g. ${a.examples.slice(0, 3).join('; ')})` : ''}`)
  }
}

export async function main(argv: string[]): Promise<void> {
  const { cmd, pos, flags } = parseArgs(argv)
  const json = flags.json === true
  const concurrency = flags.concurrency ? Math.max(1, Number(flags.concurrency) || 8) : undefined
  const abort = new AbortController()
  process.once('SIGINT', () => {
    process.stderr.write('\nCancelling after the files in progress... run the same command again to continue.\n')
    abort.abort()
  })
  try {
    if (cmd === 'detect') {
      const vaults = detectObsidianVaults()
      if (json) console.log(JSON.stringify(vaults, null, 2))
      else if (!vaults.length) console.log('No Obsidian vaults found.')
      else for (const v of vaults) console.log(`${v.exists ? ' ' : '!'} ${v.name.padEnd(28)} ${v.path}${v.lastOpened ? `  (opened ${v.lastOpened.slice(0, 10)})` : ''}${v.open ? ' [open now]' : ''}${v.exists ? '' : ' [missing]'}  (${v.source})`)
      return
    }
    if (cmd === 'preview') {
      if (!pos[0]) return fail('Usage: cortex-import preview <vault>')
      const p = await previewImport(pos[0], { signal: abort.signal, shallow: flags.shallow === true, includeGit: flags['include-git'] === true, dest: pos[1] })
      if (json) console.log(JSON.stringify(p, null, 2))
      else printPreview(p)
      return
    }
    if (cmd === 'run') {
      if (!pos[0]) return fail('Usage: cortex-import run <vault> [<library>] [--update]')
      const dest = pos[1] ?? defaultDestination(path.basename(path.resolve(pos[0])), (x) => fs.existsSync(x))
      const b = bar()
      const res = await runImport(pos[0], dest, {
        mode: flags.update === true ? 'update' : 'new',
        signal: abort.signal,
        onProgress: b.update,
        concurrency,
        linkParity: flags['no-links'] !== true,
        includeGit: flags['include-git'] === true,
      })
      b.end()
      if (json) console.log(JSON.stringify(res.report, null, 2))
      else console.log(res.summary + `\nReport: ${res.reportPath}`)
      process.exitCode = res.ok ? 0 : 1
      return
    }
    if (cmd === 'verify') {
      if (!pos[0] || !pos[1]) return fail('Usage: cortex-import verify <vault> <library>')
      const b = bar()
      const v = await verifyImport(pos[0], pos[1], { signal: abort.signal, onProgress: b.update, concurrency, quick: flags.quick === true, linkParity: flags['no-links'] !== true })
      b.end()
      if (json) console.log(JSON.stringify(v, null, 2))
      else {
        console.log(`${v.ok ? 'VERIFIED' : 'NOT VERIFIED'}: ${v.identical.toLocaleString('en-US')} of ${v.checked.toLocaleString('en-US')} files identical (${mb(v.bytes)}) in ${(v.durationMs / 1000).toFixed(1)} s`)
        if (v.linkParity) console.log(`Links ${v.linkParity.identical ? 'resolve identically' : 'resolve DIFFERENTLY'}: ${v.linkParity.src.total} links, ${v.linkParity.src.unresolved} unresolved before, ${v.linkParity.dest.unresolved} after`)
        for (const [k, list] of [['missing from library', v.missingInDest], ['changed in vault since import (run --update)', v.sourceChanged], ['different in library', v.destModified], ['never imported', v.notImported]] as const)
          if (list.length) console.log(`${k}: ${list.length}${list.length ? `  e.g. ${list.slice(0, 3).join('; ')}` : ''}`)
        if (v.extraInDest) console.log(`${v.extraInDest} files in the library were made in Cortex (not an error).`)
      }
      process.exitCode = v.ok ? 0 : 1
      return
    }
    console.log(USAGE)
    process.exitCode = cmd && cmd !== 'help' && cmd !== '--help' ? 2 : 0
  } catch (e) {
    if (e instanceof ImportError) {
      console.error(`Error (${e.code}): ${e.message}`)
      process.exitCode = 2
    } else throw e
  }
}

function fail(msg: string): void {
  console.error(msg)
  process.exitCode = 2
}

// Run directly (the bundled cortex-import.mjs), not when imported by the app or a test.
if (/^cortex-import\.m?js$/.test(path.basename(process.argv[1] ?? ''))) await main(process.argv.slice(2))
