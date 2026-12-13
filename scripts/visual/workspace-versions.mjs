// Run after workspace62.mjs with its output directory. Real demo and file writes,
// with only the native save picker replaced. Never points at an installed app.
import { join, resolve, basename } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
const build = resolve(process.argv[2])
assert(/^Workspace\d+$/.test(basename(build)) && build === resolve('.shots', basename(build)))
const name = 'Versions' + Date.now()
const test = resolve('.shots', name)
mkdirSync(test)
console.log(test)
const check = JSON.parse(readFileSync(join(build,'check.json'),'utf8')).slice(0,6)
for (const step of check) delete step.shot
check[1].js = check[1].js.replace(basename(build), name)
const copy = join(test,'Weekly dispatch.html')
const script = join(test,'check.json')
const html = readFileSync(join(build,'index.html'),'utf8')
writeFileSync(join(test,'index.html'), html)

async function audit() {
  window.field = () => panel().querySelector('textarea')
  window.clean = field().value
  window.compare = () => [...panel().querySelectorAll('button')].find(b => b.innerText.startsWith('Compare')).click()
  write(field(), clean.replace('</body>', '<img src="missing.png"><div id="test" style="width:1100px"></div><div id="test"></div></body>'))
  await sl(1400)
  press('4 issues')
  await sl(300)
  expect($('[data-findings]').innerText.includes('beyond') && $('[data-findings]').innerText.includes('repeated'), 'Incomplete findings')
  return 'Four measured issues'
}
async function compareCopy() {
  write(field(), clean)
  await sl(1300)
  expect(!panel().innerText.includes('repeated element ID.'), 'Stale findings')
  press('Page checks')
  press('Save a copy…')
  await sl(850)
  expect(panel().innerText.includes('Copy saved'), 'Missing saved state: ' + panel().innerText)
  write(field(), clean.replace('Weekly dispatch','Monthly dispatch'))
  await sl(600)
  press('Save a copy…')
  await sl(480)
  expect(panel().innerText.includes('already exists') && field().value.includes('Monthly dispatch'), 'Missing conflict state')
  press('Save a copy…')
  await sl(480)
  expect(panel().innerText.includes('Unsaved changes') && field().value.includes('Monthly dispatch'), 'Cancel lost edits')
  press('Close')
  await sl(200)
  press('Discard')
  await sl(400)
  S().setModal({ kind: 'preview', chatId: S().chatId, path:'index.html' })
  await sl(900)
  compare()
  await sl(950)
  expect($('[data-comparison] select')?.value === 'Weekly dispatch.html', 'No saved copy: '+panel().innerText)
  const frames = $$('[data-file-preview] iframe')
  expect(frames.length === 2 && frames.every(f => f.sandbox.value === 'allow-scripts'), 'Two isolated pages required')
  return 'Saved version recalled after reopening and sandboxed'
}
async function restore() {
  const select = value => {
    const el = $('[data-comparison] select')
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles:true }))
  }
  select('')
  await sl(470)
  expect($('[data-comparison]').innerText.includes('Same content'), 'Original was not restored')
  select('Weekly dispatch.html')
  await sl(640)
  press('Edit this version')
  await sl(850)
  expect(field().value === clean && panel().innerText.includes('Unsaved changes'), 'Wrong restored text')
  return 'Draft restored without writing'
}
async function stale() {
  press('Close')
  await sl(180)
  press('Discard')
  await sl(360)
  S().setModal({ kind: 'preview', chatId: S().chatId, path:'index.html' })
  await sl(780)
  compare()
  await sl(830)
  expect($('[data-comparison]')?.innerText.includes('changed on disk') && !$('[data-comparison] iframe'), 'Changed content loaded')
  press('Open current file')
  await sl(650)
  press('Edit')
  await sl(250)
  expect(field().value.endsWith(' external change'), 'Could not open the file as it is now')
  return 'Changed version refused'
}

check.push(
  { js: 'return await ('+audit+')()', shot:'findings.png' },
  { js: 'return await ('+compareCopy+')()', shot:'small-light.png' },
  { theme:'dark', wait:450, shot:'small-dark.png' },
  { size:[1440,900], wait:550, shot:'large-dark.png' },
  { theme:'light', wait:450, shot:'large-light.png' },
  { js: 'return await ('+restore+')()' },
  { js: 'return await ('+stale+')()', shot:'stale.png' },
)
writeFileSync(script, JSON.stringify(check))
writeFileSync(join(test,'package.json'),JSON.stringify({name:'ensemble',productName:'Ensemble',version:'6.2.0',main:'smoke.mjs',type:'module'}))
writeFileSync(join(test,'smoke.mjs'),`
import { dialog, app } from 'electron'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import fs from 'node:fs'
const copy = ${JSON.stringify(copy)}
let calls = 0
dialog.showSaveDialog = async (win, opts) => {
  if (resolve(opts.defaultPath) !== resolve(${JSON.stringify(join(test,'index - copy.html'))})) throw Error('wrong suggestion')
  return ++calls === 3 ? { canceled: true } : { canceled: false, filePath: copy }
}
const log = console.log
console.log = (...args) => {
  if (args.join(' ').includes('Draft restored without writing')) {
    if (fs.readFileSync(copy, 'utf8') !== ${JSON.stringify(html.replace('Dispatch report','Weekly dispatch').replaceAll('\r\n','\n'))}) throw Error('unexpected overwrite')
    fs.appendFileSync(copy, ' external change')
  }
  log(...args)
}
await import(pathToFileURL(${JSON.stringify(join(build,'out/main/index.js'))}).href)
`)
const env = {...process.env,ENSEMBLE_SCRIPT:script,ENSEMBLE_DATA:join(test,'data'),ENSEMBLE_DEMO:'1',ENSEMBLE_DEMO_SPEED:'6',ENSEMBLE_HIDDEN:'1',ENSEMBLE_NO_MICA:'1'}
delete env.ELECTRON_RUN_AS_NODE
const result = spawnSync(resolve('node_modules/electron/dist/electron.exe'),[test],{env,windowsHide:true,encoding:'utf8',timeout:65000})
console.log(result.stdout?.slice(-1500))
assert.equal(result.status,0, result.stderr?.slice(-700))
assert(!result.stdout.includes('[script error]') && result.stdout.includes('Changed version refused'))
assert.equal(readFileSync(join(test,'index.html'),'utf8'),html)
