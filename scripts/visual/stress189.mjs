// node scripts/visual/stress189.mjs. Run a scripted provider in an isolated demo, then reopen
// the saved data in the real demo window. No account or personal clip is used.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { build } from 'rolldown'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shots = path.join(root, '.shots')
fs.mkdirSync(shots, { recursive: true })
const dir = fs.mkdtempSync(path.join(shots, 'ReviewBatch8-'))
console.log(dir)
const name = path.basename(dir)
const temp = path.join(dir, 'tmp')
fs.mkdirSync(temp)
const options = { cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, TMP: temp, TEMP: temp, TMPDIR: temp, ENSEMBLE_DEMO: '1' } }
const auto = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['auto-test']
const external = auto.split(' && ')[0].split(' --external ').slice(1)
const runner = path.join(dir, 'seed.mjs')
await build({ input: path.join(root, 'scripts/visual/stress189-seed.ts'), platform: 'node', external, output: { format: 'esm', file: runner } })
execFileSync(process.execPath, [runner, dir], options)
const seed = JSON.parse(fs.readFileSync(path.join(dir, 'seed.json'), 'utf8'))
const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const NL = String.fromCharCode(10)
const cards = () => [...document.querySelectorAll('.review-card')]
const box = () => document.querySelector('textarea')
const sent = () => Object.values(S().items).flat().filter(i => i.kind === 'user').length
const chips = () => [...document.querySelectorAll('[aria-label^="Remove "]')].map(b => b.getAttribute('aria-label').slice(7))
const ticked = () => [...document.querySelectorAll('input[type=checkbox][aria-label^="Use native video review"]')].filter(x => x.checked).length
const hint = () => document.querySelector('[data-resume-step]')
const button = (re, root = document) => [...root.querySelectorAll('button')].find(b => re.test(b.textContent.trim()))
const scrollEnd = () => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY === 'auto') el.scrollTop = el.scrollHeight }
const type = async (words) => { const t = box(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, words); t.dispatchEvent(new Event('input', { bubbles: true })); await sleep(350) }
const openChat = async (id) => { await S().openChat(id); await sleep(1100); scrollEnd(); await sleep(400) }
const state = () => 'box: "' + (box()?.value || '').replace(/\\s+/g, ' ').slice(0, 150) + '" | files ' + chips().length + ' | approved ' + ticked() + ' | hint: ' + (hint() ? hint().innerText.replace(/\\s+/g, ' ') : 'none') + ' | sent ' + sent()
const seed = ${JSON.stringify({ first: seed.first, carried: seed.carried, older: seed.older, gaps: seed.gaps })};
`
const steps = [
  { size: [1280, 900], theme: 'light', wait: 1800 },
  {
    // The failure as it is first met: 16 approved references, the review stalled on the first.
    js: `${prelude}
if (!S().env.demo || !S().settings.onboarded) throw new Error('Demo onboarding is covering the product')
await openChat(seed.first)
const c = cards().at(-1)
return 'first card: ' + c.innerText.split(NL).filter(Boolean).slice(0, 12).join(' | ') + ' || ' + state()`,
    wait: 500, shot: 'first-card-light.png',
  },
  {
    // The line above the box says the review is open, and its action is the review's own Resume (not a bare "continue").
    js: `${prelude}
const bar = document.querySelector('.work-wrap')
const act = bar?.querySelector('.work-action')
const said = bar ? bar.innerText.replace(/\\s+/g, ' ') : 'no Work line'
act?.click(); await sleep(1500); scrollEnd(); await sleep(300)
const out = 'Work line: ' + said + ' || after its action: ' + state()
await type('')
for (const b of [...document.querySelectorAll('[aria-label^="Remove "]')]) { b.click(); await sleep(60) }
await sleep(400)
return out + ' || box cleared again: files ' + chips().length`,
    wait: 400,
  },
  {
    // A draft is in the box. One action puts the 16 files back: unapproved, the draft kept, nothing sent.
    js: `${prelude}
await type('Before that: which reference had the cleanest cuts?')
const before = sent()
button(/^Resume the 16 open clips$/, cards().at(-1)).click(); await sleep(1500); scrollEnd(); await sleep(400)
return 'after Resume the 16 open clips: ' + state() + ' | sent before ' + before + ' | draft kept above the box: ' + document.body.innerText.includes('which reference had the cleanest cuts') + ' | same name twice told apart: ' + chips().filter(n => /^intro\\.mp4/.test(n)).join(' / ')`,
    wait: 600, shot: 'first-resume-16-light.png',
  },
  {
    js: `${prelude}
button(/^Review all 16 clips natively$/).click(); await sleep(900); scrollEnd(); await sleep(300)
return 'after approving all 16 (not sent): ' + state()`,
    wait: 500, shot: 'first-approved-light.png',
  },
  {
    // Changing the files asks for approval again; changing the words changes nothing else.
    js: `${prelude}
const out = []
document.querySelector('[aria-label="Remove cedar-talk.mp4"]').click(); await sleep(700)
out.push('one file removed: ' + state())
await type(box().value + ' Start with the night one.'); out.push('words added: hint ' + (hint() ? 'still there' : 'gone') + ', approved ' + ticked())
await type(''); out.push('words cleared, files kept: hint ' + (hint() ? 'still there' : 'gone') + ', files ' + chips().length)
for (const b of [...document.querySelectorAll('[aria-label^="Remove "]')]) { b.click(); await sleep(60) }
await sleep(500); out.push('box emptied: hint ' + (hint() ? 'still there' : 'gone') + ', files ' + chips().length + ', sent ' + sent())
button(/^Put (it )?back/)?.click(); await sleep(700)
out.push('own draft put back: box "' + box().value + '", hint ' + (hint() ? 'shown over it' : 'not shown') + ', sent ' + sent())
await type('')
return out.join(' || ')`,
    wait: 400,
  },
  {
    // Carried on over several replies: the first card knows what was finished since, and what was picked up part way.
    js: `${prelude}
await openChat(seed.carried)
const first = cards()[0]
button(/^Show all 16 clips$/, first)?.click(); await sleep(700)
first.scrollIntoView({ block: 'start' }); await sleep(500)
const rows = [...first.querySelectorAll('.review-clip')].map(li => li.querySelector('.review-clip-head').innerText.replace(/\\s+/g, ' '))
return 'cards in chat: ' + cards().length + ' | first card head: ' + first.querySelector('p').innerText + ' | rows: ' + rows.slice(0, 4).join(' ; ') + ' ; ... ' + rows[8]`,
    wait: 500, shot: 'carried-first-card-light.png',
  },
  { theme: 'dark', wait: 800, shot: 'carried-first-card-dark.png' },
  {
    // The newest card offers the rest of the review it continues: 14 files, in the first review's order.
    js: `${prelude}
button(/^Show fewer$/, cards()[0])?.click(); await sleep(400)
const last = cards().at(-1)
last.scrollIntoView({ block: 'center' }); await sleep(500)
const rest = last.querySelector('[data-review-rest]')
const said = rest ? rest.innerText.replace(/\\s+/g, ' ') : 'no pointer'
button(/^Resume those 14 clips$/, last)?.click(); await sleep(1500); scrollEnd(); await sleep(400)
return 'newest card says: ' + said + ' || ' + state() + ' | order: ' + chips().join(', ')`,
    theme: 'light', wait: 600, shot: 'carried-resume-rest-light.png',
  },
  {
    // One clip from the card that last held it: the box says where its record restarts.
    js: `${prelude}
const last = cards().at(-1)
button(/^Resume clip 2$/, last).click(); await sleep(1300); scrollEnd(); await sleep(400)
const where = document.querySelector('[data-resume-where]')
return 'Resume clip 2 on the newest card: ' + state() + ' | where: ' + (where ? where.innerText : 'none') + ' | earlier box kept above: ' + (document.body.innerText.match(/Kept aside|kept above|Put it back/gi) || []).length`,
    wait: 500, shot: 'carried-resume-one-light.png',
  },
  {
    // Approved by the person and sent by the person: one message, and its row keeps no approval.
    js: `${prelude}
const before = sent()
document.querySelector('input[type=checkbox][aria-label^="Use native video review"]').click(); await sleep(700)
const ready = hint() ? hint().getAttribute('data-resume-step') : 'none'
const approvedThen = ticked()
document.querySelector('button[aria-label="Send"]').click(); await sleep(1500)
const rows = Object.values(S().items).flat().filter(i => i.kind === 'user')
const mine = rows.at(-1)
return 'approved ' + approvedThen + ', hint ' + ready + ' | sent before ' + before + ', after ' + sent() + ' | the sent row: "' + mine.text.slice(0, 60) + '", files ' + (mine.attachments || []).length + ', keeps an approval: ' + (mine.attachments || []).some(a => 'nativeVideoFor' in a || 'nativeTimeline' in a) + ' | box after: files ' + chips().length + ', hint ' + (hint() ? 'still there' : 'gone')`,
    wait: 5000,
  },
  {
    // A receipt from before checkpoints: one honest way on, and what is not known said in the box.
    js: `${prelude}
await openChat(seed.older)
const old = document.querySelector('[data-older-review]')
return 'older receipt: ' + (old ? old.innerText.replace(/\\s+/g, ' ').slice(-260) : 'not drawn') + ' | cards ' + cards().length`,
    wait: 500, shot: 'older-receipt-light.png',
  },
  {
    js: `${prelude}
const before = sent()
button(/^Attach that message.s clips again$/).click(); await sleep(1500); scrollEnd(); await sleep(400)
const older = document.querySelector('[data-resume-older]')
return 'after Attach that message\\u2019s clips again: ' + state() + ' | sent before ' + before + ' | says: ' + (older ? older.innerText.replace(/\\s+/g, ' ') : 'nothing')`,
    wait: 600, shot: 'older-attached-light.png',
  },
  { theme: 'dark', wait: 800, shot: 'older-attached-dark.png' },
  { size: [760, 860], wait: 1000, shot: 'older-attached-small-dark.png' },
  {
    js: `${prelude}
await type('')
for (const b of [...document.querySelectorAll('[aria-label^="Remove "]')]) { b.click(); await sleep(60) }
await openChat(seed.carried)
cards()[0].scrollIntoView({ block: 'start' }); await sleep(500)
return 'small window: first card width ' + Math.round(cards()[0].getBoundingClientRect().width) + ', page scrolls sideways: ' + (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)`,
    wait: 500, shot: 'carried-first-card-small-dark.png',
  },
  {
    js: `${prelude}
const last = cards().at(-1)
last.scrollIntoView({ block: 'center' }); await sleep(400)
button(/^Resume those/, last)?.click(); await sleep(1400); scrollEnd(); await sleep(400)
return 'small window: ' + state()`,
    theme: 'light', wait: 600, shot: 'carried-resume-rest-small-light.png',
  },
  {
    js: `${prelude}
await openChat(seed.gaps)
const panel = document.querySelector('.review-plan')
panel.querySelector('summary').click()
await sleep(350)
panel.scrollIntoView({block:'center'})
await sleep(450)
const area = panel.getBoundingClientRect()
if (!panel.contains(document.elementFromPoint(area.x+area.width/2,area.y+area.height/2))) throw new Error('Another surface is covering the repair plan')
const checks = [...panel.querySelectorAll('.review-plan-times')].map(t=>t.innerText)
return 'Repair: ' + checks.join(' / ') + ' scroll ' + (panel.scrollWidth > panel.clientWidth+1)`,
    theme: 'dark', wait: 500, shot: 'repair-small-dark.png',
  },
  { size:[1340,900], theme:'light', wait:750, shot:'repair-light.png' },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
const log = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', path.join(dir, 'visual-steps.json'), '-TimeoutSec', '175'], options)
console.log(log)
assert.doesNotMatch(log, /\[script error|\[unhandled|TIMED OUT|BUILD FAILED/i)
assert.match(log, /after its action: .*files 16 \| approved 0/)
assert.match(log, /after Resume the 16 open clips: .*files 16 \| approved 0.*sent (\d+) \| sent before \1.*draft kept above the box: true/)
assert.match(log, /after approving all 16 .*files 16 \| approved 16/)
assert.match(log, /one file removed: .*files 15 \| approved 0/)
assert.match(log, /own draft put back: box "Before that: which reference had the cleanest cuts\?"/)
assert.match(log, /newest card says: .*files 14 \| approved 0.*birch-walk.*cedar-talk.*delta-night/)
assert.match(log, /Resume clip 2 on the newest card: .*files 1 \| approved 0/)
const count = log.match(/sent before (\d+), after (\d+).*files 1, keeps an approval: false.*box after: files 0, hint gone/)
assert.ok(count && +count[2] === +count[1] + 1, 'one send with no saved approval')
assert.match(log, /Attach that message.s clips again: .*files 3 \| approved 0/)
assert.match(log, /page scrolls sideways: false/)
assert.match(log, /small window: box: .*files 14 \| approved 0/)
assert.match(log, /Repair: Check 6\.5.14\.5s, 32\.5.41\.5s \/ Check 19\.5.28\.5s scroll false/)
for (const step of steps) if (step.shot) assert.ok(fs.statSync(path.join(dir, step.shot)).size > 4096)
console.log('PASS 16-clip restart, fresh consent, order, remaining batch, individual send, older receipts, narrow view')
