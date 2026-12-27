// The same checks as `pnpm auto-test`, several at a time: minutes instead of half an hour.
//   pnpm auto-test:fast                    everything
//   ENSEMBLE_ONLY="nowait90, light90" ...  the sections with these words in their names, alone: a minute or less
//   ENSEMBLE_ONLY=... ENSEMBLE_MAIN=on     those, and the main file's own checks, which take the longest
//   ENSEMBLE_JOBS=4                        how many side by side
//   ENSEMBLE_ONCE=on                       what fails is not tried again: for whoever looks for a rare fault
// A section that fails beside others is tried again with the computer to itself. What only fails in company is still
// named at the end: a check that needs a quiet computer is worth knowing about.
import { execSync, fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The scripted team plays as fast as it does on GitHub. At its normal pace a single section waits two minutes for it.
process.env.ENSEMBLE_DEMO_SPEED ??= '6'

const at = Date.now()
const cores = os.availableParallelism()
const jobs = Number(process.env.ENSEMBLE_JOBS) || Math.max(2, Math.min(8, Math.floor(cores / 3)))
const file = path.resolve('out/test/auto-test-fast.mjs')
const script = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts['auto-test']
// The build steps of auto-test itself, into a file of its own, so the two never write over each other.
const build = script.split(' && ').filter((s) => s.startsWith('rolldown ')).map((s) => s.replace('out/test/auto-test.mjs', 'out/test/auto-test-fast.mjs'))
for (const step of build) {
  try {
    // Its warnings are about other people's packages; they matter only when it fails.
    execSync(step, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PATH: path.resolve('node_modules/.bin') + path.delimiter + process.env.PATH } })
  } catch (e) {
    console.log(`${e.stdout || ''}${e.stderr || e}`)
    process.exit(1)
  }
}

const secs = (ms) => `${Math.round(ms / 1000)} s`
let queue = null
let passed = 0
const failed = []
const broken = new Set()
const retry = []
const times = []

/** One process of checks. It asks for a section, runs it, reports, and asks again until the list is empty. */
const worker = (kind, alone) => new Promise((resolve) => {
  const child = fork(file, { execArgv: ['--disable-warning=ExperimentalWarning'], env: { ...process.env, ENSEMBLE_WORKER: kind }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
  let now = kind === 'main' ? 'the main file’s own checks' : ''
  let since = Date.now()
  child.on('message', (m) => {
    if (m.next) {
      queue ??= [...m.next]
      const run = (alone ?? queue).shift() ?? null
      now = run ?? ''
      since = Date.now()
      child.send({ run })
      return
    }
    const name = m.name || 'the main file’s own checks'
    times.push([Date.now() - since, name])
    now = ''
    if (m.failed.length && !alone && m.name && !process.env.ENSEMBLE_ONCE) {
      retry.push([m.name, m.failed])
      console.log(`  ?    ${name}: ${m.failed.length} failed beside the others, to be tried alone${process.env.ENSEMBLE_SAY ? `\n${m.failed.map((f) => `       ${f}`).join('\n')}` : ''}`)
      return
    }
    passed += m.passed
    failed.push(...m.failed)
    if (m.failed.length) broken.add(m.name)
    console.log(`  ${m.failed.length ? 'FAIL' : 'ok  '} ${name}: ${m.passed} passed${m.failed.length ? `, ${m.failed.length} failed` : ''} (${secs(times.at(-1)[0])})`)
    if (m.failed.length || process.env.ENSEMBLE_SAY) console.log(m.said.filter((l) => process.env.ENSEMBLE_SAY || l.includes('FAIL')).join('\n'))
  })
  child.on('exit', (code) => {
    if (now) failed.push(`${now}: its process ended (${code}) before it was done`)
    else if (code) failed.push(`a process of checks ended with ${code}`)
    resolve()
  })
})

const main = process.env.ENSEMBLE_MAIN ? process.env.ENSEMBLE_MAIN !== 'off' : !process.env.ENSEMBLE_ONLY
console.log(`${jobs} side by side`)
await Promise.all(Array.from({ length: jobs }, (_, i) => worker(main && i === 0 ? 'main' : 'part')))
const company = retry.map(([name]) => name)
if (company.length) {
  console.log('\nTried again, one at a time:')
  await worker('part', [...company])
}
const steady = retry.filter(([name]) => !broken.has(name))
console.log('\nLongest: ' + times.sort((a, b) => b[0] - a[0]).slice(0, 6).map(([ms, n]) => `${n.slice(0, 60)} ${secs(ms)}`).join(' · '))
console.log(`${passed} passed, ${failed.length} failed, in ${secs(Date.now() - at)}`)
for (const f of failed) console.log(' -', f)
if (company.length) {
  console.log(`\n${company.length} section${company.length === 1 ? '' : 's'} failed beside the others, ${steady.length} of them passed alone:`)
  for (const [name, why] of steady) for (const f of why) console.log(` ~ ${name.slice(0, 60)}: ${f.slice(0, 300)}`)
}
process.exit(failed.length ? 1 : 0)
