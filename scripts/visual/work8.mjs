// Run: node scripts/visual/work8.mjs, then scripts/shoot-own.ps1 -Name work8 -Script .shots/work8/visual-steps.json -Fresh -Speed 0.5
// visual-steps.json for scripts/shoot-own.ps1 -Name work8: the Work bar and panel in a real demo chat.
// The scripted team starts a substantial job; it is stopped part way; Work then shows where it stands.
// A move fills the message box: first with an empty box, then with a draft in it (kept above the box).
// Demo mode only: nothing leaves the computer and nothing is sent by Work.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
// Screenshots land next to the steps file, in .shots/work8 (ignored by git).
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.shots/work8')
fs.mkdirSync(dir, { recursive: true })
const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const chatId = () => localStorage.getItem('shot.chat')
const bar = () => document.querySelector('.work-wrap')
const box = () => document.querySelector('textarea')
const sent = () => Object.values(S().items).flat().filter(i => i.kind === 'user').length
`
const steps = [
  { size: [1280, 860], theme: 'light', wait: 1500 },
  {
    js: `${prelude}
for (let i = 0; i < 6; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(800) }
const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Northwind storefront' })
// The demo folder is inside the developer's checkout. Scripted work should never create real task branches there.
await ensemble.setChatWorktrees(chat.id, false)
localStorage.setItem('shot.chat', chat.id)
await S().openChat(chat.id); await sleep(600)
const lead = S().accounts.find(a => a.enabled)
await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Build the Northwind storefront pricing page with an annual toggle, the checkout endpoint and a hero image, and make sure the tests pass.' })
await sleep(9000)
await ensemble.stop(chat.id); await sleep(2500)
return 'stopped; work bar: ' + (bar() ? bar().textContent.slice(0, 160) : 'none') + '; messages sent ' + sent()`,
    wait: 600, shot: 'work-bar-light.png',
  },
  {
    js: `${prelude}
bar()?.querySelector('.work-trigger')?.click(); await sleep(900)
const panel = document.querySelector('.work-panel')
return 'panel: ' + (panel ? [...panel.querySelectorAll('h4')].map(h => h.textContent).join(' | ') : 'none')`,
    wait: 400, shot: 'work-panel-light.png',
  },
  { theme: 'dark', wait: 600, shot: 'work-panel-dark.png' },
  {
    js: `${prelude}
const before = sent()
const first = document.querySelector('.work-move')
const label = first?.textContent
first?.click(); await sleep(900)
return 'move "' + label + '" filled the box with: ' + (box()?.value || '').slice(0, 120) + ' | messages sent before ' + before + ', after ' + sent()`,
    theme: 'light', wait: 400, shot: 'work-move-filled-light.png',
  },
  {
    js: `${prelude}
// A draft in the box: a move keeps it above the box instead of writing over it.
const t = box(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
set.call(t, 'My own half-written note about the hero image'); t.dispatchEvent(new Event('input', { bubbles: true })); await sleep(300)
bar()?.querySelector('.work-action')?.click(); await sleep(900)
return 'box now: ' + (box()?.value || '').slice(0, 80) + ' | aside shown: ' + document.body.textContent.includes('My own half-written note')`,
    wait: 400, shot: 'work-draft-kept-light.png',
  },
  { size: [900, 760], theme: 'dark', wait: 700, shot: 'work-bar-small-dark.png' },
  {
    js: `${prelude}
bar()?.querySelector('.work-trigger')?.click(); await sleep(900)
return 'small panel open: ' + !!document.querySelector('.work-panel')`,
    wait: 400, shot: 'work-panel-small-dark.png',
  },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log('wrote', steps.length, 'steps')
