// Run: node scripts/visual/handover100.mjs, then scripts/shoot-own.ps1 -Name handover100 -Script .shots/handover100/visual-steps.json -Fresh
// Work goes from one lead to another: one line in the chat, and what went along under it at a press.
// Demo mode only: the scripted team, invented names, nothing sent anywhere.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.shots/handover100')
fs.mkdirSync(dir, { recursive: true })
const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const until = async (f, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(60) } return false }
const row = () => [...document.querySelectorAll('.hand')].map(r => r.dataset.handover + ': ' + r.textContent).join(' | ')
`
const steps = [
  { size: [1280, 860], theme: 'light', wait: 1500 },
  {
    js: `${prelude}
for (let i = 0; i < 6; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(700) }
await ensemble.updateSettings({ handover: true })
const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Pricing page' })
await S().openChat(chat.id); await sleep(400)
const lead = S().accounts.find(a => a.enabled).id
await ensemble.send({ chatId: chat.id, to: lead, text: 'Add a pricing page, and simulate a limit' })
await ensemble.send({ chatId: chat.id, to: lead, text: 'With a yearly discount of 20%, please.' })
const ok = await until(() => document.querySelector('.hand')); await sleep(2500)
return ok + ' ' + row()`, wait: 300, shot: 'line-light.png',
  },
  { js: `${prelude}
document.querySelector('.hand .hand-press')?.click(); await sleep(500)
return row() + ' ' + [...document.querySelectorAll('.hand-list dd')].length`, wait: 200, shot: 'open-light.png' },
  { theme: 'dark', wait: 400, shot: 'open-dark.png' },
  { size: [720, 820], wait: 700, shot: 'open-small-dark.png' },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log('wrote', steps.length, 'steps')
