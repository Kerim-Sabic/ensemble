// How long the scripted team takes for a "go crazy" request in a folder without git, with the engine and without it.
//   node scripts/hands-plain.mjs <folder to work in> <on|off> [files in the project]
// Prints one line: seconds to the end, parts done, how many wrote at once, how many parts had to wait. No model is asked.
import fs from 'node:fs'
import path from 'node:path'
import { Hub } from '../src/main/hub'
import { joinIo } from '../src/main/engine/join'
import { plainIo } from '../src/main/engine/plain'
import { kindOf } from '../src/main/learning'

const [root, how = 'on', files = '60'] = process.argv.slice(2)
if (!root || !/ens10-tmp|[\\/]te?mp[\\/]/i.test(path.resolve(root))) throw new Error('Name a throwaway folder.')
const at = path.join(path.resolve(root), `${how}-${process.pid}`)
const project = path.join(at, 'Flower shop')
fs.mkdirSync(project, { recursive: true })
for (let i = 0; i < Number(files); i++) {
  const file = path.join(project, i % 3 ? `pages/page-${i}.html` : `notes/note-${i}.txt`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `<h1>Page ${i}</h1>\n${'A line of words about flowers.\n'.repeat(80)}`)
}
const hub = new Hub({ dataDir: path.join(at, 'data'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine: how === 'on' })
await hub.start()
for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
await hub.accounts.refresh()
hub.updateSettings({ smartTitles: false })
const chat = hub.createChat({ cwd: project, title: 'Go crazy' })
const lead = hub['lead'](chat)!
hub.send({ chatId: chat.id, to: lead.id, text: '/ultra on' })
const start = performance.now()
hub.send({ chatId: chat.id, to: lead.id, text: '/gocrazy design the landing page' })
const began = Date.now()
Object.assign(globalThis, { __began: began })
const ins = new Map<string, number>()
let most = 0
// Where a join spends its time, and how long a part stands between its end and the folder.
const spent: Record<string, number> = {}
let was = performance.now()
const step = (at: string): void => { const now = performance.now(); if (at !== 'checking') spent[at.split(' ')[0]] = (spent[at.split(' ')[0]] || 0) + now - was; was = now }
joinIo.step = step
plainIo.step = step
let quiet = 0
let last = 0
let last2 = 0
const wrote = new Set<string>()
const seen = new Map<string, number>()
let slow = 0
let tick = performance.now()
for (;;) {
  await new Promise((r) => setTimeout(r, 50))
  slow = Math.max(slow, performance.now() - tick - 50)
  tick = performance.now()
  const tasks = hub.tasksOf(chat.id)
  const now = (tick - start) / 1000
  for (const t of tasks) {
    if (t.status !== 'running' || (t.kind || kindOf(t.title, t.brief)) !== 'code' || wrote.has(t.id)) continue
    wrote.add(t.id)
    fs.writeFileSync(path.join(t.worktree?.path || project, `part-${t.id}.html`), `<h1>${t.title}</h1>\n`)
  }
  most = Math.max(most, tasks.filter((t) => t.status === 'running' && (t.kind || kindOf(t.title, t.brief)) === 'code').length)
  for (const t of tasks) if (t.status === 'done' && !seen.has(t.id)) { seen.set(t.id, now); last = now }
  for (const j of hub.engine.jobs.list()) for (const p of j.parts) if (p.state === 'joined' && !ins.has(p.taskId)) ins.set(p.taskId, now)
  const open = tasks.some((t) => t.status === 'running' || t.status === 'queued') || hub.engine.jobs.list().some((j) => j.parts.some((p) => p.state === 'queued' || p.state === 'checking')) || [...hub['sessions'].values()].some((s) => s.busy)
  if (open) last2 = now
  quiet = open || !tasks.length ? 0 : quiet + 1
  if (quiet > 30 || now > 240) break
}
const tasks = hub.tasksOf(chat.id)
const code = tasks.filter((t) => (t.kind || kindOf(t.title, t.brief)) === 'code')
console.log(JSON.stringify({ how, files: Number(files), seconds: Math.round(last * 10) / 10, done: seen.size, of: tasks.length, at46: [...seen.values()].filter((s) => s <= 46).length, at76: [...seen.values()].filter((s) => s <= 76).length, code: code.length, writersAtOnce: most, copies: tasks.filter((t) => t.worktree).length, filesIn: fs.readdirSync(project).filter((n) => n.startsWith('part-')).length, allIn: Math.round(last2 * 10) / 10, thread: Math.round(slow), spent: Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v)])), begun: tasks.filter((t) => code.includes(t)).map((t) => [t.id, Math.round((t.startedAt! - t.createdAt) / 100) / 10]) }))
if (process.env.HANDS_LINE) for (const t of tasks) console.log([t.id, code.includes(t) ? 'code' : t.kind || '', ((t.createdAt - began) / 1000).toFixed(1), ((t.startedAt! - began) / 1000).toFixed(1), seen.get(t.id)?.toFixed(1), ins.get(t.id)?.toFixed(1) || '-', (t.dependsOn || []).join('+')].join('\t'))
await hub.dispose()
fs.rmSync(at, { recursive: true, force: true, maxRetries: 5 })
process.exit(0)
