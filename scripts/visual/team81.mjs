// The Team tab in the scripted demo: node scripts/visual/team81.mjs [look|states|moves|reduced|others|film|perf] [--no-build] [--only=re]
// Everything on screen is invented here and given to the window only. No account, provider or page is used.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const mode = process.argv[2] || 'look'
const noBuild = process.argv.includes('--no-build')
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
const name = 'Team81' + (only ? only.replace(/\W/g, '') : '')
const dir = path.resolve('.shots/Team81', mode)
fs.mkdirSync(dir, { recursive: true })
const wide = [1440, 900]

const setup = `
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.find = s => document.querySelector(s)
  window.button = (re, root = document) => [...root.querySelectorAll('button')].find(b => re.test((b.getAttribute('aria-label') || b.textContent).trim()) && !b.disabled)
  if (!st().env.demo) throw Error('Demo only')
  for (let i = 0; i < 8; i++) {
    const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
    if (!first) break
    first.click(); await sl(600)
  }
  const [main, claude, hello, gpt] = st().accounts
  const ACTS = ['Reading the WCAG checklist', 'Searching the web for annual discounts', 'Writing src/pages/Pricing.tsx', 'Comparing three layouts side by side', 'Reading stripe.com/docs/webhooks', 'Running the checkout tests', 'Editing src/api/checkout.ts', 'Checking contrast in dark mode']
  const SAID = ['The annual toggle keeps its state in usePlan(), so the cards only need the price and the saving. Next I am wiring the summary line under the button.', 'Three of the five rivals show the yearly price per month. I am writing down what each says about cancelling.', 'The webhook has to ignore an event it has seen before. I am adding the test for a repeated event first.', 'Contrast passes on every card except the muted plan name. Trying one step darker.']
  const S = (id, name, by, accent, role, state = 'run', o = {}) => ({ id, name, by, accent, role, state, ...o })
  window.CREW = {
    3: [
      S(claude.id, '', main.id, '', 'Build the pricing page', 'run', { act: 'Editing src/pages/Pricing.tsx' }),
      S(hello.id, '', main.id, '', 'Checkout endpoint and webhook', 'run', { act: 'Running the checkout tests' }),
      S(gpt.id, '', main.id, '', 'Hero illustration', 'run', { act: 'Drawing the second variation' }),
    ],
    12: [
      S(claude.id, '', main.id, '', 'Review the checkout flow', 'run', { act: 'Reading src/api/checkout.ts' }),
      S(hello.id, '', main.id, '', 'Checkout endpoint and webhook', 'run', { act: 'Running the checkout tests' }),
      S(gpt.id, '', main.id, '', 'Hero illustration', 'run', { act: 'Drawing the second variation' }),
      S('scout-1', 'Scout 1', main.id, 'blue', 'Pricing of five rivals', 'done'),
      S('scout-2', 'Scout 2', main.id, 'amber', 'Checkout patterns', 'done'),
      S('scout-3', 'Scout 3', main.id, 'rose', 'Payment provider docs', 'done'),
      S('scout-4', 'Scout 4', main.id, 'slate', 'Accessibility rules'),
      S('builder-a', 'Builder A', claude.id, 'blue', 'Annual and monthly toggle'),
      S('builder-b', 'Builder B', claude.id, 'violet', 'Plan cards and comparison'),
      S('tester', 'Tester', hello.id, 'green', 'Webhook tests'),
      S('judge', 'Judge', main.id, 'clay', 'Score the finished page', 'queue'),
      S('writer', 'Copywriter', main.id, 'teal', 'Words for the three plans'),
    ],
  }
  const many = (n, base, by, accents, roles, state) => Array.from({ length: n }, (_, i) => S(base.toLowerCase() + '-' + (i + 1), base + ' ' + (i + 1), typeof by === 'function' ? by(i) : by, accents[i % accents.length], roles[i % roles.length], typeof state === 'function' ? state(i) : state))
  const hues = ['blue', 'amber', 'rose', 'slate', 'teal', 'violet', 'green', 'clay']
  window.crowd = (scouts, builders, critics, testers) => [
    ...CREW[12].slice(0, 3),
    ...many(scouts, 'Scout', main.id, hues, ['Pricing of five rivals', 'Checkout patterns', 'Tax and VAT by country', 'Refund policies', 'Trial lengths', 'Plan naming', 'Enterprise tiers', 'Conversion studies'], i => i % 5 === 0 ? 'done' : 'run'),
    ...many(builders, 'Builder', main.id, ['violet', 'blue', 'teal', 'clay'], ['Version A of the page', 'Plan cards', 'Order summary', 'Receipt email'], i => 'run'),
    ...many(critics, 'Critic', i => 'builder-' + (i % builders + 1), ['rose', 'slate', 'amber'], ['Check it against the brief', 'Read the diff cold'], i => i % 4 === 3 ? 'queue' : 'run'),
    ...many(testers, 'Tester', hello.id, ['green', 'blue'], ['Card declined', 'Webhook repeats', 'Slow network'], i => i % 3 === 0 ? 'done' : 'run'),
    S('judge', 'Judge', main.id, 'clay', 'Score the finished page', 'queue'),
  ]
  CREW[40] = crowd(18, 8, 8, 4)
  CREW[60] = crowd(28, 12, 12, 6)
  CREW[200] = crowd(110, 40, 40, 8)
  window.U = null
  const items = (list, id, t0) => {
    const mine = list.filter(a => a.by === id)
    const out = []
    if (id === main.id) out.push({ id: 'said', ts: t0, kind: 'user', text: 'Add a pricing page with a checkout flow, and a hero image for it.' }, { id: 'lead-1', ts: t0 + 4000, kind: 'assistant', text: 'I split this into the page, the checkout and the picture. I will check each piece as it comes back.' })
    mine.forEach((a, i) => {
      if (a.name) out.push({ id: 'fs-' + a.id, ts: t0 + 5000 + i * 300, kind: 'spawn', agentId: a.id, name: a.name, role: a.role, base: main.id })
      out.push({ id: 'fd-' + a.id, ts: t0 + 5100 + i * 300, kind: 'delegate', taskId: 'ft-' + a.id, to: a.id, title: a.role, brief: a.role + ', as agreed in the plan.' })
    })
    for (const a of mine) if (a.state === 'done') out.push({ id: 'fr-' + a.id, ts: t0 + 90000 + (a.took || 0), kind: 'peer', tag: 'result', from: a.id, title: a.role, text: 'Done. ' + a.role + ': the notes are in docs/' + a.id + '.md.', status: 'done', taskId: 'ft-' + a.id })
    return out
  }
  window.show = async (list, o = {}) => {
    const now = Date.now(); const t0 = now - 260000
    if (!window.chat || o.fresh) { window.chat = (await ensemble.createChat({ cwd: null })).id; await st().openChat(chat); await sl(300) }
    const agents = list.filter(a => a.name).map((a, i) => ({ id: a.id, name: a.name, provider: 'claude', accent: a.accent, enabled: true, role: a.role, model: null, effort: null, createdAt: now, configDir: null, spawned: { chatId: chat, base: st().accounts[i % 4].id, by: a.by, depth: a.by === main.id ? 1 : 2, at: now, ...(a.gone ? { gone: true } : {}) } }))
    const tasks = list.map((a, i) => ({ id: 'ft-' + a.id, chatId: chat, title: a.role, brief: a.role, from: a.by, to: a.id, status: a.state === 'done' ? 'done' : a.state === 'stop' ? 'cancelled' : a.state === 'fail' ? 'failed' : a.state === 'queue' ? 'queued' : 'running', createdAt: t0 + 5000 + i * 300, startedAt: a.state === 'queue' ? undefined : t0 + 6000 + i * 900, finishedAt: a.state === 'done' ? t0 + 70000 + (i * 7919) % 60000 : undefined, ...(a.state === 'queue' ? { after: ['ft-' + claude.id], waitingOn: ['ft-' + claude.id], waitingFor: claude.name } : {}) }))
    const states = Object.fromEntries([{ id: main.id, state: o.lead || 'run', act: o.leadAct || 'Checking what came back' }, ...list].map((a, i) => [chat + ':' + a.id, { chatId: chat, accountId: a.id, phase: a.state === 'run' ? 'tool' : a.state === 'need' ? 'waiting' : a.state === 'fail' ? 'error' : 'idle', activity: a.state === 'need' ? 'Wants to run npm install stripe' : a.state === 'run' ? a.act || ACTS[i % ACTS.length] : undefined, queued: 0, taskId: a.state === 'run' || a.state === 'need' ? 'ft-' + a.id : null, turnStartedAt: a.state === 'run' || a.state === 'need' ? now - 20000 - (i * 13331) % 170000 : undefined, ...(a.state === 'fail' ? { error: 'The tests did not finish in ten minutes.' } : {}) }]))
    const its = {}
    for (const id of [main.id, ...list.map(a => a.id)]) {
      its[chat + ':' + id] = items(list, id, t0)
      const me = list.find(a => a.id === id)
      if (!me) continue
      const k = list.indexOf(me)
      const mine = its[chat + ':' + id]
      mine.unshift({ id: 'tk-' + id, ts: t0 + 6000 + k * 900, kind: 'peer', tag: 'task', from: me.by, title: me.role, text: me.role })
      mine.push({ id: 'sa-' + id, ts: t0 + 60000, kind: 'assistant', text: SAID[k % SAID.length] })
      if (me.state === 'done') mine.push({ id: 'tn-' + id, ts: tasks[k].finishedAt, kind: 'turn', durationMs: tasks[k].finishedAt - tasks[k].startedAt, status: 'done' })
      if (me.state === 'need') mine.push({ id: 'pm-' + id, ts: now, kind: 'permission', requestId: 'demo-' + id, toolName: 'Bash', title: 'Run npm install stripe', detail: 'npm install stripe', status: 'pending' })
    }
    window.U = { agents, tasks, states, its }
    apply()
  }
  const apply = () => window.__ensemble.setState(s => ({
    chats: s.chats.map(c => c.id === chat ? { ...c, title: 'Add a pricing page with a checkout flow', agents: U.agents, ultra: !!window.ultra } : c),
    members: { ...s.members, ...Object.fromEntries(U.agents.map(a => [a.id, a])) },
    tasks: { ...s.tasks, [chat]: U.tasks },
    agents: { ...s.agents, ...U.states },
    items: { ...s.items, ...U.its },
  }))
  // A change to one agent, as the engine would send it.
  window.put = (id, st1, task) => { U.states[chat + ':' + id] = { ...U.states[chat + ':' + id], ...st1 }; if (task) U.tasks = U.tasks.map(t => t.id === 'ft-' + id ? { ...t, ...task } : t); apply() }
  window.addItem = (id, item) => { const k = chat + ':' + id; U.its[k] = [...(U.its[k] || []), { ts: Date.now(), ...item }]; apply() }
  window.report = (id, by) => { const t = U.tasks.find(t => t.id === 'ft-' + id); put(id, { phase: 'idle', activity: undefined, taskId: null, turnStartedAt: undefined }, { status: 'done', finishedAt: Date.now() }); addItem(by || main.id, { id: 'fr-' + id + Date.now(), kind: 'peer', tag: 'result', from: id, title: t.title, text: 'Done. ' + t.title + '.', status: 'done', taskId: t.id }) }
  window.join = (id, name, accent, role, by) => { by ||= main.id; const now = Date.now()
    U.agents = [...U.agents, { id, name, provider: 'claude', accent, enabled: true, role, model: null, effort: null, createdAt: now, configDir: null, spawned: { chatId: chat, base: main.id, by, depth: by === main.id ? 1 : 2, at: now } }]
    U.tasks = [...U.tasks, { id: 'ft-' + id, chatId: chat, title: role, brief: role, from: by, to: id, status: 'running', createdAt: now, startedAt: now }]
    U.states[chat + ':' + id] = { chatId: chat, accountId: id, phase: 'thinking', activity: 'Reading the brief', queued: 0, taskId: 'ft-' + id, turnStartedAt: now }
    U.its[chat + ':' + by] = [...(U.its[chat + ':' + by] || []), { id: 'fs-' + id, ts: now, kind: 'spawn', agentId: id, name, role, base: main.id }, { id: 'fd-' + id, ts: now + 1, kind: 'delegate', taskId: 'ft-' + id, to: id, title: role, brief: role }]
    apply() }
  window.withState = (list, m) => list.map(a => m[a.id] ? { ...a, ...m[a.id] } : a)
  window.main = main; window.claude = claude; window.hello = hello; window.gpt = gpt
  // Whatever holds in every picture: no card over another, no line through a card, nothing cut off sideways.
  window.bounds = () => {
    const box = find('[data-team-stage]'); if (!box) return 'no stage'
    const issues = []
    const scroll = box.closest('[data-team-scroll]') || box
    if (scroll.scrollWidth > scroll.clientWidth + 1) issues.push('sideways ' + scroll.scrollWidth + '>' + scroll.clientWidth)
    const cards = [...box.querySelectorAll('[data-stage-box]')].map(el => [el.dataset.stageBox, el.getBoundingClientRect()])
    for (const [i, [id, a]] of cards.entries()) for (const [o, b] of cards.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) issues.push(id + ' over ' + o)
    const cut = [...box.querySelectorAll('[data-fit]')].filter(el => el.scrollHeight > el.clientHeight + 2).map(el => el.dataset.fit + ' cut ' + el.scrollHeight + '>' + el.clientHeight)
    issues.push(...cut.slice(0, 6))
    return cards.length + ' boxes · view ' + scroll.clientHeight + ' of ' + scroll.scrollHeight + (issues.length ? ' · LAYOUT ' + [...new Set(issues)].slice(0, 10).join('; ') : ' · layout ok')
  }
`
const FLOW = `st().setView('flow'); await sl(300)`
const steps = [{ size: wide, theme: 'dark', wait: 1300 }, { js: setup }]
const act = (js, o = {}) => steps.push({ js, ...o })
// Opened afresh before each picture, as a person coming to the tab finds it, unless the step says what it returns.
const LOOK = `await sl(100); st().setView('chat'); await sl(60); st().setView('flow'); await sl(1100); return bounds()`
const shot = (js, name, o = {}) => (!only || new RegExp(only).test(name) ? steps.push({ js: js + '; ' + (js.includes('return') ? '' : LOOK), wait: 300, shot: name + '.png', ...o }) : o.size || o.theme ? steps.push({ js: `if (!window.chat) { await show(CREW[3]); ${FLOW} }`, ...o }) : 0)

if (mode === 'before') {
  shot(`await show(CREW[3]); ${FLOW}; return 'three'`, 'b-3-dark')
  shot(`await show(CREW[12]); return 'twelve'`, 'b-12-dark', { wait: 1400 })
  shot(`await show(CREW[40]); return 'forty'`, 'b-40-dark', { wait: 1400 })
  shot(`button(/^Network/).click(); return 'network'`, 'b-40-network-dark', { wait: 1400 })
  shot(`button(/^Map/).click(); return 'map'`, 'b-40-map-dark', { wait: 1400 })
  shot(`button(/^Groups/).click(); await show(CREW[12]); return 'light'`, 'b-12-light', { theme: 'light', wait: 1400 })
} else if (mode === 'perf') {
  // Frames while 60 agents work and text streams, in this same hidden window (software drawing): compare, do not quote.
  act(`await show(CREW[60]); ${FLOW}; window.perfRun = async (label, ms, busy) => {
    delete document.documentElement.dataset.away; const long = []; const ob = new PerformanceObserver(l => long.push(...l.getEntries().map(e => e.duration))); ob.observe({ type: 'longtask' })
    const keys = Object.keys(U.states).filter(k => U.states[k].phase === 'tool'); let n = 0
    const write = busy ? setInterval(() => {
      const id = keys[n++ % keys.length]
      window.__ensemble.setState(s => {
        const list = s.items[id] || []; const last = list[list.length - 1]
        return { items: { ...s.items, [id]: [...list.slice(0, -1), { ...last, text: (last.text || '').slice(-600) + ' and then the next words' }] }, agents: { ...s.agents, [id]: { ...s.agents[id], activity: n % 5 ? s.agents[id].activity : 'Editing file ' + n + '.ts' } } }
      })
    }, 12) : 0
    const t = []; let last = performance.now(); const end = last + ms
    await new Promise(r => { const f = now => { t.push(now - last); last = now; now < end ? requestAnimationFrame(f) : r() }; requestAnimationFrame(f) })
    clearInterval(write); ob.disconnect(); t.shift(); t.sort((a, b) => a - b)
    const q = p => Math.round(t[Math.floor((t.length - 1) * p)] * 10) / 10
    const anims = document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.closest?.('main'))
    return label + ': frames ' + t.length + ', median ' + q(.5) + ', p95 ' + q(.95) + ', p99 ' + q(.99) + ', worst ' + q(1) + ' ms, over 50 ms ' + t.filter(x => x > 50).length + ', long tasks ' + long.length + ' (' + Math.round(long.reduce((a, b) => a + b, 0)) + ' ms), animations ' + anims.length + ', nodes ' + document.querySelectorAll('main *').length
  }`)
  const views = ['']
  for (const v of views) {
    act(`${v ? `button(/^${v}/)?.click();` : ''} await sl(1500); return await perfRun('${v || 'stage'} 60 streaming', 5000, true)`, { shot: 'perf-60.png' })
    act(`return await perfRun('${v || 'stage'} 60 working, nothing arriving', 2500, false)`)
  }
  act(`await show(CREW[60].map(a => ({ ...a, state: 'done' })), { lead: 'idle' }); await sl(5000); return await perfRun('all finished', 2000, false)`, { shot: 'perf-end.png' })
} else if (mode === 'look') {
  // The same moments as the pictures before, then the states a design forgets.
  shot(`await show(CREW[3]); ${FLOW}`, '01-three-dark')
  shot(`await show(CREW[12])`, '02-twelve-dark')
  shot(`await show(withState(CREW[12], { [hello.id]: { state: 'need' } }))`, '03-needs-you-dark')
  shot(`await show(withState(CREW[12], { [hello.id]: { state: 'need' } }))`, '04-needs-you-light', { theme: 'light' })
  shot(`await show(CREW[12])`, '05-twelve-light')
  shot(`await show(CREW[3])`, '06-three-light')
  shot(`await show(CREW[40])`, '07-forty-light')
  shot(`await show(CREW[40])`, '08-forty-dark', { theme: 'dark' })
  shot(`await show(CREW[12].map(a => ({ ...a, state: 'done' })), { lead: 'idle' }); await sl(4200)`, '09-finished-dark')
  shot(`await sl(300)`, '10-finished-light', { theme: 'light' })
  shot(`button(/^Between them/).click(); await show(CREW[12]); await sl(4200)`, '11-beside-light')
  shot(`await sl(300)`, '12-narrow-over-dark', { size: [1000, 760], theme: 'dark' })
  shot(`(button(/^Close/) || button(/^Hide the conv/))?.click(); await sl(300)`, '13-narrow-dark')
  shot(`await sl(300)`, '14-narrow-inspector-dark', { size: [760, 760] })
  shot(`button(/^List/).click(); await sl(300); return 'list'`, '15-list-dark', { size: wide })
  shot(`button(/^Map/).click(); await show(CREW[200]); await sl(4200)`, '16-two-hundred-dark')
} else if (mode === 'states') {
  shot(`await show([], { lead: 'idle' }); ${FLOW}`, 's1-ready-dark')
  shot(`await sl(100)`, 's2-ready-light', { theme: 'light' })
  shot(`window.__ensemble.setState(s => ({ accounts: s.accounts.slice(0, 1) }))`, 's3-only-lead-light')
  shot(`await sl(100)`, 's4-only-lead-dark', { theme: 'dark' })
  shot(`window.__ensemble.setState(s => ({ accounts: [main, claude, hello, gpt] })); await show(withState(CREW[12], { 'scout-4': { state: 'fail' }, writer: { state: 'done' }, 'builder-b': { state: 'done' } })); await sl(4200)`, 's5-problem-dark')
  shot(`button(/^Watch who worked/).click(); await sl(900); return 'live open'`, 's6-when-dark')
  act(`${FLOW}; await sl(600); return 'back on the team'`)
  shot(`await sl(300)`, 's7-wide-dark', { size: [1920, 1080] })
  shot(`await show(CREW[40])`, 's8-forty-wide-light', { theme: 'light' })
  shot(`await show(withState(CREW[12].slice(0, 5).map(a => ({ ...a, state: 'stop' })), { [CREW[12][0].id]: { state: 'done' } }), { lead: 'idle' }); await sl(4200)`, 's9-stopped-light', { size: wide })
  shot(`await sl(100)`, 's10-stopped-dark', { theme: 'dark' })
} else if (mode === 'film') {
  // A picture takes a quarter of a second here, so the page runs five times slower while it is filmed (its clock,
  // timers and animations alike) and ffmpeg plays the pictures five times faster, by the times they print.
  act(`${FLOW}; await show(withState(CREW[12].slice(0, 3), {})); await sl(1500)
    const later = window.setTimeout.bind(window), every = window.setInterval.bind(window), clock = Date.now, from = clock(), slow = 5
    window.setTimeout = (f, ms = 0, ...a) => later(f, ms * slow, ...a); window.setInterval = (f, ms, ...a) => every(f, ms * slow, ...a); Date.now = () => Math.round(from + (clock() - from) / slow)
    const calm = () => { for (const a of document.getAnimations()) if (a.playbackRate === 1) a.playbackRate = 1 / slow; requestAnimationFrame(calm) }; calm()
    window.t0 = performance.now()
    const beats = [[900, () => join('scout-1', 'Scout 1', 'blue', 'Pricing of five rivals')], [1700, () => join('scout-2', 'Scout 2', 'amber', 'Checkout patterns')], [2600, () => join('builder-a', 'Builder A', 'rose', 'Annual and monthly toggle', claude.id)], [3500, () => put(gpt.id, { activity: 'Looking at the picture again' })], [4300, () => report('scout-1')], [5200, () => put(hello.id, { phase: 'waiting', activity: 'Wants to run npm install stripe' })], [6400, () => report('scout-2')], [7400, () => put(hello.id, { phase: 'tool', activity: 'Installing stripe' })], [8400, () => report('builder-a', claude.id)], [9600, () => report(gpt.id)]]
    for (const [t, f] of beats) setTimeout(f, t)`)
  for (let i = 0; i < 300; i++) steps.push({ js: `return 'T ' + Math.round(performance.now() - t0)`, wait: 5, shot: `f${String(i).padStart(4, '0')}.png` })
} else if (mode === 'moves') {
  // Handing over, coming back and joining, caught on the way; and what must hold about them.
  shot(`await show(CREW[12]); ${FLOW}; await sl(1500); addItem(main.id, { id: 'x1', kind: 'delegate', taskId: 'ft-' + claude.id, to: claude.id, title: 'Review the checkout flow', brief: 'Again' }); addItem(main.id, { id: 'x2', kind: 'peer', tag: 'result', from: 'writer', title: 'Words', text: 'Done', status: 'done' }); const t = performance.now(); while (!find('.ts-go') && performance.now() - t < 3000) await sl(10); const took = Math.round(performance.now() - t); await sl(170); if (!find('.ts-go')) throw Error('No light set out'); return 'set out after ' + took + ' ms, in flight ' + document.querySelectorAll('.ts-go').length`, 'm1-flight-dark', { wait: 1 })
  shot(`await sl(2600); const l = id => { const r = find('[data-stage-box="' + id + '"]').getBoundingClientRect(); return Math.round(r.x) + ',' + Math.round(r.y) }; const ids = [claude.id, hello.id, gpt.id, 'scout-4']; const a = ids.map(l); join('fresh', 'Newcomer', 'green', 'Late idea'); await sl(120); const mid = !!find('.ts-in'); await sl(1500); const b = ids.map(l); return (String(a) === String(b) ? 'nobody in a full row moved' : 'MOVED error ' + a + ' to ' + b) + ', came in with motion ' + mid + ' · ' + bounds()`, 'm2-joined-dark')
  act(`await show([...CREW[12].map(a => ({ ...a, state: 'done' }))], { lead: 'idle' }); await sl(5200); const run = document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.closest?.('main')); return run.length ? 'STILL MOVING error ' + run.length : 'nothing moves once everyone finished'`)
  act(`await show(CREW[12]); await sl(900); const s = find('[data-team-stop][tabindex="0"]'); s.focus(); const path = []; for (const k of ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home']) { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await sl(60); path.push(k.slice(5) + ':' + (document.activeElement.getAttribute('aria-label') || 'LOST error').split('.')[0]) } return path.join(' > ') + ' · tab stops ' + document.querySelectorAll('[data-team-stop][tabindex="0"]').length`)
  act(`await show(withState(CREW[12], { [hello.id]: { state: 'need' } })); await sl(900); const said = find('[role=status].sr-only').textContent; find('[data-needs-you] button:last-child').click(); await sl(900); const card = document.body.innerText.includes('Run npm install stripe'); return 'said: ' + said + ' · Review went to ' + st().view + ', the question is on screen: ' + card + (card ? '' : ' error')`, { shot: 'm3-review-lands.png', wait: 200 })
  act(`${FLOW}; button(/^Replay everything/).click(); await sl(2600); const n = document.querySelectorAll('.ts-go').length; button(/^Stop the replay/).click(); await sl(300); return 'replay: lights ' + n + ', all on stage again, stopped'`, { shot: 'm4-replay.png' })
} else if (mode === 'others') {
  // The places that share something with this tab: Mission control, the strip over a chat, and the live grid.
  shot(`await show(CREW[12]); st().setView('now'); await sl(1800); return 'mission control'`, 'o1-now-dark')
  shot(`st().setView('chat'); await sl(900); const b = find('[data-network-strip]') ? null : button(/agents|working/i, find('main')); b?.click(); await sl(900); return 'chat, strip open ' + !!find('[data-network-strip]')`, 'o2-chat-dark')
  shot(`st().setView('live'); await sl(1200); return 'live'`, 'o3-live-dark')
  shot(`await show(CREW[60]); ${FLOW}; await sl(1500)`, 'o4-sixty-dark')
} else if (mode === 'reduced') {
  // For anyone who asked for less motion: the same words on the same cards, a hand-off shown, and nothing that moves.
  shot(`if (!matchMedia('(prefers-reduced-motion: reduce)').matches) throw Error('Reduced motion is not on'); await show(CREW[12]); ${FLOW}; await sl(1500); addItem(main.id, { id: 'x1', kind: 'delegate', taskId: 'ft-' + claude.id, to: claude.id, title: 'Review the checkout flow', brief: 'Again' }); join('fresh', 'Newcomer', 'green', 'Late idea'); let most = 0; const seen = new Set(); for (let i = 0; i < 40; i++) { await sl(25); for (const a of document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.closest?.('main'))) seen.add(a.animationName || a.transitionProperty || '?') } return 'moving: ' + ([...seen].join(', ') || 'nothing') + ' · newcomer there ' + !!find('[data-stage-box="fresh"]') + ' · ' + bounds()`, 'r1-twelve-dark')
}
const file = path.join(dir, `steps-${name}.json`)
fs.writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Fresh', '-TimeoutSec', mode === 'film' ? '240' : '150', ...(noBuild ? ['-NoBuild'] : []), ...(mode === 'reduced' ? ['-ReducedMotion'] : [])], { encoding: 'utf8', windowsHide: true })
console.log(out)
if (/error|TIMED OUT|FAILED|LAYOUT/i.test(out.replace(/stderr/g, ''))) process.exitCode = 1
