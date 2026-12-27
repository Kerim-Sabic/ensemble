// A real run through the main-process service: node out/test/cortex-import-real.mjs <vault> <library>
// Reads <vault> only. Prints the events summary, the result, a verify, and the vault's fingerprint before and after.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { cortexImportApi } from '../src/main/cortex-import'
import type { CortexImportEvent } from '../src/shared/cortex-import-types'

const [src, dest] = process.argv.slice(2)
if (!src || !dest) throw new Error('usage: cortex-import-real <vault> <library>')

function fingerprint(root: string): string {
  const h = createHash('sha1')
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) {
        const st = fs.statSync(p)
        h.update(`${path.relative(root, p)}|${st.size}|${st.mtimeMs}\n`)
      }
    }
  }
  walk(root)
  return h.digest('hex')
}

let settings: Record<string, unknown> = { vaultPath: null }
const events: CortexImportEvent[] = []
let peak = process.memoryUsage().rss
const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 100)
const api = cortexImportApi({
  settings: () => settings as never,
  updateSettings: (p) => void (settings = { ...settings, ...p }),
  send: (_c, e) => void events.push(e as CortexImportEvent),
  pickFolder: async () => null,
})

const before = fingerprint(src)
const t0 = Date.now()
const preview = await api.cortexImportPreview(src)
console.log('preview', JSON.stringify({ notes: preview.notes, attachments: preview.attachments, links: preview.links, unresolvedLinks: preview.unresolvedLinks, orphans: preview.orphans, tags: preview.tags, bases: preview.bases, canvases: preview.canvases, scannedMs: preview.scannedMs, attention: preview.attention.map((a) => a.title) }))
const { id } = await api.cortexImportStart(src, dest)
while (!api.cortexImportResult(id)) {
  if (events.some((e) => e.id === id && (e.phase === 'error' || e.phase === 'cancelled'))) throw new Error('stopped: ' + JSON.stringify(events.at(-1)))
  await new Promise((r) => setTimeout(r, 50))
}
const result = api.cortexImportResult(id)
console.log('phases', [...new Set(events.map((e) => e.phase))].join(' > '), `(${events.length} events)`)
console.log('result', JSON.stringify(result))
const ver = await api.cortexImportVerify(src, dest)
console.log('verify', JSON.stringify(ver))
console.log('recorded libraries', JSON.stringify(api.cortexImportLibraries().map((l) => ({ path: l.path, notes: l.notes, attachments: l.attachments }))), 'vaultPath still', JSON.stringify(settings.vaultPath))
console.log('vault fingerprint unchanged', fingerprint(src) === before)
console.log(`total ${(Date.now() - t0) / 1000}s, peak RSS ${Math.round(peak / 1048576)} MB`)
clearInterval(timer)
