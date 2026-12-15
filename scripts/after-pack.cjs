// electron-builder afterPack hook (electron-builder.yml). On Windows it records what a complete install holds, for the
// installer's after-copy check in build/setup-room.nsh: how many files the app has and how many bytes they add up to.
// A file the unpacker skipped lowers the count; a file cut short lowers the total. Signing runs after this hook and only
// ever adds bytes, so the installer compares with "at least". The record names its version, and the installer ignores a
// record left over from another version (a later build with --prepackaged does not run this hook).
const fs = require('node:fs')
const path = require('node:path')

/** Files and total bytes under a folder, every level. */
function measure(dir) {
  let files = 0
  let bytes = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const inner = measure(full)
      files += inner.files
      bytes += inner.bytes
    } else if (entry.isFile()) {
      files++
      bytes += fs.statSync(full).size
    }
  }
  return { files, bytes }
}

/** The NSIS defines for a packed app folder. */
function record(appDir, version) {
  const { files, bytes } = measure(appDir)
  return [
    '; Written by scripts/after-pack.cjs for one build: what a complete install of it holds (build/setup-room.nsh).',
    `!define ENSEMBLE_APP_VERSION "${version}"`,
    `!define ENSEMBLE_APP_FILES ${files}`,
    `!define ENSEMBLE_APP_KB ${Math.floor(bytes / 1024)}`,
    '',
  ].join('\r\n')
}

async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const version = context.packager.appInfo.version
  const out = path.join(context.packager.info.buildResourcesDir, 'app-files.nsh')
  fs.writeFileSync(out, record(context.appOutDir, version))
  console.log(`  • recorded the complete install for the installer's check  file=${out}`)
}

module.exports = afterPack
module.exports.default = afterPack
module.exports.record = record
module.exports.measure = measure
