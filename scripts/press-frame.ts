// Every button pressed before the person sees it, in a real window nobody sees (main/preview/press.ts).
//   node_modules/.bin/rolldown scripts/press-frame.ts --platform node --format cjs --file out/test/press-frame.cjs --external electron --external zod
//   node_modules/.bin/electron out/test/press-frame.cjs [--only=case,case]
//   node_modules/.bin/electron out/test/press-frame.cjs --set=<folder of pages> [--key=<answers.json>] [--each] [--json=<file>]
// The first form tries small made-up pages. The second goes over a folder of pages and holds them against a list of
// planted faults, by count alone unless --each is given.
import { app, protocol } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { SITE_PRIVILEGES } from '../src/main/preview'
import { pressAll, type Pressed } from '../src/main/preview/press'
import { findingWords, type Finding } from '../src/shared/look'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-press-'))
app.setPath('userData', path.join(base, 'profile'))
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
protocol.registerSchemesAsPrivileged([SITE_PRIVILEGES])
const arg = (n: string): string | undefined => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3)
let bad = 0
const check = (name: string, ok: unknown, detail = ''): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`) }
const words = (p: Pressed | null): string => (!p ? 'null' : p.found ? p.found.map(findingWords).join('; ') || 'clean' : 'nothing said')

async function cases(): Promise<void> {
  const only = arg('only')?.split(',')
  const work = path.join(base, 'work')
  const view = '<meta name="viewport" content="width=device-width, initial-scale=1">'
  const times: string[] = []
  const at = async (name: string, body: string, want: string | RegExp, more: Record<string, string> = {}, head = view): Promise<void> => {
    if (only && !only.includes(name)) return
    const dir = path.join(work, name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html><head>${head}<title>Page</title></head>\n<body><h1>Plans for a garden</h1><p>Three beds, one path between them.</p>${body}</body></html>`)
    for (const [f, t] of Object.entries(more)) fs.writeFileSync(path.join(dir, f), t)
    const p = await pressAll('page', path.join(dir, 'index.html'), work)
    const w = words(p)
    times.push(`${name} ${p?.ms}`)
    check(`press: ${name}`, typeof want === 'string' ? w === want : want.test(w), `${w} · ${p?.tried} tried`)
  }
  const out = '<p id="out">nothing yet</p>'
  const js = (s: string): string => `<script>${s}</script>`
  const $ = "const $=s=>document.querySelector(s);"
  await at('fine', `<button id="a">Count</button>${out}${js(`${$}let n=0;$('#a').onclick=()=>{$('#out').textContent=++n}`)}`, 'clean')
  await at('dead', `<button id="a">Save</button><button id="b">Export</button>${out}${js(`${$}$('#a').onclick=()=>{$('#out').textContent='saved'}`)}`, 'nothing at all happens with "Export" (#b)')
  await at('dead2', `<button id="a">Save</button><button id="b">Export</button>${out}${js(`${$}$('#a').onclick=()=>{$('#out').textContent='saved '+Math.random()};$('#b').onclick=()=>{const w=null;if(!w)return;$('#out').textContent='x'}`)}`, 'nothing at all happens with "Export" (#b)')
  await at('logs', `<button id="a">Export</button>${js(`${$}$('#a').onclick=()=>{console.log('exporting')}`)}`, 'nothing at all happens with "Export" (#a)')
  await at('delegated', `<button data-do="a">One</button><button data-do="b">Two</button><button data-do="c">Three</button>${out}${js(`${$}addEventListener('click',e=>{const d=e.target.dataset.do;if(d==='a'||d==='b')$('#out').textContent=d+Math.random()})`)}`, 'nothing at all happens with "Three" (body > button)'.replace('body > button', 'button'))
  await at('error', `<button id="a">Add</button>${js(`${$}$('#a').onclick=()=>{adItem()}`)}`, 'script error in index.html:2 ("adItem is not defined") when "Add" is pressed')
  await at('typing', `<label>Amount <input id="a" type="number"></label>${js(`${$}$('#a').oninput=()=>{$('#sum').textContent=1}`)}`, `script error in index.html:2 ("Cannot set properties of null (setting 'textContent')") when "Amount" is used`)
  await at('nowhere', `<nav><a href="#">Garden</a><a href="#beds">Beds</a><a href="#prices">Prices</a><a href="about.html">About</a><a href="team.html">Team</a><a href="https://example.com/x">Friends</a><a href="mailto:a@example.com">Write</a></nav><section id="beds" style="margin-top:1500px">Beds</section><footer><a href="#">Terms</a></footer>`, '"Prices" (a) and "Terms" (a) lead nowhere; "Team" leads to team.html, which is not there'.replaceAll('(a)', '(nav > a)').replace('"Terms" (nav > a)', '"Terms" (footer > a)'), { 'about.html': '<h1>About</h1>' })
  await at('header', `<header><h1>Pocket Kit</h1><a id="more" href="#">Browse more kits</a></header><p>Hello</p>`, '"Browse more kits" (#more) leads nowhere')
  await at('homelink', `<header><a href="#">Pocket Kit</a><p>Hello</p></header>`, 'clean')
  await at('site', `<nav><a href="b.html">Contact</a><a href="#" id="t">Imprint</a></nav>`, 'on b.html: nothing at all happens with "Send" (#s); "Imprint" (#t) leads nowhere', { 'b.html': `<!doctype html>${view}<nav><a href="index.html">Home</a><a href="#" id="t">Imprint</a></nav><h1>Contact</h1><button id="s">Send</button>` })
  await at('router', `<nav><a href="#/a">A</a><a href="#/b">B</a></nav>${out}${js(`${$}addEventListener('hashchange',()=>{$('#out').textContent=location.hash})`)}`, 'clean')
  await at('forms', `<form id="f"><input name="email" type="email" required placeholder="Email"><button>Subscribe</button></form>${js(`${$}$('#f').onsubmit=e=>{e.preventDefault();console.log('sent')}`)}`, 'the form with "Subscribe" gives no answer when it is filled in and sent')
  await at('formold', '<form><input name="email" placeholder="Your name"><button>Join</button></form>', 'the form with "Join" gives no answer when it is filled in and sent')
  await at('formreset', `<form id="f"><input name="n" placeholder="Name" required><button>Send</button></form>${js(`${$}$('#f').onsubmit=e=>{e.preventDefault();e.target.reset()}`)}`, 'the form with "Send" gives no answer when it is filled in and sent')
  await at('formfine', `<form id="f"><input name="n" placeholder="Name"><input type="email" name="m"><label><input type="checkbox" required>I agree</label><select name="s"><option value="">Choose<option>One</select><button>Send</button></form>${out}${js(`${$}$('#f').onsubmit=async e=>{e.preventDefault();if(!e.target.n.value){$('#out').textContent='Please give a name';return}$('#f').querySelector('button').disabled=true;await new Promise(r=>setTimeout(r,700));$('#f').hidden=true;$('#out').textContent='Thank you'}`)}`, 'clean')
  await at('formslow', `<form id="f"><input name="n" placeholder="Name" required><button>Send</button></form>${out}${js(`${$}$('#f').onsubmit=e=>{e.preventDefault();setTimeout(()=>{$('#out').textContent='Thank you'},700)}`)}`, 'clean')
  await at('notdead', `<style>.active{color:#c00}</style><button disabled>Off</button><button id="copy">Copy</button><button id="mute">Sound</button><button id="ask">Ask</button><button id="print" onclick="print()">Print</button><button id="undo">Undo</button><button class="tab active" data-t="a">Tab A</button><button class="tab" data-t="b">Tab B</button><button popovertarget="p">Info</button><div popover id="p">Hello</div><details><summary>More</summary>text</details><label><input type="checkbox">Mail me</label><button id="need">Convert</button><input id="v" placeholder="Value">${out}${js(`${$}const h=[];$('#copy').onclick=()=>navigator.clipboard.writeText('x').catch(()=>{});$('#mute').onclick=()=>{const c=new AudioContext(),o=c.createOscillator();o.connect(c.destination);o.start()};$('#ask').onclick=()=>{if(confirm('Sure?'))console.log(1)};$('#undo').onclick=()=>{if(!h.length)return;$('#out').textContent=h.pop()};document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{if(t.classList.contains('active'))return;document.querySelectorAll('.tab').forEach(x=>x.className='tab');t.className='tab active'});$('#need').onclick=()=>{if(!$('#v').value)return;$('#out').textContent=$('#v').value*2}`)}`, 'clean')
  await at('modal', `<button id="o">Open</button><div class="modal" id="m" style="display:none;position:fixed;inset:20px;background:#fff"><h2>Card</h2><button id="x">Close</button><button id="y">Buy it</button></div>${js(`${$}$('#o').onclick=()=>{$('#m').style.display='block'};$('#x').onclick=()=>{$('#m').style.display='none'}`)}`, 'nothing at all happens with "Buy it" (#y)')
  await at('wide', `<button id="o">Menu</button><div id="m" class="menu" hidden style="width:900px;background:#eee">A menu that is much wider than any phone and says a lot of words in one line without end or rest for the eye.</div>${js(`${$}$('#o').onclick=()=>{$('#m').hidden=!$('#m').hidden}`)}`, /^after a press on "Menu" on a phone it is \d+ px too wide/)
  await at('wideok', `<button id="o">Menu</button><div id="m" class="menu" style="position:fixed;top:0;left:0;bottom:0;width:260px;background:#eee;transform:translateX(-100%);transition:transform .3s">A menu <a href="#x">Item</a></div><p id="x">x</p>${js(`${$}$('#o').onclick=()=>{$('#m').style.transform='none'}`)}`, 'clean')
  await at('unseen', `<style>.drawer{position:fixed;top:0;right:-400px;width:380px;height:100%;background:#eee;transition:right .3s}.drawer.on{right:0}</style><button id="o">Cart</button><aside class="drawer" id="d"><h2>Your cart</h2><p>Two things</p></aside>${js(`${$}$('#o').onclick=()=>{$('#d').classList.add('open')}`)}`, 'after a press on "Cart" what it opens (#d) is not to be seen')
  await at('empty', `<button id="o">Focus</button>${js(`${$}$('#o').onclick=()=>{document.body.style.display='none'}`)}`, 'after a press on "Focus" there is nothing left to see')
  // Drawn with paths alone: where it stands is in roundRect and nowhere else.
  await at('round', `<p>Steer with the arrow keys.</p><button id="s">Start</button><canvas id="c" width="300" height="200"></canvas>${js(`${$}const g=$('#c').getContext('2d');let x=5,y=5,d=[1,0],on=false;const dirs={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};$('#s').onclick=()=>{on=true};addEventListener('keydown',e=>{if(on&&dirs[e.key])d=dirs[e.key]});setInterval(()=>{if(!on)return;x=(x+d[0]+15)%15;y=(y+d[1]+10)%10;g.clearRect(0,0,300,200);g.beginPath();g.roundRect(x*20,y*20,18,18,4);g.fill()},160)`)}`, 'clean')
  const game = (keys: string, start = true): string => `<p>Use the arrow keys to move.</p>${start ? '<button id="s">Start</button>' : ''}<canvas id="c" width="300" height="200"></canvas>${js(`${$}const g=$('#c').getContext('2d');let x=100,y=100,on=${!start},k={};${start ? "$('#s').onclick=()=>{on=true};" : ''}addEventListener('keydown',e=>{k[e.key]=1});addEventListener('keyup',e=>{k[e.key]=0});function loop(){if(on){x+=(k['${keys}Right']|0)*3-(k['${keys}Left']|0)*3;}g.clearRect(0,0,300,200);g.fillRect(x,y,10,10);g.fillRect(Math.random()*300,5,4,4);requestAnimationFrame(loop)}loop()`)}`
  await at('game', game('Arrow'), 'clean')
  await at('gamedead', game(''), 'it says it is used with the arrow keys, and nothing listens to them')
  await at('gameplain', '<p>Press space to jump, or use the arrow keys.</p><div id="b" style="width:100px;height:100px;background:#393"></div>', 'it says it is used with the arrow keys and the space bar, and nothing listens to them')
  await at('web', `<script src="https://cdn.example.invalid/x.js"></script><button>Go</button>`, 'nothing said')
  await at('broken', `<button>Go</button>${js('nothere()')}`, 'nothing said')
  await at('api', `<button id="a">Load</button><button id="b">Dead</button>${out}${js(`${$}$('#a').onclick=()=>fetch('/api/x').then(r=>r.json()).then(j=>{$('#out').textContent=j.a.b})`)}`, 'nothing at all happens with "Dead" (#b)')
  await at('search', `<input type="search" placeholder="Search plants"><select id="s"><option>Newest<option>Oldest</select><select id="u"><option>Kg<option>Lb</select><button id="a">Go</button>${out}${js(`${$}$('#a').onclick=()=>{$('#out').textContent=$('#u').value+Math.random()}`)}`, 'nothing at all happens with "Search plants" (body > input)'.replace('body > input', 'input'))
  await at('ticking', `<p id="t">0</p><button id="a">Dead</button><button id="b">Fine</button>${out}${js(`${$}setInterval(()=>{$('#t').textContent=Date.now()},40);$('#a').onclick=()=>{let a=1};$('#b').onclick=()=>{$('#out').textContent=Math.random()}`)}<button id="c">Deader</button>`, 'nothing at all happens with "Deader" (#c)')
  await at('rolling', `<button id="w">Spin</button><i id="r">o</i>${js(`${$}let v=1,a=0,on=0;const go=()=>{a+=v;v*=.985;$('#r').style.transform='rotate('+a+'deg)';on=v>.01?requestAnimationFrame(go):0};go();$('#w').onclick=()=>{v=1;if(!on)go()}`)}`, 'clean')

  if (!only || only.includes('app')) {
    const got: string[] = []
    const s = http.createServer((q, r) => { got.push(`${q.method} ${q.url}`); r.setHeader('content-type', 'text/html'); if (q.url === '/gone') { r.statusCode = 404; return r.end('no') } r.end(`<!doctype html>${view}<h1>Shop</h1><a href="/gone">Old</a><a href="/logout">Sign out</a><button id="d" onclick="fetch('/delete')">Delete</button><button id="p" onclick="fetch('/x',{method:'POST'})">Add</button><button id="n">Nothing</button>`) })
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    const p = await pressAll('app', `http://127.0.0.1:${(s.address() as AddressInfo).port}/`, work)
    check('press: a running program', words(p) === 'nothing at all happens with "Nothing" (#n); "Old" leads to gone, which is not there', words(p))
    check('press: it is only read, and nothing that deletes is pressed', got.every((g) => g.startsWith('GET')) && !got.some((g) => /delete|logout/.test(g)), [...new Set(got)].join(' | '))
    s.close()
    s.closeAllConnections()
  }
  console.log(`     ms: ${times.join(' · ')}`)
}

interface Key { page: string; faults: { id: string; kind: string; selector: string; label: string; why: string }[]; good: { selector: string; label: string; does: string }[] }

async function set(dir: string): Promise<void> {
  const key: Key[] = arg('key') ? JSON.parse(fs.readFileSync(arg('key')!, 'utf8')) : []
  const each = process.argv.includes('--each')
  const all: Record<string, unknown>[] = []
  let hit = 0, faults = 0, good = 0, wrong = 0
  const times: number[] = []
  const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const only = arg('only')?.split(',')
  for (const name of fs.readdirSync(dir).sort()) {
    const folder = path.join(dir, name)
    if (!fs.statSync(folder).isDirectory() || (only && !only.includes(name))) continue
    let p: Pressed | null
    if (fs.existsSync(path.join(folder, 'server.mjs'))) {
      const port = 20_000 + Math.floor(Math.random() * 20_000)
      const child = spawn(process.env.NODE_EXE || 'node', ['server.mjs'], { cwd: folder, env: { ...process.env, PORT: String(port) }, windowsHide: true })
      for (let i = 0; i < 60; i++) { if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 50)) }
      p = await pressAll('app', `http://127.0.0.1:${port}/`, folder).catch(() => null)
      child.kill()
      const log = path.join(folder, 'pressed.log')
      check(`${name}: nothing that keeps something was called`, !fs.existsSync(log) || !fs.readFileSync(log, 'utf8').trim())
    } else {
      const page = fs.existsSync(path.join(folder, 'index.html')) ? 'index.html' : fs.readdirSync(folder).find((f) => f.endsWith('.html'))
      if (!page) continue
      p = await pressAll('page', path.join(folder, page), folder).catch((e) => { console.log(String(e)); return null })
    }
    times.push(p?.ms || 0)
    const k = key.find((x) => x.page === name)
    const found = p?.found || []
    // Each button, link or box named counts for itself.
    const said = found.flatMap((f: Finding) => (f.spots ? f.spots.map((s) => ({ kind: f.kind, text: s.text, sel: s.selector || '' })) : [{ kind: f.kind, text: f.after || f.text || '', sel: f.selector || '' }]))
    const left = [...said]
    const missed: string[] = []
    for (const f of k?.faults || []) {
      faults++
      const i = left.findIndex((s) => (f.kind === 'dead-keys' && s.kind === 'keys') || (!!norm(s.text) && !!norm(f.label) && (norm(f.label).startsWith(norm(s.text)) || norm(s.text).startsWith(norm(f.label)))) || (!!s.sel && f.selector.split(/[\s>]+/).pop() === s.sel.split(/[\s>]+/).pop()))
      if (i < 0) missed.push(`${f.kind} ${f.label} [${f.selector}] ${f.why}`)
      else { hit++; left.splice(i, 1) }
    }
    good += k?.good.length || 0
    wrong += left.length
    all.push({ page: name, ms: p?.ms, tried: p?.tried, said: words(p), missed: missed.length, over: left.length })
    console.log(`${name}  ${p?.ms} ms  ${p?.tried} tried  ${k ? `${(k.faults.length || 0) - missed.length}/${k.faults.length} found  ${left.length} too many` : ''}${p && !p.found ? '  nothing said' : ''}`)
    if (each) { console.log(`     ${words(p)}`); for (const m of missed) console.log(`     MISSED ${m}`); for (const l of left) if (k) console.log(`     TOO MANY ${l.kind} ${l.text}`) }
  }
  console.log(`\nfound ${hit} of ${faults} · too many ${wrong} of ${good} good controls · slowest ${Math.max(...times)} ms · middle ${times.sort((a, b) => a - b)[times.length >> 1]} ms`)
  if (arg('json')) fs.writeFileSync(arg('json')!, JSON.stringify(all, null, 1))
}

void app.whenReady().then(() => (arg('set') ? set(path.resolve(arg('set')!)) : cases())).catch((e) => { bad++; console.log('FAIL', e) }).finally(() => {
  console.log(bad ? `\n${bad} failed` : '\nall well')
  app.exit(bad ? 1 : 0)
})
app.on('window-all-closed', () => undefined)
