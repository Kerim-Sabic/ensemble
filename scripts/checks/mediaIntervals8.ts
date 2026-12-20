import fs from 'node:fs'
import path from 'node:path'
import { clipIdentity, NativeTimeline } from '../../src/main/providers/video-timeline'
import { islands, missingWindows, spanList, type MediaSpan } from '../../src/shared/media-intervals'
import { clipEarlier, coveredThrough, restartWindows, resumePlan, resumesReview, reviewProgress, type ClipProgress } from '../../src/shared/review-progress'
import { localSourcesOnly } from '../../src/shared/astra'
import { offlineDirection } from '../../src/shared/youtube'
import type { Ctx } from './ctx'

export default async function precise(c: Ctx) {
  const { check,same }=c
  const offline=['Media permission was revoked.','Please keep the videos on this computer.','Keep all clips local.', 'Never use online media services.']
  check('clear withdrawal covers both future online tools and current native media',
    offline.every(text=>offlineDirection(text)==='offline' && localSourcesOnly(text)))
  check('a product question is not a lasting withdrawal', offlineDirection('Can I keep the clips local in this editor?')===null)
  check('only explicitly resuming a review can carry labels',
    ['Continue from the last clip','Fill the missing sections','Resume the native review'].every(resumesReview) &&
    ['Start over','Continue production but watch from the beginning', 'Do not resume the review', 'Review the whole clip again', 'Review this movie'].every(t => !resumesReview(t)))
  check('relative paths, web links and network shares cannot get file identities',
    ['relative.mp4', 'https://example.org/private.mp4', '\\\\example.invalid\\share\\clip.webm'].every(p => !clipIdentity(p)))
  const sig=new AbortController().signal
  const dir=fs.mkdtempSync(path.join(c.dataDir,'artificial-clips-'))
  const file=path.join(dir,'marker.webm')
  const when=new Date('2025-04-02T11:05:23Z')
  const substitute=(key:string)=>{
    fs.writeFileSync(file, key.repeat(12000))
    fs.utimesSync(file,when,when)
  }
  substitute('A')
  const id=clipIdentity(file)!
  check('stable identity on a second read',!!id && clipIdentity(file)===id)
  const facts={ duration:12, videoEnd:12,audioEnd:12,frames:120,fps:10,hasAudio:true }
  const t=new NativeTimeline(async()=>facts)
  const source={item:'demo-u',index:0,id}
  await t.prepare([file],sig,[{path:file,source}])
  check('same approved file at dispatch',!t.changed())
  substitute('B')
  check('a replacement with its length and mtime preserved cannot reuse approval after a probe',t.changed() && id !== clipIdentity(file))
  const detail={path:file,source:{...source,id:clipIdentity(file)!}}
  const tracked=new NativeTimeline(async()=>facts)
  await tracked.prepare([file],sig,[detail])
  const bind=(m:NativeTimeline)=>m.metadata({path:file},[],{source_ref:'demo'})
  const frames=(m:NativeTimeline,from:number,to:number)=>{
    const parts=[]
    for(let i=from*10;i<to*10;i++) parts.push({type:'text',text:'Frame at '+(i/10).toFixed(3)+' seconds.'},{type:'image',data:'demo'})
    return m.view({source_ref:'demo',start:from,end:to,fps:10,modalities:['frames']},parts,{})
  }
  const sound=(m:NativeTimeline,from:number,to:number)=>m.view({source_ref:'demo',start:from,end:to,modalities:['audio']},
    [{type:'text',text:'Audio ['+from+'s, '+to+'s]'},{type:'audio',data:'demo'}],{})
  bind(tracked)
  frames(tracked,6,12)
  frames(tracked,0,5)
  sound(tracked,10,12)
  sound(tracked,0,9)
  const saved=JSON.stringify(tracked.progress('stopped'))
  const first=reviewProgress(JSON.parse(saved))!.clips[0]
  same('picture and sound have different actual holes, with overlap for sync on both sides',restartWindows(first),{picture:[[4.5,6.5]],sound:[[8.5,10.5]]})
  check('no private labels, file names, references or encoded media in the intervals',!/Frame at|marker|source_ref|"demo"|data:|webm/.test(saved))
  const earlier=clipEarlier({picture:coveredThrough(first,'picture'),sound:coveredThrough(first,'sound'),pictureAfter:first.picture.after,soundAfter:first.sound.after})!
  const fill=new NativeTimeline(async()=>facts)
  const plan=await fill.prepare([file],sig,[{...detail,earlier}])
  check('adapter gives the assistant exactly the missing intervals',plan.includes('[[4.5,6.5]]') && plan.includes('[[8.5,10.5]]'))
  bind(fill)
  frames(fill,4.5,6.5)
  sound(fill,8.5,10.5)
  const result=fill.receipt()!
  const done=result.review!.clips[0]
  same('repairing just those joins closes both streams without replaying the rest',
    [done.state,done.picture.count,done.picture.covered,done.sound.covered,result.level,restartWindows(done)],['clear',20,12,12,'info',{picture:[],sound:[]}])
  const old={n:1,state:'open',duration:60,picture:{count:1,end:60},sound:{count:0},pending:[]} as ClipProgress
  same('an old partial receipt with a count alone never confers coverage',coveredThrough(old,'picture'),0)
  same('no track needs no repair window',restartWindows({...old,sound:{count:0,track:'none'}}).sound,[])
  const tooMany=Array.from({length:50},(_,i):MediaSpan=>[i*2+1,i*2+2])
  const z=islands(tooMany,100,'picture')
  check('truncating the plan never hides a later unverified section',z.after!.length<32 && missingWindows(0,z.after,100,0.5).at(-1)?.[1]===100)
  check('malformed or oversized stored lists are discarded entirely', [tooMany, [[1,2],[1,7]], [[1,'2']],[[2,4],[6,Infinity]],[['token',1]], [[0,1,2]]].every(r=>!spanList(r)))
  const unlabeled=new NativeTimeline(async()=>facts)
  await unlabeled.prepare([file],sig)
  bind(unlabeled)
  unlabeled.view({source_ref:'demo',start:0,end:12},[{type:'audio',data:'demo'},{type:'image',data:'demo'}],{})
  same('an unlabelled picture and sound cannot fill any gap',restartWindows(unlabeled.progress()!.clips[0]),{picture:[[0,12]],sound:[[0,12]]})
  const unconfirmed=new NativeTimeline(async()=>facts)
  await unconfirmed.prepare([file],sig)
  bind(unconfirmed)
  const request={source_ref:'demo',start:0,end:12}
  const sample=[{type:'text',text:'Frame at 15.54 seconds.'},{type:'image',data:'x'}]
  const repeated=Array.from({length:4},()=>unconfirmed.view(request,sample,{}))
  check('an out-of-range label cannot suppress stall detection',repeated.some(p=>p?.stop?.includes('no new')))
  const lastSample = new NativeTimeline(async()=>facts)
  await lastSample.prepare([file],sig)
  bind(lastSample)
  frames(lastSample,0,12)
  sound(lastSample,0,12-1/44100)
  const tail = lastSample.receipt()!
  const pending = reviewProgress(JSON.parse(JSON.stringify(tail.review)))!.clips[0]
  same('a single missing sample at the very end survives storage, text and both restart instructions',
    [tail.level,tail.text.includes('audio gap 11.999977'),pending.state,resumePlan(pending).sound.from,restartWindows(pending).sound],
    ['warn',true,'open',11.4,[[11.4,12]]])
  const pendingAfterEnd = new NativeTimeline(async()=>facts)
  await pendingAfterEnd.prepare([file],sig)
  bind(pendingAfterEnd)
  frames(pendingAfterEnd,0,12)
  pendingAfterEnd.view({source_ref:'demo',start:0,end:12,modalities:['audio']},
    [{type:'text',text:'Audio [0s, 12s]'},{type:'audio',data:'demo'}],{next_cursor:'unused'})
  const final=pendingAfterEnd.receipt()!
  same('a leftover cursor stays in the audit record without asking to re-read fully labelled media',
    [final.level,final.text.includes('pages pending'),final.review?.clips[0].pending.length,final.review?.clips[0].state],['info',false,1,'clear'])
  const precise=islands([[0,1],[1+1/44100,3]],3,'sound')
  check('one missing audio sample remains a repair window', precise.covered===1 && missingWindows(precise.covered,precise.after,3,0.5).length===1)
}
