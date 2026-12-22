// Inspect the opt-in decision over local demo accounts. No provider credential or prompt.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'Placement8-' + Date.now()
const dir = path.resolve('.shots', name)
const file = path.join(dir, 'steps.json')
fs.mkdirSync(dir, { recursive: true })
console.log(dir)
const steps = [
  { size: [1380, 880], theme: 'light', wait: 1500 },
  { js: `
    window.sl = ms => new Promise(r => setTimeout(r, ms))
    window.st = () => window.__ensemble.getState()
    if (!st().env.demo) throw Error('Demo only')
    for (let i = 0; i < 8; i++) {
      const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
      if (!first) break
      first.click(); await sl(800)
    }
    const ch = await ensemble.createChat({title:'Shared review',cwd:'scripts/visual/northwind57'})
    await st().openChat(ch.id)
    const g = st().accounts.find(a=>a.provider==='gemini') || await ensemble.addAccount({name:'Gemini',provider:'gemini'})
    await ensemble.login(g.id)
    await ensemble.refreshAccounts(g.id)
    await sl(500)
    window.__settingsAt('Team')
    await sl(500)
    window.pane = () => document.querySelector('[data-st-pane]')
    window.root = () => pane()?.querySelector('[data-placement]')
    window.flip = () => root()?.querySelector('[role=switch]')
    if (!root() || st().settings.idleAccounts) throw Error('Must be off by default')
    root().querySelector('button[aria-expanded]').click()
    await sl(600)
    if (!root().innerText.includes('If enabled') || !root().innerText.includes('Gemini') || !root().innerText.includes('Reserved for the lead')) throw Error('Incomplete preview ' + root().innerText)
    if (st().settings.idleAccounts) throw Error('Preview changed placement')
    return 'Off by default with signed-in Gemini'
  `, shot: 'preview-light.png', wait: 200 },
  { js: `
    flip().click(); await sl(500)
    if (!st().settings.idleAccounts || !root().innerText.includes('Next in line')) throw Error('Opt-in failed')
    const field = document.querySelector('[aria-label="Search settings"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'idle accounts')
    field.dispatchEvent(new Event('input',{bubbles:true}))
    await sl(600)
    if (!root()) throw Error('Search did not find routing')
    const button = root().querySelector('button[aria-expanded]')
    if (button.getAttribute('aria-expanded') === 'false') button.click()
    await sl(600)
    return 'Search and opt-in passed'
  `,theme:'dark',size:[960,660],shot:'preview-small-dark.png',wait:400 },
  {js:`
    if(pane().scrollWidth>pane().clientWidth+1 || root().scrollWidth>root().clientWidth+1) throw Error('Horizontal overflow')
    const refresh = [...root().querySelectorAll('button')].find(el=>el.innerText.includes('Check again'))
    refresh.click(); await sl(600)
    if(!root().innerText.includes('Next in line')) throw Error('Preview changed unexpectedly')
    flip().click(); await sl(500)
    if(st().settings.idleAccounts) throw Error('Failed to opt back out')
    return 'Check again and opt-out passed'
  `,theme:'light',shot:'preview-small-light.png',wait:300}
]
fs.writeFileSync(file, JSON.stringify(steps))
const output = execFileSync('powershell.exe', ['-NoProfile','-File','scripts/shoot-own.ps1',
  '-Name',name,'-Script',file,'-TimeoutSec','150'], {encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i)
for (const marker of ['Off by default with signed-in Gemini','Search and opt-in passed','Check again and opt-out passed']) assert.ok(output.includes(marker),marker)
for (const {shot} of steps) if (shot) assert.ok(fs.statSync(path.join(dir,shot)).size>4096)
console.log('Placement preview passed.')
