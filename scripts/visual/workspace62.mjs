// Reuse the demo project's real local files and menu path from the Deliverables check.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Workspace' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)
const steps = JSON.parse(readFileSync('scripts/visual/auto-preview57.json', 'utf8')).slice(0, 5)
// Keep the fixture unchanged and exercise actual window scrolling inside the sandbox.
const sample = readFileSync('scripts/visual/northwind57/index.html', 'utf8')
writeFileSync(resolve(dir, 'index.html'), sample.replace('</body>', '<div style="height:850px"></div></body>'))
writeFileSync(resolve(dir, 'Dispatch.md'), readFileSync('scripts/visual/northwind57/Dispatch.md'))
steps[1].js = steps[1].js.replace('scripts/visual/northwind57', '.shots/' + name)
async function edit() {
  window.panel = () => $('[data-file-preview]')
  window.press = t => {
    const b = [...panel().querySelectorAll('button')].find(b => b.innerText.trim() === t)
    expect(b && !b.disabled, t + ' unavailable: ' + panel().innerText)
    b.click()
  }
  window.write = (el, text) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  write($('.composer textarea'), 'Keep the totals as they are.')
  press('Edit')
  await sl(300)
  const field = panel().querySelector('textarea')
  const src = panel().querySelector('iframe').src
  expect(field.value.includes('Dispatch report'), 'Wrong page')
  write(field, field.value.replace('Dispatch report', 'Weekly dispatch'))
  await sl(800)
  expect(panel().innerText.includes('Unsaved changes') && panel().querySelector('iframe').src !== src, 'Frame did not refresh')
  expect(panel().scrollWidth <= panel().clientWidth, 'Overflow')
  return 'Sandboxed live edit ' + preview()
}
async function pin() {
  press('Close')
  await sl(240)
  press('Keep working')
  await sl(150)
  expect(panel().querySelector('textarea').value.includes('Weekly dispatch'), 'Edit lost')
  press('Deliverables')
  await sl(180)
  press('Discard')
  await sl(450)
  const last = $$('button').find(b => b.innerText.includes('Last opened in this project'))
  expect(last, 'No recent document')
  last.click()
  await sl(700)
  expect(preview() === 390, 'Width lost')
  press('Feedback')
  await sl(200)
  const el = $('[aria-label="Pin feedback on the preview"]')
  el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 109 }))
  await sl(350)
  const r = el.getBoundingClientRect()
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * .7, clientY: r.top + r.height * .16, detail: 1 }))
  await sl(200)
  expect($('[data-pin]'), 'No pin')
  write(panel().querySelector('input'), 'Increase the contrast of the bars here.')
  await sl(240)
  return 'Restored phone size and pinned'
}
async function feedback() {
  press('Add to draft')
  await sl(450)
  const text = $('.composer textarea').value
  expect(text.includes('0, 109'), 'Scroll offset missing: ' + text)
  expect(text.startsWith('Keep the totals') && text.includes('index.html') && text.includes('70%') && text.includes('16%') && text.includes('contrast') && !text.includes('<html'), 'Feedback draft failed: ' + text)
  S().setModal({ kind: 'preview', chatId: S().chatId, path: 'Dispatch.md' })
  await sl(600)
  press('Edit')
  await sl(280)
  const el = panel().querySelector('textarea')
  write(el, el.value.replace('Northwind dispatch', 'Weekly dispatch'))
  await sl(600)
  expect(panel().querySelector('article h1')?.innerText === 'Weekly dispatch', 'Markdown did not update')
  return 'Feedback preserved draft and Markdown refreshed'
}
steps.push(
  { js: 'return await (' + edit + ')()', shot: 'edit-small-light.png' },
  { keys: ['Ctrl+K'], wait: 180 },
  { theme: 'dark', wait: 400, shot: 'edit-small-dark.png' },
  { size: [1440, 900], wait: 470, shot: 'edit-large-dark.png' },
  { theme: 'light', js: "press('Phone');await sl(540);return preview()", shot: 'edit-large-light.png' },
  { js: 'return await (' + pin + ')()', shot: 'feedback.png' },
  { theme: 'dark', js: 'return await (' + feedback + ')()', shot: 'markdown.png' },
)
const script = resolve(dir, 'check.json')
writeFileSync(script, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '90'], { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || !out.includes('Feedback preserved draft') ||
  steps.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
