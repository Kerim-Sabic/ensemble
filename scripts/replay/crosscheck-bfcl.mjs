// Pure Node, no inference code. Rebuild every decision from public label bits
// and blinded equivalence classes. This checks arithmetic, not the truth of reference answers.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const root = process.argv.includes('--recorded')
  ? path.resolve('scripts/replay/observations')
  : path.resolve(process.env.ENS_LAB, 'public', 'results')
const split = process.argv[2] ?? 'test'
assert.ok(['test','dev'].includes(split))
const n = split === 'test' ? 320 : 80
const hash = s => createHash('sha256').update(s).digest('hex')
const lanes = ['initial','sample1','sample2','sample3','sample4','coverage','contracts','grounding','counter','revision']
const pools = { samples:[0,1,2,3,4], roles:[0,5,6,7,8], repair:[0,9] }
function binom(w,l) {
  const n = w+l
  let mass = 2**-n, total = 0
  for (let k=0;k<=Math.min(w,l);k++) {
    total += mass
    mass *= (n-k)/(k+1)
  }
  return Math.min(2*total,1)
}
function checked(row) {
  const [task,family,tools,values] = row
  assert.ok(task && family && tools && values.length===10)
  const attempts = values.map(([ok,schema,key,input,out,seed,finish,thinking,ms],i)=>{
    for(const bit of [ok,schema,finish,thinking]) assert.ok(bit===1 || bit===0)
    assert.equal(seed,parseInt(hash('seed1|'+task+'|'+lanes[i]).slice(0,7),16))
    assert.ok(input>0 && out>=0 && out<=3072 && input+out<=5120 && ms>=0)
    assert.ok(Number.isInteger(key) && key>=0 && key<=10)
    if(!finish || !key) assert.ok(!ok && !schema && !key)
    return {ok,schema,key,input,out,cost:input+out,seq:i}
  })
  return {attempts,tools,family,task}
}
function decide(name,cap,{attempts,tools}) {
  const [pool,n,stop,...last] = name.split('-')
  const tie = last.join('-')
  const possible = pools[pool].slice(0,Number(n)).map(i=>attempts[i])
  const chosen = []
  let left = cap, repeats=0, repeat_tokens=0
  for(const row of possible) {
    if(left < 5120) break
    const before = chosen.filter(x=>x.schema)
    if(stop==='schema' && before.length) break
    if(stop==='uncertain' && tools===1 && chosen[0]?.schema) break
    if((stop==='pair'||stop==='uncertain') && new Set(before.map(r=>r.key)).size<before.length) break
    if(row.key && chosen.some(x=>x.key===row.key)) {
      repeats++
      repeat_tokens+=row.cost
    }
    chosen.push(row)
    left-=row.cost
  }
  // Numerical ranks designed independently: validity, parseability, multiplicity or recency.
  const rank = t => {
    if(tie==='latest') return chosen.indexOf(t)
    const extra = tie==='valid-last' ? chosen.indexOf(t) : chosen.filter(r=>r.key===t.key).length
    return 100*t.schema + 10*Number(!!t.key) + extra
  }
  const best = chosen.slice().sort((a,b)=>rank(b)-rank(a))[0]
  const oracle = Number(chosen.some(x=>x.ok))
  const prompt = chosen.reduce((n,x)=>n+x.input,0)
  const cost = cap-left
  return {
    ok:best.ok, width:chosen.length, oracle, lost:oracle-best.ok, repeats, repeat_tokens, cost, prompt, decode:cost-prompt,
    invalid:chosen.filter(x=>!x.schema).length, schema_only:Number(best.schema && !best.ok), reference_only:Number(best.ok && !best.schema)
  }
}
function count(values,field) { return values.reduce((t,x)=>t+x[field],0) }
for(const model of ['4b','8b']){
  const prefix = path.join(root,model+'-'+split)
  const report = JSON.parse(fs.readFileSync(prefix+'.json','utf8'))
  const data = fs.readFileSync(prefix+'.jsonl','utf8')
  assert.equal(hash(data),report.ledger)
  const cases = data.trim().split('\n').map(s=>checked(JSON.parse(s)))
  for(const {task,family} of cases) assert.match(task,new RegExp('^'+family+'_[0-9]+$'))
  assert.equal(new Set(cases.map(r=>r.task)).size,n)
  assert.equal(cases.length,n)
  const families = [...new Set(cases.map(r=>r.family))]
  assert.equal(families.length,4)
  for(const f of families) assert.equal(cases.filter(r=>r.family===f).length,n/4)
  const attempts = cases.flatMap(r=>r.attempts)
  assert.equal(count(attempts,'input'),report.collection.prompt)
  assert.equal(count(attempts,'out'),report.collection.decode)
  let totals=0,paired=0
  assert.deepEqual(Object.keys(report.profiles),['8192','16384','25600'])
  for(const [cap,policies] of Object.entries(report.profiles)) {
    for(const [name,summary] of Object.entries(policies)) {
      const rows = cases.map(t=>decide(name,Number(cap),t))
      for(const column of Object.keys(rows[0])) assert.equal(count(rows,column),summary[column],name+' '+column)
      const distribution = {}
      for(const row of rows) distribution[row.width]=(distribution[row.width]??0)+1
      assert.deepEqual(distribution,summary.distribution)
      totals++
    }
  }
  const main = cases.map(row=>decide(report.spec.adaptive,8192,row))
  for(const [name,pair] of Object.entries(report.paired)){
    const alt = cases.map(row=>decide(name,8192,row))
    const delta = main.map((x,i)=>x.ok-alt[i].ok)
    function compare(ds,p) {
      const w=ds.filter(d=>d>0).length,l=ds.filter(d=>d<0).length
      assert.deepEqual([w,l],[p.wins,p.losses])
      assert.ok(Math.abs((w-l)/ds.length-p.delta)<1e-10)
      if('p' in p) assert.ok(Math.abs(binom(w,l)-p.p)<1e-10)
    }
    compare(delta,pair)
    for(const f of families) compare(delta.filter((d,i)=>cases[i].family===f),pair.families[f])
    assert.ok(Math.abs(pair.ratio-count(main,'cost')/count(alt,'cost'))<1e-10)
    paired++
  }
  console.log('Verified',model,split,n,'tasks,',attempts.length,'outputs,',totals,'policy budgets,',paired,'paired comparisons.')
}
