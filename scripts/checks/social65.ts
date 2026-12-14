import fs from 'node:fs'
import path from 'node:path'
import type { Item } from '../../src/shared/types'
import { SOCIAL_ENDPOINTS, socialService, type ConnectorInput } from '../../src/shared/connectors'
import { SOCIAL_DEADLINE, socialAction, socialFields, socialRead, type SocialReview } from '../../src/shared/social'
import { ConnectorStore, nativeSocial } from '../../src/main/connectors'
import { claudeSocialBlocks } from '../../src/main/providers/claude'
import { codexSocialBlocks } from '../../src/main/providers/codex'
import { SocialBroker, socialPayload, type SocialHost } from '../../src/main/social'
import type { ToolOutput } from '../../src/main/providers/types'
import type { Ctx } from './ctx'

export default async function social65(c:Ctx):Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(c.work, 'social-'))
  const store = new ConnectorStore(dir)
  const secret = 'fake-only-this-connector-secret'
  const connection:ConnectorInput = {
    name: 'Example workspace', slug: 'office', source: 'custom', accounts: [c.leadId],
    spec: { kind: 'http', url: SOCIAL_ENDPOINTS.buffer, headers: {Authorization:'Bearer '+secret} },
  }
  const conn = store.put(connection)
  same('An official address, not its display name, selects the broker', socialService(conn.spec), 'buffer')
  same('Lookalike is not a recognised sign-in',socialService({kind:'http',url:SOCIAL_ENDPOINTS.buffer.replace('.com','.com.invalid')}),undefined)
  same('Default local policy is read only',conn.socialAccess,'read')
  same('Other accounts cannot even enumerate these workspaces',store.socialLinks('someone-else'),[])
  same('No direct MCP copy reaches a CLI, including Gemini and spawned sessions', [store.forCodex(c.lead),store.forClaude(c.lead)], [{},{}])
  check('The renderer receives no social credentials',!JSON.stringify(store.views()).includes(secret))
  const signedIn = store.socialLinks(c.leadId)[0]
  same('An imported header can be used without OAuth',signedIn.ready,true)
  check('The view can sign out an imported social credential',store.views()[0].signedIn)
  store.setTest(conn.id,{ok:false,needsSignIn:true,at:Date.now(),tools:[]})
  check('An expired connection stops appearing ready to agents',!store.socialLinks(c.leadId)[0].ready)
  store.setTest(conn.id,{ok:true,at:Date.now(),tools:[]})
  const invalid=(i:ConnectorInput)=>{try{store.put(i);return false}catch{return true}}
  check('Editing a signed-in connector cannot transfer credentials to a different server',
    invalid({...connection,id:conn.id,spec:{kind:'http',url:'https://example.invalid/tool'}}))
  check('Official catalog entries cannot point at another server',
    invalid({...connection,catalogId:'meta-ads'}))
  check('Credential-like fields, oversized values, hidden controls and unsafe numeric IDs are refused',
    [null, [], {api_key:'xyz'}, {payload:{accessToken:'example'}},{text:'z'.repeat(26000)}, {text:'hidden\u202eoverride'}, {id:2**54}].every(i=>!socialPayload(i)))
  same('A draft takes precedence over a publish mode',socialAction('buffer','create_post',{saveToDraft:true,mode:'shareNow'}),'Save a draft')
  same('Campaign units remain explicit and no currency or decimal conversion is guessed',
    socialFields({campaign_name:'Northwind',campaign_daily_budget:'5000',currency:'EUR'}),
    [['Campaign','Northwind'],['Campaign daily budget','5000 (as sent, in account units)'],['Currency','EUR']])
  same('Paid changes cannot be reads', ['ads_create_campaign','ads_update_ad','ads_delete_ad','ads_activate','get_and_publish'].map(t=>socialRead('meta-ads',t)),[false,false,false,false,false])
  // A copy of the same service in the account's own program must not stay usable beside the broker.
  const own = (name:string) => { const d = path.join(dir, name); fs.mkdirSync(d, { recursive: true }); return d }
  const [homeA, homeB, homeC, project] = [own('claude-a'), own('claude-b'), own('codex-c'), own('project')]
  fs.writeFileSync(path.join(homeA, '.claude.json'), JSON.stringify({
    mcpServers: { 'Harbor Buffer': { type: 'http', url: SOCIAL_ENDPOINTS.buffer }, notes: { command: 'npx', args: ['-y', 'example-notes'] } },
    projects: { [project.split(path.sep).join('/')]: { mcpServers: { ads: { command: 'npx', args: ['mcp-remote', 'https://mcp.facebook.com//ADS'] } } }, 'C:/elsewhere': { mcpServers: { other: { url: SOCIAL_ENDPOINTS.buffer } } } },
  }))
  fs.writeFileSync(path.join(homeB, '.claude.json'), JSON.stringify({ mcpServers: { notes: { command: 'npx', args: ['-y', 'example-notes'] } } }))
  fs.writeFileSync(path.join(project, '.mcp.json'), JSON.stringify({ mcpServers: { 'team.posts': { url: SOCIAL_ENDPOINTS.buffer + '/' } } }))
  fs.writeFileSync(path.join(homeC, 'config.toml'), '[mcp_servers.buffer]\nurl = "https://mcp.buffer.com/mcp"\n\n[mcp_servers.docs]\nurl = "https://example.invalid/mcp"\n')
  same('A native Buffer or Meta Ads server is taken away from its own Claude account, whole server, by tool-name spelling',
    claudeSocialBlocks({ configDir: homeA, cwd: path.join(project, 'src') }).sort(), ['mcp__Harbor_Buffer', 'mcp__team_posts'])
  same('A project-scoped native server counts in that project only',
    [claudeSocialBlocks({ configDir: homeA, cwd: project }).sort(), claudeSocialBlocks({ configDir: homeA, cwd: dir })], [['mcp__Harbor_Buffer', 'mcp__ads', 'mcp__team_posts'], ['mcp__Harbor_Buffer']])
  same('Another account keeps its ordinary servers', [claudeSocialBlocks({ configDir: homeB, cwd: dir }), nativeSocial({ provider: 'chatgpt', configDir: homeB })], [[], []])
  same('A ChatGPT account has its own social server switched off for the run, and nothing else',
    [codexSocialBlocks({ configDir: homeC }), codexSocialBlocks({ configDir: homeB })], [{ buffer: { enabled: false } }, {}])
  same('Meta Ads is recognised whatever the slashes, case or encoding of its path',
    ['https://mcp.facebook.com//ads', 'https://mcp.facebook.com/ADS/', 'https://mcp.facebook.com/%2F%61ds/v1', 'https://MCP.FACEBOOK.COM.///ads', 'https://mcp.facebook.com/adsense', 'https://mcp.facebook.com/x/ads']
      .map(url => socialService({ kind: 'http', url })), ['meta-ads', 'meta-ads', 'meta-ads', 'meta-ads', undefined, undefined])
  check('A variant address still cannot be saved as an ordinary connector', invalid({ name: 'Ads copy', source: 'custom', spec: { kind: 'http', url: 'https://mcp.facebook.com//ads' } }))
  same('Ordinary words pass and a token-like value after "bearer" is refused',
    [{ text: 'The bearer certificates arrive Monday' }, { text: 'Bearer abc123def456ghi789' }, { text: 'bearer ' + 'k'.repeat(20) }, { text: 'bearer of news' }].map(i => !!socialPayload(i)), [true, false, false, true])

  let loginHeaders = '', closes=0, opens=0, pages=0, calls=0, approvals=0, approve=true, throwOnSend=false, repeat=false
  let transmitted:unknown, reviewed:SocialReview | undefined, outcome:string | undefined, hook: (()=>Promise<void>)|undefined
  let onSend: (() => void) | undefined
  store.connect=async (_spec,headers)=>{
    opens++
    loginHeaders=headers.Authorization
    return {
      async listTools(p) {
        pages++
        return p?.cursor ? {tools:[
          {name:'create_post',inputSchema:{type:'object',required:['channelId']}},
          {name:'future_tool',annotations:{readOnlyHint:true}},
          {name:'list_posts',annotations:{destructiveHint:true}},
          {name:'ads_create_campaign'},
        ],nextCursor:repeat?'two':undefined} : {tools:[{name:'get_account'},{name:'ads_get_ad_accounts'}],nextCursor:'two'}
      },
      async callTool(name,params) {
        calls++
        transmitted={name,params}
        onSend?.()
        if(throwOnSend) throw new Error('Service interrupted '+secret)
        return {content:[{type:'text',text:'ok '+secret}],_meta:{secret}}
      },
      async close(){closes++},
    }
  }
  let active:ReturnType<SocialHost['active']>={accountId:c.leadId,runId:'r1'}
  const broker=new SocialBroker(store)
  const tools=broker.tools({
    active:()=>active,
    async review(r) {
      approvals++
      reviewed=r
      await hook?.()
      return {approved:approve,mark:v=>{outcome=v}}
    },
  })
  const pick=(name:string)=>tools.find(t=>t.name===name)!
  const action=async (tool:string,params:Record<string,unknown>={},slug='office',signal?:AbortSignal):Promise<ToolOutput>=>{
    const r=await pick('social_call').run({tool,params,connection:slug},signal)
    return typeof r==='string'?{text:r}:r
  }
  const connections=await pick('social_connections').run({})
  check('Listing uses only local workspace data without credentials',opens===0 && String(connections).includes('office') && !String(connections).includes(secret))
  const read=await action('get_account')
  check('Read-only account lookup needs no confirmation, with bearer confined to the connection', !read.isError && !read.text.includes(secret) && loginHeaders==='Bearer '+secret && calls===1 && approvals===0)
  for (const method of ['create_post','unknown','future_tool','list_posts']) {
    const p=await action(method)
    check('No write or ambiguous request on a read-only connection: '+method, p.isError && calls===1 && approvals===0)
  }
  same('Every discovery reads both pages', pages, opens*2)
  repeat=true
  const partial=await action('get_account')
  check('An incomplete tool list fails closed',partial.isError && calls===1)
  repeat=false
  const edit=(update: Partial<ConnectorInput>)=>store.put({...connection,id:conn.id,...update})
  edit({socialAccess:'confirm'})
  const details=await pick('social_tools').run({tool:'create_post',connection:'office'})
  check('Operation schema available before approving',JSON.stringify(details).includes('channelId'))
  approve=false
  const deny=await action('create_post',{text:'Keep me private'})
  check('Decline does not call the service', deny.isError && calls===1 && approvals===1)
  approve=true
  const draft={channelId:'demo-page',text:'The approved copy',saveToDraft:true,assets:[{url:'https://example.invalid/a'}]}
  const before=JSON.stringify(draft)
  hook=async()=>{draft.text='Changed';draft.assets[0].url='different'}
  const posted=await action('create_post',draft)
  same('Only the exact approved snapshot is sent',transmitted,{name:'create_post',params:JSON.parse(before)})
  check('Decision includes the destination, tool and untruncated original payload',!posted.isError && reviewed?.payload===before && reviewed?.connection===conn.name && reviewed.tool==='create_post' && outcome==='sent')
  hook=undefined
  const reversed=Object.fromEntries(Object.entries(JSON.parse(before)).reverse())
  await action('create_post',reversed)
  check('A repeat must be reviewed again with a warning even after reordering keys',reviewed?.duplicate && calls===3 && approvals===3)
  hook=async()=>{edit({socialAccess:'read'})}
  const narrowed=await action('create_post',{text:'narrowed'})
  check('Read-only change during approval revokes the pending write',narrowed.isError && calls===3 && outcome==='cancelled')
  edit({socialAccess:'confirm'})
  hook=async()=>{edit({accounts:['new-account']})}
  const moved=await action('create_post')
  check('Reassigning the connector during approval revokes it',moved.isError && calls===3)
  edit({accounts:[c.leadId],socialAccess:'confirm'})
  hook=async()=>{active={accountId:c.leadId,runId:'r2'}}
  const stopped=await action('create_post')
  check('A new turn invalidates an old approval',stopped.isError && calls===3)
  hook=undefined
  throwOnSend=true
  const broken=await action('create_post',{text:'No automatic retry'})
  check('Uncertain dispatch is not retried and never exposes transport secrets',broken.isError && /do not retry/i.test(broken.text) && !broken.text.includes(secret) && calls===4 && outcome==='unknown')
  throwOnSend=false
  let next=()=>{}
  hook=()=>new Promise<void>(r=>{next=r})
  const first=action('create_post',{text:'Only once', metadata:{caption:'Hello',title:'One'}})
  await c.until('One gated request',()=>reviewed?.payload.includes('Only once')===true)
  const second=await action('create_post',{metadata:{title:'One',caption:'Hello'},text:'Only once'})
  check('Concurrent duplicate rejected before a second review',second.isError && /already/.test(second.text) && calls===4)
  next()
  await first
  same('One confirmed write despite duplicate',calls,5)
  const controller=new AbortController()
  hook=async()=>{controller.abort()}
  const aborted=await action('create_post',{text:'Stopped'},'office',controller.signal)
  check('Interrupted approvals cannot dispatch',aborted.isError && calls===5)
  hook=undefined
  onSend=()=>{ edit({socialAccess:'read'}) }
  const sent=await action('create_post',{text:'Already sent'})
  onSend=undefined
  check('A late access change discards the reply but both sides agree that it was sent',
    sent.isError && /request was sent/i.test(sent.text) && !/may have/.test(sent.text) && outcome==='sent')
  edit({socialAccess:'confirm'})
  hook=async()=>{store.signOut(conn.id)}
  const out=await action('create_post')
  check('Sign-out during approval invalidates the request',out.isError && calls===6)
  check('Sign-out also clears imported credentials for future turns',!store.socialLinks(c.leadId)[0].ready && !store.views()[0].signedIn && !JSON.stringify(store.all()).includes(secret))
  same('Each discovery and dispatch released its client',opens,closes)

  // A refresh can invalidate the old token on the provider's side even when
  // the original chat is gone by the time it completes.
  const oauthInput = {...connection, id:conn.id, spec:{kind:'http' as const, url:SOCIAL_ENDPOINTS.buffer}}
  const authenticated=store.put(oauthInput)
  const auth=(token:string)=>'plain:'+JSON.stringify({tokens:{access_token:token,refresh_token:'refresh-'+token,token_type:'Bearer'}})
  authenticated.oauth=auth('original')
  let rotate=()=>{}, refreshes=0, margin=0
  const rotation = new Promise<void>(resolve=>{rotate=resolve})
  store.renewer=async (_url, _state, save, ms)=>{
    refreshes++
    margin=ms || 0
    await rotation
    save({tokens:{access_token:'rotated',refresh_token:'refresh-rotated',token_type:'Bearer'}})
    return true
  }
  const cancelledCall=new AbortController()
  const one=action('get_account',{},'office',cancelledCall.signal)
  const two=action('get_account')
  const discovery=store.test(conn.id)
  const renewal=store.renewAll()
  same('Two calls, a test and a background check share a single token rotation',refreshes,1)
  check('A social token covers the full review period and transport time',margin>=SOCIAL_DEADLINE+60000)
  cancelledCall.abort()
  store.put({...oauthInput,name:'New label',socialAccess:'read'})
  rotate()
  const [a,b,probe,rotated]=await Promise.all([one,two,discovery,renewal])
  check('A rename and cancellation stop old requests, but retain the rotated credential',
    a.isError && b.isError && !probe.ok && rotated && store.all()[0].oauth===auth('rotated'))
  store.renewer=async ()=>false
  check('The next call uses the rotated credential',!(await action('get_account')).isError && loginHeaders==='Bearer rotated')
  const postLogin=auth('replacement')
  store.renewer=async(_url,_state,save)=>{
    store.all()[0].oauth=postLogin
    save({tokens:{access_token:'obsolete',token_type:'Bearer'}})
    return true
  }
  check('A late renewal cannot replace a newer credential for the same endpoint',!await store.renewAll() && store.all()[0].oauth===postLogin)

  const {hub}=await c.freshHub('social65')
  try {
    const a=hub.lead()!
    const chat=hub.createChat({cwd:c.work,title:'Social approval'})
    chat.permission='full'
    const input:ConnectorInput = {name:'Demo advertising',slug:'ads',source:'catalog',catalogId:'meta-ads',
      socialAccess:'confirm', accounts:[a.id], spec:{kind:'http',url:SOCIAL_ENDPOINTS['meta-ads']}}
    const view=hub.connectorSave(input)
    const s=hub['session'](chat,a)
    const test=await hub.connectors.test(view.id)
    const signed=await hub.connectorSignIn(view.id)
    check('Offline sign-in simulates connection before the real demo flow',test.needsSignIn && signed.ok && hub.connectorViews().find(v=>v.id===view.id)?.signedIn)
    const pending=()=>s.items.find((it):it is Extract<Item,{kind:'permission'}>=>it.kind==='permission' && !!it.social && it.status==='pending')
    const demo=async()=>{
      s.enqueue({kind:'user',origin:{kind:'human'},text:'Preview a Meta ad',itemIds:[]})
      await c.until('Social permission in Full access',()=>!!pending(),10000)
      return pending()!
    }
    const ask=await demo()
    check('The actual demo hub pauses for a paused campaign even in Full access',s.state.phase==='waiting' && ask.social?.demo && ask.social.payload.includes('PAUSED') && !ask.canRemember)
    hub.respondPermission(ask.requestId,'always')
    same('A general approval cannot answer a social request',pending()?.requestId,ask.requestId)
    check('Only the first dedicated response is accepted',hub.respondSocial(ask.requestId,true) && !hub.respondSocial(ask.requestId,true))
    await c.until('Demo approval result',()=>!s.busy)
    same('Simulation is labelled in the transcript',ask.social?.result,'simulation')
    const rejected=await demo()
    hub.respondSocial(rejected.requestId,false)
    await c.until('Demo refusal',()=>!s.busy)
    same('Refusal recorded without a dispatch',[rejected.status,rejected.social?.result],['denied',undefined])
    const cancelled=await demo()
    await s.stop()
    await c.until('Cancelled review',()=>!s.busy)
    check('Stopping the run expires the review',cancelled.status==='expired' && !hub.respondSocial(cancelled.requestId,true))
    hub.connectorSignOut(view.id)
    check('Sign-out removes access from the existing agent',!hub.connectors.socialLinks(a.id)[0]?.ready)
  } finally {await hub.dispose()}
}
