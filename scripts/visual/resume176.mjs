// Run from the project root with node scripts/visual/resume176.mjs --check
// Generates a real checkpoint from scripted pages and puts it in the demo transcript.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'
const name = 'ReviewCheck' + Date.now()
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, 'fixture.mjs')
const bundle = await rolldown({ input: 'scripts/visual/review-fixture.ts', platform: 'node', external: ['electron'] })
try { await bundle.write({ file, format: 'esm' }) } finally { await bundle.close() }
const fixture = await (await import(pathToFileURL(file).href)).fixture()
assert.equal(fixture.review.clips.length, 16)
// Two stand-in clips for the older-chat path (Attach these clips again): tiny local files, never uploaded.
const clipDir = path.join(dir, 'clips')
fs.mkdirSync(clipDir, { recursive: true })
const clips = ['atlas-intro.mp4', 'birch-demo.mp4'].map((n) => path.join(clipDir, n))
for (const f of clips) fs.writeFileSync(f, 'stand-in clip for a demo screenshot')
const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const card = () => document.querySelector('.review-card')
const box = () => document.querySelector('textarea')
const sent = () => Object.values(S().items).flat().filter(i => i.kind === 'user').length
const scrollEnd = () => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY === 'auto') el.scrollTop = el.scrollHeight }
const fixture = ${JSON.stringify(fixture)};
`
const steps = [
  { size: [1280, 900], theme: 'light', wait: 1500 },
  {
    js: `${prelude}
for (let i = 0; i < 6; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(800) }
const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Harbor Audio launch cuts' })
localStorage.setItem('shot.chat', chat.id)
await S().openChat(chat.id); await sleep(800)
const lead = S().accounts.find(a => a.enabled)
const key = chat.id + ':' + lead.id
const now = Date.now()
const rows = [
  { id: 'u-demo', kind: 'user', ts: now - 60000, text: 'Review all 16 launch cuts in full, picture and sound, and list every sync problem with its timestamp.' },
  { id: 'a-demo', kind: 'assistant', ts: now - 30000, text: 'Clips 1, 2, 5, 7, 8 and 9 came back in full. I was stopped part way through clip 10.' },
  { id: 'n-demo', kind: 'notice', ts: now - 29000, level: fixture.level, text: fixture.text, review: fixture.review },
  { id: 'e-demo', kind: 'turn', ts: now - 28000, status: 'interrupted', durationMs: 1260000, steps: 214 },
]
window.__ensemble.setState(s => ({ items: { ...s.items, [key]: [...(s.items[key] || []), ...rows] } }))
await sleep(900); scrollEnd(); await sleep(400)
return 'card: ' + (card() ? card().innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ').slice(0, 400) : 'none') + ' | messages sent ' + sent()`,
    wait: 500, shot: 'review-card-light.png',
  },
  { theme: 'dark', wait: 700, shot: 'review-card-dark.png' },
  {
    js: `${prelude}
[...card().querySelectorAll('button')].find(b => /Show all/.test(b.textContent))?.click(); await sleep(600)
card().scrollIntoView({ block: 'start' }); await sleep(300)
return 'clips shown: ' + card().querySelectorAll('.review-clip').length`,
    wait: 400, shot: 'review-all-dark.png',
  },
  {
    js: `${prelude}
[...card().querySelectorAll('button')].find(b => /Show fewer/.test(b.textContent))?.click(); await sleep(400)
const before = sent()
const resume = [...card().querySelectorAll('.review-resume')].find(b => /clip 3/.test(b.textContent))
resume?.click(); await sleep(900)
scrollEnd(); await sleep(300)
const hint = document.querySelector('[data-resume-step]')
return 'box: ' + (box()?.value || '').split(String.fromCharCode(10)).join(' / ') + ' || hint: ' + (hint ? hint.textContent : 'none') + ' || attachments in box: ' + document.querySelectorAll('[aria-label^="Remove "]').length + ' || messages sent before ' + before + ', after ' + sent()`,
    theme: 'light', wait: 500, shot: 'review-resume-filled-light.png',
  },
  {
    js: `${prelude}
const t = box(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
set.call(t, 'My own note about the clip 6 music'); t.dispatchEvent(new Event('input', { bubbles: true })); await sleep(300)
const resume = [...card().querySelectorAll('.review-resume')].find(b => /clip 6/.test(b.textContent))
resume?.click(); await sleep(900); scrollEnd(); await sleep(300)
return 'box now: ' + (box()?.value || '').slice(0, 90) + ' | draft kept: ' + document.body.textContent.includes('My own note about the clip 6 music') + ' | messages sent ' + sent()`,
    wait: 400, shot: 'review-draft-kept-light.png',
  },
  {
    js: `${prelude}
// An older chat with no checkpoint: the person's own message row attaches its clips again, unapproved.
const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Atlas and birch (older chat)' })
await ensemble.setChatWorktrees(chat.id, false)
await S().openChat(chat.id); await sleep(800)
const lead = S().accounts.find(a => a.enabled)
await ensemble.send({ chatId: chat.id, to: lead.id, text: 'Review both cuts in full, picture and sound.', attachments: ${JSON.stringify(clips)}.map(p => ({ kind: 'file', name: p.split('/').pop().split(String.fromCharCode(92)).pop(), path: p })) })
await sleep(7000)
const again = [...document.querySelectorAll('button')].find(b => /^Attach (this clip|these [0-9]+ clips) again$/.test(b.textContent.trim()))
const label = again?.textContent
again?.click(); await sleep(1200); scrollEnd(); await sleep(300)
return 'button: ' + label + ' | box files: ' + [...document.querySelectorAll('[aria-label^="Remove "]')].map(b => b.getAttribute('aria-label')).join(', ') + ' | approved boxes ticked: ' + [...document.querySelectorAll('input[type=checkbox]')].filter(x => x.checked).length + ' | messages sent ' + sent()`,
    theme: 'light', wait: 600, shot: 'reuse-clips-light.png',
  },
  { size: [760, 860], theme: 'dark', wait: 900, shot: 'review-small-dark.png' },
  {
    js: `${prelude}
await S().openChat(localStorage.getItem('shot.chat')); await sleep(900)
card()?.scrollIntoView({ block: 'start' }); await sleep(400)
return 'small card width ' + Math.round(card().getBoundingClientRect().width)`,
    wait: 400, shot: 'review-small-card-dark.png',
  },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log(dir)
if (process.argv.includes('--check')) {
  const output = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
    '-Name', name, '-Script', path.join(dir, 'visual-steps.json'), '-Speed', '0.5', '-TimeoutSec', '150'], { encoding: 'utf8', windowsHide: true })
  console.log(output)
  assert.doesNotMatch(output, /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i)
  assert.match(output, /clips shown: 16\b/)
  assert.match(output, /box: Resume the native review.*full timeline with sound.*Match picture and sound by timestamp.*attach clip 3 again/)
  assert.match(output, /messages sent before (\d+), after \1\b/)
  assert.match(output, /draft kept: true/)
  assert.match(output, /button: Attach these 2 clips again.*atlas-intro\.mp4.*birch-demo\.mp4.*approved boxes ticked: 0/)
  assert.match(output, /small card width [1-9]\d{2}/)
  for (const step of steps) if (step.shot) assert.ok(fs.statSync(path.join(dir, step.shot)).size > 4096)
  console.log('Review passed the 16-clip, resume, draft, legacy order and no-approval checks.')
}
