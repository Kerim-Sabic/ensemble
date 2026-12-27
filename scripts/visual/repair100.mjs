// Run: node scripts/visual/repair100.mjs, then scripts/shoot-own.ps1 -Name repair100 -Script .shots/repair100/visual-steps.json -Fresh
// A test the work left failed is repaired by the app itself, and one that cannot be: the row while it runs, the card at the end.
// Demo mode only: the scripted team, invented names, nothing sent anywhere.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.shots/repair100')
fs.mkdirSync(dir, { recursive: true })
const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const until = async (f, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(60) } return false }
const repair = () => S().chats.find(c => c.id === localStorage.getItem('shot.chat'))?.repair
const begin = async (title, text) => {
  const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title })
  await ensemble.setChatWorktrees(chat.id, false)
  localStorage.setItem('shot.chat', chat.id)
  await S().openChat(chat.id); await sleep(500)
  await ensemble.send({ chatId: chat.id, to: S().accounts.find(a => a.enabled).id, text })
}
const row = () => [...document.querySelectorAll('.repair')].map(r => r.dataset.repair + ': ' + r.textContent).join(' | ')
const card = () => [...document.querySelectorAll('.fin, .fin-card, [data-finish]')].at(-1)?.textContent?.slice(0, 500)
`
const steps = [
  { size: [1280, 860], theme: 'light', wait: 1500 },
  {
    js: `${prelude}
for (let i = 0; i < 6; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(700) }
await begin('Yearly discount', 'Add the yearly discount of 20% to the pricing page, with a test for it.')
const ok = await until(() => repair()?.state === 'active' && document.querySelector('.repair')); await sleep(500)
return ok + ' ' + row()`, wait: 100, shot: 'repair-on-light.png',
  },
  { theme: 'dark', wait: 150, shot: 'repair-on-dark.png' },
  { js: `${prelude}
const ok = await until(() => repair()?.state === 'met'); await sleep(1500)
return ok + ' ' + row() + ' || ' + card()`, wait: 300, shot: 'repair-met-dark.png' },
  { theme: 'light', wait: 400, shot: 'repair-met-light.png' },
  { js: `${prelude}
await begin('Old price list', 'Add the yearly discount from the old price list, with a test for it.')
const ok = await until(() => repair() && repair().state !== 'active', 50000); await sleep(1800)
return ok + ' ' + row() + ' || ' + card() + ' || ' + JSON.stringify(repair())`, wait: 300, shot: 'repair-stuck-light.png' },
  { theme: 'dark', wait: 400, shot: 'repair-stuck-dark.png' },
  { size: [720, 820], wait: 700, shot: 'repair-stuck-small-dark.png' },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log('wrote', steps.length, 'steps')
