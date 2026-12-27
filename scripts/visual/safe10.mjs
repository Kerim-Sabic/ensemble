// Pictures of the tray "Going out" and of the folders that are always kept (10.0). Demo only, with made-up mails.
//   node scripts/visual/safe10.mjs
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'

const name = 'Safe10'
const dir = resolve('.shots', name)
const data = join(os.tmpdir(), `ensemble-demo-${name}`)
rmSync(data, { recursive: true, force: true })
for (const d of [dir, data]) mkdirSync(d, { recursive: true })
const now = Date.now()
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v)
const item = (n, serviceName, tool, what, input, more = {}) => {
  const i = { id: `o${n}`, chatId: 'none', agentId: 'none', accountId: 'acc', at: now - n * 7 * 60_000, service: serviceName.toLowerCase(), serviceName, tool, what, payload: JSON.stringify(input), by: 'agent', state: 'waiting', ...more }
  return { ...i, digest: createHash('sha256').update(JSON.stringify([i.accountId, i.service, i.tool, sorted(input), i.by, null, []])).digest('hex') }
}
writeFileSync(join(data, 'outbox.json'), JSON.stringify({
  items: [
    item(3, 'Gmail', 'send_email', 'mail', { to: ['ana@northwind.example'], bcc: 'office@northwind.example', subject: 'The new checkout is ready to try', body: 'Hello Ana,\n\nthe checkout now takes 1.4 seconds on a phone instead of nine. You can try it on the test page before Friday.\n\nIf anything looks odd, write to me and I will look at it the same day.\n\nBest,\nMia' }),
    item(2, 'Slack', 'send_message', 'message', { channel: '#shop', text: 'The test page has the new checkout. Please try one order each before Friday.' }),
    item(1, 'GitHub', 'create_pull_request', 'code', { owner: 'northwind', repo: 'shop', title: 'One request for all prices', body: 'The cart asked for every price again.\n\n- one request for all prices\n- eleven new tests', base: 'main', head: 'fix/prices' }),
    item(40, 'Slack', 'send_message', 'message', { channel: '#shop', text: 'The old checkout stays until Friday.' }, { state: 'sent', done: now - 4 * 3600_000 }),
    item(50, 'Linear', 'save_comment', 'comment', { issue: 'NW-12', body: 'Found the cause.' }, { state: 'sent', standing: true, done: now - 5 * 3600_000 }),
  ],
  rules: [{ service: 'linear', serviceName: 'Linear', tool: 'save_comment', what: 'comment', at: now }],
}))
const js = (fn, ...args) => `return await (${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`
const start = async () => {
  window.nap = (ms) => new Promise((r) => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim()))
    if (!b) break
    b.click()
    await nap(700)
  }
  st().newChat?.()
  await nap(1500)
  return document.querySelector('[data-out-notice]')?.textContent
}
const open = async () => { document.querySelector('[data-out-notice]').click(); await nap(1200); return document.querySelectorAll('[data-out]').length }
const press = async () => {
  ;[...document.querySelectorAll('[data-out] button')].find((b) => b.textContent === 'Let it send this').click()
  await nap(1500)
  const more = [...document.querySelectorAll('[data-out-tray] button')].find((b) => b.textContent.startsWith('What comes here'))
  more.click()
  more.scrollIntoView()
  await nap(500)
  return [...document.querySelectorAll('[data-out]')].map((x) => x.dataset.state).join()
}
const settings = async () => {
  await ensemble.updateSettings({ keepFolders: ['C:\\Users\\mia\\Contracts'] })
  st().setModal({ kind: 'settings' })
  await nap(1200)
  const box = document.querySelector('[role=dialog] input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'always keep')
  box.dispatchEvent(new Event('input', { bubbles: true }))
  await nap(1200)
  return document.querySelector('[role=dialog]')?.textContent.includes('Always keep these folders')
}
const steps = [
  { size: [1280, 820], theme: 'light', wait: 1500 },
  { js: js(start), shot: 'home.png' },
  { js: js(open), shot: 'tray.png' },
  { size: [760, 640], theme: 'dark', wait: 600, shot: 'tray-dark-small.png' },
  { size: [1100, 820], theme: 'light', js: js(press), shot: 'tray-sent.png' },
  { js: js(settings), shot: 'settings.png' },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Speed', '0.1', '-TimeoutSec', '90', ...process.argv.slice(2)], { encoding: 'utf8', windowsHide: true })
console.log(out)
console.log(dir)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out)) process.exitCode = 1
