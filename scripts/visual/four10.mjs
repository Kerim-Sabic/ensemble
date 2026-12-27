// Run: node scripts/visual/four10.mjs
//      scripts/shoot-own.ps1 -Name four10 -Script .shots/four10/visual-steps.json -Fresh -Speed 0.3 -TimeoutSec 240
// Walks docs/four-places.md in the demo. Every place, page, tab and key of before is opened the way it was opened then, from
// somewhere else, and what the list names has to stand in the window. Every old command is typed. Then every setting is
// looked for in the search by its own name and by one thing people call it, and its row has to be in sight. The last lines
// say what was walked and what did not open. Demo mode only: the scripted team, nothing sent anywhere.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const dir = path.join(root, '.shots/four10')
fs.mkdirSync(dir, { recursive: true })
const bundle = await rolldown({ input: path.join(root, 'src/renderer/src/components/settings/list.ts'), logLevel: 'silent' })
await bundle.write({ file: path.join(dir, 'list.mjs'), format: 'esm' })
const pages = await rolldown({ input: path.join(root, 'src/renderer/src/components/settings/pages.ts'), logLevel: 'silent' })
await pages.write({ file: path.join(dir, 'pages.mjs'), format: 'esm' })
const { SETTINGS } = await import(`file:///${path.join(dir, 'list.mjs').replace(/\\/g, '/')}`)
const { settingsAt } = await import(`file:///${path.join(dir, 'pages.mjs').replace(/\\/g, '/')}`)
const words = JSON.parse(fs.readFileSync(path.join(root, 'scripts/checks/four10-words.json'), 'utf8'))

const lines = fs.readFileSync(path.join(root, 'docs/four-places.md'), 'utf8').split('\n')
  .filter((l) => l.startsWith('|') && !/^\|\s*(Was here|-+)/.test(l))
  .map((l) => {
    const [was, now, way, on] = l.split('|').slice(1, -1).map((x) => x.trim().replace(/^`(.*)`$/, '$1'))
    const at = way.indexOf(':')
    return { was, now, way: way.slice(0, at), arg: way.slice(at + 1), on }
  })

const prelude = `
const S = () => window.__ensemble.getState()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const until = async (f, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(40) } return false }
const W = window.__walk ||= { ok: 0, bad: [], chat: null }
const on = (q) => [...document.querySelectorAll(q)].some(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.top < innerHeight && r.bottom > 0 && getComputedStyle(e).visibility !== 'hidden' })
const put = (el, text) => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set; el.focus(); set.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); el.setSelectionRange?.(text.length, text.length); el.dispatchEvent(new Event('select', { bubbles: true })) }
const away = async (q, from = ['memory', 'chat', 'now']) => {
  S().setModal(null)
  if (S().chatId !== W.chat) await S().openChat(W.chat)
  // Somewhere the thing of this line is not, so that finding it means it was opened.
  for (const v of from) { S().setView(v); await sleep(160); if (await until(() => !on(q), 700)) return true }
  return false
}
const say = (l, good, why) => { if (good) W.ok++; else W.bad.push(l + (why ? ' (' + why + ')' : '')) }
`
const js = (code, more = {}) => ({ js: `${prelude}\n${code}`, ...more })
const steps = [
  { size: [1440, 900], theme: 'light', wait: 1500 },
  js(`
for (let i = 0; i < 100 && !(S().ready && S().env.demo); i++) await sleep(100)
if (!S().env.demo) throw Error('Demo only')
for (let i = 0; i < 8; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start using Ensemble|Get started|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(600) }
const c = await ensemble.createChat({ title: 'Pricing page' })
W.chat = c.id
await S().openChat(c.id); await sleep(300)
await ensemble.send({ chatId: c.id, to: S().accounts.find(a => a.enabled).id, text: 'Add a pricing page with a checkout flow, and a hero image for it.' })
const made = await until(() => S().things[c.id]?.kind === 'page', 60000)
// A search among the chats is there once there is something to search.
for (const title of ['Contact page', 'Opening hours', 'Menu', 'Gift cards']) await ensemble.createChat({ title })
return 'made: ' + made`),
]

for (const l of lines) {
  const name = JSON.stringify(`${l.was} [${l.way}:${l.arg}]`)
  const q = JSON.stringify(l.on)
  if (l.way === 'command') {
    steps.push(js(`
S().setModal(null); S().newChat(); await sleep(120)
const box = document.querySelector('textarea'); put(box, ''); await sleep(60); put(box, ${JSON.stringify('/' + l.arg)})
const there = await until(() => document.querySelector('[role=option]'), 1500)
say(${name}, there, 'nothing shows when it is typed'); put(box, '')`))
    continue
  }
  const go = {
    view: l.arg === 'chat' ? 'S().newChat()' : `S().setView(${JSON.stringify(l.arg)})`,
    tab: l.arg === 'watches' ? "S().setView('inbox')" : `S().setModal({ kind: 'settings', at: ${JSON.stringify(settingsAt(l.arg === 'usage' ? 'Usage' : 'Accounts'))} })`,
    memory: `window.__cortex.getState().setTab(${JSON.stringify(l.arg)}); S().setView('memory')`,
    modal: `S().setModal({ kind: ${JSON.stringify(l.arg)} })`,
    settings: `S().setModal({ kind: 'settings', at: ${JSON.stringify(settingsAt(l.arg))} })`,
  }[l.way]
  if (go) {
    steps.push(js(`const free = ${l.way === 'memory' ? "(S().setModal(null), S().setView('now'), await sleep(160), true)" : `await away(${q})`}; ${go}
say(${name}, free && await until(() => on(${q}), 15000), free ? 'not in sight: ' + ${q} : 'stood there before')`))
    continue
  }
  if (l.way !== 'key') throw Error(`No such way in: ${l.way}`)
  // From the chat, not from Memory: there Ctrl+K searches Memory, as it always did.
  steps.push(js(`W.free = await away(${q}, ['chat', 'now', 'memory'])`), { focus: true, keys: [l.arg], gap: 200 }, js(`say(${name}, W.free && await until(() => on(${q})), W.free ? 'not in sight' : 'stood there before')`))
}
steps.push(js(`return 'WALKED ' + W.ok + ' of ${lines.length}' + (W.bad.length ? ', did not open: ' + W.bad.join(' | ') : '')`))

// The search of Settings, as it is used: typed into, and the row it means stands in sight.
steps.push(js(`
const all = ${JSON.stringify(SETTINGS.map((s) => ({ names: [s.label, ...(s.also || [])], typed: words[s.label]?.[0] || s.label })))}
S().setModal(null); await sleep(150); S().setModal({ kind: 'settings' })
await until(() => document.querySelector('.st-search'))
const box = document.querySelector('.st-search')
const row = (names) => names.some(n => on('[data-setting="' + n.replace(/["\\\\]/g, '\\\\$&') + '"]:not([hidden])'))
// A row that is drawn only under a condition is named instead, with the condition.
const named = (names) => [...document.querySelectorAll('[data-absent] li')].some(e => names.some(n => e.textContent.startsWith(n)) && /It shows (once|while) /.test(e.textContent))
const inList = (names) => names.some(n => [...document.querySelectorAll('[data-setting="' + n.replace(/["\\\\]/g, '\\\\$&') + '"]:not([hidden])')].some(e => e.getClientRects().length))
const out = { name: 0, typed: 0, no: [] }
for (const s of all) {
  put(box, s.names[0]); if (await until(() => row(s.names) || named(s.names), 1200)) out.name++; else out.no.push(s.names[0] + ' by its name')
  put(box, s.typed); if (await until(() => inList(s.names) || named(s.names), 1200)) out.typed++; else out.no.push(s.names[0] + ' by "' + s.typed + '"')
}
put(box, ''); S().setModal(null)
return 'FOUND by name ' + out.name + ', by what people call it ' + out.typed + ' of ' + all.length + (out.no.length ? ', not: ' + out.no.join(' | ') : '')`))
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log('wrote', steps.length, 'steps for', lines.length, 'lines and', SETTINGS.length, 'settings')
