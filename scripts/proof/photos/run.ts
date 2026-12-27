// The proof of README.md: node out/test/photos-proof.mjs <folder> <work folder> <truth.json>+<questions.json> ...
// The folder is read by the app's own documents thread, and every question is answered by the app's own search. No model.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { say } from '../../../src/main/docs/answer'
import { ask } from '../../../src/main/docs/ask'
import { FolderDocs } from '../../../src/main/docs/folder'
import { marksOn } from '../../../src/main/docs/see/photos'
import { Store } from '../../../src/main/docs/store'
import { docAt, passagesIn } from '../../../src/shared/docs'

interface Q { id: string; q: string; file?: string; page?: number; answer?: string; words?: number[]; none?: boolean }
type Truth = Record<string, { pages: { size: [number, number]; words: { t: string; q: [number, number][] }[] }[] }>
const [folder, work, ...sets] = process.argv.slice(2)
const again = process.env.PROOF_AGAIN === '1'
if (!again) fs.rmSync(work, { recursive: true, force: true })

const docs = new FolderDocs({ dataDir: work, enabled: () => true })
if (!again) {
  const h = monitorEventLoopDelay({ resolution: 5 })
  h.enable()
  // A program that has nothing to do with any of this, timed the same way: what stops it too comes from the computer.
  const other = spawn(process.execPath, ['-e', 'const s=Date.now(),o=[];let l=performance.now();setInterval(()=>{const t=performance.now();if(t-l>45)o.push(Math.round(t-l-16)+" ms at "+((Date.now()-s)/1000).toFixed(1)+" s");l=t;JSON.parse(JSON.stringify({a:Array.from({length:300},(_,i)=>({i}))}))},16);process.stdin.on("data",()=>{process.stdout.write(o.join(", ")||"none over 30",()=>process.exit(0))})'], { stdio: ['pipe', 'pipe', 'ignore'] })
  let beside = ''
  other.stdout.on('data', (d) => { beside += d })
  const load = (): { idle: number; all: number } => os.cpus().reduce((n, c) => ({ idle: n.idle + c.times.idle, all: n.all + c.times.idle + c.times.user + c.times.sys }), { idle: 0, all: 0 }), before = load()
  // What the app does all the time meanwhile: small things, every few milliseconds.
  const start = performance.now(), pauses: string[] = []
  let last = start
  const beat = setInterval(() => { const t = performance.now(); if (t - last > 45) pauses.push(`${Math.round(t - last - 16)} ms at ${((t - start) / 1000).toFixed(1)} s`); last = t; JSON.parse(JSON.stringify({ a: Array.from({ length: 300 }, (_, i) => ({ i })) })) }, 16)
  const st = await docs.settled(path.resolve(folder), 600_000)
  const s = (performance.now() - start) / 1000
  clearInterval(beat)
  h.disable()
  console.log(`read: ${st?.photos?.read} of ${st?.photos?.all} in ${s.toFixed(1)} s; longest pause of the app's thread ${(h.max / 1e6).toFixed(0)} ms (${pauses.join(', ') || 'none over 30'}); ${JSON.stringify(st)}`)
  const after = load()
  await new Promise((done) => { other.on('exit', done); other.stdin.write('x') })
  console.log(`meanwhile a program that reads nothing: ${beside}; the computer was ${Math.round(100 - (100 * (after.idle - before.idle)) / (after.all - before.all))} % busy, ${os.cpus().length} cores`)
  docs.close()
  await new Promise((r) => setTimeout(r, 1500))
}

const s = new Store(path.resolve(folder), path.join(work, 'folder-docs'))
await s.look(true)
const inside = (q: number[], x: number, y: number): boolean => { let on = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi, xj, yj] = [q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1]]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on } return on }
let found = 0, asked = 0, right = 0, none = 0, nones = 0
for (const set of sets) {
  const [t, qs] = set.split('+'), truth = JSON.parse(fs.readFileSync(t, 'utf8')) as Truth
  let f0 = 0, r0 = 0, a0 = 0, n0 = 0, no0 = 0, told0 = 0
  for (const q of JSON.parse(fs.readFileSync(qs, 'utf8')) as Q[]) {
    const a = say(s, q.q), hits = ask(s, q.q).hits
    if (q.none) {
      no0++
      if (a.level === 'none') n0++; else console.log(`  ${q.id} none? ${a.level}: ${q.q} -> ${hits[0]?.doc.path} "${hits[0]?.passages[0]?.mark}"`)
      continue
    }
    a0++
    const five = [...new Set(passagesIn(a.text).map((p) => { const d = docAt(p.href)!; return `${d.path}#${d.place.page || 1}` }))]
    const files = [...new Set(five.map((x) => x.slice(0, x.lastIndexOf('#'))))].slice(0, 5)
    const here = files.includes(q.file!) && five.includes(`${q.file}#${q.page || 1}`)
    const p = hits.find((h) => h.doc.path === q.file)?.passages.find((x) => x.kind === 'picture' || x.n === q.page)
    if (!here || !p) { console.log(`  ${q.id} NOT FOUND (${a.level}): ${q.q} -> ${files.join(', ')} [wanted ${q.file}#${q.page} "${q.answer}"]`); continue }
    f0++
    if (a.level === 'none') told0++
    const m = marksOn(s, q.file!, p.kind === 'picture' ? 0 : p.n, s.toMark(q.file!, p.kind === 'picture' ? 0 : p.n, p.text)), page = truth[q.file!].pages[(q.page || 1) - 1], [W, H] = page.size
    const mid = page.words.map((w) => [w.q.reduce((n, c) => n + c[0], 0) / 4 / W, w.q.reduce((n, c) => n + c[1], 0) / 4 / H])
    const on = mid.map(([x, y]) => (m?.quads || []).some((z) => inside(z, x, y)))
    const got = q.words!.filter((i) => on[i]).length, held = on.filter(Boolean).length
    if (got >= q.words!.length / 2 && held <= Math.max(40, page.words.length / 4)) r0++
    else console.log(`  ${q.id} MARK ${got}/${q.words!.length}, ${held} marked (${a.level}): ${q.q} -> ${JSON.stringify(p.marks)} [wanted "${q.answer}"]`)
  }
  console.log(`${path.basename(qs)}: found ${f0}/${a0}, mark right ${r0}/${f0}, "not in there" ${n0}/${no0}; found, but only as "the nearest": ${told0}`)
  found += f0; asked += a0; right += r0; none += n0; nones += no0
}
console.log(`ALL: found ${found}/${asked}, mark right ${right}/${found} = ${((100 * right) / Math.max(1, found)).toFixed(1)} %, "not in there" ${none}/${nones}`)
s.close()
