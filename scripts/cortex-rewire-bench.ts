// Runs one Rewire over a library and prints what it found: for measuring, never for writing.
//   pnpm cortex:rewire-bench <library> [--index-dir <dir>] [--model-dir <dir>] [--model <name>] [--words] [--json <file>]
// The library is only read. With --model-dir the lobes' phrases are embedded with that model (CPU).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createEmbedder } from '../src/cortex/embed'
import { W, lobeKeyOf, lobePhrases, noteVectors, prototypesFrom, rewire } from '../src/cortex/organize'
import { REWIRE_NOTES } from '../src/cortex/test/rewire-fixture'
import { openVault } from '../src/cortex/vault'
import { runEval, type EvalFile } from '../src/cortex/eval'

const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
let root = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
let madeIndex: string | null = null
if (args.includes('--fixture')) {
  // The invented library of the tests, written to a temp folder; with --model-dir it is embedded with the real model.
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-rewire-bench-'))
  root = path.join(base, 'library')
  for (const n of REWIRE_NOTES) {
    fs.mkdirSync(path.dirname(path.join(root, n.path)), { recursive: true })
    fs.writeFileSync(path.join(root, n.path), n.text)
  }
  if (flag('model-dir') && !args.includes('--words')) {
    // The same notes embed to the same vectors: keep them between runs.
    root = path.join(os.tmpdir(), 'cortex-rewire-bench-fixture', 'library')
    fs.rmSync(root, { recursive: true, force: true })
    for (const n of REWIRE_NOTES) {
      fs.mkdirSync(path.dirname(path.join(root, n.path)), { recursive: true })
      fs.writeFileSync(path.join(root, n.path), n.text)
    }
    madeIndex = path.join(os.tmpdir(), 'cortex-rewire-bench-fixture', 'index')
    const v = openVault(root, { indexDir: madeIndex, embedder: flag('model') || 'multilingual-e5-small', modelDir: flag('model-dir'), watch: false })
    const t = performance.now()
    await v.embed()
    console.log(`embedded the fixture library in ${((performance.now() - t) / 1000).toFixed(1)} s`)
    await v.close()
  }
}
if (!root) {
  console.log('usage: pnpm cortex:rewire-bench <library> [--index-dir <dir>] [--model-dir <dir>] [--model <name>] [--words] [--json <file>]')
  process.exit(2)
}
const indexDir = args.includes('--words') ? null : flag('index-dir') || madeIndex || null
const have = indexDir ? noteVectors(indexDir, flag('model')) : null
let prototypes: Float32Array[][] | null = null
if (have && flag('model-dir')) {
  const e = createEmbedder(have.model, { cacheDir: flag('model-dir') })
  prototypes = prototypesFrom(await e.embedDocuments(lobePhrases()))
  await e.dispose()
}
// --w '{"near":0.2}' tries other weights (for tuning only).
if (flag('w')) Object.assign(W, JSON.parse(flag('w')!))
const t0 = performance.now()
let slices = 0
const { report, wiring } = await rewire({ root, indexDir, model: have?.model, prototypes }, { progress: () => slices++, timing: (step, t) => console.log(`  ${step}: ${t.toFixed(0)} ms`) })
const ms = performance.now() - t0
console.log(`${report.notes} notes, mode ${report.mode}, ${ms.toFixed(0)} ms (${slices} progress events), vectors for ${have?.byPath.size ?? 0} notes of model ${have?.model ?? 'none'}`)
console.log('placed', JSON.stringify(report.placed))
for (const r of report.regions) console.log(`  ${String(r.notes).padStart(5)}  ${r.color}  ${r.region}`)
console.log(`${report.topics.length} topics`)
for (const t of report.topics) console.log(`  ${String(t.notes).padStart(5)}  ${t.color}  ${t.id}  ${t.name}  [${t.terms.join(', ')}]  → ${t.region}`)
console.log(`${report.suggestions.length} suggestions (first 12)`)
for (const s of report.suggestions.slice(0, 12)) console.log(`  ${s.score.toFixed(2)}  ${s.source}  →  ${s.target}\n        ${s.why}`)
console.log(`${report.orphans.length} orphans, ${report.orphans.filter((o) => o.best.length).length} with a link to give; ${report.duplicates.length} duplicates; ${report.missing.length} missing targets`)
for (const d of report.duplicates.slice(0, 6)) console.log(`  dup ${d.score.toFixed(2)}  ${d.a}  ==  ${d.b}`)
for (const m of report.missing.slice(0, 6)) console.log(`  missing "${m.target}" from ${m.from.length}`)
// How close the closest notes are, for setting the bar a suggestion must clear.
const firsts = wiring.near.map((r) => (r[1] ?? 0) / 1000).sort((a, b) => a - b)
const fifths = wiring.near.map((r) => (r[9] ?? 0) / 1000).sort((a, b) => a - b)
const pct = (xs: number[], p: number): string => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))].toFixed(2)
console.log(`closest note: p10 ${pct(firsts, 0.1)} p25 ${pct(firsts, 0.25)} p50 ${pct(firsts, 0.5)} p75 ${pct(firsts, 0.75)} p90 ${pct(firsts, 0.9)}; fifth closest: p25 ${pct(fifths, 0.25)} p50 ${pct(fifths, 0.5)} p75 ${pct(fifths, 0.75)}`)
if (args.includes('--fixture')) {
  // Precision on the notes labelled by hand: all of them, and those where only the words say where they belong.
  const label = new Map(REWIRE_NOTES.map((n) => [n.path, n]))
  const tally = (only: (neutral: boolean) => boolean): string => {
    let right = 0
    let of = 0
    for (const p of report.placements) {
      const l = label.get(p.path)
      if (!l?.lobe || p.source === 'note' || !only(l.neutral)) continue
      of++
      if (lobeKeyOf(p.region) === l.lobe) right++
    }
    return `${right}/${of} = ${(right / of).toFixed(3)}`
  }
  console.log(`precision: all ${tally(() => true)}; folder or type says it ${tally((x) => !x)}; only the words say it ${tally((x) => x)}`)
  const per = new Map<string, [number, number]>()
  const wrong: string[] = []
  for (const p of report.placements) {
    const l = label.get(p.path)
    if (!l?.lobe || p.source === 'note') continue
    const row = per.get(l.lobe) || [0, 0]
    row[1]++
    if (lobeKeyOf(p.region) === l.lobe) row[0]++
    else wrong.push(`  ${l.neutral ? 'neutral' : 'told   '} ${l.lobe.padEnd(11)} → ${String(lobeKeyOf(p.region)).padEnd(11)} ${p.confidence.toFixed(2)} ${p.source.padEnd(7)} ${p.path}`)
    per.set(l.lobe, row)
  }
  console.log([...per.entries()].map(([k, [a, b]]) => `${k} ${a}/${b}`).join(' · '))
  if (args.includes('--wrong')) for (const w of wrong) console.log(w)
}
// --eval <eval.json>: search recall before and after the wiring is handed to search. Needs --index-dir (a copy
// you may write to: the wiring file goes beside it) and --model-dir. The library itself is only read.
if (flag('eval')) {
  if (!flag('index-dir') || !flag('model-dir') || !have) throw new Error('--eval needs --index-dir (with vectors) and --model-dir')
  const file = JSON.parse(fs.readFileSync(flag('eval')!, 'utf8')) as EvalFile
  const wiringFile = path.join(flag('index-dir')!, 'wiring.json')
  fs.rmSync(wiringFile, { force: true })
  const vault = openVault(root, { indexDir: flag('index-dir'), embedder: have.model, modelDir: flag('model-dir'), watch: false, scan: !args.includes('--no-scan') })
  const todo = vault.pendingTexts().length
  if (todo) {
    console.log(`embedding ${todo} pieces of text that changed since the index was made…`)
    await vault.embed()
  }
  const line = async (title: string, split: 'heldout' | 'train' | 'all'): Promise<number> => {
    const r = await runEval(vault, file, { split, noTiming: true })
    const all = r.rows.find((x) => x.type === 'all')!
    console.log(`${title.padEnd(34)} ${split.padEnd(8)} n=${String(all.n).padStart(2)}  R@1 ${all.r1.toFixed(3)}  R@5 ${all.r5.toFixed(3)}  R@10 ${all.r10.toFixed(3)}  MRR@10 ${all.mrr.toFixed(3)}`)
    return all.r5
  }
  console.log('recall of search (src/cortex/eval.ts), words and meaning together:')
  for (const split of ['heldout', 'train', 'all'] as const) await line('before (no wiring)', split)
  fs.writeFileSync(wiringFile, JSON.stringify(wiring))
  vault.invalidate()
  for (const split of ['heldout', 'train', 'all'] as const) await line(`after (wire ${vault.tuning.wire}, top ${vault.tuning.wireTop}, min ${vault.tuning.wireMin})`, split)
  if (args.includes('--grid')) {
    for (const wire of [0.25, 0.5, 1, 2]) for (const wireTop of [3, 5, 8]) for (const wireMin of [0.5, 0.6, 0.7]) {
      Object.assign(vault.tuning, { wire, wireTop, wireMin })
      await line(`  wire ${wire} top ${wireTop} min ${wireMin}`, 'train')
    }
  }
  await vault.close()
}
if (flag('json')) fs.writeFileSync(flag('json')!, JSON.stringify({ report, wiring }))
process.exit(0)
