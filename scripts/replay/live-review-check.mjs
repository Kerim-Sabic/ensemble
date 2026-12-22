import { build } from 'rolldown'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const out=path.resolve('out','replay')
fs.mkdirSync(out,{recursive:true})
const root=fs.mkdtempSync(path.join(out,'checkpoint-'))
const external = JSON.parse(fs.readFileSync('package.json','utf8')).scripts['auto-test'].split(' && ')[0].split(' --external ').slice(1)
const file=path.join(root,'worker.mjs')
await build({input:path.resolve('scripts/replay/live-review.ts'),external,platform:'node',output:{file,format:'esm'}})
function run(code,...args){
  const p=spawnSync(process.execPath,[file,...args],{windowsHide:true,timeout:35000,encoding:'utf8'})
  if(p.status!==code)throw Error(JSON.stringify({args,expected:code,got:p.status,err:p.error?.message,stderr:p.stderr?.slice(-2000),stdout:p.stdout?.slice(-500)}))
  if(!code)return JSON.parse(p.stdout.trim().split('\n').at(-1))
}
if(process.argv.includes('--compare')){
  const res=run(0,'compare')
  assert.ok(res.subjects>=200&&res.checks>res.subjects)
  console.log('matched snapshots and receipts',res)
  // Negative control. Change the synthetic worker in its private output folder only.
  const mutated=path.join(root,'bridged.mjs')
  const bundle=fs.readFileSync(file,'utf8')
  const broken=bundle.replace(/a <= last\[1\] \+ 1e-9/, 'a <= last[1] + 0.0001')
  assert.notEqual(broken===bundle,true,'Missing adjacency test in worker')
  fs.writeFileSync(mutated,broken)
  const res2=spawnSync(process.execPath,[mutated,'compare'],{windowsHide:true,timeout:35000,encoding:'utf8'})
  assert.equal(res2.status,1)
  assert.match(res2.stderr,/checkpoint divergence/)
  console.log('caught a false join across a missing sample')
}else if(process.argv.includes('--timing')){
  const samples=run(0,'measure')
  const median=k=>samples.map(s=>s[k]).sort((a,b)=>a-b)[Math.floor(samples.length/2)]
  console.log({n:samples.length,medianFinalMs:median('plain'),medianSnapshotsMs:median('saving'),medianExtraMs:median('extra'),
    maxSnapshot:Math.max(...samples.map(s=>s.max)),bytes:Math.max(...samples.map(s=>s.length))})
  assert.ok(median('extra')<50)
}else{
  const pair=(close,fps,rate,cut,sound,total,size=1)=>{
    const abrupt = close==='exit'||close==='timer'
    const outcomes=[false,true].map(enabled=>{
      const dir=fs.mkdtempSync(path.join(root,'trial-'))
      fs.writeFileSync(path.join(dir,'private-fixture'),'local only')
      const spec=JSON.stringify({close,fps,rate,cut,sound,total,size,enabled})
      run(close==='early'?71:abrupt?72:0,'write',dir,spec)
      const r=run(0,'read',dir,spec)
      assert.equal(r.receipts,Number(abrupt?enabled:close!=='early'),spec)
      return r
    })
    if(abrupt)for(const k of ['duplicates','seconds'])assert.ok(outcomes[0][k]>outcomes[1][k])
    return outcomes
  }
  if(process.argv.includes('--timer')){
    console.log('ordinary automatic save',pair('timer',25,48000,8,10,15))
  }else if(process.argv.includes('--confirm')){
    const pairs=[]
    for(const fps of [24,30,60])for(const rate of [44100,48000])for(const cut of [7,39,83])
      pairs.push(pair('exit',fps,rate,cut,cut+(pairs.length%2?2:-2),90))
    const totals=[0,1].map(i=>({repeatFrames:pairs.reduce((s,p)=>s+p[i].duplicates,0),repeatSeconds:pairs.reduce((s,p)=>s+p[i].seconds,0)}))
    console.log(pairs.length,'paired cuts',totals)
    console.log('16 clips',pair('exit',24,44100,7,5,90,16))
  }else{
    for(const close of ['exit','early','complete','stop'])console.log(close,pair(close,25,48000,8,10,15))
  }
  console.log('PASS')
}
