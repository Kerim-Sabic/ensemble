// Chat search on real data, before and after. Reads an Ensemble data folder and never writes to it;
// the index it builds goes into the folder given as the second argument.
//   pnpm cortex:chat-bench [dataDir] [indexDir]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatIndex } from '../src/cortex/chats'
import type { Chat, Item } from '../src/shared/types'

const dataDir = process.argv[2] || path.join(process.env.APPDATA || os.homedir(), 'Ensemble', 'data')
const indexDir = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-chat-bench-'))
const chatsDir = path.join(dataDir, 'chats')
const QUERIES = ['postgres migration', 'product launch plan', 'pricing tiers', 'what did we decide about the release', 'vault search', 'invoice template', 'voice settings', 'node sqlite', 'restaurant menu', 'why is it slow']

const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'chats.json'), 'utf8')) as Chat[] | { chats: Chat[] }
const chats: Chat[] = Array.isArray(stored) ? stored : stored.chats || Object.values(stored as Record<string, Chat>)
const files: string[] = []
let bytes = 0
for (const c of chats) {
  try {
    for (const f of fs.readdirSync(path.join(chatsDir, c.id))) {
      if (!/^[^.]+\.json$/.test(f) || f === 'tasks.json') continue
      files.push(path.join(chatsDir, c.id, f))
      bytes += fs.statSync(path.join(chatsDir, c.id, f)).size
    }
  } catch {
    /* a chat without files */
  }
}
console.log(`${chats.length} chats, ${files.length} transcript files, ${(bytes / 1048576).toFixed(0)} MiB`)
const med = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const max = (xs: number[]): number => Math.max(...xs)

// ── Before 1: the search box (hub.search): every transcript read and scanned for every query, with
// the hub's cache of the 200 most recent files. Same code shape as hub.ts.
{
  const cache = new Map<string, { mtime: number; items: Item[] }>()
  const read = async (file: string): Promise<Item[]> => {
    try {
      const mtime = (await fs.promises.stat(file)).mtimeMs
      const hit = cache.get(file)
      if (hit && hit.mtime === mtime) return hit.items
      const all = JSON.parse(await fs.promises.readFile(file, 'utf8')) as Item[]
      const items = Array.isArray(all) ? all.filter((it) => it.kind === 'user' || it.kind === 'assistant' || it.kind === 'image') : []
      cache.set(file, { mtime, items })
      while (cache.size > 200) cache.delete(cache.keys().next().value as string)
      return items
    } catch {
      return []
    }
  }
  const search = async (query: string): Promise<number> => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    let found = 0
    for (const f of files) {
      for (const it of await read(f)) {
        if (it.kind !== 'user' && it.kind !== 'assistant') continue
        if (terms.every((t) => (it as { text: string }).text.toLowerCase().includes(t))) found++
      }
    }
    return found
  }
  const ts: number[] = []
  for (const q of QUERIES) {
    const t = performance.now()
    await search(q)
    ts.push(performance.now() - t)
  }
  console.log(`before, search box (scan every transcript): first query ${ts[0].toFixed(0)} ms, later queries median ${med(ts.slice(1)).toFixed(0)} ms, worst ${max(ts.slice(1)).toFixed(0)} ms`)
}

// (Before 2, chat_history_search with the in-memory index it had until 4.2, was measured with this
// script on 2026-12-07 before that code was replaced: first query 9,865 ms over 29,853 rows, later
// queries median 122 ms, worst 382 ms; the first-query cost came back after ten idle minutes and on every start.)

// ── After: the index on disk.
{
  let t = performance.now()
  const idx = new ChatIndex(indexDir)
  const built = await idx.syncFiles(chatsDir)
  console.log(`after, building the index once: ${((performance.now() - t) / 1000).toFixed(1)} s for ${built.read} files (${(built.bytes / 1048576).toFixed(0)} MiB), ${idx.size} messages, index ${(fs.statSync(path.join(indexDir, 'chats.sqlite')).size / 1048576).toFixed(1)} MiB`)
  t = performance.now()
  const again = await idx.syncFiles(chatsDir)
  console.log(`after, checking every transcript for changes: ${(performance.now() - t).toFixed(0)} ms (${again.unchanged} unchanged, ${again.read} read)`)
  idx.close()
  // A fresh process: open the index and search, as after an app start.
  t = performance.now()
  const cold = new ChatIndex(indexDir)
  cold.search(QUERIES[0])
  const first = performance.now() - t
  const ts: number[] = []
  const fs2: number[] = []
  for (const q of QUERIES) {
    let a = performance.now()
    const hits = cold.search(q)
    ts.push(performance.now() - a)
    a = performance.now()
    cold.find(q)
    fs2.push(performance.now() - a)
    if (q === QUERIES[0] || q === QUERIES[3]) console.log(`   "${q}" → ${hits.length} hits; top: ${hits[0] ? `${new Date(hits[0].ts).toISOString().slice(0, 10)} ${hits[0].text.replace(/\s+/g, ' ').slice(0, 90)}` : 'none'}`)
  }
  console.log(`after, chat_history_search on the index: first query after opening ${first.toFixed(0)} ms, median ${med(ts).toFixed(1)} ms, worst ${max(ts).toFixed(1)} ms`)
  console.log(`after, search box on the index: median ${med(fs2).toFixed(1)} ms, worst ${max(fs2).toFixed(1)} ms`)
  cold.close()
}
