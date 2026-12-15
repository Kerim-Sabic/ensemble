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
    // The four cuts ship with the app (Kerim, 15 Dec 2026): nothing in Settings picks one or loads another sound.
    check(!document.querySelector('input[accept*="audio/mpeg"]'),'An MP3 import is still offered')
    check(!document.querySelector('select[aria-label="Go crazy scene"]'),'A scene picker is still offered')
    check(!document.body.innerText.includes('Launch scene'),'The Launch scene row is still there')
    return "Settings offers no scene picker or MP3 import"`, shot:'settings-light.png' },
  { theme:'dark',size:[1440,900],wait:430,shot:'settings-dark.png' },
  { js:`S().setModal(null);await waitFor(250)
    localStorage.removeItem('ensemble.launch.next')
    for (const name of ['Ignition','Eclipse','Relay','Gravity','Ignition']){
      await launch()
      await waitFor(380)
      check(scene()?.dataset.launchCut===name,'Expected '+name)
      check(new RegExp(name,'i').test(sounds.at(-1)?.src||'') && !sounds.at(-1).paused,'Its own sound is not playing '+name)
      scene().click()
      await waitFor(180)
      check(!scene() && sounds.at(-1).paused,'Sound kept playing '+name)
    }
    return "Every send plays the next cut with its own sound, and wraps"` },
  { js:`// What 7.0.0 or earlier saved: a pinned scene, or MP3s of the person's own. Neither pins or replaces anything now.
    localStorage.setItem('ensemble.launch.mp3',JSON.stringify({choice:1,tracks:[{cut:'Gravity',data:'data:audio/mpeg;base64,YWJj'},{cut:'Relay',data:'data:audio/mpeg;base64,YWJj'}]}))
    await launch()
    check(scene().dataset.launchCut==='Eclipse' && /eclipse/i.test(sounds.at(-1).src) && !sounds.at(-1).paused,'An old saved choice changed the rotation')
    check(localStorage.getItem('ensemble.launch.mp3')===null,'The old saved choice was not removed')
    scene().click()
    await waitFor(160)
    return 'An older saved choice is removed and the rotation goes on'` },
  { js:'await ensemble.updateSettings({ launchAnimation:false }); await ask("design the landing page","gocrazy");check(!scene() && events.length===8 && sounds.length===7,"Opt out failed");return "Opt out passed"' },
]
const script = resolve(dir,'check.json')
writeFileSync(script,JSON.stringify(steps))
const log = execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','180','-Fresh'],{encoding:'utf8'})
console.log(log)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(log) || !log.includes('Opt out passed') || steps.some(s=>s.shot&&!log.includes('[shot] '+s.shot))) process.exitCode=1
