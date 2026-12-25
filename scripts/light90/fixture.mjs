// A long, busy, invented chat for measuring (scripts/light90/bench.mjs, scripts/checks/light90.ts): about
// 12,000 rows and 40 MB over 12 agents, with long tool outputs. Nothing in it is anybody's.
import fs from 'node:fs'
import path from 'node:path'

let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const pick = (a) => a[Math.floor(rnd() * a.length)]
const WORDS = 'the parser reads each line of the table and keeps what it found so the next step can check it against the plan before anything is written back to the page while a second pass looks for rows that were left out or counted twice'.split(' ')
export const words = (n) => Array.from({ length: n }, () => pick(WORDS)).join(' ')
/** Shrinks what tools gave back, for a chat with fewer and shorter outputs. */
let scale = 1
const code = (chars) => {
  chars *= scale
  let s = ''
  for (let i = 1; s.length < chars; i++) s += `${String(i).padStart(5)}\t  const ${pick(WORDS)}${i} = read(${pick(WORDS)}, { from: ${Math.floor(rnd() * 9000)}, to: '${words(3)}' })\n`
  return s
}
const FILES = Array.from({ length: 60 }, (_, i) => `src/${pick(['table', 'page', 'store', 'plan'])}/${pick(WORDS)}${i}.ts`)

const tool = (id, ts, cwd) => {
  const file = `${cwd}/${pick(FILES)}`
  const r = rnd()
  const size = r < 0.12 ? 14000 + rnd() * 22000 : 300 + rnd() * 5200
  const base = { id, kind: 'tool', ts, status: rnd() < 0.04 ? 'error' : 'done', durationMs: Math.floor(rnd() * 9000) }
  const k = rnd()
  if (k < 0.4) return { ...base, name: 'Bash', input: { command: pick(['pnpm test', 'pnpm typecheck', 'git diff --stat', `node scripts/${pick(WORDS)}.mjs --all`]), description: words(6) }, output: code(size) }
  if (k < 0.7) return { ...base, name: 'Read', input: { file_path: file }, output: code(size) }
  if (k < 0.85) return { ...base, name: 'Edit', input: { file_path: file, old_string: code(size / 5), new_string: code(size / 4) }, output: 'The file has been updated.' }
  if (k < 0.95) return { ...base, name: 'Grep', input: { pattern: pick(WORDS), path: cwd }, output: code(size / 2) }
  return { ...base, name: 'TodoWrite', input: { todos: Array.from({ length: 6 }, (_, i) => ({ content: words(6), status: i < 3 ? 'completed' : 'pending', activeForm: words(5) })) }, output: 'ok' }
}

/** Rows of one agent: turns of a message, thinking, a run of tools, words, handouts, a report and the closing row. */
function rowsOf(agent, count, start, cwd, others) {
  const out = []
  let ts = start
  let n = 0
  const id = (k) => `${k}_${agent}_${n++}`
  const at = () => (ts += 400 + Math.floor(rnd() * 5000))
  while (out.length < count - 14) {
    const ask = id('u')
    out.push(rnd() < 0.3 ? { id: ask, kind: 'user', ts: at(), text: words(30) } : { id: ask, kind: 'peer', ts: at(), from: pick(others), tag: 'result', title: words(5), text: `## ${words(4)}\n\n${words(140)}\n\n- ${words(12)}\n- ${words(14)}` })
    const steps = 5 + Math.floor(rnd() * 26)
    for (let i = 0; i < steps && out.length < count - 6; i++) {
      if (rnd() < 0.25) out.push({ id: id('th'), kind: 'thinking', ts: at(), text: words(60), durationMs: 2400 })
      out.push(tool(id('t'), at(), cwd))
      if (rnd() < 0.18) out.push({ id: id('a'), kind: 'assistant', ts: at(), text: words(28) })
    }
    if (rnd() < 0.3) for (let i = 0; i < 3; i++) out.push({ id: id('d'), kind: 'delegate', ts: at(), taskId: `task_${Math.floor(rnd() * 80)}`, to: pick(others), title: words(5), brief: words(120) })
    out.push({ id: id('a'), kind: 'assistant', ts: at(), text: `### ${words(4)}\n\n${words(110)}\n\n| Part | Result |\n|---|---|\n| ${words(2)} | ${words(4)} |\n| ${words(2)} | ${words(4)} |\n\n\`\`\`ts\n${code(500)}\`\`\`\n\n${words(40)}` })
    out.push({ id: id('e'), kind: 'turn', ts: at(), status: 'done', durationMs: 90000, steps, tokens: 4200, inputIds: [ask], usage: { input: 1200, output: 4200, cacheRead: 90000, cacheWrite: 3000, usd: 0.2 } })
  }
  return out
}

const account = (id, name, i, more = {}) => ({ id, name, provider: 'claude', configDir: i ? 'demo://hello' : 'demo://claude-3', accent: ['clay', 'teal', 'violet', 'amber', 'rose', 'blue'][i % 6], model: null, effort: null, role: null, enabled: true, createdAt: 1797962585036 + i, ...more })

/** Writes the data folder. `rows`: how many in all; the lead has two in five of them. `output`: how long what tools gave back is, 1 for long. */
export function makeFixture(data, { rows = 12000, agents = 12, oneLine = false, others = 0, output = 1 } = {}) {
  seed = 7
  scale = output
  fs.mkdirSync(data, { recursive: true })
  const now = Date.now()
  const cwd = path.join(data, 'project').replace(/\\/g, '/')
  fs.mkdirSync(cwd, { recursive: true })
  const accounts = [account('ada', 'Ada', 0), account('grace', 'Grace', 1)]
  const spawned = Array.from({ length: agents - 2 }, (_, i) => account(`helper${i}`, `Helper ${i + 1}`, i + 2, { configDir: i % 2 ? 'demo://hello' : 'demo://claude-3', role: words(3), spawned: { chatId: 'c_long', base: i % 2 ? 'grace' : 'ada', by: 'ada', depth: 1, at: now - 9e6 } }))
  const chat = (id, title, more = {}) => ({ id, title, titleLocked: true, cwd, createdAt: now - 9e7, updatedAt: now - 1000, permission: 'full', sessions: {}, folderId: null, leadId: 'ada', ...more })
  const more = Array.from({ length: others }, (_, i) => `c_more${i}`)
  const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const s = Array.isArray(v) && !oneLine ? `[${v.map((x) => JSON.stringify(x)).join(',\n')}]` : JSON.stringify(v); fs.writeFileSync(f, s); return s.length }
  write(path.join(data, 'accounts.json'), accounts)
  write(path.join(data, 'settings.json'), { onboarded: true, theme: 'light', leadId: 'ada', smartTitles: false, worktrees: false, memoryEnabled: false, notifications: false, browser: false, computer: 'off', cleanup: false })
  write(path.join(data, 'chats.json'), [chat('c_long', 'A long busy chat', { agents: spawned }), chat('c_small', 'A small chat'), ...more.map((id, i) => chat(id, `Another chat ${i + 1}`))])
  const all = [...accounts, ...spawned]
  let bytes = 0
  let total = 0
  all.forEach((a, i) => {
    const n = i ? Math.round((rows * 0.6) / (all.length - 1)) : Math.round(rows * 0.4)
    const list = rowsOf(a.id, n, now - 8e7, cwd, all.filter((x) => x !== a).map((x) => x.id))
    total += list.length
    bytes += write(path.join(data, 'chats', 'c_long', `${a.id}.json`), list)
  })
  write(path.join(data, 'chats', 'c_long', 'tasks.json'), Array.from({ length: 80 }, (_, i) => ({ id: `task_${i}`, chatId: 'c_long', title: words(5), brief: words(150), from: 'ada', to: all[1 + (i % (all.length - 1))].id, status: 'done', createdAt: now - 7e7 + i * 1e5, startedAt: now - 7e7 + i * 1e5 + 900, finishedAt: now - 7e7 + i * 1e5 + 9e4, result: words(200) })))
  write(path.join(data, 'chats', 'c_small', 'ada.json'), rowsOf('small', 40, now - 1e6, cwd, ['grace']))
  for (const id of more) write(path.join(data, 'chats', id, 'ada.json'), rowsOf(id, 30, now - 1e6, cwd, ['grace']))
  write(path.join(data, 'window.json'), { width: 1440, height: 900, x: 12000, y: 200 })
  return { rows: total, bytes, agents: all.map((a) => a.id) }
}
