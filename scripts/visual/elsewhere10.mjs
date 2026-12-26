// Pictures of "Everything you started elsewhere is here" and of the files Gemini can be given (10.0). Demo only, with
// made-up conversations in the real formats, in the demo's own home folder.
//   node scripts/visual/elsewhere10.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { antigravity, claude, codex, desktop, gemini, grok, uuid } from '../checks/elsewhere10-kit.ts'

const name = 'Elsewhere10'
const dir = resolve('.shots', name)
const data = join(os.tmpdir(), `ensemble-demo-${name}`)
rmSync(data, { recursive: true, force: true })
const home = join(data, 'demo-home')
const shop = join(data, 'Projects', 'Northwind shop')
const site = join(data, 'Projects', 'Harbor site')
for (const d of [dir, shop, site]) mkdirSync(d, { recursive: true })
const now = Date.now()
const M = 60_000
claude(home, shop, uuid(1), now - 12 * M, [['The checkout takes nine seconds on a phone. Find out why.', 'The cart asks for every price again. I put them in one request: the checkout now takes 1.4 seconds.'], ['Good. What is left?', 'The gift card field still reloads the page. I would fix that next.']], { title: 'Speed up the checkout' })
codex(home, shop, uuid(11), now - 95 * M, [['Write tests for the cart', 'Eleven tests, all pass. One gap is left: an empty cart with a voucher.']], { name: 'Tests for the cart' })
gemini(home, shop, uuid(21), now - 26 * 60 * M, [['Check the shop texts in Italian', 'Two words were wrong and are corrected.']], { summary: 'Italian texts of the shop' })
grok(home, shop, uuid(41), now - 50 * 60 * M, [['Write the docs for the cart', 'The docs are in docs/cart.md.']], { title: 'Docs for the cart' })
claude(home, site, uuid(5), now - 5 * 60 * M, [['Fix the harbor map', 'The map loads.']], { entrypoint: 'claude-desktop' })
antigravity(home, site, uuid(31), now - 7 * 60 * M, [['Test the booking form', 'The form works.']])
desktop(home, [{ id: 'local_map', cli: uuid(5), cwd: site, title: 'Harbor map', at: now - 5 * 60 * M }], { name: 'Client work', of: ['local_map'] })

const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async (shop) => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(700)
  }
  st().newChat?.()
  st().setDraftCwd?.(shop)
  await nap(2500)
  return [...document.querySelectorAll('[data-step]')].map((x) => x.textContent).join(' | ')
}
const dialog = async () => { st().setModal({ kind: 'import' }); await nap(1500); return document.querySelector('[role=dialog]')?.textContent.slice(0, 200) }
const press = async () => {
  ;[...document.querySelectorAll('[role=dialog] button')].find((b) => b.getAttribute('aria-label') === 'Go on here with Tests for the cart').click()
  await nap(2500)
  return `${!!document.querySelector('[role=dialog]')} ${st().chats.find((c) => c.id === st().chatId)?.title}`
}
const files = async (cwd) => {
  const g = st().accounts.find((a) => a.provider === 'gemini') || await ensemble.addAccount({ name: 'Gemini', provider: 'gemini' })
  await ensemble.login(g.id)
  for (let i = 0; i < 40 && st().statuses[g.id]?.state !== 'ready'; i++) await nap(500)
  const chat = await ensemble.createChat({ cwd, title: 'Harbor walk' })
  await ensemble.setChatLead(chat.id, g.id)
  await st().openChat(chat.id)
  st().setFocus(g.id)
  await nap(800)
  await ensemble.send({ chatId: chat.id, to: g.id, text: 'Read the plan first.' })
  await nap(1200)
  await ensemble.send({ chatId: chat.id, to: g.id, text: 'Does the film match the plan?', attachments: ['Harbor walk.mp4', 'Plan.pdf'].map((name) => ({ name, path: `C:\\demo\\${name}`, kind: 'file' })) })
  await nap(500)
  await ensemble.stop(chat.id, g.id)
  await nap(1000)
  const row = [...document.querySelectorAll('[data-waiting]')].find((el) => el.parentElement.textContent.includes('Does the film'))
  ;[...(row?.querySelectorAll('button') || [])].find((b) => b.textContent.trim() === 'Edit')?.click()
  await nap(1500)
  const boxes = [...document.querySelectorAll('input[aria-label^="Let Gemini have"]')]
  boxes[0]?.click()
  await nap(400)
  return `${boxes.length} ${document.querySelector('[data-sound-route]')?.textContent}`
}
const steps = [
  { size: [1280, 820], theme: 'light', wait: 1500 },
  { js: js(start, shop), shot: 'home.png' },
  { js: js(dialog), shot: 'dialog.png' },
  { size: [900, 640], theme: 'dark', wait: 500, shot: 'dialog-dark-small.png' },
  { size: [1280, 820], theme: 'light', js: js(press), shot: 'chat.png' },
  { js: js(files, site), shot: 'gemini-files.png' },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Speed', '0.1', '-TimeoutSec', '90', ...process.argv.slice(2)], { encoding: 'utf8', windowsHide: true })
console.log(out)
console.log(dir)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out)) process.exitCode = 1
