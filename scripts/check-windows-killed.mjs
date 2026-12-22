// What is left when the installer is killed halfway through an update, at the real size? As when the computer is shut down or
// loses power. Kills only the installer, so a real power cut and a real sign-in remain untried.
//
// This installs, kills and removes the real app, so it runs on GitHub's throwaway machines only ("Windows setup" under
// Actions):
//   node scripts/check-windows-killed.mjs <published setup.exe>
//     shows what the published installer leaves behind; it fails only when it cannot tell
//   node scripts/check-windows-killed.mjs <published setup.exe> <this branch's setup.exe>
//     kills this branch's installer again and again: each time one whole Ensemble must be there, after the next sign-in at the latest
import './github-machine-only.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const [from, to] = process.argv.slice(2).map((f) => path.resolve(f))
const app = path.join(process.env.LOCALAPPDATA, 'Programs', 'ensemble')
const exe = path.join(app, 'Ensemble.exe')
assert(!fs.existsSync(app), 'nothing is installed yet')
const began = Date.now()
const since = (t) => ((Date.now() - t) / 1000).toFixed(1) + ' s'
const windows = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'

/** Every file with its size, without the notes the installer and its uninstaller keep there. */
const files = (dir) => {
  const all = new Map()
  for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = path.join(e.parentPath, e.name)
    if (e.isFile() && !/^(first-start|ensemble-ready)\.txt$|^Uninstall /.test(e.name)) all.set(path.relative(dir, file), fs.statSync(file).size)
  }
  return all
}
const same = (a, b) => a.size === b.size && [...a].every(([f, size]) => b.get(f) === size)
const listed = () => /DisplayName\s+REG_SZ\s+(Ensemble \S+)/.exec(spawnSync('reg', ['query', windows + '\\Uninstall', '/s', '/f', 'Ensemble', '/d'], { encoding: 'utf8', windowsHide: true }).stdout || '')?.[1] ?? null
const install = (setup, ...args) => {
  const t = Date.now()
  const { status } = spawnSync(setup, args, { windowsHide: true, timeout: 900_000 })
  console.log(`    ${path.basename(setup)} ${args.join(' ')}: code ${status}, ${since(t)}`)
  assert.equal(status, 0)
}
/** Starts an update and kills the installer, with what it started, once WHEN says so. Answers how long it had run, or null when it was done before. */
const kill = async (setup, when) => {
  const t = Date.now()
  const run = spawn(setup, ['--updated', '/S'], { stdio: 'ignore', windowsHide: true })
  while (run.exitCode === null && !when(Date.now() - t)) {
    assert(Date.now() - t < 900_000, 'the moment came')
    await sleep(5)
  }
  if (run.exitCode !== null) return null
  spawnSync('taskkill', ['/F', '/T', '/PID', String(run.pid)], { stdio: 'ignore', windowsHide: true })
  const ran = since(t)
  await sleep(1500)
  return ran
}
/** Runs the line the installer left for the next sign-in as Windows would, and takes it away as Windows would. */
const signIn = () => {
  const out = spawnSync('reg', ['query', windows + '\\RunOnce'], { encoding: 'utf8', windowsHide: true }).stdout || ''
  const m = /^\s+(!Ensemble)\s{2,}REG_SZ\s{2,}(\S+) (.*?)\r?$/m.exec(out)
  if (!m) return false
  const r = spawnSync(m[2], [m[3]], { cwd: os.homedir(), windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000 })
  if (r.status === 0) spawnSync('reg', ['delete', windows + '\\RunOnce', '/v', m[1], '/f'], { stdio: 'ignore', windowsHide: true })
  return true
}

install(from, '/S')
const old = files(app)
const name = listed()
console.log(`${name} is installed: ${old.size} files`)
assert(old.size > 1000 && name)

if (!to) {
  // The published way: the installed version goes first, then the new one is unpacked.
  const ran = await kill(from, () => !fs.existsSync(exe))
  const left = fs.existsSync(app) ? files(app).size : 0
  console.log(ran === null
    ? `NOT SHOWN  the update was done before Ensemble.exe was ever missing`
    : `SHOWN  ${name}'s own installer killed after ${ran}: Ensemble.exe is ${fs.existsSync(exe) ? 'there' : 'missing'}, ${left} of ${old.size} files are left, in Windows' list of apps: ${listed() ?? 'nothing'}`)
  process.exit(0)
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
let whole = 0
const look = (ran, what) => {
  const away = gone()
  const line = signIn()
  assert(fs.existsSync(app), `${what}: there is an Ensemble`)
  assert(same(files(app), old), `${what}: it is the one from before, whole`)
  whole++
  console.log(`OK  killed ${what}, after ${ran}: the version from before is whole${away ? ', back in its place at the next sign-in' : ''}${line ? '' : ' (no line was left with Windows)'}  (${since(began)})`)
}
const gone = () => !fs.existsSync(app)
// While it unpacks: at moments spread over the time that takes, and at random ones.
const t = Date.now()
install(to, '/S', '--prepare')
const takes = Date.now() - t
const next = app + '.next'
fs.rmSync(next, { recursive: true, maxRetries: 5, retryDelay: 500 })
for (const part of [0.05, 0.35, 0.65, Math.random() * 0.65, Math.random() * 0.65]) {
  const ran = await kill(to, (ms) => ms > takes * part)
  assert(ran, 'it was still at work')
  look(ran, 'while it unpacks')
  assert(!gone(), 'the app was never away')
}
// While the folders change names. The new one is held busy, which makes that moment long enough to meet.
install(to, '/S', '--prepare')
const held = fs.openSync(path.join(next, 'resources', 'app.asar'), 'r')
const ran = await kill(to, () => gone() && fs.existsSync(app + '.old'))
fs.closeSync(held)
assert(ran && gone(), 'there is no Ensemble at that moment')
look(ran, 'between the two renames')
// And left alone, it still gets there.
install(to, '--updated', '/S')
assert(!same(files(app), old) && same(files(app + '.old'), old), 'the new version is in place, the one from before beside it')
assert.notEqual(listed(), name)
console.log(`OK  after all that an update goes through: ${listed()}  (${since(began)})`)
spawnSync(path.join(app, 'Uninstall Ensemble.exe'), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 300_000 })
assert(!fs.existsSync(exe) && !fs.existsSync(app + '.old') && !fs.existsSync(next))
nothingLeft()
console.log(`\n${whole} kills, ${whole} times a whole Ensemble`)
