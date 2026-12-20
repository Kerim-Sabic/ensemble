// Settings › Your browser in the demo team, in each state of the connection, light and dark, 1440 and 960 wide.
// The demo's Brave driver answers the window calls; states it does not reach by itself (never paired, paired but
// closed, out of date) are shown by setting the window's own copy of the status. Invented names only.
//   node scripts/visual/yourbrowser.mjs        pictures go to .shots/YourBrowser<time>/
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'YourBrowser' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)

const setup = `
for (let i=0;i<8;i++){ const b=[...document.querySelectorAll('button')].find(b=>/^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim())); if(!b) break; b.click(); await new Promise(r=>setTimeout(r,900)); }
{ const e = [...document.querySelectorAll('button')].find(b => /^Start with an empty chat$/.test(b.textContent.trim())); if (e) { e.click(); await new Promise(r=>setTimeout(r,1200)); } }
window.sl = (ms) => new Promise(r => setTimeout(r, ms));
window.S = () => window.__ensemble.getState();
window.ok = (t, m) => { if (!t) throw Error(m + ' | ' + (card()?.innerText || document.body.innerText.slice(-600)).replace(/\\s+/g, ' ')) };
window.card = () => document.querySelector('[data-brave-state]');
window.base = { port: 47118, tabs: 0, agentTabs: 0, folder: 'C:\\\\Users\\\\ada\\\\AppData\\\\Roaming\\\\Ensemble\\\\data\\\\brave-extension' };
window.setBrave = (s) => window.__ensemble.setState({ brave: { ...base, extensionVersion: ${JSON.stringify(JSON.parse(readFileSync('extension/manifest.json', 'utf8')).version)}, ...s } });
window.show = async () => {
  const el = document.getElementById('settings-your-browser') || card();
  const row = [...document.querySelectorAll('.srow')].find(r => /Let the team use your browser/.test(r.innerText));
  (row || el).scrollIntoView({ block: 'start' });
  // The section tabs stay pinned at the top of Settings: leave room so the row shows under them.
  let sc = (row || el).parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  if (sc) sc.scrollTop -= 96;
  await sl(350);
};
window.fits = (label) => {
  const c = card(); ok(c, label + ': no card');
  const r = c.getBoundingClientRect(); ok(r.width > 300 && c.scrollWidth <= c.clientWidth + 1, label + ': the card spills sideways');
  for (const el of c.querySelectorAll('*')) if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'visible' && getComputedStyle(el).textOverflow !== 'ellipsis' && !el.closest('.truncate')) throw Error(label + ': text spills: ' + el.innerText.slice(0, 60));
};
S().setModal({ kind: 'settings' });
await sl(900);
await window.ensemble.updateSettings({ yourBrowser: 'ask' }); await sl(250);
await show();
ok(card(), 'no Your browser card in Settings');
return 'ready | ' + card().getAttribute('data-brave-state') + ' | ' + card().innerText.replace(/\\s+/g, ' ').slice(0, 300);`

const state = (label, js, test) => `
${js}
await sl(400);
await show();
fits(${JSON.stringify(label)});
ok(${test}, ${JSON.stringify(label + ': wrong state')});
return ${JSON.stringify(label)} + ' | ' + card().innerText.replace(/\\s+/g, ' ').slice(0, 260);`

const waiting = state('waiting', `setBrave({ state: 'waiting' })`, `card().dataset.braveState === 'waiting' && /Show the folder/.test(card().innerText) && /brave:\\/\\/extensions/.test(card().innerText) && /Get a pairing code/.test(card().innerText)`)
const code = `
const getCode = [...card().querySelectorAll('button')].find(b => /Get a pairing code/.test(b.innerText));
getCode.scrollIntoView({block:'end'});
getCode.focus();
getCode.click();
for (let i = 0; i < 30 && !card().querySelector('[data-brave-code]'); i++) await sl(100);
await sl(300);
const panel = card().querySelector('[data-brave-code]');
const copy = panel?.querySelector('button');
ok(panel && copy, 'code or Copy missing');
for (const el of [panel, copy]) {
  const r = el.getBoundingClientRect();
  ok([r.top+2,r.bottom-2].every(y => el.contains(document.elementFromPoint(r.x+r.width/2, y))), 'code or Copy is clipped');
}
ok(document.activeElement === copy, 'keyboard focus lost when the pairing code appeared');
fits('code');
ok(/K7M2 QX4D/.test(card().innerText) && /Expires in \\d+:\\d\\d/.test(card().innerText), 'code: no code or countdown');
return 'code | ' + card().querySelector('[data-brave-code]').innerText.replace(/\\s+/g, ' ');`
const paired = state('paired', `setBrave({ state: 'paired' })`, `/Open Brave to connect/.test(card().innerText) && /Forget this browser/.test(card().innerText)`)
const connected = state('connected', `setBrave({ state: 'connected', browser: 'Brave 158', tabs: 7, agentTabs: 2 })`, `/Brave 158/.test(card().innerText) && /Disconnect/.test(card().innerText) && /tabs opened by agents/.test(card().innerText)`)
const stopped = state('stopped', `setBrave({ state: 'connected', browser: 'Brave 158', tabs: 5, agentTabs: 1, error: 'The person pressed Stop in the Ensemble extension.' })`, `card().dataset.braveState === 'stopped' && /Agents are stopped in Brave/.test(card().innerText) && /Stopped in Brave/.test(card().innerText) && /Ask first will prompt again/.test(card().innerText) && /Full access skips/.test(card().innerText)`)
const stoppedSetting = (value, expected) => state('stopped ' + value, `
await window.ensemble.updateSettings({ yourBrowser: '${value}' }); await sl(250);
setBrave({ state: 'connected', browser: 'Chrome 145', tabs: 5, agentTabs: 1, error: 'The person pressed Stop in the Ensemble extension.' })`,
  `card().dataset.braveState === 'stopped' && /Stopped in Chrome/.test(card().innerText) && /tab opened by agents/.test(card().innerText) && card().innerText.includes(${JSON.stringify(expected)}) && !/Ask first will prompt again/.test(card().innerText)`)
const testRun = state('test run', `setBrave({ state: 'off', port: 0, folder: '' })`, `/cannot be connected in this run/.test(card().innerText)`)
const outdated = state('outdated', `setBrave({ state: 'connected', browser: 'Brave 158', extensionVersion: '0.9.0', outdated: true, tabs: 4, agentTabs: 0 })`, `card().dataset.braveState === 'outdated' && /needs a reload/.test(card().innerText)`)
const off = state('setting off', `await window.ensemble.updateSettings({ yourBrowser: 'off' }); await sl(250); setBrave({ state: 'connected', browser: 'Brave 158', tabs: 3, agentTabs: 0 })`, `/will not use your browser while this is off/.test(card().innerText)`)
const unavailable = state('unavailable', `await window.ensemble.updateSettings({ yourBrowser: 'ask' }); await sl(250); setBrave({ state: 'off', error: 'Another program is using the ports Ensemble needs (47118 to 47121). Close it, or restart this computer, then restart Ensemble.' })`, `/Not available/.test(card().innerText)`)

const shots = (tag) => [
  { theme: 'light', wait: 400, shot: `${tag}-1440-light.png` },
  { theme: 'dark', wait: 500, shot: `${tag}-1440-dark.png` },
  { size: [960, 720], wait: 500, js: tag === 'code' ? 'fits("960"); return "960 fits"' : 'await show(); fits("960"); return "960 fits"', shot: `${tag}-960-dark.png` },
  { theme: 'light', wait: 500, shot: `${tag}-960-light.png` },
  { size: [1440, 900], wait: 400, js: 'await show(); return "1440"' },
]

const steps = [
  { size: [1440, 900], theme: 'light', wait: 2200 },
  { js: setup, wait: 500 },
  // Exercise the first upgraded session with a demo status, never the installed profile.
  { js: `S().setModal(null); await sl(350);
    window.__ensemble.setState({env:{...S().env,upgraded:true}, update:null});
    setBrave({state:'waiting'}); await sl(250);
    ok(document.querySelector('[data-browser-invite]'), 'upgrade invite missing');
    return 'upgrade invitation'`, shot: 'invite-1440-light.png' },
  { js: `document.querySelector('[data-browser-invite] button').click(); await sl(500);
    ok(document.querySelector('[data-browser-setup]'), 'no direct setup');
    setBrave({state:'waiting'}); await sl(200);
    ok(card().querySelector('[aria-label="Copy folder path"]'), 'folder copy missing');
    fits('direct setup'); return 'direct setup'`, shot: 'setup-1440-light.png' },
  { size:[960,720], theme:'dark', wait:450, js:`
    Array.from(card().querySelectorAll('button')).find(b=>b.innerText==='Chrome').click(); await sl(250);
    ok(card().innerText.includes('chrome://extensions'), 'wrong browser address');
    fits('setup chrome'); return 'chrome steps'`, shot:'setup-960-dark.png' },
  { js:code, wait:250, shot:'setup-code-960-dark.png' },
  { js:`setBrave({state:'connected',browser:'Chrome 145'}); await sl(300);
    ok(!document.querySelector('[data-browser-invite]') && !document.querySelector('[data-brave-code]'),'setup not retired');
    ok(document.querySelector('[data-browser-setup]').innerText.includes('ready for the next message'),'no team status');
    return 'connected team'`, shot:'setup-connected-960-dark.png' },
  { js:`S().setModal(null); await sl(400); setBrave({state:'waiting'}); await sl(250);
    document.querySelector('[aria-label="Dismiss browser setup"]').click(); await sl(150);
    ok(!document.querySelector('[data-browser-invite]'), 'dismiss failed');
    S().setModal({kind:'connectors'}); await sl(700);
    ok(document.querySelector('[data-browser-entry]'), 'no permanent entry');
    return 'connector'`, shot:'connectors-960-dark.png' },
  { size:[1440,900],theme:'light',js:`document.querySelector('[data-browser-entry]').click();await sl(450);
    ok(document.querySelector('[data-browser-setup]'),'connector did not open setup');
    S().setModal({kind:'settings'}); await sl(700); await show();return 'settings'` },
  { js: waiting, wait: 300 }, ...shots('waiting'),
  { js: state('chrome', `[...card().querySelectorAll('button')].find(b => b.textContent.trim() === 'Chrome').click()`, `card().innerText.includes('chrome://extensions') && !card().innerText.includes('brave://extensions')`), wait: 300 }, ...shots('chrome'),
  { size: [960, 690], theme: 'dark', wait: 500 },
  { js: code, wait: 300, shot: 'code-settings-960-dark.png' },
  { size: [1440, 900], wait: 500 }, ...shots('code'),
  { js: state('chrome reconnect', `setBrave({ state: 'paired', browser: 'Chrome 145' })`, `card().innerText.includes('Open Chrome to connect')`) },
  { js: paired, wait: 300 }, ...shots('paired'),
  { js: connected, wait: 300 }, ...shots('connected'),
  { js: stopped, wait: 300 }, ...shots('stopped'),
  { js: stoppedSetting('on', 'With Always selected'), wait: 300 }, ...shots('stopped-always'),
  { js: stoppedSetting('off', 'turn on browser access'), wait: 300 }, ...shots('stopped-off'),
  { js: "await window.ensemble.updateSettings({ yourBrowser: 'ask' }); return 'Ask first restored'" },
  { js: outdated, wait: 300 }, ...shots('outdated'),
  { js: off, wait: 300 }, ...shots('off'),
  { js: unavailable, wait: 300 }, ...shots('unavailable'),
  { js: testRun, wait: 300 }, ...shots('testrun'),
]

const script = resolve(dir, 'check.json')
writeFileSync(script, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-TimeoutSec', '240', '-Fresh'], { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || steps.some((s) => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
