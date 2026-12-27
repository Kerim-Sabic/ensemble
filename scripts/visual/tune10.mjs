// Run: node scripts/visual/tune10.mjs, then scripts/shoot-own.ps1 -Name tune10 -Script .shots/tune10/visual-steps.json -Fresh -TimeoutSec 120
// What it has learned, in Settings: the sentences with "Forget this", light and dark, wide and narrow. Demo mode only.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.shots/tune10')
fs.mkdirSync(dir, { recursive: true })
const show = `const el = document.querySelector('[data-tuned]'); el?.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 300)); return el ? el.innerText : 'missing'`
const steps = [
  { size: [1440, 900], theme: 'light', wait: 1500 },
  { js: `const S = () => window.__ensemble.getState(), sleep = (ms) => new Promise(r => setTimeout(r, ms))
for (let i = 0; i < 100 && !(S().ready && S().env.demo); i++) await sleep(100)
if (!S().env.demo) throw Error('Demo only')
for (let i = 0; i < 8; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start using Ensemble|Get started|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(600) }
S().setModal({ kind: 'settings', at: { page: 'Team and usage', part: 'How the team works', more: true, row: 'What it has learned' } }); await sleep(900)
${show}`, wait: 400, shot: 'wide-light.png' },
  { theme: 'dark', wait: 300, shot: 'wide-dark.png' },
  { size: [760, 820], wait: 500 },
  { js: show, wait: 300, shot: 'narrow-dark.png' },
  { theme: 'light', size: [1440, 900], wait: 500 },
  { js: `document.querySelector('[data-tuned] button').click(); await new Promise(r => setTimeout(r, 500)); ${show}`, wait: 300, shot: 'forgotten-light.png' },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
