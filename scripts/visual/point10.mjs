// Pointing and talking, in the app itself: the demo, with pages made for this and a scripted voice in the place of the
// microphone. Twenty spoken changes with a real mouse, and pictures of it.
//   node scripts/visual/point10.mjs            after `pnpm build`
//   SHOTS=<folder> THEME=dark node scripts/visual/point10.mjs
import { openDemo, runChecks, wait } from './demo-page.mjs'

const theme = process.env.THEME || 'light'
const demo = await openDemo({ theme, shots: process.env.SHOTS || '', seconds: 400, sends: true })
const { js, cdp, click, key, shot } = demo
const must = (ok, what) => { if (!ok) throw Error(what) }
const same = (a, b, what) => must(JSON.stringify(a) === JSON.stringify(b), `${what}\n  got  ${JSON.stringify(a)}\n  want ${JSON.stringify(b)}`)

const css = `body{margin:0;font:16px/1.55 system-ui,sans-serif;color:#1c2430;background:#fff}header{display:flex;gap:22px;align-items:center;padding:16px 34px;border-bottom:1px solid #e7e9ee}header b{font-size:17px;flex:1}main{padding:34px}h1{font-size:38px;line-height:1.12;margin:0 0 10px;max-width:15em}p{margin:0 0 18px;max-width:34em}.cta{border:0;border-radius:8px;padding:12px 22px;background:#e2552f;color:#fff;font:600 16px system-ui}.row{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:26px 0}.card{border:1px solid #e2e5ea;border-radius:12px;padding:18px}.card h2{margin:0;font-size:18px}img{display:block;width:100%;height:170px;object-fit:cover;border-radius:12px}footer{padding:22px 34px;color:#6b7482;border-top:1px solid #e7e9ee}table{border-collapse:collapse;width:100%}td,th{padding:10px 12px;border-bottom:1px solid #e2e5ea;text-align:left}blockquote{margin:18px 0;padding-left:16px;border-left:3px solid #cdd3dc}`
const art = (a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300"><rect width="800" height="300" fill="${a}"/><circle cx="560" cy="130" r="92" fill="${b}"/><path d="M0 300L190 130L330 236L470 160L800 300Z" fill="#23405e"/></svg>`)}`
const page = (body, more = '') => `<!doctype html><html><head><meta charset="utf-8"><style>${css}${more}</style></head><body>${body}</body></html>`
const SHOP = page(`<header><b id="brand">Northwind</b><a id="faq" href="#">Questions</a><a id="login" href="#">Sign in</a></header><main><h1 id="title">Simple prices for every team in the world</h1><p id="lead">Start free. Pay when you grow, and stop whenever you like.</p><button id="buy" class="cta">Start free trial</button><div class="row"><article id="solo" class="card"><h2>Solo</h2>Free</article><article id="team" class="card"><h2>Team</h2>$29 a month</article></div><img id="hero" alt="Mountains at sunset" src="${art('#ff5a36', '#ffd23f')}"></main><footer id="foot">Northwind 2026, all rights reserved</footer>`)
const REPORT = page(`<main><h1 id="head">Quarter in review</h1><p id="sum">Revenue grew in every region but one.</p><img id="photo" alt="An office" src="${art('#8fb7d9', '#f4f1e8')}"><blockquote id="quote">We shipped more than we planned.</blockquote><ul id="list"><li>Hiring</li><li>Tools</li><li>Travel</li></ul><p id="sign">Amira, head of sales</p></main>`)
const TABLE = page(`<main><h1 id="name">Stock list</h1><button id="add" class="cta">Add a row</button><table id="grid"><tr><th id="cols">Item</th><th>Price</th><th>Left</th></tr><tr><td>Lamp</td><td id="price">14.50</td><td id="low">3</td></tr><tr><td>Chair</td><td>80</td><td>41</td></tr><tr><td>All</td><td></td><td id="total">1,204</td></tr></table></main>`)
const DARK = page(`<main><h1 id="title">Night sale</h1><p id="lead">Everything on this page is loud, on purpose.</p><button id="buy" class="cta">Shop now</button><div class="row"><article id="solo" class="card"><h2>Neon</h2>$12</article><article id="team" class="card"><h2>Glow</h2>$29</article></div></main>`, 'body{background:repeating-linear-gradient(45deg,#12021f 0 14px,#3d0a5c 14px 28px);color:#fff}.card{background:#ff2fa0;border:0}.cta{background:#d7ff1f;color:#111}')

await js(`const chatId = S().chatId
  const at = Date.now()
  const one = (id, title, html, n) => ({ id, chatId, kind: 'page', title, path: 'site/' + id + '.html', by: 'Ada', at: at - n * 60000, from: 'shown', version: 1, html })
  window.__resultFake = { shown: [one('shop', 'Pricing page', ${JSON.stringify(SHOP)}, 1), one('report', 'Quarter in review', ${JSON.stringify(REPORT)}, 2), one('table', 'Stock list', ${JSON.stringify(TABLE)}, 3), one('night', 'Night sale', ${JSON.stringify(DARK)}, 4)] }
  window.__pointVoice = { delay: (secs, n) => 420 + 60 * secs + (n % 3) * 160 }
  window.V = window.__pointVoice
  window.where = (q) => new Promise((yes) => {
    const f = document.querySelector('iframe[data-preview^="fake-"]'); const rid = 9e6 + Math.floor(Math.random() * 1e5)
    const on = (e) => { if (e.data?.ensembleFake !== 1 || e.data.rid !== rid) return; removeEventListener('message', on); const b = e.data.value?.[0]; const r = f.getBoundingClientRect(); const k = r.width / f.offsetWidth; yes(b && { x: r.x + (b.x + Math.min(b.w / 2, 90)) * k, y: r.y + (b.y + b.h / 2) * k, top: r.y, bottom: r.bottom }) }
    addEventListener('message', on); f.contentWindow.postMessage({ ensembleFake: 1, rid, op: 'where', args: [[q]] }, '*') })
  // What stands at each point: in its open box, or beside its number.
  window.points = () => { const o = {}; for (const p of document.querySelectorAll('[data-rv-said]')) o[p.dataset.rvSaid] = p.title; const b = document.querySelector('[data-rv-bubble]'); if (b) o[/\\d+/.exec(b.getAttribute('aria-label'))?.[0]] = b.querySelector('textarea').value; return o }
  window.mic = () => document.querySelector('[data-rv-speak]')?.dataset.rvSpeak || 'none'
  S().setView('result'); await sl(1500)`)
await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await wait(700)

const until = async (what, code, ms = 12_000) => { const end = Date.now() + ms; for (;;) { if (await js(`return !!(${code})`)) return; if (Date.now() > end) throw Error(`Never: ${what}`); await wait(80) } }
const spot = async (q) => { const at = await js(`return await where(${JSON.stringify('#' + q)})`); must(at, `${q} is not on the page`); return at }
const point = async (q, mods = 0) => {
  const at = await spot(q)
  if (mods) for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, modifiers: mods, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) })
  else await click(at.x, at.y)
}
const speak = (words) => js(`return V.say(${JSON.stringify(words)})`)
const say = async (words, then = 220) => { const secs = await speak(words); await wait(secs * 1000 + then) }
/** These words stand at that point. On a busy computer they come later. */
const stands = async (n, words) => { await until(`"${words}" at ${n}`, `points()[${n}] === ${JSON.stringify(words)}`); await wait(400) }
const press = async (sel) => { const r = await js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`); await click(r.x, r.y) }
const show = async (title) => { await js(`document.querySelector('[data-rv-title]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); await sl(250); [...document.querySelectorAll('[data-rv-list] [role=menuitem]')].find((x) => x.textContent.includes(${JSON.stringify(title)})).click(); await sl(900)`) }
const listen = async () => { if (!(await js(`return !!document.querySelector('[data-rv-catch]')`))) { await press('[data-rv-point]'); await until('pointing', `document.querySelector('[data-rv-catch]')`) } await press('[data-rv-speak=off]'); await until('the light is on', `mic() === 'on' && document.querySelector('[data-rv-speak=on] .bg-bad')`) }
const marks = () => js(`return [...document.querySelectorAll('[data-marks]')].at(-1)?.innerText || ''`)
const name = (n) => `${n}-${theme}`

/** A chat of its own, with the pages on show: an answer takes the place of what was pointed at. */
const fresh = async () => { await js(`const chat = await window.ensemble.createChat({ cwd: S().env.home, title: 'Northwind pages' }); await S().openChat(chat.id); S().setView('result'); await sl(1300)`) }
/** Points and talks at one thing after the other, sends with one press, and reads what went out. */
const batch = async (title, list) => {
  await fresh()
  await show(title)
  await listen()
  for (const [q, words] of list) { await point(q); await wait(140); await say(words) }
  await press('[data-rv-send]')
  await until('it is sent', `document.querySelector('[data-marks]') && mic() === 'none'`)
  const rows = await js(`return [...document.querySelectorAll('[data-marks] li button')].map((b) => /^Change \\d+: (.*)\\. Show it in the result$/s.exec(b.getAttribute('aria-label'))?.[1])`)
  same(rows, list.map(([, w]) => w), 'every wish, in order, in one message')
}

await runChecks('Pointing and talking', demo, [
  ['the microphone is one button beside the pointing, and it is off', async () => {
    await press('[data-rv-point]')
    await until('pointing', `document.querySelector('[data-rv-catch]')`)
    same(await js(`return [mic(), document.querySelectorAll('[data-rv-speak]').length]`), ['off', 1], 'one microphone')
    await wait(300)
    await shot(name('1-ready'))
  }],
  ['words appear at the thing while they are said', async () => {
    await listen()
    await point('title')
    await wait(150)
    const secs = await speak('Make this bigger and shorter, it should fit on one line.')
    await until('the first words', `(points()[1] || '').startsWith('Make this')`)
    await wait(600)
    await shot(name('2-heading'))
    await wait(Math.max(0, secs * 1000 - 1500))
  }],
  ['the next point has its own words, the first keeps its', async () => {
    await point('buy')
    await wait(150)
    await say('This one in our green.', 100)
    await point('hero')
    await wait(150)
    await say('Something calmer here.')
    await stands(3, 'Something calmer here.')
    same(await js('return points()'), { 1: 'Make this bigger and shorter, it should fit on one line.', 2: 'This one in our green.', 3: 'Something calmer here.' }, 'each at its own')
    await shot(name('3-three-points'))
  }],
  ['a correction by typing stays, and what is said after comes after it', async () => {
    same(await js(`return !!document.querySelector('[data-rv-bubble]')`), false, 'no box in the way while somebody talks')
    await press('[data-rv-pin="3"]')
    await wait(250)
    await js(`const t = document.querySelector('[data-rv-bubble] textarea'); t.setSelectionRange(0, 9)`)
    await cdp('Input.insertText', { text: 'A picture' })
    await wait(1500)
    await say('With less red.')
    await stands(3, 'A picture calmer here. With less red.')
    await shot(name('4-box'))
  }],
  ['Escape ends listening with one press, and closes nothing', async () => {
    await point('team')
    await wait(150)
    await say('Fist.')
    await stands(4, 'Fist.')
    // Just type: the box opens under the first letter, with the words in it.
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
    for (const c of 'x') await key(c)
    const got = await js(`const t = document.querySelector('[data-rv-bubble] textarea'); return [t?.value, document.activeElement === t]`)
    same(got, ['Fistx', true], 'typing goes to what is talked about')
    await key('Escape')
    same(await js(`return [mic() !== 'on', !!document.querySelector('[data-rv-bubble]'), !!document.querySelector('[data-rv-catch]')]`), [true, true, true], 'only the microphone')
    await wait(500)
    await shot(name('5-stopped'))
    same(await marks(), '', 'nothing was sent')
  }],
  ['the keyboard does all of it: Alt+V, arrows, Enter', async () => {
    await key('Escape')
    await wait(200)
    await js(`document.querySelector('[data-rv-catch]').focus()`)
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV', modifiers: 1, windowsVirtualKeyCode: 86 })
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', modifiers: 1, windowsVirtualKeyCode: 86 })
    await until('the light is on', `mic() === 'on'`)
    for (let i = 0; i < 3; i++) { await key('ArrowRight'); await wait(200) }
    await key('Enter')
    await wait(400)
    await say('Take this out.')
    await stands(5, 'Take this out.')
  }],
  ['one press sends all of it as one message, and the microphone goes off', async () => {
    await press('[data-rv-send]')
    await until('sent', `document.querySelector('[data-marks]') && mic() === 'none'`)
    same(await js(`return document.querySelectorAll('[data-marks]').length`), 1, 'one message')
    await wait(900)
    await shot(name('6-sent'))
  }],
  ['words before the first point wait for it in the strip', async () => {
    await fresh()
    await show('Night sale')
    await listen()
    await say('All of this is too loud.')
    await until('they can be read', `(document.querySelector('[data-rv-first]')?.innerText || '').includes('All of this is too loud.')`)
    await wait(900)
    await shot(name('7-words-first'))
    await point('lead')
    await stands(1, 'All of this is too loud.')
    await point('team')
    await wait(150)
    await say('Half as pink, and the price twice as large as it is now, please.', 200)
    await point('buy')
    await wait(150)
    await speak('Calmer, and with a word that says what I get.')
    await until('its first words', `(points()[3] || '').startsWith('Calmer, and')`)
    await wait(300)
    await shot(name('8-loud-page'))
    await stands(3, 'Calmer, and with a word that says what I get.')
  }],
  ['a reload in the middle: every word stays at its point', async () => {
    const was = await js('return points()')
    await js(`[...document.querySelectorAll('iframe[data-preview^="fake-"]')].forEach((f) => { f.src = f.src })`)
    await say('And rounder.')
    await stands(3, was[3] + ' And rounder.')
    const now = await js('return points()')
    same([now[1], now[2]], [was[1], was[2]], 'the others are as they were')
  }],
  ['the thing on show is changed while it listens: the microphone is off', async () => {
    await speak('This is for the button.')
    await wait(900)
    await show('Quarter in review')
    same(await js(`return [document.querySelectorAll('[data-rv-speak=on]').length]`), [0], 'off')
  }],
  ['nothing it says at a phone\'s width is cut', async () => {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 980, height: 760, deviceScaleFactor: 1, mobile: false })
    await wait(500)
    await listen()
    await point('head')
    await wait(150)
    await say('Name the quarter.')
    await stands(1, 'Name the quarter.')
    await shot(name('9-narrow'))
    const cut = await js(`const d = document.querySelector('.rv-dock').getBoundingClientRect(); return [...document.querySelectorAll('.rv-dock button')].filter((b) => { const r = b.getBoundingClientRect(); return r.right > d.right + 1 || r.left < d.left - 1 }).map((b) => b.innerText)`)
    same(cut, [], 'the strip holds its buttons')
    await key('Escape'); await wait(200); await key('Escape'); await wait(200); await key('Escape')
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await wait(500)
  }],
  ['eight on a page, six on a report, six on a table: twenty spoken changes', async () => {
    await batch('Pricing page', [['title', 'Bigger, and on one line.'], ['lead', 'One sentence is enough.'], ['buy', 'This one in our green.'], ['solo', 'Say what is in it.'], ['team', 'Put this first.'], ['hero', 'Something calmer here.'], ['login', 'A button, not a link.'], ['foot', 'Take the year out.']])
    await batch('Quarter in review', [['sum', 'Say which region it was.'], ['photo', 'The whole team, not an office.'], ['quote', 'Smaller.'], ['list', 'Two columns.'], ['head', 'Name the quarter.'], ['sign', 'Add her phone number.']])
    await batch('Stock list', [['cols', 'Keep this row in sight.'], ['price', 'Euros, with two decimals.'], ['low', 'Red when it is under five.'], ['total', 'Bold, and to the right.'], ['add', 'Put it above the table.'], ['name', 'Say how old it is.']])
  }],
  ['no microphone: one sentence, and the button is there to try again', async () => {
    await fresh()
    await js(`V.noMic = 'No microphone was found. Plug one in and try again.'; window.__pointVoice = { ...V }; document.querySelector('[data-rv-title]')`)
    await show('Night sale')
    await press('[data-rv-point]')
    await until('pointing', `document.querySelector('[data-rv-catch]')`)
    await press('[data-rv-speak=off]')
    await until('it says why', `document.querySelector('[data-rv-trouble]')`)
    same(await js(`return [document.querySelector('[data-rv-trouble]').innerText.trim(), mic()]`), ['No microphone was found. Plug one in and try again.', 'off'], 'one sentence')
    await shot(name('10-no-microphone'))
    await point('title')
    await wait(300)
    await cdp('Input.insertText', { text: 'Typing goes on' })
    await wait(200)
    same((await js('return points()'))[1], 'Typing goes on', 'typing goes on')
  }],
  ['the speech model is not there yet: the same offer as in the message box', async () => {
    await js(`delete window.__pointVoice; localStorage.removeItem('ensemble.voice.ready')`)
    await show('Pricing page')
    await press('[data-rv-point]')
    await until('pointing', `document.querySelector('[data-rv-catch]')`)
    await press('[data-rv-speak=off]')
    await until('it asks', `document.querySelector('[role=dialog][aria-label="Speak while you point"]')`)
    const here = await js(`return document.querySelector('[role=dialog][aria-label="Speak while you point"]').innerText`)
    await wait(400)
    await shot(name('11-offer'))
    await key('Escape')
    await wait(200)
    await js(`localStorage.setItem('ensemble.voice.ready', 'something older'); await sl(100)`)
    must(/downloads? a speech model|one-time download/.test(here) && here.includes('never leaves this computer') && here.includes('Download and start'), here)
    same(await js(`return !!document.querySelector('[role=dialog][aria-label="Speak while you point"]')`), false, 'Escape takes it away')
  }],
])
