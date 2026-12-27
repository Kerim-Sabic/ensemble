// "Ask your folder" in the window: an answer with its numbers, the card behind one, and the documents open at the place
// with the passage marked. The rows are what find_code really answered; the folder is the made-up one of
// scripts/proof/folder (make.py).
//   node scripts/visual/folder10.mjs <folder with the made-up documents> <empty folder to work in> <folder for pictures>
// Needs a build in .shots/Duo (electron-vite build --outDir .shots/Duo/out).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const [docs, dir, shots] = process.argv.slice(2).map((x) => path.resolve(x))
if (!shots || (fs.existsSync(dir) && fs.readdirSync(dir).length)) throw new Error('Give the documents, a folder that is empty or not there yet, and a folder for the pictures.')
fs.mkdirSync(dir, { recursive: true })
fs.mkdirSync(shots, { recursive: true })
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) { failed++; process.exitCode = 1 }
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${String(detail).slice(0, 700)}`}`)
}
const START = `for (let i = 0; i < 10; i++) { if (window.__ensemble.getState().settings.onboarded) break; const all = [...document.querySelectorAll('button')].filter(b => !b.disabled); const find = re => all.find(b => re.test(b.textContent.trim())); const b = find(/^(Continue|Start using|Start with|Get started|Start working|Done|Finish|Open Ensemble)/) || find(/^Skip/); if (!b) break; b.click(); await new Promise(r => setTimeout(r, 700)); }
window.till = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 120)) } return null };`
const quoted = (label, href, title, text) => `[${label}](${href}) · ${title}\n${text.split('\n').map((l) => `> ${l}`).join('\n')}`
const output = `<documents>\nQuoted from files in this folder.\n\n[1] ${quoted('Mietvertrag_Buero_Lindenallee, page 2', 'Vertraege/Mietvertrag_Buero_Lindenallee.pdf#page=2', '"Mietvertrag über Büroräume Lindenallee 14" · under "§ 3 Heizung und Warmwasser"', '(1) Die Heizungsanlage wird vom Vermieter einmal jährlich gewartet; die Kosten der Wartung trägt der Mieter bis höchstens 480 Euro im Jahr. In der Zeit vom 1. Oktober bis zum 30. April ist eine Raumtemperatur von mindestens 20 Grad zu gewährleisten.')}\n\n[2] ${quoted('Lease_Bristol_Showroom, page 2', 'Contracts/Lease_Bristol_Showroom.pdf#page=2', '"Lease of the showroom at 8 Cooper Wharf, Bristol" · under "3. Repairs and heating"', 'The landlord keeps the boiler in working order; the tenant pays for the gas used.')}\n\n[3] ${quoted('Budget_2026, Marketing, rows 1 to 6', 'Finanzen/Budget_2026.xlsx#sheet=Marketing&rows=1-6', 'under "Marketing"', 'Position | Verantwortlich | Betrag EUR\nPosition: Messen und Ausstellungen | Verantwortlich: Priya Keller | Betrag EUR: 46500')}\n\n[4] ${quoted('Angebot_Webseite_Pixelhof, page 1', 'Angebote/Angebot_Webseite_Pixelhof.docx#page=1&part=3', 'under "Leistungen"', 'Wir gestalten zwölf Seitentypen und setzen sie technisch um. Im Festpreis enthalten sind zwei Korrekturschleifen je Entwurf.')}\n</documents>`
const answer = `For the office at Lindenallee, the landlord has the heating serviced once a year, and you pay the cost **up to 480 euros a year**. From 1 October to 30 April the rooms must be at least 20 degrees warm. [Mietvertrag, page 2](Vertraege/Mietvertrag_Buero_Lindenallee.pdf#page=2)

For the Bristol showroom, the landlord keeps the boiler in working order and you pay for the gas used. [Lease, page 2](Contracts/Lease_Bristol_Showroom.pdf#page=2)

The trade fairs are planned at 46500 euros this year. [Budget, Marketing](Finanzen/Budget_2026.xlsx#sheet=Marketing&rows=1-6)

The website offer includes zwei Korrekturschleifen je Entwurf in the fixed price. [Angebot Pixelhof](Angebote/Angebot_Webseite_Pixelhof.docx#page=1&part=3)`
const say = (key, js, more = {}) => ({ js: `const v = await (async () => { ${js} })(); return ${JSON.stringify(`${key}=`)} + JSON.stringify(v ?? null)`, wait: 300, ...more })
const press = (n) => `[...document.querySelectorAll('.ws-chat a[href*="#"]')][${n}].click();`
const opened = `const el = await till(() => document.querySelector('[data-doc]:not([data-doc=opening])')); if (!el) return null; const m = el.querySelector('.dv-mark, .dv-row'), f = el.querySelector('iframe'); const box = m && m.getBoundingClientRect(), room = el.getBoundingClientRect(); return { kind: el.dataset.doc, head: el.querySelector('header').innerText, note: el.querySelector('[role=status]')?.innerText || '', mark: m?.innerText || '', inSight: !!box && box.top >= room.top && box.bottom <= room.bottom, src: f?.src || '' }`
const steps = [
  say('chat', `const c = await window.ensemble.createChat({ cwd: ${JSON.stringify(docs)}, title: 'Papers of the company' }); const S = window.__ensemble; await S.getState().openChat(c.id); window.chat = c.id; const s = S.getState(); const lead = s.settings.leadId || s.accounts[0].id; const k = c.id + ':' + lead; const at = Date.now() - 60000; const key = Object.keys(s.items).find(x => x.includes(c.id)) || k; const rows = [{ kind: 'user', id: 'u1', ts: at, text: 'What did we agree with the landlords about the heating? And what is planned for trade fairs, and how many correction rounds are in the website offer?' }, { kind: 'tool', id: 't1', ts: at + 2000, name: 'mcp__team__find_code', input: { question: 'heating landlord agreement; Heizung Vermieter Mietvertrag' }, output: ${JSON.stringify(output)}, status: 'done' }, { kind: 'assistant', id: 'a1', ts: at + 9000, text: ${JSON.stringify(answer)}, streaming: false }]; S.setState({ items: { ...S.getState().items, [key]: rows }, loaded: { ...S.getState().loaded, [c.id]: true } }); await till(() => document.querySelectorAll('[data-source]').length === 4, 6000); return { key, keys: Object.keys(S.getState().items), marks: [...document.querySelectorAll('[data-source]')].map(x => x.dataset.source + ' ' + x.textContent), line: document.querySelector('[data-sources-line]')?.innerText }`, { wait: 700, shot: 'folder-1-answer.png' }),
  say('card', `document.querySelectorAll('[data-source]')[0].click(); await till(() => document.querySelector('[aria-label=Source]')); return document.querySelector('[aria-label=Source]').innerText`, { wait: 400, shot: 'folder-2-card.png' }),
  say('pdf', `[...document.querySelectorAll('[aria-label=Source] button')].pop().click(); ${opened}`, { wait: 2500, shot: 'folder-3-pdf.png' }),
  { theme: 'dark', wait: 600, shot: 'folder-3-pdf-dark.png' },
  say('sheet', `${press(2)} await new Promise(r => setTimeout(r, 500)); ${opened}`, { wait: 500, shot: 'folder-4-sheet-dark.png' }),
  { theme: 'light', wait: 500, shot: 'folder-4-sheet.png' },
  say('word', `${press(3)} await new Promise(r => setTimeout(r, 500)); ${opened}`, { wait: 500, shot: 'folder-5-word.png' }),
  { theme: 'dark', wait: 500, shot: 'folder-5-word-dark.png' },
  { theme: 'light', size: [760, 640], wait: 700, shot: 'folder-6-small.png' },
  say('closed', `[...document.querySelectorAll('[data-doc] header button')].pop().click(); await new Promise(r => setTimeout(r, 500)); return { doc: !!document.querySelector('[data-doc]'), view: window.__ensemble.getState().view }`, { size: [1280, 820], wait: 500 }),
  say('sources', `document.querySelector('[data-sources-line]').click(); await till(() => document.querySelector('[data-reference]')); return document.querySelector('[data-sources]').innerText`, { wait: 500, shot: 'folder-7-sources.png' }),
  say('gone', `const r = await window.ensemble.openDoc(window.chat, '../outside.pdf#page=1', ''); const k = await window.ensemble.openDoc(window.chat, 'credentials.txt#part=1', ''); return [r, k]`),
]
const script = path.join(shots, 'folder.json')
fs.writeFileSync(script, JSON.stringify([{ size: [1280, 820], theme: 'light', wait: 1500 }, { js: START, wait: 500 }, ...steps]))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_CONFIG_DIR$|CLAUDE_PID$|ELECTRON_RUN_AS_NODE$)/.test(k)))
Object.assign(env, { ENSEMBLE_SCRIPT: script, ENSEMBLE_DATA: path.join(dir, 'data'), ENSEMBLE_DEMO: '1', ENSEMBLE_NO_MICA: '1', ENSEMBLE_HIDDEN: '1', ENSEMBLE_DEMO_SPEED: '4' })
const p = spawn(path.join(root, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron'), [path.join(root, '.shots', 'Duo')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
const got = await new Promise((done) => {
  const got = {}
  let rest = ''
  const timer = setTimeout(() => p.kill(), 110_000)
  p.stdout.on('data', (d) => {
    rest += d
    const lines = rest.split('\n')
    rest = lines.pop()
    for (const l of lines) {
      const m = /^\[script\] (\w+)=(.*)$/.exec(l.trim())
      if (m) got[m[1]] = JSON.parse(m[2])
      else if (/^\[(script error|unhandled)|page error/.test(l)) console.log(`     ${l.trim().slice(0, 400)}`)
    }
  })
  p.on('exit', () => { clearTimeout(timer); fs.rmSync(script, { force: true }); done(got) })
})
const j = (x) => JSON.stringify(x)
check('each statement has a number', got.chat?.marks?.join() === 'opened 1,opened 2,opened 3,opened 4', j(got.chat))
check('the card quotes the document', /1\. Oktober bis zum 30\. April/.test(got.card || '') && /Quoted from the document/.test(got.card || ''), got.card)
check('a PDF opens at the page, marked', got.pdf?.kind === 'pdf' && /page 2 of 6/.test(got.pdf.head) && !got.pdf.note && /^media:\/\/doc\/.*#page=2/.test(got.pdf.src), j(got.pdf))
check('a table opens with the row marked', got.sheet?.kind === 'text' && /46500/.test(got.sheet.mark) && got.sheet.inSight, j(got.sheet))
check('a Word file opens with the sentence marked', got.word?.kind === 'text' && /Korrekturschleifen/.test(got.word.mark) && got.word.inSight, j(got.word))
check('closing goes back to where the person was', got.closed && !got.closed.doc && got.closed.view === 'chat', j(got.closed))
check('Sources lists the documents', /Mietvertrag_Buero_Lindenallee/.test(got.sources || '') && /Read by/.test(got.sources || ''), got.sources)
check('nothing outside the folder opens and no file with keys', got.gone?.every((x) => x.kind === 'error'), j(got.gone))
console.log(failed ? `${failed} FAILED` : 'All right.')
