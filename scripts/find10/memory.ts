// What the search holds while it is awake, and that it is given back: 5,000 messages and 800 things, in a process of its own.
//   sh scripts/find10/run.sh memory <empty folder>   (node needs --expose-gc)
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as nap } from 'node:timers/promises'
import { ChatIndex } from '../../src/cortex/chats'
import { FindDesk } from '../../src/main/find'
import { COMMAND_WORDS } from '../../src/renderer/src/components/find/words'
import { build, joined } from './searches'
import { makeWorld } from './world'

const root = path.resolve(process.argv[2]), w = makeWorld(root, undefined, true)
fs.mkdirSync(path.join(w.dir, 'cortex'), { recursive: true })
const index = new ChatIndex(path.join(w.dir, 'cortex'))
await index.syncFiles(path.join(w.dir, 'chats'))
index.close()
const chats = w.chats.map((c) => ({ id: c.id, title: c.title, cwd: c.cwd, at: c.updatedAt, snippet: c.snippet }))
const own = COMMAND_WORDS.map((c) => ({ key: `cmd:${c.id}`, kind: 'cmd' as const, title: c.label, words: c.words }))
const desk = new FindDesk({ dataDir: w.dir, worker: true, chats: () => chats, names: async (r) => (r === w.project ? w.files : []), fresh: async () => {}, notes: () => w.notes, papers: () => w.papers, read: () => {} })
const mb = async (): Promise<number> => { for (let i = 0; i < 4; i++) { (globalThis as { gc?(): void }).gc?.(); await nap(150) } return process.memoryUsage().rss / 1048576 }
const before = await mb()
console.log(`before ${before.toFixed(0)} MB`)
for (let round = 1; round <= 3; round++) {
  await desk.open(own, w.chats[0].id)
  const read = await mb()
  let most = 0
  for (const s of [...build, ...joined]) for (let i = 1; i <= s.q.length; i++) { await desk.ask(s.q.slice(0, i)); most = Math.max(most, process.memoryUsage().rss / 1048576) }
  const awake = await mb()
  desk.close()
  await nap(1200)
  console.log(`round ${round}: awake +${(read - before).toFixed(0)} MB, while typing at most +${(most - before).toFixed(0)}, after 40 searches +${(awake - before).toFixed(0)}, put away +${((await mb()) - before).toFixed(0)}`)
}
process.exit(0)
