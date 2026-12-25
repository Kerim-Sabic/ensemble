// Desktop, real hub approvals and Git, scripted providers in a throwaway profile only.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'ParallelWork8-' + Date.now()
const dir = path.resolve('.shots', name)
const repo = path.join(dir, 'Northwind')
fs.mkdirSync(repo,{recursive:true})
console.log(dir)
const git = (...args)=>execFileSync('git',['-c','core.autocrlf=false','-c','user.email=test@example.org','-c','user.name=Fixture',...args],{cwd:repo,encoding:'utf8',windowsHide:true})
git('init','-qb','main')
fs.writeFileSync(path.join(repo,'order.ts'),'export interface Order { placedAt: number; total: number }\n')
git('add','order.ts')
git('commit','-qm','Initial order')
const head=git('rev-parse','HEAD')

async function setup(repo) {
  window.sl = ms => new Promise(r=>setTimeout(r,ms))
  window.st = () => window.__ensemble.getState()
  if(!st().env.demo)throw Error('Demo only')
  window.all = q=>[...document.querySelectorAll(q)]
  window.check = (value,reason)=>{ if(!value)throw Error(reason) }
  window.until = async (test,reason)=>{
    for(let i=0;i<90;i++) {
      if(test())return
      await sl(120)
    }
    throw Error(reason+' · '+document.body.innerText.slice(-800))
  }
  for(let i=0;i<8;i++){
    const action=all('button').find(b=>/^(Continue|Start with an empty chat|Skip|Start using Ensemble|Get started)/.test(b.innerText.trim()))
    if(!action)break
    action.click()
    await sl(800)
  }
  const main=st().accounts.find(a=>a.provider==='claude')
  const lead=st().accounts.find(a=>a.provider==='chatgpt')
  const google=st().accounts.find(a=>a.provider==='gemini') || await ensemble.addAccount({name:'Gemini',provider:'gemini'})
  await ensemble.login(google.id)
  await sl(1800)
  for(const a of st().accounts){
    if(a.id===main.id) await ensemble.updateAccount(a.id,{model:'sonnet',effort:'medium'})
    else if(a.id!==lead.id && a.id!==google.id) await ensemble.updateAccount(a.id,{enabled:false})
  }
  await ensemble.updateSettings({maxAgents:4,maxPerAgent:4,worktrees:true})
  window.create = async () => {
    window.ch=await ensemble.createChat({title:'Checkout reliability',cwd:repo})
    await ensemble.setChatLead(ch.id,lead.id)
    await ensemble.setChatWorktrees(ch.id,true)
    await st().openChat(ch.id)
    st().setFocus(lead.id)
    await sl(550)
  }
  await create()
  st().setModal({kind:'settings'})
  await sl(850)
  all('[data-st-nav] button').find(b=>b.innerText.trim().startsWith('Team')).click()
  await sl(380)
  document.querySelector('[data-st-advanced]').click()
  await sl(300)
  const button=document.querySelector('[aria-label="Ask before work runs side by side"]')
  check(!!button && !st().settings.parallelWork,'Fresh app should start with the feature off')
  button.scrollIntoView({block:'center'})
  button.click()
  await until(()=>!!st().settings.parallelWork,'Cannot enable parallel work')
  await sl(450)
  window.plan=()=>all('[data-parallel-plan]').at(-1)
  window.hit=(prefix)=>{
    const b=[...plan().querySelectorAll('button')].find(b=>b.innerText.startsWith(prefix) || b.getAttribute('aria-label')===prefix)
    check(b && !b.disabled,'No button '+prefix)
    b.click()
  }
  window.ask=async()=>{
    await ensemble.send({chatId:ch.id,to:lead.id,text:'Preview the parallel work demo for checkout dates and totals.'})
    await until(()=>plan()?.innerText.includes('Start 2 workers'),'Proposal not shown')
    await sl(650)
  }
  window.tasks=()=>st().tasks[ch.id]||[]
  window.bounds=()=>{
    const p=plan()
    check(p.scrollWidth<=p.clientWidth+1 && p.getBoundingClientRect().right <= innerWidth,'Horizontal overflow')
    check(p.getBoundingClientRect().bottom <= innerHeight && p.getBoundingClientRect().top>=0,'Card not in the window')
  }
  return 'PASS enabled'
}

async function propose(){
  st().setModal(null)
  await sl(500)
  await ask()
  bounds()
  const body=plan().innerText
  check(!tasks().length && /Gemini Pro/.test(body) && /Sonnet/.test(body) && /Waiting/.test(body) && /currency/.test(body),'Missing names, checks or waiting task')
  check(/Allowance unknown for [^.]*Gemini/.test(body) && body.includes('Ask if risky'),'Wrong allowance or permissions')
  return 'PASS preview'
}
async function fold(){
  hit('Use one fewer worker')
  await sl(350)
  check(plan().innerText.includes('Start 1 worker') && !tasks().length,'Could not narrow the proposed group')
  bounds()
  return 'PASS narrow'
}
async function explain(){
  hit('Use one more worker')
  await sl(350)
  const summary=[...plan().querySelectorAll('summary')].at(-1)
  summary.click()
  await sl(300)
  summary.parentElement.scrollIntoView({block:'nearest'})
  check(plan().innerText.includes('Relative time') && !tasks().length,'Missing planning assumptions')
  return 'PASS explain'
}
async function decline(){
  hit('Keep together')
  await until(()=>plan()?.innerText.includes('Kept together'),'Choice missing')
  await sl(1200)
  check(tasks().length===0,'Decline submitted work')
  return 'PASS declined'
}
async function start(){
  await create()
  await ask()
  hit('Start 2 workers')
  await until(()=>tasks().length===2 && tasks().every(t=>t.status==='running'),'Two confirmed workers did not start')
  check(tasks().every(t=>t.parallel && t.handoff && t.worktree?.state==='active'),'Missing protected ownership')
  check(new Set(tasks().map(t=>t.worktree.path)).size===2,'Shared working directory')
  return 'PASS launched'
}
async function stop(){
  await ensemble.stop(ch.id)
  await until(()=>tasks().length===2 && tasks().every(t=>t.status==='cancelled'),'Stopped tasks still active')
  await sl(700)
  check(!tasks().some(t=>t.status!=='cancelled'),'A worker restarted')
  return 'PASS stopped'
}
async function inspect(){
  window.showReview = () => st().setModal({kind:'review',chatId:ch.id,taskId:tasks()[0].id})
  window.choice = text => all('button').find(b=>b.innerText.trim()===text)
  showReview()
  await until(()=>choice('Set aside') && document.body.innerText.includes('Cannot be added yet'),'Cannot inspect the stopped work')
  check(!choice('Discard') && all('button').some(b=>b.innerText.startsWith('Add to your project')&&b.disabled),'Unverified merge offered')
  return 'PASS inspect'
}
async function keep(){
  choice('Set aside').click()
  await until(()=>choice('Close review'),'Missing close confirmation')
  const r=choice('Close review').getBoundingClientRect()
  check(r.left>0 && r.bottom<innerHeight && r.right<innerWidth,'Close action out of view')
  return 'PASS reversible close'
}
async function inspectAgain(){
  choice('Close review').click()
  await until(()=>tasks()[0].worktree.state==='kept' && !st().modal,'Did not save the decision')
  showReview()
  await until(()=>document.body.innerText.includes('branch and files kept for manual review') && !document.body.innerText.includes('Reading the changes'),'Kept work missing')
  check(!choice('Set aside') && tasks()[1].worktree.state==='active','Other checkout affected')
  return 'PASS branch preserved'
}
const scenes = [
  [setup,'setting-light',1440,940],[propose,'propose-light',1440,940],[fold,'narrow-dark',965,680],
  [explain,'estimate-light',1240,885],[decline,'kept-dark',965,680],[start,'two-dark',1280,900],[stop,'stopped-light',1440,940],
  [inspect,'inspect-dark',1440,900],[keep,'keep-light',965,680],[inspectAgain,'reopen-dark',965,680]
]
const script=path.join(dir,'steps.json')
fs.writeFileSync(script,JSON.stringify([{size:[1440,940],theme:'light',wait:1700},...scenes.map(([fn,id,w,h])=>({
  size:[w,h],theme:id.split('-')[1],wait:440,shot:id+'.png',js:'return ('+fn.toString()+')('+JSON.stringify(repo)+')'
}))]))
const output=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','170'],{encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
assert.equal(output.match(/PASS /g)?.length,scenes.length)
assert.equal(git('rev-parse','HEAD'),head)
assert.equal(git('status','--porcelain'),'')
for(const [,id] of scenes)assert.ok(fs.statSync(path.join(dir,id+'.png')).size>4096)
console.log('Passed',scenes.length,'interactions, original unchanged')
