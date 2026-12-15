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
  '!define BUILD_RESOURCES_DIR "' + path.join(root, 'build') + '"',
  ...defines,
]
function compile(name, lines) {
  fs.writeFileSync(path.join(temp, name + '.nsi'), [...lines, 'Name "' + name + '"', 'OutFile "' + name + '.exe"'].join('\n'))
  // -WX as the real build does: an unused variable or a bad jump fails here, not in the release.
  execFileSync(compiler, ['/V2', '-WX', name + '.nsi'], { cwd: temp, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] })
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
  const files = { 'Ensemble.exe': 1100000, 'icudtl.dat': 1100000, 'resources/app.asar': 1100000, 'resources.pak': 1100000, 'snapshot_blob.bin': 120000, 'v8_context_snapshot.bin': 120000, 'vk_swiftshader.dll': 50000, 'vulkan-1.dll': 120000 }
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
  const filesCase = (name, sevenZ) =>
    compile(name, [
      ...head(['!define APP_EXECUTABLE_FILENAME "Ensemble.exe"']),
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
  const app = path.join(temp, 'app')
  const lay = (except = {}) => {
    fs.rmSync(app, { recursive: true, force: true })
    for (const [f, size] of Object.entries(files)) {
      if (except[f] === 'missing') continue
      fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true })
      fs.copyFileSync(path.join(pack, f), path.join(app, f))
      if (except[f] === 'empty') fs.truncateSync(path.join(app, f), 0)
      void size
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
