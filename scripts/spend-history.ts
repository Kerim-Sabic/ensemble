// Reads the session files of Claude Code and Codex config folders and prints what they add up to.
// Totals only: no message, no path inside a session, no name. Read-only; nothing is written.
//   pnpm spend:history <config folder> [<config folder> ...]     (.claude* holds `projects`, .codex* holds `sessions`)
//   pnpm spend:history --home <folder>                            every .claude* and .codex* folder in it
import path from 'node:path'
import { costOf, priceFor } from '../src/shared/prices'
import { findConfigFolders, folderId, scanHistory, type HistorySource } from '../src/main/spend-history'

const args = process.argv.slice(2)
const home = args[0] === '--home' ? args[1] : undefined
const sources: HistorySource[] = home ? findConfigFolders(home) : args.map((dir) => ({ provider: /codex/i.test(path.basename(dir)) ? ('chatgpt' as const) : ('claude' as const), dir }))
if (!sources.length) {
  console.log('Give one or more config folders, or --home <folder>.')
  process.exit(1)
}
// Folders are numbered, not named: a folder's name can be a person's.
const label = new Map(sources.map((s, i) => [folderId(s.dir), `folder ${i + 1} (${s.provider})`]))
let last = 0
const done = await scanHistory(sources, {
  onProgress: (p) => {
    if (Date.now() - last > 10_000) {
      last = Date.now()
      console.log(`  ${(p.done / 1e9).toFixed(1)} of ${(p.total / 1e9).toFixed(1)} GB (${label.get(folderId(p.dir))})`)
    }
  },
})
if (!done) process.exit(1)
const { cache } = done
const day = (ts?: number): string => (ts ? new Date(ts).toISOString().slice(0, 10) : 'n/a')
const M = (v: number): string => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : `${(v / 1e6).toFixed(1)}M`)
console.log(`read ${(cache.sources.reduce((t, s) => t + s.bytes, 0) / 1e9).toFixed(1)} GB in ${(cache.ms / 1000).toFixed(0)} s: ${cache.rows.length} hours of history`)

type Sum = { requests: number; input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number; reasoning: number; usd: number; unpriced: number }
const empty = (): Sum => ({ requests: 0, input: 0, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output: 0, reasoning: 0, usd: 0, unpriced: 0 })
const byModel = new Map<string, Sum>()
const byFolder = new Map<string, Sum>()
const all = empty()
for (const r of cache.rows) {
  const usd = costOf(r.usage, r.model, { over: r.over, fast: r.fast })
  for (const s of [all, byModel.get(r.model || '?') || byModel.set(r.model || '?', empty()).get(r.model || '?')!, byFolder.get(r.accountId) || byFolder.set(r.accountId, empty()).get(r.accountId)!]) {
    s.requests += r.requests || 0
    s.input += r.usage.input
    s.cacheWrite += r.usage.cacheWrite
    s.cacheWrite1h += r.usage.cacheWrite1h || 0
    s.cacheRead += r.usage.cacheRead
    s.output += r.usage.output
    s.reasoning += r.usage.reasoning || 0
    if (usd === null) s.unpriced += r.usage.input + r.usage.cacheWrite + r.usage.cacheRead + r.usage.output
    else s.usd += usd
  }
}
const line = (s: Sum): string =>
  `${s.requests} requests; fresh input ${M(s.input)}, cache write ${M(s.cacheWrite)} (of it long ${M(s.cacheWrite1h)}), cache read ${M(s.cacheRead)}, output ${M(s.output)} (of it reasoning ${M(s.reasoning)}); $${s.usd.toFixed(2)} at list price${s.unpriced ? `, ${M(s.unpriced)} tokens with no list price` : ''}`
console.log('\nBy folder')
for (const s of cache.sources) console.log(`  ${label.get(folderId(s.dir))}: ${s.files} files, ${(s.bytes / 1e9).toFixed(2)} GB, ${day(s.from)} to ${day(s.to)}; ${line(byFolder.get(folderId(s.dir)) || empty())}`)
console.log('\nBy model')
for (const [model, s] of [...byModel].sort((a, b) => b[1].usd - a[1].usd || b[1].requests - a[1].requests)) console.log(`  ${model}${priceFor(model) ? '' : ' (no list price)'}: ${line(s)}`)
console.log(`\nAll together: ${line(all)}`)
