// End-to-end: two ways to send, skipping, real dispatch underneath and opting out.
// node scripts/visual/launch.mjs — development demo only
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const name = 'GoLaunch' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)
async function setup() {
  window.waitFor = ms => new Promise(r => setTimeout(r,ms))
  for (let i = 0; i < 4; i++) {
    const next = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat)$/.test(b.textContent.trim()))
    if (!next) break
    next.click()
    await waitFor(1000)
  }
  window.S = () => window.__ensemble.getState()
  window.scene = () => document.querySelector('[data-go-launch]')
  window.events = []
  window.sounds = []
  const playBuffer = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function(...args) {
    if (this.buffer?.duration > 11.9) sounds.push(this.context)
    return playBuffer.apply(this,args)
  }
  const AudioElement = window.Audio
  window.Audio = function(src) {
    const audio = new AudioElement(src)
    audio.muted = true
    sounds.push(audio)
    return audio
  }
  // The run is silent. A muted element and a context behind a closed gain still play, so every check below holds.
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function(to,...rest) {
    if (!(to instanceof AudioDestinationNode)) return connect.call(this,to,...rest)
    const quiet = this.context.createGain()
    quiet.gain.value = 0
    connect.call(this,quiet)
    return connect.call(quiet,to,...rest)
  }
  window.addEventListener('ensemble-launch', e => events.push(e.detail))
  window.check = (test, label) => { if (!test) throw Error(label+' '+JSON.stringify([document.hidden, events, S().view, S().chatId, S().modal,matchMedia('(prefers-reduced-motion: reduce)').matches])) }
  window.ask = async (text, mode) => {
    const before = sounds.length
    const lead = S().accounts.find(a => a.provider === 'claude')
    const chat = await ensemble.createChat({ cwd:'scripts/visual/northwind57', title:'Design a launch page' })
    await ensemble.setChatLead(chat.id,lead.id)
    await S().openChat(chat.id)
    S().setFocus(lead.id)
    if (mode || text.startsWith('/gocrazy ')) await ensemble.setUltra(chat.id,true)
    await waitFor(300)
    if (mode) {
      const n = events.length
      const menu = document.querySelector('[aria-label^="Way of working:"]')
      check(menu, 'Mode menu missing')
      menu.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}))
      await waitFor(180)
      const more = document.querySelector('[aria-label^="More ways of working"]')
      check(more,'Missing more modes')
      more.click()
      await waitFor(190)
      const option = [...document.querySelectorAll('[role^="menuitem"]')].find(x=>x.textContent.includes('Go crazy'))
      check(option,'Missing Go crazy')
      option.click()
      await waitFor(480)
      const box = document.querySelector('textarea[placeholder^="Go crazy"]')
      check(box && !scene() && events.length===n && sounds.length===before,'Selecting the mode should stay quiet')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,text)
      box.dispatchEvent(new Event('input',{bubbles:true}))
      await waitFor(140)
      const button = document.querySelector('button[aria-label="Go crazy"]')
      check(button && !button.disabled && !scene() && events.length===n,'Send should be ready without launching')
      button.click()
    } else await ensemble.send({chatId:chat.id,to:lead.id,text,mode})
    if (mode && S().settings.launchAnimation!==false) {
      for (let i=0;i<50 && !scene();i++) await waitFor(60)
    }
    await waitFor(290)
    return chat.id
  }
  window.launch = async (mode) => {
    const n = events.length
    const id = await ask((mode ? '' : '/gocrazy ')+'design the landing page', mode)
    check(scene() && events.length === n+1 && events[n] === id,'Expected one launch')
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter', repeat:true}))
    await waitFor(60)
    const box=scene()?.getBoundingClientRect()
    check(box && box.x===0 && box.y===0 && Math.abs(box.width-innerWidth)<1 && Math.abs(box.height-innerHeight)<1,'Launch must survive held Enter and fill the viewport')
    check(Object.values(S().agents).some(a=>a.chatId===id && a.phase!=='idle'), 'Agent should be running during launch')
    return 'Animation and dispatch in '+id
  }
  return 'ready'
}
const steps = [
  { size:[1440,900],theme:'dark',wait:2200 },
  { js:'return await ('+setup.toString()+')()' },
  { js:'await ask("Hello"); check(!events.length && !scene(),"Unexpected animation"); return "Plain message passed"' },
  { js:'return await launch()', shot:'close-dark.png' },
  { wait:3870, shot:'flight-dark.png' },
  { js:'check(scene(),"Scene gone early"); check(sounds.length===1 && sounds[0].currentTime>2 && !sounds[0].paused,"Sound did not start"); window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"})); await waitFor(150); check(!scene() && sounds[0].paused,"Skip failed");return "Escape passed"' },
  { theme:'light',size:[960,720],wait:450 },
  { js:'await ensemble.updateSettings({launchSound:false}); return await launch("gocrazy")',shot:'close-light.png' },
  { wait:3870,shot:'flight-light.png' },
  {wait:3360, shot:'warp-light.png'},
  {wait:150,js:'await waitFor(5090);check(!scene() && sounds.length===1,"Natural exit or mute failed");return "Natural exit and mute passed"' },
  { js:`await ensemble.updateSettings({launchSound:true})
    S().setModal({kind:'settings'})
    await waitFor(500)
    const input=document.querySelector('input[accept*="audio/mpeg"]')
    check(input,'Launch soundtrack input missing')
    input.parentNode.scrollIntoView({block:'center'})
    const transfer=new DataTransfer()
    transfer.items.add(new File([Uint8Array.from(atob('${readFileSync(process.argv[2]||"src/renderer/src/components/ultra/ignition.mp3").toString("base64")}'),x=>x.charCodeAt(0))],'test.mp3',{type:'audio/mpeg'}))
    window.mp3=transfer.files[0]
    input.files=transfer.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
    await waitFor(900)
    check(document.body.innerText.includes('Use built-in'),'Local MP3 failed')
    return "Custom soundtrack loaded"`, shot:'track-light.png' },
  { js:`S().setModal(null); await waitFor(350); await launch()
    await waitFor(500)
    check(sounds[1]?.state === "running" && sounds[1].currentTime>.1,'Local MP3 did not play')
    scene().click()
    await waitFor(150)
    check(!scene() && sounds.length===2 && sounds[1].state==="closed","Click to skip failed")
    return "Click passed"` },
  { js:`S().setModal({kind:'settings'})
    await waitFor(500)
    const input=document.querySelector('input[accept*="audio/mpeg"]')
    check(input.multiple,'Multiple file selection missing')
    input.parentNode.scrollIntoView({block:'center'})
    window.loadTracks=async names=>{
      const t=new DataTransfer()
      for(const name of names) t.items.add(new File([name==='bad.mp3' ? 'bad' : mp3],name,{type:'audio/mpeg'}))
      input.files=t.files
      input.dispatchEvent(new Event('change',{bubbles:true}))
      for (let i=0; i<40; i++){
        await waitFor(90)
        if(!document.querySelector('select[aria-label="Go crazy scene"]').disabled) return
      }
      throw Error('Import timed out')
    }
    const sceneNames=['01-Ignition.mp3','02-Eclipse.mp3','03-Relay.mp3','04-Gravity.mp3']
    await loadTracks(sceneNames)
    const menu=document.querySelector('select[aria-label="Go crazy scene"]')
    check(menu.options.length===5 && menu.value==='-1','Expected rotation')
    const saved=localStorage.getItem('ensemble.launch.mp3')
    check(!saved.includes('Ignition.mp3'),'File name leaked')
    await loadTracks(['good.mp3','bad.mp3'])
    check(input.parentNode.querySelector('[role=alert]') && localStorage.getItem('ensemble.launch.mp3')===saved,'Bad import replaced tracks')
    await loadTracks([...sceneNames, 'extra.mp3'])
    check(localStorage.getItem('ensemble.launch.mp3')===saved,'Excess import replaced tracks')
    await loadTracks(sceneNames)
    return "Four tracks loaded. Invalid sets leave all four intact"`, shot:'rotation-light.png' },
  { theme:'dark',size:[1440,900],wait:430,shot:'rotation-dark.png' },
  { js:`S().setModal(null);await waitFor(250)
    for (const name of ['Ignition','Eclipse','Relay','Gravity','Ignition']){
      await launch()
      await waitFor(380)
      check(scene()?.dataset.launchCut===name,'Expected '+name)
      check(sounds.at(-1)?.state==='running','Track not playing '+name)
      scene().click()
      await waitFor(180)
      check(!scene() && sounds.at(-1)?.state==='closed','Track kept playing '+name)
    }
    return "Four sends plus wrap passed"` },
  { js:`S().setModal({kind:'settings'});await waitFor(450)
    const builtIn=[...document.querySelectorAll('button')].find(b=>b.textContent==='Use built-in')
    builtIn.click()
    await waitFor(150)
    const select=document.querySelector('select[aria-label="Go crazy scene"]')
    check(select.value==='-1' && [...select.options].map(o=>o.textContent).join()==='Rotate 4 scenes,Ignition,Eclipse,Relay,Gravity' && !localStorage.getItem('ensemble.launch.mp3').includes('base64'),'Restore failed')
    select.value='3'
    select.dispatchEvent(new Event('change',{bubbles:true}))
    await waitFor(150)
    S().setModal(null)
    await waitFor(300)
    await launch()
    check(scene().dataset.launchCut==='Gravity' && /gravity/i.test(sounds.at(-1).src) && !sounds.at(-1).paused,'Bundled track did not play')
    scene().click()
    await waitFor(160)
    return 'Reset and pin passed'` },
  { js:`// A profile of 7.0.0 or earlier that had picked the fifth scene, Original, which is gone with its score.
    localStorage.setItem('ensemble.launch.mp3','{"choice":4}')
    localStorage.removeItem('ensemble.launch.next')
    await launch()
    check(scene().dataset.launchCut==='Ignition' && /ignition/i.test(sounds.at(-1).src) && !sounds.at(-1).paused,'A saved Original must return to the rotation')
    scene().click()
    await waitFor(160)
    S().setModal({kind:'settings'});await waitFor(450)
    const select=document.querySelector('select[aria-label="Go crazy scene"]')
    check(select.value==='-1' && select.options.length===5 && ![...select.options].some(o=>/original/i.test(o.textContent)),'Original is still offered')
    check(!sounds.some(s=>/go-crazy/i.test(s.src||'')),'The retired score played')
    S().setModal(null)
    await waitFor(250)
    return 'A saved Original takes turns over the four scenes'` },
  { js:'await ensemble.updateSettings({ launchAnimation:false }); await ask("design the landing page","gocrazy");check(!scene() && events.length===10 && sounds.length===9,"Opt out failed");return "Opt out passed"' },
]
const script = resolve(dir,'check.json')
writeFileSync(script,JSON.stringify(steps))
const log = execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','180','-Fresh'],{encoding:'utf8'})
console.log(log)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(log) || !log.includes('Opt out passed') || steps.some(s=>s.shot&&!log.includes('[shot] '+s.shot))) process.exitCode=1
