// Time travel in Cortex, looked at in the scripted demo with an invented library of its own.
//   node scripts/visual/time84.mjs [look|few|reduced|big|memory|film] [--no-build]
// No provider is called, no page is opened, and nothing outside temp folders is read or written.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addOddDates, makeLibrary } from './time84-library.mjs'

const mode = process.argv[2] || 'look'
const name = 'Time84' + mode
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
for (const f of fs.readdirSync(dir)) if (/\.(png|jpg)$/.test(f)) fs.rmSync(path.join(dir, f))
const file = path.join(dir, 'steps.json')
const library = path.join(os.tmpdir(), 'ens-time84-' + mode, 'Northwind')
const wide = [1440, 900]
const lib = mode === 'few' ? null : makeLibrary(library, mode === 'big' || mode === 'memory' ? { notes: 5000, links: 20000, days: 900, imported: 900 } : {})
if (mode === 'look' || mode === 'reduced') addOddDates(library)
if (mode === 'few') {
  fs.rmSync(library, { recursive: true, force: true })
  fs.mkdirSync(library, { recursive: true })
}
if (lib) console.log(`${lib.notes} notes, ${lib.links} links`)

const setup = `
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.c = () => window.__cortex.getState()
  window.find = s => document.querySelector(s)
  window.until = async (fn, msg, tries = 700) => { for (let i = 0; i < tries; i++) { if (fn()) return; await sl(40) } throw Error(msg + ' · ' + document.body.innerText.slice(0, 200)) }
  window.click = s => { const el = typeof s === 'string' ? find(s) : s; if (!el) throw Error('Missing ' + s); el.click() }
  window.key = (k, o = {}) => find('.ct-track').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  window.bar = () => find('.ct-dock').innerText.replace(/\\n+/g, ' | ')
  window.panel = () => (find('.ct-panel')?.innerText || 'no panel').replace(/\\n+/g, ' | ').slice(0, 700)
  // A real drag: the same pointer events a hand makes, to a share of the timeline.
  window.pull = async (from, to, ms, seen) => {
    const el = find('.ct-track'), b = el.getBoundingClientRect()
    const ev = (t, f) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, button: t === 'pointermove' ? -1 : 0, buttons: 1, isPrimary: true, clientX: b.left + b.width * f, clientY: b.top + 20 }))
    const cap = el.setPointerCapture, has = el.hasPointerCapture; el.setPointerCapture = () => {}; el.hasPointerCapture = () => true
    ev('pointerdown', from)
    const t0 = performance.now()
    await new Promise(done => { const f = () => { const s = Math.min(1, (performance.now() - t0) / ms); ev('pointermove', from + (to - from) * s); seen?.(performance.now()); s < 1 ? requestAnimationFrame(f) : done() }; requestAnimationFrame(f) })
    ev('pointerup', to); ev('pointerout', to); ev('pointerleave', to); el.setPointerCapture = cap; el.hasPointerCapture = has
  }
  // Nothing on top of anything else, nothing cut off sideways.
  window.fit = () => {
    const out = [], box = s => find(s)?.getBoundingClientRect(), hit = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    const root = box('.cb-root'), dock = box('.ct-dock')
    if (Math.abs(dock.right - root.right) > 1 || Math.abs(dock.bottom - root.bottom) > 1) out.push('dock off')
    const parts = ['.cb-panelslot', '.cb-legend', '.cb-side', '.cg-status', '.cb-hud'].map(s => [s, box(s)]).filter(([, r]) => r?.width)
    for (const [s, r] of parts) { if (hit(r, dock)) out.push(s + ' on the dock'); if (r.right > root.right + 1 || r.left < root.left - 1) out.push(s + ' outside') }
    for (const [i, [s, r]] of parts.entries()) for (const [t, q] of parts.slice(i + 1)) if (hit(r, q)) out.push(s + ' on ' + t)
    const seen = [...document.querySelectorAll('.ct-dock > *')].filter(e => e.getBoundingClientRect().width > 2)
    for (const [i, a] of seen.entries()) for (const b of seen.slice(i + 1)) if (hit(a.getBoundingClientRect(), b.getBoundingClientRect())) out.push('dock ' + a.className + ' on ' + b.className)
    for (const e of document.querySelectorAll('.ct-now b, .ct-now span')) if (e.scrollWidth > e.clientWidth + 1) out.push('cut off: ' + e.innerText)
    const p = find('.ct-panel .cp-body'); if (p && p.scrollWidth > p.clientWidth + 1) out.push('panel sideways')
    return out.length ? 'LAYOUT ' + out.join('; ') : 'layout ok'
  }
  if (!st().env.demo) throw Error('Demo only')
  for (let i = 0; i < 8; i++) {
    const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
    if (!first) break
    first.click(); await sl(600)
  }
  await ensemble.updateSettings({ vaultPath: ${JSON.stringify(library)} })
  await until(() => true, '')
  if ((await ensemble.cortexLibrary())?.path !== ${JSON.stringify(library)}) throw Error('Not the invented library: ' + (await ensemble.cortexLibrary())?.path)
`
/** Chats that saved some of the notes. Their traces are written from here, as the app would have. */
const chats = `
  const titles = ['Pricing for small shops', 'Checkout on phones', 'What florists told us']
  const ids = []
  for (const title of titles) ids.push((await ensemble.createChat({ title })).id)
  for (let i = 0; ; i++) {
    const t = await ensemble.cortexTime({ chats: true })
    if (t?.notes.some(n => n.origin?.kind === 'chat') && t.events.some(e => e.kind === 'moved')) break
    if (i > 150) throw Error('The chats got no past')
    await sl(100)
  }
  // Today: a note taken up again with a new link, and a new one.
  const one = await ensemble.cortexRead('Pricing/Price page.md')
  await ensemble.cortexSave(one.path, one.content + '\\nCompare [[Focus rings]].\\n', one.hash)
  await ensemble.cortexSave('Pricing/Autumn offer.md', '# Autumn offer\\n\\nBuilds on [[Price page]] and [[Yearly plan]].\\n', null)
`
const steps = [{ size: wide, theme: 'light', wait: 1300 }, { js: setup }]
const act = (js, o = {}) => steps.push({ js, ...o })
const shot = (js, n, o = {}) => steps.push({ js, wait: 700, shot: n + '.png', ...o })
const graph = `st().setView('memory'); await sl(300); c().setTab('graph'); await until(() => find('.ct-track') || find('.ct-say b'), 'No timeline'); await until(() => /credits/.test(find('.cb-hud')?.innerText) && !/reparing/.test(find('.cb-hud').innerText), 'No brain'); await sl(5600)`

const DAY = lib && busiest(lib.own)
function busiest(own) {
  const n = new Map()
  for (const x of own) n.set(x.day, (n.get(x.day) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0][0]
}
// An older note that is deleted while the app runs: it still counts on the days it was there.
const lost = mode === 'look' && lib.own.filter((n) => n.path.startsWith('Engineering/') && n.day < DAY)[3]
if (mode === 'memory') {
  // Ten visits to the Graph with a day opened and the film played. After each the page is tidied up and weighed.
  act(`window.held = []; window.weigh = async () => { await sl(900); for (let i = 0; i < 3; i++) { gc(); await sl(80) } return +(performance.memory.usedJSHeapSize / 2 ** 20).toFixed(1) }
    st().setView('memory'); await sl(300); c().setTab('notes'); await sl(1200); return 'MEMORY before: ' + await weigh() + ' MB'`)
  for (let i = 1; i <= 10; i++) act(`c().setTab('graph'); await until(() => find('.ct-track'), 'No timeline'); await until(() => /credits/.test(find('.cb-hud')?.innerText) && !/reparing/.test(find('.cb-hud').innerText), 'No brain'); held.push(new WeakRef(find('.cb-root canvas')))
    c().travel('${DAY}'); await until(() => find('.ct-panel'), 'No list'); await pull(0.9, 0.3, 400); key('Escape'); await sl(200); click('.ct-play'); await sl(1200); click('.ct-play'); await sl(100)
    c().setTab('notes'); await until(() => !find('.cb-root'), 'The Graph is still there'); return 'MEMORY after visit ${i}: ' + await weigh() + ' MB, brains still held: ' + held.filter(x => x.deref()).length + ', at ' + Date.now()`)
} else if (mode === 'big') {
  act(graph)
  act(`const t0 = performance.now(); const a = await ensemble.cortexTime(); const t1 = performance.now(); const b = await ensemble.cortexTime({ chats: true }); const t2 = performance.now(); const one = await ensemble.cortexTime({ note: a.notes[2500].path }); return 'SPEED cortexTime ' + a.notes.length + ' notes: ' + Math.round(t1 - t0) + ' ms, with chats ' + Math.round(t2 - t1) + ' ms, one note ' + Math.round(performance.now() - t2) + ' ms'`)
  const measure = (label, run) => `
    const gaps = [], long = []; let last = performance.now(), on = true
    const o = new PerformanceObserver(l => l.getEntries().forEach(e => long.push(Math.round(e.duration)))); o.observe({ type: 'longtask' })
    const f = t => { gaps.push(t - last); last = t; if (on) requestAnimationFrame(f) }; await new Promise(r => requestAnimationFrame(t => { last = t; r() })); requestAnimationFrame(f)
    ${run}
    on = false; await sl(200); o.disconnect(); gaps.sort((a, b) => a - b); const q = p => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))].toFixed(1)
    return 'SPEED ${label}: ' + gaps.length + ' frames, middle ' + q(0.5) + ' ms, 95% ' + q(0.95) + ' ms, worst ' + q(1) + ' ms, long tasks ' + JSON.stringify(long)`
  act(measure('standing still', `await sl(3000)`))
  for (const n of [1, 2, 3]) act(measure('drag ' + n, `await pull(0.98, 0.05, 2200); await pull(0.05, 0.9, 2200)`))
  act(measure('settling on days', `for (const p of [0.2, 0.4, 0.6, 0.8, 0.95]) { await pull(p - 0.02, p, 120); await sl(500) }`))
  act(measure('playing', `key('Escape'); await sl(300); click('.ct-play'); await sl(7000); click('.ct-play')`))
  shot(`await sl(700); return bar() + ' ' + fit()`, 'big-dark', { theme: 'dark' })
} else if (mode === 'few') {
  act(`st().setView('memory'); await sl(300); c().setTab('graph')`)
  shot(`await until(() => find('.ct-say'), 'No words for an empty library'); await until(() => find('.cb-hud').innerText.includes('credits'), 'No brain'); await sl(2500); return bar()`, '1-empty-light')
  act(`c().setTab('notes'); await sl(200); for (const [p, t] of [['Welcome.md', 'My first note. [[Ideas]]'], ['Ideas.md', 'Three ideas about [[Lamps]].'], ['Lamps.md', 'Warm light.']]) await ensemble.cortexSave(p, '# ' + p.slice(0, -3) + '\\n\\n' + t, null)`)
  shot(`c().setTab('graph'); await until(() => find('.ct-say b')?.innerText.includes('3 notes'), 'No words for three notes'); await sl(5500); return bar()`, '2-three-notes-light')
  shot(`click('.ct-dock .cp-btn'); await until(() => find('.ct-panel'), 'No list for today'); await sl(900); return panel() + ' ' + bar()`, '3-three-notes-day-dark', { theme: 'dark' })
} else {
  act(chats)
  act(graph)
  if (mode === 'film') {
    // The clock of the page is moved by hand, a fifteenth of a second at a time, so no frame is missed or late.
    steps[0].size = [1280, 800]
    act(`key('ArrowLeft'); await sl(1600); key('Home'); await sl(1800)
      const real = window.requestAnimationFrame.bind(window), clock = performance.now.bind(performance)
      let q = [], now = clock()
      performance.now = () => now
      window.requestAnimationFrame = f => { q.push(f); return q.length }
      window.step = async ms => { now += ms; const run = q; q = []; for (const f of run) f(now); await new Promise(r => real(() => real(r))) }
      await sl(60); await step(16); await step(16); return 'held'`)
    let n = 0
    const frame = (js) => steps.push({ js, wait: 0, shot: `f${String(n++).padStart(4, '0')}.png` })
    for (let i = 0; i < 10; i++) frame(`await step(66.7)`)
    act(`click('.ct-play'); await sl(80)`)
    for (let i = 0; i < 372; i++) frame(`await step(66.7)`)
    // Then a hand goes back to the busiest day and rests there.
    act(`window.r0 = find('.ct-track').getBoundingClientRect(); const d = await ensemble.cortexTime(); window.f0 = ((Date.parse('${DAY}') - Date.parse(d.first)) / 864e5 + 0.5) / ((Date.parse(d.today) - Date.parse(d.first)) / 864e5 + 1); const el = find('.ct-track'); el.setPointerCapture = () => {}; el.hasPointerCapture = () => true
      window.hand = (t, f) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, button: t === 'pointermove' ? -1 : 0, buttons: 1, isPrimary: true, clientX: r0.left + r0.width * f, clientY: r0.top + 20 })); hand('pointerdown', 0.999)`)
    for (let i = 1; i <= 34; i++) frame(`const s = ${(i / 34).toFixed(4)}, e = s * s * (3 - 2 * s); hand('pointermove', 0.999 + (f0 - 0.999) * e); await step(66.7)`)
    act(`hand('pointerup', f0); hand('pointerout', f0); await sl(200)`)
    for (let i = 0; i < 45; i++) frame(`await step(66.7)`)
  } else {
    shot(`return bar() + ' ' + fit() + ' · ' + find('.cb-hud').innerText`, '1-today-light')
    shot(`await until(async () => 1, ''); c().travel('${DAY}'); await until(() => find('.ct-panel'), 'No list'); await sl(1500); return panel() + ' ' + fit()`, '2-busy-day-light')
    shot(`return fit()`, '3-busy-day-dark', { theme: 'dark' })
    shot(`key('ArrowLeft'); await sl(20); key('End'); await sl(300); const cv = find('.ct-bars'); const lit = [...cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data].filter((v, i) => i % 4 === 3 && v).length; if (lit < 200) throw Error('No bars'); key('ArrowLeft'); await until(() => find('.ct-panel h2')?.innerText.startsWith('Today'), 'Today did not open'); await sl(1300); return panel() + ' ' + fit()`, '3b-today-list-dark')
    act(`const at = () => find('.ct-track').getAttribute('aria-valuetext'); find('.ct-track').focus(); const a = at(); key('ArrowLeft'); await sl(30); const b = at(); key('ArrowRight', { shiftKey: true }); await sl(30); const d = at(); key('Home'); await sl(30); const h = at(); key('PageDown'); await sl(30); const p = at(); key('Escape'); await sl(400); if (find('.ct-panel')) throw Error('Escape left the list open'); return ['keys', a, b, d, h, p, at()].join(' || ')`)
    const early = `const r = find('.ct-track').getBoundingClientRect(); await pull(0.99, 0.22, 700); await until(() => find('.ct-panel'), 'No list after a drag'); await sl(1300)`
    shot(`${early}; return bar() + ' ' + panel() + ' ' + fit()`, '4-early-dark')
    shot(`const m = await ensemble.cortexTime({ chats: true }); if ([...m.notes, ...m.events].some(x => x.path.startsWith('Pricing/') && x.origin?.label.startsWith('What florists'))) throw Error('A chat from another folder is named'); const n = m.notes.find(x => x.origin?.kind === 'chat' && x.origin.label.startsWith('Pricing')); window.told = n; c().travel(n.day); await sl(1500); if (!document.querySelector('.ct-panel button.ct-from')) throw Error('No way to the chat: ' + panel()); return panel() + ' ' + fit()`, '5-from-a-chat-dark')
    shot(`const m = await ensemble.cortexTime({ chats: true }); const b = m.bulk[0]; c().travel(b.day); await sl(1600); return panel() + ' ' + fit()`, '6-import-light', { theme: 'light' })
    shot(`click('.ct-import .cp-more'); find('.ct-sure').open = true; await sl(300); find('.ct-panel .cp-body').scrollTop = 1e6; return panel()`, '7-how-sure-light')
    shot(`find('.ct-panel .cp-body').scrollTop = 0; await sl(1400); const cv = find('.ct-bars'); if (![...cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data].some(v => v)) throw Error('No bars in the small window'); return fit() + ' ' + bar()`, '8-small-dark', { size: [960, 660], theme: 'dark' })
    shot(`await sl(900); return fit()`, '9-small-light', { theme: 'light' })
    shot(`click('.ct-panel [aria-label="Back to today"]'); await sl(1500); return fit() + ' ' + bar()`, '10-small-today-light')
    // The window made small while the camera still swings round: the whole brain ends up beside the list.
    act(`c().setTab('notes'); await sl(400); ${graph.replace('await sl(5600)', '0')}; c().travel('${DAY}'); await until(() => find('.ct-panel'), 'No list')`, { wait: 1000, size: wide, theme: 'dark' })
    shot(`const whole = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Whole brain'); if (whole.getAttribute('aria-pressed') === 'false' || whole.getAttribute('aria-checked') === 'false') throw Error('Not the whole brain'); return innerWidth + ' × ' + innerHeight + ' ' + fit()`, '10b-made-small-dark', { size: [960, 660] })
    shot(`await sl(2500); return fit()`, '10c-made-small-later-dark')
    shot(`st().setView('memory'); c().open(told.path); await until(() => find('.ct-story li'), 'No story in the reader'); await sl(900); find('.ct-story').scrollIntoView({ block: 'center' }); return find('.ct-story').innerText.replace(/\\n+/g, ' | ')`, '11-story-light', { size: wide, theme: 'light' })
    shot(`return 'dark'`, '12-story-dark', { theme: 'dark' })
    act(`click('.ct-story button.ct-day'); await until(() => c().tab === 'graph' && find('.ct-panel'), 'The day did not open from the story'); return 'from the story: ' + find('.ct-panel h2').innerText`)
    shot(`click('.ct-panel [aria-label="Back to today"]'); await sl(300); c().showInGraph(told.path); await until(() => find('.ct-why summary'), 'No card'); find('.ct-why').open = true; await until(() => find('.cb-hud').innerText.includes('credits'), 'No brain'); await sl(2500); return fit() + ' ' + find('.ct-why').innerText.replace(/\\n+/g, ' | ')`, '13-card-dark')
    const toggle = `[...document.querySelectorAll('.cp-quiet')].find(b => /View/.test(b.innerText + b.ariaLabel + b.title)).click(); await sl(300); const box = [...document.querySelectorAll('label')].find(l => /^Timeline/.test(l.innerText.trim())); if (!box) throw Error('No Timeline in View'); box.click(); await sl(200); [...document.querySelectorAll('.cp-quiet')].find(b => b.getAttribute('aria-expanded') === 'true')?.click(); await sl(1600)`
    shot(`${toggle}; if (find('.ct-dock')) throw Error('The timeline is still there'); return 'hidden'`, '13b-without-timeline-dark')
    act(`${toggle}; if (!find('.ct-dock')) throw Error('The timeline did not come back'); return 'shown again'`)
    act(`click('.ct-panel button.ct-from, .ct-why button.ct-from'); await until(() => st().chatId === told.origin.chatId, 'The chat did not open'); return 'opened the chat'`)
    if (mode === 'reduced') act(`st().setView('memory'); c().setTab('graph'); await until(() => find('.ct-play'), 'none'); await sl(1500); click('.ct-play'); const seen = new Set(); for (let i = 0; i < 40; i++) { seen.add(find('.ct-now b').innerText); await sl(100) } click('.ct-play'); return 'reduced ' + matchMedia('(prefers-reduced-motion: reduce)').matches + ': in 4 s it stood on ' + [...seen].join(', ')`)
    else shot(`st().setView('memory'); c().setTab('graph'); await until(() => find('.ct-play'), 'none'); await sl(6000); click('.ct-play'); await sl(5200); return fit() + ' ' + bar() + ' ' + panel()`, '14-playing-dark', { wait: 0 })
    if (mode === 'look') {
      // A chat shared while its day is open: its name is gone from the next answer and from the open list, and stays gone.
      act(`if (find('.ct-play').ariaLabel === 'Pause') click('.ct-play'); await sl(300); if (find('.ct-play').ariaLabel === 'Pause') throw Error('Still playing'); const name = 'Checkout on phones', m = await ensemble.cortexTime({ chats: true }), n = m.notes.find(x => x.origin?.label?.startsWith(name)), id = n.origin.chatId
        const leaks = x => { const t = JSON.stringify(x); return t.includes(name) || t.includes(id) }
        c().travel(n.day); await until(() => panel().includes(name), 'The chat was not named before'); await sl(1800); if (!panel().includes(name)) throw Error('Not the day itself: ' + panel()); const which = find('.ct-panel h2').innerText.split('\\n')[0]
        const seen = [], t0 = performance.now(); let shared = 0, last = 0, on = true
        const watch = () => { if (find('.ct-panel')?.innerText.includes(name)) last = performance.now(); if (on) requestAnimationFrame(watch) }; watch()
        await ensemble.roomShare(id, 'Ada', 'Harbor Audio'); shared = performance.now()
        if (leaks(panel())) throw Error('Still named at the moment sharing was done')
        if (leaks(await ensemble.cortexTime({ chats: true }))) throw Error('The next answer still named a shared chat')
        await sl(1500); if (leaks(panel())) throw Error('The open list still names a shared chat: ' + panel())
        if (!panel().startsWith(which) || !panel().includes('From a shared chat')) throw Error('Another day, or no word of a shared chat: ' + panel()); on = false; if (last > shared) throw Error('Named for ' + (last - shared) + ' ms after sharing was done'); window.apart = { id, leaks, path: n.path }
        return 'shared: the name was last on screen ' + Math.round(last - shared) + ' ms after sharing was done · ' + panel()`)
      shot(`return fit()`, '15-shared-dark', { size: wide })
      act(`const { id, leaks, path } = apart, n = { path }
        await ensemble.roomStop(id)
        if (leaks(await ensemble.cortexTime({ chats: true })) || leaks(await ensemble.cortexTime({ note: n.path }))) throw Error('Named again once sharing stopped')
        await sl(1500); if (leaks(panel())) throw Error('The open list names it again')
        return 'sharing stopped: ' + panel()`)
      shot(`return fit()`, '16-sharing-stopped-light', { theme: 'light' })
      act(`const count = () => { const m = /^At least ([\\d,]+) notes?/.exec(find('.ct-panel .cp-sub').innerText); if (!m) throw Error('No total: ' + panel()); return find('.ct-panel h2').innerText.split('\\n')[0] + ': ' + m[1] }
        window.count = count; c().travel('${DAY}'); await until(() => find('.ct-panel'), 'No list'); await sl(1800); window.was = count(); c().setTab('notes')
        const one = await ensemble.cortexRead('Pricing/Autumn offer.md'); await ensemble.cortexSave(one.path, one.content + '\\nReady to delete.\\n', one.hash)
        for (let i = 0; ; i++) { const t = await ensemble.cortexTime(); if (t.past.some(p => p.from === '${lost.day}')) break; if (i > 200) throw Error('The deletion was not noticed'); await sl(100) }
        return 'deleted a note from ${lost.day}'`)
      shot(`${graph}; c().travel('${DAY}'); await until(() => /deleted since/.test(find('.ct-panel .cp-sub')?.innerText), 'The deleted note is not told of: ' + panel()); await sl(1500); if (count() !== was) throw Error('The total went from ' + was + ' to ' + count()); if (!/still here/.test(find('.ct-drawn').innerText)) throw Error('Not said what is drawn'); return 'before ' + was + ', now ' + panel().slice(0, 160) + ' ' + fit()`, '17-deleted-since-light')
      shot(`return fit()`, '18-deleted-since-small-dark', { size: [960, 660], theme: 'dark' })
      // Most of the folders are away for a while, as on a drive that was pulled out.
      act(`c().setTab('notes'); const one = await ensemble.cortexRead('Pricing/Autumn offer.md'); await ensemble.cortexSave(one.path, one.content + '\\nReady to unplug.\\n', one.hash)
        for (let i = 0; ; i++) { const t = await ensemble.cortexTime(); if (t.away > 200) return t.away + ' notes away, ' + t.notes.length + ' here, ' + t.events.filter(e => e.kind === 'gone').length + ' told as deleted'; if (i > 200) throw Error('Nobody noticed'); await sl(100) }`, { size: wide })
      shot(`${graph}; c().travel('${DAY}'); await until(() => /cannot be found right now/.test(find('.ct-panel')?.innerText), 'Not said that notes are away'); await sl(1500); if (count() !== was) throw Error('The total went from ' + was + ' to ' + count()); return 'away: ' + panel().slice(0, 300) + ' ' + fit()`, '19-folders-away-dark')
      shot(`click('.ct-panel [aria-label="Back to today"]'); await sl(1500); return 'away today: ' + bar() + ' ' + fit()`, '20-folders-away-today-light', { theme: 'light' })
    }
  }
}
fs.writeFileSync(file, JSON.stringify(steps))
fs.rmSync(path.join(path.dirname(library), 'Unplugged'), { recursive: true, force: true })
const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Fresh', '-Speed', '3', '-TimeoutSec', mode === 'film' ? '600' : '270']
if (process.argv.includes('--no-build')) {
  // A build of another mode will do when it is newer than the source: pictures of an older app would prove nothing.
  const newest = (d) => Math.max(0, ...fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => fs.statSync(path.join(e.parentPath, e.name)).mtimeMs))
  const own = path.join(dir, 'out')
  const built = ['look', 'few', 'reduced', 'big', 'memory', 'film'].map((m) => path.resolve('.shots', 'Time84' + m, 'out')).filter((d) => fs.existsSync(d) && newest(d) > newest('src')).sort((a, b) => newest(b) - newest(a))[0]
  assert(built, 'Every build is older than the source: run without --no-build')
  if (built !== own) fs.cpSync(built, own, { recursive: true, force: true })
  args.push('-NoBuild')
}
if (mode === 'reduced') args.push('-ReducedMotion')
if (mode === 'memory') args.push('-Memory')
const child = spawn('powershell.exe', args, { env: { ...process.env, CUDA_VISIBLE_DEVICES: '', ENSEMBLE_REMOTE_BIND: '127.0.0.1' } })
let out = ''
child.stdout.on('data', (d) => (out += d))
child.stderr.on('data', (d) => (out += d))
// The past of the chats, once the app has made them.
const data = path.join(os.tmpdir(), 'ensemble-demo-' + name)
const started = Date.now()
const wait = setInterval(() => {
  if (!lib) return
  let ids, who
  try {
    // What an earlier run left behind is not this one's.
    if (fs.statSync(path.join(data, 'chats.json')).mtimeMs < started) return
    const all = JSON.parse(fs.readFileSync(path.join(data, 'chats.json'), 'utf8'))
    const chats = Array.isArray(all) ? all : all.chats
    ids = ['Pricing for small shops', 'Checkout on phones', 'What florists told us'].map((t) => chats.find((c) => c.title === t).id)
    who = [...fs.readFileSync(path.join(data, 'accounts.json'), 'utf8').matchAll(/"id":\s*"([^"]+)"/g)].map((x) => x[1])
    // Only once the library's own record has begun: what happens next is then noticed as it would be.
    if (!fs.readdirSync(path.join(data, 'cortex')).some((x) => fs.existsSync(path.join(data, 'cortex', x, 'time.json')) && fs.statSync(path.join(data, 'cortex', x, 'time.json')).mtimeMs >= started)) return
  } catch {
    return
  }
  const [a, b, d] = ids
  const line = (n, agent) => JSON.stringify({ t: 'tool', ts: n.at + 900, agent, id: 't', name: 'mcp__team__vault_save', input: n.path, library, ok: true, ms: 12 })
  const of = (folder) => lib.own.filter((n) => n.path.startsWith(folder + '/'))
  const give = (chat, notes, agent) => {
    const at = path.join(data, 'chats', chat)
    fs.mkdirSync(at, { recursive: true })
    fs.writeFileSync(path.join(at, 'trace.jsonl'), notes.map((n) => line(n, agent)).join('\n') + '\n')
  }
  give(a, of('Pricing').slice(3, 40), who[0])
  give(b, of('Checkout').slice(5, 45), who[1] || who[0])
  give(d, of('Customers').slice(0, 30), who[2] || who[0])
  // The same chat also changed files in a folder of its own that has notes of the same names: that says nothing about this library.
  fs.appendFileSync(path.join(data, 'chats', d, 'trace.jsonl'), of('Pricing').map((n) => JSON.stringify({ t: 'tool', ts: n.at + 900, agent: who[0], id: 'f', name: 'FileChange', input: '', paths: [n.path], ok: true, ms: 9 })).join('\n') + '\n')
  fs.renameSync(path.join(library, 'Routines', 'Copy review.md'), path.join(library, 'Routines', 'Copy and tone review.md'))
  fs.rmSync(path.join(library, 'Design', 'Loose sketch.md'), { force: true })
  clearInterval(wait)
  if (!lost) return
  const ready = setInterval(() => {
    const offer = path.join(library, 'Pricing', 'Autumn offer.md')
    if (!fs.existsSync(offer) || !fs.readFileSync(offer, 'utf8').includes('Ready to delete.')) return
    clearInterval(ready)
    fs.rmSync(path.join(library, lost.path))
  }, 200)
  const pulled = setInterval(() => {
    const offer = path.join(library, 'Pricing', 'Autumn offer.md')
    if (!fs.existsSync(offer) || !fs.readFileSync(offer, 'utf8').includes('Ready to unplug.')) return
    clearInterval(pulled)
    const to = path.join(path.dirname(library), 'Unplugged')
    fs.mkdirSync(to, { recursive: true })
    for (const f of ['Old wiki', 'Checkout', 'Customers', 'Design']) fs.renameSync(path.join(library, f), path.join(to, f))
  }, 200)
  child.on('close', () => (clearInterval(ready), clearInterval(pulled)))
}, 200)
child.on('close', () => {
  clearInterval(wait)
  console.log(mode === 'film' ? out.split('\n').filter((l) => /error/.test(l)).slice(0, 5).join('\n') : out)
  if (mode === 'film') execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', '15', '-i', 'f%04d.png', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'time-travel.mp4'], { cwd: dir })
  console.log(dir)
  assert(!/\[script error\]|page error|renderer gone|TIMED OUT|LAYOUT|\[blank frame\]/.test(out), 'Something in the pictures needs a look')
})
