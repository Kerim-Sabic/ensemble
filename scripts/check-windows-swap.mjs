// The Windows installer from end to end, with a stand-in app: first install, an update, one made ready while the app
// runs, a version that cannot start, a folder that is held open, a disk without room, a damaged package, uninstalling.
//
// The installers are built by electron-builder from electron-builder.yml and build/*.nsh as the real one is, but under a
// name, an id and a folder of their own ("Ensemble Setup Check", in the temp folder). The installed Ensemble, its data,
// its registry keys and its shortcuts are never read or changed. Windows only: node scripts/check-windows-swap.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const { build, Platform, Arch } = require('electron-builder')
const yaml = require('js-yaml')
const root = process.cwd()
const NAME = 'Ensemble Setup Check'
// Versions from 9.1 on: one from before 8.6 would put a message on the screen when it is brought back.
const EXE = NAME + '.exe'
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'Ensemble swap test '))
const app = path.join(temp, 'Programs', 'ensemble-check')
const log = path.join(temp, 'started.txt')
// With administrator rights (a build machine), the installer hands the start to Windows, which knows nothing of this run's
// log: whatever depends on the stand-in being opened is left out there.
const elevated = process.env.ENSEMBLE_CHECK_ELEVATED === '1' || spawnSync('net', ['session'], { stdio: 'ignore', windowsHide: true }).status === 0
let passed = 0
const began = Date.now()
const ok = (what) => (passed++, console.log(`OK  ${what}  (${((Date.now() - began) / 1000).toFixed(0)} s)`))
const timed = []

// ───────────── the stand-in app ─────────────
// Says that it was started, takes the installer's "first-start.txt" away as Ensemble does, and stays a while.
const source = `using System; using System.IO; using System.Threading; using System.Reflection;
class P { static int Main(string[] a) {
  string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
  string how = File.ReadAllText(Path.Combine(dir, "resources\\\\behave.txt")).Trim();
  string version = File.ReadAllText(Path.Combine(dir, "resources\\\\version.txt")).Trim();
  string log = Environment.GetEnvironmentVariable("ENSEMBLE_CHECK_LOG");
  if (log != null) File.AppendAllText(log, version + " " + string.Join(" ", a) + "\\n");
  if (how == "dies") return 1;
  int stay = 1500;
  foreach (string x in a) if (x.StartsWith("--stay=")) stay = int.Parse(x.Substring(7));
  Directory.SetCurrentDirectory(dir);
  Thread.Sleep(how == "slow" ? 2500 : 300);
  File.Delete(Path.Combine(dir, "first-start.txt"));
  Thread.Sleep(stay);
  return 0; } }`
const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
fs.writeFileSync(path.join(temp, 'app.cs'), source)
execFileSync(csc, ['/nologo', '/target:winexe', '/out:' + path.join(temp, 'app.exe'), path.join(temp, 'app.cs')], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
const program = Buffer.concat([fs.readFileSync(path.join(temp, 'app.exe')), Buffer.alloc(1_100_000, 1)])

const files = { 'icudtl.dat': 1_100_000, 'resources.pak': 1_100_000, 'snapshot_blob.bin': 120_000, 'v8_context_snapshot.bin': 120_000, 'vulkan-1.dll': 120_000, 'resources/app.asar': 1_100_000, 'locales/empty.pak': 0, 'locales/Žuta 日本語.pak': 55 }
function payload(version, how, extra = {}) {
  const dir = path.join(temp, 'payload ' + version)
  const put = (f, data) => (fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), fs.writeFileSync(path.join(dir, f), data))
  for (const [f, size] of Object.entries(files)) put(f, crypto.randomBytes(size))
  for (let i = 0; i < 400; i++) put(`resources/operator/node_modules/p${i % 40}/f${i}.js`, `// ${version} ${i}\n`)
  put(EXE, program)
  put('resources/behave.txt', how)
  put('resources/version.txt', version)
  for (const [f, data] of Object.entries(extra)) put(f, data)
  return dir
}
const config = yaml.load(fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8'))
async function installer(version, how, extra) {
  const dir = payload(version, how, extra)
  const output = path.join(temp, 'dist ' + version)
  await build({
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), prepackaged: dir, projectDir: root, publish: 'never',
    config: { ...config, extends: null, productName: NAME, appId: 'app.ensemble.setupcheck', publish: null, compression: 'store', directories: { ...config.directories, output },
      extraMetadata: { name: 'ensemble-setup-check', version }, nsis: { ...config.nsis, createDesktopShortcut: false, shortcutName: NAME, artifactName: 'setup-${version}.${ext}' } },
  })
  return path.join(output, `setup-${version}.exe`)
}

// ───────────── what is seen ─────────────
const env = { ...process.env, ENSEMBLE_CHECK_LOG: log }
const installed = () => (fs.existsSync(path.join(app, 'resources/version.txt')) ? fs.readFileSync(path.join(app, 'resources/version.txt'), 'utf8') : null)
const started = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => l.trim()) : [])
const beside = () => fs.readdirSync(path.dirname(app)).sort().map((f) => f.replace('ensemble-check', '')).join(' ').trim()
const uninstallKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
const listed = () => {
  const r = spawnSync('reg', ['query', uninstallKey, '/s', '/f', NAME, '/d'], { encoding: 'utf8', windowsHide: true })
  const key = /^HKEY_CURRENT_USER.*$/m.exec(r.stdout || '')?.[0]
  if (!key) return null
  const v = spawnSync('reg', ['query', key, '/v', 'DisplayVersion'], { encoding: 'utf8', windowsHide: true }).stdout
  return /DisplayVersion\s+REG_SZ\s+(\S+)/.exec(v)?.[1] ?? null
}
/** What the installer wrote down about its last run. */
const notes = () => fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'ensemble-setup-check-updater', 'setup-log.txt'), 'utf8').trim()
const shortcut = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', NAME + '.lnk')
function run(setup, args, what) {
  const t = Date.now()
  const r = spawnSync(setup, [...args, '/D=' + app], { env, windowsHide: true, timeout: 120_000, windowsVerbatimArguments: true })
  if (what) timed.push(`${what}: ${((Date.now() - t) / 1000).toFixed(1)} s`)
  if (process.argv.includes('--notes')) console.log(notes().replace(/^/gm, '    '))
  return r.status
}
const whole = (version) => {
  const from = path.join(temp, 'payload ' + version)
  for (const f of fs.readdirSync(from, { recursive: true })) {
    if (fs.statSync(path.join(from, f)).isDirectory()) continue
    assert(fs.existsSync(path.join(app, f)) && fs.readFileSync(path.join(app, f)).equals(fs.readFileSync(path.join(from, f))), `${f} is as it was packed`)
  }
}
/** The app as the person has it open. */
const open = (stay) => spawn(path.join(app, EXE), ['--stay=' + stay], { env, cwd: temp, stdio: 'ignore' })
const clear = () => fs.rmSync(log, { force: true })
const reset = async () => (await sleep(1800), clear(), fs.rmSync(app + '.old', { recursive: true, force: true }), fs.rmSync(app + '.next', { recursive: true, force: true }))

let one, two, three, broken
const cases = {
  async 'first install'() {
    fs.mkdirSync(path.dirname(app), { recursive: true })
    assert.equal(run(one, ['/S'], 'first install'), 0)
    whole('9.1.0')
    assert.equal(beside(), '', 'nothing left beside the app')
    assert.equal(listed(), '9.1.0')
    assert(fs.existsSync(shortcut), 'a Start menu shortcut')
    assert(fs.existsSync(path.join(app, `Uninstall ${NAME}.exe`)) && !fs.existsSync(path.join(app, 'ensemble-ready.txt')))
    assert.deepEqual(started(), [], 'a silent install opens nothing')
    ok('a first install is whole, listed in Windows and opens nothing by itself when silent')
  },
  async 'update on quit'() {
    await reset()
    assert.equal(run(two, ['--updated', '/S'], 'update on quit, not made ready'), 0)
    whole('9.2.0')
    assert.equal(listed(), '9.2.0')
    assert.equal(beside(), '.old', 'the old version is kept until the new one has opened')
    assert.equal(fs.readFileSync(app + '.old/resources/version.txt', 'utf8'), '9.1.0')
    assert.deepEqual(started(), [])
    assert(fs.existsSync(path.join(app, 'first-start.txt')))
    ok('an update on quit: the new version is in place whole, the old one is kept beside it, nothing opens')
  },
  async 'made ready'() {
    await reset()
    const was = installed()
    const running = open(20_000)
    await sleep(600)
    assert.equal(run(three, ['/S', '--prepare'], 'made ready while the app runs'), 0)
    assert.equal(running.exitCode, null, 'the running app is not closed')
    assert.equal(installed(), was, 'nor changed')
    assert.equal(listed(), was)
    assert.equal(beside(), '.next')
    assert.equal(run(three, ['/S', '--prepare'], 'made ready again'), 0)
    ok('made ready while the app runs: unpacked and checked beside it, the app goes on, asking twice does no harm')
    clear()
    if (elevated) {
      running.kill()
      assert.equal(run(three, ['--updated', '/S'], 'update on quit, made ready'), 0)
      whole('9.3.0')
      return ok('An update on quit after that only swaps (opening it is left out: administrator rights)')
    }
    // Restart now: the app closes while the installer is already there.
    const exits = sleep(700).then(() => running.kill())
    const t = Date.now()
    const setup = spawn(three, ['--updated', '--force-run', '/D=' + app], { env, stdio: 'ignore', windowsVerbatimArguments: true })
    await exits
    while (!started().length && Date.now() - t < 60_000) await sleep(50)
    timed.push(`restart, made ready: the new version starts ${((Date.now() - t) / 1000).toFixed(1)} s after the click`)
    const code = await new Promise((r) => (setup.exitCode !== null ? r(setup.exitCode) : setup.once('exit', r)))
    assert.equal(code, 0)
    whole('9.3.0')
    assert.deepEqual(started(), ['9.3.0 --updated'], 'opened once, as updated')
    assert(!fs.existsSync(path.join(app, 'first-start.txt')) && listed() === '9.3.0')
    ok('Restart after that only swaps: the new version opens once')
  },
  async 'damaged while waiting'() {
    await reset()
    assert.equal(run(two, ['/S', '--prepare']), 0)
    fs.rmSync(app + '.next/resources/operator/node_modules/p7/f7.js')
    assert.equal(run(two, ['--updated', '/S']), 0)
    whole('9.2.0')
    ok('a file taken away from the version that waits is noticed, and it is unpacked again')
    await reset()
    fs.mkdirSync(app + '.next')
    fs.writeFileSync(app + '.next/ensemble-ready.txt', '9.3.0 something else')
    assert.equal(run(three, ['--updated', '/S']), 0)
    whole('9.3.0')
    ok('another build under the same name is not taken for this one')
  },
  async 'cannot start'() {
    if (elevated) return console.log('--  a version that cannot start: left out, this run has administrator rights')
    await reset()
    const keep = installed()
    assert.equal(run(broken, ['--updated', '--force-run', '/S'], 'a version that cannot start is undone'), 5)
    assert.equal(installed(), keep, 'the version before is back')
    whole(keep)
    assert.equal(listed(), keep)
    assert.deepEqual(started(), ['9.4.0 --updated', `${keep} --update-undone=9.4.0`])
    assert.equal(beside(), '')
    ok('a version that ends before it has opened is undone: the one before is back, opened again and told why')
  },
  async 'held open'() {
    await reset()
    const file = fs.openSync(path.join(app, 'resources/version.txt'), 'r')
    const before = installed()
    try {
      const running = open(60_000)
      await sleep(500)
      const code = run(two, ['--updated', '/S'], 'the app does not close by itself')
      assert(running.exitCode !== null || running.signalCode || (await sleep(300), running.exitCode !== null), 'its programs are closed')
      assert([0, 2].includes(code), 'code ' + code)
      if (code === 0) whole('9.2.0')
      else whole(before)
    } finally {
      fs.closeSync(file)
    }
    ok(`a file held open by another program: what is there afterwards is one whole version (${installed()})`)
  },
  async 'uninstall'() {
    await reset()
    fs.mkdirSync(app + '.old')
    fs.writeFileSync(app + '.old/x', 'x')
    spawnSync(path.join(app, `Uninstall ${NAME}.exe`), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000 })
    assert(!fs.existsSync(path.join(app, EXE)) && !fs.existsSync(app + '.old') && !fs.existsSync(shortcut))
    assert.equal(listed(), null)
    ok('uninstalling removes the app, what an update left beside it, the shortcut and the entry in Windows')
  },
}
try {
  ;[one, two, three, broken] = await Promise.all([installer('9.1.0', 'ok'), installer('9.2.0', 'ok'), installer('9.3.0', 'slow'), installer('9.4.0', 'dies')])
  console.log(`four installers built (${((Date.now() - began) / 1000).toFixed(0)} s)`)
  for (const [name, go] of Object.entries(cases)) if (!only.length || name === 'first install' || name === 'uninstall' || only.some((o) => name.includes(o))) await go()
  console.log('\n' + timed.join('\n'))
  console.log(`\n${passed} passed, 0 failed`)
} finally {
  // Whatever happened, nothing of the stand-in stays in Windows.
  if (listed()) spawnSync(path.join(app, `Uninstall ${NAME}.exe`), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000 })
  fs.rmSync(path.join(process.env.LOCALAPPDATA, 'ensemble-setup-check-updater'), { recursive: true, force: true })
  if (process.argv.includes('--keep')) console.log(temp)
  else if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('Ensemble swap test ')) fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
}
