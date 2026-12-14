// Gemini sign-in screens, in the demo app: the first-run card and the Add account dialog, at 960 and 1440, light and dark.
//   node scripts/visual/gemini65.mjs        Screenshots go to .shots/gemini65/.
// Nothing is signed in to. The demo's own sign-in is a short pretend one; the progress the real sign-in would
// report (a download with a percentage, a failure, a cancel) is put into the window's state, and how Google's
// helper stands on this computer (ready, to download, not supported) comes through the demo-only
// window.__demoSetup hook. The Gemini account is the demo's own invented one.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'gemini65')
fs.mkdirSync(out, { recursive: true })

const HELPERS = `window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__S = () => window.__ensemble.getState();
window.__text = (sel) => (document.querySelector(sel)?.innerText || '').replace(/\\s+/g, ' ').slice(0, 300);
window.__btn = (re, scope) => [...document.querySelectorAll((scope || 'body') + ' button')].find(b => re.test(b.textContent.trim().replace(/\\s+/g, ' ')));
window.__see = async () => { document.querySelector('.onb [aria-label=Gemini]')?.scrollIntoView({ block: 'center' }); await window.__sl(350) };
// After a click, wait for the sign-in panel the demo shows, so the injected progress is not overwritten by it.
window.__panel = async () => { for (let i = 0; i < 40; i++) { if (/Finish signing in|Getting Gemini ready|Downloading/.test(window.__text('.onb [aria-label=Gemini]') + window.__text('[role=dialog]'))) return true; await window.__sl(150) } return false };
window.__add = async () => { await window.__clear(); await window.ensemble.addAccount({ name: 'Gemini', provider: 'gemini', configDir: null }); for (let i = 0; i < 30 && !window.__S().accounts.some(a => a.provider === 'gemini'); i++) await window.__sl(100); const a = window.__S().accounts.filter(a => a.provider === 'gemini').at(-1); window.__ensemble.setState({ statuses: { ...window.__S().statuses, [a.id]: { accountId: a.id, state: 'signed-out', checkedAt: Date.now() } } }); await window.__sl(300) };
window.__gem = () => window.__S().accounts.filter(a => a.provider === 'gemini').at(-1);
// Back to a clean slate: no Gemini on the team, so the first click adds it.
window.__clear = async () => { for (const a of window.__S().accounts.filter(a => a.provider === 'gemini')) await window.ensemble.removeAccount(a.id); for (let i = 0; i < 30 && window.__S().accounts.some(a => a.provider === 'gemini'); i++) await window.__sl(100); { const w = 6800 - (Date.now() - (window.__lastClick || 0)); if (w > 0) await window.__sl(w) } const st = { ...window.__S().statuses }, lg = { ...window.__S().logins }; for (const id of ['gemini']) { delete st[id]; delete lg[id] } window.__ensemble.setState({ statuses: st, logins: lg }); await window.__sl(300) };
// Progress the real sign-in would send, put into the window's state for the Gemini account.
window.__login = async (p) => { const a = window.__gem(); if (!a) return 'no gemini'; window.__ensemble.setState({ logins: { ...window.__S().logins, [a.id]: { accountId: a.id, ...p } } }); await window.__sl(500); return 'login ' + JSON.stringify(p) };
// How Google's helper stands here; the first screen re-reads it when it is shown again.
window.__setup = async (s) => { window.__demoSetup = s; const t = window.__btn(/^Continue/, '.onb'); if (t && !t.disabled) { t.click(); await window.__sl(900); const back = window.__btn(/Accounts/, '.onb'); if (back) back.click(); await window.__sl(900) } return 'setup ' + JSON.stringify(s) };
`

// First run: the connect screen, the card in each state. Tick nothing: the demo's found accounts stay off the cards.
const ONB = `for (let i=0;i<3;i++){ if (document.querySelector('.onb')) break; await window.__sl(500) }
${HELPERS}
return 'onboarding ' + !!document.querySelector('.onb') + ' | ' + window.__text('.onb')`

// The main app, with a Gemini account of the demo's own for the sheet.
const MAIN = `${HELPERS}
for (let i=0;i<8;i++){ const b = window.__btn(/^(Continue|Start using Ensemble|Get started)$/i); if(!b) break; b.click(); await window.__sl(900); }
{ const e = window.__btn(/^Start with an empty chat$/); if (e) { e.click(); await window.__sl(1400); } }
return 'main ' + !!document.querySelector('.composer')`

function steps(w, h) {
  const p = `gemini65-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2600 }, { js: ONB, wait: 600 }]
  const shot = (name, js, wait = 600, quick = false) => {
    if (js) S.push({ js, wait: quick ? 100 : wait })
    const t = quick ? 350 : 700
    S.push({ theme: 'light', wait: t, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: t, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: quick ? 80 : 150 })
  }
  // Click the Gemini card's button, then show the progress the real sign-in would report.
  const start = "{ const w = 6800 - (Date.now() - (window.__lastClick || 0)); if (w > 0) await window.__sl(w) } await window.__clear(); const b = window.__btn(/(Sign in with Google|Set up Gemini)/, '.onb [aria-label=Gemini]'); if (!b) return 'no gemini button'; b.click(); window.__lastClick = Date.now(); await window.__panel(); await window.__sl(200)"
  const seen = (js) => { const i = js.lastIndexOf('return '); return js.slice(0, i) + 'await window.__see(); ' + js.slice(i) }
  const card = (name, js, quick) => shot(name, js ? seen(js) : js, 600, quick)

  card('00-first-run', "for (const b of document.querySelectorAll('.onb [role=checkbox][aria-checked=true]')) { b.click(); await window.__sl(80) } await window.__sl(400); return 'first run, nothing ticked'")
  S.push({ js: "for (const b of document.querySelectorAll('.onb [role=checkbox][aria-checked=false]')) { b.click(); await window.__sl(80) } return 'ticked again'", wait: 300 })
  card('01-connect', "return 'connect | ' + window.__text('.onb [aria-label=Gemini]')")
  card('02-download', "await window.__setup({ gemini: false, geminiCanDownload: true }); return 'download | ' + window.__text('.onb [aria-label=Gemini]')")
  // Failed and cancelled first, on a sign-in the card started itself; the demo's pretend sign-in ends after 6 s, so these are quick.
  card('05-failed', start + "; return (await window.__login({ state: 'failed', message: 'The download stopped at 61%. Check the connection and try again.' })) + ' | ' + window.__text('.onb [aria-label=Gemini]')", true)
  card('06-cancelled', "return (await window.__login({ state: 'cancelled' })) + ' | ' + window.__text('.onb [aria-label=Gemini]')", true)
  // The progress of a sign-in under way, on an account added without one.
  card('03-downloading', "await window.__add(); return (await window.__login({ state: 'starting', pct: 42 })) + ' | ' + window.__text('.onb [aria-label=Gemini]')")
  card('04-browser', "return (await window.__login({ state: 'waiting', url: 'https://accounts.example.com/sign-in' })) + ' | ' + window.__text('.onb [aria-label=Gemini]')")
  card('07-unsupported', "await window.__clear(); await window.__setup({ gemini: false, geminiCanDownload: false }); return 'unsupported | ' + window.__text('.onb [aria-label=Gemini]')")
  card('08-signed-in', "await window.__setup({ gemini: true }); const b = window.__btn(/Sign in with Google/, '.onb [aria-label=Gemini]'); if (b) b.click(); await window.__sl(7500); return 'after demo sign-in | ' + window.__text('.onb [aria-label=Gemini]')")

  // The main app: Add account, then the sheet of the Gemini account.
  S.push({ js: MAIN, wait: 600 })
  S.push({ js: "await window.__clear(); window.__demoSetup = undefined; window.__S().setModal({ kind: 'add-account' }); await window.__sl(1000); return 'add | ' + window.__text('[role=dialog]')", wait: 500 })
  shot('10-add', null)
  shot('11-add-download', "window.__demoSetup = { gemini: false, geminiCanDownload: true }; window.__S().setModal(null); await window.__sl(300); window.__S().setModal({ kind: 'add-account' }); await window.__sl(1000); return 'add, download | ' + window.__text('[data-gemini]')")
  shot('12-add-downloading', "const b = window.__btn(/Set up Gemini/, '[data-gemini]'); if (b) b.click(); await window.__panel(); return (await window.__login({ state: 'starting', pct: 68 })) + ' | ' + window.__text('[role=dialog]')")
  shot('13-add-unsupported', "await window.__clear(); window.__demoSetup = { gemini: false, geminiCanDownload: false }; window.__S().setModal(null); await window.__sl(300); window.__S().setModal({ kind: 'add-account' }); await window.__sl(1000); return 'add, unsupported | ' + window.__text('[data-gemini]')")
  shot('14-add-signed-out', "await window.__clear(); window.__demoSetup = undefined; const a = await window.ensemble.addAccount({ name: 'Gemini', provider: 'gemini', configDir: null }); await window.__sl(500); window.__ensemble.setState({ statuses: { ...window.__S().statuses, [a.id]: { accountId: a.id, state: 'signed-out', checkedAt: Date.now() } } }); window.__S().setModal(null); await window.__sl(300); window.__S().setModal({ kind: 'add-account' }); await window.__sl(1000); return 'add, signed-out gemini | ' + window.__text('[data-gemini]')")
  shot('15-sheet', "window.__S().setModal(null); await window.__sl(300); const a = window.__gem(); window.__ensemble.setState({ statuses: { ...window.__S().statuses, [a.id]: { accountId: a.id, state: 'ready', email: 'ada@example.com', plan: 'Google AI Pro', models: [{ value: 'gemini-pro', label: 'Gemini Pro', description: 'The model Google offers for this plan', isDefault: true }], checkedAt: Date.now() } } }); window.__S().setModal({ kind: 'account', id: a.id }); await window.__sl(1000); return 'sheet | ' + window.__text('[role=dialog]')")
  shot('16-add-on-team', "window.__S().setModal(null); await window.__sl(300); window.__S().setModal({ kind: 'add-account' }); await window.__sl(1000); return 'add, gemini on the team | ' + window.__text('[data-gemini]')")
  S.push({ js: "window.__S().setModal(null); await window.__clear(); return 'closed'", wait: 200 })
  return S
}

for (const [w, h, first] of [[1440, 900, true], [960, 720, false]]) {
  const file = path.join(out, `steps-${w}.json`)
  fs.writeFileSync(file, JSON.stringify(steps(w, h), null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'Gemini65', '-Script', file, '-Fresh', '-TimeoutSec', '300', ...(first ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8' })
  for (const line of `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/)) if (/\[script|BUILD|error/i.test(line)) console.log(line)
}
console.log(`Screenshots: ${out}`)
