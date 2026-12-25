// No model process. Exercise settings, the composer, local status and a one-message choice in the demo.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'Conversation8-' + Date.now()
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
console.log(dir)
async function setup() {
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  if (!st().env.demo) throw Error('Demo only')
  window.by = selector => document.querySelector(selector)
  window.box = () => by('.composer textarea')
  window.edit = async text => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), text)
    box().dispatchEvent(new Event('input', { bubbles: true }))
    await sl(360)
  }
  for (let i = 0; i < 8; i++) {
    const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat|Skip)/.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(800)
  }
  const lead = st().accounts.find(a => a.provider === 'chatgpt')
  const ch = await ensemble.createChat({ title:'Northwind checkout', cwd:'scripts/visual/northwind57' })
  await ensemble.setChatLead(ch.id, lead.id)
  await st().openChat(ch.id)
  st().setFocus(lead.id)
  window.owner = lead.id
  window.key = ch.id + ':' + lead.id
  window.__settingsAt('Team')
  await sl(600)
  document.querySelector('[data-st-advanced]').click()
  await sl(300)
  const toggle = by('[role=switch][aria-label="Quick replies"]')
  const on = () => toggle.getAttribute('aria-checked') === 'true'
  if (!toggle || st().settings.quickReplies !== undefined || !on()) throw Error('Expected the switch on by default')
  toggle.scrollIntoView({ block:'center' })
  toggle.click()
  await sl(600)
  if (st().settings.quickReplies !== false || on()) throw Error('Turning off failed')
  toggle.click()
  await sl(600)
  if (st().settings.quickReplies !== true || !on()) throw Error('Turning back on failed')
  return 'PASS setting'
}
async function picker() {
  st().setModal(null)
  await sl(450)
  await edit('What does API mean?')
  const trigger = by('[aria-label="Way of working: Auto"]')
  trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, button:0, pointerType:'mouse' }))
  await sl(420)
  window.quick = () => [...document.querySelectorAll('[role^=menuitem]')].find(b => b.textContent.startsWith('Quick'))
  if (!quick() || !quick().textContent.includes('short question')) throw Error('Missing primary Quick option')
  return 'PASS picker'
}
async function select() {
  quick().click()
  await sl(420)
  if (!by('[aria-label="Way of working: Quick"]')) throw Error('Mode missing')
  const send = st().send
  const sent = []
  window.__ensemble.setState({ send: async (text, files, to, opts) => { sent.push({text,opts}); return true } })
  await sl(280)
  by('.composer button[aria-label="Send"]').click()
  await sl(460)
  window.__ensemble.setState({ send })
  if (sent.length!==1 || sent[0].opts.mode!=='quick' || !by('[aria-label="Way of working: Auto"]')) throw Error('One shot selection failed '+JSON.stringify(sent.map(s=>s.opts.mode)))
  await edit('/progress ')
  if (!by('[aria-label="Check activity locally"]')) throw Error('Local command not available')
  return 'PASS selective'
}
async function running() {
  // Typing makes the agent ready, which tells the window its real state: the pretended one comes after.
  await edit('What’s the progress?')
  window.previous = st().agents[key]
  window.__ensemble.setState({ agents: { ...st().agents, [key]: { ...previous, accountId:owner, chatId:st().chatId, phase:'thinking', queued:0 } } })
  await sl(200)
  if (!by('[aria-label="Check activity locally"]') || by('.send-task[data-steers]')) throw Error('Wrong busy action: ' + by('.send-task')?.getAttribute('aria-label') + ', ' + box().value)
  return 'PASS active'
}
async function sendStatus() {
  const state = st()
  window.__ensemble.setState({ agents: { ...state.agents, [key]: { ...state.agents[key], phase:'idle' } } })
  await sl(320)
  await edit('/progress ')
  by('[aria-label="Check activity locally"]').click()
  await sl(700)
  if (!document.body.innerText.includes('Run status') || !document.body.innerText.includes('No reply is open')) throw Error('Missing activity notice')
  if (box().value) throw Error('Draft retained')
  return 'PASS status'
}
async function followUp() {
  await edit('Are the checkout tests passing now?')
  if (by('[aria-label="Check activity locally"]')) throw Error('Specific query intercepted')
  return 'PASS full'
}
const cases = [
  [setup,'settings-light',1380,900],
  [picker,'picker-light',1380,900],
  [select,'command-dark',952,660],
  [running,'running-dark',952,660],
  [sendStatus,'status-light',952,660],
  [followUp,'question-dark',1450,900]
]
const file = path.join(dir,'steps.json')
fs.writeFileSync(file,JSON.stringify([{size:[1380,900],theme:'light',wait:1500},...cases.map(([fn,id,w,h]) => ({
  size:[w,h], theme:id.split('-').at(-1), shot:id+'.png', wait:400, js:'return ('+fn.toString()+')()'
}))]))
const output = execFileSync('powershell.exe', ['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',file,'-TimeoutSec','155'], {encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
for (const [,id] of cases) assert.ok(fs.statSync(path.join(dir,id+'.png')).size > 4096)
assert.equal((output.match(/PASS /g)||[]).length,cases.length)
console.log('Passed',cases.length,'interactions')
