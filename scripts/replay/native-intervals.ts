// No connector, account, original media or network. Record a page of timed labels from a stand-in,
// serialize the app's real receipt and ask for its restart windows. Test those against the omitted set
// defined on integer picture indices and integer audio sample indices, independently of app rounding.
import assert from 'node:assert/strict'
import path from 'node:path'
import { NativeTimeline } from '../../src/main/providers/video-timeline'
import * as Review from '../../src/shared/review-progress'

type Span = [number,number]
type Recipe = { fps:number, duration:number, holes:number, offset:number }
type Plans = { picture:Span[], sound:Span[] }
type Planner = (c: Review.ClipProgress) => Plans
const test = process.argv.includes('--confirm')
const checkMutation = process.argv.includes('--mutate')
const signal = new AbortController().signal
const picture = {type:'image',data:'sample'}
const sound = {type:'audio',data:'sample'}
const scale = 44100
const rules = [6,12,24]
const tally = () => ({frames:0,duplicateFrames:0,audioSamples:0,duplicateAudio:0,pages:[0,0,0],soundPages:0,bad:0})
const labels: Array<{frames:Span[],audio:Span[]}> = []
const prefixOnly: Planner = (c) => {
  const p=Review.resumePlan(c)
  const rest = (x: Review.ResumeStream): Span[] => x.from !== undefined && x.to !== undefined ? [[x.from,x.to]] : []
  return { picture:rest(p.picture), sound:rest(p.sound) }
}
const candidate = (Review as unknown as {restartWindows?:Planner}).restartWindows
if (test) assert.ok(candidate)
function gaps(total:number,n:number,offset:number,size:number) {
  const out:Span[] = []
  for (let i=0;i<n;i++) {
    const a=Math.floor((i+offset)*total/n)
    out.push([a,a+Math.min(Math.floor((1-offset)*total/n), size + 5*i)])
  }
  return out
}
const contained = (a:number, xs:Span[]) => xs.some(([start,end])=>start<=a && a<end)
function count(plan:Plans, result:ReturnType<typeof tally>, expected:typeof labels[number], frames:number, fps:number) {
  let bad=false
  let saved=0
  for(let i=0;i<frames;i++){
    const missing=contained(i,expected.frames)
    const asked=contained(i/fps,plan.picture)
    if(missing && !asked) bad=true
    if(asked) {saved++; if(!missing) result.duplicateFrames++}
  }
  result.frames+=saved
  for(const [a,b] of plan.picture){
    const n=Math.min(frames,Math.ceil(b*fps-1e-8))-Math.ceil(a*fps-1e-8)
    for(let j=0;j<rules.length;j++) result.pages[j]+=Math.ceil(n/rules[j])
  }
  const samples=plan.sound.map(([a,b]):Span=>[Math.ceil(a*scale-1e-8),Math.ceil(b*scale-1e-8)])
  for(const [begin,end] of expected.audio) {
    let pos=begin
    for(const [a,b] of samples) if(a<=pos) pos=Math.max(pos,b)
    if(pos<end) bad=true
  }
  for(const [a,b] of samples) {
    result.audioSamples+=b-a
    result.duplicateAudio+=b-a-expected.audio.reduce((s,[x,y])=>s+Math.max(0,Math.min(b,y)-Math.max(a,x)),0)
    result.soundPages+=Math.ceil((b-a)/(30*scale))
  }
  if(bad) result.bad++
}
const totals=[tally(),tally()]
let serial=0, max=0, maxMs=0
const ms:number[]=[]
const cases: Recipe[]=[]
for(const fps of [24,25,30,60,30000/1001]) for(const duration of [60,180,600]) for(const holes of [1,2,3]) {
  for (const offset of test ? [0.13731,0.72983] : [0.24,0.58]) cases.push({fps,duration,holes,offset})
}
for(const {fps,duration,holes,offset} of cases) {
  const frames=Math.ceil(duration*fps-1e-8)
  const expected={frames:gaps(frames,holes,offset,test?1:23),audio:gaps(duration*scale,holes,1-offset,test?89:11490)}
  labels.push(expected)
  const facts={duration,frames,videoEnd:duration,audioEnd:duration,fps,hasAudio:true}
  const t = new NativeTimeline(async()=>facts)
  const file=path.resolve('synthetic.mp4')
  await t.prepare([file],signal)
  t.metadata({path:file},[],{source_ref:'demo'})
  // Page boundaries and hole boundaries are independent of the adapter's assumptions.
  const zero=performance.now()
  for(let i=0;i<frames;){
    if(contained(i,expected.frames)){i++;continue}
    const parts=[]
    const start=i/fps
    for(let n=0;n<24 && i<frames && !contained(i,expected.frames);n++,i++) parts.push({type:'text',text:'Frame at '+(i/fps).toFixed(9)+' seconds.'},picture)
    const res=t.view({source_ref:'demo',modalities:['frames'],fps,start:Math.max(0,start-1e-7),end:Math.min(duration,i/fps)},parts,{})
    assert.ok(res && !res.stop)
  }
  for(let i=0;i<duration*scale;){
    const hit=expected.audio.find(([a,b])=>i>=a && i<b)
    if(hit){i=hit[1];continue}
    const end=Math.min(duration*scale,i+30*scale,...expected.audio.filter(([a])=>a>i).map(([a])=>a))
    const start=i/scale
    const res=t.view({source_ref:'demo',modalities:['audio'],start,end:end/scale},[{type:'text',text:'Audio ['+ start.toFixed(9)+'s, '+(end/scale).toFixed(9)+'s]'},sound],{})
    assert.ok(res && !res.stop)
    i=end
  }
  const json=JSON.stringify(t.progress('stopped'))
  const record=Review.reviewProgress(JSON.parse(json))!.clips[0]
  max=Math.max(max,json.length)
  const before=prefixOnly(record)
  const after=candidate ? candidate(record):before
  const elapsed=performance.now()-zero
  ms.push(elapsed)
  maxMs=Math.max(maxMs,elapsed)
  if(checkMutation) after.picture=[]
  count(before,totals[0],expected,frames,fps)
  count(after,totals[1],expected,frames,fps)
  serial++
}
console.log(JSON.stringify({partition:test?'confirmation':'development',cases:serial,candidate:!!candidate,maxBytes:max,maxMs:+maxMs.toFixed(2),
  medianMs:+ms.sort((a,b)=>a-b)[Math.floor(ms.length/2)].toFixed(2),p95Ms:+ms[Math.floor(ms.length*.95)].toFixed(2),pages:rules,sampleRate:scale,prefix:totals[0],precise:totals[1]}))
assert.equal(totals[0].bad,0)
assert.equal(totals[1].bad,0)
if (candidate) {
  assert.ok(totals[1].frames < totals[0].frames)
  assert.ok(totals[1].audioSamples < totals[0].audioSamples)
}
