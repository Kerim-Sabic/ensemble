// Bundles and runs hands-plain.ts:  node scripts/hands-plain.mjs <throwaway folder> <on|off> [files]
import { execSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
// The scripted team only gets copies of throwaway folders: the one named here counts as the temp folder.
const temp = path.resolve(process.argv[2] || '')
const to = process.env.HANDS_TO || 'out/test/hands-plain.mjs'
const build = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts['auto-test'].split(' && ')[0].replace('scripts/auto-test.ts', 'scripts/hands-plain.ts').replace('out/test/auto-test.mjs', to)
if (!process.env.HANDS_BUILT) execSync(build, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PATH: path.resolve('node_modules/.bin') + path.delimiter + process.env.PATH } })
process.exit(spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', to, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp } }).status ?? 1)
