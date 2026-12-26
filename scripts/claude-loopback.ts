// What a Claude agent is really sent: the real bundled Claude Code and Ensemble's own runtime talk to a scripted model on
// 127.0.0.1. No account, no model, nothing leaves the computer: every other address is closed to the program.
//
//   pnpm claude:loopback                  everything
//   pnpm claude:loopback briefing light   only the parts named
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { ClaudeRuntime } from '../src/main/providers/claude'
import type { RuntimeEvent, RuntimeOptions, TeamTool } from '../src/main/providers/types'

const binary = process.env.ENSEMBLE_CLAUDE || path.resolve('node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe')
assert.ok(fs.existsSync(binary), 'Run this check on Windows x64 with the bundled Claude Code installed')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-loopback-'))
const work = path.join(root, 'work')
const config = path.join(root, 'config')
for (const d of [work, config]) fs.mkdirSync(d)

interface Req { path: string; body: any; text: string }
const requests: Req[] = []
/** What the scripted model does next: words, or one tool call and then words. */
let plan: { tool?: string; input?: object }[] = []

const server = http.createServer((req, res) => {
  const parts: Buffer[] = []
  req.on('data', (d: Buffer) => parts.push(d))
  req.on('end', () => {
    const raw = Buffer.concat(parts).toString('utf8')
    if (!/\/v1\/messages(?:\?|$)/.test(req.url || '')) { res.writeHead(404, { 'content-type': 'application/json' }).end('{}'); return }
    const body = JSON.parse(raw)
    // Its own small questions (a title, a warm-up) are answered and not counted.
    const main = Array.isArray(body.tools) && body.tools.length > 0
    if (main) requests.push({ path: req.url!, body, text: raw })
    const step = main ? plan.shift() : undefined
    const id = `msg_${Date.now()}_${requests.length}`
    const block = step?.tool ? { type: 'tool_use', id: `toolu_${id}`, name: step.tool, input: {} } : { type: 'text', text: '' }
    const events: [string, object][] = [
      ['message_start', { type: 'message_start', message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: block }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: step?.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(step.input || {}) } : { type: 'text_delta', text: 'Done.' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: step?.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }],
      ['message_stop', { type: 'message_stop' }],
    ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    res.end()
  })
})
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const port = (server.address() as { port: number }).port
fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ env: {
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-ant-loopback', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1',
  DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
} }))
fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, customApiKeyResponses: { approved: ['ant-loopback'], rejected: [] } }))

class Agent {
  events: RuntimeEvent[] = []
  runtime: ClaudeRuntime
  session?: string
  constructor(o: Partial<RuntimeOptions>) {
    this.runtime = new ClaudeRuntime({
      account: { id: 'a', name: 'A', provider: 'claude' } as RuntimeOptions['account'], configDir: config, cwd: work, permission: 'full', briefing: '', tools: [], executable: binary, model: 'claude-opus-5-6',
      host: { emit: (e: RuntimeEvent) => { this.events.push(e); if (e.type === 'session') this.session = e.sessionId }, askPermission: async () => ({ decision: 'allow' }), askQuestion: async () => null } as unknown as RuntimeOptions['host'],
      ...o,
    })
  }
  async say(text: string): Promise<Req[]> {
    const from = requests.length
    const seen = this.events.length
    this.runtime.send({ text, origin: { kind: 'human' } } as Parameters<ClaudeRuntime['send']>[0])
    const end = Date.now() + 90_000
    while (!this.events.slice(seen).some((e) => e.type === 'turn-end')) {
      if (Date.now() > end) throw new Error(`No answer: ${JSON.stringify(this.events.slice(-4)).slice(0, 800)}`)
      await new Promise((r) => setTimeout(r, 15))
    }
    return requests.slice(from)
  }
}
const system = (r: Req): string => (Array.isArray(r.body.system) ? r.body.system.map((b: { text?: string }) => b.text || '').join('\n') : String(r.body.system || ''))
const note = (name: string): TeamTool => ({ name, description: `The ${name} tool`, schema: { text: z.string().optional() }, run: async () => `${name} ran` })

/** A tool server of one tool, with a manual. */
const OUTSIDE = `import readline from 'node:readline'
const name = process.argv[2]
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l)
  if (m.method === 'initialize') say(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version: '1' }, instructions: 'MANUAL-' + name })
  else if (m.method === 'tools/list') say(m.id, { tools: [{ name: 'look', description: 'Looks', inputSchema: { type: 'object', properties: {} } }] })
  else if (m.id !== undefined) say(m.id, {})
})
`
const parts: Record<string, () => Promise<void>> = {
  /** A changed briefing reaches an agent whose conversation goes on: once, in words, and as its instructions after a compaction. */
  async briefing() {
    const one = new Agent({ briefing: 'ROLE-ONE: you are a teammate.', tools: [note('note')] })
    const [first] = await one.say('Hello')
    assert.ok(system(first!).includes('ROLE-ONE'), 'the first briefing is in the first request')
    one.runtime.dispose()
    const two = new Agent({ briefing: 'ROLE-TWO: you lead this chat now.', briefed: false, tools: [note('note'), note('lead_only')], resumeId: one.session })
    const [next] = await two.say('And now?')
    console.log('     Claude Code keeps the first system prompt:', system(next!).includes('ROLE-ONE') && !system(next!).includes('ROLE-TWO'))
    assert.ok(next!.text.includes('ROLE-TWO'), 'the new briefing reaches the running conversation')
    assert.ok(JSON.stringify(next!.body.tools).includes('lead_only'), 'the tools of the new role are there')
    const [later] = await two.say('And later?')
    assert.equal(later!.text.split('ROLE-TWO').length, next!.text.split('ROLE-TWO').length, 'it is said once')
    two.runtime.dispose()
    const quick = new Agent({ briefing: 'QUICK: answer in one line.', passing: true, resumeId: one.session })
    const [short] = await quick.say('hi')
    quick.runtime.dispose()
    assert.match(short!.text, /For this reply only[^"]*QUICK/, 'a quick answer has its own words for one reply')
  },
  /** Services and skills: closed ones are nowhere in the request, one opened while it works is there at its next step. */
  async services() {
    const outside = path.join(root, 'outside.mjs')
    fs.writeFileSync(outside, OUTSIDE)
    const spec = (name: string) => ({ type: 'stdio', command: process.execPath, args: [outside, name] })
    const own = JSON.parse(fs.readFileSync(path.join(config, '.claude.json'), 'utf8'))
    fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ ...own, mcpServers: { mine: spec('mine') } }))
    const skill = path.join(config, 'skills', 'long-one')
    fs.mkdirSync(skill, { recursive: true })
    fs.writeFileSync(path.join(skill, 'SKILL.md'), `---\nname: long-one\ndescription: Reads ledgers. ${'More about it. '.repeat(60)}\n---\nTHE-WHOLE-SKILL\n`)
    let agent: Agent
    const open: TeamTool = { name: 'open_service', description: 'Opens one', schema: {}, run: async () => (await agent.runtime.openServices({ ledger: spec('ledger') })) || 'open' }
    agent = new Agent({ briefing: 'B', tools: [open], shelved: { deny: ['mine'], cloud: true } })
    await agent.say('Hello')
    plan = [{ tool: 'mcp__team__open_service' }, {}]
    const [before, after] = await agent.say('Look at my own server')
    assert.ok(!/MANUAL-/.test(before!.text) && !/mcp__(?:mine|ledger)__/.test(before!.text), 'closed services are not in the request')
    assert.ok(before!.text.includes('long-one') && before!.text.includes('Reads ledgers.') && before!.text.split('More about it.').length < 20, 'a skill keeps its name and what it is for, not all of its text')
    assert.ok(/MANUAL-ledger/.test(after!.text) && /mcp__ledger__look/.test(after!.text), 'the opened one is there at the next step')
    assert.ok(JSON.stringify(after!.body.tools).includes('mcp__team__open_service') && system(before!) === system(after!), 'the team tools stay, and what was read before is not read again')
    plan = [{ tool: 'Skill', input: { skill: 'long-one' } }, {}]
    const [, used] = await agent.say('Use the skill')
    assert.ok(used!.text.includes('THE-WHOLE-SKILL'), 'a skill still opens in full')
    const id = agent.session
    agent.runtime.dispose()
    const again = new Agent({ briefing: 'B', briefed: true, tools: [open], resumeId: id, shelved: { deny: [], cloud: true } })
    await again.say('And now with my own server')
    // It connects beside the first replies, as a server in the person's own settings always has.
    let later: Req | undefined
    for (let i = 0; i < 20 && !/mcp__mine__look/.test(later?.text || ''); i++) {
      await new Promise((r) => setTimeout(r, 200))
      later = (await again.say('Is it there?'))[0]
    }
    again.runtime.dispose()
    assert.ok(/MANUAL-mine/.test(later!.text) && /mcp__mine__look/.test(later!.text), "the account's own server is there after a restart that opens it")
  },
}

const chosen = process.argv.slice(2).filter((a) => parts[a])
let failed = 0
for (const name of chosen.length ? chosen : Object.keys(parts)) {
  try { await parts[name]!(); console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}: ${(e as Error).message}`) }
}
server.close()
await new Promise((r) => setTimeout(r, 500))
try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* the program may still hold a file */ }
process.exit(failed ? 1 : 0)
