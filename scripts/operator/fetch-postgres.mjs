// Fetches the PostgreSQL binaries the Operator engine runs on (no Docker).
//
// Same artifact upstream Nod's desktop app ships: zonky "embedded-postgres-binaries"
// from Maven Central (PostgreSQL 17.12.0, Windows x64), pinned by SHA-256. The download is
// verified, unpacked to <repo>/.operator-runtime/postgres (git-ignored), and cached in
// <repo>/.operator-runtime/cache so a second run does nothing.
//
//   node scripts/operator/fetch-postgres.mjs [--force]
//
// Windows x64 only for now (the only platform Ensemble's Operator supports in phase 1).
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'

const version = '17.12.0'
const artifact = 'embedded-postgres-binaries-windows-amd64'
const sha256 = 'bebadbe868ed53adb1c12033a381e41005915205ea9fedaa2349f5467fa7016b'
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const runtime = join(root, '.operator-runtime')
const output = join(runtime, 'postgres')
const stamp = `${version} ${sha256}\n`

if (process.platform !== 'win32' || process.arch !== 'x64') {
  console.error('The Operator engine has a PostgreSQL build for Windows x64 only in phase 1.')
  process.exit(1)
}
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const current = existsSync(join(output, 'bin', 'pg_ctl.exe')) ? await readFile(join(output, 'VERSION'), 'utf8').catch(() => '') : ''
if (current === stamp && !process.argv.includes('--force')) {
  console.log(`PostgreSQL ${version} already in ${output}`)
  process.exit(0)
}

function archiveEntry(jar, pattern) {
  const end = jar.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) throw new Error('The PostgreSQL package is not a zip archive.')
  let offset = jar.readUInt32LE(end + 16)
  for (let index = 0; index < jar.readUInt16LE(end + 10); index++) {
    const nameLength = jar.readUInt16LE(offset + 28)
    const name = jar.toString('utf8', offset + 46, offset + 46 + nameLength)
    if (pattern.test(name)) {
      const method = jar.readUInt16LE(offset + 10)
      const size = jar.readUInt32LE(offset + 20)
      const local = jar.readUInt32LE(offset + 42)
      const start = local + 30 + jar.readUInt16LE(local + 26) + jar.readUInt16LE(local + 28)
      const data = jar.subarray(start, start + size)
      if (method === 0) return data
      if (method === 8) return inflateRawSync(data)
      throw new Error('The PostgreSQL package uses an unsupported compression method.')
    }
    offset += 46 + nameLength + jar.readUInt16LE(offset + 30) + jar.readUInt16LE(offset + 32)
  }
  throw new Error('The PostgreSQL package has no binaries.')
}

const file = `${artifact}-${version}.jar`
const cached = join(runtime, 'cache', file)
let jar = await readFile(cached).catch(() => undefined)
if (!jar || hash(jar) !== sha256) {
  const url = `https://repo1.maven.org/maven2/io/zonky/test/postgres/${artifact}/${version}/${file}`
  console.log(`Downloading ${url}`)
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(600_000) })
  if (!response.ok) throw new Error(`PostgreSQL download failed with HTTP ${response.status}.`)
  jar = Buffer.from(await response.arrayBuffer())
  if (hash(jar) !== sha256) throw new Error('The PostgreSQL download does not match its checksum.')
  await mkdir(dirname(cached), { recursive: true })
  await writeFile(`${cached}.part`, jar)
  await rename(`${cached}.part`, cached)
}
const work = await mkdtemp(join(tmpdir(), 'operator-postgres-'))
try {
  await writeFile(join(work, 'postgres.txz'), archiveEntry(jar, /^postgres-.+\.txz$/))
  await rm(output, { recursive: true, force: true })
  await mkdir(output, { recursive: true })
  const tar = join(process.env.SystemRoot || 'C:\Windows', 'System32', 'tar.exe')
  const run = spawnSync(tar, ['-xJf', join(work, 'postgres.txz'), '-C', output], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error('Could not unpack the PostgreSQL archive.')
  await writeFile(join(output, 'VERSION'), stamp)
} finally {
  await rm(work, { recursive: true, force: true })
}
console.log(`PostgreSQL ${version} ready in ${output}`)
