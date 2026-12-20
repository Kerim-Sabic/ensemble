// Gemini media review in the composer, in the Windows demo: a pasted YouTube link and two attached files.
//   node scripts/visual/gemini-review.mjs        Screenshots go to .shots/GeminiReview<time>/.
// No key, no connector service and nothing sent anywhere: the configured connector is a pretend one handed to the
// window through the demo-only window.__demoConnectors hook. The last send reaches the real demo hub, which
// must reject the fixture grant before any network request.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

async function openDraft() {
  window.pause = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.btn = re => [...document.querySelectorAll('button')].find(b => re.test(b.textContent.trim()) && !b.disabled)
  window.row = () => document.querySelector('[data-gemini-review]')
  window.rowText = () => (row()?.innerText || 'none').replace(/\s+/g, ' ').trim()
  window.box = () => document.querySelector('.composer textarea')
  window.edit = async text => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), text)
    box().dispatchEvent(new Event('input', { bubbles: true }))
    await pause(450)
  }
  window.chips = () => [...document.querySelectorAll('input[aria-label^="Review "][aria-label$=" with Gemini"]')]
  window.picks = () => chips().map(c => (c.checked ? 1 : 0) + (c.disabled ? 'd' : '')).join(',')
  for (let i = 0; i < 6; i++) {
    const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat|Skip)/.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await pause(750)
  }
  const lead = st().accounts.find(a => a.provider === 'chatgpt')
  await ensemble.updateAccount(lead.id, { model: 'gpt-6.3-astra' })
  const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Northwind launch cut' })
  await ensemble.setChatLead(chat.id, lead.id)
  await st().openChat(chat.id)
  st().setFocus(lead.id)
  window.demoKey = chat.id + ':' + lead.id
  window.demoLead = lead.id
  window.demoChat = chat.id
  window.message = 'Compare our launch cut with https://www.youtube.com/watch?v=aBcD3fGh1Jk&t=42 and check the voice-over timing.'
  const files = ['Northwind launch.mp4', 'Harbor voice-over.wav'].map(name => ({ name, path: 'C:\\demo\\' + name, kind: 'file' }))
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Draft the Northwind launch notes.' })
  await pause(1500)
  await ensemble.send({ chatId: chat.id, to: lead.id, text: message, attachments: files })
  await pause(800)
  await ensemble.stop(chat.id, lead.id)
  await pause(1200)
  const queued = [...document.querySelectorAll('[data-waiting]')].find(el => el.parentElement.textContent.includes('Compare our launch cut'))
  ;[...queued.querySelectorAll('button')].find(b => b.textContent.trim() === 'Edit').click()
  await pause(1500)
  if (!/Set up Gemini media review/.test(rowText())) throw Error('No setup hint: ' + rowText())
  return 'Without a connector: one quiet line, ' + rowText()
}

async function ready() {
  window.__demoConnectors = [{
    id: 'gemini-demo', name: 'Gemini media review', slug: 'gemini_review', catalogId: 'gemini-review', source: 'catalog',
    spec: { kind: 'http', url: 'https://generativelanguage.googleapis.com' }, secrets: ['GEMINI_API_KEY'], saved: { GEMINI_API_KEY: true },
    enabled: true, accounts: 'all', test: { ok: true, tools: [] }, createdAt: Date.now(),
  }]
  await edit(message + ' ')
  await edit(message)
  if (!/Gemini review is off/.test(rowText()) || picks() !== '0,0,0') throw Error('Expected nothing picked: ' + rowText() + ' | ' + picks())
  return 'Configured: off by default, three sources | ' + rowText()
}

async function pickAll() {
  btn(/^Review all 3 with Gemini$/).click()
  await pause(400)
  if (picks() !== '1,1,1') throw Error('All three should be picked: ' + picks())
  if (!/free-tier/.test(rowText()) || !/through the end/.test(rowText())) throw Error('Missing API or range notice: ' + rowText())
  const native = document.querySelector('input[aria-label="Use native video review for Northwind launch.mp4"]')
  const hear = document.querySelector('input[aria-label="Let the model hear Harbor voice-over.wav"]')
  if ((native && !native.disabled) || (hear && !hear.disabled)) throw Error('A file picked for Gemini can also be approved for OpenAI')
  // With every clip and sound picked for Gemini, nothing above still asks to pick OpenAI as well.
  const above = document.querySelector('.composer').innerText.replace(/\s+/g, ' ')
  if (/Choose reviewer|review by OpenAI|OpenAI receives|to allow this/.test(above)) throw Error('OpenAI prompts still shown: ' + above.slice(0, 300))
  // The 15 MB limit is for direct media links: a YouTube link and attached files do not mention it.
  if (/15 MB/.test(rowText()) || !/Public YouTube only/.test(rowText()) || !/64 MiB/.test(rowText())) throw Error('Limits wording: ' + rowText())
  return 'All picked; OpenAI routes locked and their prompts gone; no 15 MB for YouTube | ' + rowText()
}

async function oneOff() {
  chips()[0].click()
  await pause(350)
  if (picks() !== '0,1,1' || !/2 of 3/.test(rowText())) throw Error('Unpicking the link should leave 2 of 3: ' + rowText())
  return 'Per source: ' + rowText()
}

async function resets() {
  await edit('Compare our launch cut and check the voice-over timing.')
  const files = picks()
  await edit(message)
  if (picks() !== '0,0,0') throw Error('A change of sources must drop the choice: ' + picks() + ' (without the link: ' + files + ')')
  // Each change below is made with everything picked, then undone: the choice must be gone and stay gone.
  const repick = async () => {
    btn(/^Review all 3 with Gemini$/).click()
    await pause(350)
    if (picks() !== '1,1,1') throw Error('Could not pick all three again: ' + picks())
  }
  const gone = (what) => { if (picks() !== '0,0,0') throw Error(what + ' must drop the choice for good: ' + picks() + ' | ' + rowText()) }
  await repick()
  await ensemble.updateSettings({ browser: false })
  await pause(600)
  if (!chips()[0]?.disabled) throw Error('A link needs the browser switched on')
  await ensemble.updateSettings({ browser: true })
  await pause(600)
  gone('The browser switch')
  await repick()
  await edit(message + ' Keep everything offline.')
  if (!/No new media/.test(rowText())) throw Error('Offline wording should switch Gemini off: ' + rowText())
  await edit(message)
  gone('Offline wording')
  await repick()
  await ensemble.updateAccount(demoLead, { model: 'gpt-6.1-sol' })
  await pause(1000)
  await ensemble.updateAccount(demoLead, { model: 'gpt-6.3-astra' })
  await pause(1000)
  gone('A model change')
  await repick()
  const fixture = window.__demoConnectors[0]
  const retested = (test) => { window.__demoConnectors = [{ ...fixture, test }]; window.__ensemble.setState({ connectorsTick: st().connectorsTick + 1 }) }
  retested({ ok: true, tools: [], at: 2 })
  await pause(500)
  gone('A new connector check')
  await repick()
  retested({ ok: false, tools: [], error: 'API key not valid', at: 3 })
  await pause(500)
  if (!/isn.t ready/.test(rowText())) throw Error('A failed check should take Gemini review away: ' + rowText())
  retested({ ok: true, tools: [], at: 4 })
  await pause(500)
  gone('A failed connector check')
  // A direct media link has the 15 MB limit, and says so only then.
  await edit(message + ' https://media.northwind.example/launch-b.mp4')
  btn(/^Review all 4 with Gemini$/).click()
  await pause(350)
  const direct = rowText()
  if (!/Direct links up to 15 MB each/.test(direct)) throw Error('A direct link should state its 15 MB limit: ' + direct)
  await edit(message)
  gone('Removing a link')
  return 'Sources, browser switch, offline words, model and connector checks each drop the choice for good; 15 MB is stated for a direct link only'
}

async function busySend() {
  btn(/^Review all 3 with Gemini$/).click()
  await pause(350)
  const agent = st().agents[demoKey]
  window.beforeBusy = agent
  window.__ensemble.setState({ agents: { ...st().agents, [demoKey]: { ...agent, model: 'gpt-6.3-astra', phase: 'thinking' } } })
  await pause(500)
  const queue = document.querySelector('button[aria-label^="Queue: the Gemini review"]')
  if (!queue) throw Error('While busy the button must queue, not steer')
  return 'Busy: ' + queue.getAttribute('aria-label') + ' | ' + rowText()
}

async function checkSend() {
  let sent
  const send = st().send
  window.__ensemble.setState({ send: async (text, files, to, opts) => { sent = { text, files, to, opts }; return true } })
  await pause(200)
  document.querySelector('button[aria-label^="Queue: the Gemini review"]').click()
  await pause(500)
  const g = sent?.opts?.geminiReview
  if (!g || sent.opts.steer || g.accountId !== demoLead || g.connectorId !== 'gemini-demo' || g.sources.length !== 3 ||
      sent.files.some(f => f.nativeVideoFor || f.nativeAudioFor)) throw Error('Unexpected send: ' + JSON.stringify(sent))
  if (row() && picks().includes('1')) throw Error('The choice must clear after Send')
  window.__ensemble.setState({ send, agents: { ...st().agents, [demoKey]: beforeBusy } })
  return 'Sent once with ' + JSON.stringify(g.sources) + '; no steer; no OpenAI approvals; cleared'
}

async function oneLink() {
  await edit('Review the sound and cuts in https://youtu.be/aBcD3fGh1Jk?t=43&end=58')
  if (chips().length || !btn(/^Review with Gemini$/)) throw Error('No single-video choice: ' + rowText())
  btn(/^Review with Gemini$/).click()
  await pause(350)
  if (!/0:43–0:58/.test(rowText()) || /through the end/.test(rowText())) throw Error('Missing range: ' + rowText())
  await edit(box().value.replace('end=58', 'end=59'))
  if (!btn(/^Review with Gemini$/)) throw Error('Changing a timestamp must drop the prior selection')
  btn(/^Review with Gemini$/).click()
  await pause(350)
  if (!/0:43–0:59/.test(rowText()) || row().getBoundingClientRect().top < 0) throw Error('The new selection is not visible')
  return 'The link shows the approved time range, which resets on change.'
}

async function demoSend() {
  const send = document.querySelector('.composer button[aria-label="Send"], .composer button[aria-label="Send in Max"]')
  if (!send || send.disabled) throw Error('Expected an idle chat and an enabled Send button')
  send.click()
  for (let i = 0; i < 20 && !document.body.innerText.includes('Gemini media review is unavailable'); i++) await pause(150)
  if (!document.body.innerText.includes('Gemini media review is unavailable')) throw Error('No refusal from the demo hub')
  if (row()) throw Error('Review selection survived Send')
  await ensemble.stop(demoChat, demoLead)
  return 'The real Send path reaches the hub. The demo declines the fixture grant without contacting Google.'
}

// Connectors: the catalog entry says what kind of key it takes, and its form says agents cannot call it.
async function catalog() {
  st().setModal({ kind: 'connectors' })
  await pause(1200)
  const search = document.querySelector('input[aria-label="Search connectors, their tools and the catalog"]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'gemini')
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await pause(600)
  window.tile = () => [...document.querySelectorAll('[role=dialog] button')].find(b => /^Gemini media review/.test(b.innerText.trim()))
  if (!tile() || !/Gemini API key/.test(tile().innerText) || /Read only/.test(tile().innerText)) throw Error('Catalog entry: ' + (tile()?.innerText || 'missing'))
  return 'Catalog: ' + tile().innerText.replace(/\s+/g, ' ')
}

async function form() {
  tile().click()
  await pause(900)
  const text = document.querySelector('[role=dialog]').innerText.replace(/\s+/g, ' ')
  if (!/Agents cannot call this/.test(text) || !/Google may charge/.test(text) || !/free-tier/.test(text)) throw Error('Form does not say how it runs: ' + text.slice(0, 400))
  if (document.querySelector('[role=dialog] input[type=password]')?.value) throw Error('A key is shown')
  return 'Form: ' + text.slice(0, 330)
}

const name = 'GeminiReview' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
const js = fn => 'return await (' + fn + ')()'
const steps = [
  { size: [1440, 900], theme: 'light', wait: 1500 },
  { js: js(openDraft), shot: 'setup-1440-light.png' },
  { theme: 'dark', wait: 400, shot: 'setup-1440-dark.png' },
  { js: js(ready), shot: 'off-1440-dark.png' },
  { theme: 'light', wait: 400, shot: 'off-1440-light.png' },
  { js: js(pickAll), shot: 'picked-1440-light.png' },
  { size: [960, 720], theme: 'dark', wait: 600, shot: 'picked-960-dark.png' },
  { theme: 'light', wait: 400, shot: 'picked-960-light.png' },
  { js: js(oneOff), shot: 'two-of-three-960-light.png' },
  { js: js(resets), shot: 'reset-960-light.png' },
  { js: js(busySend), shot: 'busy-960-dark.png', theme: 'dark' },
  { js: js(checkSend) },
  { size: [960, 620], theme: 'light', js: js(oneLink), shot: 'one-link-960-light.png' },
  { js: js(demoSend) },
  { size: [1440, 900], theme: 'light', js: js(catalog), shot: 'catalog-1440-light.png' },
  { size: [960, 720], theme: 'dark', js: js(form), shot: 'form-960-dark.png' },
  { theme: 'light', wait: 400, shot: 'form-960-light.png' },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
console.log(dir)
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file,
  '-Speed', '0.1', '-TimeoutSec', '180'], { encoding: 'utf8', windowsHide: true })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) ||
    (out.match(/^\[script\] /gm) || []).length !== steps.filter(s => s.js).length ||
    steps.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
