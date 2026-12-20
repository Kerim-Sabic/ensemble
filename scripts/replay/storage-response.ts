// Paired disk experiment. All data here is synthetic, in one process-specific folder.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { HandoffStore } from '../../src/main/handoff-store'
import { writeJson,readJson } from '../../src/main/util'
import type { Task } from '../../src/shared/types'

const pp = (x:number) => +x.toFixed(3)
const n = 36
const synthetic = (id:number,chatId='one'): Task => ({
  id:'t'+id,chatId,from:'a',to:'b',title:'Synthetic archive',brief:'m'.repeat(682), result:'x'.repeat(1280),
  status:'done',createdAt:1700000000000+id
})
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'test-handoff-storage-'))
const q = (a:number[],p:number)=>pp([...a].sort((a,b)=>a-b)[Math.ceil(a.length*p)-1])
const mutate = (t:Task,v:number) => {
  t.handoff ??= {signature:'b'.repeat(64),attempt:1}
  t.result=String(v).padStart(4,'0')+'y'.repeat(1276)
}
for(const round of [0,1]) {
  for(const count of [1,64,256,1024]) for(const mixed of [false,true]) {
    const list=[]
    const draft = (round+(mixed?1:0)+(count===64||count===1024?1:0))%2
    for(const method of draft ? ['overlay','snapshot']:['snapshot','overlay']) {
      const store=new HandoffStore()
      const f=path.join(folder,'tasks-'+method+'-'+count+'-'+round+'-'+mixed+'.json')
      const rows=Array.from({length:count},(_,i)=>synthetic(i+1))
      assert.ok(writeJson(f,rows))
      const measurements:number[]=[]
      const start=performance.now()
      for(let i=0; i<n; i++) {
        const changed=rows[mixed ? count-1-(i%count):count-1]
        mutate(changed,i)
        const time=performance.now()
        assert.ok(method==='overlay' ? store.save(f,rows,[changed]):writeJson(f,rows))
        measurements.push(performance.now()-time)
      }
      const time=performance.now()
      if (method==='overlay') assert.ok(store.snapshot(f,rows))
      const end=performance.now()
      const durable=readJson<Task[]>(f,[])
      assert.deepEqual(durable.map(t=>[t.id,t.result]),rows.map(t=>[t.id,t.result]))
      list.push({method,n,first:pp(measurements[0]),warmMed:q(measurements.slice(1),.5),p95:q(measurements,.95),max:q(measurements,1),flush:pp(end-time),total:pp(end-start)})
    }
    console.log(JSON.stringify({round,count,mixed,list}))
  }
}
