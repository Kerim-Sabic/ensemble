// The search for everything in a real window (demo, made-up data): from the key to the drawn list for every letter of
// the twenty building searches, how even the frames are while somebody types, where a hit opens, and pictures.
//   node scripts/visual/find10.mjs <empty folder to work in> <folder for pictures>
// Needs a build in .shots/Duo (electron-vite build --outDir .shots/Duo/out) with build/, resources/ and package.json.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const [dir, shots] = process.argv.slice(2).map((x) => path.resolve(x))
if (!shots || (fs.existsSync(dir) && fs.readdirSync(dir).length)) throw new Error('Give a folder that is empty or not there yet, and a folder for the pictures.')
fs.mkdirSync(shots, { recursive: true })
const roll = (from, to) => execFileSync(process.execPath, [path.join(root, 'node_modules/rolldown/bin/cli.mjs'), from, '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--file', to], { cwd: root, stdio: 'ignore' })
roll('scripts/find10/seed.ts', 'out/test/find10-seed.mjs')
roll('scripts/find10/searches.ts', 'out/test/find10-searches.mjs')
console.log(execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(root, 'out/test/find10-seed.mjs'), dir], { cwd: root, encoding: 'utf8' }).slice(0, 90))
const { build } = await import(`file://${path.join(root, 'out/test/find10-searches.mjs').replace(/\\/g, '/')}`)

const START = `for (let i = 0; i < 10; i++) { if (window.__ensemble.getState().settings.onboarded) break; const all = [...document.querySelectorAll('button')].filter(b => !b.disabled); const find = re => all.find(b => re.test(b.textContent.trim())); const b = find(/^(Continue|Start using|Start with|Get started|Start working|Done|Finish|Open Ensemble)/) || find(/^Skip/); if (!b) break; b.click(); await new Promise(r => setTimeout(r, 700)); }
window.nap = (ms) => new Promise(r => setTimeout(r, ms));
window.till = async (f, ms = 8000) => { const t = performance.now(); while (performance.now() - t < ms) { const v = await f(); if (v) return v; await nap(20) } return null };
window.box = () => document.querySelector('[cmdk-input]');
window.put = (v) => { const el = box(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };
window.key = (k, more = {}) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
window.drawn = (v, ms = 5000) => new Promise((done) => { const t0 = performance.now(); const look = () => { const l = document.querySelector('[cmdk-list]'); if (l?.dataset.of === v.trim() || performance.now() - t0 > ms) { const c = new MessageChannel(); c.port1.onmessage = () => done(performance.now() - t0); c.port2.postMessage(0) } else requestAnimationFrame(look) }; requestAnimationFrame(look) });
window.openIt = async () => { if (!box()) { key('k', { ctrlKey: true }); await till(box) } };
window.lines = (n = 3) => [...document.querySelectorAll('[cmdk-item]')].slice(0, n).map(i => i.innerText.replace(/\\s+/g, ' ').slice(0, 70));
window.search = async (v) => { await openIt(); put(v); await drawn(v); await nap(250); return lines() };`
const say = (key, js, more = {}) => ({ js: `const v = await (async () => { ${js} })(); return ${JSON.stringify(`${key}=`)} + JSON.stringify(v ?? null)`, wait: 200, ...more })
const steps = [
  // Pressed and typed at once, with nothing awake yet.
  say('cold', `const t = performance.now(); await openIt(); const box1 = performance.now() - t; put('blue flyer'); const first = await drawn('blue flyer'); await nap(300); return { box: Math.round(box1), first: Math.round(first), lines: lines() }`),
  say('letters', `${process.env.BLUR === 'off' ? "document.head.insertAdjacentHTML('beforeend', '<style>*{backdrop-filter:none!important}</style>');" : ''} const all = []; await search('x'); window.__findSteps = []; const now = () => performance.timeOrigin + performance.now(); const frames = []; let on = true; const tick = () => { frames.push(now()); if (on) requestAnimationFrame(tick) }; tick();
    for (const q of ${JSON.stringify(build.map((s) => s.q))}) { put(''); await nap(30); for (let i = 1; i <= q.length; i++) { const v = q.slice(0, i); if (v !== v.trimEnd()) continue; const t0 = now(); put(v); const set = now(); const ms = await drawn(v); all.push({ v, ms, t0, set, end: now() }) } } on = false;
    const steps = window.__findSteps; window.__findSteps = undefined;
    const names = ['typed', 'to app', 'to thread', 'search', 'to app 2', 'to window', 'drawing', 'to screen'];
    for (const x of all) { const of = (s) => steps.find(y => y[0] === x.v.trim() && y[1] === s && y[2] >= x.t0 && y[2] <= x.end + 1); const a = of('asked'), b = of('answered'), c = of('in the page'); if (!a || !b || !c || !b[3]) { x.parts = []; continue } const [m1, w1, w2, m2] = b[3]; x.parts = [a[2] - x.t0, m1 - a[2], w1 - m1, w2 - w1, m2 - w2, b[2] - m2, c[2] - b[2], x.end - c[2]]; }
    const mid = (l) => { l = [...l].sort((a, b) => a - b); return Math.round(l[l.length >> 1] * 10) / 10 };
    const slow = [...all].sort((a, b) => b.ms - a.ms), ms = slow.map(x => x.ms).reverse(), one = (x) => Object.fromEntries(x.parts.map((p, i) => [names[i], Math.round(p)]));
    return { n: ms.length, middle: Math.round(ms[ms.length >> 1] * 10) / 10, p95: Math.round(ms[Math.floor(ms.length * 0.95)] * 10) / 10, worst: Math.round(ms.at(-1) * 10) / 10, over100: ms.filter(x => x > 100).length, over130: ms.filter(x => x > 130).length, middles: Object.fromEntries(names.map((n, i) => [n, mid(all.filter(x => x.parts.length).map(x => x.parts[i]))])), slowest20: Object.fromEntries(names.map((n, i) => [n, mid(slow.slice(0, 20).filter(x => x.parts.length).map(x => x.parts[i]))])), slowest: slow.slice(0, 6).map(x => [Math.round(x.ms), x.v, one(x)]) }`),
  // Where the time of a letter goes: the engine itself, the way there and back, all of it with the drawing.
  say('parts', `const out = []; for (const q of ['what did we say about the boiler', 'pricing page', 'the blue flyer from October']) for (let i = 1; i <= q.length; i++) { const v = q.slice(0, i); if (v !== v.trimEnd()) continue; put(''); await nap(20); const t = performance.now(); const a = await window.ensemble.findAll(v, null); const way = performance.now() - t; put(v); out.push([a?.ms ?? 0, way, await drawn(v)]) } const mid = (n) => { const l = out.map(x => x[n]).sort((a, b) => a - b); return [l[l.length >> 1], l.at(-1)].map(x => Math.round(x * 10) / 10) }; return { engine: mid(0), there_and_back: mid(1), drawn: mid(2) }`),
  // Somebody who types ten letters a second: does the window keep its frames?
  say('even', `const gaps = [], long = []; const po = new PerformanceObserver(l => long.push(...l.getEntries().map(e => Math.round(e.duration)))); po.observe({ entryTypes: ['longtask'] }); let on = true, last = performance.now(); const tick = () => { const n = performance.now(); gaps.push(n - last); last = n; if (on) requestAnimationFrame(tick) }; requestAnimationFrame(tick); for (const q of ['the blue flyer from October', 'what did we say about the boiler', 'chat with the printer', 'pricing page']) { for (let i = 1; i <= q.length; i++) { put(q.slice(0, i)); await nap(100) } } on = false; po.disconnect(); gaps.sort((a, b) => a - b); return { frames: gaps.length, middle: Math.round(gaps[gaps.length >> 1]), p99: Math.round(gaps[Math.floor(gaps.length * 0.99)]), worst: Math.round(gaps.at(-1)), longTasks: long }`),
  say('flyer', `return await search('the blue flyer from October')`, { wait: 500, shot: 'find-1-flyer.png' }),
  { theme: 'dark', wait: 600, shot: 'find-1-flyer-dark.png' },
  { size: [1000, 680], wait: 600, shot: 'find-1-flyer-small-dark.png' },
  { theme: 'light', wait: 600, shot: 'find-1-flyer-small.png' },
  say('broad', `return await search('pricing')`, { wait: 500, size: [1440, 900], shot: 'find-2-pricing.png' }),
  say('setting', `return await search('dark mode')`, { wait: 400, shot: 'find-3-setting.png' }),
  say('none', `return await search('qqqzzz')`, { wait: 300, shot: 'find-4-nothing.png' }),
  say('start', `put(''); await nap(300); return lines(20)`, { wait: 300, shot: 'find-5-start.png' }),
  // Enter opens the thing at its place.
  say('made', `await search('the blue flyer from October'); key('Enter'); await nap(1500); const s = window.__ensemble.getState(); return { view: s.view, chat: s.chats.find(c => c.id === s.chatId)?.title, open: !!box() }`, { wait: 700, shot: 'find-6-opened.png' }),
  say('said', `const l = await search('zahnarzt termin'); key('Enter'); await nap(2000); const s = window.__ensemble.getState(); const near = [...document.querySelectorAll('.ws-chat *')].filter(e => !e.children.length && /Mein Termin beim Zahnarzt/.test(e.textContent)).map(e => { const b = e.getBoundingClientRect(); return b.top > 0 && b.bottom < innerHeight }); return { l, view: s.view, near }`, { wait: 500, shot: 'find-7-message.png' }),
  // The app reads the documents of the folder on screen by itself: the chat of the lease is there, then its page is asked for.
  say('doc', `const st = window.__ensemble.getState(); const c = st.chats.find(c => /papers$/.test(c.cwd)); await st.openChat(c.id); await nap(600); let l = []; const hit = await till(async () => { l = await search('lease heating costs'); if (/Lease Mill Road/.test(l[0] || '')) return true; key('Escape'); await nap(700) }, 25000); key('Enter'); const d = await till(() => document.querySelector('[data-doc="pdf"], [data-doc="text"], [data-doc="error"]')); await nap(2500); return { l, hit, kind: d?.dataset.doc, head: d?.querySelector('header')?.innerText.replace(/\\s+/g, ' '), at: d?.querySelector('iframe')?.src.replace(/.*#/, ''), notMarked: !!d?.querySelector('[role=status]'), open: !!box() }`, { wait: 1500, shot: 'find-9-document.png' }),
  say('note', `let l = []; await till(async () => { l = await search('tomatoes rain barrel'); return /Greenhouse/.test(l[0] || '') }, 20000); key('Enter'); await nap(2500); const h = [...document.querySelectorAll('h2')].find(e => e.textContent.trim() === 'Watering'), p = [...document.querySelectorAll('p')].find(e => /four litres/.test(e.textContent)), b = p?.getBoundingClientRect(); return { l, view: window.__ensemble.getState().view, heading: Math.round(h?.getBoundingClientRect().top ?? -1), seen: !!b && b.top > 0 && b.bottom < innerHeight }`, { wait: 700, shot: 'find-10-note.png' }),
  say('file', `window.__ensemble.getState().setView('chat'); await nap(400); const l = await search('readme'); key('Enter'); const d = await till(() => document.querySelector('[data-doc="text"], [data-doc="error"]')); await nap(700); return { l, kind: d?.dataset.doc, head: d?.querySelector('header')?.innerText.replace(/\\s+/g, ' '), words: d?.querySelector('article')?.innerText.slice(0, 60) }`, { wait: 700, shot: 'find-11-file.png' }),
  say('code', `const l = await search('checkout.ts'); key('Enter'); await nap(600); return { l, open: !!box() }`),
  say('set', `await search('dark mode'); key('Enter'); const p = await till(() => document.querySelector('[data-settings-page]')); await nap(400); const r = p?.dataset.settingsPage; window.__ensemble.getState().setModal(null); await nap(300); return r`),
  // Enter before the answer: for the words typed, not for the ones before.
  say('quick', `await search('zahnarzt termin'); put('keyboard shortcuts'); await nap(0); key('Enter'); await nap(900); const k = window.__ensemble.getState().modal?.kind; window.__ensemble.getState().setModal(null); return k`),
  say('memory', `window.__ensemble.getState().setView('memory'); await nap(1200); key('k', { ctrlKey: true }); const el = await till(() => document.querySelector('[placeholder="Search notes and chats"]')); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'blue flyer'); el.dispatchEvent(new Event('input', { bubbles: true })); await nap(700); return !!document.querySelector('[data-everything]')`, { wait: 300, shot: 'find-8-memory.png' }),
  say('onward', `key('k', { ctrlKey: true }); await till(box); await nap(700); return { words: box()?.value, lines: lines() }`),
]
// ONLY=cold,letters: those steps alone.
const only = process.env.ONLY?.split(',')
if (only) steps.splice(0, steps.length, ...steps.filter((x) => only.some((k) => x.js?.includes(`"${k}="`))))
const script = path.join(shots, 'find.json')
fs.writeFileSync(script, JSON.stringify([{ size: [1440, 900], theme: 'light', wait: 1500 }, { js: START, wait: 1500 }, ...steps]))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_CONFIG_DIR$|CLAUDE_PID$|ELECTRON_RUN_AS_NODE$)/.test(k)))
Object.assign(env, { ENSEMBLE_SCRIPT: script, ENSEMBLE_DATA: path.join(dir, 'data'), ENSEMBLE_DEMO: '1', ENSEMBLE_NO_MICA: '1', ENSEMBLE_HIDDEN: '1', ENSEMBLE_DEMO_DOCS: '1', ...(only?.every((k) => k === 'letters') ? { ENSEMBLE_NO_COPY: '1' } : {}), ENSEMBLE_DEMO_SPEED: '4' })
const p = spawn(path.join(root, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron'), [...(process.env.INSPECT ? [`--inspect=${process.env.INSPECT}`] : []), path.join(root, '.shots', 'Duo')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
const timer = setTimeout(() => p.kill(), 150_000)
let rest = ''
const show = (d) => { rest += d; const l = rest.split('\n'); rest = l.pop(); for (const x of l) if (/^\[(script|shot|script error|unhandled)/.test(x)) console.log(x.trimEnd().slice(0, 2400)) }
p.stdout.on('data', show)
p.stderr.on('data', (d) => { if (/find|Search|Error/i.test(String(d))) console.log(`[err] ${String(d).slice(0, 400)}`) })
p.on('exit', (code) => { clearTimeout(timer); console.log(`ended ${code}`) })
