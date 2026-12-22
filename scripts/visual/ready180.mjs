// Run: node scripts/visual/ready180.mjs, then scripts/shoot-own.ps1 -Name ready180 -Script .shots/ready180/visual-steps.json -Fresh -Speed 0.5
// Native video readiness in the message box: six stand-in clips (sparse files whose size is set and nothing is written:
// 1.4 GB, 600 MB and four of 300 MB) are attached to a demo message, put back in the box with "Attach these clips again",
// and the box says which are above the 512 MB OpenAI lists, and gives one line of advice for a long full timeline batch.
// Demo mode only: nothing is uploaded, decoded or sent by the readiness check.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.shots/ready180')
const clipDir = path.join(dir, 'clips')
fs.mkdirSync(clipDir, { recursive: true })
const sizes = [['harbor-keynote-3h.mp4', 1_400_000_000], ['birch-demo-long.mp4', 600_000_000], ['atlas-intro.mp4', 300_000_000], ['atlas-booth.mp4', 300_000_000], ['ada-interview.webm', 300_000_000], ['northwind-outro.mp4', 300_000_000]]
const clips = sizes.map(([n, s]) => { const f = path.join(clipDir, n); fs.writeFileSync(f, ''); fs.truncateSync(f, s); return f })
const prelude = `
const S = () => window.__ensemble.getState();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const box = () => document.querySelector('textarea');
const sent = () => Object.values(S().items).flat().filter(i => i.kind === 'user').length;
const scrollEnd = () => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY === 'auto') el.scrollTop = el.scrollHeight };
const lines = () => [...document.querySelectorAll('[data-readiness]')].map(p => p.getAttribute('data-readiness') + ': ' + p.textContent).join(' || ');
const chips = () => [...document.querySelectorAll('[data-clip-size]')].map(x => x.textContent + '(' + x.getAttribute('data-clip-size') + ')').join(', ');
`
const steps = [
  { size: [1280, 900], theme: 'light', wait: 1500 },
  {
    js: `${prelude}
for (let i = 0; i < 6; i++) { const x = [...document.querySelectorAll('button')].find(x => /^(Continue|Start with an empty chat|Skip)/.test(x.textContent.trim())); if (!x) break; x.click(); await sleep(800) }
const chat = await ensemble.createChat({ cwd: 'scripts/visual/northwind57', title: 'Harbor keynote cuts' })
localStorage.setItem('shot.chat', chat.id)
await S().openChat(chat.id); await sleep(800)
const astra = S().accounts.find(a => a.enabled && a.provider === 'chatgpt')
// The demo ChatGPT account set to a model that takes video and sound, as a person would choose in its menu.
await ensemble.updateAccount(astra.id, { model: 'gpt-6.3-astra' }); await sleep(800)
await ensemble.send({ chatId: chat.id, to: astra.id, mode: 'direct', text: 'Here are the six keynote cuts.', attachments: ${JSON.stringify(clips)}.map(p => ({ kind: 'file', name: p.split(String.fromCharCode(92)).pop(), path: p })) })
await sleep(5000)
S().setFocus?.(astra.id); await sleep(1200)
const again = [...document.querySelectorAll('button')].find(b => /^Attach (this clip|these [0-9]+ clips) again$/.test(b.textContent.trim()))
again?.click(); await sleep(1800); scrollEnd(); await sleep(300)
return 'focus ' + astra.name + ' | reuse button ' + !!again + ' | chips: ' + chips() + ' | lines: ' + lines() + ' | messages sent ' + sent()`,
    wait: 500, shot: 'ready-sizes-light.png',
  },
  {
    js: `${prelude}
const all = [...document.querySelectorAll('button')].find(b => /^Review all [0-9]+ clips natively$/.test(b.textContent.trim()))
all?.click(); await sleep(500)
await sleep(700)
const full = [...document.querySelectorAll('input[type=checkbox]')].find(x => (x.parentElement?.textContent || '').includes('Full timeline'))
if (full && !full.checked) { full.click(); await sleep(400) }
scrollEnd(); await sleep(300)
return 'review all clicked ' + !!all + ' | full timeline ' + (full ? full.checked : 'none') + ' | lines: ' + lines() + ' | messages sent ' + sent()`,
    wait: 500, shot: 'ready-batch-light.png',
  },
  { theme: 'dark', wait: 700, shot: 'ready-batch-dark.png' },
  { size: [760, 860], theme: 'dark', wait: 900, shot: 'ready-small-dark.png' },
  {
    js: `${prelude}
const first = document.querySelector('[data-readiness]')
const focusable = document.querySelector('[aria-label^="Use native video review for"]')
focusable?.focus(); await sleep(300)
return 'focus on: ' + (document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName) + ' | first line visible: ' + (first ? Math.round(first.getBoundingClientRect().width) + 'px wide' : 'none')`,
    theme: 'light', wait: 500, shot: 'ready-small-light-focus.png',
  },
]
fs.writeFileSync(path.join(dir, 'visual-steps.json'), JSON.stringify(steps, null, 1))
console.log('wrote', steps.length, 'steps; stand-ins', clips.length)
