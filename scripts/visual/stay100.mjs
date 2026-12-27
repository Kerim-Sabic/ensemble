// Pictures of "Keep it up to date" (10.0): the offer under a finished page, the line, a source that changed, one that
// does not fit any more, and the repair. Demo only: the team is played; the file, the steps and every page are real.
//   node scripts/visual/stay100.mjs
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { orders, ORDERS_REQUEST } from '../../src/main/providers/demo-stay.ts'

const name = 'Stay100'
const dir = resolve('.shots', name)
const data = join(os.tmpdir(), `ensemble-demo-${name}`)
rmSync(data, { recursive: true, force: true })
const shop = join(data, 'Projects', 'Hafen bakery')
for (const d of [dir, shop]) mkdirSync(d, { recursive: true })
const file = join(shop, 'orders.csv')
writeFileSync(file, orders(84))

const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async (shop, text) => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.until = async (f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await nap(150) } return 'TIMED OUT waiting' }
  window.btn = (re, from = document) => [...from.querySelectorAll('button')].filter((b) => re.test(b.textContent.trim())).pop()
  window.stay = async () => (await ensemble.stays())[0]
  window.state = async (s) => { for (let i = 0; i < 200; i++) { if ((await stay())?.state === s) return s; await nap(150) } return 'TIMED OUT waiting for ' + s }
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(700)
  }
  const chat = await ensemble.createChat({ cwd: shop, title: 'Orders of the cafés' })
  await ensemble.setChatPermission?.(chat.id, 'auto')
  await st().openChat(chat.id)
  await nap(600)
  await ensemble.send({ chatId: chat.id, to: st().accounts[0].id, text })
  const seen = await until(() => btn(/^Keep it up to date/))
  await nap(1200)
  return typeof seen === 'string' ? seen : `offered: ${seen.title} · as a button too: ${!!btn(/^Keep this as a button/)}`
}
const keep = async () => { btn(/^Keep it up to date/).click(); window.tried = await until(() => /Trying whether/.test(document.body.textContent), 4000); return await state('current') + (await nap(2500), '') + ' said while trying: ' + (window.tried === true) + ' ' + [...document.querySelectorAll('[data-stay]')].map((x) => x.textContent).join(' | ') }
/** The file is written by this script, as another program would (below). */
const now = async (was, want) => { for (let i = 0; i < 200; i++) { const s = await stay(); if (s.state === want && (want === 'stopped' || s.times > was)) break; await nap(150) } await nap(2600); const s = await stay(); return `${s.state} ${s.times} ${s.why || ''} · ${[...document.querySelectorAll('[data-stay]')].map((x) => x.textContent).join(' | ')}` }
const more = async () => { [...document.querySelectorAll('[data-stay]')].pop().click(); await until(() => document.querySelector('[data-stay-more]')); await nap(500); return document.querySelector('[data-stay-more]').textContent }
const away = async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await nap(400); return '' }
const repair = async () => { await away(); btn(/^Let the team repair it/).click(); await nap(300); const r = await state('current'); await nap(2500); return r }
const steps = [
  { size: [1360, 880], theme: 'light', wait: 1200 },
  { js: js(start, shop, ORDERS_REQUEST), shot: '1-offer.png' },
  { js: js(keep), shot: '2-as-of.png' },
  { js: js(more), shot: '3-behind-it.png' },
  { js: `window.away = ${away}; await away(); return 'closed'` },
  { js: js(now, 0, 'current'), shot: '4-made-anew.png' },
  { js: js(now, 1, 'stopped'), shot: '5-another-form.png' },
  { size: [900, 640], theme: 'dark', wait: 700, shot: '6-small-dark.png' },
  { js: js(more), shot: '7-small-dark-more.png' },
  { size: [1360, 880], theme: 'dark', wait: 500 },
  { js: js(repair), shot: '8-repaired-dark.png' },
]
const script = resolve(dir, 'steps.json')
writeFileSync(script, JSON.stringify(steps))
// More orders some seconds after the page is kept; a file of another form some seconds after that.
const kept = join(data, 'stay')
let at = 0
let next = 0
const clock = setInterval(() => {
  const id = existsSync(kept) && readdirSync(kept)[0]
  if (!id || !existsSync(join(kept, id, 'stay.json'))) return
  let times = 0
  try { times = JSON.parse(readFileSync(join(kept, id, 'stay.json'), 'utf8')).times } catch { return }
  if (times !== next || next > 1) return
  at ||= Date.now()
  if (Date.now() - at < 9000) return
  writeFileSync(file, next ? orders(140, 'quantity') : orders(131))
  next++
  at = 0
}, 200)
let out = ''
const p = spawn('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-Speed', '2', '-TimeoutSec', '110', ...process.argv.slice(2)], { windowsHide: true })
p.stdout.on('data', (b) => (out += b))
p.on('close', () => {
  clearInterval(clock)
  console.log(out)
  console.log(dir)
  if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out)) process.exitCode = 1
})
