// The proof of G29: made-up histories (written by somebody who has not seen how it works) are played through the app's own
// way back, and every place that is asked for is asked. `node why-proof.mjs <folder of projects> <work folder> [say]`
import fs from 'node:fs'
import path from 'node:path'
import { play, type Project } from '../checks/why10-play'

const [from, work, say] = process.argv.slice(2)
const files = fs.readdirSync(from).filter((f) => f.endsWith('.json')).sort()
fs.mkdirSync(work, { recursive: true })
const start = Date.now()
const done = await Promise.all(files.map((f) => play(JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')) as Project, path.basename(f, '.json'), work).catch((e: Error) => { console.log(`${f}: ${e.message}`); return null })))
const all = done.flatMap((d) => d?.asks.map((a) => ({ ...a, project: d.name })) || [])
const right = all.filter((a) => a.got === a.request)
const kinds = [...new Set(all.map((a) => a.kind))].sort()
for (const k of kinds) { const of = all.filter((a) => a.kind === k); console.log(`${k.padEnd(16)} ${of.filter((a) => a.got === a.request).length} of ${of.length}`) }
const wrong = all.filter((a) => a.got !== a.request)
if (say) for (const a of wrong) console.log(`${a.project} ${a.kind} ${a.file}:${a.line} "${a.text.trim().slice(0, 90)}" should be ${a.request}, is ${a.got}${a.note ? ` (${a.note})` : ''}`)
console.log(`right ${right.length} of ${all.length} (${((100 * right.length) / Math.max(1, all.length)).toFixed(1)} %), a wrong name ${wrong.filter((a) => a.got !== null).length}, not known though it is ${wrong.filter((a) => a.got === null).length}`)
console.log(`"changed since" right in ${right.filter((a) => a.request && a.count === a.changed).length} of ${right.filter((a) => a.request).length}`)
console.log(`slowest answer ${Math.max(0, ...all.map((a) => a.ms)).toFixed(0)} ms; kept ${done.map((d) => d?.bytes || 0).join(', ')} bytes; ${((Date.now() - start) / 1000).toFixed(0)} s`)
process.exit(0)
