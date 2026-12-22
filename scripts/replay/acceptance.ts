// This executable only runs in a new local demo profile created by the parent.
// Drive the same Hub, handoff store and Git calls as the desktop.
import { Hub } from '../../src/main/hub'
import { baseline,stageJob,validateStage } from '../../src/main/parallel-git'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import type { Task } from '../../src/shared/types'

const [dir,phase,point,caseId] = process.argv.slice(2)
assert.equal(process.env.ENSEMBLE_DEMO,'1')
assert.equal(path.dirname(dir),process.env.ENSEMBLE_PROOF_ROOT)
assert.match(path.basename(dir),/^p\d+$/)
assert.ok(fs.existsSync(path.join(dir,'fixture')))
const dataDir=path.join(dir,'demo')
const root=path.join(dir,'project')
const out=(value:unknown)=>process.stdout.write(JSON.stringify(value)+'\n')
const git=(cwd:string,...args:string[])=>execFileSync('git',args,{cwd,windowsHide:true,encoding:'utf8'}).trim()
const project=(...args:string[])=>git(root,...args)
const h=new Hub({dataDir,version:'test',demo:true,mica:false,isFocused:()=>false,emit:()=>{},notify:()=>{}})
h.buildRuntime=()=>{throw Error('No runtime is needed.')}
await h.start()
const meta=path.join(dir,'case.json')

async function setup() {
  const i=Number(caseId)
  const name = i%2 ? 'sheet [3].md' : 'deeper/lecture [3].md'
  const near = name.replace('[3]','3')
  fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true})
  project('init','-qb','proof')
  project('config','user.name','Example')
  project('config','user.email','fixture@example.org')
  project('config','core.autocrlf','false')
  fs.writeFileSync(path.join(root,'spec.md'),'Keep the entries separate.\n')
  fs.writeFileSync(path.join(root,'index.md'),'No new section\n')
  if (i%3) fs.writeFileSync(path.join(root,name),'First draft\n')
  if (i%2) fs.writeFileSync(path.join(root,'old.dat'),Buffer.from([12,0,1]))
  project('add','-A')
  project('commit','-qm','Publish original chapter')
  const writes=[name,near,'old.dat']
  const claim={check:'Both entries present in the correct order',writes,reads:['spec.md']}
  const plan=await baseline(root,path.join(dir,'staging'),[{...claim,id:'chapter',title:'Expand index',brief:'Add missing entries.'}])
  const wt=await stageJob(plan,'t1','Chapter')
  await validateStage(wt,plan)
  fs.mkdirSync(path.dirname(path.join(wt.path,name)),{recursive:true})
  const write=(file:string,s:string|Buffer)=>fs.writeFileSync(path.join(wt.path,file),s)
  write(name,'Target '+i+'\n')
  write(near,'Neighbor '+i+'\n')
  if(i%2) git(wt.path,'rm','-q','old.dat')
  else write('old.dat',Buffer.from([0,3,4,254]))
  git(wt.path,'add','-A')
  git(wt.path,'commit','-qm','Add both pages')
  if (i%4===3) {
    write(name,'Target '+i+' updated\n')
    git(wt.path,'add','-A')
    git(wt.path,'commit','-qm','Proofread chapter')
  }
  if (i%3!==1) {
    fs.writeFileSync(path.join(root,'index.md'),'Keep this sibling change\n')
    project('commit','-am','Independent work','-q')
  }
  const chat=h.createChat({title:'One chapter',cwd:root})
  assert.ok(h['registerProtected'](chat))
  const row:Task={id:'t1',chatId:chat.id,createdAt:Date.now(),from:'fixture',to:'writer',status:'done',
    handoff:{attempt:1,signature:'a'.repeat(64)},worktree:wt,brief:'Add the two pages.',title:'Chapter',result:'Check both entries.',
    parallel:{...claim,batch:'book',owner:'demo',job:'chapter',worker:'writer',repo:plan.repo,profile:'script'}}
  const rows=h.tasksOf(chat.id)
  rows.push(row)
  assert.ok(h['commitTask'](row))
  const id=chat.id
  const result={id,name,near,base:project('rev-parse','HEAD'),tip:git(wt.path,'rev-parse','HEAD'),checkout:wt.path,branch:wt.branch,
    trunk:wt.baseSha}
  fs.writeFileSync(meta,JSON.stringify(result))
  return result
}

async function check() {
  if(phase==='setup')return out(await setup())
  const {id,name}=JSON.parse(fs.readFileSync(meta,'utf8'))
  assert.ok(h.chats.has(id))
  const [task]=h.tasksOf(id)
  assert.equal(task.status,'done')
  const wt=task.worktree!
  assert.equal(wt.repo,root)
  const state=()=>({state:wt.state,receipt:wt.accepting,merge:wt.mergeSha})
  if(phase==='check')return out(state())
  if (phase==='time') {
    const timings:number[]=[]
    for(let j=0;j<2;j++) {
      const at=performance.now()
      const r=await h.worktreeReview(id,'t1')
      const result=await h.worktreeDiff(id,'t1',name,r?.parallel?.stamp)
      timings.push(performance.now()-at)
      assert.ok(r?.parallel?.stamp)
      assert.ok(result.includes('Target'))
    }
    return out({timings})
  }
  const v=await h.worktreeReview(id,'t1')
  const proof=v?.parallel
  if(phase==='read') {
    if(wt.state==='merged')return out(state())
    const denied=await h.worktreeChanges(id,'t1','Repeat it.')
    assert.ok(!denied.ok,'A pending operation restarted the worker')
    const result=await h.worktreeMerge(id,'t1',proof?.stamp ?? 'unavailable')
    return out({...state(),found:proof?.found,ok:result.ok})
  }
  assert.ok(proof?.stamp && proof.tree && proof.base && proof.tip,JSON.stringify(v))
  const text=await h.worktreeDiff(id,'t1',name,proof.stamp)
  assert.ok(text.includes('+Target') && !text.includes('Neighbor'),text)
  assert.equal(await h.worktreeDiff(id,'t1','index.md',proof.stamp),'')
  assert.equal(await h.worktreeDiff(id,'t1',name,'bad-stamp'),'')
  const save=h['saveHandoff'].bind(h)
  let writes=0
  h['saveHandoff']=(...args)=>{
    const step=++writes
    if (point==='git' && step===2) process.exit(82)
    const done=save(...args)
    assert.ok(done)
    if (point==='intent' && step===1) process.exit(81)
    if (point==='close' && step===2) process.exit(83)
    return done
  }
  const result=await h.worktreeMerge(id,'t1',proof.stamp)
  assert.ok(result.ok,result.error)
  assert.equal(writes,2)
  out(state())
}
try { await check() } finally { await h.dispose() }
