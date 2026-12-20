// Real switch in a disposable demo profile. Scripted activity from the local checkpoint transport test.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const name='ReviewTimes8-'+Date.now()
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
  const c=await ensemble.createChat({ title:'Check the rough cuts',cwd:temp })
  await ensemble.setChatLead(c.id,who)
  await st().openChat(c.id)
  st().setFocus(who)
  window.key=c.id+':'+who
  window.toggle=()=>one('[aria-label="Keep progress during review"]')
  window.__settingsAt('Video and sound')
  await until(toggle,'Missing switch')
  check(!st().settings.reviewCheckpoints,'Enabled by default')
  toggle().scrollIntoView({block:'center'})
  return 'PASS off by default'
}
async function enable(){
  toggle().click()
  await until(()=>st().settings.reviewCheckpoints===true,'Could not enable')
  st().setModal(null)
  await sl(400)
  window.__settingsAt('Video and sound')
  await until(()=>toggle()?.getAttribute('aria-checked')==='true','Preference missing after reopen')
  toggle().scrollIntoView({block:'center'})
  return 'PASS enabled'
}
async function show(){
  st().setModal(null)
  await sl(420)
  await ensemble.send({chatId:st().chatId,to:who,text:'Check the export timing checklist.'})
  const id=await until(()=>st().agents[key]?.runId,'Missing demo run')
  await sl(350)
  window.pushState8=patch=>window.__ensemble.setState(s=>({agents:{...s.agents,[key]:{...s.agents[key],...patch}}}))
  pushState8({chatId:st().chatId,accountId:who,model:'gpt-6.3-astra',phase:'thinking',lastSignalAt:Date.now()-81000,
    signalKind:'tool-end',runId:id,queued:0,steps:17,turnStartedAt:Date.now()-175000,
    reviewActivity:{clip:2,total:16,pages:14,picture:5.967,sound:10}})
  const button=await until(()=>one('button[aria-label^="Run details for"]'),'Missing details')
  check(button.innerText.includes('Clip 2/16'),'Wrong clip')
  button.click()
  const card=await until(()=>one('[data-review-times]'),'Missing times')
  check(/00:05\.967/.test(card.innerText)&&/00:10\.000/.test(card.innerText),'Mixed streams')
  await until(()=>one('[data-run-check=open]'),'Run is no longer open')
  return 'PASS two distinct labels'
}
async function quiet(){
  check(one('[data-review-times]'),'Closed on resize')
  pushState8({reviewActivity:{clip:14,total:16,pages:3,shortened:true,sound:32.5}})
  await until(()=>one('[data-review-times]')?.innerText.includes('No label'),'Missing label invented')
  const bounds=one('[data-review-times]').getBoundingClientRect()
  check(bounds.left>=0 && bounds.right<innerWidth && bounds.bottom<innerHeight,'Clipping')
  check(one('[data-review-times]').innerText.includes('shortened'),'Missing warning')
  return 'PASS shortened and missing'
}
async function silent(){
  pushState8({reviewActivity:{clip:16,total:16,pages:1,silent:true,picture:0}})
  await until(()=>one('[data-review-times]')?.innerText.includes('No audio track'),'No track missing')
  const body=one('[data-review-times]').innerText
  check(body.includes('00:00.000')&&!body.includes('%')&&body.includes('1 page returned'),'Zero label or count missing')
  return 'PASS first picture, no track'
}
async function stop(){
  await ensemble.stop(st().chatId)
  await until(()=>st().agents[key].phase==='idle','Stop all missed this run')
  await until(()=>!one('[data-review-times]')&&!one('[data-review-step]'),'Old activity stayed up')
  return 'PASS activity gone'
}
const scenes=[[setup,'off-light',1400,900],[enable,'on-dark',960,678],[show,'times-light',1370,873],
  [quiet,'quiet-dark',960,676],[silent,'silent-dark',1220,810],[stop,'stop-light',1230,810]]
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
