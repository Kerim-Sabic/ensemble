// Windows: node scripts/visual/connector-scale57.mjs. Isolated demo, local child process only.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

const name = 'ConnectorScale' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
const service = resolve(dir, 'Local film tools.cjs')
writeFileSync(service, `
  require('node:readline').createInterface({input:process.stdin}).on('line', line => {
    const {id,method,params} = JSON.parse(line)
    if (id === undefined) return
    const second = params?.cursor === 'second'
    const result = method === 'initialize'
      ? {protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'studio',version:'1'}}
      : {tools:Array.from({length:second?1001:1000},(_,i)=>({name:'take_'+(i+1+(second?1000:0)),inputSchema:{type:'object'}})),nextCursor:second?undefined:'second'}
    console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
  })`)

async function prepare(file) {
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.$ = selector => document.querySelector(selector)
  window.all = selector => [...document.querySelectorAll(selector)]
  window.expect = (ok, reason) => { if (!ok) throw Error(reason) }
  window.find = async (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await sl(400)
  }
  for (let i = 0; i < 9; i++) {
    const start = all('button').find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim()))
    if (!start) break
    start.click()
    await sl(850)
  }
  expect($('.composer'), 'No composer')
  const store = window.__ensemble
  const base = store.getState().accounts
  const extra = Array.from({ length: 100 - base.length }, (_, i) =>
    ({ ...base[i % base.length], name: 'Editor ' + (i + 1), id: 'editor' + i, spawned: undefined }))
  store.setState({ accounts: [...base, ...extra] })
  const c = await window.ensemble.connectorSave({ name: 'Film tools', slug: 'film', source: 'custom',
    accounts: [base[0].id, base[1].id], spec: { kind: 'stdio', command: 'node', args: [file] } })
  const test = await window.ensemble.connectorTest(c.id)
  expect(test.ok && test.partial && test.tools.length === 2000, 'Expected a partial list of 2,000 tools')
  window.saved = c
  store.getState().setModal({ kind: 'connectors' })
  await sl(1000)
  await find($('input[aria-label^="Search connectors"]'), 'mcp__film__take_2000')
  const modal = $('[role=dialog]')
  expect(modal.innerText.includes('Partial tool list') && modal.innerText.includes('take_2000'), 'No partial tool match')
  const button = modal.querySelector('button[aria-expanded=true]')
  button.click()
  await sl(300)
  expect(!modal.innerText.includes('take_2000'), 'Matched tools did not collapse')
  button.click()
  await sl(300)
  return 'Partial discovery and full tool search passed'
}

async function edit() {
  $('button[aria-label="Edit Film tools"]').click()
  await sl(600)
  const picker = $('[aria-label="Accounts that get it"]')
  expect(picker.querySelectorAll('button').length === 101, 'Missing accounts')
  const save = all('[role=dialog] button').find(b => b.textContent.includes('Save and try it'))
  const box = save.getBoundingClientRect()
  expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') === save, 'Save is clipped')
  return 'Save visible with 100 accounts'
}

async function permission() {
  await find($('[aria-label="Find an account"]'), 'Editor 88')
  all('[aria-label="Accounts that get it"] button').find(b => b.textContent === 'Editor 88').click()
  await sl(250)
  all('[role=dialog] button').find(b => b.textContent.includes('Save and try it')).click()
  await sl(400)
  expect($('[role=alert]')?.innerText.includes('Editor 88'), 'No warning about the new account')
  expect($('[role=dialog]').innerText.includes('3 of 100 accounts'), 'Search dropped earlier selections')
  const after = (await window.ensemble.connectors()).find(c => c.id === saved.id)
  expect(JSON.stringify(after.accounts) === JSON.stringify(saved.accounts), 'Scope changed before confirmation')
  return 'Selection and confirmation passed'
}

const file = resolve(dir, 'review.json')
writeFileSync(file, JSON.stringify([
  { size: [960, 720], theme: 'dark', wait: 1600 },
  { js: 'return await (' + prepare + ')(' + JSON.stringify(relative(process.cwd(), service)) + ')', shot: 'tools-dark.png' },
  { theme: 'light', wait: 350 },
  { js: 'return await (' + edit + ')()', shot: 'accounts-light.png' },
  { js: 'return await (' + permission + ')()', shot: 'confirm-light.png' },
]))
const out = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', file, '-Speed', '6', '-TimeoutSec', '120'], { encoding: 'utf8' })
console.log(dir, out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) ||
    !['Partial discovery and full tool search passed', 'Save visible with 100 accounts', 'Selection and confirmation passed',
      '[shot] tools-dark.png', '[shot] accounts-light.png', '[shot] confirm-light.png'].every(s => out.includes(s))) process.exitCode = 1
