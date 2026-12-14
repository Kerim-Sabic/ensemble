// Social & ads in the Connectors window, in the demo team (no real account, no sign-in, no real service).
// It saves connections (offline, into the demo's own data folder) and looks at them; it never clicks a sign-in
// button, and never tests a connection, because both would reach the real Buffer or Meta servers.
//   node scripts/visual/social65.mjs        screenshots go to .shots/Social<time>/
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Social' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)

const setup = `
for (let i=0;i<8;i++){ const b=[...document.querySelectorAll('button')].find(b=>/^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim())); if(!b) break; b.click(); await new Promise(r=>setTimeout(r,900)); }
{ const e = [...document.querySelectorAll('button')].find(b => /^Start with an empty chat$/.test(b.textContent.trim())); if (e) { e.click(); await new Promise(r=>setTimeout(r,1200)); } }
window.__sl = (ms) => new Promise(r => setTimeout(r, ms));
window.__S = () => window.__ensemble.getState();
window.__dlg = () => document.querySelector('[role=dialog]');
window.__full = () => (window.__dlg()?.innerText || '').replace(/\\s+/g, ' ');
window.__text = () => window.__full().slice(0, 600);
window.__set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
window.__field = () => __dlg().querySelector('input[aria-label="Name of this connection"]');
Object.assign(window, { full: window.__full, text: window.__text, dlg: window.__dlg, sl: window.__sl });
window.ok = (t, m) => { if (!t) throw Error(m + ' | ' + window.__full().slice(0, 900)) };
window.btn = (re, root) => [...(root || window.__dlg()).querySelectorAll('button')].find(b => re.test((b.innerText || b.getAttribute('aria-label') || '').trim()));
window.fits = () => { const d = window.__dlg(); const r = d.getBoundingClientRect(); ok(r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1, 'dialog overflows the window'); for (const el of d.querySelectorAll('*')) { if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && el.children.length === 0 && el.clientWidth > 0) throw Error('text spills: ' + (el.innerText || '').slice(0, 60)) } };
const s = window.__S();
const extra = ['Studio', 'Video', 'Harbor Audio', 'Northwind Ops'].map((n, i) => ({ ...s.accounts[i % s.accounts.length], id: 'soc-' + i, name: n, enabled: true, spawned: undefined }));
window.__ensemble.setState({ accounts: [...s.accounts, ...extra] });
await window.__sl(300);
window.__S().setModal({ kind: 'connectors' });
await window.__sl(1200);
ok(window.__dlg(), 'no connectors window');
ok(/Social & ads/.test(window.__full()), 'no Social & ads area');
return 'ready | ' + window.__text();`

const openBuffer = `
btn(/^Buffer\\b.*Connect/s)?.click();
await __sl(500);
ok(/Name/.test(__full()) && /Read only/.test(__full()), 'no setup form');
fits();
return 'form | ' + __text();`

const fillAndSave = `
const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
set(__dlg().querySelector('input[aria-label="Name of this connection"]'), 'Buffer · Northwind');
await __sl(250);
btn(/^Asks before changes$/)?.click();
await __sl(300);
return 'filled | ' + __text();`

const save = `
btn(/^Save connection$/)?.click();
await __sl(300);
// widening is not asked for a new connection, but letting agents propose changes on a saved one is
for (let i = 0; i < 30 && !/Not signed in/.test(__full()); i++) await __sl(150);
ok(/Not signed in/.test(__full()), 'not saved');
ok(btn(/Sign in with your browser/), 'no sign-in button after saving');
fits();
return 'saved, not signed in | ' + __text();`

const backToList = `
btn(/^(Done|Cancel)$/)?.click();
await __sl(500);
btn(/All connectors/, document)?.click();
await __sl(500);
ok(/Buffer · Northwind/.test(__full()) && /(Read only|Asks before changes)/.test(__full()) && /Not signed in/.test(__full()), 'row missing');
return 'list | ' + __text();`

const addMeta = `
btn(/^Meta Ads\\b.*Connect/s)?.click();
await __sl(500);
const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
set(__dlg().querySelector('input[aria-label="Name of this connection"]'), 'Meta Ads · Harbor Audio');
await __sl(250);
fits();
return 'meta form | ' + __text();`

const saveMetaAndSearch = `
btn(/^Save connection$/)?.click();
for (let i = 0; i < 30 && !/Not signed in/.test(__full()); i++) await __sl(150);
btn(/^(Done|Cancel)$/)?.click();
await __sl(400);
btn(/All connectors/, document)?.click();
await __sl(500);
const i = __dlg().querySelector('input[aria-label^="Search connectors"]');
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'instagram');
i.dispatchEvent(new Event('input', { bubbles: true }));
await __sl(500);
ok(/Instagram via Buffer/.test(__full()) && /Instagram ads via Meta Ads/.test(__full()), 'network hint missing');
return 'search | ' + __text();`

const another = `
const i = __dlg().querySelector('input[aria-label^="Search connectors"]');
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '');
i.dispatchEvent(new Event('input', { bubbles: true }));
await __sl(300);
btn(/^Buffer\\b.*(Add another|Connect)/s)?.click();
await __sl(500);
ok(/Name/.test(__full()) && __dlg().querySelector('input[aria-label="Name of this connection"]').value === '', 'second connection should ask for its own name');
fits();
return 'another | ' + __text();`

const edit = `
btn(/^(Cancel|Done)$/)?.click();
await __sl(300);
btn(/All connectors/, document)?.click();
await __sl(400);
__dlg().querySelector('button[aria-label="Edit Buffer · Northwind"]')?.click();
await __sl(500);
ok(/(Read only|Asks before changes)/.test(__full()) && /Remove/.test(__full()) && /Buffer · Northwind/.test(__dlg().querySelector('input').value + __full()), 'edit lost its settings');
ok(!__dlg().querySelector('input[placeholder^="https://"]'), 'address must not be editable');
fits();
return 'edit | ' + __text();`

const steps = [
  { size: [1440, 900], theme: 'light', wait: 2200 },
  { js: setup, wait: 400 },
  { theme: 'light', wait: 600, shot: 'list-1440-light.png' },
  { theme: 'dark', wait: 600, shot: 'list-1440-dark.png' },
  { theme: 'light', size: [760, 640], wait: 600, shot: 'list-760-light.png' },
  { size: [1440, 900], wait: 400 },
  { js: openBuffer, wait: 400, shot: 'form-1440-light.png' },
  { theme: 'dark', wait: 600, shot: 'form-1440-dark.png' },
  { theme: 'light', wait: 300 },
  { js: fillAndSave, wait: 300, shot: 'filled-1440-light.png' },
  { js: save, wait: 400, shot: 'saved-1440-light.png' },
  { theme: 'dark', wait: 600, shot: 'saved-1440-dark.png' },
  { size: [760, 640], wait: 500, shot: 'saved-760-dark.png' },
  { size: [1440, 900], theme: 'light', wait: 400 },
  { js: backToList, wait: 400, shot: 'connected-1440-light.png' },
  { js: addMeta, wait: 400, shot: 'meta-1440-light.png' },
  { js: saveMetaAndSearch, wait: 400, shot: 'search-1440-light.png' },
  { theme: 'dark', wait: 600, shot: 'search-1440-dark.png' },
  { theme: 'light', size: [760, 640], wait: 500, shot: 'search-760-light.png' },
  { size: [1440, 900], wait: 300 },
  { js: another, wait: 400, shot: 'another-1440-light.png' },
  { js: edit, wait: 400, shot: 'edit-1440-light.png' },
  { theme: 'dark', wait: 500, shot: 'edit-1440-dark.png' },
]


// --mock: the sign-in path with answers made up in the window (no real call). It needs a temporary one-line change in
// src/renderer/src/lib/util.ts that lets window.__override replace api calls; that change is never committed.
const mockSetup = `
window.__m = { signedIn: {}, access: {}, pending: null };
const real = window.ensemble;
const TOOLS = ['list_channels', 'get_channel', 'create_idea', 'create_post', 'schedule_post', 'list_posts', 'get_analytics'];
const merge = (c) => ({ ...c, socialAccess: __m.access[c.id] ?? c.socialAccess, ...(__m.signedIn[c.id] ? { signedIn: true, test: { ok: true, tools: TOOLS, at: Date.now() } } : {}) });
window.__override = {
  connectors: async () => (await real.connectors()).map(merge),
  connectorSave: async (input) => { const c = await real.connectorSave(input); if (input.socialAccess) __m.access[c.id] = input.socialAccess; return merge(c); },
  connectorSignIn: (id) => new Promise((res, rej) => { __m.pending = { res: () => { __m.signedIn[id] = true; res({ ok: true, tools: TOOLS, at: Date.now() }); }, rej }; }),
  connectorCancelSignIn: async () => { __m.pending?.rej(new Error('Sign-in cancelled.')); __m.pending = null; },
  connectorSignOut: async (id) => { delete __m.signedIn[id]; },
  connectorTest: async () => ({ ok: true, tools: TOOLS, at: Date.now() }),
};
return 'mock installed';`
const mockSave = `
__set(__field(), 'Buffer · Northwind');
btn(/^Asks before changes$/)?.click();
await __sl(300);
btn(/^Save connection$/)?.click();
for (let i = 0; i < 30 && !/Not signed in/.test(__full()); i++) await __sl(150);
ok(/Saved\. Now sign in/.test(__full()), 'save note missing (access should have stuck in the mock)');
ok(!/Save changes/.test(__full()), 'still dirty after save');
return 'saved | ' + __text();`
const mockPending = `
btn(/Sign in with your browser/)?.click();
await __sl(400);
ok(/Finish in your browser/.test(__full()) && btn(/^Cancel$/), 'no pending state');
fits();
return 'pending | ' + __text();`
const mockCancel = `
btn(/^Cancel$/)?.click();
await __sl(500);
ok(/Sign-in cancelled/.test(__full()) && btn(/Sign in with your browser/), 'cancel did not return to sign-in');
return 'cancelled | ' + __text();`
const mockSignedIn = `
btn(/Sign in with your browser/)?.click();
await __sl(300);
__m.pending.res();
for (let i = 0; i < 30 && !/Signed in · 7 tools/.test(__full()); i++) await __sl(150);
ok(/Signed in · 7 tools/.test(__full()) && /social_call/.test(__full()) && /create_post/.test(__full()), 'signed-in state or tool list missing');
ok(btn(/Sign out/) && btn(/Sign in again/) && btn(/Try it/), 'missing signed-in buttons');
fits();
return 'signed in | ' + __text();`
const mockList = `
btn(/^(Done|Cancel)$/)?.click();
await __sl(300);
btn(/All connectors/, document)?.click();
await __sl(500);
ok(/Signed in · 7 tools/.test(__full()) && /Asks before changes/.test(__full()) && /1 connected/.test(__full()), 'connected row wrong');
return 'list | ' + __text();`
const mockToggle = `
const t = __dlg().querySelector('[aria-label="Use Buffer · Northwind"]'); ok(t, 'no toggle'); t.click();
await __sl(600); t.click(); await __sl(600);
ok(/Asks before changes/.test(__full()) && /Signed in · 7 tools/.test(__full()), 'a toggle lost the access setting or the sign-in');
return 'toggle kept | ' + __text();`
const mockWiden = `
__dlg().querySelector('button[aria-label="Edit Buffer · Northwind"]')?.click();
await __sl(500);
btn(/^Read only$/)?.click();
await __sl(200);
btn(/^Save changes$/)?.click();
await __sl(500);
ok(!/Agents will be able to propose/.test(__full()), 'lowering access must not ask');
btn(/^Asks before changes$/)?.click();
await __sl(200);
btn(/^Save changes$/)?.click();
await __sl(400);
ok(/Agents will be able to propose changes/.test(__full()) && /Confirm and save/.test(__full()), 'raising access must ask once');
fits();
return 'confirm | ' + __text();`
const mockSteps = [
  { size: [1440, 900], theme: 'light', wait: 2200 },
  { js: setup, wait: 300 }, { js: mockSetup, wait: 100 },
  { js: openBuffer, wait: 300 },
  { js: mockSave, wait: 300, shot: 'mock-saved-1440-light.png' },
  { js: mockPending, wait: 300, shot: 'mock-pending-1440-light.png' },
  { js: mockCancel, wait: 300, shot: 'mock-cancelled-1440-light.png' },
  { js: mockSignedIn, wait: 400, shot: 'mock-signedin-1440-light.png' },
  { theme: 'dark', wait: 600, shot: 'mock-signedin-1440-dark.png' },
  { size: [760, 640], wait: 500, shot: 'mock-signedin-760-dark.png' },
  { size: [1440, 900], theme: 'light', wait: 300 },
  { js: mockList, wait: 400, shot: 'mock-list-1440-light.png' },
  { js: mockToggle, wait: 300 },
  { js: mockWiden, wait: 300, shot: 'mock-confirm-1440-light.png' },
  { theme: 'dark', wait: 500, shot: 'mock-confirm-1440-dark.png' },
]
if (process.argv.includes('--mock')) { steps.length = 0; steps.push(...mockSteps) }

const script = resolve(dir, 'check.json')
writeFileSync(script, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-TimeoutSec', '150'], { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || steps.some((s) => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
