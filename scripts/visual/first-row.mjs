// In the scripted demo: is every row that belongs on screen drawn, above all the question over a reply
// that fits without scrolling? Exits 1 if any check fails.
//   node scripts/visual/first-row.mjs [--out=after] [--no-build]
// The chats are invented and given to the window only. No account or provider is used.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) || 'after'
const dir = path.resolve('.shots/row82shots', out)
fs.mkdirSync(dir, { recursive: true })

// A reply whose chart is written one value to a line: far taller as text than as drawn.
const chart = {
  type: 'chart', kind: 'bar', stacked: true, title: 'Spend by month (thousand euros)',
  x: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  series: ['Salaries', 'Office', 'Software', 'Travel', 'Hardware', 'Events', 'Training', 'Other'].map((name, s) => ({ name, data: Array.from({ length: 12 }, (_, m) => (s === 0 ? 40 : 3) + ((m * 7 + s * 5) % 6)) })),
}
const REPLY = 'Salaries are the largest part in every month, and the rest stays within a few thousand.\n\n```ui\n' + JSON.stringify(chart, null, 2) + '\n```\n\nTell me which part to break down further.'

const setup = `
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.frames2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  window.st = () => window.__ensemble.getState()
  if (!st().env.demo) throw Error('Demo only')
  // Out of the welcome screens first: they name folders of this computer, which must not be in a picture.
  window.welcome = () => !st().accounts.length || /Start with one real task|Choose a project folder/.test(document.body.textContent)
  for (let i = 0; i < 24 && welcome(); i++) {
    const next = [...document.querySelectorAll('button')].find(el => /^(Start with an empty chat|Continue)/.test(el.textContent.trim()) && !el.disabled)
    if (next) next.click()
    await sl(600)
  }
  if (welcome()) throw Error('Still on the welcome screen')
  window.lead = st().accounts[0].id
  window.REPLY = ${JSON.stringify(REPLY)}
  window.fresh = async (title) => {
    const chat = (await ensemble.createChat({ cwd: null })).id
    window.__ensemble.setState(s => ({ chats: s.chats.map(c => c.id === chat ? { ...c, title } : c) }))
    return chat
  }
  window.put = (chat, items) => window.__ensemble.setState(s => ({ items: { ...s.items, [chat + ':' + lead]: items } }))
  window.pair = (chat, text, streaming, n = 0) => [
    { id: 'q' + n + '-' + chat, ts: Date.now() - 60000, kind: 'user', text: 'What did the team spend each month this year?' },
    { id: 'a' + n + '-' + chat, ts: Date.now() - 50000, kind: 'assistant', text, ...(streaming ? { streaming: true } : {}) },
  ]
  window.pane = () => document.querySelector('[data-end]')?.parentElement?.parentElement
  window.drawn = () => [...pane().querySelectorAll('[data-b]')]
  window.rowOf = (id) => drawn().find(e => e.dataset.items.split(' ').includes(id))
  window.seen = (el) => { if (!el) return false; const r = el.getBoundingClientRect(), p = pane().getBoundingClientRect(); return r.height > 0 && r.bottom > p.top + 4 && r.top < p.bottom - 4 }
  window.where = () => { const p = pane(); return 'rows drawn ' + drawn().length + ', scroll ' + Math.round(p.scrollTop) + ', content ' + p.scrollHeight + '/' + p.clientHeight }
  window.verdict = (name, ok, more = '') => (ok ? 'PASS ' : 'FAIL ') + name + ' | ' + where() + (more ? ' | ' + more : '')
  // The question above a reply must be on screen whenever the whole chat fits.
  window.rows1 = (name, chat) => { const p = pane(), q = rowOf('q0-' + chat), fits = p.scrollHeight <= p.clientHeight + 1; return verdict(name, fits ? seen(q) : true, (fits ? 'fits' : 'scrolls') + ', question ' + (seen(q) ? 'on screen' : q ? 'drawn, out of view' : 'NOT DRAWN')) }
`

const steps = [
  { size: [1280, 1500], theme: 'light', wait: 2500, js: "localStorage.setItem('ensemble-perf', '1'); setTimeout(() => location.reload(), 50)" },
  { wait: 800, js: setup },
]
const step = (js, o = {}) => steps.push({ js, wait: 100, ...o })
const shot = (file) => steps.push({ wait: 500, shot: file + '.png' })

// 1. A reply arrives in a chat that is already open.
step(`window.A = await fresh('Spend this year'); await st().openChat(A); await sl(400); put(A, pair(A, REPLY)); await sl(900); return rows1('reply arrives, tall window', A)`)
shot('reply-tall')
// 2. A chat opened with its rows already there (history, a restart).
step(`window.B = await fresh('Opened from history'); put(B, pair(B, REPLY)); await st().openChat(B); await sl(900); return rows1('opened from history, tall window', B)`)
// 3. Away and back.
step(`await st().openChat(A); await sl(700); return rows1('switched back', A)`)
// Side by side, where the chat is drawn in a narrow column of its own.
step(`st().setView('team'); await sl(1200); const out = rows1('side by side', A); return out + ' | columns ' + document.querySelectorAll('[data-end]').length`)
shot('side-by-side')
step(`st().setView('chat'); await sl(700); return rows1('back to the chat', A)`)
// 4. Short and narrow windows.
step(`window.C = await fresh('Short window'); await st().openChat(C); await sl(400); put(C, pair(C, REPLY)); await sl(900); return rows1('reply arrives, short window', C)`, { size: [1280, 1060] })
shot('reply-short')
step(`await sl(900); return rows1('resized taller', C)`, { size: [1280, 1500] })
step(`await sl(900); return rows1('resized narrow', C)`, { size: [620, 1500] })
step(`await sl(900); return rows1('resized very short', C)`, { size: [1280, 640] })
step(`window.D = await fresh('Narrow window'); await st().openChat(D); await sl(400); put(D, pair(D, REPLY)); await sl(900); return rows1('reply arrives, narrow window', D)`, { size: [620, 1500] })
// 5. A reply still being written.
step(`
  window.S = await fresh('Still writing'); await st().openChat(S); await sl(400)
  const bad = []
  for (let n = 200; n < REPLY.length; n += 300) { put(S, pair(S, REPLY.slice(0, n), true)); await frames2(); await sl(60); const p = pane(); if (p.scrollHeight <= p.clientHeight + 1 && !seen(rowOf('q0-' + S))) bad.push(n) }
  put(S, pair(S, REPLY)); await sl(900)
  return rows1('reply finished after streaming', S) + ' | missing while writing at ' + (bad.length ? bad.join(',') : 'no point')`, { size: [1280, 1500] })
shot('streamed')
// 6. A long chat: only near rows drawn, ends at the latest, keeps its place, and jumps back.
step(`
  window.L = await fresh('A long chat')
  const many = []
  for (let i = 0; i < 500; i++) many.push({ id: 'q' + i + '-' + L, ts: 1000 + i, kind: 'user', text: 'Question ' + i }, { id: 'a' + i + '-' + L, ts: 1000 + i, kind: 'assistant', text: ('Answer ' + i + ' with a few lines.\\n\\n').repeat(1 + (i % 4)) })
  put(L, many); await st().openChat(L); await sl(1200)
  const p = pane()
  return verdict('long chat opens at the end', p.scrollHeight - p.scrollTop - p.clientHeight < 3 && seen(rowOf('a499-' + L)) && drawn().length < 120)`, { size: [1280, 900] })
step(`
  const p = pane(); p.scrollTop = Math.round(p.scrollHeight / 2); await sl(700)
  const row = drawn().find(seen), key = row.dataset.b, at = row.getBoundingClientRect().top
  put(L, [...st().items[L + ':' + lead], { id: 'late-' + L, ts: Date.now(), kind: 'assistant', text: 'One more.' }]); await sl(700)
  const now = drawn().find(e => e.dataset.b === key), moved = now ? Math.round(now.getBoundingClientRect().top - at) : null
  return verdict('long chat keeps its place when a row arrives', moved !== null && Math.abs(moved) <= 3 && !!document.querySelector('[aria-label="Jump to latest"]'), 'moved ' + moved + ' px')`)
step(`
  pane().scrollTop = 0; await sl(900)
  return verdict('long chat scrolled to the very start', seen(rowOf('q0-' + L)))`)
step(`
  document.querySelector('[aria-label="Jump to latest"]').click(); await sl(1500)
  const p = pane()
  return verdict('jump to latest', p.scrollHeight - p.scrollTop - p.clientHeight < 3 && seen(rowOf('late-' + L)) && !document.querySelector('[aria-label="Jump to latest"]'))`)
// Away from a long chat that is scrolled up, to a short one.
step(`pane().scrollTop = 300; await sl(600); await st().openChat(A); await sl(900); return rows1('from a scrolled-up long chat to a short one', A)`, { size: [1280, 1500] })
shot('from-long')
// What drawing the long chat costs: counts are exact, milliseconds are only a hint on a busy PC.
step(`
  const perf = window.__ensemblePerf, runs = []
  for (let i = 0; i < 4; i++) {
    await st().openChat(A); await sl(500)
    perf.renders = {}; perf.times = {}
    await st().openChat(L); await sl(900)
    const sum = k => Math.round((perf.times[k] || []).reduce((a, b) => a + b, 0) * 10) / 10
    runs.push('Transcript ' + perf.renders.Transcript + ', Row ' + perf.renders.Row + ', span ' + sum('T.span') + ' ms, measure ' + sum('T.measure') + ' ms')
  }
  return 'cost of opening the long chat: ' + runs.join(' / ')`)

const file = path.join(dir, 'steps.json')
fs.writeFileSync(file, JSON.stringify(steps))
const log = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', 'row82', '-Script', file, '-Fresh', '-TimeoutSec', '150', ...(process.argv.includes('--no-build') ? ['-NoBuild'] : [])], { encoding: 'utf8', windowsHide: true })
console.log(log)
fs.writeFileSync(path.join(dir, 'log.txt'), log)
const failed = (log.match(/^\[script\] FAIL/gm) || []).length
const passed = (log.match(/^\[script\] PASS/gm) || []).length
console.log(`first-row: ${passed} passed, ${failed} failed`)
if (failed || passed < 14 || /script error|TIMED OUT|BUILD FAILED|renderer gone/i.test(log)) process.exitCode = 1
