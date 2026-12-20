/** Disposable subprocess. Do not run with a real profile. Zero media, networks or model clients. */
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { performance } from 'node:perf_hooks'
import { AgentSession, SAVE_GAP_MS } from '../../src/main/session'
import { CodexRuntime } from '../../src/main/providers/codex'
import { NativeTimeline, clipIdentity } from '../../src/main/providers/video-timeline'
import { restartWindows, reviewProgress } from '../../src/shared/review-progress'
import type { Account, Chat, Item } from '../../src/shared/types'
import type { RuntimeOptions } from '../../src/main/providers/types'

type Span = [number,number]
type Test = { fps:number; rate:number; cut:number; sound:number; total:number; enabled:boolean; close:'exit'|'complete'|'stop'|'early'|'timer'; size:number }
type Part = { type: string; text?: string; data?:string }
const [mode, dir, test] = process.argv.slice(2)
const now = ()=>performance.now()

async function measure() {
  const facts = { duration:800,fps:30,frames:24_000,videoEnd:800,audioEnd:800,hasAudio:true }
  const path = 'meter.mp4'
  const run = async (saving:boolean) => {
    const t = new NativeTimeline(async()=>facts)
    await t.prepare([path],new AbortController().signal)
    t.metadata({path},[],{source_ref:'meter'})
    const times:number[]=[]
    const started=now()
    let size=0
    for (let p=0;p<2000;p++) {
      const start=p*12/30
      const end=(p+1)*12/30
      const parts = page(p*12,(p+1)*12,30)
      parts.push(...audio(start,end))
      const found=t.view({source_ref:'meter',fps:30,start,end},parts,{})
      assert.ok(found && !found.stop)
      if(saving && (p+1)%10===0) {
        const at=now()
        const saved=JSON.stringify(t.liveSnapshot())
        times.push(now()-at)
        size=Math.max(size,saved.length)
      }
    }
    const receipt=JSON.stringify(t.receipt('done'))
    return {ms:now()-started,times,size,receipt}
  }
  const rows=[]
  for(let pair=-1;pair<9;pair++) {
    const a=pair%2===0
    const [x,y]=[await run(a),await run(!a)]
    const [saving,plain]=a?[x,y]:[y,x]
    assert.equal(plain.receipt,saving.receipt)
    if(pair>=0)rows.push({plain:plain.ms,saving:saving.ms,extra:saving.ms-plain.ms,max:Math.max(...saving.times),length:saving.size})
  }
  console.log(JSON.stringify(rows))
}

async function compare() {
  const subjects = 240
  let checks = 0
  let seed = 8251307
  const pick = (bound:number) => {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0
    return Math.floor(seed/2**32 * bound)
  }
  for (let i=0;i<subjects;i++) {
    const fps=[24,25,30,60,24000/1001,30000/1001][i%6]
    const rate=[44100,48000,96000][Math.floor(i/6)%3]
    const duration=90
    const facts={duration,fps,frames:Math.ceil(duration*fps),videoEnd:duration,audioEnd:duration,hasAudio:true}
    const path='equality.mp4'
    const make=async()=>{
      const t=new NativeTimeline(async()=>facts)
      await t.prepare([path],new AbortController().signal)
      t.metadata({path},[],{source_ref:'r'})
      assert.equal(t.liveSnapshot(),undefined)
      return t
    }
    const [plain,packed]=[await make(),await make()]
    const indices=Array.from({length:48},(_,p)=>p)
    if(i%4===1)indices.reverse()
    if(i%4===2)for(let k=indices.length-1;k>0;k--){
      const j=pick(k+1)
      const temp=indices[k];indices[k]=indices[j];indices[j]=temp
    }
    for (const [j,pos] of indices.entries()) {
      const first=(i%4===3 ? Math.max(0,pos*9-pick(6)) : pos*12)
      const start=first/fps
      const end=(first+12)/fps
      const hole=(pos===2||pick(7)===0)
      const frames=Array.from({length:12},(_,k)=>Number(((first+k)/fps).toFixed(9)))
      if (hole) frames.splice(3,1)
      if (i%4===2&&pick(3)===1)frames.reverse()
      const soundTimes:Span[]=hole?[[start,start+.02],[start+.02+1/rate,end]]:[[start,end]]
      const sample = i%5===0 ? 0 : pick(15)
      const shortened=sample===1||sample===2
      const record={images:sample===2||sample===3?0:frames.length,sound:sample===2||sample===4?0:soundTimes.length,
        shortened,partialImages:sample===1||sample===5,pictureTimes:sample===2||sample===3||sample===6?[]:frames,
        soundTimes:sample===2||sample===4||sample===6?[]:soundTimes}
      const args={source_ref:'r',fps,start,end,cursor:'seq-'+j}
      const opt=j%6===3?{next_cursor:'next-'+j}:{}
      const a=plain.view(args,[],opt,structuredClone(record))
      const b=packed.view(args,[],opt,structuredClone(record))
      assert.deepEqual(a,b)
      assert.ok(!a?.stop)
      if(pick(3)===0||j===47){
        const snapshot=packed.liveSnapshot()
        assert.equal(JSON.stringify(snapshot),JSON.stringify(plain.progress('closed')),'checkpoint divergence at '+[i,j])
        assert.deepEqual(packed.activity(),plain.activity())
        checks++
      }
    }
    assert.equal(JSON.stringify(packed.receipt('done')),JSON.stringify(plain.receipt('done')),'receipt divergence at '+i)
  }
  console.log(JSON.stringify({subjects,checks}))
}

function page(start:number,end:number,fps:number):Part[]{
  const parts:Part[]=[]
  for(let i=start;i<end;i++)parts.push({type:'text',text:'Frame at '+(i/fps).toFixed(9)+' seconds.'},{type:'image',data:'sensitive-test-frame'})
  return parts
}
function audio(from:number,to:number):Part[]{
  return [{type:'text',text:'Audio ['+from.toFixed(9)+'s, '+to.toFixed(9)+'s]'},{type:'audio',data:'sensitive-test-sound'}]
}
const delay = (ms:number) => new Promise(r=>setTimeout(r,ms))
async function replay() {
  assert.ok(dir && fs.existsSync(path.join(dir,'private-fixture')),'Missing disposable test root')
  const { fps,rate,cut,sound,total,enabled,close,size }=JSON.parse(test) as Test
  const frames=total*fps
  const expected=cut*fps
  const imageHole=Math.floor(expected*0.428)
  const sampleHole=Math.floor(sound*rate*0.657)
  const files=Array.from({length:size},(_,i)=>path.join(dir,'synthetic-'+i+'.mp4'))
  const account={ id:'test-acct',name:'Test',provider:'chatgpt',model:'gpt-6.3-astra',enabled:true } as Account
  const chat={ id:'test-chat',cwd:dir,permission:'ask',sessions:{} } as Chat
  const input='u_sample'
  const disk=path.join(dir,'chats',chat.id,account.id+'.json')
  const done=()=>{}
  let save:Promise<void>|undefined
  let returned=0
  let number=0
  let activeUi:unknown
  const event = (tool:string,args:object,content:Part[],structured_content:object={})=>({
    type:'item.completed',item:{id:'event-'+(++number),type:'mcp_tool_call',server:'codex_apps',tool:'video_understanding.'+tool,
      arguments:args,status:'completed',result:{ content,structured_content }}
  })
  const facts={duration:total,frames,videoEnd:total,audioEnd:total,fps,hasAudio:true}
  CodexRuntime.clipTiming=async()=>facts
  const Base=CodexRuntime as unknown as new(o:RuntimeOptions)=>CodexRuntime
  class Scripted extends Base{
    makeThread(){
      return { runStreamed:async(_p:unknown, opt:{signal:AbortSignal})=>({events:(async function*(){
        yield {type:'turn.started'}
        for (const [i,file] of files.entries()) {
          const source_ref='secret-reference-'+i
          yield event('get_metadata',{path:file},[],{source_ref})
          for (const [start,end] of [[0,imageHole],[imageHole+1,expected]]) for(let n=start;n<end;n+=12) {
            const limit=Math.min(n+12,end)
            yield event('video_view',{source_ref,start:n/fps,end:limit/fps,modalities:['frames'],fps},page(n,limit,fps))
            returned++
          }
          for(const [from,to] of [[0,sampleHole/rate],[(sampleHole+1)/rate,sound]]) {
            yield event('video_view',{ source_ref,start:from,end:to,modalities:['audio'] },audio(from,to),{next_cursor:'secret-next-'+i})
            returned++
          }
        }
        activeUi=agent.state.reviewActivity
        if (close==='early') process.exit(71)
        if (close==='timer') {
          // No explicit write, no afterSave call (which itself touches the saver).
          await delay(SAVE_GAP_MS+1200)
          assert.ok(fs.existsSync(disk))
          process.exit(72)
        }
        // Same acknowledgment used by durable delivery. Ask for an ordinary
        // transcript write now rather than waiting ten real seconds per trial.
        save=new Promise<void>(resolve=>{agent.afterSaved(input,resolve); agent['saver'].now()})
        await save
        assert.ok(fs.existsSync(disk))
        if(close==='exit') process.exit(72)
        if(close==='stop') {
          setImmediate(()=>void agent.stop())
          await new Promise<void>(r=>opt.signal.addEventListener('abort',()=>r(),{once:true}))
          return
        }
        yield { type:'turn.completed',usage:{input_tokens:0,output_tokens:0,cached_input_tokens:0} }
      })()})}
    }
  }
  const host={
    dataDir:dir,emit:done,onTurnStart:done,onTurnEnd:done,onSessionId:done,onUsage:done,retryNote:()=>null,remedyFor:done,
    reviewCheckpoints:()=>enabled,
    buildRuntime:(s:AgentSession)=>new Scripted({host:s.runtimeHost(),account,model:account.model,cwd:dir,permission:'ask',configDir:null,executable:'fixture-only'} as RuntimeOptions)
  } as unknown as ConstructorParameters<typeof AgentSession>[0]
  const agent=new AgentSession(host,chat,account)
  if (mode==='write'){
    assert.equal(agent.items.length,0)
    for (const [i,file] of files.entries()) fs.writeFileSync(file,'only a synthetic identity '+i)
    agent.add({id:input,kind:'user',ts:Date.now(),text:'Review the attached test clips.',attachments:files.map(file=>({path:file,name:path.basename(file),kind:'file'}))})
    agent.enqueue({kind:'user',text:'Review the attached test clips.',itemIds:[input],origin:{kind:'human'},nativeVideoFor:account.id,
      nativeTimeline:files,nativeClips:files.map((file,index)=>({path:file,source:{item:input,index,id:clipIdentity(file)!}}))})
    const until=now()+SAVE_GAP_MS+10000
    while(agent.busy && now()<until) await delay(20)
    assert.ok(!agent.busy && save && returned,JSON.stringify(agent.items.slice(-2)))
    assert.ok(!agent.state.reviewActivity)
    assert.equal(!!activeUi,enabled)
    assert.doesNotMatch(JSON.stringify(activeUi || {}),/sensitive-test|secret-|synthetic-/i)
    agent.flush()
    console.log(JSON.stringify({returned,activeUi}))
  } else {
    const reviews=agent.items.filter((a):a is Extract<Item,{kind:'notice'}> => a.kind==='notice' && !!a.review)
    assert.doesNotMatch(JSON.stringify(agent.items),/sensitive-test|secret-|nativeVideoFor|nativeTimeline|nativeClips/)
    assert.ok(reviews.length<=1)
    const receipt=reviewProgress(reviews[0]?.review)
    if (receipt) {
      assert.equal(receipt.ended,close==='complete'?'done':close==='stop'?'stopped':'closed')
      assert.equal(receipt.clips.length,size)
      assert.doesNotMatch(JSON.stringify(reviews),/synthetic-|[.]mp4|source_ref|cursor|test-acct/i)
    }
    assert.ok(!agent.busy && !agent.state.reviewActivity)
    const ranges=(spans:Span[],scale:number)=>spans.map(([a,b])=>[Math.ceil(a*scale-1e-7),Math.ceil(b*scale-1e-7)] as Span)
    const count=(spans:Span[],limit:number,missing:number,scale:number)=>{
      const intervals=ranges(spans,scale)
      assert.ok(intervals.some(([a,b])=>a<=missing && missing<b))
      let pos=limit
      for(const [a,b] of intervals)if(a<=pos)pos=Math.max(pos,b)
      assert.ok(pos>=total*scale)
      return intervals.reduce((n,[a,b])=>n+Math.max(0,Math.min(b,limit)-a),0)-1
    }
    let duplicates=0,seconds=0
    for (const [i,file] of files.entries()){
      const c=receipt?.clips[i]
      if(c) {
        assert.deepEqual(c.source,{item:input,index:i,id:clipIdentity(file)})
        assert.equal(c.picture.count,expected-1)
        assert.equal(c.sound.count,2)
        assert.equal(c.state,'open')
      }
      const full:Span[]=[[0,total]]
      const plan=c?restartWindows(c):{picture:full,sound:full}
      duplicates+=count(plan.picture,expected,imageHole,fps)
      seconds+=count(plan.sound,sound*rate,sampleHole,rate)/rate
    }
    console.log(JSON.stringify({receipts:reviews.length,duplicates,seconds}))
  }
}
if(mode==='measure')await measure()
else if(mode==='compare')await compare()
else await replay()
process.exit(0)
