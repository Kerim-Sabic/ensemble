// The plan, question and local IPC are the real offline demo. Only the long clock and peers are simulated.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Activity' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, {recursive:true})
console.log(dir)
const setup = JSON.parse(readFileSync('scripts/visual/auto-effortui57.json','utf8'))[1].js
async function start() {
  window.ok = (test,msg) => { if (!test) throw Error(msg + ' ' + document.body.innerText.slice(-700)) }
  window.findRun = selector => document.querySelector(selector)
  window.waitRun = async (test,msg) => {
    for (let i=0;i<250;i++) { if (test()) return; await __sl(55) }
    ok(false,msg)
  }
  window.runAccount = __gpt().id
  await window.ensemble.updateAccount(runAccount,{ model:'gpt-6.3-astra', effort:'persistent' })
  const chat = await window.ensemble.createChat({cwd:'scripts/visual/northwind57',title:'Pricing page and checkout'})
  await window.ensemble.setChatLead(chat.id,runAccount)
  await __S().openChat(chat.id)
  __S().setFocus(runAccount)
  await __sl(500)
  window.keyOf = id => chat.id+':'+id
  window.current = () => __S().agents[keyOf(runAccount)]
  window.assertFits = () => {
    for (const sel of ['.run-wrap','.run-trigger','.run-details']) {
      const element = findRun(sel)
      if (!element) continue
      const b = element.getBoundingClientRect()
      ok(b.left>=0 && b.right<=innerWidth+1 && b.top>=0 && b.bottom<=innerHeight+1 && element.scrollWidth<=element.clientWidth+1,'Overflow '+sel+' '+JSON.stringify([b.x,b.y,b.width,b.height,element.scrollWidth,element.clientWidth,innerWidth,innerHeight]))
    }
  }
  window.logPhases = new Set()
  window.track = setInterval(()=>{
    const st = current()
    if (st?.runId && findRun('.run-trigger')) logPhases.add(st.phase)
  },30)
  ok(!findRun('.run-wrap'),'Inactive run shown')
  await window.ensemble.send({chatId:chat.id,to:runAccount,mode:'plan',text:'Plan the pricing page with three tiers, annual billing and a working checkout.'})
  await waitRun(()=>findRun('.run-trigger'),'No visible run')
  window.earliest = findRun('.run-clock').innerText
  const actual = await window.ensemble.checkActivity(chat.id, runAccount)
  ok(actual?.runId && actual.runId===current().runId,'Missing live session')
  await waitRun(()=>current().requestedEffort==='persistent','Wrong requested effort')
  return 'Live demo started with Persistent'
}

async function check() {
  await waitRun(()=>current().phase==='waiting' && findRun('[data-run-status="waiting"]'),'Question did not stay visible')
  await __sl(250)
  clearInterval(track)
  ok(['thinking','tool','responding','waiting'].every(x=>logPhases.has(x)),'Missing phase '+[...logPhases].join(','))
  ok(earliest!==findRun('.run-clock').innerText,'Clock did not tick')
  const scroller = findRun('[data-view-scope]').parentElement
  const y = findRun('.run-wrap').getBoundingClientRect().y
  scroller.scrollTop = 0
  await __sl(250)
  ok(y===findRun('.run-wrap').getBoundingClientRect().y,'Bar scrolled away')
  window.lastAt = current().lastSignalAt
  findRun('.run-trigger').click()
  await waitRun(()=>findRun('[data-run-check="open"]'),'No local response')
  ok(findRun('.run-details').innerText.includes('Persistent'),'Effort missing')
  findRun('[aria-label="Check local run again"]').click()
  await __sl(350)
  ok(findRun('[data-run-check="open"]')&&current().lastSignalAt===lastAt,'Local probe manufactured progress')
  assertFits()
  return 'Pinned through '+[...logPhases].join(', ')+' with an independent local response'
}
async function review() {
  findRun('[aria-label="Close run details"]').click()
  await __sl(260)
  const other = __S().accounts.find(a=>a.id!==runAccount)
  __S().setFocus(other.id)
  await __sl(270)
  findRun('.run-wrap .run-action').click()
  await __sl(700)
  ok(__S().focus[__S().chatId]===runAccount && document.body.innerText.includes('Go ahead with this plan?'),'Review did not find question')
  assertFits()
  return 'Review found the right teammate and pending question'
}
async function finish() {
  const question = __S().items[keyOf(runAccount)].find(it=>it.id===current().pendingItemId)
  ok(question?.kind==='question','Missing pending row')
  await window.ensemble.respondQuestion(question.requestId, null)
  await waitRun(()=>!findRun('.run-wrap') && current().phase==='idle','Stale row remained')
  ok(!await window.ensemble.checkActivity(__S().chatId,runAccount),'Idle probe did not return null')
  window.setAgent = (id,patch) => {
    const k=keyOf(id)
    window.__ensemble.setState(s=>({agents:{...s.agents,[k]:{...s.agents[k], accountId:id, chatId:s.chatId, ...patch}}}))
  }
  window.silent = () => setAgent(runAccount,{
    phase:'thinking',activity:'Thinking',requestedEffort:'persistent',turnStartedAt:Date.now()-454000,
    runId:'visual-only',lastSignalAt:Date.now()-84000,signalKind:'thinking',steps:4,
  })
  silent()
  await __sl(450)
  ok(findRun('[data-run-status="quiet"]') && findRun('.run-trigger').innerText.includes('No update for'),'Missing quiet label')
  assertFits()
  return 'No stale status after completion. Simulated silence visible'
}
async function multiple() {
  const ids=__S().accounts.filter(a=>a.id!==runAccount).map(a=>a.id)
  for (const [i,id] of ids.entries()) setAgent(id,{runId:'demo'+i,phase:'tool',queued:0,steps:2,activity:'Running tests',turnStartedAt:Date.now()-124000,lastSignalAt:Date.now()-(i?800:79000),signalKind:'tool',toolHeartbeatAt:i?undefined:Date.now()-4200})
  await __sl(450)
  findRun('.run-trigger').click()
  await __sl(500)
  const rows=[...document.querySelectorAll('.run-details button[aria-pressed]')]
  ok(rows.length===ids.length+1,'Missing team')
  ok(findRun('[data-run-check="ended"]'),'Did not distinguish ended run')
  const heartbeat=rows.find(row=>row.innerText.includes('Tool checked in'))
  ok(heartbeat,'Missing heartbeat')
  heartbeat.click()
  await __sl(310)
  ok(findRun('.run-details').innerText.includes('Tool activity') && findRun('.run-details').innerText.includes('while you wait for output'),'Tool heartbeat confused with output')
  assertFits()
  return 'Parallel runs selectable, ended run and tool check-in distinct'
}
async function resume() {
  findRun('[aria-label="Close run details"]').click()
  await __sl(260)
  setAgent(runAccount,{phase:'responding',activity:'Writing',lastSignalAt:Date.now(),signalKind:'writing'})
  await __sl(500)
  assertFits()
  ok(findRun('[data-run-status="active"]') && !findRun('.run-trigger').innerText.includes('No update'),'Quiet label stuck')
  return 'Fresh activity clears the quiet label'
}

const steps=[
  {size:[960,720],theme:'light',wait:2100},{js:setup,wait:400},
  {js:'return await ('+start+')()',wait:220,shot:'live-960-light.png'},
  {js:'return await ('+check+')()',wait:250,shot:'details-960-light.png'},
  {theme:'dark',wait:500,shot:'details-960-dark.png'},
  {js:'return await ('+review+')()',shot:'request-960-dark.png'},
  {js:'return await ('+finish+')()',shot:'quiet-960-dark.png'},
  {theme:'light',wait:500,shot:'quiet-960-light.png'},
  {size:[1440,900],wait:500,shot:'quiet-1440-light.png'},
  {js:'return await ('+multiple+')()',shot:'team-1440-light.png'},
  {theme:'dark',wait:450,shot:'team-1440-dark.png'},
  {size:[960,720],wait:450},{js:'assertFits()',shot:'team-960-dark.png'},
  {size:[1440,900],wait:450},{js:'return await ('+resume+')()',shot:'writing-1440-dark.png'},
]
// An actual 70-second gap in the demo provider. This path never edits the renderer store.
const slow = process.argv.includes('--quiet')
if (slow) steps.splice(3,steps.length-3,
  {js:"await waitRun(()=>current()?.phase==='thinking','No reasoning step'); window.originalStamp=current().lastSignalAt; return 'Real clock started'",wait:62000},
  {js:"ok(findRun('[data-run-status=quiet]') && current().lastSignalAt===originalStamp,'Quiet minute missing'); assertFits(); return findRun('.run-trigger').innerText.replaceAll('\\n',' ')",shot:'one-minute.png'},
  {js:"findRun('.run-trigger').click(); await waitRun(()=>findRun('[data-run-check=open]'),'Not open'); await __sl(250); assertFits(); ok(current().lastSignalAt===originalStamp,'Probe advanced the clock');return 'Real quiet run still open'",shot:'local-check.png'},
  {size:[1440,900],theme:'dark',wait:650,shot:'local-check-dark.png'},
  {js:"findRun('[aria-label=\\\"Close run details\\\"]').click(); await waitRun(()=>current()?.phase==='tool','No new output');await __sl(300);ok(findRun('[data-run-status=active]')&&current().lastSignalAt>originalStamp,'No recovery');return 'Real quiet run recovered'",shot:'next-tool.png'},
  {js:"await window.ensemble.stop(__S().chatId,runAccount);await waitRun(()=>!findRun('.run-wrap'),'Stop left a stale run');clearInterval(track);return 'Real stop cleared the row'"},
)
const script=resolve(dir,'check.json')
writeFileSync(script,JSON.stringify(steps))
const out=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-Speed',slow?'0.01':'1','-TimeoutSec',slow?'130':'90'],{encoding:'utf8'})
console.log(out)
if((slow ? !out.includes('Real stop cleared the row') : !out.includes('Fresh activity clears the quiet label') || !out.includes('Parallel runs selectable')) ||
   /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) ||
   steps.some(s=>s.shot&&!out.includes('[shot] '+s.shot))) process.exitCode=1
