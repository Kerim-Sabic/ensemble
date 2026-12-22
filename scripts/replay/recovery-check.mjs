// No service, credentials or installed profile. Exit nonzero if even one recovery observation fails.
import { build } from 'rolldown'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const scratch = path.resolve('out', 'replay')
fs.mkdirSync(scratch, { recursive: true })
const dir = fs.mkdtempSync(path.join(scratch, 'recovery-'))
const external = JSON.parse(fs.readFileSync('package.json','utf8')).scripts['auto-test'].split(' && ')[0].split(' --external ').slice(1)
const env = { ...process.env, ENSEMBLE_DEMO:'1', ENSEMBLE_CRASH_ROOT:dir }
const bundle = async name => {
  const file = path.join(dir, name+'.mjs')
  await build({input:'scripts/replay/'+name+'.ts',platform:'node',external,output:{file,format:'esm'}})
  return file
}
const run = (file, flags, { failure = false, count } = {}) => {
  const p = spawnSync(process.execPath,[file,...flags], {env,windowsHide:true,encoding:'utf8',timeout:300000})
  if (p.error) throw p.error
  process.stdout.write(p.stdout)
  const lines=p.stdout.trim().split(/\r?\n/).filter(l=>l.startsWith('{')).map(l=>JSON.parse(l))
  const last=lines.at(-1)
  if (!failure && p.status!==0) throw Error(p.stderr)
  if (failure) {
    assert.notEqual(p.status,0,'the control went undetected')
    assert.match(p.stderr,/AssertionError/)
    assert.equal(last.failed,1)
  }
  if (count) {
    assert.equal(last.trials ?? last.cuts,count)
    assert.equal(last.passed,count)
    assert.equal(last.failed,0)
  }
  return lines
}
const control=await bundle('kill-hub')
if(process.argv.includes('--include-control')) run(control,['--measure'])
run(control,['--protected'],{count:17})
run(await bundle('recovery-trials'),[],{count:21})
// Mutation: retain the claimed success of the handoff save, remove the actual persistence.
// An arbitrary crash, compilation failure, or an unselected test is not evidence of detection.
run(control,['--protected','--omit-commit','--only=saved-visible'],{failure:true})
const [cuts]=run(await bundle('storage-cuts'),[])
assert.ok(cuts.replacementPrefixes>500 && cuts.damagedPrefixes+1===cuts.replacementPrefixes)
assert.ok(cuts.oldEpoch && cuts.otherChat && cuts.fork && cuts.obstructed && cuts.reopen && cuts.ordinary && cuts.limits)
console.log('PASS 38 synthetic recovery boundaries, the missing-write mutation and the storage cuts')
if(process.argv.includes('--timing')) {
  const rows=run(await bundle('handoff-cost'),[])
  assert.equal(rows.length,4)
  const timings=rows.map(r=>r.observations.find(o=>o.method==='protected').ms)
  const ratio=timings.at(-1).median/timings[0].median
  console.log(JSON.stringify({p95BelowFrame:timings.every(t=>t.p95<1000/60),ratio,ratioBelowFour:ratio<4}))
  const pairs=run(await bundle('storage-response'),[])
  assert.equal(pairs.length,16)
  const bursts=pairs.map(row=>row.list.find(t=>t.method==='overlay'))
  const control=pairs.map(row=>row.list.find(t=>t.method==='snapshot'))
  console.log(JSON.stringify({p95BudgetExceeded:bursts.filter(t=>t.p95>=1000/60).length,
    totalWins:bursts.filter((b,i)=>b.total<control[i].total).length,pairs:pairs.length}))
}
