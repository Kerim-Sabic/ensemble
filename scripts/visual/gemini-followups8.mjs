// No model process. Gemini mid-reply delivery using demo rows, captured before IPC.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'GeminiFollowups8-' + Date.now()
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
  // "When it is read", behind its one button beside Send.
  window.now = async () => {
    by('[data-timing=wait]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    await sl(250)
    const row = [...document.querySelectorAll('[role^="menuitem"]')].find((x) => /^Now/.test(x.textContent.trim()))
    if (!row) throw Error('Missing the choice to be read now')
    row.click()
  }
  for (let i = 0; i < 8; i++) {
    const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat|Skip)/.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(800)
  }
  const lead = st().accounts.find(a=>a.provider==='gemini') || await ensemble.addAccount({name:'Gemini',provider:'gemini'})
  await ensemble.login(lead.id)
  await sl(1400)
  const ch = await ensemble.createChat({ title:'Checkout checks', cwd:'scripts/visual/northwind57' })
  await ensemble.setChatLead(ch.id, lead.id)
  await st().openChat(ch.id)
  st().setFocus(lead.id)
  window.key = ch.id + ':' + lead.id
  window.owner = lead.id
  window.run = async id => {
    const state = st()
    window.__ensemble.setState({ agents: { ...state.agents, [key]: { ...state.agents[key], accountId:owner, chatId:state.chatId, runId:id, turnStartedAt:Date.now(), phase:'thinking', queued:0 } } })
    await sl(360)
  }
  window.captured = []
  window.__ensemble.setState({ send: async (text, files, to, opts) => { captured.push({text,opts}); return true } })
  window.rows = async delivery => {
    const items = [
      { id:'question',kind:'user',ts:Date.now()-7900,text:'Check the checkout form on a phone.' },
      { id:'answer',kind:'assistant',ts:Date.now()-5300,text:'I found a wrap in the address field at 375 px. I’m checking the smaller sizes too.' },
    ]
    if (delivery) items.push({id:'update',kind:'user',ts:Date.now()-1000,text:'Please check the payment button too.',steered:true,delivery})
    window.__ensemble.setState({ items:{ ...st().items,[key]:items } })
    await sl(520)
  }
  await rows()
  await run('a')
  await edit('Please check the payment button too.')
  if (!by('[data-timing=wait]')||!by('.send-task[aria-label*="ends"]')) throw Error('Expected queue first')
  return 'PASS default'
}
async function steer() {
  await now()
  await sl(350)
  if (!by('[data-timing=steer]')||!by('.send-task[data-steers]')) throw Error('Missing steering button')
  return 'PASS switch'
}
async function pending() {
  by('.send-task').click()
  await sl(410)
  if (captured.length!==1 || !captured[0].opts.liveGemini || !captured[0].opts.steer || box().value) throw Error('Steering request did not arrive once')
  await rows('pending')
  if (!by('[data-delivery=pending]')) throw Error('Missing pending state')
  return 'PASS pending'
}
async function unconfirmed() {
  await rows('unconfirmed')
  await edit('Check the address field at 320 px.')
  if (!by('[data-delivery=unconfirmed]')||!by('[data-timing=wait]')) throw Error('Lost confirmation or selection persisted')
  return 'PASS unconfirmed'
}
async function fresh() {
  await now()
  await sl(320)
  if (!by('[data-timing=steer]')) throw Error('Missing option')
  await run('b')
  if (!by('[data-timing=wait]')) throw Error('Choice followed a different run')
  await rows('confirmed')
  if (by('[data-delivery]')) throw Error('Prompt still listed as pending')
  by('.send-task').click()
  await sl(440)
  if (captured.length!==2 || captured[1].opts?.liveGemini || captured[1].opts?.steer) throw Error('Default changed')
  return 'PASS cleared'
}
const cases = [
  [setup,'queue-light',1380,895],
  [steer,'steer-dark',938,660],
  [pending,'pending-light',938,660],
  [unconfirmed,'uncertain-dark',938,660],
  [fresh,'confirmed-light',1420,885],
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
