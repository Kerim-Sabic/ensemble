import { activeRuns, canRefreshActivity, compareActivity, QUIET_MS, runActivity, runClock, sinceEvent } from '../../src/shared/run-activity'
import type { AgentState } from '../../src/shared/types'
import { CodexRuntime } from '../../src/main/providers/codex'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import type { RuntimeEvent, RuntimeOptions } from '../../src/main/providers/types'
import type { Ctx } from './ctx'

export default async function live64(c: Ctx) {
  const { check, same } = c
  const initial: AgentState = { chatId:'a', accountId:'main', queued:0, phase:'starting', turnStartedAt:1000, runId:'first' }
  const event: AgentState = { ...initial, phase:'thinking', activity:'Thinking', lastSignalAt:2000, signalKind:'thinking' }
  const pending: AgentState = { ...event, phase:'waiting', accountId:'q', pendingItemId:'row' }
  const after = 2000 + QUIET_MS
  same('No progress invented on startup',runActivity(initial,2000).summary,'Waiting for first update')
  same('No first signal for a full minute',runActivity(initial,61000).summary,'No update for 1m 0s')
  same('A quiet interval before the boundary is normal',runActivity(event,after-1).quiet,false)
  same('Silence is timed from evidence, not the start',runActivity(event,after).summary,'No update for 1m 0s')
  same('A new signal clears silence',runActivity({...event,lastSignalAt:after},after).summary,'Updated just now')
  same('A pending question takes precedence',runActivity(pending,after).summary,'Needs you')
  same('A long pause for approval is excluded after answering',runActivity({...event,resumedAt:after},after).summary,'Waiting for a reply')
  same('Answering cannot fake provider activity',runActivity({...event,resumedAt:after},after).detail,'Reasoning update · 1m 0s ago')
  const pulse = runActivity({...event,phase:'tool',toolHeartbeatAt:after-5000},after)
  check('Tool heartbeat and last output keep separate ages',pulse.quiet && pulse.toolAlive && pulse.summary==='Tool checked in 5s ago' && pulse.age==='1m 0s ago')
  check('A stale tool heartbeat ages out',!runActivity({...event,toolHeartbeatAt:after},after+QUIET_MS).toolAlive)
  same('Timers keep seconds past an hour and clamp clock corrections',[runClock(3765000),runClock(61000),runClock(-3000),sinceEvent(7210000)],['1:02:45','01:01','00:00','2h 0m'])
  same('Earlier turn activity ignored',runActivity({...initial,lastSignalAt:500,signalKind:'writing'},1002).detail,'No update received yet')
  const everyone = { m:event, q:pending, i:{...initial,phase:'idle' as const}, o:{...event,accountId:'other'}, e:{...event,phase:'error' as const} }
  same('Questions first, selected agent second, idle and failed hidden',activeRuns(everyone,'other').map(s=>s.accountId),['q','other','main'])
  same('An open run check cannot be borrowed from another turn or account',
    [compareActivity(initial,null),compareActivity(initial,event),compareActivity(initial,{...initial,runId:'other'}),compareActivity(initial,pending)],
    ['ended','open','changed','changed'])

  const { hub } = await c.freshHub('live64')
  try {
    const a = hub.accounts.accounts.find(a=>a.provider==='chatgpt')!
    const account = hub.updateAccount(a.id,{model:'gpt-6.3-astra',effort:'persistent'})
    const chat = hub.createChat({cwd:c.work})
    await hub.setChatLead(chat.id,a.id)
    const s = hub['session'](chat,account)
    const runtime = hub.buildRuntime(s)
    const o = (runtime as unknown as {o: RuntimeOptions}).o
    runtime.dispose()
    const stream: RuntimeEvent[] = []
    const host = { ...o.host, emit: (ev:RuntimeEvent) => { stream.push(ev) } }
    const codex = new CodexRuntime({ ...o, executable:'nonexistent-demo-only', configDir:c.work, host })
    codex['thread'] = {runStreamed: async () => ({events:[
      {type:'turn.started'},
      {type:'item.started',item:{id:'r',type:'reasoning',text:'private intermediate fragment'}},
      {type:'item.updated',item:{id:'r',type:'reasoning',text:'private intermediate fragment'}},
      {type:'item.completed',item:{id:'r',type:'reasoning',text:'Brief explanation'}},
      {type:'item.started',item:{id:'t',type:'agent_message',text:'private intermediate fragment'}},
      {type:'item.completed',item:{id:'t',type:'agent_message',text:'Ready'}},
      {type:'turn.completed',usage:{input_tokens:1,output_tokens:1}},
    ]})} as unknown as CodexRuntime['thread']
    await codex['run']({text:'Offline signal test',origin:{kind:'human'}})
    codex.dispose()
    same('Astra turn and in-progress items reach the host',stream.filter(e=>e.type==='progress').map(e=>e.kind),['accepted','thinking','thinking','writing'])
    check('Astra fragments are discarded and final text occurs once', !JSON.stringify(stream).includes('private intermediate') && stream.filter(e=>e.type==='text-end').length===1)
    stream.length=0
    const claude = Object.create(ClaudeRuntime.prototype) as {onMessage(m:unknown):void} & Record<string,unknown>
    Object.assign(claude,{o:{host},inTurn:true,blocks:new Map(),writing:new Map(),helpers:new Map(),starters:new Map(),jobs:[],steered:new Map(),seenTools:new Set()})
    const think = {type:'system',subtype:'thinking_tokens',estimated_tokens_delta:12}
    claude.onMessage({type:'stream_event',parent_tool_use_id:null,event:{type:'message_start'}})
    claude.onMessage(think)
    claude.onMessage({...think,estimated_tokens_delta:0})
    claude.onMessage({type:'stream_event',event:{type:'content_block_delta',index:1,delta:{type:'input_json_delta',partial_json:'secret'}}})
    claude.onMessage({type:'tool_progress',tool_use_id:'tool'})
    claude.onMessage({type:'system',subtype:'task_progress',tool_use_id:'task',description:'secret'})
    claude.inTurn=false
    claude.onMessage(think)
    claude.onMessage({type:'tool_progress',tool_use_id:'ignored'})
    same('Claude sends activity metadata only for current work, no prompt, count or tool payload',stream,[
      {type:'progress',kind:'accepted'},{type:'progress',kind:'thinking'},{type:'progress',kind:'tool'},
      {type:'tool-heartbeat',id:'tool'},{type:'tool-heartbeat',id:'task'},
    ])

    let sends=0
    hub.buildRuntime = session => {
      session.inform({requestedModel:'gpt-6.3-astra',requestedEffort:'persistent'})
      return {send(){sends++},dispose(){},async interrupt(){},async setPermission(){}}
    }
    const pushed: AgentState[] = []
    const emit = hub.emit.bind(hub)
    hub.emit = ev => {
      if (ev.type==='agent' && ev.state.chatId===chat.id && ev.state.accountId===a.id) pushed.push(ev.state)
      emit(ev)
    }
    const probe = () => hub.checkActivity(chat.id,a.id)
    const refresh = () => hub.checkActivity(chat.id,a.id,true)
    const start = () => s.enqueue({kind:'user',text:'Test run status',origin:{kind:'human'},itemIds:[]})
    const end = () => s.emit({type:'turn-end',status:'done',durationMs:100,resultText:'Ready'})
    const count = hub['sessions'].size
    check('Refresh cannot create a chat or wake a second account',
      !hub.checkActivity('missing',a.id,true) && !hub.checkActivity(chat.id,'missing',true) && count===hub['sessions'].size && !sends)
    check('A lookup cannot create a session',!hub.checkActivity('absent',a.id) && !probe() && count===hub['sessions'].size)
    start()
    const opened = probe()!
    check('An open turn is distinct from a provider signal',opened.runId && opened.turnStartedAt && !opened.lastSignalAt && opened.requestedEffort==='persistent')
    const rows=s.items.length
    s.emit({type:'progress',kind:'accepted'})
    s.emit({type:'progress',kind:'thinking'})
    same('Activity metadata is not added to the transcript',s.items.length,rows)
    const n=pushed.length
    for (let i=0;i<1000;i++) s.emit({type:'progress',kind:'thinking'})
    same('Token bursts do not flood the renderer',pushed.length,n)
    await c.until('coalesced last update',()=>pushed.length>n,4000)
    same('Burst delivers one trailing timestamp',[pushed.length-n,pushed.at(-1)?.lastSignalAt],[1,s.state.lastSignalAt])
    const stamp=s.state.lastSignalAt
    const snapshot=probe()!
    snapshot.lastSignalAt=0
    s.emit({type:'context',used:100,max:200})
    s.note('Waiting for a teammate')
    check('Inspecting the run, context and local notes never reset silence',!!stamp && probe()!.lastSignalAt===stamp && sends===1)
    s.emit({type:'tool-start',id:'one',name:'Read',input:{file_path:'one.ts'}})
    const doing=s.state.activity
    s.emit({type:'tool-start',id:'two',name:'Read',input:{file_path:'two.ts'}})
    s.emit({type:'tool-heartbeat',id:'nonexistent'})
    same('Ignore a heartbeat from another turn',probe()?.toolHeartbeatAt,undefined)
    s.emit({type:'tool-heartbeat',id:'one'})
    check('Known tool check-in reaches local inspector',!!probe()?.toolHeartbeatAt)
    s.emit({type:'tool-end',id:'two',output:'ok',isError:false})
    same('Completing one parallel tool retains the other',[s.state.phase,s.state.activity,s.state.steps],['tool',doing,2])
    const first = s.askQuestion([{question:'Which view?',options:[{label:'One'}]}],new AbortController().signal)
    const next = s.askSignIn('Demo','https://example.invalid/','Read report')
    const q = s.items.find(it=>it.kind==='question')!
    const sign = s.items.find(it=>it.kind==='signin')!
    s.emit({type:'tool-end',id:'one',output:'ok',isError:false})
    s.emit({type:'progress',kind:'writing'})
    same('A stream and another prompt cannot hide the first question',[probe()?.phase,probe()?.pendingItemId,probe()?.toolHeartbeatAt],['waiting',q.id,undefined])
    hub.respondQuestion(q.requestId,null)
    same('Next request replaces the answered one',probe()?.pendingItemId,sign.id)
    const asking=refresh()!
    same('Refresh preserves the current question and does not restart work',[asking.phase,asking.pendingItemId,sends],['waiting',sign.id,1])
    const received = s.state.lastSignalAt
    hub.respondQuestion(sign.requestId,null)
    await Promise.all([first,next])
    same('Latest underlying phase restored, signal unchanged',[s.state.phase,s.state.pendingItemId,s.state.lastSignalAt],['responding',undefined,received])
    s.emit({type:'text-start',id:'t64'})
    s.emit({type:'text-delta',id:'t64',text:'Hello'})
    check('A streaming reply has its own signal',probe()?.signalKind==='writing' && !!s['signalTimer'])
    start()
    same('Queued messages cannot displace the active run',[probe()?.runId,probe()?.queued],[opened.runId,1])
    const nBusy=pushed.length
    same('Refresh preserves the queue and never emits',[refresh()?.runId,refresh()?.queued,sends,pushed.length],[opened.runId,1,1,nBusy])
    end()
    const second = probe()!
    check('Back-to-back runs have separate clocks',second.runId && second.runId!==opened.runId && !second.lastSignalAt && !second.signalKind && !second.resumedAt && !s['signalTimer'])
    same('A late check fails closed',compareActivity(opened,second),'changed')
    check('A stale window can display the authoritative replacement',canRefreshActivity(opened,opened,refresh()))
    const old={...opened,phase:'idle' as const}
    same('A late refresh cannot replace an event or another account',[
      canRefreshActivity(second,opened,old),
      canRefreshActivity({...opened},opened,old),
      canRefreshActivity(asking,opened,old),
      canRefreshActivity(undefined,opened,old),
      canRefreshActivity(opened,opened,null),
      canRefreshActivity(opened,opened,{...old,accountId:'other'}),
      canRefreshActivity(opened,opened,{...old,chatId:'other'}),
    ],Array(7).fill(false))
    s.emit({type:'progress',kind:'accepted'})
    s.emit({type:'progress',kind:'accepted'})
    end()
    s.emit({type:'progress',kind:'thinking'})
    check('Completion clears activity, coalescer and pending state',!probe() && s.state.phase==='idle' && !s.state.turnStartedAt && !s.state.lastSignalAt && !s.state.runId && !s['signalTimer'])
    same('Probing did not add any requests',sends,2)
    const nIdle=pushed.length
    const idle=refresh()!
    check('Reconcile an ended run with its real idle state',idle.phase==='idle' && !idle.runId && canRefreshActivity(second,second,idle))
    same('Refreshing leaves history and provider untouched',[pushed.length,sends],[nIdle,2])
  } finally { await hub.dispose() }
}
