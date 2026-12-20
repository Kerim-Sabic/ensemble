// The update surfaces in the demo app, with simulated update states (nothing is checked, downloaded or
// installed): the logo's ring, the sidebar card, the logo menu and the Settings row, at 960 and 1440,
// light and dark.   node scripts/visual/updateui60.mjs   Screenshots go to .shots/updateui60/.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'updateui60')
fs.mkdirSync(out, { recursive: true })

const PRE = `for (let i=0;i<8;i++){ const b=[...document.querySelectorAll('button')].find(b=>/^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim())); if(!b) break; b.click(); await new Promise(r=>setTimeout(r,900)); }
{ const e = [...document.querySelectorAll('button')].find(b => /^Start with an empty chat$/.test(b.textContent.trim())); if (e) { e.click(); await new Promise(r=>setTimeout(r,1200)); } }
window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__S = () => window.__ensemble.getState();
window.__set = async (u) => { window.__ensemble.setState({ update: u }); await window.__sl(500); };
window.__say = () => { const card = document.querySelector('section[aria-label="Software update"]'); const logo = document.querySelector('button[aria-label*="version and updates"]'); return 'card: ' + (card ? card.innerText.replace(/\\s+/g, ' ') : 'none') + ' | logo: ' + (logo && logo.getAttribute('aria-label')) };
localStorage.removeItem('ensemble.update.later');
return 'ready'`

function steps(w, h) {
  const p = `updateui60-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2200 }, { js: PRE, wait: 600 }]
  const shot = (name, js, wait = 600) => {
    if (js) S.push({ js, wait })
    S.push({ theme: 'light', wait: 700, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 700, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 200 })
  }
  shot('01-downloading', "await window.__set({ state: 'downloading', version: '6.1.0', percent: 42 }); return window.__say()")
  shot('02-ready', "await window.__set({ state: 'ready', version: '6.1.0' }); return window.__say()")
  shot('03-logo-menu', "const b = document.querySelector('button[aria-label*=\"version and updates\"]'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })); await window.__sl(500); return 'menu: ' + [...document.querySelectorAll('[role=menu] [role^=menuitem], [role=menu] [role=group], [role=menu] div')].slice(0, 1).map(x => x.innerText.replace(/\\s+/g, ' ')).join('')")
  S.push({ js: "document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await window.__sl(300); const l = [...document.querySelectorAll('section[aria-label=\"Software update\"] button')].find(b => /^Later$/.test(b.textContent.trim())); if (l) l.click(); await window.__sl(500); return 'after Later: ' + window.__say() + ' | kept ' + localStorage.getItem('ensemble.update.later')", wait: 300 })
  shot('04-later', "return window.__say()")
  shot('05-failed', "await window.__set({ state: 'retry', reason: 'download', minutes: 5 }); return window.__say()")
  shot('05-space', "await window.__set({ state: 'failed', reason: 'space' }); const text = window.__say(); if (!text.includes('Not enough disk space') || text.includes('Trying again in')) throw Error(text); return text")
  shot('06-settings', "await window.__set({ state: 'downloading', version: '6.1.0', percent: 67 }); window.__S().setModal({ kind: 'settings' }); await window.__sl(900); const row = [...document.querySelectorAll('[role=dialog] *')].find(x => x.textContent.trim() === 'Software updates'); if (row) row.scrollIntoView({ block: 'center' }); await window.__sl(500); return 'settings row: ' + (row ? row.closest('div').parentElement.innerText.replace(/\\s+/g, ' ').slice(0, 140) : 'none')")
  shot('07-settings-ready', "await window.__set({ state: 'ready', version: '6.1.0' }); await window.__sl(300); const row = [...document.querySelectorAll('[role=dialog] *')].find(x => x.textContent.trim() === 'Software updates'); return 'settings ready: ' + (row ? row.closest('div').parentElement.innerText.replace(/\\s+/g, ' ').slice(0, 160) : 'none')")
  const arch = w === 960 ? 'arm64' : 'x64'
  shot('08-mac-' + arch, `window.__desktopEnv = window.__S().env
    const dialog = document.querySelector('[role=dialog]')
    if (window.__desktopEnv.platform === 'win32' && !dialog.innerText.includes('sign in to Windows')) throw Error('Windows login label missing')
    window.__ensemble.setState({env: {...window.__desktopEnv, platform:'darwin', canControl:false}})
    await window.__set({ state: 'unavailable', macInstaller: '${arch}' })
    const row = [...document.querySelectorAll('[role=dialog] .srow')].find(x => x.innerText.includes('Software updates'))
    if (!row || !row.innerText.includes('-${arch}.dmg') || !row.innerText.includes('Mac downloads') ||
        row.scrollWidth > row.clientWidth + 1 || /Restart now|Check for updates/.test(row.innerText)) throw Error('Mac update instructions missing or clipped')
    if (!dialog.innerText.includes('log in to my Mac') || !dialog.innerText.includes('Option + Shift + Space') ||
        !dialog.innerText.includes('menu bar') || /sign in to Windows|system tray/.test(dialog.innerText)) throw Error('Windows settings on Mac')
    row.scrollIntoView({block:'center'})
    return row.innerText`)
  S.push({ js: `window.__S().setModal({kind:'shortcuts'}); await window.__sl(450)
    const keys = document.querySelector('[role=dialog]').innerText
    if (!keys.includes('⌘') || !keys.includes('⌥') || /Ctrl|Alt|who has the mouse/.test(keys)) throw Error('Wrong shortcuts on Mac')
    window.__S().setModal(null); window.__ensemble.setState({env:window.__desktopEnv})
    await window.__set({ state: 'current' }); return 'quiet: ' + window.__say()`, wait: 300 })
  return S
}

for (const [w, h, first] of [[1440, 900, true], [960, 720, false]]) {
  const file = path.join(out, `steps-${w}.json`)
  fs.writeFileSync(file, JSON.stringify(steps(w, h), null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'UpdateUi60', '-Script', file, '-Fresh', '-TimeoutSec', '240', ...(first ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8' })
  const log = (r.stdout || '') + (r.stderr || '')
  if (r.status !== 0 || /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(log) ||
      !/after Later: card: none.*kept 6\.1\.0/.test(log) || !/quiet: card: none/.test(log) ||
      steps(w, h).some(s => s.shot && !log.includes('[shot] ' + s.shot))) process.exitCode = 1
  for (const line of `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/)) if (/\[script|BUILD|error/i.test(line)) console.log(line)
}
console.log(`Screenshots: ${out}`)
