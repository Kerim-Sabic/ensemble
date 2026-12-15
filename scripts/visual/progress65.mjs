// The work recap in the chat (src/renderer/src/components/chat/WorkRecap.tsx), in the isolated demo.
// Part one is a real demo run (a lead splitting work across the scripted team), watched while it works
// and after it settles. Part two puts rows into the transcript the way a long solo run, a run with failures,
// a stopped run and a team of seven tasks would leave them, so every state can be looked at.
// Names, files and titles are invented. Nothing is sent anywhere and no real account is used.
//   node scripts/visual/progress65.mjs            (add --real to run only the real demo part)
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Progress' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)

async function setup() {
  for (let i = 0; i < 8; i++) {
    const b = [...document.querySelectorAll('button')].find((b) => /^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await new Promise((r) => setTimeout(r, 900))
  }
  const e = [...document.querySelectorAll('button')].find((b) => /^Start with an empty chat$/.test(b.textContent.trim()))
  if (e) {
    e.click()
    await new Promise((r) => setTimeout(r, 1200))
  }
  window.__sl = (ms) => new Promise((r) => setTimeout(r, ms))
  window.__S = () => window.__ensemble.getState()
  window.ok = (test, msg) => {
    if (!test) throw Error(msg + ' | ' + document.body.innerText.slice(-500))
  }
  window.until = async (test, msg, tries = 400) => {
    for (let i = 0; i < tries; i++) {
      if (test()) return
      await window.__sl(100)
    }
    window.ok(false, msg)
  }
  window.toEnd = async () => {
    const el = document.querySelector('[data-view-scope]')?.parentElement
    if (el) el.scrollTop = el.scrollHeight
    await window.__sl(350)
  }
  window.recap = () => document.querySelector('[data-recap]')
  window.recaps = () => [...document.querySelectorAll('[data-recap]')]
  window.fits = (where) => {
    for (const el of document.querySelectorAll('[data-recap]')) {
      const b = el.getBoundingClientRect()
      window.ok(b.left >= 0 && b.right <= innerWidth + 1, 'Recap leaves the window ' + where + ' ' + JSON.stringify([b.left, b.right, innerWidth]))
      window.ok(el.scrollWidth <= el.clientWidth + 1, 'Recap text overflows ' + where)
    }
    const scroller = document.querySelector('[data-view-scope]')?.parentElement
    if (scroller) window.ok(scroller.scrollWidth <= scroller.clientWidth + 1, 'Transcript scrolls sideways ' + where)
  }
  window.lead = () => __S().accounts.find((a) => a.provider === 'claude') || __S().accounts[0]
  return 'ready ' + __S().accounts.map((a) => a.name).join(', ')
}

// ───────────── part one: a real demo run ─────────────
async function realStart() {
  const lead = window.lead()
  const chat = await window.ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Northwind pricing and checkout' })
  await window.ensemble.setChatLead(chat.id, lead.id)
  await __S().openChat(chat.id)
  __S().setFocus(lead.id)
  await __sl(500)
  window.realChat = chat.id
  window.realLead = lead.id
  window.keyOf = (id) => realChat + ':' + id
  await window.ensemble.send({ chatId: chat.id, to: lead.id, text: 'Build the Northwind pricing page with the checkout endpoint and a hero illustration.' })
  await until(() => recap(), 'No recap appeared during the real run', 600)
  await toEnd()
  window.sawActive = recap().dataset.state
  window.sawFirst = recap().innerText
  return 'A recap appeared while the run was ' + sawActive + ': ' + sawFirst.split(String.fromCharCode(10)).join(' | ')
}
async function realWorking() {
  await __sl(1200)
  await toEnd()
  ok(recap(), 'Recap vanished mid-run')
  fits('while working')
  return 'Working: ' + recap().innerText.split(String.fromCharCode(10)).join(' | ')
}
async function realSettled() {
  await until(() => {
    const st = __S().agents[keyOf(realLead)]
    return st && st.phase === 'idle' && (__S().items[keyOf(realLead)] || []).some((i) => i.kind === 'turn')
      && !(__S().tasks[realChat] || []).some(t => t.status === 'running' || t.status === 'queued')
  }, 'The run did not finish', 900)
  await __sl(900)
  await toEnd()
  const r = recaps().at(-1)
  ok(r && r.dataset.state !== 'active', 'The recap did not settle: ' + (r && r.dataset.state))
  const header = r.querySelector('button[aria-expanded]')
  window.settledFolded = header.getAttribute('aria-expanded') === 'false'
  fits('settled')
  return 'Settled (' + r.dataset.state + ', folded=' + settledFolded + '): ' + r.innerText.split(String.fromCharCode(10)).join(' | ')
}
async function realOpen() {
  const r = recaps().at(-1)
  const header = r.querySelector('button[aria-expanded]')
  if (header.getAttribute('aria-expanded') === 'false') header.click()
  await __sl(450)
  ok(r.querySelectorAll('li').length >= 2, 'Opened recap lists nothing')
  fits('opened')
  const before = document.querySelector('[data-view-scope]').parentElement.scrollTop
  // A line jumps to the row it came from.
  r.querySelector('li button').click()
  await __sl(700)
  const jumped = Math.round(document.querySelector('[data-view-scope]').parentElement.scrollTop)
  await toEnd()
  return 'Opened, ' + r.querySelectorAll('li').length + ' lines; first line jumped (scroll ' + Math.round(before) + ' -> ' + jumped + ')'
}
async function realSecond() {
  window.ensemble.send({ chatId: realChat, to: realLead, text: 'Thanks. Add a short note on the pricing page about annual billing.' })
  await __sl(500)
  await until(() => (__S().items[keyOf(realLead)] || []).filter((i) => i.kind === 'user').length >= 2, 'Second message missing', 60)
  await until(() => __S().agents[keyOf(realLead)]?.phase === 'idle' && (__S().items[keyOf(realLead)] || []).filter((i) => i.kind === 'turn').length >= 2, 'Second run did not finish', 900)
  await __sl(600)
  await toEnd()
  const all = recaps()
  return 'After a second message: ' + all.length + ' recap(s), states ' + all.map((r) => r.dataset.state).join(', ') + ' (a short answer adds none)'
}

// ───────────── part two: rows put in the way a real run leaves them ─────────────
async function scenario(kind) {
  const lead = window.lead()
  const chat = await window.ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Scenario ' + kind })
  await window.ensemble.setChatLead(chat.id, lead.id)
  await __S().openChat(chat.id)
  __S().setFocus(lead.id)
  await __sl(400)
  const k = chat.id + ':' + lead.id
  let i = 0
  const base = Date.now() - 900000
  const row = (kind, o) => ({ id: 'p65-' + chat.id + '-' + kind + '-' + ++i, ts: base + i * 5000, kind, ...o })
  const tool = (name, input, status = 'done', o = {}) => row('tool', { name, input, status, output: 'ok', durationMs: 900, ...o })
  const file = (f) => 'C:/work/northwind/src/' + f
  const items = [row('user', { text: 'Replace the old plan table with the new Northwind tiers and fix the checkout totals.' })]
  const steps = []
  if (kind === 'solo' || kind === 'failures' || kind === 'stopped') {
    steps.push(row('assistant', { text: 'I will read how plans are used first, then change the table and the totals.' }))
    for (const f of ['pages/Pricing.tsx', 'components/PlanCard.tsx', 'hooks/usePlan.ts', 'api/checkout.ts', 'data/plans.json', 'pages/Account.tsx']) steps.push(tool('Read', { file_path: file(f) }))
    steps.push(tool('Grep', { pattern: 'usePlan' }), tool('Edit', { file_path: file('pages/Pricing.tsx') }), tool('Edit', { file_path: file('components/PlanCard.tsx') }), tool('Write', { file_path: file('data/tiers.json') }))
    steps.push(tool('Bash', { command: 'npm test', description: 'Ran the checkout tests' }, kind === 'solo' ? 'done' : 'error', { output: kind === 'solo' ? 'PASS totals.test.ts' : 'FAIL totals.test.ts' }))
    if (kind === 'failures') steps.push(tool('Edit', { file_path: file('api/checkout.ts') }, 'error'), tool('Bash', { command: 'npm test', description: 'Ran the checkout tests again' }))
    if (kind === 'solo') steps.push(tool('Edit', { file_path: file('api/checkout.ts') }, 'running'))
    if (kind === 'failures') steps.push(row('assistant', { text: 'The first test run and an edit to checkout.ts failed. I left that file unchanged. The tests passed on the second run.' }))
    if (kind === 'stopped') steps.push(tool('Edit', { file_path: file('api/checkout.ts') }, 'done'))
  }
  const accounts = __S().accounts.filter((a) => a.id !== lead.id).slice(0, 4)
  const tasks = []
  if (kind === 'team') {
    steps.push(row('assistant', { text: 'This splits into seven parts. I will hand them out and check each one as it reports.' }))
    steps.push(tool('Read', { file_path: file('pages/Pricing.tsx') }), tool('Grep', { pattern: 'plan' }), tool('Read', { file_path: file('api/checkout.ts') }))
    const titles = ['Pricing page layout', 'Plan card states', 'Checkout endpoint', 'Webhook handler', 'Invoice emails', 'Tier copy', 'Annual billing toggle']
    const status = ['done', 'done', 'done', 'failed', 'running', 'running', 'queued']
    titles.forEach((t, n) => {
      const to = accounts[n % accounts.length]
      const id = 'task-' + n
      steps.push(row('delegate', { taskId: id, to: to.id, title: t, brief: 'Do ' + t }))
      tasks.push({ id, chatId: chat.id, title: t, brief: 'Do ' + t, from: lead.id, to: to.id, status: status[n], createdAt: base, startedAt: base + 1000, finishedAt: status[n] === 'done' || status[n] === 'failed' ? base + 60000 : undefined })
    })
    steps.push(row('spawn', { agentId: accounts[0].id, name: 'Scout', role: 'checks the copy', base: 'claude' }))
    steps.push(row('permission', { requestId: 'perm-' + kind, toolName: 'Bash', title: 'Run the Northwind build', status: 'pending' }))
  }
  items.push(...steps)
  const finished = kind === 'failures' || kind === 'stopped'
  if (finished) items.push(row('turn', { status: kind === 'stopped' ? 'interrupted' : 'done', durationMs: 143000 }))
  window.__ensemble.setState((s) => ({
    items: { ...s.items, [k]: items },
    tasks: { ...s.tasks, [chat.id]: tasks },
    loaded: { ...s.loaded, [chat.id]: true },
    agents: { ...s.agents, [k]: finished ? { chatId: chat.id, accountId: lead.id, phase: 'idle', queued: 0 } : { chatId: chat.id, accountId: lead.id, phase: 'tool', queued: 0, activity: 'Editing checkout.ts', turnStartedAt: Date.now() - 140000, lastSignalAt: Date.now(), steps: 12 } },
  }))
  await __sl(700)
  await toEnd()
  window.scenarioKey = k
  const r = recaps().at(-1)
  ok(r, 'No recap for ' + kind)
  fits(kind)
  return kind + ': ' + r.innerText.split(String.fromCharCode(10)).join(' | ')
}
const openRecap = async () => {
  const r = recaps().at(-1)
  const h = r.querySelector('button[aria-expanded]')
  if (h.getAttribute('aria-expanded') === 'false') h.click()
  await __sl(450)
  await toEnd()
  fits('opened')
  return 'open: ' + r.innerText.split(String.fromCharCode(10)).join(' | ')
}
const closeRecap = async () => {
  const r = recaps().at(-1)
  const h = r.querySelector('button[aria-expanded]')
  if (h.getAttribute('aria-expanded') === 'true') h.click()
  await __sl(450)
  return 'folded'
}
async function settleSolo() {
  // The same run, finished: the recap folds to its summary.
  const k = scenarioKey
  window.__ensemble.setState((s) => {
    const list = (s.items[k] || []).map((it) => (it.status === 'running' ? { ...it, status: 'done' } : it))
    const last = list.at(-1)
    return { items: { ...s.items, [k]: [...list, { id: 'p65-turn-end', ts: last.ts + 4000, kind: 'turn', status: 'done', durationMs: 143000 }] }, agents: { ...s.agents, [k]: { ...s.agents[k], phase: 'idle', activity: undefined } } }
  })
  await __sl(800)
  const r = recaps().at(-1)
  ok(r.dataset.state === 'done', 'Did not settle: ' + r.dataset.state)
  ok(r.querySelector('button[aria-expanded]').getAttribute('aria-expanded') === 'false', 'Did not fold on finish')
  return 'Settled and folded: ' + r.innerText.split(String.fromCharCode(10)).join(' | ')
}
async function verifyProgress() {
  const scroller = document.querySelector('[data-view-scope]').parentElement
  const bounds = () => [document.querySelector('main'),document.querySelector('textarea')].map(el=>Math.round(el.getBoundingClientRect().bottom))
  const initial = bounds()
  const check = () => {
    fits('after progress click')
    ok(!scrollY && !document.querySelector('main').scrollTop && bounds().every((b,i)=>Math.abs(b-initial[i])<2), 'Progress moved the app or composer')
  }
  const header = recaps().at(-1).querySelector('button[aria-expanded]')
  for (let i=0;i<4;i++) {
    header.focus()
    header.click()
    await __sl(260)
    check()
  }
  const card = recaps().at(-1)
  ok(card.querySelector('[data-progress-lines]').clientHeight <= innerHeight * .36 + 1, 'Progress too tall')
  card.querySelector('li button').click()
  await __sl(600)
  check()
  const latest = document.querySelector('button[aria-label="Jump to latest"]')
  if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop >= 90) {
    ok(latest?.textContent.includes('Jump to latest'), 'Missing visible return')
    latest.click()
    await __sl(1000)
    ok(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 6, 'Return did not reach the bottom')
  }
  check()
  return 'Progress fold, expand, detail and return passed'
}
async function longChat() {
  const lead = window.lead()
  const chat = await window.ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'A long chat' })
  await window.ensemble.setChatLead(chat.id, lead.id)
  await __S().openChat(chat.id)
  __S().setFocus(lead.id)
  await __sl(400)
  const k = chat.id + ':' + lead.id
  const items = []
  let i = 0
  const base = Date.now() - 86400000
  const row = (kind, o) => ({ id: 'L-' + ++i, ts: base + i * 3000, kind, ...o })
  for (let n = 0; n < 1500; n++) {
    items.push(row('user', { text: 'Question ' + n + ' about the Northwind catalogue' }))
    if (n % 5 === 0) for (let j = 0; j < 6; j++) items.push(row('tool', { name: j < 4 ? 'Read' : 'Edit', input: { file_path: 'C:/work/northwind/src/file' + j + '.ts' }, status: 'done', output: 'ok' }))
    items.push(row('assistant', { text: 'Answer ' + n + '. This is a short reply about the catalogue.' }))
    items.push(row('turn', { status: 'done', durationMs: 12000 }))
  }
  const t0 = performance.now()
  window.__ensemble.setState((s) => ({ items: { ...s.items, [k]: items }, loaded: { ...s.loaded, [chat.id]: true }, agents: { ...s.agents, [k]: { chatId: chat.id, accountId: lead.id, phase: 'idle', queued: 0 } } }))
  await __sl(1500)
  const scroller = document.querySelector('[data-view-scope]').parentElement
  const drawn = document.querySelectorAll('[data-view-scope] > [data-b]').length
  ok(drawn < 150, 'A long chat drew ' + drawn + ' blocks')
  const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 5
  ok(atEnd, 'A long chat did not open at the latest message')
  // Up the chat: recaps of old runs are there, one for each run with work (300), none for the short answers.
  const t1 = performance.now()
  scroller.scrollTop = scroller.scrollHeight * 0.4
  await __sl(600)
  const seenRecaps = recaps().length
  scroller.scrollTop = 0
  await __sl(600)
  scroller.scrollTop = scroller.scrollHeight
  await __sl(600)
  return 'Long chat: ' + drawn + ' blocks drawn of about 7000, set in ' + Math.round(t1 - t0) + ' ms, ' + seenRecaps + ' recap(s) in the middle window, back at the end: ' + (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 5)
}

const real = process.argv.includes('--real')
const teamOnly = process.argv.includes('--team')
const steps = [
  { size: [960, 720], theme: 'light', wait: 2100 },
  { js: 'return await (' + setup + ')()', wait: 400 },
  { js: 'return await (' + realStart + ')()', wait: 300, shot: 'real-live-960-light.png' },
  { js: 'return await (' + realWorking + ')()', wait: 300, shot: 'real-working-960-light.png' },
  { theme: 'dark', wait: 450, shot: 'real-working-960-dark.png' },
  { js: 'return await (' + realSettled + ')()', wait: 400, shot: 'real-settled-960-dark.png' },
  { js: 'return await (' + realOpen + ')()', wait: 600, shot: 'real-open-960-dark.png' },
  { theme: 'light', wait: 450, shot: 'real-open-960-light.png' },
  { js: 'return await (' + realSecond + ')()', wait: 500, shot: 'real-second-960-light.png' },
]
const helpers = { js: 'window.scenario = ' + scenario + '; window.settleSolo = ' + settleSolo + '; window.openRecap = ' + openRecap + '; window.closeRecap = ' + closeRecap + '; window.longChat = ' + longChat + '; return "helpers"' }
// The Team view draws each agent's transcript in a small tile (the compact transcript).
const teamView = [
  { js: 'return await scenario("team")', wait: 300 },
  { js: "__S().setView('team'); await __sl(1000); const r = document.querySelectorAll('[data-recap]'); fits('team view'); return 'Team view: ' + r.length + ' recap(s) in tiles; ' + [...r].map((x) => x.innerText.split(String.fromCharCode(10)).join(' | ')).join(' // ')", wait: 400, shot: 'tiles-1440-light.png' },
  { theme: 'dark', wait: 500, shot: 'tiles-1440-dark.png' },
  { size: [960, 700], wait: 600, js: 'fits("tiles small"); return "ok"', shot: 'tiles-960-dark.png' },
]
if (teamOnly) steps.length = 2, steps.push(helpers, ...teamView)
else if (!real) {
  steps.push(
    { js: 'window.scenario = ' + scenario + '; window.settleSolo = ' + settleSolo + '; window.openRecap = ' + openRecap + '; window.closeRecap = ' + closeRecap + '; window.longChat = ' + longChat + '; return "helpers"' },
    { js: 'return await scenario("solo")', wait: 300, shot: 'solo-active-960-light.png' },
    { js: 'return await (' + verifyProgress + ')()', shot: 'progress-return-light.png' },
    { theme: 'dark', wait: 450, shot: 'solo-active-960-dark.png' },
    { size: [1440, 900], wait: 500, shot: 'solo-active-1440-dark.png' },
    { js: 'return await (' + verifyProgress + ')()', shot: 'progress-return-dark.png' },
    // Settle a fresh run. The earlier one was explicitly pinned open.
    { js: 'return await scenario("solo")', wait: 300 },
    { theme: 'light', wait: 450, shot: 'solo-active-1440-light.png' },
    { size: [640, 600], wait: 600, shot: 'solo-active-640-light.png' },
    { js: 'fits("640"); return await settleSolo()', wait: 300, shot: 'solo-settled-640-light.png' },
    { js: 'return await openRecap()', wait: 300, shot: 'solo-settled-open-640-light.png' },
    { theme: 'dark', wait: 450, shot: 'solo-settled-open-640-dark.png' },
    { size: [1440, 900], wait: 500, shot: 'solo-settled-open-1440-dark.png' },
    { js: 'return await scenario("failures")', wait: 300 },
    { js: 'return await openRecap()', wait: 300, shot: 'failures-open-1440-dark.png' },
    { theme: 'light', wait: 450, shot: 'failures-open-1440-light.png' },
    { size: [640, 600], wait: 500, js: 'fits("failures 640"); return "ok"', shot: 'failures-open-640-light.png' },
    { js: 'return await scenario("stopped")', wait: 300 },
    { js: 'return await openRecap()', wait: 300, shot: 'stopped-open-640-light.png' },
    { size: [1440, 900], wait: 500 },
    { js: 'return await scenario("team")', wait: 300, shot: 'team-active-1440-light.png' },
    { theme: 'dark', wait: 450, shot: 'team-active-1440-dark.png' },
    { size: [640, 600], wait: 500, js: 'fits("team 640"); return "ok"', shot: 'team-active-640-dark.png' },
    { js: 'return await closeRecap()', wait: 300, shot: 'team-folded-640-dark.png' },
    { size: [1440, 900], theme: 'light', wait: 600 },
    { js: 'return await longChat()', wait: 800, shot: 'long-1440-light.png' },
    ...teamView.map((x) => (x.shot ? { ...x, shot: x.shot } : x)),
  )
}
const script = resolve(dir, 'check.json')
writeFileSync(script, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-Speed', '1', '-TimeoutSec', '280'], { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || steps.some((s) => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
