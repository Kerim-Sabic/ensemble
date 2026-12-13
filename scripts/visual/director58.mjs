// Windows demo run. The optional path is a local synthetic test clip for timing.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Director' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)
async function setup(clip) {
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
  const chat = await window.ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'A new sound' })
  await sl(400)
  await S().openChat(chat.id, S().accounts[0].id)
  await sl(1000)
  window.plan = () => S().setModal({ kind: 'director', chatId: chat.id, path: clip })
  window.button = label => [...document.querySelectorAll('[data-director] button')].find(b => b.innerText.includes(label)).click()
  window.write = async (el, text) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await sl(180)
  }
  await write($('.composer textarea'), 'Keep the original palette.')
  plan()
  await sl(400)
  await write($('[data-director] input'), 'Harbor Audio')
  await write($('[data-director] textarea'), 'Separate a voice from a busy room in one gesture. Let us hear the room before the switch.')
  await write($('[data-director] input[type=number]'), '15')
  if (clip) {
    button('Use timing')
    for (let i = 0; i < 120 && !$('[data-director]').innerText.includes('cuts in'); i++) await sl(100)
    expect($('[data-director]').innerText.includes('cuts in'), 'Timing unavailable')
  }
  expect($('[data-director]').innerText.includes('450 frames'), 'Frame count')
  return 'Timing ready'
}

async function restore() {
  button('Coming together')
  await sl(240)
  $('[aria-label="Edit Payoff"]').click()
  await sl(180)
  await write($('[aria-label="Shot Payoff"]'), 'Match the last waveform to the speaker’s breath.')
  button('Done')
  await sl(180)
  $('[aria-label="Close planner"]').click()
  await sl(390)
  plan()
  await sl(430)
  expect($('[data-director] [aria-pressed=true]').innerText.includes('Coming together'), 'Choice lost')
  expect($('[data-director] input').value === 'Harbor Audio', 'Title lost')
  const pane = $('[data-director] section').parentElement
  expect(pane.scrollWidth <= pane.clientWidth, 'Horizontal overflow')
  return 'Plan restored'
}

async function camera(large) {
  button('Camera')
  await sl(350)
  const pane = $('[data-camera]')
  expect(pane && !pane.querySelector('input').checked, 'Camera notes must be opt-in')
  $('[aria-label="Next shot"]').click()
  await sl(260)
  expect(pane.innerText.includes('Shot 2 of'), 'Next shot')
  $('[aria-label="Previous shot"]').click()
  await sl(260)
  expect(pane.innerText.includes('Shot 1 of'), 'Previous shot')
  const controls = pane.querySelectorAll('[aria-label^="Select shot"]')
  controls[large ? controls.length - 2 : 2].click()
  await sl(250)
  expect(pane.scrollWidth <= pane.clientWidth, 'Camera overflow')
  if (large) {
    expect(pane.innerText.includes('last waveform'), 'Camera lost written shot')
    pane.querySelector('input').click()
    await sl(220)
  }
  return 'Camera timing and controls passed'
}

async function draft(clip) {
  button('Draft for team')
  await sl(700)
  const t = $('.composer textarea').value
  expect(t.includes('Camera notes') && t.includes('–450'), 'Missing camera notes or last frame')
  expect(t.startsWith('Keep the original palette.') && t.includes('15s') && t.includes('Coming together') && t.includes('last waveform'), 'Draft lost')
  expect(!clip || (t.includes('Reference rhythm only') && !t.includes(clip)), 'Reference leak')
  expect(!$('input[aria-label^="Use native video"]'), 'Video attached')
  return 'Draft preserved without attaching a clip'
}
const script = resolve(dir, 'visual.json')
const clip = JSON.stringify(process.argv[2] ? resolve(process.argv[2]) : '')
const shots = [
  { size: [960, 720], theme: 'light', wait: 1650 },
  { js: 'return await (' + setup + ')(' + clip + ')', shot: 'light-small.png' },
  { theme: 'dark', wait: 500, shot: 'dark-small.png' },
  { js: 'return await (' + camera + ')(false)', shot: 'camera-small-dark.png' },
  { theme: 'light', wait: 450, shot: 'camera-small-light.png' },
  { js: "button('Shot plan'); await sl(300); return 'Back to shots'" },
  { size: [1440, 900], theme: 'light', wait: 400 },
  { js: 'return await (' + restore + ')()', shot: 'light-large.png' },
  { theme: 'dark', wait: 500, shot: 'dark-large.png' },
  { js: 'return await (' + camera + ')(true)', shot: 'camera-large-dark.png' },
  { theme: 'light', wait: 450, shot: 'camera-large-light.png' },
  { js: 'return await (' + draft + ')(' + clip + ')', shot: 'handoff.png' },
]
writeFileSync(script, JSON.stringify(shots))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '115'], { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || !out.includes('Draft preserved without attaching a clip') ||
  shots.some(s => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
