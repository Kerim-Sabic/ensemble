// Actual desktop account flow in the isolated demo. No UI state injection,
// no installed application and no live CLI, login or model usage.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const name = 'GoogleFlow' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)
// An invented project folder in temp: the demo chat never works in the home folder, which first run refuses.
const project = join(tmpdir(), 'ensemble-gemini-flow65', 'northwind-web')
mkdirSync(join(project, 'src'), { recursive: true })
writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'northwind-web', private: true }, null, 2))

async function start() {
  window.s = () => window.__ensemble.getState()
  window.delay = n => new Promise(r => setTimeout(r,n))
  window.until = async (f,label) => {
    for(let i=0;i<150;i++) { if (f()) return f(); await delay(100) }
    throw Error(label + ' | ' + document.body.innerText.slice(-750))
  }
  window.btn = (re,el=document) => [...el.querySelectorAll('button')].find(b=>re.test(b.textContent.trim()) && !b.disabled)
  window.google = () => s().accounts.find(a => a.provider==='gemini')
  window.fits = el => {
    const {left,right}=el.getBoundingClientRect()
    if(left < -1 || right > innerWidth+1 || el.scrollWidth>el.clientWidth+1) throw Error('Card exceeds window or overflows')
  }
  if(!s().env.demo) throw Error('Demo only')
  window.gcard = () => document.querySelector('.onb [aria-label=Gemini]')
  const g = await until(()=>gcard() && btn(/Sign in with Google/,gcard()),'No Gemini option')
  g.scrollIntoView({block:'center'})
  fits(gcard())
  return 'Gemini offered on first run, no account added'
}
async function connect() {
  btn(/Sign in with Google/,gcard()).click()
  await until(()=>google() && s().logins[google().id]?.state==='waiting', 'Sign-in panel missing')
  await until(()=>gcard().innerText.includes('Simulating Google'), 'Demo is not labelled')
  btn(/^Cancel$/,gcard()).click()
  await until(()=>s().logins[google().id]?.state==='cancelled','Cancel not recorded')
  const id = google().id
  const b = await until(()=>btn(/^Try again$/,gcard()) || btn(/Sign in with Google/,gcard()),'Missing retry')
  b.click()
  await until(()=>s().statuses[id]?.state==='ready' && s().logins[id]?.state==='success','Retry failed')
  if(google().id!==id || s().accounts.filter(a=>a.provider==='gemini').length!==1) throw Error('Duplicate Gemini account')
  gcard().scrollIntoView({block:'center'})
  fits(gcard())
  return 'Cancel, retry and one active account verified'
}
async function team() {
  btn(/^Continue/).click()
  const empty = await until(()=>btn(/^Start with an empty chat$/),'No empty chat option')
  empty.click()
  await until(()=>!document.querySelector('.onb'),'First run did not close')
  await delay(800)
  s().setModal({kind:'add-account'})
  const pane = await until(()=>document.querySelector('[data-gemini]'),'Gemini missing in Add account')
  await until(()=>pane.innerText.includes('On the team'),'Second sign-in offered')
  if(btn(/Sign in with Google/,pane)) throw Error('Duplicate connection offered')
  fits(pane)
  return 'Add account recognises the shared Google login'
}
async function account() {
  s().setModal(null)
  await delay(350)
  s().setModal({kind:'account',id:google().id})
  const sheet = await until(()=>document.querySelector('[role=dialog]'),'Account sheet missing')
  await until(()=>sheet.innerText.includes('Google plan'),'Missing Google plan note')
  if(s().settings.leadId!==google().id) (await until(()=>btn(/^Make lead$/,sheet),'No lead button')).click()
  await until(()=>s().settings.leadId===google().id,'Not the team lead')
  fits(sheet)
  return 'Gemini can lead'
}
async function choose() {
  s().setModal(null)
  await delay(450)
  const chat = await window.ensemble.createChat({title:'Gemini demo',cwd:__PROJECT__})
  await s().openChat(chat.id)
  window.modelButton=()=>document.querySelector('[aria-label^="Model for Gemini"]')
  const b = await until(modelButton,'No Gemini model selector')
  b.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'mouse',button:0,bubbles:true}))
  b.dispatchEvent(new PointerEvent('pointerup',{pointerType:'mouse',button:0,bubbles:true}))
  if(!document.querySelector('[role=menu]')) {await delay(220);if(!document.querySelector('[role=menu]')) b.click()}
  const menu=await until(()=>document.querySelector('[role=menu]'),'Cannot open model menu')
  if(!menu.innerText.includes('Gemini Flash')||/ChatGPT|Astra|Opus|Persistent/.test(menu.innerText))throw Error('Mixed provider catalog: '+menu.innerText)
  return 'Only available Gemini models and efforts'
}
async function send() {
  const item=[...document.querySelectorAll('[role^=menuitem]')].find(el=>el.textContent.includes('Gemini Flash'))
  item.click()
  await until(()=>google().model==='gemini-flash-demo','No model change')
  await delay(400)
  if (!await s().send('Hello!', [], google().id))throw Error('Send failed')
  const key=s().chatId+':'+google().id
  await until(()=>s().agents[key]?.model==='gemini-flash-demo' && (s().items[key]||[]).some(i=>i.kind==='turn'&&i.status==='done'),'No Gemini turn')
  return 'The real demo hub ran the selected model and completed the turn'
}

const run = (fn, shot, wait=420) => ({js:'return await ('+String(fn).replace('__PROJECT__', JSON.stringify(project))+')()',shot,wait})
// The hand-out card at 960 wide: in view, its status line read out, and whether the line is cut short.
async function card() {
  const head = [...document.querySelectorAll('button')].find(b => /^Handed out \d+ tasks/.test(b.innerText.trim()))
  if (!head) throw Error('No hand-out card')
  head.scrollIntoView({block:'center'})
  await delay(500)
  const line = head.querySelector('.tabular')
  const recap = [...document.querySelectorAll('*')].find(e => e.children.length===0 && /of \d+ tasks$/.test(e.textContent.trim()))
  const strip = [...document.querySelectorAll('*')].find(e => e.children.length===0 && /^\d+ of \d+ done/.test(e.textContent.trim()))
  return 'card: ' + head.innerText.replace(/\s+/g,' ').trim() + ' | line cut: ' + (line ? line.scrollWidth > line.clientWidth + 1 : 'no line')
    + ' | recap: ' + (recap ? recap.textContent.trim() : 'none') + ' | strip: ' + (strip ? strip.textContent.trim() : 'none')
}

const steps = [
  {size:[960,720],theme:'dark',wait:2000},run(start,'first-dark.png'),
  {size:[1440,900],theme:'light',wait:500,shot:'first-light.png'},run(connect,'connected-light.png'),
  run(team,'team-light.png'),{size:[960,720],theme:'dark',wait:600,shot:'team-dark.png'},
  run(account,'account-dark.png'),run(choose,'menu-dark.png'),
  {size:[1440,900],theme:'light',wait:600,shot:'menu-light.png'},run(send,'reply-light.png'),
  run(card,'reply-card-1440-light.png'),
  {size:[960,720],theme:'dark',wait:700},run(card,'reply-card-960-dark.png'),
  {theme:'light',wait:500,shot:'reply-card-960-light.png'},
]
const script=resolve(dir,'run.json')
writeFileSync(script,JSON.stringify(steps))
const out=execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','200','-Speed','6'],{encoding:'utf8'})
console.log(out)
if(/\[script error|\[unhandled|BUILD FAILED|TIMED OUT/i.test(out)||steps.some(s=>s.shot&&!out.includes('[shot] '+s.shot)))process.exitCode=1
