// First run, in the demo app: connect, then the first task, at 960 and 1440, light and dark.
//   node scripts/visual/onboarding59.mjs
// Personal folders never reach a capture: the recent-projects list is handed invented names through the
// demo-only window.__demoFolders hook, and the project folder chosen is an invented one made in the temp
// folder (shown as ~\…). Screenshots go to .shots/onboarding59/. Nothing is signed in to or sent.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'onboarding59')
fs.mkdirSync(out, { recursive: true })

// An invented project to choose: a small web app with git, so the screen can say what it is.
const project = path.join(os.tmpdir(), 'ensemble-onboarding59', 'northwind-web')
fs.mkdirSync(path.join(project, 'src'), { recursive: true })
fs.mkdirSync(path.join(project, '.git'), { recursive: true })
fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'northwind-web', private: true, scripts: { dev: 'vite' }, dependencies: { react: '^19.0.0' } }, null, 2))
fs.writeFileSync(path.join(project, 'src', 'main.tsx'), 'export {}\n')
fs.writeFileSync(path.join(project, 'README.md'), '# Northwind web\n')

const folders = {
  app: 'C:\\Users\\Ada\\Documents\\Ensemble',
  recent: [
    { path: 'C:\\Users\\Ada\\Projects\\northwind-routes', name: 'northwind-routes' },
    { path: 'C:\\Users\\Ada\\Projects\\harbor-audio-site', name: 'harbor-audio-site' },
    { path: 'C:\\Users\\Ada\\Projects\\dispatch-board', name: 'dispatch-board' },
  ],
}

const PRE = `window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__S = () => window.__ensemble.getState();
window.__demoFolders = ${JSON.stringify(folders)};
window.__text = () => (document.querySelector('.onb')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 260);
return 'onboarding ' + !!document.querySelector('.onb') + ' | demo ' + window.__S().env.demo + ' | ' + window.__text()`

function steps(w, h) {
  const p = `onboarding59-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2600 }, { js: PRE, wait: 600 }]
  const shot = (name, js, wait = 700) => {
    if (js) S.push({ js, wait })
    S.push({ theme: 'light', wait: 800, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 800, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 200 })
  }
  shot('01-connect', "return 'connect | ' + window.__text()")
  shot('01b-not-connected', "for (const b of document.querySelectorAll('.onb [role=checkbox][aria-checked=true]')) { b.click(); await window.__sl(80) } await window.__sl(500); const cont = [...document.querySelectorAll('.onb button')].find(b => /^Continue/.test(b.textContent.trim())); return 'unticked | continue disabled ' + (cont && cont.disabled) + ' | sign-in buttons ' + [...document.querySelectorAll('.onb button')].filter(b => /^Sign in with/.test(b.textContent.trim())).length")
  S.push({ js: "for (const b of document.querySelectorAll('.onb [role=checkbox][aria-checked=false]')) { b.click(); await window.__sl(80) } await window.__sl(300); return 'ticked again'", wait: 300 })
  shot('02-task', "const b = [...document.querySelectorAll('.onb button')].find(b => /^Continue/.test(b.textContent.trim()) && !b.disabled); if (b) b.click(); await window.__sl(1500); return 'task | ' + window.__text()")
  shot('03-refused', "window.__pickFolder && window.__pickFolder(window.__S().env.home); await window.__sl(500); return 'refused | ' + (document.querySelector('.onb [role=alert]')?.textContent || 'no alert')")
  shot('04-project', "window.__pickFolder && window.__pickFolder(" + JSON.stringify(project) + "); await window.__sl(1500); return 'project | ' + window.__text()")
  return S
}

for (const [w, h, first] of [[1440, 900, true], [960, 720, false]]) {
  const file = path.join(out, `steps-${w}.json`)
  fs.writeFileSync(file, JSON.stringify(steps(w, h), null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'Onboarding59', '-Script', file, '-Fresh', '-TimeoutSec', '240', ...(first ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8' })
  for (const line of `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/)) if (/\[script|BUILD|error/i.test(line)) console.log(line)
}
console.log(`Screenshots: ${out}`)
