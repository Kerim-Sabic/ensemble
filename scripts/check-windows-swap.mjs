// The Windows installer from end to end, with a stand-in app: first install, an update, one made ready while the app
// runs, one that is cut off while the folders change names, a version that cannot start and what the next quit does with
// it, an app that was opened again meanwhile, a folder that is held open, unpacking that fails, a damaged package, uninstalling, a folder that
// holds other things.
//
// The installers are built by electron-builder from electron-builder.yml and build/*.nsh as the real one is, but under a
// name, an id and a folder of their own ("Ensemble Setup Check", in the temp folder). They are installed for real and
// killed halfway, so this runs on GitHub's throwaway machines only: the release workflow, and "Windows setup" by hand.
import './github-machine-only.mjs'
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
const FOLDER = 'ens-check'
const app = path.join(temp, 'Programs', FOLDER)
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
const beside = () => fs.readdirSync(path.dirname(app)).sort().map((f) => f.replace(FOLDER, '')).join(' ').trim()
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
/** What it left for the app when it changed nothing. */
const keptFile = path.join(process.env.LOCALAPPDATA, 'ensemble-setup-check-updater', 'not-installed.txt')
const keptNote = () => fs.readFileSync(keptFile, 'utf8')
/** What the installer left with Windows for the next sign-in, should it be cut off. */
const RUN_ONCE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'
const wayBack = () => {
  const r = spawnSync('reg', ['query', RUN_ONCE], { encoding: 'utf8', windowsHide: true })
  const found = (r.stdout || '').split(/\r?\n/).map((l) => /^\s+(.+?)\s{2,}REG_SZ\s{2,}(.*)$/.exec(l)).find((m) => m && m[2].includes(FOLDER))
  return found ? { name: found[1], line: found[2] } : null
}
/** The line as Windows runs it at a sign-in. A machine here does not outlive a restart, so the sign-in itself is not tried. */
const signIn = ({ line }) => {
  const [, program, rest] = /^(\S+) (.*)$/.exec(line)
  return spawnSync(program, [rest], { cwd: os.homedir(), windowsHide: true, timeout: 20_000, windowsVerbatimArguments: true }).status
}
const forget = ({ name }) => spawnSync('reg', ['delete', RUN_ONCE, '/v', name, '/f'], { stdio: 'ignore', windowsHide: true })
/** What starts with Windows: the stand-in, under its id as Electron writes it, and another program of a like name. */
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const ID = 'app.ensemble.setupcheck'
const OTHER = 'ensemble setup check, another program'
const starts = () => (spawnSync('reg', ['query', RUN], { encoding: 'utf8', windowsHide: true }).stdout || '').split(/\r?\n/).map((l) => /^\s+(.+?)\s{2,}REG_SZ/.exec(l)?.[1]).filter((n) => n === ID || n === OTHER).sort()
const startsWithWindows = () => {
  for (const [name, exe] of [[ID, path.join(app, EXE)], [OTHER, 'C:\\Other\\' + EXE]]) spawnSync('reg', ['add', RUN, '/v', name, '/d', `"${exe}"`, '/f'], { stdio: 'ignore', windowsHide: true })
}
const kept = path.join(process.env.LOCALAPPDATA, 'ensemble-setup-check-updater')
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
/**
 * After the uninstaller. Started with "_?=", so that it can be waited for, it runs from the app's own folder and cannot
 * delete itself: it is the one thing that may be left. Anything else is a fault. Then the folder goes, for the next check.
 */
const nothingLeft = () => {
  const left = fs.existsSync(app) ? fs.readdirSync(app, { recursive: true }).map(String) : []
  assert.deepEqual(left.filter((f) => f !== `Uninstall ${NAME}.exe`), [], 'the uninstaller took everything of the app with it')
  fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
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
    assert.deepEqual(started(), ['9.3.0 --updated --first-start'], 'opened once, as updated, and told that it is watched')
    assert(!fs.existsSync(path.join(app, 'first-start.txt')) && listed() === '9.3.0')
    ok('Restart after that only swaps: the new version opens once')
  },
  async 'cut off'() {
    await reset()
    const was = installed()
    const [next, to] = was === '9.3.0' ? [two, '9.2.0'] : [three, '9.3.0']
    /** Starts the update with one file held open, and kills the installer as soon as WHEN is true, as a power cut would. */
    const cut = async (file, when, what) => {
      const held = fs.openSync(file, 'r')
      try {
        const setup = spawn(next, ['--updated', '/S', '/D=' + app], { env, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true })
        const t = Date.now()
        while (!when() && setup.exitCode === null && Date.now() - t < 60_000) await sleep(20)
        const seen = when()
        spawnSync('taskkill', ['/F', '/T', '/PID', String(setup.pid)], { stdio: 'ignore', windowsHide: true })
        assert(seen && setup.exitCode === null, `${what}: the installer was at that point, exit code ${setup.exitCode}\n${notes()}`)
        await sleep(500)
      } finally {
        fs.closeSync(held)
      }
    }

    // Before the first folder is moved: the app's own folder is busy, and the line is already there.
    await cut(path.join(app, 'resources/version.txt'), () => !!wayBack(), 'before the first folder is moved')
    const early = wayBack()
    assert(early.name.startsWith('!'), 'Windows takes the line away only after it has run: ' + early.name)
    assert(early.line.length <= 260, `${early.line.length} characters`)
    assert.equal(signIn(early), 0)
    assert.equal(beside(), '.next')
    whole(was)
    forget(early)
    ok('cut off before a folder is moved: the line for the next sign-in changes nothing')

    // Between the two: the new version's folder is busy, so for a moment there is no app at all.
    await cut(path.join(app + '.next', 'resources/version.txt'), () => !fs.existsSync(app) && fs.existsSync(app + '.old'), 'between the two')
    const line = wayBack()
    assert.deepEqual(line, early)
    assert(!fs.existsSync(app), 'there is no app now')
    // A virus scanner may still be looking at the folder. Windows keeps a line that failed for the next sign-in.
    let tries = 1
    while (signIn(line) !== 0 && tries < 10) (tries++, await sleep(500))
    if (tries > 1) console.log(`    the line had to run ${tries} times`)
    whole(was)
    assert.equal(beside(), '.next', 'the old version has its name back')
    assert.equal(listed(), was)
    clear()
    await new Promise((r) => open(0).once('exit', r))
    assert.deepEqual(started(), [was + ' --stay=0'], 'and it opens')
    assert.equal(signIn(line), 0)
    whole(was)
    assert.equal(beside(), '.next')
    ok('cut off between the two: the line brings the old version back, it opens, and the line run again changes nothing')

    // Only a whole old version is brought back.
    fs.renameSync(app, app + '-kept')
    fs.mkdirSync(app + '.old/resources', { recursive: true })
    fs.copyFileSync(path.join(app + '-kept', EXE), path.join(app + '.old', EXE))
    signIn(line)
    assert(!fs.existsSync(app), 'an old version without its code is left alone')
    fs.rmSync(app + '.old', { recursive: true })
    signIn(line)
    assert(!fs.existsSync(app), 'nothing to bring back')
    fs.renameSync(app + '-kept', app)

    // The next update goes through with the line still there, and takes it away. Run after that, it does no harm.
    assert.equal(run(next, ['--updated', '/S']), 0)
    whole(to)
    assert.equal(wayBack(), null, 'nothing is left for the next sign-in')
    assert.equal(fs.readFileSync(app + '.old/resources/version.txt', 'utf8'), was)
    assert.equal(signIn(line), 0)
    whole(to)
    assert.equal(fs.readFileSync(app + '.old/resources/version.txt', 'utf8'), was)
    ok('the update after that goes through and takes the line away; the line never replaces a new version that is in place')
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
    assert.deepEqual(started(), ['9.4.0 --updated --first-start', `${keep} --update-undone=9.4.0`])
    assert.equal(beside(), '')
    ok('a version that ends before it has opened is undone: the one before is back, opened again and told why')
    await reset()
    assert.equal(run(broken, ['--updated', '/S'], 'the same one on the next quit'), 5)
    whole(keep)
    assert.equal(beside(), '', 'it is not even unpacked')
    assert.deepEqual(started(), [])
    assert.equal(run(broken, ['--updated', '--force-run', '/S']), 5)
    whole(keep)
    assert.deepEqual(started(), ['9.4.0 --updated --first-start', `${keep} --update-undone=9.4.0`])
    await reset()
    const [next, to] = keep === '9.3.0' ? [two, '9.2.0'] : [three, '9.3.0']
    assert.equal(run(next, ['--updated', '/S']), 0)
    whole(to)
    ok('it is not installed by itself on a later quit; asked for, it is tried again; another version goes in as usual')
  },
  async 'opened again'() {
    await reset()
    const was = installed()
    const [next, to] = was === '9.3.0' ? [two, '9.2.0'] : [three, '9.3.0']
    const running = open(120_000)
    await sleep(500)
    assert.equal(run(next, ['--updated', '/S'], 'an update on quit gives way to an app that was opened again'), 7)
    assert(running.exitCode === null && !running.signalCode, 'the app the person opened goes on')
    whole(was)
    assert.equal(beside(), '.next', 'the new version waits beside it')
    const gone = new Promise((r) => running.once('exit', r))
    running.kill()
    await gone
    assert.equal(run(next, ['--updated', '/S'], 'the quit after that'), 0)
    whole(to)
    ok('an app opened again while an update on quit is at work is left alone, and the next quit installs it')

    // A helper is the same program with a script, and may run as long as another app does. It does not hold updates back.
    await reset()
    const [then, last] = to === '9.3.0' ? [two, '9.2.0'] : [three, '9.3.0']
    const helper = spawn(path.join(app, EXE), [path.join(app, 'resources', 'app.asar', 'out', 'cortex-mcp.js'), '--stay=120000'], { env, cwd: temp, stdio: 'ignore' })
    await sleep(500)
    assert.equal(run(then, ['--updated', '/S'], 'an update on quit with a helper still running'), 0)
    whole(last)
    await sleep(300)
    assert(helper.exitCode !== null || helper.signalCode, 'the helper is closed')
    ok('a helper that another app keeps open does not hold an update back')
  },
  async 'held open'() {
    await reset()
    const file = fs.openSync(path.join(app, 'resources/version.txt'), 'r')
    const before = installed()
    try {
      const running = open(60_000)
      await sleep(500)
      const code = run(before === '9.2.0' ? three : two, ['/S'], 'installed by hand while the app is open and a file is held')
      assert(running.exitCode !== null || running.signalCode || (await sleep(300), running.exitCode !== null), 'its programs are closed')
      assert.equal(code, 8, notes())
      whole(before)
      assert.equal(listed(), before)
      assert.equal(beside(), '.next', 'the new version is whole and waits')
      assert.equal(keptNote(), `${before === '9.2.0' ? '9.3.0' : '9.2.0'} held`)
    } finally {
      fs.closeSync(file)
    }
    ok('a file held open by another program: the version that was there stays whole, and why is written down for the app')
    fs.rmSync(keptFile)
    const [next, to] = before === '9.2.0' ? [three, '9.3.0'] : [two, '9.2.0']
    assert.equal(run(next, ['--updated', '/S'], 'once nothing holds it'), 0)
    whole(to)
    assert(!fs.existsSync(keptFile))
    ok('once nothing holds it any more, the update goes in')
  },
  async 'unpacking fails'() {
    await reset()
    const was = installed()
    const [next, to] = was === '9.3.0' ? [two, '9.2.0'] : [three, '9.3.0']
    // A file nobody else may touch lies where the new version unpacks one of its own, as if a scanner had it.
    const block = path.join(app + '.next', 'resources', 'app.asar')
    fs.mkdirSync(path.dirname(block), { recursive: true })
    fs.writeFileSync(block, 'x')
    const lock = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-C', "$f = [IO.File]::Open($env:ENSEMBLE_LOCK, 'Open', 'Read', 'None'); [Console]::Out.WriteLine('held'); Start-Sleep 300"], { env: { ...process.env, ENSEMBLE_LOCK: block }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
    await new Promise((r) => lock.stdout.once('data', r))
    const over = new Promise((r) => lock.once('exit', r))
    try {
      for (const args of [['--updated', '/S'], ['/S']]) {
        assert.equal(run(next, args, 'the new version cannot be unpacked whole'), 8, notes())
        whole(was)
        assert.equal(listed(), was)
        assert(fs.existsSync(shortcut) && !fs.existsSync(app + '.old'))
        assert.equal(keptNote(), `${to} files`)
        assert.match(notes(), /not installed, the version that is there stays: files\. .*app\.asar/)
      }
      assert.deepEqual(started(), [], 'silently: nothing is opened')
    } finally {
      lock.kill()
      await over
    }
    ok('a new version that cannot be unpacked whole costs nothing: the one that was there stays, and why is written down')
    fs.rmSync(keptFile)
    assert.equal(run(next, ['--updated', '/S'], 'once it can be'), 0)
    whole(to)
    ok('once it can be unpacked, it goes in')
  },
  async 'uninstalled by an installer that puts another version there'() {
    await reset()
    startsWithWindows()
    spawnSync(path.join(app, `Uninstall ${NAME}.exe`), ['/S', '/KEEP_APP_DATA', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000 })
    assert(!fs.existsSync(path.join(app, EXE)))
    assert.equal(starts().length, 2, 'it still starts with Windows')
    assert(fs.existsSync(kept), 'what the updater keeps is kept')
    nothingLeft()
    ok('an installer that takes the old version away leaves the start with Windows and what the updater keeps')
  },
  async 'uninstall'() {
    await reset()
    // The case before took it away.
    assert.equal(run(one, ['/S']), 0)
    whole('9.1.0')
    startsWithWindows()
    fs.mkdirSync(app + '.old')
    fs.writeFileSync(app + '.old/x', 'x')
    spawnSync(path.join(app, `Uninstall ${NAME}.exe`), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000 })
    assert(!fs.existsSync(path.join(app, EXE)) && !fs.existsSync(app + '.old') && !fs.existsSync(shortcut))
    assert.equal(listed(), null)
    assert(!fs.existsSync(kept), 'what the updater kept is gone')
    assert.deepEqual(starts(), [OTHER], 'its own start with Windows is gone, another program’s stays')
    nothingLeft()
    ok('uninstalling removes the app, what updates left, the shortcut, the entry in Windows and the start with Windows')
  },
  async 'uninstalled, then a folder that holds other things'() {
    await reset()
    fs.mkdirSync(path.join(app, 'photos'), { recursive: true })
    fs.writeFileSync(path.join(app, 'photos', 'mine.txt'), 'mine')
    assert.equal(run(one, ['/S']), 0)
    whole('9.1.0')
    assert.equal(fs.readFileSync(path.join(app, 'photos', 'mine.txt'), 'utf8'), 'mine', 'what was there stays where it was')
    assert.equal(beside(), '')
    ok('a folder that already holds other things is not set aside, they stay in their place')
  },
}
try {
  ;[one, two, three, broken] = await Promise.all([installer('9.1.0', 'ok'), installer('9.2.0', 'ok'), installer('9.3.0', 'slow'), installer('9.4.0', 'dies')])
  console.log(`four installers built (${((Date.now() - began) / 1000).toFixed(0)} s)`)
  for (const [name, go] of Object.entries(cases)) if (!only.length || name === 'first install' || name.startsWith('uninstall') || only.some((o) => name.includes(o))) {
    await go()
    assert.equal(wayBack(), null, `${name}: nothing is left for the next sign-in`)
  }
  console.log('\n' + timed.join('\n'))
  console.log(`\n${passed} passed, 0 failed`)
} finally {
  // Whatever happened, nothing of the stand-in stays in Windows.
  if (wayBack()) forget(wayBack())
  for (const name of starts()) spawnSync('reg', ['delete', RUN, '/v', name, '/f'], { stdio: 'ignore', windowsHide: true })
  if (listed()) spawnSync(path.join(app, `Uninstall ${NAME}.exe`), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 60_000 })
  fs.rmSync(path.join(process.env.LOCALAPPDATA, 'ensemble-setup-check-updater'), { recursive: true, force: true })
  if (process.argv.includes('--keep')) console.log(temp)
  else if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('Ensemble swap test ')) fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
}
