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
const cache = path.join(process.env.LOCALAPPDATA, 'electron-builder/Cache')
const compiler = path.join(cache, 'nsis/nsis-3.0.4.1/makensis.exe')
const plugins = path.join(cache, 'nsis/nsis-resources-3.4.1/plugins/x86-unicode')
const sevenZip = fs.readdirSync(path.join(cache, '7zip@1.0.0')).map(d => path.join(cache, '7zip@1.0.0', d, 'bin/7za.exe')).find(f => fs.existsSync(f))
assert(sevenZip, 'the builder caches 7za.exe under electron-builder/Cache/7zip@1.0.0')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'Ensemble room test '))
fs.mkdirSync(path.join(temp, 'res-none'))
const { record } = require(path.join(root, 'scripts', 'after-pack.cjs'))
let passed = 0
const ok = (what) => { passed++; console.log('OK  ' + what) }

const flags = new NsisScriptGenerator()
flags.flags(['updated', 'force-run'])
const head = (defines, resources = path.join(temp, 'res-none')) => [
  'Unicode true', 'RequestExecutionLevel user', 'SilentInstall silent', 'AutoCloseWindow true',
  '!addincludedir "' + templates + '\\include"',
  '!addplugindir /x86-unicode "' + plugins + '"',
  '!include LogicLib.nsh', '!include x64.nsh', '!include StdUtils.nsh', '!include UAC.nsh',
  flags.build(), '!define ONE_CLICK', '!define ENSEMBLE_ROOM_TEST',
  // Never the repository's build folder: a local build may have left an app-files.nsh there.
  '!define BUILD_RESOURCES_DIR "' + resources + '"', '!define VERSION "harness"',
  ...defines,
]
function compile(name, lines) {
  fs.writeFileSync(path.join(temp, name + '.nsi'), [...lines, 'Name "' + name + '"', 'OutFile "' + name + '.exe"'].join('\n'))
  // -WX as the real build does: an unused variable or a bad jump fails here, not in the release.
  try {
    execFileSync(compiler, ['/V2', '-WX', name + '.nsi'], { cwd: temp, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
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
  const files = { 'Ensemble.exe': 1100000, 'ffmpeg.dll': 300000, 'icudtl.dat': 1100000, 'locales/en-US.pak': 2000, 'locales/empty.pak': 0, 'resources/app.asar': 1100000, 'resources.pak': 1100000, 'snapshot_blob.bin': 120000, 'v8_context_snapshot.bin': 120000, 'vk_swiftshader.dll': 50000, 'vulkan-1.dll': 120000 }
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
  // The build hook's record of this "app", as a real Windows build writes it next to setup-room.nsh.
  const bytes = Object.values(files).reduce((a, b) => a + b, 0)
  const written = record(pack, 'harness')
  assert(written.includes('!define ENSEMBLE_APP_FILES 11') && written.includes(`!define ENSEMBLE_APP_KB ${Math.floor(bytes / 1024)}`) && written.includes('!define ENSEMBLE_APP_VERSION "harness"'), written)
  ok('the build hook records every file and their total size, with the version')
  const res = path.join(temp, 'res')
  fs.mkdirSync(res)
  fs.writeFileSync(path.join(res, 'app-files.nsh'), written)
  const stale = path.join(temp, 'res-stale')
  fs.mkdirSync(stale)
  fs.writeFileSync(path.join(stale, 'app-files.nsh'), '!define ENSEMBLE_APP_VERSION "6.9.9"\r\n!define ENSEMBLE_APP_FILES 999\r\n!define ENSEMBLE_APP_KB 999999\r\n')
  const filesCase = (name, sevenZ, resources = res) =>
    compile(name, [
      ...head(['!define APP_EXECUTABLE_FILENAME "Ensemble.exe"'], resources),
      '!include "' + path.join(root, 'build', 'setup-room.nsh') + '"',
      'Var packageArch',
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
  filesCase('files-stale', 'whole.7z', stale)
  filesCase('files-unrecorded', 'whole.7z', path.join(temp, 'res-none'))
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
  assert(r.code === 0 && r.told === '' && same('ffmpeg.dll'), `a missing file in the middle (the last file present) is found by the count and restored: ${r.told}`)
  lay({ 'locales/en-US.pak': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && same('locales/en-US.pak'), 'a missing 2 KB file in a subfolder is found and restored')
  lay({ 'locales/empty.pak': 'missing' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && fs.existsSync(path.join(app, 'locales/empty.pak')), 'a missing empty file (no bytes lost) is found by the count and restored')
  lay({ 'Ensemble.exe': 'short' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert(r.code === 0 && same('Ensemble.exe'), 'Ensemble.exe cut short, still above its minimum size, is found by the total size and restored')
  ok('every file counts: a missing file in the middle or in a subfolder, and a file cut short, are found and restored')

  lay({ 'ffmpeg.dll': 'blocked' })
  r = run('files-repair', ['--updated', '/S', '--force-run'])
  assert.equal(r.code, 3, `a file the unpacker cannot write even in place stops the install: ${r.told}`)
  assert(!r.wentOn && /could not finish installing: some of its files are incomplete, usually because the disk is full/.test(r.told), r.told)
  ok('a file that cannot be written even in place (a folder holds its name, as in the review): stops and says so, does not go on')

  lay()
  assert(run('files-stale', ['--updated', '/S', '--force-run']).code === 0, 'a record for another version is ignored')
  lay({ 'ffmpeg.dll': 'missing' })
  assert(run('files-unrecorded', ['--updated', '/S', '--force-run']).code === 0, 'without a record the named files still decide')
  ok('a record left from another version is ignored; a build without one falls back to the named files')

  lay({ 'v8_context_snapshot.bin': 'missing' })
  r = run('files-broken', ['--updated', '/S', '--force-run'])
  assert.equal(r.code, 3, 'stops with error level 3')
  assert(!r.wentOn, 'nothing after the check runs (no launch of a program that cannot start)')
  assert.match(r.told, /could not finish installing: v8_context_snapshot\.bin is missing, usually because the disk is full\.[\s\S]*run the installer again:\s*\r?\n?.*files-broken\.exe/)
  ok('when the archive itself cannot supply the file: says which, and where the installer is, and does not go on')

  console.log(`\n${passed} passed, 0 failed`)
} finally {
  if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('Ensemble room test ')) {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
