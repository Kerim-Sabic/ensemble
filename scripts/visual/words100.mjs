// Two pictures of the README and the guide for 10.0, taken from the demo: a page that grows beside the chat, and
// the finished one. Demo mode only: a scripted team and made-up names.
//   node scripts/visual/words100.mjs [-NoBuild]
// Pictures go to .shots/Words100/. Keep the growing-N.png that shows the page with its look while the team still
// works as docs/screenshots/grows.png, and done(-dark).png as result-beside(-dark).png.
// The others in docs/screenshots come from: first100.mjs found (first-minute, line-of-time), safe10.mjs (going-out)
// and storage10.mjs (on-this-computer).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'

const name = 'Words100'
const dir = resolve('.shots', name)
const data = join(os.tmpdir(), `ensemble-demo-${name}`)
rmSync(data, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
// A project with a name a reader understands: the sidebar shows the folder's last part only.
const shop = join(data, 'demo-home', 'Projects', 'northwind-shop')
mkdirSync(shop, { recursive: true })
cpSync(resolve('scripts/visual/northwind57'), shop, { recursive: true })

const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async (cwd) => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.busy = () => Object.values(st().agents).filter((a) => a.chatId === window.chat && a.phase !== 'idle' && a.phase !== 'error').length
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(700)
  }
  const chat = await ensemble.createChat({ cwd, title: 'Pricing page with a checkout' })
  await st().openChat(chat.id)
  await nap(600)
  window.chat = chat.id
  await ensemble.send({ chatId: chat.id, to: st().accounts.find((a) => a.enabled).id, text: 'Add a pricing page with a checkout flow, and a hero image for it.' })
  return 'sent'
}
const growing = async () => {
  const count = window.busy
  const t = Date.now()
  while (Date.now() - t < 40000) {
    const view = document.querySelector('webview, iframe')
    if (st().results[window.chat] && view && count() > 1) break
    await nap(120)
  }
  await nap(1500)
  return 'page shown with ' + count() + ' agents at work after ' + ((Date.now() - t) / 1000).toFixed(1) + ' s'
}
const done = async () => {
  const count = window.busy
  const t = Date.now()
  let quiet = 0
  while (Date.now() - t < 90000 && quiet < 12) {
    quiet = count() === 0 ? quiet + 1 : 0
    await nap(250)
  }
  await nap(2500)
  return 'quiet after ' + ((Date.now() - t) / 1000).toFixed(1) + ' s | ' + document.querySelector('.fin, .fin-card, [data-finish]')?.innerText
}
const steps = [
  { size: [1440, 900], theme: 'light', wait: 2000 },
  { js: js(start, shop), wait: 200 },
  { js: js(growing), wait: 200 },
  // Several moments of the growth: the first ones may still lack their look. Keep the best.
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ wait: 3200, shot: `growing-${n}.png` })),
  { theme: 'light', js: js(done), shot: 'done.png' },
  { theme: 'dark', wait: 500, shot: 'done-dark.png' },
]
const file = join(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps, null, 1))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Speed', '0.6', '-TimeoutSec', '170', ...process.argv.slice(2)], { encoding: 'utf8', windowsHide: true })
console.log(out.split(/\r?\n/).filter((l) => /\[script|error|TIMED|BUILD/i.test(l)).join('\n'))
console.log(dir)
