// Blind film benchmark command line. Reads and writes files only: no model is called and nothing is spent.
//   node out/film58.mjs fixtures <new-folder>
//   node out/film58.mjs prepare <manifest.json> --out <new-folder> [--reviewers 3] [--seed N] [--key <new-file>] [--allow-metadata]
//   node out/film58.mjs aggregate --key <key.json> <review.json> [<review.json> ...] [--json <new-file>]
// See README.md in this folder.
import { aggregateFiles, ensureNew, prepare, Refusal, writeFixtures, writeNew } from './run'
import { reportMarkdown } from './core'

const USAGE = `Usage:
  node out/film58.mjs fixtures <new-folder>
  node out/film58.mjs prepare <manifest.json> --out <new-folder> [--reviewers 3] [--seed N] [--key <new-file>] [--allow-metadata]
  node out/film58.mjs aggregate --key <key.json> <review.json> [<review.json> ...] [--json <new-file>]`

const [cmd, ...rest] = process.argv.slice(2)
const flags: Record<string, string | true> = {}
const positional: string[] = []
for (let i = 0; i < rest.length; i++) {
  const a = rest[i]
  if (a === '--allow-metadata') flags[a.slice(2)] = true
  else if (a.startsWith('--')) {
    const v = rest[++i]
    if (v === undefined || v.startsWith('--')) {
      console.error(`${a} needs a value.\n${USAGE}`)
      process.exit(2)
    }
    flags[a.slice(2)] = v
  } else positional.push(a)
}
const num = (name: string): number | undefined => {
  const v = flags[name]
  if (v === undefined) return undefined
  const n = Number(v)
  if (typeof v !== 'string' || !/^\d+$/.test(v) || !Number.isSafeInteger(n)) {
    console.error(`--${name} must be a whole number.`)
    process.exit(2)
  }
  return n
}

try {
  if (cmd === 'fixtures' && positional.length === 1) {
    const { manifest } = writeFixtures(positional[0])
    console.log(`Wrote synthetic placeholder cuts (not films) and a manifest: ${manifest}\nTry: node out/film58.mjs prepare "${manifest}" --out <new-folder>`)
  } else if (cmd === 'prepare' && positional.length === 1 && typeof flags.out === 'string') {
    const r = prepare(positional[0], { out: flags.out, reviewers: num('reviewers'), seed: num('seed'), keyFile: typeof flags.key === 'string' ? flags.key : undefined, allowMetadata: flags['allow-metadata'] === true })
    console.log(`Prepared ${r.clips} anonymous clips and ${r.forms} review forms (seed ${r.key.seed}, benchmark ${r.key.id}).`)
    console.log(`Give reviewers ONLY: ${r.reviewDir}`)
    console.log(`Keep the key away from them: ${r.keyFile}`)
    for (const n of r.key.notes) console.log(`Note: ${n}`)
  } else if (cmd === 'aggregate' && positional.length >= 1 && typeof flags.key === 'string') {
    if (typeof flags.json === 'string') ensureNew(flags.json)
    const report = aggregateFiles(flags.key, positional)
    console.log(reportMarkdown(report))
    if (typeof flags.json === 'string') writeNew(flags.json, `${JSON.stringify(report, null, 2)}\n`)
  } else {
    console.error(USAGE)
    process.exit(2)
  }
} catch (e) {
  if (e instanceof Refusal) {
    console.error(e.message)
    process.exit(2)
  }
  throw e
}
