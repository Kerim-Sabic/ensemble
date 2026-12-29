// Blind audiovisual benchmark, command line. Reads and writes files only: no model is called and nothing is spent.
//   node scripts/replay/av-quality/cli.ts fixtures <new-folder> [--seed N]
//   node scripts/replay/av-quality/cli.ts score --key <key.json> <answers.json> [<answers.json> ...] [--tolerance 0.25] [--json <new-file>]
//   node scripts/replay/av-quality/cli.ts demo [--seed N]
//   node scripts/replay/av-quality/cli.ts selftest
// See README.md in this folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { reportMarkdown, score } from './core.ts'
import { Refusal, scoreFiles, writeFixtures, writeNew } from './run.ts'
import { selfTest } from './selftest.ts'
import { VIEWERS, answer } from './subjects.ts'

const USAGE = `Usage:
  node scripts/replay/av-quality/cli.ts fixtures <new-folder> [--seed N]
  node scripts/replay/av-quality/cli.ts score --key <key.json> <answers.json> [<answers.json> ...] [--tolerance 0.25] [--json <new-file>]
  node scripts/replay/av-quality/cli.ts demo [--seed N]
  node scripts/replay/av-quality/cli.ts selftest`

const [cmd, ...rest] = process.argv.slice(2)
const flags: Record<string, string> = {}
const positional: string[] = []
for (let i = 0; i < rest.length; i++) {
  const a = rest[i]
  if (!a.startsWith('--')) positional.push(a)
  else if (rest[i + 1] === undefined || rest[i + 1].startsWith('--')) {
    console.error(`${a} needs a value.\n${USAGE}`)
    process.exit(2)
  } else flags[a.slice(2)] = rest[++i]
}
// A mistyped option is refused, never ignored: "--tolerence 0.1" must not score with the default.
const OPTIONS: Record<string, string[]> = { fixtures: ['seed'], score: ['key', 'tolerance', 'json'], demo: ['seed'] }
const unknown = Object.keys(flags).find((f) => !(OPTIONS[cmd ?? ''] ?? []).includes(f))
if (unknown) {
  console.error(`Unknown option --${unknown}.\n${USAGE}`)
  process.exit(2)
}
const num = (name: string, whole: boolean): number | undefined => {
  const v = flags[name]
  if (v === undefined) return undefined
  if (!(whole ? /^\d+$/ : /^\d+(\.\d+)?$/).test(v)) {
    console.error(`--${name} must be a ${whole ? 'whole ' : ''}number.`)
    process.exit(2)
  }
  return Number(v)
}

try {
  if (cmd === 'fixtures' && positional.length === 1) {
    const r = writeFixtures(positional[0], num('seed', true))
    console.log(`Made benchmark ${r.key.id} (seed ${r.key.seed}): ${r.key.clips.length} made-up clips, nothing recorded.`)
    console.log(`Give the reviewer ONLY: ${r.blind}`)
    console.log(`Keep the key and the seed away from it: ${r.keyFile}`)
  } else if (cmd === 'score' && positional.length >= 1 && flags.key) {
    if (flags.json && fs.existsSync(flags.json)) throw new Refusal('That file already exists. Choose a new one; this never overwrites.')
    const { key, scores } = scoreFiles(flags.key, positional, num('tolerance', false))
    console.log(reportMarkdown(key, scores))
    if (flags.json) writeNew(flags.json, `${JSON.stringify(scores, null, 2)}\n`)
  } else if (cmd === 'demo' && !positional.length) {
    // The three made-up reviewers of subjects.ts on a throwaway benchmark: what a report looks like, not a result.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'av-quality-demo-'))
    try {
      const r = writeFixtures(path.join(tmp, 'run'), num('seed', true))
      console.log(reportMarkdown(r.key, VIEWERS.map((v) => score(r.key, answer(r.blind, v)))))
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  } else if (cmd === 'selftest' && !positional.length) {
    let failed = 0
    let passed = 0
    selfTest((name, ok, detail) => {
      if (ok) passed++
      else failed++
      if (!ok) console.error(`FAIL ${name}${detail ? `: ${detail}` : ''}`)
    })
    console.log(`${failed ? 'FAILED' : 'PASS'}: ${passed} checks passed, ${failed} failed (made-up clips in a temporary folder, removed again)`)
    if (failed) process.exit(1)
  } else {
    console.error(USAGE)
    process.exit(2)
  }
} catch (e) {
  if (!(e instanceof Refusal)) throw e
  console.error(e.message)
  process.exit(2)
}
