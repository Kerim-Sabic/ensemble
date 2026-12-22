// Account-free Windows demo. Check the real search, local capability reply and offline state.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'MediaSettings' + Date.now()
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
    const chat = await ensemble.createChat({ title: 'Media review', cwd: 'scripts/visual/northwind57' })
    await st().openChat(chat.id); await sl(500)
    const account = st().accounts.find(a => a.provider === 'chatgpt' && a.enabled && !a.spawned)
    if (!account) throw Error('Demo ChatGPT profile missing')
    window.profile = account.id
    window.__ensemble.setState(s => ({ statuses: { ...s.statuses, [account.id]: {
      accountId: account.id, checkedAt: Date.now(), state: 'ready',
      models: [{ value: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', isDefault: true, inputModalities: ['image','audio','text'] }]
    } } }))
    window.__settingsAt('Video and sound')
    await sl(500)
    window.pane = () => document.querySelector('[data-st-pane]')
    window.probe = () => pane().querySelector('[aria-label^="Check video access"]')
    window.query = async word => {
      const field = document.querySelector('[aria-label="Search settings"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,word)
      field.dispatchEvent(new Event('input',{ bubbles: true }))
      await sl(500)
    }
    if (!probe() || probe().disabled || !pane().innerText.includes('Full timeline + sound')) throw Error('No access check')
    return 'Direct link opened without an approval'
  `, shot: 'media-wide-light.png', wait: 250 },
  { js: `
    probe().click(); await sl(650)
    if (!pane().innerText.includes('Access unconfirmed')) throw Error('Invented access or lost the demo result')
    return 'Unconfirmed access stayed unconfirmed'
  `, theme: 'dark', shot: 'media-wide-dark.png', wait: 200 },
  { size: [960, 660], wait: 650 },
  { js: `
    for (const [word, heading] of [['audio', 'Sound files'], ['Astra','Native video with sound'], ['YouTube','YouTube links']]) {
      await query(word)
      if (!pane().innerText.includes(heading)) throw Error('Search missed '+word)
    }
    return 'Audio, Astra and YouTube search passed'
  `, shot: 'media-search-dark.png', wait: 250 },
  { js: `
    await query('')
    window.__ensemble.setState(s => ({ chats: s.chats.map(c => c.id === s.chatId ? {...c, videoOffline:true} : c) }))
    await sl(400)
    if (!probe()?.disabled || !pane().innerText.includes('Online review is off') || pane().innerText.includes('Open Connectors')) throw Error('Offline route still enabled')
    if (pane().scrollWidth > pane().clientWidth + 1) throw Error('Content extends beyond the pane')
    return 'Offline prevents probes and connector actions'
  `, theme: 'light', shot: 'media-offline-light.png', wait: 250 },
  { js: `
    window.__ensemble.setState(s => ({ accounts: s.accounts.filter(a => a.provider !== 'chatgpt') }))
    await sl(400)
    if (probe() || !pane().innerText.includes('Add account')) throw Error('Lost the empty state')
    return 'Missing account offers setup'
  `, shot: 'media-setup-light.png', wait: 250 },
]
fs.writeFileSync(file, JSON.stringify(steps))
const output = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', file, '-TimeoutSec', '150'], { encoding: 'utf8', windowsHide: true })
console.log(output)
assert.doesNotMatch(output, /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i)
assert.match(output, /Direct link opened without an approval/)
assert.match(output, /Unconfirmed access stayed unconfirmed/)
assert.match(output, /Audio, Astra and YouTube search passed/)
assert.match(output, /Offline prevents probes and connector actions/)
assert.match(output, /Missing account offers setup/)
for (const { shot } of steps) if (shot) assert.ok(fs.statSync(path.join(dir, shot)).size > 4096)
console.log('Video and sound settings passed.')
