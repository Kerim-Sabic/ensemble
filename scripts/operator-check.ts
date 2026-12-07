// The Operator engine checks on their own, strict: a missing runtime is a failure here.
//   pnpm operator-check
// Starts the real engine (bundled PostgreSQL + the server) in a temp folder on 127.0.0.1, with no
// model, no sign-in and no errand. Never touches the installed Ensemble app.
import { spawnSync } from 'node:child_process'
import { liveChecks, prerequisites, staticChecks } from './checks/operator'

let passed = 0
const failed: string[] = []
const t = {
  check(name: string, ok: unknown, detail?: string) {
    if (ok) {
      passed++
      console.log(`  ok   ${name}`)
    } else {
      failed.push(name)
      console.log(`  FAIL ${name}${detail ? `  (${detail})` : ''}`)
    }
  },
  same(name: string, got: unknown, want: unknown) {
    const ok = JSON.stringify(got) === JSON.stringify(want)
    t.check(name, ok, ok ? undefined : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
  },
}

console.log('Operator static checks')
await staticChecks(t)
const pre = prerequisites()
if (!pre.ok) {
  t.check('operator live checks have their files', false, `missing: ${pre.missing.join('; ')}`)
} else {
  console.log('Operator live engine')
  const measured = await liveChecks(t, pre)
  if (measured) console.log(`\nready in ${measured.readyMs} ms (restart ${measured.secondStartMs} ms); server ${measured.engineMb} MB working set (${measured.enginePrivateMb} MB private); PostgreSQL ${measured.pgMb} MB working set (${measured.pgPrivateMb} MB private) in ${measured.pgCount} processes`)
}
if (pre.ok) {
  console.log('\nOperator engine as an Electron utility process')
  const run = spawnSync(pre.electronBinary, ['out/test/operator-electron.mjs'], { encoding: 'utf8', timeout: 240_000, env: { ...process.env, ENSEMBLE_REPO: pre.repo, ELECTRON_ENABLE_LOGGING: '0' } })
  const line = (run.stdout || '').split('\n').find((entry) => entry.startsWith('OPERATOR-ELECTRON '))
  const r = line ? (JSON.parse(line.slice('OPERATOR-ELECTRON '.length)) as Record<string, any>) : {}
  t.check('electron: the engine started inside Electron', r.ok === true, `${r.error ?? (run.stderr || '').slice(-300)} ${JSON.stringify(r.log ?? '')}`)
  t.same('electron: it ran as a utility process', r.host, 'utility-process')
  t.check(
    'electron: on the Node that ships in Electron (24.21 or newer)',
    typeof r.node === 'string' &&
      (() => {
        const [a, b] = r.node.split('.').map(Number)
        return a > 24 || (a === 24 && b >= 21)
      })(),
    `Node ${r.node}, Electron ${r.electron}`,
  )
  t.check('electron: healthy, no model connected', r.health === true && r.state2 === false)
  t.check('electron: the vault key is sealed with safeStorage', r.sealed === true && r.keyNotPlain === true)
  t.check('electron: no outbound connection', Array.isArray(r.remote) && r.remote.length === 0, JSON.stringify(r.remote))
  t.check('electron: stopped, no PostgreSQL left', r.stopped === 'stopped' && r.postgresLeft === 0)
  if (r.ok) console.log(`  Electron ${r.electron}, Node ${r.node}: ready in ${r.readyMs} ms; server ${r.engineMb} MB (${r.enginePrivateMb} private); PostgreSQL ${r.pgMb} MB (${r.pgPrivateMb} private) in ${r.pgCount} processes`)
}
console.log(`\n${passed} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)
