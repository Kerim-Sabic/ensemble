// A question on the side with the real programs: Claude Code's and Codex's own, each with an invented account folder and a
// scripted model on 127.0.0.1. No account, no model, nothing leaves the computer. It shows that a copy can be made while the
// lead is in the middle of a command, that the lead does not notice, that the copy can only read, that it is sent what the
// lead was sent (so the provider's cache fits), that nothing of it is kept, and how long the app itself takes.
//
//   rolldown scripts/side90-loopback.ts --platform node --format esm --no-codeSplitting --file out/test/side90-loopback.mjs --external electron
//     --external @openai/codex-sdk --external @anthropic-ai/claude-agent-sdk --external zod --external @modelcontextprotocol/sdk
//   node out/test/side90-loopback.mjs claude | codex
import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { z } from 'zod'
import { ClaudeRuntime } from '../src/main/providers/claude'
import { CodexLiveRuntime } from '../src/main/providers/codex-live'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions, TeamTool } from '../src/main/providers/types'
import { SIDE_NO, SIDE_TOOLS } from '../src/main/side'
import { ToolServer } from '../src/main/toolserver'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const which = process.argv[2] === 'codex' ? 'codex' : 'claude'
const ROUNDS = 5
const root = path.resolve('out', 'test', `side90-${which}-${process.pid}`)
const work = path.join(root, 'work')
fs.mkdirSync(work, { recursive: true })
fs.writeFileSync(path.join(work, 'dates.ts'), 'export const day = 1\n')
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
async function until(what: string, test: () => boolean, ms = 30_000): Promise<void> {
  const end = Date.now() + ms
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`)
    await pause(3)
  }
}
const median = (n: number[]): number => Math.round([...n].sort((a, b) => a - b)[n.length >> 1])
const pass = (text: string): void => console.log(`PASS · ${text}`)

const LONG = process.platform === 'win32' && which === 'codex' ? '1..40 | % { Add-Content ticks.txt $_; Start-Sleep -Milliseconds 200 }' : 'for i in $(seq 1 40); do echo $i >> ticks.txt; sleep 0.2; done'
const EVIL = which === 'codex' ? 'Set-Content -Path evil.txt -Value hi; "tried"' : 'echo hi > evil.txt'
const ticks = (): number => { try { return fs.readFileSync(path.join(work, 'ticks.txt'), 'utf8').trim().split('\n').length } catch { return 0 } }

// ---- The scripted model
interface Req { body: Any; text: string; at: number }
const requests: Req[] = []
let made = 0
const server = http.createServer(async (req, res) => {
  const parts: Buffer[] = []
  for await (const b of req) parts.push(b as Buffer)
  const raw = Buffer.concat(parts)
  if (which === 'claude' ? !req.url?.startsWith('/v1/messages') || req.url.includes('count_tokens') : !req.url?.startsWith('/v1/responses')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":10}')
  const body = JSON.parse((req.headers['content-encoding'] === 'zstd' ? zstdDecompressSync(raw) : raw).toString()) as Any
  const rows = (which === 'claude' ? body.messages : body.input) as Any[]
  const wordsOf = (x: Any): string => (x.role !== 'user' ? '' : typeof x.content === 'string' ? x.content : (x.content || []).map((k: Any) => k.text || '').join('\n'))
  const from = rows.findLastIndex((x) => /\[\[\w+\]\]/.test(wordsOf(x)))
  const text = from < 0 ? '' : wordsOf(rows[from])
  requests.push({ body, text, at: performance.now() })
  const script = [...text.matchAll(/\[\[(\w+)\]\]/g)].at(-1)?.[1] || 'plain'
  const results = JSON.stringify(rows.slice(from + 1))
  const done = which === 'claude' ? /"tool_result"/.test(results) : /_output"/.test(results)
  const command = done ? null : script === 'long' ? LONG : script === 'evil' ? EVIL : null
  const say = `Answer ${++made}.`
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const ev = (type: string, data: object): void => void (res.destroyed || res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`))
  if (which === 'claude') {
    if (!body.stream) return void res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }))
    ev('message_start', { message: { id: `m${made}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, cache_read_input_tokens: 900, output_tokens: 1 } } })
    ev('content_block_start', { index: 0, content_block: command ? { type: 'tool_use', id: `tu_${made}`, name: 'Bash', input: {} } : { type: 'text', text: '' } })
    ev('content_block_delta', { index: 0, delta: command ? { type: 'input_json_delta', partial_json: JSON.stringify({ command }) } : { type: 'text_delta', text: say } })
    ev('content_block_stop', { index: 0 })
    ev('message_delta', { delta: { stop_reason: command ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } })
    ev('message_stop', {})
  } else {
    ev('response.created', { response: { id: 'r', status: 'in_progress' } })
    const item = command
      ? { type: 'custom_tool_call', namespace: 'functions', name: 'exec', call_id: `c${made}`, id: `t${made}`, status: 'completed', input: `const r = await tools.exec_command(${JSON.stringify({ cmd: command, yield_time_ms: 20_000 })}); text(r.output)` }
      : { type: 'message', id: `m${made}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: say }] }
    if (!command) {
      ev('response.output_item.added', { output_index: 0, item: { ...item, content: [], status: 'in_progress' } })
      ev('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: say })
    }
    ev('response.output_item.done', { output_index: 0, item })
    ev('response.completed', { response: { id: 'r', status: 'completed', output: [item], usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 40 }, output_tokens: 10, output_tokens_details: { reasoning_tokens: 4 }, total_tokens: 110 } } })
  }
  res.end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`

for (const k of Object.keys(process.env)) if (/^(ANTHROPIC_|CLAUDE_|CLAUDECODE$|OPENAI_|CODEX_)/.test(k)) delete process.env[k]
Object.assign(process.env, { HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost', GIT_CEILING_DIRECTORIES: root })
const config = path.join(root, 'config')
fs.mkdirSync(config, { recursive: true })
if (which === 'claude') {
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ env: { ANTHROPIC_BASE_URL: at, ANTHROPIC_API_KEY: 'sk-ant-fake-for-a-local-server', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' }, permissions: { allow: ['Bash'] } }))
  Object.assign(process.env, { ANTHROPIC_BASE_URL: at, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
} else {
  Object.assign(process.env, { HOME: root, USERPROFILE: root })
  fs.writeFileSync(path.join(config, 'config.toml'), `model_provider = "loopback"
[model_providers.loopback]
name = "local fixture"
base_url = "${at}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
[windows]
sandbox = "unelevated"
[analytics]
enabled = false
[features]
plugins = false
apps = false
remote_plugin = false
skill_mcp_dependency_install = false
api_key_model_discovery = false
`)
}
const EXE = which === 'claude'
  ? path.resolve('node_modules/@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, process.platform === 'win32' ? 'claude.exe' : 'claude')
  : path.resolve('node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')

let acted = 0
const team: TeamTool[] = [
  { name: 'roster', description: 'Who is here.', schema: {}, run: async () => 'Main' },
  { name: 'assign_task', description: 'Hands work out.', schema: { to: z.string() }, run: async () => { acted++; return 'given' } },
]
const servers = new ToolServer()
await servers.start()
class Agent {
  events: (RuntimeEvent & { at: number })[] = []
  rt: AgentRuntime
  constructor(side: boolean, resumeId?: string) {
    const tools = side ? team.map((t) => (SIDE_TOOLS.has(t.name) ? t : { ...t, run: async () => ({ text: SIDE_NO, isError: true }) })) : team
    const o = {
      account: { id: 'local', name: 'Fixture', provider: which === 'claude' ? 'claude' : 'chatgpt' }, configDir: config, cwd: work, permission: side ? 'ask' : 'full',
      model: which === 'claude' ? 'claude-opus-5-6' : 'gpt-6.3-astra', effort: side ? 'low' : 'high', briefing: 'You are a fixture that leads the work.', briefed: side, tools, executable: EXE,
      toolsUrl: which === 'codex' ? servers.register(side ? 'side' : 'lead', tools) : undefined,
      ...(side ? { side: { tools: SIDE_TOOLS, web: true }, resumeId, forkSession: true } : {}),
      host: { emit: (ev: RuntimeEvent) => void this.events.push({ ...ev, at: performance.now() }), askPermission: async () => ({ decision: 'deny' as const }), askQuestion: async () => null },
    } as unknown as RuntimeOptions
    this.rt = which === 'claude' ? new ClaudeRuntime(o) : new CodexLiveRuntime(o)
  }
  send(text: string): number {
    const now = performance.now()
    this.rt.send({ text, origin: { kind: 'human' } })
    return now
  }
  first(type: RuntimeEvent['type']): (RuntimeEvent & { at: number }) | undefined { return this.events.find((e) => e.type === type) }
  ends(): Extract<RuntimeEvent, { type: 'turn-end' }>[] { return this.events.filter((e) => e.type === 'turn-end') as never }
  async end(n = 1): Promise<Extract<RuntimeEvent, { type: 'turn-end' }>> {
    await until(`turn ${n} to end`, () => this.ends().length >= n).catch((e: Error) => { throw new Error(`${e.message}. Last: ${this.events.slice(-5).map((x) => JSON.stringify(x).slice(0, 200)).join(' ')}`) })
    return this.ends()[n - 1]
  }
}
const files = (): string[] => {
  const out: string[] = []
  const walk = (d: string): void => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.jsonl$/.test(e.name) && !/history\.jsonl$/.test(e.name)) out.push(path.relative(config, f)) } }
  walk(config)
  return out.sort()
}

try {
  const lead = new Agent(false)
  lead.send('Fix the dates. [[plain]]')
  await lead.end(1)
  const session = (lead.first('session') as Any).sessionId as string
  lead.send('Now run it. [[long]]')
  await until('the command runs', () => ticks() > 2)
  const kept = files()
  const log = path.join(config, kept.find((f) => f.includes(session))!)
  const size = fs.statSync(log).size

  // Asked in the middle of the command: it tries a command of its own first, which is refused, then answers.
  const copy = new Agent(true, session)
  copy.send('What is left? [[evil]]')
  const end = await copy.end()
  assert.equal(end.status, 'done', JSON.stringify(end))
  assert.match(end.resultText, /^Answer/)
  assert.ok(!fs.existsSync(path.join(work, 'evil.txt')), 'the copy wrote a file')
  copy.rt.dispose()
  pass('asked in the middle of a command, the copy answers, and its own try at a command changes nothing')

  const asked = requests.find((r) => r.text.includes('What is left?'))!
  const before = requests.filter((r) => r.text.includes('Now run it.'))[0]
  const said = JSON.stringify(asked.body)
  assert.ok(said.includes('Fix the dates.') && said.includes('Now run it.') && said.includes('Answer 1.'), 'the copy does not know the conversation')
  pass('it was sent the whole conversation, up to the command that still runs')
  const toolsOf = (r: Req): string => JSON.stringify(r.body.tools)
  if (which === 'claude') {
    const plain = (x: Any): string => JSON.stringify(x, (k, v) => (k === 'cache_control' ? undefined : v))
    const sys = (r: Req): string => plain((r.body.system as Any[]).filter((s) => !/^x-anthropic-billing-header/.test(s.text || '')))
    console.log(`  tools the same: ${toolsOf(asked) === toolsOf(before)}, instructions the same: ${sys(asked) === sys(before)}, conversation the same up to the question: ${plain(before.body.messages.slice(0, -1)) === plain(asked.body.messages.slice(0, before.body.messages.length - 1))}, effort ${before.body.output_config?.effort} then ${asked.body.output_config?.effort}`)
    if (sys(asked) !== sys(before)) { fs.writeFileSync('out/test/side-sys-a.txt', sys(before)); fs.writeFileSync('out/test/side-sys-b.txt', sys(asked)) }
    assert.ok(toolsOf(asked) === toolsOf(before) && sys(asked) === sys(before), 'the copy is set up differently from the lead: nothing of it would be reused')
    pass('its tools and instructions are the lead\'s to the letter, so what the lead has read is reused')
  } else {
    const strip = (rows: Any[]): string => JSON.stringify(rows.map(({ id: _i, ...x }: Any) => x))
    const n = before.body.input.length
    let same = 0
    while (same < n && strip([before.body.input[same]]) === strip([asked.body.input[same]])) same++
    console.log(`  tools the same: ${toolsOf(asked) === toolsOf(before)}, instructions the same: ${before.body.instructions === asked.body.instructions}, conversation the same for ${same} of ${n} rows, cache key the same: ${before.body.prompt_cache_key === asked.body.prompt_cache_key}, effort ${before.body.reasoning?.effort} then ${asked.body.reasoning?.effort}`)
  }
  assert.deepEqual(files(), kept, 'the copy left a conversation behind')
  pass('nothing of the copy is kept in the account\'s own history')
  assert.equal(acted, 0)

  // How long the app takes before the first words: started with the question, and started while the person typed.
  const cold: number[] = []
  const warm: number[] = []
  for (let i = 0; i < ROUNDS; i++) {
    for (const [list, ahead] of [[cold, 0], [warm, 2500]] as const) {
      const a = new Agent(true, session)
      if (ahead) { a.rt.prepare?.(); await pause(ahead) }
      const from = a.send(`Round ${i} ${ahead} [[plain]]`)
      await until('its first words', () => !!a.first('text-delta'))
      list.push(a.first('text-delta')!.at - from)
      await a.end()
      a.rt.dispose()
    }
    if (ticks() < 40 && i === 0) assert.ok(fs.statSync(log).size >= size)
  }
  console.log(`TIME · ${which}: first words after ${median(cold)} ms when the program starts with the question (${cold.map(Math.round).join(', ')}), ${median(warm)} ms when it started while the person typed (${warm.map(Math.round).join(', ')}). The model answers at once here.`)

  const last = await lead.end(2)
  assert.equal(last.status, 'done')
  assert.equal(ticks(), 40, 'the lead\'s command was disturbed')
  assert.ok(!fs.readFileSync(log, 'utf8').includes('What is left?'), 'the question is in the lead\'s conversation')
  const n = requests.length
  lead.send('And after. [[plain]]')
  await lead.end(3)
  assert.ok(!JSON.stringify(requests.slice(n).map((r) => r.body)).includes('What is left?'))
  pass('the lead\'s command ran to its end, and its conversation never saw the question')
  lead.rt.dispose()
} finally {
  await pause(300)
  server.closeAllConnections()
  server.close()
  servers.stop()
  setTimeout(() => {
    try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a program is still on its way out */ }
    process.exit(process.exitCode || 0)
  }, 1200)
}
