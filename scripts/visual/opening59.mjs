// Isolated demo. Exercise launch, return to work, and drafting without sending.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Opening' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)
for (const project of ['Harbor','Northwind','Atlas']) mkdirSync(resolve(dir, project))
async function setup(root) {
  window.demoDir = root
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.$ = s => document.querySelector(s)
  window.S = () => window.__ensemble.getState()
  window.expect = (ok, message) => { if (!ok) throw Error(message) }
  for (let i = 0; i < 9; i++) {
    const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(850)
  }

  expect(!$('#opening'), 'Startup stuck')
  S().newChat()
  window.__ensemble.setState({draftCwd: demoDir+'Harbor'})
  await sl(550)
  return 'Ready'
}

async function recent() {
  for (const [project,title] of [['Harbor','Plan the launch sequence'],['Northwind','Polish the new search results'],['Atlas','Check the accessibility report']]) {
    const c = await window.ensemble.createChat({ cwd:demoDir+project, title })
    if (project === 'Harbor') window.harbor = c.id
    await sl(240)
  }
  S().newChat()
  window.__ensemble.setState({draftCwd:demoDir+'Harbor'})
  await sl(600)
  expect(!$('.continue-row'), 'Duplicate recent list')
  await window.ensemble.updateSettings({sidebarCollapsed:true})
  await sl(500)
  const first = $('.continue-row')
  expect(first?.textContent.includes('Plan the launch'), 'Wrong project: '+$('.continue-work')?.innerText)
  expect(document.querySelectorAll('.continue-row').length === 3, 'Expected three projects')
  expect([...document.querySelectorAll('.continue-row,.workspace-row')].every(e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().bottom <= innerHeight), 'Workspace overflow')
  return 'Three projects in view'
}

async function resume() {
  $('.continue-row').click()
  await sl(800)
  expect(S().chatId === harbor, 'Wrong conversation opened')
  S().newChat()
  await sl(500)
  $('.continue-label').click()
  await sl(200)
  expect(!$('.continue-row'), 'Collapse failed')
  await S().openChat(harbor)
  await sl(500)
  S().newChat()
  await sl(500)
  expect(!$('.continue-row'), 'Collapse lost')
  $('.continue-label').click()
  await sl(200)
  return 'Returned to the right chat, preference remembered'
}

async function changeLead() {
  for (const label of ['Let Hello lead', 'Keep Main']) {
    // From "+", and back from the pill that says another account leads.
    const picked = $('.composer [data-send-to]')
    expect(label === 'Keep Main' ? picked?.textContent.trim() === 'Hello leads' : !picked, 'Wrong lead said: ' + picked?.textContent)
    const target = picked || $('.composer button[aria-label^="Add files, people"]')
    target.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0, pointerType:'mouse'}))
    await sl(400)
    const item = [...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent.includes(label))
    expect(item,'Lead choice missing: '+label)
    item.click()
    await sl(400)
    expect(label === 'Keep Main' ? !S().draftLead : S().accounts.find(a => a.id === S().draftLead)?.name === 'Hello', 'Lead did not change')
  }
  expect(!$('.composer [data-send-to]'), 'The usual lead needs no word')
  return 'Lead changed and restored without sending'
}

async function plan() {
  window.write = async (el, text) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await sl(180)
  }
  await write($('.composer textarea'), 'Keep the original palette.')

  window.button = label => [...document.querySelectorAll('[data-director] button')].find(b => b.innerText.includes(label)).click()
  window.planFilm = async () => {
    if (!$('#lp-starters')) $('[aria-controls="lp-starters"]').click()
    await sl(250)
    ;[...document.querySelectorAll('#lp-starters button')].find(b => b.textContent.includes('Plan a film')).click()
  }
  await planFilm()
  await sl(430)
  expect(S().modal.chatId === null, 'Opened existing chat plan')
  await write($('[data-director] input'), 'Harbor Audio')
  await write($('[data-director] textarea'), 'Separate a voice from a busy room in one gesture. Let us hear the room before the switch.')
  await write($('[data-director] input[type=number]'), '15')

  button('Draft for team')
  await sl(700)
  const t = $('.composer textarea').value
  expect(t.startsWith('Keep the original palette.') && t.includes('Harbor Audio') && !S().chatId && S().chats.length === 3, 'Unsent draft lost')
  const home = S().draftCwd
  for (const cwd of [demoDir+'Atlas', home]) {
    S().setDraftCwd(cwd)
    await sl(200)
    await planFilm()
    await sl(350)
    expect(($('[data-director] input').value === 'Harbor Audio') === (home === cwd), 'Cross-project film plan')
    $('[aria-label="Close planner"]').click()
    await sl(350)
  }
  return 'New film brief drafted without sending'
}
const script = resolve(dir, 'visual.json')
const shots = [
  { size:[960,620], theme:'light', wait:1800 },
  { js:'return await ('+setup+')('+JSON.stringify(dir+'/')+')', shot:'empty.png' },
  { js:'return await ('+recent+')()', shot:'light-small.png' },
  { theme:'dark', wait:500, shot:'dark-small.png' },
  { size:[1440,900], theme:'light', wait:500 },
  { js:'return await ('+resume+')()', shot:'light-large.png' },
  { theme:'dark', wait:500, shot:'dark-large.png' },
  { js:'return await ('+changeLead+')()' },
  { js:'return await ('+plan+')()', shot:'draft.png' },
]
writeFileSync(script, JSON.stringify(shots))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '115'], { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || !out.includes('New film brief drafted without sending') ||
  shots.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
