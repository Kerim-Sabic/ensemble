// Build time only. Read the finished 7z that makensis will embed, including changes made
// after packing (signing, resource editing, exclusions and the elevation helper). Comparing
// to win-unpacked rejected the complete 7.0.4 payload after a dependency's MP4 was excluded.
const fs = require('node:fs')
const { win32 } = require('node:path')
const { execFileSync } = require('node:child_process')
const { getPath7za } = require('app-builder-lib/out/toolsets/7zip')

// UTF-16LE, one record per file. Fixed-width hex avoids NSIS parsing a leading zero
// as octal. The final marker distinguishes a complete list from a short read.
function checklist(listing, app = 'Ensemble.exe') {
  const rows = []
  const names = new Set()
  for (const entry of listing.trimEnd().split(/\r?\n\r?\n/)) {
    const path = /^Path = (.+)$/m.exec(entry)?.[1]?.replaceAll('/', '\\')
    const attributes = /^Attributes = (.*)$/m.exec(entry)?.[1]
    const size = Number(/^Size = (\d+)$/m.exec(entry)?.[1])
    if (!path || attributes === undefined || !Number.isSafeInteger(size) || size < 0 || size > 0xffffffff) {
      throw new Error('Invalid 7-Zip file record for ' + (path || 'the Windows payload'))
    }
    if (attributes.startsWith('D')) continue
    if (path.length > 750 || win32.isAbsolute(path) || /[:\x00-\x1f]/.test(path) || path.split('\\').some(p => !p || p === '.' || p === '..')) {
      throw new Error('Unsupported Windows payload path ' + path)
    }
    const key = path.toLowerCase()
    if (names.has(key)) throw new Error('Duplicate Windows payload file ' + path)
    names.add(key)
    rows.push('0x' + size.toString(16).padStart(8, '0') + ' ' + path)
  }
  if (!names.has(app.toLowerCase()) || !names.has('resources\\app.asar')) throw new Error('No Ensemble application in Windows payload')
  return rows.join('\r\n') + '\r\nEND\r\n'
}

async function writeChecklist(archive, destination, app) {
  if (!archive || !destination) throw new Error('Expected the Windows payload archive and a destination')
  const list = execFileSync(await getPath7za(), ['l', '-slt', '-ba', '-sccUTF-8', '--', archive], {
    windowsHide: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  })
  const text = checklist(list, app)
  fs.writeFileSync(destination, text, 'utf16le')
  console.log('Ensemble Windows payload checked at build time, ' + (text.split('\n').length - 2) + ' files')
}

if (require.main === module) {
  writeChecklist(process.argv[2], process.argv[3], process.argv[4]).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
module.exports = { checklist, writeChecklist }
