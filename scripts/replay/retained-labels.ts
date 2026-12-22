// Stand-in block syntax only. Never read any file, contact a model or perform playback.
import assert from 'node:assert/strict'
import { NativeTimeline } from '../../src/main/providers/video-timeline'
import { mediaRecord } from '../../src/main/providers/codex-media'
import { restartWindows, reviewProgress, resumePlan, type ClipProgress } from '../../src/shared/review-progress'
import type { MediaSpan } from '../../src/shared/media-intervals'

type Block = { type:string, text?:string, data?:string }
const id = 'worker-test'
const file = 'label-check.mp4'
const line=(text:string):Block=>({type:'text',text})
const digits=(x:number)=>String(+x.toFixed(9))
const frame=(time:number):Block[]=>[line('Frame at '+digits(time)+' seconds.'), {type:'image',data:'ZmFrZQ=='}]
const audio=(a:number,b:number):Block[]=>[line('Audio ['+digits(a)+'s, '+digits(b)+'s]'),{type:'audio',data:'c3R1Yg=='}]
const header=(frames:number,next?:string)=>line(JSON.stringify({window_seconds:[0,30],frame_count:frames,next_cursor:next||null}))
const marker='…1379021 chars truncated…'
const payload=(blocks: Block[])=>JSON.stringify({content:blocks,isError:false})
const clip=(t:NativeTimeline)=>reviewProgress(t.liveSnapshot())!.clips[0]
const args=(kind:'picture'|'sound',cursor?:string)=>({source_ref:id,start:0,end:30,fps:30,modalities:kind==='picture'?['frames']:['audio'],cursor})
const make=async(enabled:boolean,fps=30)=>{
  const t=new NativeTimeline(async()=>({fps,duration:30,frames:fps*30,audioEnd:30,videoEnd:30,hasAudio:true}),enabled)
  await t.prepare([file],new AbortController().signal)
  t.metadata({path:file},[],{source_ref:id})
  return t
}
const page=(p:number,fps=30,next?:string)=>{
  const blocks=[header(12,next),...Array.from({length:12},(_,n)=>frame((12*p+n)/fps)).flat()]
  const text=payload(blocks)
  const pos=Array.from(text.matchAll(/ZmFrZQ==/g))[5].index!+2
  return [line(text.slice(0,pos)+marker+text.slice(pos+2))]
}
async function dev(enabled:boolean) {
  const t=await make(enabled)
  let received=0
  let stop:string|undefined
  for (let i=0;i<7;i++) {
    const x=t.view(args('picture'),page(i,30,'out-'+i),{})
    if (x?.stop) { stop=x.stop; break }
    if (x) received++
  }
  const parts=[line(payload([header(0),...audio(0,10),...audio(10,20),...audio(20,30)]).replace(/(c3R1Yg==.*?)c3R1Yg==/,'$1c3'+marker+'=='))]
  t.view(args('sound'),parts,{})
  const c=clip(t)
  return { received, stop, picture:c.picture.covered, sound:c.sound.covered, after:c.sound.after, plan:restartWindows(c), state:c.state }
}

async function guard() {
  const responses=[
    ['stale',page(0)],
    ['unplaced',[line(payload([header(12),{type:'image',data:'Z'+marker+'Q'}]))]],
    ['cut in data',[line(payload([header(1),...frame(.7)]).replace('ZmFrZQ==','Z'+marker+'Q'))]],
    ['foreign label',[line(payload([header(2),...frame(40),...frame(41)]).replace('ZmFrZQ==','Z'+marker+'Q'))]],
    ['failed',[line(page(1)[0].text!.replace('"isError":false','"isError":true'))]],
    ['wrong stream',[line(payload([header(0),...audio(1,3),...audio(9,12)]).replace('c3R1Yg==','c3'+marker+'=='))]],
  ] as const
  for(const [name,parts] of responses){
    const t=await make(true)
    assert.ok(t.view(args('picture'),page(0),{})?.advanced)
    const a=clip(t)
    for(let n=0;n<3;n++){
      const r=t.view(args('picture'),parts,{})
      assert.ok(!r?.advanced,name)
      assert.equal(!!r?.stop,n===2,name)
    }
    assert.deepEqual(clip(t),a,name)
  }
  const loop=await make(true)
  assert.ok(loop.view(args('picture'),page(0,30,'A'),{})?.advanced)
  assert.match(loop.view(args('picture','A'),page(1,30,'A'),{})?.stop||'',/cursor/)
  const reversed=await make(true)
  const ordered=await make(true)
  for(let n=0;n<5;n++){
    for(const [t,k] of [[reversed,4-n],[ordered,n]] as const){
      const r=t.view(args('picture','cursor-'+n),page(k),{})
      assert.ok(r&&!r.stop)
    }
  }
  assert.deepEqual(clip(reversed),clip(ordered))
  const left=await make(false),right=await make(true)
  for (const t of [left,right]) t.view(args('picture'),[...frame(0),...frame(1/30)],{})
  assert.deepEqual(clip(left),clip(right))
  // A partial record must not change the rounding of a legacy record.
  const example=clip(left)
  example.picture.covered=4.058375
  assert.equal(resumePlan(example).picture.from,3.5)
  example.edgeLabels=true
  assert.equal(resumePlan(example).picture.from,3.558)
  console.log('rejections',responses.length,'loop, reversed cursor order and complete-record control passed')
}

type Stream='picture'|'sound'
function allowed(stream:Stream,fps:number,rate:number,variant:number,fresh:boolean) {
  // Only paired labels and blocks wholly outside the removed byte range can
  // justify a restart position. Record the ranges before any truncation.
  const picture=stream==='picture', precision=picture?fps:rate
  let text='{"content":['+JSON.stringify(header(picture?12:0))
  const ranges:{a:number,b:number,left:number,right:number}[]=[]
  const beginAt=fresh?Math.ceil(precision*(1.25+variant%9*.071)):4*precision
  let pos=beginAt
  const omitted=fresh?variant%10:2
  let hole=0
  for(let n=0;n<12;n++){
    const a=pos/precision
    pos+=picture?1:rate*2
    const b=pos/precision
    if(n===omitted) {
      hole=(pos+.5)/precision
      pos++
    }
    const pair=picture?frame(a):audio(a,b)
    if(fresh)pair[1].data=pair[1].data!.repeat(1+(17*variant+n*7)%21)
    const left=text.length+1
    text+=','+JSON.stringify(pair).slice(1,-1)
    ranges.push({a,b,left,right:text.length})
  }
  text+='],"isError":false}'
  const p=variant%8, k=Math.floor(variant/8)
  const first=ranges[k%12]
  const cut=fresh ? 13+((1234567+variant*1103515245+Math.floor(fps*10007)+rate)%(text.length-15)) :
    p===0 ? 13+k%30 : p===1 ? first.left : p===2 ? first.right :
    p===3 ? first.right-3 : p===4 ? first.left+11 :
    13+((variant*983+fps*811+rate*31)%(text.length-15))
  const resume=Math.min(text.length,cut+1+((fresh?variant*7607+71:variant*137+5)%Math.floor(text.length/3)))
  const parts=[line(text.slice(0,cut)+marker+text.slice(resume))]
  const kept=ranges.filter(s=>s.right<=cut||s.left>=resume)
  const result=mediaRecord(parts)
  const valid=picture?(result.pictureTimes||[]).map(a=>[a,a+1/fps]):result.soundTimes||[]
  for(const [a,b] of valid)assert.ok(kept.some(s=>Math.abs(s.a-a)<1e-8&&Math.abs(s.b-b)<1e-8),
    'paired a label across a cut')
  const permitted:MediaSpan[]=[[0,beginAt/precision]]
  for(const {a,b} of kept){
    const last=permitted.at(-1)!
    if(a===last[1])last[1]=b
    else permitted.push([a,b])
  }
  return {parts,permitted,hole,visible:valid.length,beginAt}
}

function checkEvidence(values:MediaSpan[],allowed:MediaSpan[]) {
  for(const [left,right] of values)assert.ok(allowed.some(([a,b])=>left>=a-0.00000051&&right<=b+0.00000051),
    'overclaim '+JSON.stringify({left,right,allowed}))
}

async function confirm(fresh=false) {
  const report=[]
  const rates=fresh?[32000,96000]:[44100,48000]
  const frames=fresh?[24000/1001,24,25,30000/1001,30,50,60000/1001,60]:[24,25,30,60]
  for (const kind of ['picture','sound'] as const)for(const fps of frames){
    const amounts=[0,0]
    let gained=0, same=0, visible=0
    for(const rate of rates)for(let i=0;i<128;i++){
      const {parts,permitted,hole,visible:paired,beginAt}=allowed(kind,fps,rate,i,fresh)
      visible+=paired
      const scale=kind==='picture'?fps:rate
      const begin=beginAt/scale
      const before=kind==='picture'?Array.from({length:beginAt},(_,j)=>frame(j/fps)).flat():audio(0,begin)
      const trial=async(enabled:boolean)=>{
        const t=await make(enabled,fps)
        const opts={...args(kind),fps}
        assert.ok(t.view({...opts,end:begin},before,{})?.advanced)
        t.view({...opts,start:fresh?0:begin},parts,{})
        const c:ClipProgress=clip(t)
        assert.notEqual(c.state,'clear')
        const stream=c[kind]
        const values:MediaSpan[]=[[0,stream.covered??0],...stream.after||[]]
        checkEvidence(values,permitted)
        assert.throws(()=>checkEvidence([[0,30]],permitted),/overclaim/)
        const restart=restartWindows(c)[kind]
        assert.ok(restart.some(([a,b])=>a<=hole&&b>hole))
        const omitted:MediaSpan[]=[]
        let prev=0
        for(const [a,b] of restart) {
          if(prev<a)omitted.push([prev,a])
          prev=b
        }
        if(prev<30)omitted.push([prev,30])
        checkEvidence(omitted,permitted)
        if(enabled && fresh && i%12===0) {
          const plan=resumePlan(c)[kind]
          assert.equal(plan.from,restart[0][0])
          const earlier={picture:c.picture.covered,pictureAfter:c.picture.after,
            sound:c.sound.covered,soundAfter:c.sound.after,edgeLabels:c.edgeLabels}
          const follow=new NativeTimeline(async()=>({fps,duration:30,videoEnd:30,audioEnd:30,hasAudio:true}),true)
          const prompt=await follow.prepare([file],new AbortController().signal,[{path:file,earlier,resume:true}])
          assert.ok(prompt.includes('restart at '+plan.from),'prompt disagrees with resume point')
          if(stream.after?.length)assert.ok(prompt.includes(JSON.stringify(restart)),'prompt disagrees with missing windows')
        }
        const index=(t:number)=>Math.ceil(t*scale-1e-8)
        const total=restart.reduce((s,[a,b])=>s+index(b)-index(a),0)
        amounts[Number(enabled)]+=total
        return total
      }
      const [was,now]=[await trial(false),await trial(true)]
      assert.ok(now<=was)
      if(now<was)gained++
      else same++
    }
    assert.ok(gained>0,kind+' '+fps)
    report.push({kind,fps,n:gained+same,gained,same,visible,amounts})
  }
  console.log(JSON.stringify(report))
}

if(process.argv.includes('--fresh'))await confirm(true)
else if(process.argv.includes('--confirm'))await confirm()
else {
  const legacy=await dev(false)
  const candidate=await dev(true)
  console.log(JSON.stringify({legacy,candidate}))
  assert.ok(legacy.received<7)
  assert.equal(candidate.received,7)
  assert.ok((candidate.picture||0)>0)
  assert.deepEqual([candidate.sound,candidate.after,candidate.state],[10,[[20,30]],'open'])
  assert.deepEqual(candidate.plan.sound,[[9.5,20.5]])
  await guard()
}
