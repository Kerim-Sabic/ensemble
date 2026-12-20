// Start the packaged binary on the native Mac runner, or the development build
// locally. Never attach to a user's account, chat, browser, or app instance.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const exe = process.argv[2]
const dir = mkdtempSync(join(tmpdir(), 'ensemble-window-'))
const script = join(dir, 'case.json')
const ready = `
  for (let i = 0; i < 120; i++) {
    if (window.__ensemble?.getState().ready && !document.querySelector('#opening')
      && document.querySelector('#root')?.innerText.length > 30) return 'workspace visible'
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('Workspace never rendered')
`
const shots = [{ size: [960, 675], theme: 'light', wait: 350 }, { js: ready, wait: 500, shot: 'launch.png' }]
for (const [i, selector] of ['a:first-of-type', '#open-empty'].entries()) {
  if (i) shots.push({ js: `
    const s = window.__ensemble.getState()
    const chat = await window.ensemble.createChat({ cwd: s.env.home, title: 'Recovery smoke test' })
    await s.openChat(chat.id)
    if (JSON.parse(localStorage.getItem('ensemble.place')).chatId !== chat.id) throw Error('No chat to restore')
  `, wait: 250 })
  shots.push(
    // A bad state after the first render reproduced a bare grey window in 7.0.4.
    { js: 'window.__ensemble.setState({settings: null})', wait: 500 },
    { js: `if (!document.querySelector('#opening[data-failed] ${selector}')?.offsetWidth)
        throw new Error('Missing recovery action')
      return 'recovery visible'`, shot: 'fallback-' + i + '.png' },
    { js: `setTimeout(() => document.querySelector('#opening ${selector}').click(), 30)`, wait: 1500 },
    { js: ready, wait: 400, shot: 'recovered-' + i + '.png' },
    { js: "if (location.hash || window.__ensemble.getState().chatId) throw new Error('Unexpected route')" },
  )
  if (!i) shots.push({ size: [1440, 900], theme: 'dark', wait: 450 })
  else shots.push({ js: `if (!window.__ensemble.getState().chats.some(c => c.title === 'Recovery smoke test'))
    throw new Error('Lost the saved chat')` })
}
writeFileSync(script, JSON.stringify(shots))
const env = { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_DATA: dir, ENSEMBLE_SCRIPT: script,
  ENSEMBLE_HIDDEN: process.platform === 'darwin' ? '0' : '1', ENSEMBLE_NO_MICA: '1' }
delete env.ELECTRON_RUN_AS_NODE
const args = exe ? [] : ['.']
if (process.env.SMOKE_SOFTWARE === '1') args.push('--disable-gpu')
const r = spawnSync(exe || createRequire(import.meta.url)('electron'), args, {
  encoding: 'utf8', env, windowsHide: true, timeout: 55000,
})
console.log(dir, r.stdout, r.stderr)
if (r.error) throw r.error
assert.equal(r.status, 0)
assert.doesNotMatch(r.stdout, /\[script error\]|\[blank frame\]|renderer gone/)
assert.equal(r.stdout.match(/workspace visible/g)?.length, 3)
assert.equal(r.stdout.match(/recovery visible/g)?.length, 2)
for (const { shot } of shots) if (shot) assert(statSync(join(dir, shot)).size > 0)
console.log('Window smoke passed: first paint, two recoveries, five nonblank captures.')
