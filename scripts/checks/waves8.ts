import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { WorkGraph, claimPath, claimsCollide, type WorkUnit } from '../../src/shared/parallel-plan'
import type { Chat, Item, Task } from '../../src/shared/types'
import type { ParallelJob } from '../../src/shared/parallel'
import type { RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import { toolText } from '../../src/main/providers/types'
import { HandoffStore } from '../../src/main/handoff-store'
import { createWorktree } from '../../src/main/worktrees'
import { claimsOpen } from '../../src/main/parallel-work'
import { baseline, exactName, inspectParallel, tidyStage } from '../../src/main/parallel-git'
import type { Checks } from './ctx'

const fixtures: ParallelJob[] = [
  {id:'dates',title:'Calendar dates',brief:'Correct displayed due dates around midnight.',check:'Three local midnight cases pass',reads:['schema.txt'],writes:['dates.txt'],size:3},
  {id:'money',title:'Money',brief:'Handle a zero balance without dropping currency.',check:'Zero balance keeps its currency',reads:['schema.txt'],writes:['money.txt'],size:2},
  {id:'report',title:'Statement',brief:'Produce a statement from the corrected inputs.',check:'Compare the statement to the verified example',reads:['money.txt','dates.txt'],writes:['report.txt'],after:['dates','money']},
]

const git = (at:string, ...args:string[])=>execFileSync('git',['-c','core.autocrlf=false','-c','user.email=check@example.org','-c','user.name=Test',...args],{cwd:at,encoding:'utf8',windowsHide:true}).trim()
function put(root:string,file:string,contents:string) {
  fs.writeFileSync(path.join(root,file),contents+'\n')
}
function commit(root:string) {
  git(root,'add','-A')
  git(root,'commit','-qm','Apply one change')
}
function throws(f:()=>unknown) {
  try { f(); return false } catch { return true }
}

const graphCases: Checks = async c=>{
  const rejects=['.', '..','X:/c','/x','a/b/.','a//b','foo/../bar','foo\\..\\bar','\\temp', 'Some/CON.something','.Git/config',
    'name ','filename.', 'nul','p:stream','a/*','\n','\\server\\test','i?','/tmp/x','Ａ/．．/p']
  c.check('Unsafe work claims refused',rejects.every(x=>throws(()=>claimPath(x))))
  c.check('Git claim cannot use aliases or hidden directions', ['bin~1/pkg','a\\b','x\u202ey','.gitmodules','Å'].every(x=>throws(()=>exactName(x))))
  const names = ['src','src/a','Src\\a','Src/a/leaf','src/A-old','SRC2','a/leaf','Ａ/leaf','a/leaf/path','note']
  const pair = names.flatMap(n=>['reads','writes'].map(side=>({reads:side==='reads'?[n]:[],writes:side==='writes'?[n]:[]})))
  let differences=0
  function touches(a:string,b:string) {
    const parts = (v:string)=>v.toUpperCase().normalize('NFKC').split(/[\\/]/)
    const p=parts(a), q=parts(b)
    return p.slice(0,Math.min(p.length,q.length)).every((s,i)=>s===q[i])
  }
  for (const a of pair) for (const b of pair) {
    const same = touches(a.reads[0] || a.writes[0],b.reads[0] || b.writes[0])
    if (claimsCollide(a,b)!==(same && !!(a.writes.length || b.writes.length))) differences++
  }
  c.same('All 400 combinations of ancestry, reading, writing and case match a component walk',differences,0)
  const bad = (patch:Partial<WorkUnit>)=>throws(()=>new WorkGraph([{...fixtures[0],...patch},fixtures[1]]))
  c.check('IDs, sizes, cycles and empty jobs fail before scheduling',[{id:'money'},{id:'Bad'},{reads:[],writes:[]},{size:0},{size:NaN},{size:11},{after:['none']},{after:['dates']},{check:'  ZERO  balance keeps its CURRENCY  '}].every(bad))
  c.check('Multiple-edge cycle rejected',throws(()=>new WorkGraph([{...fixtures[0],after:['money']},{...fixtures[1],after:['dates']}])))
  let n=0, wrong=0
  for (let code=0;code<64;code++) {
    const units:WorkUnit[]=[]
    for(let i=0,edge=0;i<4;i++){
      const after:string[]=[]
      for(let j=0;j<i;j++)if(code&(1<<edge++))after.push('job'+j)
      units.push({id:'job'+i,check:'proof '+i,reads:['input'],writes:[i===2?'out1':'out'+i],after,size:1+i})
    }
    for(const order of [units,[...units].reverse()]) {
      const g = new WorkGraph(order)
      const plan = g.plan(4)
      if (plan.curve[0].finish!==10 || plan.selected.finish>1.05*Math.min(...plan.curve.map(r=>r.finish))) wrong++
      for (let assignment=0;assignment<256;assignment++) {
        const passed=new Set<string>(), held=new Set<string>(), retired=new Set<string>()
        units.forEach((u,i)=>[undefined,passed,held,retired][(assignment>>(i*2))&3]?.add(u.id))
        const open = (job:WorkUnit)=>![passed,held,retired].some(s=>s.has(job.id)) && job.after!.every(k=>passed.has(k))
        for(const cap of [0,1,2,3,4]) {
          const picked=g.ready(passed,held,cap,'path',retired)
          const occupied=new Set(units.filter(u=>held.has(u.id)).map(u=>u.writes[0]))
          for(const job of picked) {
            const u=units.find(x=>x.id===job.id)!
            if(!open(u) || occupied.has(u.writes[0])) wrong++
            occupied.add(u.writes[0])
          }
          if(picked.length>cap || (picked.length<cap && units.some(u=>open(u)&& !occupied.has(u.writes[0]))))wrong++
          n++
        }
      }
    }
  }
  c.same('Exhaustive four-job availability states',n,163840)
  c.same('No held or retired restarts, colliding outputs, incomplete prerequisites or missed capacity',wrong,0)
}

async function integration(c:Parameters<Checks>[0]) {
  const {hub:h,dataDir} = await c.freshHub('waves8')
  try {
    if(!h['host'].demo) throw Error('The parallel test must use the demo')
    const root=path.join(dataDir,'project')
    fs.mkdirSync(root)
    git(root,'init','-qb','main')
    git(root,'config','--local','core.autocrlf','false')
    for(const file of ['schema','dates','money','draft'])put(root,file+'.txt','clean')
    commit(root)
    const base=git(root,'rev-parse','HEAD')
    const lead=h.accounts.accounts.find(a=>a.provider==='chatgpt')!
    const second=h.accounts.accounts.find(a=>a.provider==='claude')!
    const gem=h.accounts.accounts.find(a=>a.provider==='gemini') || h.accounts.add({provider:'gemini',name:'Google test'})
    h.accounts.login(gem.id)
    await h.accounts.refresh(gem.id)
    for(const account of h.accounts.accounts) {
      account.enabled = [lead.id,second.id,gem.id].includes(account.id)
      h.accounts.usage.delete(account.id)
    }
    second.model='sonnet'
    second.effort=null
    gem.model='gemini-pro-demo'
    h.updateSettings({worktrees:true,maxAgents:4,maxPerAgent:4,worktreeRoot:path.join(dataDir,'checkout')})
    let slots=6
    const capacity=h.capacity.bind(h)
    h.capacity=()=>({...capacity(),more:slots})
    const turns:{o:RuntimeOptions;input:TurnInput}[]=[]
    const runtime=h.buildRuntime.bind(h)
    h.buildRuntime=(s,run)=>{
      const process=runtime(s,run)
      const o=(process as unknown as {o:RuntimeOptions}).o
      process.send=input=>{
        turns.push({o,input})
        o.host.emit({type:'session',sessionId:'fixture-'+s.account.id,model:o.model})
        o.host.emit({type:'progress',kind:'thinking'})
      }
      process.interrupt=async()=>{o.host.emit({type:'turn-end',status:'interrupted',durationMs:0,resultText:''})}
      return process
    }
    const work = ()=>turns.filter(r=>r.o.account.spawned?.parallel)
    const start = (cwd=root) => {
      const ch=h.createChat({cwd,title:'Local parallel project'})
      ch.leadId=lead.id
      h.setChatWorktrees(ch.id,true)
      h.send({chatId:ch.id,to:lead.id,text:'Make independent changes to the date and budget code and test both.'})
      return ch
    }
    const owner=(ch:Chat)=>h['session'](ch,lead)
    const tool=(ch:Chat)=>h['toolsFor'](owner(ch)).find(t=>t.name==='plan_parallel_work')
    const payload={requestKey:'p1',jobs:fixtures}
    const begin=(ch:Chat,args:unknown=payload,signal?:AbortSignal)=>tool(ch)!.run(args as Record<string,unknown>,signal).then(toolText)
    const pending=(ch:Chat)=>owner(ch).items.find(i=>i.kind==='question' && i.parallel && i.status==='pending') as Extract<Item,{kind:'question'}>|undefined
    const waitPlan=async(ch:Chat,promise:Promise<string>)=>{
      let result=''
      const done=promise.then(a=>{result=a;return true})
      await Promise.race([done,c.until('parallel proposal',()=>!!pending(ch) || !!result,10000)])
      if(!pending(ch))throw Error('Missing local review. '+result)
      return pending(ch)!
    }
    const first=start()
    c.check('No parallel option or tool on a fresh installation',!h.settings.parallelWork && !tool(first))
    await h.stop(first.id)
    h.updateSettings({parallelWork:true})
    const sameJob = async (ch:Chat,id:string,name:string) => {
      const fn = h['toolsFor'](owner(ch)).find(t=>t.name==='assign_task')!
      return toolText(await fn.run({to:name,title:id,brief:'Change dates.txt and check the new calendar output for '+id,worktree:false}))
    }
    const initial = start()
    const verdict = (await sameJob(initial,'Delivery',second.name))+' '+(await sameJob(initial,'Checkout',gem.name))
    const original=turns.filter(t=>t.o.account.id===second.id || t.o.account.id===gem.id)
    c.check('Ordinary comparison really sent two briefs for the same file into the same folder',
      original.length===2 && original.every(t=>t.o.cwd===root && t.input.text.includes('dates.txt')),verdict)
    await h.stop(initial.id)
    const barrier=path.join(dataDir,'cannot-be-a-directory')
    fs.writeFileSync(barrier,'This is a file')
    h.updateSettings({worktreeRoot:barrier})
    const misplaced=start()
    const mark=turns.length
    h['assign'](misplaced,lead,{to:second.name,title:'Test',brief:'Change dates.txt and check both sides.',worktree:true})
    await c.until('ordinary checkout fallback',()=>turns.length>mark,5000)
    c.check('Ordinary explicit worktree request fell back to the original folder',turns[mark]?.o.cwd===root)
    await h.stop(misplaced.id)
    const badPath=start()
    const problem=begin(badPath)
    let resolved=false
    void problem.then(()=>{resolved=true})
    await c.until('bad checkout path',()=>!!pending(badPath)||resolved,8000)
    if(pending(badPath))h.respondParallel(pending(badPath)!.requestId,2)
    c.check('A plan on the same blocked checkout root starts no worker', (await problem).includes('No parallel workers') && !work().length &&
      !h.tasksOf(badPath.id).length && fs.readFileSync(barrier,'utf8')==='This is a file')
    await h.stop(badPath.id)
    h.updateSettings({worktreeRoot:path.join(dataDir,'checkout')})
    const alias=start()
    const copy=h.accounts.accounts.find(a=>a.provider==='claude' && a.id!==second.id)!
    copy.enabled=true
    copy.model=second.model
    const beforeCopy=h.accounts.statuses.get(copy.id)!
    const beforeUser=h.accounts.statuses.get(second.id)!
    h.accounts.statuses.set(copy.id,{...beforeCopy, state:'ready',models:beforeUser.models,email:'DEMO@test.example'})
    h.accounts.statuses.set(second.id,{...beforeUser,email:'demo@test.example'})
    const seats=()=>h['parallelState'](owner(alias),owner(alias).state.runId!).owners.map(x=>x.base)
    c.check('A known provider sign-in under two labels counts only once',seats().filter(id=>[second.id,copy.id].includes(id)).length===1)
    const oldLead=h.accounts.statuses.get(lead.id)!
    const former=copy.provider
    copy.provider=lead.provider
    copy.model='gpt-6.1-sol'
    h.accounts.statuses.set(copy.id,{...beforeCopy,state:'ready',models:oldLead.models,email:'CHAT@test.example'})
    h.accounts.statuses.set(lead.id,{...oldLead,email:'chat@test.example'})
    c.check('An alias of the lead cannot consume its reserve',!seats().includes(copy.id))
    copy.provider=former
    copy.enabled=false
    h.accounts.statuses.set(copy.id,beforeCopy)
    h.accounts.statuses.set(lead.id,oldLead)
    h.accounts.statuses.set(second.id,beforeUser)
    const compare=begin(alias)
    const confirm=await waitPlan(alias,compare)
    h.accounts.statuses.set(second.id,{...beforeUser,email:'new-sign-in@test.example'})
    h.respondParallel(confirm.requestId,2)
    c.check('Sign-in change invalidates a choice without any workers', (await compare).includes('sign-ins changed') && !work().length)
    h.accounts.statuses.set(second.id,beforeUser)
    await h.stop(alias.id)
    const withdrawn=start()
    const remove=begin(withdrawn)
    const card=await waitPlan(withdrawn,remove)
    h.updateSettings({parallelWork:false})
    c.check('Withdrawing the setting expires the plan and consumes no starts', !(h.respondParallel(card.requestId,2)) && !!(await remove) && !work().length)
    await h.stop(withdrawn.id)
    h.updateSettings({parallelWork:true})
    const interrupted=start()
    const partial=begin(interrupted)
    const allowance=await waitPlan(interrupted,partial)
    // Directly inspect git preparation from the fixture, without sleeps or a
    // time-of-day race. Stop just after one new checkout has landed.
    const state=h['parallelState'].bind(h)
    let didStop=false
    h['parallelState']=(session,turn)=>{
      if(!didStop && session.chat.id===interrupted.id && fs.existsSync(h.settings.worktreeRoot!) &&
         fs.readdirSync(h.settings.worktreeRoot!).some(x=>x.startsWith('project-wt-group-'))) {
        didStop=true
        h['parallelOffers'].get(interrupted.id)!.abort()
      }
      return state(session,turn)
    }
    h.respondParallel(allowance.requestId,2)
    await partial
    h['parallelState']=state
    c.check('Aborting preparation starts no work and retains the original checkout',didStop && !work().length &&
      git(root,'worktree','list','--porcelain').split('worktree ').length===2 && git(root,'rev-parse','HEAD')===base)
    await h.stop(interrupted.id)
    const decline=start()
    const pn=begin(decline)
    const cardNo=await waitPlan(decline,pn)
    h.respondParallel(cardNo.requestId,0)
    await pn
    const rejectedTool=await sameJob(decline,'Retry using a different tool',second.name)
    c.check('Decline cannot be bypassed through ordinary assignment on the same turn',!h.tasksOf(decline.id).length,rejectedTool)
    await h.stop(decline.id)
    const ch=start()
    const ct=tool(ch)!
    c.check('Only enabled in the attended team',!!ct && !h['toolsFor'](h['session'](ch,second)).some(t=>t.name===ct.name))
    c.check('Refuse a program-supplied account', (await begin(ch,{...payload,account:'more'})).startsWith('No parallel'))
    c.check('Refuse duplicate criteria before presentation', (await begin(ch,{...payload,jobs:[fixtures[0],{...fixtures[1],check:fixtures[0].check}]})).includes('same check'))
    c.check('Refuse duplicate briefs', (await begin(ch,{...payload,jobs:[fixtures[0],{...fixtures[1],brief:fixtures[0].brief}]})).includes('distinct brief'))
    slots=2
    c.check('Reserve the lead and reject an insufficient computer ceiling',(await begin(ch)).includes('limits leave room'))
    slots=6
    const f=fixtures[0],m=fixtures[1]
    c.check('A chain does not justify another worker',(await begin(ch,{...payload,jobs:[f,{...m,after:['dates']}]})).includes('Only one'))
    c.check('A common file does not justify another worker',(await begin(ch,{...payload,jobs:[f,{...m,writes:f.writes}]})).includes('Only one'))
    put(root,'dates.txt','outside')
    c.check('Dirty base refused',(await begin(ch)).includes('local changes'))
    put(root,'dates.txt','clean')
    const firstPlan=begin(ch)
    const q=await waitPlan(ch,firstPlan)
    const proposed=q.parallel!
    c.check('Only necessary roots are offered, join is waiting', proposed.first.join(',')==='dates,money' && proposed.jobs.length===3)
    c.check('Two distinct idle accounts include the signed-in Gemini model',new Set(proposed.owners.map(o=>o.base)).size===2 && proposed.owners.some(o=>o.base===gem.id))
    c.check('Unknown allowances disclosed before proceeding',proposed.owners.some(o=>o.unknown) && proposed.held.some(o=>o.name===lead.name))
    c.check('A proposal consumes no worker and cannot race another proposal',!work().length && (await begin(ch)).includes('already a proposal'))
    h.respondQuestion(q.requestId,{[q.questions[0].question]:'Approved 2'})
    c.check('Generic answers cannot approve',pending(ch)===q)
    h.respondParallel(q.requestId,0)
    c.check('Declining spends no starts and a double-click cannot be used', (await firstPlan).includes('No group') && !h.respondParallel(q.requestId,2) && !work().length)
    const cancelled=begin(ch)
    const qc=await waitPlan(ch,cancelled)
    await h.stop(ch.id)
    c.check('Stop cancels approval and blocks late delivery',!h.respondParallel(qc.requestId,1) && !!(await cancelled) && work().length===0)
    const b=start()
    const changed=begin(b)
    const qm=await waitPlan(b,changed)
    slots=2
    h.respondParallel(qm.requestId,2)
    c.check('Recheck machine capacity at approval', (await changed).includes('limits leave room') && !work().length)
    slots=6
    const moved=begin(b)
    const q2=await waitPlan(b,moved)
    put(root,'schema.txt','new source')
    commit(root)
    h.respondParallel(q2.requestId,2)
    c.check('Changing branches or the committed source invalidates the review',(await moved).includes('project moved') && !work().length)
    c.check('Original approved commit really did change',base!==git(root,'rev-parse','HEAD'))
    const refused=begin(b)
    const q3=await waitPlan(b,refused)
    const save=h['saveHandoff'].bind(h)
    h['saveHandoff']=()=>false
    h.respondParallel(q3.requestId,2)
    const refusedReply=await refused
    h['saveHandoff']=save
    c.check('A failed group write starts nobody and leaves no assignment',refusedReply.includes('Cannot save') && !work().length && !h.tasksOf(b.id).length,refusedReply)
    c.check('No unused unmodified checkouts remain',git(root,'worktree','list','--porcelain').split('worktree ').length===2)
    const launched=begin(b)
    const q4=await waitPlan(b,launched)
    c.check('Only the first local decision can consume a preview',h.respondParallel(q4.requestId,2) && !h.respondParallel(q4.requestId,2))
    const message=await launched
    c.check('A single protected group was accepted',message.startsWith('Accepted') && message.includes('report'),message)
    await c.until('two local workers',()=>work().length===2,5000)
    const tasks=h.tasksOf(b.id)
    c.check('Two protected handoffs, never the dependent one',tasks.length===2 && tasks.every(t=>t.status==='running' && t.handoff?.attempt===1 && t.parallel))
    c.same('Each assigned worker has a different directory',new Set(work().map(r=>r.o.cwd)).size,2)
    for(const t of tasks) {
      const w=work().find(r=>r.o.account.id===t.to)!
      c.check(t.id+' uses the previewed branch and account without additional workers or directories',
        w.o.cwd===t.worktree?.path && w.o.cwd!==root && git(w.o.cwd,'branch','--show-current')===t.worktree!.branch &&
        !w.o.tools.length && !w.o.extraDirs?.length && w.o.account.spawned?.base===t.parallel!.owner && w.o.model===t.model)
      c.check(t.id+' can never be moved automatically',!h['rehome'](b,w.o.account))
      c.check(t.id+' check and ownership reach the worker without automatically attached files',
        w.input.text.includes(t.parallel!.check) && !w.input.images?.length)
    }
    c.check('Held files and repeated identities refuse reuse',throws(()=>claimsOpen(tasks,fixtures,tasks[0].parallel!.repo,'new')) &&
      throws(()=>claimsOpen(tasks,fixtures,tasks[0].parallel!.repo,tasks[0].parallel!.batch)))
    const [one,two]=tasks
    const wt=one.worktree!
    put(wt.path,'dates.txt','midnight fixed')
    put(wt.path,'extra.txt','outside')
    commit(wt.path)
    const finish=(t:Task)=>work().find(r=>r.o.account.id===t.to)!.o.host.emit({type:'turn-end',status:'done',resultText:'Ready for inspection.',durationMs:100})
    finish(one)
    await c.until('one result',()=>one.status==='done')
    const rejected=await inspectParallel(one)
    c.check('Unclaimed file blocks merge even after the worker reports success',!rejected.stamp && rejected.reason?.includes('extra.txt'),rejected.reason)
    git(wt.path,'rm','--quiet','extra.txt')
    git(wt.path,'commit','-qm','Stay within assigned files')
    const history=await inspectParallel(one)
    c.check('An earlier extra file that disappeared is still caught in branch history',!history.stamp && history.reason?.includes('extra.txt'),history.reason)
    // Model a clean replacement commit on this disposable test branch only.
    git(wt.path,'reset','--soft',wt.baseSha)
    commit(wt.path)
    put(wt.path,'extra.txt','new uncommitted change')
    c.check('An uncommitted addition prevents a scope receipt',!(await inspectParallel(one)).stamp)
    fs.unlinkSync(path.join(wt.path,'extra.txt'))
    put(root,'schema.txt','changed underneath branch')
    commit(root)
    c.check('The branch cannot merge against a changed input',!!(await inspectParallel(one)).reason?.includes('original branch'))
    put(root,'schema.txt','new source')
    commit(root)
    const startedReview=performance.now()
    const p=await h.worktreeReview(b.id,one.id)
    c.check('Opening a small review is bounded',performance.now()-startedReview<10000,Math.round(performance.now()-startedReview)+' ms')
    c.check('A reviewed commit gets a stamp only after checking its whole diff',!!p?.parallel?.stamp,p?.parallel?.reason)
    c.check('A merge with no receipt is refused',!(await h.worktreeMerge(b.id,one.id)).ok)
    put(wt.path,'dates.txt','another correction')
    commit(wt.path)
    const pinned=await h.worktreeDiff(b.id,one.id,'dates.txt',p?.parallel?.stamp)
    c.check('Loading a diff after a branch moves cannot show an unreviewed version',!pinned || (pinned.includes('midnight fixed') && !pinned.includes('another correction')),pinned)
    c.check('A stale review cannot authorize new changes',!(await h.worktreeMerge(b.id,one.id,p?.parallel?.stamp)).ok)
    const ready = await h.worktreeReview(b.id,one.id)
    const preParents = [git(root,'rev-parse','HEAD'),git(wt.path,'rev-parse','HEAD')]
    const candidate=ready?.parallel
    c.check('Review captures the candidate tree and both commit identities',!!candidate?.tree && candidate.base===preParents[0] && candidate.tip===preParents[1])
    let beforeWrite=''
    h['saveHandoff']=(file,rows,changes)=>{
      beforeWrite=git(root,'rev-parse','HEAD')
      if(beforeWrite===preParents[0]) return false
      return save(file,rows,changes)
    }
    const refusedWrite=await h.worktreeMerge(b.id,one.id,candidate?.stamp)
    h['saveHandoff']=save
    c.check('A storage refusal before merge has zero effects in Git',!refusedWrite.ok && beforeWrite===preParents[0] && git(root,'rev-parse','HEAD')===preParents[0])
    const merged = refusedWrite.ok ? refusedWrite : await h.worktreeMerge(b.id,one.id,ready?.parallel?.stamp)
    c.check('The exact tree shown in the review enters the two-parent merge',git(root,'rev-parse','HEAD^{tree}')===candidate?.tree)
    c.check('Review produced a two-parent merge with the right branch',merged.ok && git(root,'rev-list','--parents','-1','HEAD').split(' ').slice(1).join('/') === preParents.join('/') &&
      git(root,'rev-parse','HEAD:dates.txt')===git(root,'rev-parse','HEAD^2:dates.txt'))
    c.check('Only the newly reviewed commit enters the project',merged.ok && fs.readFileSync(path.join(root,'dates.txt'),'utf8').trim()==='another correction' && !fs.existsSync(path.join(root,'extra.txt')),merged.error)
    c.check('No second merge after a stale click',!(await h.worktreeMerge(b.id,one.id,ready?.parallel?.stamp)).ok)
    const checkout=two.worktree!.path
    git(checkout,'mv','draft.txt','money-new.txt')
    commit(checkout)
    finish(two)
    await c.until('two results',()=>two.status==='done')
    c.check('An out-of-scope rename is detected',!!(await inspectParallel(two)).reason?.includes('Outside'))
    c.check('Neither reports nor a merge issued the successor',tasks.length===2 && work().length===2)
    await h.stop(b.id)
    c.check('No changes leaked from the sibling',fs.existsSync(path.join(root,'draft.txt')) && !fs.existsSync(path.join(root,'money-new.txt')))
    const otherTurn=start()
    const oneJob={requestKey:'next-only',jobs:[{...f,id:'us',title:'Regional date',brief:'Use US local time for sales.',check:'All local calendar boundaries hold',writes:['holiday.txt']},
      {...m,id:'eu',title:'Euro conversion',brief:'Include EUR fees.',check:'Include fractional cents in display test',writes:['fees.txt']}]}
    const narrow=begin(otherTurn,oneJob)
    const narrowQuestion=await waitPlan(otherTurn,narrow)
    h.respondParallel(narrowQuestion.requestId,1)
    const narrowResult=await narrow
    const oneTask=h.tasksOf(otherTurn.id)
    c.check('Narrow approval starts only the first displayed account',oneTask.length===1 && work().length===3 && oneTask[0]?.parallel?.job==='us',narrowResult)
    const alone=oneTask[0]!
    const lost=work().find(a=>a.o.account.id===alone.to)!
    const id=lost.o.account.id
    lost.o.host.emit({type:'exit',error:'Worker exited unexpectedly'})
    await c.until('unknown outcome visible',()=>alone.status!=='running')
    c.check('Dead worker stays with original owner with no automatic replay',alone.status==='interrupted' && alone.to===id && alone.handoff?.attempt===1 && work().length===3,alone.status)
    const stored = new HandoffStore().read(path.join(dataDir,'chats',otherTurn.id,'tasks.json'),otherTurn.id)
    c.check('A new reader finds one uncertain operation, the same checkout, owner and attempt',stored.length===1 && stored[0].status==='interrupted' && stored[0].to===id && stored[0].worktree?.path===alone.worktree?.path && stored[0].handoff?.attempt===1)
    const nextAssignment=h['assign'](otherTurn,lead,{to:lost.o.account.name,title:'Elsewhere',brief:'Write the other change in another folder.',worktree:false})
    c.check('A reserved guest cannot be assigned another unrelated task',oneTask.length===1 && work().length===3,nextAssignment)
    await h.stop(otherTurn.id)

    const old=alone.worktree!
    const scratch=path.join(old.path,'review.tmp')
    fs.appendFileSync(path.join(root,'.git','info','exclude'),'\nreview.tmp\nholiday.txt\n')
    put(old.path,'review.tmp','preserve me')
    alone.finishedAt=1
    await h.copies.look()
    c.check('Aged interrupted ownership never enters automatic cleanup',h.copies.view().copies.some(x=>x.path===old.path && x.verdict==='keep') && !h.copies.offer()?.count,
      JSON.stringify(h.copies.view().copies.map(x=>[path.basename(x.path),x.verdict,x.code])))
    const repeated=()=>h.onTurnStart(owner(b),{kind:'team',taskId:two.id,text:'Late queue event'})
    c.check('A late start for the wrong worker cannot reopen a finished review',repeated()===false && two.status==='done')
    // Exercise a dirty and a clean close on two throwaway checkouts.
    const records=work().length
    const pathBefore=two.worktree!.path
    two.worktree!.path=root
    const switched=await h.worktreeChanges(b.id,two.id,'Keep the correction in its own folder.')
    two.worktree!.path=pathBefore
    c.check('No rework in a replaced checkout',!switched.ok && work().length===records,switched.error)
    if (work().length>records) await h.stop(b.id)
    const closed = await h.worktreeDiscard(otherTurn.id,alone.id)
    const closedAgain = await h.worktreeDiscard(otherTurn.id,alone.id)
    c.check('Set aside preserves the interrupted branch and local edits, even on double click',closed.ok && closedAgain.ok &&
      fs.existsSync(scratch) && old.state.toString()==='kept' && !otherTurn.recovery?.tasks.includes(alone.id))
    const kept=new HandoffStore().read(path.join(dataDir,'chats',otherTurn.id,'tasks.json'),otherTurn.id)[0]
    c.check('Restart cannot replay work the person set aside',!!kept.recoveryDismissed && kept.worktree?.state.toString()==='kept')
    // A botched attempt to stage work must not throw away ignored files either.
    // Like production admission, resolve the existing parent before handing Git the checkout root.
    // A macOS temporary path can start with /var while the linked checkout lives under /private/var.
    const fixtureRoot=path.join(fs.realpathSync.native(dataDir),'checkout')
    const abandoned=await createWorktree({cwd:root,root:fixtureRoot,taskId:'left',title:'Unused stage'})
    put(abandoned.path,'review.tmp','outside Git')
    const removed=await tidyStage(abandoned,abandoned.baseSha)
    c.check('Automatic tidy respects ignored files',!removed && fs.existsSync(path.join(abandoned.path,'review.tmp')))
    // Simulate a worker preparing a new file the person later creates locally.
    const conflict=await createWorktree({cwd:root,root:fixtureRoot,taskId:'late',title:'Fresh date'})
    put(conflict.path,'holiday.txt','incoming calculation')
    git(conflict.path,'add','-f','holiday.txt')
    git(conflict.path,'commit','-qm','Add holiday calculation')
    const manual:Task={...alone,status:'done',worktree:conflict}
    const pre=await inspectParallel(manual)
    c.check('Without a conflicting local file a new path can be approved',!!pre.stamp,pre.reason)
    put(root,'holiday.txt','private calculation')
    const post=await inspectParallel(manual)
    c.check('A late ignored output prevents overwriting an existing local file',!post.stamp && fs.readFileSync(path.join(root,'holiday.txt'),'utf8').trim()==='private calculation')

    // Fresh sibling project and a different order of decisions after the first repair.
    const other=path.join(dataDir,'yearly')
    fs.mkdirSync(path.join(other,'core','Zone'),{recursive:true})
    git(other,'init','-qb','yearly')
    git(other,'config','--local','core.autocrlf','false')
    put(other,'core/Zone/tax.md','rates')
    put(other,'core/Zone/hours.md','local')
    commit(other)
    const tryAgain=start(other)
    const neighbors={requestKey:'other-year',jobs:[
      {...f,id:'day',reads:['core/Zone/hours.md'],writes:['core/Zone/day.md']},
      {...m,id:'vat',reads:['core/Zone/tax.md'],writes:['core/Zone/vat.md']},
    ]}
    const skipped={...neighbors,jobs:[neighbors.jobs[0],{...neighbors.jobs[1],writes:['core/zone/vat.md']}]}
    const attempt=begin(tryAgain,skipped)
    let closedEarly=false
    const got=await Promise.race([attempt.then(t=>{closedEarly=true;return t}),c.until('wrong case',()=>closedEarly || !!pending(tryAgain),7000).then(()=>null)])
    if (!got && pending(tryAgain)) h.respondParallel(pending(tryAgain)!.requestId,0)
    await attempt
    c.check('A case change halfway through an output directory cannot be candidate',!!got && !pending(tryAgain),got || 'A review was offered')
    const secondPair=begin(tryAgain,neighbors)
    h.respondParallel((await waitPlan(tryAgain,secondPair)).requestId,2)
    const sent=await secondPair
    const last=h.tasksOf(tryAgain.id)
    if(last.length!==2)throw Error(sent)
    const unfinished=last[0]
    const completed=last[1]
    const latest=(t:Task)=>work().filter(u=>u.o.account.id===t.to).at(-1)!
    const done=(t:Task)=>latest(t).o.host.emit({type:'turn-end',status:'done',resultText:'Test work available for inspection.',durationMs:1})
    const directory=completed.worktree!.path
    put(directory,'core/Zone/vat.md','first')
    commit(directory)
    done(completed)
    await c.until('finished sibling',()=>completed.status==='done')
    const startedBefore=work().length
    const previous=await h.worktreeReview(tryAgain.id,completed.id)
    const change=await h.worktreeChanges(tryAgain.id,completed.id,'Check zero-rated goods too.')
    await c.until('changes dispatched',()=>work().length>startedBefore)
    c.check('Approved rework keeps its checkout and exact owner',change.ok && work().length===startedBefore+1 &&
      latest(completed).o.cwd===directory && latest(completed).input.text.includes('zero-rated') && completed.handoff?.attempt===2,change.error)
    c.check('No second assignment or close during rework',!(await h.worktreeChanges(tryAgain.id,completed.id,'Again')).ok &&
      !(await h.worktreeDiscard(tryAgain.id,completed.id)).ok && !(await h.worktreeMerge(tryAgain.id,completed.id,previous?.parallel?.stamp)).ok)
    put(directory,'core/Zone/vat.md','second')
    commit(directory)
    done(completed)
    await c.until('changes finished',()=>completed.status==='done')
    put(other,'core/Zone/vat.md','local text')
    c.check('Untracked local change blocks a reviewed update',!(await inspectParallel(completed)).stamp)
    fs.unlinkSync(path.join(other,'core/Zone/vat.md'))
    const reviewed=await h.worktreeReview(tryAgain.id,completed.id)
    c.check('Fresh sibling can be reviewed after the collision clears',!!reviewed?.parallel?.stamp,reviewed?.parallel?.reason)
    let refusedClose=false
    h['saveHandoff']=(file,rows,changes)=>{
      if(completed.worktree?.state==='merged' && !refusedClose) {refusedClose=true;return false}
      return save(file,rows,changes)
    }
    const merge=h.worktreeMerge(tryAgain.id,completed.id,reviewed?.parallel?.stamp)
    const racing=await Promise.all([h.worktreeChanges(tryAgain.id,completed.id,'One more.'),h.worktreeDiscard(tryAgain.id,completed.id),
      h.worktreeMerge(tryAgain.id,completed.id,reviewed?.parallel?.stamp)])
    latest(unfinished).o.host.emit({type:'exit',error:'Disconnected during review'})
    const firstTry=await merge
    h['saveHandoff']=save
    const file=path.join(dataDir,'chats',tryAgain.id,'tasks.json')
    const pendingResult=new HandoffStore().read(file,tryAgain.id).find(t=>t.id===completed.id)
    const afterGit=git(other,'rev-parse','HEAD')
    c.check('A stopped acknowledgement leaves a recoverable intent on disk',refusedClose && !firstTry.ok && pendingResult?.worktree?.state==='active' && !!pendingResult.worktree.accepting)
    const restored=await h.worktreeReview(tryAgain.id,completed.id)
    c.check('Reopening proves the specific merge is already in Git',restored?.parallel?.found===afterGit && !!restored.parallel.stamp && restored.parallel.stamp!==reviewed?.parallel?.stamp)
    c.check('Old merge click can never decide a recovery',!(await h.worktreeMerge(tryAgain.id,completed.id,reviewed?.parallel?.stamp)).ok)
    const accepted=await h.worktreeMerge(tryAgain.id,completed.id,restored?.parallel?.stamp)
    c.check('Acknowledgement records the existing commit without another merge',accepted.ok && afterGit===git(other,'rev-parse','HEAD') && new HandoffStore().read(file,tryAgain.id).find(t=>t.id===completed.id)?.worktree?.mergeSha===afterGit)
    c.check('Only the reviewed sibling enters Git when three other actions race it',accepted.ok && racing.every(r=>!r.ok) &&
      fs.readFileSync(path.join(other,'core/Zone/vat.md'),'utf8').trim()==='second' && !fs.existsSync(path.join(other,'core/Zone/day.md')),accepted.error)
    await c.until('interrupted sibling',()=>unfinished.status==='interrupted')
    const keep=await h.worktreeDiscard(tryAgain.id,unfinished.id)
    c.check('Interrupted sibling can be set aside without losing the merged result',keep.ok &&
      unfinished.worktree?.state.toString()==='kept' && completed.worktree?.state==='merged' && work().length===startedBefore+1)
    await h.stop(tryAgain.id)

    // Check fresh parent names with and without an entry in the existing tree.
    let why=''
    const proposalFor=async (a:string,b:string) => {
      try {
        await baseline(other,path.join(dataDir,'checkout'),neighbors.jobs.map((j,i)=>({...j,reads:[],writes:[i===0?a:b]})))
        return true
      } catch (e) {why=(e as Error).message;return false}
    }
    c.check('Never invent two spellings of a new directory',
      !await proposalFor('fresh/Capital/notes/q1','fresh/capital/notes/q2'))
    c.check('New files under one consistent new directory remain valid',
      await proposalFor('fresh/Capital/notes/q1','fresh/Capital/notes/q2'),why)
    c.check('The tree itself supplies the case even for a previously unread input',
      !await proposalFor('CORE/Zone/tuesday.md','summary/tuesday.md'))
  } finally { await h.dispose() }
}

const check:Checks=async c=>{ await graphCases(c); await integration(c) }
export default check
