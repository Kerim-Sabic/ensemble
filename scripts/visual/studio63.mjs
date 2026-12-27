// Studio: shots against the plan, on a real local clip scanned by the app (needs ffmpeg and ffprobe on PATH).
//   node scripts/visual/studio63.mjs        Screenshots go to .shots/studio63-visual/.
// Works out the invented plan's shot times with the app's own code, makes a clip in the temp folder whose
// cuts follow that plan with three deliberate faults (one cut late, one missing, one extra), saves the
// plan for an invented chat in the demo window, opens Studio on the clip, and runs the real Analyze.

import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'studio63-visual')
fs.mkdirSync(out, { recursive: true })
const ffmpeg = process.env.FFMPEG || 'ffmpeg'

const idea = { title: 'Harbor Audio teaser', brief: 'Separate one voice from a busy room in one gesture.', seconds: 12, format: '16:9', fps: 30, sound: 'design', direction: 'layers' }

// 1. The plan's shots, from src/shared/animatic.ts itself.
const entry = path.join(out, 'plan.ts')
fs.writeFileSync(entry, `import { animatic } from '../../src/shared/animatic'\nconst a = animatic(${JSON.stringify(idea)} as never)\nconsole.log(JSON.stringify({ fps: a.fps, frames: a.frames, shots: a.shots.map((s) => ({ from: s.from, to: s.to, name: s.name, cut: s.cut.kind })) }))\n`)
execFileSync(path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'rolldown.cmd' : 'rolldown'), ['./.shots/studio63-visual/plan.ts', '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--file', './.shots/studio63-visual/plan.mjs'], { cwd: root, stdio: 'ignore', shell: process.platform === 'win32' })
const plan = JSON.parse(execFileSync(process.execPath, [path.join(out, 'plan.mjs')], { encoding: 'utf8' }))
const cuts = plan.shots.slice(1).map((s) => s.from / plan.fps)
const hard = plan.shots.slice(1).map((s) => s.cut === 'cut' || s.cut === 'match')

// 2. The clip: the planned cuts, with the second hard cut 0.4 s late, the third hard cut left out, and one extra.
const hardIdx = hard.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)
const edits = cuts.map((t, i) => (i === hardIdx[1] ? t + 0.4 : t)).filter((_, i) => i !== hardIdx[2])
const length = plan.frames / plan.fps
const lastStart = edits[edits.length - 1] ?? 0
edits.push(lastStart + (length - lastStart) / 2)
edits.sort((a, b) => a - b)
const bounds = [0, ...edits, length]
const sources = ['testsrc2', 'smptehdbars', 'rgbtestsrc', 'color=c=0x1d3557', 'testsrc', 'color=c=0xe76f51', 'smptebars', 'color=c=0x2a9d8f', 'mandelbrot', 'color=c=0xf4a261']
const clip = path.join(os.tmpdir(), 'ensemble-studio63-clips', 'harbor-teaser-cut3.mp4')
fs.mkdirSync(path.dirname(clip), { recursive: true })
const parts = bounds.slice(1).map((end, i) => {
  const src = sources[i % sources.length]
  return `${src}${src.includes('=') ? ':' : '='}size=1280x720:rate=${plan.fps}:duration=${(end - bounds[i]).toFixed(3)}`
})
const inputs = [...parts.flatMap((p) => ['-f', 'lavfi', '-i', p]), '-f', 'lavfi', '-i', `sine=frequency=440:duration=${length}`]
const vf = parts.map((_, i) => `[${i}:v]format=yuv420p,setsar=1[v${i}]`).join(';') + ';' + parts.map((_, i) => `[v${i}]`).join('') + `concat=n=${parts.length}:v=1:a=0[v]`
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', vf, '-map', '[v]', '-map', `${parts.length}:a`, '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', clip])
console.log(`plan cuts ${cuts.map((t) => t.toFixed(2)).join(', ')} | clip cuts ${edits.map((t) => t.toFixed(2)).join(', ')}`)

// 3. The demo window: the plan saved for an invented chat, Studio on the clip, a real scan.
const chat = 'studio63-demo'
const PRE = `for (let i=0;i<8;i++){ const b=[...document.querySelectorAll('button')].find(b=>/^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim())); if(!b) break; b.click(); await new Promise(r=>setTimeout(r,900)); }
{ const e = [...document.querySelectorAll('button')].find(b => /^Start with an empty chat$/.test(b.textContent.trim())); if (e) { e.click(); await new Promise(r=>setTimeout(r,1200)); } }
window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__S = () => window.__ensemble.getState();
localStorage.setItem('ensemble.director.v1.' + ${JSON.stringify(chat)}, ${JSON.stringify(JSON.stringify(idea))});
window.__S().setModal({ kind: 'studio', chatId: ${JSON.stringify(chat)}, path: ${JSON.stringify(clip)} });
await window.__sl(1500);
const hint = document.querySelector('[data-studio] section[aria-label="Analysis"]')?.innerText.replace(/\\s+/g, ' ').slice(0, 140);
return 'studio open | ' + hint`

function steps(w, h) {
  const p = `studio63-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2200 }, { js: PRE, wait: 600 }]
  const shot = (name, js, wait = 600) => {
    if (js) S.push({ js, wait })
    S.push({ theme: 'light', wait: 700, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 700, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 200 })
  }
  shot('01-before', "return 'before analyze'")
  shot('02-against-plan', "const b = [...document.querySelectorAll('[data-studio] button')].find(x => x.textContent.trim() === 'Analyze'); if (b) b.click(); const t0 = Date.now(); while (Date.now() - t0 < 60000 && !document.querySelector('[data-shot-timing]')) await window.__sl(300); const s = document.querySelector('[data-shot-timing]'); if (s) s.scrollIntoView({ block: 'start' }); await window.__sl(500); return 'timing: ' + (s ? s.innerText.replace(/\\s+/g, ' ').slice(0, 600) : 'none | ' + (document.querySelector('[data-studio] [role=alert]')?.textContent || ''))")
  shot('03-jump', "const f = document.querySelector('[aria-label=\"Timing findings\"] li button'); if (f) f.click(); await window.__sl(700); const v = document.querySelector('[data-studio] video'); return 'jumped to ' + (v && v.currentTime.toFixed(2)) + ' via ' + (f && f.textContent.slice(0, 40))")
  shot('04-draft', "const d = [...document.querySelectorAll('[data-shot-timing] button')].find(b => /^Draft a note/.test(b.textContent.trim())); if (d) d.click(); await window.__sl(700); const ta = document.querySelector('textarea[aria-label=\"Note at playhead\"]'); return 'draft note: ' + (ta ? ta.value.replace(/\\n/g, ' / ') : 'none')")
  S.push({ js: "window.__S().setModal(null); return 'closed'", wait: 200 })
  return S
}

for (const [w, h, first] of [[1440, 900, true], [960, 720, false]]) {
  const file = path.join(out, `steps-${w}.json`)
  fs.writeFileSync(file, JSON.stringify(steps(w, h), null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'Studio63', '-Script', file, '-Fresh', '-TimeoutSec', '300', ...(first ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8' })
  for (const line of `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/)) if (/\[script|BUILD|error/i.test(line)) console.log(line)
  const log = r.stdout || ''
  if (r.status !== 0 || !log.includes('4 of 6 cuts on time') || !log.includes('1 undetected') ||
      !log.includes('1 extra') || !log.includes('0.40 s late') || !log.includes('jumped to 3.13') ||
      !log.includes('draft note: Align the cuts') || !log.includes('these 3 findings') || log.includes('00:06.2: no cut')) {
    throw new Error('Unexpected scan, seek or draft at ' + w + ' px')
  }
}
console.log(`Screenshots: ${out}`)
