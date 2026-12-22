// Real switch in a disposable demo profile. Only the stale display is injected. All provider activity comes from the demo.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const name='RefreshStatus8-'+Date.now()
const dir=path.resolve('.shots',name)
fs.mkdirSync(dir,{recursive:true})
console.log(dir)
async function setup(temp){
  window.sl=ms=>new Promise(r=>setTimeout(r,ms))
  window.st=()=>window.__ensemble.getState()
  window.one=q=>document.querySelector(q)
  window.all=q=>[...document.querySelectorAll(q)]
  window.check=(v,s)=>{if(!v)throw Error(s)}
  window.until=async(fn,s)=>{
    for(let i=0;i<70;i++){const v=fn();if(v)return v;await sl(80)}
    throw Error(s+' '+document.body.innerText.slice(-250))
  }
  if(!st().env.demo)throw Error('Demo only')
  for(let i=0;i<8;i++){
    const b=all('button').find(el=>/^(Continue|Start with an empty chat|Skip|Get started)/.test(el.innerText.trim()))
    if(!b)break
    b.click()
    await sl(750)
  }
  const a=st().accounts.find(a=>a.provider==='chatgpt')
  window.who=a.id
  await ensemble.updateAccount(who,{model:'gpt-6.3-astra'})
  const c=await ensemble.createChat({ title:'Compare release notes',cwd:temp })
  await ensemble.setChatLead(c.id,who)
  await st().openChat(c.id)
  st().setFocus(who)
  window.key=c.id+':'+who
  window.display=state=>window.__ensemble.setState(s=>({agents:{...s.agents,[key]:state}}))
  window.readRun=async()=>await until(()=>st().agents[key]?.runId,'No running demo')
  window.openRun=async verdict=>{
    const b=await until(()=>one('[aria-label^="Run details for"]'),'Missing activity button')
    if(b.getAttribute('aria-expanded')!=='true')b.click()
    await until(()=>one('[data-run-check="'+verdict+'"]'),'Unexpected status, expected '+verdict)
  }
  window.repair=()=>one('[aria-label="Refresh displayed status"]')
  await ensemble.send({chatId:c.id,to:who,text:'Compare the wording of the two release notes.'})
  await readRun()
  await sl(500)
  window.prior=structuredClone(st().agents[key])
  await ensemble.stop(c.id)
  await until(()=>st().agents[key].phase==='idle'&&!one('[data-run-status]'),'Could not stop demo')
  check(!(await ensemble.checkActivity(c.id,who)),'Busy after Stop')
  display(prior)
  await openRun('ended')
  check(st().agents[key].runId===prior.runId,'Lost the test condition')
  return 'PASS ended locally but still counted'
}
async function idle(){
  check(repair(),'No way to refresh after a missed end event')
  repair().click()
  await until(()=>st().agents[key].phase==='idle'&&!one('[data-run-status]'),'Refreshing did not clear the stale counter')
  check(!(await ensemble.checkActivity(st().chatId,who)),'Refresh woke the stopped account')
  return 'PASS refreshed without a restart'
}
async function replaced(){
  await ensemble.send({chatId:st().chatId,to:who,text:'Now give me a shorter headline.'})
  window.newId=await readRun()
  check(newId!==prior.runId,'Need a fresh run ID')
  await sl(650)
  display(prior)
  await openRun('changed')
  check(repair(),'No way to refresh after a new run')
  return 'PASS a newer reply is in progress'
}
async function current(){
  repair().click()
  await until(()=>st().agents[key]?.runId===newId,'Refreshing hid the newer reply')
  await openRun('open')
  check(!repair(),'A correct display has a repair button')
  const actual=await ensemble.checkActivity(st().chatId,who)
  check(actual.runId===newId,'Refreshing replaced the real reply')
  return 'PASS corrected the run without stopping it'
}
async function stop(){
  await ensemble.stop(st().chatId)
  await until(()=>st().agents[key].phase==='idle'&&!one('[data-run-status]'),'Stop did not clear replacement run')
  return 'PASS replacement still stops'
}
const scenes=[[setup,'ended-light',1330,800],[idle,'idle-light',1330,800],[replaced,'new-dark',960,676],[current,'running-dark',960,676],[stop,'stopped-dark',960,676]]
const script=path.join(dir,'steps.json')
fs.writeFileSync(script,JSON.stringify([{size:[1400,900],theme:'light',wait:1700},...scenes.map(([fn,id,w,h])=>({
  size:[w,h],theme:id.split('-')[1],wait:450,shot:id+'.png',js:'return ('+fn.toString()+')('+JSON.stringify(dir)+')'
}))]))
const output=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','125','-Speed','0.02'],{encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
assert.equal(output.match(/PASS /g)?.length,scenes.length)
for(const [,id] of scenes)assert.ok(fs.statSync(path.join(dir,id+'.png')).size>4096)
console.log('Passed',scenes.length,'interactions')
