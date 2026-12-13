// Run the real picker and provider adapter on the offline demo team.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const name = 'Astra' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, {recursive:true})
console.log(dir)
const setup = JSON.parse(readFileSync('scripts/visual/auto-effortui57.json','utf8'))[1].js
async function start() {
  const id = __gpt().id
  const api = window.ensemble
  await api.updateAccount(id,{model:null,effort:null})
  const chat = await api.createChat({cwd:'scripts/visual/northwind57',title:'Plan the weekly report'})
  await api.setChatLead(chat.id,id)
  await __S().openChat(chat.id)
  await __S().setUltra(chat.id,true)
  __S().setFocus(id)
  await __sl(1200)
  window.assertUI = (ok,msg) => { if (!ok) throw Error(msg+' '+__say()) }
  window.verifyMenu = async () => {
    assertUI(await __open(),'No model menu')
    const box = document.querySelector('[role="menu"]').getBoundingClientRect()
    assertUI(box.top >= 0 && box.bottom <= innerHeight && box.right <= innerWidth && box.left >= 0, 'Menu clipped')
    assertUI(__items().some(x=>x.innerText.includes('Persistent reasoning')), 'No Persistent')
    return __say()
  }
  assertUI(__modelBtn()?.innerText.includes('Max'),'No Max preview')
  return await verifyMenu()
}
async function choose() {
  await __pick(/^Max reasoning/)
  assertUI(__gpt().model==='gpt-6.3-astra' && __gpt().effort==='max','Max preset')
  await verifyMenu()
  await __pick(/^Persistent reasoning/)
  assertUI(__gpt().effort==='persistent' && __gpt().model==='gpt-6.3-astra','Persistent preset')
  await __S().setUltra(__S().chatId,false)
  await __sl(400)
  await window.ensemble.send({chatId:__S().chatId, to:__gpt().id,mode:'direct',text:'Summarize the report in one sentence.'})
  for(let i=0;i<80&&!document.body.innerText.includes('Astra 6.3 · Persistent');i++) await __sl(250)
  assertUI(document.body.innerText.includes('Astra 6.3 · Persistent'),'Missing receipt')
  await verifyMenu()
  await __pick(/^Max reasoning/)
  assertUI(document.body.innerText.includes('Astra 6.3 · Persistent') && __gpt().effort === 'max','Historical effort changed')
  return 'Both presets and reply history passed'
}
async function study() {
  await __close()
  await window.ensemble.send({chatId:__S().chatId,to:__gpt().id,text:'/learn https://www.youtube.com/@sample'})
  for(let i=0;i<80&&!document.body.innerText.includes('no skill was saved');i++) await __sl(250)
  assertUI(document.body.innerText.includes('4.6×') && document.body.innerText.includes('no skill was saved'),'Missing channel calculation')
  return 'Channel calculation passed'
}
const steps=[
 {size:[960,720], theme:'light',wait:2000},
 {js:setup,wait:350},
 {js:'return await ('+start+')()',shot:'small-light.png'},
 {theme:'dark',wait:480,shot:'small-dark.png'},
 {js:'return await ('+choose+')()',wait:300, shot:'receipt.png'},
 {size:[1440,900], wait:550},
 {js:'return await verifyMenu()',shot:'large-dark.png'},
 {theme:'light',wait:480,shot:'large-light.png'},
 {js:'return await ('+study+')()',wait:600,shot:'study-light.png'},
 {theme:'dark',size:[960,720],wait:620,shot:'study-dark.png'},
]
const script=resolve(dir,'check.json')
writeFileSync(script,JSON.stringify(steps))
const out=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-Speed','6','-TimeoutSec','95'],{encoding:'utf8'})
console.log(out)
if(!out.includes('Channel calculation passed') || !out.includes('Both presets and reply history passed') || /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) ||
   steps.some(s=>s.shot&&!out.includes('[shot] '+s.shot))) process.exitCode=1
