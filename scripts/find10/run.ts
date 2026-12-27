// The proof of G22: `node out/test/find10.mjs build` while it is made, `final` once at the end.
import fs from 'node:fs'
import path from 'node:path'
import { ChatIndex } from '../../src/cortex/chats'
import { Finder } from '../../src/main/find/engine'
import { together } from '../../src/shared/find'
import { COMMAND_WORDS } from '../../src/renderer/src/components/find/words'
import { findSettings } from '../../src/renderer/src/components/settings/find'
import { SETTINGS } from '../../src/renderer/src/components/settings/list'
import { build, final, joined, once } from './searches'
import { makeWorld, NOW } from './world'

const which = (['final', 'joined', 'once', 'old'] as const).find((x) => x === process.argv[2]) || 'build', root = path.resolve(process.argv[3] || 'D:/ens10-tmp/Duo/find-world')
const w = makeWorld(root, undefined, which === 'joined' || which === 'once' || !!process.env.MORE)
fs.mkdirSync(path.join(w.dir, 'cortex'), { recursive: true })
const index = new ChatIndex(path.join(w.dir, 'cortex'))
await index.syncFiles(path.join(w.dir, 'chats'))
index.close()
const finder = new Finder(w.dir)
const own = [...COMMAND_WORDS.map((c) => ({ key: `cmd:${c.id}`, kind: 'cmd' as const, title: c.label, words: c.words })), ...SETTINGS.map((s) => ({ key: `set:${s.label}`, kind: 'set' as const, title: s.label, words: [...(s.also || []), s.words].join(' ') }))]
let t = performance.now()
await finder.know({ chats: w.chats.map((c) => ({ id: c.id, title: c.title, cwd: c.cwd, at: c.updatedAt, snippet: c.snippet })), files: [{ root: w.project, names: w.files }], own, notes: w.notes, papers: w.papers })
console.log(`${w.messages} messages, ${w.things} things, ${w.chats.length} chats, ready in ${Math.round(performance.now() - t)} ms`)
const times: number[] = [], slow: [number, string][] = []
const ask = async (q: string): Promise<ReturnType<typeof together>> => {
  t = performance.now()
  const r = await finder.find(q, NOW)
  const all = together(r.hits, findSettings(q).slice(0, 5).map((s) => ({ key: `set:${s.setting.label}`, title: s.setting.label, all: s.all })))
  times.push(performance.now() - t)
  slow.push([performance.now() - t, q])
  return all
}
let good = 0, first = 0
if (process.argv[2] === 'try') {
  for (const q of process.argv.slice(4)) { console.log(`\n${q}`); for (const h of (await ask(q)).slice(0, +(process.env.N || 5))) console.log(`   ${h.score.toFixed(3)} ${h.key}  ${h.title}${h.where ? ` [${h.where}]` : ''}${h.text ? `  "${h.text.slice(0, 80)}"` : ''}`) }
  process.exit(0)
}
const searches = { build, final, joined, once, old: [...build, ...final] }[which]
for (const s of searches) {
  const want = w.answers.get(s.want) ?? s.want
  for (let i = 1; i < s.q.length; i++) await ask(s.q.slice(0, i))
  const hits = await ask(s.q), at = hits.findIndex((h) => h.key === want)
  if (at >= 0 && at < 3) good++
  if (at === 0) first++
  console.log(`${at >= 0 && at < 3 ? 'ok  ' : 'MISS'} ${String(at + 1).padStart(2)}  ${s.q}  ->  ${s.want}`)
  if (at !== 0 || process.env.ALL) for (const h of hits.slice(0, 4)) console.log(`          ${h.score.toFixed(3)} ${h.key}  ${h.title}${h.text ? `  "${h.text.slice(0, 70)}"` : ''}`)
}
times.sort((a, b) => a - b)
console.log(`${which}: ${good} of ${searches.length} among the first three, ${first} first. A letter: middle ${times[times.length >> 1].toFixed(1)} ms, worst ${times.at(-1)!.toFixed(1)} ms (${times.length} letters)`)
console.log('slowest:', slow.sort((a, b) => b[0] - a[0]).slice(0, 12).map(([ms, q]) => `${ms.toFixed(0)} "${q}"`).join(' · '))
finder.close()
