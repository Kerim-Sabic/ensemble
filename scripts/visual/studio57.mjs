// From the repo root on Windows with ffmpeg on PATH: node scripts/visual/studio57.mjs
// An isolated demo and synthetic test card. Nothing is sent to an agent.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Studio' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
const video = resolve(dir, 'Test pattern.mp4')
execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=896x504:rate=24',
  '-t', '10', '-c:v', 'libx264', '-preset', 'fast', '-movflags', '+faststart', video])

async function setup(clip) {
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.$ = s => document.querySelector(s)
  window.$$ = s => [...document.querySelectorAll(s)]
  window.S = () => window.__ensemble.getState()
  window.expect = (x, why) => { if (!x) throw Error(why) }
  for (let i = 0; i < 9; i++) {
    const b = $$('button').find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(850)
  }
  expect($('.composer'), 'No composer')
  const a = S().accounts.find(a => a.provider === 'chatgpt')
  await window.ensemble.updateAccount(a.id, { model: 'gpt-6.3-astra', effort: 'persistent' })
  await sl(380)
  const chat = await window.ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Review a test clip' })
  await window.ensemble.setChatLead(chat.id, a.id)
  await sl(400)
  await S().openChat(chat.id, a.id)
  await sl(1200)
  window.studio = path => S().setModal({ kind: 'studio', chatId: chat.id, path })
  window.v = () => $('[data-studio] video')
  window.ta = () => $('[data-studio] textarea')
  window.action = name => $('[data-studio] [aria-label="' + name + '"]').click()
  window.button = label => $$('[data-studio] button').find(b => b.innerText.includes(label)).click()
  window.write = async (el, text) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await sl(180)
  }
  await write($('.composer textarea'), 'Keep the original palette.')
  studio(clip)
  for (let i = 0; i < 50 && !(v()?.duration > 9); i++) await sl(100)
  expect(v()?.duration > 9, 'Clip did not load')
  return 'Ready'
}

async function notes() {
  action('Forward 0.1 seconds')
  await sl(250)
  expect(Math.abs(v().currentTime - .1) < .01, 'Step forward')
  action('Back 0.1 seconds')
  await sl(150)
  expect(v().currentTime < .01, 'Step back')
  action('Mute')
  await sl(120)
  expect(v().muted, 'Mute')
  action('Unmute')
  const speed = $('[aria-label="Playback speed"]')
  for (const rate of [0.5, 1]) {
    speed.value = String(rate)
    speed.dispatchEvent(new Event('change', { bubbles: true }))
    await sl(150)
    expect(v().playbackRate === rate, 'Speed')
  }
  action('Play')
  await sl(500)
  action('Pause')
  expect(v().currentTime > .1 && v().paused, 'Play and pause')
  const mark = async (at, note) => {
    v().currentTime = at
    await sl(300)
    v().focus()
    v().dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    await sl(150)
    expect(document.activeElement === ta(), 'M shortcut')
    await write(ta(), note)
    button('Add note')
    await sl(220)
  }
  await mark(6.8, 'Hold for one more beat.')
  await mark(1.125, 'Fade in here.')
  action('Edit note')
  await sl(180)
  await write(ta(), 'Fade in over half a second.')
  action('Close Studio')
  await sl(300)
  studio()
  await sl(400)
  button('Test pattern.mp4')
  await sl(1000)
  expect(ta().value.includes('half a second'), 'Edit draft lost')
  button('Save')
  await sl(180)
  expect($$('[aria-label="Edit note"]').length === 2, 'Edit duplicated')
  action('Remove note')
  await sl(180)
  button('Undo removal')
  await sl(250)
  $('[aria-label^="Go to note 2"]').click()
  await sl(800)
  expect(Math.abs(v().currentTime - 6.8) < .01, 'Seek')
  return 'Playback, edit, undo, resume, seek and shortcut passed'
}

async function loop() {
  action('Loop around note')
  await sl(3400)
  expect(!v().paused && v().currentTime < 2.9, 'Loop failed')
  return 'Loop passed'
}

async function handoff() {
  const player = v()
  button('Draft revisions')
  await sl(800)
  expect(player.paused, 'Playback continued after closing')
  const t = $('.composer textarea').value
  expect(t.startsWith('Keep the original') && t.includes('00:01.125') && t.includes('00:06.800'), 'Draft changed')
  const boxes = $$('input[aria-label^="Use native video"]')
  expect(boxes.length === 1 && !boxes[0].checked, 'Video approval changed')
  return 'Draft preserved and review off'
}

const script = resolve(dir, 'visual.json')
writeFileSync(script, JSON.stringify([
  { size: [960, 720], theme: 'light', wait: 1700 },
  { js: 'return await (' + setup + ')(' + JSON.stringify(video) + ')' },
  { js: 'return await (' + notes + ')()', shot: 'studio-light.png' },
  { size: [1440, 900], theme: 'dark', wait: 400 },
  { js: 'return await (' + loop + ')()', shot: 'studio-dark.png' },
  { js: 'return await (' + handoff + ')()', shot: 'handoff-dark.png' },
]))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '110'], { encoding: 'utf8' })
console.log(dir, out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || !out.includes('Draft preserved and review off') ||
    !['studio-light.png', 'studio-dark.png', 'handoff-dark.png'].every(file => out.includes('[shot] ' + file))) process.exitCode = 1
