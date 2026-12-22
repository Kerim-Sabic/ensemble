// Live answers in the scripted demo: node scripts/visual/iui85.mjs [look|stream|acts] [--out=before] [--no-build] [--only=re]
// The replies are invented (iui85-replies.mjs) and given to the window only. No account, provider or page is used.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { REPLIES } from './iui85-replies.mjs'

const mode = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'look'
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const only = arg('only')
const dir = path.resolve('.shots/iui85', arg('out') || mode)
fs.mkdirSync(dir, { recursive: true })
const name = 'iui85' + (arg('name') || '')

const setup = `
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  if (!st().env.demo) throw Error('Demo only')
  for (let i = 0; i < 8; i++) {
    const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
    if (!first) break
    first.click(); await sl(500)
  }
  window.REPLIES = ${JSON.stringify(REPLIES)}
  window.Q = { offsite: 'Where should the twelve of us go for the offsite in May?' }
  // One reply on its own in a chat of its own, as the engine would hand it over.
  window.show = async (id, text = REPLIES[id], streaming) => {
    window.chat = (await ensemble.createChat({ cwd: null })).id
    await st().openChat(chat); await sl(250)
    window.lead = st().accounts[0].id
    put(id, text, streaming)
    await sl(500)
    return tidy()
  }
  window.put = (id, text, streaming) => window.__ensemble.setState(s => ({
    chats: s.chats.map(c => c.id === chat ? { ...c, title: 'Offsite in May' } : c),
    items: { ...s.items, [chat + ':' + lead]: [{ id: 'q-' + chat, ts: Date.now() - 60000, kind: 'user', text: Q[id] || 'Show me the numbers' }, { id: 'a-' + chat, ts: Date.now() - 50000, kind: 'assistant', text, ...(streaming ? { streaming: true } : {}) }] },
  }))
  window.pane = () => { let e = document.querySelector('.md'); while (e && !/(auto|scroll)/.test(getComputedStyle(e).overflowY)) e = e.parentElement; return e }
  window.tidy = () => { const p = pane(); if (p) p.scrollTop = 0; const wide = [...document.querySelectorAll('.iui')].filter(e => e.scrollWidth > e.clientWidth + 2).length; return document.querySelectorAll('.iui').length + ' blocks, pane ' + p?.clientWidth + 'x' + p?.scrollHeight + (wide ? ' SIDEWAYS ' + wide : '') }
  window.btn = (re, root = document) => [...root.querySelectorAll('button')].find(b => re.test((b.getAttribute('aria-label') || b.textContent).trim()) && !b.disabled)
`
const steps = [{ size: [1280, 1500], theme: 'light', wait: 1300 }, { js: setup }]
const act = (js, o = {}) => steps.push({ js, ...o })
const shot = (js, file, o = {}) => (!only || new RegExp(only).test(file) ? steps.push({ js, wait: 500, shot: file + '.png', ...o }) : 0)
const WIDE = [1280, 1500]
const NARROW = [560, 1500]

if (mode === 'look') {
  for (const id of Object.keys(REPLIES)) {
    shot(`return await show('${id}')`, `${id}-wide-light`, { size: WIDE, theme: 'light' })
    shot(`return await show('${id}')`, `${id}-wide-dark`, { size: WIDE, theme: 'dark' })
    shot(`return await show('${id}')`, `${id}-narrow-light`, { size: NARROW, theme: 'light' })
    if (id === 'offsite') shot(`return await show('${id}')`, `${id}-narrow-dark`, { size: NARROW, theme: 'dark' })
  }
} else if (mode === 'stream') {
  // The same reply caught part of the way through, then finished; and how much the block moved while it was written.
  const at = (id, share) => `const full = REPLIES['${id}']; const n = Math.round(full.length * ${share}); return await show('${id}', full.slice(0, n), true)`
  for (const [id, share] of [['offsite', 0.1], ['offsite', 0.2], ['offsite', 0.32], ['offsite', 0.5], ['offsite', 0.9]]) shot(at(id, share), `${id}-at-${Math.round(share * 100)}`, { size: [1280, 1000], theme: 'light' })
  act(`
    const full = REPLIES.offsite; await show('offsite', full.slice(0, 40), true)
    const seen = []; let last = new Map(); let shrank = 0, flashes = 0
    for (let n = 40; n < full.length; n += 150) {
      put('offsite', full.slice(0, n), true)
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      const now = [...document.querySelectorAll('.iui')].map(e => Math.round(e.getBoundingClientRect().height))
      now.forEach((h, i) => { const was = last.get(i); if (was && h < was - 1) { shrank += was - h } last.set(i, h) })
      seen.push(now.join('/'))
    }
    const before = [...document.querySelectorAll('.iui')].map(e => Math.round(e.getBoundingClientRect().height))
    put('offsite', full, false); await sl(400)
    const after = [...document.querySelectorAll('.iui')].map(e => Math.round(e.getBoundingClientRect().height))
    return 'heights along the way ' + [...new Set(seen)].filter((_, i, a) => i % Math.ceil(a.length / 24) === 0).join(' ') + ' | px lost ' + shrank + ' | last ' + before + ' finished ' + after`)
}
const file = path.join(dir, `steps-${name}.json`)
fs.writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Fresh', '-TimeoutSec', '170', ...(process.argv.includes('--no-build') ? ['-NoBuild'] : [])], { encoding: 'utf8', windowsHide: true })
console.log(out)
if (/error|TIMED OUT|FAILED/i.test(out.replace(/stderr/g, ''))) process.exitCode = 1
