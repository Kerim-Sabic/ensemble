// Windows, isolated demo. The filenames, stopped message and receipt are fixtures.
// Verify exactly what leaves the composer, with a local send spy and no account or upload.
// node scripts/visual/native-timeline.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

async function openReview() {
  window.sleepForDemo = ms => new Promise(r => setTimeout(r, ms))
  window.stateForDemo = () => window.__ensemble.getState()
  window.byLabel = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text)
  window.timelineBox = () => [...document.querySelectorAll('label')].find(el => el.textContent.includes('Full timeline + sound'))?.querySelector('input')
  for (let i = 0; i < 6; i++) {
    const button = [...document.querySelectorAll('button')].find(b => /^(Continue|Start with an empty chat|Skip)/.test(b.textContent.trim()))
    if (!button) break
    button.click()
    await sleepForDemo(700)
  }
  const lead = stateForDemo().accounts.find(a => a.provider === 'chatgpt')
  await ensemble.updateAccount(lead.id, { model: 'gpt-6.3-astra' })
  const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Northwind launch cut' })
  await ensemble.setChatLead(chat.id, lead.id)
  await stateForDemo().openChat(chat.id)
  stateForDemo().setFocus(lead.id)
  const attachments = Array.from({ length: 16 }, (_, i) => {
    const name = 'Northwind interview ' + (i + 1) + ' - Director cut with original sound.mp4'
    return { path: 'C:\\demo\\northwind\\' + name, name, kind: 'file' }
  })
  window.demoKey = chat.id + ':' + lead.id
  window.demoLead = lead.id
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Review the edit.' })
  await sleepForDemo(1500)
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Inspect every frame with sound in these sixteen clips natively.', attachments })
  await sleepForDemo(700)
  await ensemble.stop(chat.id, lead.id)
  await sleepForDemo(1200)
  const waiting = [...document.querySelectorAll('[data-waiting]')].find(el => el.parentElement.textContent.includes('sixteen clips'))
  ;[...waiting.querySelectorAll('button')].find(b => b.textContent.trim() === 'Edit').click()
  await sleepForDemo(1400)
  if (timelineBox() || !byLabel('Review all 16 clips natively')) throw Error('Taking back a message must require approval again')
  byLabel('Review all 16 clips natively').click()
  await sleepForDemo(350)
  if (!timelineBox()?.checked) throw Error('The explicit full-review choice was not visible')
  return 'Full timeline selected after approval'
}

async function checkControls() {
  await sleepForDemo(400)
  const approvals = [...document.querySelectorAll('input[aria-label^="Use native video review"]')]
  if (approvals.length !== 16 || approvals.some(a => !a.checked)) throw Error('Missing file approvals')
  const last = approvals.at(-1)
  last.scrollIntoView({ block: 'nearest' })
  await sleepForDemo(250)
  const panel = document.querySelector('[aria-label="Attachments"]').getBoundingClientRect()
  const box = last.getBoundingClientRect()
  if (box.top < panel.top || box.bottom > panel.bottom) throw Error('Cannot reach the final clip')
  for (const el of [last, timelineBox(), document.querySelector('.composer textarea'), document.querySelector('button[aria-label^="Send"]')]) {
    const r = el.getBoundingClientRect()
    if (!r.height || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) throw Error('Composer control outside window')
  }
  return 'All controls in view at ' + innerWidth + ' by ' + innerHeight
}

async function sendSelection() {
  timelineBox().click()
  await sleepForDemo(200)
  if (timelineBox().checked || !document.body.textContent.includes('Quick review')) throw Error('Cannot opt out')
  timelineBox().click()
  document.querySelector('input[aria-label^="Use native video review"]').click()
  await sleepForDemo(250)
  let files
  window.__ensemble.setState({ send: async (_, attachments) => { files = attachments; return true } })
  await sleepForDemo(250)
  document.querySelector('button[aria-label^="Send"]').click()
  await sleepForDemo(350)
  if (files?.length !== 16 || files[0].nativeVideoFor || files[0].nativeTimeline ||
    files.slice(1).some(f => !f.nativeTimeline || f.nativeVideoFor !== window.demoLead)) throw Error('Wrong approved selection')
  const sample = { kind: 'notice', id: 'sample', ts: Date.now(), level: 'warn',
    text: 'Native video returned incomplete results. Counts do not confirm continuous playback.\nClip 1 · 2798 frames · 3 audio blocks · audio gap 90–93.388s\nClip 2 · 72 frames · at least 3 audio blocks · more pages pending for 0–30s, latest picture label 2.367s, latest audio label ends at 30s, some tool records were shortened' }
  window.__ensemble.setState({ items: { ...stateForDemo().items, [window.demoKey]: [sample] } })
  await sleepForDemo(500)
  if (!document.body.innerText.includes('audio gap 90–93.388s\nClip 2')) throw Error('Gaps need separate rows')
  if (!document.body.innerText.includes('more pages pending for 0–30s')) throw Error('Missing unfinished review interval')
  if (!document.body.innerText.includes('latest picture label 2.367s, latest audio label ends at 30s')) throw Error('Missing separate timestamps')
  return 'Only 15 selected clips opted in. Separate gap notices visible.'
}

const js = fn => 'return await (' + fn + ')()'
const steps = [
  { size: [1440, 900], theme: 'light', wait: 1500 },
  { js: js(openReview), wait: 300, shot: 'review.png' },
  { theme: 'dark', js: js(checkControls), shot: 'review-dark.png' },
  { size: [960, 620], theme: 'light', js: js(checkControls), shot: 'review-small.png' },
  { js: js(sendSelection), shot: 'gaps.png' },
]
const name = 'Timeline' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
console.log(dir)
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file,
  '-Speed', '0.1', '-TimeoutSec', '125'], { encoding: 'utf8', windowsHide: true })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) ||
    (out.match(/^\[script\] /gm) || []).length !== steps.filter(s => s.js).length ||
    steps.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
