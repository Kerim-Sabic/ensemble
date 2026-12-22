// No model process. A quick reply in the demo: its mark, "Think longer", and the full reply that follows.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'Quick83-' + Date.now()
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
console.log(dir)
async function ask() {
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  if (!st().env.demo) throw Error('Demo only')
  for (let i = 0; i < 8; i++) {
    const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat|Skip)/.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(800)
  }
  const lead = st().accounts.find(a => a.provider === 'claude')
  const ch = await ensemble.createChat({ title: 'Northwind words', cwd: 'scripts/visual/northwind57' })
  await ensemble.setChatLead(ch.id, lead.id)
  await st().openChat(ch.id)
  st().setFocus(lead.id)
  window.key = ch.id + ':' + lead.id
  window.turns = () => (st().items[key] || []).filter(i => i.kind === 'turn')
  window.done = async n => { for (let i = 0; i < 300 && turns().length < n; i++) await sl(200); if (turns().length < n) throw Error('No reply'); await sl(900) }
  await st().send('What is an API?', undefined, lead.id)
  await done(1)
  const text = document.body.innerText
  if (turns()[0].eased !== 'question' || !text.includes('Quick reply') || !text.includes('Think longer')) throw Error('No quick mark: ' + JSON.stringify(turns()[0]))
  return 'PASS quick'
}
async function still() {
  await sl(200)
  if (!document.body.innerText.includes('Think longer')) throw Error('Button missing at this size')
  return 'PASS size'
}
async function longer() {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Think longer')
  button.click()
  await done(2)
  const asked = (st().items[key] || []).filter(i => i.kind === 'user')
  if (asked.length !== 2 || asked[1].text !== 'What is an API?' || turns()[1].eased || [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Think longer')) throw Error('Not asked again the full way')
  return 'PASS longer'
}
const cases = [
  [ask, 'quick-light', 1380, 900],
  [still, 'quick-dark', 1380, 900],
  [still, 'quick-narrow-light', 952, 660],
  [still, 'quick-narrow-dark', 952, 660],
  [longer, 'after-light', 1380, 900],
]
const file = path.join(dir, 'steps.json')
fs.writeFileSync(file, JSON.stringify([{ size: [1380, 900], theme: 'light', wait: 1500 }, ...cases.map(([fn, id, w, h]) => ({
  size: [w, h], theme: id.split('-').at(-1), shot: id + '.png', wait: 500, js: 'return (' + fn.toString() + ')()',
}))]))
const output = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-TimeoutSec', '200'], { encoding: 'utf8', windowsHide: true })
console.log(output)
assert.doesNotMatch(output, /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
for (const [, id] of cases) assert.ok(fs.statSync(path.join(dir, id + '.png')).size > 4096)
assert.equal((output.match(/PASS /g) || []).length, cases.length)
console.log('Passed', cases.length, 'views')
