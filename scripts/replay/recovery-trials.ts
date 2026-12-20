/** Confirmation cases for protected assignments. Only creates demo profiles and toy operations.
 * Use pnpm proof:recovery. Every simulated abrupt exit is delivered by a separate process.
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { Chat, Task } from '../../src/shared/types'
import type { Pending } from '../../src/main/session'
import { readJson, writeJson } from '../../src/main/util'

const challenge = ['double-report','mixed-stop','disk-index','previous-generation','independent-callers','helper-collision','re-enabled'] as const
const cases = ['unacknowledged', 'chats', 'old-chat', 'new-helper', 'two-parents', 'stop-barrier',
  'recovery-index', 'second-attempt', 'dismissed', 'switch-off', 'disk-admit', 'disk-done', 'remote-receipt', 'receipt-flushed', ...challenge] as const
type Scenario = typeof cases[number]
type Stage = 'seed' | 'mid-recovery' | 'mid-report' | 'new-attempt' | 'dismiss' | 'read' | 'retry' | 'receiver'
const marker = 'OBSERVE '
const temp = path.resolve(process.env.ENSEMBLE_CRASH_ROOT ?? os.tmpdir())
const asJson = (x: unknown) => fs.writeSync(1, '\n' + marker + JSON.stringify(x) + '\n')
const freeze = (boundary: string): never => {
  asJson({boundary})
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000)
  throw Error('The parent did not stop its own test child')
}
const wait = async (ready: () => boolean) => {
  const deadline = Date.now()+8000
  while (!ready() && Date.now()<deadline) await new Promise<void>(r => setTimeout(r, 10))
  assert.ok(ready(), 'worker did not reach the named boundary')
}
const checkDir = (dir: string) => {
  assert.equal(path.dirname(dir),temp)
  assert.ok(path.basename(dir).startsWith('ens-confirm-'))
  assert.ok(fs.readFileSync(path.join(dir,'synthetic-only'),'utf8') === 'generated')
}
const completed = { type: 'turn-end', status: 'done', resultText: 'All synthetic cells matched.', durationMs: 100 } as const
const spec = (to: string, key = 'first', after: string[] = []) => ({
  to, title:'Count '+key, brief: 'Count the cells of the synthetic checkerboard ' + key + '.', worktree:false, requestKey:key, after,
})
const agentSpec = { name:'Analyst',role:'Count cells',title:'Count',brief:'Count the synthetic checkerboard cells.', requestKey:'counter.1' }
const taskFile = (dir:string,id:string) => path.join(dir,'chats',id,'tasks.json')
const state = (h:Hub, c: Chat) => {
  const ledger = h.tasksOf(c.id)
  const owns = (t:Task) => h.accounts.get(t.to)
  const lead=h['session'](c,h.lead(c)!)
  return {
    statuses:ledger.map(t=>t.status),
    attempts:ledger.map(t=>t.handoff?.attempt),
    records:ledger.map(t=>!!t.handoff?.signature),
    waits:ledger.map(t=>t.waitingOn||[]),
    savedResults:ledger.filter(t=>t.result === completed.resultText).length,
    helper:ledger.some(t=>owns(t)?.spawned?.chatId === c.id || c.agents?.some(a=>a.id===t.to)),
    offered:(c.recovery?.tasks||[]).slice().sort(),
    activeOffers:lead.items.filter(i=>i.kind==='notice'&&i.action?.kind==='resume'&&!i.action.done).length,
    cards:lead.items.filter(i=>i.kind==='peer' && i.tag==='result' && i.text===completed.resultText).length,
    dismissed:ledger.filter(t=>t.recoveryDismissed).length,
  }
}
type Obs = { starts: number; chats: ReturnType<typeof state>[]; effects: number; same?: boolean; conflict?: boolean; blocked?: boolean }

async function child(dir:string, scenario: Scenario, stage:Stage) {
  checkDir(dir)
  assert.ok(cases.includes(scenario))
  const manifest=path.join(dir,'manifest')
  const events=path.join(dir,'accepted-effects')
  if(stage==='receiver') {
    // A separate toy service. It can prove a prior operation by key, independent of the caller.
    const id='checkerboard-first'
    if(!fs.existsSync(events)) fs.writeFileSync(events, id+'\n', {flag:'wx'})
    assert.equal(fs.readFileSync(events,'utf8'),id+'\n')
    return
  }
  const starts: Pending[]=[]
  const list:string[] = stage==='seed' ? [] : JSON.parse(fs.readFileSync(manifest,'utf8'))
  let armed=false
  const h=new Hub({
    dataDir:dir, version:'test', demo:true, mica:false, isFocused:()=>false, notify:()=>{},
    emit:e=>{
      if (stage!=='seed' || !armed || e.type!=='task' || e.task.chatId!==list[0]) return
      if (scenario==='unacknowledged' && e.task.status==='queued') freeze('sent-before-tool-ack')
      if (scenario==='new-helper' && e.task.status==='done') freeze('result-before-report')
      if (scenario==='stop-barrier' && e.task.status==='cancelled') freeze('first-visible-stop')
    },
  })
  if(stage==='mid-report') {
    const acknowledge=h['delivered'].bind(h)
    h['delivered']=(t,id)=>{
      if(t.id==='t2') freeze('crash-after-report-recovery')
      acknowledge(t,id)
    }
  }
  if(stage==='mid-recovery') {
    const flush=h['saveChats'].flush.bind(h['saveChats'])
    h['saveChats'].flush=()=>{
      flush()
      if (h.chats.get(list[0])?.recovery?.tasks?.length) freeze('restart-after-index-commit')
    }
  }
  h.buildRuntime=s=>{
    const host=s.runtimeHost()
    return {
      send(){
        const p=s['current']!
        starts.push(p)
        if (!p.taskId) return
        if(stage==='new-attempt' && p.handoffAttempt===2) {
          if(scenario==='previous-generation'){
            h.onTurnEnd(s,{...p,handoffAttempt:1},completed)
            h.onTurnEnd(s,{...p,handoffAttempt:3},completed)
            assert.equal(h.tasksOf(s.chat.id)[0].status,'running')
            assert.ok(h['running'].get(s.chat.id)?.has(s.account.id))
          }
          freeze('second-authorized-attempt')
        }
        if(scenario==='remote-receipt' && stage==='seed') {
          execFileSync(process.execPath,[process.argv[1],'--child',dir,scenario,'receiver'],{
            windowsHide:true,timeout:8000,env:{...process.env,ENSEMBLE_DEMO:'1'},
          })
          freeze('receiver-accepted-before-result')
        }
      },
      async interrupt(){host.emit({...completed,status:'interrupted',resultText:''})}, dispose(){},
    }
  }
  await h.start()
  if(stage==='seed') {
    for(const a of await h.accounts.discover()) if(a.signedIn) h.accounts.add({name:a.suggestedName,provider:a.provider,configDir:a.configDir})
    await h.accounts.refresh()
    h.updateSettings({protectedHandoffs:true,worktrees:false,smartTitles:false,onboarded:true})
    const add=()=>{
      const c=h.createChat({cwd:dir,title:'Synthetic checkerboard '+list.length})
      list.push(c.id)
      fs.writeFileSync(manifest,JSON.stringify(list))
      return c
    }
    const c=add()
    const lead=h.lead(c)!
    const workers=h.accounts.accounts.filter(a=>a.id!==lead.id && a.enabled)
    assert.ok(workers.length>=3)
    const enter=(i:number,key?:string,after?:string[],chat=c) => h['assign'](chat,h.lead(chat)!,spec(workers[i].name,key,after))
    const fault=()=>{
      // Force an actual open-for-writing failure at a private, otherwise unused temporary path.
      for (const suffix of ['', '.handoffs']) {
        const tmp=taskFile(dir,c.id)+suffix+'.'+process.pid+'.tmp'
        fs.mkdirSync(tmp,{recursive:true})
        fs.writeFileSync(path.join(tmp,'occupied'),'generated')
      }
    }
    armed=true
    if (scenario==='disk-admit') fault()
    if (['new-helper','helper-collision','independent-callers'].includes(scenario)) {
      const reply=h['spawn'](c,lead,agentSpec)
      assert.ok(reply.includes('t1'),reply)
    }
    else {
      const ack=enter(0)
      if (scenario==='disk-admit') {
        assert.match(ack,/could not be saved|did not start/)
        assert.equal(starts.length,0)
        assert.ok(h.tasksOf(c.id).every(t=>t.status==='interrupted'))
        freeze('write-refused-before-start')
      }
      assert.ok(ack.includes('t1'),ack)
    }
    const running=async(n:number)=>wait(()=>starts.filter(x=>x.taskId).length>=n)
    await running(1)
    const first=h.tasksOf(c.id)[0]
    const finish=()=>h['session'](c,h.accounts.get(first.to)!).emit(completed)
    switch (scenario) {
      case 'double-report': {
        enter(1,'second')
        await running(2)
        finish()
        h['session'](c,lead).flush()
        const second=h['session'](c,workers[1])
        second.emit(completed)
        assert.deepEqual(h.tasksOf(c.id).map(t=>t.status),['done','done'])
        break
      }
      case 'mixed-stop':
        h['session'](c,workers[0]).emit({...completed,status:'error',error:'Process exited with code 17',reason:'other',resultText:''})
        assert.equal(first.status,'interrupted')
        enter(1,'other-work')
        await running(2)
        await h.stop(c.id)
        break
      case 'disk-index': {
        const obstruction=path.join(dir,'chats.json.'+process.pid+'.tmp')
        fs.mkdirSync(obstruction)
        fs.writeFileSync(path.join(obstruction,'occupied'),'generated')
        assert.match(enter(1,'second'),/Cannot save/)
        assert.equal(h.tasksOf(c.id).length,1)
        break
      }
      case 'independent-callers': {
        const other=workers.find(w=>w.id!==first.to)!
        const response=h['spawn'](c,other,{...agentSpec,name:'Analyst Two'})
        assert.ok(response.includes('t2'),response)
        await running(2)
        assert.equal(new Set(h.tasksOf(c.id).map(t=>t.handoff!.key)).size,2)
        break
      }
      case 're-enabled':
        h.updateSettings({protectedHandoffs:false})
        break
      case 'chats':
        enter(0,undefined,[],add())
        await running(2)
        break
      case 'old-chat':
        c.updatedAt=Date.now()-30*86400000
        h['saveChats']()
        h['saveChats'].flush()
        assert.ok(writeJson(path.join(dir,'running.json'),{}))
        break
      case 'two-parents':
        enter(1,'second')
        await running(2)
        enter(2,'joint',['t1','t2'])
        finish()
        assert.deepEqual(h.tasksOf(c.id)[2].waitingOn,['t2'])
        break
      case 'stop-barrier':
        enter(1,'parallel')
        await running(2)
        enter(2,'after',['t1','t2'])
        await h.stop(c.id)
        throw Error('first cancellation not published')
      case 'recovery-index':
        enter(1,'dependent',['t1'])
        break
      case 'switch-off':
        h.updateSettings({protectedHandoffs:false})
        finish()
        break
      case 'disk-done':
        enter(1,'dependent',['t1'])
        fault()
        finish()
        assert.deepEqual(h.tasksOf(c.id).map(t=>t.status),['interrupted','interrupted'])
        assert.equal(starts.filter(x=>x.taskId).length,1)
        break
      case 'new-helper':
        finish()
        throw Error('helper did not reach saved result')
      case 'receipt-flushed':
        finish()
        h['session'](c,lead).flush()
        break
      case 'remote-receipt':
        throw Error('receiver did not commit')
    }
    freeze('operation-issued')
  }
  const chats=list.map(id=>h.chats.get(id)!)
  assert.ok(chats.length && chats.every(Boolean))
  const c=chats[0]
  if(stage==='new-attempt'){
    await h.resumeChat(c.id)
    await wait(()=>starts.some(x=>x.handoffAttempt===2))
    throw Error('no second attempt')
  }
  if(stage==='dismiss') {
    h.dismissRecovery(c.id)
    freeze('user-dismissed')
  }
  const o:Obs={
    starts:starts.length, chats:chats.map(v=>state(h,v)),
    effects:fs.existsSync(events)?fs.readFileSync(events,'utf8').trim().split('\n').length:0,
  }
  if(stage==='retry' && scenario==='helper-collision') {
    const by=h.lead(c)!
    const oldCount=c.agents?.length
    const a=h['spawn'](c,by,agentSpec)
    const b=h['spawn'](c,by,{...agentSpec,brief:'do a different job'})
    o.same=/already recorded/.test(a) && c.agents?.length===oldCount && h.tasksOf(c.id).length===1
    o.conflict=/different assignment/.test(b)
    o.blocked=starts.length===0
  } else if(stage==='retry'){
    if(scenario==='re-enabled') h.updateSettings({protectedHandoffs:true})
    const lead=h.lead(c)!
    const owner=h.accounts.get(h.tasksOf(c.id)[0].to)!
    const request=spec(owner.name)
    const same=h['assign'](c,lead,request)
    const conflict=h['assign'](c,lead,{ ...request, brief:'A different operation.', effort:'high' })
    o.same=/already recorded/.test(same) && h.tasksOf(c.id).length===1
    o.conflict=/different assignment/.test(conflict)
    o.blocked=starts.length===0
  }
  await h.dispose()
  asJson(o)
}

async function invoke(dir:string, scenario:Scenario, stage:Stage) {
  const kill=stage!=='read' && stage!=='retry'
  return new Promise<Obs>((resolve,reject)=>{
    const p=spawn(process.execPath,[process.argv[1],'--child',dir,scenario,stage],{windowsHide:true,env:{...process.env,ENSEMBLE_DEMO:'1'},stdio:['ignore','pipe','pipe']})
    let out='', err='', killed=false
    const timer=setTimeout(()=>{p.kill('SIGKILL');reject(Error('timeout at '+stage+' '+err.slice(-480)))},35000)
    p.stderr.on('data',c=>{err=(err+c).slice(-2200)})
    p.stdout.setEncoding('utf8').on('data',c=>{
      out+=c
      if (!killed && kill && out.split('\n').slice(0,-1).some(x=>x.startsWith(marker))) killed=p.kill('SIGKILL')
    })
    p.once('error',e=>{clearTimeout(timer);reject(e)})
    p.once('close',(code,signal)=>{
      clearTimeout(timer)
      try {
        const lines=out.split('\n').filter(x=>x.startsWith(marker))
        assert.equal(lines.length,1,stage+' no unique marker '+err)
        if(kill) assert.ok(killed && (signal==='SIGKILL'||code!==0),'no process crash')
        else assert.equal(code,0,err)
        resolve(JSON.parse(lines[0].slice(marker.length)))
      } catch(e) { reject(e) }
    })
  })
}

async function trial(scenario:Scenario) {
  const dir=fs.mkdtempSync(path.join(temp,'ens-confirm-'))
  fs.writeFileSync(path.join(dir,'synthetic-only'),'generated',{flag:'wx'})
  await invoke(dir,scenario,'seed')
  if(scenario==='recovery-index') await invoke(dir,scenario,'mid-recovery')
  if(scenario==='double-report') await invoke(dir,scenario,'mid-report')
  if(scenario==='second-attempt'||scenario==='previous-generation') await invoke(dir,scenario,'new-attempt')
  if(scenario==='dismissed') await invoke(dir,scenario,'dismiss')
  const first=await invoke(dir,scenario,'read')
  const second=await invoke(dir,scenario,'read')
  const retry=['unacknowledged','switch-off','remote-receipt','second-attempt','helper-collision','re-enabled'].includes(scenario) && await invoke(dir,scenario,'retry')
  const errors:string[]=[]
  const eq=(label:string,a:unknown,b:unknown)=>{
    if(JSON.stringify(a)!==JSON.stringify(b)) errors.push(label+' observed '+JSON.stringify(a)+' expected '+JSON.stringify(b))
  }
  if(scenario==='disk-index'||scenario==='disk-admit') {
    const parent=scenario==='disk-index'?dir:path.join(dir,'chats',JSON.parse(fs.readFileSync(path.join(dir,'manifest'),'utf8'))[0])
    eq('obstruction preserved',fs.readdirSync(parent).some(name=>name.endsWith('.tmp')&&fs.existsSync(path.join(parent,name,'occupied'))),true)
  }
  eq('repeat recovery',second,first)
  eq('automatic worker starts',first.starts,0)
  eq('independent side effects',first.effects,scenario==='remote-receipt'?1:0)
  eq('chat count',first.chats.length,scenario==='chats'?2:1)
  for(const c of first.chats) {
    const expected = scenario==='double-report'?['done','done']:scenario==='mixed-stop'?['interrupted','cancelled']:
      scenario==='independent-callers'?['interrupted','interrupted']:scenario==='disk-admit'?[]:scenario==='stop-barrier'?['cancelled','cancelled','cancelled']:
      scenario==='two-parents'?['done','interrupted','interrupted']:['recovery-index','disk-done'].includes(scenario)?['interrupted','interrupted']:
      ['switch-off','new-helper','receipt-flushed'].includes(scenario)?['done']:['interrupted']
    const offers=scenario==='dismissed'?[]:expected.flatMap((v,i)=>v==='interrupted'?['t'+(i+1)]:[])
    eq('durable rows',c.statuses,expected)
    eq('protected identities',c.records,expected.map(()=>true))
    eq('repairable',c.offered,offers)
    eq('pending offer count',c.activeOffers,offers.length ? 1:0)
    eq('exact result',c.savedResults,expected.filter(v=>v==='done').length)
    if (scenario==='double-report') eq('exactly two visible results',c.cards,2)
    if (scenario==='receipt-flushed' || scenario==='new-helper') eq('one visible result card',c.cards,1)
    if (scenario==='new-helper') eq('helper owner',c.helper,true)
    if (scenario==='two-parents') eq('wait set',c.waits[2],['t2'])
    if (scenario==='dismissed') eq('dismissal',c.dismissed,1)
    if (scenario==='second-attempt'||scenario==='previous-generation') eq('attempt',c.attempts,[2])
    if (scenario==='unacknowledged') eq('attempt',c.attempts,[0])
  }
  if(retry) eq('replayed operation, key conflict, no starts',[retry.same,retry.conflict,retry.blocked],[true,true,true])
  return errors
}

async function run(){
  let failed=0, n=0
  const only=process.argv.includes('--challenge') ? challenge.join(',') : process.argv.find(s=>s.startsWith('--only='))?.slice(7)
  for(const scenario of cases.filter(c=>!only||only.split(',').includes(c))){
    let errors:string[]=[]
    try { errors=await trial(scenario) } catch(e) { errors.push(String(e).slice(-680)) }
    n++
    if(errors.length) failed++
    console.log(JSON.stringify({scenario,errors}))
  }
  console.log(JSON.stringify({trials:n,passed:n-failed,failed}))
  assert.ok(n)
  if (!process.argv.includes('--measure')) assert.equal(failed,0)
}
const [action,dir,scenario,stage]=process.argv.slice(2)
const main=action==='--child'?child(dir,scenario as Scenario,stage as Stage):run()
main.then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
