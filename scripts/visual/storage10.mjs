// The Storage page and the one line in the sidebar (10.0), from start to finish with the demo team: an invented
// computer, no real folder is looked at. It presses every button, uses the keyboard, and says what went wrong.
//   node scripts/visual/storage10.mjs [-NoBuild]
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'

const name = 'Storage10'
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
rmSync(join(os.tmpdir(), `ensemble-demo-${name}`), { recursive: true, force: true })

const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async () => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.page = () => document.querySelector('[data-storage]')
  window.button = (re, on = page()) => [...on.querySelectorAll('button')].find((b) => re.test(b.getAttribute('aria-label') || b.textContent))
  window.need = (ok, what) => { if (!ok) throw new Error(what); return what }
  window.until = async (f, what) => { for (let i = 0; i < 60; i++) { if (f()) return what; await nap(100) } throw new Error(`waited in vain: ${what}`) }
  window.lead = () => page().querySelector('p').textContent
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(500)
  }
  need(!document.querySelector('[data-storage-notice]'), 'no line while there is room')
  window.__storageLine = { name: 'C:', free: 9.4 * 1024 ** 3, level: 'tight', win: 27 * 1024 ** 3, kept: { name: 'trade-fair-render', bytes: 2.1 * 1024 ** 3, days: 2, others: 0 } }
  window.__ensemble.setState((s) => ({ storageTick: s.storageTick + 1 }))
  await until(() => document.querySelector('[data-storage-notice]'), 'the line is there')
  return document.querySelector('[data-storage-notice]').textContent
}
/** The message is written first, then the folder is chosen: named after it, beside the others. */
const project = async (press) => {
  const menu = async () => {
    const t = [...document.querySelectorAll('button')].find((b) => /^Working in /.test(b.getAttribute('aria-label') || ''))
    t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    await until(() => document.querySelector('[role=menu]'), 'the menu')
    await nap(500)
    return [...document.querySelectorAll('[role=menuitem]')]
  }
  if (!press) {
    const none = (await menu()).find((x) => /^New project/.test(x.textContent))
    need(none?.hasAttribute('data-disabled') && /Write what it is first/.test(none.textContent), 'without words it says what it needs')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await until(() => !document.querySelector('[role=menu]'), 'closed')
    const box = document.querySelector('textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Make a one-page website for a small flower shop: what it sells, three prices, the opening hours.')
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await nap(900)
    return (await menu()).map((x) => x.textContent).join(' | ')
  }
  const it = [...document.querySelectorAll('[role=menuitem]')].find((x) => /^New project/.test(x.textContent))
  need(/flower-shop-website/.test(it.textContent), 'the folder is named before it is made')
  it.click()
  await until(() => /flower-shop-website/.test([...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || '').join()), 'the chat works in the new folder')
  need(/flower shop/.test(document.querySelector('textarea').value), 'the message came along')
  const again = (await menu()).find((x) => /^The folder it has/.test(x.textContent))
  need(again, 'asked again it is the folder it has')
  const said = again.textContent
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await nap(400)
  return said
}
const open = async () => {
  button(/Make room/, document.querySelector('[data-storage-notice]')).click()
  await until(() => page()?.querySelector('ul'), 'the page opens from the line')
  await nap(700)
  const nameless = [...page().querySelectorAll('button,[role=switch],[role=meter]')].filter((b) => !(b.getAttribute('aria-label') || b.textContent).trim())
  need(!nameless.length, 'everything that can be used has a name')
  const names = [...page().querySelectorAll('button[aria-label],[role=switch]')].map((b) => b.getAttribute('aria-label'))
  need(new Set(names).size === names.length, 'and no two have the same one')
  const box = document.querySelector('input[aria-label="Search settings"]')
  const ask = (q) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, q); box.dispatchEvent(new Event('input', { bubbles: true })) }
  for (const q of ['disk', 'cache', 'free space', 'recycle bin']) { ask(q); await until(() => page(), `searching for ${q} finds the page`) }
  ask('bluebird')
  await until(() => !page(), 'and something else does not')
  ask('')
  await nap(300)
  const nav = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim().startsWith('Memory and storage'))
  nav.click()
  await until(() => page(), 'back on the page')
  return lead()
}
/** Every press, and what the page says after it. */
const press = async () => {
  const said = []
  const before = lead()
  button(/^Clean: What Docker/).click()
  await until(() => !button(/^Clean: What Docker/), 'what Docker kept is gone from the list')
  need(lead() !== before, 'the first sentence counts it')
  const always = [...page().querySelectorAll('[role=switch],input[type=checkbox]')].find((x) => /pip/i.test(x.getAttribute('aria-label')))
  const was = always.getAttribute('aria-checked') ?? String(always.checked)
  always.click()
  await until(() => { const x = [...page().querySelectorAll('[role=switch],input[type=checkbox]')].find((y) => /pip/i.test(y.getAttribute('aria-label'))); return (x.getAttribute('aria-checked') ?? String(x.checked)) !== was }, 'Always stays on')
  const files = [...page().querySelectorAll('button[aria-expanded]')].find((b) => /large files/.test(b.textContent))
  files.focus()
  files.click()
  await until(() => button(/^Put trade-fair \(1\)/), 'the files are shown')
  button(/^Put trade-fair \(1\)/).click()
  await until(() => !button(/^Put trade-fair \(1\)/), 'the double one is in the bin')
  const third = lead()
  button(/^Move wedding-raw/).click()
  await until(() => !button(/^Move wedding-raw/), 'the film is on the other drive')
  need(lead() !== third, 'moving makes room')
  const packages = [...page().querySelectorAll('button[aria-expanded]')].find((b) => /Installed packages/.test(b.textContent))
  packages.click()
  await nap(300)
  need(!button(/^Put northwind-shop/), 'packages of projects are explained, not offered')
  need(button(/^Put trade-fair-render/) && !button(/^Move trade-fair-render/) && /Kept for 2 more days, as promised/.test(page().textContent), 'what is kept as promised says so and can be let go')
  button(/^Put trade-fair-render/).scrollIntoView({ block: 'center' })
  said.push(lead())
  return said.join(' | ')
}
const wide = async () => {
  page().scrollIntoView({ block: 'start' })
  const o = [...document.querySelectorAll('[data-storage] *')].filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow === 'visible')
  need(!o.length, 'nothing sticks out')
  return `nothing sticks out at ${innerWidth}`
}
const steps = [
  { size: [1440, 960], theme: 'light', wait: 1500 },
  { js: js(start), wait: 300, shot: 'line-light-1440.png' },
  { theme: 'dark', wait: 400, shot: 'line-dark-1440.png' },
  { theme: 'light', wait: 300, js: js(project, false), shot: 'project-light-1440.png' },
  { js: js(project, true) },
  { theme: 'light', js: js(open), shot: 'page-light-1440.png' },
  { size: [1040, 760], theme: 'dark', wait: 400, js: js(press), shot: 'after-dark-1040.png' },
  { js: js(wide) },
  { size: [1920, 1080], wait: 400, js: js(wide), shot: 'after-dark-1920.png' },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Speed', '0.1', '-TimeoutSec', '90', ...process.argv.slice(2)], { encoding: 'utf8', windowsHide: true })
console.log(out)
console.log(dir)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out)) process.exitCode = 1
