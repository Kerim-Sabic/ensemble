/** Offline, deterministic scheduling experiment. No model, tool, account or user-text inputs. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { WorkGraph, type WorkUnit, type Priority } from '../../src/shared/parallel-plan'

const families = ['independent','chain','joins','hot','mixed'] as const
type Family = typeof families[number]
const widths = [1,2,3,4,8,16,32]
const hash = (s: string) => createHash('sha256').update(s).digest()
const id = (i: number) => 'u' + i
interface Job extends WorkUnit { size: number; after: string[] }
type Trial = { job: Job; actual: number; inputs: number[]; failed: boolean[]; correlated:boolean }

function generate(family: Family, seed: string): Trial[] {
  const root = 'waves/8/v1/' + seed + '/' + family
  return Array.from({length:32}, (_,i) => {
    const b = hash(root + '/' + i)
    const writes = ['app/'+i+'.ts']
    const reads = ['common/readme']
    const after: string[] = []
    if (family === 'chain' && i) after.push(id(i-1))
    if (family === 'joins' && i>=16) {
      if (i===31) after.push(id(30))
      else after.push(id(2*(i-16)),id(2*(i-16)+1))
    }
    if (family === 'hot') {
      if (i < 20) writes.push('db/index')
      else if (i < 28) reads.push('db/index')
    }
    if (family === 'mixed') {
      if (i && b[2]<152) after.push(id(b[3]%i))
      if (i>2 && b[4]<77) after.push(id(b[5]%i))
      if (b[6]<137) writes.push('area/'+(b[7]%6))
      if (b[8]<166) reads.push('area/'+(b[9]%6))
    }
    const size = 1 + b.readUInt32LE(10)%10
    const actual = size * (500 + b.readUInt32LE(14)%1001)
    const job: Job = {id:id(i),check:'accept item '+i,reads,writes,after:[...new Set(after)],size}
    return {job,actual,inputs:[...hash(root+'/input/'+i)].map(v=>v%21),
      failed:[b[18]<64,b[19]<64],correlated:hash(root+'/cluster/'+Math.floor(i/4))[0]<64}
  })
}

// This verifier is deliberately complete for this tiny task. Count the bag and
// check order independently of the worker's sort. No worker can submit a verdict.
function check(inputs: number[], answer: number[]) {
  if (inputs.length!==answer.length) return false
  const counts = Array(21).fill(0)
  for (const v of inputs) counts[v]++
  let last = -1
  for (const v of answer) {
    if (!Number.isInteger(v) || v<0 || v>20 || v<last || --counts[v]<0) return false
    last=v
  }
  return counts.every(x=>x===0)
}

type Fault = 'none' | 'independent' | 'correlated' | 'lost' | 'pressure' | 'stopped'
type Mutation = 'together' | 'trust'
function simulate(data: Trial[], graph: WorkGraph, width: number, order: Priority, fault: Fault = 'none', mutation?: Mutation) {
  const records = new Map(data.map(t=>[t.job.id,t]))
  const held = new Set<string>(), passed = new Set<string>(), occupied = new Set<string>()
  const retired = new Set<string>()
  const live = new Map<string,{ end: number; turn: number }>()
  const attempts = new Map<string,number>()
  let elapsed=0, cost=0, peak=0, failures=0, starts=0, collisions=0, falsePass=0, duplicates=0, unknown=0, cancelled=0
  // The second start budget is bounded even when every first try is bad.
  const limit=data.length*2
  // An independent audit of the actual interval overlap. Git names are hashed
  // to atomic resources before this function sees them. Synthetic path tests
  // with directories get an additional exhaustive check outside this script.
  const collides = (a:Job,b:Job) => a.writes.some(x=>b.writes.includes(x)||b.reads.includes(x)) || b.writes.some(x=>a.reads.includes(x))
  while (passed.size < data.length) {
    // A shrinking reserve may not revoke already submitted work.
    const capacity = fault==='pressure' ? Math.min(width,starts<4?4:starts<12?1:3) : width
    const count = Math.min(limit-starts,Math.max(0,capacity-live.size))
    const open = mutation==='together'
      ? graph.arrival.filter(u=>!passed.has(u.id) && !held.has(u.id) && u.after.every(a=>passed.has(a))).slice(0,count)
      : graph.ready(passed,held,count,order,retired)
    if (fault==='stopped' && starts>=4) { cancelled=live.size; break }
    assert.ok(open.length<=count)
    for (const item of open) {
      const k=item.id, record=records.get(k)!
      assert.ok(record.job.after.every(a=>passed.has(a)))
      for (const h of held) if (collides(record.job,records.get(h)!.job)) collisions++
      if (passed.has(k) || occupied.has(k) || held.has(k)) duplicates++
      held.add(k)
      const turn=(attempts.get(k)||0)+1
      assert.ok(turn<=2)
      attempts.set(k,turn)
      live.set(k,{end:elapsed+record.actual,turn})
      starts++
      cost+=record.actual
    }
    peak=Math.max(peak,live.size)
    if (!live.size) break
    elapsed=Math.min(...[...live.values()].map(s=>s.end))
    for (const [k,run] of live) {
      if(run.end!==elapsed) continue
      const record = records.get(k)!
      live.delete(k)
      if (fault==='lost' && k==='u0') {
        // The worker may have performed a non-idempotent action. Keep its files
        // unavailable and never retry until the person reconciles it.
        occupied.add(k); unknown++; continue
      }
      held.delete(k)
      const answer=record.inputs.toSorted((a,b)=>a-b)
      if ((fault==='independent' && record.failed[run.turn-1]) || (fault==='correlated' && record.correlated)) answer.pop()
      const ok=check(record.inputs,answer)
      if (ok || mutation==='trust') {
        if (!ok) falsePass++
        passed.add(k)
        occupied.add(k)
      } else {
        failures++
        if (run.turn>=2) retired.add(k)
      }
    }
  }
  assert.ok(peak<=width && starts<=limit)
  if (!mutation) assert.equal(collisions+falsePass+duplicates,0)
  if (fault==='none' || fault==='pressure') {
    assert.equal(starts,data.length)
    assert.equal(passed.size,data.length)
    assert.equal(cost,data.reduce((s,t)=>s+t.actual,0))
    assert.ok(elapsed*width>=cost)
    const longest=new Map<string,number>()
    for (const {job,actual} of data) longest.set(job.id,actual+Math.max(0,...job.after.map(k=>longest.get(k)!)))
    assert.ok(elapsed>=Math.max(...longest.values()))
  }
  if (fault==='lost') assert.ok(unknown===1 && attempts.get('u0')===1 && !passed.has('u0'))
  if (fault==='stopped') assert.ok(starts<=width+3 && passed.size<data.length)
  return {elapsed,peak,cost,starts,failures,verified:passed.size,collisions,duplicates,falsePass,unknown,cancelled}
}

function measure(data: Trial[], available: number) {
  const jobs=data.map(r=>r.job)
  const graph=new WorkGraph(jobs)
  const plan=graph.plan(available)
  const ceiling = plan.selected.width
  const unknownPlan=new WorkGraph(jobs.map(j=>({...j,size:1})))
  const fixed:Record<string,ReturnType<typeof simulate>>={}
  for (const width of widths.filter(w=>w<=available)) fixed['w'+width]=simulate(data,graph,width,'path')
  fixed.ordinary=simulate(data,graph,3,'arrival')
  fixed.chosen=simulate(data,graph,ceiling,'path')
  fixed.uniform=simulate(data,unknownPlan,unknownPlan.plan(available).selected.width,'path')
  const errors: Record<string, ReturnType<typeof simulate>>={}
  for (const fault of ['independent','correlated','lost','stopped','pressure'] as const) {
    for (const [name,width] of [['1',1],['3',3],['chosen',ceiling]] as const) errors[fault+name]=simulate(data,graph,width,'path',fault)
    if (fault==='independent'||fault==='correlated') {
      const a=errors[fault+'1'], b=errors[fault+'chosen']
      assert.deepEqual([a.starts,a.cost,a.verified],[b.starts,b.cost,b.verified])
    }
  }
  const median=data.map(d=>d.actual).sort((a,b)=>a-b)[Math.floor(data.length/2)]
  const missed=simulate(data,graph,available,'path','none','together')
  const bogus=simulate(data,graph,ceiling,'path','independent','trust')
  return {median,ceiling,serial:plan.serial,critical:plan.critical,expected:plan.curve.map(row=>row.finish),
    fixed,errors,control:{collisions:missed.collisions,falsePass:bogus.falsePass}}
}

function git(...args: string[]) {
  return execFileSync('git',args,{ encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true })
}
function history(){
  const last='0af96f853f470f446173451d7d977b19efddcddc'
  const heads=git('rev-list','--no-merges','--min-parents=1','--topo-order','--max-count=88',last).trim().split('\n').reverse()
  assert.equal(heads.length,88)
  const rows=[]
  for (let start=0;start<88;start+=8) {
    const previous=new Map<string,string>()
    // These names never enter the output. Treat the old and new names of a
    // rename as writes. Ignore no part of a multi-file change.
    const data=heads.slice(start,start+8).map((ref,i):Trial=>{
      const files=git('diff-tree','--no-commit-id','-r','--no-renames','-z','--name-only',ref+'^',ref).split('\0').filter(Boolean)
      const writes=[...new Set(files.map(f=>hash(f.normalize('NFKC').toLowerCase()).toString('hex')))]
      assert.ok(writes.length>0,'Empty change, cannot use as an occupied unit')
      const after=[...new Set(writes.flatMap(w=>previous.get(w)||[]))]
      for (const w of writes) previous.set(w,id(i))
      return {job:{id:id(i),check:'target '+i,after,size:1,reads:[],writes},
        actual:1000,inputs:[...hash('git/'+(start+i))].map(v=>v%21),failed:[false,false],correlated:false}
    })
    const row = (v:Trial[]) => {
      const g=new WorkGraph(v.map(r=>r.job))
      const p=g.plan(8)
      const executions=p.curve.map(q=>simulate(v,g,q.width,'path'))
      assert.deepEqual(p.curve.map(r=>r.finish),executions.map(e=>e.elapsed/1000))
      return {cost:p.serial,critical:p.critical,curve:p.curve.map(q=>q.finish),chosen:p.selected.width}
    }
    const size=(t:Trial)=>Math.min(10,t.job.writes.length)
    rows.push({edges:data.reduce((n,t)=>n+t.job.after.length,0),equal:row(data),sized:row(data.map(t=>({...t,job:{...t.job,size:size(t)},actual:1000*size(t)})))})
  }
  return rows
}

const phase=process.argv[2]
if(!['dev','test'].includes(phase))throw Error('Choose dev or test')
const count=phase==='dev'?16:128
const output=process.env.ENS_LAB
if(!output || !path.isAbsolute(output)||path.resolve(output).toLowerCase().startsWith(process.cwd().toLowerCase()))throw Error('Set ENS_LAB outside this checkout')
const rows=[]
for (const family of families) for(let i=0;i<count;i++){
  const data=generate(family,phase+'/'+i)
  rows.push({family,index:i,...measure(data,32)})
}
const collisions=rows.reduce((s,r)=>s+r.control.collisions,0)
const falsePass=rows.reduce((s,r)=>s+r.control.falsePass,0)
assert.ok(collisions>0 && falsePass>0)
const past=phase==='test'?history():[]
fs.writeFileSync(path.join(output,'waves-'+phase+'.json'),JSON.stringify({phase,rows,past}))
console.log({phase,workloads:rows.length,collisions,falsePass,octets:past.length})
