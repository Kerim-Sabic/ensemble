// Disposable desktop profile and scripted accounts. All screens are real app UI.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const name = 'RequestResult8-' + Date.now()
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
console.log(dir)

async function setup(temp) {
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
  window.chat8 = await ensemble.createChat({title:'Video exporter',cwd:temp})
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
  window.showChoices=async()=>{
    const b=one('[aria-label^="Way of working: Auto"]')
    check(b,'No Auto menu')
    for(const type of ['pointerdown','pointerup'])b.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'mouse',button:0}))
    return until(()=>all('[role^=menuitem]').find(m=>m.textContent.includes('Choose a result')),'No result choice')
  }
  window.pick=async id=>{
    if(!one('[role=dialog]'))(await showChoices()).click()
    const choice=await until(()=>one('[data-pick="'+id+'"]'),'Missing choice '+id)
    choice.click()
    await sl(110)
  }
  window.useIt=async()=>{
    btn('Use for this message').click()
    await until(()=>!one('[role=dialog]') && one('[data-result]'),'Choice missing')
  }
  window.example='The “Create a video” button crashes after I reopen a project. Fix the app and verify the export queue.'
  await edit(example)
  await showChoices()
  return 'PASS option in Auto'
}

async function dialog(){
  all('[role^=menuitem]').find(m=>m.textContent.includes('Choose a result')).click()
  await pick('software')
  const checks=all('[data-check]')
  check(checks.length===6,'Wrong evidence choices')
  const key = (code, mods) => window.dispatchEvent(new KeyboardEvent('keydown',{...mods,code,bubbles:true,cancelable:true}))
  check(key('KeyE',{ctrlKey:true,shiftKey:true}) && key('KeyU',{altKey:true}), 'A composer shortcut fired under the preview')
  check(!st().chats.find(c=>c.id===chat8.id).ultra,'Choice pinned Max')
  one('[role=dialog] input[type=checkbox]').click()
  one('[data-check=restart]').click()
  one('[data-check=flow]').click()
  await sl(130)
  check(!one('[role=dialog]').innerText.includes('Auto would add'),'Wrong claim about default instructions')
  return 'PASS preview'
}
async function small(){
  const dlg=one('[role=dialog]').getBoundingClientRect()
  const button=btn('Use for this message').getBoundingClientRect()
  check(dlg.left>0 && dlg.top>0 && button.bottom<innerHeight && dlg.right<=innerWidth,'Dialog overflows')
  check(all('[data-check][aria-pressed=true]').length===2,'Choices lost')
  return 'PASS narrow preview'
}
async function line(){
  await useIt()
  const txt=one('[data-result]').innerText
  check(/One owner/.test(txt) && /Real workflow/.test(txt) && /After restart/.test(txt),'Wrong summary')
  check(box().value===example,'Original message changed')
  return 'PASS original message'
}
async function reset(){
  one('[aria-label="Change the result"]').click()
  await pick('answer')
  btn('Cancel').click()
  await sl(250)
  check(one('[data-result=software]'),'Cancel changed the result')
  await edit(example+' ')
  await edit(example)
  check(!one('[data-result]'),'Old choice restored after editing')
  await pick('answer')
  await useIt()
  st().setFocus(mate8.id)
  await sl(250)
  st().setFocus(lead8.id)
  await sl(250)
  check(!one('[data-result]'),'Old choice restored after changing accounts')
  await pick('edit')
  await useIt()
  const c=document.createElement('canvas')
  c.width=2
  c.height=2
  const bytes=await new Promise(resolve=>c.toBlob(resolve))
  const data=new DataTransfer()
  data.items.add(new File([bytes],'sample.png',{type:'image/png'}))
  box().dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  const remove=await until(()=>one('.composer [aria-label^="Remove "]'),'No pasted file')
  remove.click()
  await sl(200)
  check(!one('[data-result]'),'Old choice restored after attaching and removing')
  await edit('In the dashboard the button marked "render a film" is disabled. Fix the button.')
  await pick('review')
  check(one('[role=dialog]').innerText.includes('Auto would add'),'Guessed coaching missing')
  return 'PASS reset on edits, account and attachments'
}
async function send(){
  await pick('software')
  one('[data-check=restart]').click()
  await useIt()
  one('.composer button[aria-label="Send"]').click()
  await until(()=>one('[data-chosen=software]'),'Missing badge after send')
  check(all('[data-chosen]').length===1 && !one('[data-result]') && box().value==='', 'Sent twice or stayed selected')
  return 'PASS once to demo hub'
}
async function failure(){
  window.realSend=st().send
  // Simulate the renderer seeing the normal send() failure result.
  let args
  window.__ensemble.setState({send:async(...inputs)=>{args=inputs;return false}})
  try{
    await edit('Why was this button unavailable?')
    await pick('answer')
    await useIt()
    one('.composer button.send-task').click()
    await until(()=>args && !one('[data-result]') && box().value.startsWith('Why was'),'Send failure restored the choice or lost the message')
    check(args[3].scope.kind==='answer' && !args[3].steer,'Wrong options')
  }finally{window.__ensemble.setState({send:realSend})}
  return 'PASS failure recovery'
}
const scenes=[[setup,'menu-light',1280,860],[dialog,'choices-light',1280,900],[small,'choices-dark',932,635],
  [line,'line-dark',932,635],[reset,'review-dark',1340,850],[send,'sent-light',1190,880],[failure,'failed-dark',940,695]]
const script=path.join(dir,'steps.json')
fs.writeFileSync(script,JSON.stringify([{size:[1280,860],theme:'light',wait:1700},...scenes.map(([fn,id,w,h])=>({
  size:[w,h],theme:id.split('-')[1],wait:450,shot:id+'.png',js:'return ('+fn.toString()+')('+JSON.stringify(dir)+')'
}))]))
const output=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','125'],{encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
assert.equal(output.match(/PASS /g)?.length,scenes.length)
for(const [,id] of scenes)assert.ok(fs.statSync(path.join(dir,id+'.png')).size>4096)
console.log('Passed',scenes.length,'interactions')
