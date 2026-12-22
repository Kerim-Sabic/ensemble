// Synthetic local storage cost. No model, auth, user data or benchmark prompt is involved.
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { Hub } from '../../src/main/hub'
import { writeJson, readJson } from '../../src/main/util'
import type { Task } from '../../src/shared/types'

const quantile = (xs: number[], q: number) => Number([...xs].sort((a,b)=>a-b)[Math.ceil(q * xs.length)-1].toFixed(3))
const most = (v: number[]) => ({ median: quantile(v,0.5), p95:quantile(v,0.95), max:quantile(v,1) })
const n = 36
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-store-lab-'))
const h = new Hub({ dataDir, version:'test',demo:true,mica:false,isFocused:()=>false,notify:()=>{},emit:()=>{} })
await h.start()
try {
  for (const count of [1,64,256,1024]) {
    const c = h.createChat({ cwd:dataDir,title:'Storage cost demo' })
    const tasks = h.tasksOf(c.id)
    for (let i=0;i<count;i++) tasks.push({ id:'t'+(i+1),chatId:c.id,from:'a',to:'b',title:'Shared measurement',brief:'m'.repeat(682),result:'x'.repeat(1280),
      status:'done',createdAt:1700000000000+i } as Task)
    const t=tasks.at(-1)!
    const file=path.join(dataDir,'chats',c.id,'tasks.json')
    const bytes = Buffer.byteLength(JSON.stringify(tasks))
    assert.ok(writeJson(file,tasks))
    const guard={signature:'f'.repeat(64),attempt:1}
    const observations = []
    // Alternate which method sees a warm cache. Each trial edits the last record.
    for (const method of (count===64 || count===1024) ? ['protected','grouped']:['grouped','protected']) {
      if (method === 'protected') t.handoff=guard
      else delete t.handoff
      const latencies:number[]=[]
      const t0=performance.now()
      for(let i=0;i<n;i++) {
        t.result = String(i).padStart(4,'0')+'y'.repeat(1276)
        const begin=performance.now()
        assert.ok(h['commitTask'](t))
        latencies.push(performance.now()-begin)
      }
      const beforeFlush=performance.now()
      h.taskWrites.flush()
      const flushed=performance.now()
      assert.equal(readJson<Task[]>(file,[]).at(-1)?.result,t.result)
      observations.push({method,n,ms:most(latencies),flushMs:+(flushed-beforeFlush).toFixed(3),msTotal:+(flushed-t0).toFixed(3)})
    }
    console.log(JSON.stringify({count,bytes,observations}))
  }
}finally{ await h.dispose() }
