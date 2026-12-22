// Cross-check using Node's TypeScript transformer and ESM linker rather than
// the primary evaluator's bundled CommonJS. No generation or profile reads.
// The two programs share the human-written contracts. This is a software
// check of the reported test results, not an independent human review.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import path from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {SourceTextModule,createContext} from 'node:vm'
import {contracts} from './archive-cases.mjs'

const released='0af96f853f470f446173451d7d977b19efddcddc'
const repo=(...args)=>execFileSync('git',['--no-replace-objects',...args],{encoding:'utf8',windowsHide:true})
const tree=new Set(repo('rev-list','--first-parent',released).trim().split('\n'))
const sha=text=>createHash('sha256').update(text).digest('hex')
const cache=new Map()
const allowed=new Set(['astra','auto','budget','channel-study','film-direction','github','links','shot-timing',
  'skills','taskfit','tools','trace','verify-fit','video-accounts'])
async function moduleAt(ref,subject) {
  const key=ref+':'+subject
  if (cache.has(key)) return cache.get(key)
  const rev=repo('rev-parse','--verify',ref+'^{commit}').trim()
  assert.ok(tree.has(rev))
  const sandbox=createContext({URL,URLSearchParams,TextEncoder,TextDecoder},
    {codeGeneration:{strings:false,wasm:false}})
  const loaded=new Map()
  function file(name) {
    if (loaded.has(name)) return loaded.get(name)
    assert.ok(allowed.has(name))
    const text=repo('show',rev+':src/shared/'+name+'.ts')
    const module=new SourceTextModule(stripTypeScriptTypes(text,{mode:'transform'}),
      {context:sandbox,identifier:name})
    loaded.set(name,module)
    return module
  }
  const root=file(subject)
  await root.link(s=>{
    assert.match(s,/^\.\/[a-z-]+$/)
    return file(s.slice(2))
  })
  await root.evaluate({timeout:1000})
  cache.set(key,root.namespace)
  return root.namespace
}

function confirm(c,old,now,input,expected) {
  assert.equal(typeof input,'string')
  assert.match(input,/^[\x20-\x7e]{1,128}$/)
  assert.notEqual(expected,undefined)
  assert.equal(c.expect(input),expected)
  assert.equal(c.read(now,input),expected)
  assert.notEqual(c.read(old,input),expected)
}

const functions={}
for (const c of contracts) {
  const old=(await moduleAt(c.change+'^1',c.subject))[c.fn]
  const now=(await moduleAt(c.change,c.subject))[c.fn]
  confirm(c,old,now,c.sample,c.expect(c.sample))
  functions[c.id]={old,now,c}
}
console.log(contracts.length,'historical witnesses reproduced on the two original commits using Node ESM')

for (const split of process.argv.slice(2)) {
  assert.ok(['dev','test'].includes(split))
  const dir=process.env.ENS_LAB
  const db=new DatabaseSync(path.join(dir,'archive-'+split+'.sqlite'),{readOnly:true})
  const report=JSON.parse(fs.readFileSync(path.join(dir,'public','results','archive-'+split+'.json')))
  const rows=db.prepare("SELECT task,arm,payload FROM trial WHERE task<>'warm' ORDER BY rowid").all()
  db.close()
  const groups=[...new Set(contracts.map(c=>c.group))]
  const development=new Set(groups.sort((a,b)=>sha('ens/8/archive/group/'+a).localeCompare(sha('ens/8/archive/group/'+b))).slice(0,Math.ceil(groups.length/4)))
  const tasks=contracts.filter(c=>development.has(c.group)===(split==='dev')).map(c=>c.id)
    .sort((a,b)=>sha('archive-v8/order/'+a).localeCompare(sha('archive-v8/order/'+b)))
  const arms={one:[1],repeat:[1,1,1,1],repair:[1,1,1,1],pair:[2],roles:[4],copies:[4],adaptive:[1,2,1],focused:[1,1,1,1]}
  assert.equal(rows.length,tasks.length*Object.keys(arms).length)
  let accepted=0
  for (const [arm,waves] of Object.entries(arms)) {
    const actual=rows.filter(row=>row.arm===arm)
    assert.deepEqual(actual.map(r=>r.task),tasks)
    let attempts=0,cost=0,ok=0,repeated=0
    const wallets=[1280,2560,5120].map(scale=>({left:tasks.length*scale,ok:0,served:0,cost:0,attempts:0}))
    for (const row of actual) {
      const {c,old,now}=functions[row.task]
      const {records,choice,elapsed,loaded}=JSON.parse(row.payload)
      const seen=new Set()
      let i=0,first
      const spending=wallets.map(w=>w.left)
      const active=wallets.map(()=>true)
      for (const width of waves) {
        const block=records.slice(i,i+width)
        assert.equal(block.length,width)
        let price=0
        for (const w of block) {
          attempts++
          assert.equal(w.index,i++)
          const raw=w.raw
          assert.ok(raw.prompt>0 && raw.decode>=0 && raw.prompt+raw.decode<=5120)
          price+=raw.prompt+raw.decode
          if (w.result==='shape') continue
          assert.equal(raw.finish,'stop')
          const {input,expected}=JSON.parse(raw.text)
          if (seen.has(input)) repeated++
          seen.add(input)
          if (w.result==='pass') {
            confirm(c,old,now,input,expected)
            accepted++
            if (!first||w.checked<first.checked) first=w
          } else {
            const valid=c.expect(input)
            assert.ok(valid===undefined || expected!==valid ||
                      c.read(old,input)===valid || c.read(now,input)!==valid)
          }
        }
        cost+=price
        for (const [j,bank] of wallets.entries()) {
          if (!active[j] || bank.left<width*5120) {active[j]=false; continue}
          bank.left-=price
          bank.cost+=price
          bank.attempts+=width
          if (first && elapsed<=120) bank.ok++
        }
        if (first) break
      }
      for (const [j,bank] of wallets.entries()) if (bank.left<spending[j]) bank.served++
      assert.equal(i,records.length)
      assert.equal(choice,first?.index??null)
      assert.equal(loaded,records.reduce((s,w)=>s+w.raw.prompt+w.raw.decode,0))
      if (first && elapsed<=120) ok++
    }
    const claimed=report.arms[arm]
    assert.deepEqual([attempts,cost,ok,repeated],[claimed.attempts,claimed.cost,claimed.ok,claimed.redundant])
    for (const [i,w] of wallets.entries()) assert.deepEqual({...w,unserved:tasks.length-w.served},report.wallets[1280*(2**i)][arm])
  }
  console.log(split,rows.length,'trials and',accepted,'passing witnesses checked against the repository')
}
