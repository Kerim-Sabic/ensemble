// The planning preview in Studio's camera plan, in the demo app: played, paused, sought and replayed
// with real clicks and key presses, at 960 and 1440, light and dark. Invented film ideas only; no
// account, no generator, nothing sent anywhere. Screenshots go to .shots/animatic60/.
//   node scripts/visual/animatic60.mjs
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'animatic60')
fs.mkdirSync(out, { recursive: true })

// Runs in the window: opens the planner on an invented idea and leaves helpers on `window`.
async function setup() {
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
  window.plan = () => S().setModal({ kind: 'director', chatId: chat.id })
  window.button = label => [...document.querySelectorAll('[data-director] button')].find(b => b.innerText.includes(label)).click()
  window.press = label => $('[data-camera] [aria-label="' + label + '"]').click()
  window.write = async (el, text) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    await sl(180)
  }
  window.field = label => [...document.querySelectorAll('[data-director] label')].find(l => l.innerText.startsWith(label)).querySelector('input,select,textarea')
  window.view = () => { const v = $('[data-viewfinder]').dataset; return { shot: Number(v.shot), frame: Number(v.frame), playing: v.playing === 'yes' } }
  // A press and a drag on the time lane, at shares of its width.
  window.drag = async (from, to) => {
    const lane = $('[data-lane]'), box = lane.firstElementChild.getBoundingClientRect()
    const at = share => ({ bubbles: true, pointerId: 7, buttons: 1, clientX: box.left + box.width * share, clientY: box.top + box.height / 2 })
    lane.dispatchEvent(new PointerEvent('pointerdown', at(from)))
    for (let i = 1; to !== undefined && i <= 6; i++) { lane.dispatchEvent(new PointerEvent('pointermove', at(from + (to - from) * i / 6))); await sl(30) }
    lane.dispatchEvent(new PointerEvent('pointerup', { ...at(to ?? from), buttons: 0 }))
    await sl(120)
  }
  await write($('.composer textarea'), 'Keep the original palette.')
  plan()
  await sl(400)
  await write($('[data-director] input'), 'Harbor Audio')
  await write($('[data-director] textarea'), 'Separate a voice from a busy room in one gesture. Let us hear the room before the switch.')
  await write($('[data-director] input[type=number]'), '15')
  expect($('[data-director]').innerText.includes('450 frames'), 'Frame count')
  button('Camera')
  await sl(400)
  const pane = $('[data-camera]')
  expect(pane && $('[data-viewfinder]') && $('[data-lane]'), 'No preview in the camera plan')
  expect(pane.innerText.includes('PLANNING PREVIEW') || /planning preview/i.test(pane.innerText), 'The preview does not say what it is')
  expect(!pane.querySelector('input').checked, 'Camera notes must be opt-in')
  expect(view().frame === 0 && !view().playing && pane.innerText.includes('Shot 1 of'), 'Should open paused on the first frame')
  expect(!document.querySelector('[data-camera] video, [data-camera] img, [data-camera] canvas'), 'The preview must be a diagram: no video, image or canvas')
  return 'Preview open, paused on frame 0: ' + pane.querySelector('[data-time]').innerText
}

// Plays with a real click, checks the frame against the clock, pauses, and checks it holds.
async function play() {
  const t0 = performance.now()
  press('Play preview')
  await sl(1700)
  const mid = view()
  expect(mid.playing, 'Not playing after Play')
  press('Pause preview')
  const ran = performance.now() - t0
  await sl(200)
  const held = view()
  const fps = 30
  expect(!held.playing, 'Still playing after Pause')
  expect(Math.abs(held.frame - ran * fps / 1000) <= 5, 'Played ' + held.frame + ' frames in ' + Math.round(ran) + ' ms at ' + fps + ' fps')
  await sl(400)
  expect(view().frame === held.frame, 'The frame moved while paused')
  expect($('[data-camera] [data-time]').innerText.startsWith((held.frame / fps).toFixed(2) + 's'), 'Time readout')
  return 'Played ' + held.frame + ' frames in ' + Math.round(ran) + ' ms (' + (held.frame / ran * 1000).toFixed(1) + ' fps of 30), then held on pause'
}

// Seeks on the lane with the pointer, then steps with the shot controls; nothing overflows.
async function seek() {
  const pane = $('[data-camera]')
  await drag(0.5)
  expect(Math.abs(view().frame - 225) <= 3, 'A press at the middle went to frame ' + view().frame)
  await drag(0.2, 0.8)
  expect(Math.abs(view().frame - 359) <= 4, 'A drag to four fifths went to frame ' + view().frame)
  const shot = view().shot
  expect(pane.innerText.includes('Shot ' + shot + ' of'), 'The header does not follow the playhead')
  expect($('[aria-label^="Select shot ' + shot + ',"]').getAttribute('aria-pressed') === 'true', 'The shot strip does not follow the playhead')
  press('Previous shot')
  await sl(200)
  expect(view().shot === shot - 1 && pane.innerText.includes('Shot ' + (shot - 1) + ' of'), 'Previous shot')
  press('Next shot')
  await sl(200)
  expect(view().shot === shot, 'Next shot')
  const controls = pane.querySelectorAll('[aria-label^="Select shot"]')
  controls[2].click()
  await sl(200)
  expect(view().shot === 3, 'Select shot 3')
  expect(pane.scrollWidth <= pane.clientWidth, 'Camera overflow')
  const body = $('[data-director] section').parentElement
  expect(body.scrollHeight <= body.clientHeight + 1, 'Timing controls below the fold at ' + innerWidth)
  const lane = $('[data-lane]')
  expect(lane.getAttribute('role') === 'slider' && Number(lane.getAttribute('aria-valuenow')) === view().frame && /shot 3 of/.test(lane.getAttribute('aria-valuetext')), 'The lane does not say where it is')
  expect(document.querySelectorAll('[data-cue-mark]').length === pane.querySelectorAll('[aria-label^="Select shot"]').length, 'One sound cue for each shot on the lane')
  lane.focus()
  return 'Pointer seek, shot controls and the lane agree; at shot 3, frame ' + view().frame
}

// The cue of the proof: seek to the hit and see it marked; then a dissolve part-way.
async function cue() {
  const marks = [...document.querySelectorAll('[data-cue-mark=hit]')]
  expect(marks.length === 1, 'One hit on the lane')
  const lane = $('[data-lane]').firstElementChild.getBoundingClientRect(), m = marks[0].getBoundingClientRect()
  // Just past the mark's middle, so the playhead is on the hit or a frame or two after it.
  await drag((m.left + m.width / 2 + 2 - lane.left) / lane.width)
  await sl(150)
  expect($('[data-viewfinder] [data-cue]') && $('[data-viewfinder] [data-cue]').innerText.includes('Hit'), 'The hit is not shown at its frame')
  const sound = $('[data-camera] [data-sound]').innerText
  const said = /^Hit at (\d+\.\d\d)s$/.exec(sound)
  expect(said, 'Cue time: ' + sound)
  const hit = Math.round(Number(said[1]) * 30)
  const text = [...document.querySelectorAll('[data-camera] dd')].at(-1).innerText
  expect(text.includes('frame ' + hit), 'The lane has the hit on frame ' + hit + ' but the plan says: ' + text)
  expect(view().frame - hit >= 0 && view().frame - hit <= 4, 'The playhead is on ' + view().frame + ', the hit on ' + hit)
  return sound + ', the frame the plan names (' + hit + '); playhead on ' + view().frame
}

// Replay to the end of a short film: it stops on the last frame, and Play starts over.
async function end() {
  await write(field('Seconds'), '6')
  await sl(200)
  expect($('[data-director]').innerText.includes('180 frames'), 'Six seconds')
  press('Replay from the start')
  await sl(600)
  expect(view().playing && view().frame > 5 && view().frame < 40, 'Replay did not start from the first frames: ' + view().frame)
  // Jump while playing: it carries on from there.
  const controls = document.querySelectorAll('[data-camera] [aria-label^="Select shot"]')
  controls[controls.length - 1].click()
  await sl(300)
  expect(view().playing && view().shot === controls.length, 'A jump while playing should keep playing')
  for (let i = 0; i < 60 && view().playing; i++) await sl(100)
  expect(!view().playing && view().frame === 179, 'Should stop on the last frame, stopped on ' + view().frame)
  expect($('[data-camera] [data-time]').innerText.startsWith('5.97s'), 'End time')
  press('Play preview')
  await sl(500)
  expect(view().playing && view().frame < 40, 'Play at the end should start over')
  press('Pause preview')
  await sl(150)
  return 'Replay ran to the last frame (179) and stopped; Play started over'
}

// Vertical and square frames, the other direction, and a silent film.
async function shapes(format, direction, silent, to) {
  await write(field('Format'), format)
  await write(field('Sound'), silent ? 'silent' : 'design')
  button(direction)
  await sl(250)
  const svg = $('[data-viewfinder] svg').getBoundingClientRect()
  const ratio = svg.width / svg.height, want = format === '16:9' ? 16 / 9 : format === '9:16' ? 9 / 16 : 1
  expect(Math.abs(ratio - want) < 0.03, format + ' frame is ' + ratio.toFixed(3))
  expect(svg.height <= $('[data-viewfinder]').getBoundingClientRect().height, 'Frame taller than its stage')
  await drag(to)
  expect(!!document.querySelector('[data-cue-mark]') !== silent, 'Cue marks and the sound setting disagree')
  expect(!silent || $('[data-camera] [data-sound]').innerText === 'Silent. No sound cues.', 'Silent film')
  const pane = $('[data-camera]')
  expect(pane.scrollWidth <= pane.clientWidth, 'Camera overflow in ' + format)
  return format + ' ' + direction + (silent ? ' silent' : '') + ': frame shape ' + ratio.toFixed(2) + ', shot ' + view().shot + ' ' + $('[data-viewfinder] [data-framing]').innerText.replace(/\s+/g, ' ')
}

// Shot editing and the draft still work as before, with the camera notes opt-in.
async function editing() {
  await write(field('Format'), '16:9')
  await write(field('Sound'), 'design')
  await write(field('Seconds'), '15')
  button('Shot plan')
  await sl(300)
  $('[aria-label="Edit Payoff"]').click()
  await sl(180)
  await write($('[aria-label="Shot Payoff"]'), 'Pan across the last waveform to the speaker’s breath.')
  button('Done')
  await sl(180)
  $('[aria-label="Close planner"]').click()
  await sl(390)
  plan()
  await sl(430)
  expect($('[data-director] input').value === 'Harbor Audio', 'Title lost')
  expect($('[data-director]').innerText.includes('last waveform'), 'Written shot lost')
  button('Camera')
  await sl(350)
  const pane = $('[data-camera]')
  const controls = pane.querySelectorAll('[aria-label^="Select shot"]')
  const own = [...controls].findIndex(c => c.getAttribute('aria-label').includes('Payoff'))
  controls[own].click()
  await sl(250)
  expect(pane.innerText.includes('As written: Pan across the last waveform'), 'Camera lost the written shot')
  expect($('[data-viewfinder] [data-move]').innerText.trim() === 'Pan', 'A written pan should play as a pan: ' + $('[data-viewfinder] [data-move]').innerText)
  pane.querySelector('input').click()
  await sl(220)
  button('Draft for team')
  await sl(700)
  const t = $('.composer textarea').value
  expect(t.includes('Camera notes') && t.includes('–450'), 'Missing camera notes or last frame')
  expect(t.startsWith('Keep the original palette.') && t.includes('15s') && t.includes('last waveform'), 'Draft lost')
  expect(!/planning preview|animatic/i.test(t), 'The preview leaked into the draft')
  return 'Written shot kept and played as written; draft carries the camera notes and nothing of the preview'
}

function steps(w, h) {
  const p = `animatic60-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 1650 }]
  const both = (name) => S.push({ theme: 'light', wait: 450, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 150 })
  S.push({ js: 'return await (' + setup + ')()' })
  both('01-open')
  S.push({ js: 'return await (' + play + ')()' })
  both('02-paused')
  S.push({ js: 'return await (' + seek + ')()' })
  // Real key presses, with the lane focused: a frame on, a frame on, a second on, the next shot, the start, the end, and play.
  S.push({ js: '$("[data-lane]").focus(); window.before = view().frame; return "keys from frame " + window.before' })
  S.push({ keys: ['Right', 'Right', 'Shift+Right'], js: 'expect(view().frame === window.before + 32, "Arrows: " + view().frame + " from " + window.before); return "Right, Right, Shift+Right: +32 frames, on " + view().frame' })
  S.push({ keys: ['PageDown'], js: 'expect(view().shot === 4 && $("[data-camera]").innerText.includes("Shot 4 of"), "Page Down"); return "Page Down: shot 4, frame " + view().frame' })
  S.push({ keys: ['End'], js: 'expect(view().frame === 449, "End: " + view().frame); return "End: frame 449"' })
  S.push({ keys: ['Home'], js: 'expect(view().frame === 0, "Home: " + view().frame); return "Home: frame 0"' })
  S.push({ keys: ['Space'], js: 'await sl(300); expect(view().playing && view().frame > 0, "Space should play"); return "Space: playing, on frame " + view().frame' })
  S.push({ keys: ['Space'], js: 'await sl(200); expect(!view().playing, "Space should pause"); return "Space: paused on frame " + view().frame' })
  S.push({ js: 'return await (' + cue + ')()' })
  both('03-hit')
  S.push({ js: 'return await (' + end + ')()' })
  S.push({ js: 'return await (' + shapes + ')("9:16", "Coming together", false, 0.93)' })
  both('04-vertical-layers')
  S.push({ js: 'return await (' + shapes + ')("1:1", "In focus", true, 0.5)' })
  both('05-square-silent')
  S.push({ js: 'return await (' + shapes + ')("16:9", "Coming together", false, 0.3)' })
  both('06-layers')
  S.push({ js: 'const b = $("[data-director] section").parentElement; const r = b.getBoundingClientRect(); const d = $("[data-director]").parentElement.getBoundingClientRect(); return "body scroll " + b.scrollHeight + " of " + b.clientHeight + "; dialog top " + d.top + ", height " + d.height' })
  S.push({ js: 'return await (' + editing + ')()', shot: `${p}-07-draft.png` })
  return S
}

let failed = false
for (const [w, h, first] of [[960, 720, true], [1440, 900, false]]) {
  const file = path.join(out, `steps-${w}.json`)
  const list = steps(w, h)
  fs.writeFileSync(file, JSON.stringify(list, null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'Animatic60', '-Script', file, '-Fresh', '-TimeoutSec', '240', ...(first ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8' })
  const text = `${r.stdout || ''}${r.stderr || ''}`
  console.log(`--- ${w}×${h}`)
  for (const line of text.split(/\r?\n/)) if (/\[script|BUILD|TIMED OUT|error|unhandled/i.test(line)) console.log(line)
  if (r.status !== 0 || /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(text) || !text.includes('Written shot kept and played as written') || list.some(s => s.shot && !text.includes('[shot] ' + s.shot))) failed = true
}
console.log(`Screenshots: ${out}`)
if (failed) process.exitCode = 1
