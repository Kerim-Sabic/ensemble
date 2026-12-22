// Disposable desktop profile and scripted accounts. All screens are real app UI.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const name = 'ReviewEstimate8-' + Date.now()
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
console.log(dir)
// Synthetic, locally generated timing inputs. The two sizes and durations are deliberately unrelated.
const inputs = ['Opening cut.mp4', 'Studio recording.mp4', 'Missing timing.webm']
const clips = inputs.map(f => path.join(dir,f))
const ff = args=>execFileSync('ffmpeg',['-v','error','-nostdin',...args],{windowsHide:true})
ff(['-f','lavfi','-i','color=purple:size=80x48:rate=30:duration=2.4','-f','lavfi','-i','sine=frequency=480:duration=2.4',
  '-c:v','libx264','-preset','ultrafast','-threads','1','-c:a','aac',clips[0]])
ff(['-f','lavfi','-i','color=black:size=32x32:rate=24:duration=1032','-c:v','libx264','-preset','ultrafast','-threads','1',clips[1]])
fs.writeFileSync(clips[2],'invalid synthetic header')

async function setup([temp,clips]) {
  window.sl = ms => new Promise(r=>setTimeout(r,ms))
  window.st = () => window.__ensemble.getState()
  if(!st().env.demo)throw Error('Demo only')
  window.all = q=>[...document.querySelectorAll(q)]
  window.one = q=>document.querySelector(q)
  window.check = (value,reason)=>{ if(!value)throw Error(reason) }
  window.until = async (test,reason)=>{
    for(let i=0;i<50;i++){
      const value=test()
      if(value)return value
      await sl(90)
    }
    throw Error(reason+' · '+document.body.innerText.slice(-450))
  }
  for(let i=0;i<8;i++){
    const action=all('button').find(b=>/^(Continue|Start with an empty chat|Skip|Start using Ensemble|Get started)/.test(b.innerText.trim()))
    if(!action)break
    action.click()
    await sl(750)
  }
  window.btn = t => all('button').find(b=>b.innerText.trim()===t && !b.disabled)
  window.lead8 = st().accounts.find(a=>a.provider==='chatgpt')
  window.mate8 = st().accounts.find(a=>a.provider==='claude')
  await ensemble.updateAccount(lead8.id,{model:'gpt-6.3-astra'})
  window.chat8 = await ensemble.createChat({title:'Compare three edits',cwd:temp})
  await ensemble.setChatLead(chat8.id,lead8.id)
  await st().openChat(chat8.id)
  st().setFocus(lead8.id)
  await sl(460)
  window.box = ()=>one('.composer textarea')
  window.edit = async text=>{
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box(),text)
    box().dispatchEvent(new Event('input',{bubbles:true}))
    await sl(130)
  }
  await ensemble.send({chatId:chat8.id,to:lead8.id,mode:'direct',text:'Keep these three local edits in this chat.',attachments:clips.map((p,i)=>({kind:'file',path:p,name:p.split(String.fromCharCode(92)).pop()}))})
  await sl(3000)
  const reattach=await until(()=>btn('Attach these 3 clips again'),'Reattach')
  reattach.click()
  await until(()=>one('[data-estimate-review]'),'Estimate button')
  await edit('Keep all clips local. Compare the timing before we plan the review.')
  await sl(400)
  window.count=()=>Object.values(st().items).flat().filter(i=>i.kind==='user').length
  window.token=()=>[count(),box().value,st().chatId,st().accounts.find(a=>a.id===lead8.id)?.model].join('|')
  window.capture=token()
  window.panel=()=>one('[data-review-estimate]')
  window.read=async ()=>{
    one('[data-estimate-review]').click()
    await until(()=>one('[data-estimate-summary]'),'Results')
    await sl(220)
    check(all('[data-estimate-row]').length===3,'three files')
    check(panel().innerText.includes('2 of 3 timed') && panel().innerText.includes('Plan for multiple replies'),'bounds')
    check(panel().innerText.includes('Clip limit 2,048') && panel().innerText.includes('Timing unavailable'),'file warnings')
  }
  window.dismiss=async ()=>{
    one('[role=dialog] button[aria-label=Close]').click()
    await sl(420)
    check(token()===capture && !panel(),'no send, account or draft change')
  }
  return 'PASS attached three local files in a demo draft'
}
async function estimate(){
  await read()
  check(panel().innerText.includes('2,070–2,071'),'12 frame workload')
  return 'PASS real metadata with one missing file'
}
async function narrow(){
  btn('24').click()
  await sl(230)
  check(panel().innerText.includes('1,035–1,036') && !panel().innerText.includes('Plan for multiple replies'),'size sensitivity')
  check(panel().scrollWidth<=panel().clientWidth+1 && document.body.scrollWidth<=innerWidth+1,'fits')
  return 'PASS 24 frame pages'
}
async function detail(){
  btn('6').click()
  await sl(130)
  one('[data-estimate-row] summary').click()
  await sl(180)
  check(panel().innerText.includes('4,140–4,141') && panel().innerText.includes('Picture end 00:02.400') && panel().innerText.includes('Sound end 00:02.400'),'track ends')
  return 'PASS 6 frame example and track ends'
}
async function restored(){
  await dismiss()
  check(!btn('Choose reviewer') && !btn('Review all 3 clips natively'),'offline remains in force')
  return 'PASS local-only controls'
}
async function approved(){
  await edit('Compare the three editing styles.')
  const approve=await until(()=>btn('Review all 3 clips natively'),'approval button in demo')
  approve.click()
  await sl(230)
  check(btn('Clear approvals'),'approved demo clips')
  window.capture=token()
  await read()
  await dismiss()
  check(btn('Clear approvals'),'approval unchanged')
  return 'PASS no changes to demo approvals'
}
async function cancel(){
  const start=token()
  one('[data-estimate-review]').click()
  await sl(10)
  await dismiss()
  await read()
  await dismiss()
  check(start===token(),'cancel left draft intact')
  return 'PASS close and reopen'
}
const scenes=[[setup,'draft-light',1320,900],[estimate,'limits-light',1300,880],[narrow,'narrow-dark',906,612],
  [detail,'details-dark',1260,910],[restored,'offline-dark',942,680],[approved,'choices-light',1320,880],[cancel,'closed-dark',960,700]]
const script=path.join(dir,'steps.json')
fs.writeFileSync(script,JSON.stringify([{size:[1280,860],theme:'light',wait:1700},...scenes.map(([fn,id,w,h])=>({
  size:[w,h],theme:id.split('-')[1],wait:450,shot:id+'.png',js:'return ('+fn.toString()+')('+JSON.stringify([dir, clips])+')'
}))]))
const output=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','125'],{encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
assert.equal(output.match(/PASS /g)?.length,scenes.length)
for(const [,id] of scenes)assert.ok(fs.statSync(path.join(dir,id+'.png')).size>4096)
console.log('Passed',scenes.length,'interactions')
