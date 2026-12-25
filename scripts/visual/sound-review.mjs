// Windows demo. Exercise real per-file controls with dummy paths and capture
// the final send in the renderer. No real model, account or upload.
// node scripts/visual/sound-review.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

async function openDraft() {
  window.pauseDemo = ms => new Promise(r => setTimeout(r, ms))
  window.demoState = () => window.__ensemble.getState()
  window.findButton = label => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label)
  window.hearingBoxes = () => [...document.querySelectorAll('input[aria-label^="Let the model hear"]')]
  window.checkBoxes = expected => {
    if (hearingBoxes().map(x => x.checked).join() !== expected) throw Error('Unexpected file approvals, expected ' + expected)
  }
  for (let i = 0; i < 6; i++) {
    const button = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat|Skip)/.test(b.textContent.trim()))
    if (!button) break
    button.click()
    await pauseDemo(750)
  }
  const lead = demoState().accounts.find(a => a.provider === 'chatgpt')
  await ensemble.updateAccount(lead.id, { model: 'gpt-6.3-astra' })
  const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Northwind voice-over' })
  await ensemble.setChatLead(chat.id, lead.id)
  await demoState().openChat(chat.id)
  demoState().setFocus(lead.id)
  window.demoKey = chat.id + ':' + lead.id
  window.demoLead = lead.id
  const files = ['Northwind.wav', 'Harbor.mp3'].map(name => ({ name, path: 'C:\\demo\\' + name, kind: 'file' }))
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Draft the Northwind launch voice-over.' })
  await pauseDemo(1500)
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Compare these takes.', attachments: files })
  await pauseDemo(800)
  await ensemble.stop(chat.id, lead.id)
  await pauseDemo(1200)
  const row = [...document.querySelectorAll('[data-waiting]')].find(el => el.parentElement.textContent.includes('Compare these takes'))
  ;[...row.querySelectorAll('button')].find(b => b.textContent.trim() === 'Edit').click()
  await pauseDemo(1500)
  checkBoxes('false,false')
  findButton('Let it hear all 2').click()
  await pauseDemo(350)
  checkBoxes('true,true')
  return 'The stopped message requires approval, and both files can be selected.'
}

async function changeModel() {
  const box = document.querySelector('.composer textarea')
  const edit = async text => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await pauseDemo(400)
  }
  await edit('Keep this offline.')
  checkBoxes('')
  await edit('Compare these takes.')
  checkBoxes('false,false')
  findButton('Let it hear all 2').click()
  await pauseDemo(350)
  await ensemble.updateAccount(demoLead, { model: 'gpt-6.1-sol' })
  await pauseDemo(1300)
  checkBoxes('')
  findButton('Hear it with GPT-6.3-Astra').click()
  await pauseDemo(900)
  checkBoxes('false,false')
  hearingBoxes()[0].click()
  await pauseDemo(300)
  checkBoxes('true,false')
  return 'Offline wording and model changes reset consent. Only the first file was approved again.'
}

async function busy() {
  const agent = demoState().agents[demoKey]
  const show = async model => {
    window.__ensemble.setState({ agents: { ...demoState().agents, [demoKey]: { ...agent, model, phase: 'thinking' } } })
    await pauseDemo(450)
  }
  await show('gpt-6.3-astra')
  if (!document.querySelector('.send-task[data-steers]')) throw Error('A matching turn should take this message now')
  await show('gpt-6.1-sol')
  if (!document.querySelector('.send-task[aria-label^="Send: the approved audio"]')) throw Error('A different model should queue this message')
  return 'The label matches the model already working.'
}

async function checkSend() {
  let sent
  window.__ensemble.setState({ send: async (_, files, to, opts) => { sent = { files, to, opts }; return true } })
  await pauseDemo(300)
  document.querySelector('.send-task[aria-label^="Send: the approved audio"]').click()
  await pauseDemo(400)
  if (sent?.opts?.steer || sent?.files?.length !== 2 || sent.files[0].nativeAudioFor !== demoLead ||
      sent.files[0].nativeAudioModel !== 'gpt-6.3-astra' || sent.files[1].nativeAudioFor) throw Error('Unexpected send or approval')
  return 'Queued with exactly one file approved for Astra.'
}

const name = 'SoundReview' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
const js = fn => 'return await (' + fn + ')()'
const steps = [
  { size: [1440, 900], theme: 'light', wait: 1500 },
  { js: js(openDraft), shot: 'approved.png' },
  { size: [960, 620], theme: 'dark', js: js(changeModel), shot: 'one-file.png' },
  { js: js(busy), shot: 'queued.png' },
  { js: js(checkSend) },
]
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
console.log(dir)
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file,
  '-Speed', '0.1', '-TimeoutSec', '120'], { encoding: 'utf8', windowsHide: true })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) ||
    (out.match(/^\[script\] /gm) || []).length !== steps.filter(s => s.js).length ||
    steps.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
