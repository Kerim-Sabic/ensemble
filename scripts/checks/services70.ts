import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { ConnectorStore } from '../../src/main/connectors'
import { CATALOG, fillSpec } from '../../src/shared/connectors'
import { googleGrant, googleClient, GoogleGrantExpired, YOUTUBE_SCOPE } from '../../src/main/google-youtube'
import { NeedsSignIn, signIn, type OAuthState } from '../../src/main/connector-auth'
import { endpointSuggestion, catalogMatches } from '../../src/renderer/src/components/connectorsView'
import type { Ctx } from './ctx'
import type { Account } from '../../src/shared/types'

export default async function services70({check,same}: Ctx) {
  check('catalog keys unique',new Set(CATALOG.map(e=>e.id)).size===CATALOG.length)
  for(const [id,query] of [['vercel','hosting'],['youtube','subscribers'],['youtube-public','viral'],['linear','backlog'],['figma','mockups'],['atlassian','jira'],['notion','docs'],['sentry','crashes']]) {
    const entry=CATALOG.find(e=>e.id===id)!
    check('search finds '+id,catalogMatches(entry,query) && entry.spec.url?.startsWith('https://'))
  }
  same('MCP URL recognized',endpointSuggestion(' https://tools.example.com/mcp '),{url:'https://tools.example.com/mcp',name:'tools.example.com'})
  for(const url of ['file:///abc','https://u:password@example.org','http://foo','https://test.org/?key=abc','junk']) check('ignore unsafe suggestion', !endpointSuggestion(url))
  const input=JSON.stringify({installed:{client_id:'fake-test.apps.googleusercontent.com',client_secret:'private-value',token_uri:'https://wrong.example.org'}})
  const client=googleClient(input)
  let bad=false
  try { googleClient('{"web":{"secret":"private-value"}}') } catch(e){ bad=!String(e).includes('private-value') }
  check('refuses web application credentials without echo',bad)
  let state: OAuthState={}
  let callback: Promise<void>|undefined
  let challenge=''
  await signIn('https://www.googleapis.com/youtube/v3',{},s=>{state=s},url=>{
    const link=new URL(url)
    const param=link.searchParams
    same('only Google sees authorization request',link.origin,'https://accounts.google.com')
    same('YouTube scope restricted to reads',param.get('scope'),YOUTUBE_SCOPE)
    check('no client secret in browser',!url.includes('private-value'))
    challenge=param.get('code_challenge')!
    const ret=new URL(param.get('redirect_uri')!)
    same('loopback redirect',ret.hostname,'127.0.0.1')
    callback=(async()=>{
      ret.searchParams.set('state','wrong')
      ret.searchParams.set('code','fake')
      same('wrong state refused',(await fetch(ret)).status,400)
      ret.searchParams.set('state',param.get('state')!)
      same('correct callback accepted',(await fetch(ret)).status,200)
    })()
  },async (url,req)=>{
    same('fixed token exchange',String(url),'https://oauth2.googleapis.com/token')
    const body=new URLSearchParams(String(req?.body))
    same('proof key matches',createHash('sha256').update(body.get('code_verifier')!).digest('base64url'),challenge)
    return Response.json({access_token:'access',refresh_token:'refresh',expires_in:3600,scope:YOUTUBE_SCOPE})
  },client)
  await callback
  same('code exchanged',state.tokens?.access_token,'access')
  let missingScope = false
  try {
    await googleGrant(client,{grant_type:'authorization_code'},async()=>Response.json({access_token:'access'}))
  } catch { missingScope = true }
  check('initial exchange requires confirmation of exact scope', missingScope)
  const renewed=await googleGrant(client,{grant_type:'refresh_token',refresh_token:'refresh'},async()=>Response.json({access_token:'new'}))
  same('refresh credential preserved',renewed.tokens?.refresh_token,'refresh')
  for (const status of [400, 503]) {
    let expired = false
    try {
      await googleGrant(client,{grant_type:'refresh_token',refresh_token:'refresh'},async()=>Response.json({error:'invalid_grant'}, {status}))
    } catch (e) { expired = e instanceof GoogleGrantExpired }
    same('only a revoked grant needs another sign-in '+status, expired, status === 400)
  }
  const root=mkdtempSync(join(tmpdir(),'connect70-'))
  const store=new ConnectorStore(root,{seal:v=>Buffer.from(v).toString('base64'),open:v=>Buffer.from(v,'base64').toString()})
  for(const id of ['vercel','youtube','youtube-public']){
    const entry=CATALOG.find(e=>e.id===id)!
    const spec=fillSpec(entry.spec,{client:input,key:'private-value',token:'private-value'})
    const added=store.put({name:entry.name,slug:entry.slug,spec,source:'catalog',catalogId:id})
    same(id+' new grants require an account selection',added.accounts,[])
    const c=store.put({...store.views()[0],accounts:['allowed']})
    const me={id:'allowed'} as Account
    check(id+' credentials sealed and redacted',![readFileSync(join(root,'connectors.json'),'utf8'),JSON.stringify(store.views())].some(s=>s.includes('private-value')))
    check(id+' credential stays out of provider config',![store.forClaude(me),store.forCodex(me)].some(x=>Object.hasOwn(x,c.slug)))
    check(id+' unavailable before test',!store.serviceTools(me.id).length)
    if(id==='youtube') check('owner connection requires sign-in',(await store.test(c.id)).needsSignIn)
    if (id === 'youtube') {
      const original = store['refresh']
      try {
        store['saveOauth'](c.id, state)
        store['refresh'] = async () => { throw new Error('Temporary network failure') }
        same('transient refresh failure keeps a usable token', (await store['credentials'](c, id)).GOOGLE_ACCESS_TOKEN, 'access')
        store['refresh'] = async () => { throw new NeedsSignIn() }
        check('revocation never uses the old token', await store['credentials'](c, id).then(()=>false,e=>e instanceof NeedsSignIn))
      } finally {
        store['refresh'] = original
        store.signOut(c.id)
      }
    }
    store.setTest(c.id,{ok:true,tools:[],at:Date.now()})
    check(id+' available to assigned account',store.serviceTools(me.id).length>0)
    check(id+' hidden from others',!store.serviceTools('other').length)
    for(const change of [{catalogId:'other'},{spec:{...spec,url:'https://wrong.example.org'}}]) {
      let refused=false
      try {store.put({...store.views()[0],...change})} catch {refused=true}
      check(id+' cannot retarget a saved credential',refused)
    }
    const stale = store.serviceTools(me.id)[0]
    const previous=store.views()[0]
    const inFlight = stale.run({})
    store.put({...previous,enabled:false})
    const withheld = await inFlight
    check(id+' pending calls discard results after revocation',typeof withheld !== 'string' && !!withheld.isError && withheld.text.includes('Results withheld'))
    check(id+' disabled immediately',!store.serviceTools(me.id).length)
    const attempt = await stale.run({}).then(v=>JSON.stringify(v),e=>String(e))
    check(id+' old tool cannot act after access changes',attempt.includes('connection changed') && !attempt.includes('private-value'),attempt)
    store.remove(c.id)
  }
}
