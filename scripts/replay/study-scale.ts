/** Synthetic Markdown only. No accounts, private directory, credentials or network.
 * Compile with pnpm exec rolldown scripts/replay/study-scale.ts --platform node --format esm --no-codeSplitting --file out/test/study-scale.mjs */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { Library } from '../../src/main/cortex/library'
import { studySnapshot } from '../../src/main/cortex/study'
import type { SkillInfo } from '../../src/shared/skills'
import { relatedStudies, studyDelta, type StudyRevision } from '../../src/shared/study-map'
import { learningNetwork, projectNetwork } from '../../src/renderer/src/components/cortex/learningNetwork'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-study-scale-'))
const N = 5000
const names = Array.from({ length: 200 }, (_, i) => 'test-method-' + i)
const url = (i: number) => 'https://example.org/field/' + i + '?year=2026'
const records = names.map((name, i): SkillInfo => ({
  name, learned: '2026-12-01', description: 'Test a procedure', status: 'active', curated:false, versions:0, lessons:0, lines:50,
  checked:'Local record', sources:Array.from({ length:20 }, (_, n) => url(n + i)), origin:'studied',
  usage:{reads:0,last:null,good:0,bad:0,corrected:0},
}))
const skills = {
  scan: () => {}, list: () => records,
  studyRevisions(name: string) {
    const meta = records.find(r => r.name === name)!
    const body = Array.from({length:80},(_,i)=> i + '. Test this claim ['+(i%20+1)+'].').join('\n')
    const revision: StudyRevision = { n:1,role:'current',file:{meta,body} }
    return {revisions:[revision],missing:0}
  },
}
const elapsed = (start:number) => Math.round((performance.now() - start) * 100) / 100
const cold = performance.now()
try {
  for (let i = 0; i < N; i++) {
    const target = path.join(root, 'Notes ' + Math.floor(i/100))
    if (i%100 === 0) fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, 'Fact ' + i + '.md'), ['# Public notes', '', '[A source](' + url(i%401) + ')', '~~~', url(0), '~~~', 'Body text '.repeat(70)].join('\n'))
  }
  const seededMs = elapsed(cold)
  const then = performance.now()
  const lib = new Library(root, {now: () => 10_000})
  lib.refresh()
  const indexMs = elapsed(then)
  // Measure the period during which a request to stop or type can't run.
  // The cold index is separate and predates the study view.
  const slices: number[] = []
  let last = performance.now()
  let ended = false
  function tick() {
    if (ended) return
    slices.push(elapsed(last))
    last = performance.now()
    setImmediate(tick)
  }
  setImmediate(tick)
  if (!process.argv.includes('--sync')) await lib.prepareStudyLinks()
  const time: number[] = []
  const projections: number[] = []
  for (let i = 0; i < 31; i++) {
    const t = performance.now()
    const study = studySnapshot(skills,lib,names[i])!
    time.push(elapsed(t))
    if (i === 0) {
      ended = true
      slices.push(elapsed(last))
    }
    const expected = new Set(Array.from({ length:N },(_,j)=>j).filter(j=>j%401>=i && j%401<i+20).map(j=>'Fact '+j))
    assert.equal(study.extra,0)
    assert.deepEqual(new Set(study.neighbors.filter(n=>n.kind==='note').map(n=>n.title)), expected)
    const start = performance.now()
    const rev = study.revisions[0]
    const neighbors = relatedStudies(rev, study.neighbors)
    const diff = studyDelta(rev.file)
    const net = learningNetwork(rev,diff.lines,neighbors,diff.added,diff.sourcesAdded)
    for (let j = 0; j < 24; j++) {
      const focus = net.all[(j*101+i) % net.all.length]
      const { dots, links } = projectNetwork(net,focus)
      assert.ok(dots.length <= 13 && dots.some(d=>d.node===focus))
      assert.ok(dots.every(d=>links.some(l=>l.a===d||l.b===d)))
    }
    projections.push(elapsed(start))
  }
  const firstMs = time.shift()
  const stats = (v:number[]) => { const a = v.toSorted((x,y)=>x-y); return { n:a.length, median:a[Math.floor(a.length/2)], p95:a[Math.ceil(.95*a.length)-1],max:a.at(-1) } }
  const coldStudyMs = Math.round(slices.reduce((a,b)=>a+b)*100)/100
  console.log(JSON.stringify({notes:N,studies:records.length,seededMs,indexMs,coldStudyMs,slices:stats(slices),firstMs,warmLookupMs:stats(time),buildAndProject24Ms:stats(projections),validatedSelections:projections.length*24}))
} finally { fs.rmSync(root, {recursive:true,force:true}) }
