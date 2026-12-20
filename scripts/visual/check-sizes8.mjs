// Check sizes on a saved HTML deliverable, through the real window and the real locked preview.
// Demo data only: the project is a folder of pages written under .shots, the app's data and TEMP
// stay there too, nothing is sent and no file is written by the app.
//   node scripts/visual/check-sizes8.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'CheckSizes' + Date.now()
const dir = resolve('.shots', name)
const site = resolve(dir, 'site')
const temp = resolve(dir, 'tmp')
mkdirSync(site, { recursive: true })
mkdirSync(temp, { recursive: true })
console.log(dir)

// The price list keeps a desktop width on a phone only: 20 px of padding and a 600 px table make
// the page 620 px wide. The page is taller than every viewport, so the preview's 10 px scrollbar
// leaves 380 px of a 390 px viewport: 240 px of overflow there and none at 768 or 1280.
const DEFECT = '@media (max-width:600px){main{padding:0 20px 56px}table{width:600px}}'
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Northwind Roasters</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#f6f2ea;color:#1f2a24;font:16px/1.55 system-ui,sans-serif}
  header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px clamp(20px,5vw,72px);border-bottom:1px solid #ddd5c6}
  header b{font:600 20px Georgia,serif}
  nav{display:flex;gap:22px;font-size:14px;color:#55635b}
  main{padding:0 clamp(20px,5vw,72px) 72px}
  h1{font:500 clamp(34px,6vw,68px)/1.04 Georgia,serif;margin:44px 0 14px;max-width:14ch}
  .lede{max-width:52ch;color:#55635b;margin:0 0 28px}
  .photo{display:block;width:100%;height:auto;aspect-ratio:16/7;object-fit:cover;border-radius:16px}
  h2{font:500 24px Georgia,serif;margin:48px 0 16px}
  table{width:100%;border-collapse:collapse;background:#fff;border-radius:14px;overflow:hidden;font-size:15px}
  th,td{padding:14px 18px;text-align:left;border-bottom:1px solid #ece6da}
  th{font-weight:600;color:#55635b;font-size:13px}
  td:last-child,th:last-child{text-align:right}
  ${DEFECT}
  .notes{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:20px}
  .notes div{background:#fff;border-radius:14px;padding:18px}
  .notes b{display:block;margin-bottom:4px}
  footer{padding:24px clamp(20px,5vw,72px);color:#55635b;font-size:14px;border-top:1px solid #ddd5c6}
</style>
</head>
<body>
<header><b>Northwind Roasters</b><nav><span>Beans</span><span>Subscriptions</span><span>Visit</span></nav></header>
<main>
  <h1>Roasted on Tuesday, at your door by Friday.</h1>
  <p class="lede">Small batches from three farms we know by name. Pick a bag below or let us choose for you each month.</p>
  <img class="photo" src="https://images.example/northwind/roastery.jpg" alt="The roastery on a weekday morning">
  <h2>This week's beans</h2>
  <table>
    <tr><th>Bean</th><th>Tastes like</th><th>250 g</th></tr>
    <tr><td>Harbor blend</td><td>Cocoa, toasted almond</td><td>$14</td></tr>
    <tr><td>Riverside, Colombia</td><td>Red apple, caramel</td><td>$17</td></tr>
    <tr><td>Old Town decaf</td><td>Brown sugar, orange peel</td><td>$16</td></tr>
    <tr><td>Kayon Mountain, Ethiopia</td><td>Peach, jasmine</td><td>$19</td></tr>
  </table>
  <div class="notes">
    <div><b>Free delivery over $30</b>Orders before noon leave the same day.</div>
    <div><b>Ground to order</b>Tell us how you brew and we grind for it.</div>
    <div><b>Pause any time</b>Subscriptions skip a month with one click.</div>
  </div>
</main>
<footer>Northwind Roasters · 12 Harbor Lane · Open 7 to 4</footer>
</body>
</html>
`
const files = {
  'index.html': page,
  // The control: the same page without the phone-only width.
  'clean.html': page.replace(DEFECT, ''),
  // A page that takes the checks port away, so no numbers can arrive.
  'silent.html': page.replace(DEFECT, '').replace('</head>', '<script>addEventListener("message",e=>{const p=e.ports&&e.ports[0];if(p)p.close()})</script></head>'),
  // No doctype and a minimum width: at 390 px the page reports 700 px of room, which cannot be that viewport's.
  'quirks.html': page.replace(/^<!doctype html>\s*/, '').replace(DEFECT, 'html{min-width:700px}'),
  // A strip that keeps growing and starting over: always wider than a phone or tablet, by a changing amount, and never wider than 1280.
  'moving.html': page.replace(DEFECT, '').replace('</main>', '<div id="strip" style="height:8px;width:800px;background:#267c60"></div></main><script>let w=800;setInterval(()=>{w=w>=1100?800:w+50;document.getElementById("strip").style.width=w+"px"},100)</script>'),
}
for (const [file, text] of Object.entries(files)) writeFileSync(resolve(site, file), text)

async function open() {
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.$ = s => document.querySelector(s)
  window.$$ = s => [...document.querySelectorAll(s)]
  window.S = () => window.__ensemble.getState()
  window.expect = (x, m) => { if (!x) throw Error(m) }
  window.panel = () => $('[data-file-preview]')
  window.sizes = () => $('[data-size-check]')
  window.until = async (what, test, ms = 20000) => {
    for (const end = Date.now() + ms; ;) {
      const value = test()
      if (value) return value
      if (Date.now() > end) throw Error('Timed out: ' + what + ' · ' + (panel()?.innerText || 'no preview').replace(/\s+/g, ' ').slice(0, 500))
      await sl(50)
    }
  }
  window.button = t => panel() && [...panel().querySelectorAll('button')].find(b => b.innerText.trim() === t)
  window.press = t => {
    const b = button(t)
    expect(b && !b.disabled, t + ' unavailable: ' + panel()?.innerText)
    b.click()
  }
  window.write = (el, text) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  window.frames_ = () => [...panel().querySelectorAll('iframe')]
  window.main = () => frames_().find(f => !f.closest('[data-size-check]'))
  window.probe = () => sizes()?.querySelector('iframe')
  window.rows = () => [...sizes().querySelectorAll('[data-size]')].map(b => b.innerText.replace(/\s+/g, ' ').trim())
  window.row = w => sizes().querySelector('[data-size="' + w + '"]')
  window.finished = (ms = 40000) => until('size check to finish', () => sizes() && !/Measuring|Waiting/.test(sizes().innerText), ms)
  window.show = async file => {
    if (panel()) { press('Deliverables'); await sl(150); if (button('Discard')) { press('Discard'); await sl(150) } }
    const b = await until('file list', () => $('[data-deliverables] button[title="' + file + '"]'))
    b.click()
    await until(file + ' preview', () => panel()?.querySelector('iframe')?.src.startsWith('ensemble-app://') && panel().innerText.includes(file))
    await sl(500)
  }
  for (let i = 0; i < 9; i++) {
    const b = $$('button').find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(850)
  }
  expect($('.composer'), 'No composer')
  localStorage.setItem('ensemble.network.open', '0')
  const chat = await window.ensemble.createChat({ cwd: SITE, title: 'Check the Northwind Roasters page' })
  await sl(500)
  await S().openChat(chat.id)
  await sl(1500)
  const list = ['index.html', 'clean.html', 'silent.html', 'quirks.html', 'moving.html'].map(path => ({ path, status: 'added', added: 60 }))
  window.__ensemble.setState({ changes: { ...S().changes, [chat.id]: { repo: true, branch: 'site', files: list } } })
  await sl(200)
  write($('.composer textarea'), 'Keep the prices as they are.')
  S().setModal({ kind: 'deliverables', chatId: chat.id })
  await show('index.html')
  expect(frames_().length === 1 && main().sandbox.value === 'allow-scripts', 'Expected one locked preview')
  expect(button('Check sizes') && button('Full width') && button('Phone') && button('Preview') && button('Edit') && button('Feedback'), 'A control is missing: ' + panel().innerText)
  return 'Opened index.html at ' + main().clientWidth + ' px'
}

async function measure() {
  const before = main().src
  const kept = () => JSON.stringify(Object.entries(localStorage).sort())
  const stored = kept()
  const started = performance.now()
  press('Check sizes')
  await until('the temporary frame', () => probe()?.src.startsWith('ensemble-app://'))
  const first = probe()
  expect(first.sandbox.value === 'allow-scripts' && first.clientWidth === 390 && first.clientHeight === 844, 'First viewport is not 390 × 844: ' + first.clientWidth + ' × ' + first.clientHeight)
  expect(frames_().length === 2, 'Expected the preview and one temporary frame, found ' + frames_().length)
  expect(panel().querySelector('[inert] textarea, [inert] iframe'), 'The covered preview can still be used')
  let most = 0
  const seen = new Set()
  await until('size check to finish', () => {
    most = Math.max(most, frames_().length)
    if (probe()) seen.add(probe().clientWidth + '×' + probe().clientHeight)
    return !/Measuring|Waiting/.test(sizes().innerText)
  }, 40000)
  const took = ((performance.now() - started) / 1000).toFixed(1)
  const text = rows()
  expect(most === 2, 'More than one temporary frame at once: ' + most)
  expect(['390×844', '768×1024', '1280×800'].every(s => seen.has(s)), 'A size was not loaded at its true viewport: ' + [...seen])
  expect(text[0] === 'Phone 390 × 844 240 px too wide', 'Phone: ' + text[0])
  expect(text[1] === 'Tablet 768 × 1024 Fits' && text[2] === 'Desktop 1280 × 800 Fits', 'Wide control: ' + text.slice(1))
  expect(text.length === 4 && /^Current preview \d+ × \d+ Fits$/.test(text[3]), 'Current width: ' + text[3])
  expect(sizes().innerText.includes('Too wide at 1 of 4 sizes.'), 'Verdict: ' + sizes().innerText)
  expect(sizes().innerText.includes('1 image did not load in this offline preview and may be fine in a browser.'), 'Offline image wording')
  expect(sizes().innerText.includes('Not a device or browser test.'), 'Limits missing')
  expect(row(390).getAttribute('aria-pressed') === 'true', 'The size with the problem is not shown')
  await until('the phone viewport', () => probe()?.clientWidth === 390 && probe().clientHeight === 844)
  const shown = probe().getBoundingClientRect()
  const scale = shown.width / 390
  expect(scale > 0.2 && scale <= 1 && Math.abs(shown.height / 844 - scale) < 0.01, 'Not scaled evenly: ' + shown.width + ' × ' + shown.height)
  expect(main().src === before && main().isConnected, 'The preview underneath was reloaded')
  expect(kept() === stored, 'The check stored something')
  expect(panel().scrollWidth <= panel().clientWidth, 'The dialog overflows')
  expect(button('Draft fix request') && !button('Draft fix request').disabled, 'No fix request offered')
  return text.join(' | ') + ' | 4 sizes in ' + took + ' s, phone shown at ' + Math.round(scale * 100) + '%'
}

async function inspect() {
  row(1280).click()
  await until('the desktop viewport', () => probe()?.clientWidth === 1280 && probe().clientHeight === 800)
  const r = probe().getBoundingClientRect()
  const stage = sizes().lastElementChild.getBoundingClientRect()
  expect(r.width <= stage.width && r.height <= stage.height && r.left >= stage.left, 'The desktop viewport does not fit its stage')
  expect($('[data-size-shown]').innerText.includes('1280 × 800 px viewport') && /shown at \d+%/.test($('[data-size-shown]').innerText), 'Caption: ' + $('[data-size-shown]').innerText)
  expect(frames_().length === 2 && rows()[0].includes('240 px too wide'), 'Inspecting changed the results')
  const fitted = $('[data-size-shown]').innerText + ' · ' + Math.round(r.width) + ' × ' + Math.round(r.height) + ' on screen'
  // Actual size shows the same frame pixel for pixel and scrolls the stage instead of the page.
  const frame = probe()
  press('Actual size')
  await until('actual size', () => Math.round(probe().getBoundingClientRect().width) === 1280)
  expect(probe() === frame && $('[data-size-shown]').innerText.includes('shown at 100%'), 'Actual size reloaded the page')
  const area = probe().closest('.overflow-auto')
  expect(area && area.scrollWidth > area.clientWidth && panel().scrollWidth <= panel().clientWidth, 'Actual size cannot be scrolled inside the stage')
  press('Fit')
  await until('fit', () => Math.round(probe().getBoundingClientRect().width) === Math.round(r.width))
  return fitted
}

async function phone() {
  row(390).click()
  await until('the phone viewport', () => probe()?.clientWidth === 390)
  await sl(500)
  return $('[data-size-shown]').innerText
}

async function leave() {
  // Escape (sent as a real key by the runner before this step) closes the check, not the dialog.
  await until('the check to close', () => panel() && !sizes())
  expect(frames_().length === 1 && !panel().querySelector('[inert]'), 'The preview did not come back')
  expect($('.composer textarea').value === 'Keep the prices as they are.', 'Draft changed')
  // Cancel in the middle of a run: nothing is left behind and nothing arrives later.
  press('Check sizes')
  await until('a run', () => sizes()?.innerText.includes('Measuring'))
  press('Cancel')
  await sl(120)
  expect(!sizes() && frames_().length === 1, 'Cancel left a frame')
  // Escape in the middle of a run ends the run and keeps the dialog.
  press('Check sizes')
  await until('a run', () => sizes()?.innerText.includes('Measuring'))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await sl(120)
  expect(panel() && !sizes() && frames_().length === 1, 'Escape during a run closed the dialog or left a frame')
  // A run that is still going when another file opens must not reach it.
  press('Check sizes')
  await until('a run', () => sizes()?.innerText.includes('Measuring'))
  await show('clean.html')
  expect(!sizes() && button('Check sizes').getAttribute('aria-pressed') === 'false', 'A check followed the person to another file')
  await sl(2600)
  expect(!sizes() && frames_().length === 1 && !panel().innerText.includes('too wide'), 'Stale results appeared: ' + panel().innerText)
  press('Check sizes')
  await finished()
  const text = rows()
  expect(text.length === 4 && text.every(t => t.endsWith('Fits')), 'Control page: ' + text)
  expect(sizes().innerText.includes('Fits at all 4 sizes.') && !button('Draft fix request'), 'A request was offered for a page that fits')
  return 'Escape, Cancel and a file switch left nothing behind | clean.html: ' + text.join(' | ')
}

async function silent() {
  await show('silent.html')
  press('Check sizes')
  await finished()
  const text = rows()
  expect(text.length === 4 && text.every(t => t.endsWith('Could not be measured')), 'Silent page: ' + text)
  expect(sizes().innerText.includes('This page could not be measured.') && !button('Draft fix request'), 'A silent page was given a result')
  expect(probe()?.clientWidth === 390 && button('Check again'), 'The page can no longer be looked at or checked again')
  return 'silent.html: ' + text.join(' | ')
}

async function unsure() {
  await show('quirks.html')
  const started = performance.now()
  press('Check sizes')
  await until('the first size to be given up', () => sizes() && row(390).innerText.includes('Could not be measured'))
  const gaveUp = performance.now() - started
  await finished()
  const text = rows()
  expect(text[0] === 'Phone 390 × 844 Could not be measured' && gaveUp < 4000, 'A width the page did not report was accepted or waited on: ' + text[0] + ' after ' + Math.round(gaveUp) + ' ms')
  expect(text[1] === 'Tablet 768 × 1024 Fits' && text[2] === 'Desktop 1280 × 800 Fits' && text[3].endsWith('Fits'), 'The sizes after it were not measured: ' + text)
  expect(sizes().innerText.includes('No overflow at the 3 of 4 sizes measured.') && !button('Draft fix request'), 'Verdict: ' + sizes().innerText)
  return 'quirks.html: ' + text.join(' | ') + ' | gave up on 390 after ' + (gaveUp / 1000).toFixed(1) + ' s'
}

async function moving() {
  await show('moving.html')
  press('Check sizes')
  await finished(60000)
  const text = rows()
  expect(/^Phone 390 × 844 Kept changing · up to \d+ px too wide$/.test(text[0]), 'Moving phone: ' + text[0])
  expect(/^Tablet 768 × 1024 Kept changing · up to \d+ px too wide$/.test(text[1]), 'Moving tablet: ' + text[1])
  expect(text[2] === 'Desktop 1280 × 800 Fits', 'Moving desktop: ' + text[2])
  expect(sizes().innerText.includes('Too wide at 2 of 4 sizes.'), 'Verdict: ' + sizes().innerText)
  return 'moving.html: ' + text.join(' | ')
}

async function unsaved() {
  await show('index.html')
  press('Edit')
  await sl(300)
  window.field = panel().querySelector('textarea')
  window.original = field.value
  write(field, original.replace('table{width:600px}', 'table{width:700px}'))
  await until('the unsaved state', () => panel().innerText.includes('Unsaved changes'))
  await sl(500)
  press('Check sizes')
  await finished()
  expect(rows()[0] === 'Phone 390 × 844 340 px too wide', 'The edit was not what was measured: ' + rows()[0])
  expect(sizes().innerText.includes('Your edit') && button('Draft fix request').disabled && sizes().innerText.includes('Save a copy first'), 'An unsaved edit could be sent for fixing')
  field.focus()
  expect(document.activeElement !== field && field.closest('[inert]'), 'The covered editor can still be typed in')
  expect(button('Save a copy…') && !button('Save a copy…').disabled && panel().scrollWidth <= panel().clientWidth, 'Saving is out of reach: ' + panel().innerText)
  // The preview underneath is the same width as the fourth size. Its own page check, which has been
  // running since the edit, must agree with the fresh frame to the pixel.
  const fresh = /^Current preview (\d+) × \d+ (\d+) px too wide$/.exec(rows()[3])
  const issues = [...panel().querySelectorAll('footer button')].find(b => /issues?$/.test(b.innerText.trim()))
  issues.click()
  const live = /Content extends (\d+) px beyond this preview width \((\d+) px\)/.exec((await until('the page checks', () => $('[data-findings]'))).innerText)
  issues.click()
  expect(fresh && live && fresh[2] === live[1] && +fresh[1] - +live[2] === 10, 'The fresh frame and the open preview disagree: ' + rows()[3] + ' / ' + live)
  return rows()[0] + ' as an unsaved edit, with no request until a copy is saved | ' + rows()[3] + ', as the open preview reports'
}

async function stale() {
  // The numbers belong to the text that was measured. A change to it removes them and keeps the edit.
  write(field, field.value.replace('table{width:700px}', 'table{width:800px}'))
  await until('old results to go', () => !sizes())
  expect(panel().querySelector('textarea').value.includes('table{width:800px}') && panel().innerText.includes('Unsaved changes'), 'The edit was lost')
  write(field, original)
  await until('the saved state', () => !panel().innerText.includes('Unsaved changes'))
  await sl(500)
  // Side by side: the working version is measured, and choosing a view ends the check.
  press('Compare')
  await until('two versions', () => frames_().length === 2)
  press('Check sizes')
  await finished()
  await until('the size with the problem to be shown', () => probe()?.clientWidth === 390)
  expect(rows()[0] === 'Phone 390 × 844 240 px too wide' && frames_().length === 3, 'Comparison: ' + rows()[0] + ', ' + frames_().length + ' frames')
  press('Preview')
  await until('the check to end', () => !sizes() && frames_().length === 1)
  // At the phone width the current preview is one of the three sizes already.
  press('Phone')
  await until('the phone preview', () => main().clientWidth === 390)
  press('Check sizes')
  await finished()
  expect(rows().length === 3 && rows()[0] === 'Phone 390 × 844 240 px too wide', 'Phone preview: ' + rows())
  press('Full width')
  await until('the check to end', () => !sizes() && main().clientWidth > 390)
  // A project that changes underneath ends the check and turns it off.
  press('Check sizes')
  await until('a run', () => sizes())
  const id = S().chatId
  const cwd = S().chats.find(c => c.id === id).cwd
  const move = to => window.__ensemble.setState({ chats: S().chats.map(c => c.id === id ? { ...c, cwd: to } : c) })
  move(cwd + '-elsewhere')
  await until('the check to end', () => !sizes())
  expect(button('Check sizes').disabled && panel().innerText.includes('The project changed'), 'A check stayed on after the project changed')
  move(cwd)
  await until('the project to return', () => !button('Check sizes').disabled)
  // Without the channel the numbers travel on, a check says so instead of guessing.
  const channel = window.MessageChannel
  window.MessageChannel = undefined
  press('Check sizes')
  await finished()
  window.MessageChannel = channel
  expect(rows().every(t => t.endsWith('Could not be measured')) && !button('Draft fix request'), 'A check without its channel reported numbers: ' + rows())
  press('Check again')
  await until('a new run', () => /Measuring/.test(sizes().innerText))
  await finished()
  expect(rows()[0] === 'Phone 390 × 844 240 px too wide' && rows().length === 4, 'Check again: ' + rows())
  expect(field.value === original && !panel().innerText.includes('Unsaved changes'), 'The file text changed')
  return 'Results ended with typing, a view change, a project change and a missing channel; Check again measured ' + rows()[0]
}

async function request() {
  const sent = () => Object.entries(S().items).filter(([key]) => key.startsWith(S().chatId + ':')).reduce((n, [, list]) => n + list.length, 0)
  const before = sent()
  press('Draft fix request')
  await until('the dialog to close', () => !panel())
  await sl(500)
  const text = $('.composer textarea').value
  expect(text.startsWith('Keep the prices as they are.\n\nFix the sideways overflow in "index.html".'), 'The draft was not kept: ' + text.slice(0, 160))
  for (const part of [
    '- Phone, 390 × 844 px: content is 620 px wide where 380 px fit (a scrollbar takes 10 px), so it overflows sideways by 240 px.',
    '- Tablet, 768 × 1024 px: no sideways overflow.',
    '- Desktop, 1280 × 800 px: no sideways overflow.',
    '- Current preview, ',
    '1 image did not load in the offline preview',
    'may be fine in a browser',
    'not a device or browser test',
    'load the page again at 390, 768 and 1280 px wide, measure the sideways overflow at each and tell me the numbers.',
  ]) expect(text.includes(part), 'Missing from the request: ' + part + '\n' + text)
  expect(!/[<>]|Northwind|Roasted|roastery/.test(text.slice(text.indexOf('Fix the'))), 'Page text reached the request')
  await sl(1200)
  expect($('.composer textarea').value === text, 'The draft was sent or changed')
  expect(sent() === before && !document.body.innerText.includes('Fix the sideways overflow'), 'Something was sent')
  return JSON.stringify(text)
}

const run = fn => 'return await (' + fn + ')()'
const steps = [
  { size: [960, 700], theme: 'light', wait: 1750 },
  { js: 'const SITE=' + JSON.stringify(site) + ';' + run(open) },
  { js: run(measure), wait: 400, shot: 'compact-light.png' },
  { theme: 'dark', wait: 450, shot: 'compact-dark.png' },
  { size: [1440, 900], js: run(inspect), wait: 500, shot: 'large-dark.png' },
  { theme: 'light', js: run(phone), wait: 400, shot: 'large-light.png' },
  { keys: ['Escape'], wait: 200 },
  { js: run(leave), wait: 400, shot: 'control-fits.png' },
  { js: run(silent), wait: 400, shot: 'not-measured.png' },
  { js: run(unsure), wait: 400, shot: 'part-measured.png' },
  { js: run(moving), wait: 400, shot: 'kept-changing.png' },
  { size: [960, 700], js: run(unsaved), wait: 400, shot: 'unsaved-edit.png' },
  { size: [960, 620], wait: 500, js: "expect(panel().scrollWidth <= panel().clientWidth && button('Draft fix request') && button('Check again'), 'The smallest window loses a control');return 'Smallest window ' + innerWidth + ' × ' + innerHeight", shot: 'smallest.png' },
  { size: [960, 700], wait: 300 },
  { js: run(stale) },
  { js: run(request), wait: 400, shot: 'draft.png' },
]
const script = resolve(dir, 'check.json')
writeFileSync(script, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '300'],
  { encoding: 'utf8', env: { ...process.env, TEMP: temp, TMP: temp } })
// The page's one web image is refused by the preview on every load, as it should be. Say so once.
const lines = out.split(/\r?\n/)
const refused = lines.filter(line => line.includes('violates the following Content Security Policy')).length
console.log(lines.filter(line => !line.includes('violates the following Content Security Policy')).join('\n').trim())
console.log(refused + ' loads of the web image were refused by the offline preview')
const unchanged = Object.entries(files).every(([file, text]) => readFileSync(resolve(site, file), 'utf8') === text)
if (!unchanged) console.log('A project file was changed')
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|\[blank frame\]/i.test(out) || !unchanged || !out.includes('Fix the sideways overflow in') ||
  steps.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
