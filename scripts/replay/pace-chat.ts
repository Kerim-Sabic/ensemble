// Measure actual app decisions, including prompt construction, without sending anything to a provider.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { RuntimeOptions } from '../../src/main/providers/types'

const baseline=process.argv.includes('--before')
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'ensemble-pace-'))
const h=new Hub({dataDir,version:'demo',demo:true,mica:false,isFocused:()=>false,notify:()=>{},emit:()=>{}})
await h.start()
try {
  for(const a of await h.accounts.discover()) if(a.signedIn&&!h.accounts.accounts.some(x=>x.provider===a.provider && x.configDir===a.configDir))
    h.accounts.add({name:a.suggestedName,provider:a.provider,configDir:a.configDir})
  const g=h.accounts.accounts.find(a=>a.provider==='gemini') ?? h.accounts.add({provider:'gemini',name:'Gemini demo'})
  h.accounts.login(g.id)
  await h.accounts.refresh()
  h.updateSettings({smartTitles:false,worktrees:false,smartModels:false,handover:false,onboarded:true} as never)
  h.contextInDemo=true
  const build=h.buildRuntime.bind(h)
  const turns: {model:string,effort:string,brief:number,extra:number,tools:number,workerTools:number}[]=[]
  let interrupts=0,steers=0
  h.buildRuntime=(s,r)=>{
    const demo=build(s,r)
    const o=(demo as unknown as {o:RuntimeOptions}).o
    assert.ok(o?.host && o.account)
    demo.dispose()
    return {
      send(input) {
        const tools=o.tools??[]
        turns.push({model:o.model??'',effort:o.effort??'',brief:o.briefing?.length||0,extra:input.text.length,
          tools:tools.length,workerTools:tools.filter(t=>['assign_task','spawn_agent','ask'].includes(t.name)).length})
      },
      steer() { steers++; return true },
      async interrupt() { interrupts++;o.host.emit({type:'turn-end',durationMs:10,status:'interrupted',resultText:''}) },
      dispose() {}
    }
  }
  const results=[]
  for(const provider of ['chatgpt','claude','gemini']) {
    const a=h.accounts.accounts.find(x=>x.provider===provider && x.enabled && !x.spawned)!
    assert.ok(a,provider)
    const model=h.accounts.statuses.get(a.id)?.models?.find(m=>m.value && m.efforts?.includes('low') && m.efforts?.includes('high'))
    assert.ok(model,'Need a demo model with both efforts on '+provider)
    h.updateAccount(a.id,{model:model.value,effort:'high'})
    for(const optional of [false,true]) {
      h.updateSettings({quickReplies:optional} as never)
      const create=()=>{
        const c=h.createChat({cwd:dataDir,title:'Demo chat'})
        c.leadId=a.id
        return {c,s:h['session'](c,a)}
      }
      for(const [text,quick] of [['hi',false],['What does CPU mean?',true],['Please implement and test the new import.',false]] as const) {
        const {c,s}=create()
        const n=turns.length
        h.send({chatId:c.id,to:a.id,text,mode:quick?'quick':undefined})
        assert.equal(turns.length,n+1)
        const r=turns.at(-1)!
        results.push({provider,optional,kind:quick?'manual':text==='hi'?'greeting':'work',...r})
        if(!baseline){
          const light=quick || (optional&&text==='hi')
          assert.equal(r.model,model.value)
          assert.equal(r.effort,light?'low':'high')
          if(light) assert.equal(r.workerTools,0)
          else assert.ok(r.workerTools>0)
        }
        await h.stop(c.id)
        assert.equal(s.busy,false)
      }
    }
  }
  const lead=h.accounts.accounts.find(a=>a.provider==='chatgpt'&&a.enabled)!
  const c=h.createChat({cwd:dataDir,title:'Running demo'})
  c.leadId=lead.id
  const s=h['session'](c,lead)
  const request={chatId:c.id,to:lead.id}
  h.send({...request,text:'Implement the requested change and run its tests.'})
  const n=turns.length,stopped=interrupts
  const times:number[]=[]
  for(let i=0;i<100;i++) {
    const start=performance.now()
    h.steer({...request,text:'What’s the progress?'})
    times.push(performance.now()-start)
  }
  times.sort((a,b)=>a-b)
  const local=s.items.filter(i=>i.kind==='notice' && i.text.startsWith('Run status')).length
  console.log(JSON.stringify({results,polls:times.length,local,extra:turns.length-n,steers,interrupts:interrupts-stopped,queued:s.state.queued,p50:times[49],p95:times[94]}))
  if(!baseline) {
    assert.deepEqual([local,turns.length-n,steers,interrupts-stopped,s.state.queued],[100,0,0,0,0])
    assert.ok(times[94]<100)
    assert.ok(s.busy)
  }
  await h.stop(c.id)
} finally { await h.dispose() }
