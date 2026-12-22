import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import {
  AgentApp, ClientApp, PROTOCOL_VERSION, RequestError, type NewSessionRequest, type SessionConfigOption,
} from '@agentclientprotocol/sdk'
import { GEMINI_ALONE, GeminiRuntime, geminiAlone, geminiServers } from '../../src/main/providers/gemini'
import { geminiModels, geminiTeamTools, probeGemini } from '../../src/main/providers/gemini-acp'
import { downloadGemini, geminiDir, geminiEnv, canDownloadGemini, googleAccount, googleLogin } from '../../src/main/providers/gemini-cli'
import { AccountManager } from '../../src/main/accounts'
import { here } from '../../src/main/platform'
import type { RuntimeEvent, RuntimeOptions } from '../../src/main/providers/types'
import type { LoginProgress } from '../../src/shared/types'
import type { Ctx } from './ctx'

const models = ['claude-external', 'gemini-pro-example', 'gemini-flash-example']
function options(model = models[0], level = 'low', mode = 'default'): SessionConfigOption[] {
  const option = (id: string, currentValue: string, values: string[]): SessionConfigOption => ({
    type: 'select', id, name: id, currentValue, options: values.map(value => ({ value, name: value })),
  })
  return [option('model', model, models), option('thought_level', level, ['low', 'high']), option('mode', mode, ['default', 'auto', 'accept-edits'])]
}

/** A real SDK peer in memory. No desktop login, outside servers, prompt to Google or allowance.
 * `http: false` is a CLI that cannot reach a tool server over HTTP (no team tools). */
function peer(can: { http?: boolean } = { http: true }) {
  const log = { auth: [] as string[], sessions: [] as NewSessionRequest[], resumes: [] as string[],
    changes: [] as string[], decisions: [] as string[], messages: [] as string[], cancels: 0, closes: 0, connects: 0 }
  let authenticated = true, outdated = false, hold = false, error: number | undefined, resolveCancel = () => {}
  // How this CLI answers a sign-in asked for over the protocol: it works, it refuses, or it says yes and signs nobody in.
  let signIn: 'works' | 'refuses' | 'hollow' = 'works'
  const connect = (_exe: string, _cwd: string, app: ClientApp) => {
    log.connects++
    let model = models[0], mode = 'default', level = 'low'
    const agent = new AgentApp()
      .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: { promptCapabilities: { image: true }, mcpCapabilities: can.http ? { http: true } : {}, sessionCapabilities: { resume: {}, close: {} } },
        authMethods: [{ id: 'oauth-personal', name: 'Google' }] }))
      .onRequest('authenticate', ({params}) => {
        log.auth.push(params.methodId || '')
        if (signIn === 'refuses') throw new RequestError(-32603, 'Private token should not leak')
        if (signIn === 'works') authenticated = true
        return {}
      })
      .onRequest('session/new', ({params}) => {
        if (!authenticated) throw new RequestError(-32000, 'Private token should not leak')
        log.sessions.push(params)
        return {sessionId:'demo-' + log.sessions.length, configOptions:options(model)}
      })
      .onRequest('session/close', () => { log.closes++; return {} })
      .onRequest('session/resume', ({params}) => {
        if (outdated) throw new RequestError(-32002, 'Session is gone')
        log.resumes.push(params.sessionId)
        return {configOptions:options(model)}
      })
      .onRequest('session/set_config_option', ({params}) => {
        const v = String(params.value)
        log.changes.push(params.configId + '=' + v)
        if (params.configId === 'model') model = v
        if (params.configId === 'thought_level') level = v
        if (params.configId === 'mode') mode = v
        return { configOptions: options(model,level,mode) }
      })
      .onNotification('session/cancel', () => { log.cancels++; resolveCancel() })
      .onRequest('session/prompt', async ({params,client}) => {
        const sessionId = params.sessionId
        log.messages.push(JSON.stringify(params.prompt))
        if (error) throw new RequestError(error,'Private token should not leak')
        if (hold) {
          await new Promise<void>(r => {resolveCancel = r})
          return {stopReason:'cancelled' as const}
        }
        await client.notify('session/update', {sessionId, update:{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'Private thinking'}}})
        await client.notify('session/update', {sessionId, update:{sessionUpdate:'tool_call', toolCallId:'t', title:'Read file', kind:'read', status:'in_progress',rawInput:{path:'plan.md'}}})
        const decision = await client.request('session/request_permission', {
          sessionId, toolCall:{toolCallId:'t',title:'Read file'},
          options:[{optionId:'remember',name:'Remember',kind:'allow_always'}, {optionId:'once',name:'Once',kind:'allow_once'}, {optionId:'deny',name:'No',kind:'reject_once'}],
        })
        log.decisions.push(decision.outcome.outcome === 'selected' ? decision.outcome.optionId : 'cancelled')
        await client.notify('session/update',{sessionId,update:{sessionUpdate:'tool_call_update',toolCallId:'t',status:'completed',rawOutput:'file found'}})
        await client.notify('session/update',{sessionId,update:{sessionUpdate:'tool_call',toolCallId:'fix',title:'Change file',kind:'edit',status:'in_progress'}})
        await client.notify('session/update',{sessionId,update:{sessionUpdate:'tool_call_update',toolCallId:'fix',locations:[{path:'cart.ts'}],status:'completed'}})
        await client.notify('session/update',{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'A reply'}}})
        await client.notify('session/update',{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:' with detail'}}})
        return {stopReason:'end_turn' as const}
      })
    return app.connect(agent)
  }
  return { log, connect, signedOut: () => {authenticated=false}, stale: () => {outdated=true}, hold:()=> {hold=true}, fail: (n:number)=>{error=n},
    protocolSignIn: (how: typeof signIn) => {signIn=how}, signedIn: () => {authenticated=true} }
}

// A stand-in for the `agy` program, run by this same Node: `<node> login --status`, `<node> login` and
// `<node> logout` find these scripts in the folder they are started in. Nothing here is Google's, and
// the words it prints are deliberately not ones the app could be matching on.
function fakeCli(dir: string): { exe: string; cwd: string; set(name: string, on: boolean): void; has(name: string): boolean; pid(): number } {
  const lines = [
    "const fs = require('fs'), path = require('path')",
    "const at = name => path.join(__dirname, name)",
    "if (process.argv.includes('--status')) {",
    "  if (fs.existsSync(at('broken'))) { console.log('Qzx 7: state not readable'); process.exit(3) }",
    "  if (fs.existsSync(at('slow'))) { setTimeout(() => process.exit(0), 60000); return }",
    "  if (fs.existsSync(at('signed-in'))) { console.log('Qzx 1: session present'); process.exit(0) }",
    "  console.error('Qzx 4: nothing to show for this profile'); process.exit(1)",
    "}",
    "fs.writeFileSync(at('pid'), String(process.pid))",
    "if (fs.existsSync(at('hang'))) setInterval(() => {}, 1000)",
    "else if (!fs.existsSync(at('declined'))) fs.writeFileSync(at('signed-in'), '')",
  ]
  // Node resolves "login" to login.js. Keep the CLI fixture independent of any ESM checkout above TEMP.
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ private: true, type: 'commonjs' }))
  fs.writeFileSync(path.join(dir, 'login.js'), lines.join('\n'))
  return {
    exe: process.execPath, cwd: dir,
    set: (name, on) => { if (on) fs.writeFileSync(path.join(dir, name), ''); else fs.rmSync(path.join(dir, name), { force: true }) },
    has: name => fs.existsSync(path.join(dir, name)),
    pid: () => Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')),
  }
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export default async function gemini65(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(c.work, 'google-'))
  const fake = peer()
  let commands = 0
  const probe = (login?: () => void, ready = false) => probeGemini('unused',dir,AbortSignal.timeout(5000),login,models[2],fake.connect,async()=>ready,async()=>{commands++})
  fake.signedOut()
  same('A passive check cannot open Google sign-in', [await probe(),fake.log.auth], [null,[]])
  let opened = 0
  const found = await probe(() => {opened++})
  same('Only a deliberate sign-in opens Google OAuth', [opened,fake.log.auth], [1,['oauth-personal']])
  same('A sign-in that works over the protocol never runs the sign-in command', commands, 0)
  same('An account probe asks with no prompt and no team server', [fake.log.sessions[0]?.mcpServers,fake.log.messages,fake.log.closes],[[],[],1])
  same('Only actual Gemini models are offered, with effort on the probed model only', found?.map(m=>[m.value,m.efforts]),[[models[1],[]],[models[2],['low','high']]])
  check('A ready account is checked without another browser', !!await probe(undefined,true) && fake.log.auth.length===1)
  fake.signedOut()
  same('Stale CLI status does not mean the account can be used',await probe(undefined,true), null)
  let refused = false
  try {geminiModels([])} catch {refused=true}
  check('A missing model catalog is not replaced by invented models',refused)

  // ───────────── sign-in when the protocol does not deliver one: Google's documented command ─────────────
  // What `login --status` would say for each stand-in: signed in only once the command has run.
  const viaCommand = async (how: 'refuses' | 'hollow', command: 'signs-in' | 'declined' | 'cancelled' | 'status-only') => {
    const p = peer()
    p.signedOut()
    p.protocolSignIn(how)
    const stop = new AbortController()
    const seen = { browser: 0, command: 0, status: 0, signedIn: false }
    const result = await probeGemini('unused', dir, AbortSignal.any([stop.signal, AbortSignal.timeout(5000)]), () => {seen.browser++}, models[2], p.connect,
      async () => { seen.status++; return seen.signedIn },
      async (_exe, _cwd, signal) => {
        seen.command++
        if (command === 'cancelled') {
          stop.abort()
          signal.throwIfAborted()
        }
        if (command === 'signs-in') { seen.signedIn = true; p.signedIn() }
        // The status says yes, and the CLI still will not open a session.
        if (command === 'status-only') seen.signedIn = true
      }).then(r => r ? r.map(m => m.value) : r, e => 'failed: ' + (e as Error).message)
    return { result, ...seen, auth: p.log.auth, connects: p.log.connects, leak: JSON.stringify(result).includes('Private token') }
  }
  same('A sign-in the protocol refuses falls back to the documented command, once, and reads the models from a fresh CLI', await viaCommand('refuses', 'signs-in'),
    { result: [models[1], models[2]], browser: 1, command: 1, status: 2, signedIn: true, auth: ['oauth-personal'], connects: 2, leak: false })
  same('A protocol sign-in that says yes and leaves no session falls back the same way', await viaCommand('hollow', 'signs-in'),
    { result: [models[1], models[2]], browser: 1, command: 1, status: 2, signedIn: true, auth: ['oauth-personal'], connects: 2, leak: false })
  same('When the command ends and the status still says signed out, nothing is invented and no second CLI is asked', await viaCommand('refuses', 'declined'),
    { result: null, browser: 1, command: 1, status: 2, signedIn: false, auth: ['oauth-personal'], connects: 1, leak: false })
  same('After the command, a CLI that still has no session is not asked for a second browser: the account stays signed out', await viaCommand('refuses', 'status-only'),
    { result: null, browser: 1, command: 1, status: 2, signedIn: true, auth: ['oauth-personal'], connects: 2, leak: false })
  const stopped = await viaCommand('refuses', 'cancelled')
  check('Cancelling during the command is the answer: no status question, no second CLI, no second browser',
    /^failed: /.test(String(stopped.result)) && stopped.command === 1 && stopped.status === 1 && stopped.connects === 1 && stopped.browser === 1, JSON.stringify(stopped))
  const passive = peer()
  passive.signedOut()
  passive.protocolSignIn('refuses')
  let ran = 0
  same('A passive check never asks for a sign-in, by protocol or by command',
    [await probeGemini('unused', dir, AbortSignal.timeout(5000), undefined, models[2], passive.connect, async () => true, async () => {ran++}), passive.log.auth, ran], [null, [], 0])

  // The same, with a program on disk in place of `agy`: the exit status is all that is read.
  const cli = fakeCli(fs.mkdtempSync(path.join(c.work, 'cli-')))
  const said = (action: 'status' | 'logout', signal?: AbortSignal) => googleAccount(cli.exe, cli.cwd, action, signal).then(v => v, e => 'failed: ' + (e as Error).message)
  same('Exit status 1 means signed out, whatever the program prints', await said('status'), false)
  cli.set('signed-in', true)
  same('Exit status 0 means signed in, whatever the program prints', await said('status'), true)
  cli.set('broken', true)
  same('Any other exit status is an error, not a sign-out', await said('status'), 'failed: Could not check Google sign-in. Update Google Antigravity CLI and try again.')
  cli.set('broken', false)
  cli.set('slow', true)
  same('A status check that is stopped is an error, not a sign-out', await said('status', AbortSignal.timeout(400)), 'failed: Could not check Google sign-in. Update Google Antigravity CLI and try again.')
  cli.set('slow', false)
  cli.set('signed-in', false)
  await googleLogin(cli.exe, cli.cwd, new AbortController().signal)
  same('The sign-in command is run as documented, and its result is read from the status afterwards', [cli.has('signed-in'), await said('status')], [true, true])
  cli.set('signed-in', false)
  cli.set('declined', true)
  await googleLogin(cli.exe, cli.cwd, new AbortController().signal)
  same('A sign-in command that ends without signing in is not taken as a sign-in', await said('status'), false)
  cli.set('declined', false)
  cli.set('hang', true)
  fs.rmSync(path.join(cli.cwd, 'pid'), { force: true })
  const halt = new AbortController()
  const hanging = googleLogin(cli.exe, cli.cwd, halt.signal).then(() => 'ended', e => (e as Error).message)
  await c.until('the sign-in command started', () => cli.has('pid'), 10000)
  const commandPid = cli.pid()
  halt.abort()
  // Bounded, so a sign-in that is not ended fails here instead of holding the whole run.
  same('Cancelling ends the sign-in command', await Promise.race([hanging, c.pause(8000).then(() => 'still running')]), 'Google sign-in was cancelled or timed out. Try again.')
  await c.until('the sign-in command is gone', () => !alive(commandPid), 10000).catch(() => {})
  check('and leaves no program behind and nobody signed in', !alive(commandPid) && !cli.has('signed-in'))
  if (alive(commandPid)) process.kill(commandPid)
  cli.set('hang', false)
  const missing = await googleLogin(path.join(cli.cwd, 'no-such-program'), cli.cwd, new AbortController().signal).then(() => 'ended', e => (e as Error).message)
  same('A sign-in command that cannot start says so in plain words', missing, 'Antigravity CLI could not open Google sign-in. Check your installation and try again.')
  // The whole fallback against the program on disk: protocol refuses, the command signs in, the status confirms it.
  const whole = peer()
  whole.signedOut()
  whole.protocolSignIn('refuses')
  cli.set('signed-in', false)
  const real = await probeGemini(cli.exe, cli.cwd, AbortSignal.timeout(20000), () => {}, models[2], whole.connect, googleAccount,
    async (exe, cwd, signal) => { await googleLogin(exe, cwd, signal); whole.signedIn() })
  same('Protocol refusal, then the real command and the real status question, end in a signed-in account', [real?.map(m => m.value), whole.log.connects, cli.has('signed-in')], [[models[1], models[2]], 2, true])
  const other = peer()
  const events:RuntimeEvent[] = []
  const o:RuntimeOptions = {
    executable:'fake', account:{...c.lead,provider:'gemini'}, configDir:null,cwd:dir, permission:'auto', tools:[],
    model: models[1],effort:'high',toolsUrl:'http://127.0.0.1:10000/local',briefing:'Known brief',
    connectors:{ team:{type:'http',url:'https://wrong.invalid'}, example:{type:'http',url:'https://example.invalid'}, local:{type:'stdio',command:'node',args:['sample file.js']}},
    host:{emit:e=>events.push(e),askQuestion:async()=>null,askPermission:async()=>({decision:'allow'})},
  }
  same('A reserved team endpoint cannot be shadowed',geminiServers(o).map(s=>s.name),['team','example','local'])
  same('A JSON-only task has no connectors',geminiServers({...o,jsonOnly:true}),[])
  const runtime = new GeminiRuntime(o,other.connect)
  const end = () => events.filter(e => e.type === 'turn-end')
  const turn = async (opts:{images?:string[]}={}) => {
    const n=end().length
    runtime.send({text:'Question',origin:{kind:'human'},...opts})
    await c.until('Gemini reply',()=>end().length>n,5000)
    return end().at(-1)!
  }
  const file = path.join(dir,'input.png')
  fs.writeFileSync(file, Buffer.from('89504e470d0a1a0a','hex'))
  const first = await turn({images:[file]})
  same('Agent protocol streams the reply and counts both file operations once', [first.status,first.resultText,first.steps],['done','A reply with detail',2])
  same('Model, thought level and permission mode selected from actual options',other.log.changes,['model='+models[1],'thought_level=high','mode=auto'])
  check('Image sent inline, no local attachment path',other.log.messages[0]?.includes('image/png') && !other.log.messages[0].includes(file))
  check('Hidden thinking only updates activity', !JSON.stringify(events).includes('Private thinking') && events.some(e=>e.type==='progress' && e.kind==='thinking'))
  check('ACP file activity goes to the same recap as other models',events.some(e=>e.type==='tool-start' && e.name==='Read' && (e.input as {file_path:string}).file_path==='plan.md'))
  check('The recap receives file locations reported after a tool starts',events.some(e=>e.type==='tool-input' && (e.input as {file_path:string}).file_path==='cart.ts'))
  same('One-time permission chosen over a permanent grant',other.log.decisions,['once'])
  o.host.askPermission=async()=>({decision:'deny'})
  await turn()
  same('A refusal is honoured',other.log.decisions.at(-1),'deny')
  same('A follow-up resumes the same provider session',other.log.resumes,['demo-1'])
  same('A follow-up is not rebriefed',other.log.messages.map(m=>m.includes('Known brief')),[true,false])
  other.stale()
  await turn()
  check('A missing conversation starts fresh with a notice and briefing',events.some(e=>e.type==='notice' && /fresh/.test(e.text)) && other.log.messages.at(-1)?.includes('Known brief'))
  const doc = path.join(dir, 'note.pdf')
  fs.writeFileSync(doc, 'sample')
  const turns = other.log.messages.length
  check('Non-images are refused before sending an image prompt', (await turn({images:[doc]})).status==='error' && other.log.messages.length===turns)
  other.fail(-32000)
  const expired = await turn()
  check('Authentication failure is recognisable without leaking server text',expired.reason==='auth' && !JSON.stringify(expired).includes('Private token'))
  runtime.dispose()
  const blocked = peer()
  blocked.hold()
  const interrupt = new GeminiRuntime(o,blocked.connect)
  interrupt.send({text:'Stop',origin:{kind:'human'}})
  await c.until('Gemini entered active prompt',()=>blocked.log.messages.length===1,5000)
  await interrupt.setPermission('ask')
  same('Making permissions stricter during work does not cancel it',[blocked.log.changes.at(-1),blocked.log.cancels],['mode=default',0])
  await interrupt.interrupt()
  await c.until('Gemini cancelled',()=>end().at(-1)?.status==='interrupted',5000)
  same('Cancel delivered once',blocked.log.cancels,1)
  interrupt.dispose()
  let guarded = false
  try {new GeminiRuntime({...o,guard:{shell:false,network:false,check:async()=>({allow:false})}},other.connect)} catch {guarded=true}
  check('The runtime refuses unattended work itself',guarded)

  // ───────────── a CLI that cannot reach the team tools: the turn still runs, alone, and says so once ─────────────
  check('A CLI that can use the team tools is never called alone', !events.some(e => e.type === 'notice' && e.text === GEMINI_ALONE) && geminiTeamTools('fake') === true)
  const olderCli = peer({ http: false })
  const run = async (rt: GeminiRuntime, into: RuntimeEvent[], text = 'Question') => {
    const ended = () => into.filter(e => e.type === 'turn-end')
    const n = ended().length
    rt.send({ text, origin: { kind: 'human' } })
    await c.until('Gemini reply from the older CLI', () => ended().length > n, 5000)
    return ended().at(-1)!
  }
  const said1: RuntimeEvent[] = []
  const host = (into: RuntimeEvent[]): RuntimeOptions['host'] => ({ emit: e => into.push(e), askQuestion: async () => null, askPermission: async () => ({ decision: 'allow' }) })
  const notices = (into: RuntimeEvent[]) => into.filter(e => e.type === 'notice' && e.text === GEMINI_ALONE).length
  const relayed = peer({ http: false })
  const viaRelay: RuntimeEvent[] = []
  const viaPipe = new GeminiRuntime({ ...o, executable: 'stdio-cli', geminiRelay: path.resolve('resources/team-stdio.cjs'), host: host(viaRelay) }, relayed.connect)
  const served = await run(viaPipe, viaRelay)
  same('The bundled stdio relay keeps team tools and local connectors on a CLI without HTTP',
    [served.status, relayed.log.sessions[0]?.mcpServers.map(s => s.name), notices(viaRelay), relayed.log.messages[0]?.includes('<team-tools>')],
    ['done', ['team', 'local'], 0, false])
  viaPipe.dispose()
  const expecting = new GeminiRuntime({ ...o, executable: 'older-cli', host: host(said1) }, olderCli.connect)
  const lone = await run(expecting, said1)
  same('Without HTTP tool servers the turn is not failed: it runs and answers', [lone.status, lone.resultText, lone.error], ['done', 'A reply with detail', undefined])
  same('It is given no team server and no connector it could not reach, only what runs locally', olderCli.log.sessions[0]?.mcpServers.map(s => s.name), ['local'])
  same('The chat is told once, in plain words', [notices(said1), GEMINI_ALONE], [1, 'This version of the Antigravity CLI can\'t use Ensemble\'s team tools, so Gemini works alone in this chat. Update it for teamwork.'])
  const firstPrompt = olderCli.log.messages[0] || ''
  check('The agent itself is told its briefing\'s team tools are not there, after the briefing and before the request',
    firstPrompt.includes('Known brief') && firstPrompt.indexOf('<team-tools>') > firstPrompt.indexOf('Known brief') && firstPrompt.indexOf('Question') > firstPrompt.indexOf('</team-tools>'), firstPrompt.slice(0, 300))
  same('What this CLI said is kept for the hub', geminiTeamTools('older-cli'), false)
  await run(expecting, said1, 'Again')
  same('A second turn does not say it again', notices(said1), 1)
  const heldId = said1.find((e): e is Extract<RuntimeEvent, { type: 'session' }> => e.type === 'session')?.sessionId
  expecting.dispose()
  // Once the hub knows, it gives no team address and a briefing that promises none.
  const said2: RuntimeEvent[] = []
  const resumed = new GeminiRuntime({ ...o, executable: 'older-cli', toolsUrl: undefined, briefing: 'Alone brief', resumeId: heldId, briefed: true, host: host(said2) }, olderCli.connect)
  await run(resumed, said2)
  same('A conversation carried on after that is not told twice, and no note is added to a briefing that promised nothing', [notices(said2), olderCli.log.messages.at(-1)?.includes('<team-tools>')], [0, false])
  resumed.dispose()
  const said3: RuntimeEvent[] = []
  const begun = new GeminiRuntime({ ...o, executable: 'older-cli', toolsUrl: undefined, briefing: 'Alone brief', host: host(said3) }, olderCli.connect)
  await run(begun, said3)
  await run(begun, said3, 'Again')
  same('A new chat with the same CLI is told once', notices(said3), 1)
  begun.dispose()
  const said4: RuntimeEvent[] = []
  const quiet = new GeminiRuntime({ ...o, executable: 'older-cli', jsonOnly: true, toolsUrl: undefined, host: host(said4) }, olderCli.connect)
  await run(quiet, said4)
  same('A background question that never had tools says nothing', notices(said4), 0)
  quiet.dispose()
  same('HTTP and SSE servers are offered only to a CLI that said it can use them', [geminiServers(o, { http: false, sse: true }).map(s => s.name), geminiServers({ ...o, connectors: { feed: { type: 'sse', url: 'https://example.invalid/sse' } } }, { http: true, sse: false }).map(s => s.name)], [['local'], ['team']])

  const win = { ...here(), platform: 'win32' as const, arch: 'x64' as const }
  same('Supported downloads are Windows x64 and arm64', [win,{...win,arch:'arm64' as const}, {...win,platform:'darwin' as const}].map(canDownloadGemini), [true,true,false])
  const bytes = 'fake package for integrity checks only'
  const hash = createHash('sha512').update(bytes).digest('hex')
  const url = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.1.1-1/windows-x64/cli_windows_x64.exe'
  const fetcher = (location: string, sha512 = hash): typeof fetch => async s =>
    String(s).endsWith('.json') ? Response.json({url:location,sha512}) : new Response(bytes, {headers:{'content-length':String(bytes.length)}})
  const install = (f:typeof fetch) => downloadGemini(dir,new AbortController().signal,()=>{},win,f)
  const refusal = async (f: typeof fetch) => install(f).then(()=>false,()=>true)
  check('The Windows helper rejects an unrelated host', await refusal(fetcher(url.replace('storage.googleapis.com','other.invalid'))))
  check('The helper rejects a different architecture', await refusal(fetcher(url.replace('windows-x64','windows-arm'))))
  check('A bad digest leaves no executable or partial download',await refusal(fetcher(url,'0'.repeat(128))) && fs.readdirSync(geminiDir(dir)).length===0)
  const downloaded = await install(fetcher(url))
  check('Only verified bytes reach the app-owned location',path.dirname(downloaded)===geminiDir(dir) && fs.readFileSync(downloaded,'utf8')===bytes)
  const inherited = Object.keys(geminiEnv()).filter(k=>/^(gemini_|google_|anthropic_|openai_|agy_|antigravity_)/i.test(k))
  same('Gemini never receives inherited API credentials',inherited,[])

  let available = false, downloads = 0, logouts = 0, disconnected = 0, stale = false
  let finish = () => {}
  const manager = new AccountManager({dataDir:dir,emit(){},claudePath:()=>null,googleDisconnected(){disconnected++}},{
    find:()=>available?'test-cli':null,
    async account(_exe,_cwd,action) {if (action==='logout') logouts++;return false},
    async download(_dir,_stop,progress) {downloads++;progress(25);available=true;return 'test-cli'},
    async probe(_exe,_cwd,_signal,browser) {
      if (!browser) return null
      browser()
      if (stale) await new Promise<void>(r=>{finish=r})
      return geminiModels(options(models[1]))
    },
  })
  try {
    const add=()=>manager.add({name:'Google',provider:'gemini',create:true})
    const a=add()
    await manager.refresh(a.id)
    same('Adding is passive and uses no private Codex profile',[a.configDir,manager.statuses.get(a.id)?.state,downloads],[null,'signed-out',0])
    let twice=false
    try {add()} catch {twice=true}
    check('One OS login cannot be counted as two accounts',twice)
    manager.login(a.id)
    manager.login(a.id)
    await manager.refresh(a.id)
    check('Two simultaneous starts share one download',manager.isReady(a.id) && downloads===1)
    await manager.logout(a.id)
    check('Sign-out drops the session binding',!manager.isReady(a.id) && logouts===1 && disconnected>=1)
    stale=true
    manager.login(a.id)
    const firstLogin=manager.refresh(a.id)
    manager.cancelLogin(a.id)
    finish()
    await firstLogin
    same('A late login cannot undo cancellation',manager.statuses.get(a.id)?.state,'signed-out')
    manager.login(a.id)
    const secondLogin=manager.refresh(a.id)
    manager.remove(a.id)
    finish()
    await secondLogin
    check('Removing a signing-in account leaves the CLI alone and ignores its reply',!manager.statuses.has(a.id) && logouts===1)
  } finally {manager.dispose()}

  let repaired=0, probes=0
  const old = new AccountManager({dataDir:dir,emit(){},claudePath:()=>null},{
    find:()=>downloaded,
    async account(){return false},
    async download(){repaired++; return downloaded},
    async probe(){if (++probes<=2) throw Error('Update Google Antigravity CLI before trying again.');return geminiModels(options(models[1]))},
  })
  try {
    const account=old.add({name:'Google',provider:'gemini',create:true})
    await old.refresh(account.id)
    same('An obsolete managed helper is never repaired silently',repaired,0)
    old.login(account.id)
    await old.refresh(account.id)
    check('A deliberate retry replaces only an outdated app-owned helper once',old.isReady(account.id) && repaired===1 && probes===3)
  } finally {old.dispose()}

  // ───────────── a sign-in asked for during a sign-out, and a second sign-in that is cancelled ─────────────
  let signed = true, gate = false, hangLogin = false, logins = 0, release = () => {}
  const told: LoginProgress[] = []
  const busy = new AccountManager({dataDir:fs.mkdtempSync(path.join(c.work,'google-busy-')),emit(ev){if (ev.type==='login') told.push(ev.progress)},claudePath:()=>null},{
    find:()=>'test-cli',
    async account(_exe,_cwd,action) {
      if (action==='logout') {
        if (gate) await new Promise<void>(r=>{release=r})
        signed=false
      }
      return signed
    },
    async download() {return 'test-cli'},
    async probe(_exe,_cwd,signal,browser) {
      if (browser) {
        logins++
        browser()
        if (hangLogin) await new Promise<void>((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('stopped')),{once:true}))
        signed=true
      }
      return signed ? geminiModels(options(models[1])) : null
    },
  })
  try {
    const g=busy.add({name:'Google',provider:'gemini',create:true})
    const state=()=>busy.statuses.get(g.id)?.state
    await busy.refresh(g.id)
    same('A Google sign-in already on the computer is ready without a browser',[state(),logins],['ready',0])
    gate=true
    const leaving=busy.logout(g.id)
    busy.login(g.id)
    busy.login(g.id)
    same('A sign-in asked for during the sign-out says it is waiting, and has not started',[told.at(-1)?.state,told.at(-1)?.message,logins],['starting','Finishing sign-out first…',0])
    release()
    await leaving
    await c.until('the queued Google sign-in finished',()=>busy.isReady(g.id),5000)
    same('It then runs once, after the sign-out, and ends signed in',[logins,told.at(-1)?.state,state()],[1,'success','ready'])
    const leavingAgain=busy.logout(g.id)
    busy.login(g.id)
    busy.cancelLogin(g.id)
    release()
    await leavingAgain
    await c.pause(60)
    same('Cancelled while it waits, it never starts',[logins,told.at(-1)?.state,state()],[1,'cancelled','signed-out'])
    gate=false
    busy.login(g.id)
    await c.until('Google signed in again',()=>busy.isReady(g.id),5000)
    const kept=busy.statuses.get(g.id)?.models?.map(m=>m.value)
    hangLogin=true
    busy.login(g.id)
    await c.until('a second Google sign-in is under way',()=>logins===3,5000)
    same('While it runs the account is being checked',state(),'checking')
    busy.cancelLogin(g.id)
    same('Cancelling a second sign-in leaves a ready account ready, with its models',[state(),busy.statuses.get(g.id)?.models?.map(m=>m.value),told.at(-1)?.state],['ready',kept,'cancelled'])
    await busy.refresh(g.id)
    same('and the look without a browser that follows agrees',[state(),logins],['ready',3])
    busy.login(g.id)
    await c.until('a third Google sign-in is under way',()=>logins===4,5000)
    signed=false
    busy.cancelLogin(g.id)
    same('Cancelled again, it is shown as it was for the moment',state(),'ready')
    // Nobody asks for this look: cancelling starts it.
    await c.until('the look that follows a cancelled sign-in finished',()=>state()!=='ready',5000).catch(()=>{})
    same('If the CLI turns out to be signed out after all, the look that cancelling starts says so',state(),'signed-out')
  } finally {busy.dispose()}
  const {hub,dataDir}=await c.freshHub('google65')
  try {
    const a = hub.accounts.add({provider:'gemini',name:'Gemini'})
    hub.accounts.login(a.id)
    await hub.accounts.refresh(a.id)
    const chat=hub.createChat({cwd:c.work,title:'Gemini demo'})
    chat.leadId=a.id
    const session=hub['session'](chat,a)
    const roster=hub['rosterText'](chat,hub.accounts.accounts[0])
    check('A Gemini lead is shown as Gemini with actual available models',hub.lead(chat)?.id===a.id && roster.includes('Gemini agent') && roster.includes('gemini-pro-demo'))
    same('A Gemini model never routes to ChatGPT',hub['providerOfModel']('gemini-flash-demo'),'gemini')
    check('Gemini is in neither background pool',![...hub['watchAccounts'](), ...hub['guardAccounts']()].some(x=>x.id===a.id))
    hub.updateAccount(a.id,{model:'gemini-flash-demo',effort:'high'})
    await hub.accounts.refresh(a.id)
    session.enqueue({kind:'user',origin:{kind:'human'},text:'Hello!',itemIds:[]})
    await c.until('Gemini demo turn finishes',()=>session.items.some(it=>it.kind==='turn') && !session.busy,30000)
    check('A scripted Gemini turn records its own model and session',session.state.model==='gemini-flash-demo' && !!chat.sessions[a.id]?.providerSessionId)
    hub['saveChats']()
    hub['saveChats'].flush()
    const stored = () => JSON.parse(fs.readFileSync(path.join(dataDir,'chats.json'),'utf8')).find((ch:{id:string})=>ch.id===chat.id)?.sessions[a.id]
    check('The active Gemini binding reached disk before an idle logout',!!stored()?.providerSessionId)
    await hub.accounts.logout(a.id)
    check('Idle sign-out also clears the provider session on disk',!stored())
    check('Logout retains the transcript but not the provider session',!chat.sessions[a.id] && session.items.some(it=>it.kind==='turn'))

    // ───────────── the hub and a Gemini that works alone ─────────────
    // A file where the app keeps its own copy of the CLI, so the hub finds "a CLI" here. It is never run: the team is scripted.
    const place = geminiDir(dataDir)
    fs.mkdirSync(place, { recursive: true })
    const copy = path.join(place, process.platform === 'win32' ? 'agy.exe' : 'agy')
    fs.writeFileSync(copy, '')
    hub.accounts.login(a.id)
    await c.until('Gemini signed in again', () => hub.accounts.isReady(a.id), 10000)
    const leadNow = hub.accounts.accounts.find(x => x.provider === 'claude')!
    const others = hub.accounts.accounts.filter(x => x.id !== leadNow.id && x.id !== a.id && x.enabled)
    for (const x of others) hub.accounts.update(x.id, { enabled: false })
    const turnsDone = (): number => session.items.filter(it => it.kind === 'turn').length
    const sayHello = async (text: string): Promise<void> => {
      const n = turnsDone()
      session.recycle()
      session.enqueue({kind:'user',origin:{kind:'human'},text,itemIds:[]})
      await c.until('the Gemini turn finishes: ' + text, () => turnsDone() > n && !session.busy, 30000)
    }
    await sayHello('Hello again!')
    const before = { alone: geminiAlone(dataDir), roster: hub['rosterText'](chat, leadNow).includes('works alone'), next: hub['successor'](chat, leadNow)?.id, tools: hub['sessionTools'].get(session.key) }
    same('Until a CLI has said otherwise, Gemini is a full teammate: on the roster as one, able to take over, with team tools', before, { alone: false, roster: false, next: a.id, tools: true })
    // The CLI answers an account check, and says it cannot reach HTTP tool servers.
    await probeGemini(copy, dir, AbortSignal.timeout(5000), undefined, null, olderCli.connect, async () => true, async () => {})
    await sayHello('Hello once more!')
    const after = { alone: geminiAlone(dataDir), roster: hub['rosterText'](chat, leadNow).includes('Gemini agent via Google Antigravity, works alone'), next: hub['successor'](chat, leadNow)?.id ?? null, tools: hub['sessionTools'].get(session.key) }
    same('Once it has: the hub gives it no team tools, tells the others it works alone, and never makes it lead by itself', after, { alone: true, roster: true, next: null, tools: false })
    for (const x of others) hub.accounts.update(x.id, { enabled: true })
    check('With other accounts back, taking over goes to one that can lead a team', !!hub['successor'](chat, leadNow) && hub['successor'](chat, leadNow)?.id !== a.id)
  } finally {await hub.dispose()}
}
