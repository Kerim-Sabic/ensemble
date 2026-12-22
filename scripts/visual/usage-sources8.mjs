// The ledger below is generated, and the window is the isolated demo.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const name = 'Estimate8-' + Date.now()
const dir = path.resolve('.shots', name)
const data = path.join(os.tmpdir(), 'ensemble-demo-' + name)
const file = path.join(dir, 'steps.json')
fs.mkdirSync(dir, { recursive: true })
fs.mkdirSync(data)
console.log(dir)
const sample = (account, model, usd) => JSON.stringify({
  ts: Date.now() - 8000, chatId:'demo-cost', chat:'Northwind', taskId:'t1',task:'Check the compact layout',account,accountId:account.toLowerCase().replace(' ','-'),
  provider: model.startsWith('claude') ? 'claude' : 'chatgpt', model,
  usage: {input:1200,cacheRead:2800,cacheWrite:0,output:500,usd},
})
fs.writeFileSync(path.join(data,'usage.jsonl'),[sample('Claude 3','claude-sonnet-5-5',1.2),sample('ChatGPT','gpt-6.2-sol')].join('\n')+'\n',{ flag:'wx' })
fs.writeFileSync(path.join(data,'chats.json'),JSON.stringify([{id:'demo-cost',title:'Northwind',titleLocked:true,cwd:'scripts/visual/northwind57',permission:'auto',sessions:{},createdAt:Date.now()-20000,updatedAt:Date.now()}]),{flag:'wx'})
const steps=[
  {size:[1340,850],theme:'light',wait:1200},
  {js:`
    window.sl = ms=>new Promise(r=>setTimeout(r,ms))
    const store = window.__ensemble
    window.st=store.getState
    if (!st().env.demo) throw Error('Demo only')
    for (let i=0; i<8; i++) {
      const first = [...document.querySelectorAll('button')].find(el=>/^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
      if(!first) break
      first.click(); await sl(700)
    }
    window.current = {id:'demo-cost'}
    await st().openChat(current.id)
    const task = {id:'t1',chatId:'demo-cost',status:'done',title:'Check the compact layout',brief:'Verify the checkout page at two sizes.',createdAt:Date.now()-12000,startedAt:Date.now()-11000,finishedAt:Date.now()-2000,from:st().accounts[0].id,to:st().accounts[1].id,result:'Checked both sizes.',usage:{turns:2,input:2400,cacheRead:5600,cacheWrite:0,output:1000,usd:1.2,unpriced:1}}
    task.movedFrom = task.to
    task.to = 'chatgpt'
    store.setState({tasks:{...st().tasks,[current.id]:[task]}})
    st().setModal({kind:'task',taskId:'t1'})
    await sl(380)
    const details=document.querySelector('[data-estimate-details]')
    if(!details || !details.parentElement.innerText.includes('at API prices')) throw Error('Unlabelled estimate')
    details.querySelector('summary').click()
    await sl(480)
    for(const word of ['Claude 3','ChatGPT','claude-sonnet-5-5','gpt-6.2-sol','without a dollar figure','billing page has the real charges']) if(!details.innerText.includes(word)) throw Error('Missing '+word)
    return 'Task sources verified'
  `,shot:'sources-light.png',wait:400},
  {js:`
    const details=document.querySelector('[data-estimate-details]')
    if(!details.open || details.scrollWidth>details.clientWidth+1) throw Error('Source display overflow')
    return 'Compact view verified'
  `,size:[960,640],theme:'dark',shot:'sources-dark.png',wait:400},
  {js:`
    st().setModal(null)
    sessionStorage.setItem('ensemble.now.tab','usage')
    st().setView('now')
    await sl(2000)
    if(!document.body.innerText.includes('Estimated value at API prices')|| !document.body.innerText.includes('actual charges')) throw Error('Missing estimate explanation')
    return 'Usage explanation verified'
  `,size:[1320,900],theme:'light',shot:'estimates-light.png',wait:400},
]
fs.writeFileSync(file, JSON.stringify(steps))
const output = execFileSync('powershell.exe', ['-NoProfile','-File','scripts/shoot-own.ps1',
  '-Name',name,'-Script',file,'-TimeoutSec','140'], {encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
for (const marker of ['Task sources verified','Compact view verified','Usage explanation verified']) assert.ok(output.includes(marker),marker)
for (const {shot} of steps) if (shot) assert.ok(fs.statSync(path.join(dir,shot)).size>4096)
console.log('Task estimate details passed.')
