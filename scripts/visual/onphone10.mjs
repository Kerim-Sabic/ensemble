// "On my phone" in the app itself: the demo with a made-up page, real presses, and a second browser as the phone, over
// the address this computer has in its own network. Listens there for the seconds it runs.
//   SHOTS=<folder> node scripts/visual/onphone10.mjs [folder with a build]
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { openDemo, runChecks, wait } from './demo-page.mjs'
import { phone as startPhone } from '../atphone/hold.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const shots = path.resolve(process.env.SHOTS || '.shots/onphone10')
// What the panel says on a computer Windows has not asked yet. On this one the rule is there already.
process.env.ENSEMBLE_PHONE_WALL = 'asks public'
const demo = await openDemo({ app: process.argv[2] || '.', theme: 'light', shots, seconds: 110 })
const { js, cdp, click, shot, dir } = demo
const must = (ok, what) => { if (!ok) throw Error(what) }
const until = async (what, code, ms = 8_000) => { const end = Date.now() + ms; for (;;) { const v = await js(`const v = (${code}); return v instanceof Node ? true : v`); if (v) return v; if (Date.now() > end) throw Error(`Never: ${what}`); await wait(40) } }
const press = async (sel) => { const r = await until(sel, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); const r = e?.getBoundingClientRect(); return r?.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })()`); await click(r.x, r.y) }
const word = (t) => js(`[...document.querySelectorAll('[role=dialog] button, [data-phone-line] button, [role=menuitem]')].find((b) => b.innerText.trim() === ${JSON.stringify(t)}).click()`)
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
const theme = (t) => js(`await window.ensemble.updateSettings({ theme: ${JSON.stringify(t)} }); await sl(350)`)
const listens = (port, host) => new Promise((done) => { const s = net.connect({ host, port }); s.on('connect', () => { s.destroy(); done(true) }); s.on('error', () => done(false)) })

const site = path.join(dir, 'kitchen')
const css = 'body{margin:0;font:17px/1.55 Georgia,serif;color:#2a2118;background:#f7f1e6}img{display:block;width:100%;height:240px;object-fit:cover}main{max-width:620px;margin:auto;padding:28px 24px 48px}h1{font-size:40px;line-height:1.05;margin:0 0 6px;letter-spacing:-.02em}p{margin:0 0 22px;color:#6d5d49}li{display:flex;justify-content:space-between;padding:13px 0;border-top:1px solid #dccfb8}ul{list-style:none;margin:0;padding:0}b{font-weight:600}'
const sea = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300" preserveAspectRatio="xMidYMid slice"><rect width="800" height="300" fill="#e9b872"/><circle cx="560" cy="150" r="70" fill="#f7e3b5"/><path d="M0 190q100-24 200 0t200 0 200 0 200 0V300H0z" fill="#2f6f73"/><path d="M0 232q100-20 200 0t200 0 200 0 200 0V300H0z" fill="#1f4f55"/></svg>'
const page = (soup, cost) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Harbour kitchen</title><link rel="stylesheet" href="css/menu.css"></head><body><img src="img/sea.svg" alt=""><main><h1>Harbour kitchen</h1><p>Lunch, Tuesday to Sunday</p><ul><li><b>${soup}</b><span>${cost}</span></li><li><b>Grilled mackerel</b><span>14.00</span></li><li><b>Potatoes in salt</b><span>5.50</span></li><li><b>Quince tart</b><span>6.00</span></li></ul></main></body></html>`
fs.mkdirSync(path.join(site, 'css'), { recursive: true })
fs.mkdirSync(path.join(site, 'img'))
fs.writeFileSync(path.join(site, 'css/menu.css'), css)
fs.writeFileSync(path.join(site, 'img/sea.svg'), sea)
fs.writeFileSync(path.join(site, 'menu.html'), page('Leek soup', '7.50'))
const chatWith = async (title, id, kind, name, more) => {
  const chat = await js(`return (await window.ensemble.createChat({ cwd: ${JSON.stringify(site)}, title: ${JSON.stringify(title)} })).id`)
  const kept = path.join(dir, 'data/chats', chat, 'result')
  fs.mkdirSync(kept, { recursive: true })
  fs.writeFileSync(path.join(kept, 'shown.json'), JSON.stringify({ shown: [{ id, chatId: chat, kind, title: name, at: Date.now(), by: 'Ada', from: 'shown', version: 1, ...more }] }))
  return chat
}
const desk = await chatWith('Bookings', 'desk', 'app', 'Booking desk', { url: 'http://localhost:4' })
const chat = await chatWith('Harbour kitchen', 'menu', 'page', 'Lunch menu', { path: 'menu.html', full: path.join(site, 'menu.html') })
const phone = await startPhone(root, path.join(dir, 'phone'))
await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
await size(1440, 900)
await js(`await S().openChat(${JSON.stringify(chat)}); S().setView('result'); await sl(1200)`)
let on, at

await runChecks('On my phone', { ...demo, close: async () => { await phone.close(); await demo.close() } }, [
  ['one small button over the result; nothing is open before it is pressed', async () => {
    await until('the page', `!!document.querySelector('[data-rv-phone]') && !!document.querySelector('iframe')`)
    must(!(await js('return await window.ensemble.phoneNow()')), 'nothing is on')
    await shot('app-1-button')
    await press('[data-rv-phone]')
    await until('what will happen', `document.querySelector('[data-phone-panel=before] [data-phone-wall=asks]')`)
    must(!(await js('return await window.ensemble.phoneNow()')), 'and reading about it opens nothing')
    await wait(350)
    await shot('app-2-before')
    await theme('dark'); await shot('app-2-before-dark'); await theme('light')
  }],
  ['the code, and the phone opens it', async () => {
    await press('[data-phone-open]')
    await until('the code', `document.querySelector('[data-phone-panel=on] svg[role=img]')`)
    on = await js('return await window.ensemble.phoneNow()')
    at = new URL(on.url)
    must(/^\d+\.\d+\.\d+\.\d+$/.test(at.hostname) && at.hostname !== '127.0.0.1', 'over the network, not inside')
    must(!(await listens(at.port, '127.0.0.1')), 'at this one address only')
    await wait(300)
    await shot('app-3-code')
    const a = await phone.do('open', { url: on.url, ready: "document.images[0]?.complete&&document.images[0].naturalWidth>0&&getComputedStyle(document.body).backgroundColor==='rgb(247, 241, 230)'&&document.body.innerText.includes('Leek soup')" })
    must(a.ms !== null && a.ms < 3000, `open in ${a.ms} ms`)
    console.log(`    open on the phone in ${a.ms} ms`)
    await until('the window says so', `document.querySelector('[data-phone-seen="1"]')?.innerText.includes('One phone has it open')`)
    await phone.do('shot', { file: path.join(shots, 'app-phone-1.png') })
    await shot('app-4-open')
    await theme('dark'); await shot('app-4-open-dark'); await theme('light')
  }],
  ['a change by the team is there by itself', async () => {
    await word('Done')
    fs.writeFileSync(path.join(site, 'menu.html'), page('Pumpkin soup', '8.00'))
    const b = await phone.do('seen', { js: "document.body.innerText.includes('Pumpkin soup')", since: Date.now() })
    must(b.ms !== null && b.ms < 2000, `seen in ${b.ms} ms`)
    console.log(`    a change is seen in ${b.ms} ms`)
    await wait(500)
    await phone.do('shot', { file: path.join(shots, 'app-phone-2.png') })
    await until('one line stays', `document.querySelector('[data-phone-line]')?.innerText.includes('One phone has it open')`)
    await shot('app-5-line')
    await size(900, 640); await theme('dark'); await wait(300); await shot('app-5-line-small-dark')
    await js(`S().setView('memory'); await sl(500)`)
    must(await js(`return !!document.querySelector('[data-phone-stop]')`), 'the line is over every page of the app')
    await js(`S().setView('result'); await sl(500)`)
    await theme('light'); await size(1440, 900)
  }],
  ['Stop: the phone hears it, nothing listens', async () => {
    await press('[data-phone-stop]')
    await until('the line goes', `!document.querySelector('[data-phone-line]')`)
    await wait(600)
    must(!(await listens(at.port, at.hostname)), 'nothing listens')
    await phone.do('shot', { file: path.join(shots, 'app-phone-3-stopped.png') })
  }],
  ['when no phone comes, it says why that may be', async () => {
    await press('[data-rv-phone]')
    await js('window.__now = Date.now; Date.now = () => window.__now() + 61_000')
    await press('[data-phone-open]')
    await until('why', `document.querySelector('[data-phone-late]')`)
    await js('Date.now = window.__now')
    await wait(300)
    await shot('app-6-late')
    await size(900, 560); await wait(200); await shot('app-6-late-small'); await size(1440, 900)
    await word('Stop')
    await until('it is off', '!(await window.ensemble.phoneNow())')
    await js(`document.querySelector('[role=dialog] [aria-label=Close]').click(); await sl(400)`)
  }],
  ['a program on this computer: not yet, said calmly', async () => {
    const said = await js(`return await window.ensemble.phoneBefore(${JSON.stringify(desk)}, 'desk')`)
    must(said.can === false && said.why === 'program', 'it says so')
    const no = await js(`return await window.ensemble.phoneOn(${JSON.stringify(desk)}, 'desk')`)
    must(no.error && !(await js('return await window.ensemble.phoneNow()')), 'and nothing opens')
    await js(`await S().openChat(${JSON.stringify(desk)}); S().setView('result'); await sl(900)
      document.querySelector('[data-rv-more]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); await sl(300)`)
    await word('On my phone')
    await until('the words', `document.querySelector('[data-phone-panel=cannot]')`)
    await wait(350)
    await shot('app-7-program')
  }],
])
