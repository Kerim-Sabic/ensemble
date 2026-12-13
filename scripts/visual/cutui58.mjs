// Studio review, analysis and blind A/B comparison, on real synthetic clips, in the demo app.
//   node scripts/visual/cutui58.mjs            (needs ffmpeg on PATH, or FFMPEG=<path to ffmpeg>)
// Makes two short invented clips in the temp folder (test patterns with real cuts, a black stretch and a
// silent gap), uses the real scanner through the main process,
// seeds one blind comparison in the window's storage (the native file picker cannot be scripted), and
// shoots 960 and 1440 wide, light and dark, into .shots/cutui58-visual/. Nothing is written elsewhere.

import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const clips = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-cutui58-'))
const run = 'CutUi58-' + Date.now()
if (process.env.FFMPEG) process.env.ENSEMBLE_FFMPEG_DIR = path.dirname(path.resolve(ffmpeg))
const out = path.join(root, '.shots', 'cutui58-visual')
fs.mkdirSync(clips, { recursive: true })
fs.mkdirSync(out, { recursive: true })

// Clip A, 12 s: pattern, 0.7 s of black, bars, pattern; a tone with two seconds of silence from 6 s.
// Clip B, 10 s: other patterns, two cuts, a tone throughout.
const A = path.join(clips, 'northwind-launch-a.mp4')
const B = path.join(clips, 'northwind-launch-b.mp4')
const v = (src, d) => `${src}${src.includes('=') ? ':' : '='}size=1280x720:rate=30:duration=${d}`
function make(file, parts, audio) {
  const inputs = [...parts.map((p) => ['-f', 'lavfi', '-i', p]), ...audio.map((a) => ['-f', 'lavfi', '-i', a])].flat()
  const n = parts.length
  const m = audio.length
  const vf = parts.map((_, i) => `[${i}:v]format=yuv420p,setsar=1[v${i}]`).join(';') + ';' + parts.map((_, i) => `[v${i}]`).join('') + `concat=n=${n}:v=1:a=0[v]`
  const af = audio.map((_, i) => `[${n + i}:a]aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`).join(';') + ';' + audio.map((_, i) => `[a${i}]`).join('') + `concat=n=${m}:v=0:a=1[a]`
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${vf};${af}`, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', file])
}
make(A, [v('testsrc2', 4), v('color=c=black', 0.7), v('smptehdbars', 4), v('testsrc', 3.3)], ['sine=frequency=440:duration=6', 'anullsrc=r=48000:cl=stereo:d=2', 'sine=frequency=660:duration=4'])
make(B, [v('rgbtestsrc', 3), v('testsrc2', 3.5), v('smptebars', 3.5)], ['sine=frequency=520:duration=10'])

const seeded = [{ id: 'cmp-seeded', a: B, b: A, criteria: {}, preferred: null, reasons: '', revealed: false, at: Date.now() }]

const PRE = `for (let i=0;i<8;i++){ const b=[...document.querySelectorAll('button')].find(b=>/^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim())); if(!b) break; b.click(); await new Promise(r=>setTimeout(r,900)); }
{ const e = [...document.querySelectorAll('button')].find(b => /^Start with an empty chat$/.test(b.textContent.trim())); if (e) { e.click(); await new Promise(r=>setTimeout(r,1200)); } }
window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__S = () => window.__ensemble.getState();
window.__btn = (re) => [...document.querySelectorAll('[data-studio] button')].find(b => (re.test(b.textContent.trim()) || re.test(b.getAttribute('aria-label') || '')) && !b.disabled);
const created = await window.ensemble.createChat({cwd:null,title:'Northwind launch'})
window.__reviewId = created.id
localStorage.setItem('ensemble.director.v1.' + created.id, JSON.stringify({
  title: 'Northwind trailer', brief: 'A silent, widescreen launch.', seconds: 15, fps: 30, format: '16:9', sound: 'silent', direction: 'focus'
}))
await window.__sl(400)
await window.__S().openChat(created.id, window.__S().accounts[0].id)
await window.__sl(650)
localStorage.setItem('ensemble.studio.compare.v1.' + JSON.stringify(window.__reviewId), ${JSON.stringify(JSON.stringify(seeded))});
window.__S().setModal({ kind: 'studio', chatId: window.__reviewId, path: ${JSON.stringify(A)} });
await window.__sl(1500);
const vid = document.querySelector('[data-studio] video');
return 'studio open | demo=' + window.__S().env.demo + ' | duration ' + (vid && vid.duration)`

function steps(w, h) {
  const p = `cutui58-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2200 }, { js: PRE, wait: 800 }]
  const shot = (name, js, wait = 600) => {
    if (js) S.push({ js, wait })
    S.push({ theme: 'light', wait: 700, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 700, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 200 })
  }
  shot('01-review', "return 'review'")
  shot('02-analysis', `
    const analyze = () => window.__btn(/^Analyze$/)
    analyze().click()
    await window.__sl(20)
    const cancel = document.querySelector('[aria-label="Analysis"] button')
    if (!cancel?.textContent.includes('Cancel')) throw Error('Cancel missing')
    cancel.click()
    await window.__sl(300)
    analyze().click()
    for (let i=0; i<150 && !document.querySelector('[aria-label="Measured timeline"]'); i++) await window.__sl(90)
    const marks = [...document.querySelectorAll('[aria-label="Measured timeline"] button')].map(b=>b.title)
    if (!marks.some(m=>m.includes('Black frames') && m.includes('00:04.000')) || !marks.some(m=>m.includes('Silence') && m.includes('00:06.'))) throw Error('Unexpected measurements ' + marks.join(' / ') + document.querySelector('[aria-label="Analysis"]').innerText)
    return 'cancelled, rescanned ' + marks.join(' / ')
  `)
  shot('02b-fit', `
    const fit = document.querySelector('[data-export-fit]')
    if (!fit || !fit.innerText.includes('3 differences')) throw Error('Wrong export result '+fit?.innerText)
    fit.querySelector('summary').click()
    await window.__sl(200)
    fit.scrollIntoView({block:'nearest'})
    if (!fit.innerText.includes('1280') || !fit.innerText.includes('1920')) throw Error('Missing export sizes')
    return 'Plan checked against real scan'
  `)
  S.push({ js: `
    const fit = document.querySelector('[data-export-fit]')
    fit.querySelector('button').click()
    await window.__sl(500)
    const note = document.querySelector('textarea[aria-label="Note at playhead"]')?.value
    if (!note?.includes('1280') || !note.includes('15 s') || !note.includes('Audio track') || note.includes('Frame rate')) throw Error('Bad correction draft: '+note)
    window.__btn(/^Cancel$/).click()
    fit.open = false
    await window.__sl(400)
    return 'Draft contained only differences'
  ` })
  shot('03-issue-note', "const n = [...document.querySelectorAll('[aria-label=\"To look at\"] button')].find(b => /Note/.test(b.textContent)); if (n) n.click(); await window.__sl(700); const ta = document.querySelector('textarea[aria-label=\"Note at playhead\"]'); const v = document.querySelector('[data-studio] video'); return 'note draft: ' + (ta && ta.value) + ' | playhead ' + (v && v.currentTime.toFixed(2))")
  S.push({ js: "const c = window.__btn(/^Cancel$/); if (c) c.click(); await window.__sl(300); const cmp = window.__btn(/Compare/); if (cmp) cmp.click(); await window.__sl(900); const row = [...document.querySelectorAll('[data-studio] button')].find(b => /Blind comparison, names hidden/.test(b.textContent)); if (row) row.click(); await window.__sl(1500); const vids = document.querySelectorAll('[data-studio] video'); return 'judging | videos ' + vids.length + ' | durations ' + [...vids].map(x => x.duration.toFixed(1)).join('/')", wait: 500 })
  shot('04-blind', "const p = window.__btn(/Play both/); if (p) p.click(); await window.__sl(1500); const [a, b] = document.querySelectorAll('[data-studio] video'); return 'playing both: ' + (!a.paused && !b.paused) + ' | A muted ' + a.muted + ' B muted ' + b.muted + ' | drift ' + Math.abs(a.currentTime - b.currentTime).toFixed(2) + ' | names hidden: ' + !/northwind/i.test(document.querySelector('[data-studio]').innerText)")
  S.push({ keys: ['2'], wait: 900 })
  S.push({ js: "const [a, b] = document.querySelectorAll('[data-studio] video'); const r = 'after key 2: A muted ' + a.muted + ' B muted ' + b.muted + ' | both playing ' + (!a.paused && !b.paused) + ' | drift ' + Math.abs(a.currentTime - b.currentTime).toFixed(2); const pz = window.__btn(/Pause both/); if (pz) pz.click(); await window.__sl(300); return r", wait: 300 })
  S.push({ js: `
    const [short, long] = document.querySelectorAll('[data-studio] video')
    const bar = document.querySelector('[aria-label="Seek both cuts"]')
    const seek = async t => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(bar, String(t))
      bar.dispatchEvent(new Event('input', { bubbles: true }))
      await window.__sl(300)
    }
    document.querySelector('[aria-label="Listen to"] button').click()
    await window.__sl(150)
    await seek(10.4)
    window.__btn(/Play both/).click()
    await window.__sl(480)
    if (long.currentTime < 10.5 || Number(bar.value) <= 10.4) throw Error('Shorter clip reset playhead')
    await seek(2)
    if (short.paused || long.paused || Math.abs(short.currentTime - long.currentTime) > .2) throw Error('Seek back failed')
    window.__btn(/Pause both/).click()
    return 'unequal clips resumed together'
  `, wait: 200 })
  shot('05-judged', "const groups = [...document.querySelectorAll('[aria-label=\"Judge the cuts\"] [role=group]')]; const pickIn = (g, t) => { const x = [...g.querySelectorAll('button')].find(b => b.textContent.trim() === t); if (x) x.click() }; const plan = ['B', 'B', 'Same', 'B', 'A', 'B']; for (let i = 0; i < 6 && i < groups.length; i++) { pickIn(groups[i], plan[i]); await window.__sl(120) } const overall = groups.find(g => g.getAttribute('aria-label') === 'Better overall'); if (overall) pickIn(overall, 'B'); const why = document.querySelector('textarea[aria-label=\"Why\"]'); if (why) { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(why, 'Clearer opening and the bars land on the beat.'); why.dispatchEvent(new Event('input', { bubbles: true })) } await window.__sl(500); return 'judged | reveal enabled ' + !!window.__btn(/Reveal names/) + ' | names hidden: ' + !/northwind/i.test(document.querySelector('[data-studio]').innerText)")
  shot('06-revealed', "const r = window.__btn(/Reveal names/); if (r) r.click(); await window.__sl(600); const kept = localStorage.getItem('ensemble.studio.compare.v1.' + JSON.stringify(window.__reviewId)); return 'revealed | ' + (document.querySelector('[aria-label=\"Judge the cuts\"] [role=status]')?.textContent || '') + ' | kept: revealed ' + (kept && JSON.parse(kept)[0].revealed) + ', preferred ' + (kept && JSON.parse(kept)[0].preferred) + ', reasons ' + JSON.stringify(kept && JSON.parse(kept)[0].reasons)")
  shot('06b-measured', `
    window.__btn(/Check both cuts/).click()
    await window.__sl(25)
    const cancel = document.querySelector('[aria-label="Revision check"] button')
    if (cancel?.textContent === 'Cancel') cancel.click()
    await window.__sl(450)
    window.__btn(/Check both cuts/)?.click()
    for(let i=0;i<140 && !window.__btn(/Draft revisions/);i++) await window.__sl(100)
    const notes = document.querySelector('[aria-label="Measurements"]')
    if (!notes?.textContent.includes('00:04')) throw Error('No timed observation: '+notes?.textContent)
    return 'Technical observations ready'
  `)
  S.push({ js: `
    window.__btn(/Draft revisions/).click()
    await window.__sl(600)
    const t = document.querySelector('.composer textarea').value
    if (!['Clearer opening','northwind-launch-a.mp4','northwind-launch-b.mp4','00:04','original files unchanged'].every(x=>t.includes(x))) throw Error('Incomplete review draft')
    window.__S().setModal({kind:'studio',chatId:window.__reviewId,path:${JSON.stringify(A)}})
    await window.__sl(600)
    window.__btn(/Compare/).click()
    await window.__sl(500)
    window.__btn(/Preferred northwind/).click()
    await window.__sl(900)
    return 'Revision draft and saved comparison passed'
  ` })
  shot('07-continue', "const go = window.__btn(/Continue reviewing/); if (go) go.click(); await window.__sl(1200); const title = document.querySelector('[data-studio] h2')?.textContent + ' · ' + document.querySelector('[data-studio] [title]')?.getAttribute('title')?.split(/[\\\\/]/).pop(); return 'continued in review: ' + title")
  S.push({ js: `
    window.__btn(/Use as reference/).click()
    await window.__sl(450)
    const btn = [...document.querySelectorAll('[data-director] button')].find(b=>b.innerText.includes('Use timing from'))
    btn.click()
    for (let i=0; i<150 && !document.querySelector('[data-director]').innerText.includes('cuts in'); i++) await window.__sl(90)
    if (!document.querySelector('[data-director]').innerText.includes('Timing applied')) throw Error('Timing not applied')
    window.__S().setModal({kind:'studio',chatId:'empty-demo'})
    await window.__sl(500)
    window.__btn(/Plan a film/).click()
    await window.__sl(400)
    if (!document.querySelector('[data-director]')) throw Error('Missing planner')
    window.__S().setModal(null)
    return 'both planner links passed'
  `, wait: 200 })
  return S
}

for (const [w, h, first] of [[1440, 900, true], [960, 720, false]]) {
  const file = path.join(out, `steps-${w}.json`)
  fs.writeFileSync(file, JSON.stringify(steps(w, h), null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', run, '-Script', file, '-Fresh', '-TimeoutSec', '300', ...(first ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8' })
  const log = String(r.stdout)
  const expected = ['unequal clips resumed together', 'cancelled, rescanned', 'playhead 4.00', 'playing both: true', 'names hidden: true',
    'after key 2: A muted true B muted false', 'judged | reveal enabled true | names hidden: true',
    'kept: revealed true, preferred B, reasons "Clearer opening', 'continued in review: Studio · northwind-launch-a.mp4', 'both planner links passed', 'Revision draft and saved comparison passed']
  if (r.status !== 0 || /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(log) ||
    !log.includes('Draft contained only differences') || expected.some(s => !log.includes(s)) || (log.match(/\[shot\]/g) || []).length !== 18 ||
    [...log.matchAll(/drift ([0-9.]+)/g)].some(m => Number(m[1]) > .2)) process.exitCode = 1
  for (const line of `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/)) if (/\[script|\[shot|BUILD|error/i.test(line)) console.log(line)
}
console.log(`Screenshots: ${out}`)
