// After pnpm build, exercise the real Evidence panel against controlled replies.
// A file can be replaced by an external editor without adding a chat row.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import electron from 'electron'
import { rolldown } from 'rolldown'

mkdirSync('.shots', { recursive: true })
const dir = mkdtempSync(resolve('.shots', 'evidence-'))
const put = (name, body) => writeFileSync(resolve(dir, name), body)
const styles = [...readFileSync('out/renderer/index.html', 'utf8').matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)]
  .map(m => '<link rel="stylesheet" href="' + pathToFileURL(resolve('out/renderer', m[1])).href + '">')
if (!styles.length) throw Error('Build the desktop app first')
put('index.html', styles.join('') + `
<main id="panel" style="margin:24px"></main>
<script>window.ensemble = { evidence: async () => window.currentEvidence() }</script>
<script type="module" src="fixture.js"></script>`)
put('fixture.tsx', `
import { createRoot } from 'react-dom/client'
import { EvidenceBlock } from '@/components/evidence/Evidence'
import { evidenceOf } from '@shared/trace'
const ref = { kind: 'task', taskId: 't2' }
let state = 'accept'
let reads = 0
window.currentEvidence = () => {
  reads++
  const verdict = state === 'stale' ? 'accept' : state
  const review = { of: ['t1'], files: ['trailer.mp4'], verdict, independent: true,
    stale: state === 'stale', findings: state === 'needs changes' ? 'The last bell is missing.' : undefined }
  return evidenceOf([
    { t: 'task', ts: 1, from: 'Editor', to: 'Maker', id: 't1', status: 'done', title: 'Cut the trailer' },
    { t: 'task', ts: 2, from: 'Editor', to: 'Critic', id: 't2', status: 'done', title: 'Check the ending', review }
  ], 0, 3)
}
const root = createRoot(document.getElementById('panel'))
const show = () => root.render(<EvidenceBlock chatId="trial" evidenceRef={ref} defaultOpen />)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
window.verify = async () => {
  show()
  await wait(580)
  const words = () => document.querySelector('[data-evidence]')?.innerText || ''
  const expect = s => { if (!words().includes(s)) throw Error('Missing ' + s + ' after ' + reads + ' reads: ' + words()) }
  expect('Accepted')
  state = 'stale'
  window.dispatchEvent(new Event('focus'))
  await wait(660)
  expect('Changed since the review')
  if (/accepted by/i.test(words())) throw Error('Kept the earlier approval')
  document.querySelector('[data-evidence] button').click()
  await wait(280)
  state = 'needs changes'
  document.querySelector('[data-evidence] button').click()
  await wait(650)
  expect('Needs changes')
  expect('The last bell is missing.')
  root.render(null)
  await wait(100)
  state = 'unverified'
  show()
  await wait(650)
  expect('Could not verify')
  if (document.documentElement.scrollWidth > innerWidth) throw Error('Horizontal overflow')
  window.previewVerdict = async (next, label, dark) => {
    document.documentElement.classList.toggle('dark', dark)
    state = next
    window.dispatchEvent(new Event('focus'))
    await wait(600)
    expect(label)
    return words()
  }
  return { reads, verdict: words() }
}
`)
const build = await rolldown({
  input: resolve(dir, 'fixture.tsx'), platform: 'browser',
  onLog(level, log, handle) {
    if (log.code !== 'MODULE_LEVEL_DIRECTIVE') handle(level, log)
  },
  resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
})
await build.write({ dir, format: 'es', entryFileNames: 'fixture.js' })
await build.close()
put('inspect.cjs', `
const { app, BrowserWindow } = require('electron')
const { join } = require('node:path')
const { writeFileSync } = require('node:fs')
app.setPath('userData', join(__dirname, 'profile'))
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 500, height: 420, webPreferences: { backgroundThrottling: false } })
  win.webContents.on('console-message', (_e, line) => { if (line?.message) console.log(line.message) })
  await win.loadFile(join(__dirname, 'index.html'))
  const result = await win.webContents.executeJavaScript('window.verify()')
  console.log(JSON.stringify(result))
  for (const [mode, verdict, wanted] of [['light', 'needs changes', 'Needs changes'], ['dark', 'stale', 'Changed since the review']]) {
    const args = JSON.stringify([verdict, wanted, mode === 'dark'])
    await win.webContents.executeJavaScript('window.previewVerdict(...' + args + ')')
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => { for (const animation of document.getAnimations()) if (animation.effect?.getTiming().iterations !== Infinity) animation.finish() })')
    await win.webContents.capturePage()
    win.webContents.invalidate()
    await new Promise(resolve => setTimeout(resolve, 300))
    writeFileSync(join(__dirname, mode + '.png'), (await win.webContents.capturePage()).toPNG())
  }
  app.exit(0)
}).catch(e => { console.error(e); app.exit(1) })
`)
mkdirSync(resolve(dir, 'profile'))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const result = spawnSync(electron, [resolve(dir, 'inspect.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 30000 })
console.log(dir, result.stdout)
if (result.error || result.status !== 0 || !result.stdout.includes('"reads":')) {
  console.error(result.error || result.stderr)
  process.exitCode = 1
}
