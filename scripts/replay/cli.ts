// The replay harness from a terminal. Dev-only; never part of the app.
//   pnpm replay extract --data <Ensemble data folder> --out <cases.json> [--max 50]
//   pnpm replay report --results <results.jsonl> [--cases <cases.json>] [--out <report.md>]
//   pnpm replay ab --cases <cases.json> --arm A=<checkout> --arm B=<checkout> --trials 2 --out <results.jsonl> [--only id,id] [--minutes 25] [--model haiku]
// `extract` and `report` spend nothing. `ab` runs real agents on real accounts: it spends
// allowance, and you decide when it runs. Cases hold your own real briefs, so keep their files
// outside the repository (for example a folder next to it, never inside it).
import fs from 'node:fs'
import path from 'node:path'
import { extract } from './extract'
import { readResults, reportMarkdown } from './stats'
import { abRun } from './ab'
import type { ReplaySet } from './types'

const USAGE = [
  'pnpm replay extract --data <Ensemble data folder> --out <cases.json> [--max 50]',
  'pnpm replay report --results <results.jsonl> [--cases <cases.json>] [--out <report.md>]',
  'pnpm replay ab --cases <cases.json> --arm A=<checkout> --arm B=<checkout> --trials 2 --out <results.jsonl> [--only id,id] [--minutes 25] [--model haiku] [--provider claude]',
  'ab runs real agents on real accounts and spends allowance.',
].join('\n')

function args(argv: string[]): { cmd: string; get(k: string): string | undefined; all(k: string): string[] } {
  const [cmd = 'help', ...rest] = argv
  const pairs: [string, string][] = []
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) pairs.push([rest[i].slice(2), rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true'])
  return { cmd, get: (k) => pairs.find((p) => p[0] === k)?.[1], all: (k) => pairs.filter((p) => p[0] === k).map((p) => p[1]) }
}

async function main(): Promise<number> {
  const a = args(process.argv.slice(2))
  if (a.cmd === 'extract') {
    const data = a.get('data')
    const out = a.get('out')
    if (!data || !out) throw new Error('extract needs --data <Ensemble data folder> and --out <cases.json>')
    const set = extract(data, { max: Number(a.get('max') || 50) })
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, JSON.stringify(set, null, 2))
    console.log(`${set.looked} tasks looked at, ${set.qualified} qualified, ${set.cases.length} kept in ${out}`)
    for (const [why, n] of Object.entries(set.rejected).sort((x, y) => (y[1] || 0) - (x[1] || 0))) console.log(`  left out, ${why}: ${n}`)
    if (set.goalOnly) console.log(`  chats with a goal a fresh checker confirmed but no check to rerun: ${set.goalOnly}`)
    return 0
  }
  if (a.cmd === 'report') {
    const file = a.get('results')
    if (!file) throw new Error('report needs --results <results.jsonl>')
    const cases = a.get('cases') ? (JSON.parse(fs.readFileSync(a.get('cases')!, 'utf8')) as ReplaySet).cases : undefined
    const md = reportMarkdown(readResults(file), { cases, title: a.get('title') })
    if (a.get('out')) fs.writeFileSync(a.get('out')!, md)
    console.log(md)
    return 0
  }
  if (a.cmd === 'ab') {
    const cases = a.get('cases')
    const out = a.get('out')
    const arms = a.all('arm').map((s) => {
      const i = s.indexOf('=')
      return { label: s.slice(0, i), dir: s.slice(i + 1) }
    })
    if (!cases || !out || arms.length !== 2 || arms.some((x) => !x.label || !x.dir)) throw new Error('ab needs --cases, --out and two --arm LABEL=<checkout folder>')
    await abRun({ cases, out, arms, trials: Number(a.get('trials') || 1), only: a.get('only')?.split(',').filter(Boolean), minutes: Number(a.get('minutes') || 25), model: a.get('model'), provider: a.get('provider'), harness: path.resolve(process.cwd()) })
    console.log(reportMarkdown(readResults(out)))
    return 0
  }
  console.log(USAGE)
  return a.cmd === 'help' ? 0 : 1
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error((e as Error).message)
    process.exit(1)
  },
)
