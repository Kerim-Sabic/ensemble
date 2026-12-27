// The first start in the demo, walked as a person would, timed and counted: presses, words, seconds.
//   node scripts/visual/first100.mjs [found] [new] [wrong] [looks] [trouble] [folder] [keys] [--nobuild]
// Pictures go to .shots/first100/. Nothing is signed in to and nothing is sent.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'first100')
fs.mkdirSync(out, { recursive: true })
const PRE = `window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__n = (t) => (t || '').trim().split(/\\s+/).filter(Boolean).length;
window.__S = () => window.__ensemble.getState();
window.__on = () => document.querySelector('.first');
window.__b = (re, all) => [...(__on() || document).querySelectorAll('button')].filter(b => (all || b.offsetParent) && re.test((b.getAttribute('aria-label') || b.innerText).trim()))[0];
window.__type = (t) => { const e = document.querySelector('.first textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(e, t); e.dispatchEvent(new Event('input', { bubbles: true })) };
window.__until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const r = f(); if (r) return r; await __sl(50) } return null };
window.__say = () => { const e = __on(); return e ? '[' + __n(e.innerText) + ' words, ' + e.querySelectorAll('button,input,textarea').length + ' controls] ' + e.innerText.replace(/\\s+/g, ' ') : 'no first screen: ' + (document.querySelector('main') || document.body).innerText.replace(/\\s+/g, ' ').slice(0, 900) };
window.__done = async (since) => { const s = () => __S(); const work = () => Object.values(s().agents).some(a => a.chatId === s().chatId && a.phase !== 'idle' && a.phase !== 'error'); const r = await __until(() => s().chatId && s().results[s().chatId], 20000); const seen = Date.now() - since; await __until(() => !work(), 20000); return 'page on screen after ' + (seen / 1000).toFixed(1) + ' s, finished after ' + ((Date.now() - since) / 1000).toFixed(1) + ' s, file ' + (r && r.shown ? r.shown.map(x => x.title).join() : r) };
return __say()`
const start = (w, h) => [{ size: [w, h], theme: 'light', wait: 2400 }, { js: PRE, wait: 200 }]
const shot = (n, theme = 'light') => ({ theme, wait: 500, shot: n + '.png' })
const EX = "document.querySelectorAll('.first-sample')[0].click(); await __sl(150);"

const walks = {
  found: { env: {}, steps: [...start(1440, 900), shot('found-1-ask'), shot('found-1-ask-dark', 'dark'), { theme: 'light', wait: 100 },
    { js: EX + "const d = document.activeElement; const a = 'focus ' + d.tagName; window.__t = Date.now(); __b(/^Make it/).click(); await __sl(250); const say = __say(); const e = await __until(() => !__on(), 20000); return a + ' | ' + say + ' | chat after ' + (Date.now() - __t) + ' ms'", wait: 100 },
    { js: 'return await __done(__t)', wait: 1200 }, shot('found-2-result'), shot('found-2-result-dark', 'dark'), { theme: 'light', wait: 100 },
    { js: "const l = document.querySelector('[data-your-turn]'); return 'line: ' + (l && l.innerText) + ' | text of the chat: ' + (document.querySelector('main') || document.body).innerText.replace(/\\s+/g, ' ').slice(0, 1200)", wait: 100 },
    { js: "window.__t = Date.now(); const ed = document.querySelector('.composer textarea, [data-composer] textarea, main textarea, [contenteditable=true]'); const r = __S().results[__S().chatId].shown[0]; await __S().send('One change to ' + r.title, undefined, undefined, { marks: { shownId: r.id, title: r.title, target: r.path || r.full, full: r.full, view: { w: 1280, h: 800 }, marks: [{ n: 1, text: '', words: { from: 'The heating does not work', to: 'No heating for two weeks' }, at: { selector: 'main > h1', tag: 'h1', name: 'Heading', text: 'The heating does not work', html: '<h1>The heating does not work</h1>', box: { x: 0, y: 0, w: 10, h: 10 }, trail: 'main', styles: {} } }] } }); await __sl(600); await __until(() => !Object.values(__S().agents).some(a => a.chatId === __S().chatId && a.phase !== 'idle' && a.phase !== 'error'), 40000); await __sl(900); const l = document.querySelector('[data-your-turn]'); return 'changed after ' + (Date.now() - __t) + ' ms, line: ' + (l && l.innerText) + ' | ' + Object.entries(__S().items).filter(([k]) => k.startsWith(__S().chatId)).map(([, v]) => v.map(i => i.kind + (i.status ? ':' + i.status : '')).join()).join(' // ') + ' | shown ' + __S().results[__S().chatId].shown.map(x => x.title + ' v' + x.version)", wait: 500 }, shot('found-3-changed'),
    { js: "const b = document.querySelector('.your-turn-act'); if (b) b.click(); await __sl(2500); return 'team: ' + __S().accounts.map(a => a.name).join() + ' | line ' + !!document.querySelector('[data-your-turn]')", wait: 100 }] },
  new: { env: { ENSEMBLE_DEMO_NEWUSER: '1' }, steps: [...start(1440, 900), shot('new-1-ask'),
    { js: "__type('Plan simple dinners for my family this week'); await __sl(150); window.__t = Date.now(); __b(/^Make it/).click(); await __sl(500); return __say() + ' | focus ' + document.activeElement.textContent", wait: 100 }, shot('new-2-who'),
    { js: "window.__t = Date.now(); const b = __b(/^Sign in with Claude/); const n = b.innerText; b.click(); await __sl(900); return 'pressed ' + n.replace(/\\s+/g, ' ') + ' | ' + __say()", wait: 100 }, shot('new-3-signin'),
    { js: "await __until(() => /browser/.test(__on()?.innerText || ''), 15000); const say = __say(); await __until(() => !__on(), 30000); return say + ' | through after ' + (Date.now() - __t) + ' ms'", wait: 100 },
    { js: 'return await __done(__t)', wait: 1200 }, shot('new-4-result')] },
  wrong: { env: { ENSEMBLE_DEMO_NEWUSER: '1' }, steps: [...start(1040, 700), shot('wrong-1-ask'),
    { js: "__type('Plan five simple dinners for this week'); await __sl(150); __b(/^Make it/).click(); await __sl(400); __b(/^Sign in with Claude/).click(); await __until(() => /browser/.test(__on().innerText), 15000); await __sl(200); const c = __b(/^(Choose another one|Cancel|Stop)/); const n = c && c.innerText; if (c) c.click(); await __sl(500); const say = __say(); const d = __b(/^Choose another one/); if (d) d.click(); await __sl(500); return 'broken off with ' + n + ' | ' + say + ' | then ' + __say().slice(0, 60) + ' team: ' + __S().accounts.map(a => a.name).join();", wait: 100 }, shot('wrong-2-broken'),
    { js: "const b = __b(/example/i); b.click(); await __sl(300); return 'example | ' + __say()", wait: 5000 }, shot('wrong-3-example'), shot('wrong-3-example-dark', 'dark'), { theme: 'light', wait: 100 },
    { js: "const l = document.querySelectorAll('.first-line')[2]; l.click(); await __sl(200); const f = document.querySelector('.first-field'); const was = f.value; Object.getOwnPropertyDescriptor(f.constructor.prototype, 'value').set.call(f, 'Mine now'); f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await __sl(300); return 'was ' + was + ' | ' + __say()", wait: 100 },
    { js: "__b(/^Now with my own/).click(); await __sl(600); return __say()", wait: 100 }] },
}
walks.looks = { env: {}, steps: [1040, 1440, 1920].flatMap((w) => [{ size: [w, w === 1040 ? 700 : w === 1440 ? 900 : 1080], theme: 'light', wait: 700 }, ...(w === 1040 ? [{ js: PRE, wait: 100 }] : []),
  { js: "const e = __on(); const s = e.scrollHeight - e.clientHeight; const wide = [...e.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > innerWidth + 1).length; return innerWidth + ' scroll ' + s + ' over the edge ' + wide", wait: 100 }, shot('look-' + w), shot('look-' + w + '-dark', 'dark')]) }
walks.looks.steps.push({ size: [1440, 900], theme: 'light', wait: 300 }, { js: "document.querySelectorAll('.first-link').forEach(b => /Use another/.test(b.innerText) && b.click()); await __sl(300); return __say()", wait: 100 }, shot('look-choose'),
  { js: "window.__pickFolder(__S().env.home); await __sl(300); return 'refused: ' + document.querySelector('.first-alert')?.innerText", wait: 100 }, shot('look-folder'),
  { js: "const e = __on(); return 'names: ' + [...e.querySelectorAll('button,textarea,input')].map(x => x.tagName.toLowerCase() + ':' + (x.getAttribute('aria-label') || (x.labels && x.labels[0] && x.labels[0].innerText) || x.innerText || (x.getAttribute('aria-labelledby') && document.getElementById(x.getAttribute('aria-labelledby')).innerText) || '???').replace(/\\s+/g, ' ')).join(' / ')", wait: 100 },
  { js: "__b(/^Start with an empty chat$/).click(); const t = Date.now(); await __until(() => !__on(), 20000); return 'empty chat after ' + (Date.now() - t) + ' ms, team ' + __S().accounts.map(a => a.name).join() + ' | ' + __say()", wait: 300 })

// What can go wrong before the work begins. The sentence is kept every time.
const kept = "' | kept: ' + document.querySelector('.first textarea')?.value"
walks.trouble = { env: {}, steps: [...start(1440, 900),
  { js: "window.__offline = true; __type('Plan seven dinners for two people'); await __sl(150); __b(/^Make it/).click(); await __sl(300); const t = document.querySelector('.first-alert')?.innerText; window.__offline = false; return 'no network: ' + t + " + kept, wait: 100 }, shot('trouble-offline'),
  { js: "const st = window.__ensemble; const full = () => { const s = st.getState(); const l = Object.entries(s.usage).filter(([, u]) => u && u.supply?.state !== 'out'); if (l.length) st.setState({ usage: { ...s.usage, ...Object.fromEntries(l.map(([k, u]) => [k, { ...u, supply: { state: 'out', until: Date.now() + 3 * 3600000 } }])) } }) }; window.__off = st.subscribe(full); __b(/^Make it/).click(); await __sl(250); await __until(() => document.querySelector('.first-alert'), 15000); return 'used up: ' + document.querySelector('.first-alert')?.innerText + " + kept, wait: 100 }, shot('trouble-empty'),
  { js: "window.__off(); __b(/^Use another account/).click(); await __sl(200); const r = [...document.querySelectorAll('.first-others input')]; r.at(-1).click(); await __sl(200); return 'other: ' + document.querySelector('.first-who').innerText", wait: 100 },
  { js: "__b(/^Make it/).click(); const e = await __until(() => !__on(), 25000); return 'goes on: ' + (e ? 'chat with ' : 'still here ' + document.querySelector('.first-alert')?.innerText) + __S().accounts.map(a => a.name).join() + ' lead ' + __S().settings.leadId", wait: 300 }] }
walks.folder = { env: {}, blocked: true, steps: [...start(1440, 900),
  { js: "__type('Plan seven dinners for two people'); await __sl(150); __b(/^Make it/).click(); await __until(() => document.querySelector('.first-alert'), 15000); return 'no folder: ' + document.querySelector('.first-alert')?.innerText + " + kept, wait: 100 }, shot('trouble-folder'),
  { js: "window.__pickFolder(__S().env.home + '/ensemble-first100-none'); await __sl(300); return 'chosen: ' + document.querySelector('.first-go').innerText + ' | alert ' + !!document.querySelector('.first-alert')", wait: 100 }] }

// The sentence outlives a window that is closed in the middle, and Enter is enough.
walks.keys = { env: {}, steps: [...start(1040, 700),
  { js: "__type('Make an invitation to my party'); await __sl(200); location.reload(); return 'loaded again'", wait: 3500 }, { js: PRE, wait: 100 },
  { js: "const e = document.querySelector('.first textarea'); const behind = !document.querySelector('[inert]'); const had = e.value + ' | focus ' + (document.activeElement === e); e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })); await __sl(200); const stays = !!__on() && !__b(/^Starting/); e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); const gone = await __until(() => !__on(), 20000); return 'after closing: ' + had + ' | Shift+Enter stays ' + stays + ' | Enter starts ' + gone + ' | behind it could be reached: ' + behind", wait: 200 }] }

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const go = (name) => new Promise((done) => {
  const { env, steps, blocked } = walks[name]
  const data = path.join(os.tmpdir(), 'ensemble-demo-First100' + name)
  // A file where the usual folder would go: it cannot be made.
  if (blocked) { fs.rmSync(data, { recursive: true, force: true }); fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'Documents'), '') }
  const file = path.join(out, `${name}.json`)
  fs.writeFileSync(file, JSON.stringify(steps, null, 1))
  const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts/shoot-own.ps1'), '-Name', 'First100' + name, '-Script', file, ...(blocked ? [] : ['-Fresh']), '-TimeoutSec', '120', '-NoBuild'], { cwd: root, env: { ...process.env, ...env } })
  let all = ''
  p.stdout.on('data', (d) => (all += d)); p.stderr.on('data', (d) => (all += d))
  p.on('close', () => { console.log(`== ${name}\n` + all.split(/\r?\n/).filter((l) => /\[script|BUILD|error|TIMED/i.test(l)).join('\n')); done() })
})
const list = only.length ? only : Object.keys(walks)
// One build, then every walk beside the others with data of its own.
if (!process.argv.includes('--nobuild')) {
  const b = spawn(process.execPath, [path.join(root, 'node_modules/electron-vite/bin/electron-vite.js'), 'build', '--outDir', path.join(out, 'out')], { cwd: root })
  let log = ''
  b.stdout.on('data', (d) => (log += d)); b.stderr.on('data', (d) => (log += d))
  if (await new Promise((r) => b.on('close', r))) { console.log(log.slice(-3000)); process.exit(1) }
}
for (const n of list) { const to = path.join(root, '.shots', 'First100' + n); fs.mkdirSync(to, { recursive: true }); fs.rmSync(path.join(to, 'out'), { recursive: true, force: true }); fs.cpSync(path.join(out, 'out'), path.join(to, 'out'), { recursive: true }) }
await Promise.all(list.map((n) => go(n)))
console.log(out)
