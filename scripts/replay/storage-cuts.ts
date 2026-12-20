// Explore each possible prefix of an in-progress replacement using the production reader.
// Byte-level fault injection is separate from the tests which actually terminate processes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import type { Task } from '../../src/shared/types'
import { HandoffStore } from '../../src/main/handoff-store'
import { readJson } from '../../src/main/util'

const root = fs.mkdtempSync(path.join(os.tmpdir(),'handoff-commit-'))
const file = path.join(root,'tasks.json')
const burst = file+'.handoffs'
const tmp = burst+'.'+process.pid+'.tmp'
const t = (i:number):Task=>({
  chatId:'chat',id:'t'+i,title:'Demo',from:'a',to:'b',status:'queued',brief:'Δ光', createdAt:42+i,
  handoff:{signature:'demo',attempt:1},
})
const store = new HandoffStore()
const rows = [t(1),t(2)]
const stamp = (a: Task[])=>a.map(x=>[x.id,x.status,x.result])
const read = () => stamp(new HandoffStore().read(file,'chat'))
assert.ok(store.save(file,rows,rows))
rows[1].status='running'
assert.ok(store.save(file,rows,[rows[1]]))
const before=stamp(rows)
const stable=fs.readFileSync(burst)
rows[0].status='cancelled'
rows[1].status='cancelled'
assert.ok(store.save(file,rows,rows))
const transaction=fs.readFileSync(burst)
const after=stamp(rows)
// Simulate a crash at every byte from the empty write up to just before the swap.
fs.writeFileSync(burst,stable)
for(let i=0;i<=transaction.length;i++) {
  fs.writeFileSync(tmp,transaction.subarray(0,i))
  assert.deepEqual(read(),before,'partial replacement made visible at '+i)
}
fs.renameSync(tmp,burst)
assert.deepEqual(read(),after)
// A truncated committed file is damage. Never treat it as permission to start again.
for(let i=0;i<transaction.length;i++) {
  fs.writeFileSync(burst,transaction.subarray(0,i))
  const reader=new HandoffStore()
  assert.deepEqual(reader.read(file,'chat'),[])
  assert.ok(reader.blocked(file))
  assert.equal(reader.save(file,rows,[rows[0]]),false)
  assert.equal(reader.snapshot(file,rows),false)
  assert.equal(fs.statSync(burst).size,i)
}
fs.writeFileSync(burst,transaction)
const reader=new HandoffStore()
assert.deepEqual(reader.read(file,'other'),[])
assert.ok(reader.blocked(file))
const sibling = path.join(root,'other.json')
assert.ok(new HandoffStore().save(sibling,[t(1),t(2)],[]))
fs.writeFileSync(sibling+'.handoffs',transaction)
const fork = new HandoffStore()
assert.deepEqual(fork.read(sibling,'chat'),[])
assert.ok(fork.blocked(sibling),'same epoch, different snapshot')
const failed=structuredClone(rows)
failed[0].result='uncommitted'
fs.mkdirSync(tmp)
assert.ok(!store.save(file,failed,[failed[0]]))
assert.deepEqual(read(),after)
assert.ok(fs.statSync(tmp).isDirectory())
fs.rmdirSync(tmp)
// Stop between checkpoint and retirement. The older delta must never restore a stale result.
rows[0].result='complete'
assert.ok(store.snapshot(file,rows))
fs.writeFileSync(burst,transaction)
assert.deepEqual(read(),stamp(rows))
assert.equal(readJson<Task[]>(file,[])[0].result,'complete')
// Reopening an auxiliary table cannot discard the most recent replacement.
rows[0].result='corrected'
rows.push(t(3),t(4))
assert.ok(store.save(file,rows,[rows[3],rows[0]]))
const again=new HandoffStore()
const reopened=again.read(file,'chat')
assert.deepEqual(stamp(reopened),stamp(rows))
reopened[1].result='after-reload'
assert.ok(again.save(file,reopened,[reopened[1]]))
assert.deepEqual(read(),stamp(reopened))
reopened[2].title='Ordinary update'
again.ordinaryEdit(file)
reopened[0].result='another'
assert.ok(again.save(file,reopened,[reopened[0]]))
assert.equal(new HandoffStore().read(file,'chat')[2].title,'Ordinary update')
reopened[1].result='x'.repeat(600000)
assert.ok(again.save(file,reopened,[reopened[1]]))
assert.deepEqual(read(),stamp(reopened))
assert.ok(!fs.existsSync(burst))
for(let i=5;i<=60;i++) reopened.push(t(i))
assert.ok(again.save(file,reopened,reopened))
assert.deepEqual(read(),stamp(reopened))
assert.ok(!fs.existsSync(burst))
console.log(JSON.stringify({replacementPrefixes:transaction.length+1,damagedPrefixes:transaction.length,oldEpoch:true,otherChat:true,fork:true,obstructed:true,reopen:true,ordinary:true,limits:true}))
