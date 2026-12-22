// 8.2 Keep in the scripted demo: node scripts/visual/keep82.mjs [ask|limit|cost] [--no-build]
//   ask    a request is on screen, the app is killed (not closed), and it is opened again on the same data
//   limit  a teammate really reaches its step limit; the lead gets the app's report
//   cost   what each dollar figure says it is: a task, its accounts, the usage page, the limits
// Demo accounts and invented work only. No account, provider or page is used.
import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const mode = process.argv[2] || 'ask'
const name = 'Keep82'
const dir = path.resolve('.shots/Keep82', mode)
fs.mkdirSync(dir, { recursive: true })
let built = process.argv.includes('--no-build')
const wide = [1320, 900]

const setup = `
  window.store = window.__ensemble
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => store.getState()
  window.button = (re, root = document) => [...root.querySelectorAll('button')].find(b => re.test((b.getAttribute('aria-label') || b.textContent).trim()) && !b.disabled)
  window.until = async (what, f, ms = 60000) => { const end = Date.now() + ms; for (;;) { const v = f(); if (v) return v; if (Date.now() > end) throw Error('No ' + what); await sl(80) } }
  window.lead = () => st().chats.find(c => c.id === st().chatId).leadId || st().accounts[0].id
  window.every = () => Object.entries(st().items).filter(([k]) => k.startsWith(st().chatId + ':')).flatMap(([, v]) => v)
  if (!st().env.demo) throw Error('Demo only')
  window.wideBody = () => { const el = document.scrollingElement; return el.scrollWidth > el.clientWidth + 1 ? 'LAYOUT sideways' : 'layout ok' }
`
/** `killAt`: the picture after which this driver's own window is killed, as a crash would. */
async function run(steps, { fresh = true, timeout = 290, killAt = '' } = {}) {
  const file = path.join(dir, `steps-${fresh ? 'a' : 'b'}.json`)
  fs.writeFileSync(file, JSON.stringify(steps))
  if (killAt) fs.rmSync(path.join(dir, killAt), { force: true })
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-TimeoutSec', String(timeout), ...(fresh ? ['-Fresh'] : []), ...(built ? ['-NoBuild'] : [])]
  const ended = new Promise((done) => execFile('powershell', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 }, (_e, stdout) => done(stdout)))
  if (killAt) {
    let over = false
    void ended.then(() => (over = true))
    while (!over && !fs.existsSync(path.join(dir, killAt))) await new Promise((r) => setTimeout(r, 100))
    if (!over) execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*.shots\\${name}"*' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; 'killed' }`], { windowsHide: true })
  }
  const out = await ended
  built = true
  console.log(out)
  if (/script error|FAILED|LAYOUT|TIMED OUT/.test(out)) process.exitCode = 1
}
// Only on fresh data: later the same words are the buttons of the app itself.
const welcome = `for (let i = 0, last; i < 120 && !last; i++) { last = button(/^Start with an empty chat/); (last || button(/^(Continue|Skip)/))?.click(); await sl(600) } await until('the welcome to go', () => st().accounts.length && !button(/^Start with an empty chat/)); await sl(400)`
const say = (text) => `await ensemble.send({ chatId: st().chatId, to: lead(), text: ${JSON.stringify(text)} })`
const start = `${welcome}; const c = await ensemble.createChat({ cwd: null }); await until('the chat', () => st().chats.some(x => x.id === c.id)); await st().openChat(c.id); await until('it open', () => st().chatId === c.id); await sl(400)`

if (mode === 'ask') {
  await run([
    { size: wide, theme: 'light', wait: 1200 },
    { js: setup },
    { js: `${start}; ${say('Build the pricing page, and ask me before you deploy it.')}; await until('request', () => every().some(i => i.kind === 'permission' && i.status === 'pending')); await sl(500); return 'on screen'`, wait: 300, shot: 'a1-asked-light.png' },
    // Killed here, with the request open. The step ends by itself only if the picture could not be taken.
    { js: `await sl(20000)` },
  ], { killAt: 'a1-asked-light.png' })
  await run([
    { size: wide, theme: 'light', wait: 1200 },
    { js: setup },
    { js: `const last = [...st().chats].sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))[0]; await st().openChat(last.id); await sl(900); if (every().some(i => i.kind === 'permission' && i.status === 'pending')) throw Error('It still looks live'); return 'kept: ' + every().filter(i => i.cut).length + ' · ' + wideBody()`, wait: 300, shot: 'a2-restored-light.png' },
    { js: `return wideBody()`, theme: 'dark', wait: 500, shot: 'a3-restored-dark.png' },
    { js: `return wideBody()`, theme: 'light', size: [900, 640], wait: 500, shot: 'a4-restored-small-light.png' },
    { js: `const b = await until('Continue', () => button(/^Continue/)); b.click(); await until('new request', () => every().some(i => i.kind === 'permission' && i.status === 'pending') || every().filter(i => i.kind === 'assistant').length > 2, 40000).catch(() => 0); await sl(600); return 'after Continue: ' + every().slice(-4).map(i => i.kind + ':' + (i.status || '')).join(' ')`, size: wide, wait: 300, shot: 'a5-continued-light.png' },
  ], { fresh: false })
} else if (mode === 'limit') {
  await run([
    { size: wide, theme: 'light', wait: 1200 },
    { js: setup },
    { js: `await ensemble.updateSettings({ taskLimits: { steps: 20 } }); ${start}; ${say('Ask a teammate to fix the headings on every page without stopping.')}; const t = await until('task', () => (st().tasks[st().chatId] || [])[0]); await until('the wrap-up note', () => (st().tasks[st().chatId] || [])[0].nearLimit || (st().tasks[st().chatId] || [])[0].status === 'failed', 90000); return 'near: ' + JSON.stringify((st().tasks[st().chatId] || [])[0].nearLimit)`, wait: 200, shot: 'l1-near-light.png' },
    { js: `await until('the end', () => ['done', 'failed'].includes((st().tasks[st().chatId] || [])[0].status), 90000); await until('the lead to finish', () => !Object.values(st().agents).some(a => a.chatId === st().chatId && a.phase !== 'idle'), 60000); await sl(600); const at = [...document.querySelectorAll('main *')].filter(e => e.children.length === 0 && /^Stopped at its limit/.test(e.textContent.trim()) || /^Stopped at its limit/.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''))).at(0); if (!at) throw Error('No limit label in the chat'); at.scrollIntoView({ block: 'center' }); await sl(700); const t = st().tasks[st().chatId][0]; return t.status + ' ' + t.stopped + ' · ' + wideBody()`, wait: 300, shot: 'l2-chat-light.png' },
    { js: `return wideBody()`, theme: 'dark', wait: 500, shot: 'l3-chat-dark.png' },
    { js: `st().setModal({ kind: 'task', taskId: st().tasks[st().chatId][0].id }); await sl(900); return wideBody()`, wait: 300, shot: 'l4-task-dark.png' },
    { js: `return wideBody()`, theme: 'light', wait: 500, shot: 'l5-task-light.png' },
  ])
} else if (mode === 'cost') {
  const t1 = `st().tasks[st().chatId][0]`
  await run([
    { size: wide, theme: 'light', wait: 1200 },
    { js: setup },
    { js: `${start}; ${say('Ask a teammate to look up how three rivals price their plans')}; await until('the task to end', () => (st().tasks[st().chatId] || [])[0]?.status === 'done' && ${t1}.usage, 90000); await sl(800); st().setModal({ kind: 'task', taskId: ${t1}.id }); await sl(500); const d = await until('the details', () => document.querySelector('[data-estimate-details]')); d.querySelector('summary').click(); await sl(700); return d.parentElement.innerText.split('\\n')[0] + ' · ' + wideBody()`, wait: 300, shot: 'c1-task-light.png' },
    { js: `return wideBody()`, theme: 'dark', wait: 500, shot: 'c2-task-dark.png' },
    // The other two kinds, given to this window only: work through an API key, and work nobody told the app about.
    { js: `const t = ${t1}; store.setState(s => ({ tasks: { ...s.tasks, [t.chatId]: [{ ...t, usage: { turns: 4, input: 5200, cacheWrite: 9000, cacheRead: 88000, output: 4100, usd: 4.52, unpriced: 0, paid: { plan: { turns: 2, usd: 3 }, api: { turns: 1, usd: 1.2 } } } }] } })); await sl(500); return document.querySelector('[data-estimate-details]').parentElement.innerText.split('\\n')[0]`, theme: 'light', wait: 300, shot: 'c3-task-mixed-light.png' },
    { js: `st().setModal(null); sessionStorage.setItem('ensemble.now.tab', 'usage'); st().setView('now'); await until('the first sentence', () => document.querySelector('[data-not-a-bill]')); await sl(1200); return document.querySelector('[data-not-a-bill]').innerText + ' · ' + wideBody()`, wait: 500, shot: 'c4-usage-light.png' },
    { js: `return wideBody()`, theme: 'dark', wait: 600, shot: 'c5-usage-dark.png' },
    { js: `const h = [...document.querySelectorAll('main *')].filter(x => /^By account/.test(x.textContent.trim())).at(-1); h.scrollIntoView({ block: 'start' }); await sl(400); return h.textContent`, wait: 400, shot: 'c6-accounts-dark.png' },
    { js: `const h = [...document.querySelectorAll('main *')].filter(x => /^Highest task estimates/.test(x.textContent.trim())).at(-1); h.scrollIntoView({ block: 'start' }); await sl(400); return h.textContent`, theme: 'light', wait: 500, shot: 'c7-tasks-light.png' },
  ])
}
