// The sections of the checks that belong to some files of scripts/checks: node scripts/test-files.mjs scripts/checks/after10.ts
// The app runs it for the files a change touches (src/main/tests, "test:files" in package.json).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const index = fs.readFileSync('scripts/checks/index.ts', 'utf8')
const names = []
for (const f of process.argv.slice(2)) {
  const base = path.basename(f).replace(/\.ts$/, '')
  const made = new RegExp(`^import (?:(\\w+)|\\{([^}]+)\\}|(\\w+), \\{([^}]+)\\}) from '\\./${base.replace(/[^\w-]/g, '\\$&')}'`, 'm').exec(index)
  const uses = [made?.[1], made?.[3], ...(made?.[2] || made?.[4] || '').split(',').map((x) => x.trim().split(/\s+as\s+/).at(-1))].filter(Boolean)
  for (const m of index.matchAll(/^\s*\['([^']+)',\s*(.+?)\],?\s*$/gm)) if (uses.some((u) => new RegExp(`\\b${u}\\b`).test(m[2]))) names.push(m[1])
}
if (!names.length) process.exit(0)
const r = spawnSync(process.execPath, ['scripts/auto-test-fast.mjs'], { stdio: 'inherit', env: { ...process.env, ENSEMBLE_ONLY: [...new Set(names)].join(','), ENSEMBLE_JOBS: '1' } })
process.exit(r.status ?? 1)
