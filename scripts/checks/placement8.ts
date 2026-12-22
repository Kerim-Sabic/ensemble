import { placement, type Seat } from '../../src/main/placement'
import type { Checks } from './ctx'
import type { Task } from '../../src/shared/types'

/** Check the same allocator as Settings and the live Hub, in a scripted profile only. */
const checkPlacement: Checks = async c => {
  const seat = (id: string): Seat => ({
    account: { provider: id === 'G' ? 'gemini' : 'claude', id, enabled: true }, allowed: true, ready: true, lead: false,
    supply: 'ok', stale: false, metered: id !== 'G', occupied: false, last: 0, compatible: true
  })
  let pairs = 0, wrong = 0, reserved = 0
  for (let bits = 0; bits < 256; bits++) {
    const a = seat('C'), b = seat('G')
    a.occupied = !!(bits & 1)
    b.occupied = !!(bits & 2)
    a.ready = !(bits & 4)
    b.ready = !(bits & 8)
    b.allowed = !(bits & 16)
    a.supply = (bits & 32) ? 'low' : 'ok'
    b.compatible = !(bits & 64)
    a.lead = !!(bits & 128)
    for (const order of [[a,b],[b,a]]) {
      const candidate = placement(order, true).next
      const ok = [!(bits & (1 | 4 | 32 | 128)), !(bits & (2 | 8 | 16 | 64))]
      if (candidate ? !ok[candidate === 'C' ? 0 : 1] : ok.some(Boolean)) wrong++
      if (placement(order,false).next) reserved++
      pairs++
    }
  }
  c.same('No ineligible or missed placement across ' + pairs + ' eligibility cases', wrong, 0)
  c.same('The computer reserve always wins', reserved, 0)
  c.same('An old reading is never evidence of room', placement([{ ...seat('C'), stale: true }], true).next, undefined)
  c.same('A disabled sign-in gets no work', placement([{...seat('C'), account:{id:'c',provider:'claude',enabled:false}}],true).next,undefined)
  c.same('Operator does not receive automatic work', placement([{...seat('C'), account:{id:'o',provider:'operator',enabled:true}}],true).next,undefined)
  c.same('A full sign-in gets no work', placement([{...seat('G'),supply:'out'}], true).next,undefined)
  c.same('Tie rotates even when the next sign-in has no usage meter', placement([{...seat('C'),last:1},seat('G')],true).next,'G')

  const { hub:h } = await c.freshHub('placement8')
  try {
    const team = h.accounts.accounts
    const lead = team.find(a => a.provider === 'chatgpt')!
    const other = team.find(a => a.provider === 'claude')!
    const g = team.find(a => a.provider === 'gemini') || h.accounts.add({ provider:'gemini', name:'Gemini' })
    h.accounts.login(g.id)
    await h.accounts.refresh(g.id)
    for (const a of h.accounts.accounts) {
      if (![lead.id,other.id,g.id].includes(a.id)) a.enabled=false
      h.accounts.usage.delete(a.id)
    }
    const chat = () => {
      const ch=h.createChat({cwd:c.work,title:'Who is free?'})
      ch.leadId=lead.id
      h.setChatWorktrees(ch.id,false)
      return ch
    }
    const here=chat(), there=chat()
    const status = h.accounts.statuses.get(g.id)!
    const state = () => h.previewPlacement(here.id)
    c.check('Signed-in Gemini available in demo',h.accounts.isReady(g.id))
    c.check('Idle account choice remains opt in',!h.settings.idleAccounts)
    c.same('A nonexistent chat reveals nothing',h.previewPlacement('missing'),null)
    const baseSize=h['sessions'].size
    const before=JSON.stringify(state())
    c.same('Preview is stable',JSON.stringify(state()),before)
    c.same('Preview opens no sessions',h['sessions'].size,baseSize)
    c.check('No automatic choice can use the lead',!state()?.rows.find(a=>a.id===lead.id)?.open)
    c.check('Expose an unknown allowance, never a made-up balance',state()?.rows.find(a=>a.id===g.id)?.reason.includes('unknown'))
    // An accepted task waiting for another dependency holds a sign-in across chats.
    const job: Task={id:'t1',to:other.id,from:lead.id,status:'queued',title:'Prepare',brief:'Check a dependency.',createdAt:Date.now(),chatId:there.id}
    h.tasksOf(there.id).push(job)
    c.same('A waiting task in another chat reserves its own account',state()?.next,g.id)
    h.updateSettings({ idleAccounts:true })
    c.same('A balance reminder cannot force a named provider',h.spareFor(here,lead),null)
    const named=()=>h['idleAccount'](here,'gemini-flash-demo')?.id
    c.same('Named Gemini model works',named(),g.id)
    c.same('A Claude model cannot move to Gemini',h['idleAccount'](here,'sonnet'),undefined)
    h.accounts.statuses.set(g.id,{...status,state:'signed-out'})
    c.same('Signed out blocks real automatic placement',state()?.next,undefined)
    h.accounts.statuses.set(g.id,status)
    here.watchId='fixture'
    c.same('No Gemini on unattended tasks',state()?.next,undefined)
    delete here.watchId
    h.accounts.usage.set(g.id,{accountId:g.id,updatedAt:Date.now(),session:{utilization:1,resetsAt:Date.now()+60000}})
    c.same('A hard allowance limit applies even to a named model',named(),undefined)
    h.accounts.usage.delete(g.id)
    const machine=h.machine
    h.machine={...machine,free:()=>0}
    c.same('Low memory blocks an otherwise eligible automatic choice',state()?.next,undefined)
    h.machine=machine
    const spawn=(name:string)=>h['spawn'](here,lead,{name,role:'Check one isolated result'})
    const answer=spawn('Reader')
    const reader=here.agents?.find(x=>x.name==='Reader')
    c.check('New agent on idle signed-in Gemini despite a busy Claude',reader?.provider==='gemini',answer)
    c.same('A just-started agent holds its sign-in for the brief',state()?.next,undefined)
    c.check('No second automatic commitment to the same sign-in',spawn('Other').includes('No free sign-in') && here.agents?.length===1)
    c.check('The first minute reservation also applies in another chat',!h.previewPlacement(there.id)?.next)
    job.status='done'
    c.same('Releasing the older task makes the account available',state()?.next,other.id)
    const first=state()?.next
    const ack=h['assign'](here,lead,{to:'auto',title:'Count',brief:'Count the results for this test.'})
    c.check('Lead assignment uses the previewed free account',h.tasksOf(here.id).at(-1)?.to===first,ack)
    await h.stop(here.id)
    c.check('Stop all immediately clears the reservation in other chats',h.previewPlacement(there.id)?.rows.find(a=>a.id===g.id)?.open)
    // Never infer acceptance from a previous anonymous agent. Explicit choices still work.
    const chosen=h['spawn'](there,lead,{account:g.name,name:'Specific',role:'Check the requested behavior'})
    c.check('Explicit sign-in is honored',there.agents?.some(a=>a.name==='Specific' && a.spawned?.base===g.id),chosen)
    await h.stop(there.id)
    h.updateSettings({idleAccounts:false})
    const legacy=chat()
    h['spawn'](legacy,lead,{name:'Usual',role:'Review the usual plan'})
    c.same('Turning off restores the original Claude-first choice',legacy.agents?.[0]?.provider,'claude')
    await h.stop(legacy.id)

    // Paired regression fixture. Vary the lead, the other occupied account and
    // the order in which the three providers appear. All turns are scripted.
    const trio = [lead,other,g]
    const collisions = [0,0], taken = [0,0], google = [0,0]
    for (const a of trio) for (const b of trio.filter(x => x !== a)) {
      const free=trio.find(x=>x!==a && x!==b)!
      for (const reverse of [false,true]) {
        if (reverse) team.reverse()
        try {
          for (const policy of [0,1]) {
            const item=chat()
            item.leadId=a.id
            h.updateSettings({idleAccounts:!!policy})
            for (const worker of [a,b]) h.send({chatId:item.id,to:worker.id,text:'Summarize a test failure.'})
            if (![a,b].every(x=>h['session'](item,x).busy)) throw Error('Fixture did not occupy both sign-ins')
            const msg=h['spawn'](item,a,{name:'Second',role:'Verify another result'})
            const base=item.agents?.[0]?.spawned?.base
            if (!base) throw Error('Missing scripted helper: '+msg)
            if (base!==free.id) collisions[policy]++
            if (base===g.id) google[policy]++
            taken[policy]++
            await h.stop(item.id)
          }
        } finally { if (reverse) team.reverse() }
      }
    }
    c.check('Paired demo covers 12 sign-in layouts per policy',taken.every(v=>v===12))
    c.same('Default routes eight spawns to an already occupied sign-in despite a free one',collisions[0],8)
    c.same('Opt-in routes all 12 spawns to the free sign-in',collisions[1],0)
    c.same('Four of the 12 layouts have Gemini free and all four use it',google[1],4)
    c.same('No default spawn in the paired layouts used Gemini',google[0],0)
  } finally { await h.dispose() }
}
export default checkPlacement
