// No accounts, commands from proposed changes, or persistent repositories.
// Cross-check object contents and parents with Git plumbing, separately from
// the desktop's merge-tree and first-parent log.
import { build } from 'rolldown'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'

const scratch=path.resolve('out/replay')
fs.mkdirSync(scratch,{recursive:true})
const parent=fs.mkdtempSync(path.join(scratch,'accept-'))
const external=JSON.parse(fs.readFileSync('package.json','utf8')).scripts['auto-test'].split(' && ')[0].split(' --external ').slice(1)
const env={...process.env,ENSEMBLE_DEMO:'1',ENSEMBLE_PROOF_ROOT:parent}
for(const k of Object.keys(env)) if(/^GIT_/i.test(k))delete env[k]
env.GIT_CONFIG_GLOBAL=path.join(parent,'empty')
env.GIT_CONFIG_NOSYSTEM='1'
fs.writeFileSync(env.GIT_CONFIG_GLOBAL,'')
const compile=async previous=>{
  const file=path.join(parent,previous?'previous.mjs':'new.mjs')
  const snapshot={
    name:'published-baseline',
    setup(b){
      b.onLoad({filter:/[\\/]src[\\/]main[\\/](hub|parallel-git)\.ts$/},args=>{
        const name=path.relative(process.cwd(),args.path).replaceAll('\\','/')
        const contents=execFileSync('git',['show','b11e1a3f:'+name],{encoding:'utf8',maxBuffer:8_000_000})
        return {contents,loader:'ts'}
      })
    },
  }
  await build({input:'scripts/replay/acceptance.ts',platform:'node',plugins:previous?[snapshot]:[],external,output:{file,format:'esm'}})
  return file
}
const reduced=process.argv.includes('--smoke')
const timing=process.argv.includes('--timing')
const points={intent:81,git:82,close:83,complete:0}
const launch=(dir,file,phase,point,id)=>{
  const child=spawnSync(process.execPath,['--disable-warning=ExperimentalWarning',file,dir,phase,point,String(id)],
    {encoding:'utf8',env,windowsHide:true,timeout:60_000})
  const expected=phase==='apply'?points[point]:0
  assert.equal(child.status,expected,[dir,phase,child.stderr,child.stdout,child.error].join('\n'))
  return expected?null:JSON.parse(child.stdout.trim().split(/\r?\n/).at(-1))
}

function trial(id,file) {
  const dir=path.join(parent,'p'+id)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir,'fixture'),'isolated')
  const call=(phase,point='complete',executable=file)=>launch(dir,executable,phase,point,id)
  const meta=call('setup')
  const git=(...args)=>execFileSync('git',args,{cwd:path.join(dir,'project'),encoding:'utf8',windowsHide:true,env}).trimEnd()
  const entries=ref=>git('ls-tree','-r','-z',ref).split('\0').filter(Boolean).map(line=>{
    const [object,name]=line.split('\t')
    return [name,object]
  })
  const head=()=>git('rev-parse','HEAD')
  const checkObjects=at=>{
    const expected=new Map(entries(meta.base))
    const branch=new Map(entries(meta.tip))
    for(const name of [meta.name,meta.near,'old.dat']) {
      if(branch.has(name))expected.set(name,branch.get(name))
      else expected.delete(name)
    }
    assert.deepEqual(new Map(entries(at)),expected)
    const parents=git('cat-file','-p',at).split('\n\n')[0].split('\n').filter(l=>l.startsWith('parent ')).map(l=>l.slice(7))
    assert.deepEqual(parents,[meta.base,meta.tip])
  }
  return {git,meta,head,call,checkObjects}
}

function confirm(file) {
  // Cut after recording intent, after Git and after committing the final row.
  // Also include a clean completion and two kinds of lookalike commit.
  const points=['intent','git','close','complete','git','intent','git','intent','git','close','git','intent','git','intent','git','intent','complete','close','git','intent']
  let merged=0,seen=0,blocked=0,exits=0,changedAfter=0
  for(const [i,point] of points.entries()){
    if (reduced ? i>=4 : i<4) continue
    const {git,call,head,checkObjects,meta:m}=trial(i,file)
    call('apply',point)
    exits+=Number(point!=='complete')
    const done=point==='close'||point==='complete'
    const committed=point!=='intent'
    const at=head()
    const saved=call('check')
    assert.equal(saved.state,done?'merged':'active')
    assert.equal(saved.merge,done?at:undefined)
    assert.equal(!!saved.receipt,!done)
    if(committed){ checkObjects(at);merged++ }
    else assert.equal(at,m.base)
    let valid=committed
    if(!done){
      // An unrecorded decision cannot authorize changing the worker's checkout.
      const note=path.join(m.checkout,'local-notes.txt')
      fs.writeFileSync(note,'Preserve this draft at any interruption.\n')
      if ([4,6,12,14].includes(i)){
        git('commit','--allow-empty','-q','-m','Later unrelated work')
        changedAfter++
      }
      if([5,7,11,13,15].includes(i)){
        const tree=i===5 ? m.base : saved.receipt.tree
        // Wrong tree with both parents, cherry-pick, reversed parents,
        // an extra commit in between, or no merge on the original branch.
        let first=m.base
        if(i===13) first=git('commit-tree',m.base+'^{tree}','-p',m.base,'-m','Different parent')
        const parents=i===7?[m.base]:i===11?[m.tip,m.base]:[first,m.tip]
        const fake=git('commit-tree',tree+'^{tree}',...parents.flatMap(p=>['-p',p]),'-m','Similar result')
        if(i===15)git('branch','side',fake)
        else git('update-ref','refs/heads/proof',fake,m.base)
        valid=false
      }
      if(i===8){
        git('switch','-qc','other')
        valid=false
      }
    }
    const before=head()
    const line=git('rev-parse','proof')
    const proof=call('read')
    const again=call('check')
    if(done || valid){
      assert.equal(again.merge,at)
      assert.equal(again.state,'merged')
      if(!done){assert.equal(proof.found,at);assert.ok(proof.ok);seen++}
    }else{
      assert.equal(proof.found,undefined)
      assert.equal(proof.ok,false)
      assert.equal(again.state,'active')
      assert.deepEqual(again.receipt,saved.receipt)
      blocked++
    }
    assert.equal(head(),before)
    assert.equal(git('rev-parse','proof'),line)
    if(!done) {
      assert.equal(git('rev-parse',m.branch),m.tip)
      assert.equal(fs.readFileSync(path.join(m.checkout,'local-notes.txt'),'utf8'),'Preserve this draft at any interruption.\n')
    }
    console.log('Verified',i+1,point,done?'saved':valid?'recorded':'held')
  }
  console.log(JSON.stringify({tests:reduced?4:points.length-4,exits,merged,seen,changedAfter,blocked,wrong:0,lostEdits:0,repeats:0}))
}

function measure(file,old){
  const measurements=[]
  for(let i=1;i<=10;i++){
    const {call}=trial(i,file)
    const times={}
    for(const current of i%2?[true,false]:[false,true]){
      times[current?'current':'prior']=call('time','complete',current?file:old).timings
    }
    const avg=xs=>xs.reduce((a,b)=>a+b)/xs.length
    measurements.push([avg(times.prior),avg(times.current)].map(Math.round))
  }
  console.log(JSON.stringify({unit:'ms',previousThenCurrent:measurements}))
}
try {
  const file=await compile(false)
  if(timing)measure(file,await compile(true))
  else confirm(file)
} finally {
  if(path.dirname(fs.realpathSync(parent))===fs.realpathSync(scratch) && path.basename(parent).startsWith('accept-')) {
    fs.rmSync(parent,{recursive:true,force:true,maxRetries:4})
  }
}
