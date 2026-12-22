// A second prompt on the same busy ACP session, over the installed SDK.
// Hold the original call open so that accidentally starting another turn fails.
import { AgentApp, ClientApp, PROTOCOL_VERSION, RequestError, type PromptResponse, type SessionConfigOption } from '@agentclientprotocol/sdk'
import { GeminiRuntime } from '../../src/main/providers/gemini'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'
import type { Checks } from './ctx'
import { AgentSession } from '../../src/main/session'

const input = (text: string, ref?: string): TurnInput => ({ text, origin: {kind:'human'}, ref })
type Response = { text: string; id: string; finish: (reason?: PromptResponse['stopReason']) => void; reject: () => void }
function peer() {
  const seen: Response[] = []
  const log = { connects:0, cancelled:0, sessions:0, resumes:0, attempts:0, levels:[] as string[] }
  let close = () => {}
  const connect = (_exe:string, _cwd:string, app:ClientApp) => {
    log.connects++
    const options: SessionConfigOption[] = [
      { id:'model', name:'Model', type:'select', currentValue:'gemini-demo', options:[{ name:'Gemini Demo',value:'gemini-demo' }] },
      { id:'thought_level', name:'Level', type:'select', currentValue:'High', options:['None','Low','High'].map(value=>({name:value,value})) },
      { id:'mode', name:'Mode', type:'select', currentValue:'default', options:[{name:'Default',value:'default'}] },
    ]
    const sessionId = 'demo-gemini-session'
    const agent = new AgentApp()
      .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, authMethods:[{id:'oauth-personal', name:'Google'}],
        agentCapabilities:{ mcpCapabilities:{http:true}, sessionCapabilities:{resume:{}} } }))
      .onRequest('session/new', () => { log.sessions++; return {sessionId, configOptions:options} })
      .onRequest('session/resume', () => { log.resumes++; return {configOptions:options} })
      .onRequest('session/set_config_option', ({params}) => {
        const choice = options.find(opt => opt.id === params.configId)
        if (!choice || choice.type !== 'select' || typeof params.value !== 'string') throw new Error('Bad selection')
        choice.currentValue = params.value
        log.levels.push(params.value)
        return {configOptions:options}
      })
      .onNotification('session/cancel', () => { log.cancelled++; seen.forEach(p=>p.finish('cancelled')) })
      .onRequest('session/prompt', async ({params,client}) => {
        log.attempts++
        const text = params.prompt.map(b=>b.type==='text'?b.text:'[content]').join('')
        if (text.includes('with partial reply')) await client.notify('session/update', {sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Partial answer'}}})
        return new Promise<PromptResponse>((resolve,reject) => seen.push({
          text, id: params.sessionId, finish: (stopReason='end_turn') => resolve({stopReason}),
          reject: () => reject(new RequestError(-32603,'quota exceeded with private server details'))
        }))
      })
    const connection = app.connect(agent)
    close = () => connection.close(new Error('private wire details'))
    return connection
  }
  return { log, seen, connect, drop:()=>close() }
}

const checkGemini: Checks = async c => {
  const g = peer()
  const events: RuntimeEvent[] = []
  const ends = () => events.filter(e=>e.type==='turn-end')
  const opts: RuntimeOptions = {
    executable:'test-only', account:{...c.lead,provider:'gemini'}, configDir:null, cwd:c.work, permission:'ask',
    model:'gemini-demo', effort:'low', tools:[], connectors:{}, briefing:'Test brief',
    host:{emit:e=>events.push(e), askPermission:async()=>({decision:'deny'}), askQuestion:async()=>null}
  }
  const runtime: AgentRuntime = new GeminiRuntime(opts, g.connect)
  runtime.send(input('Original request'))
  await c.until('busy Gemini prompt',()=>g.seen.length===1)
  const took = runtime.steer?.(input('Add this correction now', 'user-a'))
  c.check('Busy Gemini accepts a human correction',took)
  if (!took) {
    g.seen[0].finish()
    await c.until('control settled',()=>ends().length===1)
    runtime.dispose()
    return
  }
  await c.until('second prompt reached the same session',()=>g.seen.length===2)
  c.same('One program, one session, two requests',[g.log.connects,g.log.sessions,g.log.resumes,g.seen[1].id===g.seen[0].id],[1,1,0,true])
  c.same('No duplicate briefing or machine reference on the wire',g.seen[1].text,'Add this correction now')
  c.same('Gemini keeps exact offered effort spelling',g.log.levels,['Low'])
  c.same('A repeated reference is not reissued',runtime.steer?.(input('duplicate','user-a')),false)
  for (const [kind,extra] of Object.entries({
    image:{images:['not-a-real-file']}, sound:{audio:['not-a-real-file']}, video:{nativeVideoFor:'me'},
    peer:{origin:{kind:'peer',name:'A'}}, missing:{ref:undefined}
  })) c.check('Steering refuses '+kind,!runtime.steer?.({...input('hold this','user-x'),...extra} as TurnInput))
  g.seen[0].finish()
  await new Promise(r=>setTimeout(r,24))
  c.same('The original cannot finish before the correction is resolved',ends().length,0)
  g.seen[1].finish()
  await c.until('first real end',()=>ends().length===1)
  c.same('A successful prompt confirms the matching transcript row',events.filter(e=>e.type==='steered').map(e=>e.ref),['user-a'])
  c.same('One real completion',ends()[0].status,'done')
  runtime.send(input('Another request'))
  await c.until('resumed session',()=>g.seen.length===3)
  c.same('The following turn is a resume', [g.log.connects,g.log.resumes],[2,1])
  c.check('Two follow-ups join the same reply',runtime.steer?.(input('one','user-b')) && runtime.steer?.(input('two','user-c')))
  await c.until('two corrections',()=>g.seen.length===5)
  g.seen[4].finish()
  g.seen[3].reject()
  g.seen[2].finish()
  await c.until('uncertain delivery',()=>ends().length===2)
  c.same('Only the rejected message remains unconfirmed',ends()[1].missed,['user-b'])
  c.same('Out-of-order acknowledgements remain distinct',events.filter(e=>e.type==='steered').map(e=>e.ref),['user-a','user-c'])
  c.check('The failure contains no private details',!JSON.stringify(events).includes('private server details'))
  runtime.send(input('Third'))
  await c.until('third open',()=>g.seen.length===6)
  runtime.steer?.(input('pending','user-d'))
  await c.until('correction in flight',()=>g.seen.length===7)
  await runtime.interrupt()
  await c.until('Gemini stopped',()=>ends().length===3)
  c.same('Stop cancels the original and the correction once', [g.log.cancelled,ends()[2].status,ends()[2].missed],[1,'interrupted',['user-d']])
  c.check('Stop cannot accept more prompts',!runtime.steer?.(input('no','user-e')))
  runtime.send(input('Fourth with partial reply'))
  await c.until('fourth open',()=>g.seen.length===8)
  runtime.steer?.(input('pending','user-f'))
  await c.until('last correction in flight',()=>g.seen.length===9)
  g.drop()
  await c.until('dead connection',()=>ends().length===4)
  c.same('A dead wire is one terminal error with partial content', [ends()[3].status,ends()[3].missed,ends()[3].resultText,g.log.attempts],['error',['user-f'],'Partial answer',9])
  c.check('Wire details stay private',!JSON.stringify(events).includes('private wire details'))
  c.check('A disconnected correction cannot be replayed',ends()[3].noReplay)
  runtime.dispose()

  const quiet = peer()
  const limited = new GeminiRuntime(opts, quiet.connect, 30)
  limited.send(input('The reply is still working'))
  await c.until('prompt before missing receipt',()=>quiet.seen.length===1)
  limited.steer(input('Missing receipt','user-g'))
  await c.until('pending request',()=>quiet.seen.length===2)
  await new Promise(r=>setTimeout(r,72))
  c.same('Waiting for a receipt never times out useful work',ends().length,4)
  quiet.seen[0].finish()
  await c.until('lost receipt settled',()=>ends().length===5)
  quiet.seen[1].finish()
  await new Promise(r=>setTimeout(r,15))
  c.same('A missing receipt cannot block the next reply or confirm late',[ends()[4].status,ends()[4].missed,events.some(e=>e.type==='steered'&&e.ref==='user-g')],['error',['user-g'],false])
  limited.send({...input('Protected with partial reply'),holdOnLoss:true})
  await c.until('protected primary',()=>quiet.seen.length===3)
  quiet.drop()
  await c.until('protected loss',()=>ends().length===6)
  c.check('A protected primary with visible effects cannot be sent twice', ends()[5].noReplay && ends()[5].resultText==='Partial answer')
  limited.dispose()

  const {hub:h} = await c.freshHub('gemini-acp8')
  try {
    const ac = h.accounts.accounts.find(a=>a.provider==='gemini') || h.accounts.add({provider:'gemini',name:'Testing Gemini'})
    h.accounts.login(ac.id)
    await h.accounts.refresh(ac.id)
    h.updateSettings({smartTitles:false,smartModels:false,worktrees:false})
    const ch = h.createChat({cwd:c.work,title:'In-flight Gemini'})
    ch.leadId = ac.id
    const s = h['session'](ch,ac)
    const transport = peer()
    h.buildRuntime = session=>new GeminiRuntime({...opts,account:ac,host:session.runtimeHost()},transport.connect,100)
    const q = {chatId:ch.id,to:ac.id}
    const row = (text:string,session=s) => session.items.find(i=>i.kind==='user'&&i.text===text) as Extract<typeof s.items[number],{kind:'user'}>
    const restore = () => new AgentSession(h,ch,ac)
    /** What a restart finds once the app's own save of this state has landed (it is written in the background). No save is forced here. */
    const restoredOnce = async (text:string,delivery:string) => {
      let back = restore()
      for (const end = Date.now()+15_000; row(text,back)?.delivery!==delivery && Date.now()<end; back = restore()) await new Promise(r=>setTimeout(r,20))
      return back
    }
    const until = (n:number)=>c.until('Gemini request '+n,()=>transport.seen.length===n)
    const live = (text:string)=>h.steer({...q,text,liveGemini:true})
    h.send({...q,text:'First request'})
    await until(1)
    c.same('Default still queues a Gemini follow-up',h.steer({...q,text:'Queued'}),'sent')
    const queued = row('Queued')
    c.check('Queue state before any live choice',queued.queued && transport.seen.length===1)
    c.same('Send now is explicit and does not restart the program',await h.sendNow(ch.id,ac.id,queued.id),'steered')
    await until(2)
    c.same('A sent correction is out of the queue awaiting confirmation',[queued.delivery,queued.queued,s.state.queued],['pending',false,0])
    c.same('The same queued row cannot send twice',await h.sendNow(ch.id,ac.id,queued.id),'gone')
    c.same('Explicit live words join the reply',live('New detail'),'steered')
    await until(3)
    c.same('An outstanding send is visibly uncertain on restart',row('New detail',await restoredOnce('New detail','unconfirmed'))?.delivery,'unconfirmed')
    transport.seen[2].finish()
    await c.until('confirmed row',()=>row('New detail').delivery==='confirmed')
    const restored = await restoredOnce('New detail','confirmed')
    c.same('Two simultaneous prompts survive restart separately',[row('Queued',restored).delivery,row('New detail',restored).delivery],['unconfirmed','confirmed'])
    c.check('Neither correction is in the replay list',!restored.unfinished?.inputs.some(i=>i.id===queued.id||i.id===row('New detail').id))
    transport.seen[1].reject()
    await c.until('visible rejection before primary ends',()=>queued.delivery==='unconfirmed')
    c.check('Only the correction failed and the original can keep working',s.busy && transport.log.attempts===3)
    transport.seen[0].finish()
    await c.until('Gemini settled after rejection',()=>!s.busy)
    c.same('One uncertain receipt is not a fresh turn',[queued.delivery,s.state.queued,transport.log.attempts],['unconfirmed',0,3])
    c.check('Check-before-resend guidance is visible',s.items.some(i=>i.kind==='notice'&&i.text.includes('before resending')))
    h.send({...q,text:'Second request'})
    await until(4)
    live('Running correction')
    await until(5)
    await h.stop(ch.id)
    c.same('Stop clears the busy state, keeps the correction and never resurrects a delivery',[s.busy,row('Running correction').delivery,transport.log.cancelled],[false,'unconfirmed',1])
    h.send({...q,text:'Third with partial reply'})
    await until(6)
    live('Last detail')
    await until(7)
    transport.seen[5].reject()
    await c.until('primary quota failure',()=>!s.busy)
    c.same('No automatic relocation on ambiguous quota exhaustion',[s.state.queued,s.busy,ch.leadId,row('Last detail').delivery,transport.log.attempts],[0,false,ac.id,'unconfirmed',7])
    c.check('The partial answer survives without exposing error details',s.items.some(i=>i.kind==='assistant'&&i.text.includes('Partial answer'))&&!JSON.stringify(s.items).includes('private server details'))
    h.send({...q,text:'New reply after ambiguity'})
    await until(8)
    c.same('An attachment never joins a Gemini reply',h.steer({...q,text:'File',liveGemini:true,attachments:[{kind:'file',path:'fake.txt',name:'fake.txt'}]}),'sent')
    c.check('The file stays on its own row',row('File').queued && !row('File').delivery && transport.seen.length===8)
    c.same('Sending a file now requires an explicit stop',await h.sendNow(ch.id,ac.id,row('File').id),'needs-stop')
    h.send({...q,text:'Consider a plan',mode:'plan'})
    c.same('An explicit mode stays separate even when the person chooses Send now',await h.sendNow(ch.id,ac.id,row('Consider a plan').id),'needs-stop')
    await h.stop(ch.id)
    c.check('Queued file marked unsent after Stop',row('File').unsent)
  } finally { await h.dispose() }
}
export default checkGemini
