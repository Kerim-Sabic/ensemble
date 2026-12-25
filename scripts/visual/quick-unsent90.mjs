// The quick bar in the demo: words that were not sent keep their chat and come back after the bar's page is gone, only
// what was sent leaves the box, and "Tell me when it is done" says how it ended. No model process.
//   node scripts/visual/quick-unsent90.mjs [folder of a finished build]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'QuickUnsent90'
const dir = path.resolve('.shots', name)
const built = process.argv[2]
fs.mkdirSync(dir, { recursive: true })
if (built) {
  fs.rmSync(path.join(dir, 'out'), { recursive: true, force: true })
  fs.cpSync(path.resolve(built), path.join(dir, 'out'), { recursive: true })
}

// What every step in the bar can use. A page that was made anew has none of it, so it is said each time.
const tools = `
const sl = ms => new Promise(r => setTimeout(r, ms));
const st = () => window.__ensemble.getState();
const box = () => document.querySelector('textarea');
const edit = async t => { box().focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), t); box().dispatchEvent(new Event('input', { bubbles: true })); await sl(15) };
const enter = async () => { box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await sl(15) };
const said = () => Object.entries(st().items).filter(([k]) => k.startsWith(st().chatId + ':')).flatMap(([, l]) => l).filter(i => i.kind === 'user').map(i => i.text);
const until = async (f, what) => { for (let i = 0; i < 160; i++) { if (f()) return; await sl(50) } throw Error('Waited in vain for ' + what) };
const working = () => Object.values(st().agents).some(a => a.chatId === st().chatId && a.phase !== 'idle' && a.phase !== 'error');
const expect = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw Error(what + ': ' + JSON.stringify(got)) };
// The two minutes after which an unused bar starts anew pass in a moment.
if (!window.__real) { window.__real = window.setTimeout; window.setTimeout = (f, ms, ...a) => window.__real(f, ms === 120000 ? 60 : ms, ...a) }
`
const main = (js) => ({ js: `const sl = ms => new Promise(r => setTimeout(r, ms)); ${js}` })
const bar = (js, shot) => ({ quick: true, js: tools + js, ...(shot ? { wait: 200, shot } : {}) })
const open = main(`await window.ensemble.quickOpen(); await sl(700)`)

const steps = [
  { size: [1380, 900], theme: 'light', wait: 1500 },
  main(`for (let i = 0; i < 80 && !window.__ensemble?.getState().ready; i++) await sl(100); if (!window.__ensemble.getState().env.demo) throw Error('Demo only'); await sl(800);
    for (let i = 0, quiet = 0; i < 40 && quiet < 4; i++) { const b = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /^(Continue|Start using Ensemble|Get started|Start with an empty chat|Skip)$/.test(b.textContent.trim())); if (b) { b.click(); quiet = 0 } else quiet++; await sl(250) }`),
  open,
  bar(`expect(box().value, '', 'a new bar');
    await edit('What does API mean?'); await enter(); await edit('x');
    await until(() => said().length === 1, 'the message');
    expect([said()[0], box().value], ['What does API mean?', 'x'], 'typed right after Enter');
    localStorage.setItem('test.chat', st().chatId);
    return 'PASS only what was sent leaves the box'`),
  bar(`await until(() => !working(), 'the answer');
    await edit('And what about RE'); const chat = st().chatId;
    void window.ensemble.quickHide(); await sl(500);
    expect([st().chatId, box().value], [chat, 'And what about RE'], 'put away for two minutes');
    return 'PASS unsent words keep their chat'`),
  open,
  bar(`expect([st().chatId, box().value], [localStorage.getItem('test.chat'), 'And what about RE'], 'opened again');
    window.__same = true; void window.ensemble.quickHide(); await sl(200); setTimeout(() => window.close(), 50); return 'the page ends'`),
  { wait: 900 },
  open,
  bar(`expect(!!window.__same, false, 'a page of its own'); expect([st().chatId, box().value], [localStorage.getItem('test.chat'), 'And what about RE'], 'a new page');
    return 'PASS unsent words come back with their chat'`, 'back-light.png'),
  bar(`await edit(box().value + 'ST?'); await enter();
    await until(() => said().length === 2, 'the follow-up');
    expect([said()[1], st().chatId], ['And what about REST?', localStorage.getItem('test.chat')], 'sent where it belongs');
    await until(() => !localStorage.getItem('ensemble.quick.unsent'), 'the kept words to be cleared'); expect(box().value, '', 'nothing left over');
    return 'PASS sent in the chat it was written for'`),
  bar(`await until(() => !working(), 'the answer');
    void window.ensemble.quickHide(); await sl(500);
    expect(st().chatId, null, 'an empty box starts anew');
    return 'PASS an empty box starts anew'`),
  open,
  // A message that does not go is put back in front of what was typed since.
  bar(`const send = st().send; window.__ensemble.setState({ send: async () => { await sl(200); return false } });
    await edit('Where is the price list?'); await enter(); await sl(60); await edit('Quickly'); await sl(500); window.__ensemble.setState({ send });
    expect(box().value, 'Where is the price list?\\nQuickly', 'put back');
    window.__ensemble.setState({ send: async () => false }); await edit('Where is the price list?'); await enter(); await sl(200); window.__ensemble.setState({ send });
    expect(box().value, 'Where is the price list?', 'refused at once');
    await edit(''); return 'PASS a message that did not go is back'`),
  // Told how it ended. With the app's own notices on, the app says it itself and the bar stays quiet.
  main(`await window.ensemble.updateSettings({ notifications: false, handover: false })`),
  bar(`await edit('Build a pricing page with a checkout and tests'); await enter();
    await until(() => said().length === 1 && working(), 'the work'); const chat = st().chatId;
    await window.ensemble.quickTell(chat); await sl(300); await window.ensemble.stop(chat); return 'stopped'`),
  { wait: 4200 },
  open,
  bar(`window.__ensemble.setState({ chatId: null }); await edit('What does SQL mean?'); await enter();
    await until(() => said().length === 1, 'the message'); await window.ensemble.quickTell(st().chatId); return 'asked'`),
  { wait: 7000 },
  open,
  bar(`window.__ensemble.setState({ chatId: null }); await edit('Please simulate a limit'); await enter();
    await until(() => said().length === 1, 'the message'); await window.ensemble.quickTell(st().chatId); return 'asked again'`),
  { wait: 4500 },
]
const file = path.join(dir, 'steps.json')
fs.writeFileSync(file, JSON.stringify(steps))
const output = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Fresh', '-Speed', '3', '-TimeoutSec', '150', ...(built ? ['-NoBuild'] : [])], { encoding: 'utf8', windowsHide: true })
console.log(output)
assert.doesNotMatch(output, /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i)
assert.equal((output.match(/PASS /g) || []).length, 6)
assert.deepEqual(output.match(/quick bar tells: .*/g), ['quick bar tells: Stopped before it was done. Click to see how far it came.', 'quick bar tells: Done. Click to see it.', 'quick bar tells: Stopped with a problem. Click to see what happened.'])
console.log('Passed 6 interactions and 3 notices')
