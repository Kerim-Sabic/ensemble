// Dev-only: how long Ensemble itself takes from Send until the provider has the message, step by step.
// The demo team's hub drives Claude Code's real program (the copy in node_modules) against a fake
// Anthropic API on this machine. No account, no key, no network beyond 127.0.0.1, no allowance.
// Model thinking time is not measured: the fake answers at once.
//
// scripts/fast83-measure.mjs bundles it against the sources before and after and runs the two in turns.
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import http from 'node:http'
import { performance } from 'node:perf_hooks'
import { Hub } from '../src/main/hub'
import { ClaudeRuntime } from '../src/main/providers/claude'

const ROUNDS = Number(process.env.FAST83_ROUNDS || 10)
const TYPING_MS = Number(process.env.FAST83_TYPING_MS || 2500)
const OUT = process.env.FAST83_OUT || path.join(process.cwd(), '.shots', 'fast83', 'run.json')
const EXE = path.resolve(process.cwd(), 'node_modules/@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, process.platform === 'win32' ? 'claude.exe' : 'claude')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-fast83-'))
os.tmpdir = () => root
process.env.GIT_CEILING_DIRECTORIES = [root, process.env.GIT_CEILING_DIRECTORIES].filter(Boolean).join(path.delimiter)
// Anything that is not this machine goes to a proxy here that turns it away at once. (A closed
// port would do too, but Windows takes two seconds to say so, which would be counted as the app's.)
const refused: string[] = []
const nowhere = http.createServer((req, res) => { refused.push(req.url || ''); res.writeHead(403).end() })
nowhere.on('connect', (req, socket) => { refused.push(req.url || ''); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n') })
await new Promise<void>((done) => nowhere.listen(0, '127.0.0.1', done))
process.env.HTTP_PROXY = process.env.HTTPS_PROXY = `http://127.0.0.1:${(nowhere.address() as { port: number }).port}`
process.env.NO_PROXY = '127.0.0.1,localhost'
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC_|CLAUDE_|CLAUDECODE$|OPENAI_|CODEX_)/.test(k)) delete process.env[k]

// ── the fake provider ──
let wanted: { text: string; at: number | null; bytes: number; tools: number; effort: string } | null = null
let reply = 'ok'
/** Every request for a reply the fake provider has had, and those that came while someone was "typing". */
let asked = 0
let duringTyping = 0
let traceFrom = 0
const server = http.createServer((req, res) => {
  let body = ''
  req.setEncoding('utf8')
  req.on('data', (c: string) => (body += c))
  req.on('end', () => {
    const at = performance.now()
    if (!req.url?.startsWith('/v1/messages')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    if (req.url.includes('count_tokens')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":10}')
    asked++
    let j: { model?: string; stream?: boolean; tools?: unknown[]; messages?: { role: string; content: unknown }[]; output_config?: { effort?: string } } = {}
    try { j = JSON.parse(body) } catch { /* not ours */ }
    const last = JSON.stringify([...(j.messages || [])].reverse().find((m) => m.role === 'user')?.content || '')
    if (process.env.FAST83_TRACE) console.log('  api', wanted ? (at - traceFrom).toFixed(0) : 'between', j.model, j.tools?.length || 0, 'tools', j.output_config?.effort || '-', body.length, last.slice(-90))
    if (wanted && wanted.at === null && !/haiku/.test(j.model || '') && last.includes(wanted.text)) {
      wanted.at = at
      wanted.bytes = body.length
      wanted.tools = j.tools?.length || 0
      wanted.effort = j.output_config?.effort || ''
    }
    const msg = { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: j.model || 'claude-sonnet-4-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
    if (!j.stream) return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...msg, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const ev = (type: string, data: object): void => void res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    ev('message_start', { message: msg })
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } })
    ev('content_block_stop', { index: 0 })
    ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } })
    ev('message_stop', {})
    res.end()
  })
})
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const port = (server.address() as { port: number }).port

const config = path.join(root, 'claude-config')
fs.mkdirSync(config, { recursive: true })
fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ env: {
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-ant-fake-for-a-local-server',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1', DISABLE_ERROR_REPORTING: '1',
} }))
// The program reads these from its environment before it reads its settings.
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'

// ── a demo hub whose Claude teammate runs on the real program ──
const work = path.join(root, 'work')
fs.mkdirSync(path.join(work, 'src'), { recursive: true })
fs.writeFileSync(path.join(work, 'package.json'), '{"name":"invented-app","scripts":{"test":"node test.js"}}')
const vault = path.join(root, 'vault')
for (let i = 0; i < 1500; i++) {
  const dir = path.join(vault, `area-${i % 12}`)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `note-${i}.md`), `---\nupdated: 2026-11-0${(i % 9) + 1}\n---\n# Note ${i} about the date parser and exports\n${'The invented invoicing app formats dates, exports reports and retries uploads. '.repeat(20)}\n`)
}

const hub = new Hub({ dataDir: path.join(root, 'data'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
await hub.start()
for (const c of await hub.accounts.discover()) if (c.signedIn) hub.accounts.add({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })
await hub.accounts.refresh()
const h = hub as unknown as Record<string, any>
h.contextInDemo = true
hub.updateSettings({ vaultPath: vault, recall: true })
// The demo team indexes on this thread; the app does it on a worker. Wait it out so it is not measured.
await h.vault?.warm()
await new Promise((r) => setTimeout(r, 3000))

// Each step of the hub's own work, timed where it happens.
let steps: Record<string, number> = {}
for (const name of ['keywords', 'recall', 'saveChats', 'buildRuntime', 'briefingContext', 'brief', 'toolsFor', 'turnContext', 'takeWaiting', 'catchUp', 'smartRun', 'freshen', 'projectOf', 'inRepo', 'aboutOf', 'nameChat']) {
  const real = h[name]
  if (typeof real !== 'function') continue
  // Object.assign: saveChats is a delayed writer with a flush of its own.
  h[name] = Object.assign(function (...args: unknown[]) {
    const from = performance.now()
    try { return real.apply(hub, args) } finally { steps[name] = (steps[name] || 0) + performance.now() - from }
  }, real)
}
let handedAt = 0
const built = h.buildRuntime
h.buildRuntime = (session: any, run?: unknown) => {
  const demo = built.call(hub, session, run)
  if (session.account.provider !== 'claude') return demo
  const real = new ClaudeRuntime({ ...demo.o, configDir: config, model: 'claude-opus-5-6', executable: EXE })
  const send = real.send.bind(real)
  real.send = (input) => {
    if (process.env.FAST83_TRACE) console.log('  send: run effort', demo.o.effort, 'reply effort', input.effort)
    handedAt = performance.now()
    send(input)
  }
  return real
}

const lead = hub.lead()!
if (lead.provider !== 'claude') throw new Error('The demo lead is not a Claude account')
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const sessionFor = (chatId: string): any => h.session(h.need(chatId), lead)
async function idle(chatId: string): Promise<void> {
  const until = Date.now() + 90_000
  await pause(30)
  while (sessionFor(chatId).busy) {
    if (Date.now() > until) throw new Error('a reply never ended')
    await pause(20)
  }
}

interface Sample { total: number; hub: number; program: number; steps: Record<string, number>; bytes: number; tools: number; effort: string }
async function timed(chat: string | (() => string), text: string): Promise<Sample> {
  steps = {}
  handedAt = 0
  wanted = { text: text.slice(0, 40), at: null, bytes: 0, tools: 0, effort: '' }
  const from = traceFrom = performance.now()
  // A brand-new chat is made by Send itself, so making it is part of the wait.
  const chatId = typeof chat === 'string' ? chat : chat()
  await hub.send({ chatId, to: lead.id, text })
  const until = Date.now() + 90_000
  while (wanted.at === null) {
    if (Date.now() > until) throw new Error(`the fake provider never got: ${text}`)
    await pause(5)
  }
  const got = wanted
  const sample = { total: got.at! - from, hub: handedAt - from, program: got.at! - handedAt, steps: { ...steps }, bytes: got.bytes, tools: got.tools, effort: got.effort }
  wanted = null
  await idle(chatId)
  return sample
}
const newChat = (): string => hub.createChat({ cwd: work, title: 'New chat' }).id
/** What the window does while the person types (usePrepare), where this build has it. */
async function typing(chatId: string | null, draft: string): Promise<void> {
  const before = asked
  if (process.env.FAST83_TRACE) console.log('typing starts:', draft)
  const has = hub as unknown as { prepare?: (chatId: string, to: string, draft: string) => unknown; prepareNew?: (at: { cwd: string }, to: string, draft: string) => unknown }
  const prepare = (text: string): void => void (chatId ? has.prepare?.call(hub, chatId, lead.id, text) : has.prepareNew?.call(hub, { cwd: work }, lead.id, text))
  if (draft.length >= 16) prepare(draft.slice(0, 16))
  await pause(300)
  prepare(draft)
  await pause(TYPING_MS)
  duringTyping += asked - before
  if (process.env.FAST83_TRACE) console.log('typing ends, requests:', asked - before)
}

// A chat with a long history: real turns, so the program has a long conversation to resume, and a long transcript on screen.
const long = newChat()
reply = `${'This is one paragraph of an invented earlier answer about the date parser, its formats and its tests. '.repeat(60)}\n`
for (let i = 0; i < Number(process.env.FAST83_LONG || 20); i++) await timed(long, `Earlier step ${i}: update the date parser and report what changed`)
reply = 'ok'
const longSession = sessionFor(long)
for (let i = 0; i < 1500; i++) longSession.add({ id: `old-${i}`, kind: i % 2 ? 'assistant' : 'user', ts: Date.now(), text: `Older line ${i} about exports and retries.` })

const scenarios: Record<string, Sample[]> = {}
const keep = (name: string, s: Sample): void => void (scenarios[name] ||= []).push(s)
const typed = async (name: string, chatId: string, text: string): Promise<void> => {
  await typing(chatId, text)
  keep(name, await timed(chatId, text))
}
// FAST83_FOLLOWUPS=n: only that many small follow-ups in one running program, to tell a difference from noise.
// FAST83_NEXT=n: only the second message of n new coding chats.
const nexts = Number(process.env.FAST83_NEXT || 0)
for (let i = 0; i < nexts; i++) {
  const a = newChat()
  await timed(a, `Add a unit test for the date parser ${i}`)
  keep('next message, program running', await timed(a, `Now rename that test to say what it checks ${i}`))
}
// FAST83_FRESH=n: only the first message of n brand-new chats, typed on the new-chat screen.
const fresh = Number(process.env.FAST83_FRESH || 0)
const make = (): string => (hub.createChat as (input: { cwd: string }, from?: { adopt: boolean }) => { id: string }).call(hub, { cwd: work }, { adopt: true }).id
for (let i = 0; i < fresh; i++) {
  for (const [name, text] of [['brand-new chat, work', `Add a unit test for the export retry ${i}`], ['brand-new chat, short question', 'what is a webhook?']]) {
    await typing(null, text)
    keep(name, await timed(make, text))
  }
}
const only = Number(process.env.FAST83_FOLLOWUPS || 0)
if (only) {
  const a = newChat()
  await timed(a, 'Add a unit test for the date parser')
  for (let i = 0; i < only; i++) {
    await pause(400)
    keep('small follow-up, program running', await timed(a, 'what does that mean?'))
  }
}
for (let round = 0; round < (only || nexts || fresh ? 0 : ROUNDS); round++) {
  const a = newChat()
  keep('first message in a new chat, cold', await timed(a, `Add a unit test for the date parser ${round}`))
  keep('next message, program running', await timed(a, `Now rename that test to say what it checks ${round}`))
  keep('small follow-up, program running', await timed(a, 'what does that mean?'))
  await typed('first message in an empty chat that already exists, typed first', newChat(), `Add a unit test for the export retry ${round}`)
  keep('short question, new chat, cold', await timed(newChat(), 'what does HTTP stand for?'))
  await typed('short question in an empty chat that already exists, typed first', newChat(), 'what is a webhook?')
  longSession.recycle()
  keep('long chat after idle', await timed(long, `Carry on with the date parser, round ${round}`))
  longSession.recycle()
  await typed('long chat after idle, typed first', long, `And check the export format, round ${round}`)
  process.stdout.write(`round ${round + 1}/${ROUNDS}\n`)
}

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(scenarios))
fs.writeFileSync(OUT.replace(/\.json$/, '.typing.txt'), String(duringTyping))
console.log('turned away:', [...new Set(refused)].join(' ') || 'nothing')
await hub.dispose()
nowhere.close()
server.close()
try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a file still held on Windows */ }
process.exit(0)
