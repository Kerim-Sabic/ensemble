// Compile the installed builder's actual final launch section. No registry,
// shortcuts outside this scratch folder, installed apps, or user data involved.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'Ensemble restart test '))
const read = file => fs.readFileSync(path.join(templates, file), 'utf8')
const macro = name => read('common.nsh').split('!macro ' + name)[1].split('!macroend')[0]
const launch = read('installSection.nsh').split('!insertmacro addDesktopLink $keepShortcuts')[1]
assert.match(launch, /!insertmacro customInstall/)
const flags = new NsisScriptGenerator()
flags.flags(['updated', 'force-run'])
function compile(name, body) {
  fs.writeFileSync(path.join(temp, name + '.nsi'), [
    'Unicode true', 'RequestExecutionLevel user', 'Name "Test fixture"',
    'OutFile "' + name + '.exe"', 'SilentInstall silent', 'AutoCloseWindow true', body,
  ].join('\n'))
  execFileSync(compiler.path, ['/V2', name + '.nsi'], { cwd: temp, env: { ...process.env, ...compiler.env }, windowsHide: true, stdio: 'inherit' })
}
try {
  for (const name of ['new app', 'old app']) compile(name, [
    'Section',
    ' FileOpen $0 "$EXEDIR\\observed.txt" a',
    ' FileSeek $0 0 END',
    ' FileWrite $0 "$CMDLINE$\\r$\\n"',
    ' FileClose $0',
    'SectionEnd',
  ].join('\n'))
  compile('update', [
    '!addincludedir "' + templates + '\\include"',
    '!addplugindir /x86-unicode "' + plugins + '"',
    // setup.nsh includes setup-room.nsh from here, as the builder's own -DBUILD_RESOURCES_DIR does.
    '!define BUILD_RESOURCES_DIR "' + path.join(root, 'build') + '"',
    '!include LogicLib.nsh', '!include StdUtils.nsh', '!include UAC.nsh',
    flags.build(), '!define ONE_CLICK', '!define RUN_AFTER_FINISH',
    '!define APP_EXECUTABLE_FILENAME "new app.exe"',
    '!macro StartApp' + macro('StartApp') + '!macroend',
    '!macro quitSuccess' + macro('quitSuccess') + '!macroend',
    '!include "' + root + '\\build\\setup.nsh"',
    'Var newStartMenuLink', 'Var launchLink',
    'Section',
    ' StrCpy $INSTDIR "$EXEDIR"',
    ' SetOutPath "$INSTDIR"',
    ' StrCpy $newStartMenuLink "$EXEDIR\\stale.lnk"',
    ' CreateShortcut "$newStartMenuLink" "$EXEDIR\\old app.exe"',
    launch, 'SectionEnd',
  ].join('\n'))
  const run = (args) => execFileSync(path.join(temp, 'update.exe'), ['--updated', '/S', ...args], { cwd: temp, windowsHide: true })
  const output = path.join(temp, 'observed.txt')
  run([])
  await sleep(600)
  assert(!fs.existsSync(output), 'An ordinary quit must not reopen the app')
  console.log('OK  install on quit stays closed')
  run(['--force-run'])
  for (let i = 0; i < 100 && !fs.existsSync(output); i++) await sleep(80)
  await sleep(500)
  const records = fs.existsSync(output) ? fs.readFileSync(output, 'utf8').trim().split(/\r?\n/) : []
  console.log('Test launches:', records.map(line => path.basename(line)))
  assert.equal(records.length, 1, 'Restart now must launch exactly once')
  assert.match(records[0], /\\new app\.exe"? --updated$/, 'Restart now must open the updated executable even with a stale shortcut')
  console.log('OK  Restart now launches the updated executable exactly once with --updated')

  // Restart now shows the installer's window even when an older version starts it with /S (setup.nsh, customInit).
  // The fixture records whether it ended up silent and stops in .onInit, before any window could appear.
  compile('init', [
    '!addincludedir "' + templates + '\\include"',
    '!addplugindir /x86-unicode "' + plugins + '"',
    '!define BUILD_RESOURCES_DIR "' + path.join(root, 'build') + '"',
    '!include LogicLib.nsh', '!include StdUtils.nsh', '!include UAC.nsh',
    flags.build(), '!define ONE_CLICK',
    '!define APP_EXECUTABLE_FILENAME "new app.exe"',
    '!macro quitSuccess' + macro('quitSuccess') + '!macroend',
    '!include "' + root + '\\build\\setup.nsh"',
    'Function .onInit',
    ' !insertmacro customInit',
    ' FileOpen $0 "$EXEDIR\\mode.txt" w',
    ' IfSilent 0 +3',
    ' FileWrite $0 "silent"',
    ' Goto +2',
    ' FileWrite $0 "window"',
    ' FileClose $0',
    ' Abort',
    'FunctionEnd',
    'Section', 'SectionEnd',
  ].join('\n'))
  const mode = (args) => {
    fs.rmSync(path.join(temp, 'mode.txt'), { force: true })
    spawnSync(path.join(temp, 'init.exe'), args, { cwd: temp, windowsHide: true })
    return fs.readFileSync(path.join(temp, 'mode.txt'), 'utf8')
  }
  assert.equal(mode(['--updated', '/S', '--force-run']), 'window', 'Restart now from an older version (silent) must show the installer')
  assert.equal(mode(['--updated', '--force-run']), 'window', 'Restart now from 7.0.2 on shows the installer')
  assert.equal(mode(['--updated', '/S']), 'silent', 'An update on a plain quit stays silent')
  assert.equal(mode(['/S']), 'silent', 'A silent manual install stays silent')
  console.log('OK  Restart now shows the installer window even when started silently; an update on quit stays silent')
} finally {
  if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('Ensemble restart test ')) {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
