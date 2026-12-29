// Run after pnpm build. This drives the real window with a temporary demo profile and generated media.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'

const electron = createRequire(import.meta.url)('electron')
mkdirSync('.shots', { recursive: true })
const dir = mkdtempSync(resolve('.shots', 'quality-'))
const clip = resolve(dir, 'Reaction test.mp4')
const alt = resolve(dir, 'Pause test.mp4')
const nextA = resolve(dir, 'Replay A.mp4')
const nextB = resolve(dir, 'Replay B.mp4')
for (const [out, offset] of [[clip, 1.6], [alt, 2.1], [nextA, 1.1], [nextB, 1.8]]) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=4',
    '-f', 'lavfi', '-i', 'sine=f=620:d=0.12:r=48000', '-af', 'adelay=' + offset * 1000 + ':all=1,apad=whole_dur=4',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart', out], { timeout: 30000, windowsHide: true })
}

const wave = resolve(dir, 'Reaction cue.wav')
execFileSync('ffmpeg', ['-v', 'error', '-i', clip, '-vn', wave], { timeout: 30000, windowsHide: true })

async function start(clip, alt, project) {
  window.S = () => window.__ensemble.getState()
  window.all = (s) => [...document.querySelectorAll(s)]
  window.until = async (f, why) => {
    const deadline = performance.now() + 12000
    while (!f()) {
      if (performance.now() > deadline) throw new Error(why + ' / ' + document.body.innerText.slice(-280))
      await new Promise(r => setTimeout(r, 75))
    }
    return f()
  }
  window.btn = (name) => all('button').find(b => b.innerText.trim() === name || b.getAttribute('aria-label') === name)
  window.press = async (name) => (await until(() => btn(name), name)).click()
  window.inspect = () => ({ text: document.querySelector('[data-studio]')?.innerText.slice(-620),
    size: [innerWidth, innerHeight], overflow: document.documentElement.scrollWidth > innerWidth + 1 })
  await until(() => {
    const b = all('button').find(x => /^(Continue|Start using Ensemble|Get started|Start with an empty chat|Skip)$/i.test(x.innerText.trim()))
    if (b) { b.click(); return false }
    return window.__ensemble && S().accounts.length
  }, 'demo startup')
  const a = S().accounts.find(a => a.provider === 'chatgpt')
  const chat = await window.ensemble.createChat({ cwd: project, title: 'Timing the reaction' })
  await S().openChat(chat.id, a.id)
  window.demoChat = chat.id
  window.clip = clip
  window.alt = alt
  window.openStudio = path => S().setModal({ kind: 'studio', chatId: demoChat, path })
  openStudio(clip)
  const v = await until(() => all('[data-studio] video').find(el => el.duration >= 3.9), 'load video')
  v.currentTime = 1.6
  await until(() => !v.seeking && v.readyState >= 2, 'seek')
  return inspect()
}

async function inspection() {
  await press('Inspect cut')
  await until(() => document.querySelector('.cut-report input'), 'inspection controls')
  const video = document.querySelector('[data-studio] video')
  await until(() => !video.seeking && document.querySelector('.cut-controls')?.innerText.includes('Frame 41 '), 'restored playhead')
  await press('Next source frame')
  // The player seeks inside the presentation interval rather than to its rounded boundary.
  await until(() => !video.seeking && video.currentTime >= 1.64 && video.currentTime < 1.68, 'next frame at 25 fps')
  window.fill = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const [from, to] = all('.cut-controls input')
  fill(to, '1')
  fill(from, '1.35')
  await until(() => btn('Play selection')?.disabled, 'invalid interval must block playback')
  fill(to, '2.15')
  await until(() => !btn('Play selection')?.disabled, 'bounded interval')
  fill(document.querySelector('.cut-report input'), 'Demo reviewer')
  await press('Play selection')
  await until(() => btn('Stop selection'), 'playback started')
  await until(() => btn('Play selection') && video.paused, 'selection stopped')
  if (video.currentTime < 2 || video.currentTime > 2.35) throw Error('Unexpected stop time ' + video.currentTime)
  if (!document.querySelector('option[value="accept"]')?.disabled || !btn('Save observation').disabled)
    throw Error('Playback on its own must never approve a cut or invent observations')
  const report = document.querySelector('.cut-report').innerText
  if (!report.includes('Sound · 0.000–4.000 s') || !report.includes('100 frames')) throw Error('Source clocks: ' + report)
  return { playbackStopped: video.currentTime, ...inspect() }
}

async function decision() {
  fill(all('.cut-report textarea')[0], 'The moving test pattern is visible in the selected interval.')
  await press('Save observation')
  await until(() => btn('Save observation')?.disabled && document.querySelector('.cut-report summary'), 'saved observation')
  if (!document.querySelector('option[value="accept"]').disabled) throw Error('Partial evidence permitted acceptance')
  fill(document.querySelector('.cut-report select'), 'needs changes')
  fill(all('.cut-report textarea').at(-1), 'Check the original sound before choosing this cut.')
  await press('Save decision')
  await until(() => document.querySelector('.cut-report strong')?.innerText === 'Needs changes', 'saved decision')
  btn('Save decision').scrollIntoView({ block: 'center' })
  return inspect()
}

async function focusDraft() {
  S().setModal(null)
  await until(() => !document.querySelector('[data-studio]'), 'close Studio')
  window.__demoConnectors = [{
    id: 'gemini-demo', name: 'Gemini media review', slug: 'gemini_review', catalogId: 'gemini-review', source: 'catalog',
    spec: { kind: 'http', url: 'https://generativelanguage.googleapis.com' }, secrets: ['GEMINI_API_KEY'], saved: { GEMINI_API_KEY: true },
    enabled: true, accounts: 'all', test: { ok: true, tools: [] }, createdAt: Date.now(),
  }]
  window.box = () => document.querySelector('.composer textarea')
  fill(await until(box, 'composer'), 'Check the ending of https://www.youtube.com/watch?v=aBcD3fGh1Jk')
  await press('Add question or range')
  const question = await until(() => document.querySelector('input[placeholder^="Did the whistle"]'), 'question')
  fill(question, 'Does the sound come before the final cut?')
  const [from, to] = all('fieldset input').filter(el => el.closest('fieldset').querySelector('legend'))
  fill(from, '29.80')
  fill(to, '29.50')
  await until(() => btn('Apply to this message')?.disabled, 'reversed range blocked')
  fill(to, '29.97')
  await until(() => !btn('Apply to this message')?.disabled, 'decimal range accepted')
  return inspect()
}

async function confirmDraft() {
  await press('Apply to this message')
  const preview = () => document.querySelector('[data-gemini-review]')?.innerText || ''
  await until(() => btn('Edit question or range') && btn('Review with Gemini'), 'review stays off')
  if (!preview().includes('Gemini review is off') || !preview().includes('0:29.80–0:29.97')) throw Error('Missing preview')
  await press('Review with Gemini')
  await until(() => preview().includes('on Send.'), 'explicit selection')
  await press('Edit question or range')
  const question = await until(() => document.querySelector('input[placeholder^="Did the whistle"]'), 'edit')
  fill(question, 'What happens in the last frame?')
  await press('Apply and reselect media')
  await until(() => preview().includes('Gemini review is off') && btn('Review with Gemini'), 'editing requires fresh approval')
  fill(box(), 'Export the final cut and check its soundtrack.')
  await until(() => !document.querySelector('[data-gemini-review]'), 'clear review selection')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', altKey: true, bubbles: true }))
  await press('Require file')
  const path = await until(() => document.querySelector('input[placeholder="exports/report.pdf"]'), 'required file input')
  fill(path, 'exports/final.mp4')
  btn('Check for file 1').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }))
  const sound = await until(() => all('[role^="menuitem"]').find(x => x.innerText.includes('Video with sound')), 'video with sound')
  sound.click()
  await until(() => btn('Check for file 1')?.innerText.includes('Video'), 'sound check selected')
  return inspect()
}

async function memory() {
  S().setView('memory')
  await until(() => window.__cortex || btn('What I learned'), 'memory view')
  if (window.__cortex) window.__cortex.getState().setTab('learned')
  else await press('What I learned')
  const section = (await until(() => document.getElementById('project-scopes-heading'), 'project folders')).closest('section')
  section.scrollIntoView({ block: 'center' })
  const add = [...section.querySelectorAll('button')].find(x => x.innerText.startsWith('Share '))
  if (!add) throw Error('Expected current folder')
  add.click()
  await until(() => btn('Share all subfolders'), 'folder added')
  if (S().settings.memoryProjectScopes[0].include.length) throw Error('Unexpected sharing on opt-in')
  section.scrollIntoView({ block: 'center' })
  return inspect()
}

async function examples() {
  S().setView('chat')
  // Seed an already-revealed demo comparison. Neither real media nor a native file picker is required.
  localStorage.setItem('ensemble.studio.compare.v1.' + JSON.stringify(demoChat), JSON.stringify([{
    id: 'demo-reaction', a: clip, b: alt, criteria: {}, preferred: 'A', revealed: true,
    reasons: 'Keep the shorter pause so the reaction lands on the cut.', at: Date.now(),
  }]))
  openStudio(clip)
  await press('Compare')
  const find = s => all('button').find(el => el.innerText.startsWith(s))
  const open = await until(() => find('Reaction test.mp4 vs Pause test.mp4'), 'stored comparison')
  open.click()
  const enable = await until(() => find('Turn on examples for'), 'opt-in for this folder')
  enable.click()
  const keep = await until(() => find('Keep as an example'), 'save choice')
  await until(() => all('[data-studio] video').filter(el => el.duration > 3.9).length === 2, 'both demo cuts')
  keep.click()
  await until(() => btn('Keep example'), 'example form')
  btn('Keep example').scrollIntoView({ block: 'end' })
  return inspect()
}

async function storeExample() {
  await press('Keep example')
  await until(() => document.body.innerText.includes('Kept as an example for'), 'saved project example')
  if (!Object.keys(localStorage).some(key => key.startsWith('ensemble.studio.examples.') &&
    localStorage.getItem(key).includes('Keep the shorter pause'))) throw Error('No saved choice')
  return inspect()
}

async function recallExample(a, b) {
  S().setModal(null)
  await until(() => !document.querySelector('[data-studio]'), 'close the first comparison')
  const key = 'ensemble.studio.compare.v1.' + JSON.stringify(demoChat)
  localStorage.setItem(key, JSON.stringify([{
    id: 'demo-replay', a, b, criteria: {}, preferred: 'A', revealed: true,
    reasons: 'The reaction felt early. Try another pause.', at: Date.now(),
  }, ...JSON.parse(localStorage.getItem(key))]))
  openStudio(a)
  await press('Compare')
  const open = await until(() => all('button').find(el => el.innerText.startsWith('Replay A.mp4 vs Replay B.mp4')), 'second comparison')
  open.click()
  const section = await until(() => document.querySelector('[aria-label="Revision check"]'), 'revision check')
  const checkbox = () => section.querySelector('input[type=checkbox]')
  const words = () => section.querySelector('textarea')
  const example = await until(checkbox, 'example offered for a different cut')
  if (example.checked || words() || !section.innerText.includes('Keep the shorter pause')) throw Error('Example included without consent')
  example.click()
  const draft = await until(words, 'draft preview')
  if (!draft.value.includes('Reaction test.mp4') || draft.value.includes(clip)) throw Error('Example should use names, never paths')
  fill(draft, 'Temporary change to this lesson.')
  example.click()
  await until(() => !words(), 'unticking discards the preview')
  example.click()
  await until(() => words()?.value.includes('Keep the shorter pause'), 'selection restored from the original lesson')
  await press('Retire')
  const undo = await until(() => [...section.querySelectorAll('button')].find(el => el.innerText === 'Undo'), 'retire last example')
  if (words() || checkbox()) throw Error('Retired example still included')
  undo.click()
  const restored = await until(checkbox, 'restore example')
  if (restored.checked || words()) throw Error('Undo selected an example')
  restored.click()
  const preview = await until(words, 'restored example preview')
  preview.scrollIntoView({ block: 'center' })
  return { secondCut: true, ...inspect() }
}

// Only the isolated demo profile is used. Restore a queued audio draft, approve it,
// and check that a subsequent text-only Studio handoff requires a new choice.
async function audioReset(wave, project) {
  S().setModal(null)
  const lead = S().accounts.find(a => a.provider === 'chatgpt')
  await ensemble.updateAccount(lead.id, { model: 'gpt-6.3-astra' })
  const chat = await ensemble.createChat({ cwd: project, title: 'Audio permissions' })
  await ensemble.setChatLead(chat.id, lead.id)
  await S().openChat(chat.id)
  S().setFocus(lead.id)
  const pause = ms => new Promise(done => setTimeout(done, ms))
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Draft notes for the cut.' })
  await pause(1500)
  await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Listen to the cue.', attachments: [{ kind: 'file', name: 'Reaction cue.wav', path: wave }] })
  await pause(800)
  await ensemble.stop(chat.id, lead.id)
  await pause(1200)
  const queued = await until(() => all('[data-waiting]').find(el => el.parentElement.textContent.includes('Listen to the cue')), 'restorable audio draft')
  const edit = [...queued.querySelectorAll('button')].find(b => b.textContent.trim() === 'Edit')
  edit.click()
  const heard = () => document.querySelector('input[aria-label="Let the model hear Reaction cue.wav"]')
  const pick = await until(() => heard() && !heard().disabled && heard(), 'audio choice')
  if (pick.checked) throw Error('Audio approval restored without a choice')
  pick.click()
  await until(() => heard()?.checked, 'consent before revisions')
  localStorage.setItem('ensemble.studio.compare.v1.' + JSON.stringify(chat.id), JSON.stringify([{
    id: 'cue-example', a: clip, b: alt, criteria: {}, preferred: 'A', revealed: true, reasons: 'A shorter pause.', at: Date.now(),
  }]))
  S().setModal({ kind: 'studio', chatId: chat.id, path: clip })
  await press('Compare')
  const open = await until(() => all('button').find(el => el.innerText.startsWith('Reaction test.mp4 vs Pause test.mp4')), 'audio comparison')
  open.click()
  await press('Check both cuts')
  await until(() => btn('Draft revisions'), 'local measurements')
  if (!heard()?.checked) throw Error('Approval changed before handoff')
  await press('Draft revisions')
  await until(() => box()?.value.includes('Reaction test.mp4') && heard() && !heard().checked, 'revision draft resets hearing')
  return { audioConsentReset: true, ...inspect() }
}

const steps = [
  { size: [1440, 900], theme: 'light', focus: true, wait: 950 },
  { js: 'return await (' + start + ')(...' + JSON.stringify([clip, alt, dir]) + ')', wait: 420, shot: 'studio-light.png' },
  { js: 'return await (' + inspection + ')()', wait: 450, shot: 'inspection-light.png' },
  { size: [960, 720], theme: 'dark', wait: 460, shot: 'inspection-dark.png' },
  { js: 'return await (' + decision + ')()', wait: 350, shot: 'decision-dark.png' },
  { js: 'return await (' + focusDraft + ')()', wait: 350, shot: 'question-dark.png' },
  { size: [1440, 900], theme: 'light', wait: 400, shot: 'question-light.png' },
  { js: 'return await (' + confirmDraft + ')()', wait: 400, shot: 'goal-light.png' },
  { js: 'return await (' + memory + ')()', wait: 450, shot: 'folders-light.png' },
  { size: [960, 720], theme: 'dark', wait: 470, shot: 'folders-dark.png' },
  { js: 'return inspect()' },
  { size: [1440, 900], theme: 'light', wait: 300 },
  { js: 'return await (' + examples + ')()', wait: 520, shot: 'example-light.png' },
  { size: [960, 720], theme: 'dark', wait: 450, shot: 'example-dark.png' },
  { js: 'return await (' + storeExample + ')()', wait: 300, shot: 'example-saved.png' },
  { size: [1440, 900], theme: 'light', wait: 300 },
  { js: 'return await (' + recallExample + ')(...' + JSON.stringify([nextA, nextB]) + ')', wait: 450, shot: 'example-recalled.png' },
  { js: 'return await (' + audioReset + ')(...' + JSON.stringify([wave, dir]) + ')', wait: 400, shot: 'audio-consent.png' },
]
const script = resolve(dir, 'steps.json')
writeFileSync(script, JSON.stringify(steps))
const env = { ...process.env, ENSEMBLE_DATA: resolve(dir, 'profile'), ENSEMBLE_DEMO: '1', ENSEMBLE_HIDDEN: '1',
  ENSEMBLE_NO_MICA: '1', ENSEMBLE_SCRIPT: script, ENSEMBLE_SCRIPT_EXIT: '1' }
delete env.ELECTRON_RUN_AS_NODE
const r = spawnSync(electron, ['.', '--mute-audio'], { env, windowsHide: true, timeout: 120000, encoding: 'utf8' })
console.log(dir, r.stdout)
if (r.error || r.status !== 0 || /script error|blank frame|unhandled|"overflow":true/i.test(r.stdout + r.stderr) ||
    steps.some(s => s.shot && !existsSync(resolve(dir, s.shot)))) {
  console.error(r.error || r.stderr.slice(-1200))
  process.exitCode = 1
}
