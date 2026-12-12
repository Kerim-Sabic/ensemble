// Intelligence Lab command line: one report over saved parity runs. Reads files only.
//   node out/lab57.mjs <run.jsonl> [<run.jsonl> ...] [--tasks release,proof] [--json report.json]
// See README.md in this folder.
import fs from 'node:fs'
import { allTasks } from '../parity'
import { labJson, labMarkdown, labReport } from './report'

const args = process.argv.slice(2)
const files: string[] = []
let tasks: string[] | undefined
let json: string | undefined
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tasks') tasks = (args[++i] || '').split(',').map((s) => s.trim()).filter(Boolean)
  else if (args[i] === '--json') json = args[++i]
  else files.push(args[i])
}
const known = allTasks.map((t) => t.id)
if (!files.length || (tasks && (!tasks.length || tasks.some((t) => !known.includes(t))))) {
  console.error(`Usage: node out/lab57.mjs <run.jsonl> [...] [--tasks ${known.slice(0, 2).join(',')}] [--json report.json]\nKnown tasks: ${known.join(', ')}`)
  process.exit(2)
}
const texts = files.map((f) => {
  try {
    return fs.readFileSync(f, 'utf8')
  } catch {
    // The path itself is not printed: it may be private. The run's number says which one.
    console.error(`Run ${files.indexOf(f) + 1} could not be read; it is reported as empty.`)
    return ''
  }
})
// Default scope: the original five tasks, so reports stay comparable; name others with --tasks.
const scope = tasks || allTasks.slice(0, 5).map((t) => t.id)
const report = labReport(texts, known, scope)
console.log(labMarkdown(report))
if (json) fs.writeFileSync(json, `${JSON.stringify(labJson(report), null, 2)}\n`)
