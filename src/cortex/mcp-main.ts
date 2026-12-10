// The Cortex MCP server as a program of its own, shipped inside Ensemble (out/main/cortex-mcp.js) and
// started by Claude Code or Claude Desktop with Ensemble's own binary as Node:
//
//   ELECTRON_RUN_AS_NODE=1 <Ensemble executable> <resources>/app.asar/out/main/cortex-mcp.js [--vault <library>] [--data <Ensemble data folder>]
//   (also --index-dir and --model-dir to point elsewhere, and --words-only)
//
// It runs whether or not Ensemble is open. It opens the same library, the same index and the same
// model files as the app (src/cortex/locate.ts); who keeps the index up to date is settled by the
// lease (src/cortex/lease.ts). It never downloads anything: without the model's files on this
// computer it answers by words, and says so.

import fs from 'node:fs'
import path from 'node:path'
import { heldByOther, releaseLease, renewLease, RENEW_MS, takeLease } from './lease'
import { defaultDataDir, indexDirFor, libraryFromSettings, modelDirFor, modelOnDisk, vectorModelOf } from './locate'
import { serveMcp } from './mcp'
import { openVault } from './vault'

const WHO = 'cortex-mcp'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  if (i >= 0 && i + 1 < process.argv.length) return process.argv[i + 1]
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`))
  return eq ? eq.slice(name.length + 3) : undefined
}

async function main(): Promise<void> {
  // Local and quiet: no downloads, no GPU, nothing printed on stdout but the protocol.
  process.env.CORTEX_OFFLINE = '1'
  process.env.CUDA_VISIBLE_DEVICES = ''
  console.log = console.error
  console.info = console.error

  const dataDir = path.resolve(arg('data') || defaultDataDir())
  const root = arg('vault') || process.env.CORTEX_VAULT || libraryFromSettings(dataDir)
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    process.stderr.write(
      root
        ? `Cortex: the library folder ${root} is not there. Open Ensemble and choose your library under Cortex.\n`
        : `Cortex: no library is set up yet. Open Ensemble and bring your notes into Cortex first (or pass --vault <folder>).\n`,
    )
    process.exit(1)
  }
  const indexDir = arg('index-dir') || indexDirFor(dataDir, root)
  const modelDir = arg('model-dir') || modelDirFor(dataDir)

  // Ensemble keeps the index when it runs; otherwise this program does, until Ensemble starts.
  let owner = !heldByOther(indexDir) && takeLease(indexDir, WHO)
  const model = process.argv.includes('--words-only') ? null : vectorModelOf(indexDir)
  const semantic = !!model && modelOnDisk(modelDir, model)
  const wordsOnlyWhy = semantic ? undefined : model ? 'the meaning model is not on this computer yet: Ensemble downloads it when the library is first opened' : 'the library has no meaning vectors yet: Ensemble makes them in the background'

  const vault = openVault(root, {
    indexDir,
    modelDir,
    embedder: semantic ? (model as string) : false,
    scan: owner,
    watch: owner,
    rescanEveryMs: owner ? 60_000 : 0,
  })

  const tick = setInterval(() => {
    try {
      if (owner) {
        if (!renewLease(indexDir, WHO)) {
          // Ensemble started and took over keeping the index: this program only reads from now on.
          owner = false
          vault.stopWatching()
        }
      } else if (!heldByOther(indexDir) && takeLease(indexDir, WHO)) {
        // Ensemble closed: keep the index up to date until it is back.
        owner = true
        void vault.rescanAsync().catch(() => undefined)
        vault.startWatching(60_000)
      }
    } catch {
      /* the next tick tries again */
    }
  }, RENEW_MS)
  tick.unref()

  await serveMcp(
    vault,
    {
      name: path.basename(root),
      semantic,
      wordsOnlyWhy,
      // A reader that does not keep the index drops its caches, so it sees what the keeper wrote.
      beforeEach: () => {
        if (!owner) vault.invalidate()
      },
    },
    () => {
      clearInterval(tick)
      releaseLease(indexDir)
    },
  )
}

void main().catch((e) => {
  process.stderr.write(`Cortex: ${(e as Error).message}\n`)
  process.exit(1)
})
