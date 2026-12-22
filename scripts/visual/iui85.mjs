// Live answers in the scripted demo: node scripts/visual/iui85.mjs [look|stream|acts] [--out=before] [--no-build] [--only=re]
// The replies are invented (iui85-replies.mjs) and given to the window only. No account, provider or page is used.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { REPLIES } from './iui85-replies.mjs'

// acts: what a person can do with a block, and what then stands in the message box.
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
  // Out of the welcome screens first: they name folders of this computer, which must not be in a picture.
  window.welcome = () => !st().accounts.length || /Start with one real task|Choose a project folder/.test(document.body.textContent)
  for (let i = 0; i < 24 && welcome(); i++) {
    const next = [...document.querySelectorAll('button')].find(el => /^(Start with an empty chat|Continue)/.test(el.textContent.trim()) && !el.disabled)
    if (next) next.click()
    await sl(600)
  }
  if (welcome()) throw Error('Still on the welcome screen')
  window.REPLIES = ${JSON.stringify(REPLIES)}
  window.Q = { offsite: 'Where should the twelve of us go for the offsite in May?' }
  // One reply on its own in a chat of its own, as the engine would hand it over.
  window.show = async (id, text = REPLIES[id], streaming) => {
    if (welcome()) throw Error('Welcome screen in the way')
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
  window.tidy = () => { const p = pane(); if (p) p.scrollTop = 0; const wide = [...document.querySelectorAll('.iui')].filter(e => e.scrollWidth > e.clientWidth + 8).map(e => (e.getAttribute('aria-label') || '?') + ' ' + e.scrollWidth + '/' + e.clientWidth).join(); return document.querySelectorAll('.iui').length + ' blocks, pane ' + p?.clientWidth + 'x' + p?.scrollHeight + (wide ? ' SIDEWAYS ' + wide : '') }
  window.low = () => { const p = pane(); p.scrollTop = p.scrollHeight; return p.scrollTop }
  window.near = (el) => { const p = pane(); p.scrollTop += el.getBoundingClientRect().top - 130 }
  window.draft = () => document.querySelector('textarea[placeholder*="Ask"], [contenteditable=true]')
  window.said = () => { const d = draft(); return d ? (d.value ?? d.textContent) : 'no message box' }
  window.count = () => (st().items[chat + ':' + lead] || []).length
  window.sheet = (re) => [...document.querySelectorAll('.iui-sheet')].find(e => re.test(e.getAttribute('aria-label') || ''))
  window.key = (el, k) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) }
  window.fill = (el, v) => { Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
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
    // The rest of a reply that is taller than the window.
    if (/^(offsite|charts|charts2|quiet|calc)$/.test(id)) {
      shot(`await show('${id}'); return low()`, `${id}-wide-light-end`, { size: WIDE, theme: 'light' })
      shot(`await show('${id}'); return low()`, `${id}-narrow-dark-end`, { size: NARROW, theme: 'dark' })
    }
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
if (mode === 'acts') {
  const W = { size: [1280, 1500], theme: 'light' }
  shot(`await show('offsite'); const before = count(); const s = sheet(/^Cost per/); const svg = s.querySelector('svg[role=img]'); const at = [...svg.querySelectorAll('text')].find(t => t.textContent === 'Lisbon').getBoundingClientRect(); const o = { bubbles: true, clientX: at.left + at.width / 2, clientY: at.top - 60, pointerId: 1 }; svg.dispatchEvent(new PointerEvent('pointermove', o)); svg.dispatchEvent(new PointerEvent('pointerdown', o)); svg.dispatchEvent(new MouseEvent('click', o)); await sl(250); btn(/^Ask about/, s).click(); await sl(500); return 'draft: ' + said() + ' | messages before and after ' + before + '/' + count()`, 'act-ask-about-a-bar', W)
  shot(`await show('offsite'); const s = sheet(/^Three places/); const names = () => [...s.querySelectorAll('[data-opt^=h]')].map(e => e.firstChild.textContent).join(' > '); const was = names(); const w = [...s.querySelectorAll('[role=slider]')]; key(w[0], 'Home'); await sl(60); for (let i = 0; i < 2; i++) { key(w[2], 'ArrowRight'); await sl(20) } const moving = document.getAnimations().filter(a => a.effect?.target?.dataset?.opt).length; await sl(600); near(s); return 'still wanted ' + matchMedia('(prefers-reduced-motion: reduce)').matches + ', parts sliding ' + moving + ' | ' + was + ' then ' + names() + ' | ' + w.map(e => e.getAttribute('aria-valuetext')).join(', ')`, 'act-priorities', W)
  shot(`const s = sheet(/^Three places/); const before = count(); btn(/^Ask with my/, s).click(); await sl(400); return 'draft: ' + said() + ' | messages ' + before + '/' + count()`, 'act-priorities-asked', W)
  shot(`await show('offsite'); const s = () => sheet(/^Before I ask/); const f = s().querySelectorAll('input,textarea'); fill(f[0], '2027-05-11'); fill(f[1], '4'); btn(/^Shared twins/, s()).click(); fill(s().querySelector('textarea'), 'Two of us are vegetarian'); await sl(500); const c = chat; const ch = (await ensemble.createChat({ cwd: null })).id; await st().openChat(ch); await sl(400); await st().openChat(c); window.chat = c; await sl(500); low(); return 'after leaving and coming back: ' + [...s().querySelectorAll('input,textarea')].map(e => e.value).join(' | ') + ' | chosen ' + s().querySelector('[role=radio][aria-checked=true]')?.textContent + ' | on disk ' + /vegetarian/.test(localStorage.getItem('ensemble.iui') || '')`, 'act-form-kept', W)
  shot(`const keep = st().items[chat + ':' + lead]; const s = () => sheet(/^Before I ask/); btn(/^Send answers/, s()).click(); await sl(900); near(s()); window.sentText = (st().items[chat + ':' + lead] || []).filter(i => i.kind === 'user').map(i => i.text).pop(); return 'sent: ' + sentText`, 'act-form-sent', W)
  shot(`const s = () => sheet(/^Before I ask/); btn(/^Change answers/, s()).click(); await sl(200); btn(/^A mix/, s()).click(); await sl(250); near(s()); return 'button: ' + !!btn(/^Send the change/, s())`, 'act-form-changing', W)
  shot(`const s = () => sheet(/^Before I ask/); btn(/^Send the change/, s()).click(); await sl(900); near(s()); return 'sent: ' + (st().items[chat + ':' + lead] || []).filter(i => i.kind === 'user').map(i => i.text).pop()`, 'act-form-changed', W)
  shot(`await show('offsite'); let blob; navigator.clipboard.write = async (items) => { blob = await items[0].getType('image/png') }; const open = btn(/^Copy or save Cost/); open.focus(); open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sl(300); return 'menu: ' + [...document.querySelectorAll('[role=menuitem]')].map(e => e.textContent).join(', ')`, 'act-menu', W)
  shot(`await show('offsite'); const s = sheet(/^Cost per/); const g = s.querySelector('[aria-roledescription=chart]'); const foot = () => btn(/^Ask about/, s)?.textContent || 'nothing picked'; for (const k of ['ArrowRight', 'ArrowRight', 'Enter']) { key(g, k); await sl(120) } const on = foot(); key(g, 'Escape'); await sl(120); const off = foot(); for (const k of ['End', 'Enter']) { key(g, k); await sl(120) } return on + ' | after Escape: ' + off + ' | End, Enter: ' + foot() + ' | said to a screen reader: ' + g.getAttribute('aria-label').slice(0, 160)`, 'act-keyboard', W)
  // A mini app that tries the ways out. The address is this computer's own, and nothing listens there.
  const ways = [
    ['network', "'OPEN ' + (await fetch('http://127.0.0.1:9/')).status"],
    ['the app around it', "'OPEN ' + parent.document.title"],
    ['storage', "(localStorage.setItem('a', 'b'), 'OPEN')"],
    ['the app bridge', "'OPEN ' + typeof parent.ensemble.createChat"],
    ['WebRTC', "typeof RTCPeerConnection === 'undefined' ? 'removed' : 'OPEN'"],
    ['Node', "typeof require === 'undefined' ? 'absent' : 'OPEN'"],
    ['a new window', "open('about:blank') ? 'OPEN' : 'blocked'"],
  ]
  const tries = `<pre id="o"></pre><script>(async () => { const r = []; ${ways.map(([n, js]) => `try { r.push('${n}: ' + (${js})) } catch (e) { r.push('${n}: blocked, ' + e.name) }`).join('; ')}; document.getElementById('o').textContent = r.join('\\n'); ensemble.propose(r.join('; ')) })()</script>`
  const boxed = 'It tries to get out:\n\n```app title="Locked box" height=220\n' + tries + '\n```'
  shot(`await show('box', ${JSON.stringify(boxed)}); await sl(1800); return 'messages ' + count() + ' | ' + [...document.querySelectorAll('.md *')].filter(e => !e.children.length && /network:/.test(e.textContent)).map(e => e.textContent).join('')`, 'act-locked-box', W)
  shot(`await show('quiet'); const p = pane(); const out = [...p.querySelectorAll('*')].filter(e => !e.children.length && /Show me the numbers/.test(e.textContent)).map(e => { let o = []; for (let x = e; x && x !== p; x = x.parentElement) { const c = getComputedStyle(x); if (c.opacity !== '1' || c.visibility !== 'visible' || c.animationName !== 'none') o.push(x.className.toString().slice(0, 60) + ' opacity ' + c.opacity + ' ' + c.animationName) } return Math.round(e.getBoundingClientRect().top) + ' ' + o.join(' < ') }); return 'question: ' + (out.join(' || ') || 'not in the page')`, 'act-question-probe', W)
  for (const [re, file] of [['^Copy or save Cost', 'act-picture-chart'], ['^Copy or save Three', 'act-picture-compare']])
    shot(`await show('offsite'); let blob; navigator.clipboard.write = async (items) => { blob = await items[0].getType('image/png') }; const open = btn(/${re}/); open.focus(); open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sl(300); [...document.querySelectorAll('[role=menuitem]')].find(e => /Copy as a picture/.test(e.textContent)).click(); for (let i = 0; i < 40 && !blob; i++) await sl(150); if (!blob) return 'NO PICTURE'; const img = new Image(); img.src = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob) }); await img.decode(); img.style.cssText = 'position:fixed;inset:0;margin:auto;max-width:92%;z-index:9999;box-shadow:0 0 0 2000px #888'; img.id = 'pic'; document.body.append(img); return 'picture ' + img.naturalWidth + 'x' + img.naturalHeight + ', ' + blob.size + ' bytes'`, file, W), act("document.getElementById('pic')?.remove()")
}
const file = path.join(dir, `steps-${name}.json`)
fs.writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Fresh', '-TimeoutSec', '170', ...(process.argv.includes('--still') ? ['-ReducedMotion'] : []), ...(process.argv.includes('--no-build') ? ['-NoBuild'] : [])], { encoding: 'utf8', windowsHide: true })
console.log(out)
if (/error|TIMED OUT|FAILED/i.test(out.replace(/stderr/g, ''))) process.exitCode = 1
