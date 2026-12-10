// cortex index <vault> · cortex search "<q>" · cortex eval <eval.json> · cortex mcp (the shipped server is mcp-main.ts)

import fs from 'node:fs'
import path from 'node:path'
import { formatReport, runEval, type EvalFile } from './eval'
import type { SearchMode } from './types'
import { openVault, type OpenOptions } from './vault'

interface Args {
  _: string[]
  [k: string]: string | boolean | string[]
}

function parse(argv: string[]): Args {
  const out: Args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 0) out[a.slice(2, eq)] = a.slice(eq + 1)
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i]
      else out[a.slice(2)] = true
    } else out._.push(a)
  }
  return out
}

const HELP = `cortex: index and search a Markdown vault

  cortex index [vault] [--embed] [--rebuild]     bring the index up to date; --embed also makes vectors
  cortex search "<query>" [--limit 8] [--folder Projects] [--mode auto|lexical|semantic] [--json]
  cortex eval <eval.json> [--split all|train|heldout] [--mode auto|lexical|semantic] [--json]
  cortex mcp                                     MCP server on stdio: context, search, read, links, related, recent, write
  cortex stats
  cortex embed-export <dir> | embed-import <dir> | embed-check   one-time bulk embedding on a GPU (scripts/embed_gpu.py)

Common options
  --vault <dir>       the vault (default: CORTEX_VAULT, else the current folder)
  --index-dir <dir>   where index.sqlite lives (default: CORTEX_INDEX_DIR, else ~/.cortex/index/<vault>)
  --in-vault          keep the index in <vault>/.cortex instead
  --model <name>      embedding model, or "none" (default: CORTEX_MODEL)
  --model-dir <dir>   where model files are kept (default: CORTEX_MODEL_DIR, else ~/.cortex/models)`

function openFrom(a: Args, positional?: string, extra: OpenOptions = {}) {
  const root = (a.vault as string) || positional || process.env.CORTEX_VAULT || process.cwd()
  const model = a.model as string | undefined
  return openVault(root, {
    indexDir: a['index-dir'] as string | undefined,
    inVault: !!a['in-vault'],
    embedder: model === 'none' ? false : model,
    modelDir: a['model-dir'] as string | undefined,
    watch: false,
    ...extra,
  })
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2)
  const a = parse(rest)
  if (!cmd || cmd === 'help' || cmd === '--help' || a.help) {
    console.log(HELP)
    return
  }

  if (cmd === 'index') {
    const t0 = performance.now()
    const vault = openFrom(a, a._[0], { rebuild: !!a.rebuild })
    const s = vault.lastScan
    console.log(
      `${vault.root}\nindex: ${vault.indexDir}\nnotes: ${s.added} added, ${s.changed} changed, ${s.removed} removed, ${s.unchanged} unchanged · ${s.chunks} chunks · ${(performance.now() - t0).toFixed(0)} ms`,
    )
    if (a.embed) {
      let last = 0
      const r = await vault.embed({
        onProgress: (done, total) => {
          if (Date.now() - last > 5000 || done === total) {
            last = Date.now()
            process.stderr.write(`  vectors ${done}/${total}\n`)
          }
        },
      })
      console.log(`vectors: ${r.embedded} made in ${(r.ms / 1000).toFixed(1)} s (${vault.stats().model})`)
    }
    const st = vault.stats()
    console.log(`total: ${st.notes} notes, ${st.chunks} chunks, ${st.links} links, ${st.vectors} chunks with vectors, ${(st.indexBytes / 1048576).toFixed(1)} MiB`)
    await vault.close()
    return
  }

  if (cmd === 'embed-export') {
    // Texts that still need a vector, for a one-time run on a GPU (scripts/embed_gpu.py).
    const dir = a._[0]
    if (!dir) throw new Error('Give a folder: cortex embed-export <dir>')
    const vault = openFrom(a)
    fs.mkdirSync(dir, { recursive: true })
    const todo = vault.pendingTexts()
    fs.writeFileSync(path.join(dir, 'texts.jsonl'), todo.map((t) => JSON.stringify(t)).join('\n') + '\n')
    console.log(`${todo.length} texts written to ${path.join(dir, 'texts.jsonl')} (model ${vault.stats().model})`)
    await vault.close()
    return
  }

  if (cmd === 'embed-import') {
    const dir = a._[0]
    if (!dir) throw new Error('Give the folder the GPU run wrote to: cortex embed-import <dir>')
    const vault = openFrom(a)
    const hashes = JSON.parse(fs.readFileSync(path.join(dir, 'hashes.json'), 'utf8')) as string[]
    const raw = fs.readFileSync(path.join(dir, 'vectors.f32'))
    const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
    const dim = all.length / hashes.length
    const want = vault.dim
    if (dim !== want) throw new Error(`The vectors have ${dim} numbers each but the model "${vault.stats().model}" makes ${want}.`)
    for (let i = 0; i < hashes.length; i += 2000) {
      vault.importVectors(hashes.slice(i, i + 2000).map((thash, k) => ({ thash, vec: all.subarray((i + k) * dim, (i + k + 1) * dim) })))
    }
    console.log(`${hashes.length} vectors stored; ${vault.stats().vectors} of ${vault.stats().chunks} chunks now have one`)
    await vault.close()
    return
  }

  if (cmd === 'embed-check') {
    // Do the CPU model and a GPU run agree? Compares the stored vector of sample chunks with a fresh CPU embedding.
    const vault = openFrom(a)
    const n = a.n ? Number(a.n) : 20
    const r = await vault.checkVectors(n)
    console.log(`checked ${r.checked} chunks: cosine between stored and CPU vectors, min ${r.min.toFixed(4)}, mean ${r.mean.toFixed(4)}`)
    await vault.close()
    return
  }

  if (cmd === 'stats') {
    const vault = openFrom(a, a._[0])
    console.log(JSON.stringify({ root: vault.root, indexDir: vault.indexDir, scan: vault.lastScan, ...vault.stats() }, null, 1))
    await vault.close()
    return
  }

  if (cmd === 'search') {
    const query = a._.join(' ')
    const vault = openFrom(a)
    const t0 = performance.now()
    const hits = await vault.search(query, {
      limit: a.limit ? Number(a.limit) : undefined,
      folder: a.folder as string | undefined,
      mode: (a.mode as SearchMode) || 'auto',
    })
    const ms = performance.now() - t0
    if (a.json) console.log(JSON.stringify(hits, null, 1))
    else {
      hits.forEach((h, i) => {
        console.log(`${String(i + 1).padStart(2)}. ${h.path}${h.heading ? `  # ${h.heading}` : ''}${h.line ? `  (line ${h.line})` : ''}`)
        console.log(`    ${h.snippet}`)
      })
      console.log(`${hits.length} result${hits.length === 1 ? '' : 's'} in ${ms.toFixed(0)} ms (first search in a process includes loading)`)
    }
    await vault.close()
    return
  }

  if (cmd === 'eval') {
    const file = a._[0]
    if (!file) throw new Error('Give the eval file: cortex eval <eval.json>')
    const ev = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) as EvalFile
    const vault = openFrom(a)
    const modes = a.mode ? [a.mode as SearchMode] : (['lexical', ...(vault.semanticReady ? ['auto'] : [])] as SearchMode[])
    const splits = a.split ? [a.split as 'all' | 'train' | 'heldout'] : (['heldout', 'all'] as const)
    const reports = []
    for (const mode of modes) {
      for (const split of splits) {
        const embedder = (vault as unknown as { embedder: { clearCache?: () => void } | null }).embedder
        const r = await runEval(vault, ev, { mode, split, beforeTimed: () => embedder?.clearCache?.() })
        const { ranked: _ranked, ...report } = r
        reports.push(a['with-ranked'] ? r : report)
        if (!a.json) console.log(`${formatReport(report, path.basename(file))}\n`)
      }
    }
    if (a.json) console.log(JSON.stringify(reports, null, 1))
    await vault.close()
    return
  }

  if (cmd === 'mcp') {
    const { serveMcp } = await import('./mcp')
    const vault = openFrom(a, undefined, { watch: true })
    await serveMcp(vault, { name: path.basename(vault.root), semantic: !!vault.stats().model })
    return
  }

  console.error(`Unknown command "${cmd}".\n\n${HELP}`)
  process.exitCode = 1
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
})
