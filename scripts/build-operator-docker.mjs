// Compiles native/operator-docker.cs into resources/operator-bin/docker.exe (the Operator's docker
// bridge, see the source) with the C# compiler that ships with Windows. Skipped when it is up to date.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const src = path.join(root, 'native', 'operator-docker.cs')
const out = path.join(root, 'resources', 'operator-bin', 'docker.exe')

if (process.platform !== 'win32') {
  console.log('operator docker bridge: only built on Windows, skipping')
  process.exit(0)
}
const fresh = fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs
if (fresh && !process.argv.includes('--force')) {
  console.log('operator docker bridge: up to date')
  process.exit(0)
}
const windir = process.env.WINDIR || 'C:\\Windows'
const csc = ['Framework64', 'Framework'].map((f) => path.join(windir, 'Microsoft.NET', f, 'v4.0.30319', 'csc.exe')).find((p) => fs.existsSync(p))
if (!csc) {
  console.error('operator docker bridge: the .NET Framework C# compiler was not found; the Operator computer will be unavailable in this build')
  process.exit(fs.existsSync(out) ? 0 : 1)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
// A window program, so no console flashes up when the engine (which has none) starts it.
execFileSync(csc, ['/nologo', '/optimize+', '/target:winexe', '/platform:anycpu', `/out:${out}`, src], { stdio: 'inherit' })
console.log(`operator docker bridge: built ${path.relative(root, out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`)
