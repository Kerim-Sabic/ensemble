// Conversations of your agents on the Storage page (10.0) with the demo team: invented sizes, no real folder is
// looked at. Packs, unpacks, chooses the days with the keyboard, and says what went wrong.
//   node scripts/visual/records10.mjs [-NoBuild]
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'

const name = 'Records10'
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
rmSync(join(os.tmpdir(), `ensemble-demo-${name}`), { recursive: true, force: true })

const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async () => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.part = () => document.querySelector('[data-records]')
  window.button = (re) => [...part().querySelectorAll('button')].find((b) => re.test(b.getAttribute('aria-label') || b.textContent))
  window.need = (ok, what) => { if (!ok) throw new Error(what); return what }
  window.until = async (f, what) => { for (let i = 0; i < 60; i++) { if (f()) return what; await nap(100) } throw new Error(`waited in vain: ${what}`) }
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(500)
  }
  window.__storageLine = { name: 'C:', free: 9.4 * 1024 ** 3, level: 'tight', win: 27 * 1024 ** 3 }
  window.__ensemble.setState((s) => ({ storageTick: s.storageTick + 1 }))
  await until(() => document.querySelector('[data-storage-notice]'), 'the line is there')
  ;[...document.querySelectorAll('[data-storage-notice] button')].find((b) => /Make room/.test(b.textContent)).click()
  await until(() => part(), 'the part is there')
  await nap(700)
  part().scrollIntoView({ block: 'start' })
  const nameless = [...part().querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent).trim())
  need(!nameless.length, 'every button has a name')
  return part().textContent
}
const press = async () => {
  const said = []
  const thirty = [...part().querySelectorAll('[role=group] button')].find((b) => b.textContent.trim() === '30')
  thirty.focus()
  thirty.click()
  await until(() => { const b = [...part().querySelectorAll('[role=group] button')].find((x) => x.textContent.trim() === '30'); return ['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => b.getAttribute(a) === 'true') }, '30 days are chosen')
  button(/^Pack 23/).click()
  await until(() => /Packed/.test(part().textContent) && button(/^Unpack all/), 'packed, and the way back is there')
  need(button(/^Pack 0/).disabled && /Nothing to pack now/.test(part().textContent), 'nothing more to pack')
  need(/Northwind shop/.test(part().textContent) && !/Trade fair stand/.test(part().textContent), 'the open chats stay')
  said.push(part().textContent)
  part().scrollIntoView({ block: 'start' })
  return said.join(' | ')
}
const back = async () => {
  button(/^Unpack all/).click()
  await until(() => button(/^Pack 23/) && !button(/^Unpack all/), 'all back')
  return 'all back'
}
const wide = async () => {
  part().scrollIntoView({ block: 'start' })
  const o = [...part().querySelectorAll('*')].filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow === 'visible')
  need(!o.length, 'nothing sticks out')
  return `nothing sticks out at ${innerWidth}`
}
const steps = [
  { size: [1440, 960], theme: 'light', wait: 1500 },
  { js: js(start), wait: 300, shot: 'part-light-1440.png' },
  { theme: 'dark', wait: 400, js: js(press), shot: 'packed-dark-1440.png' },
  { size: [1040, 760], theme: 'light', wait: 400, js: js(wide), shot: 'packed-light-1040.png' },
  { js: js(back) },
  { size: [1920, 1080], theme: 'dark', wait: 400, js: js(wide), shot: 'part-dark-1920.png' },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Speed', '0.1', '-TimeoutSec', '90', ...process.argv.slice(2)], { encoding: 'utf8', windowsHide: true })
console.log(out)
console.log(dir)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out)) process.exitCode = 1
