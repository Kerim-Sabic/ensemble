// Independent decision + accounting check. Takes the BFCL labels and schema
// validation as inputs. Never executes a model response. No third-party code.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const hash = s => createHash('sha256').update(s).digest('hex')
const sortKey = key => (a,b) => hash(key+a).localeCompare(hash(key+b))
const sum = (rows, f) => rows.reduce((s, r) => s+f(r),0)
const within = (x,y) => assert.ok(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-7, 'Recalculation differs')
const families = ['simple_python','multiple','parallel','parallel_multiple']
const trials = {one:1, solo:2, adaptive:5, two:2, three:3, four:4, samples:4, serial:4}
const parallel = new Set(['two','three','four','samples'])
const roles = new Set(['adaptive','two','three','four'])
const untilAccepted = new Set(['adaptive','solo'])
const reserve = 5120
const timeLimit = 120

function identities(base) {
  const pins = JSON.parse(fs.readFileSync(new URL('bfcl-pins.json',import.meta.url)))
  const ids = []
  for (const family of families) {
    const name = 'BFCL_v4_'+family+'.json'
    const body = fs.readFileSync(path.join(base,'bfcl','inputs',name))
    assert.deepEqual([body.length,hash(body)],pins['data/'+name])
    const source = body.toString('utf8').trim().split('\n').filter(Boolean)
      .map(l=>JSON.parse(l).id).sort(sortKey('ensemble-v8/bfcl/1|')).slice(100)
      .sort(sortKey('interleave|')).slice(0,32)
    assert.equal(source.length,32)
    ids.push(...source)
  }
  return ids.sort(sortKey('interleave|'))
}

function evaluate(obs, available=20480, full=false) {
  const {arm,workers,elapsed} = obs
  const cap = Math.min(20480,available)
  const n = trials[arm]
  if (cap < (parallel.has(arm) ? n : 1)*reserve) return null
  assert.ok(n && elapsed>0)
  const slots = roles.has(arm) ? ['initial','coverage','contracts','grounding','counter'] :
    ['initial','sample1','sample2','sample3']
  const seen = [], counts = new Map()
  let prompt=0, decode=0, repeats=0, repeatTokens=0, invalid=0, capped=0
  for (let i=0;i<n && cap-prompt-decode>=reserve;i++) {
    const w = workers[i]
    assert.ok(w && w.name===slots[i])
    assert.equal(typeof w.schema,'boolean')
    assert.equal(typeof w.correct,'boolean')
    assert.equal(typeof w.capped,'boolean')
    assert.match(w.key,/^([a-f0-9]{64})?$/)
    assert.ok(w.returned>0 && w.returned<=elapsed && (!seen.length || parallel.has(arm) || seen.at(-1).returned<=w.returned))
    assert.ok(Number.isInteger(w.prompt) && w.prompt>0 && Number.isInteger(w.decode) &&
              w.decode>=0 && w.decode<=3072 && w.decode+w.prompt<=reserve)
    if (w.key && counts.has(w.key)) { repeats++; repeatTokens+=w.prompt+w.decode }
    counts.set(w.key,1+(counts.get(w.key)||0))
    if (!w.key) invalid++
    if (w.capped) capped++
    seen.push(w)
    prompt+=w.prompt
    decode+=w.decode
    if (untilAccepted.has(arm) && w.schema) break
  }
  const rank = w => (w.schema?64:0)+(w.key?8:0)+counts.get(w.key)
  const best = seen.reduce((a,b)=>rank(b)>rank(a)?b:a)
  if (full) {
    assert.equal(workers.length,seen.length)
    assert.equal(obs.selected,best.name)
    assert.equal(obs.cost,prompt+decode)
  }
  const partial = +(seen.length<workers.length)
  const duration = partial ? seen.at(-1).returned : elapsed
  const timeout = +(duration>timeLimit)
  const ok = +(best.correct && !timeout)
  const oracle = +seen.some(w=>w.correct)
  return {ok,timeout,oracle,partial,attempts:seen.length,cost:prompt+decode,
    prompt,decode,repeats,repeat_tokens:repeatTokens,invalid,capped,
    missed:+(oracle && !best.correct),no_hit:1-oracle,
    discarded:sum(seen,w=>+w.correct)-(+best.correct),elapsed:duration,penalty:ok?duration:timeLimit}
}

function verify(rows, report, n=128) {
  assert.equal(rows.length,n)
  const index = new Map()
  for (const r of rows) {
    assert.ok(families.includes(r.family))
    assert.match(r.id, new RegExp('^'+r.family+'_[0-9]+$'))
    assert.ok(!index.has(r.id))
    const names = Object.keys(trials).sort(sortKey('timing/8.1/'+r.id+'/'))
    assert.deepEqual(r.observations.map(x=>x.arm),names)
    index.set(r.id, Object.fromEntries(r.observations.map(x=>[x.arm,x])))
  }
  const results = {}
  for (const arm of Object.keys(trials)) {
    const values = Array.from(index.values(), x=>x[arm])
    const totals = report.arms[arm]
    const batch = values.map(obs=>evaluate(obs,20480,true))
    results[arm]=batch
    for (const key of Object.keys(batch[0])) {
      if (key==='partial') continue
      const measured = sum(batch,r=>r[key])
      if (key==='elapsed'||key==='penalty') within(measured/n,totals.timing[key].mean)
      else assert.equal(measured,totals[key],key)
    }
    for (const f of families)
      assert.equal(batch.filter((r,i)=>rows[i].family===f && r.ok).length,totals.family[f])
    for (const limit of [1280,2560,5120]) {
      const paid={available:n*limit, left:n*limit, served:0, unserved:0, partial:0, attempts:0,cost:0,ok:0}
      for (const obs of values) {
        const x = evaluate(obs,paid.left)
        if (!x) {paid.unserved++;continue}
        paid.left-=x.cost
        for(const k of ['cost','ok','partial','attempts']) paid[k]+=x[k]
        paid.served++
      }
      assert.deepEqual(paid,report.wallets[limit][arm])
    }
  }
  for (const [key,stats] of Object.entries(report.comparisons)) {
    const [a,b] = key.split('-vs-').map(name=>results[name])
    const difference = (name,i)=>a[i][name]-b[i][name]
    const wins=a.filter((_,i)=>difference('ok',i)>0).length
    const losses=a.filter((_,i)=>difference('ok',i)<0).length
    assert.deepEqual([wins,losses,n-wins-losses],[stats.wins,stats.losses,stats.ties])
    within((wins-losses)/n,stats.delta)
    within(sum(a,r=>r.cost)/sum(b,r=>r.cost),stats.ratio)
    for (const metric of ['elapsed','penalty'])
      within((sum(b,r=>r[metric])-sum(a,r=>r[metric]))/n,stats[metric+'_saved'].seconds)
  }
  return results
}

function main() {
  const base=path.resolve(process.env.ENS_LAB,'public')
  const raw=fs.readFileSync(path.join(base,'results/parallel-local.jsonl'))
  const report=JSON.parse(fs.readFileSync(path.join(base,'results/parallel-aggregate.json')))
  assert.equal(hash(raw),report.digest)
  const rows=raw.toString('utf8').trim().split('\n').map(s=>JSON.parse(s))
  assert.deepEqual(rows.map(r=>r.id),identities(base))
  verify(rows,report)
  console.log('Recomputed all 1,024 selections, 24 shared wallets and paired point estimates from the public benchmark.')
  const warm=report.warm.runs
  assert.equal(warm[0].after,0)
  assert.equal(sum(warm,w=>w.cost),report.warm.cost)
  within(sum(warm,w=>w.seconds),report.warm.seconds)
  if(warm.length>1){
    const first=new Set(warm.map(w=>Math.floor(w.after/8)))
    const hold=rows.filter((_,i)=>!first.has(i))
    assert.deepEqual([...first],report.omitting_start_cases.removed)
    verify(hold,report.omitting_start_cases,hold.length)
    console.log('Also recomputed the sensitivity on',hold.length,'cases without start effects.')
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
export { evaluate, verify }
