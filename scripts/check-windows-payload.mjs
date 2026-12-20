// Run the production completeness test against the real installer and a supplied
// folder, without executing the installer, repairing files or touching registration.
// On release runners both inputs default to the outputs of electron-builder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const [setup, folder] = process.argv.slice(2)
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const archive = path.resolve(setup || 'dist/Ensemble-Setup-' + version + '.exe')
const installed = path.resolve(folder || 'dist/win-unpacked')
const build = path.resolve('build')
const require = createRequire(import.meta.url)
const compiler = await require('app-builder-lib/out/toolsets/windows').getMakeNsisPath()
assert(fs.statSync(archive).isFile() && fs.statSync(installed).isDirectory())
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'Ensemble payload check '))
try {
  // Only the verifier is compiled. In particular, never include customFiles_x64's second extraction.
  const script = [
    'Unicode true', 'RequestExecutionLevel user', 'SilentInstall silent',
    'Name "Ensemble package check"', 'OutFile "check.exe"', '!include LogicLib.nsh',
    '!define BUILD_RESOURCES_DIR "' + build + '"', '!define APP_64 "' + archive + '"',
    '!define APP_EXECUTABLE_FILENAME "Ensemble.exe"', '!include "' + build + '\\setup-room.nsh"',
    'Var ensMissing', 'Var ensHandle', 'Var ensSize',
    'Section', ' InitPluginsDir', ' StrCpy $INSTDIR "' + installed.replaceAll('$', '$$$$') + '"',
    ' !insertmacro ensembleEmbedChecklist', ' !insertmacro ensembleComplete',
    ' FileOpen $9 "$EXEDIR\\verdict.txt" w', ' FileWriteUTF16LE $9 "result=[$ensMissing]"',
    ' FileClose $9', 'SectionEnd',
  ]
  fs.writeFileSync(path.join(temp, 'check.nsi'), '\ufeff' + script.join('\r\n'))
  const options = { cwd: temp, windowsHide: true, stdio: 'inherit', timeout: 180000 }
  execFileSync(compiler.path, ['/V2', '-WX', 'check.nsi'], { ...options, env: { ...process.env, ...compiler.env } })
  execFileSync(path.join(temp, 'check.exe'), [], options)
  const verdict = fs.readFileSync(path.join(temp, 'verdict.txt'), 'utf16le')
  assert.equal(verdict, 'result=[]', 'Windows package check failed. ' + verdict)
  console.log('OK  Windows setup accepts every file in ' + path.basename(archive) + ' against ' + installed)
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
