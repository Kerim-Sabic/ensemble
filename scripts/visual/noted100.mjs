// Run: node scripts/visual/noted100.mjs, then scripts/shoot-own.ps1 -Name noted100 -Script .shots/noted100/visual-steps.json -Fresh
// What was corrected once, noted in the person's own words: the line under the next message and on the start page.
// Demo mode only: the scripted team, invented words, nothing sent anywhere.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.shots/noted100')
fs.mkdirSync(dir, { recursive: true })
const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const until = async (f, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(60) } return false }
const lead = () => S().accounts.find(a => a.enabled).id
const say = async (title, text) => {
  const chat = await ensemble.createChat({ title })
  await S().openChat(chat.id); await sleep(300)
  await ensemble.send({ chatId: chat.id, to: lead(), text })
  await sleep(1200)
  await until(() => !document.querySelector('[aria-label^="Stop"]'), 15000)
  return chat
}
const line = () => [...document.querySelectorAll('.noted')].map(r => r.textContent).join(' | ')
const show = async () => { [...document.querySelectorAll('[role=tab], button')].find(b => b.textContent.trim() === 'Chat')?.click(); await sleep(500); document.querySelector('.noted')?.scrollIntoView({ block: 'center' }); await sleep(300) }
const press = (words) => { const b = [...document.querySelectorAll('.noted button')].find(b => b.textContent.trim().startsWith(words)); b?.click(); return !!b }
`
const steps = [
  { size: [1280, 860], theme: 'light', wait: 1500 },
  { js: `${prelude}
for (let i = 0; i < 6; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(700) }
const a = await say('Price list', 'I prefer prices with VAT on everything we print. What is on the price list?')
const said = await ensemble.reviewMemory(a.id)
S().newChat ? S().newChat() : await S().openChat(null)
await until(() => document.querySelector('.noted')); await sleep(400)
return said + ' || ' + line()`, wait: 200, shot: 'home-one-light.png' },
  { theme: 'dark', wait: 200, shot: 'home-one-dark.png' },
  { js: `${prelude}
await sleep(2600)
const before = S().memory.filter(n => n.untold).length
const pressed = press('Remove'); await sleep(500)
return 'untold ' + before + ', pressed ' + pressed + ' || ' + line() + ' || active ' + S().memory.filter(n => n.status === 'active' && /VAT/.test(n.body)).length`, wait: 200, shot: 'home-removed-dark.png' },
  { theme: 'light', js: `${prelude}
const b = await say('House rules', 'I always write dates as 14 November 2026. I never want long dashes in our letters. I prefer our headings in sentence case. What is next?')
const said = await ensemble.reviewMemory(b.id)
const c = await say('Door sign', 'Write the opening hours for the door.')
await until(() => document.querySelector('.noted')); await show()
return said + ' || ' + line()`, wait: 100, shot: 'chat-three-light.png' },
  { js: `${prelude}
const o = press('Noted'); await sleep(300); const all = [...document.querySelectorAll('.noted-list .noted-act')]; all[1]?.click(); await sleep(400); await show()
return o + ' ' + all.length + ' || ' + line()`, wait: 200, shot: 'chat-open-light.png' },
  { theme: 'dark', js: `${prelude} await show(); return line()`, wait: 100, shot: 'chat-open-dark.png' },
  { size: [960, 700], js: `${prelude} await sleep(500); await show(); return ''`, wait: 100, shot: 'chat-open-small-dark.png' },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log('wrote', steps.length, 'steps')
