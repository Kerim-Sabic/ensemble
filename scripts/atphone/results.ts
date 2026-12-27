// "On my phone": the proof, written down before anything of it was built. Twenty made-up results of the kinds the team
// makes. Each says when it is really there on the phone (`ready`, asked in the phone's own page: styles, scripts and
// data included, not only the first words) and what the team then changes (`change`, `seen`).
// Wanted: every one ready in under 3 s, every change seen in under 2 s without a touch.
import fs from 'node:fs'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'

export interface Made {
  name: string
  /** The file that is on show, in the chat's folder. */
  file: string
  files: Record<string, string | Buffer>
  ready: string
  change: Record<string, string | Buffer>
  seen: string
  /** Something to do in it first, as a finger would: the next page, a button. */
  then?: string
}

/** A plain picture, w by h, of one colour. */
export function png(w: number, h: number, [r, g, b]: number[]): Buffer {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])])
  const part = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data])
    const len = Buffer.alloc(4), sum = Buffer.alloc(4)
    len.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), part('IEND', Buffer.alloc(0))])
}
/** A short tone. */
export function wav(seconds: number, hz: number): Buffer {
  const n = Math.round(8000 * seconds), b = Buffer.alloc(44 + n)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40)
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(60 * Math.sin((i / 8000) * hz * 2 * Math.PI))
  return b
}
/** One page with one line on it. */
export function pdf(line: string): Buffer {
  const text = `BT /F1 24 Tf 60 700 Td (${line}) Tj ET`
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${text.length}>>stream\n${text}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  let out = '%PDF-1.4\n'
  const at = parts.map((p, i) => { const was = out.length; out += `${i + 1} 0 obj${p}endobj\n`; return was })
  const xref = out.length
  return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
}

const page = (title: string, head: string, body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${head}</head><body>${body}</body></html>`
const look = 'body{margin:0;padding:24px;font:17px/1.5 system-ui;color:#1c2430;background:#f6f3ec}h1{font-size:32px;line-height:1.15;margin:0 0 12px}'
const says = (t: string): string => `document.body.innerText.includes(${JSON.stringify(t)})`
const drawn = "[...document.images].length>0&&[...document.images].every(i=>i.complete&&i.naturalWidth>0)"
const styled = "getComputedStyle(document.body).backgroundColor==='rgb(246, 243, 236)'"
const svg = (c: string, t: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="${c}"/><text x="20" y="100" font-size="28" font-family="sans-serif" fill="#fff">${t}</text></svg>`
const all = (...x: string[]): string => x.map((s) => `(${s})`).join('&&')

/** Two films of a second, 64 and 160 wide. */
const film = [
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJmEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggJQ7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuNS4xMDFXQYxMYXZmNjIuNS4xMDFEiYhAj0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WI4SB97cjDUrGcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgUC6gSSagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYyLjUuMTAxc3PWY8CLY8WI4SB97cjDUrFnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjE1LjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1QKfngQCjwoEAAICQAwCdASpAACQAAEcIhYWIhYSIAgICdaoD+AP6Agc7eeLPMx5eAP776P//6ffZgzjn/0/B/+tgNkAU3/WgAKOWgQDIANEBAAEQEAAYABhYL/QACIwAAKOWgQGQANEBAAEQEAAYABhYL/QACIwAAKOWgQJYANEBAAEQEAAYABhYL/QACIwAAKOWgQMgANEBAAEQEAAYABhYL/QACIwAABxTu2uRu4+zgQC3iveBAfGCAaPwgQM=',
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAKCEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggJs7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuNS4xMDFXQYxMYXZmNjIuNS4xMDFEiYhAj0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIYRke804UjnicgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgaC6gVqagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYyLjUuMTAxc3PWY8CLY8WIYRke804UjnhnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjE1LjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1QMPngQCj1oEAAIDwBQCdASqgAFoAAEcIhYWIhYSIAgICdaoD+AIGmhPghqqTXcQ6qk13EOqpNdxDqqTXcQ6qk13EGAD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo5iBAMgAEQIAARAQABgAGFgv9AAIgIEAAACjmIEBkAARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQJYABECAAEQEAAYABhYL/QACICBAAAAo5iBAyAAEQIAARAQABgAGFgv9AAIgIEAAAAcU7trkbuPs4EAt4r3gQHxggGj8IED',
].map((x) => Buffer.from(x, 'base64'))

export function twenty(): Made[] {
  const long = (n: number): string => Array.from({ length: n }, (_, i) => `function part${i}(x){return x*${i}+Math.sin(x/${i + 1})}`).join('\n')
  return [
    { name: 'one page, all in itself', file: 'menu.html', files: { 'menu.html': page('Menu', `<style>${look}</style>`, '<h1>Harbour kitchen</h1><p>Soup of the day: leek</p>') }, ready: all(says('leek'), styled), change: { 'menu.html': page('Menu', `<style>${look}</style>`, '<h1>Harbour kitchen</h1><p>Soup of the day: pumpkin</p>') }, seen: says('pumpkin') },
    { name: 'a page with its style and script', file: 'shop/index.html', files: { 'shop/index.html': page('Shop', '<link rel="stylesheet" href="style.css">', '<h1>Tea shop</h1><p id="n"></p><script src="app.js"></script>'), 'shop/style.css': look, 'shop/app.js': 'document.getElementById("n").textContent="12 teas"' }, ready: all(says('12 teas'), styled), change: { 'shop/style.css': look.replace('#f6f3ec', '#102030') }, seen: "getComputedStyle(document.body).backgroundColor==='rgb(16, 32, 48)'" },
    { name: 'a page with pictures', file: 'boats/index.html', files: { 'boats/index.html': page('Boats', `<style>${look}img{width:100%}</style>`, '<h1>Two boats</h1><img src="img/red.png" alt=""><img src="img/blue boat.png" alt="">'), 'boats/img/red.png': png(320, 180, [190, 50, 40]), 'boats/img/blue boat.png': png(320, 180, [40, 80, 190]) }, ready: drawn, change: { 'boats/img/red.png': png(200, 100, [20, 150, 90]) }, seen: "[...document.images].some(i=>i.complete&&i.naturalWidth===200)" },
    { name: 'addresses from the top (/assets/…)', file: 'built/index.html', files: { 'built/index.html': page('Built', '<link rel="stylesheet" href="/assets/site.css"><script type="module" src="/assets/main.js"></script>', '<h1>Built page</h1><p id="n"></p>'), 'built/assets/site.css': look, 'built/assets/main.js': 'document.getElementById("n").textContent="module ran"' }, ready: all(says('module ran'), styled), change: { 'built/assets/main.js': 'document.getElementById("n").textContent="module ran again"' }, seen: says('ran again') },
    { name: 'a page deeper than its style (../css)', file: 'guide/pages/start.html', files: { 'guide/pages/start.html': page('Guide', '<link rel="stylesheet" href="../css/a.css">', '<h1>Start here</h1><img src="../img/map.svg" alt="">'), 'guide/css/a.css': look, 'guide/img/map.svg': svg('#2f6f5e', 'Map') }, ready: all(styled, drawn), change: { 'guide/pages/start.html': page('Guide', '<link rel="stylesheet" href="../css/a.css">', '<h1>Start over there</h1><img src="../img/map.svg" alt="">') }, seen: says('over there') },
    { name: 'two pages, the second by a link', file: 'site/index.html', files: { 'site/index.html': page('Home', '<link rel="stylesheet" href="a.css">', '<h1>Home</h1><a href="about.html">About us</a>'), 'site/about.html': page('About', '<link rel="stylesheet" href="a.css">', '<h1>Founded in spring</h1>'), 'site/a.css': look }, ready: all(styled, says('Founded in spring')), then: "document.querySelector('a[href]').click()", change: { 'site/about.html': page('About', '<link rel="stylesheet" href="a.css">', '<h1>Founded in autumn</h1>') }, seen: says('Founded in autumn') },
    { name: 'a small tool that keeps what was typed', file: 'tools/split.html', files: { 'tools/split.html': page('Split', `<style>${look}</style>`, '<h1>Split the bill</h1><input id="a" value="90"><output id="o"></output><script>const f=()=>{localStorage.sum=a.value;o.textContent=(a.value/3)+" each"};a.oninput=f;f()</script>') }, ready: all(says('30 each'), "localStorage.sum==='90'"), change: { 'tools/split.html': page('Split', `<style>${look}</style>`, '<h1>Split the bill</h1><input id="a"><output id="o"></output><script>a.value=localStorage.sum;o.textContent=(a.value/2)+" for two"</script>') }, seen: says('45 for two') },
    { name: 'scripts that call each other', file: 'mod/index.html', files: { 'mod/index.html': page('Modules', `<style>${look}</style>`, '<h1 id="h"></h1><script type="module" src="./js/main.js"></script>'), 'mod/js/main.js': 'import {name} from "./lib/name.js"; const late=await import("./late.js"); document.getElementById("h").textContent=name+" "+late.word', 'mod/js/lib/name.js': 'export const name="Ferry"', 'mod/js/late.js': 'export const word="times"' }, ready: says('Ferry times'), change: { 'mod/js/lib/name.js': 'export const name="Train"' }, seen: says('Train times') },
    { name: 'a page that reads its data', file: 'dash/index.html', files: { 'dash/index.html': page('Numbers', `<style>${look}</style>`, '<h1>Visitors</h1><p id="n"></p><script>fetch("data/week.json").then(r=>r.json()).then(d=>n.textContent=d.sum+" this week")</script>'), 'dash/data/week.json': '{"sum":418}' }, ready: says('418 this week'), change: { 'dash/data/week.json': '{"sum":655}' }, seen: says('655 this week') },
    { name: 'a table out of a csv', file: 'table/index.html', files: { 'table/index.html': page('Stock', `<style>${look}</style>`, '<table id="t"></table><script src="t.js"></script>'), 'table/t.js': 'const from="stock.csv";fetch(from).then(r=>r.text()).then(x=>{t.innerHTML=x.trim().split("\\n").map(l=>"<tr><td>"+l.split(",").join("</td><td>")+"</td></tr>").join("")})', 'table/stock.csv': 'rope,14\nbuoy,3\n' }, ready: says('buoy'), change: { 'table/stock.csv': 'rope,14\nanchor,2\n' }, seen: says('anchor') },
    { name: 'pictures by number, named in a script', file: 'show/index.html', files: { 'show/index.html': page('Show', `<style>${look}img{width:48%}</style>`, '<h1>Six views</h1><div id="d"></div><script>for(let i=1;i<=6;i++){const m=new Image();m.src=`views/v${i}.svg`;d.append(m)}</script>'), ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`show/views/v${i}.svg`, svg('#345', `View ${i}`)])) }, ready: all(drawn, 'document.images.length===6'), change: { 'show/views/v3.svg': svg('#a33', 'New').replace('width="320"', 'width="100"') }, seen: '[...document.images].some(i=>i.complete&&i.naturalWidth===100)' },
    { name: 'pictures named in a style', file: 'hero/index.html', files: { 'hero/index.html': page('Hero', '<link rel="stylesheet" href="css/hero.css">', '<h1>Open sea</h1>'), 'hero/css/hero.css': `${look}body{background-image:url(../bg/sea.png)}`, 'hero/bg/sea.png': png(64, 64, [90, 140, 170]) }, ready: all(styled, "performance.getEntriesByType('resource').some(e=>/sea\\.png/.test(e.name)&&e.decodedBodySize>0)"), change: { 'hero/css/hero.css': `${look}h1{letter-spacing:5px}` }, seen: "getComputedStyle(document.querySelector('h1')).letterSpacing==='5px'" },
    { name: 'a game with a long script', file: 'game/index.html', files: { 'game/index.html': page('Game', `<style>${look}canvas{width:100%}</style>`, '<h1>Catch</h1><canvas id="c" width="300" height="200"></canvas><script src="game.js"></script>'), 'game/game.js': `${long(20_000)}\nconst g=document.getElementById("c").getContext("2d");g.fillStyle="#c33";g.fillRect(0,0,50,50);window.points=part7(3)` }, ready: all('window.points>21', "document.getElementById('c').getContext('2d').getImageData(5,5,1,1).data[0]===204"), change: { 'game/index.html': page('Game', `<style>${look}canvas{width:100%}</style>`, '<h1>Catch, level 2</h1><canvas id="c" width="300" height="200"></canvas><script src="game.js"></script>') }, seen: all(says('level 2'), 'window.points>21') },
    { name: 'a page that wants the web', file: 'wants/index.html', files: { 'wants/index.html': page('Wants', `<style>${look}</style><link rel="stylesheet" href="https://fonts.example.invalid/a.css">`, '<h1>Without the web</h1><p id="n">asking</p><script>fetch("https://api.example.invalid/x").then(()=>n.textContent="it got out",()=>n.textContent="kept in")</script>') }, ready: all(says('kept in'), styled), change: { 'wants/index.html': page('Wants', `<style>${look}</style>`, '<h1>Needs nothing now</h1>') }, seen: says('Needs nothing') },
    { name: 'a picture', file: 'made/poster.png', files: { 'made/poster.png': png(600, 800, [200, 120, 40]) }, ready: all(drawn, 'document.images[0].naturalWidth===600'), change: { 'made/poster.png': png(500, 500, [40, 120, 200]) }, seen: 'document.images[0].complete&&document.images[0].naturalWidth===500' },
    { name: 'a drawing', file: 'made/logo.svg', files: { 'made/logo.svg': svg('#5a3fa0', 'Logo') }, ready: drawn, change: { 'made/logo.svg': svg('#111', 'Logo two').replace('width="320"', 'width="400"') }, seen: 'document.images[0].complete&&document.images[0].naturalWidth===400' },
    { name: 'a film', file: 'made/clip.webm', files: { 'made/clip.webm': film[0] }, ready: "document.querySelector('video')?.readyState>=2", change: { 'made/clip.webm': film[1] }, seen: "document.querySelector('video')?.readyState>=1&&document.querySelector('video').videoWidth===160" },
    { name: 'a sound', file: 'made/tone.wav', files: { 'made/tone.wav': wav(2, 440) }, ready: "Math.round(document.querySelector('audio')?.duration)===2", change: { 'made/tone.wav': wav(4, 330) }, seen: "Math.round(document.querySelector('audio')?.duration)===4" },
    { name: 'a paper (PDF)', file: 'made/offer.pdf', files: { 'made/offer.pdf': pdf('Offer 1') }, ready: "!!document.querySelector('a[data-open]')&&fetch(document.querySelector('a[data-open]').href).then(r=>r.text()).then(t=>t.includes('(Offer 1)'))", change: { 'made/offer.pdf': pdf('Offer 2') }, seen: "fetch(document.querySelector('a[data-open]').href).then(r=>r.text()).then(t=>t.includes('(Offer 2)'))&&performance.getEntriesByType('navigation')[0].type==='reload'" },
    { name: 'a text', file: 'made/report.md', files: { 'made/report.md': '# Ferries\n\nThree lines sail all year.\n' }, ready: says('Three lines sail'), change: { 'made/report.md': '# Ferries\n\nFour lines sail all year.\n' }, seen: says('Four lines sail') },
  ]
}

export function put(root: string, files: Record<string, string | Buffer>): void {
  for (const [name, data] of Object.entries(files)) {
    const f = path.join(root, name)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, data)
  }
}
