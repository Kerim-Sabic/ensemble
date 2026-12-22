// Compile build/setup-room.nsh with the builder's own makensis and plugins and run every case in a scratch
// folder: no registry, no shortcuts, no installed app, no user data. ENSEMBLE_ROOM_TEST makes the messages go to
// told.txt instead of a message box. Run: node scripts/check-windows-room.mjs (Windows only).
//
// Why (15 Dec 2026, 7.0.0): a silent update on a nearly full disk copied only part of the app, so Ensemble.exe was
// there without its V8 startup snapshot and could not start. See the head of build/setup-room.nsh.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { NsisScriptGenerator } = require('app-builder-lib/out/targets/nsis/nsisScriptGenerator')
const root = process.cwd()
const templates = path.join(root, 'node_modules/app-builder-lib/templates/nsis')
const { getMakeNsisPath, getNsisPluginsPath } = require('app-builder-lib/out/toolsets/windows')
const compiler = await getMakeNsisPath()
const plugins = path.join(await getNsisPluginsPath(), 'x86-unicode')
const sevenZip = await require('app-builder-lib/out/toolsets/7zip').getPath7za()
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'Ensemble room test '))
const { checklist } = require('./windows-payload.cjs')
let passed = 0
const ok = (what) => { passed++; console.log('OK  ' + what) }

const flags = new NsisScriptGenerator()
flags.flags(['updated', 'force-run'])
const head = (defines) => [
  'Unicode true', 'RequestExecutionLevel user', 'SilentInstall silent', 'AutoCloseWindow true',
  '!addincludedir "' + templates + '\\include"',
  '!addplugindir /x86-unicode "' + plugins + '"',
  '!include LogicLib.nsh', '!include x64.nsh', '!include StdUtils.nsh', '!include UAC.nsh',
  flags.build(), '!define ONE_CLICK', '!define ENSEMBLE_ROOM_TEST',
  '!define BUILD_RESOURCES_DIR "' + path.join(root, 'build') + '"', '!define VERSION "harness"',
  ...defines,
]
function compile(name, lines) {
  fs.writeFileSync(path.join(temp, name + '.nsi'), [...lines, 'Name "' + name + '"', 'OutFile "' + name + '.exe"'].join('\n'))
  // -WX as the real build does: an unused variable or a bad jump fails here, not in the release.
  try {
    execFileSync(compiler.path, ['/V2', '-WX', name + '.nsi'], { cwd: temp, env: { ...process.env, ...compiler.env }, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    throw new Error(`makensis failed on ${name}:
${e.stdout || ''}${e.stderr || ''}`)
  }
}
function run(name, args) {
  for (const f of ['told.txt', 'observed.txt', 'went-on.txt']) fs.rmSync(path.join(temp, f), { force: true })
  const r = spawnSync(path.join(temp, name + '.exe'), args, { cwd: temp, windowsHide: true })
  const read = (f) => (fs.existsSync(path.join(temp, f)) ? fs.readFileSync(path.join(temp, f), 'utf8').trim() : '')
  return { code: r.status, told: read('told.txt'), wentOn: read('went-on.txt') !== '' }
}
const wentOn = [' FileOpen $1 "$EXEDIR\\went-on.txt" w', ' FileWrite $1 "yes"', ' FileClose $1']

try {
  // ── 1. Room, before anything is touched ──
  // The installed app stand-in records each time it is opened.
  compile('installed', ['Unicode true', 'RequestExecutionLevel user', 'SilentInstall silent', 'Section', ' FileOpen $0 "$EXEDIR\\..\\observed.txt" a', ' FileSeek $0 0 END', ' FileWrite $0 "$CMDLINE$\\r$\\n"', ' FileClose $0', 'SectionEnd'])
  fs.mkdirSync(path.join(temp, 'room'))
  const roomCase = (name, appMB, exe = 'Ensemble.exe') =>
    compile(name, [
      ...head(['!define APP_EXECUTABLE_FILENAME "' + exe + '"', '!define ENSEMBLE_ROOM_TEST_APP_MB ' + appMB]),
      '!include "' + path.join(root, 'build', 'setup-room.nsh') + '"',
      'Section', ' StrCpy $INSTDIR "$EXEDIR\\room"', ' InitPluginsDir', ' !insertmacro ensembleRoomCheck', ...wentOn, 'SectionEnd',
    ])
  fs.copyFileSync(path.join(temp, 'installed.exe'), path.join(temp, 'room', 'Ensemble.exe'))
  const freeMB = Math.floor((fs.statfsSync(temp).bavail * fs.statfsSync(temp).bsize) / 1048576)
  roomCase('room-short', 2000000000 / 1000) // 2,000,000 MB: no disk here has 2.9 TB free
  roomCase('room-ok', 1)

  const opened = async () => {
    const f = path.join(temp, 'observed.txt')
    for (let i = 0; i < 60 && !fs.existsSync(f); i++) await sleep(80)
    await sleep(300)
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split(/\r?\n/) : []
  }
  let r = run('room-short', ['--updated', '/S', '--force-run'])
  assert.equal(r.code, 2, 'stops with error level 2')
  assert(!r.wentOn, 'nothing after the check runs')
  assert.match(r.told, /could not install the update, so nothing was changed/)
  assert.match(r.told, /needs about \d+\.\d GB free on [A-Z]: and \d+\.\d GB is free\. Free up some space, then choose Restart again/)
  const launches = await opened()
  assert.equal(launches.length, 1, 'the installed version is opened again exactly once')
  assert.match(launches[0], /room\\Ensemble\.exe"?\s*$/)
  ok('Restart now without room: says why with both sizes, changes nothing, opens the installed version again once')

  r = run('room-short', ['--updated', '/S'])
  assert.equal(r.code, 2)
  assert.equal(r.told, '', 'nobody is waiting after a plain quit: no message')
  assert.equal((await opened()).length, 0, 'a plain quit does not reopen')
  ok('install on quit without room: silent, nothing changed, stays closed')

  r = run('room-short', ['/S'])
  assert.equal(r.code, 2)
  assert.match(r.told, /needs about \d+\.\d GB free on [A-Z]: to install and \d+\.\d GB is free\.[\s\S]*run this installer again/)
  ok('a manual install without room says how much to free')

  r = run('room-ok', ['--updated', '/S', '--force-run'])
  assert.equal(r.code, 0)
  assert(r.wentOn && r.told === '', 'with room it goes on, silently')
  ok('with room the update goes on with no message')

  // The numbers: need = app x 1.3 + 300 MB, plus the app again on a first install (nothing old to free).
  // With app = (free - 300) / 1.8 an update fits and a first install does not, on this very disk.
  const appMB = Math.floor((freeMB - 300) / 1.8)
  roomCase('room-update-fits', appMB)
  roomCase('room-fresh-short', appMB, 'NotInstalled.exe')
  assert.equal(run('room-update-fits', ['--updated', '/S', '--force-run']).code, 0)
  r = run('room-fresh-short', ['/S'])
  assert.equal(r.code, 2)
  const need = Math.floor((appMB * 13) / 10) + 300 + appMB
  const gb = (mb) => `${Math.floor(mb / 1024)}.${Math.floor(((mb % 1024) * 10) / 1024)} GB`
  assert(r.told.includes(`about ${gb(need)} free`), `first install needs ${gb(need)}: ${r.told}`)
  const said = Number(/and (\d+\.\d) GB is free/.exec(r.told)?.[1])
  assert(Math.abs(said - freeMB / 1024) < 1, `free space read by NSIS (${said} GB) matches Node's (${(freeMB / 1024).toFixed(1)} GB)`)
  ok(`sizes: update needs app x 1.3 + 300 MB, first install also the app (${gb(need)}); free space matches the disk (${said} GB)`)

  // ── 2. Every file in place after copying ──
  const pack = path.join(temp, 'pack')
  const files = { 'Ensemble.exe': 1100000, 'ffmpeg.dll': 300000, 'icudtl.dat': 1100000, 'locales/en-US.pak': 2000, 'locales/empty.pak': 0, 'locales/Žuta $1 日本語.pak': 55, 'resources/app.asar': 1100000, 'resources.pak': 1100000, 'snapshot_blob.bin': 120000, 'v8_context_snapshot.bin': 120000, 'vk_swiftshader.dll': 50000, 'vulkan-1.dll': 120000 }
  for (const [f, size] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(pack, f)), { recursive: true })
    fs.writeFileSync(path.join(pack, f), crypto.randomBytes(size))
  }
  const archive = (name, skip = []) => {
    const list = Object.keys(files).filter(f => !skip.includes(f))
    execFileSync(sevenZip, ['a', '-t7z', '-mx=1', path.join(temp, name), ...list], { cwd: pack, windowsHide: true, stdio: 'ignore' })
  }
  archive('whole.7z')
  archive('broken.7z', ['v8_context_snapshot.bin'])
  // Model the 7.0.4 mismatch. These bytes are in the staging directory but never shipped.
  fs.writeFileSync(path.join(pack, 'example.mp4'), Buffer.alloc(5126335))
  const rawList = execFileSync(sevenZip, ['l', '-slt', '-ba', '-sccUTF-8', path.join(temp, 'whole.7z')], { windowsHide: true, encoding: 'utf8' })
  const entries = checklist(rawList)
  assert(!entries.includes('example.mp4'))
  assert(entries.includes('0x00000000 locales\\empty.pak\r\n'))
  assert(entries.includes('0x00000037 locales\\Žuta $1 日本語.pak\r\n'))
  assert.equal(entries.split('\r\n').length, Object.keys(files).length + 2)
  assert.throws(() => checklist(''), /Invalid/)
  assert.throws(() => checklist(rawList.replace('Ensemble.exe', '..\\invalid')), /Unsupported/)
  assert.throws(() => checklist(rawList.trimEnd() + '\r\n\r\n' + rawList), /Duplicate/)
  assert.throws(() => checklist(rawList.replace('app.asar', 'not-an-app')), /No Ensemble/)
  ok('the actual archive determines the list, with empty and Unicode files, and invalid listings fail the build')
  const filesCase = (name, sevenZ) =>
    compile(name, [
      ...head(['!define APP_EXECUTABLE_FILENAME "Ensemble.exe"', '!define APP_64 "' + path.join(temp, 'whole.7z') + '"']),
      '!include "' + path.join(root, 'build', 'setup-room.nsh') + '"',
      '!insertmacro ensembleFileCheck', 'Var packageArch',
      'Section', ' StrCpy $INSTDIR "$EXEDIR\\app"', ' InitPluginsDir', ' StrCpy $packageArch "64"',
      ' File "/oname=$PLUGINSDIR\\app-64.7z" "' + path.join(temp, sevenZ) + '"',
      // What the failed update left: a temporary copy still in place, and the folder without its last files.
      ' CreateDirectory "$PLUGINSDIR\\7z-out"', ' FileOpen $1 "$PLUGINSDIR\\7z-out\\junk" w', ' FileClose $1',
      ' SetOutPath $INSTDIR',
      ' !insertmacro customFiles_x64',
      ' ${ifNot} ${FileExists} "$PLUGINSDIR\\7z-out\\junk"', '  FileOpen $1 "$EXEDIR\\temp-gone.txt" w', '  FileClose $1', ' ${endIf}',
      ...wentOn, 'SectionEnd',
    ])
  filesCase('files-repair', 'whole.7z')
  filesCase('files-broken', 'broken.7z')
  const app = path.join(temp, 'app')
  const lay = (except = {}) => {
    fs.rmSync(app, { recursive: true, force: true })
    for (const [f, size] of Object.entries(files)) {
      if (except[f] === 'missing') continue
      fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true })
      fs.copyFileSync(path.join(pack, f), path.join(app, f))
      if (except[f] === 'empty') fs.truncateSync(path.join(app, f), 0)
      if (except[f] === 'short') fs.truncateSync(path.join(app, f), Math.floor(size * 0.95))
      if (except[f] === 'blocked') { fs.rmSync(path.join(app, f)); fs.mkdirSync(path.join(app, f)); fs.writeFileSync(path.join(app, f, 'held'), 'x') }
    }
  }
  const same = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(app, f))).digest('hex') === crypto.createHash('sha256').update(fs.readFileSync(path.join(pack, f))).digest('hex')

  lay()
  fs.rmSync(path.join(temp, 'temp-gone.txt'), { force: true })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && r.wentOn && r.told === '', 'a complete folder passes untouched')
  assert(!fs.existsSync(path.join(temp, 'temp-gone.txt')), 'a complete folder keeps the temporary copy (nothing to repair)')
  ok('a complete install passes, nothing redone')

  lay({ 'snapshot_blob.bin': 'missing', 'v8_context_snapshot.bin': 'missing', 'vk_swiftshader.dll': 'missing', 'vulkan-1.dll': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && r.wentOn && r.told === '', `repaired silently: ${r.told}`)
  assert(['snapshot_blob.bin', 'v8_context_snapshot.bin', 'vulkan-1.dll', 'vk_swiftshader.dll'].every(same), 'the missing files are back, byte for byte')
  assert(fs.existsSync(path.join(temp, 'temp-gone.txt')), 'the temporary copy is deleted first, to free its space')
  ok("7.0.0's failure (the archive's last files missing): the temporary copy is deleted and the files come back byte for byte")

  lay({ 'v8_context_snapshot.bin': 'empty' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && same('v8_context_snapshot.bin'), 'an empty startup snapshot is replaced')
  ok('an empty startup snapshot is replaced')

  // investors' review: Nsis7z skips a file it cannot write and goes on, and a file cut short keeps its name.
  lay({ 'ffmpeg.dll': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && r.told === '' && same('ffmpeg.dll'), `a missing file in the middle (the last file present) is found and restored: ${r.told}`)
  lay({ 'locales/en-US.pak': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && same('locales/en-US.pak'), 'a missing 2 KB file in a subfolder is found and restored')
  lay({ 'locales/empty.pak': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && fs.existsSync(path.join(app, 'locales/empty.pak')), 'a missing empty file (no bytes lost) is found and restored')
  lay({ 'Ensemble.exe': 'short' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && same('Ensemble.exe'), 'Ensemble.exe cut short, still above its minimum size, is found and restored')
  ok('every file counts: a missing file in the middle or in a subfolder, and a file cut short, are found and restored')

  lay({ 'ffmpeg.dll': 'blocked' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert.equal(r.code, 3, `a file the unpacker cannot write even in place stops the install: ${r.told}`)
  assert(!r.wentOn && /A folder is blocking the file ffmpeg\.dll/.test(r.told) && !r.told.includes('disk is full'), r.told)
  ok('a file that cannot be written even in place (a folder holds its name, as in the review): stops and says so, does not go on')

  lay()
  fs.writeFileSync(path.join(app, 'personal.txt'), 'leave alone')
  fs.truncateSync(path.join(app, 'locales/en-US.pak'), files['locales/en-US.pak'] - 1)
  r = run('files-repair', ['/S'])
  assert(r.code === 0 && r.wentOn && same('locales/en-US.pak'), 'even a one-byte shortage is repaired')
  assert.equal(fs.readFileSync(path.join(app, 'personal.txt'), 'utf8'), 'leave alone')
  ok('one byte missing on a fresh install is detected despite extra files, which are preserved')

  lay({ 'locales/Žuta $1 日本語.pak': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && r.wentOn && same('locales/Žuta $1 日本語.pak'), 'Unicode paths and dollar signs survive a repair')
  ok('restores files whose names contain spaces, Unicode and literal NSIS variables')

  lay({ 'v8_context_snapshot.bin': 'missing' })
  r = run('files-broken', ['--updated', '/S', '--force-run'])
  assert.equal(r.code, 3, 'stops with error level 3')
  assert(!r.wentOn, 'nothing after the check runs (no launch of a program that cannot start)')
  assert.match(r.told, /could not finish installing\.[\s\S]*v8_context_snapshot\.bin is missing\.[\s\S]*run the installer again\.[\s\S]*files-broken\.exe/)
  ok('when the archive itself cannot supply the file: says which, and where the installer is, and does not go on')

  console.log(`\n${passed} passed, 0 failed`)
} finally {
  if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('Ensemble room test ')) {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
