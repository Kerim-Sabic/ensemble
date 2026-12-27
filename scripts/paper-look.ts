// Documents looked over from their files (main/docs/over): a folder of them, held against a list of planted faults.
//   node scripts/paper-look.ts is not possible without a build: node_modules/.bin/rolldown scripts/paper-look.ts --platform node --format cjs --file out/test/paper-look.cjs
//   node out/test/paper-look.cjs <folder> [<answers.json>] [--each]
import fs from 'node:fs'
import path from 'node:path'
import { lookOver, type Fault } from '../src/main/docs/over'

interface Key { file: string; faults: { id: string; kind: string; where: Record<string, string | number>; text?: string; why: string }[]; fine: unknown[] }
const SAME: Record<string, string[]> = { outside: ['outside', 'cut'], overlap: ['overlap', 'outside', 'cut'], placeholder: ['placeholder'], tiny: ['tiny'], pale: ['pale'], formula: ['formula'], 'text-number': ['textnumber'], 'empty-page': ['emptypage'], chart: ['chart'], picture: ['picture'], heading: ['heading'], 'cut-column': ['narrow'] }
const [dir, key] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const each = process.argv.includes('--each')
const keys: Key[] = key ? JSON.parse(fs.readFileSync(key, 'utf8')) : []
const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
let hit = 0, all = 0, worst = 0, wrong = 0, slow = 0
for (const f of fs.readdirSync(dir).sort()) {
  const t = performance.now()
  let found: Fault[] | null = null
  try { found = lookOver(f, fs.readFileSync(path.join(dir, f))) } catch (e) { console.log(String(e)) }
  const ms = performance.now() - t
  slow = Math.max(slow, ms)
  const k = keys.find((x) => x.file === f)
  const left = [...(found || [])], missed: string[] = []
  for (const x of k?.faults || []) {
    all++
    const near = (y: Fault): boolean => {
      const w = x.where
      if (w.section && y.of === 'outside' && /table/.test(y.text || '') && w.table && y.at.includes(String(w.section))) return true
      if (w.slide) return y.at === `slide ${w.slide}`
      if (w.page && /\.pdf$/.test(f)) return y.at === `page ${w.page}`
      if (w.sheet) return y.at.includes(String(w.sheet)) && (!w.cell || y.of === 'chart' || y.of === 'emptypage' || y.of === 'picture' || y.at.split('!')[1]?.replace(/\d.*/, '') === String(w.cell).replace(/\d.*/, ''))
      return !x.text || !y.text || norm(y.text).includes(norm(x.text).slice(0, 12)) || norm(x.text).includes(norm(y.text).slice(0, 12)) || /picture|chart|heading|emptypage/.test(y.of)
    }
    const i = left.findIndex((y) => (SAME[x.kind] || [x.kind]).includes(y.of) && near(y))
    if (i < 0) missed.push(`${x.kind} ${JSON.stringify(x.where)} ${x.text || ''}: ${x.why}`)
    else { hit++; left.splice(i, 1) }
  }
  // The same fault told twice in one place is one word too many, not two.
  wrong += left.length
  worst = Math.max(worst, left.length)
  console.log(`${f}  ${ms.toFixed(0)} ms  ${k ? `${k.faults.length - missed.length}/${k.faults.length} found  ${left.length} too many` : `${found?.length ?? 'not read'}`}`)
  if (each) { for (const m of missed) console.log(`     MISSED ${m}`); for (const l of left) console.log(`     ${k ? 'TOO MANY ' : ''}${l.of} ${l.at} ${l.text || ''}`) }
}
console.log(`\nfound ${hit} of ${all} · too many ${wrong}, at most ${worst} in one file · slowest ${slow.toFixed(0)} ms`)
