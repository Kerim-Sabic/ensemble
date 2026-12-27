// Pictures of "Keep this as a button" (10.0), from the finished job to the second run. Demo only: the team is played,
// the files, the saved steps and every page are real.
//   node scripts/visual/button100.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'

const name = 'Button100'
const dir = resolve('.shots', name)
const data = join(os.tmpdir(), `ensemble-demo-${name}`)
rmSync(data, { recursive: true, force: true })
const shop = join(data, 'Projects', 'Hafen bakery')
for (const d of [dir, shop]) mkdirSync(d, { recursive: true })
// Made-up use of the last days, some of it with long output left out: the one line under Spend.
const day = 86_400_000
writeFileSync(join(data, 'usage.jsonl'), Array.from({ length: 12 }, (_, i) => JSON.stringify({ ts: Date.now() - (i + 1) * day / 3, chatId: 'made-up', chat: 'Oven timer', accountId: 'made-up', account: 'Main', provider: 'claude', model: 'claude-opus-5-6', taskId: `t${i}`, task: 'Oven timer', usage: { input: 0, cacheWrite: 90_000, cacheWrite1h: 90_000, cacheRead: 2_400_000, output: 14_000 }, ctx: { steps: 20, keptOut: 26_000, notReread: 520_000 } })).join('\n') + '\n')
const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async (shop) => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.until = async (f, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await nap(150) } return 'TIMED OUT waiting' }
  window.btn = (re, from = document) => [...from.querySelectorAll('button')].filter((b) => re.test(b.textContent.trim())).pop()
  window.win = () => document.querySelector('[role=dialog]')
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(700)
  }
  const chat = await ensemble.createChat({ cwd: shop, title: 'Weekly page for the shop' })
  await ensemble.setChatPermission?.(chat.id, 'auto')
  await st().openChat(chat.id)
  await nap(600)
  const lead = st().accounts[0]
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Make a page from last week\'s sales, sales/2026-w48.csv, that I can print and hang up: the total, each day, each shop, the best sellers, and one sentence on what stands out. Call it weekly-w48.html.' })
  const seen = await until(() => btn(/^Keep this as a button/))
  await nap(900)
  return typeof seen === 'string' ? seen : 'offered'
}
const keep = async () => {
  btn(/^Keep this as a button/).click()
  await until(() => /Making the button/.test(document.body.textContent) || btn(/Try once|Allow/))
  await nap(150)
  const ok = btn(/^(Allow|Allow once|Yes)/)
  if (ok) ok.click()
  const ready = await until(() => btn(/^Weekly shop page/))
  await nap(700)
  return typeof ready === 'string' ? ready : 'ready'
}
const open = async () => { btn(/^Weekly shop page/).click(); await until(() => win()); await nap(700); return win().textContent.slice(0, 160) }
/** The file box opens Windows' own window; the choice is put in the way that window would. */
const choose = async (shop, file) => {
  const id = (await ensemble.buttons())[0].id
  window.kept = id
  const field = win().querySelector('.kept-pick')
  const own = Object.keys(field).find((k) => k.startsWith('__reactFiber$'))
  let f = field[own]
  while (f && !(f.memoizedProps?.ask && f.memoizedProps?.onChange)) f = f.return
  f.memoizedProps.onChange(`${shop}\\sales\\${file}`)
  await nap(600)
  return win().textContent.slice(0, 200)
}
const run = async () => { btn(/^Run/, win()).click(); const r = await until(() => win().querySelector('[role=status]')); await nap(600); return typeof r === 'string' ? r : r.textContent }
const home = async (shop) => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await nap(500); st().newChat?.(); st().setDraftCwd?.(shop); await until(() => document.querySelector('[data-button]')); await nap(1500); return document.querySelector('[data-part=buttons]')?.textContent || 'TIMED OUT waiting for Home' }
const fromHome = async () => { document.querySelector('[data-button]').click(); await until(() => win()); await nap(600); return win().textContent.slice(0, 120) }
const use = async () => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await nap(500)
  btn(/^Mission control/).click()
  const tab = await until(() => [...document.querySelectorAll('button,[role=radio],[role=tab]')].find((b) => b.textContent.trim() === 'Usage'))
  if (typeof tab === 'string') return tab
  tab.click()
  const line = await until(() => document.querySelector('[data-part=saved]'))
  if (typeof line !== 'string') line.scrollIntoView({ block: 'center' })
  await nap(900)
  return typeof line === 'string' ? line : line.textContent
}
const steps = [
  { size: [1280, 860], theme: 'light', wait: 1200 },
  { js: js(start, shop), shot: '1-offer.png' },
  { js: js(keep), shot: '2-kept.png' },
  { js: js(open), shot: '3-first-look.png' },
  { js: js(choose, shop, '2026-w49.csv') },
  { js: js(run), shot: '4-second-run.png' },
  { js: js(choose, shop, '2026-w51.csv'), shot: '5-does-not-fit.png' },
  { js: js(home, shop), shot: '6-home.png' },
  { js: js(fromHome), shot: '7-again.png' },
  { size: [900, 640], theme: 'dark', wait: 600, shot: '8-small-dark.png' },
  { size: [1280, 860], theme: 'light', wait: 400 },
  { js: js(use), shot: '9-saved.png' },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Speed', '2', '-TimeoutSec', '110', ...process.argv.slice(2)], { encoding: 'utf8', windowsHide: true })
console.log(out)
console.log(dir)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out)) process.exitCode = 1
