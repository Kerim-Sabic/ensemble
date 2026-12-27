// The published Ensemble, updated by this branch's installer, at its real size and as a person has it: installed, opened,
// "Restart now", then an update that was made ready while the app was open, then uninstalled. What the person made stays.
//
// This installs, stops and removes the real app, so it runs on GitHub's throwaway machines only ("Windows setup" under
// Actions): node scripts/check-windows-upgrade.mjs <published setup.exe> <this branch's setup.exe>
import './github-machine-only.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'

const asar = createRequire(import.meta.url)('@electron/asar')
const [from, to] = process.argv.slice(2).map((f) => path.resolve(f))
assert(fs.existsSync(from) && fs.existsSync(to), 'both installers are there')
const local = process.env.LOCALAPPDATA
const app = path.join(local, 'Programs', 'ensemble')
const exe = path.join(app, 'Ensemble.exe')
const first = path.join(app, 'first-start.txt')
const mine = path.join(process.env.APPDATA, 'Ensemble', 'kept by the person.txt')
assert(!fs.existsSync(app), 'nothing is installed yet')

const began = Date.now()
const since = (t) => ((Date.now() - t) / 1000).toFixed(1) + ' s'
const ok = (what) => console.log(`OK  ${what}  (${since(began)})`)
const version = (dir = app) => {
  const file = path.join(dir, 'resources/app.asar')
  asar.uncache(file)
  return JSON.parse(asar.extractFile(file, 'package.json').toString('utf8')).version
}
const run = (setup, ...args) => {
  const t = Date.now()
  const r = spawnSync(setup, args, { windowsHide: true, timeout: 600_000 })
  console.log(`    ${path.basename(setup)} ${args.join(' ')}: code ${r.status}, ${since(t)}`)
  return r.status
}
const notes = () => {
  const log = path.join(local, 'ensemble-updater', 'setup-log.txt')
  if (fs.existsSync(log)) console.log(fs.readFileSync(log, 'utf8').trim().replace(/^/gm, '      '))
}
/**
 * After the uninstaller. Started with "_?=", so that it can be waited for, it runs from the app's own folder and cannot
 * delete itself: it is the one thing that may be left. Anything else is a fault. Then the folder goes, for the next check.
 */
const nothingLeft = () => {
  const left = fs.existsSync(app) ? fs.readdirSync(app, { recursive: true }).map(String) : []
  assert.deepEqual(left.filter((f) => f !== 'Uninstall Ensemble.exe'), [], 'the uninstaller took everything of the app with it')
  fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
const running = () => (spawnSync('tasklist', ['/FI', 'IMAGENAME eq Ensemble.exe', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.match(/Ensemble\.exe/g) ?? []).length
const close = () => spawnSync('taskkill', ['/F', '/T', '/IM', 'Ensemble.exe'], { stdio: 'ignore', windowsHide: true })
const open = async () => {
  spawn(exe, [], { cwd: local, detached: true, stdio: 'ignore' }).unref()
  await sleep(15_000)
  assert(running() > 0, 'Ensemble is open')
}
/** As "Restart now" does it: the installer is started, the app goes, and the installer opens the new one. */
const restart = async () => {
  const t = Date.now()
  const setup = spawn(to, ['--updated', '/S', '--force-run'], { stdio: 'ignore' })
  await sleep(700)
  close()
  let placed = ''
  let opened = ''
  while (!opened && Date.now() - t < 600_000) {
    if (!placed && fs.existsSync(first)) placed = since(t)
    else if (placed && !fs.existsSync(first)) opened = since(t)
    else if (setup.exitCode !== null && !placed) break
    await sleep(50)
  }
  const code = setup.exitCode ?? await Promise.race([new Promise((r) => setup.once('exit', r)), sleep(90_000, 'still running')])
  console.log(`    Restart now: in place after ${placed || '(never)'}, its window there after ${opened || '(never)'}, code ${code}`)
  notes()
  assert.equal(code, 0)
  assert(opened, 'the new version opened its window')
  assert(running() > 0, 'and it is running')
  return Number.parseFloat(placed)
}

try {
  assert.equal(run(from, '/S'), 0)
  const was = version()
  fs.mkdirSync(path.dirname(mine), { recursive: true })
  fs.writeFileSync(mine, 'still here')
  await open()
  ok(`Ensemble ${was}, as published, is installed and open`)

  await restart()
  const now = version()
  assert.notEqual(now, was)
  assert.equal(version(app + '.old'), was, 'the one before is kept until the new one has been open for a while')
  assert.equal(fs.readFileSync(mine, 'utf8'), 'still here')
  ok(`Restart now takes it from ${was} to ${now}, which opens`)

  assert.equal(run(to, '/S', '--prepare'), 0)
  notes()
  assert(running() > 0, 'the app stays open meanwhile')
  assert.equal(version(app + '.next'), now)
  const seconds = await restart()
  // Nothing is left to do but look at the list of files and change two names. It took 195 s when the look moved the
  // progress bar for each instruction (22 Dec 2026), and 14.9 s when it asked Windows for the details of every file (25 Dec).
  assert(seconds < 14, `the app is away for ${seconds} s`)
  assert.equal(version(), now)
  assert(!fs.existsSync(app + '.next'))
  ok('an update made ready while the app was open only changes places at Restart now')

  close()
  const scratch = fs.mkdtempSync(path.join(process.env.TEMP, 'start-check-'))
  const report = path.join(scratch, 'start.json')
  const check = spawnSync(exe, [`--start-check=${report}`], { env: { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_HIDDEN: '1', ENSEMBLE_DATA: path.join(scratch, 'data') }, timeout: 180_000 })
  console.log('    ' + (fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : 'no start report'))
  assert.equal(check.status, 0)
  ok('it passes the check every copy makes before an update')

  // An error while the app loads (its data folder is a file). After an update on quit the note is still there and nobody
  // watches: the app must not vanish without a word. Opened by an installer that watches, it ends, and the old one comes back.
  fs.writeFileSync(path.join(scratch, 'not a folder'), '')
  const fails = async (...args) => {
    fs.writeFileSync(first, now)
    const run = spawn(exe, args, { env: { ...process.env, ENSEMBLE_DEMO: '1', ENSEMBLE_DATA: path.join(scratch, 'not a folder') }, stdio: 'ignore' })
    const code = await Promise.race([new Promise((r) => run.once('exit', r)), sleep(20_000, 'stays')])
    close()
    fs.rmSync(first, { force: true })
    await sleep(1000)
    return code
  }
  assert.equal(await fails('--updated', '--first-start'), 1)
  assert.equal(await fails(), 'stays')
  ok('an error at the start ends it only when an installer is watching; otherwise Windows shows what is wrong')

  spawnSync(path.join(app, 'Uninstall Ensemble.exe'), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 300_000 })
  assert(!fs.existsSync(exe) && !fs.existsSync(app + '.old') && !fs.existsSync(app + '.next'))
  nothingLeft()
  assert.equal(fs.readFileSync(mine, 'utf8'), 'still here')
  const left = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'], { encoding: 'utf8', windowsHide: true }).stdout || ''
  assert(!left.includes('ensemble'), 'nothing is left for the next sign-in: ' + left)
  assert(!fs.existsSync(path.join(local, 'ensemble-updater')), 'the kept installer is gone')
  ok('uninstalling takes the app and what updates left, and leaves what the person made')
  console.log('\nall passed')
} finally {
  close()
}
