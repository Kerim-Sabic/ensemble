// Social & ads in the Connectors window, in the demo team (no real account, no sign-in, no real service).
// Add --review to exercise the integrated, offline sign-in and review flow; --card for the pending Buffer review card.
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
btn(/^Ask before changes$/)?.click();
await __sl(300);
return 'filled | ' + __text();`

const save = `
btn(/^Save connection$/)?.click();
await __sl(300);
// widening is not asked for a new connection, but letting agents propose changes on a saved one is
for (let i = 0; i < 30 && !/Not signed in/.test(__full()); i++) await __sl(150);
ok(/Not signed in/.test(__full()), 'not saved');
ok(btn(/Simulate sign-in/), 'no sign-in button after saving');
fits();
return 'saved, not signed in | ' + __text();`

const backToList = `
btn(/^(Done|Cancel)$/)?.click();
await __sl(500);
btn(/All connectors/, document)?.click();
await __sl(500);
ok(/Buffer · Northwind/.test(__full()) && /(Read only|Ask before changes)/.test(__full()) && /Not signed in/.test(__full()), 'row missing');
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
ok(/(Read only|Ask before changes)/.test(__full()) && /Remove/.test(__full()) && /Buffer · Northwind/.test(__dlg().querySelector('input').value + __full()), 'edit lost its settings');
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


// --review runs against the actual demo IPC, connector store, tool broker,
// permission card and scripted agent. No mocked renderer or production tokens.
const signIn = `
ok(__S().env.demo, 'only run the isolated demo');
btn(/^Simulate sign-in$/).click();
for(let n=0;n<30 && !btn(/^Sign out$/);n++) await sl(100);
fits();
ok(/Demo connected/.test(full()) && btn(/Copy prompt/) && btn(/Sign out/), 'connection or prompt unavailable');
return 'Simulated connector ready';`

const back = `
btn(/^Done$/).click();
await sl(400);
ok(/Social & ads/.test(full()), 'no return to list');
return 'Back to connectors';`

const read = `
ok(__S().env.demo, 'demo only');
window.__until = async (why, test) => {for (let i=0; i<100; i++){ if(test())return; await sl(120) } throw Error(why+' | '+document.body.innerText.slice(-950));};
__S().setModal(null);
await sl(350);
await __S().send('List my Meta ad accounts');
await __until('read-only list missing',()=>document.body.innerText.includes('Studio example'));
ok(!document.querySelector('[data-social-review]'),'read required approval');
return 'The simulated ad account was read without a change';`

const enable = `
__S().setModal({kind:'connectors'});
await sl(700);
__dlg().querySelector('[aria-label="Edit Meta Ads · Harbor Audio"]').click();
await sl(350);
btn(/^Ask before changes$/).click();
await sl(120);
btn(/^Save changes$/).click();
await sl(200);
ok(btn(/^Confirm and save$/),'missing access confirmation');
fits();
return 'Access increase requires confirmation';`

const review = `
btn(/^Confirm and save$/).click();
await sl(480);
ok(full().includes('Preview a Meta ad'),'no review prompt');
__S().setModal(null);
await sl(450);
window.card = () => document.querySelector('[data-social-review]');
window.cardFits=()=>{const rect=card().getBoundingClientRect(); ok(rect.left>=0 && rect.right<=innerWidth+1 && card().scrollWidth<=card().clientWidth+1,'review card spills horizontally');};
await __S().send('Preview a Meta ad');
await __until('no ad approval',card);
await sl(350);
cardFits();
ok(/Simulation/.test(card().innerText) && /PAUSED/.test(card().innerText) && /ads-demo/.test(card().innerText),'missing exact ad account or status');
ok(btn(/^Approve demo$/,card()).disabled,'ad approval starts enabled');
return 'Campaign preview locked until spend acknowledgement';`

const expanded = `
card().querySelector('summary').click();
await sl(250);
ok(card().querySelector('pre').innerText.includes('OUTCOME_AWARENESS'),'missing exact request');
card().querySelector('input[type=checkbox]').click();
await sl(150);
ok(!btn(/^Approve demo$/,card()).disabled,'could not acknowledge');
cardFits();
return 'Exact ad request available';`
const approve = `
btn(/^Approve demo$/,card()).click();
await __until('ad approval missing',()=>document.querySelector('[data-social-result=simulation]'));
await __until('missing final message',()=>document.body.innerText.includes('No post, campaign or payment was made.'));
return 'Confirmed, demo receipt only';`
const buffer = `
await __S().send('Preview a Buffer post');
await __until('no Buffer approval',card);
await sl(350);
cardFits();
ok(/photo-demo/.test(card().innerText) && /studio doors/.test(card().innerText),'no channel or post');
return 'Post and channel visible';`
const decline = `
btn(/^Decline$/,card()).click();
await __until('decline missing',()=>document.querySelector('[data-social-result=denied]'));
ok(!card(),'still waiting after decline');
return 'Declined. No post dispatched.';`
if (process.argv.includes('--review')) {
  steps.length = 0
  steps.push(
    { size: [1440, 900], theme: 'light', wait: 2200 },
    { js: setup, wait: 400, shot: 'review-connect-light.png' },
    { js: openBuffer }, { js: fillAndSave }, { js: save },
    { js: signIn, wait: 400, shot: 'review-ready-light.png' },
    { js: back }, { js: addMeta },
    { js: save }, { js: signIn, wait: 450, shot: 'review-readonly-light.png' },
    { js: read, wait: 500, shot: 'review-read-light.png' },
    { js: enable, wait: 450, shot: 'review-widen-light.png' },
    { size: [960,720], theme:'dark', wait: 550 },
    { js: review, wait:500, shot: 'review-ads-dark.png' },
    { size: [1440,900], theme:'light', wait: 500 },
    { js: expanded, wait: 400, shot: 'review-exact-light.png' },
    { js: approve, wait: 500, shot: 'review-approved-light.png' },
    { js: buffer, wait: 350, shot: 'review-buffer-light.png' },
    { size:[960,720], theme:'dark', wait:500, shot:'review-buffer-dark.png' },
    { js: decline, wait: 700, shot: 'review-declined-dark.png' },
  )
}

// --card: the pending Buffer review card in the chat, in the demo team. The scripted agent asks to add a post to the
// queue (photo-demo, invented). The "share now" and "long post" pictures show that same waiting request with its
// mode or text changed in the window only, so the card can be looked at; nothing is approved, and it is declined.
const cardStart = `
ok(__S().env.demo, 'demo only');
window.__until = async (why, test) => { for (let i = 0; i < 100; i++) { if (test()) return; await sl(120) } throw Error(why + ' | ' + document.body.innerText.slice(-950)) };
window.card = () => document.querySelector('[data-social-review]');
window.cardText = () => (card()?.innerText || '').replace(/\\s+/g, ' ');
window.inView = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth + 1 };
window.cardOk = (label) => {
  const c = card(); ok(c, 'no review card');
  const rows = c.querySelector('[data-social-rows]'); const text = c.querySelector('[data-social-text]');
  ok(rows && text && (rows.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING), label + ': rows are not above the post text');
  ok(/Channel ID\\s*photo-demo/.test(rows.innerText.replace(/\\s+/g, ' ')) && /Publishing/.test(rows.innerText), label + ': channel or publishing row missing');
  ok(getComputedStyle(rows).overflowY === 'visible' && rows.scrollHeight <= rows.clientHeight + 1, label + ': the rows can scroll away');
  const box = c.querySelector('input[type=checkbox]'); const go = btn(/^Approve demo$/, c);
  ok(box && !box.checked && go && go.disabled, label + ': approve is not locked behind the tick box');
  const head = c.querySelector('h3');
  ok(inView(head) && inView(rows) && inView(box) && inView(go), label + ': title, rows, tick box or Approve are out of view without scrolling');
  const bar = document.elementFromPoint(head.getBoundingClientRect().left + 4, head.getBoundingClientRect().top + 4);
  ok(bar && c.contains(bar), label + ': the card title is covered by something above it');
  const r = c.getBoundingClientRect(); ok(r.left >= 0 && r.right <= innerWidth + 1 && c.scrollWidth <= c.clientWidth + 1, label + ': the card spills sideways');
};
window.reshape = (title, change) => {
  let n = 0;
  const items = Object.fromEntries(Object.entries(__S().items).map(([k, list]) => [k, list.map((it) => {
    if (it.kind !== 'permission' || !it.social || it.status !== 'pending') return it;
    n++;
    return { ...it, title, social: { ...it.social, payload: JSON.stringify(change(JSON.parse(it.social.payload))) } };
  })]));
  ok(n === 1, 'expected one waiting review, found ' + n);
  window.__ensemble.setState({ items });
};
__S().setModal(null);
await sl(400);
await __S().send('Preview a Buffer post');
await __until('no Buffer review', card);
await sl(400);
window.firstPayload = __S().items[Object.keys(__S().items).find((k) => __S().items[k].some((it) => it.social && it.status === 'pending'))].find((it) => it.social && it.status === 'pending').social.payload;
cardOk('queue');
ok(/Add to queue/.test(cardText()) && /joins the channel’s Buffer queue and is published automatically/.test(cardText()) && /Simulation, no live changes/.test(cardText()), 'queue notice missing');
ok(/understand Buffer will publish this automatically/.test(cardText()), 'queue acknowledgement missing');
return 'queue card | ' + cardText().slice(0, 500);`
const cardCheck = (label) => `cardOk(${JSON.stringify(label)}); return ${JSON.stringify(label)} + ' fits: rows first, tick box and Approve in view';`
const cardNow = `
reshape('Publish now', (p) => ({ ...p, mode: 'shareNow' }));
await sl(400);
cardOk('share now');
ok(/Share now/.test(cardText()) && /publishes this to the channel right away/.test(cardText()) && /Simulation, no live changes/.test(cardText()), 'share-now notice missing');
ok(/I checked the channel and want to publish now/.test(cardText()), 'share-now acknowledgement missing');
return 'share-now card | ' + cardText().slice(0, 500);`
const cardLong = `
reshape('Add to the publishing queue', () => ({ ...JSON.parse(firstPayload), text: Array.from({ length: 30 }, (_, i) => 'Line ' + (i + 1) + ': the studio doors are open on Saturday, come and see how we make our prints.').join('\\n') }));
await sl(400);
cardOk('long post');
const t = card().querySelector('[data-social-text]');
ok(t.scrollHeight > t.clientHeight + 20, 'the long post should scroll inside its own box');
return 'long-post card | rows stay in view, the text scrolls in its own box (' + t.clientHeight + ' of ' + t.scrollHeight + ' px)';`
const cardDecline = `
btn(/^Decline$/, card()).click();
await __until('decline missing', () => document.querySelector('[data-social-result=denied]'));
ok(!card(), 'still waiting after decline');
return 'Declined. Nothing was approved or sent.';`
if (process.argv.includes('--card')) {
  steps.length = 0
  steps.push(
    { size: [1440, 900], theme: 'light', wait: 2200 },
    { js: setup, wait: 400 },
    { js: openBuffer }, { js: fillAndSave }, { js: save }, { js: signIn, wait: 300 },
    { js: cardStart, wait: 500, shot: 'card-queue-1440-light.png' },
    { theme: 'dark', wait: 600 }, { js: cardCheck('queue 1440 dark'), shot: 'card-queue-1440-dark.png' },
    { size: [960, 720], wait: 600 }, { js: cardCheck('queue 960 dark'), shot: 'card-queue-960-dark.png' },
    { theme: 'light', wait: 600 }, { js: cardCheck('queue 960 light'), shot: 'card-queue-960-light.png' },
    { size: [1440, 900], wait: 600 },
    { js: cardNow, wait: 400, shot: 'card-sharenow-1440-light.png' },
    { theme: 'dark', wait: 600 }, { js: cardCheck('share now 1440 dark'), shot: 'card-sharenow-1440-dark.png' },
    { size: [960, 720], wait: 600 }, { js: cardCheck('share now 960 dark'), shot: 'card-sharenow-960-dark.png' },
    { theme: 'light', wait: 600 }, { js: cardCheck('share now 960 light'), shot: 'card-sharenow-960-light.png' },
    { js: cardLong, wait: 400, shot: 'card-long-960-light.png' },
    { theme: 'dark', wait: 600 }, { js: cardCheck('long post 960 dark'), shot: 'card-long-960-dark.png' },
    { size: [1440, 900], theme: 'light', wait: 600 },
    { js: cardDecline, wait: 600, shot: 'card-declined-1440-light.png' },
  )
}

const script = resolve(dir, 'check.json')
writeFileSync(script, JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-TimeoutSec', '240', '-Speed', '6', '-Fresh'], { encoding: 'utf8' })
console.log(out)
if (/\[script error|\[unhandled|BUILD FAILED|TIMED OUT/i.test(out) || !out.includes(steps.at(-1).shot)) throw Error('Visual checks did not finish cleanly')
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || steps.some((s) => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
